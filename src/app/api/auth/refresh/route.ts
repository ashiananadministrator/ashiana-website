import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { withRlsContext } from "@/lib/db/prisma";
import { writeAuditLog } from "@/lib/security/audit";
import { sha256Hex } from "@/lib/security/crypto";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { REFRESH_COOKIE_NAME, REFRESH_TOKEN_TTL_SECONDS } from "@/lib/security/tokens";
import { generateUuidV7 } from "@/lib/security/uuid";
import {
  clearSessionCookies,
  COMMITTEE_ROLES,
  issueSessionCookies,
  withAuth,
} from "@/lib/security/with-auth";

export const POST = withAuth(
  async ({ req, meta }) => {
    const rawToken = req.cookies.get(REFRESH_COOKIE_NAME)?.value;
    if (!rawToken) {
      return NextResponse.json({ error: "Missing refresh token." }, { status: 401 });
    }

    const tokenHash = sha256Hex(rawToken);
    const existing = await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
      return tx.refreshToken.findUnique({
        where: { tokenHash },
        include: { user: true },
      });
    });

    if (!existing) {
      return NextResponse.json({ error: "Invalid refresh token." }, { status: 401 });
    }

    // TOKEN REUSE DETECTION: If a previously rotated/revoked token is replayed,
    // revoke the ENTIRE token family immediately!
    if (existing.revokedAt !== null) {
      await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
        await tx.refreshToken.updateMany({
          where: { familyId: existing.familyId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      });

      await writeAuditLog({
        actorId: existing.userId,
        role: existing.user.role,
        action: "AUTH_TOKEN_REUSE_DETECTED",
        targetResource: `token_family:${existing.familyId}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { compromisedTokenId: existing.id },
      });

      const res = NextResponse.json(
        { error: "Session invalidated due to token reuse detection." },
        { status: 401 }
      );
      clearSessionCookies(res);
      return res;
    }

    if (existing.expiresAt.getTime() <= Date.now() || existing.user.status !== "ACTIVE") {
      const res = NextResponse.json({ error: "Refresh token expired." }, { status: 401 });
      clearSessionCookies(res);
      return res;
    }

    const nextRefreshRaw = crypto.randomBytes(48).toString("base64url");
    const nextTokenId = generateUuidV7();

    await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
      await tx.refreshToken.update({
        where: { id: existing.id },
        data: { revokedAt: new Date(), replacedByTokenId: nextTokenId },
      });
      await tx.refreshToken.create({
        data: {
          id: nextTokenId,
          userId: existing.userId,
          familyId: existing.familyId,
          tokenHash: sha256Hex(nextRefreshRaw),
          expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000),
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent.slice(0, 256),
        },
      });
    });

    const isPrivileged = COMMITTEE_ROLES.includes(existing.user.role);
    const res = NextResponse.json({ refreshed: true });
    await issueSessionCookies(
      res,
      {
        userId: existing.user.id,
        role: existing.user.role,
        flatId: existing.user.flatId,
        mfaVerified: !isPrivileged || existing.user.mfaEnabled,
      },
      nextRefreshRaw
    );

    await writeAuditLog({
      actorId: existing.userId,
      role: existing.user.role,
      action: "AUTH_TOKEN_REFRESHED",
      targetResource: `token_family:${existing.familyId}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return res;
  },
  {
    allowUnauthenticated: true,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
  }
);

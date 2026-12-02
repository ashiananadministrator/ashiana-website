import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { withRlsContext } from "@/lib/db/prisma";
import { writeAuditLog } from "@/lib/security/audit";
import { sha256Hex, verifyPassword } from "@/lib/security/crypto";
import { computeAuthBackoffMs, RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { REFRESH_TOKEN_TTL_SECONDS } from "@/lib/security/tokens";
import { generateUuidV7 } from "@/lib/security/uuid";
import {
  COMMITTEE_ROLES,
  issueSessionCookies,
  withAuth,
} from "@/lib/security/with-auth";

const loginSchema = z
  .object({
    identifier: z.string().trim().min(3).max(160), // email or E.164 phone
    password: z.string().min(8).max(128),
  })
  .strict();

export const POST = withAuth(
  async ({ body, meta }) => {
    const idLower = body.identifier.toLowerCase();

    const user = await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
      return tx.user.findFirst({
        where: {
          OR: [{ email: idLower }, { phoneNumber: body.identifier }],
        },
        include: { flat: true },
      });
    });

    if (!user || user.status !== "ACTIVE") {
      await writeAuditLog({
        actorId: user?.id ?? null,
        role: user?.role ?? "ANONYMOUS",
        action: "AUTH_LOGIN_FAILED",
        targetResource: `auth:${idLower}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { reason: "USER_NOT_FOUND_OR_INACTIVE" },
      });
      return NextResponse.json({ error: "Invalid credentials." }, { status: 401 });
    }

    // Check exponential backoff lockout
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      const waitSeconds = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 1000);
      return NextResponse.json(
        { error: `Account temporarily locked due to failed attempts. Retry in ${waitSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(waitSeconds) } }
      );
    }

    const passwordValid = await verifyPassword(body.password, user.passwordHash);
    if (!passwordValid) {
      const nextAttempts = user.failedLoginAttempts + 1;
      const backoffMs = computeAuthBackoffMs(nextAttempts);
      const lockedUntil = backoffMs > 0 ? new Date(Date.now() + backoffMs) : null;

      await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: { failedLoginAttempts: nextAttempts, lockedUntil },
        });
      });

      await writeAuditLog({
        actorId: user.id,
        role: user.role,
        action: "AUTH_LOGIN_FAILED",
        targetResource: `user:${user.id}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { failedAttempts: nextAttempts, lockedUntil: lockedUntil?.toISOString() ?? null },
      });

      return NextResponse.json({ error: "Invalid credentials." }, { status: 401 });
    }

    const isPrivileged = COMMITTEE_ROLES.includes(user.role);
    const requiresMfa = isPrivileged || user.mfaEnabled;

    // Issue refresh token with rotation family
    const refreshRaw = crypto.randomBytes(48).toString("base64url");
    const refreshHash = sha256Hex(refreshRaw);
    const familyId = generateUuidV7();

    await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: 0,
          lockedUntil: null,
          lastLoginAt: new Date(),
        },
      });
      await tx.refreshToken.create({
        data: {
          id: generateUuidV7(),
          userId: user.id,
          familyId,
          tokenHash: refreshHash,
          expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000),
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent.slice(0, 256),
        },
      });
    });

    const mfaVerified = !requiresMfa;
    const res = NextResponse.json({
      authenticated: true,
      mfaRequired: requiresMfa,
      mfaMethod: user.mfaMethod,
      user: {
        id: user.id,
        fullName: user.fullName,
        role: user.role,
        flat: user.flat
          ? {
              id: user.flat.id,
              buildingNo: user.flat.buildingNo,
              wing: user.flat.wing,
              flatNumber: user.flat.flatNumber,
            }
          : null,
      },
    });

    await issueSessionCookies(
      res,
      {
        userId: user.id,
        role: user.role,
        flatId: user.flatId,
        mfaVerified,
      },
      refreshRaw
    );

    await writeAuditLog({
      actorId: user.id,
      role: user.role,
      action: "AUTH_LOGIN_SUCCESS",
      targetResource: `user:${user.id}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { mfaRequired: requiresMfa, mfaMethod: user.mfaMethod },
    });

    return res;
  },
  {
    allowUnauthenticated: true,
    skipCsrf: true,
    rateLimit: RATE_LIMIT_POLICIES.AUTH_LOGIN,
    schema: loginSchema,
  }
);

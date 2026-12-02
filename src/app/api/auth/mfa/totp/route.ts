import crypto from "node:crypto";
import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { z } from "zod";
import { withRlsContext } from "@/lib/db/prisma";
import { writeAuditLog } from "@/lib/security/audit";
import {
  buildTotpUri,
  decryptField,
  encryptField,
  generateTotpSecret,
  sha256Hex,
  verifyTotpCode,
} from "@/lib/security/crypto";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { REFRESH_TOKEN_TTL_SECONDS } from "@/lib/security/tokens";
import { generateUuidV7 } from "@/lib/security/uuid";
import { issueSessionCookies, withAuth } from "@/lib/security/with-auth";

const totpActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("ENROLL_INIT") }).strict(),
  z
    .object({
      action: z.literal("VERIFY"),
      code: z.string().trim().regex(/^\d{6}$/),
    })
    .strict(),
]);

export const POST = withAuth(
  async ({ session, body, meta }) => {
    const user = await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
      return tx.user.findUnique({ where: { id: session.userId } });
    });

    if (!user || user.status !== "ACTIVE") {
      return NextResponse.json({ error: "Account not found." }, { status: 404 });
    }

    if (body.action === "ENROLL_INIT") {
      if (user.totpSecretEnc && user.mfaEnabled && !session.mfaVerified) {
        return NextResponse.json(
          { error: "Verify your existing MFA factor before re-enrolling." },
          { status: 403 }
        );
      }

      const secret = generateTotpSecret();
      const encrypted = encryptField(secret);
      const otpauthUri = buildTotpUri(secret, user.email);
      const qrDataUrl = await QRCode.toDataURL(otpauthUri, { width: 200, margin: 2 });

      await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: { totpSecretEnc: encrypted, mfaMethod: "TOTP" },
        });
      });

      return NextResponse.json({
        qrDataUrl,
        manualKey: secret,
      });
    }

    // VERIFY TOTP code
    if (!user.totpSecretEnc) {
      return NextResponse.json({ error: "TOTP not enrolled for this account." }, { status: 400 });
    }

    const secret = decryptField(user.totpSecretEnc);
    const valid = verifyTotpCode(secret, body.code);

    if (!valid) {
      await writeAuditLog({
        actorId: user.id,
        role: user.role,
        action: "AUTH_MFA_FAILED",
        targetResource: `totp:${user.id}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      return NextResponse.json({ error: "Invalid TOTP authenticator code." }, { status: 401 });
    }

    const refreshRaw = crypto.randomBytes(48).toString("base64url");
    const familyId = generateUuidV7();

    await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { mfaEnabled: true, mfaMethod: "TOTP" },
      });
      await tx.refreshToken.create({
        data: {
          id: generateUuidV7(),
          userId: user.id,
          familyId,
          tokenHash: sha256Hex(refreshRaw),
          expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000),
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent.slice(0, 256),
        },
      });
    });

    const res = NextResponse.json({ mfaVerified: true, method: "TOTP" });
    await issueSessionCookies(
      res,
      {
        userId: user.id,
        role: user.role,
        flatId: user.flatId,
        mfaVerified: true,
      },
      refreshRaw
    );

    await writeAuditLog({
      actorId: user.id,
      role: user.role,
      action: "AUTH_MFA_VERIFIED",
      targetResource: `user:${user.id}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { method: "TOTP" },
    });

    return res;
  },
  {
    requireMfa: false,
    rateLimit: RATE_LIMIT_POLICIES.AUTH_LOGIN,
    schema: totpActionSchema,
  }
);

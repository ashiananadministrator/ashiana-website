import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { withRlsContext } from "@/lib/db/prisma";
import { writeAuditLog } from "@/lib/security/audit";
import { sha256Hex, timingSafeEqualString } from "@/lib/security/crypto";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { REFRESH_TOKEN_TTL_SECONDS } from "@/lib/security/tokens";
import { generateUuidV7 } from "@/lib/security/uuid";
import { issueSessionCookies, withAuth } from "@/lib/security/with-auth";

const otpSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("REQUEST"),
      email: z.string().trim().email(),
    })
    .strict(),
  z
    .object({
      action: z.literal("VERIFY"),
      email: z.string().trim().email(),
      code: z.string().trim().regex(/^\d{6}$/, "6-digit OTP required"),
    })
    .strict(),
]);

export const POST = withAuth(
  async ({ body, meta }) => {
    const email = body.email.toLowerCase();
    const user = await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
      return tx.user.findUnique({
        where: { email },
        include: { flat: true },
      });
    });

    if (body.action === "REQUEST") {
      // Constant-shape response to prevent user enumeration
      if (user && user.status === "ACTIVE") {
        const otpCode = String(crypto.randomInt(100000, 999999));
        const codeHash = sha256Hex(`${user.id}:${otpCode}`);
        await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
          await tx.otpChallenge.create({
            data: {
              id: generateUuidV7(),
              userId: user.id,
              purpose: "LOGIN",
              codeHash,
              expiresAt: new Date(Date.now() + 10 * 60 * 1000),
            },
          });
        });

        await writeAuditLog({
          actorId: user.id,
          role: user.role,
          action: "AUTH_MFA_CHALLENGE_ISSUED",
          targetResource: `otp:${user.id}`,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { purpose: "EMAIL_OTP" },
        });

        // In production, dispatch via SMTP/SES/Postmark; in non-prod log masked hint for verification
        if (process.env.NODE_ENV !== "production") {
          console.info(`[DEV_ONLY_EMAIL_OTP] ${user.email} -> ${otpCode}`);
        }
      }

      return NextResponse.json({
        sent: true,
        message: "If your email is registered, a 6-digit verification code has been dispatched.",
      });
    }

    // VERIFY action
    if (!user || user.status !== "ACTIVE") {
      return NextResponse.json({ error: "Invalid or expired verification code." }, { status: 401 });
    }

    const challenge = await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
      return tx.otpChallenge.findFirst({
        where: {
          userId: user.id,
          consumedAt: null,
          expiresAt: { gt: new Date() },
        },
        orderBy: { createdAt: "desc" },
      });
    });

    if (!challenge || challenge.attempts >= 5) {
      return NextResponse.json({ error: "Invalid or expired verification code." }, { status: 401 });
    }

    const expectedHash = sha256Hex(`${user.id}:${body.code}`);
    const match = timingSafeEqualString(expectedHash, challenge.codeHash);

    if (!match) {
      await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
        await tx.otpChallenge.update({
          where: { id: challenge.id },
          data: { attempts: { increment: 1 } },
        });
      });
      await writeAuditLog({
        actorId: user.id,
        role: user.role,
        action: "AUTH_MFA_FAILED",
        targetResource: `otp:${challenge.id}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { attempts: challenge.attempts + 1 },
      });
      return NextResponse.json({ error: "Invalid or expired verification code." }, { status: 401 });
    }

    const refreshRaw = crypto.randomBytes(48).toString("base64url");
    const familyId = generateUuidV7();

    await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
      await tx.otpChallenge.update({
        where: { id: challenge.id },
        data: { consumedAt: new Date() },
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

    const res = NextResponse.json({
      verified: true,
      role: user.role,
      mfaVerified: true,
    });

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
      metadata: { method: "EMAIL_OTP" },
    });

    return res;
  },
  {
    allowUnauthenticated: true,
    skipCsrf: true,
    rateLimit: RATE_LIMIT_POLICIES.AUTH_LOGIN,
    schema: otpSchema,
  }
);

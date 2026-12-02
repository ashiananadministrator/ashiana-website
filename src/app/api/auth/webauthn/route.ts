import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { z } from "zod";
import { getServerEnv } from "@/lib/env";
import { withRlsContext } from "@/lib/db/prisma";
import { writeAuditLog } from "@/lib/security/audit";
import { sha256Hex } from "@/lib/security/crypto";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { REFRESH_TOKEN_TTL_SECONDS } from "@/lib/security/tokens";
import { generateUuidV7 } from "@/lib/security/uuid";
import { issueSessionCookies, withAuth } from "@/lib/security/with-auth";

const webAuthnSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("REGISTER_OPTIONS"),
      deviceName: z.string().trim().min(2).max(64).default("Committee Passkey"),
    })
    .strict(),
  z
    .object({
      action: z.literal("REGISTER_VERIFY"),
      deviceName: z.string().trim().min(2).max(64).default("Committee Passkey"),
      response: z.record(z.unknown()),
    })
    .strict(),
  z
    .object({
      action: z.literal("AUTH_OPTIONS"),
    })
    .strict(),
  z
    .object({
      action: z.literal("AUTH_VERIFY"),
      response: z.record(z.unknown()),
    })
    .strict(),
]);

export const POST = withAuth(
  async ({ session, body, meta }) => {
    const env = getServerEnv();
    const user = await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
      return tx.user.findUnique({
        where: { id: session.userId },
        include: { webAuthnCredentials: true },
      });
    });

    if (!user || user.status !== "ACTIVE") {
      return NextResponse.json({ error: "Account not found." }, { status: 404 });
    }

    if (body.action === "REGISTER_OPTIONS") {
      const options = await generateRegistrationOptions({
        rpName: env.WEBAUTHN_RP_NAME,
        rpID: env.WEBAUTHN_RP_ID,
        userName: user.email,
        userDisplayName: user.fullName,
        attestationType: "none",
        excludeCredentials: user.webAuthnCredentials.map((c) => ({
          id: c.credentialId,
          transports: c.transports as AuthenticatorTransportFuture[],
        })),
        authenticatorSelection: {
          residentKey: "preferred",
          userVerification: "required",
        },
      });

      await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
        await tx.otpChallenge.create({
          data: {
            id: generateUuidV7(),
            userId: user.id,
            purpose: "WEBAUTHN_REG",
            codeHash: options.challenge,
            expiresAt: new Date(Date.now() + 5 * 60 * 1000),
          },
        });
      });

      return NextResponse.json({ options });
    }

    if (body.action === "REGISTER_VERIFY") {
      const challengeRow = await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
        return tx.otpChallenge.findFirst({
          where: {
            userId: user.id,
            purpose: "WEBAUTHN_REG",
            consumedAt: null,
            expiresAt: { gt: new Date() },
          },
          orderBy: { createdAt: "desc" },
        });
      });

      if (!challengeRow) {
        return NextResponse.json({ error: "Passkey challenge expired." }, { status: 400 });
      }

      const verification = await verifyRegistrationResponse({
        response: body.response as unknown as RegistrationResponseJSON,
        expectedChallenge: challengeRow.codeHash,
        expectedOrigin: env.APP_ORIGIN,
        expectedRPID: env.WEBAUTHN_RP_ID,
      });

      if (!verification.verified || !verification.registrationInfo) {
        return NextResponse.json({ error: "Passkey registration failed." }, { status: 400 });
      }

      const { credential } = verification.registrationInfo;

      await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
        await tx.otpChallenge.update({
          where: { id: challengeRow.id },
          data: { consumedAt: new Date() },
        });
        await tx.webAuthnCredential.create({
          data: {
            id: generateUuidV7(),
            userId: user.id,
            credentialId: credential.id,
            publicKey: Buffer.from(credential.publicKey),
            counter: BigInt(credential.counter),
            transports: (credential.transports ?? []) as string[],
            deviceName: body.deviceName ?? "Committee Passkey",
          },
        });
        await tx.user.update({
          where: { id: user.id },
          data: { mfaEnabled: true, mfaMethod: "WEBAUTHN" },
        });
      });

      await writeAuditLog({
        actorId: user.id,
        role: user.role,
        action: "AUTH_MFA_VERIFIED",
        targetResource: `webauthn:${user.id}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { event: "PASSKEY_REGISTERED", deviceName: body.deviceName },
      });

      return NextResponse.json({ registered: true });
    }

    if (body.action === "AUTH_OPTIONS") {
      if (user.webAuthnCredentials.length === 0) {
        return NextResponse.json({ error: "No passkeys registered." }, { status: 400 });
      }

      const options = await generateAuthenticationOptions({
        rpID: env.WEBAUTHN_RP_ID,
        allowCredentials: user.webAuthnCredentials.map((c) => ({
          id: c.credentialId,
          transports: c.transports as AuthenticatorTransportFuture[],
        })),
        userVerification: "required",
      });

      await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
        await tx.otpChallenge.create({
          data: {
            id: generateUuidV7(),
            userId: user.id,
            purpose: "WEBAUTHN_AUTH",
            codeHash: options.challenge,
            expiresAt: new Date(Date.now() + 5 * 60 * 1000),
          },
        });
      });

      return NextResponse.json({ options });
    }

    // AUTH_VERIFY
    const challengeRow = await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
      return tx.otpChallenge.findFirst({
        where: {
          userId: user.id,
          purpose: "WEBAUTHN_AUTH",
          consumedAt: null,
          expiresAt: { gt: new Date() },
        },
        orderBy: { createdAt: "desc" },
      });
    });

    if (!challengeRow) {
      return NextResponse.json({ error: "Passkey challenge expired." }, { status: 400 });
    }

    const authResp = body.response as unknown as AuthenticationResponseJSON;
    const cred = user.webAuthnCredentials.find((c) => c.credentialId === authResp.id);
    if (!cred) {
      return NextResponse.json({ error: "Passkey credential not recognized." }, { status: 401 });
    }

    const verification = await verifyAuthenticationResponse({
      response: authResp,
      expectedChallenge: challengeRow.codeHash,
      expectedOrigin: env.APP_ORIGIN,
      expectedRPID: env.WEBAUTHN_RP_ID,
      credential: {
        id: cred.credentialId,
        publicKey: new Uint8Array(cred.publicKey),
        counter: Number(cred.counter),
        transports: cred.transports as AuthenticatorTransportFuture[],
      },
    });

    if (!verification.verified) {
      await writeAuditLog({
        actorId: user.id,
        role: user.role,
        action: "AUTH_MFA_FAILED",
        targetResource: `webauthn:${user.id}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      return NextResponse.json({ error: "Passkey verification failed." }, { status: 401 });
    }

    const refreshRaw = crypto.randomBytes(48).toString("base64url");
    const familyId = generateUuidV7();

    await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
      await tx.otpChallenge.update({
        where: { id: challengeRow.id },
        data: { consumedAt: new Date() },
      });
      await tx.webAuthnCredential.update({
        where: { id: cred.id },
        data: { counter: BigInt(verification.authenticationInfo.newCounter) },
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

    const res = NextResponse.json({ mfaVerified: true, method: "WEBAUTHN" });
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
      metadata: { method: "WEBAUTHN" },
    });

    return res;
  },
  {
    requireMfa: false,
    rateLimit: RATE_LIMIT_POLICIES.AUTH_LOGIN,
    schema: webAuthnSchema,
  }
);

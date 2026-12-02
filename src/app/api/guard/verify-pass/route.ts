import { NextResponse } from "next/server";
import { z } from "zod";
import { withRlsContext } from "@/lib/db/prisma";
import { writeAuditLog } from "@/lib/security/audit";
import { verifyGatePassQrString } from "@/lib/security/gate-pass";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { withAuth } from "@/lib/security/with-auth";

const verifyPassSchema = z
  .object({
    qrPayload: z.string().trim().min(6).max(2000),
  })
  .strict();

export const POST = withAuth(
  async ({ session, body, meta }) => {
    const rawInput = body.qrPayload.trim();
    let passCode = rawInput;
    let verifiedByHmac = false;

    if (rawInput.startsWith("{")) {
      const check = verifyGatePassQrString(rawInput);
      if (!check.valid || !check.payload) {
        await writeAuditLog({
          actorId: session.userId,
          role: session.role,
          action: "GATE_PASS_REJECTED",
          targetResource: "gate_pass:qr",
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { reason: check.reason },
        });
        return NextResponse.json(
          { verified: false, reason: check.reason ?? "INVALID_QR" },
          { status: 400 }
        );
      }
      passCode = check.payload.passCode;
      verifiedByHmac = true;
    }

    const result = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        const pass = await tx.gatePass.findUnique({
          where: { passCode: passCode.toUpperCase() },
          include: {
            flat: { select: { buildingNo: true, wing: true, flatNumber: true } },
          },
        });
        if (!pass) return { status: "NOT_FOUND" as const };

        const now = new Date();
        if (pass.status !== "ACTIVE" || pass.validUntil <= now || pass.entryCount >= pass.maxEntries) {
          return { status: "EXPIRED_OR_USED" as const, pass };
        }

        const nextCount = pass.entryCount + 1;
        const nextStatus = nextCount >= pass.maxEntries ? "USED" : "ACTIVE";

        const updated = await tx.gatePass.update({
          where: { id: pass.id },
          data: {
            entryCount: nextCount,
            status: nextStatus,
            verifiedByGuardId: session.userId,
            verifiedAt: now,
          },
        });

        return {
          status: "VERIFIED" as const,
          pass: updated,
          flat: pass.flat,
        };
      }
    );

    if (result.status !== "VERIFIED") {
      await writeAuditLog({
        actorId: session.userId,
        role: session.role,
        action: "GATE_PASS_REJECTED",
        targetResource: `gate_pass:${passCode}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { reason: result.status },
      });
      return NextResponse.json(
        { verified: false, reason: result.status },
        { status: result.status === "NOT_FOUND" ? 404 : 409 }
      );
    }

    await writeAuditLog({
      actorId: session.userId,
      role: session.role,
      action: "GATE_PASS_VERIFIED",
      targetResource: `gate_pass:${result.pass.id}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { passCode: result.pass.passCode, hmacVerified: verifiedByHmac },
    });

    // Zero resident phone numbers or financial records returned to guard
    return NextResponse.json({
      verified: true,
      pass: {
        passCode: result.pass.passCode,
        visitorName: result.pass.visitorName,
        passType: result.pass.passType,
        vehicleNo: result.pass.vehicleNo,
        buildingNo: result.flat.buildingNo,
        wing: result.flat.wing,
        flatNumber: result.flat.flatNumber,
        entryCount: result.pass.entryCount,
        maxEntries: result.pass.maxEntries,
        status: result.pass.status,
      },
    });
  },
  {
    allowedRoles: ["GATE_GUARD", "ADMIN"],
    requireMfa: false,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
    schema: verifyPassSchema,
  }
);

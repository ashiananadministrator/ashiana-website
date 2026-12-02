import { NextResponse } from "next/server";
import { z } from "zod";
import { withRlsContext } from "@/lib/db/prisma";
import { writeAuditLog } from "@/lib/security/audit";
import { maskPhoneNumber } from "@/lib/security/crypto";
import { renderGatePassQrDataUrl, signGatePassPayload } from "@/lib/security/gate-pass";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { generateTicketCode } from "@/lib/security/ticket-code";
import { generateUuidV7, uuidSchema } from "@/lib/security/uuid";
import { RESIDENT_PORTAL_ROLES, withAuth } from "@/lib/security/with-auth";

const createPassSchema = z
  .object({
    visitorName: z.string().trim().min(2).max(100),
    visitorPhone: z.string().trim().min(10).max(20),
    passType: z.enum(["VISITOR", "DOMESTIC_HELP", "DELIVERY", "CONTRACTOR"]),
    vehicleNo: z.string().trim().max(24).optional(),
    validHours: z.number().int().min(1).max(72).default(12),
    maxEntries: z.number().int().min(1).max(5).default(1),
  })
  .strict();

const revokePassSchema = z
  .object({
    passId: uuidSchema,
  })
  .strict();

export const GET = withAuth(
  async ({ session }) => {
    if (!session.flatId) {
      return NextResponse.json({ error: "No flat associated with account." }, { status: 400 });
    }

    const passes = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.gatePass.findMany({
          where: { flatId: session.flatId! },
          orderBy: { createdAt: "desc" },
          take: 30,
        });
      }
    );

    const enriched = await Promise.all(
      passes.map(async (p) => {
        const signed = signGatePassPayload({
          passCode: p.passCode,
          flatId: p.flatId,
          validUntil: p.validUntil,
        });
        const qrDataUrl = p.status === "ACTIVE" ? await renderGatePassQrDataUrl(signed) : null;
        return {
          ...p,
          qrPayload: JSON.stringify(signed),
          qrDataUrl,
        };
      })
    );

    return NextResponse.json({ passes: enriched });
  },
  {
    allowedRoles: RESIDENT_PORTAL_ROLES,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
  }
);

export const POST = withAuth(
  async ({ session, body, meta }) => {
    if (!session.flatId) {
      return NextResponse.json({ error: "No flat associated with account." }, { status: 400 });
    }

    const passId = generateUuidV7();
    const passCode = generateTicketCode("GP");
    const validHours = body.validHours ?? 12;
    const maxEntries = body.maxEntries ?? 1;
    const validFrom = new Date();
    const validUntil = new Date(validFrom.getTime() + validHours * 60 * 60 * 1000);

    const signed = signGatePassPayload({
      passCode,
      flatId: session.flatId,
      validUntil,
    });

    const created = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.gatePass.create({
          data: {
            id: passId,
            passCode,
            flatId: session.flatId!,
            issuedById: session.userId,
            visitorName: sanitizePlainText(body.visitorName),
            visitorPhoneMasked: maskPhoneNumber(body.visitorPhone),
            passType: body.passType,
            vehicleNo: body.vehicleNo ? sanitizePlainText(body.vehicleNo).toUpperCase() : null,
            hmacSignature: signed.sig,
            validFrom,
            validUntil,
            maxEntries,
          },
        });
      }
    );

    const qrDataUrl = await renderGatePassQrDataUrl(signed);

    await writeAuditLog({
      actorId: session.userId,
      role: session.role,
      action: "GATE_PASS_CREATED",
      targetResource: `gate_pass:${created.id}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { passCode, passType: body.passType },
    });

    return NextResponse.json(
      {
        pass: {
          ...created,
          qrPayload: JSON.stringify(signed),
          qrDataUrl,
        },
      },
      { status: 201 }
    );
  },
  {
    allowedRoles: RESIDENT_PORTAL_ROLES,
    rateLimit: RATE_LIMIT_POLICIES.GATE_PASS,
    schema: createPassSchema,
  }
);

export const PATCH = withAuth(
  async ({ session, body }) => {
    if (!session.flatId) {
      return NextResponse.json({ error: "No flat associated with account." }, { status: 400 });
    }

    const updated = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        const pass = await tx.gatePass.findFirst({
          where: { id: body.passId, flatId: session.flatId! },
        });
        if (!pass) return null;
        return tx.gatePass.update({
          where: { id: pass.id },
          data: { status: "REVOKED" },
        });
      }
    );

    if (!updated) {
      return NextResponse.json({ error: "Gate pass not found." }, { status: 404 });
    }

    return NextResponse.json({ pass: updated });
  },
  {
    allowedRoles: RESIDENT_PORTAL_ROLES,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
    schema: revokePassSchema,
  }
);

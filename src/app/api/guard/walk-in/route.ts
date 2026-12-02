import { NextResponse } from "next/server";
import { z } from "zod";
import { withRlsContext } from "@/lib/db/prisma";
import { writeAuditLog } from "@/lib/security/audit";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { generateUuidV7, uuidSchema } from "@/lib/security/uuid";
import { withAuth } from "@/lib/security/with-auth";

const walkInSchema = z
  .object({
    visitorName: z.string().trim().min(2).max(100),
    purpose: z.string().trim().min(2).max(120),
    targetBuilding: z.string().trim().min(1).max(10),
    targetFlatNumber: z.string().trim().min(1).max(12),
    vehicleNo: z.string().trim().max(24).optional(),
  })
  .strict();

const exitSchema = z
  .object({
    logId: uuidSchema,
  })
  .strict();

export const GET = withAuth(
  async ({ session }) => {
    const logs = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.walkInVisitorLog.findMany({
          orderBy: { enteredAt: "desc" },
          take: 40,
        });
      }
    );
    return NextResponse.json({ logs });
  },
  {
    allowedRoles: ["GATE_GUARD", "ADMIN"],
    requireMfa: false,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
  }
);

export const POST = withAuth(
  async ({ session, body, meta }) => {
    const log = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.walkInVisitorLog.create({
          data: {
            id: generateUuidV7(),
            visitorName: sanitizePlainText(body.visitorName),
            purpose: sanitizePlainText(body.purpose),
            targetBuilding: sanitizePlainText(body.targetBuilding),
            targetFlatNumber: sanitizePlainText(body.targetFlatNumber),
            vehicleNo: body.vehicleNo ? sanitizePlainText(body.vehicleNo).toUpperCase() : null,
            loggedByGuardId: session.userId,
          },
        });
      }
    );

    await writeAuditLog({
      actorId: session.userId,
      role: session.role,
      action: "WALK_IN_LOGGED",
      targetResource: `walk_in:${log.id}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { targetBuilding: log.targetBuilding, targetFlatNumber: log.targetFlatNumber },
    });

    return NextResponse.json({ log }, { status: 201 });
  },
  {
    allowedRoles: ["GATE_GUARD", "ADMIN"],
    requireMfa: false,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
    schema: walkInSchema,
  }
);

export const PATCH = withAuth(
  async ({ session, body }) => {
    const updated = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.walkInVisitorLog.update({
          where: { id: body.logId },
          data: { exitedAt: new Date() },
        });
      }
    );
    return NextResponse.json({ log: updated });
  },
  {
    allowedRoles: ["GATE_GUARD", "ADMIN"],
    requireMfa: false,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
    schema: exitSchema,
  }
);

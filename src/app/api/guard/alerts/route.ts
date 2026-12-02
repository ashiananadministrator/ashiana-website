import { NextResponse } from "next/server";
import { z } from "zod";
import { withRlsContext } from "@/lib/db/prisma";
import { writeAuditLog } from "@/lib/security/audit";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { generateUuidV7 } from "@/lib/security/uuid";
import { COMMITTEE_ROLES, withAuth } from "@/lib/security/with-auth";

const createAlertSchema = z
  .object({
    alertType: z.enum(["FIRE", "MEDICAL", "SECURITY", "LIFT_TRAP"]),
    location: z.string().trim().min(2).max(120),
    description: z.string().trim().min(4).max(500),
  })
  .strict();

export const GET = withAuth(
  async ({ session }) => {
    const alerts = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.emergencyAlert.findMany({
          orderBy: { createdAt: "desc" },
          take: 25,
        });
      }
    );
    return NextResponse.json({ alerts });
  },
  {
    allowedRoles: ["GATE_GUARD", ...COMMITTEE_ROLES],
    requireMfa: false,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
  }
);

export const POST = withAuth(
  async ({ session, body, meta }) => {
    const alert = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.emergencyAlert.create({
          data: {
            id: generateUuidV7(),
            alertType: body.alertType,
            location: sanitizePlainText(body.location),
            descriptionSanitized: sanitizePlainText(body.description),
            triggeredById: session.userId,
          },
        });
      }
    );

    await writeAuditLog({
      actorId: session.userId,
      role: session.role,
      action: "EMERGENCY_ALERT_TRIGGERED",
      targetResource: `emergency_alert:${alert.id}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { alertType: body.alertType, location: alert.location },
    });

    return NextResponse.json({ alert }, { status: 201 });
  },
  {
    allowedRoles: ["GATE_GUARD", ...COMMITTEE_ROLES],
    requireMfa: false,
    rateLimit: RATE_LIMIT_POLICIES.PUBLIC_FORM,
    schema: createAlertSchema,
  }
);

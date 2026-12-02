import { NextResponse } from "next/server";
import { z } from "zod";
import { withRlsContext } from "@/lib/db/prisma";
import { writeAuditLog } from "@/lib/security/audit";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { uuidSchema } from "@/lib/security/uuid";
import { COMMITTEE_ROLES, withAuth } from "@/lib/security/with-auth";

const unmaskSchema = z
  .object({
    targetUserId: uuidSchema,
    reason: z.string().trim().min(5).max(200),
  })
  .strict();

export const POST = withAuth(
  async ({ session, body, meta }) => {
    const target = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.user.findUnique({
          where: { id: body.targetUserId },
          select: { id: true, fullName: true, email: true, phoneNumber: true },
        });
      }
    );

    if (!target) {
      return NextResponse.json({ error: "Resident record not found." }, { status: 404 });
    }

    // Mandatory immutable audit log entry whenever PII is unmasked
    await writeAuditLog({
      actorId: session.userId,
      role: session.role,
      action: "PII_UNMASK",
      targetResource: `user:${target.id}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { reason: sanitizePlainText(body.reason) },
    });

    return NextResponse.json({
      id: target.id,
      fullName: target.fullName,
      email: target.email,
      phoneNumber: target.phoneNumber,
    });
  },
  {
    allowedRoles: COMMITTEE_ROLES,
    requireMfa: true,
    rateLimit: RATE_LIMIT_POLICIES.PUBLIC_FORM,
    schema: unmaskSchema,
  }
);

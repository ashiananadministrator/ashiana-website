import { NextResponse } from "next/server";
import { z } from "zod";
import { withRlsContext } from "@/lib/db/prisma";
import { writeAuditLog } from "@/lib/security/audit";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { uuidSchema } from "@/lib/security/uuid";
import { COMMITTEE_ROLES, TICKET_MANAGER_ROLES, withAuth } from "@/lib/security/with-auth";

const updateTicketSchema = z
  .object({
    ticketId: uuidSchema,
    status: z.enum(["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"]),
    resolutionNote: z.string().trim().max(1500).optional(),
  })
  .strict();

export const GET = withAuth(
  async ({ session }) => {
    const tickets = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.helpdeskTicket.findMany({
          orderBy: { createdAt: "desc" },
          take: 100,
          include: {
            flat: { select: { buildingNo: true, wing: true, flatNumber: true } },
          },
        });
      }
    );
    return NextResponse.json({ tickets });
  },
  {
    allowedRoles: COMMITTEE_ROLES,
    requireMfa: true,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
  }
);

export const PATCH = withAuth(
  async ({ session, body, meta }) => {
    const updated = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.helpdeskTicket.update({
          where: { id: body.ticketId },
          data: {
            status: body.status,
            resolutionNoteSanitized: body.resolutionNote
              ? sanitizePlainText(body.resolutionNote)
              : undefined,
            assignedToId: session.userId,
          },
        });
      }
    );

    await writeAuditLog({
      actorId: session.userId,
      role: session.role,
      action: "TICKET_UPDATED",
      targetResource: `helpdesk_ticket:${updated.id}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { status: body.status },
    });

    return NextResponse.json({ ticket: updated });
  },
  {
    allowedRoles: TICKET_MANAGER_ROLES,
    requireMfa: true,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
    schema: updateTicketSchema,
  }
);

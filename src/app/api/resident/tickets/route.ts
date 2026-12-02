import { NextResponse } from "next/server";
import { z } from "zod";
import { withRlsContext } from "@/lib/db/prisma";
import { writeAuditLog } from "@/lib/security/audit";
import { createSignedFileUrl } from "@/lib/security/files";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { generateTicketCode } from "@/lib/security/ticket-code";
import { generateUuidV7, uuidSchema } from "@/lib/security/uuid";
import { RESIDENT_PORTAL_ROLES, withAuth } from "@/lib/security/with-auth";

const createTicketSchema = z
  .object({
    title: z.string().trim().min(4).max(120),
    category: z.enum(["PLUMBING", "ELECTRICAL", "LIFT", "CLEANLINESS", "SECURITY", "OTHER"]),
    priority: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("MEDIUM"),
    description: z.string().trim().min(10).max(2000),
    attachmentFileId: uuidSchema.optional(),
  })
  .strict();

export const GET = withAuth(
  async ({ session }) => {
    if (!session.flatId) {
      return NextResponse.json({ error: "No flat associated with account." }, { status: 400 });
    }

    const tickets = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.helpdeskTicket.findMany({
          where: { flatId: session.flatId! },
          orderBy: { createdAt: "desc" },
          take: 50,
        });
      }
    );

    return NextResponse.json({
      tickets: tickets.map((t) => ({
        ...t,
        attachmentSignedUrl: t.attachmentFileId
          ? createSignedFileUrl(t.attachmentFileId, session.userId, 60)
          : null,
      })),
    });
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

    const ticketId = generateUuidV7();
    const ticketCode = generateTicketCode("HLP");
    const cleanTitle = sanitizePlainText(body.title);
    const cleanDesc = sanitizePlainText(body.description);

    const created = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        if (body.attachmentFileId) {
          const ownedFile = await tx.privateFile.findFirst({
            where: {
              id: body.attachmentFileId,
              ownerUserId: session.userId,
              flatId: session.flatId!,
            },
          });
          if (!ownedFile) {
            throw new Error("INVALID_ATTACHMENT");
          }
        }

        return tx.helpdeskTicket.create({
          data: {
            id: ticketId,
            ticketCode,
            flatId: session.flatId!,
            createdById: session.userId,
            title: cleanTitle,
            category: body.category,
            priority: body.priority,
            descriptionSanitized: cleanDesc,
            attachmentFileId: body.attachmentFileId ?? null,
          },
        });
      }
    );

    await writeAuditLog({
      actorId: session.userId,
      role: session.role,
      action: "TICKET_CREATED",
      targetResource: `helpdesk_ticket:${created.id}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { ticketCode, category: body.category },
    });

    return NextResponse.json({ ticket: created }, { status: 201 });
  },
  {
    allowedRoles: RESIDENT_PORTAL_ROLES,
    rateLimit: RATE_LIMIT_POLICIES.PUBLIC_FORM,
    schema: createTicketSchema,
  }
);

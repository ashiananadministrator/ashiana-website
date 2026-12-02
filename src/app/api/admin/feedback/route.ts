import { NextResponse } from "next/server";
import { z } from "zod";
import { withRlsContext } from "@/lib/db/prisma";
import { writeAuditLog } from "@/lib/security/audit";
import { createSignedFileUrl } from "@/lib/security/files";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { generateUuidV7, uuidSchema } from "@/lib/security/uuid";
import { COMMITTEE_ROLES, TICKET_MANAGER_ROLES, withAuth } from "@/lib/security/with-auth";

const moderateFeedbackSchema = z
  .object({
    ticketId: uuidSchema,
    status: z.enum(["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"]).optional(),
    isPublicToSociety: z.boolean().optional(),
    committeeNote: z.string().trim().min(2).max(1500).optional(),
  })
  .strict();

export const GET = withAuth(
  async ({ session }) => {
    const tickets = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.feedbackTicket.findMany({
          orderBy: { createdAt: "desc" },
          take: 100,
          include: {
            flat: { select: { buildingNo: true, wing: true, flatNumber: true } },
            author: { select: { fullName: true } },
            comments: {
              orderBy: { createdAt: "asc" },
              include: { author: { select: { fullName: true, role: true } } },
            },
          },
        });
      }
    );

    return NextResponse.json({
      tickets: tickets.map((t) => ({
        id: t.id,
        ticketCode: t.ticketCode,
        unitLabel: `Bldg ${t.flat.buildingNo} (${t.flat.wing}) • Flat ${t.flat.flatNumber}`,
        authorName: t.author.fullName,
        source: t.source,
        category: t.category,
        urgency: t.urgency,
        description: t.description,
        status: t.status,
        whatsappSyncStatus: t.whatsappSyncStatus,
        whatsappSyncError: t.whatsappSyncError,
        whatsappSyncAttempts: t.whatsappSyncAttempts,
        isPublicToSociety: t.isPublicToSociety,
        attachmentSignedUrl: t.attachmentFileId
          ? createSignedFileUrl(t.attachmentFileId, session.userId, 60)
          : null,
        createdAt: t.createdAt,
        comments: t.comments,
      })),
    });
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
        const existing = await tx.feedbackTicket.findUnique({ where: { id: body.ticketId } });
        if (!existing) return null;

        const nextStatus = body.status ?? existing.status;
        const resolved =
          nextStatus === "RESOLVED" || nextStatus === "CLOSED"
            ? { resolvedById: session.userId, resolvedAt: new Date() }
            : {};

        const ticket = await tx.feedbackTicket.update({
          where: { id: existing.id },
          data: {
            status: nextStatus,
            isPublicToSociety: body.isPublicToSociety ?? existing.isPublicToSociety,
            ...resolved,
          },
        });

        if (body.committeeNote) {
          await tx.feedbackComment.create({
            data: {
              id: generateUuidV7(),
              ticketId: ticket.id,
              authorId: session.userId,
              source: "WEB",
              body: sanitizePlainText(body.committeeNote),
              isCommitteeNote: true,
            },
          });
        }

        return ticket;
      }
    );

    if (!updated) {
      return NextResponse.json({ error: "Feedback ticket not found." }, { status: 404 });
    }

    if (body.status) {
      await writeAuditLog({
        actorId: session.userId,
        role: session.role,
        action: "FEEDBACK_STATUS_UPDATED",
        targetResource: `feedback_ticket:${updated.id}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { status: body.status },
      });
    }

    if (typeof body.isPublicToSociety === "boolean") {
      await writeAuditLog({
        actorId: session.userId,
        role: session.role,
        action: "FEEDBACK_VISIBILITY_TOGGLED",
        targetResource: `feedback_ticket:${updated.id}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { isPublicToSociety: body.isPublicToSociety },
      });
    }

    return NextResponse.json({ ticket: updated });
  },
  {
    allowedRoles: TICKET_MANAGER_ROLES,
    requireMfa: true,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
    schema: moderateFeedbackSchema,
  }
);

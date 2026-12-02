import { NextResponse } from "next/server";
import { z } from "zod";
import { withRlsContext } from "@/lib/db/prisma";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { generateUuidV7, isValidUuid } from "@/lib/security/uuid";
import { COMMITTEE_ROLES, RESIDENT_PORTAL_ROLES, withAuth } from "@/lib/security/with-auth";

const commentSchema = z
  .object({
    body: z.string().trim().min(2).max(1500),
  })
  .strict();

export const POST = withAuth(
  async ({ req, session, body }) => {
    const parts = req.nextUrl.pathname.split("/");
    const ticketId = parts[parts.length - 2] ?? "";

    if (!isValidUuid(ticketId)) {
      return NextResponse.json({ error: "Invalid feedback ticket ID." }, { status: 400 });
    }

    const isCommittee = COMMITTEE_ROLES.includes(session.role);
    const cleanBody = sanitizePlainText(body.body);

    const comment = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        const ticket = await tx.feedbackTicket.findUnique({ where: { id: ticketId } });
        if (!ticket) return null;
        if (!isCommittee && ticket.flatId !== session.flatId) {
          throw new Error("FORBIDDEN_TICKET_ACCESS");
        }

        return tx.feedbackComment.create({
          data: {
            id: generateUuidV7(),
            ticketId: ticket.id,
            authorId: session.userId,
            source: "WEB",
            body: cleanBody,
            isCommitteeNote: isCommittee,
          },
        });
      }
    );

    if (!comment) {
      return NextResponse.json({ error: "Ticket not found." }, { status: 404 });
    }

    return NextResponse.json({ comment }, { status: 201 });
  },
  {
    allowedRoles: RESIDENT_PORTAL_ROLES,
    rateLimit: RATE_LIMIT_POLICIES.PUBLIC_FORM,
    schema: commentSchema,
  }
);

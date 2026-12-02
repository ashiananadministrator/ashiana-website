import { NextResponse } from "next/server";
import { writeAuditLog } from "@/lib/security/audit";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { isValidUuid } from "@/lib/security/uuid";
import { TICKET_MANAGER_ROLES, withAuth } from "@/lib/security/with-auth";
import { retryTicketWhatsappSync } from "@/lib/whatsapp/dispatcher";

export const POST = withAuth(
  async ({ req, session, meta }) => {
    const parts = req.nextUrl.pathname.split("/");
    const ticketId = parts[parts.length - 2] ?? "";

    if (!isValidUuid(ticketId)) {
      return NextResponse.json({ error: "Invalid feedback ticket ID." }, { status: 400 });
    }

    await writeAuditLog({
      actorId: session.userId,
      role: session.role,
      action: "WHATSAPP_SYNC_RETRY",
      targetResource: `feedback_ticket:${ticketId}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    try {
      const result = await retryTicketWhatsappSync(ticketId, {
        actorId: session.userId,
        role: session.role,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return NextResponse.json({
        retried: true,
        whatsappSyncStatus: result.syncStatus,
        error: result.error ?? null,
      });
    } catch (err) {
      if (err instanceof Error && err.message === "TICKET_NOT_FOUND") {
        return NextResponse.json({ error: "Feedback ticket not found." }, { status: 404 });
      }
      throw err;
    }
  },
  {
    allowedRoles: TICKET_MANAGER_ROLES,
    requireMfa: true,
    rateLimit: RATE_LIMIT_POLICIES.PUBLIC_FORM,
  }
);

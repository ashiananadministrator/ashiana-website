import type { FeedbackCategory, Prisma, TicketPriority } from "@prisma/client";
import { getServerEnv } from "@/lib/env";
import { withRlsContext } from "@/lib/db/prisma";
import { writeAuditLog } from "@/lib/security/audit";
import { escapeWhatsAppMarkdown } from "@/lib/security/sanitize";
import { generateUuidV7 } from "@/lib/security/uuid";

export interface OutboundFeedbackCardInput {
  ticketId: string;
  ticketCode: string;
  buildingNo: string;
  wing: string;
  flatNumber: string;
  category: FeedbackCategory;
  urgency: TicketPriority;
  description: string;
  hasAttachment: boolean;
}

export function formatWhatsAppGroupMessage(input: OutboundFeedbackCardInput): string {
  const safeFlat = escapeWhatsAppMarkdown(`Bldg ${input.buildingNo} (${input.wing}) • Flat ${input.flatNumber}`);
  const safeCategory = escapeWhatsAppMarkdown(input.category.replace(/_/g, " "));
  const safeUrgency = escapeWhatsAppMarkdown(input.urgency);
  const safeDesc = escapeWhatsAppMarkdown(input.description).slice(0, 700);
  const safeCode = escapeWhatsAppMarkdown(input.ticketCode);

  const lines = [
    `🏢 *ASHIANA SOCIETY — RESIDENT FEEDBACK*`,
    `🎫 *Ticket:* \`${safeCode}\``,
    `🏠 *Unit:* ${safeFlat}`,
    `📂 *Category:* ${safeCategory}  |  ⚡ *Urgency:* ${safeUrgency}`,
    `📝 *Details:* ${safeDesc}`,
    input.hasAttachment ? `📎 *Attachment:* Sanitized photo saved on portal` : null,
    ``,
    `💬 _Committee commands:_`,
    `• \`#inprogress ${safeCode} <note>\``,
    `• \`#resolve ${safeCode} <resolution note>\``,
    `• \`#reject ${safeCode} <reason>\``,
  ].filter((l): l is string => l !== null);

  return lines.join("\n");
}

function validateGatewayUrl(urlString: string): URL {
  const parsed = new URL(urlString);
  if (parsed.protocol !== "https:" && process.env.NODE_ENV === "production") {
    throw new Error("WHATSAPP_GATEWAY_URL must use HTTPS in production");
  }
  return parsed;
}

async function sendToWhatsAppGateway(messageText: string): Promise<{ ok: boolean; externalId?: string; error?: string }> {
  const env = getServerEnv();
  if (!env.WHATSAPP_GATEWAY_URL || !env.WHATSAPP_API_KEY) {
    return {
      ok: false,
      error: "WHATSAPP_GATEWAY_NOT_CONFIGURED",
    };
  }

  try {
    const baseUrl = validateGatewayUrl(env.WHATSAPP_GATEWAY_URL).toString().replace(/\/$/, "");
    let endpoint = `${baseUrl}/api/sendText`;
    let payload: Record<string, unknown> = {
      session: env.WHATSAPP_SESSION_NAME,
      chatId: env.WHATSAPP_GROUP_JID,
      text: messageText,
    };

    if (env.WHATSAPP_PROVIDER === "evolution") {
      endpoint = `${baseUrl}/message/sendText/${encodeURIComponent(env.WHATSAPP_SESSION_NAME)}`;
      payload = {
        number: env.WHATSAPP_GROUP_JID,
        text: messageText,
      };
    } else if (env.WHATSAPP_PROVIDER === "n8n") {
      endpoint = baseUrl;
      payload = {
        groupJid: env.WHATSAPP_GROUP_JID,
        text: messageText,
      };
    }

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Api-Key": env.WHATSAPP_API_KEY,
        Authorization: `Bearer ${env.WHATSAPP_API_KEY}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000), // Strict 5s timeout
    });

    if (!res.ok) {
      return { ok: false, error: `GATEWAY_HTTP_${res.status}` };
    }

    const data = (await res.json().catch(() => ({}))) as { id?: string; key?: { id?: string } };
    return { ok: true, externalId: data.id ?? data.key?.id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message.slice(0, 120) : "GATEWAY_REQUEST_FAILED",
    };
  }
}

function computeNextRetryAt(attempts: number): Date {
  // Exponential backoff: 30s, 60s, 120s, 240s, 480s
  const backoffMs = Math.min(15 * 60 * 1000, 30_000 * Math.pow(2, Math.max(0, attempts - 1)));
  return new Date(Date.now() + backoffMs);
}

/**
 * Enqueues an outbound WhatsApp group notification job and performs an immediate dispatch attempt.
 * Never throws—if WhatsApp gateway is down, ticket stays safely persisted in PostgreSQL with FAILED/PENDING sync status.
 */
export async function enqueueAndDispatchFeedbackToWhatsApp(
  input: OutboundFeedbackCardInput,
  actorContext: { actorId: string; role: string; ipAddress: string; userAgent: string }
): Promise<{ syncStatus: "SENT" | "FAILED"; error?: string }> {
  const messageText = formatWhatsAppGroupMessage(input);
  const jobId = generateUuidV7();

  await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
    await tx.whatsappOutboundJob.create({
      data: {
        id: jobId,
        ticketId: input.ticketId,
        payloadJson: {
          ticketCode: input.ticketCode,
          text: messageText,
        } as Prisma.InputJsonValue,
        status: "PENDING",
        attempts: 0,
      },
    });
  });

  return executeWhatsappJob(jobId, input.ticketId, messageText, actorContext);
}

export async function executeWhatsappJob(
  jobId: string,
  ticketId: string,
  messageText: string,
  actorContext: { actorId: string; role: string; ipAddress: string; userAgent: string }
): Promise<{ syncStatus: "SENT" | "FAILED"; error?: string }> {
  const result = await sendToWhatsAppGateway(messageText);

  await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
    const existing = await tx.whatsappOutboundJob.findUnique({ where: { id: jobId } });
    const nextAttempts = (existing?.attempts ?? 0) + 1;

    if (result.ok) {
      await tx.whatsappOutboundJob.update({
        where: { id: jobId },
        data: {
          status: "SENT",
          attempts: nextAttempts,
          lastError: null,
        },
      });
      await tx.feedbackTicket.update({
        where: { id: ticketId },
        data: {
          whatsappSyncStatus: "SENT",
          whatsappSyncAttempts: nextAttempts,
          whatsappSyncError: null,
        },
      });
    } else {
      await tx.whatsappOutboundJob.update({
        where: { id: jobId },
        data: {
          status: "FAILED",
          attempts: nextAttempts,
          nextRetryAt: computeNextRetryAt(nextAttempts),
          lastError: result.error ?? "UNKNOWN_GATEWAY_ERROR",
        },
      });
      await tx.feedbackTicket.update({
        where: { id: ticketId },
        data: {
          whatsappSyncStatus: "FAILED",
          whatsappSyncAttempts: nextAttempts,
          whatsappSyncError: result.error ?? "UNKNOWN_GATEWAY_ERROR",
        },
      });
    }
  });

  await writeAuditLog({
    actorId: actorContext.actorId,
    role: actorContext.role,
    action: result.ok ? "WHATSAPP_SYNC_SENT" : "WHATSAPP_SYNC_FAILED",
    targetResource: `feedback_ticket:${ticketId}`,
    ipAddress: actorContext.ipAddress,
    userAgent: actorContext.userAgent,
    metadata: result.ok ? { externalId: result.externalId } : { error: result.error },
  });

  return result.ok ? { syncStatus: "SENT" } : { syncStatus: "FAILED", error: result.error };
}

export async function retryTicketWhatsappSync(
  ticketId: string,
  actorContext: { actorId: string; role: string; ipAddress: string; userAgent: string }
): Promise<{ syncStatus: "SENT" | "FAILED"; error?: string }> {
  const ticket = await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
    return tx.feedbackTicket.findUnique({
      where: { id: ticketId },
      include: {
        flat: true,
        outboundJobs: { orderBy: { createdAt: "desc" }, take: 1 },
      },
    });
  });

  if (!ticket) {
    throw new Error("TICKET_NOT_FOUND");
  }

  const messageText = formatWhatsAppGroupMessage({
    ticketId: ticket.id,
    ticketCode: ticket.ticketCode,
    buildingNo: ticket.flat.buildingNo,
    wing: ticket.flat.wing,
    flatNumber: ticket.flat.flatNumber,
    category: ticket.category,
    urgency: ticket.urgency,
    description: ticket.description,
    hasAttachment: Boolean(ticket.attachmentFileId),
  });

  let jobId = ticket.outboundJobs[0]?.id;
  if (!jobId) {
    jobId = generateUuidV7();
    await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
      await tx.whatsappOutboundJob.create({
        data: {
          id: jobId!,
          ticketId: ticket.id,
          payloadJson: { ticketCode: ticket.ticketCode, text: messageText } as Prisma.InputJsonValue,
          status: "PENDING",
        },
      });
    });
  }

  return executeWhatsappJob(jobId, ticket.id, messageText, actorContext);
}

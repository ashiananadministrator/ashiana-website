import { NextRequest, NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { withRlsContext } from "@/lib/db/prisma";
import { writeAuditLog } from "@/lib/security/audit";
import { normalizeIndianPhoneE164 } from "@/lib/security/crypto";
import { sanitizeUploadedFile, storePrivateFileBuffer } from "@/lib/security/files";
import { checkRateLimit, RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { generateTicketCode } from "@/lib/security/ticket-code";
import { generateUuidV7 } from "@/lib/security/uuid";
import { getRequestClientMeta } from "@/lib/security/with-auth";
import {
  COMMITTEE_WHATSAPP_ROLES,
  extractTicketCodeReference,
  inboundWhatsappPayloadSchema,
  inferCategoryFromText,
  isWebhookTimestampFresh,
  parseCommitteeCommand,
  verifyWhatsappWebhookAuth,
} from "@/lib/whatsapp/webhook";

export async function POST(req: NextRequest) {
  const meta = getRequestClientMeta(req);

  try {
    // 1. Read raw body BEFORE parsing JSON for exact HMAC-SHA256 verification
    const rawBody = await req.text();
    const hubSig = req.headers.get("x-hub-signature-256");
    const webhookSecret = req.headers.get("x-webhook-secret");

    if (!verifyWhatsappWebhookAuth(rawBody, { hubSignature256: hubSig, webhookSecret })) {
      await writeAuditLog({
        actorId: null,
        role: "WEBHOOK_UNAUTHENTICATED",
        action: "WHATSAPP_WEBHOOK_INVALID_SIGNATURE",
        targetResource: "api/webhooks/whatsapp",
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      return NextResponse.json({ error: "Unauthorized webhook signature." }, { status: 401 });
    }

    // 2. Parse & validate strict Zod schema
    let jsonBody: unknown;
    try {
      jsonBody = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: "Malformed JSON payload." }, { status: 400 });
    }

    const parsed = inboundWhatsappPayloadSchema.safeParse(jsonBody);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid WhatsApp webhook payload." }, { status: 400 });
    }
    const payload = parsed.data;

    // 3. Replay Attack Protection (5-minute freshness window)
    if (!isWebhookTimestampFresh(payload.timestamp)) {
      return NextResponse.json({ error: "Stale webhook timestamp rejected." }, { status: 401 });
    }

    // 4. Optional group JID check if configured
    const env = getServerEnv();
    if (payload.groupJid && env.WHATSAPP_GROUP_JID && payload.groupJid !== env.WHATSAPP_GROUP_JID) {
      return NextResponse.json({ ignored: true, reason: "UNMONITORED_GROUP" }, { status: 200 });
    }

    // 5. Deduplicate messageId before processing
    const duplicate = await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
      const existingTicket = await tx.feedbackTicket.findUnique({
        where: { whatsappMessageId: payload.messageId },
        select: { id: true },
      });
      if (existingTicket) return true;
      const existingComment = await tx.feedbackComment.findUnique({
        where: { whatsappMessageId: payload.messageId },
        select: { id: true },
      });
      return Boolean(existingComment);
    });

    if (duplicate) {
      return NextResponse.json({ ignored: true, reason: "DUPLICATE_MESSAGE_ID" }, { status: 200 });
    }

    // 6. Strict Sender Whitelisting & Identity Binding (E.164 normalization)
    const normalizedPhone = normalizeIndianPhoneE164(payload.senderPhone);
    const sender = normalizedPhone
      ? await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
          return tx.user.findUnique({
            where: { phoneNumber: normalizedPhone },
            include: { flat: true },
          });
        })
      : null;

    if (!sender || sender.status !== "ACTIVE") {
      await writeAuditLog({
        actorId: null,
        role: "WHATSAPP_UNKNOWN",
        action: "UNVERIFIED_SENDER_ATTEMPT",
        targetResource: `whatsapp_phone:${normalizedPhone ?? "INVALID"}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { messageId: payload.messageId },
      });
      return NextResponse.json({ ignored: true, reason: "UNVERIFIED_SENDER" }, { status: 200 });
    }

    const cleanText = sanitizePlainText(payload.text);
    if (!cleanText) {
      return NextResponse.json({ ignored: true, reason: "EMPTY_AFTER_SANITIZATION" }, { status: 200 });
    }

    // 7. Committee Command Handling (#resolve / #inprogress / #reject)
    const command = parseCommitteeCommand(cleanText);
    if (command) {
      if (!COMMITTEE_WHATSAPP_ROLES.has(sender.role)) {
        await writeAuditLog({
          actorId: sender.id,
          role: sender.role,
          action: "UNAUTHORIZED_WHATSAPP_COMMAND",
          targetResource: `feedback_code:${command.ticketCode}`,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { verb: command.verb },
        });
        return NextResponse.json(
          { error: "Forbidden: only Committee Admin/Secretary/Chairman can execute commands." },
          { status: 403 }
        );
      }

      const nextStatus =
        command.verb === "RESOLVE"
          ? "RESOLVED"
          : command.verb === "IN_PROGRESS"
            ? "IN_PROGRESS"
            : "CLOSED";

      const updatedTicket = await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
        const ticket = await tx.feedbackTicket.findUnique({
          where: { ticketCode: command.ticketCode },
        });
        if (!ticket) return null;

        const updated = await tx.feedbackTicket.update({
          where: { id: ticket.id },
          data: {
            status: nextStatus,
            resolvedById: nextStatus === "RESOLVED" || nextStatus === "CLOSED" ? sender.id : null,
            resolvedAt: nextStatus === "RESOLVED" || nextStatus === "CLOSED" ? new Date() : null,
          },
        });

        await tx.feedbackComment.create({
          data: {
            id: generateUuidV7(),
            ticketId: ticket.id,
            authorId: sender.id,
            source: "WHATSAPP",
            whatsappMessageId: payload.messageId,
            body: sanitizePlainText(command.note),
            isCommitteeNote: true,
          },
        });

        return updated;
      });

      if (!updatedTicket) {
        return NextResponse.json({ error: "Referenced ticket code not found." }, { status: 404 });
      }

      await writeAuditLog({
        actorId: sender.id,
        role: sender.role,
        action: "FEEDBACK_STATUS_UPDATED",
        targetResource: `feedback_ticket:${updatedTicket.id}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { ticketCode: command.ticketCode, status: nextStatus, source: "WHATSAPP" },
      });

      return NextResponse.json({ updated: true, ticketCode: command.ticketCode, status: nextStatus });
    }

    // 8. Verified Resident Reply to Existing Ticket Reference OR New Ticket Creation
    if (!sender.flatId) {
      return NextResponse.json({ ignored: true, reason: "SENDER_HAS_NO_FLAT" }, { status: 200 });
    }

    const referencedCode = extractTicketCodeReference(cleanText);
    if (referencedCode) {
      const commentCreated = await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
        const target = await tx.feedbackTicket.findUnique({
          where: { ticketCode: referencedCode },
        });
        if (!target) return null;
        if (target.flatId !== sender.flatId && !COMMITTEE_WHATSAPP_ROLES.has(sender.role)) {
          return "FORBIDDEN";
        }
        return tx.feedbackComment.create({
          data: {
            id: generateUuidV7(),
            ticketId: target.id,
            authorId: sender.id,
            source: "WHATSAPP",
            whatsappMessageId: payload.messageId,
            body: cleanText,
            isCommitteeNote: COMMITTEE_WHATSAPP_ROLES.has(sender.role),
          },
        });
      });

      if (commentCreated === "FORBIDDEN") {
        return NextResponse.json({ error: "Cannot comment on another flat's private ticket." }, { status: 403 });
      }
      if (commentCreated) {
        return NextResponse.json({ commentAdded: true, ticketCode: referencedCode }, { status: 201 });
      }
    }

    // Per-flat spam protection on WhatsApp-created tickets too
    const hourlyRl = await checkRateLimit(`fb_hr:${sender.flatId}`, RATE_LIMIT_POLICIES.FEEDBACK_HOURLY);
    if (!hourlyRl.allowed) {
      return NextResponse.json({ ignored: true, reason: "RATE_LIMIT_EXCEEDED" }, { status: 429 });
    }

    // Optional EXIF-stripped image upload from WhatsApp media
    let attachmentFileId: string | null = null;
    if (payload.mediaBase64) {
      const rawBuf = Buffer.from(payload.mediaBase64, "base64");
      const cleanImg = await sanitizeUploadedFile(rawBuf, { allowPdf: false });
      const { storageKey } = await storePrivateFileBuffer(cleanImg.buffer, cleanImg.extension);
      attachmentFileId = generateUuidV7();
      await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
        await tx.privateFile.create({
          data: {
            id: attachmentFileId!,
            ownerUserId: sender.id,
            flatId: sender.flatId,
            storageKey,
            originalName: `whatsapp_${payload.messageId.slice(0, 12)}.${cleanImg.extension}`,
            mimeType: cleanImg.mimeType,
            sizeBytes: cleanImg.sizeBytes,
            sha256Hex: cleanImg.sha256Hex,
            resourceType: "FEEDBACK",
          },
        });
      });
    }

    const ticketCode = generateTicketCode("ASH");
    const ticketId = generateUuidV7();

    const created = await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
      return tx.feedbackTicket.create({
        data: {
          id: ticketId,
          ticketCode,
          flatId: sender.flatId!,
          authorId: sender.id,
          source: "WHATSAPP",
          whatsappMessageId: payload.messageId,
          category: payload.category ?? inferCategoryFromText(cleanText),
          urgency: "MEDIUM",
          description: cleanText,
          attachmentFileId,
          status: "OPEN",
          whatsappSyncStatus: "SENT",
        },
      });
    });

    await writeAuditLog({
      actorId: sender.id,
      role: sender.role,
      action: "FEEDBACK_CREATED_WHATSAPP",
      targetResource: `feedback_ticket:${created.id}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { ticketCode, whatsappMessageId: payload.messageId },
    });

    return NextResponse.json({ created: true, ticketCode }, { status: 201 });
  } catch (err) {
    console.error("[WHATSAPP_WEBHOOK_ERROR]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ error: "Internal webhook processing error." }, { status: 500 });
  }
}

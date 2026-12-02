import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withRlsContext } from "@/lib/db/prisma";
import {
  buildCorsHeaders,
  processPublicFeedbackSubmission,
  resolveCorsOrigin,
} from "@/lib/notifications/public-feedback-handler";
import { writeAuditLog } from "@/lib/security/audit";
import { createSignedFileUrl } from "@/lib/security/files";
import { checkRateLimit, RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { generateTicketCode } from "@/lib/security/ticket-code";
import { ACCESS_COOKIE_NAME } from "@/lib/security/tokens";
import { generateUuidV7, uuidSchema } from "@/lib/security/uuid";
import {
  COMMITTEE_ROLES,
  getRequestClientMeta,
  RESIDENT_PORTAL_ROLES,
  withAuth,
} from "@/lib/security/with-auth";
import { enqueueAndDispatchFeedbackToWhatsApp } from "@/lib/whatsapp/dispatcher";

const createResidentFeedbackSchema = z
  .object({
    category: z.enum([
      "MAINTENANCE",
      "SECURITY",
      "CLEANLINESS",
      "WATER_SUPPLY",
      "REDEVELOPMENT",
      "GENERAL",
    ]),
    urgency: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("MEDIUM"),
    description: z.string().trim().min(10).max(2500),
    attachmentFileId: uuidSchema.optional(),
  })
  .strict();

export async function OPTIONS(req: NextRequest) {
  const allowedOrigin = resolveCorsOrigin(req.headers.get("origin"), req.nextUrl.origin);
  if (!allowedOrigin) {
    return new NextResponse(null, { status: 403 });
  }
  return new NextResponse(null, {
    status: 204,
    headers: buildCorsHeaders(allowedOrigin),
  });
}

export const GET = withAuth(
  async ({ session }) => {
    const isCommittee = COMMITTEE_ROLES.includes(session.role);
    if (!isCommittee && !session.flatId) {
      return NextResponse.json({ error: "No flat associated with account." }, { status: 400 });
    }

    const tickets = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.feedbackTicket.findMany({
          where: isCommittee
            ? undefined
            : {
                OR: [{ flatId: session.flatId! }, { isPublicToSociety: true }],
              },
          orderBy: { createdAt: "desc" },
          take: 60,
          include: {
            flat: { select: { buildingNo: true, wing: true, flatNumber: true } },
            comments: {
              orderBy: { createdAt: "asc" },
              include: {
                author: { select: { fullName: true, role: true } },
              },
            },
          },
        });
      }
    );

    return NextResponse.json({
      tickets: tickets.map((t) => {
        const isOwnFlat = Boolean(session.flatId && t.flatId === session.flatId);
        return {
          id: t.id,
          ticketCode: t.ticketCode,
          unitLabel: `Bldg ${t.flat.buildingNo} (${t.flat.wing}) • Flat ${t.flat.flatNumber}`,
          isOwnFlat,
          source: t.source,
          category: t.category,
          urgency: t.urgency,
          description: t.description,
          status: t.status,
          whatsappSyncStatus: t.whatsappSyncStatus,
          isPublicToSociety: t.isPublicToSociety,
          attachmentSignedUrl:
            t.attachmentFileId && (isOwnFlat || isCommittee)
              ? createSignedFileUrl(t.attachmentFileId, session.userId, 60)
              : null,
          createdAt: t.createdAt,
          updatedAt: t.updatedAt,
          comments: t.comments.map((c) => ({
            id: c.id,
            source: c.source,
            body: c.body,
            isCommitteeNote: c.isCommitteeNote,
            authorLabel: c.isCommitteeNote
              ? `Committee (${c.author.role})`
              : isOwnFlat || isCommittee
                ? c.author.fullName
                : `Flat ${t.flat.flatNumber}`,
            createdAt: c.createdAt,
          })),
        };
      }),
    });
  },
  {
    allowedRoles: RESIDENT_PORTAL_ROLES,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
  }
);

const residentPostHandler = withAuth(
  async ({ session, body, meta }) => {
    if (!session.flatId) {
      return NextResponse.json({ error: "No flat associated with account." }, { status: 400 });
    }

    const hourlyRl = await checkRateLimit(`fb_hr:${session.flatId}`, RATE_LIMIT_POLICIES.FEEDBACK_HOURLY);
    if (!hourlyRl.allowed) {
      return NextResponse.json(
        { error: "Feedback hourly limit reached (max 3 per hour per flat)." },
        { status: 429, headers: { "Retry-After": String(hourlyRl.retryAfterSeconds) } }
      );
    }

    const dailyRl = await checkRateLimit(`fb_day:${session.flatId}`, RATE_LIMIT_POLICIES.FEEDBACK_DAILY);
    if (!dailyRl.allowed) {
      return NextResponse.json(
        { error: "Feedback daily limit reached (max 10 per day per flat)." },
        { status: 429, headers: { "Retry-After": String(dailyRl.retryAfterSeconds) } }
      );
    }

    const cleanDescription = sanitizePlainText(body.description);
    if (cleanDescription.length < 10) {
      return NextResponse.json({ error: "Feedback description is too short after sanitization." }, { status: 400 });
    }

    const ticketId = generateUuidV7();
    const ticketCode = generateTicketCode("ASH");

    const { ticket, flat } = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        if (body.attachmentFileId) {
          const owned = await tx.privateFile.findFirst({
            where: {
              id: body.attachmentFileId,
              ownerUserId: session.userId,
              flatId: session.flatId!,
            },
          });
          if (!owned) throw new Error("INVALID_ATTACHMENT");
        }

        const flatRow = await tx.flat.findUnique({ where: { id: session.flatId! } });
        if (!flatRow) throw new Error("FLAT_NOT_FOUND");

        const created = await tx.feedbackTicket.create({
          data: {
            id: ticketId,
            ticketCode,
            flatId: session.flatId!,
            authorId: session.userId,
            source: "WEB",
            category: body.category,
            urgency: body.urgency,
            description: cleanDescription,
            attachmentFileId: body.attachmentFileId ?? null,
            status: "OPEN",
            whatsappSyncStatus: "PENDING",
          },
        });

        return { ticket: created, flat: flatRow };
      }
    );

    await writeAuditLog({
      actorId: session.userId,
      role: session.role,
      action: "FEEDBACK_CREATED_WEB",
      targetResource: `feedback_ticket:${ticket.id}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { ticketCode, category: body.category, urgency: body.urgency },
    });

    const syncResult = await enqueueAndDispatchFeedbackToWhatsApp(
      {
        ticketId: ticket.id,
        ticketCode: ticket.ticketCode,
        buildingNo: flat.buildingNo,
        wing: flat.wing,
        flatNumber: flat.flatNumber,
        category: ticket.category,
        urgency: ticket.urgency,
        description: ticket.description,
        hasAttachment: Boolean(ticket.attachmentFileId),
      },
      {
        actorId: session.userId,
        role: session.role,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      }
    );

    return NextResponse.json(
      {
        ticket: {
          ...ticket,
          whatsappSyncStatus: syncResult.syncStatus,
        },
        whatsappSync: syncResult,
      },
      { status: 201 }
    );
  },
  {
    allowedRoles: RESIDENT_PORTAL_ROLES,
    rateLimit: RATE_LIMIT_POLICIES.PUBLIC_FORM,
    schema: createResidentFeedbackSchema,
  }
);

export async function POST(req: NextRequest) {
  // Authenticated portal submissions carry __Host-ashiana_access + x-csrf-token
  const hasResidentSession = Boolean(req.cookies.get(ACCESS_COOKIE_NAME)?.value && req.headers.get("x-csrf-token"));
  if (hasResidentSession) {
    return residentPostHandler(req);
  }

  // Public "Get In Touch" feedback submission (Turnstile + Honeypot + Email + WhatsAppNotifier)
  const originHeader = req.headers.get("origin");
  const serverOrigin = req.nextUrl.origin;
  const allowedOrigin = resolveCorsOrigin(originHeader, serverOrigin);
  if (!allowedOrigin) {
    return NextResponse.json({ ok: false, error: "CORS origin not permitted." }, { status: 403 });
  }
  const corsHeaders = buildCorsHeaders(allowedOrigin);

  const meta = getRequestClientMeta(req);
  let rawJson: unknown;
  try {
    rawJson = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Malformed JSON request body." },
      { status: 400, headers: corsHeaders }
    );
  }

  try {
    const outcome = await processPublicFeedbackSubmission(rawJson, {
      ipAddress: meta.ipAddress,
      origin: originHeader,
      serverOrigin,
    });

    return NextResponse.json(outcome.body, {
      status: outcome.status,
      headers: outcome.headers ?? corsHeaders,
    });
  } catch (err) {
    console.error("[PUBLIC_FEEDBACK_UNEXPECTED_ERROR]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json(
      {
        ok: false,
        error: "Unable to deliver feedback right now. Please email committee@ashianasociety.com directly.",
      },
      { status: 500, headers: corsHeaders }
    );
  }
}

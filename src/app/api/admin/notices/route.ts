import { NextResponse } from "next/server";
import { z } from "zod";
import { withRlsContext } from "@/lib/db/prisma";
import { writeAuditLog } from "@/lib/security/audit";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { sanitizePlainText, sanitizeRichText } from "@/lib/security/sanitize";
import { generateUuidV7, uuidSchema } from "@/lib/security/uuid";
import { COMMITTEE_ROLES, withAuth } from "@/lib/security/with-auth";

const createNoticeSchema = z
  .object({
    title: z.string().trim().min(4).max(180),
    summary: z.string().trim().min(10).max(400),
    content: z.string().trim().min(10).max(10000),
    category: z.enum(["SGBM", "AGM", "MAINTENANCE", "SECURITY", "BYLAWS", "GENERAL"]),
    classification: z.enum(["PUBLIC_CIRCULAR", "RESIDENT_ONLY", "COMMITTEE_ONLY"]),
    isPinned: z.boolean().default(false),
    attachmentFileId: uuidSchema.optional(),
  })
  .strict();

export const GET = withAuth(
  async ({ session }) => {
    const notices = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.notice.findMany({
          orderBy: { publishedAt: "desc" },
          take: 50,
        });
      }
    );
    return NextResponse.json({ notices });
  },
  {
    allowedRoles: COMMITTEE_ROLES,
    requireMfa: true,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
  }
);

export const POST = withAuth(
  async ({ session, body, meta }) => {
    const id = generateUuidV7();
    const cleanTitle = sanitizePlainText(body.title);
    const slugBase = cleanTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60);
    const slug = `${slugBase}-${id.slice(0, 8)}`;

    const notice = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.notice.create({
          data: {
            id,
            title: cleanTitle,
            slug,
            summary: sanitizePlainText(body.summary),
            contentSanitized: sanitizeRichText(body.content),
            category: body.category,
            classification: body.classification,
            publishedById: session.userId,
            attachmentFileId: body.attachmentFileId ?? null,
            isPinned: body.isPinned,
          },
        });
      }
    );

    await writeAuditLog({
      actorId: session.userId,
      role: session.role,
      action: "NOTICE_PUBLISHED",
      targetResource: `notice:${notice.id}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { classification: body.classification, category: body.category },
    });

    return NextResponse.json({ notice }, { status: 201 });
  },
  {
    allowedRoles: COMMITTEE_ROLES,
    requireMfa: true,
    rateLimit: RATE_LIMIT_POLICIES.PUBLIC_FORM,
    schema: createNoticeSchema,
  }
);

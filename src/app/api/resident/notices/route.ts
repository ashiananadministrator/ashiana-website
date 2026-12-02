import { NextResponse } from "next/server";
import { withRlsContext } from "@/lib/db/prisma";
import { createSignedFileUrl } from "@/lib/security/files";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { RESIDENT_PORTAL_ROLES, withAuth } from "@/lib/security/with-auth";

export const GET = withAuth(
  async ({ session }) => {
    const notices = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.notice.findMany({
          where: {
            classification: { in: ["PUBLIC_CIRCULAR", "RESIDENT_ONLY"] },
          },
          orderBy: [{ isPinned: "desc" }, { publishedAt: "desc" }],
          take: 50,
          include: {
            attachmentFile: {
              select: { id: true, originalName: true, mimeType: true, sizeBytes: true },
            },
          },
        });
      }
    );

    const payload = notices.map((n) => ({
      id: n.id,
      title: n.title,
      slug: n.slug,
      summary: n.summary,
      contentSanitized: n.contentSanitized,
      category: n.category,
      classification: n.classification,
      isPinned: n.isPinned,
      publishedAt: n.publishedAt,
      attachment: n.attachmentFile
        ? {
            fileId: n.attachmentFile.id,
            originalName: n.attachmentFile.originalName,
            mimeType: n.attachmentFile.mimeType,
            sizeBytes: n.attachmentFile.sizeBytes,
            signedUrl: createSignedFileUrl(n.attachmentFile.id, session.userId, 60),
          }
        : null,
    }));

    return NextResponse.json({ notices: payload });
  },
  {
    allowedRoles: RESIDENT_PORTAL_ROLES,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
  }
);

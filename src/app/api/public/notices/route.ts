import { NextResponse } from "next/server";
import { withRlsContext } from "@/lib/db/prisma";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { withAuth } from "@/lib/security/with-auth";

export const GET = withAuth(
  async () => {
    const [circulars, publicUpdates] = await withRlsContext(
      { role: "ANONYMOUS" },
      async (tx) => {
        const notices = await tx.notice.findMany({
          where: { classification: "PUBLIC_CIRCULAR" },
          orderBy: [{ isPinned: "desc" }, { publishedAt: "desc" }],
          take: 20,
          select: {
            id: true,
            title: true,
            slug: true,
            summary: true,
            category: true,
            isPinned: true,
            publishedAt: true,
          },
        });

        // Public society-wide resolved feedback notices with ZERO resident PII
        const feedback = await tx.feedbackTicket.findMany({
          where: { isPublicToSociety: true },
          orderBy: { updatedAt: "desc" },
          take: 10,
          select: {
            ticketCode: true,
            category: true,
            status: true,
            description: true,
            updatedAt: true,
            comments: {
              where: { isCommitteeNote: true },
              orderBy: { createdAt: "desc" },
              take: 1,
              select: { body: true, createdAt: true },
            },
          },
        });

        return [notices, feedback] as const;
      }
    );

    return NextResponse.json({ circulars, publicUpdates });
  },
  {
    allowUnauthenticated: true,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
  }
);

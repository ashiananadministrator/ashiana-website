import { NextResponse } from "next/server";
import { withRlsContext } from "@/lib/db/prisma";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { COMMITTEE_ROLES, withAuth } from "@/lib/security/with-auth";

export const GET = withAuth(
  async ({ session }) => {
    const logs = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.auditLog.findMany({
          orderBy: { timestamp: "desc" },
          take: 100,
        });
      }
    );
    return NextResponse.json({ logs });
  },
  {
    allowedRoles: COMMITTEE_ROLES,
    requireMfa: true,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
  }
);

import { NextResponse } from "next/server";
import { withRlsContext } from "@/lib/db/prisma";
import { writeAuditLog } from "@/lib/security/audit";
import { sha256Hex } from "@/lib/security/crypto";
import { REFRESH_COOKIE_NAME } from "@/lib/security/tokens";
import { clearSessionCookies, withAuth } from "@/lib/security/with-auth";

export const POST = withAuth(
  async ({ req, session, meta }) => {
    const rawRefresh = req.cookies.get(REFRESH_COOKIE_NAME)?.value;

    if (rawRefresh) {
      const tokenHash = sha256Hex(rawRefresh);
      await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
        const tokenRow = await tx.refreshToken.findUnique({ where: { tokenHash } });
        if (tokenRow) {
          await tx.refreshToken.updateMany({
            where: { familyId: tokenRow.familyId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }
      });
    }

    if (session.userId) {
      await writeAuditLog({
        actorId: session.userId,
        role: session.role,
        action: "AUTH_LOGOUT",
        targetResource: `user:${session.userId}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    }

    const res = NextResponse.json({ loggedOut: true });
    clearSessionCookies(res);
    return res;
  },
  {
    allowUnauthenticated: true,
    requireMfa: false,
  }
);

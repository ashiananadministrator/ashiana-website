import { NextResponse } from "next/server";
import { withRlsContext } from "@/lib/db/prisma";
import { maskEmail, maskPhoneNumber } from "@/lib/security/crypto";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { COMMITTEE_ROLES, withAuth } from "@/lib/security/with-auth";

export const GET = withAuth(
  async ({ session }) => {
    const users = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.user.findMany({
          orderBy: [{ role: "asc" }, { fullName: "asc" }],
          include: {
            flat: {
              select: { id: true, buildingNo: true, wing: true, flatNumber: true, floor: true, areaSqFt: true },
            },
          },
        });
      }
    );

    return NextResponse.json({
      residents: users.map((u) => ({
        id: u.id,
        fullName: u.fullName,
        role: u.role,
        status: u.status,
        emailMasked: maskEmail(u.email),
        phoneMasked: maskPhoneNumber(u.phoneNumber),
        mfaEnabled: u.mfaEnabled,
        mfaMethod: u.mfaMethod,
        flat: u.flat,
      })),
    });
  },
  {
    allowedRoles: COMMITTEE_ROLES,
    requireMfa: true,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
  }
);

import { NextResponse } from "next/server";
import { withRlsContext } from "@/lib/db/prisma";
import { maskEmail, maskPhoneNumber } from "@/lib/security/crypto";
import { withAuth } from "@/lib/security/with-auth";

export const GET = withAuth(
  async ({ session }) => {
    const user = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.user.findUnique({
          where: { id: session.userId },
          include: { flat: true },
        });
      }
    );

    if (!user) {
      return NextResponse.json({ error: "User not found." }, { status: 404 });
    }

    return NextResponse.json({
      user: {
        id: user.id,
        fullName: user.fullName,
        emailMasked: maskEmail(user.email),
        phoneMasked: maskPhoneNumber(user.phoneNumber),
        role: user.role,
        mfaEnabled: user.mfaEnabled,
        mfaMethod: user.mfaMethod,
        mfaVerified: session.mfaVerified,
        flat: user.flat
          ? {
              id: user.flat.id,
              buildingNo: user.flat.buildingNo,
              wing: user.flat.wing,
              flatNumber: user.flat.flatNumber,
            }
          : null,
      },
    });
  },
  { requireMfa: false }
);

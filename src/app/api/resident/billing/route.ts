import { NextResponse } from "next/server";
import { withRlsContext } from "@/lib/db/prisma";
import { createSignedFileUrl } from "@/lib/security/files";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { RESIDENT_PORTAL_ROLES, withAuth } from "@/lib/security/with-auth";

export const GET = withAuth(
  async ({ session }) => {
    if (!session.flatId) {
      return NextResponse.json({ error: "No flat associated with account." }, { status: 400 });
    }

    // Explicit zero-IDOR filter: WHERE flat_id = session.flatId
    const bills = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.maintenanceBill.findMany({
          where: { flatId: session.flatId! },
          orderBy: { billingMonth: "desc" },
          include: {
            flat: {
              select: { buildingNo: true, wing: true, flatNumber: true },
            },
          },
        });
      }
    );

    return NextResponse.json({
      bills: bills.map((b) => ({
        id: b.id,
        billNumber: b.billNumber,
        billingMonth: b.billingMonth,
        flatLabel: `Bldg ${b.flat.buildingNo} (${b.flat.wing}) • Flat ${b.flat.flatNumber}`,
        baseCharge: b.baseCharge,
        sinkingFund: b.sinkingFund,
        waterCharge: b.waterCharge,
        parkingCharge: b.parkingCharge,
        penalty: b.penalty,
        totalAmount: b.totalAmount,
        status: b.status,
        dueDate: b.dueDate,
        paidAt: b.paidAt,
        paymentRef: b.paymentRef,
        receiptSignedUrl: b.receiptFileId
          ? createSignedFileUrl(b.receiptFileId, session.userId, 60)
          : null,
      })),
    });
  },
  {
    allowedRoles: RESIDENT_PORTAL_ROLES,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
  }
);

import { NextResponse } from "next/server";
import { z } from "zod";
import { withRlsContext } from "@/lib/db/prisma";
import { writeAuditLog } from "@/lib/security/audit";
import { sanitizeCsvCell } from "@/lib/security/crypto";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { generateTicketCode } from "@/lib/security/ticket-code";
import { generateUuidV7, uuidSchema } from "@/lib/security/uuid";
import { FINANCE_ROLES, withAuth } from "@/lib/security/with-auth";

const billingActionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("CREATE_BILL"),
      flatId: uuidSchema,
      billingMonth: z.string().regex(/^\d{4}-\d{2}$/),
      baseCharge: z.number().int().min(0).max(500_000),
      sinkingFund: z.number().int().min(0).max(500_000),
      waterCharge: z.number().int().min(0).max(100_000),
      parkingCharge: z.number().int().min(0).max(100_000),
      penalty: z.number().int().min(0).max(100_000).default(0),
      dueDate: z.string().datetime(),
    })
    .strict(),
  z
    .object({
      action: z.literal("MARK_PAID"),
      billId: uuidSchema,
      paymentRef: z.string().trim().min(3).max(80),
      receiptFileId: uuidSchema.optional(),
    })
    .strict(),
]);

export const GET = withAuth(
  async ({ req, session, meta }) => {
    const format = req.nextUrl.searchParams.get("format");

    const bills = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.maintenanceBill.findMany({
          orderBy: [{ billingMonth: "desc" }, { createdAt: "desc" }],
          take: 200,
          include: {
            flat: { select: { buildingNo: true, wing: true, flatNumber: true, ownerName: true } },
          },
        });
      }
    );

    if (format === "csv") {
      await writeAuditLog({
        actorId: session.userId,
        role: session.role,
        action: "LEDGER_EXPORTED",
        targetResource: "maintenance_bills:csv",
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { rowCount: bills.length },
      });

      const header = [
        "BillNumber",
        "Building",
        "Wing",
        "FlatNumber",
        "BillingMonth",
        "TotalINR",
        "Status",
        "DueDate",
        "PaidAt",
        "PaymentRef",
      ]
        .map(sanitizeCsvCell)
        .join(",");

      const rows = bills.map((b) =>
        [
          b.billNumber,
          b.flat.buildingNo,
          b.flat.wing,
          b.flat.flatNumber,
          b.billingMonth,
          b.totalAmount,
          b.status,
          b.dueDate.toISOString().slice(0, 10),
          b.paidAt ? b.paidAt.toISOString().slice(0, 10) : "",
          b.paymentRef ?? "",
        ]
          .map(sanitizeCsvCell)
          .join(",")
      );

      const csv = [header, ...rows].join("\n");
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="ashiana-ledger-${new Date().toISOString().slice(0, 10)}.csv"`,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, no-store",
        },
      });
    }

    return NextResponse.json({ bills });
  },
  {
    allowedRoles: FINANCE_ROLES,
    requireMfa: true,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
  }
);

export const POST = withAuth(
  async ({ session, body, meta }) => {
    if (body.action === "CREATE_BILL") {
      const penalty = body.penalty ?? 0;
      const totalAmount =
        body.baseCharge +
        body.sinkingFund +
        body.waterCharge +
        body.parkingCharge +
        penalty;
      const billNumber = generateTicketCode("BILL");

      const bill = await withRlsContext(
        { userId: session.userId, role: session.role, flatId: session.flatId },
        async (tx) => {
          return tx.maintenanceBill.create({
            data: {
              id: generateUuidV7(),
              billNumber,
              flatId: body.flatId,
              billingMonth: body.billingMonth,
              baseCharge: body.baseCharge,
              sinkingFund: body.sinkingFund,
              waterCharge: body.waterCharge,
              parkingCharge: body.parkingCharge,
              penalty,
              totalAmount,
              dueDate: new Date(body.dueDate),
            },
          });
        }
      );

      await writeAuditLog({
        actorId: session.userId,
        role: session.role,
        action: "BILL_CREATED",
        targetResource: `maintenance_bill:${bill.id}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { billNumber, flatId: body.flatId, totalAmount },
      });

      return NextResponse.json({ bill }, { status: 201 });
    }

    const updated = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.maintenanceBill.update({
          where: { id: body.billId },
          data: {
            status: "PAID",
            paidAt: new Date(),
            paymentRef: sanitizePlainText(body.paymentRef),
            receiptFileId: body.receiptFileId ?? undefined,
          },
        });
      }
    );

    await writeAuditLog({
      actorId: session.userId,
      role: session.role,
      action: "BILL_UPDATED",
      targetResource: `maintenance_bill:${updated.id}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { status: "PAID", paymentRef: updated.paymentRef },
    });

    return NextResponse.json({ bill: updated });
  },
  {
    allowedRoles: FINANCE_ROLES,
    requireMfa: true,
    rateLimit: RATE_LIMIT_POLICIES.PUBLIC_FORM,
    schema: billingActionSchema,
  }
);

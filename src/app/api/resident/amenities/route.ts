import { NextResponse } from "next/server";
import { z } from "zod";
import { withRlsContext } from "@/lib/db/prisma";
import { writeAuditLog } from "@/lib/security/audit";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { generateUuidV7, uuidSchema } from "@/lib/security/uuid";
import { RESIDENT_PORTAL_ROLES, withAuth } from "@/lib/security/with-auth";

const createBookingSchema = z
  .object({
    amenity: z.enum(["CLUBHOUSE", "GUEST_PARKING", "COMMUNITY_HALL"]),
    startTime: z.string().datetime(),
    endTime: z.string().datetime(),
    purpose: z.string().trim().min(4).max(200),
    guestCount: z.number().int().min(1).max(150),
  })
  .strict();

const cancelBookingSchema = z
  .object({
    bookingId: uuidSchema,
  })
  .strict();

const MAX_ACTIVE_BOOKINGS_PER_FLAT = 2;

export const GET = withAuth(
  async ({ session }) => {
    if (!session.flatId) {
      return NextResponse.json({ error: "No flat associated with account." }, { status: 400 });
    }

    const bookings = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        return tx.amenityBooking.findMany({
          where: {
            OR: [
              { flatId: session.flatId! },
              { status: "CONFIRMED", endTime: { gte: new Date() } },
            ],
          },
          orderBy: { startTime: "asc" },
          take: 50,
          select: {
            id: true,
            amenity: true,
            flatId: true,
            startTime: true,
            endTime: true,
            status: true,
            purposeSanitized: true,
            guestCount: true,
          },
        });
      }
    );

    return NextResponse.json({
      bookings: bookings.map((b) => {
        const isOwn = b.flatId === session.flatId;
        return {
          id: b.id,
          amenity: b.amenity,
          startTime: b.startTime,
          endTime: b.endTime,
          status: b.status,
          isOwnFlat: isOwn,
          // Mask other flats' booking purpose for privacy
          purpose: isOwn ? b.purposeSanitized : "Reserved",
          guestCount: isOwn ? b.guestCount : null,
        };
      }),
    });
  },
  {
    allowedRoles: RESIDENT_PORTAL_ROLES,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
  }
);

export const POST = withAuth(
  async ({ session, body, meta }) => {
    if (!session.flatId) {
      return NextResponse.json({ error: "No flat associated with account." }, { status: 400 });
    }

    const start = new Date(body.startTime);
    const end = new Date(body.endTime);
    const now = new Date();

    if (start <= now || end <= start) {
      return NextResponse.json({ error: "Booking window must be valid and in the future." }, { status: 400 });
    }
    const durationHours = (end.getTime() - start.getTime()) / (1000 * 60 * 60);
    if (durationHours > 12) {
      return NextResponse.json({ error: "Maximum booking duration is 12 hours." }, { status: 400 });
    }

    const cleanPurpose = sanitizePlainText(body.purpose);

    try {
      const booking = await withRlsContext(
        { userId: session.userId, role: session.role, flatId: session.flatId },
        async (tx) => {
          // Enforce per-flat quota atomically
          const activeCount = await tx.amenityBooking.count({
            where: {
              flatId: session.flatId!,
              status: "CONFIRMED",
              endTime: { gte: now },
            },
          });

          if (activeCount >= MAX_ACTIVE_BOOKINGS_PER_FLAT) {
            throw new Error("QUOTA_EXCEEDED");
          }

          // Server-side double-booking overlap check (backed by PostgreSQL trigger)
          const conflict = await tx.amenityBooking.findFirst({
            where: {
              amenity: body.amenity,
              status: "CONFIRMED",
              startTime: { lt: end },
              endTime: { gt: start },
            },
          });

          if (conflict) {
            throw new Error("BOOKING_CONFLICT");
          }

          return tx.amenityBooking.create({
            data: {
              id: generateUuidV7(),
              amenity: body.amenity,
              flatId: session.flatId!,
              bookedById: session.userId,
              startTime: start,
              endTime: end,
              purposeSanitized: cleanPurpose,
              guestCount: body.guestCount,
              status: "CONFIRMED",
            },
          });
        }
      );

      await writeAuditLog({
        actorId: session.userId,
        role: session.role,
        action: "AMENITY_BOOKED",
        targetResource: `amenity_booking:${booking.id}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { amenity: body.amenity, startTime: start.toISOString() },
      });

      return NextResponse.json({ booking }, { status: 201 });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("QUOTA_EXCEEDED")) {
        return NextResponse.json(
          { error: `Flat quota reached (maximum ${MAX_ACTIVE_BOOKINGS_PER_FLAT} upcoming bookings).` },
          { status: 409 }
        );
      }
      if (msg.includes("BOOKING_CONFLICT")) {
        return NextResponse.json(
          { error: "Selected time slot overlaps with an existing booking." },
          { status: 409 }
        );
      }
      throw err;
    }
  },
  {
    allowedRoles: RESIDENT_PORTAL_ROLES,
    rateLimit: RATE_LIMIT_POLICIES.PUBLIC_FORM,
    schema: createBookingSchema,
  }
);

export const DELETE = withAuth(
  async ({ session, body }) => {
    if (!session.flatId) {
      return NextResponse.json({ error: "No flat associated with account." }, { status: 400 });
    }

    const updated = await withRlsContext(
      { userId: session.userId, role: session.role, flatId: session.flatId },
      async (tx) => {
        const existing = await tx.amenityBooking.findFirst({
          where: { id: body.bookingId, flatId: session.flatId! },
        });
        if (!existing) return null;
        return tx.amenityBooking.update({
          where: { id: existing.id },
          data: { status: "CANCELLED" },
        });
      }
    );

    if (!updated) {
      return NextResponse.json({ error: "Booking not found." }, { status: 404 });
    }

    return NextResponse.json({ booking: updated });
  },
  {
    allowedRoles: RESIDENT_PORTAL_ROLES,
    rateLimit: RATE_LIMIT_POLICIES.API_GENERAL,
    schema: cancelBookingSchema,
  }
);

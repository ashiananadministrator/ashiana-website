import { NextResponse } from "next/server";
import { z } from "zod";
import { withRlsContext } from "@/lib/db/prisma";
import { maskPhoneNumber, sha256Hex } from "@/lib/security/crypto";
import { RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { verifyPublicBotProtection } from "@/lib/security/turnstile";
import { generateUuidV7 } from "@/lib/security/uuid";
import { withAuth } from "@/lib/security/with-auth";

const inquirySchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(160),
    phone: z.string().trim().min(10).max(20),
    inquiryType: z.enum(["GENERAL", "VISITOR_PRE_REG", "REDEVELOPMENT"]),
    targetFlatNumber: z.string().trim().max(20).optional(),
    message: z.string().trim().min(10).max(1500),
    turnstileToken: z.string().max(4096).optional(),
    websiteUrl: z.string().max(200).optional(), // Honeypot field
  })
  .strict();

export const POST = withAuth(
  async ({ body, meta }) => {
    const botCheck = await verifyPublicBotProtection({
      turnstileToken: body.turnstileToken,
      honeypot: body.websiteUrl,
      remoteIp: meta.ipAddress,
    });

    if (!botCheck.ok) {
      return NextResponse.json(
        { error: "Bot verification failed. Please complete the human challenge." },
        { status: 400 }
      );
    }

    const cleanName = sanitizePlainText(body.name);
    const cleanMessage = sanitizePlainText(body.message);
    const cleanTargetFlat = body.targetFlatNumber
      ? sanitizePlainText(body.targetFlatNumber)
      : null;

    await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
      await tx.publicInquiry.create({
        data: {
          id: generateUuidV7(),
          name: cleanName,
          email: body.email.toLowerCase(),
          phoneMasked: maskPhoneNumber(body.phone),
          inquiryType: body.inquiryType,
          targetFlatNumber: cleanTargetFlat,
          messageSanitized: cleanMessage,
          ipHash: sha256Hex(meta.ipAddress),
        },
      });
    });

    return NextResponse.json(
      {
        submitted: true,
        message: "Thank you. Your inquiry has been securely logged for the Managing Committee.",
      },
      { status: 201 }
    );
  },
  {
    allowUnauthenticated: true,
    skipCsrf: true,
    rateLimit: RATE_LIMIT_POLICIES.PUBLIC_FORM,
    schema: inquirySchema,
  }
);

import { z } from "zod";
import { sendCommitteeFeedbackEmail, type EmailSendResult } from "@/lib/notifications/email";
import { logFeedbackToGoogleSheet } from "@/lib/notifications/google-sheets";
import {
  isFeedbackMobileOtpRequired,
  verifyMobileVerifiedToken,
} from "@/lib/notifications/mobile-otp";
import {
  createWhatsAppNotifier,
  formatCommitteeFeedbackWhatsAppText,
  formatIstTimestamp,
  sendWhatsAppWithRetry,
  type WhatsAppNotifier,
  type WhatsAppSendResult,
} from "@/lib/notifications/whatsapp";
import { isValidPublicEmail, normalizeIndianPhoneE164 } from "@/lib/security/crypto";
import { checkRateLimit, RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { sanitizePlainText } from "@/lib/security/sanitize";
import { verifyPublicBotProtection } from "@/lib/security/turnstile";

export const ALLOWED_FEEDBACK_ORIGINS = new Set<string>([
  "https://ashianasociety.com",
  "https://www.ashianasociety.com",
  "https://ashiananadministrator.github.io",
]);

function normalizeOrigin(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed).origin;
  } catch {
    return null;
  }
}

export function resolveCorsOrigin(
  originHeader: string | null,
  serverOrigin?: string | null
): string | null {
  if (!originHeader) {
    return "https://ashianasociety.com";
  }

  const normalizedIncoming = normalizeOrigin(originHeader);
  if (!normalizedIncoming) {
    return null;
  }

  if (ALLOWED_FEEDBACK_ORIGINS.has(normalizedIncoming)) {
    return normalizedIncoming;
  }

  const normalizedServer = normalizeOrigin(serverOrigin);
  if (normalizedServer && normalizedIncoming === normalizedServer) {
    return normalizedIncoming;
  }

  const configuredAppOrigin = normalizeOrigin(process.env.APP_ORIGIN);
  if (configuredAppOrigin && normalizedIncoming === configuredAppOrigin) {
    return normalizedIncoming;
  }

  const vercelOrigin = process.env.VERCEL_URL
    ? normalizeOrigin(`https://${process.env.VERCEL_URL}`)
    : null;
  if (vercelOrigin && normalizedIncoming === vercelOrigin) {
    return normalizedIncoming;
  }

  const extraOrigins = (process.env.FEEDBACK_ALLOWED_ORIGINS || "")
    .split(",")
    .map((entry) => normalizeOrigin(entry))
    .filter((entry): entry is string => Boolean(entry));
  if (extraOrigins.includes(normalizedIncoming)) {
    return normalizedIncoming;
  }

  if (process.env.NODE_ENV !== "production") {
    if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalizedIncoming)) {
      return normalizedIncoming;
    }
  }
  return null;
}

export function buildCorsHeaders(allowedOrigin: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

export const publicFeedbackSchema = z
  .object({
    name: z.string().trim().min(2, "Name is required (min 2 characters).").max(100),
    flat: z.string().trim().min(2, "Building Number / Room Number is required.").max(40),
    mobile: z
      .string()
      .trim()
      .min(10, "Please enter a valid 10-digit Indian or E.164 mobile number.")
      .max(20)
      .refine(
        (v) => normalizeIndianPhoneE164(v) !== null,
        "Please enter a valid 10-digit Indian or E.164 mobile number."
      ),
    email: z
      .string()
      .trim()
      .min(5, "Please enter a valid email address.")
      .max(160)
      .refine((v) => isValidPublicEmail(v), "Invalid email address."),
    subject: z.string().trim().max(140).optional().default(""),
    message: z.string().trim().min(5, "Message must be at least 5 characters.").max(1000),
    consent: z.literal(true, {
      errorMap: () => ({ message: "Consent is required to share feedback with the Managing Committee." }),
    }),
    turnstileToken: z.string().trim().min(1, "Captcha verification is required.").max(4096),
    mobileVerificationToken: z.string().trim().max(2048).optional().default(""),
    websiteUrl: z.string().max(200).optional().default(""), // Honeypot
  })
  .strict();

export interface PublicFeedbackDeps {
  emailSender?: typeof sendCommitteeFeedbackEmail;
  whatsappNotifier?: WhatsAppNotifier;
  sheetsLogger?: typeof logFeedbackToGoogleSheet;
  botVerifier?: typeof verifyPublicBotProtection;
  rateLimiter?: typeof checkRateLimit;
  requireMobileOtp?: boolean;
  retryDelayMs?: number;
}

export interface PublicFeedbackOutcome {
  status: number;
  headers?: Record<string, string>;
  body: Record<string, unknown>;
}

export async function processPublicFeedbackSubmission(
  rawBody: unknown,
  context: { ipAddress: string; origin: string | null; serverOrigin?: string | null },
  deps: PublicFeedbackDeps = {}
): Promise<PublicFeedbackOutcome> {
  const allowedOrigin = resolveCorsOrigin(context.origin, context.serverOrigin);
  if (!allowedOrigin) {
    return {
      status: 403,
      body: { ok: false, error: "CORS origin not permitted." },
    };
  }
  const corsHeaders = buildCorsHeaders(allowedOrigin);

  // Validate input strictly
  const parsed = publicFeedbackSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      headers: corsHeaders,
      body: {
        ok: false,
        error: "Please check your feedback form fields.",
        details: parsed.error.flatten().fieldErrors,
      },
    };
  }
  const input = parsed.data;

  // Verify honeypot & Turnstile/hCaptcha BEFORE rate-limit/sending or right with IP check
  const botCheck = await (deps.botVerifier ?? verifyPublicBotProtection)({
    turnstileToken: input.turnstileToken,
    honeypot: input.websiteUrl,
    remoteIp: context.ipAddress,
  });
  if (!botCheck.ok) {
    const isNotConfigured = botCheck.reason === "CAPTCHA_NOT_CONFIGURED";
    return {
      status: isNotConfigured ? 503 : 400,
      headers: corsHeaders,
      body: {
        ok: false,
        code: botCheck.reason ?? "CAPTCHA_VERIFICATION_FAILED",
        error: isNotConfigured
          ? "Human verification is not fully configured on the feedback server yet. Please email committee@ashianasociety.com directly."
          : "Captcha verification failed. Please retry.",
      },
    };
  }

  // Dual rate limit per IP: 1 per 30s AND 3 per hour
  const rl = deps.rateLimiter ?? checkRateLimit;
  const cooldown = await rl(`pub_fb_30s:${context.ipAddress}`, RATE_LIMIT_POLICIES.PUBLIC_FEEDBACK_COOLDOWN);
  if (!cooldown.allowed) {
    return {
      status: 429,
      headers: { ...corsHeaders, "Retry-After": String(cooldown.retryAfterSeconds) },
      body: { ok: false, error: "Please wait 30 seconds before sending another message." },
    };
  }

  const hourly = await rl(`pub_fb_hr:${context.ipAddress}`, RATE_LIMIT_POLICIES.PUBLIC_FEEDBACK_HOURLY);
  if (!hourly.allowed) {
    return {
      status: 429,
      headers: { ...corsHeaders, "Retry-After": String(hourly.retryAfterSeconds) },
      body: { ok: false, error: "Rate limit exceeded (max 3 feedback submissions per hour)." },
    };
  }

  // Sanitize all fields (strip HTML & control characters)
  const cleanName = sanitizePlainText(input.name);
  const cleanFlat = sanitizePlainText(input.flat);
  const normalizedPhone = normalizeIndianPhoneE164(sanitizePlainText(input.mobile));
  const cleanMobile = normalizedPhone ?? sanitizePlainText(input.mobile);
  const cleanEmail = sanitizePlainText(input.email).toLowerCase();
  const cleanSubject = sanitizePlainText(input.subject);
  const cleanMessage = sanitizePlainText(input.message);

  if (
    cleanName.length < 2 ||
    cleanFlat.length < 2 ||
    !normalizedPhone ||
    !isValidPublicEmail(cleanEmail) ||
    cleanMessage.length < 5
  ) {
    return {
      status: 400,
      headers: corsHeaders,
      body: { ok: false, error: "Name, Building/Room number, mobile, email, or message is invalid." },
    };
  }

  const otpRequired = deps.requireMobileOtp ?? isFeedbackMobileOtpRequired();
  if (otpRequired || input.mobileVerificationToken.trim().length > 0) {
    const otpCheck = verifyMobileVerifiedToken(input.mobileVerificationToken, cleanMobile);
    if (!otpCheck.ok) {
      return {
        status: otpCheck.errorCode === "MOBILE_OTP_REQUIRED" ? 400 : 401,
        headers: corsHeaders,
        body: {
          ok: false,
          code: otpCheck.errorCode ?? "MOBILE_OTP_REQUIRED",
          error:
            otpCheck.errorCode === "MOBILE_OTP_PHONE_MISMATCH"
              ? "Verified OTP does not match the mobile number entered. Please verify again."
              : "Please verify your mobile number with SMS OTP before sending feedback.",
        },
      };
    }
  }

  const timestampIst = formatIstTimestamp();
  const sheetsLogger = deps.sheetsLogger ?? logFeedbackToGoogleSheet;
  const sheetResult = await sheetsLogger({
    name: cleanName,
    buildingRoom: cleanFlat,
    mobile: cleanMobile,
    email: cleanEmail,
    subject: cleanSubject || `Feedback from ${cleanFlat}`,
    message: cleanMessage,
    timestampIst,
    source: "ashianasociety.com/api",
  });

  const referenceNumber = sheetResult.referenceNumber;
  const feedbackNumber = sheetResult.feedbackNumber;

  const whatsAppText = formatCommitteeFeedbackWhatsAppText({
    referenceNumber,
    name: cleanName,
    flat: cleanFlat,
    mobile: cleanMobile,
    subject: cleanSubject || undefined,
    message: cleanMessage,
    timestampIst,
  });

  const emailSender = deps.emailSender ?? sendCommitteeFeedbackEmail;
  const waNotifier = deps.whatsappNotifier ?? createWhatsAppNotifier();

  const [emailResult, whatsappResult]: [
    EmailSendResult,
    WhatsAppSendResult & { attempts: number },
  ] = await Promise.all([
    emailSender({
      referenceNumber,
      feedbackNumber,
      name: cleanName,
      flat: cleanFlat,
      mobile: cleanMobile,
      email: cleanEmail,
      subject: cleanSubject || undefined,
      message: cleanMessage,
      timestampIst,
    }),
    sendWhatsAppWithRetry(waNotifier, whatsAppText, {
      maxAttempts: 3,
      baseDelayMs: deps.retryDelayMs ?? 500,
    }),
  ]);

  if (!emailResult.ok || !whatsappResult.ok) {
    // Log strictly error codes without any visitor PII
    console.error("[PUBLIC_FEEDBACK_CHANNEL_FAILURE]", {
      emailOk: emailResult.ok,
      emailError: emailResult.errorCode ?? null,
      whatsappOk: whatsappResult.ok,
      whatsappError: whatsappResult.errorCode ?? null,
      whatsappAttempts: whatsappResult.attempts,
    });
  }

  if (!emailResult.ok && !whatsappResult.ok) {
    const notConfigured =
      emailResult.errorCode === "EMAIL_PROVIDER_NOT_CONFIGURED" &&
      (whatsappResult.errorCode === "CLOUD_NOT_CONFIGURED" ||
        whatsappResult.errorCode === "BAILEYS_NOT_CONFIGURED");
    return {
      status: notConfigured ? 503 : 502,
      headers: corsHeaders,
      body: {
        ok: false,
        code: notConfigured ? "DELIVERY_NOT_CONFIGURED" : "DELIVERY_FAILED",
        error: notConfigured
          ? "Automated email/WhatsApp relay is not configured on the feedback server yet. Please email committee@ashianasociety.com directly."
          : "Unable to deliver feedback right now. Please email committee@ashianasociety.com directly.",
        channels: {
          email: { sent: false, code: emailResult.errorCode ?? "FAILED" },
          whatsapp: { sent: false, code: whatsappResult.errorCode ?? "FAILED" },
        },
      },
    };
  }

  const whatsappNotConfigured =
    whatsappResult.errorCode === "CLOUD_NOT_CONFIGURED" ||
    whatsappResult.errorCode === "BAILEYS_NOT_CONFIGURED";

  return {
    status: 200,
    headers: corsHeaders,
    body: {
      ok: true,
      referenceNumber,
      feedbackNumber,
      ...(sheetResult.loggedToSheet
        ? { feedbackCount: Number.parseInt(feedbackNumber, 10) || undefined }
        : {}),
      senderCopySent: Boolean(emailResult.senderCopySent),
      message:
        emailResult.ok && whatsappResult.ok
          ? "Thank you! Your feedback has been emailed and forwarded to the Managing Committee on WhatsApp."
          : emailResult.ok
            ? whatsappNotConfigured
              ? "Thank you! Your feedback has been emailed to committee@ashianasociety.com."
              : "Your feedback was emailed to the Managing Committee (WhatsApp delivery delayed)."
            : "Your feedback was forwarded to the Managing Committee on WhatsApp (email delivery delayed).",
      channels: {
        email: {
          sent: emailResult.ok,
          provider: emailResult.provider,
          senderCopySent: Boolean(emailResult.senderCopySent),
        },
        whatsapp: { sent: whatsappResult.ok, provider: whatsappResult.provider },
        sheets: { logged: sheetResult.loggedToSheet, provider: sheetResult.provider },
      },
    },
  };
}

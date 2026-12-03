import crypto from "node:crypto";
import { z } from "zod";
import { getServerEnv } from "@/lib/env";
import {
  normalizeIndianPhoneE164,
  sha256Hex,
  signHmacSha256,
  timingSafeEqualString,
  verifyHmacTimingSafe,
} from "@/lib/security/crypto";
import { checkRateLimit, RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { verifyPublicBotProtection } from "@/lib/security/turnstile";

export type SmsOtpProviderName = "twilio" | "twofactor" | "msg91" | "none";

const CHALLENGE_TTL_MS = 10 * 60 * 1000;
const VERIFIED_TOKEN_TTL_MS = 15 * 60 * 1000;

export function getConfiguredSmsOtpProvider(): SmsOtpProviderName {
  const requested = (process.env.MOBILE_OTP_PROVIDER || "").trim().toLowerCase();
  if (requested === "twilio") {
    if (
      process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      process.env.TWILIO_VERIFY_SERVICE_SID
    ) {
      return "twilio";
    }
    return "none";
  }
  if (requested === "twofactor") {
    return process.env.TWOFACTOR_API_KEY ? "twofactor" : "none";
  }
  if (requested === "msg91") {
    return process.env.MSG91_AUTH_KEY && process.env.MSG91_TEMPLATE_ID ? "msg91" : "none";
  }

  if (
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_VERIFY_SERVICE_SID
  ) {
    return "twilio";
  }
  if (process.env.TWOFACTOR_API_KEY) {
    return "twofactor";
  }
  if (process.env.MSG91_AUTH_KEY && process.env.MSG91_TEMPLATE_ID) {
    return "msg91";
  }
  return "none";
}

export function isFeedbackMobileOtpRequired(): boolean {
  if (process.env.REQUIRE_FEEDBACK_MOBILE_OTP === "true") return true;
  if (process.env.REQUIRE_FEEDBACK_MOBILE_OTP === "false") return false;
  return getConfiguredSmsOtpProvider() !== "none";
}

function getOtpHmacSecret(): string {
  const explicit = (process.env.MOBILE_OTP_HMAC_SECRET || "").trim();
  if (explicit.length >= 16) return explicit;
  return getServerEnv().CSRF_HMAC_SECRET;
}

function signEnvelope<T extends Record<string, unknown>>(payload: T): string {
  const bodyB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = signHmacSha256(bodyB64, getOtpHmacSecret());
  return `${bodyB64}.${sig}`;
}

function verifyEnvelope<T extends { exp?: number; purpose?: string }>(
  token: string,
  expectedPurpose: string
): T | null {
  try {
    const parts = token.trim().split(".");
    if (parts.length !== 2) return null;
    const [bodyB64, sig] = parts;
    if (!bodyB64 || !sig) return null;
    if (!verifyHmacTimingSafe(bodyB64, sig, getOtpHmacSecret())) return null;

    const decoded = JSON.parse(Buffer.from(bodyB64, "base64url").toString("utf8")) as T;
    if (decoded.purpose !== expectedPurpose) return null;
    if (typeof decoded.exp !== "number" || decoded.exp <= Date.now()) return null;
    return decoded;
  } catch {
    return null;
  }
}

interface ChallengePayload {
  [key: string]: unknown;
  purpose: "fb_mobile_otp_challenge";
  phoneE164: string;
  provider: SmsOtpProviderName;
  otpHash?: string;
  nonce: string;
  exp: number;
}

interface VerifiedMobilePayload {
  [key: string]: unknown;
  purpose: "fb_mobile_otp_verified";
  phoneE164: string;
  jti: string;
  exp: number;
}

export function issueMobileVerifiedToken(phoneE164: string): string {
  const payload: VerifiedMobilePayload = {
    purpose: "fb_mobile_otp_verified",
    phoneE164,
    jti: crypto.randomBytes(12).toString("hex"),
    exp: Date.now() + VERIFIED_TOKEN_TTL_MS,
  };
  return signEnvelope(payload);
}

export function verifyMobileVerifiedToken(
  token: string | undefined | null,
  submittedMobile: string
): { ok: boolean; phoneE164?: string; errorCode?: string } {
  if (!token || token.trim().length < 16) {
    return { ok: false, errorCode: "MOBILE_OTP_REQUIRED" };
  }
  const normalized = normalizeIndianPhoneE164(submittedMobile);
  if (!normalized) {
    return { ok: false, errorCode: "INVALID_MOBILE_NUMBER" };
  }
  const decoded = verifyEnvelope<VerifiedMobilePayload>(token, "fb_mobile_otp_verified");
  if (!decoded) {
    return { ok: false, errorCode: "MOBILE_OTP_TOKEN_INVALID" };
  }
  if (!timingSafeEqualString(decoded.phoneE164, normalized)) {
    return { ok: false, errorCode: "MOBILE_OTP_PHONE_MISMATCH" };
  }
  return { ok: true, phoneE164: normalized };
}

export interface DispatchSmsOtpResult {
  ok: boolean;
  provider: SmsOtpProviderName;
  errorCode?: string;
}

export async function dispatchSmsOtpViaProvider(
  provider: SmsOtpProviderName,
  phoneE164: string,
  otpCode: string | null,
  fetchImpl: typeof fetch = fetch
): Promise<DispatchSmsOtpResult> {
  if (provider === "twilio") {
    const sid = (process.env.TWILIO_ACCOUNT_SID || "").trim();
    const token = (process.env.TWILIO_AUTH_TOKEN || "").trim();
    const serviceSid = (process.env.TWILIO_VERIFY_SERVICE_SID || "").trim();
    if (!sid || !token || !serviceSid) {
      return { ok: false, provider: "twilio", errorCode: "TWILIO_NOT_CONFIGURED" };
    }
    const auth = Buffer.from(`${sid}:${token}`).toString("base64");
    const form = new URLSearchParams();
    form.set("To", phoneE164);
    form.set("Channel", "sms");
    try {
      const res = await fetchImpl(
        `https://verify.twilio.com/v2/Services/${encodeURIComponent(serviceSid)}/Verifications`,
        {
          method: "POST",
          headers: {
            Authorization: `Basic ${auth}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: form,
          signal: AbortSignal.timeout(6000),
        }
      );
      return res.ok
        ? { ok: true, provider: "twilio" }
        : { ok: false, provider: "twilio", errorCode: `TWILIO_HTTP_${res.status}` };
    } catch {
      return { ok: false, provider: "twilio", errorCode: "TWILIO_NETWORK_ERROR" };
    }
  }

  if (provider === "twofactor") {
    const apiKey = (process.env.TWOFACTOR_API_KEY || "").trim();
    const template = (process.env.TWOFACTOR_TEMPLATE_NAME || "").trim();
    if (!apiKey || !otpCode) {
      return { ok: false, provider: "twofactor", errorCode: "TWOFACTOR_NOT_CONFIGURED" };
    }
    const digitsOnly = phoneE164.replace(/[^\d]/g, "");
    const suffix = template ? `/${encodeURIComponent(template)}` : "";
    const endpoint = `https://2factor.in/API/V1/${encodeURIComponent(apiKey)}/SMS/${digitsOnly}/${encodeURIComponent(otpCode)}${suffix}`;
    try {
      const res = await fetchImpl(endpoint, {
        method: "GET",
        signal: AbortSignal.timeout(6000),
      });
      const json = (await res.json().catch(() => ({}))) as { Status?: string };
      return res.ok && json.Status === "Success"
        ? { ok: true, provider: "twofactor" }
        : { ok: false, provider: "twofactor", errorCode: `TWOFACTOR_HTTP_${res.status}` };
    } catch {
      return { ok: false, provider: "twofactor", errorCode: "TWOFACTOR_NETWORK_ERROR" };
    }
  }

  if (provider === "msg91") {
    const authKey = (process.env.MSG91_AUTH_KEY || "").trim();
    const templateId = (process.env.MSG91_TEMPLATE_ID || "").trim();
    if (!authKey || !templateId || !otpCode) {
      return { ok: false, provider: "msg91", errorCode: "MSG91_NOT_CONFIGURED" };
    }
    const mobileNoPlus = phoneE164.replace(/^\+/, "");
    try {
      const res = await fetchImpl("https://control.msg91.com/api/v5/otp", {
        method: "POST",
        headers: {
          authkey: authKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          template_id: templateId,
          mobile: mobileNoPlus,
          otp: otpCode,
          otp_expiry: 10,
        }),
        signal: AbortSignal.timeout(6000),
      });
      const json = (await res.json().catch(() => ({}))) as { type?: string };
      return res.ok && json.type !== "error"
        ? { ok: true, provider: "msg91" }
        : { ok: false, provider: "msg91", errorCode: `MSG91_HTTP_${res.status}` };
    } catch {
      return { ok: false, provider: "msg91", errorCode: "MSG91_NETWORK_ERROR" };
    }
  }

  return { ok: false, provider: "none", errorCode: "OTP_PROVIDER_NOT_CONFIGURED" };
}

async function checkTwilioVerifyCode(
  phoneE164: string,
  code: string,
  fetchImpl: typeof fetch = fetch
): Promise<boolean> {
  const sid = (process.env.TWILIO_ACCOUNT_SID || "").trim();
  const token = (process.env.TWILIO_AUTH_TOKEN || "").trim();
  const serviceSid = (process.env.TWILIO_VERIFY_SERVICE_SID || "").trim();
  if (!sid || !token || !serviceSid) return false;

  const auth = Buffer.from(`${sid}:${token}`).toString("base64");
  const form = new URLSearchParams();
  form.set("To", phoneE164);
  form.set("Code", code);

  try {
    const res = await fetchImpl(
      `https://verify.twilio.com/v2/Services/${encodeURIComponent(serviceSid)}/VerificationCheck`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: form,
        signal: AbortSignal.timeout(6000),
      }
    );
    if (!res.ok) return false;
    const json = (await res.json().catch(() => ({}))) as { status?: string; valid?: boolean };
    return json.status === "approved" || json.valid === true;
  } catch {
    return false;
  }
}

export const mobileOtpActionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("REQUEST"),
      mobile: z.string().trim().min(7).max(20),
      turnstileToken: z.string().trim().max(4096).optional().default(""),
      websiteUrl: z.string().max(200).optional().default(""),
    })
    .strict(),
  z
    .object({
      action: z.literal("VERIFY"),
      mobile: z.string().trim().min(7).max(20),
      code: z.string().trim().regex(/^\d{6}$/, "Please enter the 6-digit OTP."),
      challengeToken: z.string().trim().min(16).max(2048),
    })
    .strict(),
]);

export interface MobileOtpDeps {
  providerOverride?: SmsOtpProviderName;
  smsDispatcher?: typeof dispatchSmsOtpViaProvider;
  twilioChecker?: typeof checkTwilioVerifyCode;
  botVerifier?: typeof verifyPublicBotProtection;
  rateLimiter?: typeof checkRateLimit;
}

export async function processMobileOtpAction(
  rawBody: unknown,
  context: { ipAddress: string },
  deps: MobileOtpDeps = {}
): Promise<{ status: number; headers?: Record<string, string>; body: Record<string, unknown> }> {
  const parsed = mobileOtpActionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        ok: false,
        error: "Please enter a valid mobile number and OTP code.",
        details: parsed.error.flatten().fieldErrors,
      },
    };
  }

  const input = parsed.data;
  const phoneE164 = normalizeIndianPhoneE164(input.mobile);
  if (!phoneE164) {
    return {
      status: 400,
      body: { ok: false, error: "Please enter a valid 10-digit Indian or E.164 mobile number." },
    };
  }

  const rl = deps.rateLimiter ?? checkRateLimit;

  if (input.action === "REQUEST") {
    const botCheck = await (deps.botVerifier ?? verifyPublicBotProtection)({
      turnstileToken: input.turnstileToken || "ashiana_otp_precheck",
      honeypot: input.websiteUrl,
      remoteIp: context.ipAddress,
    });
    if (!botCheck.ok) {
      return {
        status: botCheck.reason === "CAPTCHA_NOT_CONFIGURED" ? 503 : 400,
        body: { ok: false, error: "Human verification failed before sending OTP." },
      };
    }

    const ipCd = await rl(`otp_ip_cd:${context.ipAddress}`, RATE_LIMIT_POLICIES.MOBILE_OTP_COOLDOWN);
    if (!ipCd.allowed) {
      return {
        status: 429,
        headers: { "Retry-After": String(ipCd.retryAfterSeconds) },
        body: { ok: false, error: "Please wait 30 seconds before requesting another OTP." },
      };
    }

    const phoneRl = await rl(`otp_phone:${sha256Hex(phoneE164)}`, RATE_LIMIT_POLICIES.MOBILE_OTP_REQUEST);
    if (!phoneRl.allowed) {
      return {
        status: 429,
        headers: { "Retry-After": String(phoneRl.retryAfterSeconds) },
        body: { ok: false, error: "Too many OTP requests for this mobile number. Try again in 15 minutes." },
      };
    }

    const provider = deps.providerOverride ?? getConfiguredSmsOtpProvider();
    if (provider === "none") {
      return {
        status: 503,
        body: {
          ok: false,
          code: "OTP_PROVIDER_NOT_CONFIGURED",
          error: "SMS OTP gateway is not configured on the feedback backend yet.",
        },
      };
    }

    const nonce = crypto.randomBytes(12).toString("hex");
    const otpCode = provider === "twilio" ? null : String(crypto.randomInt(100000, 1000000));
    const dispatch = await (deps.smsDispatcher ?? dispatchSmsOtpViaProvider)(provider, phoneE164, otpCode);
    if (!dispatch.ok) {
      return {
        status: 502,
        body: {
          ok: false,
          code: dispatch.errorCode ?? "SMS_DISPATCH_FAILED",
          error: "Unable to send SMS OTP right now. Please retry shortly.",
        },
      };
    }

    const challengePayload: ChallengePayload = {
      purpose: "fb_mobile_otp_challenge",
      phoneE164,
      provider,
      ...(otpCode ? { otpHash: sha256Hex(`${phoneE164}:${nonce}:${otpCode}`) } : {}),
      nonce,
      exp: Date.now() + CHALLENGE_TTL_MS,
    };

    return {
      status: 200,
      body: {
        ok: true,
        provider,
        challengeToken: signEnvelope(challengePayload),
        expiresInSeconds: Math.floor(CHALLENGE_TTL_MS / 1000),
        message: "A 6-digit OTP has been sent via SMS to your mobile number.",
      },
    };
  }

  // VERIFY action
  const verifyRl = await rl(`otp_vrfy:${sha256Hex(phoneE164)}`, RATE_LIMIT_POLICIES.MOBILE_OTP_VERIFY);
  if (!verifyRl.allowed) {
    return {
      status: 429,
      headers: { "Retry-After": String(verifyRl.retryAfterSeconds) },
      body: { ok: false, error: "Too many incorrect OTP attempts. Please request a fresh OTP." },
    };
  }

  const challenge = verifyEnvelope<ChallengePayload>(input.challengeToken, "fb_mobile_otp_challenge");
  if (!challenge || !timingSafeEqualString(challenge.phoneE164, phoneE164)) {
    return {
      status: 400,
      body: { ok: false, error: "OTP session expired or mobile number changed. Please resend OTP." },
    };
  }

  let matched = false;
  if (challenge.provider === "twilio") {
    matched = await (deps.twilioChecker ?? checkTwilioVerifyCode)(phoneE164, input.code);
  } else if (challenge.otpHash) {
    const candidateHash = sha256Hex(`${phoneE164}:${challenge.nonce}:${input.code}`);
    matched = timingSafeEqualString(candidateHash, challenge.otpHash);
  }

  if (!matched) {
    return {
      status: 401,
      body: { ok: false, error: "Invalid OTP code. Please check the SMS and try again." },
    };
  }

  return {
    status: 200,
    body: {
      ok: true,
      verified: true,
      phoneE164,
      mobileVerificationToken: issueMobileVerifiedToken(phoneE164),
      message: "Mobile number verified successfully.",
    },
  };
}

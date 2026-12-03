import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { OPTIONS as feedbackOptionsHandler, POST as feedbackPostHandler } from "../src/app/api/feedback/route";
import { getServerEnv } from "../src/lib/env";
import {
  buildFeedbackEmailPayload,
  buildSenderCopyEmailPayload,
  escapeHtml,
  sendCommitteeFeedbackEmail,
} from "../src/lib/notifications/email";
import {
  formatFeedbackReferenceNumber,
  logFeedbackToGoogleSheet,
} from "../src/lib/notifications/google-sheets";
import {
  issueMobileVerifiedToken,
  processMobileOtpAction,
  verifyMobileVerifiedToken,
} from "../src/lib/notifications/mobile-otp";
import {
  processPublicFeedbackSubmission,
  resolveCorsOrigin,
} from "../src/lib/notifications/public-feedback-handler";
import {
  BaileysServiceWhatsAppNotifier,
  createWhatsAppNotifier,
  formatCommitteeFeedbackWhatsAppText,
  MetaCloudWhatsAppNotifier,
  sendWhatsAppWithRetry,
  type WhatsAppNotifier,
} from "../src/lib/notifications/whatsapp";
import { checkRateLimit, RATE_LIMIT_POLICIES } from "../src/lib/security/rate-limit";
import { verifyPublicBotProtection } from "../src/lib/security/turnstile";

async function withTempEnv<T>(
  overrides: Record<string, string | undefined>,
  fn: () => T | Promise<T>
): Promise<T> {
  const prev = new Map<string, string | undefined>();
  for (const [key, val] of Object.entries(overrides)) {
    prev.set(key, process.env[key]);
    if (val === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = val;
    }
  }
  try {
    return await fn();
  } finally {
    for (const [key, val] of prev.entries()) {
      if (val === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = val;
      }
    }
  }
}

describe("Public Get-In-Touch Feedback API & Notifiers", () => {
  it("escapes HTML in email templates and formats WhatsApp message with IST timestamp", () => {
    const email = buildFeedbackEmailPayload({
      name: "Rajesh <script>alert(1)</script>",
      flat: "AL-6/204",
      mobile: "+91 9820000001",
      email: "rajesh@example.com",
      message: 'Check <b>lift</b> & "gate"',
      timestampIst: "29 Nov 2026, 01:05 pm",
    });

    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;");
    expect(email.html).toContain("&amp;");
    expect(escapeHtml(`'test'`)).toBe("&#39;test&#39;");

    const customSubjectEmail = buildFeedbackEmailPayload({
      referenceNumber: "FB-0007 / AL-6 / Bldg 2 - 204",
      name: "Rajesh",
      flat: "AL-6 / Bldg 2 - 204",
      mobile: "+91 9820000001",
      email: "rajesh@example.com",
      subject: "Lift maintenance request\r\nBcc: evil@example.com",
      message: "Please inspect lift #2",
      timestampIst: "29 Nov 2026, 01:05 pm",
    });
    expect(customSubjectEmail.subject).toBe(
      "[FB-0007 / AL-6 / Bldg 2 - 204] Lift maintenance request Bcc: evil@example.com"
    );
    expect(customSubjectEmail.text).toContain("Reference No.: FB-0007 / AL-6 / Bldg 2 - 204");
    expect(customSubjectEmail.text).toContain("Building Number / Room Number: AL-6 / Bldg 2 - 204");
    expect(customSubjectEmail.html).toContain("FB-0007 / AL-6 / Bldg 2 - 204");

    const waText = formatCommitteeFeedbackWhatsAppText({
      referenceNumber: "FB-0007 / AL-6 / Bldg 2 - 204",
      name: "Rajesh",
      flat: "AL-6 / Bldg 2 - 204",
      mobile: "+91 9820000001",
      subject: "Water tank",
      message: "Water pump check",
      timestampIst: "29 Nov 2026, 01:05 pm",
    });
    expect(waText).toBe(
      "📩 New Feedback (website)\nRef No.: FB-0007 / AL-6 / Bldg 2 - 204\nName: Rajesh\nBuilding / Room: AL-6 / Bldg 2 - 204\nMobile: +91 9820000001\nSubject: Water tank\nMessage: Water pump check\nTime: 29 Nov 2026, 01:05 pm"
    );
  });

  it("enforces 3/hour and 1/30s IP rate limits", async () => {
    const ip = `198.51.100.${Math.floor(Math.random() * 200) + 1}`;
    const cd1 = await checkRateLimit(`pub_fb_30s:${ip}`, RATE_LIMIT_POLICIES.PUBLIC_FEEDBACK_COOLDOWN);
    expect(cd1.allowed).toBe(true);
    const cd2 = await checkRateLimit(`pub_fb_30s:${ip}`, RATE_LIMIT_POLICIES.PUBLIC_FEEDBACK_COOLDOWN);
    expect(cd2.allowed).toBe(false);

    const hrIp = `203.0.113.${Math.floor(Math.random() * 200) + 1}`;
    for (let i = 0; i < 3; i++) {
      expect((await checkRateLimit(`pub_fb_hr:${hrIp}`, RATE_LIMIT_POLICIES.PUBLIC_FEEDBACK_HOURLY)).allowed).toBe(true);
    }
    expect((await checkRateLimit(`pub_fb_hr:${hrIp}`, RATE_LIMIT_POLICIES.PUBLIC_FEEDBACK_HOURLY)).allowed).toBe(false);
  });

  it("rejects unauthorized CORS origins, missing mandatory fields, honeypot fills, and >1000 char messages", async () => {
    const evilOrigin = await processPublicFeedbackSubmission(
      {
        name: "Rajesh",
        flat: "AL-6 / Bldg 2 - 204",
        mobile: "+91 9820000001",
        email: "rajesh@example.com",
        message: "Valid feedback text",
        consent: true,
        turnstileToken: "valid_token_123",
      },
      { ipAddress: "10.0.0.1", origin: "https://evil.example.com" }
    );
    expect(evilOrigin.status).toBe(403);

    const missingFlat = await processPublicFeedbackSubmission(
      {
        name: "Rajesh",
        mobile: "+91 9820000001",
        email: "rajesh@example.com",
        message: "Valid feedback text",
        consent: true,
        turnstileToken: "valid_token_123",
      },
      { ipAddress: "10.0.0.4", origin: "https://ashianasociety.com" }
    );
    expect(missingFlat.status).toBe(400);

    const missingMobile = await processPublicFeedbackSubmission(
      {
        name: "Rajesh",
        flat: "AL-6 / Bldg 2 - 204",
        email: "rajesh@example.com",
        message: "Valid feedback text",
        consent: true,
        turnstileToken: "valid_token_123",
      },
      { ipAddress: "10.0.0.5", origin: "https://ashianasociety.com" }
    );
    expect(missingMobile.status).toBe(400);

    const missingEmail = await processPublicFeedbackSubmission(
      {
        name: "Rajesh",
        flat: "AL-6 / Bldg 2 - 204",
        mobile: "+91 9820000001",
        message: "Valid feedback text",
        consent: true,
        turnstileToken: "valid_token_123",
      },
      { ipAddress: "10.0.0.6", origin: "https://ashianasociety.com" }
    );
    expect(missingEmail.status).toBe(400);

    const invalidMobile = await processPublicFeedbackSubmission(
      {
        name: "Rajesh",
        flat: "AL-6 / Bldg 2 - 204",
        mobile: "9999999999",
        email: "rajesh@example.com",
        message: "Valid feedback text",
        consent: true,
        turnstileToken: "valid_token_123",
      },
      { ipAddress: "10.0.0.7", origin: "https://ashianasociety.com" }
    );
    expect(invalidMobile.status).toBe(400);

    const invalidEmail = await processPublicFeedbackSubmission(
      {
        name: "Rajesh",
        flat: "AL-6 / Bldg 2 - 204",
        mobile: "+91 9820000001",
        email: "spammer@localhost",
        message: "Valid feedback text",
        consent: true,
        turnstileToken: "valid_token_123",
      },
      { ipAddress: "10.0.0.8", origin: "https://ashianasociety.com" }
    );
    expect(invalidEmail.status).toBe(400);

    const honeypot = await processPublicFeedbackSubmission(
      {
        name: "Bot",
        flat: "AL-6 / Bldg 2 - 204",
        mobile: "+91 9820000001",
        email: "bot@example.com",
        message: "Spam message here",
        consent: true,
        turnstileToken: "valid_token_123",
        websiteUrl: "http://spam.example",
      },
      { ipAddress: "10.0.0.2", origin: "https://ashianasociety.com" }
    );
    expect(honeypot.status).toBe(400);

    const tooLong = await processPublicFeedbackSubmission(
      {
        name: "Rajesh",
        flat: "AL-6 / Bldg 2 - 204",
        mobile: "+91 9820000001",
        email: "rajesh@example.com",
        message: "a".repeat(1001),
        consent: true,
        turnstileToken: "valid_token_123",
      },
      { ipAddress: "10.0.0.3", origin: "https://ashianasociety.com" }
    );
    expect(tooLong.status).toBe(400);
  });

  it("sends Meta Cloud API messages to COMMITTEE_ADMIN_NUMBERS via WhatsAppNotifier", async () => {
    const mockFetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    const notifier = new MetaCloudWhatsAppNotifier(
      {
        accessToken: "meta-token",
        phoneNumberId: "123456789",
        adminNumbers: ["+919820000001", "+919820000002"],
      },
      mockFetch as unknown as typeof fetch
    );

    const res = await notifier.send("📩 New Feedback (website)\nName: Test");
    expect(res).toEqual({ ok: true, provider: "cloud", deliveredCount: 2 });
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls[0]?.[0]).toContain("graph.facebook.com/v21.0/123456789/messages");
  });

  it("sends Baileys relay requests to WHATSAPP_GROUP_JID via WhatsAppNotifier", async () => {
    const mockFetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    const notifier = new BaileysServiceWhatsAppNotifier(
      {
        serviceUrl: "https://wa-relay.internal.ashianasociety.com",
        apiSecret: "shared-secret",
        groupJid: "120363000000000000@g.us",
      },
      mockFetch as unknown as typeof fetch
    );

    const res = await notifier.send("📩 New Feedback (website)\nName: Test");
    expect(res).toEqual({ ok: true, provider: "baileys", deliveredCount: 1 });
    expect(mockFetch).toHaveBeenCalledWith(
      "https://wa-relay.internal.ashianasociety.com/send",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ "X-Baileys-Secret": "shared-secret" }),
      })
    );
  });

  it("retries WhatsApp up to 3 times with backoff and succeeds if either channel succeeds", async () => {
    let attempts = 0;
    const flakyWhatsApp: WhatsAppNotifier = {
      async send() {
        attempts += 1;
        if (attempts < 3) {
          return { ok: false, provider: "cloud", deliveredCount: 0, errorCode: "TEMP_ERROR" };
        }
        return { ok: true, provider: "cloud", deliveredCount: 1 };
      },
    };

    const retryRes = await sendWhatsAppWithRetry(flakyWhatsApp, "test", {
      maxAttempts: 3,
      baseDelayMs: 1,
    });
    expect(retryRes.ok).toBe(true);
    expect(retryRes.attempts).toBe(3);

    // Partial failure: Email fails, WhatsApp succeeds -> overall 200 OK
    const outcome = await processPublicFeedbackSubmission(
      {
        name: "Asha Deshmukh",
        flat: "Bldg 3 - 302",
        mobile: "+919820000302",
        email: "asha@example.com",
        message: "<b>Hello</b> Committee, please check terrace waterproofing.",
        consent: true,
        turnstileToken: "valid_turnstile_tok",
      },
      { ipAddress: "198.51.100.77", origin: "https://ashianasociety.com" },
      {
        botVerifier: async () => ({ ok: true }),
        emailSender: async () => ({ ok: false, provider: "resend", errorCode: "RESEND_500" }),
        whatsappNotifier: {
          async send(text) {
            expect(text).not.toContain("<b>");
            expect(text).toContain("Ref No.: FB-");
            expect(text).toContain("Hello Committee, please check terrace waterproofing.");
            return { ok: true, provider: "cloud", deliveredCount: 1 };
          },
        },
        retryDelayMs: 1,
      }
    );

    expect(outcome.status).toBe(200);
    expect(outcome.headers?.["Access-Control-Allow-Origin"]).toBe("https://ashianasociety.com");
    expect(outcome.body.ok).toBe(true);
    expect(String(outcome.body.referenceNumber)).toMatch(/^FB-\d{4} \/ Bldg 3 - 302$/);
  });

  it("sets Reply-To on Resend committee email and sends a confirmation copy when visitor supplies an email", async () => {
    process.env.RESEND_API_KEY = "re_test_key";
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: "email_1" }),
    });

    const resWithoutEmail = await sendCommitteeFeedbackEmail(
      {
        name: "Resident One",
        message: "Test without email",
        timestampIst: "29 Nov 2026, 01:10 pm",
      },
      mockFetch as unknown as typeof fetch
    );
    expect(resWithoutEmail.senderCopySent).toBe(false);
    const bodyWithoutEmail = JSON.parse(String(mockFetch.mock.calls[0]?.[1]?.body));
    expect(bodyWithoutEmail.reply_to).toBeUndefined();

    const copyPayload = buildSenderCopyEmailPayload({
      referenceNumber: "FB-0005 / Bldg 2 - 204",
      name: "Resident Two",
      flat: "Bldg 2 - 204",
      mobile: "+919820000001",
      email: "resident@example.com",
      subject: "Water supply timing",
      message: "Test with email",
      timestampIst: "29 Nov 2026, 01:11 pm",
    });
    expect(copyPayload.subject).toBe("Copy of Your Feedback [FB-0005 / Bldg 2 - 204] — Ashiana CHS");
    expect(copyPayload.text).toContain("FB-0005 / Bldg 2 - 204");

    const resWithEmail = await sendCommitteeFeedbackEmail(
      {
        referenceNumber: "FB-0005 / Bldg 2 - 204",
        name: "Resident Two",
        email: "resident@example.com",
        subject: "Water supply timing",
        message: "Test with email",
        timestampIst: "29 Nov 2026, 01:11 pm",
      },
      mockFetch as unknown as typeof fetch
    );
    expect(resWithEmail.senderCopySent).toBe(true);
    const bodyWithEmail = JSON.parse(String(mockFetch.mock.calls[1]?.[1]?.body));
    expect(bodyWithEmail.reply_to).toBe("resident@example.com");
    const senderCopyEmail = JSON.parse(String(mockFetch.mock.calls[2]?.[1]?.body));
    expect(senderCopyEmail.to).toEqual(["resident@example.com"]);
    expect(senderCopyEmail.reply_to).toBe("committee@ashianasociety.com");
    expect(senderCopyEmail.subject).toContain("FB-0005 / Bldg 2 - 204");
    delete process.env.RESEND_API_KEY;
  });

  it("resolves CORS origins across GitHub Pages, APP_ORIGIN, VERCEL_URL, and FEEDBACK_ALLOWED_ORIGINS in production", async () => {
    await withTempEnv(
      {
        NODE_ENV: "production",
        APP_ORIGIN: "https://portal.ashianasociety.com",
        VERCEL_URL: "ashiana-portal.vercel.app",
        FEEDBACK_ALLOWED_ORIGINS: "https://preview.ashianasociety.com",
      },
      () => {
        expect(resolveCorsOrigin("https://ashianasociety.com")).toBe("https://ashianasociety.com");
        expect(resolveCorsOrigin("https://ashiananadministrator.github.io")).toBe(
          "https://ashiananadministrator.github.io"
        );
        expect(resolveCorsOrigin("https://portal.ashianasociety.com")).toBe(
          "https://portal.ashianasociety.com"
        );
        expect(resolveCorsOrigin("https://ashiana-portal.vercel.app")).toBe(
          "https://ashiana-portal.vercel.app"
        );
        expect(resolveCorsOrigin("https://preview.ashianasociety.com")).toBe(
          "https://preview.ashianasociety.com"
        );
        expect(resolveCorsOrigin("https://same-host.example.com", "https://same-host.example.com")).toBe(
          "https://same-host.example.com"
        );
        expect(resolveCorsOrigin("https://evil.example.com")).toBeNull();
      }
    );
  });

  it("handles Turnstile fallback and missing configuration safely in production", async () => {
    await withTempEnv(
      {
        NODE_ENV: "production",
        TURNSTILE_SECRET_KEY: undefined,
        HCAPTCHA_SECRET_KEY: undefined,
        NEXT_PUBLIC_TURNSTILE_SITE_KEY: undefined,
      },
      async () => {
        // Without Turnstile configured anywhere, checkbox fallback token succeeds while short/honeypot fails
        const fallbackOk = await verifyPublicBotProtection({
          turnstileToken: "ashiana_turnstile_fallback_ok",
          honeypot: "",
          remoteIp: "198.51.100.10",
        });
        expect(fallbackOk.ok).toBe(true);

        const honeypotFail = await verifyPublicBotProtection({
          turnstileToken: "ashiana_turnstile_fallback_ok",
          honeypot: "https://spam.example",
          remoteIp: "198.51.100.10",
        });
        expect(honeypotFail.ok).toBe(false);

        // When public site key is set without server secret, fail closed
        process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "0x4AAAAAAAtest";
        const missingSecret = await verifyPublicBotProtection({
          turnstileToken: "token_from_widget",
          honeypot: "",
          remoteIp: "198.51.100.10",
        });
        expect(missingSecret).toEqual({ ok: false, reason: "CAPTCHA_NOT_CONFIGURED" });
      }
    );
  });

  it("returns 503 when neither email nor WhatsApp is configured and supports FEEDBACK_WHATSAPP_PROVIDER", async () => {
    await withTempEnv(
      {
        WHATSAPP_PROVIDER: "cloud",
        FEEDBACK_WHATSAPP_PROVIDER: "baileys",
      },
      async () => {
        expect(getServerEnv().WHATSAPP_PROVIDER).toBe("cloud");

        const notifier = createWhatsAppNotifier();
        expect(notifier).toBeInstanceOf(BaileysServiceWhatsAppNotifier);

        const unconfigured = await processPublicFeedbackSubmission(
          {
            name: "Suhas Dhumal",
            flat: "AL-6 / Bldg 3 - 316",
            mobile: "+918655500007",
            email: "suhas@example.com",
            message: "Testing unconfigured server delivery",
            consent: true,
            turnstileToken: "ashiana_turnstile_fallback_ok",
          },
          { ipAddress: "198.51.100.88", origin: "https://ashianasociety.com" },
          {
            botVerifier: async () => ({ ok: true }),
            emailSender: async () => ({
              ok: false,
              provider: "none",
              errorCode: "EMAIL_PROVIDER_NOT_CONFIGURED",
            }),
            whatsappNotifier: {
              async send() {
                return { ok: false, provider: "cloud", deliveredCount: 0, errorCode: "CLOUD_NOT_CONFIGURED" };
              },
            },
            retryDelayMs: 1,
          }
        );
        expect(unconfigured.status).toBe(503);
        expect(unconfigured.body.code).toBe("DELIVERY_NOT_CONFIGURED");

        // Email-only delivery (WhatsApp not configured yet) succeeds cleanly with email confirmation
        const emailOnly = await processPublicFeedbackSubmission(
          {
            name: "Suhas Dhumal",
            flat: "AL-6 / Bldg 3 - 316",
            mobile: "+918655500007",
            email: "suhas@example.com",
            message: "Testing email-only automated delivery",
            consent: true,
            turnstileToken: "ashiana_turnstile_fallback_ok",
          },
          { ipAddress: "198.51.100.89", origin: "https://ashianasociety.com" },
          {
            botVerifier: async () => ({ ok: true }),
            emailSender: async () => ({
              ok: true,
              provider: "resend",
              messageId: "msg_email_only",
            }),
            whatsappNotifier: {
              async send() {
                return { ok: false, provider: "cloud", deliveredCount: 0, errorCode: "CLOUD_NOT_CONFIGURED" };
              },
            },
            retryDelayMs: 1,
          }
        );
        expect(emailOnly.status).toBe(200);
        expect(emailOnly.body.ok).toBe(true);
        expect(emailOnly.body.message).toBe(
          "Thank you! Your feedback has been emailed to committee@ashianasociety.com."
        );
      }
    );
  });

  it("handles OPTIONS preflight and public POST /api/feedback end-to-end with CORS headers", async () => {
    const preflightReq = new NextRequest("https://api.ashianasociety.com/api/feedback", {
      method: "OPTIONS",
      headers: { Origin: "https://ashianasociety.com" },
    });
    const preflightRes = await feedbackOptionsHandler(preflightReq);
    expect(preflightRes.status).toBe(204);
    expect(preflightRes.headers.get("Access-Control-Allow-Origin")).toBe("https://ashianasociety.com");

    const badJsonReq = new NextRequest("https://api.ashianasociety.com/api/feedback", {
      method: "POST",
      headers: {
        Origin: "https://ashianasociety.com",
        "Content-Type": "application/json",
      },
      body: "{bad-json",
    });
    const badJsonRes = await feedbackPostHandler(badJsonReq);
    expect(badJsonRes.status).toBe(400);
    expect(badJsonRes.headers.get("Access-Control-Allow-Origin")).toBe("https://ashianasociety.com");

    await withTempEnv(
      {
        NODE_ENV: "production",
        RESEND_API_KEY: "re_test_route_key",
        WHATSAPP_CLOUD_ACCESS_TOKEN: "wa_test_token",
        WHATSAPP_CLOUD_PHONE_NUMBER_ID: "123456",
        COMMITTEE_ADMIN_NUMBERS: "+919820000001",
      },
      async () => {
        const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
          new Response(JSON.stringify({ id: "msg_1" }), { status: 200 })
        );
        try {
          const okReq = new NextRequest("https://api.ashianasociety.com/api/feedback", {
            method: "POST",
            headers: {
              Origin: "https://ashianasociety.com",
              "Content-Type": "application/json",
              "x-forwarded-for": "198.51.100.199",
            },
            body: JSON.stringify({
              name: "Suhas Dhumal",
              flat: "AL-6/3/16",
              mobile: "+918655500007",
              email: "suhas@example.com",
              subject: "Redevelopment query from AL-6/3/16",
              message: "Testing live public feedback delivery.",
              consent: true,
              turnstileToken: "ashiana_turnstile_fallback_ok",
              websiteUrl: "",
            }),
          });
          const okRes = await feedbackPostHandler(okReq);
          const json = (await okRes.json()) as {
            ok?: boolean;
            referenceNumber?: string;
            senderCopySent?: boolean;
            channels?: { email?: { sent?: boolean; senderCopySent?: boolean }; whatsapp?: { sent?: boolean } };
          };
          expect(okRes.status).toBe(200);
          expect(okRes.headers.get("Access-Control-Allow-Origin")).toBe("https://ashianasociety.com");
          expect(json.ok).toBe(true);
          expect(json.referenceNumber).toMatch(/^FB-\d{4} \/ AL-6\/3\/16$/);
          expect(json.senderCopySent).toBe(true);
          expect(json.channels?.email?.sent).toBe(true);
          expect(json.channels?.email?.senderCopySent).toBe(true);
          expect(json.channels?.whatsapp?.sent).toBe(true);
          const jsonBodies = fetchSpy.mock.calls.map((c) => JSON.parse(String(c?.[1]?.body)) as { to?: string[]; subject?: string });
          const committeeMail = jsonBodies.find((b) => Array.isArray(b.to) && b.to.includes("committee@ashianasociety.com"));
          const senderCopyMail = jsonBodies.find((b) => Array.isArray(b.to) && b.to.includes("suhas@example.com"));
          expect(committeeMail?.subject).toBe(`[${json.referenceNumber}] Redevelopment query from AL-6/3/16`);
          expect(senderCopyMail?.subject).toBe(`Copy of Your Feedback [${json.referenceNumber}] — Ashiana CHS`);
        } finally {
          fetchSpy.mockRestore();
        }
      }
    );
  });

  it("enforces SMS OTP verification flow and blocks unverified or phone-mismatched submissions", async () => {
    let sentOtp = "";
    const reqRes = await processMobileOtpAction(
      {
        action: "REQUEST",
        mobile: "9820000405",
        turnstileToken: "ashiana_otp_precheck",
        websiteUrl: "",
      },
      { ipAddress: "198.51.100.210" },
      {
        providerOverride: "twofactor",
        botVerifier: async () => ({ ok: true }),
        smsDispatcher: async (_provider, phoneE164, otpCode) => {
          expect(phoneE164).toBe("+919820000405");
          sentOtp = otpCode ?? "";
          return { ok: true, provider: "twofactor" };
        },
      }
    );
    expect(reqRes.status).toBe(200);
    expect(sentOtp).toMatch(/^\d{6}$/);
    const challengeToken = String(reqRes.body.challengeToken);

    const wrongOtpRes = await processMobileOtpAction(
      {
        action: "VERIFY",
        mobile: "+91 98200 00405",
        code: sentOtp === "000000" ? "111111" : "000000",
        challengeToken,
      },
      { ipAddress: "198.51.100.210" }
    );
    expect(wrongOtpRes.status).toBe(401);

    const verifyRes = await processMobileOtpAction(
      {
        action: "VERIFY",
        mobile: "+91 98200 00405",
        code: sentOtp,
        challengeToken,
      },
      { ipAddress: "198.51.100.210" }
    );
    expect(verifyRes.status).toBe(200);
    const verifiedToken = String(verifyRes.body.mobileVerificationToken);
    expect(verifyMobileVerifiedToken(verifiedToken, "9820000405").ok).toBe(true);
    expect(verifyMobileVerifiedToken(verifiedToken, "9820000999").ok).toBe(false);

    // Reject missing OTP token when requireMobileOtp is enabled
    const missingTokenOutcome = await processPublicFeedbackSubmission(
      {
        name: "Vikram Joshi",
        flat: "AL-6 / Bldg 1 - 104",
        mobile: "9820000405",
        email: "vikram@example.com",
        subject: "Lift check",
        message: "Please inspect Bldg 1 lift.",
        consent: true,
        turnstileToken: "valid_turnstile_tok",
      },
      { ipAddress: "198.51.100.211", origin: "https://ashianasociety.com" },
      {
        requireMobileOtp: true,
        botVerifier: async () => ({ ok: true }),
      }
    );
    expect(missingTokenOutcome.status).toBe(400);
    expect(missingTokenOutcome.body.code).toBe("MOBILE_OTP_REQUIRED");

    // Reject mismatched phone number with another phone's OTP token
    const otherPhoneToken = issueMobileVerifiedToken("+919820000999");
    const mismatchOutcome = await processPublicFeedbackSubmission(
      {
        name: "Vikram Joshi",
        flat: "AL-6 / Bldg 1 - 104",
        mobile: "9820000405",
        email: "vikram@example.com",
        subject: "Lift check",
        message: "Please inspect Bldg 1 lift.",
        consent: true,
        turnstileToken: "valid_turnstile_tok",
        mobileVerificationToken: otherPhoneToken,
      },
      { ipAddress: "198.51.100.212", origin: "https://ashianasociety.com" },
      {
        requireMobileOtp: true,
        botVerifier: async () => ({ ok: true }),
      }
    );
    expect(mismatchOutcome.status).toBe(401);
    expect(mismatchOutcome.body.code).toBe("MOBILE_OTP_PHONE_MISMATCH");

    // Accept submission when verified OTP token matches phone + propagate feedbackCount from Sheet
    const okOutcome = await processPublicFeedbackSubmission(
      {
        name: "Vikram Joshi",
        flat: "AL-6 / Bldg 1 - 104",
        mobile: "9820000405",
        email: "vikram@example.com",
        subject: "Lift check",
        message: "Please inspect Bldg 1 lift.",
        consent: true,
        turnstileToken: "valid_turnstile_tok",
        mobileVerificationToken: verifiedToken,
      },
      { ipAddress: "198.51.100.213", origin: "https://ashianasociety.com" },
      {
        requireMobileOtp: true,
        botVerifier: async () => ({ ok: true }),
        sheetsLogger: async () => ({
          ok: true,
          provider: "apps-script",
          feedbackNumber: "0015",
          referenceNumber: "FB-0015 / AL-6 / Bldg 1 - 104",
          loggedToSheet: true,
        }),
        emailSender: async () => ({ ok: true, provider: "resend", messageId: "m1", senderCopySent: true }),
        whatsappNotifier: { async send() { return { ok: true, provider: "cloud", deliveredCount: 1 }; } },
        retryDelayMs: 1,
      }
    );
    expect(okOutcome.status).toBe(200);
    expect(okOutcome.body.referenceNumber).toBe("FB-0015 / AL-6 / Bldg 1 - 104");
    expect(okOutcome.body.feedbackCount).toBe(15);
    expect(okOutcome.body.senderCopySent).toBe(true);
  });

  it("formats 4-digit feedback reference numbers and logs sequential entries to Google Sheets webhook", async () => {
    expect(formatFeedbackReferenceNumber(1, "AL-6 / Bldg 2 - 204")).toBe("FB-0001 / AL-6 / Bldg 2 - 204");
    expect(formatFeedbackReferenceNumber("42", "  Bldg   4 - 102 ")).toBe("FB-0042 / Bldg 4 - 102");

    await withTempEnv(
      {
        GOOGLE_SHEETS_WEBHOOK_URL: "https://script.google.com/macros/s/test-deploy/exec",
      },
      async () => {
        const mockSheetsFetch = vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({
            ok: true,
            feedbackNumber: "0012",
            referenceNumber: "FB-0012 / AL-6 / Bldg 2 - 204",
          }),
        });

        const logged = await logFeedbackToGoogleSheet(
          {
            name: "Rajesh Kulkarni",
            buildingRoom: "AL-6 / Bldg 2 - 204",
            mobile: "+91 9820000001",
            email: "rajesh@example.com",
            subject: "Parking",
            message: "Checking assigned slot numbering",
            timestampIst: "03 Dec 2026, 09:20 am",
          },
          mockSheetsFetch as unknown as typeof fetch
        );

        expect(logged).toEqual({
          ok: true,
          provider: "apps-script",
          feedbackNumber: "0012",
          referenceNumber: "FB-0012 / AL-6 / Bldg 2 - 204",
          loggedToSheet: true,
        });
        expect(mockSheetsFetch).toHaveBeenCalledWith(
          "https://script.google.com/macros/s/test-deploy/exec",
          expect.objectContaining({
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
          })
        );
      }
    );
  });
});

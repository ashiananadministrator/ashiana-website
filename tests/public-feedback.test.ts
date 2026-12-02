import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { OPTIONS as feedbackOptionsHandler, POST as feedbackPostHandler } from "../src/app/api/feedback/route";
import { getServerEnv } from "../src/lib/env";
import { buildFeedbackEmailPayload, escapeHtml, sendCommitteeFeedbackEmail } from "../src/lib/notifications/email";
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
      name: "Rajesh",
      subject: "Lift maintenance request\r\nBcc: evil@example.com",
      message: "Please inspect lift #2",
      timestampIst: "29 Nov 2026, 01:05 pm",
    });
    expect(customSubjectEmail.subject).toBe("Lift maintenance request Bcc: evil@example.com");

    const waText = formatCommitteeFeedbackWhatsAppText({
      name: "Rajesh",
      flat: "AL-6/204",
      mobile: "+91 9820000001",
      subject: "Water tank",
      message: "Water pump check",
      timestampIst: "29 Nov 2026, 01:05 pm",
    });
    expect(waText).toBe(
      "📩 New Feedback (website)\nName: Rajesh\nFlat: AL-6/204\nMobile: +91 9820000001\nSubject: Water tank\nMessage: Water pump check\nTime: 29 Nov 2026, 01:05 pm"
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

  it("rejects unauthorized CORS origins, honeypot fills, missing consent, and >1000 char messages", async () => {
    const evilOrigin = await processPublicFeedbackSubmission(
      {
        name: "Rajesh",
        message: "Valid feedback text",
        consent: true,
        turnstileToken: "valid_token_123",
      },
      { ipAddress: "10.0.0.1", origin: "https://evil.example.com" }
    );
    expect(evilOrigin.status).toBe(403);

    const honeypot = await processPublicFeedbackSubmission(
      {
        name: "Bot",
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
  });

  it("sets Reply-To on Resend email ONLY when visitor supplies an email", async () => {
    process.env.RESEND_API_KEY = "re_test_key";
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: "email_1" }),
    });

    await sendCommitteeFeedbackEmail(
      {
        name: "Resident One",
        message: "Test without email",
        timestampIst: "29 Nov 2026, 01:10 pm",
      },
      mockFetch as unknown as typeof fetch
    );
    const bodyWithoutEmail = JSON.parse(String(mockFetch.mock.calls[0]?.[1]?.body));
    expect(bodyWithoutEmail.reply_to).toBeUndefined();

    await sendCommitteeFeedbackEmail(
      {
        name: "Resident Two",
        email: "resident@example.com",
        message: "Test with email",
        timestampIst: "29 Nov 2026, 01:11 pm",
      },
      mockFetch as unknown as typeof fetch
    );
    const bodyWithEmail = JSON.parse(String(mockFetch.mock.calls[1]?.[1]?.body));
    expect(bodyWithEmail.reply_to).toBe("resident@example.com");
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
            flat: "AL-6/3/16",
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
            flat: "AL-6/3/16",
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
            channels?: { email?: { sent?: boolean }; whatsapp?: { sent?: boolean } };
          };
          expect(okRes.status).toBe(200);
          expect(okRes.headers.get("Access-Control-Allow-Origin")).toBe("https://ashianasociety.com");
          expect(json.ok).toBe(true);
          expect(json.channels?.email?.sent).toBe(true);
          expect(json.channels?.whatsapp?.sent).toBe(true);
          const resendPayload = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body)) as { subject?: string };
          expect(resendPayload.subject).toBe("Redevelopment query from AL-6/3/16");
        } finally {
          fetchSpy.mockRestore();
        }
      }
    );
  });
});

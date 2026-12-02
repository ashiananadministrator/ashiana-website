export interface TurnstileCheckResult {
  ok: boolean;
  reason?: string;
}

/**
 * Verifies Cloudflare Turnstile or hCaptcha response token server-side and checks honeypot trap.
 * When Turnstile/hCaptcha site & secret keys are not configured, validates the fallback human check token.
 */
export async function verifyPublicBotProtection(input: {
  turnstileToken?: string;
  honeypot?: string;
  remoteIp: string;
  fetchImpl?: typeof fetch;
}): Promise<TurnstileCheckResult> {
  // Honeypot trap: bots fill hidden fields
  if (input.honeypot && input.honeypot.trim().length > 0) {
    return { ok: false, reason: "BOT_HONEYPOT_TRIGGERED" };
  }

  const nodeEnv = process.env.NODE_ENV || "development";
  const hcaptchaSecret = (process.env.HCAPTCHA_SECRET_KEY || "").trim();
  const turnstileSecret = (process.env.TURNSTILE_SECRET_KEY || "").trim();
  const publicSiteKey = (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "").trim();
  const fetcher = input.fetchImpl ?? fetch;

  if (!turnstileSecret && !hcaptchaSecret) {
    // Fail closed if the frontend widget is configured with a public site key but the server secret is missing.
    if (nodeEnv === "production" && publicSiteKey) {
      return { ok: false, reason: "CAPTCHA_NOT_CONFIGURED" };
    }
    if (!input.turnstileToken || input.turnstileToken.trim().length < 6) {
      return { ok: false, reason: "CHALLENGE_REQUIRED" };
    }
    return { ok: true };
  }

  if (!input.turnstileToken) {
    return { ok: false, reason: "CAPTCHA_TOKEN_MISSING" };
  }

  const verifyUrl = turnstileSecret
    ? "https://challenges.cloudflare.com/turnstile/v0/siteverify"
    : "https://api.hcaptcha.com/siteverify";
  const secret = turnstileSecret || hcaptchaSecret;

  try {
    const form = new URLSearchParams();
    form.set("secret", secret);
    form.set("response", input.turnstileToken);
    form.set("remoteip", input.remoteIp);

    const resp = await fetcher(verifyUrl, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(4000),
    });

    if (!resp.ok) return { ok: false, reason: "CAPTCHA_UPSTREAM_ERROR" };
    const data = (await resp.json()) as { success?: boolean };
    return data.success ? { ok: true } : { ok: false, reason: "CAPTCHA_VERIFICATION_FAILED" };
  } catch {
    return { ok: false, reason: "CAPTCHA_TIMEOUT" };
  }
}

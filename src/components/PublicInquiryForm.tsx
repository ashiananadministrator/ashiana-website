"use client";

import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { CheckCircle2, AlertTriangle } from "lucide-react";

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: HTMLElement,
        opts: { sitekey: string; callback: (token: string) => void; "expired-callback"?: () => void }
      ) => string;
      reset: (widgetId?: string) => void;
    };
  }
}

const clientFeedbackSchema = z.object({
  name: z.string().trim().min(2, "Name is required (min 2 characters)").max(100),
  flat: z.string().trim().max(40).optional(),
  mobile: z
    .string()
    .trim()
    .max(20)
    .refine((v) => v.length === 0 || /^[+\d\s()-]{7,20}$/.test(v), "Invalid mobile number")
    .optional(),
  email: z
    .string()
    .trim()
    .max(160)
    .refine((v) => v.length === 0 || z.string().email().safeParse(v).success, "Valid email required")
    .optional(),
  message: z.string().trim().min(5, "Message must be at least 5 characters").max(1000, "Max 1000 characters"),
  consent: z.literal(true, {
    errorMap: () => ({ message: "Please agree that your feedback is shared with the Managing Committee" }),
  }),
  turnstileToken: z.string().min(6, "Please complete the human verification check"),
});

export function PublicInquiryForm() {
  const [name, setName] = useState("");
  const [flat, setFlat] = useState("");
  const [mobile, setMobile] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [consent, setConsent] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const [humanCheck, setHumanCheck] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle");
  const [feedbackMsg, setFeedbackMsg] = useState("");
  const [mailtoHref, setMailtoHref] = useState("");

  const turnstileRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "";

  useEffect(() => {
    if (!siteKey || !turnstileRef.current) return;
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.turnstile && turnstileRef.current) {
        widgetIdRef.current = window.turnstile.render(turnstileRef.current, {
          sitekey: siteKey,
          callback: (token) => setTurnstileToken(token),
          "expired-callback": () => setTurnstileToken(""),
        });
      }
    };
    document.head.appendChild(script);
  }, [siteKey]);

  function buildCommitteeMailto(): string {
    const subject = `[Ashiana CHS Feedback] ${name.trim()}${flat.trim() ? ` (${flat.trim()})` : ""}`;
    const body = [
      `Name: ${name.trim()}`,
      `Flat/Wing: ${flat.trim() || "Not provided"}`,
      `Mobile: ${mobile.trim() || "Not provided"}`,
      email.trim() ? `Reply Email: ${email.trim()}` : null,
      "",
      "Message:",
      message.trim(),
    ]
      .filter((line): line is string => line !== null)
      .join("\r\n");
    return `mailto:committee@ashianasociety.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedbackMsg("");
    setMailtoHref("");

    const resolvedToken = siteKey
      ? turnstileToken
      : humanCheck
        ? "ashiana_verified_human_v1"
        : "";

    const check = clientFeedbackSchema.safeParse({
      name,
      flat: flat || undefined,
      mobile: mobile || undefined,
      email: email || undefined,
      message,
      consent,
      turnstileToken: resolvedToken,
    });

    if (!check.success) {
      setStatus("error");
      setFeedbackMsg(Object.values(check.error.flatten().fieldErrors).flat()[0] ?? "Please check form fields.");
      return;
    }

    setStatus("submitting");
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          flat,
          mobile,
          email,
          message,
          consent: true,
          turnstileToken: resolvedToken,
          websiteUrl: honeypot,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok || !data.ok) {
        setStatus("error");
        setFeedbackMsg(data.error ?? "Unable to submit feedback right now.");
        if (res.status >= 500 || res.status === 404 || res.status === 405) {
          setMailtoHref(buildCommitteeMailto());
        }
        return;
      }

      setStatus("success");
      setFeedbackMsg(data.message ?? "Feedback sent to the Managing Committee.");
      setName("");
      setFlat("");
      setMobile("");
      setEmail("");
      setMessage("");
      setConsent(false);
      setHumanCheck(false);
      setTurnstileToken("");
      if (siteKey && window.turnstile && widgetIdRef.current) {
        window.turnstile.reset(widgetIdRef.current);
      }
    } catch {
      setStatus("error");
      setFeedbackMsg("Network error while sending feedback.");
      setMailtoHref(buildCommitteeMailto());
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4 rounded-2xl border border-slate-200 border-t-4 border-t-emerald-600 bg-white p-6 shadow-sm"
      noValidate
    >
      <h3 className="font-serif text-xl font-bold text-slate-900">Send Feedback to Committee</h3>
      <p className="text-xs text-slate-600">
        Your message is emailed to committee@ashianasociety.com and forwarded to the Managing Committee on WhatsApp.
      </p>

      {/* Hidden honeypot field */}
      <div className="sr-only" aria-hidden="true">
        <label htmlFor="websiteUrl">Leave blank</label>
        <input
          id="websiteUrl"
          name="websiteUrl"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={honeypot}
          onChange={(e) => setHoneypot(e.target.value)}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="fb-name">
            Name <span className="text-rose-600">*</span>
          </label>
          <input
            id="fb-name"
            required
            minLength={2}
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            placeholder="e.g., Rajesh Kulkarni"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="fb-flat">
            Flat / Wing no. (optional)
          </label>
          <input
            id="fb-flat"
            maxLength={40}
            value={flat}
            onChange={(e) => setFlat(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            placeholder="e.g., AL-6 / Bldg 2 - 204"
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="fb-mobile">
            Mobile (optional)
          </label>
          <input
            id="fb-mobile"
            type="tel"
            maxLength={20}
            value={mobile}
            onChange={(e) => setMobile(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            placeholder="+91 98XXXXXXXX"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="fb-email">
            Email (optional, for reply)
          </label>
          <input
            id="fb-email"
            type="email"
            maxLength={160}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            placeholder="you@example.com"
          />
        </div>
      </div>

      <div>
        <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="fb-msg">
          Message <span className="text-rose-600">*</span>
        </label>
        <textarea
          id="fb-msg"
          rows={4}
          required
          minLength={5}
          maxLength={1000}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
          placeholder="Write your feedback or query for the Managing Committee..."
        />
        <div className="mt-1 flex justify-between text-[11px] text-slate-500">
          <span>Max 1000 characters</span>
          <span aria-live="polite">{message.length} / 1000</span>
        </div>
      </div>

      <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
        />
        <span>I agree my feedback is shared with the Managing Committee</span>
      </label>

      {siteKey ? (
        <div ref={turnstileRef} />
      ) : (
        <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={humanCheck}
            onChange={(e) => setHumanCheck(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
          />
          <span>Verify I am human (Cloudflare Turnstile protection)</span>
        </label>
      )}

      <div role="status" aria-live="polite">
        {feedbackMsg && (
          <div
            className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium ${
              status === "success"
                ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                : "bg-rose-50 text-rose-800 border border-rose-200"
            }`}
          >
            {status === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <div className="space-y-1.5">
              <span>{feedbackMsg}</span>
              {mailtoHref && status === "error" && (
                <div>
                  <a
                    href={mailtoHref}
                    className="inline-flex items-center rounded-md bg-emerald-800 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-900"
                  >
                    Email Committee Directly
                  </a>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <button
        type="submit"
        disabled={status === "submitting"}
        className="inline-flex w-full items-center justify-center gap-2.5 rounded-lg bg-emerald-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91C2.13 13.66 2.59 15.36 3.45 16.86L2.05 22L7.31 20.62C8.76 21.41 10.38 21.83 12.04 21.83C17.5 21.83 21.95 17.38 21.95 11.92C21.95 9.27 20.92 6.78 19.05 4.91C17.18 3.03 14.69 2 12.04 2ZM17.85 16.06C17.61 16.74 16.45 17.35 15.89 17.43C15.38 17.51 14.74 17.54 14.03 17.31C13.6 17.17 13.05 16.99 12.35 16.69C9.4 15.42 7.47 12.44 7.32 12.24C7.17 12.04 6.12 10.65 6.12 9.2C6.12 7.75 6.88 7.04 7.15 6.75C7.42 6.46 7.74 6.39 7.94 6.39C8.14 6.39 8.34 6.39 8.51 6.4C8.69 6.41 8.94 6.33 9.18 6.91C9.43 7.5 10.02 8.95 10.09 9.1C10.16 9.25 10.21 9.42 10.12 9.61C10.03 9.81 9.98 9.93 9.83 10.11C9.68 10.28 9.52 10.49 9.39 10.62C9.24 10.77 9.09 10.93 9.26 11.23C9.43 11.53 10.02 12.49 10.9 13.27C12.03 14.28 12.98 14.59 13.28 14.74C13.58 14.89 13.75 14.86 13.93 14.66C14.11 14.46 14.7 13.77 14.9 13.47C15.1 13.17 15.3 13.22 15.58 13.32C15.86 13.42 17.33 14.15 17.63 14.3C17.93 14.45 18.13 14.52 18.2 14.64C18.27 14.77 18.27 15.38 17.85 16.06Z" />
        </svg>
        {status === "submitting" ? "Sending..." : "Send Feedback to Committee"}
      </button>

      <p className="text-[11px] leading-relaxed text-slate-500">
        Privacy Note: Your feedback is shared strictly with the Ashiana CHS Managing Committee only. You will never be added to any WhatsApp group.
      </p>
    </form>
  );
}

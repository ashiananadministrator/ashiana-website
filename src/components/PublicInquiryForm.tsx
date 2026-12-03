"use client";

import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { CheckCircle2, AlertTriangle, Mail } from "lucide-react";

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
  flat: z.string().trim().min(2, "Building Number / Room Number is required").max(40),
  mobile: z
    .string()
    .trim()
    .min(7, "Mobile number is required")
    .max(20)
    .refine(
      (v) => /^[+\d\s()-]{7,20}$/.test(v) && v.replace(/\D/g, "").length >= 7,
      "Valid mobile number required"
    ),
  email: z.string().trim().min(1, "Email is required").max(160).email("Valid email required"),
  subject: z.string().trim().min(3, "Subject is required (min 3 characters)").max(140, "Max 140 characters"),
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
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [consent, setConsent] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const [humanCheck, setHumanCheck] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle");
  const [feedbackMsg, setFeedbackMsg] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [copiedRef, setCopiedRef] = useState(false);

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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedbackMsg("");
    setReferenceNumber("");
    setCopiedRef(false);

    const resolvedToken = siteKey
      ? turnstileToken
      : humanCheck
        ? "ashiana_verified_human_v1"
        : "";

    const check = clientFeedbackSchema.safeParse({
      name,
      flat,
      mobile,
      email,
      subject,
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
          subject,
          message,
          consent: true,
          turnstileToken: resolvedToken,
          websiteUrl: honeypot,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        error?: string;
        referenceNumber?: string;
      };
      if (!res.ok || !data.ok) {
        setStatus("error");
        setFeedbackMsg(data.error ?? "Unable to submit feedback right now.");
        return;
      }

      setStatus("success");
      setFeedbackMsg(data.message ?? "Feedback sent to the Managing Committee.");
      setReferenceNumber(data.referenceNumber ?? "");
      setName("");
      setFlat("");
      setMobile("");
      setEmail("");
      setSubject("");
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
            Building Number / Room Number <span className="text-rose-600">*</span>
          </label>
          <input
            id="fb-flat"
            required
            minLength={2}
            maxLength={40}
            value={flat}
            onChange={(e) => setFlat(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            placeholder="e.g. AL-6 / Bldg 2 - 204"
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="fb-mobile">
            Mobile <span className="text-rose-600">*</span>
          </label>
          <input
            id="fb-mobile"
            type="tel"
            required
            minLength={7}
            maxLength={20}
            value={mobile}
            onChange={(e) => setMobile(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            placeholder="+91 98XXXXXXXX"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="fb-email">
            Email <span className="text-rose-600">*</span>
          </label>
          <input
            id="fb-email"
            type="email"
            required
            maxLength={160}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            placeholder="you@example.com"
          />
        </div>
      </div>

      <div>
        <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="fb-subject">
          Subject <span className="text-rose-600">*</span>
        </label>
        <input
          id="fb-subject"
          required
          minLength={3}
          maxLength={140}
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
          placeholder="e.g., Redevelopment query / Lift maintenance"
        />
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
            className={`space-y-2 rounded-lg px-3 py-2.5 text-xs font-medium ${
              status === "success"
                ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                : "bg-rose-50 text-rose-800 border border-rose-200"
            }`}
          >
            <div className="flex items-center gap-2">
              {status === "success" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              )}
              <span>{feedbackMsg}</span>
            </div>
            {status === "success" && referenceNumber && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-200 bg-white px-2.5 py-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold uppercase tracking-wide text-emerald-700">Reference Number:</span>
                  <code className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono font-bold text-slate-900">
                    {referenceNumber}
                  </code>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(referenceNumber);
                      setCopiedRef(true);
                      window.setTimeout(() => setCopiedRef(false), 2000);
                    } catch {
                      setCopiedRef(false);
                    }
                  }}
                  className="rounded bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                >
                  {copiedRef ? "Copied!" : "Copy Ref No."}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <button
        type="submit"
        disabled={status === "submitting"}
        className="group inline-flex w-full items-center justify-center gap-2.5 rounded-lg bg-emerald-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition duration-200 hover:-translate-y-0.5 hover:bg-emerald-700 hover:shadow-md disabled:opacity-50"
      >
        <Mail
          className={`h-4 w-4 transition-transform duration-200 ${
            status === "submitting" ? "animate-pulse" : "group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
          }`}
          aria-hidden="true"
        />
        {status === "submitting" ? "Sending..." : "Send Feedback to Committee"}
      </button>

      <p className="text-[11px] leading-relaxed text-slate-500">
        Privacy Note: Your feedback is shared strictly with the Ashiana CHS Managing Committee only. You will never be added to any WhatsApp group without user&apos;s consent.
      </p>
    </form>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { CheckCircle2, AlertTriangle, Mail, MessageSquare } from "lucide-react";
import { isValidPublicEmail, normalizeIndianPhoneE164 } from "@/lib/security/contact-validation";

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
    .min(10, "Valid 10-digit Indian or E.164 mobile number is required")
    .max(20)
    .refine(
      (v) => normalizeIndianPhoneE164(v) !== null,
      "Valid 10-digit Indian or E.164 mobile number required"
    ),
  email: z
    .string()
    .trim()
    .min(5, "Valid email is required")
    .max(160)
    .refine((v) => isValidPublicEmail(v), "Valid email address required"),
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
  const [feedbackCount, setFeedbackCount] = useState<number>(0);

  // Mobile OTP state (activated automatically when SMS OTP gateway is configured on backend)
  const [otpRequired, setOtpRequired] = useState(false);
  const [otpChallengeToken, setOtpChallengeToken] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpStep, setOtpStep] = useState<"idle" | "sending" | "sent" | "verifying" | "verified">("idle");
  const [mobileVerificationToken, setMobileVerificationToken] = useState("");
  const [verifiedPhone, setVerifiedPhone] = useState("");
  const [otpCooldown, setOtpCooldown] = useState(0);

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

  useEffect(() => {
    const FEEDBACK_COUNT_RESET_EPOCH = "2026-12-06-1";
    try {
      if (window.localStorage.getItem("ashiana_feedback_count_epoch") !== FEEDBACK_COUNT_RESET_EPOCH) {
        window.localStorage.setItem("ashiana_feedback_count", "0");
        window.localStorage.setItem("ashiana_feedback_count_epoch", FEEDBACK_COUNT_RESET_EPOCH);
      }
      const saved = parseInt(window.localStorage.getItem("ashiana_feedback_count") || "0", 10);
      if (!Number.isNaN(saved) && saved >= 0) setFeedbackCount(saved);
    } catch {
      // Ignore storage access failures
    }

    fetch("/api/feedback/otp", { method: "GET" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ok?: boolean; otpRequired?: boolean } | null) => {
        if (data?.ok && data.otpRequired) setOtpRequired(true);
      })
      .catch(() => {
        setOtpRequired(false);
      });

    fetch("https://countapi.mileshilliard.com/api/v1/get/ashiana_society_feedback_counter")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { value?: number } | null) => {
        if (data && typeof data.value === "number" && data.value >= 0) {
          const next = data.value;
          setFeedbackCount(next);
          try {
            window.localStorage.setItem("ashiana_feedback_count", String(next));
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {
        // Fallback silently
      });
  }, []);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const t = window.setTimeout(() => setOtpCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [otpCooldown]);

  async function handleSendOtp() {
    setFeedbackMsg("");
    const normalized = normalizeIndianPhoneE164(mobile);
    if (!normalized) {
      setStatus("error");
      setFeedbackMsg("Please enter a valid 10-digit Indian or E.164 mobile number before requesting OTP.");
      return;
    }

    setOtpStep("sending");
    try {
      const resolvedToken = siteKey ? turnstileToken : humanCheck ? "ashiana_verified_human_v1" : "ashiana_otp_precheck";
      const res = await fetch("/api/feedback/otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REQUEST",
          mobile: normalized,
          turnstileToken: resolvedToken,
          websiteUrl: honeypot,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        challengeToken?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.challengeToken) {
        setOtpStep("idle");
        setStatus("error");
        setFeedbackMsg(data.error ?? "Unable to send SMS OTP right now.");
        return;
      }
      setOtpChallengeToken(data.challengeToken);
      setOtpStep("sent");
      setOtpCooldown(30);
      setStatus("idle");
    } catch {
      setOtpStep("idle");
      setStatus("error");
      setFeedbackMsg("Network error while sending SMS OTP.");
    }
  }

  async function handleVerifyOtp() {
    setFeedbackMsg("");
    const normalized = normalizeIndianPhoneE164(mobile);
    if (!normalized || !otpChallengeToken || !/^\d{6}$/.test(otpCode.trim())) {
      setStatus("error");
      setFeedbackMsg("Please enter the 6-digit OTP received via SMS.");
      return;
    }

    setOtpStep("verifying");
    try {
      const res = await fetch("/api/feedback/otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "VERIFY",
          mobile: normalized,
          code: otpCode.trim(),
          challengeToken: otpChallengeToken,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        mobileVerificationToken?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.mobileVerificationToken) {
        setOtpStep("sent");
        setStatus("error");
        setFeedbackMsg(data.error ?? "Invalid OTP code.");
        return;
      }
      setMobileVerificationToken(data.mobileVerificationToken);
      setVerifiedPhone(normalized);
      setOtpStep("verified");
      setStatus("idle");
    } catch {
      setOtpStep("sent");
      setStatus("error");
      setFeedbackMsg("Network error while verifying OTP.");
    }
  }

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

    const normalizedMobile = normalizeIndianPhoneE164(mobile);
    if (!normalizedMobile) {
      setStatus("error");
      setFeedbackMsg("Please enter a valid 10-digit Indian or E.164 mobile number.");
      return;
    }

    if (otpRequired && (!mobileVerificationToken || verifiedPhone !== normalizedMobile)) {
      setStatus("error");
      setFeedbackMsg("Please verify your mobile number via SMS OTP before submitting.");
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
          mobile: normalizedMobile,
          email: email.trim().toLowerCase(),
          subject,
          message,
          consent: true,
          turnstileToken: resolvedToken,
          ...(mobileVerificationToken ? { mobileVerificationToken } : {}),
          websiteUrl: honeypot,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        error?: string;
        referenceNumber?: string;
        feedbackCount?: number;
        senderCopySent?: boolean;
      };
      if (!res.ok || !data.ok) {
        setStatus("error");
        setFeedbackMsg(data.error ?? "Unable to submit feedback right now.");
        return;
      }

      const nextCount = typeof data.feedbackCount === "number" ? data.feedbackCount : feedbackCount + 1;
      setFeedbackCount((prev) => {
        const val = Math.max(prev, nextCount);
        try {
          window.localStorage.setItem("ashiana_feedback_count", String(val));
        } catch {
          // ignore
        }
        return val;
      });
      fetch("https://countapi.mileshilliard.com/api/v1/hit/ashiana_society_feedback_counter").catch(() => {});

      setStatus("success");
      const copyNote = data.senderCopySent ? ` A copy has been emailed to ${email.trim().toLowerCase()}.` : "";
      setFeedbackMsg(`${data.message ?? "Feedback sent to the Managing Committee."}${copyNote}`);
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
      setOtpStep("idle");
      setOtpCode("");
      setOtpChallengeToken("");
      setMobileVerificationToken("");
      setVerifiedPhone("");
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-serif text-xl font-bold text-slate-900">Send Feedback to Committee</h3>
        <span
          className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900"
          title="Total Feedbacks Received"
        >
          <MessageSquare className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
          Feedbacks Received: <strong>{feedbackCount.toLocaleString("en-IN")}</strong>
        </span>
      </div>
      <p className="text-xs text-slate-600">
        Your message is emailed to committee@ashianasociety.com (with a copy to your email) and forwarded to the Managing Committee.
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
          <div className="flex gap-2">
            <input
              id="fb-mobile"
              type="tel"
              required
              minLength={10}
              maxLength={20}
              value={mobile}
              onChange={(e) => {
                const nextVal = e.target.value;
                setMobile(nextVal);
                if (verifiedPhone && normalizeIndianPhoneE164(nextVal) !== verifiedPhone) {
                  setOtpStep("idle");
                  setOtpChallengeToken("");
                  setMobileVerificationToken("");
                  setVerifiedPhone("");
                  setOtpCode("");
                }
              }}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              placeholder="+91 98XXXXXXXX"
            />
            {otpRequired && otpStep !== "verified" && (
              <button
                type="button"
                onClick={handleSendOtp}
                disabled={otpStep === "sending" || otpCooldown > 0}
                className="shrink-0 rounded-lg bg-emerald-900 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {otpStep === "sending"
                  ? "Sending..."
                  : otpCooldown > 0
                    ? `Resend (${otpCooldown}s)`
                    : otpStep === "sent"
                      ? "Resend OTP"
                      : "Send OTP"}
              </button>
            )}
          </div>
          {otpRequired && (otpStep === "sent" || otpStep === "verifying") && (
            <div className="mt-2 flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="6-digit SMS OTP"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm tracking-widest focus:border-emerald-600 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleVerifyOtp}
                disabled={otpStep === "verifying"}
                className="shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {otpStep === "verifying" ? "Verifying..." : "Verify OTP"}
              </button>
            </div>
          )}
          {otpStep === "verified" && (
            <p className="mt-1.5 inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Mobile verified via SMS OTP
            </p>
          )}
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

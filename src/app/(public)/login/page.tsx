"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { startAuthentication } from "@simplewebauthn/browser";
import { ShieldCheck, KeyRound, Mail, Smartphone, Fingerprint, AlertCircle } from "lucide-react";
import { apiFetch } from "@/lib/client/api";

type AuthMode = "PASSWORD" | "EMAIL_OTP";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>("PASSWORD");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [otpEmail, setOtpEmail] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);

  const [mfaStep, setMfaStep] = useState(false);
  const [mfaMethod, setMfaMethod] = useState<"TOTP" | "WEBAUTHN" | "EMAIL_OTP">("EMAIL_OTP");
  const [mfaCode, setMfaCode] = useState("");
  const [userRole, setUserRole] = useState<string>("RESIDENT");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  function routeByRole(role: string) {
    if (["ADMIN", "CHAIRMAN", "SECRETARY", "TREASURER"].includes(role)) {
      router.push("/admin");
    } else if (role === "GATE_GUARD") {
      router.push("/guard");
    } else {
      router.push("/resident");
    }
    router.refresh();
  }

  async function handlePasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setInfo("");
    setLoading(true);

    const { ok, data } = await apiFetch<{
      authenticated?: boolean;
      mfaRequired?: boolean;
      mfaMethod?: "TOTP" | "WEBAUTHN" | "EMAIL_OTP";
      user?: { role: string };
      error?: string;
    }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ identifier, password }),
    });

    setLoading(false);
    if (!ok) {
      setError(data.error ?? "Authentication failed.");
      return;
    }

    const role = data.user?.role ?? "RESIDENT";
    setUserRole(role);

    if (data.mfaRequired) {
      setMfaStep(true);
      setMfaMethod(data.mfaMethod ?? "EMAIL_OTP");
      if (data.mfaMethod === "EMAIL_OTP" && identifier.includes("@")) {
        setOtpEmail(identifier);
        await apiFetch("/api/auth/otp", {
          method: "POST",
          body: JSON.stringify({ action: "REQUEST", email: identifier }),
        });
        setInfo("MFA verification code dispatched to your registered email.");
      }
      return;
    }

    routeByRole(role);
  }

  async function handleRequestOtp() {
    setError("");
    setInfo("");
    setLoading(true);
    const { ok, data } = await apiFetch<{ message?: string; error?: string }>("/api/auth/otp", {
      method: "POST",
      body: JSON.stringify({ action: "REQUEST", email: otpEmail }),
    });
    setLoading(false);
    if (!ok) {
      setError(data.error ?? "Unable to send verification code.");
      return;
    }
    setOtpSent(true);
    setInfo(data.message ?? "Verification code sent.");
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    const { ok, data } = await apiFetch<{ verified?: boolean; role?: string; error?: string }>(
      "/api/auth/otp",
      {
        method: "POST",
        body: JSON.stringify({
          action: "VERIFY",
          email: otpEmail || identifier,
          code: mfaStep ? mfaCode : otpCode,
        }),
      }
    );
    setLoading(false);
    if (!ok) {
      setError(data.error ?? "Invalid OTP code.");
      return;
    }
    routeByRole(data.role ?? userRole);
  }

  async function handleVerifyTotp(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    const { ok, data } = await apiFetch<{ mfaVerified?: boolean; error?: string }>(
      "/api/auth/mfa/totp",
      {
        method: "POST",
        body: JSON.stringify({ action: "VERIFY", code: mfaCode }),
      }
    );
    setLoading(false);
    if (!ok) {
      setError(data.error ?? "Invalid TOTP code.");
      return;
    }
    routeByRole(userRole);
  }

  async function handleWebAuthnVerify() {
    setError("");
    setLoading(true);
    try {
      const optRes = await apiFetch<{ options?: Parameters<typeof startAuthentication>[0]["optionsJSON"]; error?: string }>(
        "/api/auth/webauthn",
        {
          method: "POST",
          body: JSON.stringify({ action: "AUTH_OPTIONS" }),
        }
      );
      if (!optRes.ok || !optRes.data.options) {
        setError(optRes.data.error ?? "No passkey enrolled for this account.");
        setLoading(false);
        return;
      }

      const assertion = await startAuthentication({ optionsJSON: optRes.data.options });
      const verRes = await apiFetch<{ mfaVerified?: boolean; error?: string }>("/api/auth/webauthn", {
        method: "POST",
        body: JSON.stringify({
          action: "AUTH_VERIFY",
          response: assertion as unknown as Record<string, unknown>,
        }),
      });
      if (!verRes.ok) {
        setError(verRes.data.error ?? "Passkey verification failed.");
        setLoading(false);
        return;
      }
      routeByRole(userRole);
    } catch {
      setError("Passkey prompt cancelled or unsupported on this browser.");
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-white p-8 shadow-2xl">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-slate-900 text-amber-400">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">Ashiana Society Zero-Trust Sign In</h1>
          <p className="mt-1 text-xs text-slate-500">
            Protected by __Host- HttpOnly cookies, token rotation, &amp; hardware MFA
          </p>
        </div>

        {error && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {info && (
          <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
            {info}
          </div>
        )}

        {mfaStep ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              Committee / Privileged MFA required ({mfaMethod}). Complete your second factor to unlock Admin access.
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <button
                type="button"
                onClick={() => setMfaMethod("EMAIL_OTP")}
                className={`rounded-lg border px-2 py-2 font-semibold ${mfaMethod === "EMAIL_OTP" ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 text-slate-700"}`}
              >
                Email OTP
              </button>
              <button
                type="button"
                onClick={() => setMfaMethod("TOTP")}
                className={`rounded-lg border px-2 py-2 font-semibold ${mfaMethod === "TOTP" ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 text-slate-700"}`}
              >
                TOTP App
              </button>
              <button
                type="button"
                onClick={() => setMfaMethod("WEBAUTHN")}
                className={`rounded-lg border px-2 py-2 font-semibold ${mfaMethod === "WEBAUTHN" ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 text-slate-700"}`}
              >
                Passkey
              </button>
            </div>

            {mfaMethod === "WEBAUTHN" ? (
              <button
                type="button"
                disabled={loading}
                onClick={handleWebAuthnVerify}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
              >
                <Fingerprint className="h-4 w-4 text-amber-400" />
                Verify with Hardware Passkey / Biometrics
              </button>
            ) : (
              <form
                onSubmit={mfaMethod === "TOTP" ? handleVerifyTotp : handleVerifyOtp}
                className="space-y-3"
              >
                <label className="block text-xs font-semibold text-slate-700" htmlFor="mfa-code">
                  Enter 6-digit {mfaMethod === "TOTP" ? "Authenticator TOTP" : "Email OTP"} Code
                </label>
                <input
                  id="mfa-code"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-center font-mono text-lg tracking-widest focus:border-amber-500 focus:outline-none"
                  placeholder="000000"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400"
                >
                  {loading ? "Verifying..." : "Verify & Enter Dashboard"}
                </button>
              </form>
            )}
          </div>
        ) : (
          <>
            <div className="mb-5 grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setMode("PASSWORD")}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 ${mode === "PASSWORD" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"}`}
              >
                <KeyRound className="h-3.5 w-3.5" />
                Password
              </button>
              <button
                type="button"
                onClick={() => setMode("EMAIL_OTP")}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 ${mode === "EMAIL_OTP" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"}`}
              >
                <Mail className="h-3.5 w-3.5" />
                Resident OTP
              </button>
            </div>

            {mode === "PASSWORD" ? (
              <form onSubmit={handlePasswordLogin} className="space-y-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="login-id">
                    Email or E.164 Phone (+91...)
                  </label>
                  <input
                    id="login-id"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
                    placeholder="resident302@ashianasociety.com"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="login-pw">
                    Password
                  </label>
                  <input
                    id="login-pw"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
                    placeholder="••••••••••••"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {loading ? "Signing in..." : "Sign In"}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="otp-email">
                    Registered Resident Email
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="otp-email"
                      type="email"
                      required
                      value={otpEmail}
                      onChange={(e) => setOtpEmail(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
                      placeholder="resident302@ashianasociety.com"
                    />
                    <button
                      type="button"
                      disabled={loading || !otpEmail}
                      onClick={handleRequestOtp}
                      className="shrink-0 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Send OTP
                    </button>
                  </div>
                </div>
                {otpSent && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor="otp-code">
                      6-Digit Email Code
                    </label>
                    <input
                      id="otp-code"
                      inputMode="numeric"
                      pattern="\d{6}"
                      maxLength={6}
                      required
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-center font-mono text-lg tracking-widest focus:border-amber-500 focus:outline-none"
                      placeholder="000000"
                    />
                    <button
                      type="submit"
                      disabled={loading}
                      className="mt-3 w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
                    >
                      Verify OTP &amp; Sign In
                    </button>
                  </div>
                )}
              </form>
            )}
          </>
        )}

        <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-500">
          <Link href="/" className="hover:text-slate-900">
            &larr; Public Portal
          </Link>
          <span className="inline-flex items-center gap-1">
            <Smartphone className="h-3.5 w-3.5" /> Rate-limited (5 / 15m)
          </span>
        </div>
      </div>
    </div>
  );
}

import nodemailer from "nodemailer";

export interface CommitteeFeedbackEmailInput {
  referenceNumber?: string;
  feedbackNumber?: string;
  name: string;
  flat?: string;
  mobile?: string;
  email?: string;
  subject?: string;
  message: string;
  timestampIst: string;
}

export interface EmailSendResult {
  ok: boolean;
  provider: "resend" | "smtp" | "none";
  messageId?: string;
  errorCode?: string;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function stripHeaderInjection(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

export function buildFeedbackEmailPayload(input: CommitteeFeedbackEmailInput): {
  subject: string;
  text: string;
  html: string;
} {
  const safeFlat = input.flat && input.flat.length > 0 ? input.flat : "Not provided";
  const safeMobile = input.mobile && input.mobile.length > 0 ? input.mobile : "Not provided";
  const safeEmail = input.email && input.email.length > 0 ? input.email : "Not provided";
  const safeRef = input.referenceNumber ? stripHeaderInjection(input.referenceNumber) : "";

  const rawSubject = input.subject ? stripHeaderInjection(input.subject) : "";
  const baseSubject =
    rawSubject.length > 0
      ? rawSubject
      : stripHeaderInjection(`[Ashiana CHS Feedback] ${input.name}${input.flat ? ` (${input.flat})` : ""}`);
  const subject = (safeRef ? `[${safeRef}] ${baseSubject}` : baseSubject).slice(0, 180);

  const text = [
    "New Feedback Submitted on ashianasociety.com",
    "--------------------------------------------",
    ...(safeRef ? [`Reference No.: ${safeRef}`] : []),
    `Name: ${input.name}`,
    `Building Number / Room Number: ${safeFlat}`,
    `Mobile: ${safeMobile}`,
    `Email: ${safeEmail}`,
    `Time (IST): ${input.timestampIst}`,
    "",
    "Message:",
    input.message,
  ].join("\n");

  const refRowHtml = safeRef
    ? `<tr><td style="padding:6px 0;color:#475569;"><strong>Reference No.</strong></td><td style="padding:6px 0;"><strong style="color:#0f766e;">${escapeHtml(safeRef)}</strong></td></tr>\n      `
    : "";

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:24px;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-top:4px solid #d97706;border-radius:10px;padding:24px;">
    <h2 style="margin:0 0 12px;font-size:18px;color:#0f172a;">New Website Feedback — Ashiana CHS</h2>
    <table style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:16px;">
      ${refRowHtml}<tr><td style="padding:6px 0;color:#475569;width:165px;"><strong>Name</strong></td><td style="padding:6px 0;">${escapeHtml(input.name)}</td></tr>
      <tr><td style="padding:6px 0;color:#475569;"><strong>Building / Room No.</strong></td><td style="padding:6px 0;">${escapeHtml(safeFlat)}</td></tr>
      <tr><td style="padding:6px 0;color:#475569;"><strong>Mobile</strong></td><td style="padding:6px 0;">${escapeHtml(safeMobile)}</td></tr>
      <tr><td style="padding:6px 0;color:#475569;"><strong>Email</strong></td><td style="padding:6px 0;">${escapeHtml(safeEmail)}</td></tr>
      <tr><td style="padding:6px 0;color:#475569;"><strong>Time (IST)</strong></td><td style="padding:6px 0;">${escapeHtml(input.timestampIst)}</td></tr>
    </table>
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px;font-size:14px;line-height:1.5;white-space:pre-wrap;">${escapeHtml(input.message)}</div>
    <p style="margin:16px 0 0;font-size:12px;color:#64748b;">Sent from ashianasociety.com Get In Touch form.</p>
  </div>
</body>
</html>`;

  return { subject, text, html };
}

export async function sendCommitteeFeedbackEmail(
  input: CommitteeFeedbackEmailInput,
  fetchImpl: typeof fetch = fetch
): Promise<EmailSendResult> {
  const toEmail = process.env.FEEDBACK_TO_EMAIL || "committee@ashianasociety.com";
  const fromEmail = process.env.FEEDBACK_FROM_EMAIL || "Ashiana Portal <noreply@ashianasociety.com>";
  const payload = buildFeedbackEmailPayload(input);
  const replyTo =
    input.email && input.email.length > 0 ? stripHeaderInjection(input.email) : undefined;

  const resendApiKey = process.env.RESEND_API_KEY;
  if (resendApiKey) {
    try {
      const res = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [toEmail],
          ...(replyTo ? { reply_to: replyTo } : {}),
          subject: payload.subject,
          text: payload.text,
          html: payload.html,
        }),
        signal: AbortSignal.timeout(5000),
      });

      if (!res.ok) {
        return { ok: false, provider: "resend", errorCode: `RESEND_HTTP_${res.status}` };
      }
      const data = (await res.json().catch(() => ({}))) as { id?: string };
      return { ok: true, provider: "resend", messageId: data.id };
    } catch {
      return { ok: false, provider: "resend", errorCode: "RESEND_NETWORK_ERROR" };
    }
  }

  const smtpHost = process.env.SMTP_HOST;
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;
  if (smtpHost && smtpUser && smtpPass) {
    try {
      const port = Number(process.env.SMTP_PORT || "587");
      const secure = process.env.SMTP_SECURE === "true" || port === 465;
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port,
        secure,
        auth: { user: smtpUser, pass: smtpPass },
        connectionTimeout: 5000,
        greetingTimeout: 5000,
        socketTimeout: 5000,
      });

      const info = await transporter.sendMail({
        from: fromEmail,
        to: toEmail,
        ...(replyTo ? { replyTo } : {}),
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
      });

      return { ok: true, provider: "smtp", messageId: info.messageId };
    } catch {
      return { ok: false, provider: "smtp", errorCode: "SMTP_SEND_FAILED" };
    }
  }

  return { ok: false, provider: "none", errorCode: "EMAIL_PROVIDER_NOT_CONFIGURED" };
}

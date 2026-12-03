import crypto from "node:crypto";

export interface FeedbackSheetLogInput {
  name: string;
  buildingRoom: string;
  mobile: string;
  email: string;
  subject: string;
  message: string;
  timestampIst: string;
  feedbackNumber?: string;
  referenceNumber?: string;
  source?: string;
}

export interface FeedbackSheetLogResult {
  ok: boolean;
  provider: "apps-script" | "fallback";
  feedbackNumber: string;
  referenceNumber: string;
  loggedToSheet: boolean;
  errorCode?: string;
}

/**
 * Formats a 1-based sequence integer as a zero-padded 4-digit feedback number (e.g. 1 -> "0001").
 */
export function formatFeedbackNumber(seq: number): string {
  const safe = Number.isFinite(seq) && seq >= 1 ? Math.floor(seq) : 1;
  return String(safe).padStart(4, "0");
}

/**
 * Builds the canonical feedback reference string:
 *   "FB-0001 / AL-6 / Bldg 2 - 204"
 */
export function formatFeedbackReferenceNumber(seq: number | string, buildingRoom: string): string {
  const rawDigits =
    typeof seq === "number"
      ? String(Number.isFinite(seq) && seq >= 1 ? Math.floor(seq) : 1)
      : String(seq).replace(/[^\d]/g, "");
  const seqDigits = rawDigits.length > 0 ? rawDigits.padStart(4, "0") : "0001";

  const normalizedUnit =
    buildingRoom
      .replace(/[\r\n\t]+/g, " ")
      .replace(/\s+/g, " ")
      .trim() || "UNSPECIFIED";

  return `FB-${seqDigits} / ${normalizedUnit}`;
}

export function generateFallbackFeedbackNumber(): string {
  return formatFeedbackNumber(crypto.randomInt(1, 10000));
}

/**
 * Logs public feedback to the committee Google Sheet (via GOOGLE_SHEETS_WEBHOOK_URL Apps Script)
 * and obtains the sequential 4-digit feedback number when available. Falls back cleanly to a
 * generated 4-digit reference number when no webhook is configured or if the webhook fails.
 */
export async function logFeedbackToGoogleSheet(
  input: FeedbackSheetLogInput,
  fetchImpl: typeof fetch = fetch
): Promise<FeedbackSheetLogResult> {
  const webhookUrl = (process.env.GOOGLE_SHEETS_WEBHOOK_URL || "").trim();
  const fallbackNumber = input.feedbackNumber || generateFallbackFeedbackNumber();
  const fallbackRef =
    input.referenceNumber || formatFeedbackReferenceNumber(fallbackNumber, input.buildingRoom);

  if (!webhookUrl) {
    return {
      ok: false,
      provider: "fallback",
      feedbackNumber: fallbackNumber,
      referenceNumber: fallbackRef,
      loggedToSheet: false,
      errorCode: "SHEETS_WEBHOOK_NOT_CONFIGURED",
    };
  }

  try {
    const res = await fetchImpl(webhookUrl, {
      method: "POST",
      redirect: "follow",
      headers: {
        "Content-Type": "text/plain;charset=utf-8",
      },
      body: JSON.stringify({
        name: input.name,
        buildingRoom: input.buildingRoom,
        flat: input.buildingRoom,
        mobile: input.mobile,
        email: input.email,
        subject: input.subject,
        message: input.message,
        timestampIst: input.timestampIst,
        source: input.source || "ashianasociety.com",
      }),
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      return {
        ok: false,
        provider: "apps-script",
        feedbackNumber: fallbackNumber,
        referenceNumber: fallbackRef,
        loggedToSheet: false,
        errorCode: `SHEETS_HTTP_${res.status}`,
      };
    }

    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      feedbackNumber?: string;
      referenceNumber?: string;
    };

    if (!data.ok || !data.referenceNumber || !data.feedbackNumber) {
      return {
        ok: false,
        provider: "apps-script",
        feedbackNumber: fallbackNumber,
        referenceNumber: fallbackRef,
        loggedToSheet: false,
        errorCode: "SHEETS_INVALID_RESPONSE",
      };
    }

    return {
      ok: true,
      provider: "apps-script",
      feedbackNumber: data.feedbackNumber,
      referenceNumber: data.referenceNumber,
      loggedToSheet: true,
    };
  } catch {
    return {
      ok: false,
      provider: "apps-script",
      feedbackNumber: fallbackNumber,
      referenceNumber: fallbackRef,
      loggedToSheet: false,
      errorCode: "SHEETS_NETWORK_ERROR",
    };
  }
}

export interface WhatsAppSendResult {
  ok: boolean;
  provider: "cloud" | "baileys";
  deliveredCount: number;
  errorCode?: string;
}

export interface WhatsAppNotifier {
  send(text: string): Promise<WhatsAppSendResult>;
}

export interface CommitteeFeedbackWhatsAppInput {
  referenceNumber?: string;
  name: string;
  flat?: string;
  mobile?: string;
  subject?: string;
  message: string;
  timestampIst?: string;
}

export function formatIstTimestamp(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

export function formatCommitteeFeedbackWhatsAppText(input: CommitteeFeedbackWhatsAppInput): string {
  const flatVal = input.flat && input.flat.length > 0 ? input.flat : "Not provided";
  const mobileVal = input.mobile && input.mobile.length > 0 ? input.mobile : "Not provided";
  const istTime = input.timestampIst ?? formatIstTimestamp();

  return [
    "📩 New Feedback (website)",
    ...(input.referenceNumber && input.referenceNumber.length > 0 ? [`Ref No.: ${input.referenceNumber}`] : []),
    `Name: ${input.name}`,
    `Building / Room: ${flatVal}`,
    `Mobile: ${mobileVal}`,
    ...(input.subject && input.subject.length > 0 ? [`Subject: ${input.subject}`] : []),
    `Message: ${input.message}`,
    `Time: ${istTime}`,
  ].join("\n");
}

/**
 * Adapter 1 (default): Meta WhatsApp Cloud API -> sends to COMMITTEE_ADMIN_NUMBERS (comma-separated).
 */
export class MetaCloudWhatsAppNotifier implements WhatsAppNotifier {
  constructor(
    private readonly config: {
      accessToken: string;
      phoneNumberId: string;
      adminNumbers: string[];
      templateName?: string;
      templateLang?: string;
      apiVersion?: string;
    },
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  async send(text: string): Promise<WhatsAppSendResult> {
    if (!this.config.accessToken || !this.config.phoneNumberId || this.config.adminNumbers.length === 0) {
      return { ok: false, provider: "cloud", deliveredCount: 0, errorCode: "CLOUD_NOT_CONFIGURED" };
    }

    const version = this.config.apiVersion || "v21.0";
    const endpoint = `https://graph.facebook.com/${version}/${encodeURIComponent(this.config.phoneNumberId)}/messages`;
    let deliveredCount = 0;
    let lastErrorCode: string | undefined;

    for (const rawNum of this.config.adminNumbers) {
      const to = rawNum.replace(/[^\d]/g, "");
      if (!to) continue;

      const bodyPayload = this.config.templateName
        ? {
            messaging_product: "whatsapp",
            to,
            type: "template",
            template: {
              name: this.config.templateName,
              language: { code: this.config.templateLang || "en" },
              components: [
                {
                  type: "body",
                  parameters: [{ type: "text", text: text.slice(0, 1024) }],
                },
              ],
            },
          }
        : {
            messaging_product: "whatsapp",
            recipient_type: "individual",
            to,
            type: "text",
            text: { preview_url: false, body: text.slice(0, 4096) },
          };

      try {
        const res = await this.fetchImpl(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.config.accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(bodyPayload),
          signal: AbortSignal.timeout(5000),
        });

        if (res.ok) {
          deliveredCount += 1;
        } else {
          lastErrorCode = `META_CLOUD_HTTP_${res.status}`;
        }
      } catch {
        lastErrorCode = "META_CLOUD_NETWORK_ERROR";
      }
    }

    return deliveredCount > 0
      ? { ok: true, provider: "cloud", deliveredCount }
      : { ok: false, provider: "cloud", deliveredCount: 0, errorCode: lastErrorCode || "META_CLOUD_FAILED" };
  }
}

/**
 * Adapter 2: Separate Baileys microservice (NOT in web bundle) posting to WHATSAPP_GROUP_JID.
 */
export class BaileysServiceWhatsAppNotifier implements WhatsAppNotifier {
  constructor(
    private readonly config: {
      serviceUrl: string;
      apiSecret: string;
      groupJid: string;
    },
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  async send(text: string): Promise<WhatsAppSendResult> {
    if (!this.config.serviceUrl || !this.config.apiSecret || !this.config.groupJid) {
      return { ok: false, provider: "baileys", deliveredCount: 0, errorCode: "BAILEYS_NOT_CONFIGURED" };
    }

    const endpoint = `${this.config.serviceUrl.replace(/\/$/, "")}/send`;
    try {
      const res = await this.fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Baileys-Secret": this.config.apiSecret,
        },
        body: JSON.stringify({
          groupJid: this.config.groupJid,
          text,
        }),
        signal: AbortSignal.timeout(5000),
      });

      if (!res.ok) {
        return { ok: false, provider: "baileys", deliveredCount: 0, errorCode: `BAILEYS_HTTP_${res.status}` };
      }

      return { ok: true, provider: "baileys", deliveredCount: 1 };
    } catch {
      return { ok: false, provider: "baileys", deliveredCount: 0, errorCode: "BAILEYS_NETWORK_ERROR" };
    }
  }
}

export function createWhatsAppNotifier(fetchImpl: typeof fetch = fetch): WhatsAppNotifier {
  const provider = (
    process.env.FEEDBACK_WHATSAPP_PROVIDER ||
    process.env.WHATSAPP_PROVIDER ||
    "cloud"
  ).toLowerCase();

  if (provider === "baileys") {
    return new BaileysServiceWhatsAppNotifier(
      {
        serviceUrl: process.env.BAILEYS_SERVICE_URL || "",
        apiSecret: process.env.BAILEYS_API_SECRET || "",
        groupJid: process.env.WHATSAPP_GROUP_JID || "",
      },
      fetchImpl
    );
  }

  const adminNumbers = (process.env.COMMITTEE_ADMIN_NUMBERS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  return new MetaCloudWhatsAppNotifier(
    {
      accessToken: process.env.WHATSAPP_CLOUD_ACCESS_TOKEN || "",
      phoneNumberId: process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID || "",
      adminNumbers,
      templateName: process.env.WHATSAPP_CLOUD_TEMPLATE_NAME || undefined,
      templateLang: process.env.WHATSAPP_CLOUD_TEMPLATE_LANG || "en",
    },
    fetchImpl
  );
}

/**
 * Retries WhatsApp delivery up to `maxAttempts` (default 3) with exponential backoff.
 */
export async function sendWhatsAppWithRetry(
  notifier: WhatsAppNotifier,
  text: string,
  options: { maxAttempts?: number; baseDelayMs?: number } = {}
): Promise<WhatsAppSendResult & { attempts: number }> {
  const maxAttempts = options.maxAttempts ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 500;
  let lastResult: WhatsAppSendResult = {
    ok: false,
    provider: "cloud",
    deliveredCount: 0,
    errorCode: "NOT_ATTEMPTED",
  };

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    lastResult = await notifier.send(text);
    if (lastResult.ok) {
      return { ...lastResult, attempts: attempt };
    }
    if (attempt < maxAttempts && baseDelayMs > 0) {
      const waitMs = baseDelayMs * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }

  return { ...lastResult, attempts: maxAttempts };
}

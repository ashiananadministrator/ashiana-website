import { z } from "zod";
import { getServerEnv } from "@/lib/env";
import { timingSafeEqualString, verifyHmacTimingSafe } from "@/lib/security/crypto";

export const COMMITTEE_WHATSAPP_ROLES = new Set(["ADMIN", "SECRETARY", "CHAIRMAN"]);

export type CommitteeCommandVerb = "RESOLVE" | "IN_PROGRESS" | "REJECT";

export interface ParsedCommitteeCommand {
  verb: CommitteeCommandVerb;
  ticketCode: string;
  note: string;
}

/**
 * Verifies inbound WhatsApp webhook authenticity BEFORE parsing JSON.
 * Supports X-Hub-Signature-256 (HMAC-SHA256 of raw body) or X-Webhook-Secret with constant-time compare.
 */
export function verifyWhatsappWebhookAuth(
  rawBody: string,
  headers: {
    hubSignature256: string | null;
    webhookSecret: string | null;
  }
): boolean {
  const secret = getServerEnv().WHATSAPP_WEBHOOK_SECRET;

  if (headers.hubSignature256) {
    return verifyHmacTimingSafe(rawBody, headers.hubSignature256, secret);
  }

  if (headers.webhookSecret) {
    return timingSafeEqualString(headers.webhookSecret.trim(), secret);
  }

  return false;
}

/**
 * Replay attack protection: rejects timestamps older than 5 minutes (or > 60s in future).
 */
export function isWebhookTimestampFresh(epochSecondsOrMs: number): boolean {
  const tsSeconds =
    epochSecondsOrMs > 1_000_000_000_000
      ? Math.floor(epochSecondsOrMs / 1000)
      : Math.floor(epochSecondsOrMs);
  const nowSeconds = Math.floor(Date.now() / 1000);
  const diff = nowSeconds - tsSeconds;
  return diff <= 300 && diff >= -60;
}

export const inboundWhatsappPayloadSchema = z
  .object({
    messageId: z.string().min(3).max(160),
    timestamp: z.number().finite(),
    senderPhone: z.string().min(8).max(32),
    groupJid: z.string().max(128).optional(),
    text: z.string().min(1).max(3000),
    mediaBase64: z.string().max(8_000_000).optional(),
    category: z
      .enum(["MAINTENANCE", "SECURITY", "CLEANLINESS", "WATER_SUPPLY", "REDEVELOPMENT", "GENERAL"])
      .optional(),
  })
  .strict();

export type InboundWhatsappPayload = z.infer<typeof inboundWhatsappPayloadSchema>;

/**
 * Parses committee status commands such as:
 *   #resolve ASH-2026-0412 Fixed motor pump
 *   #inprogress ASH-2026-0412 Plumber assigned
 *   #reject ASH-2026-0412 Duplicate request
 */
export function parseCommitteeCommand(text: string): ParsedCommitteeCommand | null {
  const match = text
    .trim()
    .match(/^#(resolve|inprogress|reject)\s+(ASH-\d{4}-\d{4})\b(?:\s+([\s\S]*))?$/i);
  if (!match) return null;

  const rawVerb = (match[1] ?? "").toLowerCase();
  const ticketCode = (match[2] ?? "").toUpperCase();
  const note = (match[3] ?? "").trim();

  const verbMap: Record<string, CommitteeCommandVerb> = {
    resolve: "RESOLVE",
    inprogress: "IN_PROGRESS",
    reject: "REJECT",
  };

  const verb = verbMap[rawVerb];
  if (!verb) return null;

  return {
    verb,
    ticketCode,
    note: note || `Updated via WhatsApp (${verb})`,
  };
}

export function extractTicketCodeReference(text: string): string | null {
  const match = text.match(/\b(ASH-\d{4}-\d{4})\b/i);
  return match?.[1]?.toUpperCase() ?? null;
}

export function inferCategoryFromText(
  text: string
): "MAINTENANCE" | "SECURITY" | "CLEANLINESS" | "WATER_SUPPLY" | "REDEVELOPMENT" | "GENERAL" {
  const lower = text.toLowerCase();
  if (/(water|tank|pipe|leak|pump|tap)/.test(lower)) return "WATER_SUPPLY";
  if (/(guard|gate|cctv|security|intruder|parking)/.test(lower)) return "SECURITY";
  if (/(garbage|clean|sweep|drain|hygiene|pest)/.test(lower)) return "CLEANLINESS";
  if (/(redevelop|pmc|sgbm|tender|annexure|agm)/.test(lower)) return "REDEVELOPMENT";
  if (/(lift|elevator|light|electric|paint|stair|repair)/.test(lower)) return "MAINTENANCE";
  return "GENERAL";
}

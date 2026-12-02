import { Prisma } from "@prisma/client";
import { getServerEnv } from "@/lib/env";
import { withRlsContext } from "@/lib/db/prisma";
import { signHmacSha256 } from "@/lib/security/crypto";
import { generateUuidV7 } from "@/lib/security/uuid";

export type AuditAction =
  | "AUTH_LOGIN_SUCCESS"
  | "AUTH_LOGIN_FAILED"
  | "AUTH_MFA_CHALLENGE_ISSUED"
  | "AUTH_MFA_VERIFIED"
  | "AUTH_MFA_FAILED"
  | "AUTH_LOGOUT"
  | "AUTH_TOKEN_REFRESHED"
  | "AUTH_TOKEN_REUSE_DETECTED"
  | "PII_UNMASK"
  | "ROLE_CHANGED"
  | "BILL_CREATED"
  | "BILL_UPDATED"
  | "LEDGER_EXPORTED"
  | "NOTICE_PUBLISHED"
  | "TICKET_CREATED"
  | "TICKET_UPDATED"
  | "AMENITY_BOOKED"
  | "GATE_PASS_CREATED"
  | "GATE_PASS_VERIFIED"
  | "GATE_PASS_REJECTED"
  | "WALK_IN_LOGGED"
  | "EMERGENCY_ALERT_TRIGGERED"
  | "FEEDBACK_CREATED_WEB"
  | "FEEDBACK_CREATED_WHATSAPP"
  | "FEEDBACK_STATUS_UPDATED"
  | "FEEDBACK_VISIBILITY_TOGGLED"
  | "WHATSAPP_SYNC_SENT"
  | "WHATSAPP_SYNC_FAILED"
  | "WHATSAPP_SYNC_RETRY"
  | "WHATSAPP_WEBHOOK_INVALID_SIGNATURE"
  | "UNVERIFIED_SENDER_ATTEMPT"
  | "UNAUTHORIZED_WHATSAPP_COMMAND"
  | "FILE_UPLOADED"
  | "FILE_DOWNLOADED";

export interface WriteAuditInput {
  actorId?: string | null;
  role: string;
  action: AuditAction;
  targetResource: string;
  ipAddress: string;
  userAgent: string;
  metadata?: Record<string, unknown>;
}

const REDACTED_KEYS = new Set([
  "password",
  "passwordhash",
  "token",
  "secret",
  "totpsecret",
  "apikey",
  "authorization",
]);

function redactMetadata(
  raw?: Record<string, unknown>
): Prisma.InputJsonValue {
  if (!raw) return {};
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (REDACTED_KEYS.has(k.toLowerCase())) {
      clean[k] = "[REDACTED]";
    } else {
      clean[k] = v;
    }
  }
  return clean as Prisma.InputJsonValue;
}

/**
 * Writes an immutable, hash-chained entry to `audit_logs`.
 * Never throws out to caller if secondary logging fails unless explicitly critical,
 * though DB errors are surfaced to server stderr for alerting.
 */
export async function writeAuditLog(input: WriteAuditInput): Promise<void> {
  try {
    const secret = getServerEnv().AUDIT_HMAC_SECRET;
    const timestamp = new Date();
    const id = generateUuidV7();
    const cleanMeta = redactMetadata(input.metadata);

    await withRlsContext({ role: "SYSTEM_INTERNAL" }, async (tx) => {
      const latest = await tx.auditLog.findFirst({
        orderBy: { timestamp: "desc" },
        select: { entryHash: true },
      });
      const prevHash = latest?.entryHash ?? "GENESIS";
      const canonical = [
        prevHash,
        id,
        timestamp.toISOString(),
        input.actorId ?? "ANONYMOUS",
        input.role,
        input.action,
        input.targetResource,
        input.ipAddress,
      ].join("|");

      const entryHash = signHmacSha256(canonical, secret);

      await tx.auditLog.create({
        data: {
          id,
          actorId: input.actorId ?? null,
          role: input.role,
          action: input.action,
          targetResource: input.targetResource,
          ipAddress: input.ipAddress.slice(0, 64),
          userAgent: input.userAgent.slice(0, 256),
          metadata: cleanMeta,
          prevHash,
          entryHash,
          timestamp,
        },
      });
    });
  } catch (err) {
    console.error("[AUDIT_LOG_WRITE_ERROR]", err instanceof Error ? err.message : "unknown");
  }
}

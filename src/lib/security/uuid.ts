import crypto from "node:crypto";
import { z } from "zod";

/**
 * Generates an RFC 9562 UUIDv7 (Unix epoch millisecond-ordered + CSPRNG random bits).
 * Prevents sequential integer enumeration attacks while maintaining B-tree index locality.
 */
export function generateUuidV7(): string {
  const bytes = crypto.randomBytes(16);
  const timestampMs = BigInt(Date.now());

  // 48-bit big-endian timestamp
  bytes[0] = Number((timestampMs >> 40n) & 0xffn);
  bytes[1] = Number((timestampMs >> 32n) & 0xffn);
  bytes[2] = Number((timestampMs >> 24n) & 0xffn);
  bytes[3] = Number((timestampMs >> 16n) & 0xffn);
  bytes[4] = Number((timestampMs >> 8n) & 0xffn);
  bytes[5] = Number(timestampMs & 0xffn);

  // Version 7 (0111)
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  // Variant RFC 4122 (10xx)
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;

  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export const uuidSchema = z.string().uuid("Invalid resource identifier");

export function isValidUuid(value: string): boolean {
  return uuidSchema.safeParse(value).success;
}

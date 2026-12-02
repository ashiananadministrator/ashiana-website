import { describe, expect, it } from "vitest";
import crypto from "node:crypto";
import sharp from "sharp";
import {
  buildTotpUri,
  decryptField,
  encryptField,
  generateTotpSecret,
  hashPassword,
  maskEmail,
  maskPhoneNumber,
  normalizeIndianPhoneE164,
  sanitizeCsvCell,
  signHmacSha256,
  verifyPassword,
  verifyTotpCode,
} from "../src/lib/security/crypto";
import {
  createSignedFileUrl,
  detectMagicMimeType,
  sanitizeUploadedFile,
  verifySignedFileToken,
} from "../src/lib/security/files";
import { signGatePassPayload, verifyGatePassQrString } from "../src/lib/security/gate-pass";
import { checkRateLimit } from "../src/lib/security/rate-limit";
import {
  escapeWhatsAppMarkdown,
  sanitizePlainText,
  sanitizeRichText,
} from "../src/lib/security/sanitize";
import {
  generateCsrfToken,
  signAccessJwt,
  verifyAccessJwt,
  verifyCsrfToken,
} from "../src/lib/security/tokens";
import { generateUuidV7, isValidUuid } from "../src/lib/security/uuid";
import {
  isWebhookTimestampFresh,
  parseCommitteeCommand,
  verifyWhatsappWebhookAuth,
} from "../src/lib/whatsapp/webhook";

describe("Ashiana Society Zero-Trust Security Controls", () => {
  it("generates RFC 9562 UUIDv7 primary keys", () => {
    const id1 = generateUuidV7();
    const id2 = generateUuidV7();
    expect(id1).not.toBe(id2);
    expect(isValidUuid(id1)).toBe(true);
    // Version 7 nibble check
    expect(id1.split("-")[2]?.[0]).toBe("7");
  });

  it("hashes and verifies passwords with scrypt timingSafeEqual", async () => {
    const hash = await hashPassword("Ashiana@2026!Secure");
    expect(hash.startsWith("scrypt:")).toBe(true);
    expect(await verifyPassword("Ashiana@2026!Secure", hash)).toBe(true);
    expect(await verifyPassword("WrongPassword123", hash)).toBe(false);
  });

  it("encrypts and decrypts sensitive fields via AES-256-GCM", () => {
    const secret = generateTotpSecret();
    const enc = encryptField(secret);
    expect(enc).not.toContain(secret);
    expect(decryptField(enc)).toBe(secret);
  });

  it("generates valid TOTP URIs and rejects invalid 6-digit codes", () => {
    const secret = generateTotpSecret();
    const uri = buildTotpUri(secret, "admin@ashianasociety.com");
    expect(uri.startsWith("otpauth://totp/")).toBe(true);
    expect(verifyTotpCode(secret, "abcdef")).toBe(false);
  });

  it("signs and verifies HS256 access JWTs and rejects tampered payloads", async () => {
    const secret = "dev-ashiana-access-secret-minimum-32-chars-01";
    const token = await signAccessJwt(
      {
        sub: generateUuidV7(),
        role: "RESIDENT",
        flatId: generateUuidV7(),
        mfaVerified: false,
        jti: generateUuidV7(),
      },
      secret
    );
    const decoded = await verifyAccessJwt(token, secret);
    expect(decoded?.role).toBe("RESIDENT");

    const parts = token.split(".");
    const tampered = `${parts[0]}.${Buffer.from('{"role":"ADMIN"}').toString("base64url")}.${parts[2]}`;
    expect(await verifyAccessJwt(tampered, secret)).toBeNull();
  });

  it("generates and verifies HMAC-bound CSRF tokens", async () => {
    const secret = "dev-ashiana-csrf-secret-minimum-32-chars-03";
    const csrf = await generateCsrfToken("user-1", secret);
    expect(await verifyCsrfToken(csrf, secret)).toBe(true);
    expect(await verifyCsrfToken(`${csrf}tamper`, secret)).toBe(false);
  });

  it("neutralizes XSS payloads and escapes WhatsApp markdown formatting", () => {
    const xss = '<img src=x onerror="alert(1)"><script>fetch("/steal")</script>Hello <b>World</b>';
    expect(sanitizePlainText(xss)).toBe("Hello World");
    expect(sanitizeRichText(xss)).not.toContain("onerror");
    expect(sanitizeRichText(xss)).not.toContain("<script");

    const spoofed = "*OFFICIAL COMMITTEE* _urgent_ ~strikethrough~ `code`";
    const escaped = escapeWhatsAppMarkdown(spoofed);
    expect(escaped).toContain("\\*OFFICIAL COMMITTEE\\*");
    expect(escaped).toContain("\\_urgent\\_");
    expect(escaped).toContain("\\~strikethrough\\~");
    expect(escaped).toContain("\\`code\\`");
  });

  it("rejects disguised fake image files via magic-byte inspection and strips EXIF metadata", async () => {
    const fakeJpg = Buffer.from("<script>alert('xss')</script>");
    expect(detectMagicMimeType(fakeJpg)).toBeNull();
    await expect(sanitizeUploadedFile(fakeJpg, { allowPdf: true })).rejects.toThrow(
      "UNSUPPORTED_FILE_MAGIC_BYTES"
    );

    // Create real JPEG with synthetic EXIF Orientation/Software tag and ensure Sharp strips it
    const imgWithExif = await sharp({
      create: { width: 32, height: 32, channels: 3, background: { r: 10, g: 50, b: 120 } },
    })
      .jpeg()
      .withMetadata({ exif: { IFD0: { Make: "AshianaTestCam", Copyright: "GPS-LEAK" } } })
      .toBuffer();

    const metaBefore = await sharp(imgWithExif).metadata();
    expect(metaBefore.exif).toBeDefined();

    const cleaned = await sanitizeUploadedFile(imgWithExif);
    expect(cleaned.mimeType).toBe("image/jpeg");
    const metaAfter = await sharp(cleaned.buffer).metadata();
    expect(metaAfter.exif).toBeUndefined();
  });

  it("validates 60-second signed file URLs and rejects tampered/expired tokens", () => {
    const fileId = generateUuidV7();
    const userId = generateUuidV7();
    const url = createSignedFileUrl(fileId, userId, 60);
    const parsed = new URL(`https://ashianasociety.com${url}`);
    const exp = parsed.searchParams.get("exp");
    const sig = parsed.searchParams.get("sig");

    expect(verifySignedFileToken(fileId, userId, exp, sig)).toBe(true);
    expect(verifySignedFileToken(fileId, generateUuidV7(), exp, sig)).toBe(false);
    expect(verifySignedFileToken(fileId, userId, "1000", sig)).toBe(false);
  });

  it("verifies HMAC-SHA256 QR Gate Pass payloads and blocks tampering", () => {
    const flatId = generateUuidV7();
    const payload = signGatePassPayload({
      passCode: "GP-2026-1234",
      flatId,
      validUntil: new Date(Date.now() + 60_000),
    });
    const ok = verifyGatePassQrString(JSON.stringify(payload));
    expect(ok.valid).toBe(true);

    const tampered = { ...payload, passCode: "GP-2026-9999" };
    expect(verifyGatePassQrString(JSON.stringify(tampered)).valid).toBe(false);
  });

  it("verifies WhatsApp webhook HMAC signatures, replay window, and committee commands", () => {
    const rawBody = JSON.stringify({
      messageId: "wamid-123",
      timestamp: Math.floor(Date.now() / 1000),
      senderPhone: "9820000002",
      text: "#resolve ASH-2026-0412 Gasket replaced",
    });
    const secret = "dev-ashiana-whatsapp-webhook-secret-32chars";
    const sig = `sha256=${signHmacSha256(rawBody, secret)}`;

    expect(
      verifyWhatsappWebhookAuth(rawBody, { hubSignature256: sig, webhookSecret: null })
    ).toBe(true);
    expect(
      verifyWhatsappWebhookAuth(rawBody + " ", { hubSignature256: sig, webhookSecret: null })
    ).toBe(false);

    // Replay check (> 5 minutes old rejected)
    const nowSec = Math.floor(Date.now() / 1000);
    expect(isWebhookTimestampFresh(nowSec - 120)).toBe(true);
    expect(isWebhookTimestampFresh(nowSec - 600)).toBe(false);

    const cmd = parseCommitteeCommand("#resolve ASH-2026-0412 Gasket replaced");
    expect(cmd).toEqual({
      verb: "RESOLVE",
      ticketCode: "ASH-2026-0412",
      note: "Gasket replaced",
    });
    expect(normalizeIndianPhoneE164("98200 00302")).toBe("+919820000302");
  });

  it("enforces sliding-window rate limits, PII masking, and CSV formula neutralization", async () => {
    const key = `test-rl-${crypto.randomUUID()}`;
    const policy = { name: "test", limit: 3, windowMs: 60_000 };
    expect((await checkRateLimit(key, policy)).allowed).toBe(true);
    expect((await checkRateLimit(key, policy)).allowed).toBe(true);
    expect((await checkRateLimit(key, policy)).allowed).toBe(true);
    expect((await checkRateLimit(key, policy)).allowed).toBe(false);

    expect(maskPhoneNumber("+919820000302")).toBe("+91 ******0302");
    expect(maskEmail("resident302@ashianasociety.com")).toBe("re***@ashianasociety.com");
    expect(sanitizeCsvCell("=CMD('calc')")).toBe(`"'=CMD('calc')"`);
  });
});

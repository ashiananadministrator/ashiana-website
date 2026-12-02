import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { getServerEnv } from "@/lib/env";
import { sha256Hex, signHmacSha256, verifyHmacTimingSafe } from "@/lib/security/crypto";
import { generateUuidV7 } from "@/lib/security/uuid";

export type AllowedMimeType = "image/jpeg" | "image/png" | "application/pdf";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB

/**
 * Inspects actual file magic bytes—never trusts filenames or Content-Type headers.
 */
export function detectMagicMimeType(buffer: Buffer): AllowedMimeType | null {
  if (buffer.length < 8) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }

  // PDF: %PDF- (25 50 44 46 2D)
  if (
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return "application/pdf";
  }

  return null;
}

export interface SanitizedUploadResult {
  buffer: Buffer;
  mimeType: AllowedMimeType;
  sizeBytes: number;
  sha256Hex: string;
  extension: "jpg" | "png" | "pdf";
}

/**
 * Validates magic bytes, enforces size caps, and strips ALL EXIF/GPS/XMP metadata
 * from JPEG and PNG images using Sharp re-encoding.
 */
export async function sanitizeUploadedFile(
  rawBuffer: Buffer,
  options: { allowPdf?: boolean } = {}
): Promise<SanitizedUploadResult> {
  const detected = detectMagicMimeType(rawBuffer);
  if (!detected) {
    throw new Error("UNSUPPORTED_FILE_MAGIC_BYTES");
  }
  if (detected === "application/pdf" && !options.allowPdf) {
    throw new Error("PDF_NOT_ALLOWED_FOR_THIS_ENDPOINT");
  }

  if (detected === "application/pdf") {
    if (rawBuffer.length > MAX_PDF_BYTES) {
      throw new Error("FILE_TOO_LARGE");
    }
    return {
      buffer: rawBuffer,
      mimeType: "application/pdf",
      sizeBytes: rawBuffer.length,
      sha256Hex: sha256Hex(rawBuffer),
      extension: "pdf",
    };
  }

  if (rawBuffer.length > MAX_IMAGE_BYTES) {
    throw new Error("FILE_TOO_LARGE");
  }

  // Re-encode via Sharp without .withMetadata() to strip 100% of EXIF, GPS, IPTC, XMP
  const pipeline = sharp(rawBuffer, { limitInputPixels: 25_000_000 }).rotate();
  const cleanBuffer =
    detected === "image/jpeg"
      ? await pipeline.jpeg({ quality: 86, mozjpeg: true }).toBuffer()
      : await pipeline.png({ compressionLevel: 9 }).toBuffer();

  return {
    buffer: cleanBuffer,
    mimeType: detected,
    sizeBytes: cleanBuffer.length,
    sha256Hex: sha256Hex(cleanBuffer),
    extension: detected === "image/jpeg" ? "jpg" : "png",
  };
}

function getResolvedPrivateDir(): string {
  return path.resolve(process.cwd(), getServerEnv().PRIVATE_STORAGE_DIR);
}

export async function storePrivateFileBuffer(
  buffer: Buffer,
  extension: "jpg" | "png" | "pdf"
): Promise<{ storageKey: string }> {
  const baseDir = getResolvedPrivateDir();
  await fs.mkdir(baseDir, { recursive: true });

  const storageKey = `${generateUuidV7()}.${extension}`;
  const destPath = path.resolve(baseDir, storageKey);
  if (!destPath.startsWith(baseDir + path.sep)) {
    throw new Error("PATH_TRAVERSAL_BLOCKED");
  }

  await fs.writeFile(destPath, buffer, { mode: 0o600 });
  return { storageKey };
}

export async function readPrivateFileBuffer(storageKey: string): Promise<Buffer> {
  if (!/^[0-9a-f-]+\.(jpg|png|pdf)$/i.test(storageKey)) {
    throw new Error("INVALID_STORAGE_KEY");
  }
  const baseDir = getResolvedPrivateDir();
  const filePath = path.resolve(baseDir, storageKey);
  if (!filePath.startsWith(baseDir + path.sep)) {
    throw new Error("PATH_TRAVERSAL_BLOCKED");
  }
  return fs.readFile(filePath);
}

/**
 * Generates a short-lived (60-second) pre-signed URL bound to fileId + userId.
 */
export function createSignedFileUrl(fileId: string, userId: string, ttlSeconds = 60): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${fileId}:${userId}:${exp}`;
  const sig = signHmacSha256(payload, getServerEnv().FILE_URL_SIGNING_SECRET);
  return `/api/files/${encodeURIComponent(fileId)}?exp=${exp}&sig=${sig}`;
}

export function verifySignedFileToken(
  fileId: string,
  userId: string,
  expStr: string | null,
  sig: string | null
): boolean {
  if (!expStr || !sig) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const payload = `${fileId}:${userId}:${exp}`;
  return verifyHmacTimingSafe(payload, sig, getServerEnv().FILE_URL_SIGNING_SECRET);
}

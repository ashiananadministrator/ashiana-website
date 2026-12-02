import type { UserRole } from "@prisma/client";

export const ACCESS_COOKIE_NAME = "__Host-ashiana_access";
export const REFRESH_COOKIE_NAME = "__Host-ashiana_refresh";
export const CSRF_COOKIE_NAME = "__Host-ashiana_csrf";

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60; // 15 minutes
export const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

export interface AccessTokenPayload {
  iss: "ashianasociety.com";
  aud: "ashiana-portal";
  sub: string; // userId (UUIDv7)
  role: UserRole;
  flatId: string | null;
  mfaVerified: boolean;
  jti: string;
  iat: number;
  exp: number;
}

function toBase64Url(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64url");
  }
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(input: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(input, "base64url"));
  }
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  return crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

/**
 * Edge-and-Node compatible HS256 JWT signing via Web Crypto API.
 */
export async function signAccessJwt(
  payload: Omit<AccessTokenPayload, "iss" | "aud" | "iat" | "exp">,
  secret: string
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: AccessTokenPayload = {
    ...payload,
    iss: "ashianasociety.com",
    aud: "ashiana-portal",
    iat: now,
    exp: now + ACCESS_TOKEN_TTL_SECONDS,
  };

  const enc = new TextEncoder();
  const headerB64 = toBase64Url(enc.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payloadB64 = toBase64Url(enc.encode(JSON.stringify(fullPayload)));
  const signingInput = `${headerB64}.${payloadB64}`;

  const key = await importHmacKey(secret);
  const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(signingInput));
  const sigB64 = toBase64Url(new Uint8Array(sigBuf));

  return `${signingInput}.${sigB64}`;
}

export async function verifyAccessJwt(
  token: string,
  secret: string
): Promise<AccessTokenPayload | null> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    if (!headerB64 || !payloadB64 || !sigB64) return null;

    const enc = new TextEncoder();
    const header = JSON.parse(new TextDecoder().decode(fromBase64Url(headerB64))) as {
      alg?: string;
      typ?: string;
    };
    if (header.alg !== "HS256" || header.typ !== "JWT") return null;

    const key = await importHmacKey(secret);
    const sigBytes = fromBase64Url(sigB64);
    const dataBytes = enc.encode(`${headerB64}.${payloadB64}`);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes.buffer as ArrayBuffer,
      dataBytes
    );
    if (!valid) return null;

    const payload = JSON.parse(
      new TextDecoder().decode(fromBase64Url(payloadB64))
    ) as AccessTokenPayload;

    const now = Math.floor(Date.now() / 1000);
    if (payload.iss !== "ashianasociety.com" || payload.aud !== "ashiana-portal") return null;
    if (!payload.sub || !payload.jti || typeof payload.exp !== "number" || payload.exp <= now) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

export function generateCsrfToken(sessionHint: string, secret: string): Promise<string> {
  return (async () => {
    const nonce = toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
    const payload = `${sessionHint}.${nonce}`;
    const key = await importHmacKey(secret);
    const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
    return `${payload}.${toBase64Url(new Uint8Array(sig))}`;
  })();
}

export async function verifyCsrfToken(
  token: string,
  secret: string
): Promise<boolean> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return false;
    const [hint, nonce, sigB64] = parts;
    if (!hint || !nonce || !sigB64) return false;
    const key = await importHmacKey(secret);
    const sigBytes = fromBase64Url(sigB64);
    return await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes.buffer as ArrayBuffer,
      new TextEncoder().encode(`${hint}.${nonce}`)
    );
  } catch {
    return false;
  }
}

import { z } from "zod";

const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1).default("postgresql://postgres:postgres@localhost:5432/ashiana_society"),
  APP_ORIGIN: z.string().url().default("http://localhost:3000"),
  WEBAUTHN_RP_ID: z.string().min(1).default("localhost"),
  WEBAUTHN_RP_NAME: z.string().min(1).default("Ashiana Co-Operative Housing Society Ltd."),

  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  CSRF_HMAC_SECRET: z.string().min(32),
  FILE_URL_SIGNING_SECRET: z.string().min(32),
  GATE_PASS_HMAC_SECRET: z.string().min(32),
  PII_ENCRYPTION_KEY: z.string().min(32),
  AUDIT_HMAC_SECRET: z.string().min(32),

  UPSTASH_REDIS_REST_URL: z.string().optional().default(""),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional().default(""),

  NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().optional().default(""),
  TURNSTILE_SECRET_KEY: z.string().optional().default(""),

  PRIVATE_STORAGE_DIR: z.string().default("./storage/private"),

  // Server-only WhatsApp Bridge Secrets (NEVER expose via NEXT_PUBLIC_*)
  WHATSAPP_PROVIDER: z.enum(["waha", "evolution", "n8n", "cloud", "baileys"]).default("waha"),
  WHATSAPP_GATEWAY_URL: z.string().optional().default(""),
  WHATSAPP_API_KEY: z.string().optional().default(""),
  WHATSAPP_WEBHOOK_SECRET: z.string().min(16).default("dev_only_whatsapp_webhook_secret_change_me_32bytes"),
  WHATSAPP_GROUP_JID: z.string().optional().default("120363000000000000@g.us"),
  WHATSAPP_SESSION_NAME: z.string().default("ashiana_committee"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cachedEnv: ServerEnv | null = null;

function buildDevFallback(key: string, fallback: string): string {
  const val = process.env[key];
  if (val && val.length > 0) return val;
  if (process.env.NODE_ENV === "production") {
    throw new Error(`CRITICAL SECURITY ERROR: Missing required environment variable ${key} in production.`);
  }
  return fallback;
}

export function getServerEnv(): ServerEnv {
  if (cachedEnv) return cachedEnv;

  const raw = {
    NODE_ENV: process.env.NODE_ENV,
    DATABASE_URL: process.env.DATABASE_URL,
    APP_ORIGIN: process.env.APP_ORIGIN,
    WEBAUTHN_RP_ID: process.env.WEBAUTHN_RP_ID,
    WEBAUTHN_RP_NAME: process.env.WEBAUTHN_RP_NAME,

    JWT_ACCESS_SECRET: buildDevFallback("JWT_ACCESS_SECRET", "dev-ashiana-access-secret-minimum-32-chars-01"),
    JWT_REFRESH_SECRET: buildDevFallback("JWT_REFRESH_SECRET", "dev-ashiana-refresh-secret-minimum-32-chars-02"),
    CSRF_HMAC_SECRET: buildDevFallback("CSRF_HMAC_SECRET", "dev-ashiana-csrf-secret-minimum-32-chars-03"),
    FILE_URL_SIGNING_SECRET: buildDevFallback("FILE_URL_SIGNING_SECRET", "dev-ashiana-file-secret-minimum-32-chars-04"),
    GATE_PASS_HMAC_SECRET: buildDevFallback("GATE_PASS_HMAC_SECRET", "dev-ashiana-gate-secret-minimum-32-chars-05"),
    PII_ENCRYPTION_KEY: buildDevFallback("PII_ENCRYPTION_KEY", "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"),
    AUDIT_HMAC_SECRET: buildDevFallback("AUDIT_HMAC_SECRET", "dev-ashiana-audit-secret-minimum-32-chars-07"),

    UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
    UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,

    NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
    TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,

    PRIVATE_STORAGE_DIR: process.env.PRIVATE_STORAGE_DIR,

    WHATSAPP_PROVIDER: process.env.WHATSAPP_PROVIDER,
    WHATSAPP_GATEWAY_URL: process.env.WHATSAPP_GATEWAY_URL,
    WHATSAPP_API_KEY: process.env.WHATSAPP_API_KEY,
    WHATSAPP_WEBHOOK_SECRET: buildDevFallback(
      "WHATSAPP_WEBHOOK_SECRET",
      "dev-ashiana-whatsapp-webhook-secret-32chars"
    ),
    WHATSAPP_GROUP_JID: process.env.WHATSAPP_GROUP_JID,
    WHATSAPP_SESSION_NAME: process.env.WHATSAPP_SESSION_NAME,
  };

  cachedEnv = serverEnvSchema.parse(raw);
  return cachedEnv;
}

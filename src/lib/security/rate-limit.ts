export interface RateLimitPolicy {
  name: string;
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export const RATE_LIMIT_POLICIES = {
  AUTH_LOGIN: { name: "auth_login", limit: 5, windowMs: 15 * 60 * 1000 },
  PUBLIC_FORM: { name: "public_form", limit: 10, windowMs: 60 * 1000 },
  GATE_PASS: { name: "gate_pass", limit: 10, windowMs: 60 * 1000 },
  FEEDBACK_HOURLY: { name: "feedback_hourly", limit: 3, windowMs: 60 * 60 * 1000 },
  FEEDBACK_DAILY: { name: "feedback_daily", limit: 10, windowMs: 24 * 60 * 60 * 1000 },
  PUBLIC_FEEDBACK_HOURLY: { name: "public_feedback_hourly", limit: 3, windowMs: 60 * 60 * 1000 },
  PUBLIC_FEEDBACK_COOLDOWN: { name: "public_feedback_cooldown", limit: 1, windowMs: 30 * 1000 },
  MOBILE_OTP_REQUEST: { name: "mobile_otp_request", limit: 3, windowMs: 15 * 60 * 1000 },
  MOBILE_OTP_COOLDOWN: { name: "mobile_otp_cooldown", limit: 1, windowMs: 30 * 1000 },
  MOBILE_OTP_VERIFY: { name: "mobile_otp_verify", limit: 5, windowMs: 15 * 60 * 1000 },
  API_GENERAL: { name: "api_general", limit: 120, windowMs: 60 * 1000 },
} as const satisfies Record<string, RateLimitPolicy>;

// In-memory sliding window store (used when Upstash Redis is not configured)
const memoryStore = new Map<string, number[]>();

function checkMemoryRateLimit(key: string, policy: RateLimitPolicy): RateLimitResult {
  const now = Date.now();
  const windowStart = now - policy.windowMs;
  const timestamps = (memoryStore.get(key) ?? []).filter((ts) => ts > windowStart);

  if (timestamps.length >= policy.limit) {
    const oldest = timestamps[0] ?? now;
    const retryAfterMs = Math.max(1000, oldest + policy.windowMs - now);
    memoryStore.set(key, timestamps);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
    };
  }

  timestamps.push(now);
  memoryStore.set(key, timestamps);

  // Opportunistic memory bound
  if (memoryStore.size > 10_000) {
    for (const [k, list] of memoryStore.entries()) {
      if (list.every((ts) => ts <= windowStart)) memoryStore.delete(k);
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, policy.limit - timestamps.length),
    retryAfterSeconds: 0,
  };
}

async function checkUpstashRateLimit(
  key: string,
  policy: RateLimitPolicy,
  url: string,
  token: string
): Promise<RateLimitResult> {
  const now = Date.now();
  const windowStart = now - policy.windowMs;
  const member = `${now}:${Math.random().toString(36).slice(2, 10)}`;

  const pipeline = [
    ["ZREMRANGEBYSCORE", key, "0", String(windowStart)],
    ["ZCARD", key],
    ["ZADD", key, String(now), member],
    ["PEXPIRE", key, String(policy.windowMs)],
  ];

  const resp = await fetch(`${url.replace(/\/$/, "")}/pipeline`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(pipeline),
    signal: AbortSignal.timeout(2500),
  });

  if (!resp.ok) {
    return checkMemoryRateLimit(key, policy);
  }

  const results = (await resp.json()) as Array<{ result?: number }>;
  const currentCount = Number(results[1]?.result ?? 0);

  if (currentCount >= policy.limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(policy.windowMs / 1000),
    };
  }

  return {
    allowed: true,
    remaining: Math.max(0, policy.limit - currentCount - 1),
    retryAfterSeconds: 0,
  };
}

export async function checkRateLimit(
  identifier: string,
  policy: RateLimitPolicy
): Promise<RateLimitResult> {
  const key = `rl:${policy.name}:${identifier}`;
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (upstashUrl && upstashToken) {
    try {
      return await checkUpstashRateLimit(key, policy, upstashUrl, upstashToken);
    } catch {
      return checkMemoryRateLimit(key, policy);
    }
  }
  return checkMemoryRateLimit(key, policy);
}

/**
 * Computes exponential backoff lockout duration in milliseconds after repeated failed auth attempts.
 */
export function computeAuthBackoffMs(failedAttempts: number): number {
  if (failedAttempts < 3) return 0;
  // 3 -> 30s, 4 -> 60s, 5 -> 5m, 6+ -> 15m
  const scheduleSeconds = [0, 0, 0, 30, 60, 300, 900];
  const seconds = scheduleSeconds[Math.min(failedAttempts, scheduleSeconds.length - 1)] ?? 900;
  return seconds * 1000;
}

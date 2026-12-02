import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import type { UserRole } from "@prisma/client";
import { z, type ZodType } from "zod";
import { getServerEnv } from "@/lib/env";
import { timingSafeEqualString } from "@/lib/security/crypto";
import { checkRateLimit, type RateLimitPolicy } from "@/lib/security/rate-limit";
import {
  ACCESS_COOKIE_NAME,
  ACCESS_TOKEN_TTL_SECONDS,
  CSRF_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  REFRESH_TOKEN_TTL_SECONDS,
  generateCsrfToken,
  signAccessJwt,
  verifyAccessJwt,
  verifyCsrfToken,
  type AccessTokenPayload,
} from "@/lib/security/tokens";
import { generateUuidV7 } from "@/lib/security/uuid";

export const COMMITTEE_ROLES: readonly UserRole[] = [
  "ADMIN",
  "CHAIRMAN",
  "SECRETARY",
  "TREASURER",
];

export const RESIDENT_PORTAL_ROLES: readonly UserRole[] = [
  "RESIDENT",
  "TREASURER",
  "SECRETARY",
  "CHAIRMAN",
  "ADMIN",
];

export const TICKET_MANAGER_ROLES: readonly UserRole[] = [
  "ADMIN",
  "CHAIRMAN",
  "SECRETARY",
];

export const FINANCE_ROLES: readonly UserRole[] = [
  "ADMIN",
  "TREASURER",
  "CHAIRMAN",
];

export interface AuthSession {
  userId: string;
  role: UserRole;
  flatId: string | null;
  mfaVerified: boolean;
  jti: string;
}

export interface RequestClientMeta {
  ipAddress: string;
  userAgent: string;
}

export function getRequestClientMeta(req: NextRequest): RequestClientMeta {
  const xff = req.headers.get("x-forwarded-for");
  const ipAddress =
    xff?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip")?.trim() ||
    "127.0.0.1";
  const userAgent = req.headers.get("user-agent") ?? "unknown";
  return { ipAddress, userAgent };
}

function isCookieSecure(): boolean {
  const env = getServerEnv();
  return env.NODE_ENV === "production" || env.APP_ORIGIN.startsWith("https://");
}

export async function issueSessionCookies(
  res: NextResponse,
  session: { userId: string; role: UserRole; flatId: string | null; mfaVerified: boolean },
  refreshTokenRaw: string
): Promise<{ csrfToken: string }> {
  const env = getServerEnv();
  const jti = generateUuidV7();
  const accessJwt = await signAccessJwt(
    {
      sub: session.userId,
      role: session.role,
      flatId: session.flatId,
      mfaVerified: session.mfaVerified,
      jti,
    },
    env.JWT_ACCESS_SECRET
  );
  const csrfToken = await generateCsrfToken(session.userId, env.CSRF_HMAC_SECRET);
  const secure = isCookieSecure();

  res.cookies.set(ACCESS_COOKIE_NAME, accessJwt, {
    httpOnly: true,
    secure,
    sameSite: "strict",
    path: "/",
    maxAge: ACCESS_TOKEN_TTL_SECONDS,
  });

  res.cookies.set(REFRESH_COOKIE_NAME, refreshTokenRaw, {
    httpOnly: true,
    secure,
    sameSite: "strict",
    path: "/",
    maxAge: REFRESH_TOKEN_TTL_SECONDS,
  });

  res.cookies.set(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false, // Read by client JS to echo in X-CSRF-Token header (bound via __Host- + HMAC)
    secure,
    sameSite: "strict",
    path: "/",
    maxAge: REFRESH_TOKEN_TTL_SECONDS,
  });

  return { csrfToken };
}

export function clearSessionCookies(res: NextResponse): void {
  const secure = isCookieSecure();
  for (const name of [ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME, CSRF_COOKIE_NAME]) {
    res.cookies.set(name, "", {
      httpOnly: name !== CSRF_COOKIE_NAME,
      secure,
      sameSite: "strict",
      path: "/",
      maxAge: 0,
    });
  }
}

export async function readServerSession(): Promise<AuthSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(ACCESS_COOKIE_NAME)?.value;
  if (!token) return null;

  const payload = await verifyAccessJwt(token, getServerEnv().JWT_ACCESS_SECRET);
  if (!payload) return null;

  return mapPayloadToSession(payload);
}

function mapPayloadToSession(payload: AccessTokenPayload): AuthSession {
  return {
    userId: payload.sub,
    role: payload.role,
    flatId: payload.flatId,
    mfaVerified: payload.mfaVerified,
    jti: payload.jti,
  };
}

function verifyOriginHeader(req: NextRequest): boolean {
  const env = getServerEnv();
  const allowedOrigin = new URL(env.APP_ORIGIN).origin;
  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");

  const candidate = origin || (referer ? new URL(referer).origin : null);
  if (!candidate) {
    // State-changing browser requests must supply Origin or Referer
    return false;
  }

  if (candidate === allowedOrigin) return true;

  if (env.NODE_ENV !== "production") {
    const reqOrigin = req.nextUrl.origin;
    if (candidate === reqOrigin) return true;
  }

  return false;
}

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export interface WithAuthOptions<TBody = unknown, TQuery = unknown> {
  allowedRoles?: readonly UserRole[];
  allowUnauthenticated?: boolean;
  requireMfa?: boolean;
  skipCsrf?: boolean;
  rateLimit?: RateLimitPolicy;
  schema?: ZodType<TBody>;
  querySchema?: ZodType<TQuery>;
}

export interface AuthHandlerContext<TBody = unknown, TQuery = unknown> {
  req: NextRequest;
  session: AuthSession;
  body: TBody;
  query: TQuery;
  meta: RequestClientMeta;
}

/**
 * Mandatory Server-Side Authorization, CSRF, Rate-Limiting & Zod Validation Wrapper.
 * Used across API endpoints to guarantee zero-trust enforcement and zero stack-trace leaks.
 */
export function withAuth<TBody = unknown, TQuery = unknown>(
  handler: (ctx: AuthHandlerContext<TBody, TQuery>) => Promise<NextResponse>,
  options: WithAuthOptions<TBody, TQuery> = {}
) {
  return async function wrappedHandler(req: NextRequest): Promise<NextResponse> {
    const meta = getRequestClientMeta(req);
    const env = getServerEnv();

    try {
      // 1. Rate limiting check
      if (options.rateLimit) {
        const rl = await checkRateLimit(`${meta.ipAddress}:${req.nextUrl.pathname}`, options.rateLimit);
        if (!rl.allowed) {
          return NextResponse.json(
            { error: "Too many requests. Please try again later." },
            {
              status: 429,
              headers: { "Retry-After": String(rl.retryAfterSeconds) },
            }
          );
        }
      }

      // 2. Origin/Referer + CSRF verification on state-changing requests
      if (STATE_CHANGING_METHODS.has(req.method) && !options.skipCsrf) {
        if (!verifyOriginHeader(req)) {
          return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
        }

        const csrfCookie = req.cookies.get(CSRF_COOKIE_NAME)?.value ?? "";
        const csrfHeader = req.headers.get("x-csrf-token") ?? "";
        if (
          !csrfCookie ||
          !csrfHeader ||
          !timingSafeEqualString(csrfCookie, csrfHeader) ||
          !(await verifyCsrfToken(csrfHeader, env.CSRF_HMAC_SECRET))
        ) {
          return NextResponse.json({ error: "CSRF validation failed." }, { status: 403 });
        }
      }

      // 3. Authentication & Session verification
      let session: AuthSession | null = null;
      const accessCookie = req.cookies.get(ACCESS_COOKIE_NAME)?.value;
      if (accessCookie) {
        const payload = await verifyAccessJwt(accessCookie, env.JWT_ACCESS_SECRET);
        if (payload) {
          session = mapPayloadToSession(payload);
        }
      }

      if (!options.allowUnauthenticated && !session) {
        return NextResponse.json({ error: "Authentication required." }, { status: 401 });
      }

      const resolvedSession: AuthSession = session ?? {
        userId: "",
        role: "RESIDENT",
        flatId: null,
        mfaVerified: false,
        jti: "",
      };

      // 4. Role-Based Access Control (RBAC)
      if (options.allowedRoles && options.allowedRoles.length > 0) {
        if (!session || !options.allowedRoles.includes(session.role)) {
          return NextResponse.json({ error: "Forbidden: insufficient permissions." }, { status: 403 });
        }
      }

      // 5. MFA check for privileged Committee/Admin roles
      const mustVerifyMfa =
        options.requireMfa ?? (session ? COMMITTEE_ROLES.includes(session.role) : false);
      if (!options.allowUnauthenticated && mustVerifyMfa && !resolvedSession.mfaVerified) {
        return NextResponse.json(
          { error: "Multi-factor authentication (MFA) verification required." },
          { status: 403 }
        );
      }

      // 6. Strict Zod Query Validation
      let parsedQuery = undefined as TQuery;
      if (options.querySchema) {
        const rawQuery = Object.fromEntries(req.nextUrl.searchParams.entries());
        const qRes = options.querySchema.safeParse(rawQuery);
        if (!qRes.success) {
          return NextResponse.json(
            {
              error: "Invalid query parameters.",
              details: qRes.error.flatten().fieldErrors,
            },
            { status: 400 }
          );
        }
        parsedQuery = qRes.data;
      }

      // 7. Strict Zod Body Validation
      let parsedBody = undefined as TBody;
      if (options.schema) {
        let rawJson: unknown;
        try {
          rawJson = await req.json();
        } catch {
          return NextResponse.json({ error: "Malformed JSON request body." }, { status: 400 });
        }
        const bRes = options.schema.safeParse(rawJson);
        if (!bRes.success) {
          return NextResponse.json(
            {
              error: "Validation failed.",
              details: bRes.error.flatten().fieldErrors,
            },
            { status: 400 }
          );
        }
        parsedBody = bRes.data;
      }

      return await handler({
        req,
        session: resolvedSession,
        body: parsedBody,
        query: parsedQuery,
        meta,
      });
    } catch (err) {
      // NEVER leak stack traces, Prisma schema details, or raw DB errors
      if (err instanceof z.ZodError) {
        return NextResponse.json({ error: "Input validation failed." }, { status: 400 });
      }
      console.error("[API_INTERNAL_ERROR]", req.nextUrl.pathname, err instanceof Error ? err.message : "unknown");
      return NextResponse.json(
        { error: "An internal error occurred. Reference logged for audit." },
        { status: 500 }
      );
    }
  };
}

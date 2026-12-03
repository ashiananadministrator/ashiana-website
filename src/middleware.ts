import { NextRequest, NextResponse } from "next/server";
import { ACCESS_COOKIE_NAME, verifyAccessJwt } from "@/lib/security/tokens";

const COMMITTEE_ROLES = new Set(["ADMIN", "CHAIRMAN", "SECRETARY", "TREASURER"]);
const RESIDENT_ROLES = new Set(["RESIDENT", "TREASURER", "SECRETARY", "CHAIRMAN", "ADMIN"]);
const GUARD_ROLES = new Set(["GATE_GUARD", "ADMIN"]);

function buildCspHeader(nonce: string): string {
  const isDev = process.env.NODE_ENV !== "production";
  const scriptSrc = [
    "'self'",
    `'nonce-${nonce}'`,
    "'strict-dynamic'",
    "https://challenges.cloudflare.com",
    ...(isDev ? ["'unsafe-eval'"] : []),
  ].join(" ");

  const directives = [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' https://challenges.cloudflare.com https://countapi.mileshilliard.com",
    "frame-src https://challenges.cloudflare.com https://www.google.com",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ];

  return directives.join("; ");
}

function applySecurityHeaders(res: NextResponse, nonce: string): NextResponse {
  res.headers.set("Content-Security-Policy", buildCspHeader(nonce));
  res.headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.headers.set(
    "Permissions-Policy",
    "camera=(self), microphone=(), geolocation=(), payment=()"
  );
  res.headers.set("X-Nonce", nonce);
  return res;
}

export async function middleware(req: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", buildCspHeader(nonce));

  const pathname = req.nextUrl.pathname;
  const isProtectedUiRoute =
    pathname.startsWith("/resident") ||
    pathname.startsWith("/guard") ||
    pathname.startsWith("/admin") ||
    pathname === "/feedback";

  if (isProtectedUiRoute) {
    const accessToken = req.cookies.get(ACCESS_COOKIE_NAME)?.value;
    const secret =
      process.env.JWT_ACCESS_SECRET || "dev-ashiana-access-secret-minimum-32-chars-01";
    const session = accessToken ? await verifyAccessJwt(accessToken, secret) : null;

    if (!session) {
      const loginUrl = new URL("/login", req.url);
      loginUrl.searchParams.set("next", pathname);
      const redirectRes = NextResponse.redirect(loginUrl);
      return applySecurityHeaders(redirectRes, nonce);
    }

    if (pathname.startsWith("/admin")) {
      if (!COMMITTEE_ROLES.has(session.role)) {
        const deniedRes = NextResponse.redirect(new URL("/login?error=forbidden", req.url));
        return applySecurityHeaders(deniedRes, nonce);
      }
      if (!session.mfaVerified) {
        const mfaRes = NextResponse.redirect(new URL("/login?mfa=required", req.url));
        return applySecurityHeaders(mfaRes, nonce);
      }
    }

    if (pathname.startsWith("/guard") && !GUARD_ROLES.has(session.role)) {
      const deniedRes = NextResponse.redirect(new URL("/login?error=forbidden", req.url));
      return applySecurityHeaders(deniedRes, nonce);
    }

    if (
      (pathname.startsWith("/resident") || pathname === "/feedback") &&
      !RESIDENT_ROLES.has(session.role)
    ) {
      const deniedRes = NextResponse.redirect(new URL("/login?error=forbidden", req.url));
      return applySecurityHeaders(deniedRes, nonce);
    }
  }

  const res = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
  return applySecurityHeaders(res, nonce);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};

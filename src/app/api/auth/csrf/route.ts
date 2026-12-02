import { NextRequest, NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { CSRF_COOKIE_NAME, generateCsrfToken } from "@/lib/security/tokens";

export async function GET(req: NextRequest) {
  const env = getServerEnv();
  const existing = req.cookies.get(CSRF_COOKIE_NAME)?.value;
  const token = existing || (await generateCsrfToken("anon", env.CSRF_HMAC_SECRET));
  const secure = env.NODE_ENV === "production" || env.APP_ORIGIN.startsWith("https://");

  const res = NextResponse.json({ csrfToken: token });
  res.cookies.set(CSRF_COOKIE_NAME, token, {
    httpOnly: false,
    secure,
    sameSite: "strict",
    path: "/",
    maxAge: 60 * 60 * 24,
  });
  return res;
}

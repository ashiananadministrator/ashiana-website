import { NextRequest, NextResponse } from "next/server";
import {
  getConfiguredSmsOtpProvider,
  isFeedbackMobileOtpRequired,
  processMobileOtpAction,
} from "@/lib/notifications/mobile-otp";
import { buildCorsHeaders, resolveCorsOrigin } from "@/lib/notifications/public-feedback-handler";
import { getRequestClientMeta } from "@/lib/security/with-auth";

export async function OPTIONS(req: NextRequest) {
  const allowedOrigin = resolveCorsOrigin(req.headers.get("origin"), req.nextUrl.origin);
  if (!allowedOrigin) {
    return new NextResponse(null, { status: 403 });
  }
  return new NextResponse(null, {
    status: 204,
    headers: buildCorsHeaders(allowedOrigin),
  });
}

export async function GET(req: NextRequest) {
  const allowedOrigin = resolveCorsOrigin(req.headers.get("origin"), req.nextUrl.origin);
  if (!allowedOrigin) {
    return NextResponse.json({ ok: false, error: "CORS origin not permitted." }, { status: 403 });
  }
  const provider = getConfiguredSmsOtpProvider();
  return NextResponse.json(
    {
      ok: true,
      otpRequired: isFeedbackMobileOtpRequired(),
      provider,
    },
    { status: 200, headers: buildCorsHeaders(allowedOrigin) }
  );
}

export async function POST(req: NextRequest) {
  const originHeader = req.headers.get("origin");
  const serverOrigin = req.nextUrl.origin;
  const allowedOrigin = resolveCorsOrigin(originHeader, serverOrigin);
  if (!allowedOrigin) {
    return NextResponse.json({ ok: false, error: "CORS origin not permitted." }, { status: 403 });
  }
  const corsHeaders = buildCorsHeaders(allowedOrigin);

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Malformed JSON request body." },
      { status: 400, headers: corsHeaders }
    );
  }

  const meta = getRequestClientMeta(req);
  const outcome = await processMobileOtpAction(rawBody, { ipAddress: meta.ipAddress });
  return NextResponse.json(outcome.body, {
    status: outcome.status,
    headers: { ...corsHeaders, ...(outcome.headers ?? {}) },
  });
}

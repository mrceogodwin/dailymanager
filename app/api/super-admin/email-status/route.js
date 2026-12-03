import { NextResponse } from "next/server";
import { requirePlatformAdmin } from "../../../../lib/platform-admin";
import { getAccountEmailStatus, sendAdminTestEmail } from "../../../../lib/account-email";
import { checkAuthRateLimit } from "../../../../lib/rate-limit";
import { isSameOriginMutation } from "../../../../lib/request-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EMAIL_PATTERN = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/;

export async function GET(request) {
  try {
    await requirePlatformAdmin();
    return NextResponse.json(getAccountEmailStatus(request.url));
  } catch (error) {
    return NextResponse.json({ error: error.message || "Could not inspect email configuration." }, { status: error.status || 500 });
  }
}

export async function POST(request) {
  if (!isSameOriginMutation(request)) return NextResponse.json({ error: "Request could not be verified." }, { status: 403 });
  try {
    const admin = await requirePlatformAdmin();
    let body;
    try { body = await request.json(); } catch { return NextResponse.json({ error: "Enter a valid recipient email." }, { status: 400 }); }
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!EMAIL_PATTERN.test(email) || email.length > 254) return NextResponse.json({ error: "Enter a valid recipient email." }, { status: 400 });
    const status = getAccountEmailStatus(request.url);
    if (!status.configured) return NextResponse.json({ error: `Email provider is not configured. Missing: ${status.missing.join(", ")}.` }, { status: 503 });
    const limit = await checkAuthRateLimit(request, "super_admin_email_test", admin.email);
    if (!limit.allowed) return NextResponse.json({ error: "Too many test messages. Try again later." }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } });
    await sendAdminTestEmail(email, request.url);
    return NextResponse.json({ ok: true, to: email });
  } catch (error) {
    console.error("DailyManager Super Admin test email failed", error);
    return NextResponse.json({ error: error.message || "Could not send the test email." }, { status: error.status || 500 });
  }
}

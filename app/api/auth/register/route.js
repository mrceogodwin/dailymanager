import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { pool, query } from "../../../../lib/db";
import { createSession } from "../../../../lib/session";
import { checkAuthRateLimit } from "../../../../lib/rate-limit";
import { isSameOriginMutation } from "../../../../lib/request-security";
import { randomBytes } from "node:crypto";
import { hashToken } from "../../../../lib/session";
import { sendAccountActionEmail } from "../../../../lib/account-email";

export const runtime = "nodejs";

export async function POST(request) {
  if (!isSameOriginMutation(request)) return NextResponse.json({ error: "This request could not be verified. Refresh the page and try again." }, { status: 403 });
  let body;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Please submit valid form details." }, { status: 400 }); }

  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Request body must be a JSON object." }, { status: 400 });
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (name.length < 2 || name.length > 120) return NextResponse.json({ error: "Name must be between 2 and 120 characters." }, { status: 400 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  if (password.length < 10 || password.length > 128) return NextResponse.json({ error: "Password must be between 10 and 128 characters." }, { status: 400 });
  if (!process.env.DATABASE_URL) return NextResponse.json({ error: "Database is not configured yet. Add DATABASE_URL in Vercel project settings." }, { status: 503 });

  try {
    const limit = await checkAuthRateLimit(request, "register", email);
    if (!limit.allowed) return NextResponse.json({ error: "Too many signup attempts. Please wait before trying again." }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } });
  } catch (error) {
    console.error("DailyManager signup rate limit failed", error);
    return NextResponse.json({ error: "Registration is temporarily unavailable. Please try again." }, { status: error.status || 500 });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const existing = await client.query("SELECT id FROM app_users WHERE email = $1 LIMIT 1", [email]);
    if (existing.rowCount) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "An account with this email already exists. Please log in." }, { status: 409 });
    }
    const passwordHash = await bcrypt.hash(password, 12);
    const userResult = await client.query(
      "INSERT INTO app_users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email",
      [name, email, passwordHash]
    );
    const user = userResult.rows[0];
    const workspaceResult = await client.query(
      "INSERT INTO workspaces (name, owner_user_id, plan, trial_started_at, trial_ends_at) VALUES ($1, $2, 'free_trial', NOW(), NOW() + INTERVAL '7 days') RETURNING id",
      [`${name.split(" ")[0]}'s workspace`, user.id]
    );
    await client.query(
      "INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')",
      [workspaceResult.rows[0].id, user.id]
    );
    await client.query("COMMIT");
    try {
      await createSession(user.id);
    } catch (sessionError) {
      console.error("DailyManager account created but session setup failed", sessionError);
      return NextResponse.json(
        { error: "Your account was created, but we couldn't sign you in automatically. Please log in with your new account." },
        { status: 503 }
      );
    }
    let verificationEmailSent = false;
    try {
      const token = randomBytes(32).toString("base64url");
      await query("INSERT INTO account_action_tokens (user_id,token_hash,purpose,expires_at) VALUES ($1,$2,'email_verification',NOW()+INTERVAL '24 hours')", [user.id, hashToken(token)]);
      await sendAccountActionEmail({ to: user.email, name: user.name, purpose: "email_verification", token, appUrl: request.url });
      verificationEmailSent = true;
    } catch (emailError) {
      console.error("DailyManager verification email could not be sent after signup", emailError);
    }
    return NextResponse.json({ user, verificationEmailSent }, { status: 201 });
  } catch (error) {
    if (client) {
      try { await client.query("ROLLBACK"); } catch {}
    }
    console.error("DailyManager registration failed", error);
    if (error.code === "23505") return NextResponse.json({ error: "An account with this email already exists. Please log in." }, { status: 409 });
    return NextResponse.json({ error: "We couldn't create your account. Please try again." }, { status: 500 });
  } finally {
    client?.release();
  }
}

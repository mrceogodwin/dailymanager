const RESEND_ENDPOINT = "https://api.resend.com/emails";

function getEmailConfig(appUrlOverride) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.DAILYMANAGER_FROM_EMAIL;
  const appUrl = appUrlOverride || process.env.DAILYMANAGER_APP_URL;
  const missing = [];
  if (!apiKey) missing.push("RESEND_API_KEY");
  if (!from) missing.push("DAILYMANAGER_FROM_EMAIL");
  if (!appUrl) missing.push("DAILYMANAGER_APP_URL or a same-origin request URL");
  if (missing.length) {
    throw Object.assign(new Error(`Account email is not configured. Missing: ${missing.join(", ")}.`), { status: 503 });
  }
  let base;
  try { base = new URL(appUrl); } catch {
    throw Object.assign(new Error("The application URL must be valid."), { status: 503 });
  }
  if (base.protocol !== "https:" && process.env.NODE_ENV === "production") {
    throw Object.assign(new Error("The application URL must use HTTPS in production."), { status: 503 });
  }
  return { apiKey, from, baseUrl: base.origin };
}

export function getAccountEmailStatus(appUrlOverride) {
  const required = ["RESEND_API_KEY", "DAILYMANAGER_FROM_EMAIL"];
  const missing = required.filter((key) => !String(process.env[key] || "").trim());
  const appUrl = appUrlOverride || process.env.DAILYMANAGER_APP_URL;
  let appUrlValid = false;
  if (appUrl) {
    try {
      const parsed = new URL(appUrl);
      appUrlValid = parsed.protocol === "https:" || process.env.NODE_ENV !== "production";
    } catch {}
  }
  if (!appUrlValid) missing.push("valid HTTPS application URL or same-origin request URL");
  return {
    provider: "Resend",
    configured: missing.length === 0,
    missing,
    applicationUrlSource: appUrlOverride ? "request" : process.env.DAILYMANAGER_APP_URL ? "environment" : "missing",
  };
}

export async function sendAdminTestEmail(to, appUrl) {
  const { apiKey, from, baseUrl } = getEmailConfig(appUrl);
  const response = await fetch(RESEND_ENDPOINT, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: [to],
      subject: "DailyManager email delivery test",
      text: `Your DailyManager email delivery test was successful.\n\nThis message confirms that the Resend provider, sender identity, and application URL are configured.\n\nApplication: ${baseUrl}\n\nYou can now test email verification and password recovery.\n\nDailyManager`,
    }),
    cache: "no-store",
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error("DailyManager test email provider rejected a message", response.status, detail.slice(0, 500));
    throw Object.assign(new Error("Resend rejected the test email. Check the sender domain and provider account."), { status: 502 });
  }
  return true;
}

export async function sendAccountActionEmail({ to, name, purpose, token, appUrl }) {
  const { apiKey, from, baseUrl } = getEmailConfig(appUrl);
  const isReset = purpose === "password_reset";
  const path = isReset ? "/reset-password" : "/verify-email";
  const url = new URL(path, baseUrl);
  url.searchParams.set("token", token);
  const action = isReset ? "Reset your password" : "Verify your email";
  const expiry = isReset ? "30 minutes" : "24 hours";
  const greeting = String(name || "there").replace(/[<>]/g, "");
  const response = await fetch(RESEND_ENDPOINT, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: [to],
      subject: `DailyManager: ${action.toLowerCase()}`,
      text: `Hello ${greeting},\n\nUse this secure link to ${action.toLowerCase()}:\n${url.toString()}\n\nThis link expires in ${expiry}. If you did not request this, you can ignore this email.\n\nDailyManager`,
    }),
    cache: "no-store",
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error("DailyManager email provider rejected a message", response.status, detail.slice(0, 500));
    throw Object.assign(new Error("We could not send the account email. Please try again later."), { status: 502 });
  }
  return true;
}

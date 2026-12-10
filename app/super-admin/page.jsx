"use client";

import { useCallback, useEffect, useState } from "react";

const field = { width: "100%", padding: "11px 12px", border: "1px solid #343b40", borderRadius: 10, background: "#101416", color: "#f5f7f7", marginTop: 6 };
const label = { display: "block", color: "#d7dddd", fontSize: 13, marginBottom: 14 };

export default function SuperAdminPage() {
  const [provider, setProvider] = useState("paystack");
  const [mode, setMode] = useState("test");
  const [values, setValues] = useState({});
  const [saved, setSaved] = useState({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [overview, setOverview] = useState(null);
  const [emailStatus, setEmailStatus] = useState(null);
  const [testRecipient, setTestRecipient] = useState("");
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailNotice, setEmailNotice] = useState("");
  const [emailError, setEmailError] = useState("");

  const load = useCallback(async () => {
    setError(""); setNotice("");
    try {
      const response = await fetch(`/api/super-admin/payment-config?provider=${provider}`, { credentials: "same-origin", cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load settings.");
      setSaved(data.configs || {});
      setValues({});
    } catch (e) { setError(e.message); }
  }, [provider]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { fetch("/api/super-admin/overview", { credentials: "same-origin", cache: "no-store" }).then(r => r.json()).then(data => { if (data && !data.error) setOverview(data); }).catch(() => {}); }, []);
  useEffect(() => {
    fetch("/api/super-admin/email-status", { credentials: "same-origin", cache: "no-store" })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not check email settings.");
        setEmailStatus(data);
      })
      .catch(error => setEmailError(error.message));
  }, []);

  function update(key, value) { setValues(current => ({ ...current, [key]: value })); }

  async function save(event) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/super-admin/payment-config", {
        method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, mode, ...values })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save settings.");
      setNotice(`${provider === "bachs" ? "Bachs" : "Paystack"} ${mode} credentials saved securely.`);
      setValues({});
      await load();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function sendEmailTest(event) {
    event.preventDefault();
    setEmailBusy(true); setEmailError(""); setEmailNotice("");
    try {
      const response = await fetch("/api/super-admin/email-status", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: testRecipient })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not send the test email.");
      setEmailNotice(`Test email sent to ${data.to}. Check the inbox and spam folder.`);
    } catch (e) { setEmailError(e.message); }
    finally { setEmailBusy(false); }
  }

  const keys = provider === "paystack"
    ? [
      ["secret_key","Secret key","password"],["webhook_secret","Webhook signing secret (optional if same as secret key)","password"],
      ["public_key","Public key (optional)","text"],["monthly_plan_code","Monthly plan code","text"],
      ["monthly_amount","Monthly amount (kobo)","text"],["currency","Currency (NGN only)","text"]
    ]
    : [
      ["secret_key","Bachs API secret key","password"],["webhook_secret","Bachs webhook signing secret","password"],
      ["monthly_product_id","Monthly recurring product ID","text"],
      ["monthly_amount","Monthly amount (USD)","text"],["currency","Subscription currency (USD currently)","text"]
    ];

  const status = saved[mode] || {};
  const webhookUrl = typeof window !== "undefined" ? `${window.location.origin}/api/billing/bachs/webhook` : "/api/billing/bachs/webhook";

  return <main style={{ minHeight: "100vh", background: "#0b0e10", color: "#f4f6f6", padding: "32px 18px", fontFamily: "Inter,system-ui,sans-serif" }}>
    <div style={{ maxWidth: 900, margin: "0 auto" }}>
      <a href="/" style={{ color: "#aab4b7", textDecoration: "none", fontSize: 13 }}>← Back to DailyManager</a>
      <header style={{ margin: "24px 0" }}><p style={{ color: "#ff9b73", fontSize: 11, letterSpacing: 2, fontWeight: 800 }}>PLATFORM CONTROL</p><h1 style={{ fontSize: 30, margin: "6px 0" }}>Super Admin Console</h1><p style={{ color: "#9da8ab", lineHeight: 1.6 }}>Manage payment providers for every DailyManager workspace. Credentials are encrypted before being stored.</p></header>
      {overview && <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10, marginBottom: 18 }}>
        {Object.entries({ "Users": overview.totals.users, "Workspaces": overview.totals.workspaces, "Successful payments": overview.totals.successful_payments, "Pending payments": overview.totals.pending_payments }).map(([name,value]) => <div key={name} style={{ background: "#121719", border: "1px solid #283034", borderRadius: 13, padding: 15 }}><div style={{ color: "#9da8ab", fontSize: 12 }}>{name}</div><strong style={{ display: "block", fontSize: 24, marginTop: 6 }}>{value}</strong></div>)}
      </section>}
      {overview && <section style={{ border: "1px solid #283034", background: "#121719", borderRadius: 16, padding: 18, marginBottom: 18, overflowX: "auto" }}>
        <h2 style={{ fontSize: 17, marginTop: 0 }}>Recent workspaces</h2>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, textAlign: "left" }}><thead><tr>{["Workspace","Owner","Plan","Members"].map(x => <th key={x} style={{ padding: 9, color: "#9da8ab" }}>{x}</th>)}</tr></thead><tbody>{overview.workspaces.map(w => <tr key={w.id} style={{ borderTop: "1px solid #283034" }}><td style={{ padding: 9 }}>{w.name}</td><td style={{ padding: 9 }}>{w.owner_email || "—"}</td><td style={{ padding: 9 }}>{w.plan}</td><td style={{ padding: 9 }}>{w.member_count}</td></tr>)}</tbody></table>
      </section>}
      {overview?.payments?.length > 0 && <section style={{ border: "1px solid #283034", background: "#121719", borderRadius: 16, padding: 18, marginBottom: 18, overflowX: "auto" }}>
        <h2 style={{ fontSize: 17, marginTop: 0 }}>Recent payment activity</h2>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, textAlign: "left" }}>
          <thead><tr>{["Workspace","Provider","Amount","Status","Date"].map(x => <th key={x} style={{ padding: 9, color: "#9da8ab", whiteSpace: "nowrap" }}>{x}</th>)}</tr></thead>
          <tbody>{overview.payments.map((payment, index) => <tr key={payment.provider_reference || index} style={{ borderTop: "1px solid #283034" }}>
            <td style={{ padding: 9 }}>{payment.workspace_name}</td>
            <td style={{ padding: 9, textTransform: "capitalize" }}>{payment.provider}</td>
            <td style={{ padding: 9, whiteSpace: "nowrap" }}>{payment.currency} {payment.currency === "NGN" ? (Number(payment.amount_minor || 0) / 100).toLocaleString("en-NG") : (Number(payment.amount_minor || 0) / 100).toFixed(2)}</td>
            <td style={{ padding: 9 }}><span style={{ color: payment.status === "success" ? "#8fe0b0" : payment.status === "failed" ? "#ff9a9a" : "#e8c78a" }}>{payment.status}</span></td>
            <td style={{ padding: 9, whiteSpace: "nowrap" }}>{payment.created_at ? new Date(payment.created_at).toLocaleDateString() : "—"}</td>
          </tr>)}</tbody>
        </table>
      </section>}
      <section style={{ border: "1px solid #283034", background: "#121719", borderRadius: 16, padding: 18, marginBottom: 18 }}>
        <h2 style={{ fontSize: 17, marginTop: 0 }}>Payment provider configuration</h2>
        <div style={{ display: "flex", gap: 9, flexWrap: "wrap", marginBottom: 18 }}>
          <button onClick={() => setProvider("paystack")} style={{ ...field, width: "auto", margin: 0, borderColor: provider === "paystack" ? "#ff9b73" : "#343b40" }}>Paystack</button>
          <button onClick={() => setProvider("bachs")} style={{ ...field, width: "auto", margin: 0, borderColor: provider === "bachs" ? "#ff9b73" : "#343b40" }}>Bachs.io</button>
          <select value={mode} onChange={e => setMode(e.target.value)} style={{ ...field, width: "auto", margin: 0 }}><option value="test">Sandbox / Test</option><option value="live">Live</option></select>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", color: "#9da8ab", fontSize: 12, marginBottom: 16 }}>
          <span>API key: {status.configured ? "Saved" : "Not configured"}</span>
          <span>Webhook secret: {status.webhook_configured ? "Saved" : "Not configured"}</span>
          <span>Monthly product/plan: {status.monthly_product_configured ? "Saved" : "Missing"}</span>
          
        </div>
        <form onSubmit={save}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: "0 14px" }}>
            {keys.map(([key,title,type]) => <label key={key} style={label}>{title}
              <input style={field} type={type} autoComplete="new-password" value={values[key] || ""} onChange={e => update(key,e.target.value)} placeholder={key.includes("secret") || key === "secret_key" ? (status.configured ? "Saved securely — enter only to replace" : "Paste credential") : (status[key] || (key === "currency" ? (provider === "bachs" ? "USD" : "NGN") : ""))} />
            </label>)}
          </div>
          {provider === "bachs" && <p style={{ color: "#b4bec0", fontSize: 12, lineHeight: 1.6 }}>Bachs recurring products must be created in your Bachs dashboard first. Subscriptions currently support USD cards; NGN recurring billing requires Bachs to enable it on your account.</p>}
          <button disabled={busy} style={{ border: 0, borderRadius: 10, padding: "12px 18px", background: "#ff9b73", color: "#21110b", fontWeight: 800, cursor: busy ? "wait" : "pointer" }}>{busy ? "Saving…" : "Save provider settings"}</button>
        </form>
        {error && <p role="alert" style={{ color: "#ff9a9a" }}>{error}</p>}
        {notice && <p role="status" style={{ color: "#8fe0b0" }}>{notice}</p>}
      </section>
      <section style={{ border: "1px solid #283034", background: "#121719", borderRadius: 16, padding: 18, marginBottom: 18 }}>
        <h2 style={{ fontSize: 17, marginTop: 0 }}>Transactional email delivery</h2>
        <p style={{ color: "#9da8ab", fontSize: 12, lineHeight: 1.6 }}>DailyManager uses Resend for email verification and password recovery. The status check never exposes API keys or sender values.</p>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
          <strong style={{ color: emailStatus?.configured ? "#8fe0b0" : "#e8c78a" }}>{emailStatus?.configured ? "Provider configuration detected" : "Email provider not ready"}</strong>
          {emailStatus?.missing?.length > 0 && <span style={{ color: "#b4bec0", fontSize: 12 }}>Missing: {emailStatus.missing.join(", ")}</span>}
        </div>
        <form onSubmit={sendEmailTest} style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <input aria-label="Test email recipient" type="email" required maxLength={254} value={testRecipient} onChange={e => setTestRecipient(e.target.value)} placeholder="admin@example.com" style={{ ...field, flex: "1 1 260px", margin: 0 }} />
          <button disabled={emailBusy || !emailStatus?.configured} style={{ border: 0, borderRadius: 10, padding: "12px 18px", background: emailStatus?.configured ? "#ff9b73" : "#454b4f", color: emailStatus?.configured ? "#21110b" : "#c4cbcd", fontWeight: 800, cursor: emailBusy ? "wait" : "not-allowed" }}>{emailBusy ? "Sending…" : "Send test email"}</button>
        </form>
        {emailError && <p role="alert" style={{ color: "#ff9a9a" }}>{emailError}</p>}
        {emailNotice && <p role="status" style={{ color: "#8fe0b0" }}>{emailNotice}</p>}
        {!emailStatus?.configured && <p style={{ color: "#e8c78a", fontSize: 12, lineHeight: 1.6 }}>Add the missing values in Vercel → Project → Settings → Environment Variables: RESEND_API_KEY and DAILYMANAGER_FROM_EMAIL. Verification and reset links use this deployment's HTTPS host automatically; set DAILYMANAGER_APP_URL only if you need a fixed canonical URL. Redeploy after changing environment variables.</p>}
      </section>
      <section style={{ border: "1px solid #283034", background: "#121719", borderRadius: 16, padding: 18 }}>
        <h2 style={{ fontSize: 17, marginTop: 0 }}>Webhook endpoints</h2>
        <p style={{ color: "#9da8ab", fontSize: 12 }}>Register the matching URL in each provider dashboard. Use separate sandbox and live signing secrets.</p>
        <p style={{ fontSize: 13, overflowWrap: "anywhere" }}>Paystack: <code>{typeof window !== "undefined" ? window.location.origin : ""}/api/billing/webhook</code></p>
        <p style={{ fontSize: 13, overflowWrap: "anywhere" }}>Bachs: <code>{webhookUrl}</code></p>
        <p style={{ color: "#9da8ab", fontSize: 12, lineHeight: 1.6 }}>Never paste secrets into chat or source code. Existing secrets are never sent back to this page. Add them here over HTTPS after Super Admin access has been enabled.</p>
      </section>
    </div>
  </main>;
}

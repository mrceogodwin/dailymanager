# DailyManager transactional email setup

DailyManager uses Resend for account verification and password recovery. The Super Admin Console also includes an email readiness check and a test-send control.

## 1. Verify a sender domain in Resend

1. Add a domain you control in the Resend dashboard.
2. Publish the DNS records Resend provides for domain verification, DKIM and SPF.
3. Add a DMARC policy for the domain. Start with a monitoring policy if you are not ready to enforce alignment.
4. Wait for Resend to mark the domain as verified.
5. Choose a sender address on that verified domain, for example `DailyManager <accounts@your-domain.example>`.

Do not use an address on a domain you do not control.

## 2. Add Vercel environment variables

In the DailyManager Vercel project, configure these values separately for Preview and Production:

- `RESEND_API_KEY`: a server-side Resend API key with permission to send from the verified domain.
- `DAILYMANAGER_FROM_EMAIL`: the verified sender identity, including its display name if desired.
- `DAILYMANAGER_APP_URL` (optional): the canonical HTTPS URL for the environment. Account-action emails use the validated same-origin request URL when this override is absent.

Keep the API key as a sensitive environment variable. Do not use a `NEXT_PUBLIC_` prefix, paste it into chat, or commit it to GitHub. Redeploy the affected environment after changing variables.

Use a Resend test key or a restricted key for Preview where possible. Do not copy a production key into Preview.

## 3. Verify delivery in Super Admin

1. Sign in with a platform-admin account.
2. Open `/super-admin`.
3. In Transactional email delivery, confirm the provider status is ready.
4. Send a test message to an inbox you control.
5. Confirm delivery in the inbox and in Resend's email logs. Check spam/junk if it is not in the inbox.

The status endpoint reports whether the Resend key, sender identity, and a valid application URL source are available; it never returns secret values. Test sending is platform-admin-only, same-origin checked, and rate-limited.

## 4. Test account journeys

After the test message arrives, verify all of these in Preview before Production:

- New account signup sends a verification email.
- Verification link opens the correct Preview domain and can be used once.
- Expired and already-used verification tokens are rejected.
- Password reset request sends a reset email without revealing whether an account exists.
- Reset link opens the correct Preview domain, expires as specified, and can be used once.
- A successful password reset invalidates prior sessions according to the account security policy.

Do not use real customer addresses for QA. Use inboxes controlled by the test team.

## 5. Production release

Only after Preview tests pass:

1. Configure the Production Resend key and verified sender in Vercel.
2. Confirm `DAILYMANAGER_APP_URL` points to the canonical Production domain.
3. Redeploy Production.
4. Send a test message to an internal mailbox.
5. Run signup verification and password reset smoke tests with a controlled Production test account.

Do not claim email delivery is ready solely because the environment variables exist. A delivered test message and successful account-action tests are required.

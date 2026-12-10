# DailyManager transactional email setup

DailyManager uses Resend for account verification and password recovery. The Super Admin Console includes a readiness check and a test-send control.

## 1. Verify a sender domain in Resend

1. Add a domain you control in Resend.
2. Publish the DNS records Resend provides for domain verification, DKIM and SPF.
3. Add a DMARC policy for the domain. Start with monitoring if you are not ready to enforce alignment.
4. Wait for Resend to mark the domain as verified.
5. Choose a sender address on that verified domain, for example `DailyManager <accounts@your-domain.example>`.

Do not use an address on a domain you do not control.

## 2. Add Vercel environment variables

Configure these separately for Preview and Production:

- `RESEND_API_KEY`: a server-side Resend API key with permission to send from the verified domain.
- `DAILYMANAGER_FROM_EMAIL`: the verified sender identity, including a display name if desired.
- `DAILYMANAGER_APP_URL` (optional): a canonical HTTPS URL override. When it is absent, account-action emails use the validated same-origin request URL so verification/reset links stay on the environment the user is currently visiting.

Keep the API key as a sensitive environment variable. Do not use a `NEXT_PUBLIC_` prefix, paste it into chat, or commit it to GitHub. Redeploy the affected environment after changing variables.

Use a restricted or test key for Preview where possible. Do not copy a production key into Preview.

## 3. Verify delivery in Super Admin

1. Sign in with a platform-admin account.
2. Open `/super-admin`.
3. In Transactional email delivery, confirm Resend and the sender are configured.
4. Send a test message to an inbox you control.
5. Confirm delivery in the inbox and in Resend's email logs. Check spam/junk if needed.

The status endpoint reports configuration readiness only; it never returns secret values. Test sending is platform-admin-only, same-origin checked, and rate-limited.

## 4. Test account journeys in Preview

After the test message arrives, verify:

- New account signup sends a verification email.
- Verification link opens the same Preview host and can be used once.
- Expired and already-used verification tokens are rejected.
- Password reset request sends an email without revealing whether an account exists.
- Reset link opens the same Preview host, expires as specified, and can be used once.
- Successful password reset invalidates prior sessions.

Use only test inboxes controlled by the QA team.

## 5. Production release

Only after Preview tests pass:

1. Configure the Production Resend key and verified sender in Vercel.
2. Confirm Production uses its canonical HTTPS domain.
3. Redeploy Production.
4. Send an internal test message.
5. Run signup verification and password reset smoke tests with a controlled Production test account.

Do not claim email delivery is ready solely because environment variables exist. A delivered test message and successful account-action tests are required.

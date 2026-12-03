# DailyManager

DailyManager is a responsive workspace for personal productivity, with tasks, projects, notes, planning, workspace administration and account features.

## Stack

- Next.js 14 App Router and React 18
- PostgreSQL / Neon via `pg`
- Server-side sessions using random tokens stored as SHA-256 hashes
- `bcryptjs` password hashing
- Lucide icons
- Vercel deployment

## Current application areas

The dashboard currently exposes these primary areas:

- Overview
- My tasks
- Task board
- Task table
- Projects
- Project health
- Planner
- Calendar
- Notes
- Goals & insights
- Team performance
- Activity
- Settings

The dashboard also lists 25 wider tool categories. Those categories are not all complete products. Their individual status labels in the application (Available, In progress, or Planned) are the source of truth for the current UI scope.

## Backend capabilities present in the repository

The current codebase includes:

- Signup and login endpoints with bcrypt password hashing
- Server-side session creation, lookup, logout and logout-all routes
- Database-backed throttling for repeated authentication attempts
- Workspace, membership, task, project and note persistence
- Workspace-scoped task/project/note writes and task status updates
- Email-verification request and confirmation routes
- Password-reset request and reset routes
- Paystack billing initialization, verification, status, management and webhook routes
- Super Admin overview and payment-provider configuration routes
- Workspace export and a two-step restore preview/confirmation flow
- Offline workspace snapshot and mutation-queue support in the client

**Important:** A route or UI being present in the repository does not, by itself, prove its production integration works. Email delivery, Paystack credentials and plan configuration, webhook signatures, database schema compatibility, and real browser workflows must be tested in the intended deployment before these capabilities are described as production-ready or used to charge customers.

## Environment and database safety

Set `DATABASE_URL` in the deployment environment to the Neon PostgreSQL connection string for the intended database. Keep it server-only; do not use a `NEXT_PUBLIC_` variable for database credentials.

The baseline schema is documented in `db/schema.sql`. For a fresh PostgreSQL/Neon database, review that file and apply it with:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/schema.sql
```

For an existing database, inspect the current table definitions and column types first. The baseline uses `BIGINT` identity IDs, and `CREATE TABLE IF NOT EXISTS` will not repair mismatched existing tables. Never run schema changes against production until you have confirmed the target database and backed up important data. Verify that Vercel's `DATABASE_URL` points to the intended database before testing signup/login.

## Local development

```bash
npm install
npm run dev
```

## Automated checks

```bash
npm test
npm run lint
npm run build
```

GitHub Actions runs the repository's configured CI checks, including unit tests, lint and the Next.js production build.

Current automated unit tests cover workspace backup validation, restore preflight, member mapping and signed restore-confirmation tokens. They do not replace end-to-end tests against a real browser, production database, email provider or payment-provider sandbox.

## Production verification checklist

Before launch or enabling paid plans, verify all of the following against the intended production environment:

1. Sign up, sign in, session persistence, logout and logout-all.
2. Email verification delivery and token confirmation.
3. Password-reset email delivery, token expiry and successful password change.
4. Workspace creation, switching, membership, role enforcement and isolation between users.
5. Task, project, note and activity creation, editing, deletion and persistence after refresh.
6. Offline changes, reconnect/sync behaviour and conflict handling.
7. Workspace export, restore preview, confirmation and restored record integrity.
8. Super Admin access control and payment-provider secret handling.
9. Paystack sandbox checkout, callback verification, webhook signature validation, duplicate-event handling and subscription status changes.
10. Responsive behaviour, keyboard accessibility and error/empty/loading states.

Do not claim an item is production-ready until its complete workflow has been exercised and the expected database/provider side effects have been confirmed.

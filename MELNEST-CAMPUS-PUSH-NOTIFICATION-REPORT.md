# MELNEST Campus push notification report

Date: 5 December 2026. Status: **not ready for production approval**. No deployment or notification to real users was performed in this work.

## Findings and implementation

The existing workspace already contained uncommitted push changes and a detailed [reliability audit](PUSH-NOTIFICATION-RELIABILITY-AUDIT.md). Those changes were preserved. The EaseFlow sender was inspected as a reference; no credentials or account data were copied.

The earlier audit identifies absent or unverified scheduler configuration, incomplete subscription reconciliation, fragile cache handling, and insufficient retry, targeting and delivery diagnostics as failure paths. Source inspection confirms that missing VAPID configuration prevents dispatch, and that a scheduler is necessary to process delayed jobs without an open application. Whether these caused any particular production failure cannot be determined without production configuration and logs.

The current worktree includes standard Web Push with VAPID, a root service worker, a transactional agenda notice trigger, database-backed per-device delivery leases, five-attempt retry with backoff, expiry, endpoint checks, accountless academic targeting, notification preference controls, admin targeting and history, and optional scheduler SQL. The worker displays a notification without an application window and opens a same-origin destination when clicked. Provider acceptance and reported display are separate metrics.

This session added a delivery-scoped HMAC receipt, an idempotent database update for its display and click reports, and cancellation of future unexpanded administrator notifications. Old payloads still use their prior cookie-scoped receipt path during a rolling update. Cancellation deletes the scheduled notice; it does not retain a cancelled history entry. The receipt uses the VAPID private key as its signing secret; rotating that key invalidates outstanding signed receipts. Receipts are best effort and cannot prove the user saw a notification.

## Files

This session changed `public/sw.js`, `prisma/campus-notifications.sql`, `src/lib/push-notifications.ts`, `src/pages/api/admin/notifications.ts`, `src/pages/admin/notifications.tsx` and `tests/push-reliability.test.mjs`; it added `src/lib/push-receipts.ts`, `src/pages/api/campus/push-receipt.ts` and this report. The remaining pre-existing modified and untracked files are listed by `git status --short` and include the original audit, subscription client, scheduler, database test and agenda/UI changes.

## Migration and configuration

Apply `prisma/campus-notifications.sql` after the academic and agenda schemas, before deploying code that calls its functions. The signed receipt function added in this session also requires this migration. Test against a disposable database and confirm migration compatibility with the actual deployed schema first. The optional `prisma/push-scheduler.sql` uses Supabase Cron, pg_net and Vault; use one scheduler per delivery channel and verify scheduler executions and HTTP responses. An external scheduler may instead make authenticated requests to `/api/admin/dispatch`. The minute-based example processes at most 16 deliveries per invocation, excluding inline dispatch, and needs capacity planning for larger audiences.

Required deployment settings: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CRON_SECRET`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and the existing `JWT_SECRET` and admin credentials. `NEXT_PUBLIC_SITE_URL` should be the canonical HTTPS origin for declarative Apple payloads. `CAMPUS_PUSH_CHANNEL` is optional for environment isolation. Generate an independent Melnest VAPID key pair in the approved deployment environment and store private values in the hosting secret manager; do not rotate keys casually because subscriptions are tied to the public key. A stable HTTPS origin and outbound HTTPS access to supported browser push services are required.

## Verification

In this session, `node --test tests/push-reliability.test.mjs` passed 14 tests, including encrypted payloads, zero-window worker display simulation, retry classification, opt-out, renewal, and receipt signature binding. `git diff --check`, `npx tsc --noEmit` and `npm run build` passed. Lint passed with three pre-existing React hook warnings in ExamMode, HelpDesk and admin ads.

The pre-existing audit reports a previous local PostgreSQL migration test and a disposable Windows Edge closed-tab push test, including provider acceptance and a worker display report. These were not repeated in this session and did not test this session's new receipt migration or hosted infrastructure. No Android, iOS, iPadOS, locked-screen, force-stop, production scheduler, or real-user test was performed in this session. Use the device matrix in the existing audit and record browser/OS versions, send time, acceptance, visual display, and click destination for each scenario. iOS/iPadOS Web Push requires a compatible Home Screen installation and initial user interaction. Device policies, connectivity, user settings, and browser force-stop can prevent or delay delivery.

## Remaining production blockers and limitations

- The current `campus_device` cookie is a UUID whose hash is the stored device identity. It is not a separate installation ID and high-entropy installation credential with a server-stored credential hash as requested. Its one-year expiry can orphan an installation's existing records. A safe migration and ownership model is still required.
- Subscription rows are deleted on opt-out and permanent provider failure. Revocation history, subscription expiry, user agent, per-subscription success/failure timestamps and failure counts are not fully retained. Stale cleanup is therefore incomplete.
- Rate limiting is process-local and can be bypassed across serverless instances. Use a shared atomic limiter before exposing this at production scale. The new receipt endpoint shares this limitation.
- Audience expansion inserts all matching subscriptions in one transaction rather than paging large audiences; scheduler throughput and database load have not been validated at scale. Scheduled cancellation has not been tested against a concurrent claim in a live database.
- The new signed receipt function and cancellation path have not yet been exercised end to end against the deployed database. Existing cookie-scoped receipt compatibility is not cryptographically signed. Receipts can be replayed but database timestamps are idempotent.
- User-facing academic choices are validated on profile save, but administrator audience filters are syntactically checked rather than fully validated against the academic catalogue. Revoked-subscription counts and detailed per-attempt error inspection remain incomplete.
- Hosted scheduler, secret configuration, browser-specific subscription renewal, installed mobile delivery, lock screen display, and migration/rollback remain unverified. No real-device or production guarantee is implied.

Estimated readiness: **60%**, a subjective engineering estimate rather than a measured reliability score. The core architecture and desktop evidence are promising, but identity, distributed abuse controls, audit retention, scale testing, migration verification and real-device/hosting acceptance remain necessary before production release.

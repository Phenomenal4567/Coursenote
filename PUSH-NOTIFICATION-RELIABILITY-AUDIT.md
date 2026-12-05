# MELNEST Campus push notification reliability audit

**4–5 December 2026 · Ready for a mobile pilot. Physical mobile acceptance and production configuration remain open.**

A newly published agenda entry reached the real Campus service worker in Microsoft Edge on Windows with zero Campus tabs open. The test used a disposable anonymous subscription, disposable VAPID credentials and local PostgreSQL 18. No production deployment, database write or student broadcast was performed.

## Observed delivery and latency

| Run | Measurement | Result |
| --- | --- | --- |
| Full queue and real provider | Agenda insertion started → application retrieved database lease | 450 ms |
| Same run | Agenda insertion started → provider HTTP 201 | 1,135 ms |
| Same run | Agenda insertion started → both browser display report received and provider acceptance persisted | Within 1,287 ms |
| Independent real provider run | Application sender with a fixture queue → provider HTTP 201 → browser display report | 1,347 ms and 1,381 ms respectively |
| Browser-only control | Edge injected a push after the last app page closed → browser reported display | 68 ms |

The full run published into the actual agenda trigger, executed the claim and finish functions through a local SQL adapter, and ran the application sender with the installed Web Push library. Edge 158.0.4370.45 enrolled on a loopback origin. The harness closed the app tab, verified zero page targets on its origin and waited for the worker's acknowledgement after the native browser API completed. The browser process remained available. The harness substituted local SQL calls for hosted PostgREST and a local receiver for the acknowledgement API. It invoked dispatch directly. The measurements include test process overhead. They establish closed-tab desktop delivery for these runs. No human observation of a Windows banner or phone Lock Screen, hosted scheduler timing or mobile delivery percentile was recorded.

## Findings and repairs

| Failure path | Change |
| --- | --- |
| Uploading VAPID keys alone left the sender disabled. A scheduler was mentioned in deployment notes but its execution could not be established from source. | The dispatch route reports HTTP 503 for missing configuration. An optional minute-based Supabase scheduler calls the existing authenticated route. Immediate publication still awaits a bounded server dispatch after saving the durable event. |
| A fixed 24-hour provider TTL could outlive an exam or let ordinary announcements disappear prematurely. | Jobs use the earliest applicable event time, explicit expiry or default validity. Default validity is one hour for urgent alerts, five minutes for device tests and three days for other notices. The sender calculates remaining TTL at send time. Admin examination reminders require an expiry. |
| Important alerts used normal urgency. HTTP-date Retry-After values were ignored. A late 410 could delete a newly renewed endpoint. | Important and urgent jobs use high provider urgency. Low and normal are selectable. Retry scheduling understands seconds and HTTP dates. Cleanup compares the endpoint that actually failed and fences completion by attempt number. |
| Two independent registration flags could both be true for different subscription material. Missing subscriptions needed manual intervention. | One root registration serves the entire application. On student launch, the client checks permission, obtains or renews the subscription for previously enrolled devices, compares available VAPID key and expiry, and synchronizes current keys. Settings shows the server's academic profile and the last successful synchronization. An explicit opt-out persists across launches. |
| Renewal depended on the next visit. Multiple UI components independently registered the worker. | Browsers that emit pushsubscriptionchange can update the existing device/channel row using the previous endpoint. Foreground reconciliation covers browsers that omit the event. Web Locks serialize subscription changes across supporting tabs. Only an explicit enable action can prompt for permission. |
| Cache storage failures could prevent worker installation or activation. Malformed icon values could abort display. Different destinations opened extra windows. | Cache initialization and cleanup tolerate failure. Only old Campus shell caches are removed. The worker displays title and message from the decrypted payload before fetching anything. Clicks focus the matching window, navigate an existing student window or open the validated destination. An unavailable agenda entry links back to current updates. |
| Legacy agenda fallbacks could drop draft or audience restrictions when a database function or column was missing. | Publication and reads now require the targeted schema. Publication uses a durable event per agenda ID and revision. Ordinary edits stay silent, future publications wait until due, and a retried creation from the same dashboard form reuses its UUID. |
| Private request titles could reveal a case reference on a Lock Screen. Preview estimates ignored urgent-only preferences and could disguise backend failure as zero. | The encrypted request preview is generic. Group targeting uses the saved academic profile at expansion and again at lease time. Estimates include urgent-only preferences. Students can send a fixed-content test only to their own cookie-associated subscription. Administrators can test a selected subscribed device. Both paths share the same database-enforced per-device minute limit. |
| Operations could see a last provider code but had limited evidence about retries or device activity. | The database records each leased attempt and its completion. Admin history distinguishes provider acceptance, waiting retries, failed jobs, invalid subscriptions, browser display reports, reported clicks and inbox reads. A controlled retry action accepts eligible transient or credential failures before expiry. |

## Delivery behaviour and limits

The database commits agenda publication and its notification event atomically. Due events expand into unique notice/subscription jobs. Workers lease bounded batches with row locking and recheck audience and preferences. A terminated invocation leaves its lease recoverable after two minutes. Temporary network, 408, 429 and 5xx errors back off automatically for up to five attempts. Credential failures need correction before manual retry. Terminal 404 and 410 responses retire the matching endpoint. A provider timeout can occur after acceptance. The stable provider topic and notification tag reduce duplicate presentation across retries. Exactly-once display cannot be established across that failure boundary.

The server stores endpoint capabilities and encryption keys in service-role-only tables with row-level security. The browser receives the public VAPID key and its own status. Diagnostics exclude raw endpoints, keys and private VAPID material. Reads, display reports and clicks each have a distinct meaning. A display report records successful completion of showNotification on a reporting worker. Offline acknowledgement loss, disabled previews and native declarative handling can leave the count below actual displays.

The manifest already has a stable ID, root scope, standalone display and Campus icons. The classic payload supports older installations and workers. The newer payload adds Apple's declarative envelope when a canonical HTTPS origin is configured and the payload fits the provider size budget. Preview deployments use classic push. Supporting Apple systems can display and navigate from the declarative fields even when worker code is unavailable. iOS and iPadOS 16.4+ require a Home Screen installation and a user gesture for initial permission. iOS and iPadOS 18.4 introduced declarative support. [WebKit implementation notes](https://webkit.org/blog/16574/webkit-features-in-safari-18-4/) and [declarative message format](https://webkit.org/blog/16535/).

Android browser and installed-app notification channels, Lock Screen privacy, Focus or Do Not Disturb, Data Saver and manufacturer battery policies affect visibility or timing. The app leaves sounds, vibration and visibility under OS control. Students can inspect permissions, allow background data or activity where appropriate and reopen the browser or PWA after a force-stop. Background restrictions and force-stop recovery still need device-specific observation. [Android power-management guidance](https://developer.android.com/training/monitoring-device-state/doze-standby).

## Hosting and configuration

Use the existing stable HTTPS installation URL. Keep the same VAPID key pair through deployments. A custom domain creates a different origin for permission, browser storage, worker scope and installation. Existing subscriptions continue to belong to their original origin. Students must open the new origin, install where required, grant permission and enroll again. Keep old-origin destinations usable during transition and separate the two dispatch channels while both origins are active.

| Setting | Use |
| --- | --- |
| VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY | Persistent matching pair. Keep the private key in server environment configuration. |
| VAPID_SUBJECT | Operator-controlled mailto contact or HTTPS contact URL accepted by the providers. |
| CRON_SECRET | Server-side shared bearer secret for the scheduler. The provided Vault setup expects at least 32 characters. |
| NEXT_PUBLIC_SITE_URL | Existing canonical installation origin for declarative navigation. Verify it matches the students' actual origin. |
| CAMPUS_PUSH_CHANNEL | Optional stable isolation label. Default production channel is production. Preview channels are deployment-specific unless overridden. |
| NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY | Existing database configuration. The service-role key stays server-side. |
| JWT_SECRET and existing administrator credentials | Existing authenticated admin routes and signed application state. |

The local environment file had nonempty VAPID key entries. VAPID_SUBJECT and CRON_SECRET were absent from the inspected local file and shell environment. Test runs used disposable credentials. Production values, plan, function duration, network egress, database capacity and scheduler history were unavailable for verification.

For an approved rollout, apply the updated prisma/campus-notifications.sql after the academic and agenda schemas, before rolling out the application that calls the versioned functions. An existing external scheduler can continue authenticated GET requests to /api/admin/dispatch. Alternatively, enable Supabase Cron and pg_net, set campus_dispatch_url and campus_cron_secret in Vault and apply prisma/push-scheduler.sql in the matching environment. Use one scheduler for that channel and verify both the job execution and HTTP response. Never aim a restored test database's scheduler at production. [Supabase scheduler configuration](https://supabase.com/docs/guides/functions/schedule-functions).

Each invocation leases up to 16 jobs, sends up to eight concurrently, and sets a 3.5-second provider request timeout. The minute schedule can process at most 16 deliveries per tick, in addition to inline publication calls. At that cadence a burst of 160 deliveries needs about ten scheduled invocations. The oldest ready job age matters more than the fact that cron returned 200. Verify the project's actual function duration and database/API quotas against pilot audience size. Supabase RPC calls reuse the hosted API infrastructure. A failed scheduler, paused database or blocked outbound HTTPS can stall delivery while all student windows are closed. No paid service was added. [Vercel function duration](https://vercel.com/docs/functions/configuring-functions/duration) and [cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing).

## Verification and outstanding device matrix

The Next.js production build and TypeScript checks passed. Lint reported three existing hook warnings in ExamMode, HelpDesk and admin ads. The 13 tests in tests/push-reliability.test.mjs passed with Node's test runner. They exercise real VAPID request generation, AES128GCM encryption and decryption, both payload shapes, empty-window worker display, offline diagnostics failure, safe click fallback, private previews, provider response classification, opt-out persistence, expired subscriptions and stale-endpoint recovery.

The notification migration applied twice on a disposable PostgreSQL 18 database with minimal academic/agenda fixture tables. The transactional assertions in prisma/push-reliability-test.sql passed for draft suppression, future publication, academic exclusion, silent edits, two subscriptions, lease recovery, retry delay and endpoint rotation during a 410. Production schema contents and managed Supabase extension jobs were not exercised.

ADB reported zero attached Android devices. No iPhone or iPad test session was available. Every row below remains open on physical devices. Run each row independently on Android Chrome, Samsung Internet, Edge and another compatible browser, and on installed iOS/iPadOS 16.4+ and 18.4+ Home Screen apps. Record OS/browser versions, sender timestamp, provider acceptance, visually observed presentation time and click destination against the same notice ID.

| Physical scenarios | Available evidence and required observation |
| --- | --- |
| 1–4. Foreground, minimized, normally closed, another app active | Desktop Edge closed-tab delivery observed. Confirm each mobile state independently. |
| 5–6. Locked phone and closed browser tab | Observe Lock Screen, Notification Centre or Android tray with previews allowed. Desktop worker evidence covers a closed tab only. |
| 7–8. Offline then reconnect, and restart | Send while offline, reconnect before expiry and repeat after expiry. Restart the phone and record whether delivery requires first unlock or opening the app. |
| 9–11. PWA update, renewed subscription, several days of inactivity | Verify one visible notification per notice after worker update and endpoint replacement. Record the actual inactive interval. |
| 12–15. Admin tab closed after send, multiple devices, scheduled send, automatic agenda publication | SQL and desktop tests cover durable publication and recipient expansion. Observe the hosted scheduler with the admin tab closed, including an excluded academic group. |
| 16–17. Click and deep link, revoke and restore permission | Verify tap destinations with and without an existing student window and after content expires. Verify permission restoration, reported sync and a fresh system test. |
| 18–20. Battery restrictions, invalid subscription, duplicate prevention | Compare normal closure, Android force-stop and restricted background data. Confirm expired endpoint cleanup and retry recovery on real devices. Record duplicate counts. |

**Readiness decision:** desktop closed-tab Web Push is demonstrated. Mobile Lock Screen delivery, physical closed-PWA behaviour, mobile latency and the deployed scheduler remain unverified. Production launch acceptance stays open.

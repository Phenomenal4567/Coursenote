# MELNEST Campus — Architecture Decision Records (ADRs)

This document records the core architectural decisions governing the transformation of **CourseNotes** into **MELNEST Campus**, balancing reliability, security, low-end mobile performance, and zero-dollar additional SaaS cost.

---

## ADR-001: Retain Next.js 14 Pages Router, Supabase & Vercel Without Stack Migration

- **Status:** Accepted
- **Context:** CourseNotes is built on Next.js `14.2.3` (Pages Router), React `18`, TypeScript `5`, Supabase PostgreSQL + Private Storage, and Vercel. Rewriting into Next.js App Router, introducing Prisma ORM, or adding external queues/auth services would add risk, bundle bloat, and cost without user benefit.
- **Decision:** Keep Next.js 14 Pages Router, `@supabase/supabase-js` service-role server queries, and raw idempotent PostgreSQL migration files (`prisma/*.sql`). Zero new paid services or heavy UI component libraries will be added.
- **Consequences:** Fast builds, tiny client JS footprint for budget Android phones, full compatibility with existing API routes (`/api/download/*`, `/api/admin/*`), and $0 incremental hosting cost.

---

## ADR-002: Additive, Non-Destructive Schema Evolution & Single Private Storage Bucket

- **Status:** Accepted
- **Context:** Live production Supabase currently holds 10 course PDFs (269 downloads), 302 download tokens, 276 verified downloads, 4 agenda updates, 2 status share rewards, and 1 homepage alert, plus 10 PDF objects in the private `course-pdfs` bucket (50 MB object limit).
- **Decision:**
  1. **Never drop, reset, or truncate** existing tables (`courses`, `download_tokens`, `verified_downloads`, `agenda_items`, `status_share_rewards`, `homepage_alert`).
  2. **Extend `courses` and `agenda_items` additively** (`ALTER TABLE ... ADD COLUMN IF NOT EXISTS`) with safe defaults so existing rows automatically map to `university_id = 'lasustech'`, `visible = true`, `publication_state = 'published'`, and `publish_at = created_at` (preventing retroactive push notifications for historical announcements).
  3. **Reuse the private `course-pdfs` bucket** with strict path prefixes (`agenda/<uuid>.<ext>`, `campaigns/<uuid>.<ext>`, `help/<device>/<uuid>`) while keeping legacy root-level `<timestamp>-<code-slug>.pdf` keys untouched so all 10 existing PDFs continue downloading without file migration.
  4. **Enforce RLS + Service-Role Mediation:** Enable RLS on every table and revoke direct `anon` writes/reads on targeted or private tables so audience scoping, moderation status, and anonymous session ownership are strictly enforced in server routes/RPCs.

---

## ADR-003: Account-Free Anonymous Student Identity, Persistence & Recovery

- **Status:** Implemented (Phase 3 — Profiles & Pairing; Phase 7 — Request Recovery Token)
- **Context:** Students must never be forced to register accounts or provide emails, phone numbers, matriculation numbers, or OAuth logins, nor may invasive browser fingerprinting be used. However, preferences must persist reliably, and private Help & Requests threads must remain confidential.
- **Decision:**
  1. **Cryptographic Anonymous Device Cookie (`campus_device`):** Next.js middleware and API routes issue a random v4 UUID in an `httpOnly`, `SameSite=Lax`, `Secure` (on HTTPS) cookie (`maxAge: 365 days`). Server code hashes the raw UUID with `SHA-256` before storing or querying `device_id` in PostgreSQL (`campus_profiles`, `campus_bookmarks`, `campus_push_subscriptions`, `campus_requests`, `campus_votes`, `campus_ad_progress`). Even in the event of a database read leak, raw cookie tokens are never stored.
  2. **Triple-Layer Persistence & Auto-Heal (`campus_profiles` + HMAC `campus_pref` + `localStorage`):** Academic preferences are persisted in PostgreSQL (`campus_profiles`), signed with HMAC-SHA256 (`timingSafeEqual`) in an `httpOnly` `campus_pref` cookie for instant zero-flicker SSR & pre-migration resilience, and mirrored in `localStorage` (`melnest.academic-preferences.v1`) for automatic restoration if cookies are rotated.
  3. **Multi-Device Preference Pairing & File Backup (`/api/campus/pair`):** Students can export/import a validated JSON preference file OR generate a short-lived 8-character unambiguous alphanumeric pairing code (`XXXX-XXXX`, 15-minute TTL, stored SHA-256 hashed in `campus_pairing_codes`, rate-limited) to copy academic preferences onto a second device without accounts.
  4. **Private Help & Requests Recovery Token (Phase 7):** Each new Help & Requests ticket will generate both a public reference number and a one-time displayed cryptographic Recovery Code stored as a SHA-256 hash.

---

## ADR-004: Direct Signed Storage URLs to Bypass Vercel's 4.5 MB Payload Cap & Save Mobile RAM

- **Status:** Implemented (Phase 4 — Downloads & Inline Previews)
- **Context:** Vercel Serverless Functions enforce a strict **4.5 MB** HTTP request/response payload limit. In the original CourseNotes implementation, `/api/download/serve.ts` fetched entire 12–18 MB PDFs into Node memory and streamed the buffer back, while `src/pages/index.tsx` fetched the response into a browser `Blob` (`await pdf.blob()`) before creating an object URL. This risks `FUNCTION_PAYLOAD_TOO_LARGE` errors on PDFs > 4.5 MB, doubles Supabase-to-Vercel bandwidth, and spikes RAM on 2 GB Android devices.
- **Decision:**
  1. **Downloads (`/api/download/serve`):** Keep the exact single-use 60-second JWT verification, atomic `download_tokens.redeemed` check, `verified_downloads` insert, and `increment_download_count` RPC on the server — then generate a 60-second Supabase Storage signed URL with `{ download: safeFilename }` (which instructs Supabase CDN to serve `Content-Disposition: attachment; filename="..."`) and issue a `302 Found` redirect (with inline stream fallback only when `preview=1` on small files or direct signed preview URL). Client initiates download via native navigation/anchor rather than `fetch().blob()`, reducing browser RAM overhead to near zero.
  2. **Uploads:** Admin course PDFs (up to 50 MB), campaign flyers, and large agenda attachments use short-lived admin-authenticated `createSignedUploadUrl` tokens to upload directly from browser XHR to Supabase Storage with progress bars, followed by server-side magic-byte/header verification or metadata commit. Small Help & Requests attachments (≤ 4 MB) validate `%PDF-`, PNG, and JPEG magic bytes strictly before storage commit.

---

## ADR-005: Multi-University Isolation & Hierarchical Audience Targeting

- **Status:** Implemented (Phase 3)
- **Context:** LASUSTECH is the initial launch university, but MELNEST Campus must support adding future universities from the Admin Dashboard without schema rewrites, isolating institutional content while allowing platform-wide notices.
- **Decision:**
  1. **Composite Foreign Keys on Academic Catalogue:** `campus_universities → campus_colleges → campus_departments → campus_programmes → campus_programme_levels` use composite foreign keys so invalid cross-institution or cross-department combinations are impossible at the database constraint level.
  2. **JSONB Audience Groups (`audiences` / `audience`):** Content targeting uses validated JSONB objects containing any hierarchical subset of `{ university_id, college_id, department_id, programme_id, level }`:
     - Empty `[]` / `{}` = **Platform-wide** (all institutions).
     - `{ "university_id": "lasustech" }` = **Entire LASUSTECH**.
     - Multiple audience groups (`[groupA, groupB]`) evaluate as `OR` across groups and `AND` within each group via PostgreSQL `@>` containment (`campus_matches_audiences`).
  3. **Smart Programme Step Elision:** During student onboarding, if `campus_universities` has only 1 active university (`lasustech`), Step 2 auto-selects LASUSTECH; if a selected Department has exactly 1 taught Programme with an identical/default mapping, `programme_id` is auto-populated so students never face redundant dropdowns, whereas multi-programme departments (e.g., *Biological Sciences* → *Botany / Zoology / Microbiology*, or *Insurance and Actuarial Science*) cleanly display the Programme selector.

---

## ADR-006: Server-Enforced Advertisement Campaigns & Honest External Task Semantics

- **Status:** Implemented (Phase 5)
- **Context:** Administrators need flexible multi-campaign ad management with configurable task chains, scheduling, academic targeting, custom access durations (minutes/hours/days/weeks), and global disable/re-enable rules — without relying on client-only `localStorage` flags or making false claims about verifying third-party apps like WhatsApp Status.
- **Decision:**
  1. **Unified Server Gate (`src/lib/campaigns-server.ts`):** `/api/download/request` and `/api/download/status` evaluate eligibility exclusively on the server:
     - If `campus_settings.ads = false` OR `course.protected = false` → issue download token immediately (`mode: 'open'`).
     - Otherwise, resolve the active non-paused, non-archived, in-schedule campaign matching the student's academic profile (`campus_campaigns`). If the student holds an unexpired `campus_ad_progress` grant or HMAC-signed `campus_grant` cookie (`expires_at > now()` and `granted_at >= grant_cutoff`), issue download token immediately and return `expiresAt` so the student UI displays exact remaining access duration (`formatRemainingDuration`).
     - When `ads` is re-enabled after being disabled, admins choose whether existing unexpired grants remain valid (`retain_grants = true`) or are invalidated immediately by advancing `grant_cutoff = now()`.
     - Paired devices (`/api/campus/pair`) automatically snapshot and transfer any valid unexpired `SyncedGrant` onto the newly paired browser without requiring student accounts.
     - Pre-migration compatibility: if `campus_campaigns`/`campus_settings` are not yet applied in live Supabase (`PGRST205`), the gate gracefully falls back to the existing `status_share_rewards` flow without breaking production downloads.
  2. **Task-ID Server-Side Progression (`campus_ad_complete_task`) & Analytics (`campus_ad_summary`):** Each task (`visit`, `view`, `download`, `copy`, `share` with Web Share API + WhatsApp fallback, `custom`) is recorded by `taskId` in `campus_ad_progress.completed_tasks`, automatically granting access for `duration_minutes` once all `required: true` tasks finish. Analytics clearly separate **anonymous devices** from verified individuals and **server-recorded browser actions** from unverified external platforms.

---

## ADR-007: Standards-Based VAPID Web Push with Durable Postgres Lease Queue

- **Status:** Implemented (Phase 6)
- **Context:** Real background push notifications are required across Android Chrome/Edge, Desktop browsers, and iOS/iPadOS 16.4+ Home Screen PWAs without paid push SaaS providers.
- **Decision:**
  1. Use W3C Web Push + VAPID (`web-push` package) with server-held `VAPID_PRIVATE_KEY` and public `VAPID_PUBLIC_KEY`.
  2. Restrict subscription endpoints strictly to official browser push domains (`fcm.googleapis.com`, `push.apple.com`, `updates.push.services.mozilla.com`, `notify.windows.com`) over HTTPS to prevent SSRF (`pushEndpoint` in `src/lib/push-notifications.ts`).
  3. Store notices in `campus_notices` (with unique `event_key` idempotency keys and `priority` levels) and lease delivery batches via PostgreSQL `FOR UPDATE SKIP LOCKED` (`campus_claim_push`). Automatic agenda notices are created transactionally via `campus_sync_agenda_notice` (drafts/archived never notify; edits only resend when `notification_revision` is explicitly bumped).
  4. Automatically prune dead subscriptions returning HTTP `404` or `410` (`campus_finish_push`), retry transient `408`/`429`/`5xx` responses with exponential backoff up to 5 attempts, honor per-device notification preferences (`urgentOnly`), and distinguish **Push Service Accepted** (`201`/`202`), **Pending/Retry**, **Failed**, **Expired**, and **Inbox Read** (`campus_notice_reads`) in Admin telemetry (`campus_delivery_stats`, `campus_estimate_push_audience`).
  5. Provide explicit opt-in UI (`PushPreferences.tsx`, embedded in `/notifications` and `/preferences`) — never auto-prompting on first page load — with step-by-step iOS `Share → Add to Home Screen` instructions when running inside non-standalone Mobile Safari.
  6. **Future Domain Migration Note:** Web Push subscriptions and installed PWAs are scoped strictly to the origin (scheme + hostname). Moving from the current Vercel HTTPS URL to a future custom domain (such as `campus.melnest.com.ng`) will require students to re-enable notifications and re-install the PWA on the new origin; in-app inbox history remains intact for any paired/transferred anonymous profile.

---

## ADR-008: Environment-Driven Base URL & Zero Hardcoded Domains

- **Status:** Accepted
- **Context:** MELNEST Campus does not yet own/route `campus.melnest.com.ng` in production DNS and must operate seamlessly on its existing Vercel HTTPS URL today while remaining ready for future domain cutover.
- **Decision:** Resolve canonical URLs exclusively via `src/lib/site-url.ts` (`NEXT_PUBLIC_SITE_URL` → `VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL` → `window.location.origin`), use relative paths (`/manifest.webmanifest`, `/sw.js`, `/branding/campus/...`, `/api/...`) for PWA manifest, service worker scope, and deep links, and display `"A product of MELNEST"` as plain brand attribution text with zero dead ecosystem links.

---

## ADR-009: Defense-in-Depth Security, Serverless Rate Limiting & Privacy

- **Status:** Implemented (Phases 7–8; Hardened in Final Security Audit)
- **Context:** Account-free platforms are attractive targets for spam, harassment, PII doxxing, and download scraping, and administrative controls must support least-privilege expansion without breaking the current workflow.
- **Decision:**
  1. **Framework & HTTP Header Hardening (`next@14.2.35`, `next.config.js`):** Patched `next@14.2.3 → 14.2.35` and transitive deps, set `images: { unoptimized: true }` and `poweredByHeader: false`, and added `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and `HSTS` across all routes.
  2. **Hardened Admin Authentication & RBAC Readiness (`src/lib/auth.ts`, `login.ts`, `logout.ts`):** `verifyAdminPassword` supports both bcrypt hashes (`$2a$`/`$2b$`/`$2y$`) and constant-time `crypto.timingSafeEqual` SHA-256 digest comparison (eliminating timing side-channels), enforces Origin CSRF checks and `private, no-store` headers across every admin mutating route (including legacy `delete.ts`, `save-course.ts`, `create-upload-url.ts`, `upload.ts`, `homepage-alert.ts`), logs authentication events to `campus_audit` without storing credentials, and embeds role-based session permissions (`super_admin`, `content_manager`, `department_admin`, `voice_moderator`, `support_admin`).
  2. **Dynamic Platform Settings, Feature Flags & Maintenance Mode (`src/lib/platform-settings.ts`, `MaintenanceGate.tsx`, `/api/campus/status`):** All 11 independent feature flags and Maintenance Mode are persisted in `campus_settings`, cached briefly with instant invalidation on admin save, served with `Cache-Control: private, no-store` (preventing stale PWA caching), and enforced on **both** the UI and backend APIs (`enforceStudentFeature`) while always preserving admin access.
  3. **Persistent Postgres Rate Limiting (`campus_allow`):** Enforce per-device + IP-fallback rate limits in PostgreSQL across help submissions, Student Voice posts/votes/reports, ad events, download token requests, and admin login attempts.
  4. **Content Safety, Private Request Isolation & Storage Verification:** Student Voice blocks PII/unsafe links, detects duplicate posts, never exposes raw device hashes, and locks poll options once votes exist; Help & Requests isolates threads strictly by `campus_device` hash and strips `admin_notes`; Storage Manager cross-references live DB paths before permitting orphan deletion.

---

## ADR-010: Brand Asset Preservation & Purple Identity Architecture

- **Status:** Implemented (Phase 2)
- **Context:** Only raster PNGs exist in `public/branding/` (`brand-logo.png` 350×330 RGB, `brand-icon-512.png`, `brand-icon-maskable-512.png`), and the original green MELNEST files must never be overwritten.
- **Decision:** Keep every file in `public/branding/` untouched. Extract the crisp white interwoven 4-loop knot geometry into clean high-resolution purple (`#7C3AED` → `#4C1D95`) assets and horizontal `MELNEST Campus` lockups (`logo-light.png`, `logo-dark.png`, `mark-light.png`, `mark-dark.png`, `favicon.ico`, `favicon-16.png`, `favicon-32.png`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `maskable-192.png`, `maskable-512.png`, `badge-72.png`, `social.png`) inside `public/branding/campus/`, backed by centralized `src/lib/brand.ts`, official CSS palette tokens (`globals.css`), and a pre-paint theme initialization script in `_document.tsx` synced with `_app.tsx` to prevent light/dark hydration flash.
- **Pre-Migration Compatibility Note:** `src/lib/agenda-publication.ts` includes a non-destructive fallback to direct `agenda_items` queries when `campus_agenda_for_device` is not yet deployed (`PGRST202`/`42883`), keeping `/agenda` 100% operational against the live production database before Phase 3–6 migrations run.

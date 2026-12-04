# MELNEST Campus — Master Transformation Plan

> **Product:** MELNEST Campus  
> **Tagline:** Everything campus. One place.  
> **Product Statement:** Your campus life, in your pocket.  
> **Brand Attribution:** A product of MELNEST  
> **Launch Institution:** Lagos State University of Science and Technology (LASUSTECH) — architected for multi-university expansion  
> **Current Phase:** Final Security & Production Readiness Audit Complete (**CONDITIONAL GO** for controlled LASUSTECH pilot — see `MELNEST-CAMPUS-PRODUCTION-READINESS-AUDIT.md`) — awaiting owner approval to execute migrations & deploy

---

## 1. Executive Summary

This document defines the complete, non-destructive engineering plan to transform the existing **CourseNotes** application into **MELNEST Campus** — an account-free academic resource hub, campus communication system, and student engagement platform operating under the MELNEST educational technology ecosystem.

The transformation adheres strictly to seven core principles:
1. **Zero Stack Rewrite & Minimal Operating Cost:** Retain Next.js 14 (Pages Router), TypeScript 5, Supabase PostgreSQL, Supabase Private Storage, Vercel hosting, and standards-based VAPID Web Push (`web-push`) — introducing **zero paid third-party SaaS services**.
2. **100% Production Data & Feature Preservation:** Keep all live courses, PDFs, download counts, school agenda entries, homepage alerts, and the CBT Exam Practice simulator (`/exam`) intact and accessible.
3. **Strictly Account-Free Student Experience:** No student registration, email, phone number, password, matriculation number, OAuth, or invasive device fingerprinting.
4. **Domain-Agnostic Deployment Readiness:** Retain the existing Vercel HTTPS deployment URL (`NEXT_PUBLIC_SITE_URL` / dynamic request origin) with **zero hardcoded references** to `campus.melnest.com.ng`, while ensuring seamless future cutover when DNS is ready.
5. **Preserve Original MELNEST Masters:** Keep all green MELNEST logo files in `public/branding/` completely untouched; store all purple MELNEST Campus variants separately under `public/branding/campus/`.
6. **Verified LASUSTECH Academic Hierarchy:** Accurately distinguish LASUSTECH Colleges, umbrella Departments, taught Programmes, Academic Levels (`100`–`500`), Semesters, and Courses, while enabling administrative expansion to additional tertiary institutions.
7. **Honest Technical Guarantees:** Enforce access grants, anonymous sessions, rate limits, and duplicate-vote checks server-side, while clearly communicating browser-storage boundaries, push-delivery realities, and unverified external actions (such as WhatsApp Status posting).

---

## 2. Comprehensive Audit of Existing System

### 2.1 Technology Stack & Hosting Infrastructure

| Layer | Current Implementation | Audit Status |
|---|---|---|
| **Framework** | Next.js `14.2.3` (Pages Router), React `18`, TypeScript `5` (`strict: true`) | Healthy; retain as-is |
| **Database** | Supabase PostgreSQL (`@supabase/supabase-js` `^2.43.4`); raw SQL migrations stored in `prisma/*.sql` (Prisma ORM is **not** installed) | Live & active; retain raw SQL migration workflow |
| **File Storage** | Supabase Storage — single private bucket `course-pdfs` (`public: false`, `52,428,800` bytes / 50 MB max per object, unrestricted MIME types) | Live & reusable via folder prefixes (`agenda/`, `campaigns/`, `help/`) |
| **Admin Auth** | Stateless HS256 JWT (`jsonwebtoken`) in `httpOnly` cookie `admin_token` (2-hour TTL), single `ADMIN_PASSWORD` env var | Needs timing-safe password check + optional bcrypt hash support + audit logging |
| **Hosting** | Vercel (`projectName: "coursenote"`) linked to `github.com/Phenomenal4567/Coursenote.git` | Retain existing Vercel project & HTTPS URL |
| **Push Library** | `web-push` `^4.0.0` + `@types/web-push` `^3.6.4` (present in uncommitted `package.json`) | Move `@types/web-push` to `devDependencies`; no paid push service needed |

### 2.2 Live Production Database & Storage Snapshot (Read-Only Verified)

A strictly read-only inspection of the configured Supabase instance confirmed the exact live schema and production dataset:

| Live Table / Bucket | Rows / Objects | Current Columns / Notes |
|---|---|---|
| `public.courses` | **10 rows** (269 total downloads) | `id, title, course_code, level, semester, description, file_path, file_size, file_size_label, download_count, created_at, updated_at` (9 × 100L 2nd Sem science/GST PDFs + 1 × 200L 1st Sem Past Questions PDF, 1.7 MB – 17.5 MB each) |
| `public.download_tokens` | **302 rows** | `id, token_hash, file_id, session_id, issued_at, expires_at, redeemed, redeemed_at` (60s single-use SHA-256 hashed JWT tokens) |
| `public.verified_downloads` | **276 rows** | `id, session_id, file_id, downloaded_at, ad_session_id` (Note undocumented legacy nullable column `ad_session_id` in live DB) |
| `public.agenda_items` | **4 rows** | `id, title, message, event_date, created_at, updated_at` (Engineering Math 1, Applied Electricity Practical ×2, GET 205 Assignment) |
| `public.status_share_rewards` | **2 rows** | `browser_key, expires_at, copied_at, returned_at` + RPC `status_share_access(text, text)` |
| `public.homepage_alert` | **1 row** | `id=1, enabled=true, message="Big thanks to STELLA for letting us use her notes!"` |
| `storage.buckets['course-pdfs']` | **10 PDFs** (~125 MB) | Private bucket; root-level keys formatted `<timestamp>-<slug>.pdf` |
| `public.campus_*` tables | **0 tables (404)** | **None** of the uncommitted `prisma/campus-*.sql` tables or RPCs have been applied to the live database yet |

### 2.3 Committed Codebase (`HEAD` `09fbf39`) vs. Dirty Working-Tree Drafts

A critical finding of this Phase 1 audit is that the local repository contains **two distinct layers**:

1. **Committed Baseline (`HEAD` `09fbf39`):**
   - Fully functional CourseNotes student library (`src/pages/index.tsx`), School Agenda (`src/pages/agenda.tsx`), CBT Exam Practice simulator (`src/pages/exam.tsx` + `src/components/exam/*` + `src/lib/questionBank.ts`), EaseFlow 24-hour WhatsApp Status ad gate (`AdGateModal.tsx` + `/api/ad/*` + `/api/download/*`), Homepage Alert (`HomepageAlert.tsx`), and Admin Dashboard (`src/pages/admin/dashboard.tsx`).
2. **Uncommitted Partial Campus Drafts in Working Tree (16 modified files + 32 untracked files):**
   - An incomplete, interrupted draft exists in the working tree (`prisma/campus-*.sql`, `public/branding/campus/*`, `public/manifest.webmanifest`, `public/sw.js`, `src/lib/campus-*.ts`, `src/pages/api/campus/*`, `src/components/Navbar.tsx`, etc.).
   - **Why the current working tree CANNOT be deployed as-is:**
     - **Fails TypeScript Build (`npx tsc --noEmit` exits with code 1):** 10 strict-null (`TS18047` / `TS2531`) errors across `src/lib/campus-materials.ts`, `src/pages/api/campus/help.ts`, `src/pages/api/campus/materials.ts`, and `src/pages/api/campus/voice.ts`.
     - **Broken Navigation (404 Dead Ends):** `Navbar.tsx`, `Footer.tsx`, `manifest.webmanifest`, and `middleware.ts` link to `/materials`, `/voice`, `/more`, `/preferences`, and `/admin/agenda` — **none of these page files exist**.
     - **Missing Missing RPC & Endpoint:** `src/pages/api/admin/campus.ts` calls `sb.rpc('campus_ad_summary')` (never defined in any SQL file) and references `/api/campus/campaign-image` (never created).
     - **Live DB Runtime Breakage:** `src/pages/agenda.tsx` was changed to call `campus_agenda_for_device` RPC, which does not exist in live Supabase yet.
     - **Unwired Homepage, Downloads & Admin UI:** `src/pages/index.tsx` still renders hardcoded `"CourseNotes | Engineering PDF Hub"` and the old `AdGateModal`; `/api/download/request.ts` still checks only the old EaseFlow cookie rather than `campus_campaigns` or `courses.protected`; `_app.tsx` never imports `src/styles/campus.css`, never registers `/sw.js`, and mismatches `_document.tsx` default theme (`dark` vs `light`); `admin/dashboard.tsx` still only shows the old 3 CourseNote tabs.
     - **Workspace Clutter:** Accidental empty directory `{public,src/{components,pages,api,lib,styles},prisma}` and legacy `src.zip` exist in root.

### 2.4 Branding Assets Inspection (`public/branding`)

| File Path | Dimensions & Format | Visual Description | Action Plan |
|---|---|---|---|
| `public/branding/brand-logo.png` | `350×330` RGB PNG (101 KB) | Original MELNEST green rounded-squircle badge with white interwoven 4-loop knot mark on white background (no alpha channel; no `.svg` vector file present) | **Preserve untouched** |
| `public/branding/schoolos logo.png` | `350×330` RGB PNG (101 KB) | Byte-identical copy of `brand-logo.png` | **Preserve untouched** |
| `public/branding/brand-icon-192.png` | `192×192` RGBA PNG (50 KB) | Green square tile containing the green squircle mark | **Preserve untouched** |
| `public/branding/brand-icon-512.png` | `512×512` RGBA PNG (288 KB) | Green square tile containing the green squircle mark (slight white inner edge) | **Preserve untouched** |
| `public/branding/brand-icon-maskable-512.png` | `512×512` RGBA PNG (180 KB) | Maskable green tile with safe-zone padding around green squircle | **Preserve untouched** |
| `public/branding/campus/*` (untracked draft) | `32×32`, `80×80`, `180×180`, `192×192`, `286×286`, `512×512`, `1200×630` RGBA PNGs | Hue-shifted purple knot icon marks + OG card (`social.png`). **Gaps:** `logo-light.png` and `logo-dark.png` are identical `286×286` icon-only marks without `MELNEST Campus` wordmark lockups; missing `16×16` favicon, `maskable-192.png`, clean transparent background edge refinement, and monochrome notification badge icon | **Refine & complete in Phase 2** inside `public/branding/campus/` |

---

## 3. Reusable Functionality vs. Technical Risks

### 3.1 Reusable Assets & Modules

- **Preserve Directly:**
  - `src/pages/exam.tsx`, `src/components/exam/*`, `src/lib/questionBank.ts` — complete CBT Study & Exam simulator (rebrand header/titles only).
  - `src/lib/agenda.ts` — battle-tested `Africa/Lagos` (`WAT`, UTC+1) formatting and `datetime-local` conversion utilities.
  - `src/pages/api/admin/create-upload-url.ts` & XHR signed-upload pattern — essential for bypassing serverless body limits on large PDFs and flyers.
  - `src/pages/api/download/serve.ts` & `download_tokens` / `verified_downloads` — single-use 60s SHA-256 token redemption and download counter architecture.
  - `HomepageAlert` (`homepage_alert` table + `/api/admin/homepage-alert`) — retain as quick banner / pinned notice compatibility.
- **Salvage & Harden from Working-Tree Drafts:**
  - `src/lib/brand.ts` & `src/lib/site-url.ts` — clean origin validation and centralized brand constants (extend with full colour tokens and ecosystem metadata).
  - `src/lib/campus-session.ts` & `src/middleware.ts` — `httpOnly` `campus_device` UUID cookie hashed with SHA-256 before DB storage (privacy-preserving, non-fingerprinting).
  - `src/lib/push-notifications.ts` & `public/sw.js` — solid foundation for VAPID Web Push, SSRF-safe endpoint allowlisting (`fcm.googleapis.com`, `push.apple.com`, `mozilla.com`, `notify.windows.com`), and `FOR UPDATE SKIP LOCKED` Postgres delivery leasing.
  - `prisma/campus-*.sql` — good starting relational patterns, but require **schema corrections** before execution (detailed in Section 4).

### 3.2 Key Technical Risks & Mitigations

| # | Technical Risk | Impact | Mitigation Strategy |
|---|---|---|---|
| **R1** | **Vercel 4.5 MB Serverless Response/Request Body Limit** — `serve.ts` currently buffers entire 12–18 MB PDFs through Node memory and `index.tsx` buffers them again as `Blob`s in browser RAM. | Downloads > 4.5 MB fail or OOM on Vercel and crash low-RAM Android browsers. | Validate & atomically redeem the single-use JWT in `/api/download/serve`, log `verified_downloads` + increment counter, then issue a `302` redirect to a 60-second Supabase Storage signed URL generated with `{ download: safeFilename }` (`Content-Disposition: attachment`). Use signed direct uploads (`createSignedUploadUrl`) for admin PDFs, flyers, and large agenda attachments. |
| **R2** | **Unoptimized Static Assets (`public/easeflow-flyer.jpg` is 2.02 MB)** | Wastes mobile data on slow Nigerian 3G/4G connections. | Enforce client/server image compression & WebP/JPEG sizing (< 300 KB for flyers/previews), lazy loading (`loading="lazy"`), and strict upload validation. |
| **R3** | **In-Memory Rate Limiter (`src/lib/rateLimit.ts`) Resets Across Serverless Cold Starts** | Abusive scripts can bypass IP-only in-memory counters across warm/cold lambdas; carrier NAT in Nigeria shares one IP across hundreds of students. | Combine hashed `campus_device` + IP fallback with the PostgreSQL `campus_usage` atomic hourly/window counter (`campus_allow` RPC) for persistent, NAT-friendly rate limiting at zero Redis cost. |
| **R4** | **LASUSTECH Academic Catalogue Inaccuracies in Draft SQL** | Draft `campus-academics.sql` flattened COBAS umbrella departments (*Biological Sciences*, *Chemical Sciences*, *Mathematical Sciences*) into 1:1 departments, omitted *Animal Breeding & Genetics* and *Computer Application Technology*, and capped COA/COEDT 5-year degrees at `400` level. | Reconcile against official LASUSTECH 5-college / NUC-approved structure in Phase 3 before running migrations, add `campus_semesters` and `campus_courses_catalogue` tables, and build full Admin Academic CRUD so new programmes/levels can be updated anytime without code deploys. |
| **R5** | **Anonymous Session Loss (Cleared Cookies / Private Browsing / Multi-Device)** | Students lose academic setup, bookmarks, or private Help & Requests thread access if browser storage is wiped. | Triple-layer preference sync (`httpOnly` `campus_device` cookie + `localStorage` auto-restore + 8-character short-lived Device Pairing Code / JSON export), plus a per-ticket cryptographic **Request Access Code** (e.g., `REQ-1042-XXXX`) shown on submission so students can recover a specific Help & Requests thread without accounts. |
| **R6** | **Stale Service Worker or Browser Cache Showing CourseNotes** | Returning users might see old titles or broken routes after cutover. | Versioned SW cache (`melnest-campus-shell-v2`), network-first HTML navigation, automatic `updatefound` toast/reload controller, and `Cache-Control: private, no-store` on personalized SSR/API routes. |
| **R7** | **Serverless Background Push Dispatch Without Paid Queues** | Vercel Hobby restricts cron frequency (once daily) and function execution time (10s). | Bound each `dispatchPush` batch (`16` subscriptions, `3.5s` timeout per provider request), trigger immediate non-blocking dispatch on admin publish/reply, process due scheduled notices opportunistically on admin dashboard/cron hits, and keep `/api/admin/dispatch` compatible with Vercel Cron or free cron triggers via `CRON_SECRET`. |
| **R8** | **Admin Password Timing Side-Channel** | `verifyAdminPassword` uses plain `===` string comparison. | Support both `bcrypt` hashes (`$2a$/$2b$`) and `crypto.timingSafeEqual` SHA-256 digest comparison for plain `ADMIN_PASSWORD` values so existing `.env` configurations keep working securely without breaking login. |

---

## 4. Database Architecture & Non-Destructive Migration Plan

### 4.1 Mapping Required Conceptual Entities to Concrete PostgreSQL Tables

No existing production tables or rows will be dropped or truncated. Existing tables are extended additively, and new tables use the `campus_` namespace to avoid collisions:

| Conceptual Entity Group | Concrete Table(s) | Migration Action |
|---|---|---|
| Universities, Colleges, Departments, Programmes, Levels, Semesters, Courses (Catalogue) | `campus_universities`, `campus_colleges`, `campus_departments`, `campus_programmes`, `campus_programme_levels`, `campus_semesters`, `campus_course_catalogue` | **New tables** with composite hierarchical FKs and `ON DELETE RESTRICT` guards so populated academic units cannot be accidentally deleted |
| Anonymous Student Profiles, Devices & Preferences | `campus_devices` / `campus_profiles`, `campus_pairing_codes` | **New tables** keyed by SHA-256 `device_id` (`campus_device` cookie), storing academic selections, appearance/notification prefs, `last_seen_at`, and short-lived cross-device pairing tokens |
| Course Materials, Bookmarks & Download Events | `courses` (existing), `campus_bookmarks` (new), `download_tokens` (existing), `verified_downloads` (existing) | **Extend `courses`** additively (`university_id` / `audience`, `category`, `featured`, `protected`, `visible`, `archived`, `publish_at`, optional `catalogue_course_id`). **Extend `verified_downloads`** with nullable `device_id` index. All 10 existing courses default to `lasustech`, `visible=true`, `archived=false`, `publish_at=created_at` |
| Advertisement Campaigns, Tasks, Grants & Metrics | `campus_campaigns`, `campus_ad_progress`, `campus_ad_events`, plus legacy `status_share_rewards` | **New tables** + `campus_ad_step` and `campus_ad_summary` RPCs. Unified server access check in `/api/download/request` honoring global `ads` toggle, `courses.protected`, active targeted campaigns, configurable durations (`duration_minutes`), and `retain_grants` / `grant_cutoff` |
| Agenda Entries & Attachments | `agenda_items` (existing) | **Extend `agenda_items`** additively (`category`, `publication_state`, `publish_at`, `expires_at`, `pinned`, `priority`, `audiences`, `attachments`, `notification_revision`, `push_channel`). Existing 4 rows retain `publish_at = created_at` and **never** trigger retroactive push spam |
| Notifications, Push Subscriptions & Delivery Attempts | `campus_notices`, `campus_notice_reads`, `campus_push_subscriptions`, `campus_push_deliveries` | **New tables** + atomic trigger `campus_sync_agenda_notice` + lease RPCs (`campus_claim_push`, `campus_finish_push`, `campus_delivery_stats`) |
| Student Requests, Messages & Attachments | `campus_requests`, `campus_messages`, `campus_attachments` | **New tables** with human-readable `reference` number + hashed `recovery_code_hash` so students can recover threads securely without accounts |
| Anonymous Discussions, Comments, Reports, Polls, Options & Votes | `campus_posts`, `campus_reports`, `campus_blocks`, `campus_polls`, `campus_votes` | **New tables** + `campus_vote` & `campus_poll_totals` RPCs; per-thread salted pseudonymous author badge (e.g., `Participant #1` / `Author`) with zero exposure of `device_id` |
| Administrative Settings, Rate Limits & Audit Logs | `campus_settings`, `campus_usage`, `campus_audit`, `homepage_alert` (existing) | **New tables** (`upload_mb` configurable up to 50 MB for admin signed uploads and 5 MB for student request attachments; structured `campus_audit` with action, entity, summary, and timestamp) |

### 4.2 Official LASUSTECH Academic Structure (Verified Directly from `lasustech.edu.ng`)

Direct verification against LASUSTECH's official college and academic structure pages (`https://lasustech.edu.ng/academics.php` and `/colleges-and-directorates/...`) confirmed **5 statutory colleges, 45 departments, and 46 undergraduate degree programmes** (LASUSTECH's official portal now lists unbundled standalone departments in COBAS, while *Department of Insurance and Actuarial Science* in CASS houses 2 distinct degree programmes):

1. **College of Agriculture (COA)** — 6 Departments, 6 Programmes (`100`–`500` Level):
   - Agricultural Economics and Farm Management · Agricultural Extension and Rural Development · Animal Production · Crop Protection (*B.Agric. Crop Science*) · Fisheries and Aquaculture (*B.Sc. Aquaculture and Fisheries Management*) · Horticulture and Landscape Management.
2. **College of Applied Social Sciences (CASS)** — 12 Departments, 13 Programmes (`100`–`400` Level):
   - Accounting · Banking and Finance · Broadcasting · Business Administration · Economics · Hospitality and Tourism Management · *Insurance and Actuarial Science* (*Actuarial Science*, *Insurance*) · Journalism (*Journalism and Media Studies*) · Marketing · Mass Communication · Office and Information Management (*Office and Information Technology*) · Public Relations.
3. **College of Basic Sciences (COBAS)** — 13 Departments, 13 Programmes (`100`–`400` Level):
   - Biochemistry · Botany · Chemistry · Computer Science · Cybersecurity (*Cyber Security*) · Industrial Chemistry · Industrial Mathematics · Mathematics · Microbiology · Physics with Electronics · Software Engineering · Statistics · Zoology.
4. **College of Engineering and Technology (COET)** — 8 Departments, 8 Programmes (`100`–`500` Level):
   - Agricultural and Biosystems Engineering · Chemical Engineering · Civil and Construction Engineering · Computer Engineering · Electrical and Electronics Engineering · Food Science and Technology · Mechanical Engineering · Mechatronics Engineering.
5. **College of Environmental Design and Technology (COEDT)** — 6 Departments, 6 Programmes:
   - Architecture (`100`–`400` B.Sc.) · Art and Industrial Design (*Fine and Applied Arts*, `100`–`400` B.Sc.) · Building Technology (`100`–`500`) · Estate Management and Valuation (`100`–`500`) · Quantity Surveying (`100`–`500`) · Urban and Regional Planning (`100`–`500`).

---

## 5. Implementation Sequence & Phase Acceptance Criteria

### Phase 1 — Audit and Preparation *(Completed — Current Stop Point)*
- **Scope:** Full inspection of codebase, uncommitted working tree, live Supabase tables/storage, original green MELNEST branding, LASUSTECH academic structure, technical risks, and creation of the 4 master architecture/handover documents.
- **Acceptance Criteria:**
  - [x] Codebase, git state, live database/storage (read-only), and branding assets audited.
  - [x] Zero changes made to production database, UI, or application features.
  - [x] `MELNEST-CAMPUS-MASTER-PLAN.md`, `IMPLEMENTATION-TRACKER.md`, `ARCHITECTURE-DECISIONS.md`, and `AGENT-HANDOVER.md` created and ready for owner review.

### Phase 2 — Complete Rebranding & Visual Identity *(Completed — Current Stop Point)*
- **Scope:** Generate high-quality purple MELNEST Campus logo lockups (`logo-light`, `logo-dark`), marks, favicons (`16×16`, `32×32`, `.ico`), Apple Touch icon (`180×180`), PWA icons (`192×192`, `512×512`, maskable `192` & `512`), monochrome notification badge, and `1200×630` Open Graph card inside `public/branding/campus/` while keeping `public/branding/*` green originals untouched. Centralize brand config (`src/lib/brand.ts`), apply the official MELNEST Campus purple/neutral palette (`#7C3AED`, `#4C1D95`, `#6D28D9`, `#A78BFA`, `#EDE9FE`, `#F5F3FF`, `#FFFFFF`, `#111827`, `#6B7280`) across light and dark modes with WCAG AA contrast, fix theme initialization flash in `_document.tsx` / `_app.tsx`, remove workspace clutter (`{public,src`), and update all titles, footers (`"A product of MELNEST"`, no dead links, no hardcoded `campus.melnest.com.ng`), admin login, exam page, loading/empty/error states (`404.tsx` / `500.tsx`).
- **Acceptance Criteria:**
  - [x] Original green files in `public/branding/` have 0 byte modifications (all 5 verified intact).
  - [x] Centralized `brand.ts` drives header, footer, admin login, admin dashboard, metadata, Open Graph, offline page, and error pages.
  - [x] Light mode (`#F5F3FF` / `#FFFFFF` surfaces with restrained `#7C3AED` accents) and Dark mode (`#12101B` / `#1F1B2E` surfaces) render with zero pre-paint hydration flash.
  - [x] Zero occurrences of hardcoded `campus.melnest.com.ng` or public-facing `"CourseNotes"` strings; `npx tsc --noEmit`, `npm run build`, and local production smoke tests pass.

### Phase 3 — Verified Academic Structure & Account-Free Onboarding *(Completed — Current Stop Point)*
- **Scope:** Reconcile and finalize `prisma/campus-academics.sql` with LASUSTECH's official 5 colleges, 45 departments, 46 programmes, `100`–`500` levels, semesters (`1st`, `2nd`), academic courses catalogue, pairing codes, and multi-group `courses` targeting. Build `/api/academics`, `/api/campus/pair`, Admin Academic CRUD (`/admin/academics` + `/api/admin/academics`), the 5-step account-free `OnboardingWizard` (Welcome → College → Department/Programme → Level → Complete, auto-assigning LASUSTECH), `/preferences` settings with 1-tap level update + cross-device pairing, and personalized materials targeting on `/` with temporary browse mode.
- **Acceptance Criteria:**
  - [x] First-time visitor completes 5-step onboarding with zero personal data requested; LASUSTECH is automatically assigned while it is the sole active institution.
  - [x] Returning student never re-enters preferences across refreshes, app restarts, or cookie rotations (`campus_profiles` + HMAC-signed `campus_pref` cookie + `localStorage` auto-heal).
  - [x] Cross-device 8-character transfer codes (`ABCD-2345`) and `.json` backup export/import verified end-to-end.
  - [x] Reusable multi-group targeting (`src/lib/targeting.ts`) supports all universities, specific university, college, department, programme, level, and multiple groups while keeping all 10 existing materials accessible.
  - [x] Admin Academic CRUD (`/admin/academics`) enforces foreign-key and material-reference deletion guards.

### Phase 4 — Cross-Platform PWA & Personalized Student Experience *(Completed — Current Stop Point)*
- **Scope:** Register `/sw.js` (`melnest-campus-shell-v2`) globally via `PwaManager` with versioned cache cleanup, offline fallback (`/offline.html`), eligible offline caching (`/exam`, `/about`, `/install`, `/more`, `/preferences`), automatic update detection toast, Android/desktop `beforeinstallprompt` install flow, and dedicated iOS/iPadOS `Share → Add to Home Screen` guide (`/install`). Implement mobile-first bottom navigation (`Home`, `Materials`, `Agenda`, `More` with `CAMPUS_FEATURES` gating future tabs), `/more` settings hub, `/about` privacy page, personalized Student Dashboard (`/`), dedicated `/materials` library (search, semester/course/college/department/level filters, pagination, ad-gated PDF previews, bookmarks, download history), and signed-URL `302` download/preview redirect in `/api/download/serve` to bypass Vercel's 4.5 MB serverless cap.
- **Acceptance Criteria:**
  - [x] Valid `manifest.webmanifest`, active SW registration at `/`, standalone config, purple icons + Apple Touch + maskable Android icons, `viewport-fit=cover`, and Phase 6 Web Push hooks verified.
  - [x] Offline cached page (`/about`) and branded `/offline.html` fallback verified in headless Chromium; `/api/*`, `/admin/*`, and ad-gated downloads strictly excluded from SW cache.
  - [x] Personalized Dashboard (`/`) surfaces academic group, pinned notice, upcoming agendas, recently uploaded materials, and extension slots (`DashboardSlot`) with zero dead buttons.
  - [x] `/materials` supports search, semester/course/department/level filters, pagination, ad-gated previews, bookmarks, and download history while preserving existing ad restrictions.

### Phase 5 — Advanced Advertisement Management System
- **Scope:** Finalize `campus_campaigns`, `campus_ad_progress`, `campus_ad_events`, and `campus_ad_summary` SQL + signed flyer upload/serving (`/api/campus/campaign-image`). Build configurable task types (`view`, `visit`, `download`, `copy`, `share`, custom confirmation) with task reordering, native Web Share API + fallbacks, campaign scheduling/pausing, academic audience targeting, customizable access grant durations (minutes, hours, days, weeks, custom), global enable/disable toggle, configurable grant retention on re-enable, live countdown display for students, admin campaign preview, and honest analytics (impressions, clicks, recorded task completions, active/expired grants). Wire `/api/download/request` cleanly to enforce server-side campaign grants on protected materials while allowing immediate downloads when `ads=false` or `course.protected=false`.
- **Acceptance Criteria:**
  - Disabling ads globally immediately unlocks all eligible downloads; enabling a targeted campaign enforces task completion server-side on `/api/download/request` (cannot be bypassed via `localStorage` edits).
  - Student UI clearly shows remaining access time (e.g., `"Unrestricted downloads active for 6d 23h"`) and never falsely claims independent verification of external WhatsApp Status posts.
  - Admin sees accurate impressions, link clicks, task completions, and active vs. expired access grants.

### Phase 6 — Enhanced Agenda & Cross-Platform Web Push Notifications
- **Scope:** Upgrade Agenda (`agenda_items`) to support categories (Lecture, Exam Timetable, Assignment, Practical, Deadline, Event, Timetable Change, Emergency, Departmental, University-wide), multiple validated attachments (PDF, DOCX/DOC, XLSX/XLS, PNG, JPEG via signed Storage upload + HTTPS links) with inline preview & download, event date/time, scheduled `publish_at`, `expires_at`, priority, pinning, and multi-group audience targeting. Complete VAPID Web Push infrastructure (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`), explicit student opt-in UI + iOS 16.4+ PWA setup guide, automatic notification creation on newly published/scheduled agendas (excluding drafts and silent edits unless `"Notify students of update"` is checked), Dedicated Admin Notification Centre (`/admin/notifications` in `Africa/Lagos` WAT with preview, audience confirmation, immediate/scheduled dispatch, and accepted/failed/read telemetry), and Student Notification Inbox (`/notifications` + header bell badge).
- **Acceptance Criteria:**
  - Draft agendas send 0 notifications; publishing or reaching scheduled `publish_at` creates an in-app inbox item and dispatches Web Push to matching subscribed devices; editing an existing agenda does not re-notify unless explicitly checked.
  - Invalid/expired push endpoints (`404`/`410`) are automatically cleaned up; changing a student's department/level automatically updates future notification targeting.
  - Admin Notification Centre clearly distinguishes push provider acceptance from inbox read counts.

### Phase 7 — Student Communication: Help & Requests + Student Voice
- **Scope:** Complete **Help & Requests** (`/help` & `/admin/help`): all 10 request categories, private student-admin threads, image/PDF attachments, human-readable reference number (`#1001`) + private recovery code (`REQ-...`) for cross-session/device recovery, status workflow (`pending`, `in progress`, `resolved`, `closed`, reopen, archive/delete), automatic push/inbox notification to student when admin replies, and unread pending request badge for admins. Complete **Student Voice** (`/voice` & `/admin` moderation/polls): (1) Anonymous Discussions with per-thread pseudonymous labels, PII/phone/email filter, rate limits, content reporting, and granular admin toggles (section on/off, discussions on/off, new posts on/off, comments on/off, pre-moderation on/off, active window opens/closes, approve/reject/hide/pin/close/delete/session-block); (2) Interactive Anonymous Polls with single/multiple choice, audience targeting, open/close dates, public/hidden results toggle, manual close/archive, and server-side duplicate-vote prevention.
- **Acceptance Criteria:**
  - Student A cannot read Student B's Help & Requests thread even by guessing sequential reference numbers; Student A can recover their thread on a cleared browser only with their private recovery code.
  - Student Voice never exposes `device_id` or personal data in API responses; toggling any Student Voice switch in Admin immediately takes effect without redeployment.
  - Polls enforce single/multi-choice rules and per-device duplicate prevention server-side via `campus_vote` RPC, with transparent messaging on account-free voting boundaries.

### Phase 8 — Unified Administrative Dashboard, Multi-University Isolation & Optimization
- **Scope:** Unify the Admin experience (`/admin/dashboard` + modular admin sections) covering: (1) Overview metrics (clearly distinguishing anonymous device counts from verified humans), (2) Academic Structure CRUD (Universities, Colleges, Departments, Programmes, Levels, Semesters, Course Catalogue) with deletion guards, (3) Course Materials management (multi-file upload queue, categories, visibility, featured, ad-protection toggle, scheduled publish, archive/delete), (4) Agenda & Announcements, (5) Advertisement Campaigns & Analytics, (6) Notification Centre, (7) Student Help & Requests, (8) Student Voice Moderation & Polls, and (9) Platform Settings (feature toggles, maintenance mode, upload limits, support contact, audit log viewer). Harden admin auth, CSP/nosniff headers, DB indexes, pagination, and bundle/image sizes for low-end Android devices.
- **Acceptance Criteria:**
  - Adding a second test university in Admin cleanly isolates its colleges, materials, agendas, campaigns, polls, and discussions from LASUSTECH while supporting platform-wide announcements.
  - Maintenance mode gracefully pauses student write/browse flows with a branded notice while keeping `/admin` operational.
  - All admin mutations record entries in `campus_audit`; zero secrets (`SUPABASE_SERVICE_ROLE_KEY`, `VAPID_PRIVATE_KEY`, `JWT_SECRET`, `ADMIN_PASSWORD`) appear in client bundles.

### Phase 9 — End-to-End Verification, Production Rollout Readiness & Final Report
- **Scope:** Execute full automated verification (`tsc --noEmit`, `next lint`, `next build`, SQL migration idempotency & legacy data preservation checks, API integration tests for auth, ad grants, token redemption, audience isolation, rate limits, moderation, and push dispatch), responsive/theme UI audit across mobile (`360px`) and desktop (`1440px`), document untested physical-device boundaries honestly (e.g., physical iPhone iOS 16.4+ Home Screen push if hardware is not attached), document custom domain (`campus.melnest.com.ng`) DNS & redirect cutover steps, and produce the comprehensive Final Implementation Report with evidence-backed readiness table.
- **Acceptance Criteria:**
  - `npm run build` and `npx tsc --noEmit` succeed with 0 errors; all automated API and SQL migration checks pass without altering existing CourseNote production data until explicit deployment approval.
  - Physical device tests that require unavailable hardware are explicitly marked as *Untested (Hardware Unavailable)* rather than falsely marked passed.

---

## 6. Cost & Infrastructure Footprint

| Component | Provider / Mechanism | Monthly Operating Cost |
|---|---|---|
| **Web & API Hosting** | Existing Vercel project (`coursenote`) | **$0** (Hobby / existing plan) |
| **PostgreSQL Database** | Existing Supabase project (`wcdnldaaqkzvxplveojx`) | **$0** (Free tier: 500 MB DB — projected Campus metadata < 25 MB for 10k+ students) |
| **File Storage** | Existing Supabase Storage (`course-pdfs` bucket, direct signed URLs) | **$0** (Free tier: 1 GB storage, 5 GB cached/un-cached egress; signed URLs avoid double-egress through Vercel) |
| **Push Notifications** | Standards-based W3C Web Push + VAPID (`web-push` npm package + Postgres queue) | **$0** (No OneSignal / Firebase paid tiers / Pusher) |
| **Rate Limiting & Queues** | PostgreSQL atomic functions (`campus_allow`, `FOR UPDATE SKIP LOCKED`) | **$0** (No paid Upstash/Redis required) |
| **Student Auth** | Account-free `httpOnly` SHA-256 device cookie + pairing codes | **$0** (No Clerk / Auth0 MAU charges) |

---

## 7. Future Custom Domain Cutover Plan (`campus.melnest.com.ng`)

No custom domain is configured today. Throughout Phases 2–9:
- All URLs resolve dynamically from `NEXT_PUBLIC_SITE_URL` (or Vercel's `VERCEL_PROJECT_PRODUCTION_URL` / `window.location.origin`), ensuring PWA installation, Web Push, downloads, and share links work 100% on the current `.vercel.app` HTTPS URL.
- When the product owner acquires `melnest.com.ng` and is ready to activate `campus.melnest.com.ng`:
  1. Add `campus.melnest.com.ng` under **Vercel Dashboard → Project (`coursenote`) → Settings → Domains**.
  2. Add a `CNAME` record for `campus` pointing to `cname.vercel-dns.com` at the DNS registrar; wait for automatic Let's Encrypt TLS provisioning.
  3. Update `NEXT_PUBLIC_SITE_URL=https://campus.melnest.com.ng` (and `VAPID_SUBJECT=mailto:...` if needed) in Vercel Environment Variables and trigger a redeploy.
  4. Keep the existing `.vercel.app` domain attached (or configure a `308` domain redirect in Vercel Domains once verified) so legacy shared CourseNote links continue resolving cleanly.

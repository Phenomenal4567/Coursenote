# MELNEST Campus — Implementation Tracker

> **Current Status:** Final Security & Production Readiness Audit Complete — **CONDITIONAL GO** for Controlled Pilot (Awaiting Owner Approval to Migrate & Deploy)  
> **Production Database Modified?** No (`0` destructive or unapproved live DDL changes executed)  
> **Original Green Branding Preserved?** Yes (`public/branding/*` untouched — 5/5 verified)  
> **Custom Domain Hardcoded?** No (retaining existing HTTPS deployment URL via environment config)  
> **Latest Build & Verification:** `npm run lint` (0 errors), `npx tsc --noEmit` (0 errors), `npm run build` (Next.js `14.2.35`, 0 errors), Edge Chromium E2E (9 routes × mobile/desktop × light/dark, 0 overflow), Security & Ad-Bypass stress tests passed

---

## Status Legend

- `[x]` Completed & verified
- `[~]` Partial uncommitted draft exists in working tree — requires reconciliation/completion in its target phase
- `[ ]` Pending implementation

---

## Phase 1 — Audit and Preparation *(COMPLETE)*

- [x] **1.1** Inspect repository structure, Git history (`HEAD` `09fbf39`), uncommitted working-tree changes, `package.json`, `next.config.js`, `tsconfig.json`, and `.vercel/project.json`.
- [x] **1.2** Perform strictly read-only inspection of live Supabase PostgreSQL tables (`courses`: 10 rows, `download_tokens`: 302 rows, `verified_downloads`: 276 rows, `agenda_items`: 4 rows, `status_share_rewards`: 2 rows, `homepage_alert`: 1 row; confirmed `0` `campus_*` tables exist in production yet).
- [x] **1.3** Inspect Supabase Storage (`course-pdfs` private bucket, 50 MB limit, 10 live PDF files) and single-use JWT download/ad-gate mechanisms.
- [x] **1.4** Visually and technically inspect original green MELNEST branding files in `public/branding/` and untracked purple drafts in `public/branding/campus/`.
- [x] **1.5** Run read-only TypeScript verification (`npx tsc --noEmit`) — identified 10 strict-null errors and missing routes/RPCs in uncommitted working-tree drafts.
- [x] **1.6** Cross-check LASUSTECH's official 5-college academic hierarchy against draft SQL seed and document discrepancies (COBAS umbrella departments vs. programmes, COA/COEDT 500L levels, missing programmes, missing semesters & course catalogue).
- [x] **1.7** Create `MELNEST-CAMPUS-MASTER-PLAN.md`, `IMPLEMENTATION-TRACKER.md`, `ARCHITECTURE-DECISIONS.md`, and `AGENT-HANDOVER.md`.

---

## Phase 2 — Complete Rebranding & Visual Identity *(COMPLETE)*

- [x] **2.1** Preserve original green MELNEST assets in `public/branding/` untouched; generate complete purple MELNEST Campus asset suite in `public/branding/campus/`:
  - [x] Square icon marks (`mark-light.png`, `mark-dark.png`, `icon-192.png`, `icon-512.png`, `maskable-192.png`, `maskable-512.png`, `apple-touch-icon.png`, `favicon-16.png`, `favicon-32.png`, `favicon.ico`, `badge-72.png`, `social.png`).
  - [x] Horizontal lockups with `MELNEST` + `CAMPUS` designation for light & dark backgrounds (`logo-light.png`, `logo-dark.png`).
- [x] **2.2** Expand centralized `src/lib/brand.ts` with official palette tokens (`#7C3AED`, `#4C1D95`, `#6D28D9`, `#A78BFA`, `#EDE9FE`, `#F5F3FF`, `#FFFFFF`, `#111827`, `#6B7280`), product statement, tagline (`"Everything campus. One place."`), and `"A product of MELNEST"` attribution (zero hardcoded `campus.melnest.com.ng`, zero dead ecosystem links).
- [x] **2.3** Align `src/styles/globals.css`, `src/styles/campus.css`, `src/pages/_document.tsx`, and `src/pages/_app.tsx`:
  - Imported `campus.css` in `_app.tsx`.
  - Eliminated light/dark hydration flash via pre-paint inline theme script in `_document.tsx` matching `_app.tsx`.
  - Applied official light (`#F5F3FF` / `#FFFFFF`) and dark (`#12101B` / `#1F1B2E`) purple/neutral palette with semantic colors.
- [x] **2.4** Updated public-facing and admin branding across homepage (`src/pages/index.tsx`), header (`Navbar.tsx`), footer (`Footer.tsx`), admin login (`src/pages/admin/index.tsx`), admin dashboard (`src/pages/admin/dashboard.tsx`), campus layout (`CampusLayout.tsx`), share prompt (`ShareToast.tsx`), offline page (`public/offline.html`), manifest (`public/manifest.webmanifest`), and custom `src/pages/404.tsx` / `src/pages/500.tsx` error pages. Fixed broken `/admin/agenda` link and added live-DB pre-migration fallback in `src/lib/agenda-publication.ts`.
- [x] **2.5** Removed accidental empty brace-expansion folder `{public,src`, moved `@types/web-push` to `devDependencies`, resolved all 10 pre-existing strict-null TypeScript errors, verified `npx tsc --noEmit` + `npm run build` + production HTTP smoke tests, and created Phase 2 Git checkpoint.

---

## Phase 3 — Academic Structure & Account-Free Onboarding *(COMPLETE)*

- [x] **3.1** Reconcile & finalize `prisma/campus-academics.sql` directly from official `lasustech.edu.ng` sources:
  - Verified all 5 LASUSTECH colleges (`COA`, `CASS`, `COBAS`, `COET`, `COEDT`), 45 official departments, and 46 undergraduate degree programmes (including multi-programme *Insurance and Actuarial Science* → *Actuarial Science* & *Insurance*).
  - Configured accurate `100`–`500` levels for `COA`, `COET`, and 5-year `COEDT` programmes, and `100`–`400` for `CASS`, `COBAS`, `Architecture` (B.Sc.), and `Art and Industrial Design` (4-year B.Sc. Fine & Applied Arts).
  - Added `campus_semesters`, `campus_academic_courses`, `campus_pairing_codes`, additive `courses.audience` & `courses.audiences` targeting columns, `campus_matches_audiences` SQL function, and `ON DELETE RESTRICT` integrity guards.
- [x] **3.2** Built 5-step mobile-friendly `OnboardingWizard` (`src/components/OnboardingWizard.tsx`):
  - Exact sequence: `1. Welcome` → `2. Select college` → `3. Select department or programme` → `4. Select academic level` → `5. Complete setup and enter the dashboard`.
  - Automatically assigns LASUSTECH while it is the sole supported institution; requires zero personal data.
- [x] **3.3** Implemented secure anonymous profiles, Settings (`/preferences`), cross-device pairing, Personalized Content Targeting, and Admin Academic Management:
  - Triple-layer non-fingerprinting persistence (`campus_profiles` SHA-256 `device_id` + HMAC-signed `httpOnly` `campus_pref` cookie + `localStorage` auto-heal).
  - `/preferences` Settings page with 1-tap academic level update (preserving department & existing user data), 8-character 15-minute transfer codes (`/api/campus/pair`), and `.json` backup export/import.
  - Reusable content targeting engine (`src/lib/targeting.ts`) integrated into student homepage (`My Academic Group` + non-destructive `Browse Other Departments & Levels`) and admin course uploads/edits (`AudienceGroups.tsx` + `/api/admin/save-course.ts`).
  - Admin Academic Structure Manager (`/admin/academics` + `/api/admin/academics`) supporting Universities, Colleges, Departments, Programmes & Levels, Semesters, and Academic Courses with accidental-deletion guards.

---

## Phase 4 — Cross-Platform PWA & Personalized Student Experience *(COMPLETE)*

- [x] **4.1** Completed PWA manifest (`public/manifest.webmanifest`), Service Worker (`public/sw.js` `melnest-campus-shell-v2`), and global PWA lifecycle (`src/lib/pwa.ts`, `src/components/PwaManager.tsx`, `_app.tsx`):
  - Registered `/sw.js` globally with automatic update detection banner (`SKIP_WAITING`), bounded cache cap (80 entries), and automatic stale-cache cleanup.
  - Strictly excluded `/api/*`, `/admin/*`, `private`/`no-store` responses, and ad-gated downloads from SW caching; verified offline fallback (`/offline.html`) and eligible offline pages (`/exam`, `/about`, `/install`, `/more`, `/preferences`).
  - Added Android/Desktop `beforeinstallprompt` install flow, dedicated iOS/iPadOS `Share → Add to Home Screen` guide (`/install`), and `viewport-fit=cover` safe-area support.
- [x] **4.2** Completed consistent mobile bottom navigation (`Navbar.tsx` + `src/lib/features.ts`) and `/more`, `/install`, `/about` pages:
  - Active mobile bottom nav (`Home`, `Materials`, `Agenda`, `More`) with future tabs (`Student Voice`, `Notifications`, `Help & Requests`) cleanly feature-gated so zero dead links appear.
  - `/more` supports Academic Preferences, Bookmarked Materials (live count), Download History (live count), Exam Practice (`/exam`), Install MELNEST Campus (`/install`), Appearance (`Light`/`Dark`/`System`), and About & Privacy (`/about`).
- [x] **4.3** Built mobile-first Personalized Student Dashboard (`src/pages/index.tsx` + `src/components/dashboard/*`):
  - Displays selected college, department, and level (`AcademicSummaryHeader`), Quick Access strip, pinned campus alert + upcoming agendas/announcements (`AnnouncementsSection`), recently uploaded materials (with `My Group` / `All Campus` toggle), and zero-placeholder extension slots (`DashboardSlot`).
- [x] **4.4** Built dedicated Course Materials experience (`src/pages/materials.tsx`, `MaterialPreviewModal.tsx`, `src/lib/student-materials.ts`, `/api/campus/bookmarks.ts`):
  - Search, semester/course-code/college/department/level filters, sorting, pagination (`12`/page), ad-gated PDF previews, synced bookmarks, and local download history.
  - Upgraded `/api/download/serve.ts` & `/api/download/request.ts` to validate/redeem single-use 60s JWTs and `302`-redirect to 60s Supabase Storage signed URLs (bypassing Vercel's 4.5 MB serverless limit and avoiding mobile `Blob` RAM spikes).

---

## Phase 5 — Advanced Advertisement Management System *(COMPLETE)*

- [x] **5.1** Completed campaign database schema & RPCs in `prisma/campus-platform.sql` and flyer storage endpoint (`/api/campus/campaign-image.ts`):
  - Extended `campus_campaigns` (`description`, `external_url`, `audiences`, `paused`, `updated_at`), `campus_ad_progress` (`completed_tasks`), and `campus_ad_events` (`college_id`, `department_id`, `level`).
  - Added `campus_ad_complete_task` (grants access automatically when all `required: true` tasks finish) and `campus_ad_summary()` analytics RPC (active campaigns, impressions, clicks, recorded task completions, grants issued, active/expired grants, and per-academic-group breakdown).
  - Created `/api/campus/campaign-image.ts` with admin-authenticated PNG/JPEG/WebP flyer upload (≤ 5 MB, magic-byte verified) and safe path-validated public serving/download.
- [x] **5.2** Wired server-side campaign access enforcement (`src/lib/campaigns.ts`, `src/lib/campaigns-server.ts`) into `/api/download/request.ts`, `/api/download/status.ts`, `/api/campus/campaign.ts`, and `/api/campus/pair.ts`:
  - Honors global `ads` enable/disable immediately, per-material `courses.protected` exemption (`save-course.ts` + admin dashboard checkbox), configurable access durations (`30m`–`30d` presets + custom minutes/hours/days/weeks), `retain_grants`/`grant_cutoff` reset controls, HMAC-signed `campus_grant` cookie + cross-device pairing grant sync, and graceful pre-migration fallback.
- [x] **5.3** Upgraded student Campaign Gate Modal (`src/components/AdGateModal.tsx`), `src/pages/index.tsx`, and `src/pages/materials.tsx`:
  - Renders dynamic campaign flyer, description, instructions, external link, ordered tasks (`visit`, `view`, `download`, `copy`, `share` with Web Share API + WhatsApp fallback, `custom`), live progress bar, remaining access countdown banner (`formatRemainingDuration`), `previewOnly` mode for admins, and explicit honesty notice on external actions.
- [x] **5.4** Built Admin Campaign Manager & Analytics Dashboard (`src/pages/admin/ads.tsx`, `src/pages/api/admin/campaigns.ts`, and `/admin/dashboard` navigation link):
  - Full CRUD, task reordering & compulsory flags, flyer upload, duration presets + custom duration, start/expiry WAT scheduling, multi-group academic targeting (`AudienceGroups`), Pause/Resume/Archive/Delete, Live Student Preview, global enable/disable & grant reset, and honest campaign & academic-group analytics.

---

## Phase 6 — Enhanced Agenda & Cross-Platform Push Notifications *(COMPLETE)*

- [x] **6.1** Finalized `prisma/campus-notifications.sql` and Agenda enhancements (`src/lib/notice-types.ts`, `src/lib/agenda-publication.ts`, `src/pages/api/admin/agenda.ts`, `src/pages/api/admin/agenda-file.ts`, `src/pages/api/agenda/file.ts`, `src/pages/admin/dashboard.tsx`, `src/pages/agenda.tsx`):
  - Added `category` supporting all 9 required agenda categories (`Lecture announcement`, `Examination timetable`, `Assignment reminder`, `Practical schedule`, `Academic deadline`, `Timetable change`, `School event`, `Emergency announcement`, `General information`).
  - Added multiple validated attachments (PDF, Word, Excel, PNG, JPEG, WebP with magic-byte verification, client-side image compression, and HTTPS links), inline image gallery & PDF preview/downloads on `/agenda` (free of ad tasks), native Share with Copy Link fallback, `?item=<id>` deep-link banner, and full Admin Agenda drafting/scheduling/pinning/targeting/expiry/resend controls in `Africa/Lagos` (WAT).
- [x] **6.2** Completed standards-based VAPID Web Push, Student Inbox, and Notification Bell (`src/lib/push-notifications.ts`, `public/sw.js`, `src/pages/api/campus/push.ts`, `src/pages/api/campus/inbox.ts`, `src/components/PushPreferences.tsx`, `src/pages/notifications.tsx`, `src/pages/preferences.tsx`, `src/components/Navbar.tsx`, `src/lib/features.ts`):
  - Enabled `CAMPUS_FEATURES.notifications = true`, live unread Notification Bell badge + App Badging API (`setAppBadge`), `urgentOnly` per-device push preference, non-intrusive opt-in onboarding with dedicated iOS 16.4+ `Share → Add to Home Screen` instructions, automatic targeting updates when academic preferences change, and graceful pre-migration fallbacks.
- [x] **6.3** Completed Dedicated Admin Notification Centre (`src/pages/admin/notifications.tsx`, `src/pages/api/admin/notifications.ts`, `src/pages/api/admin/dispatch.ts`):
  - All 9 notification categories, priority levels (`normal`/`important`/`urgent`), targeting (Everyone, University, College, Department, Programme, Level, multiple groups, or individual anonymous device), WAT scheduling, Preview & Audience Confirmation with live targeted subscription estimate (`campus_estimate_push_audience`), audit logging, automatic 404/410 subscription cleanup, retry queue, and transparent delivery/acceptance/read analytics.

---

## Phase 7 — Student Communication: Help & Requests + Student Voice *(COMPLETE)*

- [x] **7.1** Hardened & completed **Help & Requests** (`src/pages/help.tsx`, `src/pages/admin/help.tsx`, `src/components/HelpDesk.tsx`, `src/pages/api/campus/help.ts`, `src/pages/api/campus/help-file.ts`, `prisma/campus-platform.sql`):
  - Supports all 10 request categories, PDF/PNG/JPEG/WebP magic-byte validated attachments on both student and admin messages, unique `#reference` numbers, all 5 active statuses (`pending`, `in progress`, `awaiting student`, `resolved`, `closed`, plus `archived`), private `admin_notes` (never exposed to students), reopen/archive/delete spam, unread counters on both Student & Admin dashboards, analytics (total, pending, resolved, avg response time, top categories), and automatic push/inbox notifications to students on replies, status changes, and attached documents.
- [x] **7.2** Completed **Student Voice & Anonymous Polls** (`src/pages/voice.tsx`, `src/pages/admin/voice.tsx`, `src/pages/api/campus/voice.ts`, `src/lib/campus-content.ts`, `src/lib/features.ts`, `src/pages/index.tsx`, `src/pages/more.tsx`):
  - **Anonymous Discussions:** Non-identifying per-thread author labels (`Original Poster` / `Anonymous #XXX`), academic audience targeting (`Entire university`, College, Department, Level), inline replies, reactions (`👍 ❤️ 🙏 🔥 💡`), content reporting, PII/malicious-link filtering, duplicate-submission detection, and full backend-enforced admin toggles + configurable message length/rate limits + recurring weekly `Africa/Lagos` (WAT) schedule (e.g., Friday evenings) + moderation queue & session restrictions.
  - **Anonymous Polls:** Draft/publish/schedule/edit/duplicate/close/reopen/archive/delete lifecycle, silent-option-change protection after voting begins, single & multiple choice, result visibility toggle, academic targeting, optional push notification on publish, live percentage bars, and server-side duplicate-vote prevention with honest account-free disclosures.
  - Activated **Student Voice** in the mobile bottom navigation, added **Help & Requests** to `/more` & homepage quick access, and surfaced unread admin responses and active polls on the student dashboard.

---

## Phase 8 — Complete Administrative Dashboard, Multi-University & Optimization *(COMPLETE)*

- [x] **8.1** Built unified MELNEST Campus Administrative Control Plane (`src/components/AdminShell.tsx`, `CampusLayout.tsx`, `src/pages/admin/overview.tsx`, `devices.tsx`, `storage.tsx`, `audit.tsx`, `settings.tsx`, `dashboard.tsx`, and `/api/admin/{overview,devices,storage,audit,settings,bulk-courses}.ts`):
  - **Overview & Analytics (`/admin/overview`):** Real live metrics across Anonymous Profiles & Devices (DAU/WAU/MAU, college/level bar charts, opt-in PWA installs, push subscriptions), Academic Resources, Communication & Student Engagement, and Advertisements with `7d`/`30d`/`90d`/`All` filters and honest anonymous-device disclosures.
  - **Unified Navigation (`AdminShell`):** Consistent responsive purple desktop sidebar + mobile drawer with live unread request & pending moderation badges across all admin pages.
  - **Centralized Settings, 11 Live Feature Toggles & Maintenance Mode (`/admin/settings`, `platform-settings.ts`, `MaintenanceGate.tsx`, `/api/campus/status`):** Backend + UI enforced feature toggles and Maintenance Mode (with `private, no-store` headers and admin bypass) requiring zero redeployments.
  - **Devices, Storage, Audit & Bulk Tools:** Anonymous device monitor with session restrict/restore (`/admin/devices`), bucket storage breakdown + verified orphan detector/cleaner (`/admin/storage`), searchable/filterable CSV-exportable Audit Logs (`/admin/audit`), and course search/filter/bulk actions/CSV export (`/admin/dashboard` + `/api/admin/bulk-courses`).
- [x] **8.2** Security Hardening & Low-End Mobile Performance Optimization:
  - Upgraded `src/lib/auth.ts` (`verifyAdminPassword` timing-safe SHA-256 + bcrypt hash support, RBAC role & permission architecture across 5 admin roles) and hardened `login.ts` / `logout.ts` with Origin CSRF checks, `no-store` headers, and credential-free audit logging.
  - Added DB performance indexes in `prisma/campus-platform.sql`, compressed `public/easeflow-flyer.jpg` from **1,975.6 KB → 215.2 KB** (-89.1%), and eliminated a 59.4 kB client `_app` bundle leak (dropping `_app` from **144 kB → 84.6 kB**).

---

## Phase 9 — Final Security Audit, Production Readiness & Pilot Preparation *(COMPLETE — CONDITIONAL GO)*

- [x] **9.1** Automated & Security Verification:
  - `npm run lint` (0 errors), `npx tsc --noEmit` (0 errors), `npm run build` (`next@14.2.35`, 0 errors), `npm audit` reviewed & patched (`next@14.2.3 → 14.2.35`, `nanoid`, `source-map-js`), HTTP security headers + Origin CSRF + `%PDF-` magic-byte checks + backend feature-flag enforcement verified.
  - Verified all 3 SQL migrations in `prisma/` are strictly additive/idempotent and preserve 100% of live production `courses` (10 rows), `agenda_items` (4 rows), `verified_downloads`, `status_share_rewards`, and `homepage_alert`.
- [x] **9.2** Functional, Ad-Bypass, Cross-Viewport & Local Load Verification:
  - Headless Edge Chromium E2E across 9 routes × mobile (`390×844`) & desktop (`1440×900`) × Light/Dark modes: `0` overflow, `0` JS errors, `0` legacy `CourseNote` text.
  - Ad-bypass stress tests (`403`/`401` on direct API, forged `campus_grant` cookie, forged JWT) and controlled local load tests (50, 100, 500 concurrency) recorded honestly in `TEST-RESULTS.md`.
  - Added `/privacy`, `/terms` (including Copyright Reporting & LASUSTECH non-affiliation disclaimer), and `/guidelines`.
- [x] **9.3** Authored all 7 Final Audit Deliverables:
  - `MELNEST-CAMPUS-PRODUCTION-READINESS-AUDIT.md`, `SECURITY-AUDIT-REPORT.md`, `TEST-RESULTS.md`, `DEPLOYMENT-GUIDE.md`, `PILOT-LAUNCH-CHECKLIST.md`, `KNOWN-ISSUES.md`, and `INFRASTRUCTURE-AND-COST-REPORT.md`.

---

## Appendix: Working-Tree File Inventory Snapshot (At End of Phase 1)

| File / Path | Git Status | Phase 1 Assessment |
|---|---|---|
| `package.json`, `package-lock.json` | Modified | Added `web-push@^4.0.0` & `@types/web-push@^3.6.4` (move `@types/web-push` to `devDependencies` in Phase 2) |
| `prisma/campus-academics.sql` | Untracked | Needs LASUSTECH dept/programme/level fixes + semesters & course catalogue in Phase 3 |
| `prisma/campus-notifications.sql` | Untracked | Solid push queue & inbox schema; add agenda category column in Phase 6 |
| `prisma/campus-platform.sql` | Untracked | Needs `campus_ad_summary` RPC, `recovery_code_hash` on requests, `campus_pairing_codes`, and higher admin `upload_mb` ceiling in Phases 3–7 |
| `public/branding/*` (5 files) | Untracked | Original green MELNEST masters — **keep 100% untouched** |
| `public/branding/campus/*` (10 files) | Untracked | Draft purple marks — add light/dark wordmark lockups & missing icon sizes in Phase 2 |
| `public/manifest.webmanifest`, `sw.js`, `offline.html` | Untracked | Good PWA baseline — wire SW registration, update toast, and `/materials` route in Phase 4 |
| `src/lib/brand.ts`, `site-url.ts`, `campus-*.ts` | Untracked | Good helpers; fix strict null checks in `campus-materials.ts` and expand `brand.ts` in Phases 2–5 |
| `src/pages/api/campus/*`, `src/pages/api/admin/*` | Untracked / Modified | Fix TS null errors (`help.ts`, `materials.ts`, `voice.ts`), add `campaign-image.ts`, wire `/api/download/request.ts` in Phases 4–7 |
| `src/components/Navbar.tsx`, `Footer.tsx`, `_document.tsx` | Modified | Links to `/materials`, `/voice`, `/more` currently 404 — resolve in Phases 2–4 |
| `src/pages/index.tsx`, `src/pages/admin/dashboard.tsx` | Unmodified / Minimal | Still legacy CourseNotes UI — transform in Phases 4 & 8 |

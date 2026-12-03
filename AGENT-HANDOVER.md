# MELNEST Campus — Agent & Engineer Handover Guide

> **Last Updated:** Phase 3 Completion (Academic Structure & Account-Free Student Onboarding)  
> **Active Workspace:** `c:\Users\Phenomenal\Desktop\CourseNote`  
> **Build & Test Status:** `npx tsc --noEmit` (0 errors) · `npm run build` (0 errors) · 9 targeting unit suites + 6 integration/security suites passed  
> **Next Approved Action:** Wait for Product Owner review of Phase 3 before starting **Phase 4 (Cross-Platform PWA & Personalized Student Experience)**

---

## 1. Critical Context: Repository vs. Live Production State

Before making any code or database changes in Phase 2+, understand the exact three-layer state uncovered in Phase 1:

### A. Live Production Supabase (`wcdnldaaqkzvxplveojx.supabase.co`)
- **Only the original 6 CourseNotes tables exist in production right now:**
  1. `courses` — **10 live PDF records** (269 cumulative downloads; 9 × 100L 2nd Semester science/GST courses + 1 × 200L 1st Semester Past Questions).
  2. `download_tokens` — **302 rows** (single-use 60s JWT download tokens).
  3. `verified_downloads` — **276 rows** (`id, session_id, file_id, downloaded_at, ad_session_id`).
  4. `agenda_items` — **4 live announcements** (Engineering Math 1, Applied Electricity Practical ×2, GET 205 Assignment).
  5. `status_share_rewards` — **2 rows** + RPC `status_share_access(text, text)`.
  6. `homepage_alert` — **1 row** (`enabled = true`, `"Big thanks to STELLA for letting us use her notes!"`).
- **Storage:** Private bucket `course-pdfs` (`50 MB` file size limit) containing **10 live PDF files** at root paths (`<timestamp>-<slug>.pdf`).
- **None of the `campus_*` tables or RPCs exist in production yet.** Do **not** run destructive SQL or deploy code expecting `campus_*` tables until the reviewed migrations are applied in sequence.

### B. Uncommitted Working-Tree Drafts (DO NOT Blindly Commit or Revert)
- Prior to Phase 1, an interrupted draft left **16 modified files** and **32 untracked files** in the working tree (`prisma/campus-*.sql`, `public/branding/campus/*`, `public/manifest.webmanifest`, `public/sw.js`, `src/lib/campus-*.ts`, `src/pages/api/campus/*`, `src/components/Navbar.tsx`, etc.).
- **Current Working-Tree Blockers (Must Be Resolved Across Phases 2–8 Before Any Production Deploy):**
  1. `npx tsc --noEmit` currently fails with **10 strict-null TypeScript errors** (`TS18047` / `TS2531`) in `src/lib/campus-materials.ts`, `src/pages/api/campus/help.ts`, `src/pages/api/campus/materials.ts`, and `src/pages/api/campus/voice.ts`.
  2. `Navbar.tsx`, `Footer.tsx`, `manifest.webmanifest`, and `middleware.ts` reference `/materials`, `/voice`, `/more`, `/preferences`, and `/admin/agenda` — **none of those pages exist yet**.
  3. `src/pages/api/admin/campus.ts` calls `sb.rpc('campus_ad_summary')` (missing from `campus-platform.sql`) and references `/api/campus/campaign-image` (missing route).
  4. `src/pages/_app.tsx` does not import `src/styles/campus.css`, does not register `/sw.js`, and sets default theme `'dark'` while `_document.tsx` sets `data-theme="light"`.
  5. `src/pages/index.tsx`, `src/pages/api/download/request.ts`, and `src/pages/admin/dashboard.tsx` are still wired only to the legacy CourseNotes UI/EaseFlow gate.
  6. `prisma/campus-academics.sql` needs LASUSTECH department vs. programme corrections (umbrella departments in COBAS, `100`–`500` levels in COA/COEDT, missing programmes, plus semesters & course catalogue tables).

---

## 2. Non-Negotiable Guardrails ("Do Not Break" List)

1. **Never overwrite original green MELNEST branding:** Leave `public/branding/brand-logo.png`, `brand-icon-192.png`, `brand-icon-512.png`, `brand-icon-maskable-512.png`, and `schoolos logo.png` untouched. Put all MELNEST Campus purple assets inside `public/branding/campus/`.
2. **Never delete or break production data:** Preserve all 10 `courses` rows and their root-level PDF paths in `course-pdfs`, all `verified_downloads` / `download_count` stats, all 4 `agenda_items` (without triggering retroactive push spam), and `homepage_alert`.
3. **Preserve CBT Exam Practice (`/exam`):** Keep `src/pages/exam.tsx`, `src/components/exam/*`, and `src/lib/questionBank.ts` working and reachable from student navigation (`More` & Dashboard quick actions).
4. **Never introduce student accounts or invasive fingerprinting:** No student login, email, phone, password, matriculation number, or OAuth. Use `httpOnly` `campus_device` UUID cookies (SHA-256 hashed server-side) + `localStorage` sync + explicit pairing/recovery codes.
5. **Never hardcode `campus.melnest.com.ng`:** Retain the existing deployment URL via `src/lib/site-url.ts` (`NEXT_PUBLIC_SITE_URL` / Vercel host / `window.location.origin`). Do not add broken links to other MELNEST products; display `"A product of MELNEST"` as plain text attribution.
6. **Never expose secrets to client bundles:** Keep `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, `ADMIN_PASSWORD`, `VAPID_PRIVATE_KEY`, and `CRON_SECRET` strictly server-only.
7. **Zero new paid third-party services:** Use Supabase PostgreSQL/Storage, Vercel, and `web-push` VAPID only.
8. **Never deploy to production or mutate the live production database without explicit owner approval.**

---

## 3. Environment Variables Reference

*(Values intentionally omitted; `.env.local` is gitignored.)*

| Variable | Scope | Current Status | Purpose |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Public + Server | Present in `.env.local` | Supabase project endpoint |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public + Server | Present in `.env.local` | Supabase anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server Only** | Present in `.env.local` | Privileged DB & private `course-pdfs` storage access |
| `JWT_SECRET` | **Server Only** | Present in `.env.local` | Signs `admin_token` (2h) and single-use download JWTs (60s) |
| `ADMIN_PASSWORD` | **Server Only** | Present in `.env.local` | Administrator authentication credential |
| `NEXT_PUBLIC_SITE_URL` | Public + Server | Present (`http://localhost:3000` locally) | Base origin for Open Graph & canonical links (falls back to Vercel HTTPS URL) |
| `VAPID_PUBLIC_KEY` | Server (+ `/api/campus/push`) | Add in Phase 6 (`npx web-push generate-vapid-keys`) | W3C Web Push public applicationServerKey |
| `VAPID_PRIVATE_KEY` | **Server Only** | Add in Phase 6 | Signs outbound VAPID Web Push payloads |
| `VAPID_SUBJECT` | **Server Only** | Add in Phase 6 | `mailto:...` or HTTPS origin contact for push providers |
| `CRON_SECRET` | **Server Only** (Optional) | Add in Phase 6 | Authenticates scheduled `/api/admin/dispatch` queue runs |

---

## 4. Ordered Database Migration Execution Plan (When Approved)

When executing database updates in Phase 3+, apply migrations in this exact non-destructive order:

1. **Baseline (Already in Production):** `prisma/schema.sql`, `prisma/functions.sql`, `prisma/agenda_migration.sql`, `prisma/share_reward.sql`, `prisma/homepage_alert.sql`.
2. **Step 1 — `prisma/campus-academics.sql` (Phase 3):** Creates `campus_universities`, `campus_colleges`, `campus_departments`, `campus_programmes`, `campus_programme_levels`, `campus_semesters`, `campus_course_catalogue`, `campus_profiles`, `campus_pairing_codes`, and seeds verified LASUSTECH structure.
3. **Step 2 — `prisma/campus-notifications.sql` (Phase 6):** Adds scheduling/targeting/attachment/category columns to `agenda_items` (keeping `publish_at = created_at` on historical rows), creates `campus_notices`, `campus_notice_reads`, `campus_push_subscriptions`, `campus_push_deliveries`, and push queue RPCs.
4. **Step 3 — `prisma/campus-platform.sql` (Phases 5–8):** Extends `courses` and `verified_downloads` additively, creates `campus_settings`, `campus_bookmarks`, `campus_campaigns`, `campus_ad_progress`, `campus_ad_events`, `campus_requests` (with recovery hash), `campus_messages`, `campus_attachments`, `campus_posts`, `campus_reports`, `campus_blocks`, `campus_polls`, `campus_votes`, `campus_usage`, `campus_audit`, and all supporting RPCs (`campus_ad_step`, `campus_ad_summary`, `campus_vote`, `campus_poll_totals`, `campus_allow`, `campus_request_open`, `campus_reply`).

---

## 5. How to Resume at Phase 4 After Owner Approval

1. Read `MELNEST-CAMPUS-MASTER-PLAN.md`, `ARCHITECTURE-DECISIONS.md`, and `IMPLEMENTATION-TRACKER.md`.
2. Note on Database Migration (`prisma/campus-academics.sql`):
   - `src/lib/academics-server.ts` serves the verified LASUSTECH seed catalogue (5 colleges, 45 departments, 46 programmes) and HMAC-signed `campus_pref` cookies automatically if `campus_universities` has not yet been created in Supabase, and switches automatically to PostgreSQL as soon as `prisma/campus-academics.sql` is applied in the Supabase SQL Editor.
3. Start **Phase 4 (Cross-Platform PWA & Personalized Student Experience)**:
   - Register `/sw.js` globally with versioned cache management, automatic update detection, Android install prompt, and dedicated iOS `Add to Home Screen` instructions.
   - Build the full 5-tab mobile bottom navigation (`Home`, `Materials`, `Agenda`, `Student Voice`, `More`), personalized Student Dashboard (`/`), dedicated `/materials` discovery page (preview, bookmarks, download history, broken/missing resource shortcuts), `/more` hub, and signed-URL PDF download redirect in `/api/download/serve` to bypass Vercel's 4.5 MB serverless cap.
4. Update checkboxes in `IMPLEMENTATION-TRACKER.md` and run `npx tsc --noEmit` + `npm run build` after every milestone.

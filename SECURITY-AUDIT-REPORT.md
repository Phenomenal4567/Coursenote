# MELNEST Campus — Security Audit Report

> **Audit Date:** 2026-12-04  
> **Scope:** Full codebase (`src/`, `public/`, `prisma/`, `next.config.js`, `package.json`), HTTP headers, authentication, authorization, file handling, advertisement enforcement, privacy isolation, and dependency CVEs.  
> **Secrets Exposure Check:** **PASS** — Zero secrets, passwords, private keys, or service-role keys exposed in client bundles, API responses, audit logs, or reports.

---

## 1. Vulnerabilities Discovered & Resolved During This Audit

| ID | Severity | Vulnerability | Affected Files | Resolution Implemented |
|---|---|---|---|---|
| **SEC-01** | **P0** | Outdated `next@14.2.3` exposed to critical Middleware Authorization Bypass (`GHSA-f82v-jwr5-mffw`), Cache Poisoning (`GHSA-gp8f-8m3g-qvj9`), and Image Optimizer CVEs, plus vulnerable `nanoid` & `source-map-js`. | `package.json`, `package-lock.json`, `next.config.js` | Upgraded to `next@14.2.35`, ran non-breaking `npm audit fix`, disabled Next.js Image Optimizer (`images: { unoptimized: true }`), and removed placeholder `your-supabase-project.supabase.co` domain. |
| **SEC-02** | **P1** | Missing HTTP security headers (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `HSTS`) and `X-Powered-By: Next.js` header exposed. | `next.config.js` | Added full security header suite to all routes and set `poweredByHeader: false`. Verified live via Final Audit Suite. |
| **SEC-03** | **P1** | Legacy admin mutating routes lacked Origin CSRF verification, `Cache-Control: private, no-store`, and audit logging; `create-upload-url.ts` did not strip path separators from `course_code`; `upload.ts` lacked `%PDF-` magic-byte verification and temp-file cleanup. | `src/pages/api/admin/{delete,save-course,create-upload-url,upload,homepage-alert}.ts` | Added Origin host CSRF validation (`403` on mismatch), `Cache-Control: private, no-store`, strict filename/slug sanitization, `%PDF-` magic-byte check, guaranteed temp file `unlink`, and `logAdminAudit`. |
| **SEC-04** | **P1** | Direct API requests to `/api/download/request`, `/api/campus/materials`, `/api/agenda`, and `/api/agenda/file` bypassed centralized Maintenance Mode and Feature Flags. | `download/request.ts`, `campus/materials.ts`, `agenda/index.ts`, `agenda/file.ts` | Wired `enforceStudentFeature()` on server handlers so disabled features return `403` and Maintenance Mode returns `503`. |
| **SEC-05** | **P1** | Timing side-channel in `verifyAdminPassword` (`password === ADMIN_PASSWORD`) and lack of bcrypt hash support (fixed in Phase 8 & re-verified in Final Audit). | `src/lib/auth.ts`, `login.ts`, `logout.ts` | Upgraded to `bcrypt.compare` (for `$2a$`/`$2b$`/`$2y$`) + constant-time `crypto.timingSafeEqual` SHA-256 comparison, plus RBAC session permissions (`super_admin`..`support_admin`). |

---

## 2. Attack-Vector Verification Matrix (22 Vectors)

| Vector | Status | Evidence / Mechanism |
|---|---|---|
| Broken admin authorization | **PASS** | Static scan confirmed every `api/admin/*` route enforces `verifyAdminToken` / `campusRoute(..., true)` / `CRON_SECRET`; live test verified `401` across all 8 admin APIs and redirects across all 11 admin pages. |
| Unauthorized API access | **PASS** | Unauthenticated requests to admin endpoints return `401`; private student requests return `404` on foreign/guessed IDs. |
| SQL injection | **PASS** | All database queries use parameterized `@supabase/supabase-js` builders or typed PostgreSQL RPCs; search strings are length-capped and stripped of special operators. |
| Cross-site scripting (XSS) | **PASS** | React auto-escaping throughout; only 1 `dangerouslySetInnerHTML` exists (`_document.tsx` static pre-paint theme script with zero user input). |
| Cross-site request forgery (CSRF) | **PASS** | All state-changing APIs (`campusRoute`, `login.ts`, `delete.ts`, `save-course.ts`, `create-upload-url.ts`, `upload.ts`, `homepage-alert.ts`, `agenda.ts`) reject mismatched `Origin` headers with `403` (verified live). Cookies use `SameSite=Lax`. |
| Insecure direct object references (IDOR) | **PASS** | Help & Requests threads/attachments filter strictly by server-hashed `campus_device`; guessed UUID returns `404`. |
| Anonymous session hijacking / fixation | **PASS** | `campus_device` is a server-generated random v4 UUID in an `httpOnly`, `SameSite=Lax`, `Secure` (on HTTPS) cookie, stored only as a SHA-256 hash in PostgreSQL. |
| Exposed env vars / DB / VAPID private keys | **PASS** | Static scan found `0` `NEXT_PUBLIC_` secret variables; `GET /api/campus/push` returns only `publicKey` (never `privateKey`); client `_app` bundle verified free of `@supabase/supabase-js`. |
| Insecure file uploads | **PASS** | Magic-byte validation enforced on campaign flyers (PNG/JPEG/WebP), agenda attachments (PDF/Word/Excel/PNG/JPEG/WebP), help attachments (PDF/PNG/JPEG/WebP), and course PDFs (`%PDF-`); downloads served with `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`. |
| Unauthorized downloads & ad bypasses | **PASS** | Live stress test verified direct `POST /api/download/request` (`403`), forged `campus_grant` cookie (`403`), forged download JWT (`401`), and atomic single-use `download_tokens.redeemed` check in `serve.ts`. |
| Duplicate poll voting | **PASS** | Server-side `campus_vote` RPC enforces `primary key (poll_id, device)` and validates choice bounds; options locked against silent edits after first vote. *(Account-free limitation honestly disclosed.)* |
| Spam & automated abuse | **PASS** | Persistent Postgres `campus_allow` hourly rate limiter + in-memory rate limits on login/downloads/push + 15-minute duplicate post hash detection + PII/malicious link blocker + session blocking (`campus_blocks`). |
| Unauthorized notification dispatch | **PASS** | `/api/admin/notifications` requires admin JWT; `/api/admin/dispatch` requires timing-safe `CRON_SECRET` Bearer token or admin JWT; push endpoints strictly allowlisted to FCM/APNs/Mozilla/WNS HTTPS domains (SSRF-safe). |
| Private student request exposure | **PASS** | `admin_notes` and `device` strictly omitted from student queries in `/api/campus/help.ts`. |
| Academic audience isolation | **PASS** | Server-side `campus_matches_audiences` / `containedBy` / `matches()` enforce targeting; RLS enabled with `revoke all from anon, authenticated` on all `campus_*` tables. |
| Service worker caching | **PASS** | `public/sw.js` strictly bypasses `/api/*`, `/admin/*`, `private`/`no-store` responses, and ad-gated downloads. |

---

## 3. Residual Dependency Advisories (`npm audit --omit=dev`)

After upgrading `next@14.2.3 → 14.2.35` and running `npm audit fix`, **4** production advisories remain that require major breaking upgrades:

| Package | Severity | Why Not Force-Upgraded Now & Current Exposure |
|---|---|---|
| `next@14.2.35` → `16.5.0` | Critical (advisory rollup) | Advisories target App Router RSC/Server Actions, Image Optimizer AVIF/SVG, i18n middleware, custom rewrites, or self-hosted Windows servers. MELNEST Campus uses **Pages Router on Vercel** with `images: { unoptimized: true }`, zero Server Actions, zero i18n, and zero rewrites. Plan a controlled Next.js 15/16 upgrade post-pilot. |
| `postcss` (via `next`) | High (build-time) | Build-time CSS tooling only; processes trusted first-party CSS files, not user-supplied CSS. |
| `uuid@9` → `14` | Moderate | Bounds check affects `v3`/`v5`/`v6` with custom `buf`; codebase only calls `uuidv4()` (zero affected calls). |
| `cookie@0.6` → `2.0` | Low | Out-of-bounds chars in cookie name/path/domain; all cookie names/paths in codebase are static string constants (`admin_token`, `campus_device`, `campus_pref`, `campus_grant`). |

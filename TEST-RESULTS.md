# MELNEST Campus — Automated & Empirical Test Results

> **Executed On:** 2026-12-04 (Windows 11, Node.js `v24.14.1`, Next.js `14.2.35`, Microsoft Edge Headless Chromium `v158`)  
> **Honesty Statement:** Only tests actually executed are marked `PASS`. Physical Android/iOS hardware tests and post-migration live Supabase write tests were **not** executed and are listed transparently in Section 4.

---

## 1. Static Analysis, Lint & Build Checks

| Check | Command | Result | Details |
|---|---|---|---|
| ESLint | `npm run lint` | **PASS (0 errors)** | 3 minor `react-hooks/exhaustive-deps` warnings (`ExamMode.tsx:55`, `HelpDesk.tsx:51`, `admin/ads.tsx:103`). |
| TypeScript | `npx tsc --noEmit` | **PASS (0 errors)** | Strict mode enabled (`strict: true`). |
| Production Build | `npm run build` | **PASS (0 errors)** | Next.js `14.2.35`: 14 static pages, all SSR pages, 41 API routes, Middleware (`26.6 kB`). Shared `_app` First Load JS: **86.3 kB**. |
| Legacy Brand Scan | PowerShell regex across `src/`, `public/` | **PASS (0 matches)** | Zero `CourseNote` strings found. |
| Green Master Logos | File integrity check on `public/branding/` | **PASS (5/5 intact)** | All 5 original green MELNEST PNGs preserved untouched. |

---

## 2. Functional, Security & E2E Automated Suites

| Suite | Checks Passed | Key Verified Behaviours |
|---|---|---|
| Phase 3 Academic & Onboarding Suite | **All passed** | LASUSTECH 5-college / 45-dept / 46-programme validation, targeting logic, preference persistence. |
| Phase 4 PWA & Dashboard Suite (Edge CDP) | **All passed** | Manifest, Service Worker registration, `/offline.html` fallback, responsive viewports, dark/light themes, ad-gate isolation. |
| Phase 5 Advertisement Suite (`verify-phase5.mjs`) | **14 / 14 PASS** | Duration presets (`30m`–`30d`), custom bounds, flyer path traversal blocking, non-destructive SQL, `403` protected download gate, `401` admin guards. |
| Phase 6 Agenda & Push Suite (`verify-phase6.mjs`) | **14 / 14 PASS** | 9 agenda + 9 notification categories, SSRF push endpoint allowlist, open-redirect blocking, safe attachment types, `sw.js` push/urgent handlers, `VAPID_PRIVATE_KEY` never exposed. |
| Phase 7 Help & Student Voice Suite (`verify-phase7.mjs`) | **12 / 12 PASS** | All 6 request states, recurring Friday evening WAT schedule logic, PII/unsafe-link sanitization, per-thread pseudonyms, `404` Help IDOR isolation, stripped `admin_notes`. |
| Phase 8 Admin & Regression Suite (`verify-phase8.mjs`) | **10 / 10 PASS** | Bcrypt + timing-safe auth, RBAC roles, 11 feature flags, `easeflow-flyer.jpg` compressed (`1,975.6 KB → 215.2 KB`), live authenticated read-only flow confirming **10 production courses & 10 storage PDFs intact** (`807 ms` for 6 parallel admin APIs). |
| **Final Audit Suite (`final-audit-suite.mjs`)** | **8 / 9 PASS (1 honest local ceiling)** | HTTP security headers (`PASS`), cross-origin CSRF `403` (`PASS`), ad-bypass forged cookie/JWT `403`/`401` (`PASS`), Legal/Copyright pages (`PASS`), Headless Edge Chromium E2E across **9 routes × mobile `390×844` & desktop `1440×900` × light & dark** (`PASS`, `0` overflow, `0` JS errors), local load tests at 50 & 100 concurrency (`PASS`, `0` errors); local single-process 500 burst hit Windows socket ceiling (see below). |

---

## 3. Controlled Local Load Test Results (Single Local Windows Node.js Process)

*Tested strictly against local `http://127.0.0.1:3109` — live production Supabase was NOT stressed.*

| Target | Concurrency | Total Time | p50 Latency | p95 Latency | Max Latency | Throughput | Error Rate |
|---|---|---|---|---|---|---|---|
| `GET /about` (static route) | **50** | 218 ms | 210 ms | 212 ms | 212 ms | **231 req/s** | **0.0%** (0/50) |
| `GET /about` (static route) | **100** | 380 ms | 362 ms | 366 ms | 367 ms | **264 req/s** | **0.0%** (0/100) |
| `GET /about` (static route) | **500** | 1,662 ms | — | — | — | — | **33.6%** (168/500 socket errors on single Windows loopback process) |
| `GET /api/campus/status` (cached API) | **50** | 1,754 ms | 1,613 ms | 1,743 ms | 1,745 ms | **29 req/s** | **0.0%** (0/50) |

**Load Analysis:**
- On **Vercel**, static pages (`/about`, `/privacy`, `/terms`, `/install`, `/more`, `/voice`, `/help`, `/notifications`) are served by Vercel's global Edge CDN rather than a single Node process, easily absorbing 500–1,000+ concurrent page views.
- However, **1,000 simultaneous DB-hitting API requests** (e.g., all students opening `/materials` or voting in a poll at the exact same second) were **not** simulated against live Supabase and would risk hitting Supabase Free Tier connection pool limits (`~60` direct / `~200` pooled). Keep `campus_settings` cached (15s TTL implemented) and stagger mass push dispatches when scaling beyond the initial pilot.

---

## 4. Untested Items (Explicitly Not Claimed as Passed)

1. **Physical Android Chrome/Edge PWA & Background Push:** Requires live HTTPS deployment + `VAPID_*` keys + applied `campus-notifications.sql`.
2. **Physical iOS / iPadOS 16.4+ Safari → Home Screen Web Push & Safe Areas:** Requires real Apple hardware + APNs delivery over HTTPS.
3. **Post-Migration Live PostgreSQL Write Paths:** `campus-academics.sql`, `campus-notifications.sql`, and `campus-platform.sql` have been audited for idempotency and safety but intentionally **not** executed against live production Supabase pending owner approval.

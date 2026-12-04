# MELNEST Campus — Known Issues, Limitations & Prioritized Backlog

> **Last Updated:** 2026-12-04 (Final Security & Production Readiness Audit)

---

## 1. Resolved P0 & P1 Issues (Fixed During Final Audit)

| Priority | Issue | Status | Resolution |
|---|---|---|---|
| **P0** | `next@14.2.3` exposed to critical Middleware Authorization Bypass, Cache Poisoning & Image Optimizer CVEs; vulnerable `nanoid` & `source-map-js`. | **RESOLVED** | Upgraded to `next@14.2.35`, ran `npm audit fix`, set `images: { unoptimized: true }`. |
| **P1** | Missing HTTP security headers (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `HSTS`) & exposed `X-Powered-By`. | **RESOLVED** | Configured all headers and `poweredByHeader: false` in `next.config.js` (verified live). |
| **P1** | Legacy admin APIs (`delete`, `save-course`, `create-upload-url`, `upload`, `homepage-alert`) lacked Origin CSRF checks, `no-store`, audit logging, and `%PDF-` / storage-key hardening. | **RESOLVED** | Hardened all 5 routes with Origin CSRF checks, `no-store`, strict slug/magic-byte validation, temp file cleanup, and audit logging. |
| **P1** | Direct API calls to `/api/download/request`, `/api/campus/materials`, `/api/agenda`, `/api/agenda/file` bypassed Maintenance Mode & Feature Flags. | **RESOLVED** | Enforced `enforceStudentFeature()` on server handlers (`403` disabled / `503` maintenance). |
| **P1** | Missing public Privacy Policy, Terms of Use, Community Guidelines, LASUSTECH non-affiliation disclaimer, and Copyright Reporting workflow. | **RESOLVED** | Added `/privacy`, `/terms`, `/guidelines`, footer links, and direct copyright takedown reporting shortcut to `/help`. |

---

## 2. Open Launch Prerequisites (Must Complete Before Pilot Launch)

| Priority | Item | Owner Action Required |
|---|---|---|
| **P1 (Launch Gate)** | **3 SQL migrations not yet applied to live Supabase** (`campus-academics.sql`, `campus-notifications.sql`, `campus-platform.sql`). | Take DB backup and apply all 3 files in exact order in Supabase SQL Editor. |
| **P1 (Launch Gate)** | **Live `VAPID_*` env vars not yet configured & physical Android/iOS Web Push untested on hardware.** | Generate VAPID keys, set env vars in Vercel, and complete physical-device checklist in `PILOT-LAUNCH-CHECKLIST.md`. |
| **P2 (Recommended)** | **Scheduled push queue cron job** (Vercel Hobby only supports 1 daily cron). | Point a free external cron (every 5–15 min) at `GET /api/admin/dispatch` with `CRON_SECRET`. |
| **P2 (Legal Review)** | **Policy drafts (`/privacy`, `/terms`, `/guidelines`) require human/legal review** against Nigeria Data Protection Act (NDPA 2023) and Nigerian Copyright Act before wide rollout. | Owner / legal advisor review before scaling beyond controlled pilot. |

---

## 3. Inherent Architectural Limitations (Transparently Disclosed)

1. **Account-Free Anonymous Profiles:** Clearing browser cookies and `localStorage` resets a student's anonymous profile, private Help & Requests thread access, and local download history unless they previously used Device Pairing (`/preferences`) or JSON export.
2. **Account-Free Poll Voting:** Server-side `campus_vote` enforces one vote per anonymous browser/device hash (`primary key (poll_id, device)`), preventing casual duplicate votes, but cannot guarantee strict one-person-one-vote accuracy across separate browsers or cleared cookies without mandatory accounts.
3. **Unverifiable External Ad Actions:** Actions taken inside third-party apps (such as posting to WhatsApp Status) cannot be independently verified by MELNEST Campus; the platform honestly records in-app interaction steps only.
4. **Push Service Acceptance ≠ Guaranteed On-Screen Delivery:** HTTP `201`/`202` from FCM/APNs/Mozilla/WNS confirms push service acceptance; actual on-screen arrival depends on device connectivity, OS battery saver modes, and user notification settings.
5. **Single-Process Local Load Ceiling:** Local single-process Windows Node test hit socket saturation at 500 simultaneous burst connections (168/500 errors). On Vercel, static assets scale via Edge CDN, while DB-heavy endpoints remain bounded by Supabase Free Tier connection limits (`~60` direct / `~200` pooled).

---

## 4. Minor P3 Backlog (Post-Pilot Improvements)

- Clean up 3 minor ESLint `react-hooks/exhaustive-deps` warnings (`ExamMode.tsx:55`, `HelpDesk.tsx:51`, `admin/ads.tsx:103`).
- Plan a future Next.js 15/16 + `cookie@2` + `uuid@14` major upgrade cycle to clear the remaining 4 major-version `npm audit` advisories.
- Add named multi-admin credential rows (building on the RBAC role/permission model already implemented in `src/lib/auth.ts`) when multiple departmental admins are onboarded.
- Retire or consolidate legacy unused `src/pages/api/admin/campus.ts` draft route once live migrations are verified.

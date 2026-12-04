# MELNEST Campus — Infrastructure & Operating Cost Report

> **Audit Date:** 2026-12-04  
> **Current Incremental Paid Cost:** **$0 / month** (Zero new paid services introduced)  
> **Domain Status:** Retaining existing Vercel HTTPS deployment URL (`*.vercel.app`); no custom domain purchased yet.

---

## 1. Current Zero-Cost Architecture Stack

| Layer | Provider / Package | Plan | Current Usage / Footprint |
|---|---|---|---|
| **Frontend & API Hosting** | Vercel (`Next.js 14.2.35` Pages Router) | Hobby (Free) | Shared `_app` First Load JS: **86.3 kB**; student pages **90–108 kB** |
| **Database** | Supabase PostgreSQL | Free Tier | 6 live tables (10 courses, 4 agendas, 302 tokens, 276 downloads); 3 additive migrations ready |
| **File Storage** | Supabase Storage (`course-pdfs` private bucket) | Free Tier | **~125 MB** across 10 course PDFs (of 1 GB free quota) |
| **Push Notifications** | `web-push` (W3C VAPID direct to FCM/APNs/Mozilla/WNS) | Free ($0) | Zero paid push vendor (no OneSignal/Firebase paid tiers) |
| **Scheduled Queue Trigger** | External free cron (GitHub Actions / cron-job.org) | Free ($0) | Hits `GET /api/admin/dispatch` with `CRON_SECRET` |

---

## 2. Free-Tier Bottlenecks & Growth Thresholds

| Resource | Free-Tier Ceiling | Risk & Mitigation Already Built | When Upgrade Is Needed |
|---|---|---|---|
| **Supabase Storage** | **1 GB** | Private bucket holds course PDFs + agenda/campaign/help files. Client image compression (<900 KB) + 4 MB attachment cap + `/admin/storage` orphan detector keep growth controlled. | When total uploaded PDFs/attachments approach ~800 MB (~60–80 large PDFs). |
| **Supabase Storage/DB Egress** | **5 GB / month** | Direct 302 Supabase signed URLs avoid Vercel's 4.5 MB payload cap and double-proxying, but downloading a 15 MB PDF 350 times uses ~5.2 GB egress! | **First likely bottleneck at scale.** Mitigate by compressing PDFs before upload (<5 MB target) and enabling Supabase Pro ($25/mo, 250 GB egress) or Cloudflare R2 ($0 egress) when monthly downloads exceed ~500 large PDFs. |
| **Supabase Database Size & Connections** | **500 MB DB** / ~60 direct (~200 pooled) connections | 15s in-memory cache on `campus_settings` + indexed queries + pagination (`12`–`30` items/page). | >500 simultaneous DB-heavy users during exam-week spikes (e.g., exam timetable release). |
| **Supabase Inactivity Pause** | Pauses after **7 days** of zero DB activity | Any regular student traffic or a 15-minute `/api/admin/dispatch` cron prevents inactivity pausing. | Resolved automatically once pilot traffic or cron is active. |
| **Vercel Hobby Limits** | 100 GB bandwidth, 10s serverless timeout, 1 daily cron, non-commercial Hobby terms | Push dispatch bounded to `16` subs/call (`8` concurrent, `3.5s` timeout); PDFs stream directly from Supabase Storage via `302`. | When operating commercially or exceeding 100 GB bandwidth / needing native high-frequency Vercel Crons (Vercel Pro: $20/mo). |

---

## 3. Estimated Operating Cost Roadmap

| Stage | Est. Active Students | Recommended Infrastructure | Estimated Monthly Cost |
|---|---|---|---|
| **Stage 1 — LASUSTECH Controlled Pilot (Now)** | 50 – 300 | Vercel Hobby + Supabase Free + VAPID Web Push + Free Cron | **$0 / month** |
| **Stage 2 — Full LASUSTECH Campus Rollout** | 1,000 – 5,000 | Optional custom domain (`campus.melnest.com.ng` ~\$10–\$15/yr) + Supabase Pro (for 250 GB egress & 100 GB storage) or Cloudflare R2 storage for PDFs | **\$0 – \$25 / month** (+ domain/yr) |
| **Stage 3 — Multi-University Expansion** | 10,000+ | Vercel Pro (\$20/mo) + Supabase Pro (\$25/mo) + R2 PDF CDN (~\$2–\$5/mo) | **~\$47 – \$50 / month** |

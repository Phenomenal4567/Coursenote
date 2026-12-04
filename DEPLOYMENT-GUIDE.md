# MELNEST Campus — Deployment, Migration & Rollback Guide

> **Domain Policy:** Retain the existing Vercel HTTPS deployment URL (`NEXT_PUBLIC_SITE_URL` / automatic Vercel origin). Do **not** hardcode `campus.melnest.com.ng` until DNS is purchased and configured.

---

## 1. Production Environment Variables Checklist (Vercel Project Settings)

Generate a VAPID keypair once locally:
```bash
npx web-push generate-vapid-keys
```

Optional bcrypt hash for `ADMIN_PASSWORD` (recommended over plaintext):
```bash
node -e "console.log(require('bcryptjs').hashSync('YOUR_STRONG_PASSWORD', 12))"
```

| Variable | Required? | Scope | Notes |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | **Required** | Public + Server | Existing Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | **Required** | Public + Server | Existing Supabase anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | **Required** | **Server Only** | Existing privileged key (never expose to client) |
| `JWT_SECRET` | **Required** | **Server Only** | Signs admin JWTs (2h) and download JWTs (60s) |
| `ADMIN_PASSWORD` | **Required** | **Server Only** | Accepts bcrypt hash (`$2a$/$2b$`) or plaintext (constant-time compared) |
| `NEXT_PUBLIC_SITE_URL` | Recommended | Public + Server | Current Vercel HTTPS URL (e.g. `https://<project>.vercel.app`) |
| `VAPID_PUBLIC_KEY` | **Required for Push** | Server + `/api/campus/push` | Public key from `web-push generate-vapid-keys` |
| `VAPID_PRIVATE_KEY` | **Required for Push** | **Server Only** | Private key (never expose to client) |
| `VAPID_SUBJECT` | **Required for Push** | **Server Only** | `mailto:support@melnest.com.ng` or current Vercel HTTPS URL |
| `CRON_SECRET` | Recommended | **Server Only** | Random 32+ char secret authenticating scheduled `/api/admin/dispatch` calls |
| `CAMPUS_PUSH_CHANNEL` | Optional | Server | Defaults automatically to `production` on Vercel Production |

---

## 2. Database Backup & Non-Destructive Migration Procedure

> **CRITICAL:** Always take a full database backup BEFORE running migrations. Never run `DROP TABLE` or `TRUNCATE`.

### Step A — Backup Production Database
1. In **Supabase Dashboard → Database → Backups**, verify the latest automated backup or trigger a manual dump via `pg_dump` using your connection string:
   ```bash
   pg_dump "$SUPABASE_DB_URL" --format=custom --file=backup-before-melnest-campus.dump
   ```
2. Verify all 10 existing `courses` rows, 4 `agenda_items`, 1 `homepage_alert`, and 10 PDFs in `course-pdfs` bucket.

### Step B — Apply SQL Migrations in Exact Order (Supabase SQL Editor)
Execute each file completely in this exact order (all 3 are idempotent and non-destructive):
1. `prisma/campus-academics.sql` — Creates `campus_universities`, `campus_colleges`, `campus_departments`, `campus_programmes`, `campus_programme_levels`, `campus_semesters`, `campus_academic_courses`, `campus_profiles`, `campus_pairing_codes`, additive targeting columns on `courses`, and seeds all verified LASUSTECH colleges/departments/programmes.
2. `prisma/campus-notifications.sql` — Extends `agenda_items` additively (keeping historical `publish_at = created_at` so zero retroactive push spam fires), creates `campus_notices`, `campus_push_subscriptions`, `campus_notice_reads`, `campus_push_deliveries`, and push/inbox RPCs.
3. `prisma/campus-platform.sql` — Extends `courses` (`protected`, `visible`, `archived`) and `campus_profiles` (`last_active_at`, `pwa_installed`), creates `campus_settings`, `campus_bookmarks`, `campus_campaigns`, `campus_ad_progress`, `campus_ad_events`, `campus_requests`, `campus_messages`, `campus_attachments`, `campus_posts`, `campus_reactions`, `campus_reports`, `campus_blocks`, `campus_polls`, `campus_votes`, `campus_usage`, `campus_audit`, and all supporting RPCs & indexes.

### Step C — Post-Migration Sanity Verification
Run in Supabase SQL Editor:
```sql
select count(*) as courses from public.courses;          -- Expect 10
select count(*) as agendas from public.agenda_items;     -- Expect 4
select count(*) as colleges from public.campus_colleges; -- Expect 5
select count(*) as depts from public.campus_departments; -- Expect 45
select count(*) as progs from public.campus_programmes;  -- Expect 46
```

---

## 3. Application Deployment & Scheduled Push Queue

1. Push the approved `main` branch to GitHub (`git push origin main`) to trigger Vercel production build, or deploy via `vercel --prod`.
2. Confirm `GET /api/campus/status` returns `200` with `maintenance: false` and all 11 `features`.
3. Sign in at `/admin` → visit `/admin/overview` and `/admin/settings` → enter your official support contact and verify feature flags.
4. **Scheduled Notifications Cron (Zero-Cost Compatible):**
   - Immediate agenda/admin notifications dispatch inline upon save (`dispatchAfterSave`).
   - For scheduled future notifications and automatic retry processing, configure a free cron job (e.g. GitHub Actions cron or cron-job.org every 5–15 minutes) calling:
     ```
     GET https://<your-vercel-url>/api/admin/dispatch
     Authorization: Bearer <CRON_SECRET>
     ```

---

## 4. Rollback & Restoration Plan

- **Application Rollback (Instant, < 1 min):** In **Vercel Dashboard → Deployments**, select the previous healthy CourseNotes deployment and click **Promote to Production**. Because all database migrations are strictly additive, the previous CourseNotes build remains 100% compatible with existing `courses`, `agenda_items`, `download_tokens`, `verified_downloads`, `status_share_rewards`, and `homepage_alert` tables.
- **Emergency Pause Without Redeploy:** Sign in at `/admin/settings`, enable **Maintenance Mode** with an announcement, and save — takes effect immediately across all student browsers.
- **Database Restoration (Only If Needed):** Restore from `backup-before-melnest-campus.dump` via `pg_restore` or Supabase Dashboard Point-in-Time / Daily Backup.

---

## 5. Future Custom Domain Migration (`campus.melnest.com.ng`)

When ready to attach a custom domain later:
1. Add `campus.melnest.com.ng` in **Vercel → Project Settings → Domains** and configure DNS (`CNAME` → `cname.vercel-dns.com`).
2. Update `NEXT_PUBLIC_SITE_URL=https://campus.melnest.com.ng` and `VAPID_SUBJECT` in Vercel env vars and redeploy.
3. Configure a permanent `301` redirect from the old `.vercel.app` URL to `https://campus.melnest.com.ng`.
4. **Important Browser Impact to Communicate to Students:** Because Web Push subscriptions, `localStorage`, cookies, and installed PWAs are strictly origin-bound (`https://<host>`), students will need to:
   - Re-install the PWA from `https://campus.melnest.com.ng`.
   - Re-tap **Enable Notifications** on the new domain.
   - Optionally transfer their saved academic preferences using the 8-character Device Pairing code or JSON export from the old domain before switching.

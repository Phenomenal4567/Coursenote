# MELNEST Campus — LASUSTECH Pilot Launch Checklist

> **Recommended Pilot Scope:** Start with 50–150 LASUSTECH students across 2–3 departments (e.g., 100L/200L COET & COBAS) for 7–14 days before campus-wide promotion.

---

## 1. Administrator Pre-Launch Setup Checklist
- [ ] Take a full Supabase PostgreSQL backup (`pg_dump` or Supabase dashboard).
- [ ] Apply `prisma/campus-academics.sql` → `prisma/campus-notifications.sql` → `prisma/campus-platform.sql` in exact order.
- [ ] Verify existing 10 `courses` rows and 4 `agenda_items` remain intact.
- [ ] Generate VAPID keys (`npx web-push generate-vapid-keys`) and set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, and `CRON_SECRET` in Vercel.
- [ ] (Recommended) Replace plaintext `ADMIN_PASSWORD` with a bcrypt hash.
- [ ] Deploy to the existing Vercel HTTPS URL.
- [ ] Sign in at `/admin` → open `/admin/settings`:
  - [ ] Confirm Display Name (`MELNEST Campus`), Support Contact Info, and `Maintenance Mode = OFF`.
  - [ ] Verify Student Voice `Require Moderator Approval` (`moderate = true`) is ON for pilot safety.
  - [ ] Verify Advertisement global toggle (`ads`) and create/preview at least 1 test campaign or verify legacy fallback.
- [ ] Configure a free external cron job (every 5–15 min) hitting `GET /api/admin/dispatch` with `Authorization: Bearer <CRON_SECRET>`.
- [ ] Review `/privacy`, `/terms`, and `/guidelines` text with owner/legal advisor.

---

## 2. Student Onboarding & Installation Instructions

### Student Onboarding Checklist (First Visit)
1. Open the MELNEST Campus HTTPS URL.
2. Complete the 5-step account-free onboarding: **Welcome → College → Department/Programme → Academic Level → Complete**.
3. Verify the personalized dashboard shows the chosen department & level and relevant course materials.
4. Refresh the browser and reopen the app to verify preferences persist automatically.
5. Optional: open **More → Academic Preferences** to test changing level or generating an 8-character Device Pairing code.

### Android Installation (Chrome / Edge)
1. Open MELNEST Campus in Chrome or Edge.
2. Tap the **Install MELNEST Campus** banner (or Chrome menu `⋮` → **Install app** / **Add to Home screen**).
3. Launch MELNEST Campus from the Home Screen icon (standalone mode without browser address bar).

### iOS / iPadOS Installation (Safari — iOS 16.4+ Required for Web Push)
1. Open MELNEST Campus in **Safari** (not in-app Instagram/WhatsApp webviews).
2. Tap the **Share** button (`↑` inside square).
3. Scroll down and tap **Add to Home Screen** → **Add**.
4. Open MELNEST Campus **from the new Home Screen icon**, then visit **Notifications** (bell icon) and tap **Enable Notifications**.

---

## 3. Physical-Device Push Notification Testing Checklist (Mandatory Before Wide Promotion)
- [ ] **Android (Chrome PWA):** Subscribe → force-close app → publish an Urgent Agenda update from `/admin/dashboard` → confirm lock-screen notification arrives → tap notification → confirm it opens `/agenda?item=<id>` directly.
- [ ] **iPhone (iOS 16.4+ Home Screen PWA):** Verify Safari browser shows `Add to Home Screen` instructions → install to Home Screen → launch standalone → tap **Enable Notifications** → send a special notification from `/admin/notifications` → verify background arrival, deep link, and app icon badge count.
- [ ] **Targeting Change Test:** Change department/level in `/preferences` → send an announcement to the old department (must NOT push) and to the new department (MUST push).
- [ ] **Multi-Device Pairing Test:** Pair Device B via `/preferences` → verify both Device A and Device B receive targeted pushes without duplicates.
- [ ] **Admin Telemetry Honesty Check:** Confirm `/admin/notifications` records Attempts, Push Service Accepted (HTTP 201/202), Failed, Expired (404/410 auto-cleanup), and In-App Reads separately.

---

## 4. Feedback, Bug Reporting, Emergency Maintenance & Rollback
- **Student Feedback & Bug Reports:** Direct pilot students to **Help & Requests (`/help`)** (categories: *Technical problem*, *Incorrect resource*, *Broken link*, *Suggestion*). Monitor the unread counter badge in the Admin sidebar daily.
- **Copyright / Unauthorized File Reports:** Direct rights holders to `/terms` → **Report Unauthorized or Copyrighted Material** (`/help?subject=Copyright%20or%20Unauthorized%20Material%20Report`).
- **Emergency Maintenance Procedure:** Sign in at `/admin/settings` → check **Enable Maintenance Mode** → enter message & estimated WAT reopening time → **Save Platform Settings** (takes effect immediately across all student sessions while admins keep full access).
- **Emergency Rollback:** In Vercel Dashboard → Deployments → promote the previous healthy deployment to Production (instant, zero data loss due to strictly additive SQL).

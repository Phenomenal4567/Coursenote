# CourseNotes — Engineering PDF Hub

A free engineering course notes platform with an optional download reward for promoting EaseFlow on WhatsApp Status.

## Features

- 📚 PDF library with search & filters (level, semester, sort)
- 🔒 24-hour ad-free reward for sharing EaseFlow on WhatsApp Status
- 🌙 Dark/light theme with localStorage persistence
- 📱 Fully mobile-responsive (320px–1440px)
- 🔗 Share prompt (WhatsApp + copy link)
- 🛡️ Admin panel with upload, edit, delete, and stats
- ⚡ JWT-signed single-use download tokens (60s expiry)
- 📊 Download counts tracked server-side

---

## Stack

| Layer | Technology |
|-------|-----------|
| Frontend + Backend | Next.js 14 (Pages Router) |
| Database | Supabase PostgreSQL |
| File Storage | Supabase Storage (private bucket) |
| Auth | JWT (httpOnly cookies) |
| Deployment | Vercel |

---

## Setup

### 1. Clone & Install

```bash
git clone <repo>
cd coursenotes
npm install
```

### 2. Create Supabase Project

1. Go to [supabase.com](https://supabase.com) and create a new project
2. Go to **SQL Editor** and run `prisma/schema.sql`
3. Run `prisma/functions.sql` and `prisma/share_reward.sql`. On existing installations, apply the updated `prisma/share_reward.sql` before deploying, even if an earlier version was applied. Reapplying it preserves claims made through the updated flow.
   Run `prisma/homepage_alert.sql` to enable the admin-managed homepage alert.
4. Go to **Storage** → Create bucket named `course-pdfs` → Set to **Private**

### 3. Environment Variables

Copy `.env.local.example` to `.env.local` and fill in:

```bash
cp .env.local.example .env.local
```

| Variable | Where to find |
|----------|---------------|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Settings → API → Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → Settings → API → anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Settings → API → service_role key |
| `JWT_SECRET` | Any random 32+ char string |
| `ADMIN_PASSWORD` | Your chosen admin password |
| `NEXT_PUBLIC_SITE_URL` | Your domain (or `http://localhost:3000`) |

### 4. Run Locally

```bash
npm run dev
```

Visit:
- **Student site**: http://localhost:3000
- **Admin login**: http://localhost:3000/admin
- **Admin dashboard**: http://localhost:3000/admin/dashboard

### 5. Deploy to Vercel

```bash
npm install -g vercel
vercel
```

Add all env variables in the Vercel dashboard.

---

## Admin Usage

Under **Homepage alert**, edit the message, select or clear **Show alert on the homepage**, then choose **Save alert**. Turning it off keeps the message for later.

1. Go to `/admin` and enter your password
2. **Upload**: Fill in course details + select PDF → click Upload
3. **Edit**: Click Edit on any row, update details, optionally replace PDF
4. **Delete**: Click Delete (removes from storage + database)
5. Stats at the top show total PDFs, downloads, and new this week

---

## Ad Gate Flow

Students download or share the flyer and copy the write-up. After the CourseNotes tab becomes hidden and visible again, they can select **I have posted it**. Copying and returning are browser-reported actions. WhatsApp does not confirm publication. Explicit confirmation grants 24 hours from the first claim. Repeat claims keep the original expiry. After expiry, the steps must be completed again.

Temporary rewards are stored in Supabase and identified by an HTTP-only browser cookie. Clearing the cookie or changing browsers loses access to that reward. Legacy lifetime unlocks and earlier share rewards no longer grant downloads. Download history is retained for statistics. CourseNotes has no student accounts or paid plans.

---

## Security

- All PDFs in private Supabase Storage (no public URLs)
- Downloads only via `/api/download/serve?token=<jwt>`
- JWT tokens: HS256 signed, 60s expiry, single-use (DB blacklist)
- Server-side eligibility and atomic reward expiry checks
- Rate limiting: 10 download token requests/IP/hour, 5 login attempts/IP/15min
- Admin session: httpOnly cookie, 2h expiry

---

## File Structure

```
src/
├── components/
│   ├── Navbar.tsx          # Top nav + theme toggle
│   ├── PDFCard.tsx         # Course card + skeleton
│   ├── AdGateModal.tsx     # EaseFlow flyer and Status reward
│   └── ShareToast.tsx      # WhatsApp share prompt
├── pages/
│   ├── index.tsx           # Student-facing library
│   ├── admin/
│   │   ├── index.tsx       # Login page
│   │   └── dashboard.tsx   # Admin panel
│   └── api/
│       ├── admin/
│       │   ├── login.ts
│       │   ├── logout.ts
│       │   ├── upload.ts
│       │   └── delete.ts
│       ├── ad/
│       │   └── claim.ts    # Explicit Status confirmation
│       └── download/
│           ├── request.ts  # Issue download JWT
│           └── serve.ts    # Validate + stream file
├── lib/
│   ├── supabase.ts         # Supabase clients + types
│   ├── auth.ts             # JWT + password utils
│   └── rateLimit.ts        # In-memory rate limiter
└── styles/
    └── globals.css         # Full theme system
```

---

## Customization

- **Theme colors**: Edit CSS variables in `globals.css`
- **Share message**: Edit in `ShareToast.tsx`

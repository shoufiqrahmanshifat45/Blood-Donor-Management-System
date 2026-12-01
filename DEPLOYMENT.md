# Deployment Guide — RedPulse (Blood Donor Management System)

This guide documents the recommended hosting architecture, current provider free-tier limits, build/startup commands, environment variables, Prisma connection pooling, backup/restore procedures, and known production caveats.

---

## 1. Recommended Stack & Provider Compatibility

| Layer | Provider | Why This Choice | Config File |
|---|---|---|---|
| **Frontend (React + Vite)** | **Vercel** | Native Vite static hosting, global CDN, automatic SPA routing via rewrites | [`vercel.json`](file:///c:/Users/srshi/OneDrive/Study/Blood%20Donor%20Management%20System/vercel.json) |
| **Backend (Node.js + Express)** | **Render** | Long-running Express server support, health-check probing, easy `rootDir: server` isolation | [`render.yaml`](file:///c:/Users/srshi/OneDrive/Study/Blood%20Donor%20Management%20System/render.yaml) |
| **Database (PostgreSQL 16)** | **Neon** | Persistent free tier (does not expire after 30 days like Render's free Postgres), built-in PgBouncer pooling | [`server/prisma/schema.prisma`](file:///c:/Users/srshi/OneDrive/Study/Blood%20Donor%20Management%20System/server/prisma/schema.prisma) |
| **ORM & Migrations** | **Prisma** | Supports `DATABASE_URL` (pooled) + `DIRECT_URL` (direct) separation required by Neon | [`server/package.json`](file:///c:/Users/srshi/OneDrive/Study/Blood%20Donor%20Management%20System/server/package.json) |

---

## 2. Current Free-Tier Restrictions & Requirements

Inspect these limits before deploying to production:

### Vercel (Hobby Plan)
- **Non-Commercial Use Only:** Vercel's Hobby tier is strictly restricted to personal, educational, and non-commercial projects. Commercial/hospital production deployments require Vercel Pro.
- **Bandwidth & Limits:** 100 GB/month Fast Data Transfer, 10 GB/month Fast Origin Transfer, 100 builds/hour (45 min max per build). Exceeding limits pauses the project until the next billing cycle.
- **SPA Routing Requirement:** `BrowserRouter` requires [`vercel.json`](file:///c:/Users/srshi/OneDrive/Study/Blood%20Donor%20Management%20System/vercel.json) rewrite `"/(.*) -> /index.html"` so deep links (`/login`, `/management`, `/member/dashboard`) do not 404 on refresh.

### Render (Free Web Service)
- **Compute & Memory:** **512 MB RAM**, shared fractional CPU, **750 free instance hours/month** across the workspace.
- **Spin-Down / Cold Starts:** Automatically sleeps after **15 minutes of inactivity**; waking up takes **30–60 seconds** on the first request.
- **Ephemeral Filesystem:** No persistent disk on Free tier—uploaded/local files are lost on restart.
- **Blocked Outbound SMTP Ports:** Render Free web services block outbound traffic on SMTP ports **25, 465, and 587**. Email delivery must use an HTTP API provider (e.g., Resend, SendGrid, Brevo).
- **Why Not Render Free Postgres?** Render's free PostgreSQL databases **expire 30 days after creation** (with permanent deletion after a 14-day grace period), whereas Neon's free tier does not expire on a 30-day timer.

### Neon (Free Tier)
- **Storage & Compute:** **1 GB storage per project** (20 GB account-wide), **100 CU-hours/month**, **5 GB egress/month**, up to **10 branches per project**.
- **Scale-to-Zero:** Computes suspend automatically after **5 minutes of inactivity** (cannot be disabled on Free tier), adding ~300–800 ms cold-start latency on the first query.
- **Health Check Consideration:** Avoid hitting `GET /api/health` on a fast external cron if you want Neon compute hours conserved; use `GET /api/health/live` for lightweight process uptime checks that do not query PostgreSQL.

---

## 3. Production Build & Startup Commands

### Frontend (Vercel)
- **Root Directory:** `.` (repository root)
- **Install Command:** `npm install`
- **Build Command:** `npm run build` (`tsc && vite build`)
- **Output Directory:** `dist`

### Backend (Render)
Set **Root Directory** to `server` so Render does not install frontend dependencies (`puppeteer-core`, `vite`, `recharts`) inside the 512 MB RAM container:
- **Root Directory:** `server`
- **Build Command:**
  ```bash
  npm install --include=dev && npm run prisma:generate && npm run build
  ```
  *(Note: `--include=dev` is required because `typescript` and `prisma` CLI are in `devDependencies`, and Render sets `NODE_ENV=production`.)*
- **Start Command:**
  ```bash
  npm run prisma:migrate:deploy && npm start
  ```
- **Health Check Path:** `/api/health`

---

## 4. Environment Variables

### Frontend (Vercel Project Settings)
| Variable | Required | Example Value | Notes |
|---|---|---|---|
| `VITE_API_BASE_URL` | Yes | `https://blood-donor-api.onrender.com/api` | Must point to the deployed Render backend URL ending in `/api` |
| `VITE_APP_TITLE` | No | `RedPulse - Blood Donor Management System` | Optional display title |

> **Security Rule:** Never prefix secrets (`DATABASE_URL`, `JWT_SECRET`, `BOOTSTRAP_ADMIN_PASSWORD`) with `VITE_`. Vite embeds all `VITE_*` variables into the public browser bundle.

### Backend (Render Environment Variables)
| Variable | Required | Example Value | Notes |
|---|---|---|---|
| `NODE_ENV` | Yes | `production` | Enables strict `JWT_SECRET` check, `Secure` cookies, and hides stack traces |
| `PORT` | Auto | `10000` | Render injects `PORT` automatically |
| `DATABASE_URL` | Yes | `postgresql://USER:PASS@ep-xxx-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require&pgbouncer=true` | **Pooled** Neon URL for runtime Prisma Client |
| `DIRECT_URL` | Yes | `postgresql://USER:PASS@ep-xxx.us-east-2.aws.neon.tech/neondb?sslmode=require` | **Direct** Neon URL (no `-pooler`, no `pgbouncer=true`) for `prisma migrate deploy` |
| `JWT_SECRET` | Yes | *(64-char random hex)* | Must be >= 32 chars in production; server refuses to boot with dev fallback |
| `JWT_EXPIRES_IN` | No | `7d` | JWT & cookie lifetime |
| `CORS_ORIGINS` | Yes | `https://your-app.vercel.app` | Comma-separated exact frontend origins (no trailing slash) |
| `COOKIE_SAME_SITE` | Yes | `none` | Use `none` for cross-origin Vercel + Render HTTPS; use `lax` if on same domain |
| `BOOTSTRAP_ADMIN_EMAIL` | Optional | `admin@yourdomain.org` | One-time initial `SUPER_ADMIN` email (only created if missing; never overwrites password) |
| `BOOTSTRAP_ADMIN_PASSWORD` | Optional | *(>= 12 char password)* | One-time initial `SUPER_ADMIN` password; remove after first boot if desired |

---

## 5. Prisma + Neon Connection Pooling

[`server/prisma/schema.prisma`](file:///c:/Users/srshi/OneDrive/Study/Blood%20Donor%20Management%20System/server/prisma/schema.prisma#L8-L12) is configured with dual URLs:
```prisma
datasource db {
  provider  = "postgresql"
  url       = env("DATABASE_URL")
  directUrl = env("DIRECT_URL")
}
```
- **Runtime queries** use `DATABASE_URL` with Neon's PgBouncer `-pooler` hostname and `?sslmode=require&pgbouncer=true`.
- **Schema migrations** (`npx prisma migrate deploy`) use `DIRECT_URL` (the direct non-pooled Neon hostname) because Prisma migrations require advisory locks and session-level statements unsupported by PgBouncer transaction pooling.
- [`server/src/db/prisma.ts`](file:///c:/Users/srshi/OneDrive/Study/Blood%20Donor%20Management%20System/server/src/db/prisma.ts) exports a single global `PrismaClient` instance to avoid exhausting connections.

---

## 6. Health-Check Endpoints

- `GET /api/health` — Database-backed readiness check (`200 OK` when PostgreSQL is reachable via cached `SELECT 1`; `503 Service Unavailable` when disconnected). Configured as Render's `healthCheckPath`.
- `GET /api/health/live` — Lightweight process liveness check (`200 OK`, does not query PostgreSQL so external uptime pings won't wake Neon's free compute).

---

## 7. Database Migration, Backup & Restore

- **Apply Migrations in Production:**
  ```bash
  npm --prefix server run prisma:migrate:deploy
  ```
- **Seed Development Data Only:** `npm --prefix server run prisma:seed` (skips destructive cleanup when `NODE_ENV=production` and donors already exist).
- **Backup & Restore:** GitHub backs up **source code only**, not PostgreSQL data. Always back up data using `pg_dump` (via `DIRECT_URL`) or Neon branches/snapshots before migrations. See [`DATABASE.md`](file:///c:/Users/srshi/OneDrive/Study/Blood%20Donor%20Management%20System/DATABASE.md#L143-L184) for exact `pg_dump`, `psql`, and `pg_restore` commands.

---

## 8. Outstanding Configuration & Security Issues (Must Address Before Live Traffic)

1. **2FA & Password Reset Email Delivery Not Implemented:** [`NotificationService.sendVerificationCode`](file:///c:/Users/srshi/OneDrive/Study/Blood%20Donor%20Management%20System/server/src/services/notification.service.ts#L43-L72) logs a placeholder and does not send emails—and Render Free blocks SMTP ports `25/465/587`. Integrate an HTTP email provider (Resend, SendGrid, or Brevo API) before relying on `/organization/verify` or `/forgot-password` in production.
2. **General `/login` Bypasses Organization 2FA:** [`AuthPage.tsx`](file:///c:/Users/srshi/OneDrive/Study/Blood%20Donor%20Management%20System/src/pages/auth/AuthPage.tsx#L66-L73) allows staff/admin users who know their password to log in via `POST /api/auth/login` without completing the 2FA challenge at `/organization/sign-in`.
3. **Unauthenticated Mutation Routes:**
   - `PATCH /api/appointments/:id/status` and `DELETE /api/appointments/:id` in [`appointments.routes.ts`](file:///c:/Users/srshi/OneDrive/Study/Blood%20Donor%20Management%20System/server/src/routes/appointments.routes.ts#L23-L29) currently lack `authenticate` / `authorize` middleware.
   - `PATCH /api/blood-requests/:id/status` in [`bloodRequests.routes.ts`](file:///c:/Users/srshi/OneDrive/Study/Blood%20Donor%20Management%20System/server/src/routes/bloodRequests.routes.ts#L36-L41) uses `optionalAuthenticate` and allows unauthenticated callers to mutate request status when `req.user` is absent.
   - [`notifications.routes.ts`](file:///c:/Users/srshi/OneDrive/Study/Blood%20Donor%20Management%20System/server/src/routes/notifications.routes.ts) uses `optionalAuthenticate`, returning all notifications if unauthenticated.
4. **Cross-Origin Cookie vs Third-Party Cookie Blocking:** Even with `SameSite=None; Secure`, some browsers (Safari ITP, Chrome Incognito) block third-party cookies between `*.vercel.app` and `*.onrender.com`. The frontend currently stores a fallback JWT in `localStorage` (`bdms_token`) and sends `Authorization: Bearer`, which keeps API calls working, though `localStorage` tokens are accessible to XSS. For strict cookie-only auth, serve frontend and backend under subdomains of the same custom domain (e.g., `app.yourdomain.com` + `api.yourdomain.com`) with `COOKIE_SAME_SITE=lax`.
5. **Local `.env` Credential Hygiene:** Keep local `.env` / `server/.env` files untracked and separate from production credentials, and rotate any development database passwords if they were ever shared.

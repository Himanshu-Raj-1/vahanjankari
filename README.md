# VahanJankari — Vehicle RC & Driving Licence Verification Platform

VahanJankari is a full-stack TypeScript web application for **Vehicle RC Verification**, **Driving Licence (DL) Verification**, **Partner/Cyber Café Onboarding**, and **Admin Operations**, backed by **Supabase PostgreSQL (Drizzle ORM)**, **Supabase Auth**, **Supabase Storage**, **Way2API**, and **Cashfree Payments (Production Only)**.

> **Scope note:** FASTag, eChallan, KwikAPI/BBPS, Firebase, Neon PostgreSQL, Razorpay, and manual UPI QR fallback workflows have been completely removed.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend (Preserved UI/UX) | React 19, Vite 8, TypeScript, Tailwind CSS v4, React Router |
| Backend API | Node.js 22+, Express 4, TypeScript, Zod, Helmet, CORS, Express Rate Limit |
| Database & ORM | Supabase PostgreSQL + Drizzle ORM (`postgres` driver) |
| Authentication | Supabase Auth (Email/Password + Google OAuth, JWT verified server-side) |
| File Storage | Supabase Storage private buckets (`rc-reports`, `dl-reports`, `partner-documents`) |
| RC & DL Upstream | Way2API (`POST /api/v1/rc/text-pdf` & `POST /api/v1/driving-license/text-pdf`) |
| Payments | Cashfree Payment Gateway Production (`https://api.cashfree.com/pg`, `x-api-version: 2025-01-01`) |
| API Docs | OpenAPI 3.1 (`/api/openapi.json` & `/api/docs`) |
| Testing | Vitest + Supertest |

---

## Project Structure

```text
├── src/                      # Preserved React + Vite frontend
├── shared/                   # Shared SEO metadata & utilities
├── backend/
│   ├── drizzle.config.ts     # Drizzle Kit configuration
│   ├── src/
│   │   ├── app.ts            # Express app factory (helmet, cors, rawBody, routes, error handler)
│   │   ├── config/env.ts     # Validated environment loader
│   │   ├── database/         # Drizzle schema (24 tables) & PostgreSQL client
│   │   ├── docs/openapi.ts   # OpenAPI 3.1 spec + Swagger UI route
│   │   ├── integrations/     # Way2API, Cashfree Production, Supabase Storage
│   │   ├── jobs/             # Periodic pending-lock cleanup & maintenance
│   │   ├── middleware/       # Auth JWT/RBAC, security headers, rate limiters
│   │   ├── repositories/     # PostgreSQL data access layer
│   │   ├── routes/           # Verification, Payment, Portal, Partner & Admin REST routes
│   │   ├── services/         # Cashfree orchestration, PDF generation
│   │   ├── utils/            # Structured logger & typed HTTP errors
│   │   └── validators/       # Zod request validation schemas
│   └── tests/                # Vitest + Supertest automated test suite
├── supabase/
│   ├── migrations/
│   │   ├── 0001_initial_schema.sql
│   │   ├── 0002_rls_policies.sql
│   │   └── 0003_storage_buckets_and_policies.sql
│   └── scripts/
│       └── migrate-from-legacy.ts
├── docs/                     # Architecture, API, DB, Migration, Deployment, Backup docs
├── server.ts                 # Node.js entry point (serves API + Vite dev / built dist/)
├── Dockerfile                # Multi-stage production container
├── docker-compose.yml        # Container orchestration (+ optional local Postgres)
└── .env.example              # Environment variable template (no secrets)
```

---

## Quick Start (Local Development)

### 1. Prerequisites
- Node.js `>= 22.0.0`
- A Supabase project (PostgreSQL + Auth + Storage)
- Way2API API key
- Cashfree Production Payment Gateway credentials

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
```bash
cp .env.example .env
```
Populate `.env` with your Supabase, Way2API, and Cashfree Production values. Never commit `.env` to Git.

### 4. Apply Supabase SQL Migrations
Run the three migration files in order via Supabase SQL Editor or `psql`:
1. `supabase/migrations/0001_initial_schema.sql`
2. `supabase/migrations/0002_rls_policies.sql`
3. `supabase/migrations/0003_storage_buckets_and_policies.sql`

Or via CLI:
```bash
psql "$DATABASE_URL" -f supabase/migrations/0001_initial_schema.sql
psql "$DATABASE_URL" -f supabase/migrations/0002_rls_policies.sql
psql "$DATABASE_URL" -f supabase/migrations/0003_storage_buckets_and_policies.sql
```

### 5. Start Development Server
```bash
npm run dev
```
- Frontend & API run together on `http://localhost:3000`
- Health check: `GET http://localhost:3000/api/health`
- Interactive API docs: `GET http://localhost:3000/api/docs`

---

## Production Build & Run (Single-Service Same-Origin Architecture)

Express serves both the compiled React frontend (`dist/`) and all `/api/*` endpoints from the **same domain**. No `VITE_API_BASE_URL` is required.

```bash
npm run build   # Builds Vite frontend (dist/) + esbuild backend bundle (dist-server/server.mjs)
npm start       # Runs NODE_ENV=production node dist-server/server.mjs
```

### Render Web Service (Single Service)
Deploy directly using the included [`render.yaml`](render.yaml) or manually with:
- **Build Command:** `npm ci && npm run build`
- **Start Command:** `npm start`
- **Health Check Path:** `/api/health`

See [`docs/deployment.md`](docs/deployment.md) for the exact Render environment variables and webhook setup.

### Docker Deployment
```bash
docker compose up -d --build
```

---

## Automated Tests & Type Checking

```bash
npm test        # Runs Vitest + Supertest backend integration & security suite
npm run lint    # Runs TypeScript type-checking (tsc --noEmit)
```

---

## Documentation Index

- [`docs/architecture.md`](docs/architecture.md) — System architecture, security boundaries, and request flows
- [`docs/api-compatibility.md`](docs/api-compatibility.md) — Complete REST endpoint mapping & OpenAPI reference
- [`docs/database.md`](docs/database.md) — Supabase PostgreSQL schema, Drizzle ORM, RLS, and private Storage buckets
- [`docs/migration-guide.md`](docs/migration-guide.md) — Migrating users & data from legacy Firebase/Neon to Supabase
- [`docs/deployment.md`](docs/deployment.md) — Deploying on Docker, Railway, Render, Fly.io, AWS, GCP, or Linux VPS
- [`docs/backup-recovery.md`](docs/backup-recovery.md) — Backup strategy, PITR, and disaster recovery runbook

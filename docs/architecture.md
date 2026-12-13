# VahanJankari Architecture

## High-Level Design

VahanJankari runs as a clean, platform-independent TypeScript monolith with strict separation between the preserved React SPA frontend and the modular Express backend:

```text
Browser (React + Vite SPA)
  │  Supabase Auth Session (JWT) + Cashfree JS Checkout SDK
  ▼
Express Backend (Node.js 22, server.ts → backend/src/app.ts)
  ├── Middleware Layer: Helmet, CORS, Raw-Body Capture, Rate Limiting, Supabase JWT Auth, RBAC
  ├── Verification Service → Way2API (RC & DL Live Verification + 30-min Pending Lock + Server-Side Masking)
  ├── Payment Service → Cashfree Production PG (Orders, Verification, Raw-Body HMAC-SHA256 Webhooks)
  ├── Portal & Partner Service → Drizzle ORM Repositories → Supabase PostgreSQL (24 tables + RLS)
  ├── PDF & Storage Service → pdf-lib + Supabase Storage Private Buckets (Signed URLs)
  └── OpenAPI / Swagger UI (/api/docs, /api/openapi.json)
```

## Core Security Boundaries

1. **Zero Client Secrets & Same-Origin API Routing:** All frontend API calls use relative same-origin paths (`/api/*`) served directly by the same Express process that serves the built Vite `dist/` bundle — no `VITE_API_BASE_URL` or separate frontend URL is required. All private secrets (`SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `WAY2API_API_KEY`, `CASHFREE_CLIENT_ID`, `CASHFREE_CLIENT_SECRET`) remain strictly server-side.
2. **Server-Side Preview Masking:** Before payment is verified (`order_status === 'PAID'` and `payment_status === 'SUCCESS'` with exact server-computed amount), RC & DL responses strip full owner name, father/guardian name, full address, engine/chassis numbers, and PDF URLs on the server.
3. **Authoritative Pricing:** Order amounts are computed strictly on the server from `portal_settings` and verified partner status (`is_partner` + `active`). Client-supplied amounts are rejected/ignored.
4. **Cashfree Production Only:** Base URL is locked to `https://api.cashfree.com/pg` with `x-api-version: 2025-01-01`. Webhook authenticity is verified using `crypto.timingSafeEqual` over `HMAC-SHA256(timestamp + rawBody, CASHFREE_CLIENT_SECRET)` with replay-window enforcement.
5. **Private Document Storage:** KYC documents and generated PDFs live in private Supabase Storage buckets and are delivered only via time-limited signed URLs after ownership or admin RBAC verification.
6. **Complete Feature Scope Removal:** All FASTag, eChallan, KwikAPI/BBPS, Razorpay, manual UPI UTR, Firebase, and Neon modules have been permanently removed.

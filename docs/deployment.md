# Production Deployment Guide (Single Render Web Service + Docker / VPS)

VahanJankari runs as **one unified Node.js Web Service** serving both the compiled React/Vite frontend (`dist/`) and the Express REST API (`/api/*`) from the **same domain**.

- **No `VITE_API_BASE_URL` is needed or used.** All frontend requests use same-origin relative paths (`/api/...`).
- **Supabase** remains the external PostgreSQL database, Auth, and private Storage provider.
- **Cashfree Production** and **Way2API** secrets live strictly on the server.

---

## Deploying as One Render Web Service (Recommended)

### 1. Create a Web Service on Render
Connect your Git repository in the Render Dashboard (or use the included `render.yaml` Blueprint):

- **Environment / Runtime:** `Node` (Node 22+, defined in `package.json` `engines`)
- **Build Command:** `npm ci && npm run build`
- **Start Command:** `npm start`
- **Health Check Path:** `/api/health`

### 2. Required Server-Side Environment Variables (Render → Environment)

Set these variables in your single Render Web Service (never commit real secrets to Git):

| Variable | Required | Value / Notes |
|---|---|---|
| `NODE_ENV` | Yes | `production` |
| `SUPABASE_URL` | Yes | Your Supabase project URL (`https://<ref>.supabase.co`) |
| `SUPABASE_ANON_KEY` | Yes | Your Supabase public anon key (automatically read at build time for Supabase Auth; no duplicate `VITE_*` var required) |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Server-only Supabase service role secret |
| `DATABASE_URL` | Yes | Supabase PostgreSQL connection string (`?sslmode=require`) |
| `CASHFREE_ENVIRONMENT` | Yes | `PRODUCTION` |
| `CASHFREE_CLIENT_ID` | Yes | Server-only Cashfree Production App ID |
| `CASHFREE_CLIENT_SECRET` | Yes | Server-only Cashfree Production Secret |
| `CASHFREE_API_VERSION` | Yes | `2025-01-01` |
| `WAY2API_API_KEY` | Yes | Server-only Way2API Bearer token |
| `ADMIN_EMAILS` | Yes | Comma-separated verified admin emails |
| `APP_URL` | Optional | Auto-detected from Render's built-in `RENDER_EXTERNAL_URL` if left unset (set explicitly when attaching a custom domain like `https://vahanjankari.in`) |

> **Note:** Render injects `PORT` and `RENDER_EXTERNAL_URL` automatically. Do **not** set `VITE_API_BASE_URL`.

### 3. Configure External Providers for Your Render Domain
1. **Supabase Auth Redirect URLs:** Add `https://<your-render-domain>/**` in Supabase Dashboard → Authentication → URL Configuration.
2. **Cashfree Production Webhook:** Set the webhook endpoint in Cashfree Merchant Dashboard → Developers → Webhooks to:
   `https://<your-render-domain>/api/webhooks/cashfree` (API version `2025-01-01`, events: `PAYMENT_SUCCESS_WEBHOOK`, `PAYMENT_FAILED_WEBHOOK`, `PAYMENT_USER_DROPPED_WEBHOOK`).
3. **Cashfree Approved Domains:** Ensure your Render domain (or attached custom domain) is whitelisted/approved in Cashfree Dashboard.

### 4. Verify After Deployment
1. Open `https://<your-render-domain>/` — the React frontend loads directly from Express (`dist/`).
2. Refresh any SPA route (e.g. `/vehicle-check`, `/driving-licence`, `/partner`) — Express SPA fallback returns `index.html` cleanly.
3. Open `https://<your-render-domain>/api/health` — returns HTTP `200` JSON with `database.connected: true`, `supabase.configured: true`, `cashfree.ready: true`, `way2api.configured: true`.

---

## Alternative Deployment Options

### Option A: Docker / Docker Compose (VPS, AWS ECS, DigitalOcean, Coolify)
```bash
cp .env.example .env
# Edit .env with production credentials
docker compose up -d --build
```
Verify container health:
```bash
curl -fsS http://127.0.0.1:3000/api/health
```

### Option B: Linux VPS (PM2 + Nginx + Let's Encrypt)
```bash
npm ci
npm run build
pm2 start dist-server/server.mjs --name vahanjankari --env production
pm2 save
```
Proxy all traffic (`/` and `/api/`) from Nginx (TLS 1.3 via Certbot) to `http://127.0.0.1:3000`, forwarding `X-Forwarded-For`, `X-Forwarded-Proto`, `X-Forwarded-Host`, and `Host` headers (`trust proxy` is enabled in Express).

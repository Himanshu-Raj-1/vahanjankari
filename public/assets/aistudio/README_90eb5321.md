# VAHANJANKARI

Vehicle RC and Driving Licence details platform: public website, partner programme (₹255 one-time fee, manual approval), partner / user / admin dashboards, Cashfree payments and Way2API lookups.

## How it is built

- React 19 + TypeScript, TanStack Start (SSR), Tailwind CSS v4, shadcn/ui.
- Supabase: Postgres with row-level security, Auth (email + password), two private storage buckets (`rc-reports`, `dl-reports`).
- All provider work runs on the server: server functions in `src/lib/*.functions.ts`, helpers in `src/lib/*.server.ts`, and the Cashfree webhook at `POST /api/public/cashfree-webhook`. No Supabase Edge Functions are used, and no host-specific APIs.
- Prices, roles, payment status and report ownership are always decided on the server. Reports are masked on the server until a payment is verified with Cashfree; PDFs are served only through short-lived signed links.

## Local development

```bash
bun install
cp .env.example .env   # fill in the values
bun run dev            # http://localhost:8080
bun run test
```

## Environment variables

See `.env.example`. `VITE_*` values are public and baked in at build time; everything else is server-only and must be set as a secret in the hosting provider.

| Variable | Purpose |
| --- | --- |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PROJECT_ID` | Browser connection to the backend |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Server connection to the backend |
| `WAY2API_API_KEY`, `WAY2API_BASE_URL` | Way2API (default base `https://app.way2api.com/api/v1`) |
| `CASHFREE_ENV` (`sandbox` / `production`), `CASHFREE_CLIENT_ID`, `CASHFREE_CLIENT_SECRET` | Cashfree |
| `PUBLIC_APP_URL` | Public site address for payment return and webhook URLs |

On Lovable the backend variables are provided automatically; only the Way2API and Cashfree values are added as project secrets.

## Database setup (own Supabase project)

Needed only when hosting outside Lovable. The service role key of a Lovable Cloud backend is not available, so self-hosting uses your own Supabase project.

1. Create a Supabase project.
2. Run the SQL files in `drizzle/migrations/` in order (SQL editor or `psql`).
3. Create two **private** storage buckets: `rc-reports` and `dl-reports`. No storage policies are needed; only the server reads and writes them.
4. Auth → enable Email sign-in, set the Site URL to your domain and add `https://your-domain/reset-password` to the redirect URLs.
5. Admin account: migration `0001` grants the admin role to the owner email once that email is confirmed. Change the address in that file before running it if needed.

## Cashfree

1. Create API keys in the Cashfree dashboard (Developers → API Keys) and set `CASHFREE_CLIENT_ID`, `CASHFREE_CLIENT_SECRET`, `CASHFREE_ENV`.
2. Add a webhook (Developers → Webhooks) pointing to `https://your-domain/api/public/cashfree-webhook` for payment and refund events. The signature is verified with the client secret.
3. A report or partner application is unlocked only after the server re-reads the order from Cashfree; the browser redirect alone unlocks nothing.

## Way2API

Set `WAY2API_API_KEY`. Endpoints used: `POST /rc/text-pdf` and `POST /driving-license/text-pdf`. Each request is logged with the provider order id, `charged` flag and `message_code`; an unanswered request blocks the same input for 30 minutes instead of being retried.

## Deployment

The build output is chosen with the standard Nitro preset variable; application code does not change between hosts.

| Host | Build command | Notes |
| --- | --- | --- |
| Lovable | Publish button | Cloudflare Workers runtime |
| Node / VPS / Render / Railway | `NITRO_PRESET=node-server bun run build` then `node .output/server/index.mjs` | Set `PORT` |
| Docker | `docker compose up --build -d` | Uses `Dockerfile`, serves on port 3000 |
| Vercel | `NITRO_PRESET=vercel bun run build` | Framework preset "Other" |
| Netlify | `NITRO_PRESET=netlify bun run build` | Settings come from `netlify.toml` (publish folder `dist`); leave the build fields in the Netlify dashboard empty |
| Cloudflare | `NITRO_PRESET=cloudflare-module bun run build` then `npx wrangler deploy` | Default preset |

Server code must stay compatible with the Workers runtime (Web APIs only, no Node-only packages) so every target keeps working.

Status: the Lovable (Cloudflare), `node-server`, `vercel` and `netlify` builds complete from a clean install, and the `node-server` output was run and served every page. Vercel and Netlify have not been test-deployed from this repository.

After every deploy open `https://your-domain/api/public/health`. It answers `{"ok":true}` when the host is ready; otherwise it names each missing setting and says, without showing any value, whether the service role key is wrong, the tables are not created or a storage bucket is missing.

If the host sets `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` but not their `VITE_` copies, the build uses the server values for the browser too, so both always point at the same backend.

### Custom domain and HTTPS

Point the domain at the host, let the host issue the certificate (or put Caddy / nginx with Let's Encrypt in front of the Docker container), then update `PUBLIC_APP_URL`, the Supabase Auth Site URL and the Cashfree webhook URL.

### GitHub

Connect the project to GitHub from Lovable (or push this repository). Never commit secret values; `.env` holds public values only.

### Backup and migration

- Database: `pg_dump` of the Supabase database (or the provider's backups).
- Files: download the `rc-reports` and `dl-reports` buckets; database backups do not include them.
- Moving hosts: deploy the same code with the same environment variables, then update the three URLs listed under "Custom domain".

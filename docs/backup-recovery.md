# Backup, Recovery & Incident Runbook

## 1. Automated Supabase Backups

- **Daily Backups:** Enabled automatically in Supabase (7-day retention on Pro; upgrade to Point-in-Time Recovery / PITR for RPO < 2 minutes in high-volume production).
- **Storage Buckets:** Schedule periodic object replication for `rc-reports`, `dl-reports`, and `partner-documents` to secondary S3-compatible cold storage if regulatory retention exceeds 1 year.

## 2. Manual Logical Backup (PostgreSQL)

Run encrypted logical backups before major schema changes:

```bash
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-privileges \
  --file="vahanjankari_$(date -u +%Y%m%dT%H%M%SZ).dump"
```

## 3. Restore Verification Drill

Restore into a staging database regularly to verify backup integrity:

```bash
pg_restore --clean --if-exists --no-owner --no-privileges \
  --dbname="$STAGING_DATABASE_URL" vahanjankari_YYYYMMDDTHHMMSSZ.dump
```

## 4. Payment Reconciliation Recovery

If webhook delivery is interrupted during downtime:
1. Cashfree orders remain authoritative at `https://api.cashfree.com/pg/orders/{order_id}`.
2. Users returning to `/payment/{orderId}` automatically trigger `POST /api/payments/cashfree/verify`, which queries Cashfree directly and unlocks the report idempotently.
3. Admins can manually reconcile any stuck order in `/admin` → Cashfree PG → **Reconcile** (`POST /api/admin/payments/cashfree/reconcile/:orderId`).

## 5. Secret Rotation Procedure

1. Rotate `CASHFREE_CLIENT_SECRET`, `WAY2API_API_KEY`, or `SUPABASE_SERVICE_ROLE_KEY` in the respective vendor dashboard.
2. Update the secret in your hosting provider's environment vault.
3. Trigger a zero-downtime rolling restart.
4. Confirm `GET /api/health` returns `status: "ok"` and run the admin read-only Cashfree Production diagnostic.

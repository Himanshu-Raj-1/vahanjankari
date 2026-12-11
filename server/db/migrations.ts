import fs from 'fs';
import path from 'path';
import { getPostgresPool, isPostgresConfigured } from './postgres.ts';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'server', 'db', 'migrations');

const EMBEDDED_FALLBACK_MIGRATIONS: Array<{ version: string; sql: string }> = [
  {
    version: '001_cashfree_payment_tables.sql',
    sql: `
CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cashfree_payment_orders (
  id BIGSERIAL PRIMARY KEY,
  vahan_order_id TEXT NOT NULL,
  cashfree_order_id TEXT NOT NULL UNIQUE,
  cf_order_id TEXT NOT NULL DEFAULT '',
  payment_session_id TEXT NOT NULL DEFAULT '',
  customer_uid TEXT NOT NULL,
  customer_email TEXT NOT NULL DEFAULT '',
  customer_phone TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL DEFAULT '',
  partner_id TEXT NOT NULL DEFAULT '',
  payment_purpose TEXT NOT NULL CHECK (
    payment_purpose IN (
      'rc_report',
      'dl_report',
      'echallan_report',
      'echallan_fetch',
      'echallan_payment',
      'fastag_payment',
      'partner_registration'
    )
  ),
  environment TEXT NOT NULL CHECK (environment IN ('SANDBOX', 'PRODUCTION')),
  expected_amount NUMERIC(12, 2) NOT NULL CHECK (expected_amount > 0),
  currency CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  payment_status TEXT NOT NULL DEFAULT 'CREATED' CHECK (
    payment_status IN (
      'CREATED',
      'PENDING',
      'PAID',
      'PAYMENT_RECEIVED',
      'FAILED',
      'EXPIRED',
      'USER_DROPPED',
      'MISMATCH_BLOCKED'
    )
  ),
  gateway_order_status TEXT NOT NULL DEFAULT 'ACTIVE',
  firestore_sync_status TEXT NOT NULL DEFAULT 'NOT_SUBMITTED' CHECK (
    firestore_sync_status IN (
      'NOT_SUBMITTED',
      'SUBMITTED_PENDING_ADMIN',
      'ADMIN_APPROVED',
      'ADMIN_REJECTED'
    )
  ),
  reconciliation_status TEXT NOT NULL DEFAULT 'PENDING_PAYMENT' CHECK (
    reconciliation_status IN (
      'PENDING_PAYMENT',
      'PENDING_ADMIN_APPROVAL',
      'ADMIN_APPROVED',
      'SERVICE_FULFILLED',
      'ADMIN_REJECTED',
      'MISMATCH_REVIEW'
    )
  ),
  failure_reason TEXT NOT NULL DEFAULT '',
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  expires_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cf_orders_vahan_order_id
  ON cashfree_payment_orders (vahan_order_id);
CREATE INDEX IF NOT EXISTS idx_cf_orders_customer_uid_created
  ON cashfree_payment_orders (customer_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cf_orders_status_created
  ON cashfree_payment_orders (payment_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cf_orders_reconciliation_created
  ON cashfree_payment_orders (reconciliation_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cf_orders_env_created
  ON cashfree_payment_orders (environment, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_cf_orders_single_paid_per_vahan_order
  ON cashfree_payment_orders (vahan_order_id)
  WHERE payment_status IN ('PAID', 'PAYMENT_RECEIVED');

CREATE TABLE IF NOT EXISTS cashfree_payment_transactions (
  id BIGSERIAL PRIMARY KEY,
  cashfree_order_id TEXT NOT NULL REFERENCES cashfree_payment_orders(cashfree_order_id) ON DELETE RESTRICT,
  vahan_order_id TEXT NOT NULL,
  cf_payment_id TEXT NOT NULL UNIQUE,
  bank_reference TEXT NOT NULL DEFAULT '',
  payment_method TEXT NOT NULL DEFAULT '',
  paid_amount NUMERIC(12, 2) NOT NULL CHECK (paid_amount >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  gateway_status TEXT NOT NULL,
  verification_status TEXT NOT NULL CHECK (
    verification_status IN (
      'VERIFIED_PAID',
      'VERIFIED_PAYMENT_RECEIVED',
      'PENDING',
      'FAILED',
      'USER_DROPPED',
      'EXPIRED',
      'AMOUNT_MISMATCH',
      'CURRENCY_MISMATCH',
      'ORDER_MISMATCH'
    )
  ),
  gateway_message TEXT NOT NULL DEFAULT '',
  payment_time TIMESTAMPTZ,
  verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cf_tx_cashfree_order_id
  ON cashfree_payment_transactions (cashfree_order_id);
CREATE INDEX IF NOT EXISTS idx_cf_tx_vahan_order_id
  ON cashfree_payment_transactions (vahan_order_id);
CREATE INDEX IF NOT EXISTS idx_cf_tx_verification_created
  ON cashfree_payment_transactions (verification_status, created_at DESC);

CREATE TABLE IF NOT EXISTS cashfree_webhook_events (
  id BIGSERIAL PRIMARY KEY,
  event_key TEXT NOT NULL UNIQUE,
  cashfree_order_id TEXT NOT NULL DEFAULT '',
  cf_payment_id TEXT NOT NULL DEFAULT '',
  event_type TEXT NOT NULL DEFAULT '',
  webhook_timestamp TEXT NOT NULL DEFAULT '',
  signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
  processing_status TEXT NOT NULL DEFAULT 'RECEIVED' CHECK (
    processing_status IN (
      'RECEIVED',
      'PROCESSED',
      'DUPLICATE_IGNORED',
      'INVALID_SIGNATURE',
      'MAPPING_MISSING',
      'MISMATCH_BLOCKED',
      'FAILED'
    )
  ),
  processing_note TEXT NOT NULL DEFAULT '',
  payload_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_cf_webhooks_order_id
  ON cashfree_webhook_events (cashfree_order_id);
CREATE INDEX IF NOT EXISTS idx_cf_webhooks_payment_id
  ON cashfree_webhook_events (cf_payment_id);
CREATE INDEX IF NOT EXISTS idx_cf_webhooks_status_received
  ON cashfree_webhook_events (processing_status, received_at DESC);

CREATE TABLE IF NOT EXISTS cashfree_reconciliation_audit (
  id BIGSERIAL PRIMARY KEY,
  vahan_order_id TEXT NOT NULL,
  cashfree_order_id TEXT NOT NULL DEFAULT '',
  actor_uid TEXT NOT NULL,
  actor_email TEXT NOT NULL DEFAULT '',
  actor_role TEXT NOT NULL CHECK (actor_role IN ('system', 'customer', 'admin', 'webhook')),
  action TEXT NOT NULL,
  previous_status TEXT NOT NULL DEFAULT '',
  new_status TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cf_audit_vahan_order_created
  ON cashfree_reconciliation_audit (vahan_order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cf_audit_cashfree_order_created
  ON cashfree_reconciliation_audit (cashfree_order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cf_audit_created
  ON cashfree_reconciliation_audit (created_at DESC);
`,
  },
  {
    version: '002_cashfree_unlocked_reports.sql',
    sql: `
CREATE TABLE IF NOT EXISTS cashfree_unlocked_reports (
  report_id TEXT PRIMARY KEY,
  vahan_order_id TEXT NOT NULL UNIQUE,
  cashfree_order_id TEXT NOT NULL REFERENCES cashfree_payment_orders(cashfree_order_id) ON DELETE CASCADE,
  customer_uid TEXT NOT NULL,
  service_type TEXT NOT NULL CHECK (service_type IN ('vehicle', 'dl', 'echallan', 'fastag')),
  query_number TEXT NOT NULL,
  dob TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'production' CHECK (mode IN ('demo', 'production')),
  payment_reference TEXT NOT NULL DEFAULT '',
  provider_request_id TEXT NOT NULL DEFAULT '',
  report_data JSONB NOT NULL,
  download_count INTEGER NOT NULL DEFAULT 0 CHECK (download_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cf_unlocked_reports_customer
  ON cashfree_unlocked_reports (customer_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cf_unlocked_reports_cf_order
  ON cashfree_unlocked_reports (cashfree_order_id);
`,
  },
  {
    version: '003_persistent_partner_and_state_tables.sql',
    sql: `
CREATE TABLE IF NOT EXISTS partner_documents (
  doc_id TEXT PRIMARY KEY,
  owner_uid TEXT NOT NULL,
  filename TEXT NOT NULL,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK (
    mime_type IN ('image/jpeg', 'image/png', 'application/pdf')
  ),
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 32 AND size_bytes <= 5242880),
  purpose TEXT NOT NULL CHECK (
    purpose IN ('shop_photo', 'business_proof', 'support_screenshot', 'payment_receipt')
  ),
  file_bytes BYTEA NOT NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_partner_documents_owner_uploaded
  ON partner_documents (owner_uid, uploaded_at DESC);

CREATE TABLE IF NOT EXISTS partner_registry (
  uid TEXT PRIMARY KEY,
  partner_id TEXT NOT NULL DEFAULT '',
  application_ref TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  mobile TEXT NOT NULL DEFAULT '',
  full_name TEXT NOT NULL DEFAULT '',
  shop_name TEXT NOT NULL DEFAULT '',
  application_status TEXT NOT NULL DEFAULT 'payment_pending',
  account_status TEXT NOT NULL DEFAULT 'inactive',
  payment_status TEXT NOT NULL DEFAULT 'payment_pending',
  suspension_reason TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_partner_registry_email_lower
  ON partner_registry (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_partner_registry_mobile
  ON partner_registry (mobile);

CREATE TABLE IF NOT EXISTS portal_pricing_config (
  config_key TEXT PRIMARY KEY,
  config_json JSONB NOT NULL,
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bbps_fetch_fee_orders (
  fetch_order_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  service_category TEXT NOT NULL CHECK (service_category IN ('fastag', 'echallan')),
  opid TEXT NOT NULL,
  customer_number TEXT NOT NULL,
  lookup_fingerprint TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  fetching_fee NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (fetching_fee >= 0),
  fee_status TEXT NOT NULL DEFAULT 'none',
  status TEXT NOT NULL DEFAULT 'awaiting_payment',
  utr TEXT NOT NULL DEFAULT '',
  refund_reference TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bbps_fetch_orders_user_fp
  ON bbps_fetch_fee_orders (user_id, lookup_fingerprint);
CREATE INDEX IF NOT EXISTS idx_bbps_fetch_orders_user_idem
  ON bbps_fetch_fee_orders (user_id, idempotency_key);

CREATE TABLE IF NOT EXISTS bbps_payment_quotes (
  tx_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  service_category TEXT NOT NULL CHECK (service_category IN ('fastag', 'echallan')),
  opid TEXT NOT NULL,
  customer_number TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  fetch_order_id TEXT NOT NULL DEFAULT '',
  original_bill_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (original_bill_amount >= 0),
  fetching_fee NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (fetching_fee >= 0),
  payment_service_fee NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (payment_service_fee >= 0),
  final_payable_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (final_payable_amount >= 0),
  fee_status TEXT NOT NULL DEFAULT 'none',
  provider_status TEXT NOT NULL DEFAULT 'NOT_INITIATED',
  portal_payment_status TEXT NOT NULL DEFAULT 'awaiting_payment',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bbps_payment_quotes_user_idem
  ON bbps_payment_quotes (user_id, idempotency_key);

CREATE TABLE IF NOT EXISTS bbps_echallan_snapshots (
  snapshot_key TEXT PRIMARY KEY,
  query_number TEXT NOT NULL,
  opid TEXT NOT NULL DEFAULT '',
  snapshot_json JSONB NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bbps_echallan_snapshots_fetched
  ON bbps_echallan_snapshots (fetched_at DESC);
`,
  },
];

let migrationsCompleted = false;
let migrationsPromise: Promise<{ applied: string[]; skipped: boolean }> | null = null;

function loadMigrationEntries(): Array<{ version: string; sql: string }> {
  if (fs.existsSync(MIGRATIONS_DIR)) {
    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    if (files.length > 0) {
      return files.map((file) => ({
        version: file,
        sql: fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'),
      }));
    }
  }
  return EMBEDDED_FALLBACK_MIGRATIONS;
}

const MIGRATION_ADVISORY_LOCK_KEY = 97204801;

export async function runPostgresMigrations(): Promise<{ applied: string[]; skipped: boolean }> {
  if (!isPostgresConfigured()) {
    return { applied: [], skipped: true };
  }
  if (migrationsCompleted) {
    return { applied: [], skipped: false };
  }
  if (migrationsPromise) {
    return migrationsPromise;
  }

  migrationsPromise = (async () => {
    const pool = getPostgresPool();
    const client = await pool.connect();
    const appliedNow: string[] = [];

    try {
      // Single transaction + pg_advisory_xact_lock is safe under both direct Postgres
      // and Neon PgBouncer transaction pooling, preventing concurrent Vercel cold-start races.
      await client.query('BEGIN');
      try {
        await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_ADVISORY_LOCK_KEY]);

        await client.query(`
          CREATE TABLE IF NOT EXISTS schema_migrations (
            version TEXT PRIMARY KEY,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
        `);

        const existingRes = await client.query<{ version: string }>(
          'SELECT version FROM schema_migrations ORDER BY version ASC',
        );
        const existingSet = new Set(existingRes.rows.map((r) => r.version));

        const entries = loadMigrationEntries();

        for (const entry of entries) {
          if (existingSet.has(entry.version)) continue;
          await client.query(entry.sql);
          await client.query(
            'INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING',
            [entry.version],
          );
          appliedNow.push(entry.version);
        }

        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      }

      migrationsCompleted = true;
      return { applied: appliedNow, skipped: false };
    } finally {
      client.release();
      migrationsPromise = null;
    }
  })();

  return migrationsPromise;
}

export function resetMigrationStateForTesting(): void {
  migrationsCompleted = false;
  migrationsPromise = null;
}

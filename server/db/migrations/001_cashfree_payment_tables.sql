-- =============================================================================
-- Migration 001: Cashfree Payment Orders, Transactions, Webhooks & Audit Trail
-- Target: Persistent PostgreSQL (Neon PostgreSQL Free Tier / Production)
-- Security: Never stores card numbers, CVV, expiry, or gateway secrets.
-- =============================================================================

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

-- Prevent duplicate active paid orders for the same internal VahanJankari order ID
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

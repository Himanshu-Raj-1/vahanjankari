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

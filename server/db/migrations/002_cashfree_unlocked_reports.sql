-- VahanJankari Instant Cashfree-Verified Report Fulfillment Table
-- Stores full RC, DL, eChallan, and FASTag reports unlocked immediately after
-- independent server-side Cashfree payment verification (zero duplicate API billing).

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

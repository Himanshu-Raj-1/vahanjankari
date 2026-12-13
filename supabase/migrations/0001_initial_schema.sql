-- ============================================================================
-- VahanJankari — Supabase PostgreSQL Initial Schema Migration (0001)
-- Services: RC Verification & Driving Licence Verification ONLY
-- Payment Gateway: Cashfree Payments PG (Production)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Helper trigger function for updated_at columns
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. Profiles & Server-Side RBAC
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL DEFAULT '',
  display_name TEXT NOT NULL DEFAULT 'Portal User',
  phone_number TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'partner', 'admin')),
  language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'hi')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  legacy_firebase_uid TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles (role);

CREATE TABLE IF NOT EXISTS public.user_roles (
  id SERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'partner', 'admin')),
  granted_by TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_user_roles_user_role UNIQUE (user_id, role)
);

-- Automatic profile creation when a Supabase Auth user signs up
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email TEXT := COALESCE(NEW.email, '');
  v_name TEXT := COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', SPLIT_PART(v_email, '@', 1), 'Portal User');
  v_phone TEXT := COALESCE(NEW.phone, NEW.raw_user_meta_data->>'phone_number', '');
BEGIN
  INSERT INTO public.profiles (id, email, display_name, phone_number, role, language, status)
  VALUES (NEW.id::TEXT, v_email, LEFT(v_name, 100), LEFT(v_phone, 20), 'user', 'en', 'active')
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        updated_at = NOW();

  INSERT INTO public.user_roles (user_id, role, granted_by)
  VALUES (NEW.id::TEXT, 'user', 'auth_trigger')
  ON CONFLICT (user_id, role) DO NOTHING;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'auth') THEN
    DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
    CREATE TRIGGER on_auth_user_created
      AFTER INSERT ON auth.users
      FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Service Orders, Portal Payments & Cashfree Production Ledger
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.orders (
  order_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  user_phone TEXT NOT NULL DEFAULT '',
  user_email TEXT NOT NULL DEFAULT '',
  service_type TEXT NOT NULL CHECK (service_type IN ('vehicle', 'dl')),
  query_number TEXT NOT NULL,
  dob TEXT NOT NULL DEFAULT '',
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  status TEXT NOT NULL DEFAULT 'awaiting_payment'
    CHECK (status IN ('awaiting_payment', 'payment_pending', 'approved', 'rejected', 'refunded')),
  mode TEXT NOT NULL DEFAULT 'production' CHECK (mode IN ('production', 'demo')),
  utr TEXT NOT NULL DEFAULT '',
  screenshot_url TEXT NOT NULL DEFAULT '',
  report_id TEXT NOT NULL DEFAULT '',
  admin_note TEXT NOT NULL DEFAULT '',
  account_role TEXT NOT NULL DEFAULT 'normal_user' CHECK (account_role IN ('normal_user', 'partner')),
  partner_id TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_user_created ON public.orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders (status);
CREATE INDEX IF NOT EXISTS idx_orders_service_query ON public.orders (service_type, query_number);

CREATE TABLE IF NOT EXISTS public.payments (
  payment_id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES public.orders(order_id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  utr TEXT NOT NULL DEFAULT '',
  upi_id_used TEXT NOT NULL DEFAULT 'CASHFREE_PG',
  screenshot_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending_verification'
    CHECK (status IN ('pending_verification', 'verified', 'rejected', 'refunded')),
  verified_by TEXT NOT NULL DEFAULT '',
  rejection_reason TEXT NOT NULL DEFAULT '',
  refund_reference TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_user ON public.payments (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_order ON public.payments (order_id);

CREATE TABLE IF NOT EXISTS public.cashfree_orders (
  id SERIAL PRIMARY KEY,
  vahan_order_id TEXT NOT NULL,
  cashfree_order_id TEXT NOT NULL UNIQUE,
  cf_order_id TEXT NOT NULL DEFAULT '',
  payment_session_id TEXT NOT NULL DEFAULT '',
  customer_uid TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  customer_email TEXT NOT NULL DEFAULT '',
  customer_phone TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL DEFAULT '',
  partner_id TEXT NOT NULL DEFAULT '',
  payment_purpose TEXT NOT NULL CHECK (payment_purpose IN ('rc_report', 'dl_report', 'partner_registration')),
  environment TEXT NOT NULL DEFAULT 'PRODUCTION' CHECK (environment = 'PRODUCTION'),
  expected_amount NUMERIC(12, 2) NOT NULL CHECK (expected_amount > 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  payment_status TEXT NOT NULL DEFAULT 'CREATED'
    CHECK (payment_status IN ('CREATED', 'PENDING', 'PAID', 'PAYMENT_RECEIVED', 'FAILED', 'EXPIRED', 'USER_DROPPED', 'MISMATCH_BLOCKED')),
  gateway_order_status TEXT NOT NULL DEFAULT 'ACTIVE',
  sync_status TEXT NOT NULL DEFAULT 'NOT_SUBMITTED'
    CHECK (sync_status IN ('NOT_SUBMITTED', 'SUBMITTED_PENDING_ADMIN', 'ADMIN_APPROVED', 'ADMIN_REJECTED')),
  reconciliation_status TEXT NOT NULL DEFAULT 'PENDING_PAYMENT'
    CHECK (reconciliation_status IN ('PENDING_PAYMENT', 'PENDING_ADMIN_APPROVAL', 'ADMIN_APPROVED', 'SERVICE_FULFILLED', 'ADMIN_REJECTED', 'MISMATCH_REVIEW')),
  failure_reason TEXT NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  expires_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cf_orders_vahan_id ON public.cashfree_orders (vahan_order_id);
CREATE INDEX IF NOT EXISTS idx_cf_orders_customer ON public.cashfree_orders (customer_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cf_orders_status ON public.cashfree_orders (payment_status, reconciliation_status);

CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id SERIAL PRIMARY KEY,
  cashfree_order_id TEXT NOT NULL REFERENCES public.cashfree_orders(cashfree_order_id) ON DELETE CASCADE,
  vahan_order_id TEXT NOT NULL,
  cf_payment_id TEXT NOT NULL UNIQUE,
  bank_reference TEXT NOT NULL DEFAULT '',
  payment_method TEXT NOT NULL DEFAULT '',
  paid_amount NUMERIC(12, 2) NOT NULL CHECK (paid_amount >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  gateway_status TEXT NOT NULL,
  verification_status TEXT NOT NULL,
  gateway_message TEXT NOT NULL DEFAULT '',
  raw_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  payment_time TIMESTAMPTZ,
  verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pay_tx_cf_order ON public.payment_transactions (cashfree_order_id);
CREATE INDEX IF NOT EXISTS idx_pay_tx_vahan_order ON public.payment_transactions (vahan_order_id);

CREATE TABLE IF NOT EXISTS public.webhook_events (
  id SERIAL PRIMARY KEY,
  event_key TEXT NOT NULL UNIQUE,
  cashfree_order_id TEXT NOT NULL DEFAULT '',
  cf_payment_id TEXT NOT NULL DEFAULT '',
  event_type TEXT NOT NULL DEFAULT 'UNKNOWN',
  webhook_timestamp TEXT NOT NULL DEFAULT '',
  signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
  processing_status TEXT NOT NULL DEFAULT 'RECEIVED',
  processing_note TEXT NOT NULL DEFAULT '',
  payload_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_webhook_cf_order ON public.webhook_events (cashfree_order_id);
CREATE INDEX IF NOT EXISTS idx_webhook_status ON public.webhook_events (processing_status);

-- ----------------------------------------------------------------------------
-- 3. Reports, Search History & Way2API Request Logs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reports (
  report_id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE,
  cashfree_order_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  service_type TEXT NOT NULL CHECK (service_type IN ('vehicle', 'dl')),
  query_number TEXT NOT NULL,
  dob TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'production' CHECK (mode IN ('production', 'demo')),
  status TEXT NOT NULL DEFAULT 'unlocked' CHECK (status IN ('unlocked', 'revoked')),
  payment_reference TEXT NOT NULL DEFAULT '',
  provider_request_id TEXT NOT NULL DEFAULT '',
  storage_bucket TEXT NOT NULL DEFAULT '',
  storage_path TEXT NOT NULL DEFAULT '',
  report_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  download_count INTEGER NOT NULL DEFAULT 0 CHECK (download_count >= 0),
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reports_user_generated ON public.reports (user_id, generated_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_service_query ON public.reports (service_type, query_number);

CREATE TABLE IF NOT EXISTS public.search_history (
  search_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  service_type TEXT NOT NULL CHECK (service_type IN ('vehicle', 'dl')),
  query_number TEXT NOT NULL,
  masked_summary TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'production',
  status TEXT NOT NULL DEFAULT 'found' CHECK (status IN ('found', 'not_found', 'error')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_search_history_user_created ON public.search_history (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.api_request_logs (
  log_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'Way2API',
  service_type TEXT NOT NULL CHECK (service_type IN ('vehicle', 'dl')),
  endpoint TEXT NOT NULL,
  query_hash TEXT NOT NULL DEFAULT '',
  masked_query TEXT NOT NULL DEFAULT '',
  provider_status TEXT NOT NULL CHECK (provider_status IN ('SUCCESS', 'FAILED', 'PENDING', 'ERROR')),
  http_status INTEGER NOT NULL DEFAULT 200,
  message_code TEXT,
  provider_status_code TEXT,
  provider_order_id TEXT,
  charged BOOLEAN,
  cached BOOLEAN NOT NULL DEFAULT FALSE,
  deduplicated BOOLEAN NOT NULL DEFAULT FALSE,
  has_pdf BOOLEAN NOT NULL DEFAULT FALSE,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  actor_uid TEXT NOT NULL DEFAULT 'anonymous',
  request_id TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  pending_lock_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_api_logs_service_created ON public.api_request_logs (service_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_api_logs_pending_lock ON public.api_request_logs (service_type, query_hash, pending_lock_until);

-- ----------------------------------------------------------------------------
-- 4. App Settings, SEO, Blog CMS, Support & Audit Logs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.app_settings (
  key TEXT PRIMARY KEY DEFAULT 'portal',
  report_price INTEGER NOT NULL DEFAULT 40 CHECK (report_price > 0),
  partner_report_price INTEGER NOT NULL DEFAULT 20 CHECK (partner_report_price > 0),
  partner_registration_fee INTEGER NOT NULL DEFAULT 255 CHECK (partner_registration_fee > 0),
  upi_id TEXT NOT NULL DEFAULT '',
  upi_payee_name TEXT NOT NULL DEFAULT 'VahanJankari Information Services',
  qr_image_url TEXT NOT NULL DEFAULT '',
  support_email TEXT NOT NULL DEFAULT 'support.vahanjankari@gmail.com',
  support_phone TEXT NOT NULL DEFAULT '+91 91101 79556',
  support_hours TEXT NOT NULL DEFAULT 'Mon–Sat, 9:00 AM – 7:00 PM IST',
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.app_settings (key) VALUES ('portal') ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.seo_pages (
  page_key TEXT PRIMARY KEY,
  path TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  keywords TEXT NOT NULL DEFAULT '',
  canonical_path TEXT NOT NULL DEFAULT '',
  og_image TEXT NOT NULL DEFAULT '',
  indexable BOOLEAN NOT NULL DEFAULT TRUE,
  priority TEXT NOT NULL DEFAULT '0.7',
  changefreq TEXT NOT NULL DEFAULT 'weekly',
  page_type TEXT NOT NULL DEFAULT 'website',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.seo_global_settings (
  key TEXT PRIMARY KEY DEFAULT 'global',
  site_name TEXT NOT NULL DEFAULT 'VahanJankari',
  default_og_image TEXT NOT NULL DEFAULT '',
  site_url_override TEXT NOT NULL DEFAULT '',
  google_site_verification TEXT NOT NULL DEFAULT '',
  google_analytics_id TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.seo_global_settings (key) VALUES ('global') ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.blog_posts (
  article_id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  content TEXT NOT NULL,
  featured_image TEXT NOT NULL DEFAULT '',
  featured_image_alt TEXT NOT NULL DEFAULT '',
  keywords TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'RC Verification',
  author TEXT NOT NULL DEFAULT 'VahanJankari Editorial Desk',
  reading_time_minutes INTEGER NOT NULL DEFAULT 3,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published')),
  faqs JSONB NOT NULL DEFAULT '[]'::jsonb,
  published_at_iso TEXT NOT NULL,
  updated_at_iso TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_blog_posts_status ON public.blog_posts (status);

CREATE TABLE IF NOT EXISTS public.support_tickets (
  ticket_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  contact TEXT NOT NULL,
  order_id TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON public.support_tickets (user_id);

CREATE TABLE IF NOT EXISTS public.contact_inquiries (
  reference_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  contact TEXT NOT NULL,
  order_id TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'received',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  log_id TEXT PRIMARY KEY,
  actor_uid TEXT NOT NULL DEFAULT 'system',
  actor_email TEXT NOT NULL DEFAULT '',
  actor_role TEXT NOT NULL DEFAULT 'system',
  action TEXT NOT NULL,
  target_type TEXT NOT NULL DEFAULT 'system',
  target_id TEXT NOT NULL DEFAULT '',
  vahan_order_id TEXT NOT NULL DEFAULT '',
  cashfree_order_id TEXT NOT NULL DEFAULT '',
  previous_status TEXT NOT NULL DEFAULT '',
  new_status TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_cf_order ON public.audit_logs (cashfree_order_id);

-- ----------------------------------------------------------------------------
-- 5. Partner Program Tables
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.partner_applications (
  user_id TEXT PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  application_ref TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  mobile TEXT NOT NULL,
  whatsapp TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL,
  shop_name TEXT NOT NULL,
  business_type TEXT NOT NULL,
  business_address TEXT NOT NULL,
  area_locality TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  pin_code TEXT NOT NULL,
  shop_photo_url TEXT NOT NULL DEFAULT '',
  shop_photo_name TEXT NOT NULL DEFAULT '',
  business_proof_type TEXT NOT NULL DEFAULT 'Shop / Trade Licence',
  business_proof_url TEXT NOT NULL DEFAULT '',
  business_proof_name TEXT NOT NULL DEFAULT '',
  terms_accepted BOOLEAN NOT NULL DEFAULT TRUE,
  privacy_accepted BOOLEAN NOT NULL DEFAULT TRUE,
  application_status TEXT NOT NULL DEFAULT 'payment_pending',
  payment_status TEXT NOT NULL DEFAULT 'payment_pending',
  registration_fee INTEGER NOT NULL DEFAULT 255,
  latest_payment_id TEXT NOT NULL DEFAULT '',
  latest_utr TEXT NOT NULL DEFAULT '',
  partner_id TEXT NOT NULL DEFAULT '',
  admin_remarks TEXT NOT NULL DEFAULT '',
  correction_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  rejection_reason TEXT NOT NULL DEFAULT '',
  refund_status TEXT NOT NULL DEFAULT 'not_applicable',
  refund_reference TEXT NOT NULL DEFAULT '',
  approved_by TEXT NOT NULL DEFAULT '',
  approved_at_iso TEXT NOT NULL DEFAULT '',
  history JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_partner_apps_email ON public.partner_applications (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_partner_apps_mobile ON public.partner_applications (mobile);
CREATE INDEX IF NOT EXISTS idx_partner_apps_status ON public.partner_applications (application_status);

CREATE TABLE IF NOT EXISTS public.partner_profiles (
  user_id TEXT PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  partner_id TEXT NOT NULL UNIQUE,
  application_ref TEXT NOT NULL,
  full_name TEXT NOT NULL,
  mobile TEXT NOT NULL,
  whatsapp TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL,
  shop_name TEXT NOT NULL,
  business_type TEXT NOT NULL,
  business_address TEXT NOT NULL,
  area_locality TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  pin_code TEXT NOT NULL,
  shop_photo_url TEXT NOT NULL DEFAULT '',
  shop_photo_name TEXT NOT NULL DEFAULT '',
  business_proof_type TEXT NOT NULL DEFAULT '',
  business_proof_url TEXT NOT NULL DEFAULT '',
  business_proof_name TEXT NOT NULL DEFAULT '',
  application_status TEXT NOT NULL DEFAULT 'approved',
  account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended')),
  payment_status TEXT NOT NULL DEFAULT 'paid',
  registration_fee_paid INTEGER NOT NULL DEFAULT 255,
  registration_payment_id TEXT NOT NULL DEFAULT '',
  suspension_reason TEXT NOT NULL DEFAULT '',
  pending_change_request TEXT NOT NULL DEFAULT '',
  approved_by TEXT NOT NULL DEFAULT '',
  activated_at_iso TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_partner_profiles_email ON public.partner_profiles (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_partner_profiles_mobile ON public.partner_profiles (mobile);

CREATE TABLE IF NOT EXISTS public.partner_documents (
  doc_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('shop_photo', 'business_proof', 'support_screenshot', 'payment_receipt')),
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  storage_bucket TEXT NOT NULL DEFAULT 'partner-documents',
  storage_path TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_partner_docs_user ON public.partner_documents (user_id);

CREATE TABLE IF NOT EXISTS public.partner_payments (
  payment_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  application_ref TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 255 CHECK (amount > 0),
  payment_type TEXT NOT NULL DEFAULT 'ONE_TIME_LIFETIME_REGISTRATION',
  payment_method TEXT NOT NULL DEFAULT 'Cashfree PG',
  transaction_id TEXT NOT NULL,
  upi_id_used TEXT NOT NULL DEFAULT 'CASHFREE_PG',
  screenshot_url TEXT NOT NULL DEFAULT '',
  verification_status TEXT NOT NULL DEFAULT 'pending_verification'
    CHECK (verification_status IN ('pending_verification', 'paid', 'failed', 'refunded')),
  verified_by TEXT NOT NULL DEFAULT '',
  verified_at_iso TEXT NOT NULL DEFAULT '',
  failure_reason TEXT NOT NULL DEFAULT '',
  refund_status TEXT NOT NULL DEFAULT 'not_applicable',
  refund_reference TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_partner_payments_user ON public.partner_payments (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.partner_notifications (
  notification_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  read BOOLEAN NOT NULL DEFAULT FALSE,
  related_id TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_partner_notifs_user ON public.partner_notifications (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.partner_support_tickets (
  ticket_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  partner_id TEXT NOT NULL DEFAULT '',
  partner_name TEXT NOT NULL,
  category TEXT NOT NULL,
  subject TEXT NOT NULL,
  description TEXT NOT NULL,
  screenshot_url TEXT NOT NULL DEFAULT '',
  screenshot_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  replies JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_partner_tickets_user ON public.partner_support_tickets (user_id);

CREATE TABLE IF NOT EXISTS public.partner_activity_logs (
  log_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  partner_id TEXT NOT NULL DEFAULT '',
  actor_uid TEXT NOT NULL,
  actor_role TEXT NOT NULL DEFAULT 'partner' CHECK (actor_role IN ('partner', 'admin')),
  action TEXT NOT NULL,
  details TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_partner_activity_user ON public.partner_activity_logs (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.partner_sequences (
  counter_id TEXT PRIMARY KEY DEFAULT 'sequence',
  last_number INTEGER NOT NULL DEFAULT 1000,
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.partner_sequences (counter_id, last_number) VALUES ('sequence', 1000) ON CONFLICT (counter_id) DO NOTHING;

-- Attach updated_at triggers
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'profiles', 'orders', 'payments', 'cashfree_orders', 'payment_transactions',
    'reports', 'app_settings', 'seo_pages', 'seo_global_settings', 'blog_posts',
    'support_tickets', 'partner_applications', 'partner_profiles',
    'partner_payments', 'partner_notifications', 'partner_support_tickets', 'partner_sequences'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', tbl, tbl);
    EXECUTE format('CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();', tbl, tbl);
  END LOOP;
END $$;

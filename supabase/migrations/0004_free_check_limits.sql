-- Migration: 0004_free_check_limits.sql
-- Purpose: Backward-compatible tables for shared RC + DL free check limits
--          (2 free checks for guests, 1 additional free check for logged-in users).

CREATE TABLE IF NOT EXISTS public.guest_check_quotas (
  guest_id_hash TEXT PRIMARY KEY,
  fingerprint_hash TEXT NOT NULL DEFAULT '',
  successful_checks INTEGER NOT NULL DEFAULT 0,
  max_free_checks INTEGER NOT NULL DEFAULT 2,
  last_service_type TEXT NOT NULL DEFAULT '',
  linked_user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_guest_check_quotas_fingerprint
  ON public.guest_check_quotas (fingerprint_hash);

CREATE INDEX IF NOT EXISTS idx_guest_check_quotas_linked_user
  ON public.guest_check_quotas (linked_user_id);

CREATE TABLE IF NOT EXISTS public.user_free_check_usage (
  user_id TEXT PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  free_checks_used INTEGER NOT NULL DEFAULT 0,
  max_free_checks INTEGER NOT NULL DEFAULT 1,
  first_free_service_type TEXT NOT NULL DEFAULT '',
  first_free_query_hash TEXT NOT NULL DEFAULT '',
  linked_guest_id_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_free_check_linked_guest
  ON public.user_free_check_usage (linked_guest_id_hash);

CREATE TABLE IF NOT EXISTS public.free_check_events (
  id SERIAL PRIMARY KEY,
  actor_type TEXT NOT NULL,
  actor_hash TEXT NOT NULL,
  user_id TEXT,
  guest_id_hash TEXT,
  fingerprint_hash TEXT NOT NULL DEFAULT '',
  service_type TEXT NOT NULL,
  query_hash TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT NOT NULL UNIQUE,
  consumed_free BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'success',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_free_check_events_actor
  ON public.free_check_events (actor_type, actor_hash, created_at);

CREATE INDEX IF NOT EXISTS idx_free_check_events_user
  ON public.free_check_events (user_id, created_at);

-- Enable Row Level Security (server service-role bypasses RLS; clients get read-own on user_free_check_usage only)
ALTER TABLE public.guest_check_quotas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_free_check_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.free_check_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_read_own_free_check_usage" ON public.user_free_check_usage;
CREATE POLICY "user_read_own_free_check_usage"
  ON public.user_free_check_usage
  FOR SELECT
  USING (auth.uid()::text = user_id);

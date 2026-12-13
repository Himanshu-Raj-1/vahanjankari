-- ============================================================================
-- VahanJankari — Supabase PostgreSQL Row Level Security (RLS) Policies (0002)
-- Strict user isolation + server-side admin verification.
-- Service-role backend queries bypass RLS after Express JWT/RBAC verification.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_admin(check_uid TEXT DEFAULT auth.uid()::TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = check_uid
      AND role = 'admin'
  ) OR EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = check_uid
      AND role = 'admin'
      AND status = 'active'
  );
$$;

-- Enable RLS on EVERY public table
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'profiles', 'user_roles', 'orders', 'payments', 'cashfree_orders',
    'payment_transactions', 'webhook_events', 'reports', 'search_history',
    'api_request_logs', 'app_settings', 'seo_pages', 'seo_global_settings',
    'blog_posts', 'support_tickets', 'contact_inquiries', 'audit_logs',
    'partner_applications', 'partner_profiles', 'partner_documents',
    'partner_payments', 'partner_notifications', 'partner_support_tickets',
    'partner_activity_logs', 'partner_sequences'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
  END LOOP;
END $$;

-- Profiles: users read/update own safe fields; admins read/update all
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT USING (id = auth.uid()::TEXT OR public.is_admin());

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE USING (id = auth.uid()::TEXT)
  WITH CHECK (id = auth.uid()::TEXT AND role = (SELECT p.role FROM public.profiles p WHERE p.id = auth.uid()::TEXT));

-- User roles: users can read own roles; only service_role/admin manages roles
DROP POLICY IF EXISTS user_roles_select_own ON public.user_roles;
CREATE POLICY user_roles_select_own ON public.user_roles
  FOR SELECT USING (user_id = auth.uid()::TEXT OR public.is_admin());

-- Orders: user sees own orders; admin sees all; writes happen via verified backend
DROP POLICY IF EXISTS orders_select_own ON public.orders;
CREATE POLICY orders_select_own ON public.orders
  FOR SELECT USING (user_id = auth.uid()::TEXT OR public.is_admin());

-- Payments: user sees own payments; admin sees all
DROP POLICY IF EXISTS payments_select_own ON public.payments;
CREATE POLICY payments_select_own ON public.payments
  FOR SELECT USING (user_id = auth.uid()::TEXT OR public.is_admin());

-- Cashfree Orders & Transactions: user sees own; admin sees all; server writes only
DROP POLICY IF EXISTS cf_orders_select_own ON public.cashfree_orders;
CREATE POLICY cf_orders_select_own ON public.cashfree_orders
  FOR SELECT USING (customer_uid = auth.uid()::TEXT OR public.is_admin());

DROP POLICY IF EXISTS pay_tx_select_own ON public.payment_transactions;
CREATE POLICY pay_tx_select_own ON public.payment_transactions
  FOR SELECT USING (
    public.is_admin() OR EXISTS (
      SELECT 1 FROM public.cashfree_orders co
      WHERE co.cashfree_order_id = payment_transactions.cashfree_order_id
        AND co.customer_uid = auth.uid()::TEXT
    )
  );

-- Webhook events, API request logs, Audit logs, Contact inquiries, Partner sequences: admin only
DROP POLICY IF EXISTS webhook_events_admin_only ON public.webhook_events;
CREATE POLICY webhook_events_admin_only ON public.webhook_events
  FOR SELECT USING (public.is_admin());

DROP POLICY IF EXISTS api_logs_admin_only ON public.api_request_logs;
CREATE POLICY api_logs_admin_only ON public.api_request_logs
  FOR SELECT USING (public.is_admin());

DROP POLICY IF EXISTS audit_logs_admin_only ON public.audit_logs;
CREATE POLICY audit_logs_admin_only ON public.audit_logs
  FOR SELECT USING (public.is_admin());

DROP POLICY IF EXISTS contact_inquiries_admin_only ON public.contact_inquiries;
CREATE POLICY contact_inquiries_admin_only ON public.contact_inquiries
  FOR SELECT USING (public.is_admin());

DROP POLICY IF EXISTS partner_sequences_admin_only ON public.partner_sequences;
CREATE POLICY partner_sequences_admin_only ON public.partner_sequences
  FOR SELECT USING (public.is_admin());

-- Reports: user reads own unlocked reports; admin reads all
DROP POLICY IF EXISTS reports_select_own ON public.reports;
CREATE POLICY reports_select_own ON public.reports
  FOR SELECT USING ((user_id = auth.uid()::TEXT AND status = 'unlocked') OR public.is_admin());

-- Search history: user reads/deletes own entries; admin reads all
DROP POLICY IF EXISTS search_history_select_own ON public.search_history;
CREATE POLICY search_history_select_own ON public.search_history
  FOR SELECT USING (user_id = auth.uid()::TEXT OR public.is_admin());

DROP POLICY IF EXISTS search_history_delete_own ON public.search_history;
CREATE POLICY search_history_delete_own ON public.search_history
  FOR DELETE USING (user_id = auth.uid()::TEXT OR public.is_admin());

-- Public read-only catalog/settings/CMS tables
DROP POLICY IF EXISTS app_settings_public_read ON public.app_settings;
CREATE POLICY app_settings_public_read ON public.app_settings
  FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS seo_pages_public_read ON public.seo_pages;
CREATE POLICY seo_pages_public_read ON public.seo_pages
  FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS seo_global_public_read ON public.seo_global_settings;
CREATE POLICY seo_global_public_read ON public.seo_global_settings
  FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS blog_posts_public_read ON public.blog_posts;
CREATE POLICY blog_posts_public_read ON public.blog_posts
  FOR SELECT USING (status = 'published' OR public.is_admin());

-- Support tickets: owner or admin
DROP POLICY IF EXISTS support_tickets_select_own ON public.support_tickets;
CREATE POLICY support_tickets_select_own ON public.support_tickets
  FOR SELECT USING (user_id = auth.uid()::TEXT OR public.is_admin());

-- Partner tables: strict owner or admin isolation
DROP POLICY IF EXISTS partner_apps_select_own ON public.partner_applications;
CREATE POLICY partner_apps_select_own ON public.partner_applications
  FOR SELECT USING (user_id = auth.uid()::TEXT OR public.is_admin());

DROP POLICY IF EXISTS partner_profiles_select_own ON public.partner_profiles;
CREATE POLICY partner_profiles_select_own ON public.partner_profiles
  FOR SELECT USING (user_id = auth.uid()::TEXT OR public.is_admin());

DROP POLICY IF EXISTS partner_docs_select_own ON public.partner_documents;
CREATE POLICY partner_docs_select_own ON public.partner_documents
  FOR SELECT USING (user_id = auth.uid()::TEXT OR public.is_admin());

DROP POLICY IF EXISTS partner_payments_select_own ON public.partner_payments;
CREATE POLICY partner_payments_select_own ON public.partner_payments
  FOR SELECT USING (user_id = auth.uid()::TEXT OR public.is_admin());

DROP POLICY IF EXISTS partner_notifs_select_own ON public.partner_notifications;
CREATE POLICY partner_notifs_select_own ON public.partner_notifications
  FOR SELECT USING (user_id = auth.uid()::TEXT OR public.is_admin());

DROP POLICY IF EXISTS partner_tickets_select_own ON public.partner_support_tickets;
CREATE POLICY partner_tickets_select_own ON public.partner_support_tickets
  FOR SELECT USING (user_id = auth.uid()::TEXT OR public.is_admin());

DROP POLICY IF EXISTS partner_activity_select_own ON public.partner_activity_logs;
CREATE POLICY partner_activity_select_own ON public.partner_activity_logs
  FOR SELECT USING (user_id = auth.uid()::TEXT OR public.is_admin());

-- ============================================================================
-- VahanJankari — Supabase Storage Private Buckets & Access Policies (0003)
-- Private Buckets: rc-reports, dl-reports, partner-documents
-- All uploads & signed URL generation are mediated by the verified Express API.
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('rc-reports', 'rc-reports', FALSE, 10485760, ARRAY['application/pdf']),
  ('dl-reports', 'dl-reports', FALSE, 10485760, ARRAY['application/pdf']),
  ('partner-documents', 'partner-documents', FALSE, 5242880, ARRAY['image/jpeg', 'image/png', 'application/pdf'])
ON CONFLICT (id) DO UPDATE
  SET public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Restrict direct client reads to owner folder (<user_id>/...) or admin
DROP POLICY IF EXISTS vj_storage_select_own ON storage.objects;
CREATE POLICY vj_storage_select_own ON storage.objects
  FOR SELECT
  USING (
    bucket_id IN ('rc-reports', 'dl-reports', 'partner-documents')
    AND (
      (storage.foldername(name))[1] = auth.uid()::TEXT
      OR public.is_admin()
    )
  );

-- Restrict direct client writes; backend service_role handles validated uploads
DROP POLICY IF EXISTS vj_storage_admin_write ON storage.objects;
CREATE POLICY vj_storage_admin_write ON storage.objects
  FOR INSERT
  WITH CHECK (
    bucket_id IN ('rc-reports', 'dl-reports', 'partner-documents')
    AND public.is_admin()
  );

# Legacy Migration Guide (Firebase + Neon → Supabase)

> **Non-destructive guarantee:** No legacy Firebase Firestore collections or Neon PostgreSQL tables are modified or deleted by this repository. Legacy systems remain intact as a read-only source and rollback safety net until cutover is signed off.

---

## 1. Pre-Migration Checklist

1. Create a production Supabase project in your target region (e.g., `ap-south-1` Mumbai).
2. Enable **Email/Password** and **Google OAuth** providers in Supabase Dashboard → Authentication → Providers.
3. Configure Auth Redirect URLs in Supabase Dashboard to include your production domain (`https://yourdomain.com/**`).
4. Run all three SQL migrations in order:
   ```bash
   psql "$DATABASE_URL" -f supabase/migrations/0001_initial_schema.sql
   psql "$DATABASE_URL" -f supabase/migrations/0002_rls_policies.sql
   psql "$DATABASE_URL" -f supabase/migrations/0003_storage_buckets_and_policies.sql
   ```

---

## 2. Exporting Legacy Data

Export your existing collections/tables into a local JSON export bundle (`legacy-export.json`) outside of Git:
- **Firebase Auth users:** `firebase auth:export firebase-users.json --format=json`
- **Firestore collections:** export `users`, `portal_settings`, `orders`, `reports`, `searches`, `partnerApplications`, `partners`, `supportTickets`, `auditLogs`
- **Neon PostgreSQL:** `pg_dump --data-only` or JSON export of `cashfree_orders`, `cashfree_webhook_events`, `cashfree_unlocked_reports`

---

## 3. Running the Idempotent Migration Script

The repository includes an idempotent migration script at `supabase/scripts/migrate-from-legacy.ts`:

```bash
# Dry-run first (validates counts & schema without writing)
npx tsx supabase/scripts/migrate-from-legacy.ts --input ./legacy-export.json --dry-run

# Live import (idempotent via ON CONFLICT DO NOTHING / UPSERT)
npx tsx supabase/scripts/migrate-from-legacy.ts --input ./legacy-export.json
```

### Firebase Auth → Supabase Auth User Transition
- Each migrated user is created in Supabase Auth via Admin API (`supabase.auth.admin.createUser`) with `email_confirm: true` and mapped to `public.users.legacy_firebase_uid`.
- Because Firebase scrypt password hashes use project-specific salt/signer keys, migrated email/password users should either sign in with **Google OAuth** (seamless automatic email matching) or use the **Forgot Password / Reset Password** link on first login to set a Supabase Auth password.

---

## 4. Post-Migration Verification

1. Compare row counts between legacy exports and Supabase tables (`users`, `payment_orders`, `unlocked_reports`, `partner_applications`, `partner_profiles`).
2. Verify an admin account listed in `ADMIN_EMAILS` can sign in and access `/admin`.
3. Verify an existing customer can sign in and download an unlocked RC/DL PDF.
4. Run the Cashfree Production connectivity check from `/admin` → Cashfree PG tab.

---

## 5. Rollback Plan

If an unexpected issue occurs during cutover:
1. Point DNS / reverse proxy back to the previous deployment revision.
2. Because legacy Neon and Firestore data were never mutated, zero data loss occurs.
3. Reconcile any Cashfree orders created during the cutover window using Cashfree Dashboard order logs before re-attempting cutover.

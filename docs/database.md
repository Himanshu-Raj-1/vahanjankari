# Supabase PostgreSQL Schema & Storage Guide

## Database Overview

The backend uses **Drizzle ORM** (`backend/src/database/schema.ts`) paired with versioned SQL migrations in `supabase/migrations/`:

1. `0001_initial_schema.sql` — Creates all 24 normalized PostgreSQL tables, indexes, unique constraints, and `updated_at` triggers.
2. `0002_rls_policies.sql` — Enables Row Level Security (RLS) on every table with `is_vahan_admin()` helper and strict user-ownership policies.
3. `0003_storage_buckets_and_policies.sql` — Provisions the three private Supabase Storage buckets (`rc-reports`, `dl-reports`, `partner-documents`) with folder-scoped RLS policies.

## Tables (24 Total)

### Core Auth, Settings & Audit
- `users` — User profile mirroring `auth.users(id)` (`role`: `user | partner | admin`, `is_partner`, `legacy_firebase_uid`)
- `portal_settings` — Singleton portal pricing (`report_price`, `partner_report_price`, `partner_registration_fee`) and support metadata
- `audit_logs` — Immutable administrative and payment audit trail

### Verification & Reports
- `verification_requests` — Every Way2API RC/DL lookup with masked preview, status, and upstream response metadata
- `pending_request_locks` — 30-minute deduplication locks preventing duplicate upstream charges on pending requests
- `rc_records` — Normalized RC verification cache/snapshots
- `dl_records` — Normalized DL verification cache/snapshots
- `search_history` — User-deletable search log shown in the User Dashboard
- `unlocked_reports` — Unlocked RC/DL reports with full data JSON and private Storage paths

### Orders & Cashfree Production Payments
- `orders` — User report order records linked to Cashfree transactions
- `payment_orders` — Authoritative Cashfree Production PG order ledger (`cf_order_id`, `payment_session_id`, `amount_inr`, `order_status`, `reconciliation_status`)
- `payment_transactions` — Individual Cashfree payment attempts (`cf_payment_id`, `bank_reference`, `payment_method`, `payment_status`)
- `payment_webhook_events` — Idempotent webhook event log keyed by `event_id` with signature verification status
- `payment_reconciliations` — Reconciliation audit records
- `payment_refunds` — Refund tracking records
- `legacy_payment_archive` — Read-only archive for historical pre-migration payment records

### Partner / Cyber Café Program
- `partner_applications` — Onboarding applications, business details, registration fee payment link, and review status
- `partner_profiles` — Active partner profiles, lifetime pricing eligibility, and status (`active | suspended`)
- `partner_documents` — Metadata and private Storage object paths for KYC uploads (Aadhaar/PAN)
- `partner_customer_records` — Partner-managed customer lookup records
- `partner_receipts` — Partner customer billing receipts
- `partner_activity_logs` — Partner portal activity timeline

### Support & Content
- `support_tickets` — Customer & partner support requests
- `contact_messages` — Public contact form submissions

## Private Storage Buckets

| Bucket | Public | Allowed MIME Types | Max Size | Path Pattern |
|---|---|---|---|---|
| `rc-reports` | `false` | `application/pdf` | 10 MB | `{userId}/{orderId}.pdf` |
| `dl-reports` | `false` | `application/pdf` | 10 MB | `{userId}/{orderId}.pdf` |
| `partner-documents` | `false` | `image/jpeg`, `image/png`, `application/pdf` | 5 MB | `{userId}/{docType}_{timestamp}.{ext}` |

Direct public URLs are disabled. All downloads are served via authenticated backend routes or short-lived signed URLs.

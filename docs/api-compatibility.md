# API Compatibility & Route Reference

Interactive OpenAPI 3.1 documentation is served live at:
- `GET /api/openapi.json`
- `GET /api/docs`

## Health & System
| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/health` | Public | Liveness, DB reachability, Cashfree/Way2API/Supabase config flags |
| `GET` | `/robots.txt` | Public | Crawler directives |
| `GET` | `/sitemap.xml` | Public | Dynamic SEO sitemap (RC/DL/Partner pages only — no FASTag/eChallan) |

## Verification (Way2API RC & DL)
| Method | Path | Auth | Purpose |
|---|---|---|---|
| `POST` | `/api/vehicle/search` | Optional/User | Live RC lookup via Way2API (`text-pdf`), returns masked preview + 30-min pending lock |
| `POST` | `/api/dl/search` | Optional/User | Live DL lookup via Way2API (`text-pdf`), returns masked preview + 30-min pending lock |

## Cashfree Production Payments
| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/payments/cashfree/config` | Public | Non-sensitive gateway mode, pricing, API version |
| `POST` | `/api/orders/validate` | Authenticated | Server-computed INR order pricing validation |
| `POST` | `/api/payments/cashfree/orders` | Authenticated | Server-computed INR order creation (`rc_report`, `dl_report`, `partner_registration`) |
| `POST` | `/api/payments/cashfree/orders/:vahanOrderId/verify` | Authenticated | Authoritative server-side verification & idempotent report unlock |
| `GET` | `/api/payments/cashfree/orders/:vahanOrderId/status` | Owner / Admin | Fetch payment status, verification state & unlocked report reference |
| `POST` | `/api/payments/cashfree/orders/:vahanOrderId/firestore-synced` | Owner / Admin | Confirm portal ledger sync state |
| `POST` | `/api/webhooks/cashfree` | Cashfree HMAC | Raw-body HMAC-SHA256 + timestamp replay-protected asynchronous webhook |
| `GET` | `/api/reports/:reportId/pdf` | Owner / Admin | Download verified RC/DL PDF report (upstream PDF or `pdf-lib` fallback) |
| `GET` | `/api/admin/payments/cashfree` | Admin | Paginated/filtered Cashfree order management list |
| `POST` | `/api/admin/payments/cashfree/:vahanOrderId/reconcile` | Admin | Force server-to-server Cashfree reconciliation |
| `POST` | `/api/admin/payments/cashfree/diagnostic-create-order` | Admin | Controlled ₹1.00 Production Create Order authentication probe (does not write to production orders) |

## Portal, User Dashboard & Admin
| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/portal/settings` | Public | Portal pricing, support contact, active service flags |
| `PUT` | `/api/admin/settings` | Admin | Update pricing & support settings (audit logged) |
| `GET/PUT` | `/api/portal/me` | Authenticated | Fetch or bootstrap current user profile |
| `GET/POST/DELETE` | `/api/portal/searches` | Authenticated | User RC/DL search history |
| `GET/POST` | `/api/portal/orders` | Authenticated | User report orders |
| `GET` | `/api/portal/reports` | Authenticated | User unlocked reports |
| `GET/POST` | `/api/portal/support` | Authenticated | User support tickets |
| `GET` | `/api/admin/overview` | Admin | Live PostgreSQL operational metrics, users, orders, reports, tickets, audit logs |

## Partner Portal & KYC Storage
| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/partner/me` | Authenticated | Current user's partner application & active partner profile |
| `POST` | `/api/partner/applications` | Authenticated | Submit or update partner registration application |
| `POST` | `/api/partner/documents/upload` | Authenticated | Upload Aadhaar/PAN KYC image/PDF to private `partner-documents` bucket (magic-byte validated) |
| `GET` | `/api/partner/documents/signed-url` | Owner / Admin | Generate short-lived signed URL for KYC document preview |
| `POST` | `/api/admin/partners/:applicationId/approve` | Admin | Approve paid partner application & activate discounted pricing |
| `POST` | `/api/admin/partners/:applicationId/reject` | Admin | Reject partner application with reason |
| `POST` | `/api/admin/partners/:partnerUid/status` | Admin | Suspend or reactivate partner account |

## Permanently Removed Routes
All `/api/fastag/*`, `/api/echallan/*`, `/api/bbps/*`, and manual UPI UTR approval routes have been removed and return `404`.

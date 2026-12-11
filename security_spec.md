# VahanSetu Firestore Security Specification (Phase 0 TDD)

## 1. Core Data Invariants

1. **Identity & Role Isolation**: A standard user can never assign `role: "admin"` during account creation or profile updates, nor write to `/admins/{adminUid}`. Admin privileges come strictly from verified owner email (`ramchu819@gmail.com` with `email_verified == true`) or an existing record in `/admins/{uid}`.
2. **PII Isolation**: Documents in `/users/{userId}` contain phone numbers and emails and are readable strictly by the owning user (`request.auth.uid == userId`) or an admin.
3. **No Fake Payment Self-Approval**: A user creating an order in `/orders/{orderId}` can only create it with `status: "awaiting_payment"`, `utr: ""`, `reportId: ""`, and `adminNote: ""`. A user updating their own order can ONLY transition `awaiting_payment -> payment_pending` by providing a valid UTR string (`6–40 chars`) and optional screenshot URL. Users can NEVER transition an order to `approved`, `rejected`, or `refunded`, nor modify `amount` or `reportId`.
4. **Payment Parent Integrity**: Creating a payment document in `/payments/{paymentId}` requires that the referenced `/orders/{orderId}` document exists and belongs to `request.auth.uid`, and must start with `status: "pending_verification"` and empty admin fields (`verifiedBy`, `rejectionReason`, `refundReference`). Only admins may update payment records.
5. **Report Unlock Gate**: Documents in `/reports/{reportId}` can ONLY be created by an admin. Users can only read their own reports when `status == "unlocked"`, and can only increment `downloadCount` by `+1`.
6. **Immutable Audit Trail**: Documents in `/auditLogs/{logId}` are append-only (`update: false`, `delete: false`) and readable strictly by admins.
7. **Temporal Integrity**: All `createdAt`, `generatedAt`, and `updatedAt` timestamps must match `request.time`.
8. **Strict Query Enforcement**: Every `allow list` rule evaluates `resource.data.userId == request.auth.uid || isAdmin()` so no client can scrape other users' orders, payments, reports, or search history.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Target Collection | Attack Vector | Expected Result |
|---|---|---|---|
| 1 | `/users/u1` | Self-assigned `role: "admin"` on user creation | `PERMISSION_DENIED` |
| 2 | `/users/u1` | Shadow update adding ghost field `isAdmin: true` | `PERMISSION_DENIED` |
| 3 | `/users/u2` | Cross-user PII read (`get`) by `u1` | `PERMISSION_DENIED` |
| 4 | `/orders/ORD-1` | Forged order created directly with `status: "approved"` | `PERMISSION_DENIED` |
| 5 | `/orders/ORD-1` | User self-approves order (`payment_pending -> approved`) | `PERMISSION_DENIED` |
| 6 | `/orders/ORD-1` | User tampers with `amount: 1` during UTR submission | `PERMISSION_DENIED` |
| 7 | `/orders/ORD-1` | Terminal state overwrite by user after `approved` | `PERMISSION_DENIED` |
| 8 | `/payments/PAY-1` | Orphaned payment referencing non-existent `orderId` | `PERMISSION_DENIED` |
| 9 | `/payments/PAY-1` | User self-verifies payment (`status: "verified"`) | `PERMISSION_DENIED` |
| 10 | `/reports/REP-1` | Non-admin creates their own unlocked report | `PERMISSION_DENIED` |
| 11 | `/auditLogs/LOG-1` | Non-admin reads or deletes audit logs | `PERMISSION_DENIED` |
| 12 | `/orders/..2KB_ID..` | Resource/ID poisoning with oversized invalid ID or spoofed `createdAt` | `PERMISSION_DENIED` |

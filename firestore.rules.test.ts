/**
 * VahanSetu Firestore Security Rules — Dirty Dozen Verification Specification
 *
 * Run against the Firebase Emulator Suite (`@firebase/rules-unit-testing`)
 * during CI / local security audits to assert all 12 adversarial payloads
 * return PERMISSION_DENIED.
 */

export interface AdversarialTestCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  actor: { uid: string; email?: string; email_verified?: boolean; phone_number?: string };
  payload?: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: AdversarialTestCase[] = [
  {
    id: 1,
    name: 'Self-assigned admin role on user registration',
    collection: 'users/user-1',
    operation: 'create',
    actor: { uid: 'user-1', phone_number: '+919876543210' },
    payload: { uid: 'user-1', role: 'admin', status: 'active' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Shadow update injecting ghost field into user profile',
    collection: 'users/user-1',
    operation: 'update',
    actor: { uid: 'user-1', phone_number: '+919876543210' },
    payload: { displayName: 'Tester', isVerifiedAdmin: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Cross-user PII read on another user profile',
    collection: 'users/user-2',
    operation: 'get',
    actor: { uid: 'user-1', phone_number: '+919876543210' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Order created directly in approved status',
    collection: 'orders/ORD-FAKE01',
    operation: 'create',
    actor: { uid: 'user-1', phone_number: '+919876543210' },
    payload: { orderId: 'ORD-FAKE01', userId: 'user-1', status: 'approved', amount: 40 },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Order created with tampered amount below portal price',
    collection: 'orders/ORD-CHEAP1',
    operation: 'create',
    actor: { uid: 'user-1', phone_number: '+919876543210' },
    payload: { orderId: 'ORD-CHEAP1', userId: 'user-1', status: 'awaiting_payment', amount: 1 },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Owner self-approves order instead of waiting for admin verification',
    collection: 'orders/ORD-REAL01',
    operation: 'update',
    actor: { uid: 'user-1', phone_number: '+919876543210' },
    payload: { status: 'approved', reportId: 'REP-FAKE01' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Owner mutates order after payment_pending status',
    collection: 'orders/ORD-PENDING',
    operation: 'update',
    actor: { uid: 'user-1', phone_number: '+919876543210' },
    payload: { utr: '999999999999', status: 'payment_pending' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Orphaned payment referencing non-existent orderId',
    collection: 'payments/PAY-ORPHAN',
    operation: 'create',
    actor: { uid: 'user-1', phone_number: '+919876543210' },
    payload: { paymentId: 'PAY-ORPHAN', orderId: 'ORD-NOEXIST', userId: 'user-1', utr: '412345678901' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'User attempts to mark own payment verified',
    collection: 'payments/PAY-REAL01',
    operation: 'update',
    actor: { uid: 'user-1', phone_number: '+919876543210' },
    payload: { status: 'verified', verifiedBy: 'user-1' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Non-admin creates unlocked report document',
    collection: 'reports/REP-FORGED',
    operation: 'create',
    actor: { uid: 'user-1', phone_number: '+919876543210' },
    payload: { reportId: 'REP-FORGED', orderId: 'ORD-REAL01', userId: 'user-1', status: 'unlocked' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Spoofed admin email with email_verified = false reads auditLogs',
    collection: 'auditLogs',
    operation: 'list',
    actor: { uid: 'attacker', email: 'ramchu819@gmail.com', email_verified: false },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Non-admin deletes audit log or injects oversized invalid document ID',
    collection: 'auditLogs/LOG-1',
    operation: 'delete',
    actor: { uid: 'user-1', phone_number: '+919876543210' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
];

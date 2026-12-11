import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { db, handleFirestoreError, OperationType, storage } from './firebase';
import {
  DEFAULT_BLOG_ARTICLES,
  DEFAULT_SEO_GLOBAL_SETTINGS,
  DEFAULT_SEO_PAGES,
  isPrivateRoute,
  normalizeSeoPath,
  type BlogArticleRecord,
  type SeoGlobalSettings,
  type SeoPageConfig,
} from '../../shared/seoConfig';

export interface UserProfileDoc {
  uid: string;
  displayName: string;
  phoneNumber: string;
  email: string;
  role: 'user' | 'admin';
  language: 'en' | 'hi';
  status: 'active' | 'suspended';
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type PortalServiceType = 'vehicle' | 'dl' | 'echallan' | 'fastag';

export interface OrderDoc {
  orderId: string;
  userId: string;
  userPhone: string;
  userEmail: string;
  serviceType: PortalServiceType;
  queryNumber: string;
  dob: string;
  amount: number;
  currency: 'INR';
  status: 'awaiting_payment' | 'payment_pending' | 'approved' | 'rejected' | 'refunded';
  mode: 'demo' | 'production';
  utr: string;
  screenshotUrl: string;
  reportId: string;
  adminNote: string;
  accountRole?: 'normal_user' | 'partner';
  partnerId?: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface PaymentDoc {
  paymentId: string;
  orderId: string;
  userId: string;
  amount: number;
  utr: string;
  upiIdUsed: string;
  screenshotUrl: string;
  status: 'pending_verification' | 'verified' | 'rejected' | 'refunded';
  verifiedBy: string;
  rejectionReason: string;
  refundReference: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ReportDoc {
  reportId: string;
  orderId: string;
  userId: string;
  serviceType: PortalServiceType;
  queryNumber: string;
  mode: 'demo' | 'production';
  status: 'unlocked' | 'revoked';
  reportData: Record<string, string | number | boolean | null>;
  downloadCount: number;
  generatedAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface SearchHistoryDoc {
  searchId: string;
  userId: string;
  serviceType: PortalServiceType;
  queryNumber: string;
  maskedSummary: string;
  mode: 'demo' | 'production';
  status: 'found' | 'not_found' | 'error';
  createdAt: Timestamp | null;
}

export interface PortalSettingsDoc {
  reportPrice: number;
  partnerReportPrice: number;
  partnerRegistrationFee: number;
  fastagFetchingFee: number;
  fastagPaymentFee: number;
  echallanFetchingFee: number;
  echallanPaymentFee: number;
  echallanReportPrice?: number;
  upiId: string;
  upiPayeeName: string;
  qrImageUrl: string;
  supportEmail: string;
  supportPhone: string;
  supportHours: string;
  updatedBy: string;
  updatedAt?: Timestamp | null;
}

export interface AuditLogDoc {
  logId: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: Timestamp | null;
}

export interface SupportTicketDoc {
  ticketId: string;
  userId: string;
  name: string;
  contact: string;
  orderId: string;
  subject: string;
  message: string;
  status: 'open' | 'resolved';
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export const DEFAULT_OWNER_QR_PATH = '';

export const DEFAULT_PORTAL_SETTINGS: PortalSettingsDoc = {
  reportPrice: 40,
  partnerReportPrice: 20,
  partnerRegistrationFee: 255,
  fastagFetchingFee: 0,
  fastagPaymentFee: 0,
  echallanFetchingFee: 0,
  echallanPaymentFee: 40,
  echallanReportPrice: 10,
  upiId: 'vahanjankari.owner@upi',
  upiPayeeName: 'VahanJankari Information Services',
  qrImageUrl: DEFAULT_OWNER_QR_PATH,
  supportEmail: 'support.vahanjankari@gmail.com',
  supportPhone: '+91 91101 79556',
  supportHours: 'Mon–Sat, 9:00 AM – 7:00 PM IST',
  updatedBy: 'system',
};

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${rand}`;
}

export async function writeAuditLog(params: {
  actorUid: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
}): Promise<void> {
  const logId = makeId('LOG');
  const path = `auditLogs/${logId}`;
  try {
    await setDoc(doc(db, 'auditLogs', logId), {
      logId,
      actorUid: params.actorUid.slice(0, 128),
      actorEmail: params.actorEmail.slice(0, 120),
      action: params.action.slice(0, 64),
      targetType: params.targetType.slice(0, 32),
      targetId: params.targetId.slice(0, 64),
      details: params.details.slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function ensureUserProfile(
  user: User,
  isAdminAccount: boolean,
  preferredLang: 'en' | 'hi',
): Promise<UserProfileDoc> {
  const path = `users/${user.uid}`;
  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      return snap.data() as UserProfileDoc;
    }

    const payload = {
      uid: user.uid,
      displayName: (user.displayName || user.phoneNumber || 'Portal User').slice(0, 100),
      phoneNumber: (user.phoneNumber || '').slice(0, 20),
      email: (user.email || '').slice(0, 120),
      role: isAdminAccount ? ('admin' as const) : ('user' as const),
      language: preferredLang,
      status: 'active' as const,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(userRef, payload);
    return {
      uid: payload.uid,
      displayName: payload.displayName,
      phoneNumber: payload.phoneNumber,
      email: payload.email,
      role: payload.role,
      language: payload.language,
      status: payload.status,
      createdAt: null,
      updatedAt: null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateOwnUserProfile(
  uid: string,
  updates: { displayName: string; phoneNumber: string; language: 'en' | 'hi' },
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: updates.displayName.trim().slice(0, 100),
      phoneNumber: updates.phoneNumber.trim().slice(0, 20),
      language: updates.language,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ============================================================================
// Permanent Database Cache for FASTag & eChallan Static Reference Data
// (Categories, Billers, Operator Details, Validation Rules & Sync Metadata)
// ============================================================================

export interface DbBbpsCategoryDoc {
  categoryId: string;
  name: string;
  serviceCategory: 'fastag' | 'echallan' | 'other';
  billerCount: number;
  syncStatus: 'synced' | 'partial' | 'failed';
  fetchedAtIso: string;
  updatedAt?: Timestamp | null;
}

export interface DbBbpsBillerDoc {
  opid: string;
  serviceCategory: 'fastag' | 'echallan';
  operatorName: string;
  serviceType: string;
  bbpsEnabled: boolean;
  billFetchSupported: boolean;
  minAmount: number;
  maxAmount: number;
  status: 'ACTIVE' | 'INACTIVE';
  description: string;
  hasFullDetails: boolean;
  detailsSyncStatus: 'pending' | 'synced' | 'failed';
  detailsSyncedAtIso: string;
  lastApiStatus: string;
  rawBiller: Record<string, unknown>;
  syncStatus: 'synced' | 'failed';
  fetchedAtIso: string;
  updatedAt?: Timestamp | null;
}

export interface DbBbpsOperatorDetailDoc {
  opid: string;
  serviceCategory: 'fastag' | 'echallan';
  operatorName: string;
  serviceType: string;
  bbpsEnabled: boolean;
  billFetchSupported: boolean;
  allowManualAmount: boolean;
  minAmount: number;
  maxAmount: number;
  requiredParams: Array<{
    slot: 'number' | 'opt1' | 'opt2' | 'opt3' | 'opt4' | 'opt5' | 'opt6' | 'opt7' | 'opt8' | 'opt9' | 'opt10';
    name: string;
    label: string;
    placeholder: string;
    dataType: 'text' | 'number' | 'alphanumeric' | 'date';
    minLength: number;
    maxLength: number;
    regex: string;
    required: boolean;
  }>;
  paymentModes: string[];
  paymentChannels: string[];
  rawDetails: Record<string, unknown>;
  syncStatus: 'synced' | 'failed';
  fetchedAtIso: string;
  updatedAt?: Timestamp | null;
}

export interface DbBbpsCacheMetaDoc {
  metaId: 'global';
  totalCategories: number;
  totalFastagBillers: number;
  totalEchallanBillers: number;
  totalBillerDetails: number;
  lastSuccessfulSyncIso: string;
  lastSyncStatus: 'idle' | 'synced' | 'partial' | 'failed';
  apiCallsMade: number;
  failedSyncAttempts: number;
  lastErrorMessage: string;
  updatedBy: string;
  updatedAt?: Timestamp | null;
}

export interface DbBbpsApiStatDoc {
  metricKey:
    | 'fastag_biller_list'
    | 'fastag_biller_details'
    | 'echallan_biller_list'
    | 'echallan_biller_details'
    | 'live_bill_enquiry'
    | 'payment'
    | 'transaction_status';
  label: string;
  totalRequests: number;
  successCount: number;
  failedCount: number;
  lastRequestAtIso: string;
  lastStatus: 'idle' | 'SUCCESS' | 'FAILED' | 'ERROR';
  lastMessage: string;
  updatedAt?: Timestamp | null;
}

export interface DbBbpsSyncRunDoc {
  runId: string;
  syncType: 'initial_all' | 'missing_details' | 'individual_opid' | 'update_biller';
  serviceCategory: 'all' | 'fastag' | 'echallan';
  targetOpid: string;
  actorUid: string;
  actorEmail: string;
  status: 'completed' | 'partial' | 'failed';
  apiCallsMade: number;
  recordsSaved: number;
  recordsFailed: number;
  quotaRemaining: number;
  message: string;
  startedAtIso: string;
  completedAtIso: string;
  createdAt?: Timestamp | null;
}

function sanitizeFirestoreValue(val: unknown, depth = 0): unknown {
  if (depth > 4) return String(val ?? '');
  if (val === null || typeof val === 'boolean' || typeof val === 'string') return val;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (Array.isArray(val)) {
    return val
      .slice(0, 40)
      .filter((item) => item !== undefined)
      .map((item) => sanitizeFirestoreValue(item, depth + 1));
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>).slice(0, 60)) {
      if (v === undefined) continue;
      out[k] = sanitizeFirestoreValue(v, depth + 1);
    }
    return out;
  }
  return String(val ?? '');
}

function sanitizeFirestoreMap(raw: Record<string, unknown> | undefined | null, maxKeys = 55): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, unknown> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (count >= maxKeys) break;
    if (v === undefined) continue;
    const lower = k.toLowerCase();
    if (lower.includes('api_key') || lower.includes('apikey') || lower.includes('secret') || lower.includes('token')) {
      continue;
    }
    out[k] = sanitizeFirestoreValue(v, 1);
    count += 1;
  }
  return out;
}

function toSafeDocId(raw: string, fallback = 'item', maxLen = 64): string {
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/^_+|_+$/g, '').slice(0, maxLen);
  return clean || fallback;
}

function buildValidCategoryPayload(cat: Omit<DbBbpsCategoryDoc, 'updatedAt'>) {
  const nowIso = new Date().toISOString();
  const categoryId = toSafeDocId(cat.categoryId || cat.name, 'category', 80);
  return {
    categoryId,
    name: (cat.name || categoryId).trim().slice(0, 100) || categoryId,
    serviceCategory:
      cat.serviceCategory === 'fastag' || cat.serviceCategory === 'echallan'
        ? cat.serviceCategory
        : ('other' as const),
    billerCount: Math.max(0, Math.min(10000, Math.round(Number(cat.billerCount) || 0))),
    syncStatus:
      cat.syncStatus === 'partial' || cat.syncStatus === 'failed'
        ? cat.syncStatus
        : ('synced' as const),
    fetchedAtIso: (cat.fetchedAtIso || nowIso).slice(0, 40),
    updatedAt: serverTimestamp(),
  };
}

function buildValidBillerPayload(biller: Omit<DbBbpsBillerDoc, 'updatedAt'>) {
  const nowIso = new Date().toISOString();
  const opid = toSafeDocId(biller.opid, '0', 32);
  const hasFull = Boolean(biller.hasFullDetails);
  const detailsSyncStatus: 'pending' | 'synced' | 'failed' = hasFull
    ? 'synced'
    : biller.detailsSyncStatus === 'failed'
      ? 'failed'
      : 'pending';
  return {
    opid,
    serviceCategory: biller.serviceCategory === 'echallan' ? ('echallan' as const) : ('fastag' as const),
    operatorName: (biller.operatorName || `Biller ${opid}`).trim().slice(0, 160),
    serviceType: (biller.serviceType || 'BBPS').trim().slice(0, 80),
    bbpsEnabled: Boolean(biller.bbpsEnabled),
    billFetchSupported: Boolean(biller.billFetchSupported),
    minAmount: Math.max(0, Math.min(10000000, Number(biller.minAmount) || 0)),
    maxAmount: Math.max(0, Math.min(100000000, Number(biller.maxAmount) || 100000)),
    status: biller.status === 'INACTIVE' ? ('INACTIVE' as const) : ('ACTIVE' as const),
    description: String(biller.description || '').slice(0, 500),
    hasFullDetails: hasFull,
    detailsSyncStatus,
    detailsSyncedAtIso: (biller.detailsSyncedAtIso || '').slice(0, 40),
    lastApiStatus: String(biller.lastApiStatus || 'SUCCESS').slice(0, 80),
    rawBiller: sanitizeFirestoreMap(biller.rawBiller, 55),
    syncStatus: biller.syncStatus === 'failed' ? ('failed' as const) : ('synced' as const),
    fetchedAtIso: (biller.fetchedAtIso || nowIso).slice(0, 40),
    updatedAt: serverTimestamp(),
  };
}

function buildValidOperatorDetailPayload(detail: Omit<DbBbpsOperatorDetailDoc, 'updatedAt'>) {
  const nowIso = new Date().toISOString();
  const opid = toSafeDocId(detail.opid, '0', 32);
  const safeParams = (Array.isArray(detail.requiredParams) ? detail.requiredParams : [])
    .slice(0, 15)
    .map((p) => ({
      slot: p.slot || 'number',
      name: String(p.name || p.slot || 'number').slice(0, 60),
      label: String(p.label || 'Customer Number').slice(0, 140),
      placeholder: String(p.placeholder || '').slice(0, 160),
      dataType: p.dataType || 'text',
      minLength: Math.max(0, Math.min(200, Number(p.minLength) || 0)),
      maxLength: Math.max(1, Math.min(200, Number(p.maxLength) || 64)),
      regex: String(p.regex || '').slice(0, 200),
      required: Boolean(p.required),
    }));
  const safeModes = (Array.isArray(detail.paymentModes) ? detail.paymentModes : [])
    .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
    .slice(0, 30)
    .map((m) => m.trim().slice(0, 60));
  const safeChannels = (Array.isArray(detail.paymentChannels) ? detail.paymentChannels : [])
    .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
    .slice(0, 30)
    .map((c) => c.trim().slice(0, 60));

  return {
    opid,
    serviceCategory: detail.serviceCategory === 'echallan' ? ('echallan' as const) : ('fastag' as const),
    operatorName: (detail.operatorName || `Biller ${opid}`).trim().slice(0, 160),
    serviceType: (detail.serviceType || 'BBPS').trim().slice(0, 80),
    bbpsEnabled: Boolean(detail.bbpsEnabled),
    billFetchSupported: Boolean(detail.billFetchSupported),
    allowManualAmount: Boolean(detail.allowManualAmount),
    minAmount: Math.max(0, Math.min(10000000, Number(detail.minAmount) || 0)),
    maxAmount: Math.max(0, Math.min(100000000, Number(detail.maxAmount) || 100000)),
    requiredParams: safeParams,
    paymentModes: safeModes,
    paymentChannels: safeChannels,
    rawDetails: sanitizeFirestoreMap(detail.rawDetails, 75),
    syncStatus: detail.syncStatus === 'failed' ? ('failed' as const) : ('synced' as const),
    fetchedAtIso: (detail.fetchedAtIso || nowIso).slice(0, 40),
    updatedAt: serverTimestamp(),
  };
}

function buildValidApiStatPayload(stat: Omit<DbBbpsApiStatDoc, 'updatedAt'>) {
  return {
    metricKey: stat.metricKey,
    label: (stat.label || stat.metricKey).slice(0, 80),
    totalRequests: Math.max(0, Math.min(10000000, Math.round(Number(stat.totalRequests) || 0))),
    successCount: Math.max(0, Math.min(10000000, Math.round(Number(stat.successCount) || 0))),
    failedCount: Math.max(0, Math.min(10000000, Math.round(Number(stat.failedCount) || 0))),
    lastRequestAtIso: String(stat.lastRequestAtIso || '').slice(0, 40),
    lastStatus:
      stat.lastStatus === 'SUCCESS' || stat.lastStatus === 'FAILED' || stat.lastStatus === 'ERROR'
        ? stat.lastStatus
        : ('idle' as const),
    lastMessage: String(stat.lastMessage || '').slice(0, 300),
    updatedAt: serverTimestamp(),
  };
}

function buildValidSyncRunPayload(
  run: Omit<DbBbpsSyncRunDoc, 'createdAt'>,
  adminUid: string,
  adminEmail: string,
) {
  const runId = toSafeDocId(run.runId, makeId('SYNC'), 64);
  return {
    runId,
    syncType: run.syncType,
    serviceCategory: run.serviceCategory,
    targetOpid: String(run.targetOpid || '').slice(0, 32),
    actorUid: toSafeDocId(adminUid, 'admin', 128),
    actorEmail: (adminEmail || run.actorEmail || adminUid).slice(0, 120),
    status: run.status,
    apiCallsMade: Math.max(0, Math.min(1000, Math.round(Number(run.apiCallsMade) || 0))),
    recordsSaved: Math.max(0, Math.min(5000, Math.round(Number(run.recordsSaved) || 0))),
    recordsFailed: Math.max(0, Math.min(5000, Math.round(Number(run.recordsFailed) || 0))),
    quotaRemaining: Math.max(-1, Math.min(1000000, Math.round(Number(run.quotaRemaining) ?? -1))),
    message: String(run.message || '').slice(0, 400),
    startedAtIso: String(run.startedAtIso || new Date().toISOString()).slice(0, 40),
    completedAtIso: String(run.completedAtIso || new Date().toISOString()).slice(0, 40),
    createdAt: serverTimestamp(),
  };
}

export async function getCachedBbpsBillersFromDb(
  serviceCategory: 'fastag' | 'echallan',
): Promise<DbBbpsBillerDoc[]> {
  try {
    const q = query(
      collection(db, 'bbpsBillers'),
      where('serviceCategory', '==', serviceCategory),
      limit(300),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as DbBbpsBillerDoc)
      .filter((b) => b && b.status === 'ACTIVE')
      .sort((a, b) => (a.operatorName || '').localeCompare(b.operatorName || ''));
  } catch {
    return [];
  }
}

export async function getCachedBbpsOperatorDetailFromDb(
  opid: string,
): Promise<DbBbpsOperatorDetailDoc | null> {
  const cleanOpid = toSafeDocId(opid.trim(), '', 32);
  if (!cleanOpid) return null;
  try {
    const snap = await getDoc(doc(db, 'bbpsOperatorDetails', cleanOpid));
    if (!snap.exists()) return null;
    return snap.data() as DbBbpsOperatorDetailDoc;
  } catch {
    return null;
  }
}

export async function getAllPermanentBbpsCacheFromDb(): Promise<{
  categories: DbBbpsCategoryDoc[];
  billers: DbBbpsBillerDoc[];
  operatorDetails: Record<string, DbBbpsOperatorDetailDoc>;
  meta: DbBbpsCacheMetaDoc | null;
  apiStats: DbBbpsApiStatDoc[];
  syncHistory: DbBbpsSyncRunDoc[];
}> {
  const [catSnap, billerSnap, detailSnap, metaSnap, statsSnap, historySnap] = await Promise.all([
    getDocs(query(collection(db, 'bbpsCategories'), limit(200))).catch(() => null),
    getDocs(query(collection(db, 'bbpsBillers'), limit(400))).catch(() => null),
    getDocs(query(collection(db, 'bbpsOperatorDetails'), limit(400))).catch(() => null),
    getDoc(doc(db, 'bbpsCacheMeta', 'global')).catch(() => null),
    getDocs(query(collection(db, 'bbpsApiStats'), limit(20))).catch(() => null),
    getDocs(query(collection(db, 'bbpsSyncHistory'), limit(60))).catch(() => null),
  ]);

  const categories = catSnap
    ? catSnap.docs
        .map((d) => d.data() as DbBbpsCategoryDoc)
        .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
    : [];
  const billers = billerSnap
    ? billerSnap.docs
        .map((d) => {
          const b = d.data() as Partial<DbBbpsBillerDoc>;
          return {
            ...b,
            description: b.description || '',
            detailsSyncStatus: b.hasFullDetails
              ? 'synced'
              : b.detailsSyncStatus === 'failed'
                ? 'failed'
                : 'pending',
            lastApiStatus: b.lastApiStatus || 'SUCCESS',
          } as DbBbpsBillerDoc;
        })
        .sort((a, b) => {
          if (a.serviceCategory !== b.serviceCategory) {
            return a.serviceCategory.localeCompare(b.serviceCategory);
          }
          return (a.operatorName || '').localeCompare(b.operatorName || '');
        })
    : [];
  const operatorDetails: Record<string, DbBbpsOperatorDetailDoc> = {};
  if (detailSnap) {
    detailSnap.docs.forEach((d) => {
      const data = d.data() as DbBbpsOperatorDetailDoc;
      if (data?.opid) operatorDetails[data.opid] = data;
    });
  }
  const meta = metaSnap && metaSnap.exists() ? (metaSnap.data() as DbBbpsCacheMetaDoc) : null;
  const apiStats = statsSnap ? statsSnap.docs.map((d) => d.data() as DbBbpsApiStatDoc) : [];
  const syncHistory = historySnap
    ? historySnap.docs
        .map((d) => d.data() as DbBbpsSyncRunDoc)
        .sort((a, b) => (b.startedAtIso || '').localeCompare(a.startedAtIso || ''))
    : [];

  return { categories, billers, operatorDetails, meta, apiStats, syncHistory };
}

export interface FirestoreBbpsVerificationReport {
  verifiedAtIso: string;
  categoriesCount: number;
  billersCount: number;
  fastagBillersCount: number;
  echallanBillersCount: number;
  operatorDetailsCount: number;
  statusCounts: {
    synced: number;
    pending: number;
    failed: number;
  };
  verifiedDetailOpids: string[];
  readable: boolean;
}

export async function verifyPermanentBbpsFirestoreState(): Promise<FirestoreBbpsVerificationReport> {
  const [catSnap, billerSnap, detailSnap] = await Promise.all([
    getDocs(query(collection(db, 'bbpsCategories'), limit(200))),
    getDocs(query(collection(db, 'bbpsBillers'), limit(400))),
    getDocs(query(collection(db, 'bbpsOperatorDetails'), limit(400))),
  ]);

  const billers = billerSnap.docs.map((d) => d.data() as DbBbpsBillerDoc);
  const detailOpids = detailSnap.docs
    .map((d) => (d.data() as DbBbpsOperatorDetailDoc)?.opid)
    .filter((id): id is string => Boolean(id));
  const detailSet = new Set(detailOpids);

  let synced = 0;
  let pending = 0;
  let failed = 0;
  for (const b of billers) {
    if (b.hasFullDetails && detailSet.has(b.opid)) {
      synced += 1;
    } else if (b.detailsSyncStatus === 'failed') {
      failed += 1;
    } else {
      pending += 1;
    }
  }

  return {
    verifiedAtIso: new Date().toISOString(),
    categoriesCount: catSnap.size,
    billersCount: billers.length,
    fastagBillersCount: billers.filter((b) => b.serviceCategory === 'fastag').length,
    echallanBillersCount: billers.filter((b) => b.serviceCategory === 'echallan').length,
    operatorDetailsCount: detailOpids.length,
    statusCounts: { synced, pending, failed },
    verifiedDetailOpids: detailOpids.sort((a, b) => Number(a) - Number(b) || a.localeCompare(b)),
    readable: true,
  };
}

export async function adminPersistBbpsCacheSnapshotToDb(params: {
  categories: Array<Omit<DbBbpsCategoryDoc, 'updatedAt'>>;
  billers: Array<Omit<DbBbpsBillerDoc, 'updatedAt'>>;
  operatorDetails: Array<Omit<DbBbpsOperatorDetailDoc, 'updatedAt'>>;
  meta: {
    lastSuccessfulSyncIso: string;
    lastSyncStatus: 'idle' | 'synced' | 'partial' | 'failed';
    apiCallsMade: number;
    failedSyncAttempts: number;
    lastErrorMessage: string;
  };
  apiStats?: Array<Omit<DbBbpsApiStatDoc, 'updatedAt'>>;
  syncRun?: Omit<DbBbpsSyncRunDoc, 'createdAt'> | null;
  adminUid: string;
  adminEmail: string;
}): Promise<void> {
  const ops: Array<{ col: string; id: string; data: Record<string, unknown> }> = [];

  for (const cat of params.categories) {
    const payload = buildValidCategoryPayload(cat);
    ops.push({ col: 'bbpsCategories', id: payload.categoryId, data: payload });
  }
  for (const biller of params.billers) {
    const payload = buildValidBillerPayload(biller);
    ops.push({ col: 'bbpsBillers', id: payload.opid, data: payload });
  }
  for (const detail of params.operatorDetails) {
    const payload = buildValidOperatorDetailPayload(detail);
    ops.push({ col: 'bbpsOperatorDetails', id: payload.opid, data: payload });
  }
  for (const stat of params.apiStats || []) {
    const payload = buildValidApiStatPayload(stat);
    ops.push({ col: 'bbpsApiStats', id: payload.metricKey, data: payload });
  }

  const fastagCount = params.billers.filter((b) => b.serviceCategory === 'fastag').length;
  const echallanCount = params.billers.filter((b) => b.serviceCategory === 'echallan').length;
  ops.push({
    col: 'bbpsCacheMeta',
    id: 'global',
    data: {
      metaId: 'global',
      totalCategories: Math.min(5000, params.categories.length),
      totalFastagBillers: Math.min(5000, fastagCount),
      totalEchallanBillers: Math.min(5000, echallanCount),
      totalBillerDetails: Math.min(5000, params.operatorDetails.length),
      lastSuccessfulSyncIso: (params.meta.lastSuccessfulSyncIso || '').slice(0, 40),
      lastSyncStatus: params.meta.lastSyncStatus || 'synced',
      apiCallsMade: Math.max(0, Math.min(10000000, Math.round(params.meta.apiCallsMade || 0))),
      failedSyncAttempts: Math.max(0, Math.min(10000000, Math.round(params.meta.failedSyncAttempts || 0))),
      lastErrorMessage: (params.meta.lastErrorMessage || '').slice(0, 400),
      updatedBy: (params.adminEmail || params.adminUid).slice(0, 128),
      updatedAt: serverTimestamp(),
    },
  });

  if (params.syncRun) {
    const runPayload = buildValidSyncRunPayload(params.syncRun, params.adminUid, params.adminEmail);
    ops.push({ col: 'bbpsSyncHistory', id: runPayload.runId, data: runPayload });
  }

  const CHUNK_SIZE = 350;
  try {
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      const slice = ops.slice(i, i + CHUNK_SIZE);
      for (const op of slice) {
        batch.set(doc(db, op.col, op.id), op.data);
      }
      await batch.commit();
    }
    void writeAuditLog({
      actorUid: params.adminUid,
      actorEmail: params.adminEmail,
      action: 'SYNC_BBPS_PERMANENT_CACHE',
      targetType: 'bbpsCacheMeta',
      targetId: 'global',
      details: `Persisted ${params.categories.length} categories, ${params.billers.length} billers, and ${params.operatorDetails.length} operator details permanently.`,
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'bbpsCacheMeta/global');
  }
}

export async function adminPersistSingleBbpsBillerToDb(params: {
  biller: Omit<DbBbpsBillerDoc, 'updatedAt'>;
  detail: Omit<DbBbpsOperatorDetailDoc, 'updatedAt'>;
  counts: {
    totalCategories: number;
    fastagBillers: number;
    echallanBillers: number;
    totalBillerDetails: number;
  };
  meta: {
    lastSuccessfulSyncIso: string;
    lastSyncStatus: 'idle' | 'synced' | 'partial' | 'failed';
    apiCallsMade: number;
    failedSyncAttempts: number;
    lastErrorMessage: string;
  };
  apiStats?: Array<Omit<DbBbpsApiStatDoc, 'updatedAt'>>;
  syncRun?: Omit<DbBbpsSyncRunDoc, 'createdAt'> | null;
  adminUid: string;
  adminEmail: string;
}): Promise<void> {
  const billerPayload = buildValidBillerPayload(params.biller);
  const detailPayload = buildValidOperatorDetailPayload(params.detail);
  const metaPayload = {
    metaId: 'global' as const,
    totalCategories: Math.max(0, Math.min(5000, params.counts.totalCategories)),
    totalFastagBillers: Math.max(0, Math.min(5000, params.counts.fastagBillers)),
    totalEchallanBillers: Math.max(0, Math.min(5000, params.counts.echallanBillers)),
    totalBillerDetails: Math.max(0, Math.min(5000, params.counts.totalBillerDetails)),
    lastSuccessfulSyncIso: (params.meta.lastSuccessfulSyncIso || '').slice(0, 40),
    lastSyncStatus: params.meta.lastSyncStatus || 'synced',
    apiCallsMade: Math.max(0, Math.min(10000000, Math.round(params.meta.apiCallsMade || 0))),
    failedSyncAttempts: Math.max(0, Math.min(10000000, Math.round(params.meta.failedSyncAttempts || 0))),
    lastErrorMessage: (params.meta.lastErrorMessage || '').slice(0, 400),
    updatedBy: (params.adminEmail || params.adminUid).slice(0, 128),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'bbpsBillers', billerPayload.opid), billerPayload);
    batch.set(doc(db, 'bbpsOperatorDetails', detailPayload.opid), detailPayload);
    batch.set(doc(db, 'bbpsCacheMeta', 'global'), metaPayload);
    for (const stat of params.apiStats || []) {
      const sp = buildValidApiStatPayload(stat);
      batch.set(doc(db, 'bbpsApiStats', sp.metricKey), sp);
    }
    if (params.syncRun) {
      const rp = buildValidSyncRunPayload(params.syncRun, params.adminUid, params.adminEmail);
      batch.set(doc(db, 'bbpsSyncHistory', rp.runId), rp);
    }
    await batch.commit();

    void writeAuditLog({
      actorUid: params.adminUid,
      actorEmail: params.adminEmail,
      action: 'SYNC_BBPS_BILLER_DETAIL',
      targetType: 'bbpsOperatorDetails',
      targetId: detailPayload.opid,
      details: `Permanently cached VahanJankari OPID ${detailPayload.opid} (${detailPayload.operatorName})`,
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `bbpsOperatorDetails/${detailPayload.opid}`);
  }
}

export async function getPortalSettings(): Promise<PortalSettingsDoc> {
  const path = 'adminSettings/portal';
  try {
    const snap = await getDoc(doc(db, 'adminSettings', 'portal'));
    if (snap.exists()) {
      const raw = snap.data() as Partial<PortalSettingsDoc>;
      return {
        ...DEFAULT_PORTAL_SETTINGS,
        ...raw,
        partnerReportPrice:
          typeof raw.partnerReportPrice === 'number'
            ? raw.partnerReportPrice
            : DEFAULT_PORTAL_SETTINGS.partnerReportPrice,
        partnerRegistrationFee:
          typeof raw.partnerRegistrationFee === 'number'
            ? raw.partnerRegistrationFee
            : DEFAULT_PORTAL_SETTINGS.partnerRegistrationFee,
        fastagFetchingFee:
          typeof raw.fastagFetchingFee === 'number'
            ? raw.fastagFetchingFee
            : DEFAULT_PORTAL_SETTINGS.fastagFetchingFee,
        fastagPaymentFee:
          typeof raw.fastagPaymentFee === 'number'
            ? raw.fastagPaymentFee
            : DEFAULT_PORTAL_SETTINGS.fastagPaymentFee,
        echallanFetchingFee:
          typeof raw.echallanFetchingFee === 'number'
            ? raw.echallanFetchingFee
            : DEFAULT_PORTAL_SETTINGS.echallanFetchingFee,
        echallanPaymentFee:
          typeof raw.echallanPaymentFee === 'number'
            ? raw.echallanPaymentFee
            : DEFAULT_PORTAL_SETTINGS.echallanPaymentFee,
        echallanReportPrice:
          typeof raw.echallanReportPrice === 'number'
            ? raw.echallanReportPrice
            : DEFAULT_PORTAL_SETTINGS.echallanReportPrice,
      };
    }
    return DEFAULT_PORTAL_SETTINGS;
  } catch {
    return DEFAULT_PORTAL_SETTINGS;
  }
}

export async function savePortalSettings(
  settings: Omit<PortalSettingsDoc, 'updatedAt'>,
  adminUid: string,
  adminEmail: string,
): Promise<void> {
  const path = 'adminSettings/portal';
  const partnerReportPrice = Math.max(1, Math.min(10000, Number(settings.partnerReportPrice) || 20));
  const partnerRegistrationFee = Math.max(1, Math.min(50000, Number(settings.partnerRegistrationFee) || 255));
  const fastagFetchingFee = Math.max(0, Math.min(5000, Number(settings.fastagFetchingFee) || 0));
  const fastagPaymentFee = Math.max(0, Math.min(5000, Number(settings.fastagPaymentFee) || 0));
  const echallanFetchingFee = Math.max(0, Math.min(5000, Number(settings.echallanFetchingFee) || 0));
  const echallanPaymentFee = Math.max(0, Math.min(5000, Number(settings.echallanPaymentFee) || 0));
  const echallanReportPrice = Math.max(1, Math.min(5000, Number(settings.echallanReportPrice) || 10));

  try {
    await setDoc(doc(db, 'adminSettings', 'portal'), {
      reportPrice: Number(settings.reportPrice),
      partnerReportPrice,
      partnerRegistrationFee,
      fastagFetchingFee,
      fastagPaymentFee,
      echallanFetchingFee,
      echallanPaymentFee,
      echallanReportPrice,
      upiId: settings.upiId.trim().slice(0, 100),
      upiPayeeName: settings.upiPayeeName.trim().slice(0, 100),
      qrImageUrl: settings.qrImageUrl.trim().slice(0, 500),
      supportEmail: settings.supportEmail.trim().slice(0, 120),
      supportPhone: settings.supportPhone.trim().slice(0, 30),
      supportHours: settings.supportHours.trim().slice(0, 100),
      updatedBy: adminUid.slice(0, 128),
      updatedAt: serverTimestamp(),
    });

    await writeAuditLog({
      actorUid: adminUid,
      actorEmail: adminEmail,
      action: 'UPDATE_PORTAL_SETTINGS',
      targetType: 'adminSettings',
      targetId: 'portal',
      details: `Updated Normal RC/DL=₹${settings.reportPrice}, Partner RC/DL=₹${partnerReportPrice}, Partner Reg=₹${partnerRegistrationFee}, FASTag(fetch=₹${fastagFetchingFee},pay=₹${fastagPaymentFee}), eChallan(fetch=₹${echallanFetchingFee},report=₹${echallanReportPrice},pay=₹${echallanPaymentFee})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function logSearchHistory(params: {
  userId: string;
  serviceType: PortalServiceType;
  queryNumber: string;
  maskedSummary: string;
  mode: 'demo' | 'production';
  status: 'found' | 'not_found' | 'error';
}): Promise<void> {
  const searchId = makeId('SRC');
  const path = `searchHistory/${searchId}`;
  try {
    await setDoc(doc(db, 'searchHistory', searchId), {
      searchId,
      userId: params.userId,
      serviceType: params.serviceType,
      queryNumber: params.queryNumber.slice(0, 32),
      maskedSummary: params.maskedSummary.slice(0, 200),
      mode: params.mode,
      status: params.status,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function getUserSearchHistory(uid: string): Promise<SearchHistoryDoc[]> {
  const path = 'searchHistory';
  try {
    const q = query(
      collection(db, path),
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as SearchHistoryDoc);
  } catch {
    // Fallback without composite index if index is still building
    try {
      const q = query(collection(db, path), where('userId', '==', uid), limit(30));
      const snap = await getDocs(q);
      const list = snap.docs.map((d) => d.data() as SearchHistoryDoc);
      return list.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  }
}

export async function deleteSearchHistoryEntry(searchId: string): Promise<void> {
  const path = `searchHistory/${searchId}`;
  try {
    await deleteDoc(doc(db, 'searchHistory', searchId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function findDuplicateActiveOrder(
  uid: string,
  serviceType: PortalServiceType,
  queryNumber: string,
  dob: string,
): Promise<OrderDoc | null> {
  const orders = await getUserOrders(uid);
  const existing = orders.find(
    (o) =>
      o.serviceType === serviceType &&
      o.queryNumber === queryNumber &&
      o.dob === dob &&
      (o.status === 'awaiting_payment' || o.status === 'payment_pending' || o.status === 'approved'),
  );
  return existing || null;
}

export async function createOrderDoc(params: {
  orderId: string;
  userId: string;
  userPhone: string;
  userEmail: string;
  serviceType: PortalServiceType;
  queryNumber: string;
  dob: string;
  amount: number;
  mode: 'demo' | 'production';
  accountRole?: 'normal_user' | 'partner';
  partnerId?: string;
}): Promise<OrderDoc> {
  const path = `orders/${params.orderId}`;
  const accountRole = params.accountRole === 'partner' ? 'partner' : 'normal_user';
  const partnerId = accountRole === 'partner' ? (params.partnerId || '').slice(0, 32) : '';
  try {
    const orderRef = doc(db, 'orders', params.orderId);
    await setDoc(orderRef, {
      orderId: params.orderId,
      userId: params.userId,
      userPhone: params.userPhone.slice(0, 20),
      userEmail: params.userEmail.slice(0, 120),
      serviceType: params.serviceType,
      queryNumber: params.queryNumber.slice(0, 32),
      dob: params.dob.slice(0, 40),
      amount: params.amount,
      currency: 'INR',
      status: 'awaiting_payment',
      mode: params.mode,
      utr: '',
      screenshotUrl: '',
      reportId: '',
      adminNote: '',
      accountRole,
      partnerId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await writeAuditLog({
      actorUid: params.userId,
      actorEmail: params.userEmail || params.userPhone,
      action: 'CREATE_ORDER',
      targetType: 'order',
      targetId: params.orderId,
      details: `Created ${params.serviceType} order for ${params.queryNumber} (₹${params.amount}, role=${accountRole}${partnerId ? `, partner=${partnerId}` : ''})`,
    });

    const snap = await getDoc(orderRef);
    return snap.data() as OrderDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function uploadPaymentScreenshot(
  uid: string,
  orderId: string,
  file: File,
): Promise<string> {
  const ext = file.name.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'png';
  const storageRef = ref(storage, `payment-proofs/${uid}/${orderId}_${Date.now()}.${ext}`);
  await uploadBytes(storageRef, file, { contentType: file.type });
  return await getDownloadURL(storageRef);
}

export async function submitUtrForOrder(params: {
  order: OrderDoc;
  paymentId: string;
  utr: string;
  upiIdUsed: string;
  screenshotUrl: string;
  actorEmail: string;
  existingPayments?: PaymentDoc[];
}): Promise<void> {
  const cleanUtr = params.utr.trim().toUpperCase();

  // Duplicate UTR check against user's existing payments (reuse prefetched list when provided)
  const existingPayments = params.existingPayments ?? (await getUserPayments(params.order.userId));
  if (existingPayments.some((p) => p.utr.toUpperCase() === cleanUtr && p.orderId !== params.order.orderId)) {
    throw new Error('This UTR / transaction reference has already been submitted on another order.');
  }

  const orderPath = `orders/${params.order.orderId}`;
  const paymentPath = `payments/${params.paymentId}`;

  // Run order status update and payment record creation in parallel for fast checkout
  await Promise.all([
    updateDoc(doc(db, 'orders', params.order.orderId), {
      utr: cleanUtr,
      screenshotUrl: params.screenshotUrl.slice(0, 500),
      status: 'payment_pending',
      updatedAt: serverTimestamp(),
    }).catch((error) => handleFirestoreError(error, OperationType.UPDATE, orderPath)),
    setDoc(doc(db, 'payments', params.paymentId), {
      paymentId: params.paymentId,
      orderId: params.order.orderId,
      userId: params.order.userId,
      amount: params.order.amount,
      utr: cleanUtr,
      upiIdUsed: params.upiIdUsed.slice(0, 100),
      screenshotUrl: params.screenshotUrl.slice(0, 500),
      status: 'pending_verification',
      verifiedBy: '',
      rejectionReason: '',
      refundReference: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch((error) => handleFirestoreError(error, OperationType.CREATE, paymentPath)),
  ]);

  // Non-blocking audit log so customer sees confirmation immediately
  void writeAuditLog({
    actorUid: params.order.userId,
    actorEmail: params.actorEmail,
    action: 'SUBMIT_UPI_UTR',
    targetType: 'payment',
    targetId: params.paymentId,
    details: `Submitted UTR ${cleanUtr} for Order ${params.order.orderId} (pending manual verification)`,
  }).catch(() => {});
}

export async function getOrderById(orderId: string): Promise<OrderDoc | null> {
  const path = `orders/${orderId}`;
  try {
    const snap = await getDoc(doc(db, 'orders', orderId));
    return snap.exists() ? (snap.data() as OrderDoc) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getReportById(reportId: string): Promise<ReportDoc | null> {
  const path = `reports/${reportId}`;
  try {
    const snap = await getDoc(doc(db, 'reports', reportId));
    return snap.exists() ? (snap.data() as ReportDoc) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getUserOrders(uid: string): Promise<OrderDoc[]> {
  const path = 'orders';
  try {
    const q = query(collection(db, path), where('userId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as OrderDoc)
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getUserPayments(uid: string): Promise<PaymentDoc[]> {
  const path = 'payments';
  try {
    const q = query(collection(db, path), where('userId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as PaymentDoc)
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getUserReports(uid: string): Promise<ReportDoc[]> {
  const path = 'reports';
  try {
    const q = query(
      collection(db, path),
      where('userId', '==', uid),
      where('status', '==', 'unlocked'),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as ReportDoc)
      .sort((a, b) => (b.generatedAt?.toMillis() || 0) - (a.generatedAt?.toMillis() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function incrementReportDownload(reportId: string, currentCount: number): Promise<void> {
  const path = `reports/${reportId}`;
  try {
    await updateDoc(doc(db, 'reports', reportId), {
      downloadCount: currentCount + 1,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createSupportTicket(params: {
  userId: string;
  name: string;
  contact: string;
  orderId: string;
  subject: string;
  message: string;
}): Promise<string> {
  const ticketId = makeId('TKT');
  const path = `supportTickets/${ticketId}`;
  try {
    await setDoc(doc(db, 'supportTickets', ticketId), {
      ticketId,
      userId: params.userId,
      name: params.name.trim().slice(0, 100),
      contact: params.contact.trim().slice(0, 120),
      orderId: params.orderId.trim().slice(0, 64),
      subject: params.subject.trim().slice(0, 120),
      message: params.message.trim().slice(0, 1000),
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ticketId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function getUserSupportTickets(uid: string): Promise<SupportTicketDoc[]> {
  const path = 'supportTickets';
  try {
    const q = query(collection(db, path), where('userId', '==', uid), limit(25));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as SupportTicketDoc)
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ============================================================================
// Admin-Only Collection Queries & Verification Mutations
// ============================================================================
export async function adminListUsers(): Promise<UserProfileDoc[]> {
  const path = 'users';
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs
      .map((d) => d.data() as UserProfileDoc)
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminListOrders(): Promise<OrderDoc[]> {
  const path = 'orders';
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs
      .map((d) => d.data() as OrderDoc)
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminListPayments(): Promise<PaymentDoc[]> {
  const path = 'payments';
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs
      .map((d) => d.data() as PaymentDoc)
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminListReports(): Promise<ReportDoc[]> {
  const path = 'reports';
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs
      .map((d) => d.data() as ReportDoc)
      .sort((a, b) => (b.generatedAt?.toMillis() || 0) - (a.generatedAt?.toMillis() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminListSearchHistory(): Promise<SearchHistoryDoc[]> {
  const path = 'searchHistory';
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs
      .map((d) => d.data() as SearchHistoryDoc)
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminListAuditLogs(): Promise<AuditLogDoc[]> {
  const path = 'auditLogs';
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs
      .map((d) => d.data() as AuditLogDoc)
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminApprovePaymentAndUnlockReport(params: {
  order: OrderDoc;
  payment: PaymentDoc;
  reportId: string;
  reportData: Record<string, string | number | boolean | null>;
  mode: 'demo' | 'production';
  adminUid: string;
  adminEmail: string;
  adminNote: string;
}): Promise<void> {
  const reportPath = `reports/${params.reportId}`;
  const paymentPath = `payments/${params.payment.paymentId}`;
  const orderPath = `orders/${params.order.orderId}`;

  await setDoc(doc(db, 'reports', params.reportId), {
    reportId: params.reportId,
    orderId: params.order.orderId,
    userId: params.order.userId,
    serviceType: params.order.serviceType,
    queryNumber: params.order.queryNumber,
    mode: params.mode,
    status: 'unlocked',
    reportData: params.reportData,
    downloadCount: 0,
    generatedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }).catch((error) => handleFirestoreError(error, OperationType.CREATE, reportPath));

  await Promise.all([
    updateDoc(doc(db, 'payments', params.payment.paymentId), {
      status: 'verified',
      verifiedBy: params.adminEmail || params.adminUid,
      rejectionReason: '',
      updatedAt: serverTimestamp(),
    }).catch((error) => handleFirestoreError(error, OperationType.UPDATE, paymentPath)),
    updateDoc(doc(db, 'orders', params.order.orderId), {
      status: 'approved',
      reportId: params.reportId,
      adminNote:
        params.adminNote.trim().slice(0, 300) || 'Payment verified manually via bank/UPI statement.',
      updatedAt: serverTimestamp(),
    }).catch((error) => handleFirestoreError(error, OperationType.UPDATE, orderPath)),
  ]);

  void writeAuditLog({
    actorUid: params.adminUid,
    actorEmail: params.adminEmail,
    action: 'APPROVE_PAYMENT_UNLOCK_REPORT',
    targetType: 'order',
    targetId: params.order.orderId,
    details: `Verified UTR ${params.payment.utr} (₹${params.payment.amount}) and unlocked report ${params.reportId}`,
  }).catch(() => {});
}

export async function adminRejectPayment(params: {
  order: OrderDoc;
  payment: PaymentDoc;
  reason: string;
  adminUid: string;
  adminEmail: string;
}): Promise<void> {
  const reason = params.reason.trim().slice(0, 300) || 'UTR could not be matched in UPI statement.';
  try {
    await updateDoc(doc(db, 'payments', params.payment.paymentId), {
      status: 'rejected',
      verifiedBy: params.adminEmail || params.adminUid,
      rejectionReason: reason,
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'orders', params.order.orderId), {
      status: 'rejected',
      adminNote: reason,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid: params.adminUid,
      actorEmail: params.adminEmail,
      action: 'REJECT_PAYMENT',
      targetType: 'order',
      targetId: params.order.orderId,
      details: `Rejected UTR ${params.payment.utr}: ${reason}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `payments/${params.payment.paymentId}`);
  }
}

export async function adminMarkRefunded(params: {
  order: OrderDoc;
  payment: PaymentDoc;
  refundReference: string;
  adminUid: string;
  adminEmail: string;
}): Promise<void> {
  const refCode = params.refundReference.trim().slice(0, 64);
  try {
    await updateDoc(doc(db, 'payments', params.payment.paymentId), {
      status: 'refunded',
      verifiedBy: params.adminEmail || params.adminUid,
      refundReference: refCode,
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'orders', params.order.orderId), {
      status: 'refunded',
      adminNote: `Refunded — Ref: ${refCode}`,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid: params.adminUid,
      actorEmail: params.adminEmail,
      action: 'MARK_PAYMENT_REFUNDED',
      targetType: 'payment',
      targetId: params.payment.paymentId,
      details: `Logged refund ${refCode} for Order ${params.order.orderId}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `payments/${params.payment.paymentId}`);
  }
}

export async function adminUpdateUserStatus(
  targetUid: string,
  newStatus: 'active' | 'suspended',
  adminUid: string,
  adminEmail: string,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      status: newStatus,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid: adminUid,
      actorEmail: adminEmail,
      action: 'UPDATE_USER_STATUS',
      targetType: 'user',
      targetId: targetUid,
      details: `Changed user status to ${newStatus}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function adminUpdateReportStatus(
  reportId: string,
  newStatus: 'unlocked' | 'revoked',
  adminUid: string,
  adminEmail: string,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'reports', reportId), {
      status: newStatus,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid: adminUid,
      actorEmail: adminEmail,
      action: 'UPDATE_REPORT_STATUS',
      targetType: 'report',
      targetId: reportId,
      details: `Set report status to ${newStatus}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `reports/${reportId}`);
  }
}

// ============================================================================
// SEO Pages, Global SEO Settings & Blog CMS (Firestore Persistence)
// ============================================================================

export async function getSeoPagesMap(): Promise<Record<string, SeoPageConfig>> {
  const base: Record<string, SeoPageConfig> = Object.fromEntries(
    DEFAULT_SEO_PAGES.map((p) => [p.pageKey, p]),
  );
  try {
    const snap = await getDocs(query(collection(db, 'seoPages'), limit(100)));
    snap.docs.forEach((docSnap) => {
      const data = docSnap.data() as SeoPageConfig;
      if (data && data.pageKey) {
        const cleanPath = normalizeSeoPath(data.path || '/');
        base[data.pageKey] = {
          ...data,
          path: cleanPath,
          indexable: isPrivateRoute(cleanPath) ? false : Boolean(data.indexable),
        };
      }
    });
  } catch {
    // Gracefully fall back to default SEO config
  }
  return base;
}

export async function saveSeoPageOverride(
  page: SeoPageConfig,
  adminUid: string,
  adminEmail: string,
): Promise<SeoPageConfig> {
  const cleanPath = normalizeSeoPath(page.path);
  const safePageKey = page.pageKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const sanitized: SeoPageConfig = {
    pageKey: safePageKey,
    path: cleanPath.slice(0, 160),
    title: page.title.trim().slice(0, 120),
    description: page.description.trim().slice(0, 320),
    keywords: (page.keywords || '').trim().slice(0, 300),
    canonicalPath: (page.canonicalPath || cleanPath).trim().slice(0, 240),
    ogImage: (page.ogImage || '').trim().slice(0, 500),
    indexable: isPrivateRoute(cleanPath) ? false : Boolean(page.indexable),
    priority: (page.priority || '0.7').slice(0, 8),
    changefreq: page.changefreq || 'weekly',
    pageType: page.pageType || 'website',
  };

  try {
    await setDoc(doc(db, 'seoPages', safePageKey), {
      ...sanitized,
      updatedAt: serverTimestamp(),
    });
    void writeAuditLog({
      actorUid: adminUid,
      actorEmail: adminEmail,
      action: 'UPDATE_SEO_PAGE',
      targetType: 'seoPage',
      targetId: safePageKey,
      details: `Updated SEO metadata for ${sanitized.path} (indexable=${sanitized.indexable})`,
    }).catch(() => {});
    return sanitized;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `seoPages/${safePageKey}`);
  }
}

export async function getSeoGlobalSettings(): Promise<SeoGlobalSettings> {
  try {
    const snap = await getDoc(doc(db, 'seoSettings', 'global'));
    if (snap.exists()) {
      const data = snap.data() as Partial<SeoGlobalSettings>;
      return {
        ...DEFAULT_SEO_GLOBAL_SETTINGS,
        ...data,
      };
    }
  } catch {
    // Return defaults gracefully
  }
  return { ...DEFAULT_SEO_GLOBAL_SETTINGS };
}

export async function saveSeoGlobalSettings(
  settings: SeoGlobalSettings,
  adminUid: string,
  adminEmail: string,
): Promise<SeoGlobalSettings> {
  const sanitized: SeoGlobalSettings = {
    siteName: (settings.siteName || DEFAULT_SEO_GLOBAL_SETTINGS.siteName).trim().slice(0, 80),
    defaultOgImage: (settings.defaultOgImage || DEFAULT_SEO_GLOBAL_SETTINGS.defaultOgImage)
      .trim()
      .slice(0, 500),
    siteUrlOverride: (settings.siteUrlOverride || '').trim().slice(0, 200),
    googleSiteVerification: (settings.googleSiteVerification || '').trim().slice(0, 140),
    googleAnalyticsId: (settings.googleAnalyticsId || '').trim().toUpperCase().slice(0, 40),
    updatedBy: (adminEmail || adminUid).slice(0, 128),
  };

  try {
    await setDoc(doc(db, 'seoSettings', 'global'), {
      ...sanitized,
      updatedAt: serverTimestamp(),
    });
    void writeAuditLog({
      actorUid: adminUid,
      actorEmail: adminEmail,
      action: 'UPDATE_SEO_SETTINGS',
      targetType: 'seoSettings',
      targetId: 'global',
      details: `Updated global SEO/analytics configuration`,
    }).catch(() => {});
    return sanitized;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'seoSettings/global');
  }
}

export async function listPublishedBlogPosts(): Promise<BlogArticleRecord[]> {
  const bySlug = new Map<string, BlogArticleRecord>(
    DEFAULT_BLOG_ARTICLES.map((post) => [post.slug, post]),
  );
  try {
    const q = query(
      collection(db, 'blogPosts'),
      where('status', '==', 'published'),
      limit(100),
    );
    const snap = await getDocs(q);
    snap.docs.forEach((docSnap) => {
      const post = docSnap.data() as BlogArticleRecord;
      if (post && post.slug) {
        bySlug.set(post.slug, post);
      }
    });
  } catch {
    // Gracefully fall back to curated editorial guides
  }
  return Array.from(bySlug.values()).sort((a, b) =>
    (b.publishedAtIso || '').localeCompare(a.publishedAtIso || ''),
  );
}

export async function adminListAllBlogPosts(): Promise<BlogArticleRecord[]> {
  const bySlug = new Map<string, BlogArticleRecord>(
    DEFAULT_BLOG_ARTICLES.map((post) => [post.slug, post]),
  );
  try {
    const snap = await getDocs(query(collection(db, 'blogPosts'), limit(150)));
    snap.docs.forEach((docSnap) => {
      const post = docSnap.data() as BlogArticleRecord;
      if (post && post.slug) {
        bySlug.set(post.slug, post);
      }
    });
  } catch {
    // Gracefully return defaults
  }
  return Array.from(bySlug.values()).sort((a, b) =>
    (b.updatedAtIso || b.publishedAtIso || '').localeCompare(a.updatedAtIso || a.publishedAtIso || ''),
  );
}

export async function adminSaveBlogPost(
  article: Omit<BlogArticleRecord, 'articleId' | 'updatedAtIso'> & { articleId?: string },
  adminUid: string,
  adminEmail: string,
): Promise<BlogArticleRecord> {
  const cleanSlug = article.slug
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 140);
  if (cleanSlug.length < 3) {
    throw new Error('Article slug must be at least 3 URL-safe characters.');
  }
  const articleId = (article.articleId || makeId('POST')).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  const nowIso = new Date().toISOString();
  const wordCount = article.content.trim().split(/\s+/).filter(Boolean).length;
  const readingTime = Math.max(1, Math.min(60, Math.round(wordCount / 180) || article.readingTimeMinutes || 3));

  const cleanFaqs = (article.faqs || [])
    .filter((f) => f.question.trim() && f.answer.trim())
    .slice(0, 15)
    .map((f) => ({
      question: f.question.trim().slice(0, 220),
      answer: f.answer.trim().slice(0, 600),
    }));

  const payload: BlogArticleRecord = {
    articleId,
    slug: cleanSlug,
    title: article.title.trim().slice(0, 160),
    description: article.description.trim().slice(0, 320),
    content: article.content.trim().slice(0, 30000),
    featuredImage: (article.featuredImage || '').trim().slice(0, 500),
    featuredImageAlt: (article.featuredImageAlt || article.title).trim().slice(0, 200),
    keywords: (article.keywords || '').trim().slice(0, 300),
    category: (article.category || 'RC Verification').trim().slice(0, 60),
    author: (article.author || 'VahanJankari Editorial Desk').trim().slice(0, 80),
    readingTimeMinutes: readingTime,
    status: article.status === 'published' ? 'published' : 'draft',
    faqs: cleanFaqs,
    publishedAtIso: article.publishedAtIso || nowIso,
    updatedAtIso: nowIso,
  };

  try {
    await setDoc(doc(db, 'blogPosts', articleId), {
      ...payload,
      updatedAt: serverTimestamp(),
    });
    void writeAuditLog({
      actorUid: adminUid,
      actorEmail: adminEmail,
      action: 'SAVE_BLOG_POST',
      targetType: 'blogPost',
      targetId: articleId,
      details: `Saved article "${payload.title}" (${payload.status}) at /blog/${payload.slug}`,
    }).catch(() => {});
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `blogPosts/${articleId}`);
  }
}

export async function adminDeleteBlogPost(
  articleId: string,
  adminUid: string,
  adminEmail: string,
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'blogPosts', articleId));
    void writeAuditLog({
      actorUid: adminUid,
      actorEmail: adminEmail,
      action: 'DELETE_BLOG_POST',
      targetType: 'blogPost',
      targetId: articleId,
      details: `Deleted blog post ${articleId}`,
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `blogPosts/${articleId}`);
  }
}

// ============================================================================
// BBPS Transactions & Idempotent Fetch Fee Orders (eChallan & FASTag)
// ============================================================================
export type BbpsFeeStatusType =
  | 'none'
  | 'pending'
  | 'fetch_fee_collected'
  | 'payment_fee_applied'
  | 'failed'
  | 'refunded';

export interface BbpsFetchOrderDoc {
  fetchOrderId: string;
  userId: string;
  userEmail: string;
  serviceCategory: 'echallan' | 'fastag';
  opid: string;
  billerName: string;
  customerNumber: string;
  idempotencyKey: string;
  fetching_fee: number;
  fee_status: 'none' | 'pending' | 'fetch_fee_collected' | 'failed' | 'refunded';
  status: 'awaiting_payment' | 'payment_pending' | 'verified' | 'rejected' | 'refunded';
  utr: string;
  screenshotUrl: string;
  adminNote: string;
  refundReference: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface BbpsTransactionDoc {
  txId: string;
  kwikOrderId: string;
  userId: string;
  userEmail: string;
  serviceCategory: 'echallan' | 'fastag';
  opid: string;
  billerName: string;
  customerNumber: string;
  customerName: string;
  paramsJson: string;
  billAmount: number;
  original_bill_amount?: number;
  fetching_fee?: number;
  payment_service_fee?: number;
  serviceFee: number;
  final_payable_amount?: number;
  totalPayable: number;
  fee_status?: BbpsFeeStatusType;
  idempotencyKey?: string;
  fetchOrderId?: string;
  refundReference?: string;
  referenceId: string;
  portalPaymentStatus:
    | 'awaiting_payment'
    | 'payment_pending'
    | 'payment_verified'
    | 'payment_rejected'
    | 'refunded';
  utr: string;
  screenshotUrl: string;
  providerStatus: 'NOT_INITIATED' | 'PENDING' | 'SUCCESS' | 'FAILED';
  providerTxId: string;
  operatorRef: string;
  bbpsRefId: string;
  providerMessage: string;
  validationResponseJson: string;
  paymentResponseJson: string;
  statusResponseJson: string;
  environment: 'uat' | 'production';
  adminNote: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export async function createBbpsFetchOrderDoc(params: {
  fetchOrderId: string;
  userId: string;
  userEmail: string;
  serviceCategory: 'echallan' | 'fastag';
  opid: string;
  billerName: string;
  customerNumber: string;
  idempotencyKey: string;
  fetching_fee: number;
  reused?: boolean;
}): Promise<BbpsFetchOrderDoc> {
  const path = `bbpsFetchOrders/${params.fetchOrderId}`;
  const docRef = doc(db, 'bbpsFetchOrders', params.fetchOrderId);
  try {
    // Only probe getDoc first when reusing an existing server order; owner-scoped
    // `allow get` rules deny reads when the document does not exist yet (resource == null).
    if (params.reused) {
      try {
        const existingSnap = await getDoc(docRef);
        if (existingSnap.exists()) {
          return existingSnap.data() as BbpsFetchOrderDoc;
        }
      } catch {
        // Document not yet created in Firestore — proceed to create it below.
      }
    }

    const fallbackBillerName =
      params.serviceCategory === 'echallan' ? 'eChallan Biller' : 'FASTag Biller';
    const payload = {
      fetchOrderId: params.fetchOrderId,
      userId: params.userId,
      userEmail: params.userEmail.slice(0, 120),
      serviceCategory: params.serviceCategory,
      opid: params.opid.trim().slice(0, 32),
      billerName: (params.billerName.trim() || fallbackBillerName).slice(0, 160),
      customerNumber: params.customerNumber.trim().slice(0, 64),
      idempotencyKey: params.idempotencyKey.trim().slice(0, 80),
      fetching_fee: Number(params.fetching_fee),
      fee_status: 'pending' as const,
      status: 'awaiting_payment' as const,
      utr: '',
      screenshotUrl: '',
      adminNote: '',
      refundReference: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(docRef, payload);
      return { ...payload, createdAt: null, updatedAt: null };
    } catch (createErr) {
      // Handle idempotent race where the doc was already created for this user
      if (!params.reused) {
        try {
          const existingSnap = await getDoc(docRef);
          if (existingSnap.exists()) {
            return existingSnap.data() as BbpsFetchOrderDoc;
          }
        } catch {
          // Rethrow original create error below
        }
      }
      throw createErr;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function submitBbpsFetchOrderUtr(params: {
  fetchOrderId: string;
  utr: string;
  screenshotUrl: string;
  userUid: string;
  userEmail: string;
}): Promise<void> {
  const cleanUtr = params.utr.trim();
  const path = `bbpsFetchOrders/${params.fetchOrderId}`;
  try {
    await updateDoc(doc(db, 'bbpsFetchOrders', params.fetchOrderId), {
      utr: cleanUtr.slice(0, 40),
      screenshotUrl: (params.screenshotUrl || '').slice(0, 500),
      status: 'payment_pending',
      updatedAt: serverTimestamp(),
    });
    void writeAuditLog({
      actorUid: params.userUid,
      actorEmail: params.userEmail || params.userUid,
      action: 'SUBMIT_FETCH_FEE_UTR',
      targetType: 'bbpsFetchOrder',
      targetId: params.fetchOrderId,
      details: `Submitted UPI UTR ${cleanUtr} for eChallan fetching fee order ${params.fetchOrderId}`,
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function getUserBbpsFetchOrders(uid: string): Promise<BbpsFetchOrderDoc[]> {
  const path = 'bbpsFetchOrders';
  try {
    const q = query(collection(db, path), where('userId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as BbpsFetchOrderDoc)
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminListBbpsFetchOrders(): Promise<BbpsFetchOrderDoc[]> {
  const path = 'bbpsFetchOrders';
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs
      .map((d) => d.data() as BbpsFetchOrderDoc)
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminUpdateBbpsFetchOrder(params: {
  fetchOrderId: string;
  status: 'verified' | 'rejected' | 'refunded';
  adminNote?: string;
  refundReference?: string;
  adminUid: string;
  adminEmail: string;
}): Promise<void> {
  const path = `bbpsFetchOrders/${params.fetchOrderId}`;
  const feeStatus: BbpsFetchOrderDoc['fee_status'] =
    params.status === 'verified'
      ? 'fetch_fee_collected'
      : params.status === 'refunded'
        ? 'refunded'
        : 'failed';

  try {
    await updateDoc(doc(db, 'bbpsFetchOrders', params.fetchOrderId), {
      status: params.status,
      fee_status: feeStatus,
      adminNote: (params.adminNote || '').trim().slice(0, 300),
      refundReference: (params.refundReference || '').trim().slice(0, 64),
      updatedAt: serverTimestamp(),
    });
    void writeAuditLog({
      actorUid: params.adminUid,
      actorEmail: params.adminEmail,
      action: `BBPS_FETCH_ORDER_${params.status.toUpperCase()}`,
      targetType: 'bbpsFetchOrder',
      targetId: params.fetchOrderId,
      details: `Updated fetch fee order ${params.fetchOrderId} -> status=${params.status}, fee_status=${feeStatus}`,
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createBbpsTransactionDoc(params: {
  txId: string;
  userId: string;
  userEmail: string;
  serviceCategory: 'echallan' | 'fastag';
  opid: string;
  billerName: string;
  customerNumber: string;
  customerName?: string;
  mappedParams: Record<string, string>;
  original_bill_amount: number;
  fetching_fee: number;
  payment_service_fee: number;
  final_payable_amount: number;
  fee_status: BbpsFeeStatusType;
  idempotencyKey: string;
  fetchOrderId?: string;
  referenceId?: string;
  validationResponse?: Record<string, unknown> | null;
  environment: 'uat' | 'production';
  reused?: boolean;
}): Promise<BbpsTransactionDoc> {
  const txId = params.txId.trim().slice(0, 64);
  const path = `bbpsTransactions/${txId}`;
  const docRef = doc(db, 'bbpsTransactions', txId);

  try {
    // Only probe getDoc first when reusing an existing server quote; owner-scoped
    // `allow get` rules deny reads when the document does not exist yet (resource == null).
    if (params.reused) {
      try {
        const existingSnap = await getDoc(docRef);
        if (existingSnap.exists()) {
          return existingSnap.data() as BbpsTransactionDoc;
        }
      } catch {
        // Document not yet created in Firestore — proceed to create it below.
      }
    }

    const billAmount = Number(params.original_bill_amount);
    const paymentServiceFee = Number(params.payment_service_fee);
    const fetchingFee = Number(params.fetching_fee);
    const finalPayable = Number(params.final_payable_amount);
    const fallbackBillerName =
      params.serviceCategory === 'echallan' ? 'eChallan Biller' : 'FASTag Biller';

    const payload = {
      txId,
      kwikOrderId: '',
      userId: params.userId,
      userEmail: params.userEmail.slice(0, 120),
      serviceCategory: params.serviceCategory,
      opid: params.opid.trim().slice(0, 32),
      billerName: (params.billerName.trim() || fallbackBillerName).slice(0, 160),
      customerNumber: params.customerNumber.trim().slice(0, 64),
      customerName: (params.customerName || '').trim().slice(0, 120),
      paramsJson: JSON.stringify(params.mappedParams || {}).slice(0, 2000),
      billAmount,
      original_bill_amount: billAmount,
      fetching_fee: fetchingFee,
      payment_service_fee: paymentServiceFee,
      serviceFee: paymentServiceFee,
      final_payable_amount: finalPayable,
      totalPayable: finalPayable,
      fee_status: params.fee_status,
      idempotencyKey: params.idempotencyKey.trim().slice(0, 80),
      fetchOrderId: (params.fetchOrderId || '').trim().slice(0, 64),
      refundReference: '',
      referenceId: (params.referenceId || '').trim().slice(0, 120),
      portalPaymentStatus: 'awaiting_payment' as const,
      utr: '',
      screenshotUrl: '',
      providerStatus: 'NOT_INITIATED' as const,
      providerTxId: '',
      operatorRef: '',
      bbpsRefId: '',
      providerMessage: 'Awaiting customer UPI payment & UTR verification.',
      validationResponseJson: params.validationResponse
        ? JSON.stringify(params.validationResponse).slice(0, 11800)
        : '',
      paymentResponseJson: '',
      statusResponseJson: '',
      environment: params.environment,
      adminNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(docRef, payload);
      return { ...payload, createdAt: null, updatedAt: null };
    } catch (createErr) {
      if (!params.reused) {
        try {
          const existingSnap = await getDoc(docRef);
          if (existingSnap.exists()) {
            return existingSnap.data() as BbpsTransactionDoc;
          }
        } catch {
          // Rethrow original create error below
        }
      }
      throw createErr;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function submitBbpsTransactionUtr(params: {
  txId: string;
  utr: string;
  screenshotUrl: string;
  userUid: string;
  userEmail: string;
}): Promise<void> {
  const cleanUtr = params.utr.trim();
  const path = `bbpsTransactions/${params.txId}`;
  try {
    await updateDoc(doc(db, 'bbpsTransactions', params.txId), {
      utr: cleanUtr.slice(0, 40),
      screenshotUrl: (params.screenshotUrl || '').slice(0, 500),
      portalPaymentStatus: 'payment_pending',
      updatedAt: serverTimestamp(),
    });
    void writeAuditLog({
      actorUid: params.userUid,
      actorEmail: params.userEmail || params.userUid,
      action: 'SUBMIT_BBPS_UTR',
      targetType: 'bbpsTransaction',
      targetId: params.txId,
      details: `Submitted UPI UTR ${cleanUtr} for BBPS transaction ${params.txId}`,
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function getUserBbpsTransactions(uid: string): Promise<BbpsTransactionDoc[]> {
  const path = 'bbpsTransactions';
  try {
    const q = query(collection(db, path), where('userId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as BbpsTransactionDoc)
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminListBbpsTransactions(): Promise<BbpsTransactionDoc[]> {
  const path = 'bbpsTransactions';
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs
      .map((d) => d.data() as BbpsTransactionDoc)
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminRecordBbpsPaymentResult(params: {
  txId: string;
  kwikOrderId: string;
  providerStatus: 'PENDING' | 'SUCCESS' | 'FAILED';
  providerTxId: string;
  operatorRef: string;
  bbpsRefId: string;
  providerMessage: string;
  paymentResponse: Record<string, unknown>;
  adminUid: string;
  adminEmail: string;
  adminNote?: string;
  paymentServiceFee?: number;
  fetchingFee?: number;
}): Promise<void> {
  const path = `bbpsTransactions/${params.txId}`;
  const feeStatus: BbpsFeeStatusType =
    params.providerStatus === 'FAILED'
      ? 'failed'
      : params.providerStatus === 'PENDING'
        ? 'pending'
        : (params.paymentServiceFee || 0) > 0
          ? 'payment_fee_applied'
          : (params.fetchingFee || 0) > 0
            ? 'fetch_fee_collected'
            : 'none';
  try {
    await updateDoc(doc(db, 'bbpsTransactions', params.txId), {
      portalPaymentStatus: 'payment_verified',
      providerStatus: params.providerStatus,
      fee_status: feeStatus,
      kwikOrderId: params.kwikOrderId.slice(0, 64),
      providerTxId: params.providerTxId.slice(0, 100),
      operatorRef: params.operatorRef.slice(0, 100),
      bbpsRefId: params.bbpsRefId.slice(0, 100),
      providerMessage: params.providerMessage.slice(0, 400),
      paymentResponseJson: JSON.stringify(params.paymentResponse || {}).slice(0, 11800),
      adminNote: (params.adminNote || '').slice(0, 300),
      updatedAt: serverTimestamp(),
    });
    void writeAuditLog({
      actorUid: params.adminUid,
      actorEmail: params.adminEmail,
      action: 'EXECUTE_BBPS_PAYMENT',
      targetType: 'bbpsTransaction',
      targetId: params.txId,
      details: `Executed VahanJankari BBPS order ${params.kwikOrderId} -> status=${params.providerStatus}, fee_status=${feeStatus}`,
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminRecordBbpsStatusCheck(params: {
  txId: string;
  providerStatus: 'PENDING' | 'SUCCESS' | 'FAILED';
  providerTxId: string;
  operatorRef: string;
  bbpsRefId: string;
  providerMessage: string;
  statusResponse: Record<string, unknown>;
  adminUid: string;
  adminEmail: string;
  paymentServiceFee?: number;
  fetchingFee?: number;
}): Promise<void> {
  const path = `bbpsTransactions/${params.txId}`;
  const feeStatus: BbpsFeeStatusType =
    params.providerStatus === 'FAILED'
      ? 'failed'
      : params.providerStatus === 'PENDING'
        ? 'pending'
        : (params.paymentServiceFee || 0) > 0
          ? 'payment_fee_applied'
          : (params.fetchingFee || 0) > 0
            ? 'fetch_fee_collected'
            : 'none';
  try {
    await updateDoc(doc(db, 'bbpsTransactions', params.txId), {
      providerStatus: params.providerStatus,
      fee_status: feeStatus,
      providerTxId: params.providerTxId.slice(0, 100),
      operatorRef: params.operatorRef.slice(0, 100),
      bbpsRefId: params.bbpsRefId.slice(0, 100),
      providerMessage: params.providerMessage.slice(0, 400),
      statusResponseJson: JSON.stringify(params.statusResponse || {}).slice(0, 11800),
      updatedAt: serverTimestamp(),
    });
    void writeAuditLog({
      actorUid: params.adminUid,
      actorEmail: params.adminEmail,
      action: 'CHECK_BBPS_STATUS',
      targetType: 'bbpsTransaction',
      targetId: params.txId,
      details: `Verified VahanJankari BBPS status for ${params.txId} -> ${params.providerStatus}`,
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminRejectBbpsTransaction(params: {
  txId: string;
  reason: string;
  adminUid: string;
  adminEmail: string;
}): Promise<void> {
  const path = `bbpsTransactions/${params.txId}`;
  try {
    await updateDoc(doc(db, 'bbpsTransactions', params.txId), {
      portalPaymentStatus: 'payment_rejected',
      fee_status: 'failed',
      adminNote: params.reason.trim().slice(0, 300),
      updatedAt: serverTimestamp(),
    });
    void writeAuditLog({
      actorUid: params.adminUid,
      actorEmail: params.adminEmail,
      action: 'REJECT_BBPS_PAYMENT',
      targetType: 'bbpsTransaction',
      targetId: params.txId,
      details: `Rejected BBPS UTR payment: ${params.reason.slice(0, 160)}`,
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminRefundBbpsTransaction(params: {
  txId: string;
  refundReference: string;
  adminNote: string;
  adminUid: string;
  adminEmail: string;
}): Promise<void> {
  const path = `bbpsTransactions/${params.txId}`;
  try {
    await updateDoc(doc(db, 'bbpsTransactions', params.txId), {
      portalPaymentStatus: 'refunded',
      fee_status: 'refunded',
      refundReference: params.refundReference.trim().slice(0, 64),
      adminNote: params.adminNote.trim().slice(0, 300),
      updatedAt: serverTimestamp(),
    });
    void writeAuditLog({
      actorUid: params.adminUid,
      actorEmail: params.adminEmail,
      action: 'REFUND_BBPS_PAYMENT',
      targetType: 'bbpsTransaction',
      targetId: params.txId,
      details: `Refunded BBPS transaction ${params.txId}, ref=${params.refundReference.slice(0, 64)}`,
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}




import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getKwikApiEnvConfig } from '../api/_env.ts';

export type BbpsServiceCategory = 'echallan' | 'fastag';
export type KwikApiEnvironment = 'uat' | 'production';
export type BbpsTxStatus = 'SUCCESS' | 'PENDING' | 'FAILED';

export type BbpsApiMetricKey =
  | 'fastag_biller_list'
  | 'fastag_biller_details'
  | 'echallan_biller_list'
  | 'echallan_biller_details'
  | 'live_bill_enquiry'
  | 'payment'
  | 'transaction_status';

export const BBPS_PORTAL_SERVICE_FEE_INR = 5;

const API_METRIC_ORDER: Array<{ key: BbpsApiMetricKey; label: string }> = [
  { key: 'fastag_biller_list', label: 'FASTag Biller List' },
  { key: 'fastag_biller_details', label: 'FASTag Biller Details' },
  { key: 'echallan_biller_list', label: 'eChallan Biller List' },
  { key: 'echallan_biller_details', label: 'eChallan Biller Details' },
  { key: 'live_bill_enquiry', label: 'Live Bill Enquiry' },
  { key: 'payment', label: 'Live BBPS Payment' },
  { key: 'transaction_status', label: 'Transaction Status Check' },
];

export interface BbpsApiStatRecord {
  metricKey: BbpsApiMetricKey;
  label: string;
  totalRequests: number;
  successCount: number;
  failedCount: number;
  lastRequestAtIso: string;
  lastStatus: 'idle' | 'SUCCESS' | 'FAILED' | 'ERROR';
  lastMessage: string;
}

export interface BbpsQuotaInfo {
  limit: number | null;
  used: number | null;
  remaining: number | null;
  observedAtIso: string;
}

export interface BbpsSyncRunRecord {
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
  quotaRemaining: number; // -1 when unknown
  message: string;
  startedAtIso: string;
  completedAtIso: string;
}

export interface BbpsActiveSyncState {
  inProgress: boolean;
  syncType: string;
  startedAtIso: string;
  progressMessage: string;
}

export interface BbpsCategorySummary {
  name: string;
  billerCount: number;
  matchesEchallan: boolean;
  matchesFastag: boolean;
}

export interface BbpsBillerItem {
  opid: string;
  operatorName: string;
  serviceType: string;
  bbpsEnabled: boolean;
  billFetchSupported: boolean;
  minAmount: number;
  maxAmount: number;
  status: string;
}

export interface BbpsRequiredParam {
  slot:
    | 'number'
    | 'opt1'
    | 'opt2'
    | 'opt3'
    | 'opt4'
    | 'opt5'
    | 'opt6'
    | 'opt7'
    | 'opt8'
    | 'opt9'
    | 'opt10';
  name: string;
  label: string;
  placeholder: string;
  dataType: 'text' | 'number' | 'alphanumeric' | 'date';
  minLength: number;
  maxLength: number;
  regex: string;
  required: boolean;
}

export interface BbpsOperatorDetails {
  opid: string;
  operatorName: string;
  serviceType: string;
  bbpsEnabled: boolean;
  billFetchSupported: boolean;
  minAmount: number;
  maxAmount: number;
  allowManualAmount: boolean;
  requiredParams: BbpsRequiredParam[];
  paymentModes?: string[];
  paymentChannels?: string[];
  rawDetails: Record<string, unknown>;
}

export interface PermanentCategoryRecord {
  categoryId: string;
  name: string;
  serviceCategory: 'fastag' | 'echallan' | 'other';
  billerCount: number;
  syncStatus: 'synced' | 'partial' | 'failed';
  fetchedAtIso: string;
}

export interface PermanentBillerRecord extends BbpsBillerItem {
  serviceCategory: BbpsServiceCategory;
  status: 'ACTIVE' | 'INACTIVE';
  description: string;
  hasFullDetails: boolean;
  detailsSyncStatus: 'pending' | 'synced' | 'failed';
  detailsSyncedAtIso: string;
  lastApiStatus: string;
  rawBiller: Record<string, unknown>;
  syncStatus: 'synced' | 'failed';
  fetchedAtIso: string;
}

export interface PermanentOperatorDetailRecord extends BbpsOperatorDetails {
  serviceCategory: BbpsServiceCategory;
  paymentModes: string[];
  paymentChannels: string[];
  syncStatus: 'synced' | 'failed';
  fetchedAtIso: string;
}

export interface PermanentCacheMeta {
  lastSuccessfulSyncIso: string;
  lastSyncStatus: 'idle' | 'synced' | 'partial' | 'failed';
  apiCallsMade: number;
  failedSyncAttempts: number;
  lastErrorMessage: string;
}

export interface PermanentCacheSnapshot {
  environment: KwikApiEnvironment;
  configured: boolean;
  categories: PermanentCategoryRecord[];
  billers: PermanentBillerRecord[];
  operatorDetails: Record<string, PermanentOperatorDetailRecord>;
  counts: {
    totalCategories: number;
    totalBillers: number;
    fastagBillers: number;
    echallanBillers: number;
    totalBillerDetails: number;
    missingFastagDetails: number;
    missingEchallanDetails: number;
    totalMissingDetails: number;
  };
  meta: PermanentCacheMeta;
  apiStats: BbpsApiStatRecord[];
  syncHistory: BbpsSyncRunRecord[];
  quotaInfo: BbpsQuotaInfo;
  activeSync: BbpsActiveSyncState;
  expectedCalls: {
    initialAllBillers: number;
    allMissingDetails: number;
    fastagMissingDetails: number;
    echallanMissingDetails: number;
    individualOpid: number;
  };
}

export interface BbpsValidationResult {
  valid: boolean;
  providerStatus: BbpsTxStatus;
  opid: string;
  validationOrderId: string;
  referenceId: string;
  customerName: string;
  billNumber: string;
  billDate: string;
  dueDate: string;
  dueAmount: number;
  billPeriod: string;
  statusMessage: string;
  additionalDetails: Record<string, string>;
  rawResponse: Record<string, unknown>;
  environment: KwikApiEnvironment;
  manualFallbackAllowed?: boolean;
  noBillFound?: boolean;
  providerErrorCode?: string;
}

export interface BbpsPaymentResult {
  providerStatus: BbpsTxStatus;
  kwikOrderId: string;
  providerTxId: string;
  operatorRef: string;
  bbpsRefId: string;
  opid: string;
  amount: number;
  message: string;
  rawResponse: Record<string, unknown>;
  environment: KwikApiEnvironment;
}

export interface BbpsStatusResult {
  providerStatus: BbpsTxStatus;
  kwikOrderId: string;
  providerTxId: string;
  operatorRef: string;
  bbpsRefId: string;
  amount: number;
  message: string;
  rawResponse: Record<string, unknown>;
  environment: KwikApiEnvironment;
}

export interface KwikApiCallLog {
  id: string;
  timestamp: string;
  environment: KwikApiEnvironment;
  action: 'categories' | 'billers' | 'operatorFetch' | 'validation' | 'payment' | 'status';
  service: string;
  opid: string;
  orderId: string;
  providerStatus: string;
  httpStatus: number;
  charged: boolean;
  cached: boolean;
  durationMs: number;
  message: string;
}

const MAX_CALL_LOGS = 120;
const MAX_SYNC_HISTORY = 100;
const DISK_CACHE_PATH = process.env.VERCEL
  ? path.join('/tmp', 'vahanjankari-uploads', 'kwikapi-bbps-cache.json')
  : path.resolve(process.cwd(), 'uploads', 'kwikapi-bbps-cache.json');

// Permanent database-backed local mirror (NO TTL expiry, NO background sync, NO public auto-fetch)
const permanentCategories = new Map<string, PermanentCategoryRecord>();
const permanentBillers = new Map<string, PermanentBillerRecord>();
const permanentOperatorDetails = new Map<string, PermanentOperatorDetailRecord>();
const permanentMeta: PermanentCacheMeta = {
  lastSuccessfulSyncIso: '',
  lastSyncStatus: 'idle',
  apiCallsMade: 0,
  failedSyncAttempts: 0,
  lastErrorMessage: '',
};
const apiStatsMap = new Map<BbpsApiMetricKey, BbpsApiStatRecord>();
const syncHistoryList: BbpsSyncRunRecord[] = [];
const quotaInfo: BbpsQuotaInfo = {
  limit: null,
  used: null,
  remaining: null,
  observedAtIso: '',
};
const activeSyncState: BbpsActiveSyncState = {
  inProgress: false,
  syncType: '',
  startedAtIso: '',
  progressMessage: '',
};
const kwikCallLogs: KwikApiCallLog[] = [];

function initDefaultApiStats(): void {
  for (const item of API_METRIC_ORDER) {
    if (!apiStatsMap.has(item.key)) {
      apiStatsMap.set(item.key, {
        metricKey: item.key,
        label: item.label,
        totalRequests: 0,
        successCount: 0,
        failedCount: 0,
        lastRequestAtIso: '',
        lastStatus: 'idle',
        lastMessage: '',
      });
    }
  }
}

initDefaultApiStats();

function recordApiStat(
  metricKey: BbpsApiMetricKey,
  outcome: 'SUCCESS' | 'FAILED' | 'ERROR',
  message: string,
): void {
  initDefaultApiStats();
  const stat = apiStatsMap.get(metricKey)!;
  stat.totalRequests += 1;
  if (outcome === 'SUCCESS') {
    stat.successCount += 1;
  } else {
    stat.failedCount += 1;
  }
  stat.lastRequestAtIso = new Date().toISOString();
  stat.lastStatus = outcome;
  stat.lastMessage = message.slice(0, 280);
  saveDiskCache();
}

function captureQuotaFromResponse(json: Record<string, unknown>): void {
  const candidates = [
    json.rate_limit,
    json.response && typeof json.response === 'object'
      ? (json.response as Record<string, unknown>).rate_limit
      : null,
    json.data && typeof json.data === 'object'
      ? (json.data as Record<string, unknown>).rate_limit
      : null,
  ];
  for (const rl of candidates) {
    if (!rl || typeof rl !== 'object' || Array.isArray(rl)) continue;
    const obj = rl as Record<string, unknown>;
    const limit = pickNumber(obj, ['limit', 'daily_limit', 'max'], -1);
    const used = pickNumber(obj, ['used', 'count'], -1);
    const remaining = pickNumber(obj, ['remaining', 'left'], -1);
    if (limit >= 0 || remaining >= 0 || used >= 0) {
      quotaInfo.limit = limit >= 0 ? limit : quotaInfo.limit;
      quotaInfo.used = used >= 0 ? used : quotaInfo.used;
      quotaInfo.remaining =
        remaining >= 0
          ? remaining
          : limit >= 0 && used >= 0
            ? Math.max(0, limit - used)
            : quotaInfo.remaining;
      quotaInfo.observedAtIso = new Date().toISOString();
      return;
    }
  }
}

function pushSyncHistory(run: BbpsSyncRunRecord): void {
  syncHistoryList.unshift(run);
  if (syncHistoryList.length > MAX_SYNC_HISTORY) {
    syncHistoryList.length = MAX_SYNC_HISTORY;
  }
  saveDiskCache();
}

function makeRunId(): string {
  return `SYNC-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function toSafeCategoryId(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || 'other';
}

function classifyServiceCategory(
  serviceType: string,
  fallback: BbpsServiceCategory = 'fastag',
): BbpsServiceCategory {
  if (matchesServiceFilter(serviceType, 'eChallan')) return 'echallan';
  if (matchesServiceFilter(serviceType, 'FASTag')) return 'fastag';
  return fallback;
}

function classifyCategoryBucket(name: string): 'fastag' | 'echallan' | 'other' {
  if (matchesServiceFilter(name, 'eChallan')) return 'echallan';
  if (matchesServiceFilter(name, 'FASTag')) return 'fastag';
  return 'other';
}

function extractPaymentModes(root: Record<string, unknown>): string[] {
  const raw = root.biller_payment_modes || root.payment_modes || root.paymentModes;
  if (!Array.isArray(raw)) return [];
  const modes: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      modes.push(item.trim().slice(0, 60));
    } else if (item && typeof item === 'object') {
      const name = pickString(
        item as Record<string, unknown>,
        ['paymentMode', 'payment_mode', 'mode', 'name'],
        '',
      );
      if (name) modes.push(name.slice(0, 60));
    }
    if (modes.length >= 25) break;
  }
  return Array.from(new Set(modes));
}

function extractPaymentChannels(root: Record<string, unknown>): string[] {
  const raw = root.payment_channel_info || root.payment_channels || root.paymentChannels;
  if (!Array.isArray(raw)) return [];
  const channels: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      channels.push(item.trim().slice(0, 60));
    } else if (item && typeof item === 'object') {
      const name = pickString(
        item as Record<string, unknown>,
        ['paymentChannelName', 'payment_channel', 'channel', 'name'],
        '',
      );
      if (name) channels.push(name.slice(0, 60));
    }
    if (channels.length >= 25) break;
  }
  return Array.from(new Set(channels));
}

function getCachedBillersForService(serviceFilter: string): PermanentBillerRecord[] {
  const list: PermanentBillerRecord[] = [];
  for (const biller of permanentBillers.values()) {
    if (biller.status !== 'ACTIVE') continue;
    if (
      matchesServiceFilter(biller.serviceType, serviceFilter) ||
      matchesServiceFilter(biller.serviceCategory, serviceFilter)
    ) {
      list.push(biller);
    }
  }
  return list.sort((a, b) => a.operatorName.localeCompare(b.operatorName));
}

function isDailyRateLimitMessage(msg: string): boolean {
  return /daily\s+api\s+limit|rate\s+limit|too\s+many\s+requests|limit\s+reached/i.test(msg);
}

function upsertPermanentCategory(rec: PermanentCategoryRecord): void {
  const existing = permanentCategories.get(rec.categoryId);
  permanentCategories.set(rec.categoryId, {
    ...existing,
    ...rec,
    billerCount: Math.max(rec.billerCount, existing?.billerCount || 0),
  });
}

function upsertPermanentBiller(
  biller: BbpsBillerItem,
  serviceCategory: BbpsServiceCategory,
  rawBiller: Record<string, unknown>,
  fetchedAtIso: string,
  lastApiStatus = 'SUCCESS',
): PermanentBillerRecord {
  const existing = permanentBillers.get(biller.opid);
  const hasDetail = permanentOperatorDetails.has(biller.opid) || Boolean(existing?.hasFullDetails);
  const sanitizedRaw =
    Object.keys(rawBiller).length > 0 ? sanitizeResponseObject(rawBiller) : existing?.rawBiller || {};
  const description = pickString(
    sanitizedRaw,
    ['description', 'biller_description', 'message'],
    existing?.description || '',
  );
  const cleanDescription = ['na', 'n/a', 'none', 'null'].includes(description.toLowerCase())
    ? existing?.description || ''
    : description.slice(0, 480);

  const record: PermanentBillerRecord = {
    opid: biller.opid,
    operatorName: biller.operatorName,
    serviceType: biller.serviceType,
    bbpsEnabled: biller.bbpsEnabled,
    billFetchSupported: biller.billFetchSupported,
    minAmount: biller.minAmount,
    maxAmount: biller.maxAmount,
    status: biller.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    serviceCategory,
    description: cleanDescription,
    hasFullDetails: hasDetail,
    detailsSyncStatus: hasDetail
      ? 'synced'
      : existing?.detailsSyncStatus === 'failed'
        ? 'failed'
        : 'pending',
    detailsSyncedAtIso:
      permanentOperatorDetails.get(biller.opid)?.fetchedAtIso || existing?.detailsSyncedAtIso || '',
    lastApiStatus: lastApiStatus.slice(0, 75),
    rawBiller: sanitizedRaw,
    syncStatus: 'synced',
    fetchedAtIso,
  };
  permanentBillers.set(biller.opid, record);
  return record;
}

function normalizeLoadedBiller(b: Partial<PermanentBillerRecord>): PermanentBillerRecord | null {
  if (!b || !b.opid || !b.operatorName) return null;
  const rawObj = (b.rawBiller && typeof b.rawBiller === 'object' ? b.rawBiller : {}) as Record<
    string,
    unknown
  >;
  const rawDesc = pickString(rawObj, ['description', 'biller_description'], '');
  const cleanDesc =
    typeof b.description === 'string' && b.description
      ? b.description.slice(0, 480)
      : ['na', 'n/a', 'none'].includes(rawDesc.toLowerCase())
        ? ''
        : rawDesc.slice(0, 480);
  const hasDetail = Boolean(b.hasFullDetails || permanentOperatorDetails.has(b.opid));
  const detailsSyncStatus: 'pending' | 'synced' | 'failed' = hasDetail
    ? 'synced'
    : b.detailsSyncStatus === 'failed'
      ? 'failed'
      : 'pending';

  return {
    opid: String(b.opid),
    operatorName: String(b.operatorName),
    serviceType: String(b.serviceType || 'BBPS'),
    bbpsEnabled: Boolean(b.bbpsEnabled ?? true),
    billFetchSupported: Boolean(b.billFetchSupported ?? false),
    minAmount: Number.isFinite(Number(b.minAmount)) ? Number(b.minAmount) : 1,
    maxAmount: Number.isFinite(Number(b.maxAmount)) ? Number(b.maxAmount) : 100000,
    status: b.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    serviceCategory: b.serviceCategory === 'echallan' ? 'echallan' : 'fastag',
    description: cleanDesc,
    hasFullDetails: hasDetail,
    detailsSyncStatus,
    detailsSyncedAtIso: String(b.detailsSyncedAtIso || ''),
    lastApiStatus: String(b.lastApiStatus || 'SUCCESS').slice(0, 75),
    rawBiller: rawObj,
    syncStatus: b.syncStatus === 'failed' ? 'failed' : 'synced',
    fetchedAtIso: String(b.fetchedAtIso || new Date().toISOString()),
  };
}

function loadDiskCache(): void {
  try {
    if (!fs.existsSync(DISK_CACHE_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(DISK_CACHE_PATH, 'utf8')) as Record<string, unknown>;
    const nowIso = new Date().toISOString();

    // Schema v2 or v3 permanent format (preserves all synced records seamlessly!)
    if (raw.schemaVersion === 2 || raw.schemaVersion === 3) {
      if (raw.operatorDetails && typeof raw.operatorDetails === 'object') {
        for (const [opid, d] of Object.entries(
          raw.operatorDetails as Record<string, PermanentOperatorDetailRecord>,
        )) {
          if (d && d.opid && d.operatorName) {
            permanentOperatorDetails.set(opid, d);
          }
        }
      }
      if (Array.isArray(raw.categories)) {
        for (const c of raw.categories as PermanentCategoryRecord[]) {
          if (c && c.categoryId && c.name) {
            permanentCategories.set(c.categoryId, c);
          }
        }
      }
      if (raw.billers && typeof raw.billers === 'object') {
        for (const [opid, b] of Object.entries(
          raw.billers as Record<string, Partial<PermanentBillerRecord>>,
        )) {
          const norm = normalizeLoadedBiller(b);
          if (norm) {
            permanentBillers.set(opid, norm);
          }
        }
      }
      if (raw.meta && typeof raw.meta === 'object') {
        const m = raw.meta as Partial<PermanentCacheMeta>;
        permanentMeta.lastSuccessfulSyncIso = String(m.lastSuccessfulSyncIso || '');
        permanentMeta.lastSyncStatus =
          m.lastSyncStatus === 'synced' ||
          m.lastSyncStatus === 'partial' ||
          m.lastSyncStatus === 'failed'
            ? m.lastSyncStatus
            : 'idle';
        permanentMeta.apiCallsMade = Number(m.apiCallsMade) || 0;
        permanentMeta.failedSyncAttempts = Number(m.failedSyncAttempts) || 0;
        permanentMeta.lastErrorMessage = String(m.lastErrorMessage || '');
      }
      if (raw.apiStats && typeof raw.apiStats === 'object') {
        for (const [k, v] of Object.entries(raw.apiStats as Record<string, BbpsApiStatRecord>)) {
          const metricKey = k as BbpsApiMetricKey;
          if (apiStatsMap.has(metricKey) && v && typeof v === 'object') {
            apiStatsMap.set(metricKey, {
              ...apiStatsMap.get(metricKey)!,
              totalRequests: Math.max(0, Number(v.totalRequests) || 0),
              successCount: Math.max(0, Number(v.successCount) || 0),
              failedCount: Math.max(0, Number(v.failedCount) || 0),
              lastRequestAtIso: String(v.lastRequestAtIso || ''),
              lastStatus:
                v.lastStatus === 'SUCCESS' || v.lastStatus === 'FAILED' || v.lastStatus === 'ERROR'
                  ? v.lastStatus
                  : 'idle',
              lastMessage: String(v.lastMessage || '').slice(0, 280),
            });
          }
        }
      } else if (raw.schemaVersion === 2 && permanentBillers.size > 0) {
        // Seed initial stats accurately from already-synced v2 billers without making any API call
        const fastagSynced = Array.from(permanentBillers.values()).filter(
          (b) => b.serviceCategory === 'fastag',
        );
        const echallanSynced = Array.from(permanentBillers.values()).filter(
          (b) => b.serviceCategory === 'echallan',
        );
        if (fastagSynced.length > 0) {
          apiStatsMap.set('fastag_biller_list', {
            metricKey: 'fastag_biller_list',
            label: 'FASTag Biller List',
            totalRequests: 1,
            successCount: 1,
            failedCount: 0,
            lastRequestAtIso: fastagSynced[0].fetchedAtIso || permanentMeta.lastSuccessfulSyncIso,
            lastStatus: 'SUCCESS',
            lastMessage: `${fastagSynced.length} FASTag billers permanently cached`,
          });
        }
        if (echallanSynced.length > 0) {
          apiStatsMap.set('echallan_biller_list', {
            metricKey: 'echallan_biller_list',
            label: 'eChallan Biller List',
            totalRequests: 1,
            successCount: 1,
            failedCount: 0,
            lastRequestAtIso: echallanSynced[0].fetchedAtIso || permanentMeta.lastSuccessfulSyncIso,
            lastStatus: 'SUCCESS',
            lastMessage: `${echallanSynced.length} eChallan billers permanently cached`,
          });
        }
      }
      if (Array.isArray(raw.syncHistory)) {
        for (const item of (raw.syncHistory as BbpsSyncRunRecord[]).slice(0, MAX_SYNC_HISTORY)) {
          if (item && item.runId) {
            syncHistoryList.push(item);
          }
        }
      }
      if (raw.quotaInfo && typeof raw.quotaInfo === 'object') {
        const q = raw.quotaInfo as Partial<BbpsQuotaInfo>;
        quotaInfo.limit = typeof q.limit === 'number' ? q.limit : null;
        quotaInfo.used = typeof q.used === 'number' ? q.used : null;
        quotaInfo.remaining = typeof q.remaining === 'number' ? q.remaining : null;
        quotaInfo.observedAtIso = String(q.observedAtIso || '');
      }

      if (raw.schemaVersion === 2) {
        saveDiskCache();
      }
      return;
    }

    // Legacy v1 format migration (preserve previously synced operators & billers permanently!)
    let migrated = false;
    const legacyOperators = raw.operators as Record<string, { value?: BbpsOperatorDetails }> | undefined;
    if (legacyOperators && typeof legacyOperators === 'object') {
      for (const [opid, box] of Object.entries(legacyOperators)) {
        const d = box?.value;
        if (!d || !d.opid) continue;
        const svcCat = classifyServiceCategory(d.serviceType);
        const rawDetails = (d.rawDetails || {}) as Record<string, unknown>;
        const detailRec: PermanentOperatorDetailRecord = {
          ...d,
          serviceCategory: svcCat,
          paymentModes: extractPaymentModes(rawDetails),
          paymentChannels: extractPaymentChannels(rawDetails),
          syncStatus: 'synced',
          fetchedAtIso: nowIso,
        };
        permanentOperatorDetails.set(opid, detailRec);
        upsertPermanentBiller(
          {
            opid: d.opid,
            operatorName: d.operatorName,
            serviceType: d.serviceType,
            bbpsEnabled: d.bbpsEnabled,
            billFetchSupported: d.billFetchSupported,
            minAmount: d.minAmount,
            maxAmount: d.maxAmount,
            status: 'ACTIVE',
          },
          svcCat,
          rawDetails,
          nowIso,
        );
        upsertPermanentCategory({
          categoryId: toSafeCategoryId(d.serviceType || svcCat),
          name: d.serviceType || (svcCat === 'fastag' ? 'FASTag' : 'eChallan'),
          serviceCategory: svcCat,
          billerCount: 1,
          syncStatus: 'synced',
          fetchedAtIso: nowIso,
        });
        migrated = true;
      }
    }

    const legacyServices = raw.services as Record<string, { value?: BbpsBillerItem[] }> | undefined;
    if (legacyServices && typeof legacyServices === 'object') {
      for (const [svcKey, box] of Object.entries(legacyServices)) {
        if (!Array.isArray(box?.value)) continue;
        for (const b of box.value) {
          if (!b?.opid) continue;
          const svcCat = classifyServiceCategory(b.serviceType || svcKey);
          upsertPermanentBiller(b, svcCat, {}, nowIso);
          migrated = true;
        }
      }
    }

    if (migrated) {
      permanentMeta.lastSuccessfulSyncIso = nowIso;
      permanentMeta.lastSyncStatus = 'synced';
      saveDiskCache();
    }
  } catch {
    // Ignore corrupted cache file safely
  }
}

function saveDiskCache(): void {
  try {
    fs.mkdirSync(path.dirname(DISK_CACHE_PATH), { recursive: true });
    const billersObj: Record<string, PermanentBillerRecord> = {};
    for (const [k, v] of permanentBillers.entries()) {
      billersObj[k] = v;
    }
    const operatorsObj: Record<string, PermanentOperatorDetailRecord> = {};
    for (const [k, v] of permanentOperatorDetails.entries()) {
      operatorsObj[k] = v;
    }
    const statsObj: Record<string, BbpsApiStatRecord> = {};
    for (const [k, v] of apiStatsMap.entries()) {
      statsObj[k] = v;
    }
    const tmpPath = `${DISK_CACHE_PATH}.tmp`;
    fs.writeFileSync(
      tmpPath,
      JSON.stringify({
        schemaVersion: 3,
        categories: Array.from(permanentCategories.values()),
        billers: billersObj,
        operatorDetails: operatorsObj,
        meta: permanentMeta,
        apiStats: statsObj,
        syncHistory: syncHistoryList.slice(0, MAX_SYNC_HISTORY),
        quotaInfo,
      }),
      'utf8',
    );
    fs.renameSync(tmpPath, DISK_CACHE_PATH);
  } catch {
    // Non-fatal if filesystem is read-only
  }
}

loadDiskCache();

const BLOCKED_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^0\.0\.0\.0$/,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^\[?::1\]?$/,
];

function cleanEnvString(raw: string | undefined): string {
  if (!raw) return '';
  let s = raw.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    s = s.slice(1, -1).trim();
  }
  if (/^(MY_|YOUR_|REPLACE_|PLACEHOLDER|CHANGE_ME)/i.test(s)) {
    return '';
  }
  return s;
}

function cleanEnvUrlCandidate(raw: string | undefined, fallback: string): string {
  let s = cleanEnvString(raw);
  if (!s) return fallback;
  const eqProtoIdx = s.search(/=https?:\/\//i);
  if (eqProtoIdx > 0 && /^[A-Z0-9_]+$/i.test(s.slice(0, eqProtoIdx))) {
    s = cleanEnvString(s.slice(eqProtoIdx + 1));
  }
  if (!/^https?:\/\//i.test(s) && /^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(s)) {
    s = `https://${s}`;
  }
  if (/^https?:\/\//i.test(s)) {
    return s;
  }
  return fallback;
}

function getEnvMode(): KwikApiEnvironment {
  return 'production';
}

function getApiKey(_env: KwikApiEnvironment): string {
  return getKwikApiEnvConfig().apiKey;
}

function getTimeoutMs(): number {
  const val = Number(cleanEnvString(process.env.KWIKAPI_TIMEOUT_MS));
  return Number.isFinite(val) && val >= 5000 && val <= 60000 ? val : 25000;
}

function getBaseUrl(_env: KwikApiEnvironment): string {
  const defaultProdBase = 'https://www.kwikapi.com/api/v2';
  const prodBase = cleanEnvUrlCandidate(process.env.KWIKAPI_BASE_URL, defaultProdBase).replace(
    /\/+$/,
    '',
  );
  try {
    const parsed = new URL(prodBase);
    if (parsed.hostname.endsWith('kwikapi.com') && (parsed.pathname === '/' || parsed.pathname === '')) {
      return `${parsed.origin}/api/v2`;
    }
    return prodBase;
  } catch {
    return defaultProdBase;
  }
}

function assertSafeExternalUrl(rawUrl: string, label: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`KWIKAPI_CONFIG_ERROR: Invalid URL configured for ${label}.`);
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`KWIKAPI_CONFIG_ERROR: ${label} must use HTTPS.`);
  }
  if (BLOCKED_HOST_PATTERNS.some((re) => re.test(parsed.hostname))) {
    throw new Error(`KWIKAPI_CONFIG_ERROR: ${label} points to a disallowed internal host.`);
  }
  return parsed.toString();
}

function resolveEndpoints(service?: BbpsServiceCategory) {
  const env = getEnvMode();
  const apiKey = getApiKey(env);
  const base = getBaseUrl(env);

  const billersUrl = assertSafeExternalUrl(
    cleanEnvUrlCandidate(process.env.KWIKAPI_BILLERS_URL, `${base}/operator_codes.php`),
    'KWIKAPI_BILLERS_URL',
  );
  const operatorFetchUrl = assertSafeExternalUrl(
    cleanEnvUrlCandidate(process.env.KWIKAPI_OPERATOR_FETCH_URL, `${base}/operatorFetch.php`),
    'KWIKAPI_OPERATOR_FETCH_URL',
  );

  const defaultValidation = `${base}/bills/validation.php`;
  const defaultPayment = `${base}/bills/payments.php`;
  const defaultStatus = `${base}/status.php`;

  const validationUrl = assertSafeExternalUrl(
    cleanEnvUrlCandidate(
      service === 'echallan'
        ? process.env.ECHALLAN_API_URL
        : service === 'fastag'
          ? process.env.FASTAG_API_URL
          : undefined,
      defaultValidation,
    ),
    service === 'echallan' ? 'ECHALLAN_API_URL' : 'FASTAG_API_URL',
  );

  const paymentUrl = assertSafeExternalUrl(
    cleanEnvUrlCandidate(
      service === 'echallan'
        ? process.env.ECHALLAN_PAYMENT_API_URL
        : service === 'fastag'
          ? process.env.FASTAG_PAYMENT_API_URL
          : undefined,
      defaultPayment,
    ),
    service === 'echallan' ? 'ECHALLAN_PAYMENT_API_URL' : 'FASTAG_PAYMENT_API_URL',
  );

  const statusUrl = assertSafeExternalUrl(
    cleanEnvUrlCandidate(
      service === 'echallan'
        ? process.env.ECHALLAN_STATUS_API_URL
        : service === 'fastag'
          ? process.env.FASTAG_STATUS_API_URL
          : undefined,
      defaultStatus,
    ),
    service === 'echallan' ? 'ECHALLAN_STATUS_API_URL' : 'FASTAG_STATUS_API_URL',
  );

  return {
    env,
    apiKey,
    configured: Boolean(apiKey),
    base,
    billersUrl,
    operatorFetchUrl,
    validationUrl,
    paymentUrl,
    statusUrl,
  };
}

function recordCallLog(entry: Omit<KwikApiCallLog, 'id' | 'timestamp'>): void {
  const full: KwikApiCallLog = {
    id: `KWK-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  kwikCallLogs.unshift(full);
  if (kwikCallLogs.length > MAX_CALL_LOGS) {
    kwikCallLogs.length = MAX_CALL_LOGS;
  }
  const tag = `[VahanJankari BBPS][${full.environment.toUpperCase()}] ${full.action.toUpperCase()} ${full.service} opid=${full.opid || '-'} order=${full.orderId || '-'} | status=${full.providerStatus} | http=${full.httpStatus} | charged=${full.charged} | cached=${full.cached} | ${full.durationMs}ms${full.message ? ` | ${full.message}` : ''}`;
  if (full.providerStatus === 'ERROR' || full.httpStatus >= 500) {
    console.warn(tag);
  } else {
    console.log(tag);
  }
}

function sanitizeResponseObject(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const lower = k.toLowerCase();
    if (
      lower.includes('api_key') ||
      lower.includes('apikey') ||
      lower.includes('secret') ||
      lower.includes('token')
    ) {
      continue;
    }
    copy[k] = v;
  }
  return copy;
}

function pickString(obj: Record<string, unknown>, keys: string[], fallback = ''): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim() !== '') return val.trim();
    if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  }
  return fallback;
}

function pickNumber(obj: Record<string, unknown>, keys: string[], fallback = 0): number {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string') {
      const cleaned = val.replace(/[^0-9.]/g, '');
      const n = Number(cleaned);
      if (cleaned !== '' && Number.isFinite(n)) return n;
    }
  }
  return fallback;
}

function pickBoolean(obj: Record<string, unknown>, keys: string[], fallback = false): boolean {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'boolean') return val;
    if (typeof val === 'number') return val === 1;
    if (typeof val === 'string') {
      const norm = val.trim().toLowerCase();
      if (['yes', 'true', '1', 'y', 'supported', 'enabled', 'mandatory'].includes(norm)) return true;
      if (['no', 'false', '0', 'n', 'unsupported', 'disabled', 'not_supported'].includes(norm)) {
        return false;
      }
    }
  }
  return fallback;
}

function normalizeProviderStatus(raw: Record<string, unknown>): BbpsTxStatus {
  const candidates = [
    pickString(raw, ['status', 'STATUS', 'tx_status', 'txn_status', 'transaction_status', 'payment_status']),
    raw.response && typeof raw.response === 'object'
      ? pickString(raw.response as Record<string, unknown>, ['status', 'STATUS', 'tx_status', 'txn_status'])
      : '',
    raw.data && typeof raw.data === 'object'
      ? pickString(raw.data as Record<string, unknown>, ['status', 'STATUS', 'tx_status', 'txn_status'])
      : '',
  ]
    .filter(Boolean)
    .map((s) => s.toUpperCase());

  for (const st of candidates) {
    if (['SUCCESS', 'COMPLETED', 'PAID', 'OK', 'TRUE'].includes(st)) return 'SUCCESS';
    if (['PENDING', 'INITIATED', 'IN_PROGRESS', 'PROCESSING', 'ACCEPTED', 'QUEUED'].includes(st)) {
      return 'PENDING';
    }
    if (['FAILED', 'FAILURE', 'ERROR', 'REJECTED', 'DECLINED', 'REVERSED', 'REFUNDED', 'FALSE'].includes(st)) {
      return 'FAILED';
    }
  }

  const successFlag = raw.success;
  if (successFlag === true) return 'SUCCESS';
  if (successFlag === false) return 'FAILED';

  return 'PENDING';
}

async function postKwikApiForm(
  url: string,
  params: Record<string, string>,
  method: 'POST' | 'GET' = 'POST',
): Promise<{ httpStatus: number; json: Record<string, unknown>; rawText: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), getTimeoutMs());

  try {
    const search = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') {
        search.set(k, v);
      }
    }

    let response: Response;
    if (method === 'GET') {
      const target = `${url}${url.includes('?') ? '&' : '?'}${search.toString()}`;
      response = await fetch(target, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
    } else {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: search.toString(),
        signal: controller.signal,
      });
    }

    const rawText = await response.text();
    let parsed: unknown = {};
    try {
      parsed = rawText ? JSON.parse(rawText) : {};
    } catch {
      parsed = { raw_message: rawText.slice(0, 400) };
    }

    const json =
      Array.isArray(parsed)
        ? { response: parsed }
        : parsed && typeof parsed === 'object'
          ? (parsed as Record<string, unknown>)
          : {};

    captureQuotaFromResponse(json);
    return { httpStatus: response.status, json, rawText };
  } finally {
    clearTimeout(timer);
  }
}

function extractBillerRecords(rawJson: Record<string, unknown>): Array<Record<string, unknown>> {
  const candidates = [
    rawJson.response,
    rawJson.data,
    rawJson.billers,
    rawJson.operators,
    rawJson.result,
    rawJson.list,
  ];
  for (const c of candidates) {
    if (Array.isArray(c)) {
      return c.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'));
    }
    if (c && typeof c === 'object') {
      const inner = c as Record<string, unknown>;
      for (const nested of [inner.billers, inner.operators, inner.list, inner.data, inner.response]) {
        if (Array.isArray(nested)) {
          return nested.filter(
            (item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'),
          );
        }
      }
    }
  }
  return [];
}

function normalizeBillerItem(item: Record<string, unknown>): BbpsBillerItem | null {
  const opid = pickString(item, ['operator_id', 'opid', 'biller_id', 'id', 'code']);
  const operatorName = pickString(item, ['operator_name', 'biller_name', 'name', 'operator']);
  if (!opid || !operatorName) return null;

  const serviceType = pickString(item, ['service_type', 'category', 'service', 'service_name', 'type'], 'Other');
  const statusRaw = pickString(item, ['status', 'biller_status'], '1');
  const isActive = !['0', 'inactive', 'down', 'disabled', 'false'].includes(statusRaw.toLowerCase());

  return {
    opid,
    operatorName,
    serviceType,
    bbpsEnabled: pickBoolean(item, ['bbps_enabled', 'is_bbps', 'bbps'], true),
    billFetchSupported: pickBoolean(
      item,
      ['bill_fetch_supported', 'bill_fetch', 'fetch_supported', 'is_bill_fetch'],
      false,
    ),
    minAmount: Math.max(0, pickNumber(item, ['amount_minimum', 'min_amount', 'minAmount'], 1)),
    maxAmount: Math.max(0, pickNumber(item, ['amount_maximum', 'max_amount', 'maxAmount'], 100000)),
    status: isActive ? 'ACTIVE' : 'INACTIVE',
  };
}

function matchesServiceFilter(serviceType: string, filter: string): boolean {
  const normType = serviceType.toLowerCase().replace(/[^a-z0-9]/g, '');
  const normFilter = filter.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!normFilter) return true;
  if (normType === normFilter) return true;
  if (normType.includes(normFilter) || normFilter.includes(normType)) return true;
  if (normFilter === 'echallan' && (normType.includes('challan') || normType.includes('traffic'))) {
    return true;
  }
  if (normFilter === 'fastag' && (normType.includes('fastag') || normType.includes('fasttag'))) {
    return true;
  }
  return false;
}

function parseRequiredParams(root: Record<string, unknown>, serviceType: string): BbpsRequiredParam[] {
  const result: BbpsRequiredParam[] = [];
  const usedSlots = new Set<string>();

  const slotOrder: BbpsRequiredParam['slot'][] = [
    'number',
    'opt1',
    'opt2',
    'opt3',
    'opt4',
    'opt5',
    'opt6',
    'opt7',
    'opt8',
    'opt9',
    'opt10',
  ];

  const normalizeDataType = (rawType: string): BbpsRequiredParam['dataType'] => {
    const t = rawType.toLowerCase();
    if (t.includes('num') || t.includes('int') || t.includes('digit')) return 'number';
    if (t.includes('date')) return 'date';
    if (t.includes('alpha')) return 'alphanumeric';
    return 'text';
  };

  const rawArr =
    (Array.isArray(root.required_params) && root.required_params) ||
    (Array.isArray(root.params) && root.params) ||
    (Array.isArray(root.customer_params) && root.customer_params) ||
    (Array.isArray(root.parameters) && root.parameters) ||
    null;

  if (rawArr) {
    rawArr.forEach((entry, idx) => {
      if (!entry || typeof entry !== 'object') return;
      const obj = entry as Record<string, unknown>;
      const entries = Object.entries(obj);

      if (entries.length === 1 && /^(opt|param)\d+/i.test(entries[0][0])) {
        const [, rawVal] = entries[0];
        if (rawVal === null || rawVal === undefined) return;
        const labelStr = String(rawVal).trim();
        if (!labelStr || ['na', 'n/a', 'none', 'null', 'false', '0'].includes(labelStr.toLowerCase())) {
          return;
        }
        const slot = slotOrder.find((s) => !usedSlots.has(s)) || 'opt10';
        usedSlots.add(slot);
        const isVehicleLike = /vehicle|registration|challan|rc|tag|fastag/i.test(labelStr);
        result.push({
          slot,
          name: slot,
          label: labelStr,
          placeholder: `Enter ${labelStr}`,
          dataType: isVehicleLike ? 'alphanumeric' : 'text',
          minLength: 3,
          maxLength: 40,
          regex: '',
          required: true,
        });
        return;
      }

      const rawKey = pickString(obj, ['key', 'param_key', 'field', 'slot', 'name'], '').toLowerCase();
      const label = pickString(obj, ['label', 'param_name', 'display_name', 'title', 'name'], '');
      if (!label || ['na', 'n/a', 'none', 'null'].includes(label.toLowerCase())) {
        return;
      }

      let slot: BbpsRequiredParam['slot'];
      if (rawKey === 'number' || rawKey === 'consumer_number' || rawKey === 'customer_number') {
        slot = 'number';
      } else if (/^opt([1-9]|10)$/.test(rawKey)) {
        slot = rawKey as BbpsRequiredParam['slot'];
      } else {
        slot = slotOrder.find((s) => !usedSlots.has(s)) || 'opt10';
      }

      if (usedSlots.has(slot)) {
        slot = slotOrder.find((s) => !usedSlots.has(s)) || slot;
      }
      usedSlots.add(slot);

      result.push({
        slot,
        name: pickString(obj, ['name', 'param_name', 'key'], slot),
        label: label || `Parameter ${idx + 1}`,
        placeholder: pickString(obj, ['placeholder', 'example', 'hint'], `Enter ${label}`),
        dataType: normalizeDataType(pickString(obj, ['data_type', 'dataType', 'type'], 'text')),
        minLength: Math.max(0, pickNumber(obj, ['min_length', 'minLength'], 1)),
        maxLength: Math.max(1, pickNumber(obj, ['max_length', 'maxLength'], 64)),
        regex: pickString(obj, ['regex', 'pattern'], ''),
        required: pickBoolean(obj, ['required', 'is_mandatory', 'mandatory'], true),
      });
    });
  }

  if (result.length === 0) {
    const primaryLabel = pickString(
      root,
      ['param_name', 'customer_param_name', 'number_label', 'label', 'message'],
      matchesServiceFilter(serviceType, 'FASTag')
        ? 'Vehicle Registration Number'
        : 'Vehicle / Challan Number',
    );
    const cleanPrimary = ['na', 'n/a', 'none', 'null'].includes(primaryLabel.toLowerCase())
      ? matchesServiceFilter(serviceType, 'FASTag')
        ? 'Vehicle Registration Number'
        : 'Vehicle / Challan Number'
      : primaryLabel;

    result.push({
      slot: 'number',
      name: 'number',
      label: cleanPrimary,
      placeholder: `Enter ${cleanPrimary}`,
      dataType: 'alphanumeric',
      minLength: Math.max(1, pickNumber(root, ['min_length', 'number_min_length'], 4)),
      maxLength: Math.max(4, pickNumber(root, ['max_length', 'number_max_length'], 40)),
      regex: pickString(root, ['regex', 'number_regex'], ''),
      required: true,
    });
    usedSlots.add('number');

    for (let i = 1; i <= 10; i++) {
      const slot = `opt${i}` as BbpsRequiredParam['slot'];
      const optLabel = pickString(
        root,
        [`opt${i}`, `opt${i}_name`, `opt${i}_label`, `param${i}`, `param_${i}`],
        '',
      );
      if (optLabel && !['na', 'n/a', 'none', 'null', 'false', '0'].includes(optLabel.toLowerCase())) {
        result.push({
          slot,
          name: slot,
          label: optLabel,
          placeholder: `Enter ${optLabel}`,
          dataType: normalizeDataType(pickString(root, [`opt${i}_type`, `param${i}_type`], 'text')),
          minLength: Math.max(0, pickNumber(root, [`opt${i}_min_length`], 1)),
          maxLength: Math.max(1, pickNumber(root, [`opt${i}_max_length`], 64)),
          regex: pickString(root, [`opt${i}_regex`], ''),
          required: pickBoolean(root, [`opt${i}_required`], true),
        });
        usedSlots.add(slot);
      }
    }
  }

  return result;
}

// ============================================================================
// 1. STRICT DATABASE-ONLY PUBLIC READS (ZERO KwikAPI CALLS EVER)
// ============================================================================
export function getStoredBbpsCategories(): {
  categories: BbpsCategorySummary[];
  cached: true;
  source: 'database';
  environment: KwikApiEnvironment;
  syncInProgress: boolean;
} {
  const categories: BbpsCategorySummary[] = Array.from(permanentCategories.values())
    .map((c) => ({
      name: c.name,
      billerCount: c.billerCount,
      matchesEchallan: c.serviceCategory === 'echallan',
      matchesFastag: c.serviceCategory === 'fastag',
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    categories,
    cached: true,
    source: 'database',
    environment: getEnvMode(),
    syncInProgress: activeSyncState.inProgress,
  };
}

export function getStoredBbpsBillers(serviceFilter: string): {
  serviceFilter: string;
  billers: PermanentBillerRecord[];
  cached: true;
  source: 'database';
  environment: KwikApiEnvironment;
  syncInProgress: boolean;
  notice?: string;
} {
  const trimmedFilter = serviceFilter.trim();
  const billers = getCachedBillersForService(trimmedFilter);
  let notice: string | undefined;

  if (billers.length === 0) {
    notice = activeSyncState.inProgress
      ? `Administrator synchronization is currently running for ${trimmedFilter}. Please check back shortly.`
      : `No ${trimmedFilter} billers are synchronized in the database yet. Ask an administrator to run "Initial Sync All Billers" from the Admin Dashboard.`;
  }

  return {
    serviceFilter: trimmedFilter,
    billers,
    cached: true,
    source: 'database',
    environment: getEnvMode(),
    syncInProgress: activeSyncState.inProgress,
    ...(notice ? { notice } : {}),
  };
}

export function getStoredBbpsOperatorDetails(opid: string): {
  found: boolean;
  details: PermanentOperatorDetailRecord | null;
  billerSummary: PermanentBillerRecord | null;
  cached: true;
  source: 'database';
  environment: KwikApiEnvironment;
  syncInProgress: boolean;
  message?: string;
} {
  const cleanOpid = opid.trim();
  if (!/^[A-Za-z0-9_\-]{1,32}$/.test(cleanOpid)) {
    throw new Error('VALIDATION_ERROR: Invalid operator ID (opid).');
  }

  const detail = permanentOperatorDetails.get(cleanOpid) || null;
  const billerSummary = permanentBillers.get(cleanOpid) || null;

  if (detail) {
    return {
      found: true,
      details: detail,
      billerSummary,
      cached: true,
      source: 'database',
      environment: getEnvMode(),
      syncInProgress: activeSyncState.inProgress,
    };
  }

  const billerLabel = billerSummary ? `${billerSummary.operatorName} (OPID: ${cleanOpid})` : `OPID ${cleanOpid}`;
  return {
    found: false,
    details: null,
    billerSummary,
    cached: true,
    source: 'database',
    environment: getEnvMode(),
    syncInProgress: activeSyncState.inProgress,
    message: activeSyncState.inProgress
      ? `Biller details synchronization is currently in progress. Please retry in a few moments.`
      : `Cached biller details for ${billerLabel} are unavailable until an administrator synchronizes this OPID.`,
  };
}

// ============================================================================
// 2. ADMIN-ONLY MANUAL KWIKAPI REFERENCE SYNC (EXPLICIT AUTHORIZATION ONLY)
// ============================================================================
async function executeAdminBillerListSyncForService(
  serviceFilter: 'FASTag' | 'eChallan',
): Promise<{ saved: number; error: string | null; rateLimited: boolean }> {
  const cfg = resolveEndpoints();
  if (!cfg.configured) {
    throw new Error(
      'KWIKAPI_NOT_CONFIGURED: VahanJankari BBPS API key is not configured on the server yet.',
    );
  }

  const targetCategory: BbpsServiceCategory = serviceFilter === 'eChallan' ? 'echallan' : 'fastag';
  const metricKey: BbpsApiMetricKey =
    targetCategory === 'fastag' ? 'fastag_biller_list' : 'echallan_biller_list';
  const startedAt = Date.now();
  permanentMeta.apiCallsMade += 1;

  try {
    const canonicalBillersUrl = 'https://www.kwikapi.com/api/v2/operator_codes.php';
    let { httpStatus, json } = await postKwikApiForm(
      cfg.billersUrl,
      { api_key: cfg.apiKey, service: serviceFilter },
      'GET',
    );
    if (httpStatus === 404 && cfg.billersUrl !== canonicalBillersUrl) {
      ({ httpStatus, json } = await postKwikApiForm(
        canonicalBillersUrl,
        { api_key: cfg.apiKey, service: serviceFilter },
        'GET',
      ));
    }

    const rawRecords = extractBillerRecords(json);
    const paired: Array<{ item: BbpsBillerItem; raw: Record<string, unknown> }> = [];
    for (const r of rawRecords) {
      const normalized = normalizeBillerItem(r);
      if (normalized && normalized.status === 'ACTIVE' && matchesServiceFilter(normalized.serviceType, serviceFilter)) {
        paired.push({ item: normalized, raw: r });
      }
    }

    const topStatus = pickString(json, ['status', 'STATUS']).toUpperCase();
    if (httpStatus >= 400 || (paired.length === 0 && (topStatus === 'FAILED' || json.success === false))) {
      const errMsg = pickString(
        json,
        ['message', 'error', 'msg'],
        `VahanJankari BBPS biller list returned HTTP ${httpStatus}.`,
      );
      permanentMeta.failedSyncAttempts += 1;
      permanentMeta.lastErrorMessage = errMsg.slice(0, 380);
      permanentMeta.lastSyncStatus = permanentBillers.size > 0 ? 'partial' : 'failed';
      recordApiStat(metricKey, 'FAILED', errMsg);
      recordCallLog({
        environment: cfg.env,
        action: 'billers',
        service: serviceFilter,
        opid: '',
        orderId: '',
        providerStatus: 'FAILED',
        httpStatus,
        charged: false,
        cached: false,
        durationMs: Date.now() - startedAt,
        message: errMsg,
      });
      return { saved: 0, error: errMsg, rateLimited: isDailyRateLimitMessage(errMsg) };
    }

    // NEVER overwrite valid cached records with an empty response
    if (paired.length === 0) {
      const emptyMsg = `VahanJankari BBPS returned 0 active ${serviceFilter} billers; existing cached records preserved.`;
      recordApiStat(metricKey, 'FAILED', emptyMsg);
      return { saved: 0, error: emptyMsg, rateLimited: false };
    }

    const nowIso = new Date().toISOString();
    for (const { item, raw } of paired) {
      upsertPermanentBiller(item, targetCategory, raw, nowIso, 'SUCCESS');
    }

    upsertPermanentCategory({
      categoryId: toSafeCategoryId(serviceFilter),
      name: serviceFilter,
      serviceCategory: targetCategory,
      billerCount: getCachedBillersForService(serviceFilter).length,
      syncStatus: 'synced',
      fetchedAtIso: nowIso,
    });

    permanentMeta.lastSuccessfulSyncIso = nowIso;
    permanentMeta.lastSyncStatus = 'synced';
    permanentMeta.lastErrorMessage = '';
    recordApiStat(metricKey, 'SUCCESS', `Synced ${paired.length} active ${serviceFilter} billers`);
    recordCallLog({
      environment: cfg.env,
      action: 'billers',
      service: serviceFilter,
      opid: '',
      orderId: '',
      providerStatus: 'SUCCESS',
      httpStatus,
      charged: false,
      cached: false,
      durationMs: Date.now() - startedAt,
      message: `Permanently saved ${paired.length} active "${serviceFilter}" billers`,
    });

    return { saved: paired.length, error: null, rateLimited: false };
  } catch (err) {
    const msg = err instanceof Error ? err.message : `Unable to reach VahanJankari BBPS ${serviceFilter} biller list.`;
    permanentMeta.failedSyncAttempts += 1;
    permanentMeta.lastErrorMessage = msg.slice(0, 380);
    recordApiStat(metricKey, 'ERROR', msg);
    recordCallLog({
      environment: cfg.env,
      action: 'billers',
      service: serviceFilter,
      opid: '',
      orderId: '',
      providerStatus: 'ERROR',
      httpStatus: 502,
      charged: false,
      cached: false,
      durationMs: Date.now() - startedAt,
      message: msg,
    });
    return { saved: 0, error: msg, rateLimited: isDailyRateLimitMessage(msg) };
  }
}

async function executeAdminSingleOperatorFetch(
  opid: string,
  hintCategory?: BbpsServiceCategory,
): Promise<{
  detail: PermanentOperatorDetailRecord;
  biller: PermanentBillerRecord;
  rateLimited: boolean;
}> {
  const cleanOpid = opid.trim();
  if (!/^[A-Za-z0-9_\-]{1,32}$/.test(cleanOpid)) {
    throw new Error('VALIDATION_ERROR: Invalid operator ID (opid).');
  }

  const cfg = resolveEndpoints();
  if (!cfg.configured) {
    throw new Error(
      'KWIKAPI_NOT_CONFIGURED: VahanJankari BBPS API key is not configured on the server yet.',
    );
  }

  const existingBiller = permanentBillers.get(cleanOpid);
  const guessedCategory: BbpsServiceCategory =
    hintCategory || existingBiller?.serviceCategory || 'fastag';
  const startedAt = Date.now();
  permanentMeta.apiCallsMade += 1;

  try {
    const { httpStatus, json } = await postKwikApiForm(
      cfg.operatorFetchUrl,
      {
        api_key: cfg.apiKey,
        opid: cleanOpid,
      },
      'POST',
    );

    const root =
      json.response && typeof json.response === 'object' && !Array.isArray(json.response)
        ? (json.response as Record<string, unknown>)
        : json.data && typeof json.data === 'object' && !Array.isArray(json.data)
          ? (json.data as Record<string, unknown>)
          : json;

    const topStatus = pickString(json, ['status', 'STATUS']).toUpperCase();
    const hasUsableName = Boolean(
      pickString(root, ['operator_name', 'biller_name', 'name'], ''),
    );
    const hasUsableParams =
      Array.isArray(root.parameters) ||
      Array.isArray(root.required_params) ||
      Boolean(pickString(root, ['param_name', 'customer_param_name', 'bill_fetch', 'bill_fetch_supported'], ''));

    if (
      httpStatus >= 400 ||
      topStatus === 'FAILED' ||
      topStatus === 'ERROR' ||
      json.success === false ||
      (!hasUsableName && !hasUsableParams)
    ) {
      const msg = pickString(
        json,
        ['message', 'error', 'msg'],
        `operatorFetch.php returned incomplete or failed response (HTTP ${httpStatus}).`,
      );
      const metricKey: BbpsApiMetricKey =
        guessedCategory === 'echallan' ? 'echallan_biller_details' : 'fastag_biller_details';
      permanentMeta.failedSyncAttempts += 1;
      permanentMeta.lastErrorMessage = msg.slice(0, 380);
      // NEVER overwrite existing valid details; only mark status if unsynced
      if (existingBiller && !existingBiller.hasFullDetails) {
        existingBiller.detailsSyncStatus = 'failed';
        existingBiller.lastApiStatus = `FAILED: ${msg}`.slice(0, 75);
      }
      recordApiStat(metricKey, 'FAILED', `OPID ${cleanOpid}: ${msg}`);
      recordCallLog({
        environment: cfg.env,
        action: 'operatorFetch',
        service: guessedCategory,
        opid: cleanOpid,
        orderId: '',
        providerStatus: 'FAILED',
        httpStatus,
        charged: false,
        cached: false,
        durationMs: Date.now() - startedAt,
        message: msg,
      });
      const err = new Error(`KWIKAPI_OPERATOR_FETCH_ERROR: ${msg}`) as Error & {
        rateLimited?: boolean;
      };
      err.rateLimited = isDailyRateLimitMessage(msg);
      throw err;
    }

    const serviceType = pickString(
      root,
      ['service_type', 'category', 'service'],
      existingBiller?.serviceType || (guessedCategory === 'echallan' ? 'eChallan' : 'Fastag'),
    );
    const serviceCategory = classifyServiceCategory(serviceType, guessedCategory);
    const metricKey: BbpsApiMetricKey =
      serviceCategory === 'echallan' ? 'echallan_biller_details' : 'fastag_biller_details';
    const operatorName = pickString(
      root,
      ['operator_name', 'biller_name', 'name'],
      existingBiller?.operatorName || `Biller #${cleanOpid}`,
    );
    const billFetchSupported = pickBoolean(
      root,
      ['bill_fetch_supported', 'bill_fetch', 'fetch_supported', 'is_bill_fetch'],
      existingBiller?.billFetchSupported ?? false,
    );
    const minAmount = Math.max(
      0.01,
      pickNumber(root, ['amount_minimum', 'min_amount', 'minAmount'], existingBiller?.minAmount || 1),
    );
    const maxAmount = Math.max(
      minAmount,
      pickNumber(root, ['amount_maximum', 'max_amount', 'maxAmount'], existingBiller?.maxAmount || 100000),
    );
    const allowManualAmount =
      !billFetchSupported || pickBoolean(root, ['allow_manual_amount', 'adhoc_payment', 'is_adhoc'], false);

    const sanitizedRoot = sanitizeResponseObject(root);
    const nowIso = new Date().toISOString();

    const details: PermanentOperatorDetailRecord = {
      opid: cleanOpid,
      serviceCategory,
      operatorName,
      serviceType,
      bbpsEnabled: pickBoolean(root, ['bbps_enabled', 'is_bbps'], existingBiller?.bbpsEnabled ?? true),
      billFetchSupported,
      minAmount,
      maxAmount,
      allowManualAmount,
      requiredParams: parseRequiredParams(root, serviceType),
      paymentModes: extractPaymentModes(root),
      paymentChannels: extractPaymentChannels(root),
      rawDetails: sanitizedRoot,
      syncStatus: 'synced',
      fetchedAtIso: nowIso,
    };

    permanentOperatorDetails.set(cleanOpid, details);
    const biller = upsertPermanentBiller(
      {
        opid: cleanOpid,
        operatorName,
        serviceType,
        bbpsEnabled: details.bbpsEnabled,
        billFetchSupported,
        minAmount,
        maxAmount,
        status: 'ACTIVE',
      },
      serviceCategory,
      existingBiller?.rawBiller && Object.keys(existingBiller.rawBiller).length > 0
        ? existingBiller.rawBiller
        : sanitizedRoot,
      existingBiller?.fetchedAtIso || nowIso,
      'SUCCESS',
    );
    biller.hasFullDetails = true;
    biller.detailsSyncStatus = 'synced';
    biller.detailsSyncedAtIso = nowIso;

    upsertPermanentCategory({
      categoryId: toSafeCategoryId(serviceCategory === 'fastag' ? 'FASTag' : 'eChallan'),
      name: serviceCategory === 'fastag' ? 'FASTag' : 'eChallan',
      serviceCategory,
      billerCount: getCachedBillersForService(serviceCategory).length,
      syncStatus: 'synced',
      fetchedAtIso: nowIso,
    });

    permanentMeta.lastSuccessfulSyncIso = nowIso;
    permanentMeta.lastSyncStatus = 'synced';
    permanentMeta.lastErrorMessage = '';
    recordApiStat(
      metricKey,
      'SUCCESS',
      `OPID ${cleanOpid} (${operatorName}) | ${details.requiredParams.length} param(s)`,
    );

    recordCallLog({
      environment: cfg.env,
      action: 'operatorFetch',
      service: serviceType,
      opid: cleanOpid,
      orderId: '',
      providerStatus: 'SUCCESS',
      httpStatus,
      charged: false,
      cached: false,
      durationMs: Date.now() - startedAt,
      message: `Permanently saved ${operatorName} | bill_fetch=${billFetchSupported} | params=${details.requiredParams.length}`,
    });

    return { detail: details, biller, rateLimited: false };
  } catch (err) {
    if (err instanceof Error && (err.message.startsWith('KWIKAPI_') || err.message.startsWith('VALIDATION_'))) {
      throw err;
    }
    const msg = err instanceof Error ? err.message : 'Unable to fetch operator details from VahanJankari BBPS.';
    const metricKey: BbpsApiMetricKey =
      guessedCategory === 'echallan' ? 'echallan_biller_details' : 'fastag_biller_details';
    permanentMeta.failedSyncAttempts += 1;
    permanentMeta.lastErrorMessage = msg.slice(0, 380);
    recordApiStat(metricKey, 'ERROR', `OPID ${cleanOpid}: ${msg}`);
    recordCallLog({
      environment: cfg.env,
      action: 'operatorFetch',
      service: guessedCategory,
      opid: cleanOpid,
      orderId: '',
      providerStatus: 'ERROR',
      httpStatus: 502,
      charged: false,
      cached: false,
      durationMs: Date.now() - startedAt,
      message: msg,
    });
    throw new Error(`KWIKAPI_NETWORK_ERROR: ${msg}`);
  }
}

export async function adminSyncAllBbpsReferenceData(actor: {
  uid: string;
  email: string;
}): Promise<{
  run: BbpsSyncRunRecord;
  snapshot: PermanentCacheSnapshot;
  syncedFastag: number;
  syncedEchallan: number;
  warnings: string[];
}> {
  if (activeSyncState.inProgress) {
    throw new Error('SYNC_IN_PROGRESS: Another synchronization task is already running.');
  }

  const startedAtIso = new Date().toISOString();
  activeSyncState.inProgress = true;
  activeSyncState.syncType = 'initial_all';
  activeSyncState.startedAtIso = startedAtIso;
  activeSyncState.progressMessage = 'Synchronizing FASTag & eChallan biller lists...';

  const warnings: string[] = [];
  let syncedFastag = 0;
  let syncedEchallan = 0;
  let apiCallsMade = 0;
  let recordsFailed = 0;

  try {
    apiCallsMade += 1;
    const ft = await executeAdminBillerListSyncForService('FASTag');
    syncedFastag = ft.saved;
    if (ft.error) {
      warnings.push(`FASTag: ${ft.error}`);
      recordsFailed += 1;
    }

    // Respect quota: if FASTag hit daily limit, avoid wasting another blocked call
    if (!ft.rateLimited) {
      activeSyncState.progressMessage = 'Synchronizing eChallan biller list...';
      apiCallsMade += 1;
      const ec = await executeAdminBillerListSyncForService('eChallan');
      syncedEchallan = ec.saved;
      if (ec.error) {
        warnings.push(`eChallan: ${ec.error}`);
        recordsFailed += 1;
      }
    } else {
      warnings.push('Skipped eChallan call because VahanJankari BBPS daily API limit was reached.');
    }

    const totalSaved = syncedFastag + syncedEchallan;
    const status: BbpsSyncRunRecord['status'] =
      warnings.length === 0 ? 'completed' : totalSaved > 0 ? 'partial' : 'failed';

    const message =
      warnings.length === 0
        ? `Synced ${syncedFastag} FASTag and ${syncedEchallan} eChallan billers permanently.`
        : `Saved ${syncedFastag} FASTag + ${syncedEchallan} eChallan billers with warnings: ${warnings.join(' | ')}`;

    const run: BbpsSyncRunRecord = {
      runId: makeRunId(),
      syncType: 'initial_all',
      serviceCategory: 'all',
      targetOpid: '',
      actorUid: actor.uid,
      actorEmail: actor.email,
      status,
      apiCallsMade,
      recordsSaved: totalSaved,
      recordsFailed,
      quotaRemaining: quotaInfo.remaining ?? -1,
      message: message.slice(0, 390),
      startedAtIso,
      completedAtIso: new Date().toISOString(),
    };

    pushSyncHistory(run);

    return {
      run,
      snapshot: getPermanentBbpsCacheSnapshot(),
      syncedFastag,
      syncedEchallan,
      warnings,
    };
  } finally {
    activeSyncState.inProgress = false;
    activeSyncState.syncType = '';
    activeSyncState.startedAtIso = '';
    activeSyncState.progressMessage = '';
  }
}

export async function adminSyncMissingBbpsDetails(
  actor: { uid: string; email: string },
  options?: { serviceCategory?: 'all' | 'fastag' | 'echallan'; maxBatch?: number },
): Promise<{
  run: BbpsSyncRunRecord;
  snapshot: PermanentCacheSnapshot;
  syncedOpids: string[];
  failedOpids: Array<{ opid: string; reason: string }>;
  remainingUnsynced: number;
  stoppedForQuota: boolean;
}> {
  if (activeSyncState.inProgress) {
    throw new Error('SYNC_IN_PROGRESS: Another synchronization task is already running.');
  }

  const serviceFilter = options?.serviceCategory || 'all';
  const maxBatch = Math.max(1, Math.min(15, Math.floor(Number(options?.maxBatch) || 5)));

  const candidates = Array.from(permanentBillers.values())
    .filter((b) => {
      if (b.status !== 'ACTIVE') return false;
      if (b.hasFullDetails && permanentOperatorDetails.has(b.opid)) return false;
      if (serviceFilter !== 'all' && b.serviceCategory !== serviceFilter) return false;
      return true;
    })
    .sort((a, b) => Number(a.opid) - Number(b.opid) || a.opid.localeCompare(b.opid));

  const startedAtIso = new Date().toISOString();
  if (candidates.length === 0) {
    const run: BbpsSyncRunRecord = {
      runId: makeRunId(),
      syncType: 'missing_details',
      serviceCategory: serviceFilter,
      targetOpid: '',
      actorUid: actor.uid,
      actorEmail: actor.email,
      status: 'completed',
      apiCallsMade: 0,
      recordsSaved: 0,
      recordsFailed: 0,
      quotaRemaining: quotaInfo.remaining ?? -1,
      message: 'All billers in this category already have permanently cached details. Zero API calls made.',
      startedAtIso,
      completedAtIso: new Date().toISOString(),
    };
    pushSyncHistory(run);
    return {
      run,
      snapshot: getPermanentBbpsCacheSnapshot(),
      syncedOpids: [],
      failedOpids: [],
      remainingUnsynced: 0,
      stoppedForQuota: false,
    };
  }

  activeSyncState.inProgress = true;
  activeSyncState.syncType = 'missing_details';
  activeSyncState.startedAtIso = startedAtIso;

  const batch = candidates.slice(0, maxBatch);
  const syncedOpids: string[] = [];
  const failedOpids: Array<{ opid: string; reason: string }> = [];
  let apiCallsMade = 0;
  let stoppedForQuota = false;

  try {
    for (let i = 0; i < batch.length; i++) {
      const biller = batch[i];
      activeSyncState.progressMessage = `Syncing OPID ${biller.opid} (${biller.operatorName}) [${i + 1}/${batch.length}]...`;
      apiCallsMade += 1;

      try {
        await executeAdminSingleOperatorFetch(biller.opid, biller.serviceCategory);
        syncedOpids.push(biller.opid);
      } catch (err) {
        const reason =
          err instanceof Error
            ? err.message.replace(/^[A-Z0-9_]+:\s*/, '')
            : 'Unable to fetch details';
        failedOpids.push({ opid: biller.opid, reason });
        if ((err as { rateLimited?: boolean })?.rateLimited || isDailyRateLimitMessage(reason)) {
          stoppedForQuota = true;
          break;
        }
      }

      if (quotaInfo.remaining !== null && quotaInfo.remaining <= 0) {
        stoppedForQuota = true;
        break;
      }
    }

    const remainingUnsynced = Array.from(permanentBillers.values()).filter((b) => {
      if (b.status !== 'ACTIVE') return false;
      if (b.hasFullDetails && permanentOperatorDetails.has(b.opid)) return false;
      if (serviceFilter !== 'all' && b.serviceCategory !== serviceFilter) return false;
      return true;
    }).length;

    const status: BbpsSyncRunRecord['status'] =
      failedOpids.length === 0 && !stoppedForQuota
        ? 'completed'
        : syncedOpids.length > 0
          ? 'partial'
          : 'failed';

    const message = stoppedForQuota
      ? `Synced ${syncedOpids.length} biller(s), stopped to protect VahanJankari BBPS daily quota. ${remainingUnsynced} unsynced biller(s) remain.`
      : `Synced ${syncedOpids.length} missing biller detail(s)${failedOpids.length > 0 ? `, ${failedOpids.length} failed` : ''}. ${remainingUnsynced} remaining.`;

    const run: BbpsSyncRunRecord = {
      runId: makeRunId(),
      syncType: 'missing_details',
      serviceCategory: serviceFilter,
      targetOpid: syncedOpids.slice(0, 4).join(',').slice(0, 32),
      actorUid: actor.uid,
      actorEmail: actor.email,
      status,
      apiCallsMade,
      recordsSaved: syncedOpids.length,
      recordsFailed: failedOpids.length,
      quotaRemaining: quotaInfo.remaining ?? -1,
      message: message.slice(0, 390),
      startedAtIso,
      completedAtIso: new Date().toISOString(),
    };

    pushSyncHistory(run);

    return {
      run,
      snapshot: getPermanentBbpsCacheSnapshot(),
      syncedOpids,
      failedOpids,
      remainingUnsynced,
      stoppedForQuota,
    };
  } finally {
    activeSyncState.inProgress = false;
    activeSyncState.syncType = '';
    activeSyncState.startedAtIso = '';
    activeSyncState.progressMessage = '';
  }
}

export async function adminSyncSingleBbpsBiller(
  actor: { uid: string; email: string },
  opid: string,
  hintCategory?: BbpsServiceCategory,
  isManualUpdate = false,
): Promise<{
  skippedAlreadySynced: boolean;
  run: BbpsSyncRunRecord | null;
  detail: PermanentOperatorDetailRecord;
  biller: PermanentBillerRecord;
  snapshot: PermanentCacheSnapshot;
}> {
  if (activeSyncState.inProgress) {
    throw new Error('SYNC_IN_PROGRESS: Another synchronization task is already running.');
  }

  const cleanOpid = opid.trim();
  const existingDetail = permanentOperatorDetails.get(cleanOpid);
  const existingBiller = permanentBillers.get(cleanOpid);

  // Requirement 7: NEVER call operatorFetch.php again for an OPID whose complete details are already saved
  // unless the Admin explicitly triggers a manual update (isManualUpdate = true).
  if (!isManualUpdate && existingDetail && existingBiller) {
    return {
      skippedAlreadySynced: true,
      run: null,
      detail: existingDetail,
      biller: existingBiller,
      snapshot: getPermanentBbpsCacheSnapshot(),
    };
  }

  const startedAtIso = new Date().toISOString();
  const syncType = isManualUpdate ? 'update_biller' : 'individual_opid';

  activeSyncState.inProgress = true;
  activeSyncState.syncType = syncType;
  activeSyncState.startedAtIso = startedAtIso;
  activeSyncState.progressMessage = `Syncing OPID ${cleanOpid}...`;

  try {
    const { detail, biller } = await executeAdminSingleOperatorFetch(cleanOpid, hintCategory);
    const run: BbpsSyncRunRecord = {
      runId: makeRunId(),
      syncType,
      serviceCategory: detail.serviceCategory,
      targetOpid: detail.opid,
      actorUid: actor.uid,
      actorEmail: actor.email,
      status: 'completed',
      apiCallsMade: 1,
      recordsSaved: 1,
      recordsFailed: 0,
      quotaRemaining: quotaInfo.remaining ?? -1,
      message: `${isManualUpdate ? 'Updated' : 'Synced'} OPID ${detail.opid} (${detail.operatorName}) — ${detail.requiredParams.length} parameter(s).`,
      startedAtIso,
      completedAtIso: new Date().toISOString(),
    };
    pushSyncHistory(run);

    return {
      skippedAlreadySynced: false,
      run,
      detail,
      biller,
      snapshot: getPermanentBbpsCacheSnapshot(),
    };
  } catch (err) {
    const msg =
      err instanceof Error ? err.message.replace(/^[A-Z0-9_]+:\s*/, '') : `Failed to sync OPID ${cleanOpid}`;
    const run: BbpsSyncRunRecord = {
      runId: makeRunId(),
      syncType,
      serviceCategory: hintCategory || permanentBillers.get(cleanOpid)?.serviceCategory || 'fastag',
      targetOpid: cleanOpid,
      actorUid: actor.uid,
      actorEmail: actor.email,
      status: 'failed',
      apiCallsMade: 1,
      recordsSaved: 0,
      recordsFailed: 1,
      quotaRemaining: quotaInfo.remaining ?? -1,
      message: `OPID ${cleanOpid} failed (existing cached record preserved): ${msg}`.slice(0, 390),
      startedAtIso,
      completedAtIso: new Date().toISOString(),
    };
    pushSyncHistory(run);
    throw err;
  } finally {
    activeSyncState.inProgress = false;
    activeSyncState.syncType = '';
    activeSyncState.startedAtIso = '';
    activeSyncState.progressMessage = '';
  }
}

// ============================================================================
// 3. LIVE DYNAMIC TRANSACTION ENDPOINTS (ALWAYS LIVE — NEVER CACHED)
// ============================================================================
function sanitizeBbpsParamValue(
  raw: string,
  isVehicleOrAlphanumeric: boolean,
): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (isVehicleOrAlphanumeric) {
    return trimmed.replace(/[\s-]+/g, '').toUpperCase();
  }
  return trimmed;
}

function isNoBillDataMessage(rawMessage: string): boolean {
  return /no\s+bill\s+(data|found|due|available|pending)|bill\s+(not\s+found|not\s+available|already\s+paid)|no\s+(pending\s+)?challan|no\s+dues?\s+(found|pending|available)|record\s+not\s+found/i.test(
    rawMessage,
  );
}

function buildMappedOptParams(
  params: Record<string, string>,
  requiredParams?: BbpsRequiredParam[],
  serviceCategory?: BbpsServiceCategory,
): { number: string; optFields: Record<string, string> } {
  const isVehicleService = serviceCategory === 'echallan' || serviceCategory === 'fastag';
  let primaryNumber = sanitizeBbpsParamValue(params.number || '', isVehicleService);
  const optFields: Record<string, string> = {};

  if (requiredParams && requiredParams.length > 0) {
    for (const def of requiredParams) {
      const rawVal = params[def.slot] ?? params[def.name] ?? '';
      const shouldNormalize =
        def.dataType === 'alphanumeric' ||
        (def.slot === 'number' && isVehicleService) ||
        /vehicle|registration|vrn|challan|fastag|tag/i.test(def.label || '');
      const val = sanitizeBbpsParamValue(rawVal, shouldNormalize);
      if (def.slot === 'number') {
        if (val) primaryNumber = val;
      } else if (val) {
        optFields[def.slot] = val;
      }
    }
  } else {
    for (let i = 1; i <= 10; i++) {
      const slot = `opt${i}`;
      const val = (params[slot] || '').trim();
      if (val) optFields[slot] = val;
    }
  }

  return { number: primaryNumber, optFields };
}

function resolveBbpsMobile(rawMobile?: string, params?: Record<string, string>): string {
  const candidate = (rawMobile || params?.mobile || '').replace(/\D+/g, '');
  if (candidate.length === 10 && /^[6-9]\d{9}$/.test(candidate)) {
    return candidate;
  }
  if (candidate.length === 12 && candidate.startsWith('91') && /^[6-9]\d{9}$/.test(candidate.slice(2))) {
    return candidate.slice(2);
  }
  return '9110179556';
}

function generateNumericOrderId(): string {
  const tsPart = String(Date.now()).slice(-11);
  const rndPart = String(crypto.randomInt(100, 999));
  return `${tsPart}${rndPart}`;
}

export async function validateBbpsBill(input: {
  serviceCategory: BbpsServiceCategory;
  opid: string;
  params: Record<string, string>;
  amount?: number;
  mobile?: string;
}): Promise<BbpsValidationResult> {
  const cfg = resolveEndpoints(input.serviceCategory);
  if (!cfg.configured) {
    throw new Error(
      'KWIKAPI_NOT_CONFIGURED: VahanJankari BBPS API key is not configured on the server yet.',
    );
  }

  const cleanOpid = input.opid.trim();
  // STRICTLY DB-FIRST: read operator metadata from permanent store — NEVER call operatorFetch.php here!
  const storedDetail = permanentOperatorDetails.get(cleanOpid);
  const storedBiller = permanentBillers.get(cleanOpid);

  if (!storedDetail && !storedBiller) {
    throw new Error(
      `BILLER_DETAILS_NOT_SYNCED: Biller OPID ${cleanOpid} is not synchronized in the database yet. Please ask an administrator to sync this biller first.`,
    );
  }

  const billFetchSupported = storedDetail?.billFetchSupported ?? storedBiller?.billFetchSupported ?? false;
  const operatorName = storedDetail?.operatorName || storedBiller?.operatorName || `OPID ${cleanOpid}`;
  const minAmount = storedDetail?.minAmount ?? storedBiller?.minAmount ?? 1;
  const maxAmount = storedDetail?.maxAmount ?? storedBiller?.maxAmount ?? 100000;

  if (!billFetchSupported) {
    throw new Error(
      `BILL_FETCH_UNSUPPORTED: ${operatorName} (opid ${cleanOpid}) does not support live bill fetch. Enter the amount manually (₹${minAmount}–₹${maxAmount}).`,
    );
  }

  const { number, optFields } = buildMappedOptParams(
    input.params,
    storedDetail?.requiredParams,
    input.serviceCategory,
  );
  if (!number) {
    throw new Error('VALIDATION_ERROR: Primary customer/vehicle number parameter is required.');
  }

  const validationOrderId = generateNumericOrderId();
  const mobile = resolveBbpsMobile(input.mobile, input.params);
  const validationAmount =
    input.amount && input.amount > 0 ? input.amount : Math.max(minAmount > 0 ? minAmount : 10, 10);

  const payload: Record<string, string> = {
    api_key: cfg.apiKey,
    opid: cleanOpid,
    number,
    amount: String(validationAmount),
    order_id: validationOrderId,
    mobile,
    ...optFields,
    opt8: optFields.opt8 || 'Bills',
  };

  const startedAt = Date.now();
  try {
    const { httpStatus, json } = await postKwikApiForm(cfg.validationUrl, payload, 'POST');
    const sanitized = sanitizeResponseObject(json);
    const root =
      sanitized.response && typeof sanitized.response === 'object' && !Array.isArray(sanitized.response)
        ? (sanitized.response as Record<string, unknown>)
        : sanitized.data && typeof sanitized.data === 'object' && !Array.isArray(sanitized.data)
          ? (sanitized.data as Record<string, unknown>)
          : sanitized;

    const status = normalizeProviderStatus(sanitized);
    const dueAmount = Math.max(
      0,
      pickNumber(
        root,
        ['due_amount', 'dueAmount', 'bill_amount', 'billAmount', 'amount', 'net_amount', 'balance'],
        0,
      ),
    );
    const customerName = pickString(
      root,
      ['customer_name', 'customerName', 'consumer_name', 'customername', 'name', 'owner_name', 'violator_name'],
      'Not Provided',
    );
    const billNumber = pickString(
      root,
      ['bill_number', 'billNumber', 'billnumber', 'challan_number', 'challanNumber', 'bill_no'],
      '',
    );
    const billDate = pickString(root, ['bill_date', 'billDate', 'billdate', 'challan_date'], '');
    const dueDate = pickString(root, ['due_date', 'dueDate', 'duedate', 'last_date'], '');
    const referenceId = pickString(
      root,
      ['refrence_id', 'reference_id', 'ref_id', 'bill_fetch_id', 'fetch_id', 'request_id'],
      pickString(sanitized, ['refrence_id', 'reference_id', 'ref_id'], ''),
    );
    const billPeriod = pickString(root, ['bill_period', 'billPeriod', 'cycle'], '');
    const rawStatusMessage = pickString(
      sanitized,
      ['message', 'msg', 'error', 'status_message'],
      status === 'SUCCESS' ? 'Details fetched successfully from VahanJankari.' : 'Unable to fetch bill details.',
    );

    const isProviderWalletLow =
      status !== 'SUCCESS' &&
      /insufficient\s+balance|low\s+balance|wallet\s+balance/i.test(rawStatusMessage);

    const isNoBillFound =
      httpStatus < 400 &&
      status !== 'SUCCESS' &&
      !isProviderWalletLow &&
      isNoBillDataMessage(rawStatusMessage);

    const statusMessage = isProviderWalletLow
      ? input.serviceCategory === 'fastag'
        ? `Live FASTag balance lookup is temporarily unavailable from the biller gateway. You can enter your recharge amount (₹${minAmount}–₹${maxAmount.toLocaleString('en-IN')}) manually below and continue with ₹0 service fee.`
        : 'Live eChallan fetch is temporarily unavailable from the biller gateway. Please try again shortly or contact support.'
      : isNoBillFound
        ? input.serviceCategory === 'echallan'
          ? `No pending eChallan dues found for ${number} under ${operatorName}. If you are checking a different state, select that state's traffic police biller or verify the vehicle registration number.`
          : `No active bill details returned for ${number} under ${operatorName}. Please verify the vehicle registration number and selected FASTag issuer bank.`
        : rawStatusMessage;

    const additionalDetails: Record<string, string> = {};
    for (const [k, v] of Object.entries(root)) {
      if (v === null || v === undefined || typeof v === 'object') continue;
      const str = String(v).trim();
      if (!str) continue;
      if (['status', 'message', 'msg', 'code', 'success'].includes(k.toLowerCase())) continue;
      additionalDetails[k] = str;
    }
    if (isNoBillFound) {
      additionalDetails.vehicle_number = number;
      additionalDetails.biller_name = operatorName;
      additionalDetails.bill_status =
        input.serviceCategory === 'echallan' ? 'NO_PENDING_CHALLAN' : 'NO_BILL_DUE';
    }

    const valid = httpStatus < 400 && status === 'SUCCESS';
    const manualFallbackAllowed =
      !valid && input.serviceCategory === 'fastag' && isProviderWalletLow;

    recordApiStat(
      'live_bill_enquiry',
      valid || isNoBillFound ? 'SUCCESS' : 'FAILED',
      `${input.serviceCategory.toUpperCase()} OPID ${cleanOpid}: ${rawStatusMessage}`,
    );

    recordCallLog({
      environment: cfg.env,
      action: 'validation',
      service: input.serviceCategory,
      opid: cleanOpid,
      orderId: validationOrderId,
      providerStatus: valid ? 'SUCCESS' : isNoBillFound ? 'NO_BILL_DUE' : 'FAILED',
      httpStatus,
      charged: false,
      cached: false,
      durationMs: Date.now() - startedAt,
      message: rawStatusMessage.slice(0, 140),
    });

    return {
      valid,
      providerStatus: valid ? 'SUCCESS' : 'FAILED',
      opid: cleanOpid,
      validationOrderId,
      referenceId,
      customerName: isNoBillFound ? 'No Pending Dues' : customerName,
      billNumber,
      billDate,
      dueDate,
      dueAmount: isNoBillFound ? 0 : dueAmount,
      billPeriod,
      statusMessage,
      additionalDetails,
      rawResponse: isProviderWalletLow
        ? { status: 'FAILED', reason: 'PROVIDER_TEMPORARILY_UNAVAILABLE' }
        : sanitized,
      environment: cfg.env,
      ...(manualFallbackAllowed ? { manualFallbackAllowed: true } : {}),
      ...(isNoBillFound ? { noBillFound: true } : {}),
      ...(isProviderWalletLow
        ? { providerErrorCode: 'PROVIDER_WALLET_LOW' }
        : isNoBillFound
          ? { providerErrorCode: 'NO_BILL_DATA' }
          : {}),
    };
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.startsWith('KWIKAPI_') ||
        err.message.startsWith('BILL_FETCH_') ||
        err.message.startsWith('BILLER_') ||
        err.message.startsWith('VALIDATION_'))
    ) {
      throw err;
    }
    const msg = err instanceof Error ? err.message : 'VahanJankari bill validation request failed.';
    recordApiStat('live_bill_enquiry', 'ERROR', `OPID ${cleanOpid}: ${msg}`);
    recordCallLog({
      environment: cfg.env,
      action: 'validation',
      service: input.serviceCategory,
      opid: cleanOpid,
      orderId: validationOrderId,
      providerStatus: 'ERROR',
      httpStatus: 502,
      charged: false,
      cached: false,
      durationMs: Date.now() - startedAt,
      message: msg,
    });
    throw new Error(`KWIKAPI_VALIDATION_ERROR: ${msg}`);
  }
}

export function generateUniqueKwikOrderId(_serviceCategory: BbpsServiceCategory): string {
  return generateNumericOrderId();
}

export async function executeBbpsPayment(input: {
  serviceCategory: BbpsServiceCategory;
  opid: string;
  amount: number;
  params: Record<string, string>;
  referenceId?: string;
  customOrderId?: string;
  mobile?: string;
}): Promise<BbpsPaymentResult> {
  const cfg = resolveEndpoints(input.serviceCategory);
  if (!cfg.configured) {
    throw new Error(
      'KWIKAPI_NOT_CONFIGURED: VahanJankari BBPS API key is not configured on the server yet.',
    );
  }

  const cleanOpid = input.opid.trim();
  // STRICTLY DB-FIRST: read operator limits & required_params from permanent store — NEVER call operatorFetch.php!
  const storedDetail = permanentOperatorDetails.get(cleanOpid);
  const storedBiller = permanentBillers.get(cleanOpid);
  if (!storedDetail && !storedBiller) {
    throw new Error(
      `BILLER_DETAILS_NOT_SYNCED: Biller OPID ${cleanOpid} is not synchronized in the database yet. Sync this OPID in Admin Dashboard before processing payment.`,
    );
  }

  const minAmount = storedDetail?.minAmount ?? storedBiller?.minAmount ?? 1;
  const maxAmount = storedDetail?.maxAmount ?? storedBiller?.maxAmount ?? 100000;
  const operatorName = storedDetail?.operatorName || storedBiller?.operatorName || `OPID ${cleanOpid}`;

  if (input.amount < minAmount || input.amount > maxAmount) {
    throw new Error(
      `VALIDATION_ERROR: Amount ₹${input.amount} is outside ${operatorName}'s allowed range (₹${minAmount}–₹${maxAmount}).`,
    );
  }

  const { number, optFields } = buildMappedOptParams(
    input.params,
    storedDetail?.requiredParams,
    input.serviceCategory,
  );
  if (!number) {
    throw new Error('VALIDATION_ERROR: Primary customer/vehicle number is required for BBPS payment.');
  }

  const kwikOrderId =
    input.customOrderId && /^[A-Z0-9]{10,36}$/.test(input.customOrderId)
      ? input.customOrderId
      : generateUniqueKwikOrderId(input.serviceCategory);
  const mobile = resolveBbpsMobile(input.mobile, input.params);

  const payload: Record<string, string> = {
    api_key: cfg.apiKey,
    opid: cleanOpid,
    number,
    amount: String(input.amount),
    order_id: kwikOrderId,
    mobile,
    ...optFields,
    opt8: optFields.opt8 || 'Bills',
  };
  if (input.referenceId?.trim()) {
    payload.refrence_id = input.referenceId.trim();
    payload.reference_id = input.referenceId.trim();
  }

  const startedAt = Date.now();
  try {
    const { httpStatus, json } = await postKwikApiForm(cfg.paymentUrl, payload, 'POST');
    const sanitized = sanitizeResponseObject(json);
    const root =
      sanitized.response && typeof sanitized.response === 'object' && !Array.isArray(sanitized.response)
        ? (sanitized.response as Record<string, unknown>)
        : sanitized.data && typeof sanitized.data === 'object' && !Array.isArray(sanitized.data)
          ? (sanitized.data as Record<string, unknown>)
          : sanitized;

    const providerStatus = httpStatus >= 500 ? 'PENDING' : normalizeProviderStatus(sanitized);
    const providerTxId = pickString(
      root,
      ['txid', 'tx_id', 'txn_id', 'transaction_id', 'kwik_id', 'id'],
      pickString(sanitized, ['txid', 'tx_id', 'txn_id', 'transaction_id'], ''),
    );
    const operatorRef = pickString(
      root,
      ['opr_id', 'operator_ref', 'operator_id_ref', 'bank_ref', 'utr'],
      pickString(sanitized, ['opr_id', 'operator_ref'], ''),
    );
    const bbpsRefId = pickString(
      root,
      ['bbps_ref_id', 'bbps_reference_id', 'reference_id', 'ref_id'],
      pickString(sanitized, ['bbps_ref_id', 'reference_id'], input.referenceId || ''),
    );
    const message = pickString(
      sanitized,
      ['message', 'msg', 'error', 'status_message'],
      providerStatus === 'SUCCESS'
        ? 'BBPS transaction confirmed SUCCESS by VahanJankari.'
        : providerStatus === 'PENDING'
          ? 'Transaction is PENDING. Verify final status via VahanJankari live status check.'
          : 'Transaction FAILED at provider.',
    );

    recordApiStat(
      'payment',
      providerStatus === 'FAILED' ? 'FAILED' : 'SUCCESS',
      `Order ${kwikOrderId} OPID ${cleanOpid} (${providerStatus}): ${message}`,
    );

    recordCallLog({
      environment: cfg.env,
      action: 'payment',
      service: input.serviceCategory,
      opid: cleanOpid,
      orderId: kwikOrderId,
      providerStatus,
      httpStatus,
      charged: providerStatus === 'SUCCESS' || providerStatus === 'PENDING',
      cached: false,
      durationMs: Date.now() - startedAt,
      message: message.slice(0, 140),
    });

    return {
      providerStatus,
      kwikOrderId,
      providerTxId,
      operatorRef,
      bbpsRefId,
      opid: cleanOpid,
      amount: input.amount,
      message,
      rawResponse: sanitized,
      environment: cfg.env,
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'Payment request timed out. Transaction is PENDING — verify final status via VahanJankari before retrying.'
        : err instanceof Error
          ? err.message
          : 'Network error during payment. Verify via VahanJankari live status check.';

    recordApiStat('payment', 'ERROR', `Order ${kwikOrderId}: ${msg}`);
    recordCallLog({
      environment: cfg.env,
      action: 'payment',
      service: input.serviceCategory,
      opid: cleanOpid,
      orderId: kwikOrderId,
      providerStatus: 'PENDING',
      httpStatus: 504,
      charged: true,
      cached: false,
      durationMs: Date.now() - startedAt,
      message: msg.slice(0, 140),
    });

    return {
      providerStatus: 'PENDING',
      kwikOrderId,
      providerTxId: '',
      operatorRef: '',
      bbpsRefId: input.referenceId || '',
      opid: cleanOpid,
      amount: input.amount,
      message: msg,
      rawResponse: { network_pending: true, detail: msg },
      environment: cfg.env,
    };
  }
}

export async function checkBbpsTransactionStatus(input: {
  serviceCategory: BbpsServiceCategory;
  orderId: string;
}): Promise<BbpsStatusResult> {
  const cfg = resolveEndpoints(input.serviceCategory);
  if (!cfg.configured) {
    throw new Error(
      'KWIKAPI_NOT_CONFIGURED: VahanJankari BBPS API key is not configured on the server yet.',
    );
  }

  const cleanOrderId = input.orderId.trim();
  if (!/^[A-Za-z0-9_\-]{6,64}$/.test(cleanOrderId)) {
    throw new Error('VALIDATION_ERROR: Invalid VahanJankari order ID.');
  }

  const startedAt = Date.now();
  try {
    const { httpStatus, json } = await postKwikApiForm(
      cfg.statusUrl,
      {
        api_key: cfg.apiKey,
        order_id: cleanOrderId,
      },
      'POST',
    );

    const sanitized = sanitizeResponseObject(json);
    const root =
      sanitized.response && typeof sanitized.response === 'object' && !Array.isArray(sanitized.response)
        ? (sanitized.response as Record<string, unknown>)
        : sanitized.data && typeof sanitized.data === 'object' && !Array.isArray(sanitized.data)
          ? (sanitized.data as Record<string, unknown>)
          : sanitized;

    const providerStatus = httpStatus >= 500 ? 'PENDING' : normalizeProviderStatus(sanitized);
    const providerTxId = pickString(
      root,
      ['txid', 'tx_id', 'txn_id', 'transaction_id'],
      pickString(sanitized, ['txid', 'tx_id', 'txn_id', 'transaction_id'], ''),
    );
    const operatorRef = pickString(
      root,
      ['opr_id', 'operator_ref', 'bank_ref'],
      pickString(sanitized, ['opr_id', 'operator_ref'], ''),
    );
    const bbpsRefId = pickString(
      root,
      ['bbps_ref_id', 'bbps_reference_id', 'reference_id'],
      pickString(sanitized, ['bbps_ref_id', 'reference_id'], ''),
    );
    const amount = Math.max(0, pickNumber(root, ['amount', 'bill_amount'], 0));
    const message = pickString(
      sanitized,
      ['message', 'msg', 'status_message'],
      `Current provider status: ${providerStatus}`,
    );

    recordApiStat(
      'transaction_status',
      providerStatus === 'FAILED' ? 'FAILED' : 'SUCCESS',
      `Order ${cleanOrderId} -> ${providerStatus}`,
    );

    recordCallLog({
      environment: cfg.env,
      action: 'status',
      service: input.serviceCategory,
      opid: '',
      orderId: cleanOrderId,
      providerStatus,
      httpStatus,
      charged: false,
      cached: false,
      durationMs: Date.now() - startedAt,
      message: message.slice(0, 140),
    });

    return {
      providerStatus,
      kwikOrderId: cleanOrderId,
      providerTxId,
      operatorRef,
      bbpsRefId,
      amount,
      message,
      rawResponse: sanitized,
      environment: cfg.env,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to check live VahanJankari transaction status.';
    recordApiStat('transaction_status', 'ERROR', `Order ${cleanOrderId}: ${msg}`);
    recordCallLog({
      environment: cfg.env,
      action: 'status',
      service: input.serviceCategory,
      opid: '',
      orderId: cleanOrderId,
      providerStatus: 'ERROR',
      httpStatus: 502,
      charged: false,
      cached: false,
      durationMs: Date.now() - startedAt,
      message: msg.slice(0, 140),
    });
    throw new Error(`KWIKAPI_STATUS_ERROR: ${msg}`);
  }
}

// ============================================================================
// 4. SNAPSHOT, HYDRATION & DIAGNOSTICS
// ============================================================================
export function getPermanentBbpsCacheSnapshot(): PermanentCacheSnapshot {
  const env = getEnvMode();
  const configured = Boolean(getApiKey(env));
  const categories = Array.from(permanentCategories.values()).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const billers = Array.from(permanentBillers.values()).sort((a, b) => {
    if (a.serviceCategory !== b.serviceCategory) {
      return a.serviceCategory.localeCompare(b.serviceCategory);
    }
    return a.operatorName.localeCompare(b.operatorName);
  });
  const operatorDetails: Record<string, PermanentOperatorDetailRecord> = {};
  for (const [opid, d] of permanentOperatorDetails.entries()) {
    operatorDetails[opid] = d;
  }

  const fastagBillers = billers.filter((b) => b.serviceCategory === 'fastag').length;
  const echallanBillers = billers.filter((b) => b.serviceCategory === 'echallan').length;
  const missingFastagDetails = billers.filter(
    (b) => b.serviceCategory === 'fastag' && b.status === 'ACTIVE' && !permanentOperatorDetails.has(b.opid),
  ).length;
  const missingEchallanDetails = billers.filter(
    (b) => b.serviceCategory === 'echallan' && b.status === 'ACTIVE' && !permanentOperatorDetails.has(b.opid),
  ).length;
  const totalMissingDetails = missingFastagDetails + missingEchallanDetails;

  initDefaultApiStats();
  const apiStats = API_METRIC_ORDER.map((item) => ({ ...apiStatsMap.get(item.key)! }));

  return {
    environment: env,
    configured,
    categories,
    billers,
    operatorDetails,
    counts: {
      totalCategories: categories.length,
      totalBillers: billers.length,
      fastagBillers,
      echallanBillers,
      totalBillerDetails: permanentOperatorDetails.size,
      missingFastagDetails,
      missingEchallanDetails,
      totalMissingDetails,
    },
    meta: { ...permanentMeta },
    apiStats,
    syncHistory: syncHistoryList.slice(0, 50),
    quotaInfo: { ...quotaInfo },
    activeSync: { ...activeSyncState },
    expectedCalls: {
      initialAllBillers: 2,
      allMissingDetails: totalMissingDetails,
      fastagMissingDetails: missingFastagDetails,
      echallanMissingDetails: missingEchallanDetails,
      individualOpid: 1,
    },
  };
}

export function hydratePermanentBbpsCacheFromDb(payload: {
  categories?: PermanentCategoryRecord[];
  billers?: Partial<PermanentBillerRecord>[];
  operatorDetails?: PermanentOperatorDetailRecord[];
  meta?: Partial<PermanentCacheMeta>;
  apiStats?: BbpsApiStatRecord[];
  syncHistory?: BbpsSyncRunRecord[];
}): PermanentCacheSnapshot {
  let changed = false;

  if (Array.isArray(payload.categories)) {
    for (const c of payload.categories) {
      if (!c || !c.categoryId || !c.name) continue;
      if (!permanentCategories.has(c.categoryId)) {
        permanentCategories.set(c.categoryId, c);
        changed = true;
      }
    }
  }

  if (Array.isArray(payload.operatorDetails)) {
    for (const d of payload.operatorDetails) {
      if (!d || !d.opid || !d.operatorName) continue;
      if (!permanentOperatorDetails.has(d.opid)) {
        permanentOperatorDetails.set(d.opid, d);
        changed = true;
      }
    }
  }

  if (Array.isArray(payload.billers)) {
    for (const rawB of payload.billers) {
      const norm = normalizeLoadedBiller(rawB);
      if (!norm) continue;
      const existing = permanentBillers.get(norm.opid);
      if (!existing || (norm.hasFullDetails && !existing.hasFullDetails)) {
        permanentBillers.set(norm.opid, {
          ...existing,
          ...norm,
          hasFullDetails: Boolean(
            norm.hasFullDetails || existing?.hasFullDetails || permanentOperatorDetails.has(norm.opid),
          ),
        });
        changed = true;
      }
    }
  }

  for (const [opid, d] of permanentOperatorDetails.entries()) {
    const b = permanentBillers.get(opid);
    if (b && !b.hasFullDetails) {
      b.hasFullDetails = true;
      b.detailsSyncStatus = 'synced';
      b.detailsSyncedAtIso = d.fetchedAtIso || b.detailsSyncedAtIso;
      changed = true;
    }
  }

  if (payload.meta) {
    if (payload.meta.lastSuccessfulSyncIso && !permanentMeta.lastSuccessfulSyncIso) {
      permanentMeta.lastSuccessfulSyncIso = payload.meta.lastSuccessfulSyncIso;
      changed = true;
    }
    if (
      typeof payload.meta.apiCallsMade === 'number' &&
      payload.meta.apiCallsMade > permanentMeta.apiCallsMade
    ) {
      permanentMeta.apiCallsMade = payload.meta.apiCallsMade;
      changed = true;
    }
    if (
      typeof payload.meta.failedSyncAttempts === 'number' &&
      payload.meta.failedSyncAttempts > permanentMeta.failedSyncAttempts
    ) {
      permanentMeta.failedSyncAttempts = payload.meta.failedSyncAttempts;
      changed = true;
    }
  }

  if (Array.isArray(payload.apiStats)) {
    for (const st of payload.apiStats) {
      if (!st || !apiStatsMap.has(st.metricKey)) continue;
      const current = apiStatsMap.get(st.metricKey)!;
      if (st.totalRequests > current.totalRequests) {
        apiStatsMap.set(st.metricKey, { ...current, ...st });
        changed = true;
      }
    }
  }

  if (Array.isArray(payload.syncHistory)) {
    const existingIds = new Set(syncHistoryList.map((r) => r.runId));
    for (const run of payload.syncHistory) {
      if (run && run.runId && !existingIds.has(run.runId)) {
        syncHistoryList.push(run);
        existingIds.add(run.runId);
        changed = true;
      }
    }
    if (changed) {
      syncHistoryList.sort((a, b) => (b.startedAtIso || '').localeCompare(a.startedAtIso || ''));
      if (syncHistoryList.length > MAX_SYNC_HISTORY) {
        syncHistoryList.length = MAX_SYNC_HISTORY;
      }
    }
  }

  if (changed) {
    saveDiskCache();
  }

  return getPermanentBbpsCacheSnapshot();
}

export function getKwikApiDiagnostics() {
  const env = getEnvMode();
  const configured = Boolean(getApiKey(env));
  let endpoints = {
    billers: '',
    operatorFetch: '',
    echallanValidation: '',
    echallanPayment: '',
    echallanStatus: '',
    fastagValidation: '',
    fastagPayment: '',
    fastagStatus: '',
  };
  try {
    const ec = resolveEndpoints('echallan');
    const ft = resolveEndpoints('fastag');
    endpoints = {
      billers: ec.billersUrl,
      operatorFetch: ec.operatorFetchUrl,
      echallanValidation: ec.validationUrl,
      echallanPayment: ec.paymentUrl,
      echallanStatus: ec.statusUrl,
      fastagValidation: ft.validationUrl,
      fastagPayment: ft.paymentUrl,
      fastagStatus: ft.statusUrl,
    };
  } catch {
    // Non-throwing diagnostics
  }

  const totalCalls = kwikCallLogs.length;
  const chargedCalls = kwikCallLogs.filter((l) => l.charged).length;
  const successCalls = kwikCallLogs.filter((l) => l.providerStatus === 'SUCCESS').length;
  const pendingCalls = kwikCallLogs.filter((l) => l.providerStatus === 'PENDING').length;
  const failedCalls = kwikCallLogs.filter(
    (l) => l.providerStatus === 'FAILED' || l.providerStatus === 'ERROR',
  ).length;

  return {
    provider: 'VahanJankari BBPS',
    environment: env,
    configured,
    endpoints,
    cachedBillerCount: permanentBillers.size,
    cachedOperatorCount: permanentOperatorDetails.size,
    quotaInfo: { ...quotaInfo },
    apiStats: API_METRIC_ORDER.map((item) => ({ ...apiStatsMap.get(item.key)! })),
    billingSummary: {
      totalCalls,
      chargedCalls,
      successCalls,
      pendingCalls,
      failedCalls,
    },
    recentCalls: kwikCallLogs.slice(0, 40),
  };
}

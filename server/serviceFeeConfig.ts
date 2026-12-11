import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { runPostgresMigrations } from './db/migrations.ts';
import { isPostgresConfigured, pgQuery } from './db/postgres.ts';

export type BbpsServiceCategory = 'fastag' | 'echallan';

export type BbpsFeeStatus =
  | 'none'
  | 'pending'
  | 'fetch_fee_collected'
  | 'payment_fee_applied'
  | 'failed'
  | 'refunded';

export type FetchOrderStatus =
  | 'awaiting_payment'
  | 'payment_pending'
  | 'verified'
  | 'rejected'
  | 'refunded';

export interface ServiceFeeConfig {
  fastagFetchingFee: number;
  fastagPaymentFee: number;
  echallanFetchingFee: number;
  echallanPaymentFee: number;
  echallanReportPrice: number;
  updatedBy: string;
  updatedAtIso: string;
}

export interface ServerFetchFeeRecord {
  fetchOrderId: string;
  userId: string;
  serviceCategory: BbpsServiceCategory;
  opid: string;
  customerNumber: string;
  lookupFingerprint: string;
  idempotencyKey: string;
  fetching_fee: number;
  fee_status: BbpsFeeStatus;
  status: FetchOrderStatus;
  utr: string;
  refundReference: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerPaymentQuoteRecord {
  txId: string;
  userId: string;
  serviceCategory: BbpsServiceCategory;
  opid: string;
  customerNumber: string;
  idempotencyKey: string;
  fetchOrderId: string;
  original_bill_amount: number;
  fetching_fee: number;
  payment_service_fee: number;
  final_payable_amount: number;
  fee_status: BbpsFeeStatus;
  providerStatus: 'NOT_INITIATED' | 'PENDING' | 'SUCCESS' | 'FAILED';
  portalPaymentStatus:
    | 'awaiting_payment'
    | 'payment_pending'
    | 'payment_verified'
    | 'payment_rejected'
    | 'refunded';
  createdAtIso: string;
  updatedAtIso: string;
}

interface PersistedFeeStore {
  config: ServiceFeeConfig;
  fetchOrders: Record<string, ServerFetchFeeRecord>;
  paymentQuotes: Record<string, ServerPaymentQuoteRecord>;
}

export const DEFAULT_SERVICE_FEE_CONFIG: ServiceFeeConfig = {
  fastagFetchingFee: 0,
  fastagPaymentFee: 0,
  echallanFetchingFee: 0,
  echallanPaymentFee: 40,
  echallanReportPrice: 10,
  updatedBy: 'system',
  updatedAtIso: new Date().toISOString(),
};

const SERVICE_FEE_CONFIG_KEY = 'service_fees';
const DATA_DIR = process.env.VERCEL
  ? path.join('/tmp', 'vahanjankari-data')
  : path.resolve(process.cwd(), '.data');
const FEE_STORE_FILE = path.join(DATA_DIR, 'service-fee-ledger.json');
const ECHALLAN_SNAPSHOTS_FILE = path.join(DATA_DIR, 'echallan-bbps-snapshots.json');

function roundMoney(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function sanitizeFee(val: unknown, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0 || n > 5000) return fallback;
  return roundMoney(n);
}

function sanitizeServiceFeeConfig(cfg: Partial<ServiceFeeConfig> | undefined): ServiceFeeConfig {
  const rawUpdatedBy = typeof cfg?.updatedBy === 'string' ? cfg.updatedBy : 'system';
  const upgradedEchallanFetchFee =
    rawUpdatedBy === 'system' && cfg?.echallanFetchingFee === 3
      ? 0
      : sanitizeFee(cfg?.echallanFetchingFee, DEFAULT_SERVICE_FEE_CONFIG.echallanFetchingFee);

  return {
    fastagFetchingFee: sanitizeFee(
      cfg?.fastagFetchingFee,
      DEFAULT_SERVICE_FEE_CONFIG.fastagFetchingFee,
    ),
    fastagPaymentFee: sanitizeFee(
      cfg?.fastagPaymentFee,
      DEFAULT_SERVICE_FEE_CONFIG.fastagPaymentFee,
    ),
    echallanFetchingFee: upgradedEchallanFetchFee,
    echallanPaymentFee: sanitizeFee(
      cfg?.echallanPaymentFee,
      DEFAULT_SERVICE_FEE_CONFIG.echallanPaymentFee,
    ),
    echallanReportPrice: Math.max(
      1,
      sanitizeFee(cfg?.echallanReportPrice, DEFAULT_SERVICE_FEE_CONFIG.echallanReportPrice),
    ),
    updatedBy: rawUpdatedBy,
    updatedAtIso:
      typeof cfg?.updatedAtIso === 'string'
        ? cfg.updatedAtIso
        : DEFAULT_SERVICE_FEE_CONFIG.updatedAtIso,
  };
}

function buildLookupFingerprint(
  userId: string,
  serviceCategory: BbpsServiceCategory,
  opid: string,
  customerNumber: string,
): string {
  const cleanUser = userId.trim();
  const cleanOpid = opid.trim().toUpperCase();
  const cleanNum = customerNumber.replace(/[\s\-]+/g, '').toUpperCase().trim();
  return `${cleanUser}::${serviceCategory}::${cleanOpid}::${cleanNum}`;
}

interface FetchOrderRow {
  fetch_order_id: string;
  user_id: string;
  service_category: BbpsServiceCategory;
  opid: string;
  customer_number: string;
  lookup_fingerprint: string;
  idempotency_key: string;
  fetching_fee: string | number;
  fee_status: BbpsFeeStatus;
  status: FetchOrderStatus;
  utr: string;
  refund_reference: string;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapFetchOrderRow(row: FetchOrderRow): ServerFetchFeeRecord {
  return {
    fetchOrderId: row.fetch_order_id,
    userId: row.user_id,
    serviceCategory: row.service_category,
    opid: row.opid,
    customerNumber: row.customer_number,
    lookupFingerprint: row.lookup_fingerprint,
    idempotencyKey: row.idempotency_key,
    fetching_fee: roundMoney(Number(row.fetching_fee)),
    fee_status: row.fee_status,
    status: row.status,
    utr: row.utr || '',
    refundReference: row.refund_reference || '',
    createdAtIso:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    updatedAtIso:
      row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  };
}

interface PaymentQuoteRow {
  tx_id: string;
  user_id: string;
  service_category: BbpsServiceCategory;
  opid: string;
  customer_number: string;
  idempotency_key: string;
  fetch_order_id: string;
  original_bill_amount: string | number;
  fetching_fee: string | number;
  payment_service_fee: string | number;
  final_payable_amount: string | number;
  fee_status: BbpsFeeStatus;
  provider_status: ServerPaymentQuoteRecord['providerStatus'];
  portal_payment_status: ServerPaymentQuoteRecord['portalPaymentStatus'];
  created_at: Date | string;
  updated_at: Date | string;
}

function mapPaymentQuoteRow(row: PaymentQuoteRow): ServerPaymentQuoteRecord {
  return {
    txId: row.tx_id,
    userId: row.user_id,
    serviceCategory: row.service_category,
    opid: row.opid,
    customerNumber: row.customer_number,
    idempotencyKey: row.idempotency_key,
    fetchOrderId: row.fetch_order_id || '',
    original_bill_amount: roundMoney(Number(row.original_bill_amount)),
    fetching_fee: roundMoney(Number(row.fetching_fee)),
    payment_service_fee: roundMoney(Number(row.payment_service_fee)),
    final_payable_amount: roundMoney(Number(row.final_payable_amount)),
    fee_status: row.fee_status,
    providerStatus: row.provider_status,
    portalPaymentStatus: row.portal_payment_status,
    createdAtIso:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    updatedAtIso:
      row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  };
}

// Local offline-dev fallback (used ONLY when DATABASE_URL is not configured)
let localStoreCache: PersistedFeeStore | null = null;

function loadLocalStore(): PersistedFeeStore {
  if (localStoreCache) return localStoreCache;
  try {
    if (fs.existsSync(FEE_STORE_FILE)) {
      const raw = fs.readFileSync(FEE_STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedFeeStore>;
      localStoreCache = {
        config: sanitizeServiceFeeConfig(parsed.config),
        fetchOrders:
          parsed.fetchOrders && typeof parsed.fetchOrders === 'object' ? parsed.fetchOrders : {},
        paymentQuotes:
          parsed.paymentQuotes && typeof parsed.paymentQuotes === 'object'
            ? parsed.paymentQuotes
            : {},
      };
      return localStoreCache;
    }
  } catch (err) {
    console.warn('[ServiceFeeStore] Could not read local fee store, using defaults:', err);
  }
  localStoreCache = {
    config: { ...DEFAULT_SERVICE_FEE_CONFIG },
    fetchOrders: {},
    paymentQuotes: {},
  };
  return localStoreCache;
}

function persistLocalStore(): void {
  if (!localStoreCache) return;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpFile = `${FEE_STORE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(localStoreCache, null, 2), 'utf8');
    fs.renameSync(tmpFile, FEE_STORE_FILE);
  } catch (err) {
    console.warn('[ServiceFeeStore] Local persist warning:', err);
  }
}

export async function getServiceFeeConfig(): Promise<ServiceFeeConfig> {
  if (isPostgresConfigured()) {
    await runPostgresMigrations();
    const res = await pgQuery<{
      config_json: Partial<ServiceFeeConfig>;
      updated_by: string;
      updated_at: Date | string;
    }>(
      `SELECT config_json, updated_by, updated_at
       FROM portal_pricing_config
       WHERE config_key = $1`,
      [SERVICE_FEE_CONFIG_KEY],
    );
    if (res.rows[0]) {
      const row = res.rows[0];
      return sanitizeServiceFeeConfig({
        ...row.config_json,
        updatedBy: row.updated_by || row.config_json?.updatedBy || 'system',
        updatedAtIso:
          row.updated_at instanceof Date
            ? row.updated_at.toISOString()
            : String(row.updated_at || DEFAULT_SERVICE_FEE_CONFIG.updatedAtIso),
      });
    }
    return { ...DEFAULT_SERVICE_FEE_CONFIG };
  }

  return { ...loadLocalStore().config };
}

export async function updateServiceFeeConfig(
  updates: {
    fastagFetchingFee: number;
    fastagPaymentFee: number;
    echallanFetchingFee: number;
    echallanPaymentFee: number;
    echallanReportPrice?: number;
  },
  actorUid: string,
): Promise<ServiceFeeConfig> {
  const current = await getServiceFeeConfig();
  const nextConfig: ServiceFeeConfig = {
    fastagFetchingFee: sanitizeFee(updates.fastagFetchingFee, 0),
    fastagPaymentFee: sanitizeFee(updates.fastagPaymentFee, 0),
    echallanFetchingFee: sanitizeFee(updates.echallanFetchingFee, 0),
    echallanPaymentFee: sanitizeFee(updates.echallanPaymentFee, 40),
    echallanReportPrice: Math.max(
      1,
      sanitizeFee(
        updates.echallanReportPrice ?? current.echallanReportPrice,
        DEFAULT_SERVICE_FEE_CONFIG.echallanReportPrice,
      ),
    ),
    updatedBy: actorUid.slice(0, 128),
    updatedAtIso: new Date().toISOString(),
  };

  if (isPostgresConfigured()) {
    await runPostgresMigrations();
    await pgQuery(
      `INSERT INTO portal_pricing_config (config_key, config_json, updated_by, updated_at)
       VALUES ($1, $2::jsonb, $3, $4::timestamptz)
       ON CONFLICT (config_key) DO UPDATE SET
         config_json = EXCLUDED.config_json,
         updated_by = EXCLUDED.updated_by,
         updated_at = EXCLUDED.updated_at`,
      [SERVICE_FEE_CONFIG_KEY, JSON.stringify(nextConfig), nextConfig.updatedBy, nextConfig.updatedAtIso],
    );
    return { ...nextConfig };
  }

  const store = loadLocalStore();
  store.config = nextConfig;
  persistLocalStore();
  return { ...store.config };
}

export async function getEchallanReportPrice(): Promise<number> {
  const cfg = await getServiceFeeConfig();
  return Math.max(1, cfg.echallanReportPrice || DEFAULT_SERVICE_FEE_CONFIG.echallanReportPrice);
}

export async function getFetchingFeeForCategory(
  serviceCategory: BbpsServiceCategory,
): Promise<number> {
  const cfg = await getServiceFeeConfig();
  return serviceCategory === 'fastag' ? cfg.fastagFetchingFee : cfg.echallanFetchingFee;
}

export async function getPaymentFeeForCategory(
  serviceCategory: BbpsServiceCategory,
): Promise<number> {
  const cfg = await getServiceFeeConfig();
  return serviceCategory === 'fastag' ? cfg.fastagPaymentFee : cfg.echallanPaymentFee;
}

/**
 * Finds an existing active or verified fetch-fee order for the same user + service + opid + number
 * OR matching idempotencyKey so retries/duplicate requests NEVER charge the fetching fee twice.
 */
export async function findReusableFetchOrder(params: {
  userId: string;
  serviceCategory: BbpsServiceCategory;
  opid: string;
  customerNumber: string;
  idempotencyKey?: string;
}): Promise<ServerFetchFeeRecord | null> {
  const fingerprint = buildLookupFingerprint(
    params.userId,
    params.serviceCategory,
    params.opid,
    params.customerNumber,
  );
  const idem = (params.idempotencyKey || '').trim();

  if (isPostgresConfigured()) {
    await runPostgresMigrations();
    const res = await pgQuery<FetchOrderRow>(
      `SELECT *
       FROM bbps_fetch_fee_orders
       WHERE user_id = $1
         AND status IN ('verified', 'awaiting_payment', 'payment_pending')
         AND (lookup_fingerprint = $2 OR ($3 <> '' AND idempotency_key = $3))
       ORDER BY
         CASE WHEN status = 'verified' THEN 0 ELSE 1 END,
         updated_at DESC
       LIMIT 1`,
      [params.userId, fingerprint, idem],
    );
    return res.rows[0] ? mapFetchOrderRow(res.rows[0]) : null;
  }

  const all = Object.values(loadLocalStore().fetchOrders);

  const verifiedMatch = all.find(
    (rec) =>
      rec.userId === params.userId &&
      rec.status === 'verified' &&
      (rec.lookupFingerprint === fingerprint || (idem && rec.idempotencyKey === idem)),
  );
  if (verifiedMatch) return verifiedMatch;

  const pendingMatch = all.find(
    (rec) =>
      rec.userId === params.userId &&
      (rec.status === 'awaiting_payment' || rec.status === 'payment_pending') &&
      (rec.lookupFingerprint === fingerprint || (idem && rec.idempotencyKey === idem)),
  );
  return pendingMatch || null;
}

/**
 * Initiates (or idempotently reuses) a bill-fetching fee order on the server.
 * Frontend fee values are ignored; server calculates strictly from ServiceFeeConfig.
 */
export async function initiateFetchFeeOrder(params: {
  userId: string;
  serviceCategory: BbpsServiceCategory;
  opid: string;
  customerNumber: string;
  idempotencyKey?: string;
}): Promise<{
  required: boolean;
  alreadyCollected: boolean;
  reused: boolean;
  fetching_fee: number;
  fee_status: BbpsFeeStatus;
  record: ServerFetchFeeRecord | null;
}> {
  const configuredFetchFee = await getFetchingFeeForCategory(params.serviceCategory);

  if (configuredFetchFee <= 0) {
    return {
      required: false,
      alreadyCollected: false,
      reused: false,
      fetching_fee: 0,
      fee_status: 'none',
      record: null,
    };
  }

  const existing = await findReusableFetchOrder(params);
  if (existing) {
    return {
      required: true,
      alreadyCollected: existing.status === 'verified',
      reused: true,
      fetching_fee: existing.fetching_fee,
      fee_status: existing.fee_status,
      record: existing,
    };
  }

  const nowIso = new Date().toISOString();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  const fetchOrderId = `VJ-FETCH-${Date.now().toString(36).toUpperCase()}-${suffix}`;
  const fingerprint = buildLookupFingerprint(
    params.userId,
    params.serviceCategory,
    params.opid,
    params.customerNumber,
  );
  const idempotencyKey =
    (params.idempotencyKey || '').trim().slice(0, 80) ||
    crypto.createHash('sha256').update(`${fingerprint}::${Date.now()}`).digest('hex').slice(0, 32);

  const record: ServerFetchFeeRecord = {
    fetchOrderId,
    userId: params.userId,
    serviceCategory: params.serviceCategory,
    opid: params.opid.trim().slice(0, 32),
    customerNumber: params.customerNumber.trim().slice(0, 64),
    lookupFingerprint: fingerprint,
    idempotencyKey,
    fetching_fee: configuredFetchFee,
    fee_status: 'pending',
    status: 'awaiting_payment',
    utr: '',
    refundReference: '',
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };

  if (isPostgresConfigured()) {
    await runPostgresMigrations();
    await pgQuery(
      `INSERT INTO bbps_fetch_fee_orders (
         fetch_order_id, user_id, service_category, opid, customer_number,
         lookup_fingerprint, idempotency_key, fetching_fee, fee_status, status,
         utr, refund_reference, created_at, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::timestamptz, $14::timestamptz)`,
      [
        record.fetchOrderId,
        record.userId,
        record.serviceCategory,
        record.opid,
        record.customerNumber,
        record.lookupFingerprint,
        record.idempotencyKey,
        record.fetching_fee,
        record.fee_status,
        record.status,
        record.utr,
        record.refundReference,
        record.createdAtIso,
        record.updatedAtIso,
      ],
    );
  } else {
    const store = loadLocalStore();
    store.fetchOrders[fetchOrderId] = record;
    persistLocalStore();
  }

  return {
    required: true,
    alreadyCollected: false,
    reused: false,
    fetching_fee: configuredFetchFee,
    fee_status: 'pending',
    record,
  };
}

export async function syncFetchOrderFromFirestore(record: {
  fetchOrderId: string;
  userId: string;
  serviceCategory: BbpsServiceCategory;
  opid: string;
  customerNumber: string;
  idempotencyKey?: string;
  fetching_fee: number;
  fee_status: BbpsFeeStatus;
  status: FetchOrderStatus;
  utr?: string;
  refundReference?: string;
}): Promise<ServerFetchFeeRecord> {
  const nowIso = new Date().toISOString();
  const fingerprint = buildLookupFingerprint(
    record.userId,
    record.serviceCategory,
    record.opid,
    record.customerNumber,
  );

  if (isPostgresConfigured()) {
    await runPostgresMigrations();
    const existing = await getFetchOrderById(record.fetchOrderId);
    const updated: ServerFetchFeeRecord = {
      fetchOrderId: record.fetchOrderId,
      userId: record.userId,
      serviceCategory: record.serviceCategory,
      opid: record.opid,
      customerNumber: record.customerNumber,
      lookupFingerprint: fingerprint,
      idempotencyKey: record.idempotencyKey || existing?.idempotencyKey || record.fetchOrderId,
      fetching_fee: existing ? existing.fetching_fee : roundMoney(record.fetching_fee),
      fee_status: record.fee_status,
      status: record.status,
      utr: record.utr ?? existing?.utr ?? '',
      refundReference: record.refundReference ?? existing?.refundReference ?? '',
      createdAtIso: existing?.createdAtIso || nowIso,
      updatedAtIso: nowIso,
    };

    const res = await pgQuery<FetchOrderRow>(
      `INSERT INTO bbps_fetch_fee_orders (
         fetch_order_id, user_id, service_category, opid, customer_number,
         lookup_fingerprint, idempotency_key, fetching_fee, fee_status, status,
         utr, refund_reference, created_at, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::timestamptz, $14::timestamptz)
       ON CONFLICT (fetch_order_id) DO UPDATE SET
         fee_status = EXCLUDED.fee_status,
         status = EXCLUDED.status,
         utr = EXCLUDED.utr,
         refund_reference = EXCLUDED.refund_reference,
         updated_at = EXCLUDED.updated_at
       RETURNING *`,
      [
        updated.fetchOrderId,
        updated.userId,
        updated.serviceCategory,
        updated.opid,
        updated.customerNumber,
        updated.lookupFingerprint,
        updated.idempotencyKey,
        updated.fetching_fee,
        updated.fee_status,
        updated.status,
        updated.utr,
        updated.refundReference,
        updated.createdAtIso,
        updated.updatedAtIso,
      ],
    );
    return mapFetchOrderRow(res.rows[0]);
  }

  const store = loadLocalStore();
  const existing = store.fetchOrders[record.fetchOrderId];
  const updated: ServerFetchFeeRecord = {
    fetchOrderId: record.fetchOrderId,
    userId: record.userId,
    serviceCategory: record.serviceCategory,
    opid: record.opid,
    customerNumber: record.customerNumber,
    lookupFingerprint: fingerprint,
    idempotencyKey: record.idempotencyKey || existing?.idempotencyKey || record.fetchOrderId,
    fetching_fee: existing ? existing.fetching_fee : roundMoney(record.fetching_fee),
    fee_status: record.fee_status,
    status: record.status,
    utr: record.utr ?? existing?.utr ?? '',
    refundReference: record.refundReference ?? existing?.refundReference ?? '',
    createdAtIso: existing?.createdAtIso || nowIso,
    updatedAtIso: nowIso,
  };
  store.fetchOrders[record.fetchOrderId] = updated;
  persistLocalStore();
  return updated;
}

export async function markFetchOrderUtrSubmitted(
  fetchOrderId: string,
  userId: string,
  utr: string,
): Promise<ServerFetchFeeRecord | null> {
  const cleanUtr = utr.trim().slice(0, 40);
  const nowIso = new Date().toISOString();

  if (isPostgresConfigured()) {
    await runPostgresMigrations();
    const existing = await getFetchOrderById(fetchOrderId);
    if (!existing || existing.userId !== userId) return null;
    if (existing.status === 'verified') return existing;

    const res = await pgQuery<FetchOrderRow>(
      `UPDATE bbps_fetch_fee_orders
       SET utr = $1, status = 'payment_pending', fee_status = 'pending', updated_at = $2::timestamptz
       WHERE fetch_order_id = $3 AND user_id = $4
       RETURNING *`,
      [cleanUtr, nowIso, fetchOrderId, userId],
    );
    return res.rows[0] ? mapFetchOrderRow(res.rows[0]) : null;
  }

  const store = loadLocalStore();
  const rec = store.fetchOrders[fetchOrderId];
  if (!rec || rec.userId !== userId) return null;
  if (rec.status === 'verified') return rec;
  rec.utr = cleanUtr;
  rec.status = 'payment_pending';
  rec.fee_status = 'pending';
  rec.updatedAtIso = nowIso;
  persistLocalStore();
  return rec;
}

export async function adminUpdateFetchOrderStatus(params: {
  fetchOrderId: string;
  status: FetchOrderStatus;
  refundReference?: string;
  fallbackRecord?: {
    userId: string;
    serviceCategory: BbpsServiceCategory;
    opid: string;
    customerNumber: string;
    fetching_fee: number;
    utr?: string;
  };
}): Promise<ServerFetchFeeRecord | null> {
  let rec = await getFetchOrderById(params.fetchOrderId);
  if (!rec && params.fallbackRecord) {
    rec = await syncFetchOrderFromFirestore({
      fetchOrderId: params.fetchOrderId,
      userId: params.fallbackRecord.userId,
      serviceCategory: params.fallbackRecord.serviceCategory,
      opid: params.fallbackRecord.opid,
      customerNumber: params.fallbackRecord.customerNumber,
      fetching_fee: params.fallbackRecord.fetching_fee,
      fee_status: 'pending',
      status: 'payment_pending',
      utr: params.fallbackRecord.utr || '',
    });
  }
  if (!rec) return null;

  let nextFeeStatus: BbpsFeeStatus = 'pending';
  let nextRefundRef = rec.refundReference;
  if (params.status === 'verified') {
    nextFeeStatus = 'fetch_fee_collected';
  } else if (params.status === 'refunded') {
    nextFeeStatus = 'refunded';
    nextRefundRef = (params.refundReference || rec.refundReference || '').slice(0, 64);
  } else if (params.status === 'rejected') {
    nextFeeStatus = 'failed';
  }

  const nowIso = new Date().toISOString();

  if (isPostgresConfigured()) {
    await runPostgresMigrations();
    const res = await pgQuery<FetchOrderRow>(
      `UPDATE bbps_fetch_fee_orders
       SET status = $1, fee_status = $2, refund_reference = $3, updated_at = $4::timestamptz
       WHERE fetch_order_id = $5
       RETURNING *`,
      [params.status, nextFeeStatus, nextRefundRef, nowIso, params.fetchOrderId],
    );
    return res.rows[0] ? mapFetchOrderRow(res.rows[0]) : null;
  }

  const store = loadLocalStore();
  const localRec = store.fetchOrders[params.fetchOrderId];
  if (!localRec) return null;
  localRec.status = params.status;
  localRec.fee_status = nextFeeStatus;
  localRec.refundReference = nextRefundRef;
  localRec.updatedAtIso = nowIso;
  persistLocalStore();
  return localRec;
}

/**
 * Verifies whether a user is authorized to run live bill fetch for a service.
 * For FASTag (fetching fee = 0): always allowed.
 * For eChallan (when fetching fee > 0): requires a verified fetchOrderId OR an existing verified fetch order for the same lookup.
 */
export async function verifyFetchFeeEntitlement(params: {
  userId?: string;
  serviceCategory: BbpsServiceCategory;
  opid: string;
  customerNumber: string;
  fetchOrderId?: string;
}): Promise<{
  allowed: boolean;
  fetching_fee: number;
  fee_status: BbpsFeeStatus;
  fetchOrderId: string;
  errorCode?: string;
  message?: string;
}> {
  const requiredFee = await getFetchingFeeForCategory(params.serviceCategory);
  if (requiredFee <= 0) {
    return {
      allowed: true,
      fetching_fee: 0,
      fee_status: 'none',
      fetchOrderId: '',
    };
  }

  if (!params.userId) {
    return {
      allowed: false,
      fetching_fee: requiredFee,
      fee_status: 'pending',
      fetchOrderId: '',
      errorCode: 'FETCH_FEE_AUTH_REQUIRED',
      message: `Please sign in and complete the ₹${requiredFee} eChallan fetching fee before fetching live challan details.`,
    };
  }

  if (params.fetchOrderId) {
    const rec = await getFetchOrderById(params.fetchOrderId);
    const fingerprint = buildLookupFingerprint(
      params.userId,
      params.serviceCategory,
      params.opid,
      params.customerNumber,
    );
    if (
      rec &&
      rec.userId === params.userId &&
      rec.status === 'verified' &&
      rec.lookupFingerprint === fingerprint
    ) {
      return {
        allowed: true,
        fetching_fee: rec.fetching_fee,
        fee_status: 'fetch_fee_collected',
        fetchOrderId: rec.fetchOrderId,
      };
    }
  }

  const reusable = await findReusableFetchOrder({
    userId: params.userId,
    serviceCategory: params.serviceCategory,
    opid: params.opid,
    customerNumber: params.customerNumber,
  });

  if (reusable && reusable.status === 'verified') {
    return {
      allowed: true,
      fetching_fee: reusable.fetching_fee,
      fee_status: 'fetch_fee_collected',
      fetchOrderId: reusable.fetchOrderId,
    };
  }

  return {
    allowed: false,
    fetching_fee: requiredFee,
    fee_status: 'pending',
    fetchOrderId: reusable?.fetchOrderId || '',
    errorCode: 'FETCH_FEE_REQUIRED',
    message: `A ₹${requiredFee} bill fetching service fee must be verified before fetching live eChallan details.`,
  };
}

/**
 * Authoritative server-side payment fee calculation with idempotency protection.
 * NEVER trusts frontend-supplied fee or total amounts!
 */
export async function calculateServerBbpsPaymentQuote(params: {
  userId: string;
  serviceCategory: BbpsServiceCategory;
  opid: string;
  customerNumber: string;
  billAmount: number;
  idempotencyKey?: string;
  fetchOrderId?: string;
}): Promise<{
  reused: boolean;
  quote: ServerPaymentQuoteRecord;
}> {
  const originalBillAmount = roundMoney(params.billAmount);
  if (!Number.isFinite(originalBillAmount) || originalBillAmount <= 0 || originalBillAmount > 500000) {
    throw new Error('VALIDATION_ERROR: Bill amount must be between ₹1 and ₹5,00,000.');
  }

  const cleanKey = (params.idempotencyKey || '').trim().slice(0, 80);
  if (cleanKey) {
    if (isPostgresConfigured()) {
      await runPostgresMigrations();
      const existingRes = await pgQuery<PaymentQuoteRow>(
        `SELECT *
         FROM bbps_payment_quotes
         WHERE user_id = $1
           AND idempotency_key = $2
           AND service_category = $3
           AND opid = $4
           AND original_bill_amount = $5
           AND portal_payment_status NOT IN ('payment_rejected', 'refunded')
         ORDER BY updated_at DESC
         LIMIT 1`,
        [params.userId, cleanKey, params.serviceCategory, params.opid, originalBillAmount],
      );
      if (existingRes.rows[0]) {
        return { reused: true, quote: mapPaymentQuoteRow(existingRes.rows[0]) };
      }
    } else {
      const existingByKey = Object.values(loadLocalStore().paymentQuotes).find(
        (q) =>
          q.userId === params.userId &&
          q.idempotencyKey === cleanKey &&
          q.serviceCategory === params.serviceCategory &&
          q.opid === params.opid &&
          q.original_bill_amount === originalBillAmount &&
          q.portalPaymentStatus !== 'payment_rejected' &&
          q.portalPaymentStatus !== 'refunded',
      );
      if (existingByKey) {
        return { reused: true, quote: existingByKey };
      }
    }
  }

  const [configuredFetchFee, paymentServiceFee] = await Promise.all([
    getFetchingFeeForCategory(params.serviceCategory),
    getPaymentFeeForCategory(params.serviceCategory),
  ]);

  let verifiedFetchOrderId = '';
  let recordedFetchingFee = 0;

  if (configuredFetchFee > 0) {
    const entitlement = await verifyFetchFeeEntitlement({
      userId: params.userId,
      serviceCategory: params.serviceCategory,
      opid: params.opid,
      customerNumber: params.customerNumber,
      fetchOrderId: params.fetchOrderId,
    });
    if (entitlement.allowed) {
      verifiedFetchOrderId = entitlement.fetchOrderId;
      recordedFetchingFee = entitlement.fetching_fee;
    } else {
      recordedFetchingFee = 0;
    }
  }

  const finalPayableAmount = roundMoney(originalBillAmount + paymentServiceFee);

  const feeStatus: BbpsFeeStatus =
    paymentServiceFee > 0
      ? 'payment_fee_applied'
      : recordedFetchingFee > 0
        ? 'fetch_fee_collected'
        : 'none';

  const nowIso = new Date().toISOString();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  const txId = `BBPS-${Date.now().toString(36).toUpperCase()}-${suffix}`;

  const quote: ServerPaymentQuoteRecord = {
    txId,
    userId: params.userId,
    serviceCategory: params.serviceCategory,
    opid: params.opid.trim().slice(0, 32),
    customerNumber: params.customerNumber.trim().slice(0, 64),
    idempotencyKey: cleanKey || txId,
    fetchOrderId: verifiedFetchOrderId,
    original_bill_amount: originalBillAmount,
    fetching_fee: recordedFetchingFee,
    payment_service_fee: paymentServiceFee,
    final_payable_amount: finalPayableAmount,
    fee_status: feeStatus,
    providerStatus: 'NOT_INITIATED',
    portalPaymentStatus: 'awaiting_payment',
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };

  if (isPostgresConfigured()) {
    await runPostgresMigrations();
    await pgQuery(
      `INSERT INTO bbps_payment_quotes (
         tx_id, user_id, service_category, opid, customer_number, idempotency_key,
         fetch_order_id, original_bill_amount, fetching_fee, payment_service_fee,
         final_payable_amount, fee_status, provider_status, portal_payment_status,
         created_at, updated_at
       )
       VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8, $9, $10,
         $11, $12, $13, $14,
         $15::timestamptz, $16::timestamptz
       )`,
      [
        quote.txId,
        quote.userId,
        quote.serviceCategory,
        quote.opid,
        quote.customerNumber,
        quote.idempotencyKey,
        quote.fetchOrderId,
        quote.original_bill_amount,
        quote.fetching_fee,
        quote.payment_service_fee,
        quote.final_payable_amount,
        quote.fee_status,
        quote.providerStatus,
        quote.portalPaymentStatus,
        quote.createdAtIso,
        quote.updatedAtIso,
      ],
    );
  } else {
    const store = loadLocalStore();
    store.paymentQuotes[txId] = quote;
    persistLocalStore();
  }

  return { reused: false, quote };
}

export async function updateServerPaymentQuoteLifecycle(params: {
  txId: string;
  portalPaymentStatus?: ServerPaymentQuoteRecord['portalPaymentStatus'];
  providerStatus?: ServerPaymentQuoteRecord['providerStatus'];
  fee_status?: BbpsFeeStatus;
}): Promise<ServerPaymentQuoteRecord | null> {
  const existing = await getPaymentQuoteById(params.txId);
  if (!existing) return null;

  const nextPortalStatus = params.portalPaymentStatus ?? existing.portalPaymentStatus;
  const nextProviderStatus = params.providerStatus ?? existing.providerStatus;
  let nextFeeStatus = existing.fee_status;

  if (params.fee_status) {
    nextFeeStatus = params.fee_status;
  } else if (params.portalPaymentStatus === 'refunded') {
    nextFeeStatus = 'refunded';
  } else if (params.providerStatus === 'FAILED' || params.portalPaymentStatus === 'payment_rejected') {
    nextFeeStatus = 'failed';
  } else if (params.providerStatus === 'SUCCESS') {
    nextFeeStatus =
      existing.payment_service_fee > 0
        ? 'payment_fee_applied'
        : existing.fetching_fee > 0
          ? 'fetch_fee_collected'
          : 'none';
  }

  const nowIso = new Date().toISOString();

  if (isPostgresConfigured()) {
    await runPostgresMigrations();
    const res = await pgQuery<PaymentQuoteRow>(
      `UPDATE bbps_payment_quotes
       SET portal_payment_status = $1,
           provider_status = $2,
           fee_status = $3,
           updated_at = $4::timestamptz
       WHERE tx_id = $5
       RETURNING *`,
      [nextPortalStatus, nextProviderStatus, nextFeeStatus, nowIso, params.txId],
    );
    return res.rows[0] ? mapPaymentQuoteRow(res.rows[0]) : null;
  }

  const store = loadLocalStore();
  const quote = store.paymentQuotes[params.txId];
  if (!quote) return null;
  quote.portalPaymentStatus = nextPortalStatus;
  quote.providerStatus = nextProviderStatus;
  quote.fee_status = nextFeeStatus;
  quote.updatedAtIso = nowIso;
  persistLocalStore();
  return quote;
}

export async function getFetchOrderById(
  fetchOrderId: string,
): Promise<ServerFetchFeeRecord | null> {
  if (!fetchOrderId.trim()) return null;

  if (isPostgresConfigured()) {
    await runPostgresMigrations();
    const res = await pgQuery<FetchOrderRow>(
      'SELECT * FROM bbps_fetch_fee_orders WHERE fetch_order_id = $1',
      [fetchOrderId],
    );
    return res.rows[0] ? mapFetchOrderRow(res.rows[0]) : null;
  }

  const rec = loadLocalStore().fetchOrders[fetchOrderId];
  return rec ? { ...rec } : null;
}

export async function getPaymentQuoteById(txId: string): Promise<ServerPaymentQuoteRecord | null> {
  if (!txId.trim()) return null;

  if (isPostgresConfigured()) {
    await runPostgresMigrations();
    const res = await pgQuery<PaymentQuoteRow>(
      'SELECT * FROM bbps_payment_quotes WHERE tx_id = $1',
      [txId],
    );
    return res.rows[0] ? mapPaymentQuoteRow(res.rows[0]) : null;
  }

  const rec = loadLocalStore().paymentQuotes[txId];
  return rec ? { ...rec } : null;
}

// =============================================================================
// Cached Live BBPS eChallan Snapshots (Powers ₹10 PDF Reports across instances
// without triggering extra KwikAPI / external API calls on report unlock)
// =============================================================================
export interface CachedBbpsEchallanSnapshot {
  key: string;
  queryNumber: string;
  opid: string;
  billerName: string;
  customerName: string;
  billNumber: string;
  billDate: string;
  dueDate: string;
  dueAmount: number;
  billPeriod: string;
  referenceId: string;
  statusMessage: string;
  additionalDetails: Record<string, string>;
  rawResponse: Record<string, unknown>;
  environment: 'uat' | 'production';
  fetchedAtIso: string;
}

let echallanSnapshotCache: Record<string, CachedBbpsEchallanSnapshot> | null = null;

function normalizeSnapshotKey(value: string): string {
  return value.replace(/[\s\-]+/g, '').toUpperCase().trim();
}

function loadLocalEchallanSnapshots(): Record<string, CachedBbpsEchallanSnapshot> {
  if (echallanSnapshotCache) return echallanSnapshotCache;
  try {
    if (fs.existsSync(ECHALLAN_SNAPSHOTS_FILE)) {
      const raw = fs.readFileSync(ECHALLAN_SNAPSHOTS_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, CachedBbpsEchallanSnapshot>;
      if (parsed && typeof parsed === 'object') {
        echallanSnapshotCache = parsed;
        return echallanSnapshotCache;
      }
    }
  } catch (err) {
    console.warn('[EchallanSnapshotStore] Could not read local snapshots:', err);
  }
  echallanSnapshotCache = {};
  return echallanSnapshotCache;
}

function persistLocalEchallanSnapshots(map: Record<string, CachedBbpsEchallanSnapshot>): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpFile = `${ECHALLAN_SNAPSHOTS_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(map, null, 2), 'utf8');
    fs.renameSync(tmpFile, ECHALLAN_SNAPSHOTS_FILE);
  } catch (err) {
    console.warn('[EchallanSnapshotStore] Local persist warning:', err);
  }
}

export async function saveCachedBbpsEchallanSnapshot(
  input: Omit<CachedBbpsEchallanSnapshot, 'key' | 'fetchedAtIso'>,
): Promise<CachedBbpsEchallanSnapshot> {
  const cleanKey = normalizeSnapshotKey(input.queryNumber);
  const fetchedAtIso = new Date().toISOString();
  const snapshot: CachedBbpsEchallanSnapshot = {
    ...input,
    key: cleanKey,
    queryNumber: input.queryNumber.trim().toUpperCase().slice(0, 32),
    fetchedAtIso,
  };

  if (isPostgresConfigured()) {
    await runPostgresMigrations();
    if (cleanKey.length >= 2) {
      const keysToUpsert: Array<{ snapshotKey: string; opid: string }> = [
        { snapshotKey: cleanKey, opid: (input.opid || '').trim().toUpperCase() },
      ];
      if (input.opid && input.opid.trim()) {
        const opidUpper = input.opid.trim().toUpperCase();
        keysToUpsert.push({ snapshotKey: `${cleanKey}::${opidUpper}`, opid: opidUpper });
      }
      for (const item of keysToUpsert) {
        await pgQuery(
          `INSERT INTO bbps_echallan_snapshots (snapshot_key, query_number, opid, snapshot_json, fetched_at)
           VALUES ($1, $2, $3, $4::jsonb, $5::timestamptz)
           ON CONFLICT (snapshot_key) DO UPDATE SET
             query_number = EXCLUDED.query_number,
             opid = EXCLUDED.opid,
             snapshot_json = EXCLUDED.snapshot_json,
             fetched_at = EXCLUDED.fetched_at`,
          [
            item.snapshotKey,
            snapshot.queryNumber,
            item.opid,
            JSON.stringify(snapshot),
            fetchedAtIso,
          ],
        );
      }
      // Keep table bounded to 1000 most recent snapshot entries
      await pgQuery(
        `DELETE FROM bbps_echallan_snapshots
         WHERE snapshot_key IN (
           SELECT snapshot_key
           FROM bbps_echallan_snapshots
           ORDER BY fetched_at DESC
           OFFSET 1000
         )`,
      ).catch(() => {});
    }
    return snapshot;
  }

  const map = loadLocalEchallanSnapshots();
  if (cleanKey.length >= 2) {
    map[cleanKey] = snapshot;
    if (input.opid) {
      map[`${cleanKey}::${input.opid.trim().toUpperCase()}`] = snapshot;
    }
  }
  const keys = Object.keys(map);
  if (keys.length > 500) {
    keys
      .sort((a, b) => (map[a]?.fetchedAtIso || '').localeCompare(map[b]?.fetchedAtIso || ''))
      .slice(0, keys.length - 500)
      .forEach((k) => {
        delete map[k];
      });
  }
  persistLocalEchallanSnapshots(map);
  return snapshot;
}

export async function getCachedBbpsEchallanSnapshot(
  queryNumber: string,
  opid?: string,
): Promise<CachedBbpsEchallanSnapshot | null> {
  const cleanKey = normalizeSnapshotKey(queryNumber);
  if (!cleanKey) return null;

  if (isPostgresConfigured()) {
    await runPostgresMigrations();
    const candidateKeys: string[] = [];
    if (opid && opid.trim()) {
      candidateKeys.push(`${cleanKey}::${opid.trim().toUpperCase()}`);
    }
    candidateKeys.push(cleanKey);

    const res = await pgQuery<{ snapshot_key: string; snapshot_json: CachedBbpsEchallanSnapshot }>(
      `SELECT snapshot_key, snapshot_json
       FROM bbps_echallan_snapshots
       WHERE snapshot_key = ANY($1::text[])`,
      [candidateKeys],
    );
    if (res.rows.length > 0) {
      for (const candidate of candidateKeys) {
        const hit = res.rows.find((r) => r.snapshot_key === candidate);
        if (hit) return hit.snapshot_json;
      }
      return res.rows[0].snapshot_json;
    }
    return null;
  }

  const map = loadLocalEchallanSnapshots();
  if (opid && opid.trim()) {
    const exact = map[`${cleanKey}::${opid.trim().toUpperCase()}`];
    if (exact) return exact;
  }
  return map[cleanKey] || null;
}

export function buildBbpsEchallanReportData(
  snapshot: CachedBbpsEchallanSnapshot,
): Record<string, string | number | boolean> {
  const challanList: Array<Record<string, unknown>> = [
    {
      challanNumber: snapshot.billNumber || snapshot.referenceId || snapshot.queryNumber,
      challanDate: snapshot.billDate || 'Not Available',
      dueDate: snapshot.dueDate || 'Not Available',
      amount: snapshot.dueAmount || 0,
      status: snapshot.dueAmount > 0 ? 'Pending' : 'No Pending Dues',
      offence: snapshot.billerName || 'Traffic eChallan (BBPS Verified)',
      place: snapshot.additionalDetails?.Location || snapshot.additionalDetails?.State || snapshot.billerName,
      courtStatus: snapshot.additionalDetails?.Court || 'Standard Traffic Challan',
      referenceId: snapshot.referenceId || '',
    },
  ];

  return {
    registrationNumber: snapshot.queryNumber,
    challanNumber: snapshot.billNumber || snapshot.referenceId || snapshot.queryNumber,
    ownerName: snapshot.customerName || 'Not Available',
    billerName: snapshot.billerName,
    opid: snapshot.opid,
    billDate: snapshot.billDate || 'Not Available',
    dueDate: snapshot.dueDate || 'Not Available',
    billPeriod: snapshot.billPeriod || 'Not Available',
    referenceId: snapshot.referenceId || 'Not Available',
    totalChallans: snapshot.dueAmount > 0 ? 1 : 0,
    pendingChallans: snapshot.dueAmount > 0 ? 1 : 0,
    pendingAmount: snapshot.dueAmount || 0,
    statusMessage: snapshot.statusMessage || 'Verified Live BBPS eChallan Record',
    dataSource: 'VahanJankari Live BBPS eChallan Verification',
    verifiedAt: snapshot.fetchedAtIso,
    challansJson: JSON.stringify(challanList),
    additionalDetailsJson: JSON.stringify(snapshot.additionalDetails || {}),
  };
}

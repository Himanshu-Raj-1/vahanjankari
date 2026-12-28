import crypto from 'crypto';
import { and, desc, eq, gt } from 'drizzle-orm';
import { getEnvConfig } from '../config/env.js';
import { getDb } from '../database/client.js';
import { apiRequestLogs } from '../database/schema.js';
import { logger } from '../utils/logger.js';

export type ProviderStatus = 'SUCCESS' | 'FAILED' | 'PENDING' | 'ERROR';

export interface VehicleFullRecord {
  registrationNumber: string;
  registrationStatus: string;
  manufacturer: string;
  model: string;
  fuelType: string;
  vehicleClass: string;
  registrationDate: string;
  rtoName: string;
  rtoState: string;
  insuranceStatus: string;
  insuranceProvider: string;
  insurancePolicyNumber: string;
  insuranceValidUpto: string;
  pucStatus: string;
  pucNumber: string;
  pucValidUpto: string;
  fitnessValidUpto: string;
  roadTaxStatus: string;
  roadTaxValidUpto: string;
  ownerName: string;
  fatherName: string;
  ownershipSerial: string;
  presentAddress: string;
  permanentAddress: string;
  financier: string;
  chassisNumber: string;
  engineNumber: string;
  normsType: string;
  vehicleColor: string;
  manufacturingDate: string;
  seatingCapacity: string;
  cubicCapacity: string;
  providerPdfUrl: string;
  providerRequestId: string;
  providerCharged: boolean;
  dataSource: string;
}

export interface VehiclePreviewRecord {
  registrationNumber: string;
  registrationStatus: string;
  manufacturer: string;
  model: string;
  fuelType: string;
  vehicleClass: string;
  registrationYear: string;
  rtoName: string;
  insuranceStatus: string;
  pucStatus: string;
  maskedOwnerName: string;
  maskedChassis: string;
  hasOfficialPdf: boolean;
  lockedFields: string[];
}

export interface DlFullRecord {
  licenceNumber: string;
  status: string;
  holderName: string;
  fatherOrHusbandName: string;
  dateOfBirth: string;
  bloodGroup: string;
  issuingRto: string;
  issuingState: string;
  issueDate: string;
  nonTransportValidFrom: string;
  nonTransportValidUpto: string;
  transportValidFrom: string;
  transportValidUpto: string;
  vehicleClasses: string;
  endorsements: string;
  addressCityState: string;
  permanentAddress: string;
  providerPdfUrl: string;
  providerRequestId: string;
  providerCharged: boolean;
  dataSource: string;
}

export interface DlPreviewRecord {
  licenceNumber: string;
  status: string;
  maskedHolderName: string;
  issuingRto: string;
  issuingState: string;
  vehicleClasses: string;
  validityStatus: string;
  hasOfficialPdf: boolean;
  lockedFields: string[];
}

export interface LookupResult<T> {
  found: boolean;
  mode: 'production';
  providerStatus: ProviderStatus;
  charged: boolean | null;
  cached: boolean;
  deduplicated: boolean;
  requestId: string;
  record?: T;
  message?: string;
}

export interface ApiLogEntry {
  logId: string;
  timestamp: string;
  provider: 'Way2API';
  serviceType: 'vehicle' | 'dl';
  endpoint: string;
  queryNumber: string;
  providerStatus: ProviderStatus;
  httpStatus: number;
  messageCode?: string | null;
  providerStatusCode?: string | null;
  providerOrderId?: string | null;
  charged: boolean | null;
  cached: boolean;
  deduplicated: boolean;
  hasPdf: boolean;
  durationMs: number;
  actorUid: string;
  requestId: string;
  message: string;
}

export class Way2ApiError extends Error {
  readonly code: string;
  readonly clientHttpStatus: number;
  readonly upstreamHttpStatus: number;
  readonly charged: boolean | null;
  readonly correlationId: string;
  readonly publicMessage: string;

  constructor(params: {
    code: string;
    clientHttpStatus: number;
    upstreamHttpStatus: number;
    charged: boolean | null;
    correlationId: string;
    publicMessage: string;
  }) {
    super(params.publicMessage);
    this.name = 'Way2ApiError';
    this.code = params.code;
    this.clientHttpStatus = params.clientHttpStatus;
    this.upstreamHttpStatus = params.upstreamHttpStatus;
    this.charged = params.charged;
    this.correlationId = params.correlationId;
    this.publicMessage = params.publicMessage;
  }
}

const SUCCESS_CACHE_TTL_MS = 30 * 60 * 1000;
const FAILED_COOLDOWN_MS = 15 * 1000;
const MAX_CACHE_ENTRIES = 500;
const MAX_MEM_LOGS = 200;

interface CacheEntry<T> {
  result: LookupResult<T>;
  expiresAt: number;
}

const vehicleCache = new Map<string, CacheEntry<VehicleFullRecord>>();
const dlCache = new Map<string, CacheEntry<DlFullRecord>>();
const inFlightVehicle = new Map<string, Promise<LookupResult<VehicleFullRecord>>>();
const inFlightDl = new Map<string, Promise<LookupResult<DlFullRecord>>>();
const pendingLockMemory = new Map<string, { until: number; requestId: string }>();
const recentLogs: ApiLogEntry[] = [];

let customFetchImpl: typeof fetch | null = null;

export function setWay2ApiFetchForTesting(fetchImpl: typeof fetch | null): void {
  customFetchImpl = fetchImpl;
  vehicleCache.clear();
  dlCache.clear();
  inFlightVehicle.clear();
  inFlightDl.clear();
  pendingLockMemory.clear();
  recentLogs.length = 0;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function hashQuery(serviceType: 'vehicle' | 'dl', key: string): string {
  return crypto.createHash('sha256').update(`${serviceType}:${key}`).digest('hex').slice(0, 32);
}

const NEUTRAL_PLACEHOLDERS = new Set([
  'not available',
  'not applicable',
  'none reported',
  'none',
  'n/a',
]);

export function maskKeepFirstLast(value: string): string {
  const cleaned = String(value ?? '').trim();
  if (!cleaned) return 'Not Available';
  if (NEUTRAL_PLACEHOLDERS.has(cleaned.toLowerCase())) {
    return cleaned;
  }
  if (cleaned.length <= 1) return '*';
  if (cleaned.length === 2) return `${cleaned[0]}*`;
  return `${cleaned[0]}${'*'.repeat(cleaned.length - 2)}${cleaned[cleaned.length - 1]}`;
}

export function maskDateFully(value: string): string {
  const cleaned = String(value ?? '').trim();
  if (!cleaned || NEUTRAL_PLACEHOLDERS.has(cleaned.toLowerCase())) {
    return 'Not Available';
  }
  return '**/**/****';
}

export function maskYearFully(value: string): string {
  const cleaned = String(value ?? '').trim();
  if (!cleaned || NEUTRAL_PLACEHOLDERS.has(cleaned.toLowerCase())) {
    return 'Not Available';
  }
  return '****';
}

export function maskPhoneNumber(value: string): string {
  const cleaned = String(value ?? '').trim();
  if (!cleaned || NEUTRAL_PLACEHOLDERS.has(cleaned.toLowerCase())) {
    return 'Not Available';
  }
  const digits = cleaned.replace(/\D/g, '');
  if (!digits) return maskKeepFirstLast(cleaned);
  if (digits.length <= 4) return '*'.repeat(Math.max(digits.length, 6));
  return `${'*'.repeat(Math.max(digits.length - 2, 6))}${digits.slice(-2)}`;
}

export function maskEmailAddress(value: string): string {
  const cleaned = String(value ?? '').trim();
  if (!cleaned || NEUTRAL_PLACEHOLDERS.has(cleaned.toLowerCase())) {
    return 'Not Available';
  }
  if (!cleaned.includes('@')) return maskKeepFirstLast(cleaned);
  const first = cleaned[0] || '*';
  return `${first}***@***.***`;
}

export function maskComplianceStatus(value: string): string {
  const cleaned = String(value ?? '').trim();
  if (!cleaned || NEUTRAL_PLACEHOLDERS.has(cleaned.toLowerCase())) {
    return 'Not Available';
  }
  // Fully mask any embedded date patterns (DD/MM/YYYY, YYYY-MM-DD, DD-MMM-YYYY, 4-digit years)
  const dateMasked = cleaned
    .replace(/\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b/g, '**/**/****')
    .replace(/\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/g, '**/**/****')
    .replace(/\b\d{1,2}[-\s][A-Za-z]{3,9}[-\s]\d{2,4}\b/g, '**/**/****')
    .replace(/\b(19|20)\d{2}\b/g, '****');

  if (dateMasked !== cleaned) {
    // Mask text around dates as well so zero sensitive status details leak
    return dateMasked
      .split(/\s+/)
      .map((tok) => (tok === '**/**/****' || tok === '****' ? tok : maskKeepFirstLast(tok)))
      .join(' ');
  }
  return maskKeepFirstLast(cleaned);
}

function maskIdentifier(id: string): string {
  return maskKeepFirstLast(id);
}

export function sanitizeExternalPdfUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

function sanitizePublicMessage(raw: string, fallback: string): string {
  const clean = raw
    .replace(/\bway\s*2\s*api\b/gi, 'VahanJankari')
    .replace(/Bearer\s+\S+/gi, '[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);
  return clean || fallback;
}

function readStr(sources: Array<Record<string, unknown>>, keys: string[], fallback = 'Not Available'): string {
  for (const obj of sources) {
    for (const key of keys) {
      const value = obj[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
      if (typeof value === 'number' && Number.isFinite(value)) return String(value);
      if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    }
  }
  return fallback;
}

function readNestedStr(root: Record<string, unknown>, paths: string[], fallback = 'Not Available'): string {
  for (const pathStr of paths) {
    let cur: unknown = root;
    for (const part of pathStr.split('.')) {
      if (isRecord(cur) && part in cur) cur = cur[part];
      else {
        cur = undefined;
        break;
      }
    }
    if (typeof cur === 'string' && cur.trim()) return cur.trim();
    if (typeof cur === 'number' && Number.isFinite(cur)) return String(cur);
  }
  return fallback;
}

function readBool(sources: Array<Record<string, unknown>>, keys: string[]): boolean | null {
  for (const obj of sources) {
    for (const key of keys) {
      const v = obj[key];
      if (typeof v === 'boolean') return v;
      if (v === 1 || v === 'true' || v === 'TRUE') return true;
      if (v === 0 || v === 'false' || v === 'FALSE') return false;
    }
  }
  return null;
}

function formatVehicleClasses(r: Record<string, unknown>, d: Record<string, unknown>): string {
  const candidates = [r.cov_details, r.vehicle_classes, r.class_of_vehicle, r.cov, r.cov_list, d.cov_details];
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim()) return val.trim();
    if (Array.isArray(val) && val.length > 0) {
      const items = val
        .map((item) => {
          if (typeof item === 'string') return item.trim();
          if (isRecord(item)) {
            const cov = readStr([item], ['cov', 'class', 'vehicle_class', 'cov_abbr', 'code'], '');
            const desc = readStr([item], ['cov_desc', 'description', 'cov_description'], '');
            return cov && desc ? `${cov} (${desc})` : cov || desc;
          }
          return '';
        })
        .filter(Boolean);
      if (items.length > 0) return items.join(', ');
    }
  }
  return 'Not Available';
}

function formatAddress(r: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const val = r[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
    if (Array.isArray(val)) {
      const parts = val
        .map((item) =>
          typeof item === 'string'
            ? item.trim()
            : isRecord(item)
              ? readStr([item], ['complete_address', 'address', 'full_address', 'city', 'state'], '')
              : '',
        )
        .filter(Boolean);
      if (parts.length > 0) return parts.join(' | ');
    }
    if (isRecord(val)) {
      const combined = [
        readStr([val], ['complete_address', 'address_line_1', 'line1'], ''),
        readStr([val], ['city', 'district'], ''),
        readStr([val], ['state'], ''),
        readStr([val], ['pin', 'pincode'], ''),
      ]
        .filter(Boolean)
        .join(', ');
      if (combined) return combined;
    }
  }
  return 'Not Available';
}

function setBoundedCache<T>(map: Map<string, CacheEntry<T>>, key: string, value: CacheEntry<T>): void {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest) map.delete(oldest);
  }
  map.set(key, value);
}

async function checkPendingGuard(
  serviceType: 'vehicle' | 'dl',
  queryHash: string,
): Promise<{ locked: boolean; requestId?: string; retryAfterSec?: number }> {
  const mem = pendingLockMemory.get(`${serviceType}:${queryHash}`);
  if (mem && mem.until > Date.now()) {
    return {
      locked: true,
      requestId: mem.requestId,
      retryAfterSec: Math.ceil((mem.until - Date.now()) / 1000),
    };
  }

  const db = getDb();
  if (!db) return { locked: false };
  try {
    const now = new Date();
    const [row] = await db
      .select({
        requestId: apiRequestLogs.requestId,
        pendingLockUntil: apiRequestLogs.pendingLockUntil,
      })
      .from(apiRequestLogs)
      .where(
        and(
          eq(apiRequestLogs.serviceType, serviceType),
          eq(apiRequestLogs.queryHash, queryHash),
          eq(apiRequestLogs.providerStatus, 'PENDING'),
          gt(apiRequestLogs.pendingLockUntil, now),
        ),
      )
      .orderBy(desc(apiRequestLogs.createdAt))
      .limit(1);

    if (row?.pendingLockUntil) {
      const untilMs = row.pendingLockUntil.getTime();
      pendingLockMemory.set(`${serviceType}:${queryHash}`, { until: untilMs, requestId: row.requestId });
      return {
        locked: true,
        requestId: row.requestId,
        retryAfterSec: Math.max(1, Math.ceil((untilMs - Date.now()) / 1000)),
      };
    }
  } catch (err) {
    logger.warn('Pending lock lookup skipped', {
      message: err instanceof Error ? err.message : String(err),
    });
  }
  return { locked: false };
}

async function persistApiLog(params: {
  serviceType: 'vehicle' | 'dl';
  endpoint: string;
  queryHash: string;
  maskedQuery: string;
  providerStatus: ProviderStatus;
  httpStatus: number;
  messageCode?: string | null;
  providerStatusCode?: string | null;
  providerOrderId?: string | null;
  charged: boolean | null;
  cached: boolean;
  deduplicated: boolean;
  hasPdf: boolean;
  durationMs: number;
  actorUid: string;
  requestId: string;
  message: string;
  pendingLockUntil?: Date | null;
}): Promise<void> {
  const logId = `W2A-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const entry: ApiLogEntry = {
    logId,
    timestamp: new Date().toISOString(),
    provider: 'Way2API',
    serviceType: params.serviceType,
    endpoint: params.endpoint,
    queryNumber: params.maskedQuery,
    providerStatus: params.providerStatus,
    httpStatus: params.httpStatus,
    messageCode: params.messageCode ?? null,
    providerStatusCode: params.providerStatusCode ?? null,
    providerOrderId: params.providerOrderId ?? null,
    charged: params.charged,
    cached: params.cached,
    deduplicated: params.deduplicated,
    hasPdf: params.hasPdf,
    durationMs: params.durationMs,
    actorUid: params.actorUid,
    requestId: params.requestId,
    message: params.message,
  };
  recentLogs.unshift(entry);
  if (recentLogs.length > MAX_MEM_LOGS) recentLogs.length = MAX_MEM_LOGS;

  if (params.providerStatus === 'PENDING' && params.pendingLockUntil) {
    pendingLockMemory.set(`${params.serviceType}:${params.queryHash}`, {
      until: params.pendingLockUntil.getTime(),
      requestId: params.requestId,
    });
  }

  const db = getDb();
  if (!db) return;
  try {
    await db.insert(apiRequestLogs).values({
      logId,
      provider: 'Way2API',
      serviceType: params.serviceType,
      endpoint: params.endpoint,
      queryHash: params.queryHash,
      maskedQuery: params.maskedQuery,
      providerStatus: params.providerStatus,
      httpStatus: params.httpStatus,
      messageCode: params.messageCode ?? null,
      providerStatusCode: params.providerStatusCode ?? null,
      providerOrderId: params.providerOrderId ?? null,
      charged: params.charged,
      cached: params.cached,
      deduplicated: params.deduplicated,
      hasPdf: params.hasPdf,
      durationMs: params.durationMs,
      actorUid: params.actorUid,
      requestId: params.requestId,
      message: params.message.slice(0, 400),
      pendingLockUntil: params.pendingLockUntil ?? null,
    });
  } catch (err) {
    logger.warn('Unable to persist API request log to PostgreSQL', {
      message: err instanceof Error ? err.message : String(err),
    });
  }
}

function parseEnvelope(raw: Record<string, unknown>, httpStatus: number) {
  const dataObj = isRecord(raw.data) ? raw.data : {};
  const resultObj = isRecord(dataObj.result)
    ? dataObj.result
    : isRecord(raw.result)
      ? raw.result
      : dataObj;

  const statusStr = readStr([raw, dataObj], ['status', 'transaction_status', 'txn_status', 'api_status'], '').toUpperCase();
  const messageCode = readStr([raw, dataObj, resultObj], ['message_code', 'error_code', 'code'], '').toUpperCase() || null;
  const providerStatusCode = readStr([raw, dataObj], ['status_code', 'statusCode'], '') || null;
  const orderId = readStr([raw, dataObj, resultObj], ['order_id', 'orderId'], '') || null;
  const charged = readBool([raw, dataObj, isRecord(raw.meta) ? raw.meta : {}, resultObj], ['charged', 'is_charged', 'billed']);
  const message = readStr([raw, dataObj, resultObj], ['message', 'error_message', 'error', 'status_message', 'detail'], '');
  const requestId = readStr(
    [raw, dataObj, resultObj],
    ['order_id', 'request_id', 'transaction_id', 'reference_id', 'txn_id', 'id'],
    `VJ-${Date.now().toString(36).toUpperCase()}`,
  );

  let providerStatus: ProviderStatus = 'ERROR';
  if (['SUCCESS', 'COMPLETED', 'OK', '200'].includes(statusStr) || raw.success === true || dataObj.success === true) {
    providerStatus = 'SUCCESS';
  } else if (['PENDING', 'PROCESSING', 'IN_PROGRESS', 'QUEUED'].includes(statusStr) || httpStatus === 202) {
    providerStatus = 'PENDING';
  } else if (['FAILED', 'FAIL', 'NOT_FOUND', 'INVALID'].includes(statusStr) || raw.success === false || dataObj.success === false) {
    providerStatus = 'FAILED';
  } else if (httpStatus >= 200 && httpStatus < 300 && Object.keys(resultObj).length > 0) {
    providerStatus = 'SUCCESS';
  }

  const pdfCandidate =
    resultObj.pdf_url ?? resultObj.pdfUrl ?? resultObj.pdf ?? resultObj.document_url ?? dataObj.pdf_url ?? raw.pdf_url ?? '';
  const pdfUrl = sanitizeExternalPdfUrl(pdfCandidate);

  return {
    providerStatus,
    charged,
    message,
    messageCode,
    providerStatusCode,
    orderId,
    requestId,
    dataObj,
    resultObj,
    pdfUrl,
  };
}

function classifyUpstreamHttpError(
  serviceType: 'vehicle' | 'dl',
  httpStatus: number,
  env: ReturnType<typeof parseEnvelope>,
  correlationId: string,
): Way2ApiError | null {
  const label = serviceType === 'vehicle' ? 'RC' : 'DL';
  const msgCode = (env.messageCode || '').toUpperCase();

  if (httpStatus === 401 || msgCode === 'MISSING_API_KEY' || msgCode === 'INVALID_API_KEY') {
    return new Way2ApiError({
      code: 'VERIFICATION_AUTH_ERROR',
      clientHttpStatus: 502,
      upstreamHttpStatus: httpStatus,
      charged: env.charged,
      correlationId,
      publicMessage: 'Verification service authentication failed. Check WAY2API_API_KEY configuration.',
    });
  }
  if (httpStatus === 402 || msgCode === 'INSUFFICIENT_BALANCE') {
    return new Way2ApiError({
      code: 'VERIFICATION_BILLING_ERROR',
      clientHttpStatus: 402,
      upstreamHttpStatus: httpStatus,
      charged: env.charged,
      correlationId,
      publicMessage: `VahanJankari ${label} verification service is temporarily unavailable due to credit limit.`,
    });
  }
  if (httpStatus === 403 || msgCode === 'NO_API_ACCESS') {
    return new Way2ApiError({
      code: 'VERIFICATION_ACCESS_DENIED',
      clientHttpStatus: 502,
      upstreamHttpStatus: httpStatus,
      charged: env.charged,
      correlationId,
      publicMessage: `VahanJankari ${label} verification access is not enabled for this server account.`,
    });
  }
  if (httpStatus === 422) {
    return new Way2ApiError({
      code: 'VERIFICATION_VALIDATION_ERROR',
      clientHttpStatus: 422,
      upstreamHttpStatus: httpStatus,
      charged: env.charged,
      correlationId,
      publicMessage: sanitizePublicMessage(
        env.message,
        serviceType === 'vehicle'
          ? 'Invalid vehicle registration number format.'
          : 'Invalid driving licence number or Date of Birth (DD/MM/YYYY).',
      ),
    });
  }
  if (httpStatus === 429 || msgCode === 'RATE_LIMITED') {
    return new Way2ApiError({
      code: 'VERIFICATION_RATE_LIMITED',
      clientHttpStatus: 429,
      upstreamHttpStatus: httpStatus,
      charged: env.charged,
      correlationId,
      publicMessage: 'Verification provider is receiving too many requests. Please wait a moment.',
    });
  }
  if (httpStatus >= 500 || msgCode === 'PROVIDER_UNAVAILABLE') {
    return new Way2ApiError({
      code: 'VERIFICATION_SERVICE_UNAVAILABLE',
      clientHttpStatus: 503,
      upstreamHttpStatus: httpStatus,
      charged: env.charged,
      correlationId,
      publicMessage: `VahanJankari ${label} verification service is temporarily unavailable. Please retry shortly.`,
    });
  }
  return null;
}

async function postWay2Api(
  serviceType: 'vehicle' | 'dl',
  body: Record<string, string>,
  correlationId: string,
): Promise<{ httpStatus: number; json: Record<string, unknown>; endpoint: string }> {
  const cfg = getEnvConfig().way2api;
  const endpoint = serviceType === 'vehicle' ? cfg.rcUrl : cfg.dlUrl;

  if (!cfg.configured) {
    throw new Way2ApiError({
      code: 'WAY2API_KEY_NOT_CONFIGURED',
      clientHttpStatus: 503,
      upstreamHttpStatus: 0,
      charged: false,
      correlationId,
      publicMessage: 'WAY2API_API_KEY is not configured on the server yet.',
    });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
  const activeFetch = customFetchImpl || fetch;

  try {
    const res = await activeFetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(text);
      if (isRecord(parsed)) json = parsed;
    } catch {
      json = { status: 'ERROR', message: text.slice(0, 200) };
    }
    return { httpStatus: res.status, json, endpoint };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Way2ApiError({
        code: 'VERIFICATION_TIMEOUT',
        clientHttpStatus: 504,
        upstreamHttpStatus: 0,
        charged: null,
        correlationId,
        publicMessage: 'Verification request timed out. Please retry in a moment.',
      });
    }
    throw new Way2ApiError({
      code: 'VERIFICATION_UPSTREAM_ERROR',
      clientHttpStatus: 502,
      upstreamHttpStatus: 0,
      charged: null,
      correlationId,
      publicMessage: 'Unable to reach verification provider. Please retry shortly.',
    });
  } finally {
    clearTimeout(timer);
  }
}

export function buildVehiclePreview(full: VehicleFullRecord): VehiclePreviewRecord {
  const hasRegDate =
    Boolean(full.registrationDate) && !NEUTRAL_PLACEHOLDERS.has(full.registrationDate.trim().toLowerCase());
  return {
    registrationNumber: maskKeepFirstLast(full.registrationNumber),
    registrationStatus: maskComplianceStatus(full.registrationStatus),
    manufacturer: maskKeepFirstLast(full.manufacturer),
    model: maskKeepFirstLast(full.model),
    fuelType: maskKeepFirstLast(full.fuelType),
    vehicleClass: maskKeepFirstLast(full.vehicleClass),
    registrationYear: hasRegDate ? maskYearFully(full.registrationDate) : 'Not Available',
    rtoName: maskKeepFirstLast(full.rtoName),
    insuranceStatus: maskComplianceStatus(full.insuranceStatus),
    pucStatus: maskComplianceStatus(full.pucStatus),
    maskedOwnerName: maskKeepFirstLast(full.ownerName),
    maskedChassis: maskKeepFirstLast(full.chassisNumber),
    hasOfficialPdf: Boolean(full.providerPdfUrl),
    lockedFields: [
      'Full Owner Name, Guardian Name & Ownership Serial',
      'Insurance Provider, Policy Number & Exact Expiry Date',
      'PUC Number, Fitness Validity & Road Tax Dates',
      'Hypothecation / Financier & Registered Addresses',
      'Full Chassis Number & Engine Number',
      full.providerPdfUrl
        ? 'VahanJankari Verified RC PDF + Summary PDF Report'
        : 'Downloadable VahanJankari RC PDF Report',
    ],
  };
}

export function buildDlPreview(full: DlFullRecord): DlPreviewRecord {
  return {
    licenceNumber: maskKeepFirstLast(full.licenceNumber),
    status: maskComplianceStatus(full.status),
    maskedHolderName: maskKeepFirstLast(full.holderName),
    issuingRto: maskKeepFirstLast(full.issuingRto),
    issuingState: maskKeepFirstLast(full.issuingState),
    vehicleClasses: maskKeepFirstLast(full.vehicleClasses),
    validityStatus: maskComplianceStatus(full.status),
    hasOfficialPdf: Boolean(full.providerPdfUrl),
    lockedFields: [
      'Full Licence Holder Name & Father / Guardian Name',
      'Non-Transport & Transport Exact Validity Dates',
      'Initial Issue Date, Blood Group & Endorsements',
      'Registered Present & Permanent Address',
      full.providerPdfUrl
        ? 'VahanJankari Verified DL PDF + Summary PDF Report'
        : 'Downloadable VahanJankari DL PDF Report',
    ],
  };
}

export async function lookupVehicleRecord(
  registrationNumber: string,
  options?: { actorUid?: string; forceRefresh?: boolean },
): Promise<LookupResult<VehicleFullRecord>> {
  const actorUid = options?.actorUid || 'anonymous';
  const cacheKey = `RC:${registrationNumber}`;
  const queryHash = hashQuery('vehicle', registrationNumber);
  const maskedQuery = maskIdentifier(registrationNumber);

  if (!options?.forceRefresh) {
    const cached = vehicleCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { ...cached.result, cached: true, deduplicated: false };
    }

    // 30-minute pending request guard
    const guard = await checkPendingGuard('vehicle', queryHash);
    if (guard.locked) {
      return {
        found: false,
        mode: 'production',
        providerStatus: 'PENDING',
        charged: false,
        cached: false,
        deduplicated: true,
        requestId: guard.requestId || `PEND-${Date.now().toString(36).toUpperCase()}`,
        message: `RC verification for this vehicle is already pending with the registry. Duplicate upstream calls are blocked to prevent double billing (retry in ~${Math.max(1, Math.ceil((guard.retryAfterSec || 60) / 60))} min).`,
      };
    }

    const active = inFlightVehicle.get(cacheKey);
    if (active) {
      const shared = await active;
      return { ...shared, deduplicated: true };
    }
  }

  const flight = (async (): Promise<LookupResult<VehicleFullRecord>> => {
    const startedAt = Date.now();
    const correlationId = `VJ-RC-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const cfg = getEnvConfig().way2api;

    const { httpStatus, json, endpoint } = await postWay2Api('vehicle', { rc_number: registrationNumber }, correlationId);
    const durationMs = Date.now() - startedAt;
    const env = parseEnvelope(json, httpStatus);

    const err = classifyUpstreamHttpError('vehicle', httpStatus, env, correlationId);
    if (err) {
      await persistApiLog({
        serviceType: 'vehicle',
        endpoint,
        queryHash,
        maskedQuery,
        providerStatus: 'ERROR',
        httpStatus,
        messageCode: env.messageCode,
        providerStatusCode: env.providerStatusCode,
        providerOrderId: env.orderId,
        charged: env.charged,
        cached: false,
        deduplicated: false,
        hasPdf: false,
        durationMs,
        actorUid,
        requestId: correlationId,
        message: err.publicMessage,
      });
      throw err;
    }

    if (env.providerStatus === 'PENDING') {
      const lockUntil = new Date(Date.now() + cfg.pendingLockMinutes * 60 * 1000);
      const pendingRes: LookupResult<VehicleFullRecord> = {
        found: false,
        mode: 'production',
        providerStatus: 'PENDING',
        charged: env.charged,
        cached: false,
        deduplicated: false,
        requestId: correlationId,
        message: sanitizePublicMessage(
          env.message,
          'RC verification is currently PENDING with the registry. Please wait before retrying.',
        ),
      };
      await persistApiLog({
        serviceType: 'vehicle',
        endpoint,
        queryHash,
        maskedQuery,
        providerStatus: 'PENDING',
        httpStatus,
        messageCode: env.messageCode,
        providerStatusCode: env.providerStatusCode,
        providerOrderId: env.orderId,
        charged: env.charged,
        cached: false,
        deduplicated: false,
        hasPdf: false,
        durationMs,
        actorUid,
        requestId: correlationId,
        message: pendingRes.message || 'Pending',
        pendingLockUntil: lockUntil,
      });
      return pendingRes;
    }

    const r = env.resultObj;
    const d = env.dataObj;
    const hasData = Boolean(
      r.rc_number || r.registration_number || r.owner_name || r.maker_description || r.maker_model || r.chassis_number || env.pdfUrl || Object.keys(r).length >= 3,
    );

    if (env.providerStatus !== 'SUCCESS' || httpStatus >= 400 || !hasData) {
      const failStatus: ProviderStatus = httpStatus >= 500 ? 'ERROR' : 'FAILED';
      const failRes: LookupResult<VehicleFullRecord> = {
        found: false,
        mode: 'production',
        providerStatus: failStatus,
        charged: env.charged,
        cached: false,
        deduplicated: false,
        requestId: correlationId,
        message: sanitizePublicMessage(env.message, 'No vehicle registration record was found for this registration number.'),
      };
      setBoundedCache(vehicleCache, cacheKey, { result: failRes, expiresAt: Date.now() + FAILED_COOLDOWN_MS });
      await persistApiLog({
        serviceType: 'vehicle',
        endpoint,
        queryHash,
        maskedQuery,
        providerStatus: failStatus,
        httpStatus,
        messageCode: env.messageCode,
        providerStatusCode: env.providerStatusCode,
        providerOrderId: env.orderId,
        charged: env.charged,
        cached: false,
        deduplicated: false,
        hasPdf: false,
        durationMs,
        actorUid,
        requestId: correlationId,
        message: failRes.message || 'Not found',
      });
      return failRes;
    }

    const sources = [r, d];
    const insuranceValidUpto = readStr(sources, ['insurance_upto', 'insurance_valid_upto', 'insurance_validity']);
    const pucValidUpto = readStr(sources, ['pucc_upto', 'puc_valid_upto', 'puc_upto']);

    const record: VehicleFullRecord = {
      registrationNumber: readStr(sources, ['rc_number', 'registration_number', 'reg_no'], registrationNumber),
      registrationStatus: readStr(sources, ['rc_status', 'status', 'vehicle_status'], 'ACTIVE'),
      manufacturer: readStr(sources, ['maker_description', 'maker', 'manufacturer']),
      model: readStr(sources, ['maker_model', 'model', 'vehicle_model']),
      fuelType: readStr(sources, ['fuel_type', 'fuel_descr', 'fuel']),
      vehicleClass: readStr(sources, ['vehicle_category_description', 'vehicle_class', 'vehicle_category', 'class']),
      registrationDate: readStr(sources, ['registration_date', 'reg_date']),
      rtoName: readStr(sources, ['registered_at', 'rto_name', 'rto', 'office_name']),
      rtoState: readStr(sources, ['state', 'rto_state', 'state_name']),
      insuranceStatus: readStr(
        sources,
        ['insurance_status'],
        insuranceValidUpto !== 'Not Available' ? `Valid Upto ${insuranceValidUpto}` : 'Not Available',
      ),
      insuranceProvider: readStr(sources, ['insurance_company', 'insurance_provider', 'insurer']),
      insurancePolicyNumber: readStr(sources, ['insurance_policy_number', 'policy_number', 'insurance_policy_no']),
      insuranceValidUpto,
      pucStatus: readStr(
        sources,
        ['pucc_status', 'puc_status'],
        pucValidUpto !== 'Not Available' ? `Valid Upto ${pucValidUpto}` : 'Not Available',
      ),
      pucNumber: readStr(sources, ['pucc_number', 'puc_number', 'pucc_no']),
      pucValidUpto,
      fitnessValidUpto: readStr(sources, ['fit_up_to', 'fitness_upto', 'fitness_valid_upto']),
      roadTaxStatus: readStr(sources, ['tax_upto', 'road_tax_status', 'tax_paid_upto']),
      roadTaxValidUpto: readStr(sources, ['tax_paid_upto', 'tax_upto', 'road_tax_valid_upto']),
      ownerName: readStr(sources, ['owner_name', 'owner']),
      fatherName: readStr(sources, ['father_name', 'guardian_name', 'son_wife_daughter_of']),
      ownershipSerial: readStr(sources, ['owner_number', 'ownership_serial', 'owner_sr_no']),
      presentAddress: formatAddress(r, ['present_address', 'current_address']),
      permanentAddress: formatAddress(r, ['permanent_address']),
      financier: readStr(sources, ['financer', 'financier', 'hypothecation'], 'None Reported'),
      chassisNumber: readStr(sources, ['vehicle_chasi_number', 'chassis_number', 'chasi_no']),
      engineNumber: readStr(sources, ['vehicle_engine_number', 'engine_number', 'eng_no']),
      normsType: readStr(sources, ['norms_type', 'norms_descr', 'emission_norms']),
      vehicleColor: readStr(sources, ['color', 'vehicle_color', 'colour']),
      manufacturingDate: readStr(sources, ['manufacturing_date', 'manufacturing_date_formatted', 'mfg_date']),
      seatingCapacity: readStr(sources, ['seat_capacity', 'seating_capacity']),
      cubicCapacity: readStr(sources, ['cubic_capacity', 'cc']),
      providerPdfUrl: env.pdfUrl,
      providerRequestId: env.requestId,
      providerCharged: env.charged ?? true,
      dataSource: 'VahanJankari Authorized RC Verification',
    };

    const successRes: LookupResult<VehicleFullRecord> = {
      found: true,
      mode: 'production',
      providerStatus: 'SUCCESS',
      charged: env.charged,
      cached: false,
      deduplicated: false,
      requestId: env.requestId,
      record,
    };

    setBoundedCache(vehicleCache, cacheKey, { result: successRes, expiresAt: Date.now() + SUCCESS_CACHE_TTL_MS });
    await persistApiLog({
      serviceType: 'vehicle',
      endpoint,
      queryHash,
      maskedQuery,
      providerStatus: 'SUCCESS',
      httpStatus,
      messageCode: env.messageCode,
      providerStatusCode: env.providerStatusCode,
      providerOrderId: env.orderId,
      charged: env.charged,
      cached: false,
      deduplicated: false,
      hasPdf: Boolean(env.pdfUrl),
      durationMs,
      actorUid,
      requestId: correlationId,
      message: 'RC record retrieved successfully',
    });
    return successRes;
  })().finally(() => {
    inFlightVehicle.delete(cacheKey);
  });

  inFlightVehicle.set(cacheKey, flight);
  return flight;
}

export async function lookupDlRecord(
  licenceNumber: string,
  dobWay2ApiFormat: string,
  options?: { actorUid?: string; forceRefresh?: boolean },
): Promise<LookupResult<DlFullRecord>> {
  const actorUid = options?.actorUid || 'anonymous';
  const cacheKey = `DL:${licenceNumber}|${dobWay2ApiFormat}`;
  const queryHash = hashQuery('dl', `${licenceNumber}|${dobWay2ApiFormat}`);
  const maskedQuery = maskIdentifier(licenceNumber);

  if (!options?.forceRefresh) {
    const cached = dlCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { ...cached.result, cached: true, deduplicated: false };
    }

    const guard = await checkPendingGuard('dl', queryHash);
    if (guard.locked) {
      return {
        found: false,
        mode: 'production',
        providerStatus: 'PENDING',
        charged: false,
        cached: false,
        deduplicated: true,
        requestId: guard.requestId || `PEND-${Date.now().toString(36).toUpperCase()}`,
        message: `DL verification is already pending with the registry. Retry in ~${Math.max(1, Math.ceil((guard.retryAfterSec || 60) / 60))} min.`,
      };
    }

    const active = inFlightDl.get(cacheKey);
    if (active) {
      const shared = await active;
      return { ...shared, deduplicated: true };
    }
  }

  const flight = (async (): Promise<LookupResult<DlFullRecord>> => {
    const startedAt = Date.now();
    const correlationId = `VJ-DL-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const cfg = getEnvConfig().way2api;

    const { httpStatus, json, endpoint } = await postWay2Api(
      'dl',
      { dl_number: licenceNumber, dob: dobWay2ApiFormat },
      correlationId,
    );
    const durationMs = Date.now() - startedAt;
    const env = parseEnvelope(json, httpStatus);

    const err = classifyUpstreamHttpError('dl', httpStatus, env, correlationId);
    if (err) {
      await persistApiLog({
        serviceType: 'dl',
        endpoint,
        queryHash,
        maskedQuery,
        providerStatus: 'ERROR',
        httpStatus,
        messageCode: env.messageCode,
        providerStatusCode: env.providerStatusCode,
        providerOrderId: env.orderId,
        charged: env.charged,
        cached: false,
        deduplicated: false,
        hasPdf: false,
        durationMs,
        actorUid,
        requestId: correlationId,
        message: err.publicMessage,
      });
      throw err;
    }

    if (env.providerStatus === 'PENDING') {
      const lockUntil = new Date(Date.now() + cfg.pendingLockMinutes * 60 * 1000);
      const pendingRes: LookupResult<DlFullRecord> = {
        found: false,
        mode: 'production',
        providerStatus: 'PENDING',
        charged: env.charged,
        cached: false,
        deduplicated: false,
        requestId: correlationId,
        message: sanitizePublicMessage(
          env.message,
          'Driving Licence verification is currently PENDING with the registry. Please wait before retrying.',
        ),
      };
      await persistApiLog({
        serviceType: 'dl',
        endpoint,
        queryHash,
        maskedQuery,
        providerStatus: 'PENDING',
        httpStatus,
        messageCode: env.messageCode,
        providerStatusCode: env.providerStatusCode,
        providerOrderId: env.orderId,
        charged: env.charged,
        cached: false,
        deduplicated: false,
        hasPdf: false,
        durationMs,
        actorUid,
        requestId: correlationId,
        message: pendingRes.message || 'Pending',
        pendingLockUntil: lockUntil,
      });
      return pendingRes;
    }

    const r = env.resultObj;
    const d = env.dataObj;
    const hasData = Boolean(
      r.dl_number || r.license_number || r.name || r.holder_name || r.ola_name || r.cov_details || env.pdfUrl || Object.keys(r).length >= 3,
    );

    if (env.providerStatus !== 'SUCCESS' || httpStatus >= 400 || !hasData) {
      const failStatus: ProviderStatus = httpStatus >= 500 ? 'ERROR' : 'FAILED';
      const failRes: LookupResult<DlFullRecord> = {
        found: false,
        mode: 'production',
        providerStatus: failStatus,
        charged: env.charged,
        cached: false,
        deduplicated: false,
        requestId: correlationId,
        message: sanitizePublicMessage(
          env.message,
          'Driving licence verification failed — please double-check the DL number and exact Date of Birth (DD/MM/YYYY).',
        ),
      };
      setBoundedCache(dlCache, cacheKey, { result: failRes, expiresAt: Date.now() + FAILED_COOLDOWN_MS });
      await persistApiLog({
        serviceType: 'dl',
        endpoint,
        queryHash,
        maskedQuery,
        providerStatus: failStatus,
        httpStatus,
        messageCode: env.messageCode,
        providerStatusCode: env.providerStatusCode,
        providerOrderId: env.orderId,
        charged: env.charged,
        cached: false,
        deduplicated: false,
        hasPdf: false,
        durationMs,
        actorUid,
        requestId: correlationId,
        message: failRes.message || 'Failed',
      });
      return failRes;
    }

    const sources = [r, d];
    const record: DlFullRecord = {
      licenceNumber: readStr(sources, ['dl_number', 'license_number', 'licence_number'], licenceNumber),
      status: readStr(sources, ['current_status', 'dl_status', 'status'], 'ACTIVE'),
      holderName: readStr(sources, ['name', 'holder_name', 'full_name']),
      fatherOrHusbandName: readStr(sources, ['father_or_husband_name', 'father_name', 'guardian_name', 'relative_name']),
      dateOfBirth: readStr(sources, ['dob', 'date_of_birth'], dobWay2ApiFormat),
      bloodGroup: readStr(sources, ['blood_group', 'blood']),
      issuingRto: readStr(sources, ['ola_name', 'issuing_rto', 'rto_name', 'office_name']),
      issuingState: readStr(sources, ['state', 'issuing_state', 'state_name']),
      issueDate: readStr(sources, ['doi', 'issue_date', 'date_of_issue', 'initial_issue_date']),
      nonTransportValidFrom: readNestedStr(
        r,
        ['validity.non_transport.from', 'non_transport_from', 'nt_valid_from', 'doi', 'issue_date'],
        readStr(sources, ['non_transport_from', 'nt_valid_from', 'doi', 'issue_date']),
      ),
      nonTransportValidUpto: readNestedStr(
        r,
        ['validity.non_transport.to', 'non_transport_to', 'non_transport_upto', 'nt_valid_upto', 'doe'],
        readStr(sources, ['doe', 'non_transport_upto', 'non_transport_to', 'nt_valid_upto']),
      ),
      transportValidFrom: readNestedStr(
        r,
        ['validity.transport.from', 'transport_from', 'tr_valid_from'],
        readStr(sources, ['transport_from', 'tr_valid_from'], 'Not Applicable'),
      ),
      transportValidUpto: readNestedStr(
        r,
        ['validity.transport.to', 'transport_to', 'transport_doe', 'transport_valid_upto', 'tr_valid_upto'],
        readStr(sources, ['transport_doe', 'transport_valid_upto', 'transport_to'], 'Not Applicable'),
      ),
      vehicleClasses: formatVehicleClasses(r, d),
      endorsements: readStr(sources, ['endorsements', 'endorse_number', 'remarks'], 'None'),
      addressCityState: formatAddress(r, ['temporary_address', 'present_address', 'address', 'city_state']),
      permanentAddress: formatAddress(r, ['permanent_address', 'address']),
      providerPdfUrl: env.pdfUrl,
      providerRequestId: env.requestId,
      providerCharged: env.charged ?? true,
      dataSource: 'VahanJankari Authorized Driving Licence Verification',
    };

    const successRes: LookupResult<DlFullRecord> = {
      found: true,
      mode: 'production',
      providerStatus: 'SUCCESS',
      charged: env.charged,
      cached: false,
      deduplicated: false,
      requestId: env.requestId,
      record,
    };

    setBoundedCache(dlCache, cacheKey, { result: successRes, expiresAt: Date.now() + SUCCESS_CACHE_TTL_MS });
    await persistApiLog({
      serviceType: 'dl',
      endpoint,
      queryHash,
      maskedQuery,
      providerStatus: 'SUCCESS',
      httpStatus,
      messageCode: env.messageCode,
      providerStatusCode: env.providerStatusCode,
      providerOrderId: env.orderId,
      charged: env.charged,
      cached: false,
      deduplicated: false,
      hasPdf: Boolean(env.pdfUrl),
      durationMs,
      actorUid,
      requestId: correlationId,
      message: 'DL record retrieved successfully',
    });
    return successRes;
  })().finally(() => {
    inFlightDl.delete(cacheKey);
  });

  inFlightDl.set(cacheKey, flight);
  return flight;
}

export function getWay2ApiDiagnostics() {
  const cfg = getEnvConfig().way2api;
  return {
    portalMode: 'production' as const,
    provider: 'Way2API',
    serverStatus: 'operational',
    uptimeSeconds: Math.floor(process.uptime()),
    vehicleApi: {
      configured: cfg.configured,
      endpoint: '/api/vehicle/search',
      status: cfg.configured ? 'connected' : 'missing_api_key',
    },
    dlApi: {
      configured: cfg.configured,
      endpoint: '/api/dl/search',
      status: cfg.configured ? 'connected' : 'missing_api_key',
    },
    billingSummary: {
      totalCalls: recentLogs.length,
      chargedCalls: recentLogs.filter((l) => l.charged === true).length,
      cachedSaves: recentLogs.filter((l) => l.cached || l.deduplicated).length,
      successCalls: recentLogs.filter((l) => l.providerStatus === 'SUCCESS').length,
      failedCalls: recentLogs.filter((l) => l.providerStatus === 'FAILED' || l.providerStatus === 'ERROR').length,
      pendingCalls: recentLogs.filter((l) => l.providerStatus === 'PENDING').length,
    },
    recentLogs: recentLogs.slice(0, 50),
    timestamp: new Date().toISOString(),
  };
}

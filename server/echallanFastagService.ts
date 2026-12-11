import crypto from 'crypto';
import type { PortalMode, ProviderStatus } from './externalApiService.ts';

export const ECHALLAN_SERVICE_FEE_INR = 3;
export const FASTAG_SERVICE_FEE_INR = 0;

export interface SingleChallanItem {
  challanNumber: string;
  challanDate: string;
  amount: number;
  status: string;
  offense: string;
  location: string;
  state: string;
  rtoOrAuthority: string;
  violatorName: string;
  courtName: string;
  paymentSource: string;
  officialPdfUrl: string;
}

export interface MaskedChallanItem {
  maskedChallanNumber: string;
  challanAmount: number;
  challanDate: string;
  status: string;
}

export interface EChallanPreviewRecord {
  maskedVehicleNumber: string;
  registrationNumber: string;
  maskedOwnerName: string;
  challanCount: number;
  totalChallanAmount: number;
  feePerChallan: number;
  serviceFee: number;
  hasOfficialPdf: boolean;
  challans: MaskedChallanItem[];
  lockedFields: string[];
}

export interface EChallanFullRecord {
  registrationNumber: string;
  ownerName: string;
  challanCount: number;
  totalChallanAmount: number;
  serviceFeeInr: number;
  challansJson: string;
  providerPdfUrl: string;
  providerRequestId: string;
  providerCharged: boolean;
  dataSource: string;
}

export interface FastagPreviewRecord {
  maskedVehicleNumber: string;
  registrationNumber: string;
  maskedTagId: string;
  tagStatus: string;
  issuerBank: string;
  vehicleClass: string;
  serviceFee: number;
  hasOfficialPdf: boolean;
  lockedFields: string[];
}

export interface FastagFullRecord {
  registrationNumber: string;
  tagId: string;
  tid: string;
  tagStatus: string;
  issuerBank: string;
  vehicleClass: string;
  commercialVehicle: string;
  kycStatus: string;
  issueDate: string;
  activationDate: string;
  npciStatus: string;
  walletStatus: string;
  providerPdfUrl: string;
  providerRequestId: string;
  providerCharged: boolean;
  dataSource: string;
}

export interface ServiceLookupResult<T> {
  found: boolean;
  mode: PortalMode;
  providerStatus: ProviderStatus;
  charged: boolean | null;
  cached: boolean;
  deduplicated: boolean;
  requestId: string;
  record?: T;
  message?: string;
}

interface CacheEntry<T> {
  result: ServiceLookupResult<T>;
  expiresAt: number;
}

const SUCCESS_CACHE_TTL_MS = 30 * 60 * 1000;
const FAILED_COOLDOWN_TTL_MS = 15 * 1000;
const MAX_CACHE_ENTRIES = 500;
const API_TIMEOUT_MS = Number(process.env.WAY2API_TIMEOUT_MS) || 20000;

const echallanCache = new Map<string, CacheEntry<EChallanFullRecord>>();
const fastagCache = new Map<string, CacheEntry<FastagFullRecord>>();

const inFlightEchallan = new Map<string, Promise<ServiceLookupResult<EChallanFullRecord>>>();
const inFlightFastag = new Map<string, Promise<ServiceLookupResult<FastagFullRecord>>>();

function getEchallanConfig() {
  const endpoint = (process.env.ECHALLAN_API_URL || '').trim();
  const apiKey = (process.env.ECHALLAN_API_KEY || process.env.WAY2API_API_KEY || '').trim();
  const method = (process.env.ECHALLAN_API_METHOD || 'POST').trim().toUpperCase();
  return { endpoint, apiKey, method, configured: Boolean(endpoint && apiKey) };
}

function getFastagConfig() {
  const endpoint = (process.env.FASTAG_API_URL || '').trim();
  const apiKey = (process.env.FASTAG_API_KEY || process.env.WAY2API_API_KEY || '').trim();
  const method = (process.env.FASTAG_API_METHOD || 'POST').trim().toUpperCase();
  return { endpoint, apiKey, method, configured: Boolean(endpoint && apiKey) };
}

export function getEchallanFastagHealth() {
  const ec = getEchallanConfig();
  const ft = getFastagConfig();
  const bbpsKeyConfigured = Boolean(
    (process.env.KWIKAPI_API_KEY || process.env.KWIKAPI_UAT_API_KEY || '').trim(),
  );
  return {
    echallanApi: {
      configured: ec.configured || bbpsKeyConfigured,
      endpoint: ec.configured || bbpsKeyConfigured ? '/api/bbps/validate (eChallan)' : 'Not configured yet',
      status: ec.configured || bbpsKeyConfigured ? 'Configured' : 'Awaiting credentials',
    },
    fastagApi: {
      configured: ft.configured || bbpsKeyConfigured,
      endpoint: ft.configured || bbpsKeyConfigured ? '/api/bbps/validate (FASTag)' : 'Not configured yet',
      status: ft.configured || bbpsKeyConfigured ? 'Configured' : 'Awaiting credentials',
    },
  };
}

function maskPersonName(raw: string): string {
  const clean = (raw || '').trim();
  if (!clean || clean === 'Not Available') return 'Not Available';
  return clean
    .split(/\s+/)
    .map((word) => {
      if (word.length <= 1) return '*';
      return `${word[0]}${'*'.repeat(Math.min(5, Math.max(3, word.length - 1)))}`;
    })
    .join(' ');
}

export function maskVehicleNumber(reg: string): string {
  const clean = (reg || '').replace(/[\s\-]+/g, '').toUpperCase().trim();
  if (clean.length < 6) return clean;
  return `${clean.slice(0, 4)}XX${clean.slice(-4)}`;
}

function maskChallanNumber(challanNo: string): string {
  const clean = (challanNo || '').trim();
  if (!clean || clean === 'Not Available') return 'XXXXXXXX';
  if (clean.length <= 3) return 'XXX';
  const lastThree = clean.slice(-3);
  return `${'X'.repeat(Math.max(6, Math.min(10, clean.length - 3)))}${lastThree}`;
}

function maskTagId(tagId: string): string {
  const clean = (tagId || '').trim();
  if (!clean || clean === 'Not Available') return 'Not Available';
  if (clean.length <= 4) return 'XXXX';
  return `${'X'.repeat(Math.min(10, clean.length - 4))}${clean.slice(-4)}`;
}

function sanitizePdfUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  return /^https:\/\//i.test(trimmed) ? trimmed : '';
}

function pickString(obj: Record<string, unknown>, keys: string[], fallback = 'Not Available'): string {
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
      const num = Number(cleaned);
      if (cleaned !== '' && Number.isFinite(num)) return num;
    }
  }
  return fallback;
}

function setCache<T>(cache: Map<string, CacheEntry<T>>, key: string, result: ServiceLookupResult<T>, ttlMs: number) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
  cache.set(key, { result, expiresAt: Date.now() + ttlMs });
}

function getCache<T>(cache: Map<string, CacheEntry<T>>, key: string): ServiceLookupResult<T> | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return { ...entry.result, cached: true };
}

function unwrapPayloadRoot(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  if (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
    const inner = obj.data as Record<string, unknown>;
    if (inner.result && typeof inner.result === 'object' && !Array.isArray(inner.result)) {
      return inner.result as Record<string, unknown>;
    }
    return inner;
  }
  if (obj.result && typeof obj.result === 'object' && !Array.isArray(obj.result)) {
    return obj.result as Record<string, unknown>;
  }
  return obj;
}

function extractChallanArray(raw: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(raw)) {
    return raw.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'));
  }
  if (!raw || typeof raw !== 'object') return [];
  const obj = raw as Record<string, unknown>;
  const candidates = [
    obj.challans,
    obj.challan_details,
    obj.challanDetails,
    obj.results,
    obj.records,
    obj.list,
    obj.data,
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'));
    }
  }
  const inner = unwrapPayloadRoot(raw);
  if (inner !== obj) {
    return extractChallanArray(inner);
  }
  return [];
}

function normalizeEchallanResponse(
  registrationNumber: string,
  rawJson: Record<string, unknown>,
  requestId: string,
  charged: boolean,
): EChallanFullRecord {
  const root = unwrapPayloadRoot(rawJson);
  const rawList = extractChallanArray(rawJson);

  const challans: SingleChallanItem[] = rawList.map((item) => ({
    challanNumber: pickString(item, ['challan_number', 'challanNumber', 'challan_no', 'challanNo', 'number']),
    challanDate: pickString(item, ['challan_date', 'challanDate', 'date', 'offense_date', 'violation_date'], 'Not Available'),
    amount: Math.max(0, pickNumber(item, ['amount', 'fine_amount', 'challan_amount', 'penalty', 'total_amount'], 0)),
    status: pickString(item, ['challan_status', 'status', 'payment_status'], 'Pending'),
    offense: pickString(item, ['offense_details', 'offence', 'offense', 'violation', 'reason', 'remark']),
    location: pickString(item, ['challan_place', 'place', 'location', 'area']),
    state: pickString(item, ['state', 'state_code', 'stateName']),
    rtoOrAuthority: pickString(item, ['rto', 'rto_name', 'department', 'authority']),
    violatorName: pickString(item, ['accused_name', 'violator_name', 'owner_name', 'name']),
    courtName: pickString(item, ['court_name', 'court_address', 'court']),
    paymentSource: pickString(item, ['payment_source', 'payment_date'], 'Not Available'),
    officialPdfUrl: sanitizePdfUrl(item.pdf_url || item.pdfUrl || item.receipt_url || item.challan_pdf),
  }));

  const ownerName =
    pickString(root, ['owner_name', 'ownerName', 'accused_name', 'violator_name'], '') ||
    challans.find((c) => c.violatorName !== 'Not Available')?.violatorName ||
    'Not Available';

  const totalChallanAmount = challans.reduce((sum, c) => sum + (Number.isFinite(c.amount) ? c.amount : 0), 0);
  const providerPdfUrl =
    sanitizePdfUrl(rawJson.pdf_url || rawJson.pdfUrl || root.pdf_url || root.pdfUrl) ||
    challans.find((c) => c.officialPdfUrl)?.officialPdfUrl ||
    '';

  return {
    registrationNumber,
    ownerName,
    challanCount: challans.length,
    totalChallanAmount,
    serviceFeeInr: ECHALLAN_SERVICE_FEE_INR,
    challansJson: JSON.stringify(challans),
    providerPdfUrl,
    providerRequestId: requestId,
    providerCharged: charged,
    dataSource: 'Authorized eChallan API',
  };
}

function normalizeFastagResponse(
  registrationNumber: string,
  rawJson: Record<string, unknown>,
  requestId: string,
  charged: boolean,
): FastagFullRecord {
  const root = unwrapPayloadRoot(rawJson);
  return {
    registrationNumber,
    tagId: pickString(root, ['tag_id', 'tagId', 'fastag_id', 'fastagId']),
    tid: pickString(root, ['tid', 'tag_tid', 'epc']),
    tagStatus: pickString(root, ['tag_status', 'tagStatus', 'status']),
    issuerBank: pickString(root, ['issuer_bank', 'bank_name', 'issuerBank', 'bank']),
    vehicleClass: pickString(root, ['vehicle_class', 'vehicleClass', 'tag_vehicle_class', 'vc']),
    commercialVehicle: pickString(root, ['is_commercial', 'commercial', 'commercial_vehicle']),
    kycStatus: pickString(root, ['kyc_status', 'kycStatus']),
    issueDate: pickString(root, ['issue_date', 'issueDate']),
    activationDate: pickString(root, ['activation_date', 'activationDate', 'activated_on']),
    npciStatus: pickString(root, ['npci_status', 'npciStatus', 'exception_code']),
    walletStatus: pickString(root, ['wallet_status', 'walletStatus', 'balance_status']),
    providerPdfUrl: sanitizePdfUrl(rawJson.pdf_url || rawJson.pdfUrl || root.pdf_url || root.pdfUrl),
    providerRequestId: requestId,
    providerCharged: charged,
    dataSource: 'Authorized FASTag API',
  };
}

export function buildEchallanPreview(record: EChallanFullRecord): EChallanPreviewRecord {
  let parsedChallans: SingleChallanItem[] = [];
  try {
    parsedChallans = JSON.parse(record.challansJson) as SingleChallanItem[];
  } catch {
    parsedChallans = [];
  }

  return {
    maskedVehicleNumber: maskVehicleNumber(record.registrationNumber),
    registrationNumber: record.registrationNumber,
    maskedOwnerName: maskPersonName(record.ownerName),
    challanCount: record.challanCount,
    totalChallanAmount: record.totalChallanAmount,
    feePerChallan: ECHALLAN_SERVICE_FEE_INR,
    serviceFee: ECHALLAN_SERVICE_FEE_INR,
    hasOfficialPdf: Boolean(record.providerPdfUrl),
    challans: parsedChallans.map((c) => ({
      maskedChallanNumber: maskChallanNumber(c.challanNumber),
      challanAmount: c.amount,
      challanDate: c.challanDate,
      status: c.status,
    })),
    lockedFields: [
      'Complete unmasked Challan Number(s)',
      'Full Violator / Owner Name & Offense Description',
      'Violation Location, RTO / Traffic Authority & Court Details',
      'Downloadable eChallan PDF Report (Official PDF if provided by API)',
    ],
  };
}

export function buildFastagPreview(record: FastagFullRecord): FastagPreviewRecord {
  return {
    maskedVehicleNumber: maskVehicleNumber(record.registrationNumber),
    registrationNumber: record.registrationNumber,
    maskedTagId: maskTagId(record.tagId),
    tagStatus: record.tagStatus,
    issuerBank: record.issuerBank,
    vehicleClass: record.vehicleClass,
    serviceFee: FASTAG_SERVICE_FEE_INR,
    hasOfficialPdf: Boolean(record.providerPdfUrl),
    lockedFields: [
      'Full FASTag ID & TID / EPC Identifier',
      'Issuer Bank, KYC Status & NPCI Exception Details',
      'Issue Date, Activation Date & Commercial Vehicle Flag',
      'Downloadable FASTag Verification PDF Report',
    ],
  };
}

export function getCachedEchallanCount(registrationNumber: string): number | null {
  const cached = getCache(echallanCache, registrationNumber);
  if (!cached || !cached.found || !cached.record) return null;
  return cached.record.challanCount;
}

export async function lookupFullEchallanRecord(
  registrationNumber: string,
  options?: { actorUid?: string; forceRefresh?: boolean },
): Promise<ServiceLookupResult<EChallanFullRecord>> {
  const cfg = getEchallanConfig();
  if (!cfg.configured) {
    throw new Error(
      'ECHALLAN_API_NOT_CONFIGURED: eChallan API endpoint is not configured yet. Please share your eChallan API documentation so we can connect the live endpoint.',
    );
  }

  if (!options?.forceRefresh) {
    const cached = getCache(echallanCache, registrationNumber);
    if (cached) return cached;
  }

  const inflight = inFlightEchallan.get(registrationNumber);
  if (inflight) {
    const res = await inflight;
    return { ...res, deduplicated: true };
  }

  const execPromise = (async (): Promise<ServiceLookupResult<EChallanFullRecord>> => {
    const requestId = `EC-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);

    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
        'x-api-key': cfg.apiKey,
      };

      const fetchInit: RequestInit =
        cfg.method === 'GET'
          ? { method: 'GET', headers, signal: controller.signal }
          : {
              method: cfg.method,
              headers,
              body: JSON.stringify({ vehicle_number: registrationNumber, rc_number: registrationNumber }),
              signal: controller.signal,
            };

      const targetUrl =
        cfg.method === 'GET'
          ? `${cfg.endpoint}${cfg.endpoint.includes('?') ? '&' : '?'}vehicle_number=${encodeURIComponent(registrationNumber)}`
          : cfg.endpoint;

      const response = await fetch(targetUrl, fetchInit);
      const rawJson = (await response.json().catch(() => ({}))) as Record<string, unknown>;

      if (response.status === 401 || response.status === 403) {
        throw new Error('ECHALLAN_AUTH_ERROR: eChallan API rejected the configured credentials.');
      }
      if (response.status === 402) {
        throw new Error('ECHALLAN_BILLING_ERROR: Insufficient eChallan API provider credits.');
      }
      if (!response.ok) {
        const msg = pickString(rawJson, ['message', 'error', 'detail'], `eChallan API returned HTTP ${response.status}.`);
        const failedResult: ServiceLookupResult<EChallanFullRecord> = {
          found: false,
          mode: 'production',
          providerStatus: 'FAILED',
          charged: false,
          cached: false,
          deduplicated: false,
          requestId,
          message: msg,
        };
        setCache(echallanCache, registrationNumber, failedResult, FAILED_COOLDOWN_TTL_MS);
        return failedResult;
      }

      const record = normalizeEchallanResponse(registrationNumber, rawJson, requestId, true);
      const result: ServiceLookupResult<EChallanFullRecord> = {
        found: true,
        mode: 'production',
        providerStatus: 'SUCCESS',
        charged: true,
        cached: false,
        deduplicated: false,
        requestId,
        record,
      };
      setCache(echallanCache, registrationNumber, result, SUCCESS_CACHE_TTL_MS);
      return result;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('ECHALLAN_TIMEOUT: eChallan verification request timed out. Please try again.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
      inFlightEchallan.delete(registrationNumber);
    }
  })();

  inFlightEchallan.set(registrationNumber, execPromise);
  return execPromise;
}

export async function lookupFullFastagRecord(
  registrationNumber: string,
  options?: { tagId?: string; actorUid?: string; forceRefresh?: boolean },
): Promise<ServiceLookupResult<FastagFullRecord>> {
  const cfg = getFastagConfig();
  if (!cfg.configured) {
    throw new Error(
      'FASTAG_API_NOT_CONFIGURED: FASTag API endpoint is not configured yet. Please share your FASTag API documentation so we can connect the live endpoint.',
    );
  }

  const cacheKey = `${registrationNumber}::${(options?.tagId || '').trim().toUpperCase()}`;
  if (!options?.forceRefresh) {
    const cached = getCache(fastagCache, cacheKey);
    if (cached) return cached;
  }

  const inflight = inFlightFastag.get(cacheKey);
  if (inflight) {
    const res = await inflight;
    return { ...res, deduplicated: true };
  }

  const execPromise = (async (): Promise<ServiceLookupResult<FastagFullRecord>> => {
    const requestId = `FT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);

    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
        'x-api-key': cfg.apiKey,
      };

      const bodyPayload: Record<string, string> = {
        vehicle_number: registrationNumber,
        rc_number: registrationNumber,
      };
      if (options?.tagId?.trim()) {
        bodyPayload.tag_id = options.tagId.trim();
      }

      const fetchInit: RequestInit =
        cfg.method === 'GET'
          ? { method: 'GET', headers, signal: controller.signal }
          : {
              method: cfg.method,
              headers,
              body: JSON.stringify(bodyPayload),
              signal: controller.signal,
            };

      const targetUrl =
        cfg.method === 'GET'
          ? `${cfg.endpoint}${cfg.endpoint.includes('?') ? '&' : '?'}vehicle_number=${encodeURIComponent(registrationNumber)}`
          : cfg.endpoint;

      const response = await fetch(targetUrl, fetchInit);
      const rawJson = (await response.json().catch(() => ({}))) as Record<string, unknown>;

      if (response.status === 401 || response.status === 403) {
        throw new Error('FASTAG_AUTH_ERROR: FASTag API rejected the configured credentials.');
      }
      if (response.status === 402) {
        throw new Error('FASTAG_BILLING_ERROR: Insufficient FASTag API provider credits.');
      }
      if (!response.ok) {
        const msg = pickString(rawJson, ['message', 'error', 'detail'], `FASTag API returned HTTP ${response.status}.`);
        const failedResult: ServiceLookupResult<FastagFullRecord> = {
          found: false,
          mode: 'production',
          providerStatus: 'FAILED',
          charged: false,
          cached: false,
          deduplicated: false,
          requestId,
          message: msg,
        };
        setCache(fastagCache, cacheKey, failedResult, FAILED_COOLDOWN_TTL_MS);
        return failedResult;
      }

      const record = normalizeFastagResponse(registrationNumber, rawJson, requestId, true);
      const result: ServiceLookupResult<FastagFullRecord> = {
        found: true,
        mode: 'production',
        providerStatus: 'SUCCESS',
        charged: true,
        cached: false,
        deduplicated: false,
        requestId,
        record,
      };
      setCache(fastagCache, cacheKey, result, SUCCESS_CACHE_TTL_MS);
      return result;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('FASTAG_TIMEOUT: FASTag lookup request timed out. Please try again.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
      inFlightFastag.delete(cacheKey);
    }
  })();

  inFlightFastag.set(cacheKey, execPromise);
  return execPromise;
}

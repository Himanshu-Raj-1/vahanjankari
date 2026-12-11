import crypto from 'crypto';
import { getVahanEnvConfig } from '../api/_env.ts';

export type PortalMode = 'demo' | 'production';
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
  mode: PortalMode;
  providerStatus: ProviderStatus;
  charged: boolean | null;
  cached: boolean;
  deduplicated: boolean;
  requestId: string;
  record?: T;
  message?: string;
}

export interface ApiRequestLogEntry {
  logId: string;
  timestamp: string;
  provider: 'VahanJankari';
  serviceType: 'vehicle' | 'dl';
  endpoint: string;
  queryNumber: string;
  providerStatus: ProviderStatus;
  httpStatus: number;
  charged: boolean | null;
  cached: boolean;
  deduplicated: boolean;
  hasPdf: boolean;
  durationMs: number;
  actorUid: string;
  requestId: string;
  message: string;
}

// ============================================================================
// Way2API Configuration (API Key strictly read from server environment secrets)
// ============================================================================
const WAY2API_RC_ENDPOINT =
  process.env.WAY2API_RC_URL || 'https://app.way2api.com/api/v1/rc/text-pdf';
const WAY2API_DL_ENDPOINT =
  process.env.WAY2API_DL_URL || 'https://app.way2api.com/api/v1/driving-license/text-pdf';
const WAY2API_TIMEOUT_MS = Number(process.env.WAY2API_TIMEOUT_MS) || 20000;

// Server-side response cache (prevents duplicate accidental paid API calls)
// Successful lookups are cached for 30 minutes so Preview -> Admin Unlock uses 1 credit.
const SUCCESS_CACHE_TTL_MS = 30 * 60 * 1000;
const FAILED_COOLDOWN_TTL_MS = 15 * 1000;
const MAX_CACHE_ENTRIES = 500;
const MAX_REQUEST_LOGS = 200;

interface CacheEntry<T> {
  result: LookupResult<T>;
  expiresAt: number;
}

const vehicleCache = new Map<string, CacheEntry<VehicleFullRecord>>();
const dlCache = new Map<string, CacheEntry<DlFullRecord>>();

// In-flight promise deduplication map (prevents double-click / concurrent billing)
const inFlightVehicleRequests = new Map<string, Promise<LookupResult<VehicleFullRecord>>>();
const inFlightDlRequests = new Map<string, Promise<LookupResult<DlFullRecord>>>();

// In-memory ring buffer of sanitized server-side API request & billing logs
const apiRequestLogs: ApiRequestLogEntry[] = [];

function getWay2ApiKey(): string {
  return getVahanEnvConfig().apiKey;
}

export function getPortalMode(): PortalMode {
  return 'production';
}

function recordApiLog(entry: Omit<ApiRequestLogEntry, 'logId' | 'timestamp' | 'provider'>): void {
  const fullEntry: ApiRequestLogEntry = {
    logId: `VJ-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    timestamp: new Date().toISOString(),
    provider: 'VahanJankari',
    ...entry,
  };
  apiRequestLogs.unshift(fullEntry);
  if (apiRequestLogs.length > MAX_REQUEST_LOGS) {
    apiRequestLogs.length = MAX_REQUEST_LOGS;
  }

  // Concise, secret-free server console log for Hostinger / Cloud Run log streams
  const logOutcome =
    fullEntry.providerStatus === 'FAILED' ? 'no_match' : fullEntry.providerStatus.toLowerCase();
  console.log(
    `[VahanJankari API] ${fullEntry.serviceType.toUpperCase()} ${fullEntry.queryNumber} | outcome=${logOutcome} | http=${fullEntry.httpStatus} | charged=${String(fullEntry.charged)} | cached=${fullEntry.cached} | dedup=${fullEntry.deduplicated} | pdf=${fullEntry.hasPdf} | ${fullEntry.durationMs}ms`,
  );
}

function setBoundedCache<T>(map: Map<string, CacheEntry<T>>, key: string, value: CacheEntry<T>): void {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey) map.delete(oldestKey);
  }
  map.set(key, value);
}

function maskPersonName(name: string): string {
  const cleaned = name.trim();
  if (!cleaned || cleaned.toLowerCase() === 'not available') return 'Not Available';
  return cleaned
    .split(/\s+/)
    .map((word) => {
      if (word.length <= 2) return `${word[0] || '*'}*`;
      return `${word[0]}${'*'.repeat(Math.min(word.length - 1, 5))}`;
    })
    .join(' ');
}

function maskIdentifier(id: string): string {
  if (!id || id.toLowerCase() === 'not available') return 'Not Available';
  if (id.length <= 5) return '*****';
  return `${id.slice(0, 4)}${'*'.repeat(Math.max(id.length - 7, 4))}${id.slice(-3)}`;
}

/**
 * Strictly validates external PDF URLs returned by Way2API to block XSS (javascript:, data:)
 * and private/loopback addresses.
 */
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

function isRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function readStr(
  sources: Array<Record<string, unknown>>,
  keys: string[],
  fallback = 'Not Available',
): string {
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

function readNestedStr(
  root: Record<string, unknown>,
  paths: string[],
  fallback = 'Not Available',
): string {
  for (const pathStr of paths) {
    const parts = pathStr.split('.');
    let current: unknown = root;
    for (const part of parts) {
      if (isRecord(current) && part in current) {
        current = current[part];
      } else {
        current = undefined;
        break;
      }
    }
    if (typeof current === 'string' && current.trim()) return current.trim();
    if (typeof current === 'number' && Number.isFinite(current)) return String(current);
  }
  return fallback;
}

function readBooleanField(
  sources: Array<Record<string, unknown>>,
  keys: string[],
): boolean | null {
  for (const obj of sources) {
    for (const key of keys) {
      const val = obj[key];
      if (typeof val === 'boolean') return val;
      if (val === 1 || val === 'true' || val === 'TRUE') return true;
      if (val === 0 || val === 'false' || val === 'FALSE') return false;
    }
  }
  return null;
}

function extractWay2ApiEnvelope(
  raw: Record<string, unknown>,
  httpStatus = 200,
): {
  providerStatus: ProviderStatus;
  charged: boolean | null;
  message: string;
  requestId: string;
  dataObj: Record<string, unknown>;
  resultObj: Record<string, unknown>;
  pdfUrl: string;
} {
  const dataObj = isRecord(raw.data) ? raw.data : {};
  const resultObj = isRecord(dataObj.result)
    ? dataObj.result
    : isRecord(raw.result)
      ? raw.result
      : dataObj;

  // Read transaction status ONLY from top-level envelope / data (never from resultObj.state which is the Indian state)
  const envelopeSources = [raw, dataObj];
  const rawStatusStr = readStr(
    envelopeSources,
    ['status', 'transaction_status', 'txn_status', 'api_status'],
    '',
  ).toUpperCase();

  let providerStatus: ProviderStatus = 'ERROR';
  if (
    rawStatusStr === 'SUCCESS' ||
    rawStatusStr === 'COMPLETED' ||
    rawStatusStr === 'OK' ||
    rawStatusStr === '200' ||
    raw.success === true ||
    dataObj.success === true
  ) {
    providerStatus = 'SUCCESS';
  } else if (
    rawStatusStr === 'PENDING' ||
    rawStatusStr === 'PROCESSING' ||
    rawStatusStr === 'IN_PROGRESS' ||
    rawStatusStr === 'QUEUED'
  ) {
    providerStatus = 'PENDING';
  } else if (
    rawStatusStr === 'FAILED' ||
    rawStatusStr === 'FAIL' ||
    rawStatusStr === 'NOT_FOUND' ||
    rawStatusStr === 'INVALID' ||
    raw.success === false ||
    dataObj.success === false
  ) {
    providerStatus = 'FAILED';
  } else if (httpStatus >= 200 && httpStatus < 300 && Object.keys(resultObj).length > 0) {
    // Fallback: HTTP 200 with populated data.result object
    providerStatus = 'SUCCESS';
  }

  // Check `charged` field for accurate API billing tracking
  const charged = readBooleanField(
    [raw, dataObj, isRecord(raw.meta) ? raw.meta : {}, resultObj],
    ['charged', 'is_charged', 'billed', 'credit_deducted'],
  );

  const message = readStr(
    [raw, dataObj, resultObj],
    ['message', 'error_message', 'error', 'status_message', 'detail'],
    '',
  );

  const requestId = readStr(
    [raw, dataObj, resultObj],
    ['request_id', 'transaction_id', 'client_id', 'reference_id', 'txn_id', 'id'],
    `W2A-${Date.now().toString(36).toUpperCase()}`,
  );

  // Extract official PDF URL from data.result, data, or root
  const rawPdfCandidate =
    resultObj.pdf_url ??
    resultObj.pdfUrl ??
    resultObj.pdf ??
    resultObj.document_url ??
    dataObj.pdf_url ??
    dataObj.pdfUrl ??
    dataObj.pdf ??
    raw.pdf_url ??
    raw.pdfUrl ??
    '';

  const pdfUrl = sanitizeExternalPdfUrl(rawPdfCandidate);

  return {
    providerStatus,
    charged,
    message,
    requestId,
    dataObj,
    resultObj,
    pdfUrl,
  };
}

function formatVehicleClasses(resultObj: Record<string, unknown>, dataObj: Record<string, unknown>): string {
  const candidates = [
    resultObj.cov_details,
    resultObj.vehicle_classes,
    resultObj.class_of_vehicle,
    resultObj.cov,
    resultObj.cov_list,
    dataObj.cov_details,
    dataObj.vehicle_classes,
  ];

  for (const val of candidates) {
    if (typeof val === 'string' && val.trim()) return val.trim();
    if (Array.isArray(val) && val.length > 0) {
      const formatted = val
        .map((item) => {
          if (typeof item === 'string') return item.trim();
          if (isRecord(item)) {
            const cov = readStr([item], ['cov', 'class', 'vehicle_class', 'cov_abbr', 'code'], '');
            const desc = readStr([item], ['cov_desc', 'description', 'cov_description'], '');
            const issue = readStr([item], ['issue_date', 'cov_issue_date'], '');
            if (cov && desc) return `${cov} (${desc})`;
            if (cov && issue) return `${cov} (Issued ${issue})`;
            return cov || desc;
          }
          return '';
        })
        .filter(Boolean);
      if (formatted.length > 0) return formatted.join(', ');
    }
  }
  return 'Not Available';
}

function formatAddress(resultObj: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const val = resultObj[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
    if (Array.isArray(val)) {
      const parts = val
        .map((item) => {
          if (typeof item === 'string') return item.trim();
          if (isRecord(item)) {
            return readStr(
              [item],
              ['complete_address', 'address', 'full_address', 'city', 'state'],
              '',
            );
          }
          return '';
        })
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

async function callWay2Api(
  endpoint: string,
  body: Record<string, string>,
): Promise<{ httpStatus: number; json: Record<string, unknown> }> {
  const apiKey = getWay2ApiKey();
  if (!apiKey) {
    throw new Error(
      'WAY2API_KEY_NOT_CONFIGURED: VahanJankari verification API key is not configured on the server yet.',
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WAY2API_TIMEOUT_MS);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const text = await response.text();
    let json: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(text);
      if (isRecord(parsed)) {
        json = parsed;
      }
    } catch {
      json = {
        status: 'ERROR',
        message: text.slice(0, 200) || `VahanJankari verification service returned HTTP ${response.status}`,
      };
    }

    return { httpStatus: response.status, json };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('WAY2API_TIMEOUT: VahanJankari verification timed out. Please retry in a moment.');
    }
    throw new Error(
      err instanceof Error ? `WAY2API_NETWORK_ERROR: ${err.message}` : 'VahanJankari verification connection failed.',
    );
  } finally {
    clearTimeout(timer);
  }
}

export function buildVehiclePreview(full: VehicleFullRecord): VehiclePreviewRecord {
  const yearMatch = /\b(19|20)\d{2}\b/.exec(full.registrationDate);
  return {
    registrationNumber: full.registrationNumber,
    registrationStatus: full.registrationStatus,
    manufacturer: full.manufacturer,
    model: full.model,
    fuelType: full.fuelType,
    vehicleClass: full.vehicleClass,
    registrationYear: yearMatch ? yearMatch[0] : full.registrationDate.slice(0, 4) || 'Not Available',
    rtoName: full.rtoName,
    insuranceStatus: full.insuranceStatus,
    pucStatus: full.pucStatus,
    maskedOwnerName: maskPersonName(full.ownerName),
    maskedChassis: maskIdentifier(full.chassisNumber),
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
    licenceNumber: full.licenceNumber,
    status: full.status,
    maskedHolderName: maskPersonName(full.holderName),
    issuingRto: full.issuingRto,
    issuingState: full.issuingState,
    vehicleClasses: full.vehicleClasses,
    validityStatus: full.status,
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

export async function lookupFullVehicleRecord(
  registrationNumber: string,
  options?: { actorUid?: string; forceRefresh?: boolean },
): Promise<LookupResult<VehicleFullRecord>> {
  const actorUid = options?.actorUid || 'anonymous';
  const cacheKey = `RC:${registrationNumber}`;
  const now = Date.now();

  // 1. Check response cache to avoid accidental duplicate Way2API billing
  if (!options?.forceRefresh) {
    const cached = vehicleCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      const hit: LookupResult<VehicleFullRecord> = {
        ...cached.result,
        cached: true,
        deduplicated: false,
      };
      recordApiLog({
        serviceType: 'vehicle',
        endpoint: WAY2API_RC_ENDPOINT,
        queryNumber: registrationNumber,
        providerStatus: hit.providerStatus,
        httpStatus: 200,
        charged: false,
        cached: true,
        deduplicated: false,
        hasPdf: Boolean(hit.record?.providerPdfUrl),
        durationMs: 0,
        actorUid,
        requestId: hit.requestId,
        message: 'Served from VahanJankari server cache (prevented duplicate verification credit)',
      });
      return hit;
    }
  }

  // 2. Deduplicate simultaneous in-flight requests for the same RC number
  const existingFlight = inFlightVehicleRequests.get(cacheKey);
  if (existingFlight && !options?.forceRefresh) {
    const shared = await existingFlight;
    recordApiLog({
      serviceType: 'vehicle',
      endpoint: WAY2API_RC_ENDPOINT,
      queryNumber: registrationNumber,
      providerStatus: shared.providerStatus,
      httpStatus: 200,
      charged: false,
      cached: false,
      deduplicated: true,
      hasPdf: Boolean(shared.record?.providerPdfUrl),
      durationMs: 0,
      actorUid,
      requestId: shared.requestId,
      message: 'Deduplicated concurrent in-flight RC request',
    });
    return { ...shared, deduplicated: true };
  }

  // 3. Execute live server-side POST to Way2API
  const flightPromise = (async (): Promise<LookupResult<VehicleFullRecord>> => {
    const startedAt = Date.now();
    try {
      const { httpStatus, json } = await callWay2Api(WAY2API_RC_ENDPOINT, {
        rc_number: registrationNumber,
      });
      const durationMs = Date.now() - startedAt;
      const env = extractWay2ApiEnvelope(json, httpStatus);

      // Handle explicit auth / billing / rate-limit HTTP errors cleanly
      if (httpStatus === 401 || httpStatus === 403) {
        const msg =
          'VahanJankari verification service authentication failed. Please check the server API key and IP whitelist configuration.';
        recordApiLog({
          serviceType: 'vehicle',
          endpoint: '/api/vehicle/search',
          queryNumber: registrationNumber,
          providerStatus: 'ERROR',
          httpStatus,
          charged: env.charged ?? false,
          cached: false,
          deduplicated: false,
          hasPdf: false,
          durationMs,
          actorUid,
          requestId: env.requestId,
          message: msg,
        });
        throw new Error(`WAY2API_AUTH_ERROR: ${msg}`);
      }

      if (httpStatus === 402) {
        const msg = 'VahanJankari RC verification service is temporarily unavailable due to credit limit. Please try again later.';
        recordApiLog({
          serviceType: 'vehicle',
          endpoint: '/api/vehicle/search',
          queryNumber: registrationNumber,
          providerStatus: 'ERROR',
          httpStatus,
          charged: env.charged ?? false,
          cached: false,
          deduplicated: false,
          hasPdf: false,
          durationMs,
          actorUid,
          requestId: env.requestId,
          message: msg,
        });
        throw new Error(`WAY2API_BILLING_ERROR: ${msg}`);
      }

      if (env.providerStatus === 'PENDING' || httpStatus === 202) {
        const pendingRes: LookupResult<VehicleFullRecord> = {
          found: false,
          mode: 'production',
          providerStatus: 'PENDING',
          charged: env.charged,
          cached: false,
          deduplicated: false,
          requestId: env.requestId,
          message:
            env.message ||
            'RC verification is currently PENDING with the registry. Please try again in 15–30 seconds.',
        };
        setBoundedCache(vehicleCache, cacheKey, {
          result: pendingRes,
          expiresAt: Date.now() + FAILED_COOLDOWN_TTL_MS,
        });
        recordApiLog({
          serviceType: 'vehicle',
          endpoint: WAY2API_RC_ENDPOINT,
          queryNumber: registrationNumber,
          providerStatus: 'PENDING',
          httpStatus,
          charged: env.charged,
          cached: false,
          deduplicated: false,
          hasPdf: false,
          durationMs,
          actorUid,
          requestId: env.requestId,
          message: pendingRes.message || 'Pending',
        });
        return pendingRes;
      }

      const r = env.resultObj;
      const d = env.dataObj;
      const hasData = Boolean(
        r.rc_number ||
          r.registration_number ||
          r.reg_no ||
          r.regNo ||
          r.vehicle_number ||
          r.owner_name ||
          r.owner ||
          r.maker_description ||
          r.maker ||
          r.maker_model ||
          r.model ||
          r.vehicle_chasi_number ||
          r.chassis_number ||
          r.registered_at ||
          r.rto_name ||
          r.rto ||
          r.fuel_type ||
          r.fuel_descr ||
          env.pdfUrl ||
          Object.keys(r).length >= 3,
      );

      if (env.providerStatus !== 'SUCCESS' || httpStatus >= 400 || !hasData) {
        const failedStatus: ProviderStatus =
          env.providerStatus === 'FAILED' ? 'FAILED' : httpStatus >= 500 ? 'ERROR' : 'FAILED';
        const failRes: LookupResult<VehicleFullRecord> = {
          found: false,
          mode: 'production',
          providerStatus: failedStatus,
          charged: env.charged,
          cached: false,
          deduplicated: false,
          requestId: env.requestId,
          message:
            env.message ||
            'No vehicle registration record was found for this registration number.',
        };
        setBoundedCache(vehicleCache, cacheKey, {
          result: failRes,
          expiresAt: Date.now() + FAILED_COOLDOWN_TTL_MS,
        });
        recordApiLog({
          serviceType: 'vehicle',
          endpoint: WAY2API_RC_ENDPOINT,
          queryNumber: registrationNumber,
          providerStatus: failedStatus,
          httpStatus,
          charged: env.charged,
          cached: false,
          deduplicated: false,
          hasPdf: false,
          durationMs,
          actorUid,
          requestId: env.requestId,
          message: failRes.message || 'Lookup failed',
        });
        return failRes;
      }

      const sources = [r, d];
      const insuranceValidUpto = readStr(sources, [
        'insurance_upto',
        'insurance_valid_upto',
        'insurance_validity',
      ]);
      const pucValidUpto = readStr(sources, ['pucc_upto', 'puc_valid_upto', 'puc_upto']);

      const record: VehicleFullRecord = {
        registrationNumber: readStr(
          sources,
          ['rc_number', 'registration_number', 'reg_no'],
          registrationNumber,
        ),
        registrationStatus: readStr(sources, ['rc_status', 'status', 'vehicle_status'], 'ACTIVE'),
        manufacturer: readStr(sources, ['maker_description', 'maker', 'manufacturer']),
        model: readStr(sources, ['maker_model', 'model', 'vehicle_model']),
        fuelType: readStr(sources, ['fuel_type', 'fuel_descr', 'fuel']),
        vehicleClass: readStr(sources, [
          'vehicle_category_description',
          'vehicle_class',
          'vehicle_category',
          'class',
        ]),
        registrationDate: readStr(sources, ['registration_date', 'reg_date']),
        rtoName: readStr(sources, ['registered_at', 'rto_name', 'rto', 'office_name']),
        rtoState: readStr(sources, ['state', 'rto_state', 'state_name']),
        insuranceStatus: readStr(
          sources,
          ['insurance_status'],
          insuranceValidUpto !== 'Not Available' ? `Valid Upto ${insuranceValidUpto}` : 'Not Available',
        ),
        insuranceProvider: readStr(sources, ['insurance_company', 'insurance_provider', 'insurer']),
        insurancePolicyNumber: readStr(sources, [
          'insurance_policy_number',
          'policy_number',
          'insurance_policy_no',
        ]),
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

      setBoundedCache(vehicleCache, cacheKey, {
        result: successRes,
        expiresAt: Date.now() + SUCCESS_CACHE_TTL_MS,
      });

      recordApiLog({
        serviceType: 'vehicle',
        endpoint: '/api/vehicle/search',
        queryNumber: registrationNumber,
        providerStatus: 'SUCCESS',
        httpStatus,
        charged: env.charged,
        cached: false,
        deduplicated: false,
        hasPdf: Boolean(env.pdfUrl),
        durationMs,
        actorUid,
        requestId: env.requestId,
        message: env.message || 'RC record retrieved successfully',
      });

      return successRes;
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      const msg = err instanceof Error ? err.message : 'VahanJankari RC lookup failed.';
      if (!msg.startsWith('WAY2API_AUTH_ERROR:') && !msg.startsWith('WAY2API_BILLING_ERROR:')) {
        recordApiLog({
          serviceType: 'vehicle',
          endpoint: WAY2API_RC_ENDPOINT,
          queryNumber: registrationNumber,
          providerStatus: 'ERROR',
          httpStatus: msg.startsWith('WAY2API_KEY_NOT_CONFIGURED:') ? 503 : 502,
          charged: false,
          cached: false,
          deduplicated: false,
          hasPdf: false,
          durationMs,
          actorUid,
          requestId: `ERR-${Date.now().toString(36).toUpperCase()}`,
          message: msg,
        });
      }
      throw err;
    } finally {
      inFlightVehicleRequests.delete(cacheKey);
    }
  })();

  inFlightVehicleRequests.set(cacheKey, flightPromise);
  return flightPromise;
}

export async function lookupFullDlRecord(
  licenceNumber: string,
  dobWay2ApiFormat: string,
  options?: { actorUid?: string; forceRefresh?: boolean },
): Promise<LookupResult<DlFullRecord>> {
  const actorUid = options?.actorUid || 'anonymous';
  const cacheKey = `DL:${licenceNumber}|${dobWay2ApiFormat}`;
  const now = Date.now();

  // 1. Check response cache to prevent accidental duplicate Way2API billing
  if (!options?.forceRefresh) {
    const cached = dlCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      const hit: LookupResult<DlFullRecord> = {
        ...cached.result,
        cached: true,
        deduplicated: false,
      };
      recordApiLog({
        serviceType: 'dl',
        endpoint: WAY2API_DL_ENDPOINT,
        queryNumber: licenceNumber,
        providerStatus: hit.providerStatus,
        httpStatus: 200,
        charged: false,
        cached: true,
        deduplicated: false,
        hasPdf: Boolean(hit.record?.providerPdfUrl),
        durationMs: 0,
        actorUid,
        requestId: hit.requestId,
        message: 'Served from VahanJankari server cache (prevented duplicate verification credit)',
      });
      return hit;
    }
  }

  // 2. Deduplicate simultaneous in-flight requests
  const existingFlight = inFlightDlRequests.get(cacheKey);
  if (existingFlight && !options?.forceRefresh) {
    const shared = await existingFlight;
    recordApiLog({
      serviceType: 'dl',
      endpoint: WAY2API_DL_ENDPOINT,
      queryNumber: licenceNumber,
      providerStatus: shared.providerStatus,
      httpStatus: 200,
      charged: false,
      cached: false,
      deduplicated: true,
      hasPdf: Boolean(shared.record?.providerPdfUrl),
      durationMs: 0,
      actorUid,
      requestId: shared.requestId,
      message: 'Deduplicated concurrent in-flight DL request',
    });
    return { ...shared, deduplicated: true };
  }

  // 3. Execute live server-side POST to Way2API
  const flightPromise = (async (): Promise<LookupResult<DlFullRecord>> => {
    const startedAt = Date.now();
    try {
      const { httpStatus, json } = await callWay2Api(WAY2API_DL_ENDPOINT, {
        dl_number: licenceNumber,
        dob: dobWay2ApiFormat,
      });
      const durationMs = Date.now() - startedAt;
      const env = extractWay2ApiEnvelope(json, httpStatus);

      if (httpStatus === 401 || httpStatus === 403) {
        const msg =
          'VahanJankari verification service authentication failed. Please check the server API key and IP whitelist configuration.';
        recordApiLog({
          serviceType: 'dl',
          endpoint: '/api/dl/search',
          queryNumber: licenceNumber,
          providerStatus: 'ERROR',
          httpStatus,
          charged: env.charged ?? false,
          cached: false,
          deduplicated: false,
          hasPdf: false,
          durationMs,
          actorUid,
          requestId: env.requestId,
          message: msg,
        });
        throw new Error(`WAY2API_AUTH_ERROR: ${msg}`);
      }

      if (httpStatus === 402) {
        const msg = 'VahanJankari DL verification service is temporarily unavailable due to credit limit. Please try again later.';
        recordApiLog({
          serviceType: 'dl',
          endpoint: '/api/dl/search',
          queryNumber: licenceNumber,
          providerStatus: 'ERROR',
          httpStatus,
          charged: env.charged ?? false,
          cached: false,
          deduplicated: false,
          hasPdf: false,
          durationMs,
          actorUid,
          requestId: env.requestId,
          message: msg,
        });
        throw new Error(`WAY2API_BILLING_ERROR: ${msg}`);
      }

      if (env.providerStatus === 'PENDING' || httpStatus === 202) {
        const pendingRes: LookupResult<DlFullRecord> = {
          found: false,
          mode: 'production',
          providerStatus: 'PENDING',
          charged: env.charged,
          cached: false,
          deduplicated: false,
          requestId: env.requestId,
          message:
            env.message ||
            'Driving Licence verification is currently PENDING with the registry. Please retry shortly.',
        };
        setBoundedCache(dlCache, cacheKey, {
          result: pendingRes,
          expiresAt: Date.now() + FAILED_COOLDOWN_TTL_MS,
        });
        recordApiLog({
          serviceType: 'dl',
          endpoint: WAY2API_DL_ENDPOINT,
          queryNumber: licenceNumber,
          providerStatus: 'PENDING',
          httpStatus,
          charged: env.charged,
          cached: false,
          deduplicated: false,
          hasPdf: false,
          durationMs,
          actorUid,
          requestId: env.requestId,
          message: pendingRes.message || 'Pending',
        });
        return pendingRes;
      }

      const r = env.resultObj;
      const d = env.dataObj;
      const hasData = Boolean(
        r.dl_number ||
          r.dlNumber ||
          r.license_number ||
          r.licence_number ||
          r.name ||
          r.holder_name ||
          r.full_name ||
          r.ola_name ||
          r.rto_name ||
          r.rto ||
          r.cov_details ||
          env.pdfUrl ||
          Object.keys(r).length >= 3,
      );

      if (env.providerStatus !== 'SUCCESS' || httpStatus >= 400 || !hasData) {
        const failedStatus: ProviderStatus =
          env.providerStatus === 'FAILED' ? 'FAILED' : httpStatus >= 500 ? 'ERROR' : 'FAILED';
        const rawFailMsg = env.message.trim();
        const friendlyDlFailMsg =
          !rawFailMsg || /^verification failed\.?$/i.test(rawFailMsg)
            ? 'Driving licence verification failed — please double-check the DL number and exact Date of Birth (DD/MM/YYYY) printed on your licence.'
            : rawFailMsg;
        const failRes: LookupResult<DlFullRecord> = {
          found: false,
          mode: 'production',
          providerStatus: failedStatus,
          charged: env.charged,
          cached: false,
          deduplicated: false,
          requestId: env.requestId,
          message: friendlyDlFailMsg,
        };
        setBoundedCache(dlCache, cacheKey, {
          result: failRes,
          expiresAt: Date.now() + FAILED_COOLDOWN_TTL_MS,
        });
        recordApiLog({
          serviceType: 'dl',
          endpoint: WAY2API_DL_ENDPOINT,
          queryNumber: licenceNumber,
          providerStatus: failedStatus,
          httpStatus,
          charged: env.charged,
          cached: false,
          deduplicated: false,
          hasPdf: false,
          durationMs,
          actorUid,
          requestId: env.requestId,
          message: failRes.message || 'Lookup failed',
        });
        return failRes;
      }

      const sources = [r, d];
      const record: DlFullRecord = {
        licenceNumber: readStr(
          sources,
          ['dl_number', 'license_number', 'licence_number'],
          licenceNumber,
        ),
        status: readStr(sources, ['current_status', 'dl_status', 'status'], 'ACTIVE'),
        holderName: readStr(sources, ['name', 'holder_name', 'full_name']),
        fatherOrHusbandName: readStr(sources, [
          'father_or_husband_name',
          'father_name',
          'guardian_name',
          'relative_name',
        ]),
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

      setBoundedCache(dlCache, cacheKey, {
        result: successRes,
        expiresAt: Date.now() + SUCCESS_CACHE_TTL_MS,
      });

      recordApiLog({
        serviceType: 'dl',
        endpoint: '/api/dl/search',
        queryNumber: licenceNumber,
        providerStatus: 'SUCCESS',
        httpStatus,
        charged: env.charged,
        cached: false,
        deduplicated: false,
        hasPdf: Boolean(env.pdfUrl),
        durationMs,
        actorUid,
        requestId: env.requestId,
        message: env.message || 'DL record retrieved successfully',
      });

      return successRes;
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      const msg = err instanceof Error ? err.message : 'VahanJankari DL lookup failed.';
      if (!msg.startsWith('WAY2API_AUTH_ERROR:') && !msg.startsWith('WAY2API_BILLING_ERROR:')) {
        recordApiLog({
          serviceType: 'dl',
          endpoint: WAY2API_DL_ENDPOINT,
          queryNumber: licenceNumber,
          providerStatus: 'ERROR',
          httpStatus: msg.startsWith('WAY2API_KEY_NOT_CONFIGURED:') ? 503 : 502,
          charged: false,
          cached: false,
          deduplicated: false,
          hasPdf: false,
          durationMs,
          actorUid,
          requestId: `ERR-${Date.now().toString(36).toUpperCase()}`,
          message: msg,
        });
      }
      throw err;
    } finally {
      inFlightDlRequests.delete(cacheKey);
    }
  })();

  inFlightDlRequests.set(cacheKey, flightPromise);
  return flightPromise;
}

export function getApiHealthDiagnostics() {
  const configured = Boolean(getWay2ApiKey());
  const totalCalls = apiRequestLogs.length;
  const chargedCalls = apiRequestLogs.filter((l) => l.charged === true).length;
  const cachedSaves = apiRequestLogs.filter((l) => l.cached || l.deduplicated).length;
  const successCalls = apiRequestLogs.filter((l) => l.providerStatus === 'SUCCESS').length;
  const failedCalls = apiRequestLogs.filter(
    (l) => l.providerStatus === 'FAILED' || l.providerStatus === 'ERROR',
  ).length;
  const pendingCalls = apiRequestLogs.filter((l) => l.providerStatus === 'PENDING').length;

  return {
    portalMode: getPortalMode(),
    provider: 'VahanJankari',
    serverStatus: 'operational',
    uptimeSeconds: Math.floor(process.uptime()),
    vehicleApi: {
      configured,
      endpoint: '/api/vehicle/search',
      status: configured ? 'connected' : 'missing_api_key',
    },
    dlApi: {
      configured,
      endpoint: '/api/dl/search',
      status: configured ? 'connected' : 'missing_api_key',
    },
    billingSummary: {
      totalCalls,
      chargedCalls,
      cachedSaves,
      successCalls,
      failedCalls,
      pendingCalls,
    },
    recentLogs: apiRequestLogs.slice(0, 50),
    timestamp: new Date().toISOString(),
  };
}

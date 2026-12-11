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
  messageCode?: string | null;
  providerStatusCode?: string | number | null;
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

export type Way2ApiErrorCode =
  | 'WAY2API_KEY_NOT_CONFIGURED'
  | 'WAY2API_MISSING_API_KEY'
  | 'WAY2API_INVALID_API_KEY'
  | 'WAY2API_NO_API_ACCESS'
  | 'WAY2API_INSUFFICIENT_BALANCE'
  | 'WAY2API_ENDPOINT_NOT_FOUND'
  | 'WAY2API_VALIDATION_ERROR'
  | 'WAY2API_RATE_LIMITED'
  | 'WAY2API_PROVIDER_UNAVAILABLE'
  | 'WAY2API_TIMEOUT'
  | 'WAY2API_NETWORK_ERROR'
  | 'WAY2API_UPSTREAM_ERROR';

export interface Way2ApiUpstreamDiagnostic {
  event: 'way2api_upstream_response';
  serviceType: 'vehicle' | 'dl';
  envVarPresent: boolean;
  authHeaderConfigured: boolean;
  endpointPath: string;
  upstreamHttpStatus: number;
  providerMessageCode: string | null;
  providerStatusCode: string | number | null;
  providerOrderId: string | null;
  charged: boolean | null;
  correlationId: string;
  durationMs: number;
  outcome: string;
}

export class Way2ApiUpstreamError extends Error {
  readonly code: Way2ApiErrorCode;
  readonly publicErrorCode: string;
  readonly clientHttpStatus: number;
  readonly upstreamHttpStatus: number;
  readonly messageCode: string | null;
  readonly providerStatusCode: string | number | null;
  readonly providerOrderId: string | null;
  readonly charged: boolean | null;
  readonly correlationId: string;
  readonly publicMessage: string;

  constructor(params: {
    code: Way2ApiErrorCode;
    publicErrorCode: string;
    clientHttpStatus: number;
    upstreamHttpStatus: number;
    messageCode: string | null;
    providerStatusCode: string | number | null;
    providerOrderId: string | null;
    charged: boolean | null;
    correlationId: string;
    publicMessage: string;
  }) {
    super(`${params.code}: ${params.publicMessage}`);
    this.name = 'Way2ApiUpstreamError';
    this.code = params.code;
    this.publicErrorCode = params.publicErrorCode;
    this.clientHttpStatus = params.clientHttpStatus;
    this.upstreamHttpStatus = params.upstreamHttpStatus;
    this.messageCode = params.messageCode;
    this.providerStatusCode = params.providerStatusCode;
    this.providerOrderId = params.providerOrderId;
    this.charged = params.charged;
    this.correlationId = params.correlationId;
    this.publicMessage = params.publicMessage;
  }
}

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

// Optional fetch override strictly for deterministic unit testing with mocked upstream responses
let customFetchImpl: typeof fetch | null = null;

export function setWay2ApiFetchForTesting(fetchImpl: typeof fetch | null): void {
  customFetchImpl = fetchImpl;
  vehicleCache.clear();
  dlCache.clear();
  inFlightVehicleRequests.clear();
  inFlightDlRequests.clear();
}

function getWay2ApiKey(): string {
  return getVahanEnvConfig().apiKey;
}

function extractEndpointPath(endpointUrl: string): string {
  try {
    return new URL(endpointUrl).pathname;
  } catch {
    return endpointUrl.startsWith('/') ? endpointUrl.split('?')[0] : '/unknown';
  }
}

function sanitizeProviderPublicMessage(rawMessage: string, fallback: string): string {
  const cleaned = rawMessage
    .replace(/\bway\s*2\s*api\b/gi, 'VahanJankari')
    .replace(/Bearer\s+\S+/gi, '[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);
  return cleaned || fallback;
}

function createCorrelationId(serviceType: 'vehicle' | 'dl'): string {
  const prefix = serviceType === 'vehicle' ? 'VJ-RC' : 'VJ-DL';
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function emitSafeUpstreamDiagnostic(diag: Way2ApiUpstreamDiagnostic): void {
  const level = diag.upstreamHttpStatus >= 400 || diag.upstreamHttpStatus === 0 ? 'warn' : 'log';
  console[level]('[VahanJankari Way2API Diagnostic]', JSON.stringify(diag));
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

  // Concise, secret-free & PII-free server console log
  const logOutcome =
    fullEntry.providerStatus === 'FAILED' ? 'no_match' : fullEntry.providerStatus.toLowerCase();
  console.log(
    `[VahanJankari API] ${fullEntry.serviceType.toUpperCase()} | outcome=${logOutcome} | http=${fullEntry.httpStatus} | messageCode=${fullEntry.messageCode ?? 'none'} | charged=${String(fullEntry.charged)} | cached=${fullEntry.cached} | dedup=${fullEntry.deduplicated} | pdf=${fullEntry.hasPdf} | corr=${fullEntry.requestId} | ${fullEntry.durationMs}ms`,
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

export interface Way2ApiEnvelope {
  providerStatus: ProviderStatus;
  charged: boolean | null;
  message: string;
  messageCode: string | null;
  providerStatusCode: string | number | null;
  orderId: string | null;
  requestId: string;
  dataObj: Record<string, unknown>;
  resultObj: Record<string, unknown>;
  pdfUrl: string;
}

export function extractWay2ApiEnvelope(
  raw: Record<string, unknown>,
  httpStatus = 200,
): Way2ApiEnvelope {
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

  const rawMessageCode = readStr(
    [raw, dataObj, resultObj],
    ['message_code', 'error_code', 'code'],
    '',
  ).toUpperCase();
  const messageCode = rawMessageCode || null;

  let providerStatusCode: string | number | null = null;
  for (const src of [raw, dataObj]) {
    const sc = src.status_code ?? src.statusCode;
    if (typeof sc === 'number' && Number.isFinite(sc)) {
      providerStatusCode = sc;
      break;
    }
    if (typeof sc === 'string' && sc.trim()) {
      providerStatusCode = sc.trim();
      break;
    }
  }

  const rawOrderId = readStr([raw, dataObj, resultObj], ['order_id', 'orderId'], '');
  const orderId = rawOrderId || null;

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
    ['order_id', 'request_id', 'transaction_id', 'client_id', 'reference_id', 'txn_id', 'id'],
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
    messageCode,
    providerStatusCode,
    orderId,
    requestId,
    dataObj,
    resultObj,
    pdfUrl,
  };
}

/**
 * Classifies non-success HTTP status codes from Way2API according to official documentation
 * without collapsing distinct failures (401/402/403/404/422/429/503) into a single auth error.
 */
export function classifyWay2ApiHttpError(params: {
  serviceType: 'vehicle' | 'dl';
  httpStatus: number;
  env: Way2ApiEnvelope;
  correlationId: string;
}): Way2ApiUpstreamError | null {
  const { serviceType, httpStatus, env, correlationId } = params;
  const serviceLabel = serviceType === 'vehicle' ? 'RC' : 'DL';
  const msgCode = (env.messageCode || '').toUpperCase();
  const baseFields = {
    upstreamHttpStatus: httpStatus,
    messageCode: env.messageCode,
    providerStatusCode: env.providerStatusCode,
    providerOrderId: env.orderId,
    charged: env.charged,
    correlationId,
  };

  if (httpStatus === 401 || msgCode === 'MISSING_API_KEY' || msgCode === 'INVALID_API_KEY') {
    if (msgCode === 'MISSING_API_KEY') {
      return new Way2ApiUpstreamError({
        ...baseFields,
        code: 'WAY2API_MISSING_API_KEY',
        publicErrorCode: 'VERIFICATION_AUTH_ERROR',
        clientHttpStatus: 503,
        publicMessage:
          'VahanJankari verification service did not receive server authentication credentials. Please check server environment configuration.',
      });
    }
    return new Way2ApiUpstreamError({
      ...baseFields,
      code: 'WAY2API_INVALID_API_KEY',
      publicErrorCode: 'VERIFICATION_AUTH_ERROR',
      clientHttpStatus: 502,
      publicMessage:
        'VahanJankari verification service authentication failed. Please check the server API key and IP whitelist configuration.',
    });
  }

  if (httpStatus === 403 || msgCode === 'NO_API_ACCESS') {
    return new Way2ApiUpstreamError({
      ...baseFields,
      code: 'WAY2API_NO_API_ACCESS',
      publicErrorCode: 'VERIFICATION_ACCESS_DENIED',
      clientHttpStatus: 502,
      publicMessage: `VahanJankari ${serviceLabel} verification access is not enabled for this server account. Please verify API plan permissions.`,
    });
  }

  if (httpStatus === 402 || msgCode === 'INSUFFICIENT_BALANCE') {
    return new Way2ApiUpstreamError({
      ...baseFields,
      code: 'WAY2API_INSUFFICIENT_BALANCE',
      publicErrorCode: 'VERIFICATION_BILLING_ERROR',
      clientHttpStatus: 402,
      publicMessage: `VahanJankari ${serviceLabel} verification service is temporarily unavailable due to wallet credit limit. Please try again later.`,
    });
  }

  if (httpStatus === 404) {
    const looksLikeEndpointError =
      msgCode === 'ENDPOINT_NOT_FOUND' ||
      msgCode === 'ROUTE_NOT_FOUND' ||
      /cannot\s+post|route\s+.*not\s+found|endpoint\s+.*not\s+found|url\s+not\s+found|path\s+not\s+found|<html|<!doctype/i.test(
        env.message,
      ) ||
      (!msgCode && !env.orderId && env.charged === null);

    if (looksLikeEndpointError) {
      return new Way2ApiUpstreamError({
        ...baseFields,
        code: 'WAY2API_ENDPOINT_NOT_FOUND',
        publicErrorCode: 'VERIFICATION_ENDPOINT_ERROR',
        clientHttpStatus: 502,
        publicMessage: `VahanJankari ${serviceLabel} verification endpoint could not be reached. Please check server endpoint configuration.`,
      });
    }
    // Domain record-not-found (e.g. 404 NOT_FOUND from Way2API) is handled as found: false while preserving charged
    return null;
  }

  if (httpStatus === 422) {
    const fallbackValidationMsg =
      serviceType === 'vehicle'
        ? 'Invalid vehicle registration number format. Please check and try again.'
        : 'Invalid driving licence number or Date of Birth format (DD/MM/YYYY). Please check and try again.';
    return new Way2ApiUpstreamError({
      ...baseFields,
      code: 'WAY2API_VALIDATION_ERROR',
      publicErrorCode: 'VERIFICATION_VALIDATION_ERROR',
      clientHttpStatus: 422,
      publicMessage: sanitizeProviderPublicMessage(env.message, fallbackValidationMsg),
    });
  }

  if (httpStatus === 429 || msgCode === 'RATE_LIMITED') {
    return new Way2ApiUpstreamError({
      ...baseFields,
      code: 'WAY2API_RATE_LIMITED',
      publicErrorCode: 'VERIFICATION_RATE_LIMITED',
      clientHttpStatus: 429,
      publicMessage:
        'VahanJankari verification service is receiving too many requests right now. Please wait a moment and try again.',
    });
  }

  if (httpStatus === 503 || httpStatus >= 500 || msgCode === 'PROVIDER_UNAVAILABLE') {
    return new Way2ApiUpstreamError({
      ...baseFields,
      code: 'WAY2API_PROVIDER_UNAVAILABLE',
      publicErrorCode: 'VERIFICATION_SERVICE_UNAVAILABLE',
      clientHttpStatus: 503,
      publicMessage: `VahanJankari ${serviceLabel} verification service is temporarily unavailable. Please try again shortly.`,
    });
  }

  return null;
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
  serviceType: 'vehicle' | 'dl',
  body: Record<string, string>,
  correlationId: string,
): Promise<{
  httpStatus: number;
  json: Record<string, unknown>;
  endpointPath: string;
  envVarPresent: boolean;
  authHeaderConfigured: boolean;
}> {
  const cfg = getVahanEnvConfig();
  const endpoint = serviceType === 'vehicle' ? cfg.rcUrl : cfg.dlUrl;
  const endpointPath = extractEndpointPath(endpoint);
  const apiKey = cfg.apiKey;
  const envVarPresent = cfg.configured;
  const authHeaderConfigured = Boolean(apiKey);

  if (!apiKey) {
    emitSafeUpstreamDiagnostic({
      event: 'way2api_upstream_response',
      serviceType,
      envVarPresent: false,
      authHeaderConfigured: false,
      endpointPath,
      upstreamHttpStatus: 0,
      providerMessageCode: 'MISSING_API_KEY',
      providerStatusCode: null,
      providerOrderId: null,
      charged: false,
      correlationId,
      durationMs: 0,
      outcome: 'missing_env_key',
    });
    throw new Way2ApiUpstreamError({
      code: 'WAY2API_KEY_NOT_CONFIGURED',
      publicErrorCode: 'WAY2API_KEY_NOT_CONFIGURED',
      clientHttpStatus: 503,
      upstreamHttpStatus: 0,
      messageCode: 'MISSING_API_KEY',
      providerStatusCode: null,
      providerOrderId: null,
      charged: false,
      correlationId,
      publicMessage: 'VahanJankari verification API key is not configured on the server yet.',
    });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
  const activeFetch = customFetchImpl || fetch;

  try {
    const response = await activeFetch(endpoint, {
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

    return {
      httpStatus: response.status,
      json,
      endpointPath,
      envVarPresent,
      authHeaderConfigured,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      emitSafeUpstreamDiagnostic({
        event: 'way2api_upstream_response',
        serviceType,
        envVarPresent,
        authHeaderConfigured,
        endpointPath,
        upstreamHttpStatus: 0,
        providerMessageCode: 'TIMEOUT',
        providerStatusCode: null,
        providerOrderId: null,
        charged: null,
        correlationId,
        durationMs: cfg.timeoutMs,
        outcome: 'timeout',
      });
      throw new Way2ApiUpstreamError({
        code: 'WAY2API_TIMEOUT',
        publicErrorCode: 'VERIFICATION_TIMEOUT',
        clientHttpStatus: 504,
        upstreamHttpStatus: 0,
        messageCode: 'TIMEOUT',
        providerStatusCode: null,
        providerOrderId: null,
        charged: null,
        correlationId,
        publicMessage: 'VahanJankari verification timed out. Please retry in a moment.',
      });
    }
    emitSafeUpstreamDiagnostic({
      event: 'way2api_upstream_response',
      serviceType,
      envVarPresent,
      authHeaderConfigured,
      endpointPath,
      upstreamHttpStatus: 0,
      providerMessageCode: 'NETWORK_ERROR',
      providerStatusCode: null,
      providerOrderId: null,
      charged: null,
      correlationId,
      durationMs: 0,
      outcome: 'network_error',
    });
    throw new Way2ApiUpstreamError({
      code: 'WAY2API_NETWORK_ERROR',
      publicErrorCode: 'VERIFICATION_UPSTREAM_ERROR',
      clientHttpStatus: 502,
      upstreamHttpStatus: 0,
      messageCode: 'NETWORK_ERROR',
      providerStatusCode: null,
      providerOrderId: null,
      charged: null,
      correlationId,
      publicMessage: 'VahanJankari verification connection failed. Please retry shortly.',
    });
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
        endpoint: '/api/vehicle/search',
        queryNumber: maskIdentifier(registrationNumber),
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
      endpoint: '/api/vehicle/search',
      queryNumber: maskIdentifier(registrationNumber),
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
    const correlationId = createCorrelationId('vehicle');
    try {
      const { httpStatus, json, endpointPath, envVarPresent, authHeaderConfigured } =
        await callWay2Api(
          'vehicle',
          {
            rc_number: registrationNumber,
          },
          correlationId,
        );
      const durationMs = Date.now() - startedAt;
      const env = extractWay2ApiEnvelope(json, httpStatus);

      const classifiedError = classifyWay2ApiHttpError({
        serviceType: 'vehicle',
        httpStatus,
        env,
        correlationId,
      });

      if (classifiedError) {
        emitSafeUpstreamDiagnostic({
          event: 'way2api_upstream_response',
          serviceType: 'vehicle',
          envVarPresent,
          authHeaderConfigured,
          endpointPath,
          upstreamHttpStatus: httpStatus,
          providerMessageCode: env.messageCode,
          providerStatusCode: env.providerStatusCode,
          providerOrderId: env.orderId,
          charged: env.charged,
          correlationId,
          durationMs,
          outcome: classifiedError.code,
        });
        recordApiLog({
          serviceType: 'vehicle',
          endpoint: endpointPath,
          queryNumber: maskIdentifier(registrationNumber),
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
          message: classifiedError.publicMessage,
        });
        throw classifiedError;
      }

      if (env.providerStatus === 'PENDING' || httpStatus === 202) {
        emitSafeUpstreamDiagnostic({
          event: 'way2api_upstream_response',
          serviceType: 'vehicle',
          envVarPresent,
          authHeaderConfigured,
          endpointPath,
          upstreamHttpStatus: httpStatus,
          providerMessageCode: env.messageCode,
          providerStatusCode: env.providerStatusCode,
          providerOrderId: env.orderId,
          charged: env.charged,
          correlationId,
          durationMs,
          outcome: 'PENDING',
        });
        const pendingRes: LookupResult<VehicleFullRecord> = {
          found: false,
          mode: 'production',
          providerStatus: 'PENDING',
          charged: env.charged,
          cached: false,
          deduplicated: false,
          requestId: correlationId,
          message:
            sanitizeProviderPublicMessage(
              env.message,
              'RC verification is currently PENDING with the registry. Please try again in 15–30 seconds.',
            ),
        };
        setBoundedCache(vehicleCache, cacheKey, {
          result: pendingRes,
          expiresAt: Date.now() + FAILED_COOLDOWN_TTL_MS,
        });
        recordApiLog({
          serviceType: 'vehicle',
          endpoint: endpointPath,
          queryNumber: maskIdentifier(registrationNumber),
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
        emitSafeUpstreamDiagnostic({
          event: 'way2api_upstream_response',
          serviceType: 'vehicle',
          envVarPresent,
          authHeaderConfigured,
          endpointPath,
          upstreamHttpStatus: httpStatus,
          providerMessageCode: env.messageCode,
          providerStatusCode: env.providerStatusCode,
          providerOrderId: env.orderId,
          charged: env.charged,
          correlationId,
          durationMs,
          outcome: failedStatus,
        });
        const failRes: LookupResult<VehicleFullRecord> = {
          found: false,
          mode: 'production',
          providerStatus: failedStatus,
          charged: env.charged,
          cached: false,
          deduplicated: false,
          requestId: correlationId,
          message: sanitizeProviderPublicMessage(
            env.message,
            'No vehicle registration record was found for this registration number.',
          ),
        };
        setBoundedCache(vehicleCache, cacheKey, {
          result: failRes,
          expiresAt: Date.now() + FAILED_COOLDOWN_TTL_MS,
        });
        recordApiLog({
          serviceType: 'vehicle',
          endpoint: endpointPath,
          queryNumber: maskIdentifier(registrationNumber),
          providerStatus: failedStatus,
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
          message: failRes.message || 'Lookup failed',
        });
        return failRes;
      }

      emitSafeUpstreamDiagnostic({
        event: 'way2api_upstream_response',
        serviceType: 'vehicle',
        envVarPresent,
        authHeaderConfigured,
        endpointPath,
        upstreamHttpStatus: httpStatus,
        providerMessageCode: env.messageCode,
        providerStatusCode: env.providerStatusCode,
        providerOrderId: env.orderId,
        charged: env.charged,
        correlationId,
        durationMs,
        outcome: 'SUCCESS',
      });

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
        queryNumber: maskIdentifier(registrationNumber),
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
        message: sanitizeProviderPublicMessage(env.message, 'RC record retrieved successfully'),
      });

      return successRes;
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      if (!(err instanceof Way2ApiUpstreamError)) {
        const msg = err instanceof Error ? err.message : 'VahanJankari RC lookup failed.';
        recordApiLog({
          serviceType: 'vehicle',
          endpoint: '/api/vehicle/search',
          queryNumber: maskIdentifier(registrationNumber),
          providerStatus: 'ERROR',
          httpStatus: 502,
          charged: null,
          cached: false,
          deduplicated: false,
          hasPdf: false,
          durationMs,
          actorUid,
          requestId: correlationId,
          message: sanitizeProviderPublicMessage(msg, 'RC lookup failed.'),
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
        endpoint: '/api/dl/search',
        queryNumber: maskIdentifier(licenceNumber),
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
      endpoint: '/api/dl/search',
      queryNumber: maskIdentifier(licenceNumber),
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
    const correlationId = createCorrelationId('dl');
    try {
      const { httpStatus, json, endpointPath, envVarPresent, authHeaderConfigured } =
        await callWay2Api(
          'dl',
          {
            dl_number: licenceNumber,
            dob: dobWay2ApiFormat,
          },
          correlationId,
        );
      const durationMs = Date.now() - startedAt;
      const env = extractWay2ApiEnvelope(json, httpStatus);

      const classifiedError = classifyWay2ApiHttpError({
        serviceType: 'dl',
        httpStatus,
        env,
        correlationId,
      });

      if (classifiedError) {
        emitSafeUpstreamDiagnostic({
          event: 'way2api_upstream_response',
          serviceType: 'dl',
          envVarPresent,
          authHeaderConfigured,
          endpointPath,
          upstreamHttpStatus: httpStatus,
          providerMessageCode: env.messageCode,
          providerStatusCode: env.providerStatusCode,
          providerOrderId: env.orderId,
          charged: env.charged,
          correlationId,
          durationMs,
          outcome: classifiedError.code,
        });
        recordApiLog({
          serviceType: 'dl',
          endpoint: endpointPath,
          queryNumber: maskIdentifier(licenceNumber),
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
          message: classifiedError.publicMessage,
        });
        throw classifiedError;
      }

      if (env.providerStatus === 'PENDING' || httpStatus === 202) {
        emitSafeUpstreamDiagnostic({
          event: 'way2api_upstream_response',
          serviceType: 'dl',
          envVarPresent,
          authHeaderConfigured,
          endpointPath,
          upstreamHttpStatus: httpStatus,
          providerMessageCode: env.messageCode,
          providerStatusCode: env.providerStatusCode,
          providerOrderId: env.orderId,
          charged: env.charged,
          correlationId,
          durationMs,
          outcome: 'PENDING',
        });
        const pendingRes: LookupResult<DlFullRecord> = {
          found: false,
          mode: 'production',
          providerStatus: 'PENDING',
          charged: env.charged,
          cached: false,
          deduplicated: false,
          requestId: correlationId,
          message: sanitizeProviderPublicMessage(
            env.message,
            'Driving Licence verification is currently PENDING with the registry. Please retry shortly.',
          ),
        };
        setBoundedCache(dlCache, cacheKey, {
          result: pendingRes,
          expiresAt: Date.now() + FAILED_COOLDOWN_TTL_MS,
        });
        recordApiLog({
          serviceType: 'dl',
          endpoint: endpointPath,
          queryNumber: maskIdentifier(licenceNumber),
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
        emitSafeUpstreamDiagnostic({
          event: 'way2api_upstream_response',
          serviceType: 'dl',
          envVarPresent,
          authHeaderConfigured,
          endpointPath,
          upstreamHttpStatus: httpStatus,
          providerMessageCode: env.messageCode,
          providerStatusCode: env.providerStatusCode,
          providerOrderId: env.orderId,
          charged: env.charged,
          correlationId,
          durationMs,
          outcome: failedStatus,
        });
        const rawFailMsg = env.message.trim();
        const friendlyDlFailMsg =
          !rawFailMsg || /^verification failed\.?$/i.test(rawFailMsg)
            ? 'Driving licence verification failed — please double-check the DL number and exact Date of Birth (DD/MM/YYYY) printed on your licence.'
            : sanitizeProviderPublicMessage(
                rawFailMsg,
                'Driving licence record could not be verified.',
              );
        const failRes: LookupResult<DlFullRecord> = {
          found: false,
          mode: 'production',
          providerStatus: failedStatus,
          charged: env.charged,
          cached: false,
          deduplicated: false,
          requestId: correlationId,
          message: friendlyDlFailMsg,
        };
        setBoundedCache(dlCache, cacheKey, {
          result: failRes,
          expiresAt: Date.now() + FAILED_COOLDOWN_TTL_MS,
        });
        recordApiLog({
          serviceType: 'dl',
          endpoint: endpointPath,
          queryNumber: maskIdentifier(licenceNumber),
          providerStatus: failedStatus,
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
          message: failRes.message || 'Lookup failed',
        });
        return failRes;
      }

      emitSafeUpstreamDiagnostic({
        event: 'way2api_upstream_response',
        serviceType: 'dl',
        envVarPresent,
        authHeaderConfigured,
        endpointPath,
        upstreamHttpStatus: httpStatus,
        providerMessageCode: env.messageCode,
        providerStatusCode: env.providerStatusCode,
        providerOrderId: env.orderId,
        charged: env.charged,
        correlationId,
        durationMs,
        outcome: 'SUCCESS',
      });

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
        queryNumber: maskIdentifier(licenceNumber),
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
        message: sanitizeProviderPublicMessage(env.message, 'DL record retrieved successfully'),
      });

      return successRes;
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      if (!(err instanceof Way2ApiUpstreamError)) {
        const msg = err instanceof Error ? err.message : 'VahanJankari DL lookup failed.';
        recordApiLog({
          serviceType: 'dl',
          endpoint: '/api/dl/search',
          queryNumber: maskIdentifier(licenceNumber),
          providerStatus: 'ERROR',
          httpStatus: 502,
          charged: null,
          cached: false,
          deduplicated: false,
          hasPdf: false,
          durationMs,
          actorUid,
          requestId: correlationId,
          message: sanitizeProviderPublicMessage(msg, 'DL lookup failed.'),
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

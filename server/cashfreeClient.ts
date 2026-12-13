/**
 * Single centralized Cashfree Payment Gateway REST v2025-01-01 client.
 * - Single source of truth for Cashfree headers, endpoints, payload formatting,
 *   connectivity probing, webhook HMAC-SHA256 + timestamp freshness verification,
 *   and safe server-side diagnostics.
 * - Shared identically by Express Preview (`server.ts`) and Vercel Serverless (`api/*`).
 * - Resolves fresh validated environment credentials on every request (zero stale cache).
 * - NEVER logs, hashes, encodes, or returns credentials or partial previews.
 */
import crypto from 'crypto';
import type { CreateOrderRequest, OrderEntity, PaymentEntity } from 'cashfree-pg';
import {
  CASHFREE_DEFAULT_API_VERSION,
  CASHFREE_PRODUCTION_BASE_URL,
  CASHFREE_SANDBOX_BASE_URL,
  cleanEnv,
  getAppUrl,
  getCashfreeEnvConfig,
  getExplicitAppUrl,
  type CashfreeEnvMode,
} from '../api/_config.ts';

export const CASHFREE_API_VERSION = CASHFREE_DEFAULT_API_VERSION;
export { CASHFREE_PRODUCTION_BASE_URL, CASHFREE_SANDBOX_BASE_URL };

export interface CashfreeSafeDiagnostics {
  source: string;
  idPreview: string;
  secretPreview: string;
  endpoint: string;
  xApiVersion: string;
  keyFormatWarnings: string[];
  aliasConflict?: boolean;
  triedSources?: string[];
}

export interface CashfreeUpstreamErrorDetail extends CashfreeSafeDiagnostics {
  httpStatus: number;
  message: string;
  code: string;
  type: string;
  environment: CashfreeEnvMode;
  apiVersion: string;
}

export class CashfreeApiError extends Error {
  statusCode: number;
  code: string;
  publicMessage: string;
  cashfreeError: CashfreeUpstreamErrorDetail;

  constructor(detail: CashfreeUpstreamErrorDetail) {
    const parts: string[] = [`HTTP ${detail.httpStatus}`];
    if (detail.code) parts.push(`code: ${detail.code}`);
    if (detail.type) parts.push(`type: ${detail.type}`);

    const isAuthError =
      detail.httpStatus === 401 ||
      detail.httpStatus === 403 ||
      detail.type === 'authentication_error';

    const triedNote =
      detail.triedSources && detail.triedSources.length > 1
        ? ` | tried: ${detail.triedSources.join(', ')}`
        : '';
    const diagSummary = isAuthError
      ? ` [source: ${detail.source} | endpoint: ${detail.endpoint} | xApiVersion: ${detail.xApiVersion}${triedNote}]`
      : '';
    const warningNote =
      isAuthError && detail.keyFormatWarnings.length > 0
        ? ` Warning: ${detail.keyFormatWarnings.join(' ')}`
        : '';

    super(
      `Cashfree ${detail.environment} API error (${parts.join(' | ')}): ${detail.message}.${diagSummary}${warningNote}`,
    );
    this.name = 'CashfreeApiError';
    // Avoid 502/503/504/403 so reverse proxies never intercept our JSON error with HTML
    this.statusCode =
      detail.httpStatus === 400 ||
      detail.httpStatus === 404 ||
      detail.httpStatus === 409 ||
      detail.httpStatus === 422
        ? detail.httpStatus
        : 500;
    this.code = isAuthError
      ? 'CASHFREE_AUTH_FAILED'
      : detail.code || 'CASHFREE_GATEWAY_ERROR';
    this.publicMessage = isAuthError
      ? 'Payment gateway is temporarily unavailable. Please try again shortly or contact support.'
      : detail.httpStatus === 400 || detail.httpStatus === 422
        ? 'Unable to initiate payment with the provided order details. Please try again.'
        : 'Unable to communicate with the payment gateway right now. Please retry shortly.';
    this.cashfreeError = detail;
  }
}

export interface ResolvedCashfreeCredentials {
  clientId: string;
  clientSecret: string;
  environment: CashfreeEnvMode;
  baseUrl: string;
  apiVersion: string;
  clientIdSource: 'CASHFREE_CLIENT_ID' | 'CASHFREE_APP_ID' | 'NONE';
  clientSecretSource: 'CASHFREE_CLIENT_SECRET' | 'CASHFREE_SECRET_KEY' | 'NONE';
  sourceSummary: string;
  idPreview: string;
  secretPreview: string;
  secretPrefix: 'cfsk_ma_prod_' | 'cfsk_ma_test_' | 'other' | 'UNSET';
  keyFormatWarnings: string[];
  aliasConflict: boolean;
  aliasConflictDetails: string[];
  productionKeyMismatch: boolean;
}

export function resolveCashfreeCredentials(
  environmentOverride?: CashfreeEnvMode,
): ResolvedCashfreeCredentials {
  const cfg = getCashfreeEnvConfig();
  const environment = environmentOverride || cfg.environment;
  const baseUrl =
    environment === 'PRODUCTION' ? CASHFREE_PRODUCTION_BASE_URL : CASHFREE_SANDBOX_BASE_URL;
  const isTestKey =
    cfg.clientId.toUpperCase().startsWith('TEST') || cfg.clientSecret.startsWith('cfsk_ma_test_');
  const isProdSecret = cfg.clientSecret.startsWith('cfsk_ma_prod_');
  const productionKeyMismatch =
    environmentOverride !== undefined
      ? (environment === 'PRODUCTION' && isTestKey) || (environment === 'SANDBOX' && isProdSecret)
      : cfg.productionKeyMismatch;

  return {
    clientId: cfg.clientId,
    clientSecret: cfg.clientSecret,
    environment,
    baseUrl,
    apiVersion: cfg.apiVersion,
    clientIdSource: cfg.clientIdSource,
    clientSecretSource: cfg.clientSecretSource,
    sourceSummary: cfg.sourceSummary,
    idPreview: cfg.idPreview,
    secretPreview: cfg.secretPreview,
    secretPrefix: cfg.secretPrefix,
    keyFormatWarnings: cfg.keyFormatWarnings,
    aliasConflict: cfg.aliasConflict,
    aliasConflictDetails: cfg.aliasConflictDetails,
    productionKeyMismatch,
  };
}

export function buildSafeDiagnosticsForRequest(
  creds: ResolvedCashfreeCredentials,
  endpoint: string,
  triedSources?: string[],
): CashfreeSafeDiagnostics {
  return {
    source: creds.sourceSummary,
    idPreview: creds.clientId ? 'REDACTED' : 'UNSET',
    secretPreview: creds.clientSecret ? 'REDACTED' : 'UNSET',
    endpoint,
    xApiVersion: creds.apiVersion,
    keyFormatWarnings: creds.keyFormatWarnings,
    aliasConflict: creds.aliasConflict,
    ...(triedSources && triedSources.length > 0 ? { triedSources } : {}),
  };
}

export interface CashfreeSecretFormattingFlags {
  defined: boolean;
  hasLeadingOrTrailingWhitespace: boolean;
  hasQuotes: boolean;
  hasCrLf: boolean;
  hasTabs: boolean;
  hasHiddenOrControlChars: boolean;
  hasInternalWhitespace: boolean;
  hasBearerOrHeaderPrefix: boolean;
}

function inspectRawSecretFormatting(raw: string | undefined): CashfreeSecretFormattingFlags {
  const value = typeof raw === 'string' ? raw : '';
  const trimmed = cleanEnv(value);
  return {
    defined: trimmed.length > 0,
    hasLeadingOrTrailingWhitespace: value.length > 0 && value !== value.trim(),
    hasQuotes: /["'“”‘’]/.test(value),
    hasCrLf: /[\r\n]/.test(value),
    hasTabs: /\t/.test(value),
    hasHiddenOrControlChars: /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\u200B-\u200D\uFEFF\u00AD\u00A0]/.test(
      value,
    ),
    hasInternalWhitespace: /\s/.test(trimmed),
    hasBearerOrHeaderPrefix: /^(bearer\s+|x-client-(id|secret)\s*:|client[-_\s]*(id|secret)\s*:)/i.test(
      trimmed,
    ),
  };
}

export function inspectCashfreeEnvSafe(): {
  vars: Record<
    | 'CASHFREE_CLIENT_ID'
    | 'CASHFREE_APP_ID'
    | 'CASHFREE_CLIENT_SECRET'
    | 'CASHFREE_SECRET_KEY'
    | 'CASHFREE_ENVIRONMENT',
    { defined: boolean }
  >;
  secretFormatting: {
    CASHFREE_CLIENT_ID: CashfreeSecretFormattingFlags;
    CASHFREE_CLIENT_SECRET: CashfreeSecretFormattingFlags;
    clientIdEqualsClientSecret: boolean;
  };
  resolvedEnvironment: CashfreeEnvMode;
  resolvedBaseUrl: string;
  apiVersion: string;
  activeClientIdSource: string;
  activeClientSecretSource: string;
  source: string;
  aliasConflict: boolean;
  aliasConflictDetails: string[];
  keyFormatWarnings: string[];
} {
  const inspect = (raw: string | undefined) => {
    const trimmed = cleanEnv(raw);
    return { defined: trimmed.length > 0 };
  };
  const creds = resolveCashfreeCredentials();
  return {
    vars: {
      CASHFREE_CLIENT_ID: inspect(process.env.CASHFREE_CLIENT_ID),
      CASHFREE_APP_ID: inspect(process.env.CASHFREE_APP_ID),
      CASHFREE_CLIENT_SECRET: inspect(process.env.CASHFREE_CLIENT_SECRET),
      CASHFREE_SECRET_KEY: inspect(process.env.CASHFREE_SECRET_KEY),
      CASHFREE_ENVIRONMENT: inspect(process.env.CASHFREE_ENVIRONMENT),
    },
    secretFormatting: {
      CASHFREE_CLIENT_ID: inspectRawSecretFormatting(process.env.CASHFREE_CLIENT_ID),
      CASHFREE_CLIENT_SECRET: inspectRawSecretFormatting(process.env.CASHFREE_CLIENT_SECRET),
      clientIdEqualsClientSecret: Boolean(creds.clientId && creds.clientId === creds.clientSecret),
    },
    resolvedEnvironment: creds.environment,
    resolvedBaseUrl: creds.baseUrl,
    apiVersion: creds.apiVersion,
    activeClientIdSource: creds.clientIdSource,
    activeClientSecretSource: creds.clientSecretSource,
    source: creds.sourceSummary,
    aliasConflict: creds.aliasConflict,
    aliasConflictDetails: creds.aliasConflictDetails,
    keyFormatWarnings: creds.keyFormatWarnings,
  };
}

function buildHeaders(
  method: 'GET' | 'POST',
  creds: ResolvedCashfreeCredentials,
  options?: { requestId?: string; idempotencyKey?: string },
): Record<string, string> {
  const headers: Record<string, string> = {
    'x-client-id': creds.clientId,
    'x-client-secret': creds.clientSecret,
    'x-api-version': creds.apiVersion,
    Accept: 'application/json',
  };
  if (method === 'POST') {
    headers['Content-Type'] = 'application/json';
  }
  if (options?.requestId) {
    headers['x-request-id'] = options.requestId.trim();
  }
  if (options?.idempotencyKey) {
    headers['x-idempotency-key'] = options.idempotencyKey.trim();
  }
  return headers;
}

const APPROVED_PRODUCTION_HOSTS = new Set<string>([
  'vahanjankari.ai.studio',
  'ais-dev-si52l666ig3rf3wawae6oa-208827812080.asia-east1.run.app',
  'ais-pre-si52l666ig3rf3wawae6oa-208827812080.asia-east1.run.app',
]);

function isLocalOrPrivateHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase();
  return (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.endsWith('.local')
  );
}

export function normalizeCashfreeReturnOrigin(
  rawOrigin: string,
  environment: CashfreeEnvMode,
): string {
  const explicitAppUrl = getExplicitAppUrl();
  const fallback = getAppUrl().replace(/\/+$/, '');

  // In PRODUCTION, keep the customer on their active approved HTTPS domain
  // (vahanjankari.ai.studio, ais-dev-...run.app, ais-pre-...run.app, or configured APP_URL/SITE_URL)
  // so Cashfree return_url redirects preserve the user's active session origin.
  let candidate = (rawOrigin || fallback).trim().replace(/\/+$/, '');
  if (environment === 'PRODUCTION' && explicitAppUrl) {
    let keepActiveApprovedOrigin = false;
    try {
      const explicitParsed = new URL(explicitAppUrl);
      const rawParsed = rawOrigin ? new URL(rawOrigin) : null;
      if (rawParsed && rawParsed.protocol === 'https:') {
        const rawHost = rawParsed.hostname.toLowerCase();
        const explicitHost = explicitParsed.hostname.toLowerCase();
        if (
          rawHost === explicitHost ||
          APPROVED_PRODUCTION_HOSTS.has(rawHost) ||
          (explicitHost.endsWith('.run.app') &&
            explicitHost.startsWith('ais-dev-') &&
            rawHost === explicitHost.replace(/^ais-dev-/, 'ais-pre-')) ||
          (explicitHost.endsWith('.run.app') &&
            explicitHost.startsWith('ais-pre-') &&
            rawHost === explicitHost.replace(/^ais-pre-/, 'ais-dev-'))
        ) {
          keepActiveApprovedOrigin = true;
        }
      }
    } catch {
      keepActiveApprovedOrigin = false;
    }
    candidate = keepActiveApprovedOrigin ? rawOrigin.trim().replace(/\/+$/, '') : explicitAppUrl;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    if (environment === 'PRODUCTION') {
      const err = new Error(
        'Invalid production APP_URL configured for Cashfree return_url/notify_url. Configure a valid HTTPS production domain in APP_URL.',
      ) as Error & { statusCode?: number; code?: string };
      err.statusCode = 500;
      err.code = 'CASHFREE_INVALID_PRODUCTION_ORIGIN';
      throw err;
    }
    return fallback;
  }

  const isLocal = isLocalOrPrivateHost(parsed.hostname);

  if (environment === 'PRODUCTION') {
    if (isLocal) {
      const err = new Error(
        'Localhost origins are not permitted for Cashfree Production return_url/notify_url. Set APP_URL to your canonical HTTPS production domain.',
      ) as Error & { statusCode?: number; code?: string };
      err.statusCode = 500;
      err.code = 'CASHFREE_INVALID_PRODUCTION_ORIGIN';
      throw err;
    }
    if (parsed.protocol !== 'https:') {
      const err = new Error(
        'Cashfree Production requires an HTTPS origin for return_url and notify_url. Update APP_URL to use https://.',
      ) as Error & { statusCode?: number; code?: string };
      err.statusCode = 500;
      err.code = 'CASHFREE_INVALID_PRODUCTION_ORIGIN';
      throw err;
    }
  }

  return parsed.origin;
}

export function sanitizeCashfreeCustomerName(raw: string): string {
  const cleaned = raw
    .replace(/[^A-Za-z0-9\s.'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || 'VahanJankari User';
}

export function sanitizeCashfreeCustomerEmail(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
    return cleaned.slice(0, 100);
  }
  return 'customer@vahanjankari.in';
}

export function sanitizeCashfreePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 10) {
    return digits.slice(-10);
  }
  return '9999999999';
}

export function sanitizeCashfreeCustomerId(uid: string): string {
  const clean = uid.replace(/[^A-Za-z0-9_\-]/g, '').slice(0, 45);
  return clean || 'vj_customer';
}

export async function cashfreeHttpRequest<T>(
  method: 'GET' | 'POST',
  pathSuffix: string,
  creds: ResolvedCashfreeCredentials,
  options?: {
    body?: unknown;
    requestId?: string;
    idempotencyKey?: string;
  },
): Promise<T> {
  if (!creds.clientId || !creds.clientSecret) {
    const err = new Error(
      'Cashfree credentials are not configured on the server. Add CASHFREE_CLIENT_ID and CASHFREE_CLIENT_SECRET in Settings -> Secrets (or Vercel Environment Variables).',
    ) as Error & { statusCode?: number; code?: string };
    err.statusCode = 500;
    err.code = 'CASHFREE_NOT_CONFIGURED';
    throw err;
  }

  if (creds.productionKeyMismatch) {
    const err = new Error(
      creds.environment === 'PRODUCTION'
        ? 'Sandbox Cashfree credentials cannot be used when CASHFREE_ENVIRONMENT=PRODUCTION. Configure live Production CASHFREE_CLIENT_ID and CASHFREE_CLIENT_SECRET.'
        : 'Production Cashfree credentials cannot be used when CASHFREE_ENVIRONMENT=SANDBOX. Configure Sandbox credentials or switch CASHFREE_ENVIRONMENT=PRODUCTION.',
    ) as Error & { statusCode?: number; code?: string };
    err.statusCode = 500;
    err.code =
      creds.environment === 'PRODUCTION'
        ? 'CASHFREE_SANDBOX_KEY_IN_PRODUCTION'
        : 'CASHFREE_PROD_KEY_IN_SANDBOX';
    throw err;
  }

  const endpoint = `${creds.baseUrl}${pathSuffix}`;
  const headers = buildHeaders(method, creds, options);

  let res: Response;
  try {
    res = await fetch(endpoint, {
      method,
      headers,
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch (networkErr) {
    const wrapped = new Error(
      `Unable to reach Cashfree ${creds.environment} API (${creds.baseUrl}): ${
        networkErr instanceof Error ? networkErr.message : 'Network error'
      }`,
    ) as Error & { statusCode?: number; code?: string };
    wrapped.statusCode = 500;
    wrapped.code = 'CASHFREE_NETWORK_ERROR';
    throw wrapped;
  }

  const rawText = await res.text().catch(() => '');
  let parsed: Record<string, unknown> | unknown[] | null = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown> | unknown[];
    } catch {
      parsed = null;
    }
  }

  if (!res.ok) {
    const objPayload =
      parsed && !Array.isArray(parsed) && typeof parsed === 'object'
        ? (parsed as Record<string, unknown>)
        : null;

    const safeDiag = buildSafeDiagnosticsForRequest(creds, endpoint, [creds.sourceSummary]);
    const detail: CashfreeUpstreamErrorDetail = {
      httpStatus: res.status,
      message:
        typeof objPayload?.message === 'string' && objPayload.message.trim()
          ? objPayload.message.trim()
          : rawText.trim().slice(0, 200) || `HTTP ${res.status}`,
      code:
        typeof objPayload?.code === 'string' && objPayload.code.trim()
          ? objPayload.code.trim()
          : '',
      type:
        typeof objPayload?.type === 'string' && objPayload.type.trim()
          ? objPayload.type.trim()
          : '',
      environment: creds.environment,
      apiVersion: creds.apiVersion,
      ...safeDiag,
    };

    if (res.status === 401 || res.status === 403) {
      // Safe single-line diagnostic warning: NEVER prints credentials, previews, or lengths
      console.warn(
        `[Cashfree Auth Rejected] ${method} ${endpoint} -> HTTP ${res.status} (${detail.code || detail.type || 'auth_error'}: ${detail.message}) | source=${detail.source} | xApiVersion=${detail.xApiVersion} | aliasConflict=${Boolean(detail.aliasConflict)}`,
      );
    }

    throw new CashfreeApiError(detail);
  }

  return (parsed ?? {}) as T;
}

/**
 * Strictly read-only connectivity & credential probe using the exact unified headers.
 * Uses GET /orders/VJ_READINESS_PROBE_000 (creates ZERO orders, initiates ZERO payments).
 * HTTP 404 proves API reachability AND valid x-client-id / x-client-secret authentication.
 * Deterministic: tests the active selected configuration only (never silently switches pairs).
 */
export async function probeCashfreeEndpoint(
  environmentOverride?: CashfreeEnvMode,
): Promise<{
  reachable: boolean;
  authenticated: boolean;
  status: number | null;
  rawMsg: string;
  code?: string;
  diagnostics: CashfreeSafeDiagnostics;
}> {
  const creds = resolveCashfreeCredentials(environmentOverride);
  const endpoint = `${creds.baseUrl}/orders/VJ_READINESS_PROBE_000`;
  const diagnostics = buildSafeDiagnosticsForRequest(creds, endpoint, [creds.sourceSummary]);

  if (!creds.clientId || !creds.clientSecret) {
    return {
      reachable: false,
      authenticated: false,
      status: null,
      rawMsg: 'Cashfree credentials not configured.',
      diagnostics,
    };
  }

  if (creds.productionKeyMismatch) {
    return {
      reachable: false,
      authenticated: false,
      status: null,
      rawMsg:
        creds.environment === 'PRODUCTION'
          ? 'Blocked: Sandbox credentials detected while CASHFREE_ENVIRONMENT=PRODUCTION.'
          : 'Blocked: Production credentials detected while CASHFREE_ENVIRONMENT=SANDBOX.',
      code:
        creds.environment === 'PRODUCTION'
          ? 'CASHFREE_SANDBOX_KEY_IN_PRODUCTION'
          : 'CASHFREE_PROD_KEY_IN_SANDBOX',
      diagnostics,
    };
  }

  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: buildHeaders('GET', creds),
    });
    const text = await res.text().catch(() => '');
    let data: Record<string, unknown> | null = null;
    try {
      data = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      data = null;
    }
    const rawMsg =
      typeof data?.message === 'string' && data.message.trim()
        ? data.message.trim()
        : text.trim().slice(0, 160) || `HTTP ${res.status}`;
    const code = typeof data?.code === 'string' ? data.code.trim() : undefined;

    if (res.status === 200 || res.status === 404) {
      return {
        reachable: true,
        authenticated: true,
        status: res.status,
        rawMsg,
        code,
        diagnostics,
      };
    }

    if (res.status === 401 || res.status === 403) {
      console.warn(
        `[Cashfree Probe Rejected] GET ${endpoint} -> HTTP ${res.status} (${code || 'auth_error'}: ${rawMsg}) | source=${diagnostics.source} | xApiVersion=${diagnostics.xApiVersion} | aliasConflict=${Boolean(diagnostics.aliasConflict)}`,
      );
    }

    return {
      reachable: true,
      authenticated: false,
      status: res.status,
      rawMsg,
      code,
      diagnostics,
    };
  } catch (err: unknown) {
    return {
      reachable: false,
      authenticated: false,
      status: null,
      rawMsg: err instanceof Error ? err.message : 'Network error',
      diagnostics,
    };
  }
}

const DEFAULT_WEBHOOK_MAX_AGE_MS = 5 * 60 * 1000;
const DEFAULT_WEBHOOK_MAX_FUTURE_SKEW_MS = 2 * 60 * 1000;

export function parseCashfreeWebhookTimestampMs(rawTimestamp: string): number {
  const cleanTs = (rawTimestamp || '').trim();
  if (!/^\d{10,13}$/.test(cleanTs)) {
    throw new Error('Invalid Cashfree webhook timestamp format.');
  }
  const numeric = Number(cleanTs);
  if (!Number.isSafeInteger(numeric) || numeric <= 0) {
    throw new Error('Invalid Cashfree webhook timestamp value.');
  }
  // Support both Unix epoch seconds (10 digits) and Unix epoch milliseconds (13 digits)
  return cleanTs.length <= 10 ? numeric * 1000 : numeric;
}

export function verifyCashfreeWebhookHmac(
  signature: string,
  rawBody: string,
  timestamp: string,
  clientSecret: string | string[],
  options?: {
    maxAgeMs?: number;
    maxFutureSkewMs?: number;
    nowMs?: number;
  },
): {
  type: string;
  rawBody: string;
  object: Record<string, unknown>;
} {
  const cleanSig = (signature || '').trim();
  const cleanTs = (timestamp || '').trim();
  const secretList = (Array.isArray(clientSecret) ? clientSecret : [clientSecret])
    .map((s) => (s || '').trim())
    .filter(Boolean);

  if (!cleanSig || !cleanTs || secretList.length === 0) {
    throw new Error('Missing Cashfree webhook signature, timestamp, or server secret.');
  }

  // Timestamp freshness & replay protection
  const tsMs = parseCashfreeWebhookTimestampMs(cleanTs);
  const nowMs = options?.nowMs ?? Date.now();
  const maxAgeMs = options?.maxAgeMs ?? DEFAULT_WEBHOOK_MAX_AGE_MS;
  const maxFutureSkewMs = options?.maxFutureSkewMs ?? DEFAULT_WEBHOOK_MAX_FUTURE_SKEW_MS;
  if (nowMs - tsMs > maxAgeMs || tsMs - nowMs > maxFutureSkewMs) {
    throw new Error('Cashfree webhook timestamp is outside the allowed freshness window.');
  }

  const sigBuf = Buffer.from(cleanSig, 'utf8');
  let verified = false;
  for (const secret of secretList) {
    const expected = crypto
      .createHmac('sha256', secret)
      .update(`${cleanTs}${rawBody}`)
      .digest('base64');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf)) {
      verified = true;
      break;
    }
  }

  if (!verified) {
    throw new Error('Cashfree webhook HMAC-SHA256 signature verification failed.');
  }

  let parsed: Record<string, unknown> = {};
  try {
    const rawObj = JSON.parse(rawBody);
    if (rawObj && typeof rawObj === 'object' && !Array.isArray(rawObj)) {
      parsed = rawObj as Record<string, unknown>;
    }
  } catch {
    throw new Error('Invalid JSON in Cashfree webhook payload.');
  }

  return {
    type: String(parsed.type || ''),
    rawBody,
    object: parsed,
  };
}

export interface CashfreeProductionOrderDiagnosticResult {
  result:
    | 'AUTHENTICATION_SUCCESS'
    | 'AUTHENTICATION_FAILED'
    | 'REQUEST_VALIDATION_FAILED'
    | 'FORBIDDEN'
    | 'NETWORK_ERROR';
  authenticated: boolean;
  httpStatus: number | null;
  orderId: string | null;
  orderStatus: string | null;
  cashfreeType: string | null;
  cashfreeCode: string | null;
  cashfreeMessage: string | null;
  correlationId: string | null;
  environment: 'PRODUCTION';
  apiVersion: string;
  endpoint: string;
  checkedAtIso: string;
  note: string;
}

export interface CentralizedCashfreeClient {
  createOrder(request: CreateOrderRequest, idempotencyKey?: string): Promise<OrderEntity>;
  fetchOrder(cashfreeOrderId: string): Promise<OrderEntity>;
  fetchOrderPayments(cashfreeOrderId: string): Promise<PaymentEntity[]>;
  verifyWebhookSignature(signature: string, rawBody: string, timestamp: string): {
    type: string;
    rawBody: string;
    object: Record<string, unknown>;
  };
  runProductionCreateOrderDiagnostic(): Promise<CashfreeProductionOrderDiagnosticResult>;
}

export function createCashfreeRestGateway(
  environmentOverride?: CashfreeEnvMode,
): CentralizedCashfreeClient {
  return {
    async createOrder(request: CreateOrderRequest, idempotencyKey?: string): Promise<OrderEntity> {
      const creds = resolveCashfreeCredentials(environmentOverride);
      // Strictly conform to Cashfree PG REST API schema:
      // order_amount, order_currency="INR", customer_details { customer_id, customer_phone (10-digit string), ... }
      const amount = Math.round((Number(request.order_amount) + Number.EPSILON) * 100) / 100;
      const cd = request.customer_details;
      const sanitizedRequest: CreateOrderRequest = {
        ...request,
        order_amount: amount,
        order_currency: 'INR',
        customer_details: {
          customer_id: sanitizeCashfreeCustomerId(cd?.customer_id || ''),
          customer_phone: sanitizeCashfreePhone(cd?.customer_phone || ''),
          customer_email: sanitizeCashfreeCustomerEmail(cd?.customer_email || ''),
          customer_name: sanitizeCashfreeCustomerName(cd?.customer_name || ''),
        },
      };

      return cashfreeHttpRequest<OrderEntity>('POST', '/orders', creds, {
        body: sanitizedRequest,
        requestId: crypto.randomUUID(),
        idempotencyKey,
      });
    },
    async fetchOrder(cashfreeOrderId: string): Promise<OrderEntity> {
      const creds = resolveCashfreeCredentials(environmentOverride);
      return cashfreeHttpRequest<OrderEntity>(
        'GET',
        `/orders/${encodeURIComponent(cashfreeOrderId)}`,
        creds,
        { requestId: crypto.randomUUID() },
      );
    },
    async fetchOrderPayments(cashfreeOrderId: string): Promise<PaymentEntity[]> {
      const creds = resolveCashfreeCredentials(environmentOverride);
      const data = await cashfreeHttpRequest<PaymentEntity[]>(
        'GET',
        `/orders/${encodeURIComponent(cashfreeOrderId)}/payments`,
        creds,
        { requestId: crypto.randomUUID() },
      );
      return Array.isArray(data) ? data : [];
    },
    verifyWebhookSignature(signature: string, rawBody: string, timestamp: string) {
      const creds = resolveCashfreeCredentials(environmentOverride);
      if (creds.productionKeyMismatch) {
        throw new Error(
          creds.environment === 'PRODUCTION'
            ? 'Cashfree Production webhook verification blocked: Sandbox credentials configured.'
            : 'Cashfree Sandbox webhook verification blocked: Production credentials configured.',
        );
      }
      const optionalWebhookSecret = cleanEnv(process.env.CASHFREE_WEBHOOK_SECRET);
      const secrets = optionalWebhookSecret
        ? [creds.clientSecret, optionalWebhookSecret]
        : creds.clientSecret;
      return verifyCashfreeWebhookHmac(signature, rawBody, timestamp, secrets);
    },
    async runProductionCreateOrderDiagnostic(): Promise<CashfreeProductionOrderDiagnosticResult> {
      const creds = resolveCashfreeCredentials();
      const checkedAtIso = new Date().toISOString();

      if (creds.environment !== 'PRODUCTION') {
        const err = new Error(
          `Blocked: CASHFREE_ENVIRONMENT must be exactly PRODUCTION (current: ${creds.environment}).`,
        ) as Error & { statusCode?: number; code?: string };
        err.statusCode = 400;
        err.code = 'CASHFREE_NOT_PRODUCTION';
        throw err;
      }

      if (creds.baseUrl !== CASHFREE_PRODUCTION_BASE_URL) {
        const err = new Error(
          'Blocked: Cashfree base URL must be exactly https://api.cashfree.com/pg.',
        ) as Error & { statusCode?: number; code?: string };
        err.statusCode = 500;
        err.code = 'CASHFREE_INVALID_BASE_URL';
        throw err;
      }

      if (!creds.clientId || !creds.clientSecret) {
        const err = new Error(
          'Cashfree Production credentials are not configured on the server.',
        ) as Error & { statusCode?: number; code?: string };
        err.statusCode = 500;
        err.code = 'CASHFREE_NOT_CONFIGURED';
        throw err;
      }

      if (creds.productionKeyMismatch) {
        const err = new Error(
          'Blocked: Sandbox credentials cannot be used for Production diagnostic.',
        ) as Error & { statusCode?: number; code?: string };
        err.statusCode = 500;
        err.code = 'CASHFREE_SANDBOX_KEY_IN_PRODUCTION';
        throw err;
      }

      const apiVersion = creds.apiVersion === '2025-01-01' ? '2025-01-01' : '2025-01-01';
      const endpoint = `${CASHFREE_PRODUCTION_BASE_URL}/orders`;
      const diagnosticOrderId = `VJ_PROD_DIAG_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

      // Exact minimal Create Order payload — no return_url, no notify_url, no checkout/session usage
      const payload = {
        order_id: diagnosticOrderId,
        order_amount: 1.0,
        order_currency: 'INR',
        customer_details: {
          customer_id: 'vj_production_diagnostic',
          customer_phone: '9999999999',
        },
      };

      const headers = buildHeaders('POST', { ...creds, apiVersion });

      let res: Response;
      try {
        res = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        });
      } catch (networkErr) {
        return {
          result: 'NETWORK_ERROR',
          authenticated: false,
          httpStatus: null,
          orderId: null,
          orderStatus: null,
          cashfreeType: null,
          cashfreeCode: 'NETWORK_ERROR',
          cashfreeMessage:
            networkErr instanceof Error ? networkErr.message : 'Network error reaching Cashfree API.',
          correlationId: null,
          environment: 'PRODUCTION',
          apiVersion,
          endpoint,
          checkedAtIso,
          note: 'Network failure while contacting Cashfree Production API (not classified as an authentication rejection).',
        };
      }

      const correlationId =
        res.headers.get('x-request-id') ||
        res.headers.get('x-cf-request-id') ||
        res.headers.get('cf-ray') ||
        res.headers.get('x-amzn-requestid') ||
        null;

      const rawText = await res.text().catch(() => '');
      let parsed: Record<string, unknown> | null = null;
      if (rawText) {
        try {
          const obj = JSON.parse(rawText);
          if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
            parsed = obj as Record<string, unknown>;
          }
        } catch {
          parsed = null;
        }
      }

      const cashfreeType =
        typeof parsed?.type === 'string' && parsed.type.trim() ? parsed.type.trim() : null;
      const cashfreeCode =
        typeof parsed?.code === 'string' && parsed.code.trim() ? parsed.code.trim() : null;
      const cashfreeMessage =
        typeof parsed?.message === 'string' && parsed.message.trim()
          ? parsed.message.trim().slice(0, 240)
          : !res.ok
            ? rawText.trim().slice(0, 200) || `HTTP ${res.status}`
            : null;
      const returnedOrderId =
        typeof parsed?.order_id === 'string' && parsed.order_id.trim()
          ? parsed.order_id.trim()
          : null;
      const returnedOrderStatus =
        typeof parsed?.order_status === 'string' && parsed.order_status.trim()
          ? parsed.order_status.trim()
          : null;

      // Never return or log payment_session_id, credentials, headers, or customer PII
      if (res.status === 200 || res.status === 201) {
        return {
          result: 'AUTHENTICATION_SUCCESS',
          authenticated: true,
          httpStatus: res.status,
          orderId: returnedOrderId || diagnosticOrderId,
          orderStatus: returnedOrderStatus,
          cashfreeType: null,
          cashfreeCode: null,
          cashfreeMessage: null,
          correlationId,
          environment: 'PRODUCTION',
          apiVersion,
          endpoint,
          checkedAtIso,
          note: 'Production API authentication and order creation succeeded. No checkout was opened and no payment was initiated or charged.',
        };
      }

      if (res.status === 401) {
        return {
          result: 'AUTHENTICATION_FAILED',
          authenticated: false,
          httpStatus: 401,
          orderId: null,
          orderStatus: null,
          cashfreeType,
          cashfreeCode,
          cashfreeMessage,
          correlationId,
          environment: 'PRODUCTION',
          apiVersion,
          endpoint,
          checkedAtIso,
          note: 'Cashfree rejected Production API authentication (HTTP 401).',
        };
      }

      if (res.status === 403) {
        return {
          result: 'FORBIDDEN',
          authenticated: false,
          httpStatus: 403,
          orderId: null,
          orderStatus: null,
          cashfreeType,
          cashfreeCode,
          cashfreeMessage,
          correlationId,
          environment: 'PRODUCTION',
          apiVersion,
          endpoint,
          checkedAtIso,
          note: 'Cashfree returned HTTP 403 permission/access denied.',
        };
      }

      if (res.status === 400 || res.status === 422) {
        return {
          result: 'REQUEST_VALIDATION_FAILED',
          authenticated: true,
          httpStatus: res.status,
          orderId: null,
          orderStatus: null,
          cashfreeType,
          cashfreeCode,
          cashfreeMessage,
          correlationId,
          environment: 'PRODUCTION',
          apiVersion,
          endpoint,
          checkedAtIso,
          note: 'Authentication passed to request validation, which returned a 4xx validation error.',
        };
      }

      return {
        result: 'NETWORK_ERROR',
        authenticated: false,
        httpStatus: res.status,
        orderId: null,
        orderStatus: null,
        cashfreeType,
        cashfreeCode,
        cashfreeMessage,
        correlationId,
        environment: 'PRODUCTION',
        apiVersion,
        endpoint,
        checkedAtIso,
        note: `Cashfree returned upstream HTTP ${res.status} (not classified as an authentication rejection).`,
      };
    },
  };
}

/**
 * Single shared Cashfree client instance used across all VahanJankari backend routes.
 * Reads validated environment variables dynamically on every call (never caches stale credentials).
 */
export const cashfreeClient: CentralizedCashfreeClient = createCashfreeRestGateway();

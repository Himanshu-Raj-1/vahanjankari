/**
 * Clean, consolidated Cashfree Payment Gateway REST v2023-08-01 client.
 * - Single source of truth for Cashfree headers, endpoints, payload formatting,
 *   connectivity probing, webhook HMAC-SHA256 verification, and safe 401 diagnostics.
 * - Shared identically by Express Preview (`server.ts`) and Vercel Serverless (`api/*`).
 * - Uses native fetch() + Node crypto (no third-party SDK quirks).
 * - NEVER logs or returns full clientSecret values.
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
      ? ` [source: ${detail.source} | idPreview: ${detail.idPreview} | secretPreview: ${detail.secretPreview} | endpoint: ${detail.endpoint} | xApiVersion: ${detail.xApiVersion}${triedNote}]`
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
}

export function resolveCashfreeCredentials(
  environmentOverride?: CashfreeEnvMode,
): ResolvedCashfreeCredentials {
  const cfg = getCashfreeEnvConfig();
  const environment = environmentOverride || cfg.environment;
  const baseUrl =
    environment === 'PRODUCTION' ? CASHFREE_PRODUCTION_BASE_URL : CASHFREE_SANDBOX_BASE_URL;

  return {
    clientId: cfg.clientId,
    clientSecret: cfg.clientSecret,
    environment,
    baseUrl,
    apiVersion: CASHFREE_API_VERSION,
    clientIdSource: cfg.clientIdSource,
    clientSecretSource: cfg.clientSecretSource,
    sourceSummary: cfg.sourceSummary,
    idPreview: cfg.idPreview,
    secretPreview: cfg.secretPreview,
    secretPrefix: cfg.secretPrefix,
    keyFormatWarnings: cfg.keyFormatWarnings,
    aliasConflict: cfg.aliasConflict,
    aliasConflictDetails: cfg.aliasConflictDetails,
  };
}

export function buildSafeDiagnosticsForRequest(
  creds: ResolvedCashfreeCredentials,
  endpoint: string,
  triedSources?: string[],
): CashfreeSafeDiagnostics {
  return {
    source: creds.sourceSummary,
    idPreview: creds.idPreview,
    secretPreview: creds.secretPreview,
    endpoint,
    xApiVersion: creds.apiVersion,
    keyFormatWarnings: creds.keyFormatWarnings,
    aliasConflict: creds.aliasConflict,
    ...(triedSources && triedSources.length > 0 ? { triedSources } : {}),
  };
}

export function inspectCashfreeEnvSafe(): {
  vars: Record<
    | 'CASHFREE_CLIENT_ID'
    | 'CASHFREE_APP_ID'
    | 'CASHFREE_CLIENT_SECRET'
    | 'CASHFREE_SECRET_KEY'
    | 'CASHFREE_ENVIRONMENT',
    { defined: boolean; trimmedLength: number }
  >;
  resolvedEnvironment: CashfreeEnvMode;
  resolvedBaseUrl: string;
  apiVersion: string;
  activeClientIdSource: string;
  activeClientSecretSource: string;
  source: string;
  idPreview: string;
  secretPreview: string;
  aliasConflict: boolean;
  aliasConflictDetails: string[];
  keyFormatWarnings: string[];
} {
  const inspect = (raw: string | undefined) => {
    const trimmed = cleanEnv(raw);
    return { defined: trimmed.length > 0, trimmedLength: trimmed.length };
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
    resolvedEnvironment: creds.environment,
    resolvedBaseUrl: creds.baseUrl,
    apiVersion: creds.apiVersion,
    activeClientIdSource: creds.clientIdSource,
    activeClientSecretSource: creds.clientSecretSource,
    source: creds.sourceSummary,
    idPreview: creds.idPreview,
    secretPreview: creds.secretPreview,
    aliasConflict: creds.aliasConflict,
    aliasConflictDetails: creds.aliasConflictDetails,
    keyFormatWarnings: creds.keyFormatWarnings,
  };
}

function buildHeaders(
  creds: ResolvedCashfreeCredentials,
  options?: { requestId?: string; idempotencyKey?: string },
): Record<string, string> {
  const headers: Record<string, string> = {
    'x-client-id': creds.clientId,
    'x-client-secret': creds.clientSecret,
    'x-api-version': creds.apiVersion,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (options?.requestId) {
    headers['x-request-id'] = options.requestId.trim();
  }
  if (options?.idempotencyKey) {
    headers['x-idempotency-key'] = options.idempotencyKey.trim();
  }
  return headers;
}

export function normalizeCashfreeReturnOrigin(
  rawOrigin: string,
  environment: CashfreeEnvMode,
): string {
  const fallback = getAppUrl().replace(/\/+$/, '');
  const candidate = (rawOrigin || fallback).trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(candidate);
    const isLocal =
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '0.0.0.0';
    if (environment === 'PRODUCTION' && !isLocal && parsed.protocol === 'http:') {
      parsed.protocol = 'https:';
    }
    return parsed.origin;
  } catch {
    return fallback;
  }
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

  const endpoint = `${creds.baseUrl}${pathSuffix}`;
  const headers = buildHeaders(creds, options);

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
      // Safe single-line diagnostic warning: NEVER prints full clientSecret
      console.warn(
        `[Cashfree Auth Rejected] ${method} ${endpoint} -> HTTP ${res.status} (${detail.code || detail.type || 'auth_error'}: ${detail.message}) | source=${detail.source} | idPreview=${detail.idPreview} | secretPreview=${detail.secretPreview} | xApiVersion=${detail.xApiVersion} | aliasConflict=${Boolean(detail.aliasConflict)}`,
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

  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: buildHeaders(creds),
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
        `[Cashfree Probe Rejected] GET ${endpoint} -> HTTP ${res.status} (${code || 'auth_error'}: ${rawMsg}) | source=${diagnostics.source} | idPreview=${diagnostics.idPreview} | secretPreview=${diagnostics.secretPreview} | xApiVersion=${diagnostics.xApiVersion} | aliasConflict=${Boolean(diagnostics.aliasConflict)}`,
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

export function verifyCashfreeWebhookHmac(
  signature: string,
  rawBody: string,
  timestamp: string,
  clientSecret: string | string[],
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

export function createCashfreeRestGateway(environmentOverride?: CashfreeEnvMode) {
  const creds = resolveCashfreeCredentials(environmentOverride);

  return {
    creds,
    async createOrder(request: CreateOrderRequest, idempotencyKey?: string): Promise<OrderEntity> {
      // Strictly conform to Cashfree v2023-08-01 schema:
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
      return cashfreeHttpRequest<OrderEntity>(
        'GET',
        `/orders/${encodeURIComponent(cashfreeOrderId)}`,
        creds,
        { requestId: crypto.randomUUID() },
      );
    },
    async fetchOrderPayments(cashfreeOrderId: string): Promise<PaymentEntity[]> {
      const data = await cashfreeHttpRequest<PaymentEntity[]>(
        'GET',
        `/orders/${encodeURIComponent(cashfreeOrderId)}/payments`,
        creds,
        { requestId: crypto.randomUUID() },
      );
      return Array.isArray(data) ? data : [];
    },
    verifyWebhookSignature(signature: string, rawBody: string, timestamp: string) {
      return verifyCashfreeWebhookHmac(signature, rawBody, timestamp, creds.clientSecret);
    },
  };
}

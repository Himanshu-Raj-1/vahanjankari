import crypto from 'crypto';
import { getEnvConfig, type CashfreeCredentialHygiene } from '../config/env.js';
import { ServiceUnavailableError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export interface CashfreeCreateOrderPayload {
  order_id: string;
  order_amount: number;
  order_currency: 'INR';
  customer_details: {
    customer_id: string;
    customer_email: string;
    customer_phone: string;
    customer_name?: string;
  };
  order_meta: {
    return_url: string;
    notify_url?: string;
  };
  order_note?: string;
  order_tags?: Record<string, string>;
}

export interface CashfreeGatewayOrder {
  cf_order_id?: string | number;
  order_id: string;
  order_status?: string;
  order_amount?: number;
  order_currency?: string;
  payment_session_id?: string;
  order_expiry_time?: string;
}

export interface CashfreeGatewayPayment {
  cf_payment_id?: string | number;
  order_id?: string;
  payment_status?: string;
  payment_amount?: number;
  payment_currency?: string;
  payment_message?: string;
  bank_reference?: string;
  payment_group?: string;
  payment_time?: string;
  payment_method?: Record<string, unknown>;
}

export class CashfreeGatewayError extends Error {
  readonly httpStatus: number;
  readonly cfType: string;
  readonly cfCode: string;
  readonly cfMessage: string;
  readonly correlationId: string;
  readonly cashfreeRequestId: string | null;
  readonly cashfreeAmzCfId: string | null;
  readonly cashfreeDate: string | null;
  readonly responseBody: Record<string, unknown>;
  readonly endpoint: string;
  readonly apiVersion: string;

  constructor(params: {
    httpStatus: number;
    cfType: string;
    cfCode: string;
    cfMessage: string;
    correlationId: string;
    cashfreeRequestId?: string | null;
    cashfreeAmzCfId?: string | null;
    cashfreeDate?: string | null;
    responseBody?: Record<string, unknown>;
    endpoint?: string;
    apiVersion?: string;
  }) {
    super(params.cfMessage || `Cashfree API error (HTTP ${params.httpStatus})`);
    this.name = 'CashfreeGatewayError';
    this.httpStatus = params.httpStatus;
    this.cfType = params.cfType;
    this.cfCode = params.cfCode;
    this.cfMessage = params.cfMessage;
    this.correlationId = params.correlationId;
    this.cashfreeRequestId = params.cashfreeRequestId ?? null;
    this.cashfreeAmzCfId = params.cashfreeAmzCfId ?? null;
    this.cashfreeDate = params.cashfreeDate ?? null;
    this.responseBody = params.responseBody ?? {};
    this.endpoint = params.endpoint ?? '';
    this.apiVersion = params.apiVersion ?? '';
  }
}

let customCashfreeFetch: typeof fetch | null = null;

export function setCashfreeFetchForTesting(fetchImpl: typeof fetch | null): void {
  customCashfreeFetch = fetchImpl;
}

export function getCashfreePublicConfig() {
  const cfg = getEnvConfig();
  return {
    configured: cfg.cashfree.configured,
    databaseConfigured: cfg.database.configured,
    ready: cfg.cashfree.configured && cfg.database.configured,
    environment: 'PRODUCTION' as const,
    jsMode: 'production' as const,
    apiVersion: cfg.cashfree.apiVersion,
    webhookPath: '/api/webhooks/cashfree',
    missingVariables: [
      ...cfg.cashfree.missingVariables,
      ...(cfg.database.configured ? [] : ['DATABASE_URL']),
    ],
  };
}

interface RawCashfreeResponse<T> {
  status: number;
  ok: boolean;
  data: T;
  rawBody: Record<string, unknown>;
  correlationId: string;
  cashfreeRequestId: string | null;
  cashfreeAmzCfId: string | null;
  cashfreeDate: string | null;
  rateLimitType: string | null;
  rateLimitRemaining: string | null;
  endpoint: string;
  apiVersion: string;
}

async function sendCashfreeRequest<T>(
  method: 'GET' | 'POST',
  apiPath: string,
  body?: unknown,
): Promise<RawCashfreeResponse<T>> {
  const cfg = getEnvConfig().cashfree;
  if (!cfg.configured) {
    throw new ServiceUnavailableError(
      'Cashfree Production credentials are not configured on the server.',
      'CASHFREE_NOT_CONFIGURED',
    );
  }

  const correlationId = `vj-${crypto.randomUUID()}`;
  const url = `${cfg.apiBaseUrl}${apiPath}`;
  const activeFetch = customCashfreeFetch || fetch;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    // Send strictly the official Cashfree PG Production headers (do NOT override x-request-id
    // so Cashfree always generates and returns its own native server-side x-request-id UUID).
    const res = await activeFetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'x-api-version': cfg.apiVersion,
        'x-client-id': cfg.clientId,
        'x-client-secret': cfg.clientSecret,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: controller.signal,
    });

    const cashfreeRequestId =
      res.headers?.get('x-request-id') ||
      res.headers?.get('cf-request-id') ||
      null;
    const cashfreeAmzCfId = res.headers?.get('x-amz-cf-id') || null;
    const cashfreeDate = res.headers?.get('date') || null;
    const rateLimitType = res.headers?.get('x-ratelimit-type') || null;
    const rateLimitRemaining = res.headers?.get('x-ratelimit-remaining') || null;

    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      const json: unknown = text ? JSON.parse(text) : {};
      parsed =
        json && typeof json === 'object' && !Array.isArray(json)
          ? (json as Record<string, unknown>)
          : { data: json };
    } catch {
      parsed = { message: text.slice(0, 300) };
    }

    return {
      status: res.status,
      ok: res.ok,
      data: (Array.isArray(parsed.data) && text.trim().startsWith('[') ? parsed.data : parsed) as T,
      rawBody: parsed,
      correlationId,
      cashfreeRequestId,
      cashfreeAmzCfId,
      cashfreeDate,
      rateLimitType,
      rateLimitRemaining,
      endpoint: url,
      apiVersion: cfg.apiVersion,
    };
  } catch (err) {
    if (err instanceof ServiceUnavailableError) {
      throw err;
    }
    logger.error('Cashfree Production network failure', {
      apiPath,
      correlationId,
      message: err instanceof Error ? err.message : String(err),
    });
    throw new ServiceUnavailableError(
      'Unable to connect to Cashfree Production gateway. Please retry shortly.',
      'CASHFREE_NETWORK_ERROR',
    );
  } finally {
    clearTimeout(timer);
  }
}

async function requestCashfree<T>(
  method: 'GET' | 'POST',
  apiPath: string,
  body?: unknown,
): Promise<{ status: number; data: T; correlationId: string; cashfreeRequestId: string | null }> {
  const response = await sendCashfreeRequest<T>(method, apiPath, body);

  if (!response.ok) {
    const errObj = response.rawBody;
    const cfType = String(errObj.type || 'gateway_error');
    const cfCode = String(errObj.code || `http_${response.status}`);
    const cfMessage = String(errObj.message || `Cashfree returned HTTP ${response.status}`);

    logger.warn('Cashfree Production API returned non-2xx', {
      method,
      endpoint: response.endpoint,
      apiVersion: response.apiVersion,
      httpStatus: response.status,
      cfType,
      cfCode,
      cfMessage,
      correlationId: response.correlationId,
      cashfreeRequestId: response.cashfreeRequestId,
      cashfreeAmzCfId: response.cashfreeAmzCfId,
      cashfreeDate: response.cashfreeDate,
    });

    throw new CashfreeGatewayError({
      httpStatus: response.status,
      cfType,
      cfCode,
      cfMessage,
      correlationId: response.correlationId,
      cashfreeRequestId: response.cashfreeRequestId,
      cashfreeAmzCfId: response.cashfreeAmzCfId,
      cashfreeDate: response.cashfreeDate,
      responseBody: errObj,
      endpoint: response.endpoint,
      apiVersion: response.apiVersion,
    });
  }

  return {
    status: response.status,
    data: response.data,
    correlationId: response.correlationId,
    cashfreeRequestId: response.cashfreeRequestId,
  };
}

export async function createCashfreeOrderRemote(
  payload: CashfreeCreateOrderPayload,
): Promise<CashfreeGatewayOrder> {
  const { data } = await requestCashfree<CashfreeGatewayOrder>('POST', '/orders', payload);
  return data;
}

export async function fetchCashfreeOrderRemote(cashfreeOrderId: string): Promise<CashfreeGatewayOrder> {
  const { data } = await requestCashfree<CashfreeGatewayOrder>(
    'GET',
    `/orders/${encodeURIComponent(cashfreeOrderId)}`,
  );
  return data;
}

export async function fetchCashfreeOrderPaymentsRemote(
  cashfreeOrderId: string,
): Promise<CashfreeGatewayPayment[]> {
  const { data } = await requestCashfree<CashfreeGatewayPayment[] | { data?: CashfreeGatewayPayment[] }>(
    'GET',
    `/orders/${encodeURIComponent(cashfreeOrderId)}/payments`,
  );
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.data)) return data.data;
  return [];
}

/**
 * Verifies Cashfree webhook signature strictly using raw request body:
 *   signature = Base64(HMAC-SHA256(webhookTimestamp + rawBody, webhookSecret))
 * Also enforces replay-window check (default ±15 minutes) when timestamp is numeric epoch.
 */
export function verifyCashfreeWebhookSignature(params: {
  rawBody: string;
  signature: string;
  timestamp: string;
  secretOverride?: string;
}): { valid: boolean; reason: string } {
  const secret = (params.secretOverride ?? getEnvConfig().cashfree.webhookSecret).trim();
  if (!secret) {
    return { valid: false, reason: 'CASHFREE_WEBHOOK_SECRET is not configured' };
  }
  if (!params.rawBody || !params.signature || !params.timestamp) {
    return { valid: false, reason: 'Missing required webhook signature or timestamp headers' };
  }

  const numericTs = Number(params.timestamp);
  if (Number.isFinite(numericTs) && numericTs > 0) {
    const tsMs = numericTs > 1e12 ? numericTs : numericTs * 1000;
    const driftMs = Math.abs(Date.now() - tsMs);
    if (driftMs > 15 * 60 * 1000) {
      return { valid: false, reason: 'Webhook timestamp outside permitted 15-minute replay window' };
    }
  }

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${params.timestamp}${params.rawBody}`)
    .digest('base64');

  const expectedBuf = Buffer.from(expected, 'utf8');
  const receivedBuf = Buffer.from(params.signature.trim(), 'utf8');
  if (expectedBuf.length !== receivedBuf.length) {
    return { valid: false, reason: 'Webhook HMAC signature mismatch' };
  }

  const matched = crypto.timingSafeEqual(expectedBuf, receivedBuf);
  return {
    valid: matched,
    reason: matched ? 'Signature verified' : 'Webhook HMAC signature mismatch',
  };
}

export interface CashfreeWebhookVerificationSummary {
  totalReceived: number;
  verifiedCount: number;
  invalidSignatureCount: number;
  lastVerifiedAtIso: string | null;
  lastEventType: string | null;
}

export interface CashfreeAuthProbeResult {
  endpoint: string;
  apiHostname: string;
  method: 'GET';
  httpStatus: number | null;
  authenticated: boolean;
  classification:
    | 'AUTHENTICATION_SUCCESS'
    | 'AUTHENTICATION_FAILED'
    | 'FORBIDDEN'
    | 'BAD_REQUEST'
    | 'NETWORK_ERROR';
  cashfreeRequestId: string | null;
  cashfreeAmzCfId: string | null;
  cashfreeDate: string | null;
  correlationId: string | null;
  responseBody: Record<string, unknown>;
}

export interface CashfreeFullDiagnosticReport {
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
  hasPaymentSessionId: boolean;
  cashfreeType: string | null;
  cashfreeCode: string | null;
  cashfreeMessage: string | null;
  correlationId: string | null;
  cashfreeRequestId: string | null;
  cashfreeAmzCfId: string | null;
  cashfreeDate: string | null;
  responseBody: Record<string, unknown>;
  environment: 'PRODUCTION';
  apiHostname: string;
  apiVersion: string;
  endpoint: string;
  checkedAtIso: string;
  note: string;
  hygiene: CashfreeCredentialHygiene;
  authProbe: CashfreeAuthProbeResult;
  webhookVerification?: CashfreeWebhookVerificationSummary | null;
}

function buildAuthFailureDiagnosis(
  httpStatus: number,
  cfCode: string,
  cfMessage: string,
  hygiene: CashfreeCredentialHygiene,
  webhookSummary?: CashfreeWebhookVerificationSummary | null,
): string {
  if (httpStatus === 401) {
    if (hygiene.suspectedIssue === 'SANDBOX_CREDENTIALS_IN_PRODUCTION') {
      return 'Cashfree Production returned HTTP 401 because Sandbox credentials (TEST* / cfsk_ma_test_*) are configured against the Production endpoint https://api.cashfree.com/pg. Replace with Payment Gateway Production API keys.';
    }
    if (hygiene.suspectedIssue === 'CREDENTIALS_APPEAR_SWAPPED') {
      return 'Cashfree Production returned HTTP 401 because CASHFREE_CLIENT_ID and CASHFREE_CLIENT_SECRET appear to be swapped in server environment variables.';
    }
    if (webhookSummary && webhookSummary.verifiedCount > 0 && !hygiene.webhookSecretSeparatelySet) {
      return `Cashfree Production rejected x-client-id / x-client-secret with HTTP 401 (${cfCode}: ${cfMessage}), EVEN THOUGH CASHFREE_CLIENT_SECRET already passed ${webhookSummary.verifiedCount} Cashfree HMAC-SHA256 webhook signature check(s). That proves CASHFREE_CLIENT_SECRET belongs to your live Cashfree account—so CASHFREE_CLIENT_ID (len ${hygiene.clientIdLength}) does not match that active secret pair (or PG server-to-server API access is restricted for that Client ID). Verify the exact paired Client ID in Cashfree Dashboard -> Payment Gateway -> Developers -> API Keys.`;
    }
    return `Cashfree Production rejected x-client-id / x-client-secret with HTTP 401 (${cfCode}: ${cfMessage}). The request hit https://api.cashfree.com/pg with x-api-version ${hygiene.apiVersionEnvValue} and clean sanitized headers. Verify the active paired key in Cashfree Dashboard -> Payment Gateway -> Developers -> API Keys (not Payouts/SecureID) or share the native Cashfree Request ID with Cashfree Support.`;
  }
  if (httpStatus === 403) {
    return `Cashfree Production returned HTTP 403 Forbidden (${cfCode}: ${cfMessage}). Check Cashfree merchant account permissions, Payment Gateway activation status, or IP/domain restrictions.`;
  }
  if (httpStatus === 400) {
    return `Cashfree Production authenticated the credentials but returned HTTP 400 Bad Request (${cfCode}: ${cfMessage}). Inspect the order payload, return_url, or x-api-version.`;
  }
  return `Cashfree Production returned HTTP ${httpStatus} (${cfCode}: ${cfMessage}).`;
}

/**
 * Step A (Read-Only): Pure Cashfree Production Authentication Probe.
 * Sends GET /pg/orders/VJ_AUTH_PROBE_NONEXISTENT without creating any order or charge.
 * HTTP 404 (order_not_found) proves authentication SUCCEEDED.
 * HTTP 401 proves Cashfree rejected x-client-id / x-client-secret.
 */
export async function runCashfreeReadOnlyAuthProbe(
  webhookSummary?: CashfreeWebhookVerificationSummary | null,
): Promise<{
  environment: 'PRODUCTION';
  apiHostname: string;
  apiVersion: string;
  checkedAtIso: string;
  hygiene: CashfreeCredentialHygiene;
  authProbe: CashfreeAuthProbeResult;
  webhookVerification: CashfreeWebhookVerificationSummary | null;
  diagnosis: string;
}> {
  const cfg = getEnvConfig();
  const checkedAtIso = new Date().toISOString();
  const probePath = '/orders/VJ_AUTH_PROBE_NONEXISTENT';

  try {
    const res = await sendCashfreeRequest<Record<string, unknown>>('GET', probePath);
    const cfCode = String(res.rawBody.code || '');
    const cfMessage = String(res.rawBody.message || '');

    if (res.status === 404 || res.ok) {
      const authProbe: CashfreeAuthProbeResult = {
        endpoint: res.endpoint,
        apiHostname: 'api.cashfree.com',
        method: 'GET',
        httpStatus: res.status,
        authenticated: true,
        classification: 'AUTHENTICATION_SUCCESS',
        cashfreeRequestId: res.cashfreeRequestId,
        cashfreeAmzCfId: res.cashfreeAmzCfId,
        cashfreeDate: res.cashfreeDate,
        correlationId: res.correlationId,
        responseBody: res.rawBody,
      };
      return {
        environment: 'PRODUCTION',
        apiHostname: 'api.cashfree.com',
        apiVersion: cfg.cashfree.apiVersion,
        checkedAtIso,
        hygiene: cfg.cashfree.hygiene,
        authProbe,
        webhookVerification: webhookSummary ?? null,
        diagnosis:
          'Cashfree Production authentication SUCCEEDED (gateway accepted credentials and responded with HTTP 404 for the probe order ID).',
      };
    }

    const classification =
      res.status === 401
        ? ('AUTHENTICATION_FAILED' as const)
        : res.status === 403
          ? ('FORBIDDEN' as const)
          : ('BAD_REQUEST' as const);

    const authProbe: CashfreeAuthProbeResult = {
      endpoint: res.endpoint,
      apiHostname: 'api.cashfree.com',
      method: 'GET',
      httpStatus: res.status,
      authenticated: res.status !== 401 && res.status !== 403,
      classification,
      cashfreeRequestId: res.cashfreeRequestId,
      cashfreeAmzCfId: res.cashfreeAmzCfId,
      cashfreeDate: res.cashfreeDate,
      correlationId: res.correlationId,
      responseBody: res.rawBody,
    };

    return {
      environment: 'PRODUCTION',
      apiHostname: 'api.cashfree.com',
      apiVersion: cfg.cashfree.apiVersion,
      checkedAtIso,
      hygiene: cfg.cashfree.hygiene,
      authProbe,
      webhookVerification: webhookSummary ?? null,
      diagnosis: buildAuthFailureDiagnosis(
        res.status,
        cfCode,
        cfMessage,
        cfg.cashfree.hygiene,
        webhookSummary,
      ),
    };
  } catch (err) {
    const authProbe: CashfreeAuthProbeResult = {
      endpoint: `${cfg.cashfree.apiBaseUrl}${probePath}`,
      apiHostname: 'api.cashfree.com',
      method: 'GET',
      httpStatus: null,
      authenticated: false,
      classification: 'NETWORK_ERROR',
      cashfreeRequestId: null,
      cashfreeAmzCfId: null,
      cashfreeDate: null,
      correlationId: null,
      responseBody: { message: err instanceof Error ? err.message : 'Network failure' },
    };
    return {
      environment: 'PRODUCTION',
      apiHostname: 'api.cashfree.com',
      apiVersion: cfg.cashfree.apiVersion,
      checkedAtIso,
      hygiene: cfg.cashfree.hygiene,
      authProbe,
      webhookVerification: webhookSummary ?? null,
      diagnosis: err instanceof Error ? err.message : 'Unable to reach Cashfree Production endpoint.',
    };
  }
}

/**
 * Two-step live Cashfree Production diagnostic:
 *   Step A: Read-only auth probe (GET /pg/orders/VJ_AUTH_PROBE_NONEXISTENT) separating auth from payload issues.
 *   Step B: Controlled ₹1.00 POST /pg/orders session check (only if Step A authenticates; never opens checkout or writes to customer tables).
 */
export async function runCashfreeProductionDiagnostic(
  adminUid: string,
  requestOrigin?: string,
  webhookSummary?: CashfreeWebhookVerificationSummary | null,
): Promise<CashfreeFullDiagnosticReport> {
  const cfg = getEnvConfig();
  const checkedAtIso = new Date().toISOString();

  // Step A: Isolate Authentication vs Order Creation
  const probe = await runCashfreeReadOnlyAuthProbe(webhookSummary);
  if (!probe.authProbe.authenticated) {
    const status = probe.authProbe.httpStatus;
    const cfType = String(probe.authProbe.responseBody.type || 'authentication_error');
    const cfCode = String(probe.authProbe.responseBody.code || `http_${status ?? 'network'}`);
    const cfMessage = String(probe.authProbe.responseBody.message || probe.diagnosis);
    const result =
      status === 401
        ? ('AUTHENTICATION_FAILED' as const)
        : status === 403
          ? ('FORBIDDEN' as const)
          : status === null
            ? ('NETWORK_ERROR' as const)
            : ('REQUEST_VALIDATION_FAILED' as const);

    return {
      result,
      authenticated: false,
      httpStatus: status,
      orderId: null,
      orderStatus: null,
      hasPaymentSessionId: false,
      cashfreeType: cfType,
      cashfreeCode: cfCode,
      cashfreeMessage: cfMessage,
      correlationId: probe.authProbe.correlationId,
      cashfreeRequestId: probe.authProbe.cashfreeRequestId,
      cashfreeAmzCfId: probe.authProbe.cashfreeAmzCfId,
      cashfreeDate: probe.authProbe.cashfreeDate,
      responseBody: probe.authProbe.responseBody,
      environment: 'PRODUCTION',
      apiHostname: 'api.cashfree.com',
      apiVersion: cfg.cashfree.apiVersion,
      endpoint: probe.authProbe.endpoint,
      checkedAtIso,
      note: probe.diagnosis,
      hygiene: probe.hygiene,
      authProbe: probe.authProbe,
      webhookVerification: webhookSummary ?? null,
    };
  }

  // Step B: Verified Auth -> Create ₹1.00 Production Diagnostic Order & Verify payment_session_id
  const orderId = `VJDIAG_${Date.now()}`;
  const publicOrigin =
    requestOrigin && requestOrigin.startsWith('https://')
      ? requestOrigin.replace(/\/+$/, '')
      : cfg.frontendUrl;

  try {
    const res = await sendCashfreeRequest<CashfreeGatewayOrder>('POST', '/orders', {
      order_id: orderId,
      order_amount: 1,
      order_currency: 'INR',
      customer_details: {
        customer_id: `diag_${adminUid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'admin'}`,
        customer_email: 'diagnostic@vahanjankari.in',
        customer_phone: '9999999999',
        customer_name: 'Admin Auth Diagnostic',
      },
      order_meta: {
        return_url: `${publicOrigin}/admin?diag_order_id=${encodeURIComponent(orderId)}`,
      },
      order_note: 'Controlled INR 1 admin auth diagnostic (no checkout initiated)',
    });

    if (!res.ok) {
      const cfType = String(res.rawBody.type || 'gateway_error');
      const cfCode = String(res.rawBody.code || `http_${res.status}`);
      const cfMessage = String(res.rawBody.message || `Cashfree returned HTTP ${res.status}`);
      const result =
        res.status === 401
          ? ('AUTHENTICATION_FAILED' as const)
          : res.status === 403
            ? ('FORBIDDEN' as const)
            : ('REQUEST_VALIDATION_FAILED' as const);

      return {
        result,
        authenticated: res.status !== 401,
        httpStatus: res.status,
        orderId: null,
        orderStatus: null,
        hasPaymentSessionId: false,
        cashfreeType: cfType,
        cashfreeCode: cfCode,
        cashfreeMessage: cfMessage,
        correlationId: res.correlationId,
        cashfreeRequestId: res.cashfreeRequestId,
        cashfreeAmzCfId: res.cashfreeAmzCfId,
        cashfreeDate: res.cashfreeDate,
        responseBody: res.rawBody,
        environment: 'PRODUCTION',
        apiHostname: 'api.cashfree.com',
        apiVersion: cfg.cashfree.apiVersion,
        endpoint: res.endpoint,
        checkedAtIso,
        note: buildAuthFailureDiagnosis(
          res.status,
          cfCode,
          cfMessage,
          cfg.cashfree.hygiene,
          webhookSummary,
        ),
        hygiene: probe.hygiene,
        authProbe: probe.authProbe,
        webhookVerification: webhookSummary ?? null,
      };
    }

    const order = res.data;
    const hasSession = Boolean(order.payment_session_id && String(order.payment_session_id).trim());
    return {
      result: 'AUTHENTICATION_SUCCESS',
      authenticated: true,
      httpStatus: res.status,
      orderId: order.order_id,
      orderStatus: order.order_status || 'ACTIVE',
      hasPaymentSessionId: hasSession,
      cashfreeType: null,
      cashfreeCode: null,
      cashfreeMessage: null,
      correlationId: res.correlationId,
      cashfreeRequestId: res.cashfreeRequestId,
      cashfreeAmzCfId: res.cashfreeAmzCfId,
      cashfreeDate: res.cashfreeDate,
      responseBody: {
        cf_order_id: order.cf_order_id ?? null,
        order_id: order.order_id,
        order_status: order.order_status || 'ACTIVE',
        order_amount: order.order_amount ?? 1,
        order_currency: order.order_currency || 'INR',
        has_payment_session_id: hasSession,
      },
      environment: 'PRODUCTION',
      apiHostname: 'api.cashfree.com',
      apiVersion: cfg.cashfree.apiVersion,
      endpoint: res.endpoint,
      checkedAtIso,
      note: hasSession
        ? 'Cashfree Production authentication and order/session creation SUCCEEDED. Ready for live ₹40 hosted checkout. No customer charge was initiated.'
        : 'Cashfree Production authenticated and created the order, but payment_session_id was empty.',
      hygiene: probe.hygiene,
      authProbe: probe.authProbe,
      webhookVerification: webhookSummary ?? null,
    };
  } catch (err) {
    return {
      result: 'NETWORK_ERROR',
      authenticated: true,
      httpStatus: null,
      orderId: null,
      orderStatus: null,
      hasPaymentSessionId: false,
      cashfreeType: 'network_error',
      cashfreeCode: 'network_error',
      cashfreeMessage: err instanceof Error ? err.message : 'Network error',
      correlationId: null,
      cashfreeRequestId: null,
      cashfreeAmzCfId: null,
      cashfreeDate: null,
      responseBody: { message: err instanceof Error ? err.message : 'Network error' },
      environment: 'PRODUCTION',
      apiHostname: 'api.cashfree.com',
      apiVersion: cfg.cashfree.apiVersion,
      endpoint: `${cfg.cashfree.apiBaseUrl}/orders`,
      checkedAtIso,
      note: 'Auth probe succeeded, but POST /pg/orders encountered a network error.',
      hygiene: probe.hygiene,
      authProbe: probe.authProbe,
      webhookVerification: webhookSummary ?? null,
    };
  }
}

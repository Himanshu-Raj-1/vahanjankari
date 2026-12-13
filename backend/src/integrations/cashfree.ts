import crypto from 'crypto';
import { getEnvConfig } from '../config/env.js';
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

  constructor(params: {
    httpStatus: number;
    cfType: string;
    cfCode: string;
    cfMessage: string;
    correlationId: string;
  }) {
    super(params.cfMessage || `Cashfree API error (HTTP ${params.httpStatus})`);
    this.name = 'CashfreeGatewayError';
    this.httpStatus = params.httpStatus;
    this.cfType = params.cfType;
    this.cfCode = params.cfCode;
    this.cfMessage = params.cfMessage;
    this.correlationId = params.correlationId;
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

async function requestCashfree<T>(
  method: 'GET' | 'POST',
  apiPath: string,
  body?: unknown,
): Promise<{ status: number; data: T; correlationId: string }> {
  const cfg = getEnvConfig().cashfree;
  if (!cfg.configured) {
    throw new ServiceUnavailableError(
      'Cashfree Production credentials are not configured on the server.',
      'CASHFREE_NOT_CONFIGURED',
    );
  }

  const correlationId = `cf-${crypto.randomUUID()}`;
  const url = `${cfg.apiBaseUrl}${apiPath}`;
  const activeFetch = customCashfreeFetch || fetch;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const res = await activeFetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'x-api-version': cfg.apiVersion,
        'x-client-id': cfg.clientId,
        'x-client-secret': cfg.clientSecret,
        'x-request-id': correlationId,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: controller.signal,
    });

    const text = await res.text();
    let parsed: unknown = {};
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { message: text.slice(0, 200) };
    }

    if (!res.ok) {
      const errObj = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
      const cfType = String(errObj.type || 'gateway_error');
      const cfCode = String(errObj.code || `http_${res.status}`);
      const cfMessage = String(errObj.message || `Cashfree returned HTTP ${res.status}`);

      logger.warn('Cashfree Production API returned non-2xx', {
        method,
        apiPath,
        httpStatus: res.status,
        cfType,
        cfCode,
        correlationId,
      });

      throw new CashfreeGatewayError({
        httpStatus: res.status,
        cfType,
        cfCode,
        cfMessage,
        correlationId,
      });
    }

    return { status: res.status, data: parsed as T, correlationId };
  } catch (err) {
    if (err instanceof CashfreeGatewayError || err instanceof ServiceUnavailableError) {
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
 * Also enforces replay-window check (default ±10 minutes) when timestamp is numeric epoch.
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

  // Optional replay-window validation (Cashfree sends millisecond or second epoch)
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

export async function runCashfreeProductionDiagnostic(adminUid: string) {
  const cfg = getEnvConfig();
  const checkedAtIso = new Date().toISOString();
  const orderId = `VJDIAG_${Date.now()}`;

  try {
    const order = await createCashfreeOrderRemote({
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
        return_url: `${cfg.frontendUrl}/payment-order?diagnostic=1`,
      },
      order_note: 'Controlled INR 1 admin auth diagnostic (no checkout initiated)',
    });

    return {
      result: 'AUTHENTICATION_SUCCESS' as const,
      authenticated: true,
      httpStatus: 200,
      orderId: order.order_id,
      orderStatus: order.order_status || 'ACTIVE',
      cashfreeType: null,
      cashfreeCode: null,
      cashfreeMessage: null,
      correlationId: null,
      environment: 'PRODUCTION' as const,
      apiVersion: cfg.cashfree.apiVersion,
      endpoint: `${cfg.cashfree.apiBaseUrl}/orders`,
      checkedAtIso,
      note: 'Cashfree Production credentials authenticated successfully. No customer checkout or charge was initiated.',
    };
  } catch (err) {
    if (err instanceof CashfreeGatewayError) {
      const result =
        err.httpStatus === 401
          ? ('AUTHENTICATION_FAILED' as const)
          : err.httpStatus === 403
            ? ('FORBIDDEN' as const)
            : ('REQUEST_VALIDATION_FAILED' as const);
      return {
        result,
        authenticated: err.httpStatus !== 401,
        httpStatus: err.httpStatus,
        orderId: null,
        orderStatus: null,
        cashfreeType: err.cfType,
        cashfreeCode: err.cfCode,
        cashfreeMessage: err.cfMessage,
        correlationId: err.correlationId,
        environment: 'PRODUCTION' as const,
        apiVersion: cfg.cashfree.apiVersion,
        endpoint: `${cfg.cashfree.apiBaseUrl}/orders`,
        checkedAtIso,
        note:
          err.httpStatus === 401
            ? 'Cashfree Production rejected credentials with HTTP 401. Share the correlation ID with Cashfree Support or update CASHFREE_CLIENT_ID / CASHFREE_CLIENT_SECRET.'
            : `Cashfree returned HTTP ${err.httpStatus} (${err.cfCode}).`,
      };
    }

    return {
      result: 'NETWORK_ERROR' as const,
      authenticated: false,
      httpStatus: null,
      orderId: null,
      orderStatus: null,
      cashfreeType: 'network_error',
      cashfreeCode: 'network_error',
      cashfreeMessage: err instanceof Error ? err.message : 'Network error',
      correlationId: null,
      environment: 'PRODUCTION' as const,
      apiVersion: cfg.cashfree.apiVersion,
      endpoint: `${cfg.cashfree.apiBaseUrl}/orders`,
      checkedAtIso,
      note: 'Unable to reach Cashfree Production endpoint.',
    };
  }
}

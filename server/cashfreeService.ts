import crypto from 'crypto';
import type { CreateOrderRequest, OrderEntity, PaymentEntity } from 'cashfree-pg';
import {
  cashfreeClient,
  inspectCashfreeEnvSafe,
  normalizeCashfreeReturnOrigin,
  probeCashfreeEndpoint,
  resolveCashfreeCredentials,
  sanitizeCashfreeCustomerEmail,
  sanitizeCashfreeCustomerId,
  sanitizeCashfreeCustomerName,
  sanitizeCashfreePhone,
  type CashfreeSafeDiagnostics,
} from './cashfreeClient.ts';
import { getCashfreePublicConfigPayload } from '../api/_config.ts';
import { isPostgresConfigured } from './db/postgres.ts';
import {
  postgresCashfreeRepository,
  type AdminCashfreeListFilters,
  type AdminCashfreeListResult,
  type CashfreeEnvironmentMode,
  type CashfreeOrderRecord,
  type CashfreeOrderWithDetails,
  type CashfreePaymentStatus,
  type CashfreePurpose,
  type CashfreeRepository,
  type CashfreeTransactionRecord,
  type CashfreeUnlockedReportRecord,
  type TransactionVerificationStatus,
} from './db/cashfreeRepository.ts';
import {
  getPartnerRegistryByUid,
  getRolePricingConfig,
  isPartnerActiveAndApproved,
} from './partnerService.ts';
import {
  getEchallanReportPrice,
  getFetchingFeeForCategory,
  getFetchOrderById,
  getPaymentQuoteById,
} from './serviceFeeConfig.ts';

export interface CashfreeConfigSummary {
  configured: boolean;
  databaseConfigured: boolean;
  ready: boolean;
  environment: CashfreeEnvironmentMode;
  jsMode: 'sandbox' | 'production';
  apiVersion: string;
  webhookPath: string;
  missingVariables: string[];
}

export interface CashfreeGatewayClient {
  createOrder(
    request: CreateOrderRequest,
    idempotencyKey?: string,
  ): Promise<OrderEntity>;
  fetchOrder(cashfreeOrderId: string): Promise<OrderEntity>;
  fetchOrderPayments(cashfreeOrderId: string): Promise<PaymentEntity[]>;
  verifyWebhookSignature(signature: string, rawBody: string, timestamp: string): {
    type: string;
    rawBody: string;
    object: Record<string, unknown>;
  };
}

function getCashfreeCredentials() {
  return resolveCashfreeCredentials();
}

export function getCashfreeEnvDiagnostics() {
  return inspectCashfreeEnvSafe();
}

function getCashfreeEnvironment(): CashfreeEnvironmentMode {
  return resolveCashfreeCredentials().environment;
}

export function getCashfreePublicConfig(): CashfreeConfigSummary {
  return getCashfreePublicConfigPayload(isPostgresConfigured());
}

function getSharedGatewayClient(): CashfreeGatewayClient {
  return cashfreeClient;
}

function roundInr(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function sanitizePhone(raw: string): string {
  return sanitizeCashfreePhone(raw);
}

function sanitizeCustomerId(uid: string): string {
  return sanitizeCashfreeCustomerId(uid);
}

function buildCashfreeOrderId(vahanOrderId: string, attemptNumber: number): string {
  const safeBase = vahanOrderId.replace(/[^A-Za-z0-9_\-]/g, '').slice(0, 34);
  const suffix = attemptNumber <= 1 ? '' : `_A${attemptNumber}`;
  const randomTag = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `CF_${safeBase}${suffix}_${randomTag}`.slice(0, 45);
}

/**
 * Computes authoritative payable INR amount strictly on the backend using
 * VahanJankari's configured pricing modules (NEVER trusting client amount).
 */
export async function calculateAuthoritativeCashfreeAmount(params: {
  purpose: CashfreePurpose;
  vahanOrderId: string;
  customerUid: string;
  partnerId?: string;
}): Promise<{ expectedAmount: number; descriptionLabel: string }> {
  const rolePricing = await getRolePricingConfig();

  switch (params.purpose) {
    case 'rc_report':
    case 'dl_report': {
      const partnerEntry = await getPartnerRegistryByUid(params.customerUid);
      const approvedPartner =
        isPartnerActiveAndApproved(partnerEntry) &&
        (!params.partnerId || partnerEntry?.partnerId === params.partnerId);
      const amount = approvedPartner
        ? rolePricing.partnerReportPrice || 20
        : rolePricing.normalReportPrice || 40;
      return {
        expectedAmount: roundInr(amount),
        descriptionLabel:
          params.purpose === 'rc_report' ? 'VahanJankari RC Report' : 'VahanJankari DL Report',
      };
    }

    case 'echallan_report': {
      return {
        expectedAmount: roundInr(await getEchallanReportPrice()),
        descriptionLabel: 'VahanJankari eChallan PDF Report',
      };
    }

    case 'partner_registration': {
      const regFee =
        rolePricing.partnerRegistrationFee ||
        Number(process.env.DEFAULT_PARTNER_REGISTRATION_FEE_INR) ||
        255;
      return {
        expectedAmount: roundInr(regFee),
        descriptionLabel: 'VahanJankari Partner Setup Registration',
      };
    }

    case 'echallan_fetch': {
      const fetchOrder = await getFetchOrderById(params.vahanOrderId);
      if (fetchOrder) {
        if (fetchOrder.userId !== params.customerUid) {
          const err = new Error('Forbidden: Fetch order belongs to another user.') as Error & {
            statusCode?: number;
            code?: string;
          };
          err.statusCode = 403;
          err.code = 'FORBIDDEN';
          throw err;
        }
        return {
          expectedAmount: roundInr(fetchOrder.fetching_fee),
          descriptionLabel: 'VahanJankari eChallan Fetch Fee',
        };
      }
      const fee = await getFetchingFeeForCategory('echallan');
      if (fee <= 0) {
        const err = new Error('eChallan fetching is currently free (₹0). No payment required.') as Error & {
          statusCode?: number;
          code?: string;
        };
        err.statusCode = 400;
        err.code = 'ZERO_FEE_NO_PAYMENT';
        throw err;
      }
      return {
        expectedAmount: roundInr(fee),
        descriptionLabel: 'VahanJankari eChallan Fetch Fee',
      };
    }

    case 'echallan_payment':
    case 'fastag_payment': {
      const quote = await getPaymentQuoteById(params.vahanOrderId);
      if (!quote) {
        const err = new Error(
          'Authoritative BBPS payment quote not found on server. Please recalculate bill amount and try again.',
        ) as Error & { statusCode?: number; code?: string };
        err.statusCode = 404;
        err.code = 'BBPS_QUOTE_NOT_FOUND';
        throw err;
      }
      if (quote.userId !== params.customerUid) {
        const err = new Error('Forbidden: BBPS payment quote belongs to another customer.') as Error & {
          statusCode?: number;
          code?: string;
        };
        err.statusCode = 403;
        err.code = 'FORBIDDEN';
        throw err;
      }
      return {
        expectedAmount: roundInr(quote.final_payable_amount),
        descriptionLabel:
          params.purpose === 'fastag_payment'
            ? 'VahanJankari FASTag Recharge'
            : 'VahanJankari eChallan BBPS Payment',
      };
    }
  }
}

function extractSafePaymentMethod(payment: PaymentEntity): string {
  // Never read or store card numbers, CVV, or sensitive credentials — ONLY high-level method name
  const group = typeof payment.payment_group === 'string' ? payment.payment_group.trim() : '';
  if (group) return group.toLowerCase();
  const pm = payment.payment_method as Record<string, unknown> | undefined;
  if (pm && typeof pm === 'object') {
    const keys = Object.keys(pm);
    if (keys.length > 0) return keys[0].toLowerCase();
  }
  return 'cashfree';
}

function selectAuthoritativePayment(payments: PaymentEntity[]): PaymentEntity | null {
  if (!payments.length) return null;
  const success = payments.find((p) => String(p.payment_status || '').toUpperCase() === 'SUCCESS');
  if (success) return success;
  const pending = payments.find((p) => String(p.payment_status || '').toUpperCase() === 'PENDING');
  if (pending) return pending;
  const sorted = [...payments].sort((a, b) =>
    String(b.payment_time || '').localeCompare(String(a.payment_time || '')),
  );
  return sorted[0] || null;
}

function extractWebhookSummary(payload: Record<string, unknown>): {
  eventType: string;
  cashfreeOrderId: string;
  cfPaymentId: string;
  eventTime: string;
  safeSummary: Record<string, unknown>;
} {
  const eventType = String(payload.type || 'UNKNOWN_EVENT').trim();
  const eventTime = String(payload.event_time || '').trim();
  const data = (payload.data && typeof payload.data === 'object'
    ? payload.data
    : {}) as Record<string, unknown>;
  const order = (data.order && typeof data.order === 'object'
    ? data.order
    : {}) as Record<string, unknown>;
  const payment = (data.payment && typeof data.payment === 'object'
    ? data.payment
    : {}) as Record<string, unknown>;

  const cashfreeOrderId = String(order.order_id || '').trim();
  const cfPaymentId = String(payment.cf_payment_id || '').trim();

  return {
    eventType,
    cashfreeOrderId,
    cfPaymentId,
    eventTime,
    safeSummary: {
      eventType,
      eventTime,
      orderId: cashfreeOrderId,
      orderAmount: order.order_amount ?? null,
      orderCurrency: order.order_currency ?? null,
      cfPaymentId,
      paymentStatus: payment.payment_status ?? null,
      paymentAmount: payment.payment_amount ?? null,
      paymentCurrency: payment.payment_currency ?? null,
      paymentGroup: payment.payment_group ?? null,
      bankReference: payment.bank_reference ?? null,
    },
  };
}

export class CashfreePaymentService {
  private readonly repo: CashfreeRepository;
  private readonly gatewayFactory: () => CashfreeGatewayClient;

  constructor(options?: {
    repository?: CashfreeRepository;
    gatewayFactory?: () => CashfreeGatewayClient;
  }) {
    this.repo = options?.repository || postgresCashfreeRepository;
    this.gatewayFactory = options?.gatewayFactory || getSharedGatewayClient;
  }

  async createPaymentOrder(input: {
    vahanOrderId: string;
    purpose: CashfreePurpose;
    customerUid: string;
    customerEmail: string;
    customerPhone?: string;
    customerName?: string;
    partnerId?: string;
    description?: string;
    forceNewAttempt?: boolean;
    returnUrlOrigin: string;
  }): Promise<{
    order: CashfreeOrderRecord;
    reused: boolean;
    jsMode: 'sandbox' | 'production';
  }> {
    await this.repo.ensureReady();
    const environment = getCashfreeEnvironment();
    const jsMode = environment === 'PRODUCTION' ? 'production' : 'sandbox';

    // Check existing orders mapped to this VahanJankari order ID
    const existingList = await this.repo.findOrdersByVahanId(input.vahanOrderId);

    // Ownership enforcement across attempts
    const foreignOrder = existingList.find((o) => o.customerUid !== input.customerUid);
    if (foreignOrder) {
      const err = new Error('Forbidden: This order ID belongs to another customer account.') as Error & {
        statusCode?: number;
        code?: string;
      };
      err.statusCode = 403;
      err.code = 'ORDER_OWNERSHIP_MISMATCH';
      throw err;
    }

    // Prevent duplicate payment for an already verified paid order
    const alreadyPaid = existingList.find(
      (o) => o.paymentStatus === 'PAID' || o.paymentStatus === 'PAYMENT_RECEIVED',
    );
    if (alreadyPaid) {
      return { order: alreadyPaid, reused: true, jsMode };
    }

    const { expectedAmount, descriptionLabel } = await calculateAuthoritativeCashfreeAmount({
      purpose: input.purpose,
      vahanOrderId: input.vahanOrderId,
      customerUid: input.customerUid,
      partnerId: input.partnerId,
    });

    // Reuse an active non-expired attempt only if its amount still matches current authoritative pricing
    if (!input.forceNewAttempt) {
      const activeExisting = existingList.find((o) => {
        if (o.paymentStatus !== 'CREATED' && o.paymentStatus !== 'PENDING') return false;
        if (!o.paymentSessionId) return false;
        if (Math.abs(o.expectedAmount - expectedAmount) >= 0.01) return false;
        if (o.expiresAtIso && new Date(o.expiresAtIso).getTime() <= Date.now() + 60_000) {
          return false;
        }
        return o.environment === environment;
      });
      if (activeExisting) {
        return { order: activeExisting, reused: true, jsMode };
      }
    }

    if (!Number.isFinite(expectedAmount) || expectedAmount <= 0) {
      const err = new Error('Calculated payable amount must be greater than ₹0.') as Error & {
        statusCode?: number;
        code?: string;
      };
      err.statusCode = 400;
      err.code = 'INVALID_AMOUNT';
      throw err;
    }

    const cashfreeOrderId = buildCashfreeOrderId(input.vahanOrderId, existingList.length + 1);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    const cleanOrigin = normalizeCashfreeReturnOrigin(input.returnUrlOrigin, environment);
    const returnUrl =
      input.purpose === 'partner_registration'
        ? `${cleanOrigin}/partner/register?cf_order_id={order_id}&vahan_order_id=${encodeURIComponent(input.vahanOrderId)}`
        : input.purpose === 'echallan_fetch' || input.purpose === 'echallan_payment'
          ? `${cleanOrigin}/echallan?cf_order_id={order_id}&vahan_order_id=${encodeURIComponent(input.vahanOrderId)}`
          : input.purpose === 'fastag_payment'
            ? `${cleanOrigin}/fastag?cf_order_id={order_id}&vahan_order_id=${encodeURIComponent(input.vahanOrderId)}`
            : `${cleanOrigin}/payment/${encodeURIComponent(input.vahanOrderId)}?cf_order_id={order_id}`;

    const notifyUrl = `${cleanOrigin}/api/webhooks/cashfree`;
    const phone = sanitizePhone(input.customerPhone || '');
    const customerEmail = sanitizeCashfreeCustomerEmail(input.customerEmail || '');
    const customerName = sanitizeCashfreeCustomerName(
      input.customerName || customerEmail.split('@')[0] || 'VahanJankari User',
    );

    const cfRequest: CreateOrderRequest = {
      order_id: cashfreeOrderId,
      order_amount: expectedAmount,
      order_currency: 'INR',
      customer_details: {
        customer_id: sanitizeCustomerId(input.customerUid),
        customer_email: customerEmail,
        customer_phone: phone,
        customer_name: customerName,
      },
      order_meta: {
        return_url: returnUrl,
        notify_url: notifyUrl,
      },
      order_expiry_time: expiresAt.toISOString(),
      order_note: (input.description || `${descriptionLabel} (${input.vahanOrderId})`).slice(0, 180),
      order_tags: {
        vahan_order_id: input.vahanOrderId.slice(0, 64),
        purpose: input.purpose,
        environment,
      },
    };

    const gateway = this.gatewayFactory();
    const cfOrder = await gateway.createOrder(cfRequest, cashfreeOrderId);
    const sessionId = String(cfOrder.payment_session_id || '').trim();
    if (!sessionId) {
      const err = new Error('Cashfree did not return a payment_session_id.') as Error & {
        statusCode?: number;
        code?: string;
      };
      err.statusCode = 502;
      err.code = 'CASHFREE_SESSION_MISSING';
      throw err;
    }

    const stored = await this.repo.createOrder({
      vahanOrderId: input.vahanOrderId,
      cashfreeOrderId,
      cfOrderId: String(cfOrder.cf_order_id || ''),
      paymentSessionId: sessionId,
      customerUid: input.customerUid,
      customerEmail: input.customerEmail,
      customerPhone: phone,
      customerName,
      partnerId: input.partnerId || '',
      paymentPurpose: input.purpose,
      environment,
      expectedAmount,
      currency: 'INR',
      expiresAtIso: cfOrder.order_expiry_time ? String(cfOrder.order_expiry_time) : expiresAt.toISOString(),
      metadata: {
        description: input.description || descriptionLabel,
        returnUrl,
      },
    });

    return { order: stored, reused: false, jsMode };
  }

  /**
   * Verifies payment status directly against Cashfree server-side APIs
   * (`PGFetchOrder` + `PGOrderFetchPayments`) and strictly validates:
   * 1. Mapping exists in PostgreSQL (NEVER reconstructs missing mapping from Cashfree)
   * 2. Ownership matches authenticated user (unless Admin)
   * 3. Gateway order_id matches stored cashfreeOrderId
   * 4. Gateway currency === 'INR'
   * 5. Paid amount matches stored expectedAmount exactly
   * 6. Partner ₹249 remains PAYMENT_RECEIVED / PENDING_ADMIN_APPROVAL
   */
  async verifyPaymentOrder(params: {
    vahanOrderId?: string;
    cashfreeOrderId?: string;
    requesterUid: string;
    requesterEmail: string;
    isAdmin: boolean;
    actorRole?: 'customer' | 'admin' | 'webhook' | 'system';
    triggerLabel?: string;
  }): Promise<{
    order: CashfreeOrderRecord;
    transaction: CashfreeTransactionRecord | null;
    verified: boolean;
    message: string;
  }> {
    await this.repo.ensureReady();

    let stored: CashfreeOrderRecord | null = null;
    if (params.cashfreeOrderId) {
      stored = await this.repo.findOrderByCashfreeId(params.cashfreeOrderId);
      if (stored && params.vahanOrderId && stored.vahanOrderId !== params.vahanOrderId) {
        const err = new Error('Cashfree order ID does not match the requested VahanJankari order ID.') as Error & {
          statusCode?: number;
          code?: string;
        };
        err.statusCode = 400;
        err.code = 'ORDER_ID_MISMATCH';
        throw err;
      }
    } else if (params.vahanOrderId) {
      stored = await this.repo.findLatestOrderByVahanId(params.vahanOrderId);
    }

    if (!stored) {
      const err = new Error(
        'No persistent Cashfree order mapping found. Untrusted gateway lookups cannot reconstruct missing orders.',
      ) as Error & { statusCode?: number; code?: string };
      err.statusCode = 404;
      err.code = 'MAPPING_MISSING';
      throw err;
    }

    if (!params.isAdmin && stored.customerUid !== params.requesterUid) {
      const err = new Error('Forbidden: You are not authorized to verify another customer’s payment.') as Error & {
        statusCode?: number;
        code?: string;
      };
      err.statusCode = 403;
      err.code = 'FORBIDDEN';
      throw err;
    }

    const gateway = this.gatewayFactory();
    const [cfOrder, cfPayments] = await Promise.all([
      gateway.fetchOrder(stored.cashfreeOrderId),
      gateway.fetchOrderPayments(stored.cashfreeOrderId),
    ]);

    const actorRole = params.actorRole || (params.isAdmin ? 'admin' : 'customer');
    const gatewayOrderId = String(cfOrder.order_id || '').trim();
    const gatewayOrderStatus = String(cfOrder.order_status || 'ACTIVE').trim().toUpperCase();
    const gatewayOrderCurrency = String(cfOrder.order_currency || '').trim().toUpperCase();
    const gatewayOrderAmount = roundInr(Number(cfOrder.order_amount ?? 0));

    // Strict order_id match
    if (gatewayOrderId !== stored.cashfreeOrderId) {
      const out = await this.repo.applyVerificationOutcome({
        cashfreeOrderId: stored.cashfreeOrderId,
        gatewayOrderStatus,
        nextPaymentStatus: 'MISMATCH_BLOCKED',
        nextReconciliationStatus: 'MISMATCH_REVIEW',
        failureReason: `Cashfree order_id mismatch (expected ${stored.cashfreeOrderId}, got ${gatewayOrderId})`,
        audit: {
          actorUid: params.requesterUid,
          actorEmail: params.requesterEmail,
          actorRole,
          action: 'MISMATCH_BLOCKED',
          reason: 'Cashfree order_id mismatch during server verification.',
          details: { expectedOrderId: stored.cashfreeOrderId, gatewayOrderId },
        },
      });
      return {
        order: out.order,
        transaction: out.transaction,
        verified: false,
        message: 'Verification blocked: Cashfree order ID mismatch.',
      };
    }

    const chosenPayment = selectAuthoritativePayment(cfPayments);
    const chosenPaymentStatusUpper = chosenPayment
      ? String(chosenPayment.payment_status || '').trim().toUpperCase()
      : '';

    // Case 1: Strict Live Production verification requires BOTH:
    //   - Cashfree Orders API confirms order_status === 'PAID'
    //   - Cashfree Payments API confirms payment_status === 'SUCCESS'
    // Never mark an order PAID or unlock any service if order_status is still ACTIVE/PENDING.
    if (gatewayOrderStatus === 'PAID' && chosenPayment && chosenPaymentStatusUpper === 'SUCCESS') {
      const cfPaymentId = String(chosenPayment.cf_payment_id || '').trim();
      const paidAmount = roundInr(Number(chosenPayment.payment_amount ?? gatewayOrderAmount));
      const paidCurrency = String(
        chosenPayment.payment_currency || gatewayOrderCurrency || '',
      )
        .trim()
        .toUpperCase();
      const bankReference = String(chosenPayment.bank_reference || '').trim();
      const paymentMethod = extractSafePaymentMethod(chosenPayment);
      const paymentTimeIso = chosenPayment.payment_time ? String(chosenPayment.payment_time) : null;

      // Strict INR currency validation on both Order and Payment entities
      if (paidCurrency !== 'INR' || gatewayOrderCurrency !== 'INR') {
        const out = await this.repo.applyVerificationOutcome({
          cashfreeOrderId: stored.cashfreeOrderId,
          gatewayOrderStatus,
          nextPaymentStatus: 'MISMATCH_BLOCKED',
          nextReconciliationStatus: 'MISMATCH_REVIEW',
          failureReason: `Invalid payment currency (${paidCurrency || gatewayOrderCurrency || 'UNKNOWN'}) — expected INR.`,
          transaction: cfPaymentId
            ? {
                cfPaymentId,
                bankReference,
                paymentMethod,
                paidAmount,
                currency: paidCurrency || 'UNK',
                gatewayStatus: 'SUCCESS',
                verificationStatus: 'CURRENCY_MISMATCH',
                gatewayMessage: String(chosenPayment.payment_message || ''),
                paymentTimeIso,
              }
            : undefined,
          audit: {
            actorUid: params.requesterUid,
            actorEmail: params.requesterEmail,
            actorRole,
            action: 'MISMATCH_BLOCKED',
            reason: 'Currency mismatch during Cashfree verification.',
            details: { expectedCurrency: 'INR', paidCurrency, gatewayOrderCurrency },
          },
        });
        return {
          order: out.order,
          transaction: out.transaction,
          verified: false,
          message: 'Verification blocked: Payment currency is not INR.',
        };
      }

      // Strict exact amount validation on both paidAmount and gatewayOrderAmount (zero tolerance for tampering)
      if (
        Math.abs(paidAmount - stored.expectedAmount) > 0.009 ||
        Math.abs(gatewayOrderAmount - stored.expectedAmount) > 0.009
      ) {
        const out = await this.repo.applyVerificationOutcome({
          cashfreeOrderId: stored.cashfreeOrderId,
          gatewayOrderStatus,
          nextPaymentStatus: 'MISMATCH_BLOCKED',
          nextReconciliationStatus: 'MISMATCH_REVIEW',
          failureReason: `Paid amount ₹${paidAmount.toFixed(2)} (order ₹${gatewayOrderAmount.toFixed(2)}) does not match expected ₹${stored.expectedAmount.toFixed(2)}.`,
          transaction: cfPaymentId
            ? {
                cfPaymentId,
                bankReference,
                paymentMethod,
                paidAmount,
                currency: 'INR',
                gatewayStatus: 'SUCCESS',
                verificationStatus: 'AMOUNT_MISMATCH',
                gatewayMessage: String(chosenPayment.payment_message || ''),
                paymentTimeIso,
              }
            : undefined,
          audit: {
            actorUid: params.requesterUid,
            actorEmail: params.requesterEmail,
            actorRole,
            action: 'MISMATCH_BLOCKED',
            reason: 'Paid amount mismatch detected during server-side Cashfree verification.',
            details: {
              expectedAmount: stored.expectedAmount,
              paidAmount,
              gatewayOrderAmount,
              cfPaymentId,
            },
          },
        });
        return {
          order: out.order,
          transaction: out.transaction,
          verified: false,
          message: `Verification blocked: Amount mismatch (expected ₹${stored.expectedAmount.toFixed(2)}, paid ₹${paidAmount.toFixed(2)}).`,
        };
      }

      // Payment verified! Enforce Partner Setup invariant vs standard report orders
      const isPartnerSetup = stored.paymentPurpose === 'partner_registration';
      const nextPaymentStatus: CashfreePaymentStatus = isPartnerSetup ? 'PAYMENT_RECEIVED' : 'PAID';
      const txVerifyStatus: TransactionVerificationStatus = isPartnerSetup
        ? 'VERIFIED_PAYMENT_RECEIVED'
        : 'VERIFIED_PAID';

      const out = await this.repo.applyVerificationOutcome({
        cashfreeOrderId: stored.cashfreeOrderId,
        gatewayOrderStatus: 'PAID',
        nextPaymentStatus,
        // Both Partner Setup and RC/DL/eChallan remain PENDING_ADMIN_APPROVAL until Admin reconciles
        nextReconciliationStatus: 'PENDING_ADMIN_APPROVAL',
        failureReason: '',
        verifiedAtIso: new Date().toISOString(),
        transaction: cfPaymentId
          ? {
              cfPaymentId,
              bankReference,
              paymentMethod,
              paidAmount,
              currency: 'INR',
              gatewayStatus: 'SUCCESS',
              verificationStatus: txVerifyStatus,
              gatewayMessage: String(chosenPayment.payment_message || 'Transaction verified server-side'),
              paymentTimeIso,
            }
          : undefined,
        audit: {
          actorUid: params.requesterUid,
          actorEmail: params.requesterEmail,
          actorRole,
          action: params.triggerLabel || 'SERVER_VERIFIED_PAID',
          reason: isPartnerSetup
            ? `Verified ₹${paidAmount.toFixed(2)} Partner Setup payment via Cashfree API. Remains PENDING_ADMIN_APPROVAL until manual Admin approval.`
            : `Verified ₹${paidAmount.toFixed(2)} Cashfree payment server-side (${cfPaymentId}).`,
          details: {
            cfPaymentId,
            bankReference,
            paymentMethod,
            paidAmount,
            gatewayOrderStatus,
          },
        },
      });

      return {
        order: out.order,
        transaction: out.transaction,
        verified: true,
        message: isPartnerSetup
          ? 'Payment verified via Cashfree. Status: PAYMENT_RECEIVED — awaiting manual Admin approval before Partner Dashboard unlocks.'
          : 'Payment verified via Cashfree server API. Automatically fetching and unlocking your verified report and PDF download.',
      };
    }

    // Case 2: Non-success / unconfirmed statuses (including payment SUCCESS before order_status === PAID)
    const paymentStatusUpper = chosenPaymentStatusUpper;
    let nextStatus: CashfreePaymentStatus = 'PENDING';
    let txStatus: TransactionVerificationStatus = 'PENDING';
    let failureReason = '';

    if (chosenPayment && paymentStatusUpper === 'SUCCESS' && gatewayOrderStatus !== 'PAID') {
      nextStatus = 'PENDING';
      txStatus = 'PENDING';
      failureReason = `Payment attempt reported SUCCESS but Cashfree order_status is ${gatewayOrderStatus} (awaiting PAID).`;
    } else if (gatewayOrderStatus === 'EXPIRED') {
      nextStatus = 'EXPIRED';
      txStatus = 'EXPIRED';
      failureReason = 'Cashfree payment session expired before completion.';
    } else if (
      paymentStatusUpper === 'FAILED' ||
      paymentStatusUpper === 'CANCELLED' ||
      paymentStatusUpper === 'VOID' ||
      gatewayOrderStatus === 'TERMINATED' ||
      gatewayOrderStatus === 'CANCELLED'
    ) {
      nextStatus = 'FAILED';
      txStatus = 'FAILED';
      failureReason = String(
        chosenPayment?.payment_message || 'Payment failed at Cashfree gateway.',
      ).slice(0, 300);
    } else if (paymentStatusUpper === 'USER_DROPPED' || paymentStatusUpper === 'INCOMPLETE') {
      nextStatus = 'USER_DROPPED';
      txStatus = 'USER_DROPPED';
      failureReason = 'Customer exited checkout before completing payment.';
    } else {
      nextStatus = 'PENDING';
      txStatus = 'PENDING';
    }

    const out = await this.repo.applyVerificationOutcome({
      cashfreeOrderId: stored.cashfreeOrderId,
      gatewayOrderStatus,
      nextPaymentStatus: nextStatus,
      failureReason,
      transaction:
        chosenPayment && chosenPayment.cf_payment_id
          ? {
              cfPaymentId: String(chosenPayment.cf_payment_id),
              bankReference: String(chosenPayment.bank_reference || ''),
              paymentMethod: extractSafePaymentMethod(chosenPayment),
              paidAmount: roundInr(Number(chosenPayment.payment_amount ?? 0)),
              currency: String(chosenPayment.payment_currency || 'INR').trim().toUpperCase(),
              gatewayStatus: paymentStatusUpper || gatewayOrderStatus,
              verificationStatus: txStatus,
              gatewayMessage: String(chosenPayment.payment_message || failureReason),
              paymentTimeIso: chosenPayment.payment_time ? String(chosenPayment.payment_time) : null,
            }
          : undefined,
      audit: {
        actorUid: params.requesterUid,
        actorEmail: params.requesterEmail,
        actorRole,
        action: params.triggerLabel || `VERIFY_${nextStatus}`,
        reason: failureReason || `Gateway status is ${gatewayOrderStatus} (${nextStatus}).`,
        details: { gatewayOrderStatus, paymentStatusUpper },
      },
    });

    return {
      order: out.order,
      transaction: out.transaction,
      verified: false,
      message:
        nextStatus === 'EXPIRED'
          ? 'Payment session expired. Start a new Cashfree checkout attempt.'
          : nextStatus === 'FAILED'
            ? failureReason || 'Payment failed. You can retry with Cashfree.'
            : nextStatus === 'USER_DROPPED'
              ? 'Checkout was closed before payment completed. You can retry anytime.'
              : 'Payment is still pending confirmation at Cashfree.',
    };
  }

  /**
   * Processes raw Cashfree webhook requests using exact raw body signature validation,
   * deterministic idempotency keys, and independent server-side Cashfree API cross-verification.
   */
  async processWebhook(params: {
    rawBody: string;
    signatureHeader: string;
    timestampHeader: string;
  }): Promise<{
    statusCode: number;
    accepted: boolean;
    duplicate?: boolean;
    message: string;
    cashfreeOrderId?: string;
  }> {
    if (!params.rawBody || !params.signatureHeader || !params.timestampHeader) {
      try {
        await this.repo.ensureReady();
        const eventKey = `invalid_missing:${crypto
          .createHash('sha256')
          .update(`${params.timestampHeader}:${params.rawBody || ''}`)
          .digest('hex')
          .slice(0, 32)}`;
        await this.repo.recordWebhookEvent({
          eventKey,
          cashfreeOrderId: '',
          cfPaymentId: '',
          eventType: 'MISSING_HEADERS',
          webhookTimestamp: params.timestampHeader || '',
          signatureVerified: false,
          processingStatus: 'INVALID_SIGNATURE',
          processingNote: 'Missing x-webhook-signature, x-webhook-timestamp, or raw request body.',
          payloadSummary: {},
        });
      } catch {
        // Never mask missing-signature 401 behind DB unavailability
      }
      return {
        statusCode: 401,
        accepted: false,
        message: 'Missing required webhook signature headers or body.',
      };
    }

    let verifiedEvent: { type: string; rawBody: string; object: Record<string, unknown> };
    try {
      const gateway = this.gatewayFactory();
      verifiedEvent = gateway.verifyWebhookSignature(
        params.signatureHeader,
        params.rawBody,
        params.timestampHeader,
      );
    } catch (err) {
      try {
        await this.repo.ensureReady();
        const eventKey = `invalid_sig:${crypto
          .createHash('sha256')
          .update(`${params.timestampHeader}:${params.signatureHeader}:${params.rawBody}`)
          .digest('hex')
          .slice(0, 40)}`;
        await this.repo.recordWebhookEvent({
          eventKey,
          cashfreeOrderId: '',
          cfPaymentId: '',
          eventType: 'INVALID_SIGNATURE',
          webhookTimestamp: params.timestampHeader,
          signatureVerified: false,
          processingStatus: 'INVALID_SIGNATURE',
          processingNote: err instanceof Error ? err.message : 'Invalid Cashfree webhook signature.',
          payloadSummary: {},
        });
      } catch {
        // Never mask invalid-signature 401 behind DB unavailability
      }
      return {
        statusCode: 401,
        accepted: false,
        message: 'Invalid Cashfree webhook signature.',
      };
    }

    await this.repo.ensureReady();

    const parsedSummary = extractWebhookSummary(verifiedEvent.object);
    const bodyHash = crypto.createHash('sha256').update(params.rawBody).digest('hex').slice(0, 16);
    const eventKey = parsedSummary.cfPaymentId
      ? `${parsedSummary.eventType}:${parsedSummary.cashfreeOrderId}:${parsedSummary.cfPaymentId}`
      : `${parsedSummary.eventType}:${parsedSummary.cashfreeOrderId}:${parsedSummary.eventTime || params.timestampHeader}:${bodyHash}`;

    const recorded = await this.repo.recordWebhookEvent({
      eventKey,
      cashfreeOrderId: parsedSummary.cashfreeOrderId,
      cfPaymentId: parsedSummary.cfPaymentId,
      eventType: parsedSummary.eventType,
      webhookTimestamp: params.timestampHeader,
      signatureVerified: true,
      processingStatus: 'RECEIVED',
      processingNote: 'Signature and timestamp verified via HMAC-SHA256.',
      payloadSummary: parsedSummary.safeSummary,
    });

    if (!recorded.inserted) {
      return {
        statusCode: 200,
        accepted: true,
        duplicate: true,
        cashfreeOrderId: parsedSummary.cashfreeOrderId,
        message: 'Duplicate webhook ignored idempotently.',
      };
    }

    if (!parsedSummary.cashfreeOrderId) {
      await this.repo.updateWebhookEventStatus({
        eventKey,
        processingStatus: 'MAPPING_MISSING',
        processingNote: 'Webhook payload missing order.order_id.',
      });
      return {
        statusCode: 200,
        accepted: true,
        message: 'Webhook recorded (no order_id present).',
      };
    }

    const storedOrder = await this.repo.findOrderByCashfreeId(parsedSummary.cashfreeOrderId);
    if (!storedOrder) {
      await this.repo.updateWebhookEventStatus({
        eventKey,
        processingStatus: 'MAPPING_MISSING',
        processingNote:
          'No matching order mapping in PostgreSQL. Refused to reconstruct untrusted order details.',
      });
      return {
        statusCode: 200,
        accepted: true,
        cashfreeOrderId: parsedSummary.cashfreeOrderId,
        message: 'Webhook logged: order mapping missing in database.',
      };
    }

    try {
      const verification = await this.verifyPaymentOrder({
        cashfreeOrderId: storedOrder.cashfreeOrderId,
        vahanOrderId: storedOrder.vahanOrderId,
        requesterUid: 'system:cashfree-webhook',
        requesterEmail: 'webhook@cashfree',
        isAdmin: true,
        actorRole: 'webhook',
        triggerLabel: `WEBHOOK_${parsedSummary.eventType}`,
      });

      const finalWebhookStatus =
        verification.order.paymentStatus === 'MISMATCH_BLOCKED'
          ? 'MISMATCH_BLOCKED'
          : 'PROCESSED';

      await this.repo.updateWebhookEventStatus({
        eventKey,
        processingStatus: finalWebhookStatus,
        processingNote: verification.message,
      });

      return {
        statusCode: 200,
        accepted: true,
        duplicate: false,
        cashfreeOrderId: storedOrder.cashfreeOrderId,
        message: verification.message,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Webhook verification processing failed.';
      await this.repo.updateWebhookEventStatus({
        eventKey,
        processingStatus: 'FAILED',
        processingNote: msg,
      });
      return {
        statusCode: 500,
        accepted: false,
        cashfreeOrderId: storedOrder.cashfreeOrderId,
        message: msg,
      };
    }
  }

  async getOrderStatusForUser(params: {
    vahanOrderId: string;
    requesterUid: string;
    isAdmin: boolean;
  }): Promise<CashfreeOrderWithDetails | null> {
    await this.repo.ensureReady();
    const details = await this.repo.findOrderDetailsByVahanId(params.vahanOrderId);
    if (!details) return null;
    if (!params.isAdmin && details.order.customerUid !== params.requesterUid) {
      const err = new Error('Forbidden: You cannot inspect another customer’s payment order.') as Error & {
        statusCode?: number;
        code?: string;
      };
      err.statusCode = 403;
      err.code = 'FORBIDDEN';
      throw err;
    }
    return details;
  }

  async markCustomerFirestoreSubmitted(params: {
    cashfreeOrderId: string;
    customerUid: string;
    customerEmail: string;
    firestorePaymentId: string;
  }): Promise<CashfreeOrderRecord> {
    return this.repo.markFirestoreSyncSubmitted(params);
  }

  async adminListTransactions(filters: AdminCashfreeListFilters): Promise<AdminCashfreeListResult> {
    return this.repo.listAdminOrders(filters);
  }

  async adminGetOrderDetails(cashfreeOrderId: string): Promise<CashfreeOrderWithDetails | null> {
    return this.repo.findOrderDetails(cashfreeOrderId);
  }

  async adminReconcileOrder(params: {
    cashfreeOrderId: string;
    action: 'ADMIN_APPROVED' | 'ADMIN_REJECTED' | 'SERVICE_FULFILLED';
    actorUid: string;
    actorEmail: string;
    note: string;
  }): Promise<CashfreeOrderRecord> {
    return this.repo.applyAdminReconciliation(params);
  }

  /**
   * Enforces strict server-side payment verification, ownership, and service-purpose
   * matching before allowing automatic report API fulfillment (zero Admin wait for
   * report orders; Partner ₹249 Setup remains strictly manual Admin approval).
   */
  async assertPaidReportOrderAndResolveUnlock(params: {
    vahanOrderId: string;
    serviceType: 'vehicle' | 'dl' | 'echallan' | 'fastag';
    requesterUid: string;
    requesterEmail: string;
    isAdmin: boolean;
  }): Promise<
    | {
        alreadyUnlocked: true;
        report: CashfreeUnlockedReportRecord;
        order: CashfreeOrderRecord;
        paymentReference: string;
      }
    | {
        alreadyUnlocked: false;
        order: CashfreeOrderRecord;
        paymentReference: string;
      }
  > {
    await this.repo.ensureReady();
    let details = await this.repo.findOrderDetailsByVahanId(params.vahanOrderId);
    if (!details) {
      const err = new Error('No Cashfree payment order found for this order ID.') as Error & {
        statusCode?: number;
        code?: string;
      };
      err.statusCode = 404;
      err.code = 'MAPPING_MISSING';
      throw err;
    }

    if (!params.isAdmin && details.order.customerUid !== params.requesterUid) {
      const err = new Error('Forbidden: You cannot unlock another customer’s report.') as Error & {
        statusCode?: number;
        code?: string;
      };
      err.statusCode = 403;
      err.code = 'FORBIDDEN';
      throw err;
    }

    if (details.order.paymentPurpose === 'partner_registration') {
      const err = new Error(
        'Partner Setup registration payments require manual Administrator review and cannot unlock reports.',
      ) as Error & { statusCode?: number; code?: string };
      err.statusCode = 400;
      err.code = 'PARTNER_MANUAL_APPROVAL_REQUIRED';
      throw err;
    }

    const expectedPurposeByService: Record<
      'vehicle' | 'dl' | 'echallan' | 'fastag',
      CashfreePurpose[]
    > = {
      vehicle: ['rc_report'],
      dl: ['dl_report'],
      echallan: ['echallan_report'],
      fastag: ['fastag_payment'],
    };

    if (!expectedPurposeByService[params.serviceType].includes(details.order.paymentPurpose)) {
      const err = new Error(
        `Paid order purpose (${details.order.paymentPurpose}) does not match requested report type (${params.serviceType}).`,
      ) as Error & { statusCode?: number; code?: string };
      err.statusCode = 400;
      err.code = 'SERVICE_TYPE_MISMATCH';
      throw err;
    }

    // If not yet marked PAID in PostgreSQL, run independent server-side Cashfree verification first
    if (details.order.paymentStatus !== 'PAID') {
      const verifyResult = await this.verifyPaymentOrder({
        vahanOrderId: params.vahanOrderId,
        cashfreeOrderId: details.order.cashfreeOrderId,
        requesterUid: params.requesterUid,
        requesterEmail: params.requesterEmail,
        isAdmin: params.isAdmin,
        actorRole: 'system',
        triggerLabel: 'AUTO_VERIFY_BEFORE_UNLOCK',
      });
      if (!verifyResult.verified || verifyResult.order.paymentStatus !== 'PAID') {
        const err = new Error(
          verifyResult.message || 'Cashfree payment is not verified as PAID yet.',
        ) as Error & { statusCode?: number; code?: string };
        err.statusCode = 402;
        err.code = 'PAYMENT_NOT_VERIFIED';
        throw err;
      }
      details = await this.repo.findOrderDetailsByVahanId(params.vahanOrderId);
      if (!details) {
        const err = new Error('Cashfree payment order lookup failed after verification.') as Error & {
          statusCode?: number;
          code?: string;
        };
        err.statusCode = 500;
        err.code = 'MAPPING_MISSING';
        throw err;
      }
    }

    const paymentReference =
      details.latestTransaction?.cfPaymentId ||
      details.latestTransaction?.bankReference ||
      details.order.cashfreeOrderId;

    // Idempotency: Return already-persisted report without calling paid upstream APIs again
    const existingReport = await this.repo.findUnlockedReportByVahanOrderId(params.vahanOrderId);
    if (existingReport) {
      return {
        alreadyUnlocked: true,
        report: existingReport,
        order: details.order,
        paymentReference,
      };
    }

    return {
      alreadyUnlocked: false,
      order: details.order,
      paymentReference,
    };
  }

  async saveUnlockedReport(input: {
    reportId: string;
    vahanOrderId: string;
    cashfreeOrderId: string;
    customerUid: string;
    customerEmail: string;
    serviceType: 'vehicle' | 'dl' | 'echallan' | 'fastag';
    queryNumber: string;
    dob: string;
    mode: 'demo' | 'production';
    paymentReference: string;
    providerRequestId: string;
    reportData: Record<string, unknown>;
  }): Promise<{ report: CashfreeUnlockedReportRecord; order: CashfreeOrderRecord }> {
    return this.repo.saveUnlockedReportAndMarkFulfilled(input);
  }

  async getUnlockedReportForUser(params: {
    vahanOrderId: string;
    requesterUid: string;
    isAdmin: boolean;
  }): Promise<CashfreeUnlockedReportRecord | null> {
    await this.repo.ensureReady();
    const report = await this.repo.findUnlockedReportByVahanOrderId(params.vahanOrderId);
    if (!report) return null;
    if (!params.isAdmin && report.customerUid !== params.requesterUid) {
      const err = new Error('Forbidden: You cannot view another customer’s report.') as Error & {
        statusCode?: number;
        code?: string;
      };
      err.statusCode = 403;
      err.code = 'FORBIDDEN';
      throw err;
    }
    return report;
  }

  async listUnlockedReportsForUser(customerUid: string): Promise<CashfreeUnlockedReportRecord[]> {
    await this.repo.ensureReady();
    return this.repo.listUnlockedReportsByCustomerUid(customerUid, 100);
  }

  async incrementUnlockedReportDownload(params: {
    reportId: string;
    requesterUid: string;
    isAdmin: boolean;
  }): Promise<CashfreeUnlockedReportRecord | null> {
    return this.repo.incrementUnlockedReportDownloadCount(
      params.reportId,
      params.requesterUid,
      params.isAdmin,
    );
  }
}

export interface CashfreeConnectivityProbeResult {
  reachable: boolean;
  authenticated: boolean;
  environment: CashfreeEnvironmentMode;
  apiVersion: string;
  httpStatus: number | null;
  worksInAlternateEnv?: CashfreeEnvironmentMode | null;
  diagnostics?: CashfreeSafeDiagnostics;
  message: string;
  checkedAtIso: string;
}

let cachedProbeResult: { result: CashfreeConnectivityProbeResult; expiresAtMs: number } | null = null;

/**
 * Strictly read-only connectivity & credential authentication check against Cashfree's API.
 * Uses unified `probeCashfreeEndpoint` (creates ZERO orders, initiates ZERO payments).
 * HTTP 404 proves API reachability AND valid client_id / client_secret authentication.
 */
export async function probeCashfreeApiConnectivity(
  bypassCache = false,
): Promise<CashfreeConnectivityProbeResult> {
  const now = Date.now();
  if (!bypassCache && cachedProbeResult && cachedProbeResult.expiresAtMs > now) {
    return cachedProbeResult.result;
  }

  const creds = getCashfreeCredentials();
  const checkedAtIso = new Date().toISOString();
  if (!creds.clientId || !creds.clientSecret) {
    return {
      reachable: false,
      authenticated: false,
      environment: creds.environment,
      apiVersion: creds.apiVersion,
      httpStatus: null,
      worksInAlternateEnv: null,
      message: 'Cashfree client credentials are not configured.',
      checkedAtIso,
    };
  }

  const primary = await probeCashfreeEndpoint(creds.environment);
  if (primary.authenticated) {
    const result: CashfreeConnectivityProbeResult = {
      reachable: true,
      authenticated: true,
      environment: creds.environment,
      apiVersion: creds.apiVersion,
      httpStatus: primary.status,
      worksInAlternateEnv: null,
      diagnostics: primary.diagnostics,
      message: `Cashfree ${creds.environment} API reachable and credentials verified (read-only lookup returned expected ${primary.status}).`,
      checkedAtIso,
    };
    cachedProbeResult = { result, expiresAtMs: now + 5 * 60 * 1000 };
    return result;
  }

  const codeTag = primary.code ? ` | code: ${primary.code}` : '';
  const result: CashfreeConnectivityProbeResult = {
    reachable: primary.reachable,
    authenticated: false,
    environment: creds.environment,
    apiVersion: creds.apiVersion,
    httpStatus: primary.status,
    worksInAlternateEnv: null,
    diagnostics: primary.diagnostics,
    message: `Cashfree ${creds.environment} API rejected credentials (HTTP ${primary.status ?? 'network'}${codeTag}): ${primary.rawMsg.slice(0, 160)}.`,
    checkedAtIso,
  };
  cachedProbeResult = { result, expiresAtMs: now + 30 * 1000 };
  return result;
}

export const cashfreePaymentService = new CashfreePaymentService();

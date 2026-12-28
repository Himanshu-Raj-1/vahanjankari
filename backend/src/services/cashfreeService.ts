import crypto from 'crypto';
import { and, desc, eq, ilike, isNotNull, lt, or, sql } from 'drizzle-orm';
import { getEnvConfig } from '../config/env.js';
import { getSqlClient } from '../database/client.js';
import {
  CashfreeGatewayError,
  createCashfreeOrderRemote,
  fetchCashfreeOrderPaymentsRemote,
  fetchCashfreeOrderRemote,
  verifyCashfreeWebhookSignature,
  type CashfreeGatewayPayment,
  type CashfreeWebhookVerificationSummary,
} from '../integrations/cashfree.js';
import { buildStorageObjectPath, uploadPrivateFile } from '../integrations/storage.js';
import { lookupDlRecord, lookupVehicleRecord } from '../integrations/way2api.js';
import {
  auditLogs,
  cashfreeOrders,
  ensureProfileRecord,
  makeId,
  orders,
  partnerApplications,
  partnerPayments,
  paymentTransactions,
  payments,
  reports,
  requireDb,
  resolveServerPricingForUser,
  webhookEvents,
  writeAuditEntry,
} from '../repositories/portalRepository.js';
import { generateVerificationPdfBytes } from './pdfService.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { normalizeDobToWay2Api } from '../validators/schemas.js';

export type CashfreePurpose = 'rc_report' | 'dl_report' | 'partner_registration';

function serializeCfOrder(row: typeof cashfreeOrders.$inferSelect) {
  return {
    id: row.id,
    vahanOrderId: row.vahanOrderId,
    cashfreeOrderId: row.cashfreeOrderId,
    cfOrderId: row.cfOrderId,
    paymentSessionId: row.paymentSessionId,
    customerUid: row.customerUid,
    customerEmail: row.customerEmail,
    customerPhone: row.customerPhone,
    customerName: row.customerName,
    partnerId: row.partnerId,
    paymentPurpose: row.paymentPurpose,
    environment: 'PRODUCTION' as const,
    expectedAmount: Number(row.expectedAmount),
    currency: 'INR' as const,
    paymentStatus: row.paymentStatus,
    gatewayOrderStatus: row.gatewayOrderStatus,
    firestoreSyncStatus: row.syncStatus,
    reconciliationStatus: row.reconciliationStatus,
    failureReason: row.failureReason,
    metadata: (row.metadata || {}) as Record<string, unknown>,
    expiresAtIso: row.expiresAt?.toISOString() ?? null,
    verifiedAtIso: row.verifiedAt?.toISOString() ?? null,
    createdAtIso: row.createdAt.toISOString(),
    updatedAtIso: row.updatedAt.toISOString(),
  };
}

function serializeTx(row: typeof paymentTransactions.$inferSelect) {
  return {
    id: row.id,
    cashfreeOrderId: row.cashfreeOrderId,
    vahanOrderId: row.vahanOrderId,
    cfPaymentId: row.cfPaymentId,
    bankReference: row.bankReference,
    paymentMethod: row.paymentMethod,
    paidAmount: Number(row.paidAmount),
    currency: row.currency,
    gatewayStatus: row.gatewayStatus,
    verificationStatus: row.verificationStatus,
    gatewayMessage: row.gatewayMessage,
    paymentTimeIso: row.paymentTime?.toISOString() ?? null,
    verifiedAtIso: row.verifiedAt.toISOString(),
    createdAtIso: row.createdAt.toISOString(),
    updatedAtIso: row.updatedAt.toISOString(),
  };
}

function serializeWebhook(row: typeof webhookEvents.$inferSelect) {
  return {
    id: row.id,
    eventKey: row.eventKey,
    cashfreeOrderId: row.cashfreeOrderId,
    cfPaymentId: row.cfPaymentId,
    eventType: row.eventType,
    webhookTimestamp: row.webhookTimestamp,
    signatureVerified: row.signatureVerified,
    processingStatus: row.processingStatus,
    processingNote: row.processingNote,
    payloadSummary: (row.payloadSummary || {}) as Record<string, unknown>,
    receivedAtIso: row.receivedAt.toISOString(),
    processedAtIso: row.processedAt?.toISOString() ?? null,
  };
}

function serializeAudit(row: typeof auditLogs.$inferSelect) {
  return {
    id: row.logId,
    vahanOrderId: row.vahanOrderId,
    cashfreeOrderId: row.cashfreeOrderId,
    actorUid: row.actorUid,
    actorEmail: row.actorEmail,
    actorRole: row.actorRole,
    action: row.action,
    previousStatus: row.previousStatus,
    newStatus: row.newStatus,
    reason: row.reason,
    details: (row.metadata || {}) as Record<string, unknown>,
    createdAtIso: row.createdAt.toISOString(),
  };
}

function serializeReport(row: typeof reports.$inferSelect) {
  return {
    reportId: row.reportId,
    vahanOrderId: row.orderId,
    cashfreeOrderId: row.cashfreeOrderId,
    customerUid: row.userId,
    serviceType: row.serviceType as 'vehicle' | 'dl',
    queryNumber: row.queryNumber,
    dob: row.dob,
    mode: row.mode as 'production' | 'demo',
    paymentReference: row.paymentReference,
    providerRequestId: row.providerRequestId,
    storageBucket: row.storageBucket,
    storagePath: row.storagePath,
    reportData: (row.reportData || {}) as Record<string, unknown>,
    downloadCount: row.downloadCount,
    createdAtIso: row.generatedAt.toISOString(),
    updatedAtIso: row.updatedAt.toISOString(),
  };
}

function sanitizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(-10);
  return digits.length === 10 ? digits : '9999999999';
}

function extractMethodLabel(payment: CashfreeGatewayPayment): string {
  if (payment.payment_group) return payment.payment_group.toUpperCase();
  if (payment.payment_method && typeof payment.payment_method === 'object') {
    const keys = Object.keys(payment.payment_method);
    if (keys.length > 0) return keys[0].toUpperCase();
  }
  return 'CASHFREE_PG';
}

function resolvePublicHttpsOrigin(requestOrigin: string | undefined, fallback: string): string {
  const candidate = (requestOrigin || '').trim().replace(/\/+$/, '');
  if (candidate.startsWith('https://')) {
    return candidate;
  }
  if (fallback.startsWith('https://')) {
    return fallback;
  }
  return candidate || fallback;
}

export async function createOrReuseCashfreeOrder(params: {
  userId: string;
  userEmail: string;
  userName: string;
  userPhone?: string;
  vahanOrderId: string;
  purpose: CashfreePurpose;
  description?: string;
  forceNewAttempt?: boolean;
  requestOrigin?: string;
}) {
  const db = requireDb();
  const cfg = getEnvConfig();

  await ensureProfileRecord({
    id: params.userId,
    email: params.userEmail,
    displayName: params.userName,
    phoneNumber: params.userPhone || '',
  });

  // Server-decided authoritative pricing (never accept price from client)
  const pricing = await resolveServerPricingForUser(params.userId);
  const expectedAmount =
    params.purpose === 'partner_registration'
      ? pricing.partnerRegistrationFee
      : pricing.reportPrice;

  // Check existing orders for this vahanOrderId
  const existingRows = await db
    .select()
    .from(cashfreeOrders)
    .where(eq(cashfreeOrders.vahanOrderId, params.vahanOrderId))
    .orderBy(desc(cashfreeOrders.createdAt));

  if (existingRows.length > 0) {
    const latest = existingRows[0];
    if (latest.customerUid !== params.userId) {
      throw new ForbiddenError('This order belongs to another account.');
    }
    if (latest.paymentStatus === 'PAID' || latest.paymentStatus === 'PAYMENT_RECEIVED') {
      return { order: serializeCfOrder(latest), reused: true, jsMode: 'production' as const };
    }
    const isFreshSession =
      !params.forceNewAttempt &&
      (latest.paymentStatus === 'CREATED' || latest.paymentStatus === 'PENDING') &&
      Boolean(latest.paymentSessionId) &&
      (!latest.expiresAt || latest.expiresAt.getTime() > Date.now() + 60_000);
    if (isFreshSession) {
      return { order: serializeCfOrder(latest), reused: true, jsMode: 'production' as const };
    }
  }

  const safePrefix = params.vahanOrderId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24);
  const attemptSuffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  const cashfreeOrderId = `CF_${safePrefix}_${attemptSuffix}`.slice(0, 45);
  const customerId = `vj_${params.userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32)}`;
  const customerEmail = params.userEmail || `${customerId}@vahanjankari.in`;
  const customerPhone = sanitizePhone(params.userPhone || '');

  const publicOrigin = resolvePublicHttpsOrigin(params.requestOrigin, cfg.frontendUrl);
  const webhookOrigin = resolvePublicHttpsOrigin(params.requestOrigin, cfg.appUrl);

  const returnPath =
    params.purpose === 'partner_registration'
      ? `/partner/status?order_id=${encodeURIComponent(params.vahanOrderId)}&cf_order_id=${encodeURIComponent(cashfreeOrderId)}`
      : `/payment/${encodeURIComponent(params.vahanOrderId)}?cf_order_id=${encodeURIComponent(cashfreeOrderId)}`;

  const remoteOrder = await createCashfreeOrderRemote({
    order_id: cashfreeOrderId,
    order_amount: Number(expectedAmount.toFixed(2)),
    order_currency: 'INR',
    customer_details: {
      customer_id: customerId,
      customer_email: customerEmail,
      customer_phone: customerPhone,
      customer_name: (params.userName || 'VahanJankari Customer').slice(0, 80),
    },
    order_meta: {
      return_url: `${publicOrigin}${returnPath}`,
      ...(webhookOrigin.startsWith('https://')
        ? { notify_url: `${webhookOrigin}/api/webhooks/cashfree` }
        : {}),
    },
    order_note: (params.description || `VahanJankari ${params.purpose}`).slice(0, 180),
    order_tags: {
      vahan_order_id: params.vahanOrderId.slice(0, 64),
      purpose: params.purpose,
    },
  });

  const expiresAt = remoteOrder.order_expiry_time
    ? new Date(remoteOrder.order_expiry_time)
    : new Date(Date.now() + 30 * 60 * 1000);

  const [inserted] = await db
    .insert(cashfreeOrders)
    .values({
      vahanOrderId: params.vahanOrderId,
      cashfreeOrderId,
      cfOrderId: String(remoteOrder.cf_order_id || ''),
      paymentSessionId: String(remoteOrder.payment_session_id || ''),
      customerUid: params.userId,
      customerEmail,
      customerPhone,
      customerName: params.userName.slice(0, 100),
      partnerId: pricing.partnerId,
      paymentPurpose: params.purpose,
      environment: 'PRODUCTION',
      expectedAmount: expectedAmount.toFixed(2),
      currency: 'INR',
      paymentStatus: 'CREATED',
      gatewayOrderStatus: String(remoteOrder.order_status || 'ACTIVE'),
      syncStatus: 'NOT_SUBMITTED',
      reconciliationStatus: 'PENDING_PAYMENT',
      metadata: { accountRole: pricing.accountRole, description: params.description || '' },
      expiresAt,
    })
    .returning();

  await writeAuditEntry({
    actorUid: params.userId,
    actorEmail: customerEmail,
    actorRole: 'customer',
    action: 'CASHFREE_ORDER_CREATED',
    targetType: 'cashfree_order',
    targetId: cashfreeOrderId,
    vahanOrderId: params.vahanOrderId,
    cashfreeOrderId,
    newStatus: 'CREATED',
    details: `Created Cashfree Production order ${cashfreeOrderId} for ₹${expectedAmount}`,
  });

  return {
    order: serializeCfOrder(inserted),
    reused: false,
    jsMode: 'production' as const,
  };
}

/**
 * Queries Cashfree Production Order + Payments APIs directly and updates Supabase PostgreSQL ledger.
 * Strict validation: order_status === 'PAID' AND payment_status === 'SUCCESS' AND exact INR amount.
 */
export async function verifyCashfreeOrderOnServer(params: {
  vahanOrderId?: string;
  cashfreeOrderId?: string;
  actorUid: string;
  actorEmail?: string;
  actorRole: 'customer' | 'admin' | 'webhook';
}) {
  const db = requireDb();

  let targetOrder: typeof cashfreeOrders.$inferSelect | undefined;
  if (params.cashfreeOrderId) {
    [targetOrder] = await db
      .select()
      .from(cashfreeOrders)
      .where(eq(cashfreeOrders.cashfreeOrderId, params.cashfreeOrderId))
      .limit(1);
  } else if (params.vahanOrderId) {
    [targetOrder] = await db
      .select()
      .from(cashfreeOrders)
      .where(eq(cashfreeOrders.vahanOrderId, params.vahanOrderId))
      .orderBy(desc(cashfreeOrders.createdAt))
      .limit(1);
  }

  if (!targetOrder) {
    throw new NotFoundError('Cashfree payment order not found.');
  }

  if (params.actorRole === 'customer' && targetOrder.customerUid !== params.actorUid) {
    throw new ForbiddenError('You are not authorized to verify this payment order.');
  }

  const [remoteOrder, remotePayments] = await Promise.all([
    fetchCashfreeOrderRemote(targetOrder.cashfreeOrderId),
    fetchCashfreeOrderPaymentsRemote(targetOrder.cashfreeOrderId),
  ]);

  const gatewayOrderStatus = String(remoteOrder.order_status || 'ACTIVE').toUpperCase();
  const expectedAmount = Number(targetOrder.expectedAmount);

  // Persist all observed payment attempts idempotently
  let latestTxRow: typeof paymentTransactions.$inferSelect | null = null;
  let verifiedSuccessTx: typeof paymentTransactions.$inferSelect | null = null;
  let mismatchReason = '';

  for (const p of remotePayments) {
    const cfPaymentId = String(p.cf_payment_id || '').trim();
    if (!cfPaymentId) continue;

    const pStatus = String(p.payment_status || 'PENDING').toUpperCase();
    const paidAmount = Number(p.payment_amount ?? 0);
    const currency = String(p.payment_currency || 'INR').toUpperCase();

    let verificationStatus = 'PENDING';
    if (pStatus === 'SUCCESS') {
      if (currency !== 'INR') {
        verificationStatus = 'CURRENCY_MISMATCH';
        mismatchReason = `Expected INR currency, received ${currency}`;
      } else if (Math.abs(paidAmount - expectedAmount) > 0.01) {
        verificationStatus = 'AMOUNT_MISMATCH';
        mismatchReason = `Expected ₹${expectedAmount.toFixed(2)}, gateway reported ₹${paidAmount.toFixed(2)}`;
      } else if (gatewayOrderStatus === 'PAID') {
        verificationStatus = 'VERIFIED_PAID';
      } else {
        verificationStatus = 'VERIFIED_PAYMENT_RECEIVED';
      }
    } else if (pStatus === 'FAILED') {
      verificationStatus = 'FAILED';
    } else if (pStatus === 'USER_DROPPED') {
      verificationStatus = 'USER_DROPPED';
    } else if (pStatus === 'EXPIRED' || pStatus === 'CANCELLED') {
      verificationStatus = 'EXPIRED';
    }

    const [upserted] = await db
      .insert(paymentTransactions)
      .values({
        cashfreeOrderId: targetOrder.cashfreeOrderId,
        vahanOrderId: targetOrder.vahanOrderId,
        cfPaymentId,
        bankReference: String(p.bank_reference || ''),
        paymentMethod: extractMethodLabel(p),
        paidAmount: paidAmount.toFixed(2),
        currency,
        gatewayStatus: pStatus,
        verificationStatus,
        gatewayMessage: String(p.payment_message || '').slice(0, 300),
        rawSummary: {
          cf_payment_id: cfPaymentId,
          payment_status: pStatus,
          payment_amount: paidAmount,
          payment_currency: currency,
          bank_reference: p.bank_reference || '',
        },
        paymentTime: p.payment_time ? new Date(p.payment_time) : null,
        verifiedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: paymentTransactions.cfPaymentId,
        set: {
          gatewayStatus: pStatus,
          verificationStatus,
          bankReference: String(p.bank_reference || ''),
          gatewayMessage: String(p.payment_message || '').slice(0, 300),
          verifiedAt: new Date(),
          updatedAt: new Date(),
        },
      })
      .returning();

    latestTxRow = upserted;
    if (verificationStatus === 'VERIFIED_PAID') {
      verifiedSuccessTx = upserted;
    }
  }

  let nextPaymentStatus = targetOrder.paymentStatus;
  let nextReconciliation = targetOrder.reconciliationStatus;
  let failureReason = targetOrder.failureReason;

  if (mismatchReason) {
    nextPaymentStatus = 'MISMATCH_BLOCKED';
    nextReconciliation = 'MISMATCH_REVIEW';
    failureReason = mismatchReason;
  } else if (verifiedSuccessTx && gatewayOrderStatus === 'PAID') {
    nextPaymentStatus = 'PAID';
    nextReconciliation =
      targetOrder.reconciliationStatus === 'SERVICE_FULFILLED'
        ? 'SERVICE_FULFILLED'
        : 'ADMIN_APPROVED';
    failureReason = '';
  } else if (gatewayOrderStatus === 'EXPIRED' || gatewayOrderStatus === 'TERMINATED') {
    nextPaymentStatus = 'EXPIRED';
    failureReason = 'Cashfree order expired before payment completion.';
  } else if (latestTxRow?.verificationStatus === 'FAILED') {
    nextPaymentStatus = 'FAILED';
    failureReason = latestTxRow.gatewayMessage || 'Payment failed at gateway.';
  } else if (latestTxRow?.verificationStatus === 'USER_DROPPED') {
    nextPaymentStatus = 'USER_DROPPED';
    failureReason = 'Customer closed checkout before completing payment.';
  } else if (targetOrder.paymentStatus === 'CREATED') {
    nextPaymentStatus = 'PENDING';
  }

  const [updatedOrder] = await db
    .update(cashfreeOrders)
    .set({
      paymentStatus: nextPaymentStatus,
      gatewayOrderStatus,
      reconciliationStatus: nextReconciliation,
      failureReason,
      verifiedAt: nextPaymentStatus === 'PAID' ? new Date() : targetOrder.verifiedAt,
      updatedAt: new Date(),
    })
    .where(eq(cashfreeOrders.cashfreeOrderId, targetOrder.cashfreeOrderId))
    .returning();

  // Synchronize main portal orders / payments / partner_payments tables atomically when verified PAID
  if (nextPaymentStatus === 'PAID' && verifiedSuccessTx) {
    const cfRef = `CF${verifiedSuccessTx.cfPaymentId}`.slice(0, 40);
    if (targetOrder.paymentPurpose === 'partner_registration') {
      const paymentId = makeId('VJ-PPAY');
      await db
        .insert(partnerPayments)
        .values({
          paymentId,
          userId: targetOrder.customerUid,
          applicationRef: targetOrder.vahanOrderId,
          amount: Math.round(expectedAmount),
          paymentType: 'ONE_TIME_LIFETIME_REGISTRATION',
          paymentMethod: `Cashfree PG (${verifiedSuccessTx.paymentMethod})`,
          transactionId: cfRef,
          upiIdUsed: 'CASHFREE_PG',
          verificationStatus: 'paid',
          verifiedBy: 'cashfree_verified',
          verifiedAtIso: new Date().toISOString(),
        })
        .onConflictDoNothing();

      await db
        .update(partnerApplications)
        .set({
          paymentStatus: 'paid',
          applicationStatus: 'pending_admin_review',
          latestPaymentId: paymentId,
          latestUtr: cfRef,
          updatedAt: new Date(),
        })
        .where(eq(partnerApplications.userId, targetOrder.customerUid));
    } else {
      await db
        .update(orders)
        .set({
          status: 'approved',
          utr: cfRef,
          adminNote: `Verified via Cashfree Production (${verifiedSuccessTx.cfPaymentId})`,
          updatedAt: new Date(),
        })
        .where(eq(orders.orderId, targetOrder.vahanOrderId));

      await db
        .insert(payments)
        .values({
          paymentId: `PAY_${verifiedSuccessTx.cfPaymentId}`.slice(0, 64),
          orderId: targetOrder.vahanOrderId,
          userId: targetOrder.customerUid,
          amount: expectedAmount.toFixed(2),
          utr: cfRef,
          upiIdUsed: 'CASHFREE_PG',
          status: 'verified',
          verifiedBy: 'cashfree_verified',
        })
        .onConflictDoNothing();
    }
  }

  await writeAuditEntry({
    actorUid: params.actorUid,
    actorEmail: params.actorEmail || '',
    actorRole: params.actorRole,
    action: 'CASHFREE_PAYMENT_VERIFIED',
    targetType: 'cashfree_order',
    targetId: targetOrder.cashfreeOrderId,
    vahanOrderId: targetOrder.vahanOrderId,
    cashfreeOrderId: targetOrder.cashfreeOrderId,
    previousStatus: targetOrder.paymentStatus,
    newStatus: nextPaymentStatus,
    reason: failureReason || 'Server-side Cashfree verification completed',
  });

  return {
    order: serializeCfOrder(updatedOrder),
    transaction: (verifiedSuccessTx || latestTxRow) ? serializeTx((verifiedSuccessTx || latestTxRow)!) : null,
    verified: nextPaymentStatus === 'PAID',
    message:
      nextPaymentStatus === 'PAID'
        ? 'Payment verified successfully via Cashfree Production.'
        : failureReason || `Current payment status: ${nextPaymentStatus}.`,
  };
}

/**
 * Processes Cashfree Webhook with strict raw-body HMAC-SHA256 verification and event idempotency.
 */
export async function processCashfreeWebhook(params: {
  rawBody: string;
  signature: string;
  timestamp: string;
  parsedBody: Record<string, unknown>;
}) {
  const db = requireDb();
  const sigCheck = verifyCashfreeWebhookSignature({
    rawBody: params.rawBody,
    signature: params.signature,
    timestamp: params.timestamp,
  });

  const data = (params.parsedBody.data && typeof params.parsedBody.data === 'object'
    ? params.parsedBody.data
    : {}) as Record<string, unknown>;
  const orderObj = (data.order && typeof data.order === 'object' ? data.order : {}) as Record<string, unknown>;
  const paymentObj = (data.payment && typeof data.payment === 'object' ? data.payment : {}) as Record<string, unknown>;

  const cashfreeOrderId = String(orderObj.order_id || '');
  const cfPaymentId = String(paymentObj.cf_payment_id || '');
  const eventType = String(params.parsedBody.type || 'UNKNOWN');
  const eventHash = crypto
    .createHash('sha256')
    .update(`${eventType}|${cashfreeOrderId}|${cfPaymentId}|${params.timestamp}`)
    .digest('hex')
    .slice(0, 48);

  if (!sigCheck.valid) {
    try {
      await db
        .insert(webhookEvents)
        .values({
          eventKey: `invalid_${eventHash}_${Date.now()}`,
          cashfreeOrderId,
          cfPaymentId,
          eventType,
          webhookTimestamp: params.timestamp,
          signatureVerified: false,
          processingStatus: 'INVALID_SIGNATURE',
          processingNote: sigCheck.reason,
          payloadSummary: { eventType, cashfreeOrderId, cfPaymentId },
        })
        .onConflictDoNothing();
    } catch (auditErr) {
      logger.warn('Failed to persist invalid webhook audit row (still rejecting with 401)', {
        message: auditErr instanceof Error ? auditErr.message : String(auditErr),
      });
    }

    logger.warn('Rejected Cashfree webhook due to invalid signature', {
      reason: sigCheck.reason,
      eventType,
      cashfreeOrderId,
    });
    return { ok: false, status: 401, reason: sigCheck.reason };
  }

  // Idempotency check
  const existing = await db
    .select()
    .from(webhookEvents)
    .where(eq(webhookEvents.eventKey, eventHash))
    .limit(1);
  if (existing.length > 0) {
    return { ok: true, status: 200, duplicate: true };
  }

  await db.insert(webhookEvents).values({
    eventKey: eventHash,
    cashfreeOrderId,
    cfPaymentId,
    eventType,
    webhookTimestamp: params.timestamp,
    signatureVerified: true,
    processingStatus: 'RECEIVED',
    payloadSummary: { eventType, cashfreeOrderId, cfPaymentId },
  });

  if (!cashfreeOrderId || /TEST/i.test(eventType)) {
    await db
      .update(webhookEvents)
      .set({
        processingStatus: /TEST/i.test(eventType) ? 'PROCESSED_TEST' : 'MAPPING_MISSING',
        processingNote: /TEST/i.test(eventType)
          ? 'Cashfree dashboard test webhook signature verified.'
          : 'Missing order_id in webhook',
        processedAt: new Date(),
      })
      .where(eq(webhookEvents.eventKey, eventHash));
    return { ok: true, status: 200, duplicate: false };
  }

  try {
    const verification = await verifyCashfreeOrderOnServer({
      cashfreeOrderId,
      actorUid: 'cashfree-webhook',
      actorEmail: 'webhook@cashfree.com',
      actorRole: 'webhook',
    });

    // Automatically unlock RC/DL report in background when webhook confirms PAID
    if (
      verification.verified &&
      (verification.order.paymentPurpose === 'rc_report' ||
        verification.order.paymentPurpose === 'dl_report')
    ) {
      try {
        const [portalOrder] = await db
          .select()
          .from(orders)
          .where(eq(orders.orderId, verification.order.vahanOrderId))
          .limit(1);
        if (portalOrder && (portalOrder.serviceType === 'vehicle' || portalOrder.serviceType === 'dl')) {
          await unlockVerifiedReport({
            vahanOrderId: portalOrder.orderId,
            userId: portalOrder.userId,
            isAdmin: true,
            serviceType: portalOrder.serviceType,
            queryNumber: portalOrder.queryNumber,
            dob: portalOrder.dob || '',
          });
        }
      } catch (unlockErr) {
        logger.warn('Webhook auto-unlock deferred (customer return page will retry)', {
          vahanOrderId: verification.order.vahanOrderId,
          message: unlockErr instanceof Error ? unlockErr.message : String(unlockErr),
        });
      }
    }

    await db
      .update(webhookEvents)
      .set({ processingStatus: 'PROCESSED', processingNote: 'Verified against Cashfree PG API', processedAt: new Date() })
      .where(eq(webhookEvents.eventKey, eventHash));
  } catch (err) {
    await db
      .update(webhookEvents)
      .set({
        processingStatus: 'FAILED',
        processingNote: err instanceof Error ? err.message.slice(0, 300) : 'Webhook processing failed',
        processedAt: new Date(),
      })
      .where(eq(webhookEvents.eventKey, eventHash));
  }

  return { ok: true, status: 200, duplicate: false };
}

/**
 * Returns zero-PII aggregate counts of Cashfree webhook HMAC-SHA256 verification attempts.
 * Used by admin diagnostics to cross-check whether CASHFREE_CLIENT_SECRET already passed Cashfree's webhook signing.
 */
export async function getCashfreeWebhookVerificationSummary(): Promise<CashfreeWebhookVerificationSummary | null> {
  try {
    const db = requireDb();
    const recent = await db
      .select({
        eventType: webhookEvents.eventType,
        signatureVerified: webhookEvents.signatureVerified,
        receivedAt: webhookEvents.receivedAt,
      })
      .from(webhookEvents)
      .orderBy(desc(webhookEvents.receivedAt))
      .limit(100);

    let verifiedCount = 0;
    let invalidSignatureCount = 0;
    let lastVerifiedAtIso: string | null = null;
    for (const row of recent) {
      if (row.signatureVerified) {
        verifiedCount += 1;
        if (!lastVerifiedAtIso) {
          lastVerifiedAtIso = row.receivedAt.toISOString();
        }
      } else {
        invalidSignatureCount += 1;
      }
    }

    return {
      totalReceived: recent.length,
      verifiedCount,
      invalidSignatureCount,
      lastVerifiedAtIso,
      lastEventType: recent[0]?.eventType ?? null,
    };
  } catch {
    return null;
  }
}

/**
 * Unlocks full RC or DL report ONLY after server-verified PAID status in Supabase PostgreSQL.
 * Persists report JSON + uploads generated PDF to private Supabase Storage bucket when configured.
 */
export async function unlockVerifiedReport(params: {
  vahanOrderId: string;
  userId: string;
  isAdmin: boolean;
  serviceType: 'vehicle' | 'dl';
  queryNumber: string;
  dob?: string;
}) {
  const db = requireDb();

  // Check if report already unlocked (idempotent cache)
  const [existingReport] = await db
    .select()
    .from(reports)
    .where(eq(reports.orderId, params.vahanOrderId))
    .limit(1);
  if (existingReport) {
    if (!params.isAdmin && existingReport.userId !== params.userId) {
      throw new ForbiddenError('Report belongs to another account.');
    }
    return {
      unlocked: true,
      cachedFromDb: true,
      providerStatus: 'SUCCESS',
      report: serializeReport(existingReport),
    };
  }

  const [cfOrder] = await db
    .select()
    .from(cashfreeOrders)
    .where(eq(cashfreeOrders.vahanOrderId, params.vahanOrderId))
    .orderBy(desc(cashfreeOrders.createdAt))
    .limit(1);

  if (!cfOrder) {
    throw new NotFoundError('No verified payment order found for this report.');
  }
  if (!params.isAdmin && cfOrder.customerUid !== params.userId) {
    throw new ForbiddenError('Payment order belongs to another account.');
  }
  if (cfOrder.paymentStatus !== 'PAID') {
    throw new ConflictError(
      'Payment has not been verified as PAID yet. Please complete payment verification first.',
      'PAYMENT_NOT_VERIFIED',
    );
  }

  // Fetch full unmasked record from Way2API (reuses 30-min cache so Preview -> Unlock uses 1 credit!)
  let reportData: Record<string, string | number | boolean | null>;
  let providerRequestId = '';

  if (params.serviceType === 'vehicle') {
    const res = await lookupVehicleRecord(params.queryNumber, { actorUid: params.userId });
    if (!res.found || !res.record) {
      return {
        unlocked: false,
        providerStatus: res.providerStatus,
        message: res.message || 'Unable to retrieve vehicle RC record right now.',
      };
    }
    providerRequestId = res.requestId;
    reportData = res.record as unknown as Record<string, string | number | boolean | null>;
  } else {
    const normalizedDob = normalizeDobToWay2Api(params.dob || '');
    if (!normalizedDob) {
      throw new BadRequestError('Valid Date of Birth is required to unlock Driving Licence report.');
    }
    const res = await lookupDlRecord(params.queryNumber, normalizedDob, { actorUid: params.userId });
    if (!res.found || !res.record) {
      return {
        unlocked: false,
        providerStatus: res.providerStatus,
        message: res.message || 'Unable to retrieve Driving Licence record right now.',
      };
    }
    providerRequestId = res.requestId;
    reportData = res.record as unknown as Record<string, string | number | boolean | null>;
  }

  const [tx] = await db
    .select()
    .from(paymentTransactions)
    .where(eq(paymentTransactions.cashfreeOrderId, cfOrder.cashfreeOrderId))
    .orderBy(desc(paymentTransactions.createdAt))
    .limit(1);

  const reportId = makeId('RPT');
  const paymentReference = tx ? `CF${tx.cfPaymentId}` : cfOrder.cashfreeOrderId;
  const cfg = getEnvConfig();
  let storageBucket = '';
  let storagePath = '';

  // Upload generated PDF to private Supabase Storage bucket when configured
  if (cfg.supabase.configured) {
    try {
      const pdfBytes = await generateVerificationPdfBytes({
        reportId,
        orderId: params.vahanOrderId,
        serviceType: params.serviceType,
        queryNumber: params.queryNumber,
        mode: 'production',
        utr: paymentReference,
        reportData,
      });
      const bucket = params.serviceType === 'vehicle' ? 'rc-reports' : 'dl-reports';
      const objPath = buildStorageObjectPath(params.userId, `${params.serviceType}_${reportId}`, 'pdf');
      await uploadPrivateFile({
        bucket,
        objectPath: objPath,
        buffer: Buffer.from(pdfBytes),
        contentType: 'application/pdf',
      });
      storageBucket = bucket;
      storagePath = objPath;
    } catch (err) {
      logger.warn('Report PDF storage archival skipped (PDF still downloadable on demand)', {
        reportId,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const insertedReports = await db
    .insert(reports)
    .values({
      reportId,
      orderId: params.vahanOrderId,
      cashfreeOrderId: cfOrder.cashfreeOrderId,
      userId: cfOrder.customerUid,
      serviceType: params.serviceType,
      queryNumber: params.queryNumber,
      dob: params.dob || '',
      mode: 'production',
      status: 'unlocked',
      paymentReference,
      providerRequestId,
      storageBucket,
      storagePath,
      reportData,
      downloadCount: 0,
    })
    .onConflictDoNothing({ target: reports.orderId })
    .returning();

  let savedReport = insertedReports[0];
  if (!savedReport) {
    const [concurrent] = await db
      .select()
      .from(reports)
      .where(eq(reports.orderId, params.vahanOrderId))
      .limit(1);
    if (concurrent) {
      return {
        unlocked: true,
        cachedFromDb: true,
        providerStatus: 'SUCCESS',
        report: serializeReport(concurrent),
      };
    }
    throw new Error('Failed to persist unlocked report record.');
  }

  const [updatedCfOrder] = await db
    .update(cashfreeOrders)
    .set({ reconciliationStatus: 'SERVICE_FULFILLED', updatedAt: new Date() })
    .where(eq(cashfreeOrders.cashfreeOrderId, cfOrder.cashfreeOrderId))
    .returning();

  await db
    .update(orders)
    .set({ status: 'approved', reportId, updatedAt: new Date() })
    .where(eq(orders.orderId, params.vahanOrderId));

  return {
    unlocked: true,
    cachedFromDb: false,
    providerStatus: 'SUCCESS',
    report: serializeReport(savedReport),
    cashfreeOrder: serializeCfOrder(updatedCfOrder),
  };
}

export async function getCashfreeStatusForOrder(vahanOrderId: string, userId: string, isAdmin: boolean) {
  const db = requireDb();
  const [cfOrder] = await db
    .select()
    .from(cashfreeOrders)
    .where(eq(cashfreeOrders.vahanOrderId, vahanOrderId))
    .orderBy(desc(cashfreeOrders.createdAt))
    .limit(1);

  if (!cfOrder) {
    return { found: false, order: null, latestTransaction: null, unlockedReport: null };
  }
  if (!isAdmin && cfOrder.customerUid !== userId) {
    throw new ForbiddenError('Order belongs to another user.');
  }

  const [tx] = await db
    .select()
    .from(paymentTransactions)
    .where(eq(paymentTransactions.cashfreeOrderId, cfOrder.cashfreeOrderId))
    .orderBy(desc(paymentTransactions.createdAt))
    .limit(1);

  const [rep] = await db
    .select()
    .from(reports)
    .where(eq(reports.orderId, vahanOrderId))
    .limit(1);

  return {
    found: true,
    order: serializeCfOrder(cfOrder),
    latestTransaction: tx ? serializeTx(tx) : null,
    unlockedReport: rep ? serializeReport(rep) : null,
  };
}

export async function adminListCashfreeLedger(filters: {
  search?: string;
  paymentStatus?: string;
  reconciliationStatus?: string;
  purpose?: string;
  limit?: number;
  offset?: number;
}) {
  const db = requireDb();
  const conditions = [];
  if (filters.paymentStatus) conditions.push(eq(cashfreeOrders.paymentStatus, filters.paymentStatus));
  if (filters.reconciliationStatus)
    conditions.push(eq(cashfreeOrders.reconciliationStatus, filters.reconciliationStatus));
  if (filters.purpose) conditions.push(eq(cashfreeOrders.paymentPurpose, filters.purpose));
  if (filters.search?.trim()) {
    const q = `%${filters.search.trim()}%`;
    conditions.push(
      or(
        ilike(cashfreeOrders.vahanOrderId, q),
        ilike(cashfreeOrders.cashfreeOrderId, q),
        ilike(cashfreeOrders.customerEmail, q),
        ilike(cashfreeOrders.customerPhone, q),
      ),
    );
  }

  const limitNum = Math.min(200, Math.max(1, Number(filters.limit) || 50));
  const offsetNum = Math.max(0, Number(filters.offset) || 0);

  const rows = await db
    .select()
    .from(cashfreeOrders)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(cashfreeOrders.createdAt))
    .limit(limitNum)
    .offset(offsetNum);

  const allOrders = await db.select().from(cashfreeOrders).limit(500);
  const items = await Promise.all(
    rows.map(async (order) => {
      const [tx] = await db
        .select()
        .from(paymentTransactions)
        .where(eq(paymentTransactions.cashfreeOrderId, order.cashfreeOrderId))
        .orderBy(desc(paymentTransactions.createdAt))
        .limit(1);
      const [wh] = await db
        .select()
        .from(webhookEvents)
        .where(eq(webhookEvents.cashfreeOrderId, order.cashfreeOrderId))
        .orderBy(desc(webhookEvents.receivedAt))
        .limit(1);
      return {
        order: serializeCfOrder(order),
        latestTransaction: tx ? serializeTx(tx) : null,
        latestWebhookStatus: wh?.processingStatus || 'NONE',
      };
    }),
  );

  const verifiedPaid = allOrders.filter((o) => o.paymentStatus === 'PAID');
  return {
    items,
    total: allOrders.length,
    summary: {
      totalOrders: allOrders.length,
      verifiedPaidCount: verifiedPaid.length,
      pendingCount: allOrders.filter((o) => o.paymentStatus === 'CREATED' || o.paymentStatus === 'PENDING').length,
      failedCount: allOrders.filter((o) => o.paymentStatus === 'FAILED' || o.paymentStatus === 'USER_DROPPED').length,
      expiredCount: allOrders.filter((o) => o.paymentStatus === 'EXPIRED').length,
      pendingReconciliationCount: allOrders.filter((o) => o.reconciliationStatus === 'PENDING_ADMIN_APPROVAL').length,
      adminApprovedCount: allOrders.filter(
        (o) => o.reconciliationStatus === 'ADMIN_APPROVED' || o.reconciliationStatus === 'SERVICE_FULFILLED',
      ).length,
      verifiedVolumeInr: verifiedPaid.reduce((sum, o) => sum + Number(o.expectedAmount), 0),
    },
  };
}

export async function adminGetCashfreeDetails(cashfreeOrderId: string) {
  const db = requireDb();
  const [order] = await db
    .select()
    .from(cashfreeOrders)
    .where(eq(cashfreeOrders.cashfreeOrderId, cashfreeOrderId))
    .limit(1);
  if (!order) throw new NotFoundError('Cashfree order not found.');

  const [txs, whs, logs] = await Promise.all([
    db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.cashfreeOrderId, cashfreeOrderId))
      .orderBy(desc(paymentTransactions.createdAt)),
    db
      .select()
      .from(webhookEvents)
      .where(eq(webhookEvents.cashfreeOrderId, cashfreeOrderId))
      .orderBy(desc(webhookEvents.receivedAt)),
    db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.cashfreeOrderId, cashfreeOrderId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(50),
  ]);

  return {
    order: serializeCfOrder(order),
    latestTransaction: txs[0] ? serializeTx(txs[0]) : null,
    transactions: txs.map(serializeTx),
    webhookEvents: whs.map(serializeWebhook),
    auditLogs: logs.map(serializeAudit),
  };
}

export async function adminReconcileCashfree(params: {
  cashfreeOrderId: string;
  action: 'ADMIN_APPROVED' | 'SERVICE_FULFILLED' | 'ADMIN_REJECTED';
  note?: string;
  adminUid: string;
  adminEmail: string;
}) {
  const db = requireDb();
  const [existing] = await db
    .select()
    .from(cashfreeOrders)
    .where(eq(cashfreeOrders.cashfreeOrderId, params.cashfreeOrderId))
    .limit(1);
  if (!existing) throw new NotFoundError('Cashfree order not found.');

  const syncStatus = params.action === 'ADMIN_REJECTED' ? 'ADMIN_REJECTED' : 'ADMIN_APPROVED';
  const [updated] = await db
    .update(cashfreeOrders)
    .set({
      reconciliationStatus: params.action,
      syncStatus,
      updatedAt: new Date(),
    })
    .where(eq(cashfreeOrders.cashfreeOrderId, params.cashfreeOrderId))
    .returning();

  await writeAuditEntry({
    actorUid: params.adminUid,
    actorEmail: params.adminEmail,
    actorRole: 'admin',
    action: `CASHFREE_${params.action}`,
    targetType: 'cashfree_order',
    targetId: params.cashfreeOrderId,
    vahanOrderId: existing.vahanOrderId,
    cashfreeOrderId: params.cashfreeOrderId,
    previousStatus: existing.reconciliationStatus,
    newStatus: params.action,
    reason: params.note || '',
  });

  return { reconciled: true, order: serializeCfOrder(updated) };
}

let cachedCashfreeExpirySchemaReady = false;

async function hasCashfreeExpirySchema(): Promise<boolean> {
  if (cachedCashfreeExpirySchemaReady) return true;
  const sqlClient = getSqlClient();
  if (!sqlClient) return false;
  try {
    const rows = await sqlClient<{ column_name: string }[]>`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'cashfree_orders'
        AND column_name IN ('expires_at', 'failure_reason', 'payment_status', 'updated_at')
    `;
    if (rows.length === 4) {
      cachedCashfreeExpirySchemaReady = true;
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function expireStalePendingCashfreeOrders(): Promise<number> {
  const ready = await hasCashfreeExpirySchema();
  if (!ready) return 0;

  const db = requireDb();
  const now = new Date();
  const result = await db
    .update(cashfreeOrders)
    .set({
      paymentStatus: 'EXPIRED',
      failureReason: 'Order expired automatically after session window elapsed.',
      updatedAt: now,
    })
    .where(
      and(
        or(eq(cashfreeOrders.paymentStatus, 'CREATED'), eq(cashfreeOrders.paymentStatus, 'PENDING')),
        isNotNull(cashfreeOrders.expiresAt),
        lt(cashfreeOrders.expiresAt, now),
      ),
    )
    .returning({ id: cashfreeOrders.id });
  return result.length;
}

export { CashfreeGatewayError, serializeCfOrder, serializeReport };

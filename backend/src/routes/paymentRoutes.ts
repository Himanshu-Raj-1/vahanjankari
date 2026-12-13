import { Router, type Request } from 'express';
import { desc, eq } from 'drizzle-orm';
import {
  getCashfreePublicConfig,
  runCashfreeProductionDiagnostic,
  runCashfreeReadOnlyAuthProbe,
} from '../integrations/cashfree.js';
import { requireAdmin, requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { paymentApiLimiter, type RequestWithRawBody } from '../middleware/security.js';
import { getEnvConfig } from '../config/env.js';
import {
  cashfreeOrders,
  makeId,
  reports,
  requireDb,
  resolveServerPricingForUser,
} from '../repositories/portalRepository.js';
import {
  adminGetCashfreeDetails,
  adminListCashfreeLedger,
  adminReconcileCashfree,
  CashfreeGatewayError,
  createOrReuseCashfreeOrder,
  getCashfreeStatusForOrder,
  getCashfreeWebhookVerificationSummary,
  processCashfreeWebhook,
  serializeCfOrder,
  serializeReport,
  unlockVerifiedReport,
  verifyCashfreeOrderOnServer,
} from '../services/cashfreeService.js';
import { asyncHandler, BadRequestError, ForbiddenError, NotFoundError } from '../utils/errors.js';
import {
  createCashfreeOrderSchema,
  unlockReportSchema,
  validateOrderSchema,
  verifyCashfreeOrderSchema,
} from '../validators/schemas.js';

export const paymentRouter = Router();

// Server-side order validation & authoritative pricing (RC & DL ONLY)
paymentRouter.post(
  '/orders/validate',
  paymentApiLimiter,
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const parsed = validateOrderSchema.parse(req.body);
    const pricing = await resolveServerPricingForUser(authUser.id);

    res.json({
      orderId: makeId('VJ'),
      expectedAmount: pricing.reportPrice,
      accountRole: pricing.accountRole,
      partnerId: pricing.partnerId,
      mode: 'production',
      userId: authUser.id,
      serviceType: parsed.serviceType,
    });
  }),
);

// Public safe Cashfree Production config (ZERO secrets)
paymentRouter.get(
  '/payments/cashfree/config',
  asyncHandler(async (_req, res) => {
    res.json(getCashfreePublicConfig());
  }),
);

function extractRequestOrigin(req: Request): string | undefined {
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  if (!rawHost || /^localhost(?::|$)|^127\.0\.0\.1(?::|$)/i.test(rawHost)) {
    return undefined;
  }
  const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const proto = rawProto === 'http' ? 'http' : 'https';
  return `${proto}://${rawHost}`;
}

// Create or reuse Cashfree Production Payment Session
paymentRouter.post(
  '/payments/cashfree/orders',
  paymentApiLimiter,
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const parsed = createCashfreeOrderSchema.parse(req.body);
    try {
      const result = await createOrReuseCashfreeOrder({
        userId: authUser.id,
        userEmail: authUser.email,
        userName: parsed.customerName || authUser.displayName,
        userPhone: parsed.customerPhone || authUser.phoneNumber,
        vahanOrderId: parsed.vahanOrderId,
        purpose: parsed.purpose,
        description: parsed.description,
        forceNewAttempt: parsed.forceNewAttempt,
        requestOrigin: extractRequestOrigin(req),
      });
      res.status(200).json(result);
    } catch (err) {
      if (err instanceof CashfreeGatewayError) {
        const cfg = getEnvConfig().cashfree;
        const statusCode = err.httpStatus === 401 || err.httpStatus === 403 ? 424 : 400;
        const diagHint =
          err.httpStatus === 401
            ? cfg.hygiene.suspectedIssue === 'SANDBOX_CREDENTIALS_IN_PRODUCTION'
              ? 'Sandbox API keys detected while targeting Production. Use Payment Gateway Production keys.'
              : cfg.hygiene.suspectedIssue === 'CREDENTIALS_APPEAR_SWAPPED'
                ? 'CASHFREE_CLIENT_ID and CASHFREE_CLIENT_SECRET appear to be swapped.'
                : `Cashfree Production API rejected authentication (${err.cfCode}: ${err.cfMessage}).`
            : err.cfMessage;

        res.status(statusCode).json({
          error: 'CASHFREE_ORDER_CREATE_FAILED',
          message: err.cashfreeRequestId
            ? `${diagHint} [Cashfree Request ID: ${err.cashfreeRequestId}]`
            : diagHint,
          cashfreeError: {
            httpStatus: err.httpStatus,
            code: err.cfCode,
            type: err.cfType,
            message: err.cfMessage,
            requestId: err.cashfreeRequestId,
            amzCfId: err.cashfreeAmzCfId,
            correlationId: err.correlationId,
            environment: 'PRODUCTION',
            apiHostname: 'api.cashfree.com',
            apiVersion: err.apiVersion || cfg.apiVersion,
            endpoint: err.endpoint,
            suspectedIssue: cfg.hygiene.suspectedIssue,
          },
        });
        return;
      }
      throw err;
    }
  }),
);

// Server-side Cashfree Production order + payment verification
paymentRouter.post(
  '/payments/cashfree/orders/:vahanOrderId/verify',
  paymentApiLimiter,
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const parsed = verifyCashfreeOrderSchema.parse(req.body || {});
    const vahanOrderId = String(req.params.vahanOrderId || '').trim();
    const result = await verifyCashfreeOrderOnServer({
      vahanOrderId,
      cashfreeOrderId: parsed.cashfreeOrderId,
      actorUid: authUser.id,
      actorEmail: authUser.email,
      actorRole: authUser.isAdmin ? 'admin' : 'customer',
    });
    res.json(result);
  }),
);

// Fetch Cashfree order status & unlocked report
paymentRouter.get(
  '/payments/cashfree/orders/:vahanOrderId/status',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const vahanOrderId = String(req.params.vahanOrderId || '').trim();
    const result = await getCashfreeStatusForOrder(vahanOrderId, authUser.id, authUser.isAdmin);
    res.json(result);
  }),
);

// Unlock verified RC/DL report after server-confirmed PAID status
paymentRouter.post(
  '/payments/cashfree/orders/:vahanOrderId/unlock-report',
  paymentApiLimiter,
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const parsed = unlockReportSchema.parse(req.body);
    const vahanOrderId = String(req.params.vahanOrderId || '').trim();
    const result = await unlockVerifiedReport({
      vahanOrderId,
      userId: authUser.id,
      isAdmin: authUser.isAdmin,
      serviceType: parsed.serviceType,
      queryNumber: parsed.queryNumber,
      dob: parsed.dob,
    });
    res.json(result);
  }),
);

paymentRouter.get(
  '/payments/cashfree/orders/:vahanOrderId/report',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const vahanOrderId = String(req.params.vahanOrderId || '').trim();
    const [rep] = await db.select().from(reports).where(eq(reports.orderId, vahanOrderId)).limit(1);
    if (!rep) {
      res.json({ found: false, report: null });
      return;
    }
    if (!authUser.isAdmin && rep.userId !== authUser.id) {
      throw new ForbiddenError('Report belongs to another account.');
    }
    res.json({ found: true, report: serializeReport(rep) });
  }),
);

paymentRouter.get(
  '/payments/cashfree/my-reports',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const rows = await db
      .select()
      .from(reports)
      .where(eq(reports.userId, authUser.id))
      .orderBy(desc(reports.generatedAt))
      .limit(100);
    res.json({ reports: rows.map(serializeReport) });
  }),
);

paymentRouter.post(
  '/payments/cashfree/reports/:reportId/download',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const reportId = String(req.params.reportId || '').trim();
    const [rep] = await db.select().from(reports).where(eq(reports.reportId, reportId)).limit(1);
    if (!rep) throw new NotFoundError('Report not found.');
    if (!authUser.isAdmin && rep.userId !== authUser.id) {
      throw new ForbiddenError('You are not authorized to download this report.');
    }
    const [updated] = await db
      .update(reports)
      .set({ downloadCount: rep.downloadCount + 1, updatedAt: new Date() })
      .where(eq(reports.reportId, reportId))
      .returning();
    res.json({ updated: true, report: serializeReport(updated) });
  }),
);

// Compatibility route for frontend sync marker (now PostgreSQL-native)
paymentRouter.post(
  '/payments/cashfree/orders/:vahanOrderId/firestore-sync',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const cashfreeOrderId = String((req.body as Record<string, unknown>)?.cashfreeOrderId || '').trim();
    if (!cashfreeOrderId) throw new BadRequestError('cashfreeOrderId is required.');

    const [existing] = await db
      .select()
      .from(cashfreeOrders)
      .where(eq(cashfreeOrders.cashfreeOrderId, cashfreeOrderId))
      .limit(1);
    if (!existing) throw new NotFoundError('Cashfree order not found.');
    if (!authUser.isAdmin && existing.customerUid !== authUser.id) {
      throw new ForbiddenError('Order belongs to another user.');
    }
    const [updated] = await db
      .update(cashfreeOrders)
      .set({ syncStatus: 'SUBMITTED_PENDING_ADMIN', updatedAt: new Date() })
      .where(eq(cashfreeOrders.cashfreeOrderId, cashfreeOrderId))
      .returning();
    res.json({ synced: true, order: serializeCfOrder(updated) });
  }),
);

// Cashfree Webhook receiver (strict raw-body HMAC-SHA256 + timestamp replay validation)
paymentRouter.post(
  '/webhooks/cashfree',
  asyncHandler(async (req, res) => {
    const rawBody = (req as RequestWithRawBody).rawBody || JSON.stringify(req.body || {});
    const signature = String(req.headers['x-webhook-signature'] || '');
    const timestamp = String(req.headers['x-webhook-timestamp'] || '');
    const result = await processCashfreeWebhook({
      rawBody,
      signature,
      timestamp,
      parsedBody: (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>,
    });

    if (!result.ok) {
      res.status(result.status).json({ error: 'INVALID_WEBHOOK_SIGNATURE', message: result.reason });
      return;
    }
    res.status(200).json({ received: true, duplicate: Boolean(result.duplicate) });
  }),
);

// ============================================================================
// Admin Cashfree Ledger, Verification, Reconciliation, CSV Export & Diagnostic
// ============================================================================

paymentRouter.get(
  '/admin/cashfree/transactions',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const q = req.query as Record<string, string | undefined>;
    const result = await adminListCashfreeLedger({
      search: q.search,
      paymentStatus: q.paymentStatus,
      reconciliationStatus: q.reconciliationStatus,
      purpose: q.purpose,
      limit: q.limit ? Number(q.limit) : undefined,
      offset: q.offset ? Number(q.offset) : undefined,
    });
    res.json(result);
  }),
);

paymentRouter.get(
  '/admin/cashfree/orders/:cashfreeOrderId',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const details = await adminGetCashfreeDetails(String(req.params.cashfreeOrderId || ''));
    res.json(details);
  }),
);

paymentRouter.post(
  '/admin/cashfree/orders/:cashfreeOrderId/verify',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const result = await verifyCashfreeOrderOnServer({
      cashfreeOrderId: String(req.params.cashfreeOrderId || ''),
      actorUid: authUser.id,
      actorEmail: authUser.email,
      actorRole: 'admin',
    });
    res.json(result);
  }),
);

paymentRouter.post(
  '/admin/cashfree/reconcile',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const body = req.body as Record<string, unknown>;
    const action = String(body.action || '');
    if (!['ADMIN_APPROVED', 'SERVICE_FULFILLED', 'ADMIN_REJECTED'].includes(action)) {
      throw new BadRequestError('Invalid reconciliation action.');
    }
    const result = await adminReconcileCashfree({
      cashfreeOrderId: String(body.cashfreeOrderId || ''),
      action: action as 'ADMIN_APPROVED' | 'SERVICE_FULFILLED' | 'ADMIN_REJECTED',
      note: typeof body.note === 'string' ? body.note : '',
      adminUid: authUser.id,
      adminEmail: authUser.email,
    });
    res.json(result);
  }),
);

paymentRouter.get(
  '/admin/cashfree/export.csv',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const q = req.query as Record<string, string | undefined>;
    const ledger = await adminListCashfreeLedger({
      search: q.search,
      paymentStatus: q.paymentStatus,
      reconciliationStatus: q.reconciliationStatus,
      purpose: q.purpose,
      limit: 500,
    });

    const escapeCsv = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const header = [
      'VahanOrderId',
      'CashfreeOrderId',
      'Purpose',
      'AmountINR',
      'PaymentStatus',
      'ReconciliationStatus',
      'CustomerEmail',
      'CfPaymentId',
      'BankRef',
      'CreatedAt',
    ].join(',');

    const lines = ledger.items.map(({ order, latestTransaction }) =>
      [
        order.vahanOrderId,
        order.cashfreeOrderId,
        order.paymentPurpose,
        order.expectedAmount,
        order.paymentStatus,
        order.reconciliationStatus,
        order.customerEmail,
        latestTransaction?.cfPaymentId || '',
        latestTransaction?.bankReference || '',
        order.createdAtIso,
      ]
        .map(escapeCsv)
        .join(','),
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="vahanjankari-cashfree-ledger.csv"');
    res.send([header, ...lines].join('\n'));
  }),
);

paymentRouter.get(
  '/admin/cashfree/auth-diagnostic',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const webhookSummary = await getCashfreeWebhookVerificationSummary();
    const result = await runCashfreeReadOnlyAuthProbe(webhookSummary);
    res.json(result);
  }),
);

paymentRouter.post(
  '/admin/cashfree/diagnostic-create-order',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const webhookSummary = await getCashfreeWebhookVerificationSummary();
    const result = await runCashfreeProductionDiagnostic(
      authUser.id,
      extractRequestOrigin(req),
      webhookSummary,
    );
    res.json(result);
  }),
);

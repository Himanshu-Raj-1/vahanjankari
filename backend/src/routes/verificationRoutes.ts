import { Router } from 'express';
import { eq } from 'drizzle-orm';
import {
  buildDlPreview,
  buildVehiclePreview,
  getWay2ApiDiagnostics,
  lookupDlRecord,
  lookupVehicleRecord,
  Way2ApiError,
} from '../integrations/way2api.js';
import { createSignedPrivateUrl } from '../integrations/storage.js';
import { optionalAuth, requireAdmin, requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { verificationApiLimiter } from '../middleware/security.js';
import { reports, requireDb } from '../repositories/portalRepository.js';
import { generateVerificationPdfBytes, sendPdfResponse } from '../services/pdfService.js';
import {
  checkQuotaAllowed,
  getCheckQuotaStatus,
  hashQueryValue,
  recordSuccessfulFreeCheck,
} from '../services/checkQuotaService.js';
import { asyncHandler, BadRequestError, ForbiddenError, NotFoundError } from '../utils/errors.js';
import {
  dlSearchSchema,
  normalizeDobToWay2Api,
  serviceTypeSchema,
  vehicleSearchSchema,
} from '../validators/schemas.js';

export const verificationRouter = Router();

// Check current shared RC + DL free check quota (sets signed HttpOnly guest cookie if missing)
verificationRouter.get(
  '/check-quota',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser;
    const quota = await getCheckQuotaStatus({ req, res, authUser });
    res.status(200).json(quota);
  }),
);

// Public/Authenticated masked RC preview lookup via Way2API (quota-enforced before upstream call)
verificationRouter.post(
  '/vehicle/search',
  verificationApiLimiter,
  optionalAuth,
  asyncHandler(async (req, res) => {
    const parsed = vehicleSearchSchema.parse(req.body);
    const authUser = (req as AuthenticatedRequest).authUser;
    const actorUid = authUser?.id || 'anonymous';

    const gate = await checkQuotaAllowed({ req, res, authUser });
    if (!gate.allowed) {
      res.status(gate.httpStatus || 403).json({
        found: false,
        error: gate.code,
        code: gate.code,
        message: gate.message,
        quota: gate.quota,
      });
      return;
    }

    try {
      const result = await lookupVehicleRecord(parsed.registrationNumber, { actorUid });
      if (!result.found || !result.record || result.providerStatus === 'PENDING') {
        res.status(200).json({
          found: false,
          mode: result.mode,
          providerStatus: result.providerStatus,
          charged: result.charged,
          cached: result.cached,
          deduplicated: result.deduplicated,
          requestId: result.requestId,
          message: result.message,
          quota: gate.quota,
        });
        return;
      }

      const usage = await recordSuccessfulFreeCheck({
        req,
        res,
        authUser,
        serviceType: 'vehicle',
        queryHash: hashQueryValue('vehicle', parsed.registrationNumber),
      });
      if (!usage.allowed) {
        res.status(usage.httpStatus || 403).json({
          found: false,
          error: usage.code,
          code: usage.code,
          message: usage.message,
          quota: usage.quota,
        });
        return;
      }

      res.status(200).json({
        found: true,
        mode: result.mode,
        providerStatus: result.providerStatus,
        charged: result.charged,
        cached: result.cached,
        deduplicated: result.deduplicated,
        requestId: result.requestId,
        preview: buildVehiclePreview(result.record),
        quota: usage.quota,
      });
    } catch (err) {
      if (err instanceof Way2ApiError) {
        res.status(err.clientHttpStatus).json({
          error: err.code,
          message: err.publicMessage,
          providerStatus: 'ERROR',
          charged: err.charged,
          requestId: err.correlationId,
          quota: gate.quota,
        });
        return;
      }
      throw err;
    }
  }),
);

// Public/Authenticated masked DL preview lookup via Way2API (quota-enforced before upstream call)
verificationRouter.post(
  '/dl/search',
  verificationApiLimiter,
  optionalAuth,
  asyncHandler(async (req, res) => {
    const parsed = dlSearchSchema.parse(req.body);
    const dobFormatted = normalizeDobToWay2Api(parsed.dob)!;
    const authUser = (req as AuthenticatedRequest).authUser;
    const actorUid = authUser?.id || 'anonymous';

    const gate = await checkQuotaAllowed({ req, res, authUser });
    if (!gate.allowed) {
      res.status(gate.httpStatus || 403).json({
        found: false,
        error: gate.code,
        code: gate.code,
        message: gate.message,
        quota: gate.quota,
      });
      return;
    }

    try {
      const result = await lookupDlRecord(parsed.licenceNumber, dobFormatted, { actorUid });
      if (!result.found || !result.record || result.providerStatus === 'PENDING') {
        res.status(200).json({
          found: false,
          mode: result.mode,
          providerStatus: result.providerStatus,
          charged: result.charged,
          cached: result.cached,
          deduplicated: result.deduplicated,
          requestId: result.requestId,
          message: result.message,
          quota: gate.quota,
        });
        return;
      }

      const usage = await recordSuccessfulFreeCheck({
        req,
        res,
        authUser,
        serviceType: 'dl',
        queryHash: hashQueryValue('dl', parsed.licenceNumber),
      });
      if (!usage.allowed) {
        res.status(usage.httpStatus || 403).json({
          found: false,
          error: usage.code,
          code: usage.code,
          message: usage.message,
          quota: usage.quota,
        });
        return;
      }

      res.status(200).json({
        found: true,
        mode: result.mode,
        providerStatus: result.providerStatus,
        charged: result.charged,
        cached: result.cached,
        deduplicated: result.deduplicated,
        requestId: result.requestId,
        preview: buildDlPreview(result.record),
        quota: usage.quota,
      });
    } catch (err) {
      if (err instanceof Way2ApiError) {
        res.status(err.clientHttpStatus).json({
          error: err.code,
          message: err.publicMessage,
          providerStatus: 'ERROR',
          charged: err.charged,
          requestId: err.correlationId,
          quota: gate.quota,
        });
        return;
      }
      throw err;
    }
  }),
);

// Authenticated PDF generation for unlocked RC/DL reports
verificationRouter.post(
  '/reports/generate-pdf',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const body = req.body as Record<string, unknown>;
    const serviceType = serviceTypeSchema.parse(body.serviceType);
    const reportId = String(body.reportId || 'RPT').slice(0, 64);
    const orderId = String(body.orderId || 'ORD').slice(0, 64);
    const queryNumber = String(body.queryNumber || '').slice(0, 32);
    if (!queryNumber) {
      throw new BadRequestError('queryNumber is required to generate PDF report.');
    }

    let trustedReportData: Record<string, string | number | boolean | null> =
      body.reportData && typeof body.reportData === 'object'
        ? (body.reportData as Record<string, string | number | boolean | null>)
        : {};
    let trustedQueryNumber = queryNumber;
    let trustedUtr = typeof body.utr === 'string' ? body.utr : undefined;
    let trustedGeneratedAt = typeof body.generatedAtIso === 'string' ? body.generatedAtIso : undefined;

    try {
      const db = requireDb();
      const [stored] = await db.select().from(reports).where(eq(reports.reportId, reportId)).limit(1);
      if (stored) {
        if (!authUser.isAdmin && (stored.userId !== authUser.id || stored.status !== 'unlocked')) {
          throw new ForbiddenError('You do not have access to this report.');
        }
        trustedQueryNumber = stored.queryNumber;
        trustedUtr = stored.paymentReference || trustedUtr;
        trustedGeneratedAt = stored.generatedAt.toISOString();
        if (stored.reportData && typeof stored.reportData === 'object') {
          trustedReportData = stored.reportData as Record<string, string | number | boolean | null>;
        }
      }
    } catch (err) {
      if (err instanceof ForbiddenError) throw err;
      // Ignore DB unavailable in non-DB environments
    }

    const pdfBytes = await generateVerificationPdfBytes({
      reportId,
      orderId,
      serviceType,
      queryNumber: trustedQueryNumber,
      mode: body.mode === 'demo' ? 'demo' : 'production',
      utr: trustedUtr,
      generatedAtIso: trustedGeneratedAt,
      reportData: trustedReportData,
    });

    const filename = `VahanJankari_${serviceType.toUpperCase()}_${trustedQueryNumber.replace(/[^A-Z0-9]/gi, '')}_${reportId.replace(/[^A-Z0-9-]/gi, '')}.pdf`;
    sendPdfResponse(res, filename, pdfBytes);
  }),
);

// Short-lived signed URL for archived RC/DL PDF in Supabase private storage
verificationRouter.get(
  '/reports/:reportId/signed-url',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const reportId = String(req.params.reportId || '');
    const [rep] = await db.select().from(reports).where(eq(reports.reportId, reportId)).limit(1);
    if (!rep) throw new NotFoundError('Report not found.');
    if (!authUser.isAdmin && rep.userId !== authUser.id) {
      throw new ForbiddenError('You do not have access to this report.');
    }
    if (!rep.storageBucket || !rep.storagePath) {
      throw new NotFoundError('Archived PDF is not stored in cloud storage for this report.');
    }
    const signedUrl = await createSignedPrivateUrl(
      rep.storageBucket as 'rc-reports' | 'dl-reports',
      rep.storagePath,
    );
    res.json({ signedUrl, expiresInSeconds: 300 });
  }),
);

// Admin: fetch full unmasked RC/DL record directly from Way2API
verificationRouter.post(
  '/admin/fetch-full-record',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const body = req.body as Record<string, unknown>;
    const serviceType = serviceTypeSchema.parse(body.serviceType);
    const queryNumber = String(body.queryNumber || '').trim();
    const forceRefresh = Boolean(body.forceRefresh);

    if (serviceType === 'vehicle') {
      const parsed = vehicleSearchSchema.parse({ registrationNumber: queryNumber });
      const result = await lookupVehicleRecord(parsed.registrationNumber, {
        actorUid: authUser.id,
        forceRefresh,
      });
      res.json({
        found: result.found,
        mode: result.mode,
        providerStatus: result.providerStatus,
        charged: result.charged,
        cached: result.cached,
        requestId: result.requestId,
        message: result.message,
        reportData: result.record,
      });
      return;
    }

    const parsed = dlSearchSchema.parse({ licenceNumber: queryNumber, dob: String(body.dob || '') });
    const dobFormatted = normalizeDobToWay2Api(parsed.dob)!;
    const result = await lookupDlRecord(parsed.licenceNumber, dobFormatted, {
      actorUid: authUser.id,
      forceRefresh,
    });
    res.json({
      found: result.found,
      mode: result.mode,
      providerStatus: result.providerStatus,
      charged: result.charged,
      cached: result.cached,
      requestId: result.requestId,
      message: result.message,
      reportData: result.record,
    });
  }),
);

// Admin: Way2API health and billing diagnostics
verificationRouter.get(
  '/admin/health',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    res.json(getWay2ApiDiagnostics());
  }),
);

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
import { asyncHandler, BadRequestError, ForbiddenError, NotFoundError } from '../utils/errors.js';
import {
  dlSearchSchema,
  normalizeDobToWay2Api,
  serviceTypeSchema,
  vehicleSearchSchema,
} from '../validators/schemas.js';

export const verificationRouter = Router();

// Public/Authenticated masked RC preview lookup via Way2API
verificationRouter.post(
  '/vehicle/search',
  verificationApiLimiter,
  optionalAuth,
  asyncHandler(async (req, res) => {
    const parsed = vehicleSearchSchema.parse(req.body);
    const actorUid = (req as AuthenticatedRequest).authUser?.id || 'anonymous';
    try {
      const result = await lookupVehicleRecord(parsed.registrationNumber, { actorUid });
      if (!result.found || !result.record) {
        res.status(200).json({
          found: false,
          mode: result.mode,
          providerStatus: result.providerStatus,
          charged: result.charged,
          cached: result.cached,
          deduplicated: result.deduplicated,
          requestId: result.requestId,
          message: result.message,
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
      });
    } catch (err) {
      if (err instanceof Way2ApiError) {
        res.status(err.clientHttpStatus).json({
          error: err.code,
          message: err.publicMessage,
          providerStatus: 'ERROR',
          charged: err.charged,
          requestId: err.correlationId,
        });
        return;
      }
      throw err;
    }
  }),
);

// Public/Authenticated masked DL preview lookup via Way2API
verificationRouter.post(
  '/dl/search',
  verificationApiLimiter,
  optionalAuth,
  asyncHandler(async (req, res) => {
    const parsed = dlSearchSchema.parse(req.body);
    const dobFormatted = normalizeDobToWay2Api(parsed.dob)!;
    const actorUid = (req as AuthenticatedRequest).authUser?.id || 'anonymous';

    try {
      const result = await lookupDlRecord(parsed.licenceNumber, dobFormatted, { actorUid });
      if (!result.found || !result.record) {
        res.status(200).json({
          found: false,
          mode: result.mode,
          providerStatus: result.providerStatus,
          charged: result.charged,
          cached: result.cached,
          deduplicated: result.deduplicated,
          requestId: result.requestId,
          message: result.message,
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
      });
    } catch (err) {
      if (err instanceof Way2ApiError) {
        res.status(err.clientHttpStatus).json({
          error: err.code,
          message: err.publicMessage,
          providerStatus: 'ERROR',
          charged: err.charged,
          requestId: err.correlationId,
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
    const body = req.body as Record<string, unknown>;
    const serviceType = serviceTypeSchema.parse(body.serviceType);
    const reportId = String(body.reportId || 'RPT').slice(0, 64);
    const orderId = String(body.orderId || 'ORD').slice(0, 64);
    const queryNumber = String(body.queryNumber || '').slice(0, 32);
    if (!queryNumber) {
      throw new BadRequestError('queryNumber is required to generate PDF report.');
    }

    const pdfBytes = await generateVerificationPdfBytes({
      reportId,
      orderId,
      serviceType,
      queryNumber,
      mode: body.mode === 'demo' ? 'demo' : 'production',
      utr: typeof body.utr === 'string' ? body.utr : undefined,
      generatedAtIso: typeof body.generatedAtIso === 'string' ? body.generatedAtIso : undefined,
      reportData:
        body.reportData && typeof body.reportData === 'object'
          ? (body.reportData as Record<string, string | number | boolean | null>)
          : {},
    });

    const filename = `VahanJankari_${serviceType.toUpperCase()}_${queryNumber.replace(/[^A-Z0-9]/gi, '')}_${reportId.replace(/[^A-Z0-9-]/gi, '')}.pdf`;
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

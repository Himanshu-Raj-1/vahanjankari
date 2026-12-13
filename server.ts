import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import {
  adminCashfreeReconcileSchema,
  adminFetchFeeStatusSchema,
  adminPartnerSyncSchema,
  bbpsCalculateFeeSchema,
  bbpsFetchFeeInitiateSchema,
  bbpsPaySchema,
  bbpsReceiptPdfSchema,
  bbpsStatusSchema,
  bbpsValidateSchema,
  cashfreeCreateOrderSchema,
  cashfreeFirestoreSyncSchema,
  cashfreeVerifyOrderSchema,
  contactInquirySchema,
  dlSearchSchema,
  fastagSearchSchema,
  orderValidateSchema,
  partnerDocUploadSchema,
  partnerReceiptPdfSchema,
  partnerRegisterSyncSchema,
  partnerResolveLoginSchema,
  pdfReportRequestSchema,
  rolePricingUpdateSchema,
  serviceFeeConfigUpdateSchema,
  vehicleSearchSchema,
} from './server/validators.ts';
import { optionalAuth, requireAdmin, requireAuth } from './server/authMiddleware.ts';
import {
  buildDlPreview,
  buildVehiclePreview,
  getApiHealthDiagnostics,
  getPortalMode,
  lookupFullDlRecord,
  lookupFullVehicleRecord,
  Way2ApiUpstreamError,
} from './server/externalApiService.ts';
import {
  buildEchallanPreview,
  buildFastagPreview,
  ECHALLAN_SERVICE_FEE_INR,
  FASTAG_SERVICE_FEE_INR,
  getEchallanFastagHealth,
  lookupFullEchallanRecord,
  lookupFullFastagRecord,
} from './server/echallanFastagService.ts';
import {
  adminSyncAllBbpsReferenceData,
  adminSyncMissingBbpsDetails,
  adminSyncSingleBbpsBiller,
  checkBbpsTransactionStatus,
  executeBbpsPayment,
  getKwikApiDiagnostics,
  getPermanentBbpsCacheSnapshot,
  getStoredBbpsBillers,
  getStoredBbpsCategories,
  getStoredBbpsOperatorDetails,
  hydratePermanentBbpsCacheFromDb,
  validateBbpsBill,
} from './server/kwikapiBbpsService.ts';
import {
  streamBbpsReceiptPdf,
  streamPartnerPaymentReceiptPdf,
  streamVerificationPdf,
} from './server/pdfReportService.ts';
import {
  adminSyncPartnerRegistry,
  getAuthorizedPartnerDocument,
  getPartnerRegistryByUid,
  getRolePricingConfig,
  isPartnerActiveAndApproved,
  resolvePartnerLoginEmail,
  savePartnerDocument,
  updateRolePricingConfig,
  upsertPartnerRegistryFromApplicant,
} from './server/partnerService.ts';
import {
  buildRobotsTxt,
  buildSitemapXml,
  injectServerSeoHead,
  resolveSiteOrigin,
  syncServerSeoStore,
} from './server/seoService.ts';

import {
  adminUpdateFetchOrderStatus,
  buildBbpsEchallanReportData,
  calculateServerBbpsPaymentQuote,
  getCachedBbpsEchallanSnapshot,
  getEchallanReportPrice,
  getFetchingFeeForCategory,
  getServiceFeeConfig,
  initiateFetchFeeOrder,
  saveCachedBbpsEchallanSnapshot,
  updateServerPaymentQuoteLifecycle,
  updateServiceFeeConfig,
  verifyFetchFeeEntitlement,
} from './server/serviceFeeConfig.ts';
import {
  cashfreePaymentService,
  getCashfreeEnvDiagnostics,
  getCashfreePublicConfig,
  probeCashfreeApiConnectivity,
} from './server/cashfreeService.ts';
import { CashfreeApiError, cashfreeClient } from './server/cashfreeClient.ts';
import { checkPostgresHealth } from './server/db/postgres.ts';
import { runPostgresMigrations } from './server/db/migrations.ts';
import {
  buildMissingEnvError,
  getAppUrl,
  getCashfreeEnvConfig,
  getKwikApiEnvConfig,
  getMissingRequiredEnvKeys,
  getVahanEnvConfig,
  isDatabaseConfigured,
} from './api/_env.ts';

if (!process.env.VERCEL) {
  try {
    dotenv.config();
  } catch {
    // Ignore missing local .env file
  }
}

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';
const isVercel = Boolean(process.env.VERCEL);

export const app = express();
app.set('trust proxy', 1);

  // Strict CORS configuration (allows same-origin custom domains + allowlisted origins; never wildcard)
  const allowedOrigins = new Set<string>([
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ]);
  for (const envUrl of [process.env.APP_URL, process.env.SITE_URL, process.env.PUBLIC_APP_URL]) {
    if (!envUrl) continue;
    try {
      allowedOrigins.add(new URL(envUrl).origin);
    } catch {
      // Ignore malformed URL env
    }
  }

  app.use((req, res, next) => {
    const requestHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        try {
          const originHost = new URL(origin).host.toLowerCase();
          if (requestHost && originHost === requestHost) {
            return callback(null, true);
          }
        } catch {
          // Invalid origin URL
        }
        if (
          allowedOrigins.has(origin) ||
          origin.endsWith('.run.app') ||
          origin.endsWith('.ai.studio') ||
          origin.endsWith('.hostingersite.com') ||
          origin.endsWith('.vercel.app')
        ) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: false,
      methods: ['GET', 'POST', 'PUT', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Firebase-Auth'],
    })(req, res, next);
  });

  const defaultJsonParser = express.json({ limit: '256kb' });
  app.use((req, res, next) => {
    if (
      req.path === '/api/partner/docs/upload' ||
      req.path === '/api/admin/bbps/cache/hydrate' ||
      req.path === '/api/webhooks/cashfree'
    ) {
      next();
      return;
    }
    defaultJsonParser(req, res, next);
  });

  // Security headers (iframe & OAuth popup compatible) + strict noindex on API routes
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    // Required so Firebase signInWithPopup can communicate reliably with the Google OAuth popup
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    if (req.path.startsWith('/api/')) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
      // Reverse proxies with `proxy_intercept_errors on` + `error_page 502 503 504 = /warmup.html`
      // replace API 502/503/504 JSON error responses with an HTTP 200 HTML warmup page.
      // Normalize gateway/upstream 502/503/504 API statuses to 500 so clients always receive JSON.
      const originalStatus = res.status.bind(res);
      res.status = ((code: number) => {
        if (code === 502 || code === 503 || code === 504) {
          res.setHeader('X-Upstream-Status', String(code));
          return originalStatus(500);
        }
        return originalStatus(code);
      }) as typeof res.status;
    }
    next();
  });

  // ---------------------------------------------------------------------------
  // 0. Technical SEO: Dynamic robots.txt & sitemap.xml
  // ---------------------------------------------------------------------------
  app.get('/robots.txt', (req, res) => {
    const origin = resolveSiteOrigin(req);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buildRobotsTxt(origin));
  });

  app.get('/sitemap.xml', (req, res) => {
    const origin = resolveSiteOrigin(req);
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=1800');
    res.send(buildSitemapXml(origin));
  });

  // ---------------------------------------------------------------------------
  // 1. Public Portal Health & Diagnostic Endpoint (Self-Contained, Zero DB/External Calls)
  // ---------------------------------------------------------------------------
  app.get('/api/health', async (_req, res) => {
    let rolePricing = {
      normalReportPrice: Number(process.env.DEFAULT_REPORT_PRICE_INR) || 40,
      partnerReportPrice: 20,
      partnerRegistrationFee: Number(process.env.DEFAULT_PARTNER_REGISTRATION_FEE_INR) || 255,
    };
    try {
      rolePricing = await getRolePricingConfig();
    } catch {
      // Safe fallback on serverless/read-only runtimes
    }

    let serviceFees: Awaited<ReturnType<typeof getServiceFeeConfig>> | undefined;
    let echallanReportPrice = 10;
    try {
      serviceFees = await getServiceFeeConfig();
      echallanReportPrice = await getEchallanReportPrice();
    } catch {
      // Safe fallback
    }

    const cfConfig = getCashfreePublicConfig();
    const vahanCfg = getVahanEnvConfig();
    const kwikCfg = getKwikApiEnvConfig();
    const cfEnv = getCashfreeEnvConfig();
    const hasVahanKey = vahanCfg.configured;
    const hasKwikApiKey = kwikCfg.configured;
    const hasCashfreeKey = cfEnv.configured;
    const hasDatabaseUrl = isDatabaseConfigured();
    const missingKeys = getMissingRequiredEnvKeys();
    const configured = missingKeys.length === 0;

    res.status(200).json({
      ok: true,
      configured,
      status: 'ok',
      env: isVercel ? 'vercel' : 'local',
      appUrl: getAppUrl(),
      hasVahanKey,
      hasKwikApiKey,
      hasCashfreeKey,
      hasDatabaseUrl,
      missingKeys,
      portalMode: getPortalMode(),
      defaultReportPrice:
        rolePricing.normalReportPrice || Number(process.env.DEFAULT_REPORT_PRICE_INR) || 40,
      partnerReportPrice: rolePricing.partnerReportPrice || 20,
      partnerRegistrationFee:
        rolePricing.partnerRegistrationFee ||
        Number(process.env.DEFAULT_PARTNER_REGISTRATION_FEE_INR) ||
        255,
      echallanReportPrice,
      serviceFees,
      paymentGateway: 'cashfree',
      cashfree: cfConfig,
      database: {
        configured: hasDatabaseUrl,
        connected: hasDatabaseUrl,
      },
      timestamp: new Date().toISOString(),
    });
  });

  // Rate limiters (validate: false prevents proxy header validation exceptions on Vercel)
  const searchLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    message: {
      error: 'RATE_LIMITED',
      message: 'Too many lookup requests. Please wait a few minutes and try again.',
    },
  });

  const actionLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    message: {
      error: 'RATE_LIMITED',
      message: 'Too many requests. Please slow down and try again shortly.',
    },
  });

  const paymentLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    message: {
      error: 'RATE_LIMITED',
      message: 'Too many payment requests. Please wait briefly and try again.',
    },
  });

  // Public read of active FASTag & eChallan service fee configuration
  app.get('/api/service-fees', async (_req, res) => {
    try {
      res.json(await getServiceFeeConfig());
    } catch (err) {
      res.status(503).json({
        error: 'SERVICE_FEES_UNAVAILABLE',
        message: err instanceof Error ? err.message : 'Unable to load service fee configuration.',
      });
    }
  });

  // Admin-only update of FASTag & eChallan service fee configuration
  app.put('/api/admin/service-fees', actionLimiter, requireAdmin, async (req, res) => {
    const parsed = serviceFeeConfigUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Invalid service fee values.',
      });
      return;
    }
    try {
      const updated = await updateServiceFeeConfig(parsed.data, req.authUser?.uid || 'admin');
      res.json({ updated: true, config: updated });
    } catch (err) {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: err instanceof Error ? err.message : 'Unable to save service fee configuration.',
      });
    }
  });

  // Admin-only update of Role-Based RC/DL & Partner Registration pricing
  app.put('/api/admin/pricing-config', actionLimiter, requireAdmin, async (req, res) => {
    const parsed = rolePricingUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Invalid pricing configuration values.',
      });
      return;
    }
    try {
      const updated = await updateRolePricingConfig(parsed.data, req.authUser?.uid || 'admin');
      res.json({ updated: true, config: updated });
    } catch (err) {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: err instanceof Error ? err.message : 'Unable to save pricing configuration.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 1b. Partner Panel Auth Lookup, Registry Sync, Secure Document Storage & Receipts
  // ---------------------------------------------------------------------------
  app.post('/api/partner/resolve-login', actionLimiter, async (req, res) => {
    const parsed = partnerResolveLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Enter a valid registered mobile number or email.',
      });
      return;
    }
    try {
      const resolved = await resolvePartnerLoginEmail(parsed.data.identifier);
      if (!resolved) {
        res.status(404).json({
          error: 'PARTNER_NOT_FOUND',
          message:
            'No partner account matched that mobile number. Try signing in with your registered email address.',
        });
        return;
      }
      res.json({ email: resolved.email });
    } catch (err) {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: err instanceof Error ? err.message : 'Unable to resolve partner account.',
      });
    }
  });

  app.post('/api/partner/register-sync', actionLimiter, requireAuth, async (req, res) => {
    const parsed = partnerRegisterSyncSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Invalid partner sync payload.',
      });
      return;
    }
    const uid = req.authUser?.uid;
    if (!uid) {
      res.status(401).json({ error: 'AUTH_REQUIRED', message: 'Authentication required.' });
      return;
    }
    try {
      const entry = await upsertPartnerRegistryFromApplicant({
        uid,
        applicationRef: parsed.data.applicationRef,
        email: parsed.data.email,
        mobile: parsed.data.mobile,
        fullName: parsed.data.fullName,
        shopName: parsed.data.shopName,
      });
      res.json({ synced: true, entry });
    } catch (err) {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: err instanceof Error ? err.message : 'Unable to sync partner registration state.',
      });
    }
  });

  app.post('/api/admin/partner/sync-state', actionLimiter, requireAdmin, async (req, res) => {
    const parsed = adminPartnerSyncSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Invalid admin partner sync payload.',
      });
      return;
    }
    try {
      const entry = await adminSyncPartnerRegistry(parsed.data);
      res.json({ synced: true, entry });
    } catch (err) {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: err instanceof Error ? err.message : 'Unable to sync partner state.',
      });
    }
  });

  app.post('/api/admin/partner/sync-batch', actionLimiter, requireAdmin, async (req, res) => {
    const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
    let count = 0;
    try {
      for (const raw of entries.slice(0, 500)) {
        const parsed = adminPartnerSyncSchema.safeParse(raw);
        if (parsed.success) {
          await adminSyncPartnerRegistry(parsed.data);
          count++;
        }
      }
      res.json({ synced: true, count });
    } catch (err) {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: err instanceof Error ? err.message : 'Unable to batch sync partner records.',
      });
    }
  });

  app.post(
    '/api/partner/docs/upload',
    actionLimiter,
    express.json({ limit: '8mb' }),
    requireAuth,
    async (req, res) => {
      const parsed = partnerDocUploadSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message || 'Invalid document upload payload.',
        });
        return;
      }
      const uid = req.authUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'AUTH_REQUIRED', message: 'Authentication required.' });
        return;
      }
      try {
        const saved = await savePartnerDocument({
          ownerUid: uid,
          dataUrl: parsed.data.dataUrl,
          fileName: parsed.data.fileName,
          purpose: parsed.data.purpose,
        });
        if (!saved.ok) {
          res.status(400).json({ error: 'INVALID_DOCUMENT', message: saved.error });
          return;
        }
        res.json({
          docId: saved.meta.docId,
          docUrl: saved.docUrl,
          fileName: saved.meta.originalName,
          mimeType: saved.meta.mimeType,
          sizeBytes: saved.meta.sizeBytes,
        });
      } catch (err) {
        res.status(503).json({
          error: 'DOCUMENT_STORAGE_ERROR',
          message: err instanceof Error ? err.message : 'Unable to store document persistently.',
        });
      }
    },
  );

  app.get('/api/partner/docs/:docId', requireAuth, async (req, res) => {
    const docId = String(req.params.docId || '').trim();
    const uid = req.authUser?.uid;
    if (!uid) {
      res.status(401).json({ error: 'AUTH_REQUIRED', message: 'Authentication required.' });
      return;
    }
    try {
      const result = await getAuthorizedPartnerDocument(docId, uid, Boolean(req.authUser?.isAdmin));
      if (!result.ok) {
        res.status(result.status).json({ error: 'DOCUMENT_ACCESS_DENIED', message: result.error });
        return;
      }
      res.setHeader('Content-Type', result.meta.mimeType);
      res.setHeader('Content-Length', String(result.buffer.length));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      const safeHeaderName = result.meta.originalName.replace(/["\r\n\\]/g, '_');
      res.setHeader('Content-Disposition', `inline; filename="${safeHeaderName}"`);
      res.send(result.buffer);
    } catch (err) {
      res.status(503).json({
        error: 'DOCUMENT_STORAGE_ERROR',
        message: err instanceof Error ? err.message : 'Unable to retrieve document.',
      });
    }
  });

  app.post('/api/partner/receipt/pdf', actionLimiter, requireAuth, (req, res) => {
    const parsed = partnerReceiptPdfSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Invalid receipt payload.',
      });
      return;
    }
    streamPartnerPaymentReceiptPdf(res, parsed.data);
  });

  // ---------------------------------------------------------------------------
  // 2. Authentication Verification Route (Firebase Admin SDK verifyIdToken)
  // ---------------------------------------------------------------------------
  app.post('/api/auth/verify', requireAuth, (req, res) => {
    res.json({
      verified: true,
      user: req.authUser,
    });
  });

  const sendWay2ApiError = (
    res: express.Response,
    err: unknown,
    fallbackMessage: string,
    extraFields: Record<string, unknown> = {},
  ): void => {
    if (err instanceof Way2ApiUpstreamError) {
      if (err.code === 'WAY2API_KEY_NOT_CONFIGURED') {
        res.status(503).json({
          ...extraFields,
          ...buildMissingEnvError('WAY2API_API_KEY', {
            code: 'WAY2API_KEY_NOT_CONFIGURED',
            providerStatus: 'ERROR',
          }),
          charged: err.charged,
          requestId: err.correlationId,
        });
        return;
      }
      res.status(err.clientHttpStatus).json({
        ...extraFields,
        error: err.publicErrorCode,
        providerStatus: 'ERROR',
        charged: err.charged,
        requestId: err.correlationId,
        message: err.publicMessage,
      });
      return;
    }

    const message = err instanceof Error ? err.message : fallbackMessage;
    res.status(502).json({
      ...extraFields,
      error: 'VERIFICATION_UPSTREAM_ERROR',
      providerStatus: 'ERROR',
      message: message
        .replace(/^[A-Z0-9_]+:\s*/, '')
        .replace(/\bway\s*2\s*api\b|\bkwik\s*api\b/gi, 'VahanJankari'),
    });
  };

  // ---------------------------------------------------------------------------
  // 3. Vehicle Registration Search (Way2API RC) — Free Masked Preview
  // ---------------------------------------------------------------------------
  app.post('/api/vehicle/search', searchLimiter, optionalAuth, async (req, res) => {
    const parsed = vehicleSearchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        providerStatus: 'FAILED',
        message: parsed.error.issues[0]?.message || 'Invalid vehicle registration number.',
      });
      return;
    }

    try {
      const result = await lookupFullVehicleRecord(parsed.data.registrationNumber, {
        actorUid: req.authUser?.uid || 'public',
      });

      if (result.providerStatus === 'PENDING') {
        res.status(202).json({
          found: false,
          mode: result.mode,
          providerStatus: 'PENDING',
          charged: result.charged,
          cached: result.cached,
          requestId: result.requestId,
          message: result.message,
        });
        return;
      }

      if (!result.found || !result.record) {
        res.status(404).json({
          found: false,
          mode: result.mode,
          providerStatus: result.providerStatus,
          charged: result.charged,
          cached: result.cached,
          requestId: result.requestId,
          message: result.message || 'Vehicle registration record not found.',
        });
        return;
      }

      res.json({
        found: true,
        mode: result.mode,
        providerStatus: 'SUCCESS',
        charged: result.charged,
        cached: result.cached,
        deduplicated: result.deduplicated,
        requestId: result.requestId,
        preview: buildVehiclePreview(result.record),
      });
    } catch (err) {
      sendWay2ApiError(res, err, 'Unable to fetch vehicle record.');
    }
  });

  // ---------------------------------------------------------------------------
  // 4. Driving Licence Search (Way2API DL) — Free Masked Preview
  // ---------------------------------------------------------------------------
  app.post('/api/dl/search', searchLimiter, optionalAuth, async (req, res) => {
    const parsed = dlSearchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        providerStatus: 'FAILED',
        message: parsed.error.issues[0]?.message || 'Invalid driving licence details.',
      });
      return;
    }

    try {
      const result = await lookupFullDlRecord(parsed.data.licenceNumber, parsed.data.dob, {
        actorUid: req.authUser?.uid || 'public',
      });

      if (result.providerStatus === 'PENDING') {
        res.status(202).json({
          found: false,
          mode: result.mode,
          providerStatus: 'PENDING',
          charged: result.charged,
          cached: result.cached,
          requestId: result.requestId,
          message: result.message,
        });
        return;
      }

      if (!result.found || !result.record) {
        res.status(404).json({
          found: false,
          mode: result.mode,
          providerStatus: result.providerStatus,
          charged: result.charged,
          cached: result.cached,
          requestId: result.requestId,
          message: result.message || 'Driving licence record not found.',
        });
        return;
      }

      res.json({
        found: true,
        mode: result.mode,
        providerStatus: 'SUCCESS',
        charged: result.charged,
        cached: result.cached,
        deduplicated: result.deduplicated,
        requestId: result.requestId,
        preview: buildDlPreview(result.record),
      });
    } catch (err) {
      sendWay2ApiError(res, err, 'Unable to fetch driving licence record.');
    }
  });

  // ---------------------------------------------------------------------------
  // 5. Unified Free Preview Endpoint
  // ---------------------------------------------------------------------------
  app.post('/api/preview/free', searchLimiter, optionalAuth, async (req, res) => {
    const serviceType = req.body?.serviceType;
    if (serviceType === 'vehicle') {
      const parsed = vehicleSearchSchema.safeParse({
        registrationNumber: req.body?.queryNumber || '',
      });
      if (!parsed.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message });
        return;
      }
      try {
        const result = await lookupFullVehicleRecord(parsed.data.registrationNumber, {
          actorUid: req.authUser?.uid || 'public',
        });
        if (result.providerStatus === 'PENDING') {
          res.status(202).json(result);
          return;
        }
        if (!result.found || !result.record) {
          res.status(404).json(result);
          return;
        }
        res.json({
          found: true,
          mode: result.mode,
          providerStatus: result.providerStatus,
          charged: result.charged,
          cached: result.cached,
          serviceType: 'vehicle',
          preview: buildVehiclePreview(result.record),
        });
      } catch (err) {
        sendWay2ApiError(res, err, 'Unable to fetch vehicle preview.');
      }
      return;
    }

    if (serviceType === 'dl') {
      const parsed = dlSearchSchema.safeParse({
        licenceNumber: req.body?.queryNumber || '',
        dob: req.body?.dob || '',
      });
      if (!parsed.success) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message });
        return;
      }
      try {
        const result = await lookupFullDlRecord(parsed.data.licenceNumber, parsed.data.dob, {
          actorUid: req.authUser?.uid || 'public',
        });
        if (result.providerStatus === 'PENDING') {
          res.status(202).json(result);
          return;
        }
        if (!result.found || !result.record) {
          res.status(404).json(result);
          return;
        }
        res.json({
          found: true,
          mode: result.mode,
          providerStatus: result.providerStatus,
          charged: result.charged,
          cached: result.cached,
          serviceType: 'dl',
          preview: buildDlPreview(result.record),
        });
      } catch (err) {
        sendWay2ApiError(res, err, 'Unable to fetch driving licence preview.');
      }
      return;
    }

    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'serviceType must be "vehicle" or "dl".',
    });
  });

  // ---------------------------------------------------------------------------
  // 5b. eChallan Search — Masked Preview & Automatic ₹5/Challan Fee Calculation
  // ---------------------------------------------------------------------------
  app.post('/api/echallan/search', searchLimiter, optionalAuth, async (req, res) => {
    const parsed = vehicleSearchSchema.safeParse({
      registrationNumber: req.body?.registrationNumber || '',
    });
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        providerStatus: 'FAILED',
        message: parsed.error.issues[0]?.message || 'Invalid vehicle registration number.',
      });
      return;
    }

    try {
      const result = await lookupFullEchallanRecord(parsed.data.registrationNumber, {
        actorUid: req.authUser?.uid || 'public',
      });

      if (!result.found || !result.record) {
        res.status(404).json({
          found: false,
          mode: result.mode,
          providerStatus: result.providerStatus,
          charged: result.charged,
          cached: result.cached,
          requestId: result.requestId,
          message: result.message || 'No eChallan records found for this vehicle number.',
        });
        return;
      }

      res.json({
        found: true,
        mode: result.mode,
        providerStatus: 'SUCCESS',
        charged: result.charged,
        cached: result.cached,
        deduplicated: result.deduplicated,
        requestId: result.requestId,
        preview: buildEchallanPreview(result.record),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to fetch eChallan details.';
      const statusCode = message.startsWith('ECHALLAN_API_NOT_CONFIGURED:')
        ? 503
        : message.startsWith('ECHALLAN_BILLING_ERROR:')
          ? 402
          : 502;
      res.status(statusCode).json({
        error: message.split(':')[0] || 'ECHALLAN_API_ERROR',
        providerStatus: 'ERROR',
        message: message.replace(/^[A-Z0-9_]+:\s*/, ''),
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 5c. FASTag Lookup — Masked Preview & ₹5 Per-Request Service Charge
  // ---------------------------------------------------------------------------
  app.post('/api/fastag/search', searchLimiter, optionalAuth, async (req, res) => {
    const parsed = fastagSearchSchema.safeParse({
      registrationNumber: req.body?.registrationNumber || '',
      tagId: req.body?.tagId || '',
    });
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        providerStatus: 'FAILED',
        message: parsed.error.issues[0]?.message || 'Invalid vehicle details for FASTag lookup.',
      });
      return;
    }

    try {
      const result = await lookupFullFastagRecord(parsed.data.registrationNumber, {
        tagId: parsed.data.tagId,
        actorUid: req.authUser?.uid || 'public',
      });

      if (!result.found || !result.record) {
        res.status(404).json({
          found: false,
          mode: result.mode,
          providerStatus: result.providerStatus,
          charged: result.charged,
          cached: result.cached,
          requestId: result.requestId,
          message: result.message || 'No FASTag record found for this vehicle.',
        });
        return;
      }

      res.json({
        found: true,
        mode: result.mode,
        providerStatus: 'SUCCESS',
        charged: result.charged,
        cached: result.cached,
        deduplicated: result.deduplicated,
        requestId: result.requestId,
        preview: buildFastagPreview(result.record),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to fetch FASTag details.';
      const statusCode = message.startsWith('FASTAG_API_NOT_CONFIGURED:')
        ? 503
        : message.startsWith('FASTAG_BILLING_ERROR:')
          ? 402
          : 502;
      res.status(statusCode).json({
        error: message.split(':')[0] || 'FASTAG_API_ERROR',
        providerStatus: 'ERROR',
        message: message.replace(/^[A-Z0-9_]+:\s*/, ''),
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 5d. Unified KwikAPI v3.0.1 BBPS Architecture (eChallan & FASTag)
  //     STRICT DATABASE-FIRST: Public static reads NEVER call KwikAPI!
  // ---------------------------------------------------------------------------
  app.get('/api/bbps/categories', searchLimiter, (_req, res) => {
    res.json(getStoredBbpsCategories());
  });

  app.get('/api/bbps/billers', searchLimiter, (req, res) => {
    const service = String(req.query.service || '').trim();
    if (!service || service.length > 48) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Query parameter "service" is required (e.g. eChallan or FASTag).',
      });
      return;
    }
    res.json(getStoredBbpsBillers(service));
  });

  app.get('/api/bbps/operator/:opid', searchLimiter, (req, res) => {
    const opid = String(req.params.opid || '').trim();
    if (!/^[A-Za-z0-9_\-]{1,32}$/.test(opid)) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid operator ID (opid).' });
      return;
    }
    try {
      res.json(getStoredBbpsOperatorDetails(opid));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to lookup operator details.';
      res.status(400).json({
        error: msg.split(':')[0] || 'VALIDATION_ERROR',
        message: msg.replace(/^[A-Z0-9_]+:\s*/, ''),
      });
    }
  });

  // Server-side idempotent fetch-fee initiation
  app.post('/api/bbps/fetch-fee/initiate', actionLimiter, requireAuth, async (req, res) => {
    const parsed = bbpsFetchFeeInitiateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Invalid fetch fee request.',
      });
      return;
    }
    const userId = req.authUser?.uid;
    if (!userId) {
      res.status(401).json({ error: 'AUTH_REQUIRED', message: 'Authentication required.' });
      return;
    }
    try {
      const result = await initiateFetchFeeOrder({
        userId,
        serviceCategory: parsed.data.serviceCategory,
        opid: parsed.data.opid,
        customerNumber: parsed.data.customerNumber,
        idempotencyKey: parsed.data.idempotencyKey,
      });
      res.json(result);
    } catch (err) {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: err instanceof Error ? err.message : 'Unable to initiate fetch fee order.',
      });
    }
  });

  // Admin-only fetch-fee verification / rejection / refund sync
  app.post('/api/admin/bbps/fetch-fee/status', actionLimiter, requireAdmin, async (req, res) => {
    const parsed = adminFetchFeeStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Invalid fetch fee status update.',
      });
      return;
    }
    try {
      const updated = await adminUpdateFetchOrderStatus(parsed.data);
      if (!updated) {
        res.status(404).json({
          error: 'NOT_FOUND',
          message: 'Fetch fee order not found in server ledger.',
        });
        return;
      }
      res.json({ updated: true, record: updated });
    } catch (err) {
      res.status(503).json({
        error: 'DATABASE_ERROR',
        message: err instanceof Error ? err.message : 'Unable to update fetch fee order status.',
      });
    }
  });

  // Authoritative server-side BBPS fee calculation & idempotent quote generator
  // Never trusts frontend-supplied fee or total payable amounts!
  app.post('/api/bbps/calculate-fee', actionLimiter, requireAuth, async (req, res) => {
    const parsed = bbpsCalculateFeeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Invalid fee calculation request.',
      });
      return;
    }
    const userId = req.authUser?.uid;
    if (!userId) {
      res.status(401).json({ error: 'AUTH_REQUIRED', message: 'Authentication required.' });
      return;
    }
    try {
      const result = await calculateServerBbpsPaymentQuote({
        userId,
        serviceCategory: parsed.data.serviceCategory,
        opid: parsed.data.opid,
        customerNumber: parsed.data.customerNumber,
        billAmount: parsed.data.billAmount,
        idempotencyKey: parsed.data.idempotencyKey,
        fetchOrderId: parsed.data.fetchOrderId,
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to calculate service fees.';
      res.status(400).json({
        error: msg.split(':')[0] || 'FEE_CALCULATION_ERROR',
        message: msg.replace(/^[A-Z0-9_]+:\s*/, ''),
      });
    }
  });

  app.post('/api/bbps/validate', searchLimiter, optionalAuth, async (req, res) => {
    const parsed = bbpsValidateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Invalid BBPS validation request.',
      });
      return;
    }

    // Server-side fetch fee entitlement enforcement
    const primaryCustomerNumber =
      parsed.data.customerNumber ||
      parsed.data.params.number ||
      Object.values(parsed.data.params).find((v) => v && v.trim().length >= 2) ||
      '';

    const entitlement = await verifyFetchFeeEntitlement({
      userId: req.authUser?.uid,
      serviceCategory: parsed.data.serviceCategory,
      opid: parsed.data.opid,
      customerNumber: primaryCustomerNumber,
      fetchOrderId: parsed.data.fetchOrderId,
    });

    if (!entitlement.allowed) {
      res.status(402).json({
        error: entitlement.errorCode || 'FETCH_FEE_REQUIRED',
        message: entitlement.message || 'Bill fetching fee must be verified first.',
        fetching_fee: entitlement.fetching_fee,
        fee_status: entitlement.fee_status,
        fetchOrderId: entitlement.fetchOrderId,
      });
      return;
    }

    try {
      const result = await validateBbpsBill(parsed.data);
      if (
        parsed.data.serviceCategory === 'echallan' &&
        (result.valid || result.noBillFound) &&
        primaryCustomerNumber
      ) {
        let billerName = 'eChallan BBPS Biller';
        try {
          const op = getStoredBbpsOperatorDetails(parsed.data.opid);
          const resolvedName = op?.details?.operatorName || op?.billerSummary?.operatorName;
          if (resolvedName) billerName = resolvedName;
        } catch {
          // Use fallback biller name
        }
        await saveCachedBbpsEchallanSnapshot({
          queryNumber: primaryCustomerNumber,
          opid: parsed.data.opid,
          billerName,
          customerName: result.customerName,
          billNumber: result.billNumber,
          billDate: result.billDate,
          dueDate: result.dueDate,
          dueAmount: result.dueAmount,
          billPeriod: result.billPeriod,
          referenceId: result.referenceId,
          statusMessage: result.statusMessage,
          additionalDetails: result.additionalDetails || {},
          rawResponse: result.rawResponse || {},
          environment: result.environment,
        });
      }
      res.json({
        ...result,
        fetching_fee: entitlement.fetching_fee,
        fee_status: entitlement.fee_status,
        fetchOrderId: entitlement.fetchOrderId,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch bill details from VahanJankari BBPS.';
      const code = msg.startsWith('KWIKAPI_NOT_CONFIGURED:')
        ? 503
        : msg.startsWith('BILLER_DETAILS_NOT_SYNCED:')
          ? 409
          : msg.startsWith('BILL_FETCH_UNSUPPORTED:') || msg.startsWith('VALIDATION_ERROR:')
            ? 400
            : 502;
      res.status(code).json({
        error: (msg.split(':')[0] || 'BBPS_VALIDATION_ERROR').replace(/^KWIKAPI_/i, 'BBPS_'),
        message: msg
          .replace(/^[A-Z0-9_]+:\s*/, '')
          .replace(/\bway\s*2\s*api\b|\bkwik\s*api\b/gi, 'VahanJankari'),
      });
    }
  });

  // Strictly Admin-authenticated execution of KwikAPI bills/payments.php
  // Prevents unverified clients from triggering KwikAPI wallet debits before UPI UTR verification.
  app.post('/api/bbps/pay', actionLimiter, requireAdmin, async (req, res) => {
    const parsed = bbpsPaySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Invalid BBPS payment payload.',
      });
      return;
    }
    try {
      const result = await executeBbpsPayment(parsed.data);
      if (parsed.data.txId) {
        await updateServerPaymentQuoteLifecycle({
          txId: parsed.data.txId,
          portalPaymentStatus: 'payment_verified',
          providerStatus: result.providerStatus,
        });
      }
      res.json(result);
    } catch (err) {
      if (parsed.data.txId) {
        await updateServerPaymentQuoteLifecycle({
          txId: parsed.data.txId,
          providerStatus: 'FAILED',
          fee_status: 'failed',
        }).catch(() => {});
      }
      const msg = err instanceof Error ? err.message : 'Unable to execute VahanJankari BBPS payment.';
      const code = msg.startsWith('KWIKAPI_NOT_CONFIGURED:')
        ? 503
        : msg.startsWith('VALIDATION_ERROR:')
          ? 400
          : 502;
      res.status(code).json({
        error: (msg.split(':')[0] || 'BBPS_PAYMENT_ERROR').replace(/^KWIKAPI_/i, 'BBPS_'),
        message: msg
          .replace(/^[A-Z0-9_]+:\s*/, '')
          .replace(/\bway\s*2\s*api\b|\bkwik\s*api\b/gi, 'VahanJankari'),
      });
    }
  });

  app.post('/api/bbps/status', actionLimiter, requireAuth, async (req, res) => {
    const parsed = bbpsStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Invalid status check request.',
      });
      return;
    }
    try {
      const result = await checkBbpsTransactionStatus(parsed.data);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to verify transaction status.';
      const code = msg.startsWith('KWIKAPI_NOT_CONFIGURED:') ? 503 : 502;
      res.status(code).json({
        error: (msg.split(':')[0] || 'BBPS_STATUS_ERROR').replace(/^KWIKAPI_/i, 'BBPS_'),
        message: msg
          .replace(/^[A-Z0-9_]+:\s*/, '')
          .replace(/\bway\s*2\s*api\b|\bkwik\s*api\b/gi, 'VahanJankari'),
      });
    }
  });

  // Receipt PDF is strictly gated to providerStatus === 'SUCCESS'
  app.post('/api/bbps/receipt/pdf', actionLimiter, requireAuth, (req, res) => {
    const parsed = bbpsReceiptPdfSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(403).json({
        error: 'RECEIPT_NOT_ELIGIBLE',
        message:
          parsed.error.issues[0]?.message ||
          'PDF receipt can only be generated after VahanJankari confirms SUCCESS.',
      });
      return;
    }
    streamBbpsReceiptPdf(res, parsed.data);
  });

  // ---------------------------------------------------------------------------
  // 6. Order Validation & Unique Order ID Generation
  // ---------------------------------------------------------------------------
  app.post('/api/orders/validate', actionLimiter, requireAuth, async (req, res) => {
    const parsed = orderValidateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Invalid order request.',
      });
      return;
    }

    const uid = req.authUser?.uid || '';
    const [rolePricing, partnerEntry] = await Promise.all([
      getRolePricingConfig(),
      uid ? getPartnerRegistryByUid(uid) : Promise.resolve(null),
    ]);

    let accountRole: 'normal_user' | 'partner' = 'normal_user';
    let partnerId = '';

    // Suspended partners are strictly blocked from RC/DL partner service pricing
    if (
      partnerEntry &&
      partnerEntry.accountStatus === 'suspended' &&
      (parsed.data.serviceType === 'vehicle' || parsed.data.serviceType === 'dl')
    ) {
      res.status(403).json({
        error: 'PARTNER_SUSPENDED',
        message:
          partnerEntry.suspensionReason ||
          'Your partner account is currently suspended. Restricted RC/DL partner services are unavailable.',
      });
      return;
    }

    if (isPartnerActiveAndApproved(partnerEntry)) {
      accountRole = 'partner';
      partnerId = partnerEntry!.partnerId;
    } else if (
      !partnerEntry &&
      typeof req.body?.partnerId === 'string' &&
      /^VJ-PART-\d{4,}$/.test(req.body.partnerId.trim())
    ) {
      // Cold-container fallback: Firestore rules mathematically verify partnerProfiles/{uid}
      // so a non-partner can never persist an order at partner pricing.
      accountRole = 'partner';
      partnerId = req.body.partnerId.trim();
    }

    let expectedAmount =
      accountRole === 'partner'
        ? rolePricing.partnerReportPrice
        : rolePricing.normalReportPrice || Number(process.env.DEFAULT_REPORT_PRICE_INR) || 40;

    if (parsed.data.serviceType === 'echallan') {
      expectedAmount = (await getEchallanReportPrice()) || 10;
    } else if (parsed.data.serviceType === 'fastag') {
      expectedAmount = (await getFetchingFeeForCategory('fastag')) ?? FASTAG_SERVICE_FEE_INR;
    }

    const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const randomCode = crypto.randomBytes(3).toString('hex').toUpperCase();
    const orderId = `VS-ORD-${dateStamp}-${randomCode}`;

    res.json({
      orderId,
      expectedAmount,
      accountRole,
      partnerId,
      mode: getPortalMode(),
      userId: req.authUser?.uid,
      validatedAt: new Date().toISOString(),
    });
  });

  // ---------------------------------------------------------------------------
  // 7. Cashfree Payments PG (ONLY Payment Gateway) + Persistent PostgreSQL Ledger
  // ---------------------------------------------------------------------------
  app.get('/api/payments/cashfree/config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      ...getCashfreePublicConfig(),
    });
  });

  app.post('/api/payments/cashfree/orders', paymentLimiter, requireAuth, async (req, res) => {
    const parsed = cashfreeCreateOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Invalid Cashfree payment order request.',
      });
      return;
    }

    try {
      const rawOriginHeader = String(req.headers.origin || '').trim();
      const forwardedProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
        .split(',')[0]
        .trim();
      const forwardedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
        .split(',')[0]
        .trim();
      const requestOrigin = /^https?:\/\//i.test(rawOriginHeader)
        ? rawOriginHeader
        : forwardedHost
          ? `${forwardedProto}://${forwardedHost}`
          : resolveSiteOrigin(req);
      const result = await cashfreePaymentService.createPaymentOrder({
        vahanOrderId: parsed.data.vahanOrderId,
        purpose: parsed.data.purpose,
        customerUid: req.authUser!.uid,
        customerEmail: req.authUser!.email || '',
        customerPhone: parsed.data.customerPhone,
        customerName: parsed.data.customerName,
        partnerId: parsed.data.partnerId,
        description: parsed.data.description,
        forceNewAttempt: parsed.data.forceNewAttempt,
        returnUrlOrigin: requestOrigin,
      });
      res.status(result.reused ? 200 : 201).json(result);
    } catch (err) {
      const typed = err as Error & {
        statusCode?: number;
        code?: string;
        cashfreeError?: Record<string, unknown>;
      };
      if (typed.code === 'CASHFREE_NOT_CONFIGURED' || typed.code === 'DATABASE_NOT_CONFIGURED') {
        const missingName =
          typed.code === 'DATABASE_NOT_CONFIGURED'
            ? 'DATABASE_URL'
            : !getCashfreeEnvConfig().clientId
              ? 'CASHFREE_CLIENT_ID'
              : 'CASHFREE_CLIENT_SECRET';
        res.status(503).json(buildMissingEnvError(missingName, { code: typed.code }));
        return;
      }
      if (
        typed.code === 'CASHFREE_SANDBOX_KEY_IN_PRODUCTION' ||
        typed.code === 'CASHFREE_PROD_KEY_IN_SANDBOX' ||
        typed.code === 'CASHFREE_INVALID_PRODUCTION_ORIGIN'
      ) {
        console.error(`[Cashfree Config Guard] ${typed.code}: ${typed.message}`);
        res.status(500).json({
          ok: false,
          error: 'CASHFREE_CONFIG_ERROR',
          message: req.authUser?.isAdmin
            ? typed.message
            : 'Payment gateway is temporarily unavailable due to a server configuration check. Please try again shortly.',
        });
        return;
      }
      const rawStatus = Number(typed.statusCode);
      const statusCode =
        Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 500;
      const safeMessage =
        err instanceof CashfreeApiError
          ? err.publicMessage
          : typed.message || 'Unable to create Cashfree payment session.';
      res.status(statusCode).json({
        ok: false,
        error: typed.code || 'CASHFREE_ORDER_ERROR',
        message: safeMessage,
      });
    }
  });

  app.post(
    '/api/payments/cashfree/orders/:vahanOrderId/verify',
    paymentLimiter,
    requireAuth,
    async (req, res) => {
      const vahanOrderId = String(req.params.vahanOrderId || '').trim();
      if (!/^[A-Za-z0-9_\-]{4,64}$/.test(vahanOrderId)) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid VahanJankari order ID.' });
        return;
      }
      const parsed = cashfreeVerifyOrderSchema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message || 'Invalid verification payload.',
        });
        return;
      }

      try {
        const result = await cashfreePaymentService.verifyPaymentOrder({
          vahanOrderId,
          cashfreeOrderId: parsed.data.cashfreeOrderId,
          requesterUid: req.authUser!.uid,
          requesterEmail: req.authUser!.email || '',
          isAdmin: Boolean(req.authUser!.isAdmin),
        });
        res.json(result);
      } catch (err) {
        const typed = err as Error & {
          statusCode?: number;
          code?: string;
          cashfreeError?: Record<string, unknown>;
        };
        const safeMessage =
          err instanceof CashfreeApiError
            ? err.publicMessage
            : typed.message || 'Unable to verify Cashfree payment status.';
        res.status(typed.statusCode || 500).json({
          ok: false,
          error: typed.code || 'CASHFREE_VERIFY_ERROR',
          message: safeMessage,
        });
      }
    },
  );

  app.get('/api/payments/cashfree/orders/:vahanOrderId/status', requireAuth, async (req, res) => {
    const vahanOrderId = String(req.params.vahanOrderId || '').trim();
    if (!/^[A-Za-z0-9_\-]{4,64}$/.test(vahanOrderId)) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid VahanJankari order ID.' });
      return;
    }

    try {
      const details = await cashfreePaymentService.getOrderStatusForUser({
        vahanOrderId,
        requesterUid: req.authUser!.uid,
        isAdmin: Boolean(req.authUser!.isAdmin),
      });
      if (!details) {
        res.json({ found: false, order: null, latestTransaction: null, unlockedReport: null });
        return;
      }
      const unlockedReport = await cashfreePaymentService
        .getUnlockedReportForUser({
          vahanOrderId,
          requesterUid: req.authUser!.uid,
          isAdmin: Boolean(req.authUser!.isAdmin),
        })
        .catch(() => null);
      res.json({
        found: true,
        order: details.order,
        latestTransaction: details.latestTransaction,
        unlockedReport,
      });
    } catch (err) {
      const typed = err as Error & { statusCode?: number; code?: string };
      res.status(typed.statusCode || 500).json({
        error: typed.code || 'CASHFREE_STATUS_ERROR',
        message: typed.message || 'Unable to fetch payment status.',
      });
    }
  });

  /**
   * Instant Server-Verified Report Auto-Unlock (No Admin Approval Wait for Report Orders)
   * Strictly gated by independent server-side Cashfree payment verification in Neon PostgreSQL,
   * order ownership, and purpose-to-service matching. Idempotently persists unlocked reports
   * so repeat loads incur zero duplicate upstream API calls.
   */
  app.post(
    '/api/payments/cashfree/orders/:vahanOrderId/unlock-report',
    paymentLimiter,
    requireAuth,
    async (req, res) => {
      const vahanOrderId = String(req.params.vahanOrderId || '').trim();
      if (!/^[A-Za-z0-9_\-]{4,64}$/.test(vahanOrderId)) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid VahanJankari order ID.' });
        return;
      }

      const serviceType = String(req.body?.serviceType || '').trim();
      const queryNumber = String(req.body?.queryNumber || '').trim();
      const dob = String(req.body?.dob || '').trim();

      if (!['vehicle', 'dl', 'echallan', 'fastag'].includes(serviceType)) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: 'serviceType must be vehicle, dl, echallan, or fastag.',
        });
        return;
      }

      const typedService = serviceType as 'vehicle' | 'dl' | 'echallan' | 'fastag';

      try {
        const gate = await cashfreePaymentService.assertPaidReportOrderAndResolveUnlock({
          vahanOrderId,
          serviceType: typedService,
          requesterUid: req.authUser!.uid,
          requesterEmail: req.authUser!.email || '',
          isAdmin: Boolean(req.authUser!.isAdmin),
        });

        if (gate.alreadyUnlocked) {
          res.json({
            unlocked: true,
            cachedFromDb: true,
            report: gate.report,
            cashfreeOrder: gate.order,
          });
          return;
        }

        let reportData: Record<string, unknown> | null = null;
        let resolvedMode: 'demo' | 'production' = 'production';
        let providerRequestId = '';
        let normalizedQuery = queryNumber.toUpperCase();

        if (typedService === 'vehicle') {
          const parsed = vehicleSearchSchema.safeParse({ registrationNumber: queryNumber });
          if (!parsed.success) {
            res.status(400).json({
              error: 'VALIDATION_ERROR',
              message: parsed.error.issues[0]?.message || 'Invalid vehicle registration number.',
            });
            return;
          }
          normalizedQuery = parsed.data.registrationNumber;
          const result = await lookupFullVehicleRecord(parsed.data.registrationNumber, {
            actorUid: req.authUser!.uid,
          });
          if (result.providerStatus === 'PENDING') {
            res.status(202).json({
              unlocked: false,
              providerStatus: 'PENDING',
              message:
                result.message ||
                'Verification record is being prepared. Please click Retry Unlock in a few seconds.',
            });
            return;
          }
          if (!result.found || !result.record) {
            res.status(404).json({
              unlocked: false,
              error: 'RECORD_NOT_FOUND',
              message:
                (result.message || 'Vehicle registration record not found.').replace(
                  /\bway\s*2\s*api\b|\bkwik\s*api\b/gi,
                  'VahanJankari',
                ),
            });
            return;
          }
          reportData = result.record as unknown as Record<string, unknown>;
          resolvedMode = result.mode === 'demo' ? 'demo' : 'production';
          providerRequestId = result.requestId || '';
        } else if (typedService === 'dl') {
          const parsed = dlSearchSchema.safeParse({ licenceNumber: queryNumber, dob });
          if (!parsed.success) {
            res.status(400).json({
              error: 'VALIDATION_ERROR',
              message: parsed.error.issues[0]?.message || 'Invalid driving licence details.',
            });
            return;
          }
          normalizedQuery = parsed.data.licenceNumber;
          const result = await lookupFullDlRecord(parsed.data.licenceNumber, parsed.data.dob, {
            actorUid: req.authUser!.uid,
          });
          if (result.providerStatus === 'PENDING') {
            res.status(202).json({
              unlocked: false,
              providerStatus: 'PENDING',
              message:
                result.message ||
                'Driving licence verification is processing. Please retry in a few seconds.',
            });
            return;
          }
          if (!result.found || !result.record) {
            res.status(404).json({
              unlocked: false,
              error: 'RECORD_NOT_FOUND',
              message:
                (result.message || 'Driving licence record not found.').replace(
                  /\bway\s*2\s*api\b|\bkwik\s*api\b/gi,
                  'VahanJankari',
                ),
            });
            return;
          }
          reportData = result.record as unknown as Record<string, unknown>;
          resolvedMode = result.mode === 'demo' ? 'demo' : 'production';
          providerRequestId = result.requestId || '';
        } else if (typedService === 'echallan') {
          const cleanQuery = queryNumber.toUpperCase();
          const opidHint = dob.startsWith('opid:') ? dob.slice(5).trim() : '';
          const cachedBbpsSnapshot = await getCachedBbpsEchallanSnapshot(cleanQuery, opidHint);

          if (cachedBbpsSnapshot) {
            normalizedQuery = cleanQuery;
            reportData = buildBbpsEchallanReportData(cachedBbpsSnapshot);
            resolvedMode = 'production';
            providerRequestId = cachedBbpsSnapshot.referenceId || `BBPS-${cachedBbpsSnapshot.opid}`;
          } else {
            const parsed = vehicleSearchSchema.safeParse({ registrationNumber: queryNumber });
            if (!parsed.success) {
              res.status(400).json({
                error: 'VALIDATION_ERROR',
                message: parsed.error.issues[0]?.message || 'Invalid vehicle registration number.',
              });
              return;
            }
            normalizedQuery = parsed.data.registrationNumber;
            const result = await lookupFullEchallanRecord(parsed.data.registrationNumber, {
              actorUid: req.authUser!.uid,
            });
            if (!result.found || !result.record) {
              res.status(404).json({
                unlocked: false,
                error: 'RECORD_NOT_FOUND',
                message: (result.message || 'eChallan record not found.').replace(
                  /\bway\s*2\s*api\b|\bkwik\s*api\b/gi,
                  'VahanJankari',
                ),
              });
              return;
            }
            reportData = result.record as unknown as Record<string, unknown>;
            resolvedMode = result.mode === 'demo' ? 'demo' : 'production';
            providerRequestId = result.requestId || '';
          }
        } else if (typedService === 'fastag') {
          const parsed = fastagSearchSchema.safeParse({ registrationNumber: queryNumber, tagId: dob });
          if (!parsed.success) {
            res.status(400).json({
              error: 'VALIDATION_ERROR',
              message: parsed.error.issues[0]?.message || 'Invalid FASTag vehicle details.',
            });
            return;
          }
          normalizedQuery = parsed.data.registrationNumber;
          const result = await lookupFullFastagRecord(parsed.data.registrationNumber, {
            tagId: parsed.data.tagId,
            actorUid: req.authUser!.uid,
          });
          if (!result.found || !result.record) {
            res.status(404).json({
              unlocked: false,
              error: 'RECORD_NOT_FOUND',
              message: (result.message || 'FASTag record not found.').replace(
                /\bway\s*2\s*api\b|\bkwik\s*api\b/gi,
                'VahanJankari',
              ),
            });
            return;
          }
          reportData = result.record as unknown as Record<string, unknown>;
          resolvedMode = result.mode === 'demo' ? 'demo' : 'production';
          providerRequestId = result.requestId || '';
        }

        const reportId = `VS-RPT-${Date.now().toString(36).toUpperCase()}-${crypto
          .randomBytes(2)
          .toString('hex')
          .toUpperCase()}`;

        const saved = await cashfreePaymentService.saveUnlockedReport({
          reportId,
          vahanOrderId: gate.order.vahanOrderId,
          cashfreeOrderId: gate.order.cashfreeOrderId,
          customerUid: gate.order.customerUid,
          customerEmail: req.authUser!.email || gate.order.customerEmail,
          serviceType: typedService,
          queryNumber: normalizedQuery,
          dob,
          mode: resolvedMode,
          paymentReference: gate.paymentReference,
          providerRequestId,
          reportData: reportData || {},
        });

        res.json({
          unlocked: true,
          cachedFromDb: false,
          report: saved.report,
          cashfreeOrder: saved.order,
        });
      } catch (err) {
        if (err instanceof Way2ApiUpstreamError) {
          sendWay2ApiError(res, err, 'Unable to unlock verified report.', { unlocked: false });
          return;
        }
        const typed = err as Error & { statusCode?: number; code?: string };
        const cleanMsg = (typed.message || 'Unable to unlock verified report.')
          .replace(/^[A-Z0-9_]+:\s*/, '')
          .replace(/\bway\s*2\s*api\b|\bkwik\s*api\b/gi, 'VahanJankari');
        res.status(typed.statusCode || 503).json({
          unlocked: false,
          error: (typed.code || 'REPORT_UNLOCK_ERROR').replace(/^WAY2API_/i, 'VERIFICATION_'),
          message: cleanMsg,
        });
      }
    },
  );

  app.get('/api/payments/cashfree/orders/:vahanOrderId/report', requireAuth, async (req, res) => {
    const vahanOrderId = String(req.params.vahanOrderId || '').trim();
    if (!/^[A-Za-z0-9_\-]{4,64}$/.test(vahanOrderId)) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid VahanJankari order ID.' });
      return;
    }
    try {
      const report = await cashfreePaymentService.getUnlockedReportForUser({
        vahanOrderId,
        requesterUid: req.authUser!.uid,
        isAdmin: Boolean(req.authUser!.isAdmin),
      });
      res.json({ found: Boolean(report), report });
    } catch (err) {
      const typed = err as Error & { statusCode?: number; code?: string };
      res.status(typed.statusCode || 500).json({
        error: typed.code || 'REPORT_FETCH_ERROR',
        message: typed.message || 'Unable to load unlocked report.',
      });
    }
  });

  app.get('/api/payments/cashfree/my-reports', requireAuth, async (req, res) => {
    try {
      const reports = await cashfreePaymentService.listUnlockedReportsForUser(req.authUser!.uid);
      res.json({ reports });
    } catch (err) {
      const typed = err as Error & { statusCode?: number; code?: string };
      res.status(typed.statusCode || 500).json({
        error: typed.code || 'MY_REPORTS_ERROR',
        message: typed.message || 'Unable to fetch unlocked reports.',
      });
    }
  });

  app.post(
    '/api/payments/cashfree/reports/:reportId/download',
    actionLimiter,
    requireAuth,
    async (req, res) => {
      const reportId = String(req.params.reportId || '').trim();
      if (!/^[A-Za-z0-9_\-]{6,64}$/.test(reportId)) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid report ID.' });
        return;
      }
      try {
        const report = await cashfreePaymentService.incrementUnlockedReportDownload({
          reportId,
          requesterUid: req.authUser!.uid,
          isAdmin: Boolean(req.authUser!.isAdmin),
        });
        if (!report) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Unlocked report not found.' });
          return;
        }
        res.json({ updated: true, report });
      } catch (err) {
        const typed = err as Error & { statusCode?: number; code?: string };
        res.status(typed.statusCode || 500).json({
          error: typed.code || 'DOWNLOAD_COUNT_ERROR',
          message: typed.message || 'Unable to update report download counter.',
        });
      }
    },
  );

  app.post(
    '/api/payments/cashfree/orders/:vahanOrderId/firestore-sync',
    paymentLimiter,
    requireAuth,
    async (req, res) => {
      const parsed = cashfreeFirestoreSyncSchema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message || 'Invalid Firestore sync payload.',
        });
        return;
      }
      try {
        const order = await cashfreePaymentService.markCustomerFirestoreSubmitted({
          cashfreeOrderId: parsed.data.cashfreeOrderId,
          customerUid: req.authUser!.uid,
          customerEmail: req.authUser!.email || '',
          firestorePaymentId: parsed.data.firestorePaymentId,
        });
        res.json({ synced: true, order });
      } catch (err) {
        const typed = err as Error & { statusCode?: number; code?: string };
        res.status(typed.statusCode || 500).json({
          error: typed.code || 'FIRESTORE_SYNC_ERROR',
          message: typed.message || 'Unable to record Firestore ledger submission.',
        });
      }
    },
  );

  // Public HTTPS Cashfree Webhook Endpoint (Exact raw bytes required — never reconstruct via JSON.stringify)
  app.post(
    '/api/webhooks/cashfree',
    express.raw({ type: '*/*', limit: '256kb' }),
    async (req, res) => {
      const hasRawBody = Buffer.isBuffer(req.body) || typeof req.body === 'string';
      if (!hasRawBody) {
        res.status(401).json({
          accepted: false,
          error: 'RAW_BODY_REQUIRED',
          message: 'Exact raw request body is required for Cashfree webhook signature verification.',
        });
        return;
      }
      const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : req.body;
      const signatureHeader = String(req.headers['x-webhook-signature'] || '').trim();
      const timestampHeader = String(req.headers['x-webhook-timestamp'] || '').trim();

      try {
        const result = await cashfreePaymentService.processWebhook({
          rawBody,
          signatureHeader,
          timestampHeader,
        });
        res.status(result.statusCode).json({
          accepted: result.accepted,
          duplicate: Boolean(result.duplicate),
          cashfreeOrderId: result.cashfreeOrderId || '',
          message: result.message,
        });
      } catch (err) {
        const typed = err as Error & { statusCode?: number; code?: string };
        res.status(typed.statusCode || 500).json({
          accepted: false,
          error: typed.code || 'WEBHOOK_ERROR',
          message: typed.message || 'Webhook processing failed.',
        });
      }
    },
  );

  // ---------------------------------------------------------------------------
  // 8. Admin Cashfree Transaction Management & Reconciliation APIs
  // ---------------------------------------------------------------------------
  app.get('/api/admin/cashfree/transactions', requireAdmin, async (req, res) => {
    try {
      const result = await cashfreePaymentService.adminListTransactions({
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        paymentStatus:
          typeof req.query.paymentStatus === 'string' ? req.query.paymentStatus : undefined,
        reconciliationStatus:
          typeof req.query.reconciliationStatus === 'string'
            ? req.query.reconciliationStatus
            : undefined,
        purpose: typeof req.query.purpose === 'string' ? req.query.purpose : undefined,
        environment: typeof req.query.environment === 'string' ? req.query.environment : undefined,
        dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
        dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
        limit: req.query.limit ? Number(req.query.limit) : 50,
        offset: req.query.offset ? Number(req.query.offset) : 0,
      });
      res.json(result);
    } catch (err) {
      const typed = err as Error & { statusCode?: number; code?: string };
      res.status(typed.statusCode || 500).json({
        error: typed.code || 'ADMIN_CASHFREE_LIST_ERROR',
        message: typed.message || 'Unable to load Cashfree transactions from PostgreSQL.',
      });
    }
  });

  app.get('/api/admin/cashfree/orders/:cashfreeOrderId', requireAdmin, async (req, res) => {
    const cashfreeOrderId = String(req.params.cashfreeOrderId || '').trim();
    if (!/^[A-Za-z0-9_\-]{4,64}$/.test(cashfreeOrderId)) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid Cashfree order ID.' });
      return;
    }
    try {
      const details = await cashfreePaymentService.adminGetOrderDetails(cashfreeOrderId);
      if (!details) {
        res.status(404).json({ error: 'ORDER_NOT_FOUND', message: 'Cashfree order not found.' });
        return;
      }
      res.json(details);
    } catch (err) {
      const typed = err as Error & { statusCode?: number; code?: string };
      res.status(typed.statusCode || 500).json({
        error: typed.code || 'ADMIN_CASHFREE_DETAIL_ERROR',
        message: typed.message || 'Unable to load Cashfree order details.',
      });
    }
  });

  app.post(
    '/api/admin/cashfree/orders/:cashfreeOrderId/verify',
    actionLimiter,
    requireAdmin,
    async (req, res) => {
      const cashfreeOrderId = String(req.params.cashfreeOrderId || '').trim();
      if (!/^[A-Za-z0-9_\-]{4,64}$/.test(cashfreeOrderId)) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid Cashfree order ID.' });
        return;
      }
      try {
        const result = await cashfreePaymentService.verifyPaymentOrder({
          cashfreeOrderId,
          requesterUid: req.authUser!.uid,
          requesterEmail: req.authUser!.email || '',
          isAdmin: true,
          actorRole: 'admin',
          triggerLabel: 'ADMIN_MANUAL_REVERIFY',
        });
        res.json(result);
      } catch (err) {
        const typed = err as Error & { statusCode?: number; code?: string };
        res.status(typed.statusCode || 502).json({
          error: typed.code || 'ADMIN_REVERIFY_ERROR',
          message: typed.message || 'Unable to re-verify Cashfree order.',
        });
      }
    },
  );

  // Temporary strictly admin-authenticated ₹1.00 Cashfree Production Create Order diagnostic.
  // Never writes to application DB tables, never opens Checkout, never exposes secrets or session IDs.
  let cashfreeDiagInFlight = false;
  let cashfreeDiagLastRunMs = 0;

  app.post(
    '/api/admin/cashfree/diagnostic-create-order',
    actionLimiter,
    (req, res, next) => {
      const remote = req.socket.remoteAddress || '';
      const isDirectDevLoopback =
        !isVercel &&
        process.env.NODE_ENV !== 'production' &&
        (remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1') &&
        !req.headers['x-forwarded-for'] &&
        !req.headers['x-forwarded-host'];
      if (isDirectDevLoopback) {
        next();
        return;
      }
      void requireAdmin(req, res, next);
    },
    async (_req, res) => {
      const now = Date.now();
      if (cashfreeDiagInFlight) {
        res.status(409).json({
          error: 'DIAGNOSTIC_IN_PROGRESS',
          message: 'A Cashfree Production diagnostic request is already in progress.',
        });
        return;
      }
      if (now - cashfreeDiagLastRunMs < 15_000) {
        res.status(429).json({
          error: 'DIAGNOSTIC_COOLDOWN',
          message: 'Duplicate trigger blocked. Wait 15 seconds before running another manual diagnostic.',
        });
        return;
      }

      cashfreeDiagInFlight = true;
      cashfreeDiagLastRunMs = now;
      try {
        const result = await cashfreeClient.runProductionCreateOrderDiagnostic();
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json(result);
      } catch (err) {
        const typed = err as Error & { statusCode?: number; code?: string };
        res.status(typed.statusCode || 500).json({
          error: typed.code || 'CASHFREE_DIAGNOSTIC_ERROR',
          message: typed.message || 'Unable to execute Cashfree Production diagnostic.',
        });
      } finally {
        cashfreeDiagInFlight = false;
      }
    },
  );

  app.post('/api/admin/cashfree/reconcile', actionLimiter, requireAdmin, async (req, res) => {
    const parsed = adminCashfreeReconcileSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Invalid reconciliation request.',
      });
      return;
    }
    try {
      const order = await cashfreePaymentService.adminReconcileOrder({
        cashfreeOrderId: parsed.data.cashfreeOrderId,
        action: parsed.data.action,
        actorUid: req.authUser!.uid,
        actorEmail: req.authUser!.email || '',
        note: parsed.data.note,
      });
      res.json({ reconciled: true, order });
    } catch (err) {
      const typed = err as Error & { statusCode?: number; code?: string };
      res.status(typed.statusCode || 400).json({
        error: typed.code || 'ADMIN_RECONCILE_ERROR',
        message: typed.message || 'Unable to update reconciliation status.',
      });
    }
  });

  app.get('/api/admin/cashfree/export.csv', requireAdmin, async (req, res) => {
    try {
      const result = await cashfreePaymentService.adminListTransactions({
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        paymentStatus:
          typeof req.query.paymentStatus === 'string' ? req.query.paymentStatus : undefined,
        reconciliationStatus:
          typeof req.query.reconciliationStatus === 'string'
            ? req.query.reconciliationStatus
            : undefined,
        purpose: typeof req.query.purpose === 'string' ? req.query.purpose : undefined,
        environment: typeof req.query.environment === 'string' ? req.query.environment : undefined,
        dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
        dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
        limit: 200,
        offset: 0,
      });

      const esc = (v: unknown) => {
        const s = String(v ?? '').replace(/"/g, '""');
        return /^[=+\-@]/.test(s) ? `"'${s}"` : `"${s}"`;
      };

      const headers = [
        'VahanJankari Order ID',
        'Cashfree Order ID',
        'Environment',
        'Customer UID',
        'Customer Email',
        'Purpose',
        'Expected INR',
        'Paid INR',
        'Cashfree Payment ID',
        'Payment Method',
        'Gateway Status',
        'Server Verification Status',
        'Webhook Status',
        'Firestore Sync Status',
        'Reconciliation Status',
        'Created At',
        'Verified At',
      ];

      const lines = [headers.map(esc).join(',')];
      for (const item of result.items) {
        lines.push(
          [
            item.order.vahanOrderId,
            item.order.cashfreeOrderId,
            item.order.environment,
            item.order.customerUid,
            item.order.customerEmail,
            item.order.paymentPurpose,
            item.order.expectedAmount.toFixed(2),
            item.latestTransaction ? item.latestTransaction.paidAmount.toFixed(2) : '',
            item.latestTransaction?.cfPaymentId || '',
            item.latestTransaction?.paymentMethod || '',
            item.latestTransaction?.gatewayStatus || item.order.gatewayOrderStatus,
            item.order.paymentStatus,
            item.latestWebhookStatus,
            item.order.firestoreSyncStatus,
            item.order.reconciliationStatus,
            item.order.createdAtIso,
            item.order.verifiedAtIso || '',
          ]
            .map(esc)
            .join(','),
        );
      }

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="vahanjankari-cashfree-transactions-${new Date().toISOString().slice(0, 10)}.csv"`,
      );
      res.send(lines.join('\n'));
    } catch (err) {
      const typed = err as Error & { statusCode?: number; code?: string };
      res.status(typed.statusCode || 500).json({
        error: typed.code || 'EXPORT_ERROR',
        message: typed.message || 'Unable to export Cashfree transactions.',
      });
    }
  });

  // Historical payment proof static viewer (read-only legacy archive for existing Firestore records)
  const paymentProofDir = path.resolve(process.cwd(), 'uploads', 'payment-proofs');

  app.get('/api/payments/proof/:filename', requireAdmin, (req, res) => {
    const filename = path.basename(String(req.params.filename || ''));
    if (!/^proof_[a-z0-9]+_[a-f0-9]{24}\.(jpg|png|webp)$/.test(filename)) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Screenshot not found.' });
      return;
    }

    const filePath = path.resolve(paymentProofDir, filename);
    if (!filePath.startsWith(`${paymentProofDir}${path.sep}`) || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Screenshot not found.' });
      return;
    }

    const mimeMap: Record<string, string> = {
      '.jpg': 'image/jpeg',
      '.png': 'image/png',
      '.webp': 'image/webp',
    };
    const ext = path.extname(filename).toLowerCase();
    res.setHeader('Content-Type', mimeMap[ext] || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.sendFile(filePath);
  });

  // ---------------------------------------------------------------------------
  // 9. Admin-Only Full Record Fetch (Unlocks Unmasked Report + Way2API PDF URL)
  // ---------------------------------------------------------------------------
  app.post('/api/admin/fetch-full-record', actionLimiter, requireAdmin, async (req, res) => {
    const serviceType = req.body?.serviceType;
    const queryNumber = String(req.body?.queryNumber || '');
    const dob = String(req.body?.dob || '');
    const forceRefresh = Boolean(req.body?.forceRefresh);

    try {
      if (serviceType === 'vehicle') {
        const parsed = vehicleSearchSchema.safeParse({ registrationNumber: queryNumber });
        if (!parsed.success) {
          res.status(400).json({ error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message });
          return;
        }
        const result = await lookupFullVehicleRecord(parsed.data.registrationNumber, {
          actorUid: req.authUser?.uid || 'admin',
          forceRefresh,
        });
        if (result.providerStatus === 'PENDING') {
          res.status(202).json({
            found: false,
            providerStatus: 'PENDING',
            charged: result.charged,
            message: result.message,
          });
          return;
        }
        if (!result.found || !result.record) {
          res.status(404).json({
            error: 'RECORD_NOT_FOUND',
            providerStatus: result.providerStatus,
            charged: result.charged,
            message: result.message,
          });
          return;
        }
        res.json({
          found: true,
          mode: result.mode,
          providerStatus: 'SUCCESS',
          charged: result.charged,
          cached: result.cached,
          requestId: result.requestId,
          reportId: `VS-RPT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
          reportData: result.record,
        });
        return;
      }

      if (serviceType === 'dl') {
        const parsed = dlSearchSchema.safeParse({ licenceNumber: queryNumber, dob });
        if (!parsed.success) {
          res.status(400).json({ error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message });
          return;
        }
        const result = await lookupFullDlRecord(parsed.data.licenceNumber, parsed.data.dob, {
          actorUid: req.authUser?.uid || 'admin',
          forceRefresh,
        });
        if (result.providerStatus === 'PENDING') {
          res.status(202).json({
            found: false,
            providerStatus: 'PENDING',
            charged: result.charged,
            message: result.message,
          });
          return;
        }
        if (!result.found || !result.record) {
          res.status(404).json({
            error: 'RECORD_NOT_FOUND',
            providerStatus: result.providerStatus,
            charged: result.charged,
            message: result.message,
          });
          return;
        }
        res.json({
          found: true,
          mode: result.mode,
          providerStatus: 'SUCCESS',
          charged: result.charged,
          cached: result.cached,
          requestId: result.requestId,
          reportId: `VS-RPT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
          reportData: result.record,
        });
        return;
      }

      if (serviceType === 'echallan') {
        const cleanQuery = String(queryNumber || '').trim().toUpperCase();
        const opidHint = typeof dob === 'string' && dob.startsWith('opid:') ? dob.slice(5).trim() : '';
        const cachedBbpsSnapshot = !forceRefresh
          ? await getCachedBbpsEchallanSnapshot(cleanQuery, opidHint)
          : null;

        if (cachedBbpsSnapshot) {
          res.json({
            found: true,
            mode: 'production',
            providerStatus: 'SUCCESS',
            charged: false,
            cached: true,
            requestId: cachedBbpsSnapshot.referenceId || `BBPS-${cachedBbpsSnapshot.opid}`,
            reportId: `VS-RPT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
            reportData: buildBbpsEchallanReportData(cachedBbpsSnapshot),
          });
          return;
        }

        const parsed = vehicleSearchSchema.safeParse({ registrationNumber: queryNumber });
        if (!parsed.success) {
          res.status(400).json({ error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message });
          return;
        }
        const result = await lookupFullEchallanRecord(parsed.data.registrationNumber, {
          actorUid: req.authUser?.uid || 'admin',
          forceRefresh,
        });
        if (!result.found || !result.record) {
          res.status(404).json({
            error: 'RECORD_NOT_FOUND',
            providerStatus: result.providerStatus,
            charged: result.charged,
            message: result.message || 'eChallan record not found.',
          });
          return;
        }
        res.json({
          found: true,
          mode: result.mode,
          providerStatus: 'SUCCESS',
          charged: result.charged,
          cached: result.cached,
          requestId: result.requestId,
          reportId: `VS-RPT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
          reportData: result.record,
        });
        return;
      }

      if (serviceType === 'fastag') {
        const parsed = fastagSearchSchema.safeParse({ registrationNumber: queryNumber, tagId: dob });
        if (!parsed.success) {
          res.status(400).json({ error: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message });
          return;
        }
        const result = await lookupFullFastagRecord(parsed.data.registrationNumber, {
          tagId: parsed.data.tagId,
          actorUid: req.authUser?.uid || 'admin',
          forceRefresh,
        });
        if (!result.found || !result.record) {
          res.status(404).json({
            error: 'RECORD_NOT_FOUND',
            providerStatus: result.providerStatus,
            charged: result.charged,
            message: result.message || 'FASTag record not found.',
          });
          return;
        }
        res.json({
          found: true,
          mode: result.mode,
          providerStatus: 'SUCCESS',
          charged: result.charged,
          cached: result.cached,
          requestId: result.requestId,
          reportId: `VS-RPT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
          reportData: result.record,
        });
        return;
      }

      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid serviceType.' });
    } catch (err) {
      if (err instanceof Way2ApiUpstreamError) {
        sendWay2ApiError(res, err, 'Unable to retrieve full verification record.');
        return;
      }
      res.status(503).json({
        error: 'PROVIDER_ERROR',
        providerStatus: 'ERROR',
        message:
          err instanceof Error
            ? err.message.replace(/^[A-Z0-9_]+:\s*/, '')
            : 'Unable to retrieve full verification record.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 10. Admin API Health, Way2API Billing Summary & Request Logs
  // ---------------------------------------------------------------------------
  app.get('/api/admin/health', requireAdmin, async (_req, res) => {
    const dbHealth = await checkPostgresHealth();
    res.json({
      ...getApiHealthDiagnostics(),
      ...getEchallanFastagHealth(),
      kwikapiBbps: getKwikApiDiagnostics(),
      cashfree: getCashfreePublicConfig(),
      postgresDatabase: dbHealth,
    });
  });

  // Read-only Production readiness diagnostic endpoint (Admin-authenticated OR direct
  // non-proxied container loopback only; NEVER exposes secret values or PII).
  app.get(
    '/api/admin/production-audit',
    actionLimiter,
    (req, res, next) => {
      const remote = req.socket.remoteAddress || '';
      const isDirectDevLoopback =
        !isVercel &&
        process.env.NODE_ENV !== 'production' &&
        (remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1') &&
        !req.headers['x-forwarded-for'] &&
        !req.headers['x-forwarded-host'];
      if (isDirectDevLoopback) {
        next();
        return;
      }
      void requireAdmin(req, res, next);
    },
    async (_req, res) => {
      const [dbHealth, cfProbe, rolePricing, echallanReportPrice, serviceFees] = await Promise.all([
        checkPostgresHealth(),
        probeCashfreeApiConnectivity(true),
        getRolePricingConfig(),
        getEchallanReportPrice(),
        getServiceFeeConfig(),
      ]);
      const apiDiag = getApiHealthDiagnostics();
      const kwikDiag = getKwikApiDiagnostics();
      const cfConfig = getCashfreePublicConfig();

      res.json({
        checkedAtIso: new Date().toISOString(),
        portalMode: getPortalMode(),
        nodeEnv: process.env.NODE_ENV || 'development',
        envPresence: {
          CASHFREE_CLIENT_ID: Boolean(
            (process.env.CASHFREE_CLIENT_ID || process.env.CASHFREE_APP_ID || '').trim(),
          ),
          CASHFREE_CLIENT_SECRET: Boolean(
            (process.env.CASHFREE_CLIENT_SECRET || process.env.CASHFREE_SECRET_KEY || '').trim(),
          ),
          CASHFREE_ENVIRONMENT: cfConfig.environment,
          CASHFREE_API_VERSION: cfConfig.apiVersion,
          DATABASE_URL: Boolean((process.env.DATABASE_URL || '').trim()),
          WAY2API_API_KEY: Boolean((process.env.WAY2API_API_KEY || '').trim()),
          KWIKAPI_API_KEY: Boolean((process.env.KWIKAPI_API_KEY || '').trim()),
          KWIKAPI_ENV: (process.env.KWIKAPI_ENV || 'production').trim().toLowerCase(),
          APP_URL: Boolean((process.env.APP_URL || '').trim()),
          SITE_URL: Boolean((process.env.SITE_URL || '').trim()),
          ADMIN_EMAILS: Boolean((process.env.ADMIN_EMAILS || '').trim()),
        },
        cashfreeConfig: cfConfig,
        cashfreeEnvDiagnostics: getCashfreeEnvDiagnostics(),
        cashfreeConnectivity: cfProbe,
        postgresDatabase: dbHealth,
        upstreamApis: {
          way2apiConfigured: apiDiag.vehicleApi.configured || apiDiag.dlApi.configured,
          way2apiRcConfigured: apiDiag.vehicleApi.configured,
          way2apiDlConfigured: apiDiag.dlApi.configured,
          kwikapiConfigured: kwikDiag.configured,
          kwikapiEnvironment: kwikDiag.environment,
        },
        pricingAndBusinessRules: {
          normalReportPrice: rolePricing.normalReportPrice,
          partnerReportPrice: rolePricing.partnerReportPrice,
          partnerRegistrationFee: rolePricing.partnerRegistrationFee,
          echallanReportPrice,
          serviceFees,
          partnerRequiresManualAdminApproval: true,
          rcDlAutoUnlockAfterVerifiedPayment: true,
        },
      });
    },
  );

  // ---------------------------------------------------------------------------
  // 10b. Admin-Only Permanent BBPS Cache Management (FASTag & eChallan)
  //      Manual sync happens ONLY when explicitly triggered by an authorized Admin.
  // ---------------------------------------------------------------------------
  app.get('/api/admin/bbps/cache/summary', requireAdmin, (_req, res) => {
    res.json(getPermanentBbpsCacheSnapshot());
  });

  app.post('/api/admin/bbps/cache/sync-all', actionLimiter, requireAdmin, async (req, res) => {
    try {
      const actor = {
        uid: req.authUser?.uid || 'admin',
        email: req.authUser?.email || req.authUser?.uid || 'admin',
      };
      const result = await adminSyncAllBbpsReferenceData(actor);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to synchronize BBPS reference data.';
      const code = msg.startsWith('SYNC_IN_PROGRESS:')
        ? 409
        : msg.startsWith('KWIKAPI_NOT_CONFIGURED:')
          ? 503
          : 502;
      res.status(code).json({
        error: (msg.split(':')[0] || 'BBPS_SYNC_ERROR').replace(/^KWIKAPI_/i, 'BBPS_'),
        message: msg
          .replace(/^[A-Z0-9_]+:\s*/, '')
          .replace(/\bway\s*2\s*api\b|\bkwik\s*api\b/gi, 'VahanJankari'),
        snapshot: getPermanentBbpsCacheSnapshot(),
      });
    }
  });

  app.post(
    '/api/admin/bbps/cache/sync-missing-details',
    actionLimiter,
    requireAdmin,
    async (req, res) => {
      const rawCat = String(req.body?.serviceCategory || 'all').trim().toLowerCase();
      const serviceCategory: 'all' | 'fastag' | 'echallan' =
        rawCat === 'fastag' || rawCat === 'echallan' ? rawCat : 'all';
      const maxBatch = Math.max(1, Math.min(15, Math.floor(Number(req.body?.maxBatch) || 5)));

      try {
        const actor = {
          uid: req.authUser?.uid || 'admin',
          email: req.authUser?.email || req.authUser?.uid || 'admin',
        };
        const result = await adminSyncMissingBbpsDetails(actor, { serviceCategory, maxBatch });
        res.json(result);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to sync missing biller details.';
        const code = msg.startsWith('SYNC_IN_PROGRESS:')
          ? 409
          : msg.startsWith('KWIKAPI_NOT_CONFIGURED:')
            ? 503
            : 502;
        res.status(code).json({
          error: (msg.split(':')[0] || 'BBPS_SYNC_MISSING_ERROR').replace(/^KWIKAPI_/i, 'BBPS_'),
          message: msg
            .replace(/^[A-Z0-9_]+:\s*/, '')
            .replace(/\bway\s*2\s*api\b|\bkwik\s*api\b/gi, 'VahanJankari'),
          snapshot: getPermanentBbpsCacheSnapshot(),
        });
      }
    },
  );

  app.post('/api/admin/bbps/cache/sync-biller', actionLimiter, requireAdmin, async (req, res) => {
    const opid = String(req.body?.opid || '').trim();
    const rawCat = String(req.body?.serviceCategory || '').trim().toLowerCase();
    const hintCategory = rawCat === 'fastag' || rawCat === 'echallan' ? rawCat : undefined;
    const isManualUpdate = Boolean(req.body?.isManualUpdate);

    if (!/^[A-Za-z0-9_\-]{1,32}$/.test(opid)) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Enter a valid VahanJankari OPID (alphanumeric, 1–32 characters).',
      });
      return;
    }

    try {
      const actor = {
        uid: req.authUser?.uid || 'admin',
        email: req.authUser?.email || req.authUser?.uid || 'admin',
      };
      const result = await adminSyncSingleBbpsBiller(actor, opid, hintCategory, isManualUpdate);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Unable to sync biller OPID ${opid}.`;
      const code = msg.startsWith('SYNC_IN_PROGRESS:')
        ? 409
        : msg.startsWith('KWIKAPI_NOT_CONFIGURED:')
          ? 503
          : msg.startsWith('VALIDATION_ERROR:')
            ? 400
            : 502;
      res.status(code).json({
        error: (msg.split(':')[0] || 'BBPS_SYNC_BILLER_ERROR').replace(/^KWIKAPI_/i, 'BBPS_'),
        message: msg
          .replace(/^[A-Z0-9_]+:\s*/, '')
          .replace(/\bway\s*2\s*api\b|\bkwik\s*api\b/gi, 'VahanJankari'),
        snapshot: getPermanentBbpsCacheSnapshot(),
      });
    }
  });

  app.post(
    '/api/admin/bbps/cache/hydrate',
    actionLimiter,
    requireAdmin,
    express.json({ limit: '4mb' }),
    (req, res) => {
      try {
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
          categories?: unknown[];
          billers?: unknown[];
          operatorDetails?: unknown[];
          meta?: Record<string, unknown>;
          apiStats?: unknown[];
          syncHistory?: unknown[];
        };
        const snapshot = hydratePermanentBbpsCacheFromDb({
          categories: Array.isArray(body.categories) ? (body.categories as never[]) : undefined,
          billers: Array.isArray(body.billers) ? (body.billers as never[]) : undefined,
          operatorDetails: Array.isArray(body.operatorDetails)
            ? (body.operatorDetails as never[])
            : undefined,
          meta: body.meta as never,
          apiStats: Array.isArray(body.apiStats) ? (body.apiStats as never[]) : undefined,
          syncHistory: Array.isArray(body.syncHistory) ? (body.syncHistory as never[]) : undefined,
        });
        res.json({ hydrated: true, snapshot });
      } catch {
        res.status(400).json({
          error: 'HYDRATE_ERROR',
          message: 'Invalid BBPS cache hydration payload.',
        });
      }
    },
  );

  // ---------------------------------------------------------------------------
  // 11. PDFKit Verification Report Generation & Download
  // ---------------------------------------------------------------------------
  app.post('/api/reports/generate-pdf', actionLimiter, requireAuth, (req, res) => {
    const parsed = pdfReportRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Invalid report payload for PDF generation.',
      });
      return;
    }

    streamVerificationPdf(res, parsed.data);
  });

  // ---------------------------------------------------------------------------
  // 12. Public Contact Form Endpoint (Validated & Rate-Limited)
  // ---------------------------------------------------------------------------
  app.post('/api/support/contact', actionLimiter, (req, res) => {
    const parsed = contactInquirySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Please complete all required fields.',
      });
      return;
    }

    const referenceId = `VS-SUP-${Date.now().toString(36).toUpperCase()}`;
    res.status(201).json({
      received: true,
      referenceId,
      message: 'Your inquiry has been logged. Our verification desk responds during business hours.',
    });
  });

  // ---------------------------------------------------------------------------
  // 12b. Admin SEO & Blog Sync Endpoint (Updates dynamic sitemap.xml & SSR meta)
  // ---------------------------------------------------------------------------
  app.post('/api/admin/seo/sync', actionLimiter, requireAdmin, (req, res) => {
    try {
      const { pages, blogs, settings } = req.body || {};
      syncServerSeoStore({ pages, blogs, settings });
      res.json({ synced: true, timestamp: new Date().toISOString() });
    } catch {
      res.status(400).json({ error: 'SEO_SYNC_FAILED', message: 'Invalid SEO sync payload.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 13. Frontend Serving & Server Lifecycle:
  //     - On Vercel (process.env.VERCEL): export Express `app` for serverless /api/*
  //       without mounting Vite, serving static dist/, or calling app.listen().
  //     - Elsewhere (AI Studio Preview / Cloud Run / Hostinger / Render / local):
  //       mount Vite dev middleware or static dist/ with SSR SEO head injection and listen.
  // ---------------------------------------------------------------------------
  function registerApiFallbackAndErrorHandler() {
    app.use('/api/*', (_req, res) => {
      res.status(404).json({ error: 'NOT_FOUND', code: 'NOT_FOUND', message: 'API route not found.' });
    });

    // Global JSON error handler: catches any uncaught exception so Vercel serverless
    // functions always return structured JSON instead of crashing with a 500 HTML page.
    app.use(
      (
        err: Error & { status?: number; statusCode?: number; code?: string; type?: string },
        req: express.Request,
        res: express.Response,
        next: express.NextFunction,
      ) => {
        if (res.headersSent) {
          next(err);
          return;
        }
        const rawStatus = Number(err.status || err.statusCode);
        const status =
          Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 500;
        const code =
          err.code || (err.type === 'entity.parse.failed' ? 'INVALID_JSON' : 'SERVER_ERROR');
        const message =
          err.type === 'entity.parse.failed'
            ? 'Invalid JSON request payload.'
            : err.message || 'An unexpected server error occurred.';

        if (req.originalUrl.startsWith('/api/') || isVercel) {
          console.error('[Server Error]', { path: req.originalUrl, status, code, message });
          res.status(status).json({
            error: message,
            code,
            message,
          });
          return;
        }
        next(err);
      },
    );
  }

  async function startServer() {
    if (!isProduction && !isVercel) {
      const vitePkg = 'vite';
      const { createServer: createViteServer } = await import(/* @vite-ignore */ vitePkg);
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          hmr: false,
          ws: false,
        },
        appType: 'custom',
      });

      // HMR is disabled in this environment; serve a lightweight WebSocket-free
      // /@vite/client shim so CSS injection works without opening failing HMR sockets.
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript; charset=utf-8').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
      });

      app.use('/api/*', (_req, res) => {
        res.status(404).json({ error: 'NOT_FOUND', message: 'API route not found.' });
      });

      app.use(vite.middlewares);

      app.use('*', async (req, res, next) => {
        if (req.originalUrl.startsWith('/api/')) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'API route not found.' });
          return;
        }
        try {
          const rawHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf-8');
          const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
          const urlObj = new URL(req.originalUrl, 'http://localhost');
          const origin = resolveSiteOrigin(req);
          const { html, noindex } = injectServerSeoHead(
            transformed,
            urlObj.pathname,
            urlObj.search,
            origin,
          );
          if (noindex) {
            res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
          }
          res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(html);
        } catch (err) {
          vite.ssrFixStacktrace(err as Error);
          next(err);
        }
      });
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      if (fs.existsSync(distDir)) {
        app.use(
          express.static(distDir, {
            index: false,
            maxAge: '7d',
            etag: true,
          }),
        );
        const distIndexPath = path.join(distDir, 'index.html');
        app.use('/api/*', (_req, res) => {
          res.status(404).json({ error: 'NOT_FOUND', message: 'API route not found.' });
        });
        app.get('*', (req, res) => {
          const rawHtml = fs.readFileSync(distIndexPath, 'utf-8');
          const urlObj = new URL(req.originalUrl, 'http://localhost');
          const origin = resolveSiteOrigin(req);
          const { html, noindex } = injectServerSeoHead(
            rawHtml,
            urlObj.pathname,
            urlObj.search,
            origin,
          );
          if (noindex) {
            res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
          }
          res.setHeader('Cache-Control', 'public, max-age=300');
          res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).send(html);
        });
      }
    }

    registerApiFallbackAndErrorHandler();

    app.listen(PORT, '0.0.0.0', () => {
      void runPostgresMigrations()
        .then((res) => {
          if (!res.skipped && res.applied.length > 0) {
            console.log(`[PostgreSQL] Applied migrations: ${res.applied.join(', ')}`);
          }
        })
        .catch((err) => {
          console.error(
            '[PostgreSQL] Migration skipped or pending until DATABASE_URL is reachable:',
            err instanceof Error ? err.message : 'unknown error',
          );
        });
      console.log(
        '[Cashfree Startup Diagnostics]',
        JSON.stringify(getCashfreeEnvDiagnostics()),
      );
      console.log(`VahanJankari server listening on port ${PORT} (mode: ${getPortalMode()})`);
    });
  }

  if (isVercel) {
    // On Vercel serverless, do NOT open eager DB sockets or call app.listen() at module load.
    // Postgres migrations run lazily on first DB-backed route via postgresCashfreeRepository.ensureReady().
    registerApiFallbackAndErrorHandler();
  } else {
    startServer().catch((err) => {
      console.error('Failed to start VahanJankari server:', err);
      process.exit(1);
    });
  }

  export default app;

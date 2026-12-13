import fs from 'fs';
import path from 'path';
import express, { type Express } from 'express';
import { getEnvConfig } from './config/env.js';
import { checkDatabaseHealth } from './database/client.js';
import { buildOpenApiSpec, renderSwaggerUiHtml } from './docs/openapi.js';
import { getCashfreePublicConfig } from './integrations/cashfree.js';
import { applySecurityMiddleware, generalApiLimiter } from './middleware/security.js';
import {
  getPortalSettingsRepo,
  getSeoPagesRepo,
  listBlogPostsRepo,
} from './repositories/portalRepository.js';
import { partnerRouter } from './routes/partnerRoutes.js';
import { paymentRouter } from './routes/paymentRoutes.js';
import { portalRouter } from './routes/portalRoutes.js';
import { verificationRouter } from './routes/verificationRoutes.js';
import { asyncHandler, globalErrorHandler } from './utils/errors.js';

export interface CreateAppOptions {
  /** Path to the built Vite frontend directory (`dist/`) for same-origin production serving */
  staticDir?: string;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  applySecurityMiddleware(app);

  // Apply general rate limiter to /api except webhook ingestion
  app.use('/api', (req, res, next) => {
    if (req.path === '/webhooks/cashfree') return next();
    return generalApiLimiter(req, res, next);
  });

  // Health probe (always returns 200 with secret-free subsystem status)
  app.get(
    '/api/health',
    asyncHandler(async (_req, res) => {
      const cfg = getEnvConfig();
      const [dbHealth, settings] = await Promise.all([
        checkDatabaseHealth(),
        getPortalSettingsRepo(),
      ]);

      res.status(200).json({
        status: dbHealth.connected ? 'ok' : 'degraded',
        portalMode: 'production',
        paymentGateway: 'cashfree',
        backend: 'express-supabase-drizzle',
        services: ['rc', 'dl'],
        defaultReportPrice: settings.reportPrice,
        partnerReportPrice: settings.partnerReportPrice,
        partnerRegistrationFee: settings.partnerRegistrationFee,
        supabase: {
          configured: cfg.supabase.configured,
          authConfigured: cfg.supabase.authConfigured,
          missingVariables: cfg.supabase.missingVariables,
        },
        database: dbHealth,
        cashfree: getCashfreePublicConfig(),
        way2api: {
          configured: cfg.way2api.configured,
        },
        timestamp: new Date().toISOString(),
      });
    }),
  );

  // Readiness probe for container orchestrators
  app.get(
    '/api/ready',
    asyncHandler(async (_req, res) => {
      const dbHealth = await checkDatabaseHealth();
      if (!dbHealth.connected) {
        res.status(503).json({
          ready: false,
          reason: dbHealth.message,
          timestamp: new Date().toISOString(),
        });
        return;
      }
      res.status(200).json({ ready: true, timestamp: new Date().toISOString() });
    }),
  );

  // OpenAPI 3.1 Specification & Swagger UI
  app.get('/api/openapi.json', (_req, res) => {
    const cfg = getEnvConfig();
    res.json(buildOpenApiSpec(cfg.appUrl));
  });
  app.get('/api/docs', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(renderSwaggerUiHtml());
  });

  // SEO robots.txt & dynamic sitemap.xml (RC & DL + Blog + Partner only — NO FASTag/eChallan)
  app.get('/robots.txt', (_req, res) => {
    const cfg = getEnvConfig();
    const lines = [
      'User-agent: *',
      'Allow: /',
      'Disallow: /admin',
      'Disallow: /dashboard',
      'Disallow: /payment-order',
      'Disallow: /partner/dashboard',
      'Disallow: /partner/status',
      'Disallow: /api/',
      `Sitemap: ${cfg.frontendUrl}/sitemap.xml`,
    ];
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(lines.join('\n'));
  });

  app.get(
    '/sitemap.xml',
    asyncHandler(async (_req, res) => {
      const cfg = getEnvConfig();
      const [pagesMap, blogs] = await Promise.all([getSeoPagesRepo(), listBlogPostsRepo(true)]);
      const indexablePages = Object.values(pagesMap).filter(
        (p) =>
          p.indexable &&
          !p.path.includes('fastag') &&
          !p.path.includes('echallan') &&
          !p.path.includes('challan'),
      );

      const urlEntries = [
        ...indexablePages.map(
          (p) =>
            `  <url><loc>${cfg.frontendUrl}${p.path === '/' ? '' : p.path}</loc><changefreq>${p.changefreq}</changefreq><priority>${p.priority}</priority></url>`,
        ),
        ...blogs.map(
          (b) =>
            `  <url><loc>${cfg.frontendUrl}/blog/${b.slug}</loc><changefreq>monthly</changefreq><priority>0.7</priority></url>`,
        ),
      ];

      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.send(
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlEntries.join('\n')}\n</urlset>`,
      );
    }),
  );

  // Mount modular API routers
  app.use('/api', verificationRouter);
  app.use('/api', paymentRouter);
  app.use('/api', portalRouter);
  app.use('/api', partnerRouter);

  // Explicit 404 JSON fallback for removed FASTag/eChallan/BBPS or unknown /api routes
  app.use('/api', (req, res) => {
    res.status(404).json({
      error: 'API_ENDPOINT_NOT_FOUND',
      message: `Endpoint ${req.method} /api${req.path} does not exist.`,
    });
  });

  // Same-origin production frontend serving (built Vite `dist/` + SPA fallback)
  if (options.staticDir) {
    const distDir = path.resolve(options.staticDir);
    const indexHtml = path.join(distDir, 'index.html');
    if (fs.existsSync(distDir)) {
      app.use(
        '/assets',
        express.static(path.join(distDir, 'assets'), {
          maxAge: '1y',
          immutable: true,
        }),
      );
      app.use(
        express.static(distDir, {
          index: false,
          maxAge: '1h',
        }),
      );
      app.get('*', (req, res, next) => {
        if (req.path === '/api' || req.path.startsWith('/api/')) {
          return next();
        }
        if (fs.existsSync(indexHtml)) {
          res.setHeader('Cache-Control', 'no-cache');
          res.sendFile(indexHtml);
          return;
        }
        res.status(404).send('Frontend build not found. Run npm run build.');
      });
    }
  }

  // Centralized error handler (always mounted last)
  app.use(globalErrorHandler);

  return app;
}

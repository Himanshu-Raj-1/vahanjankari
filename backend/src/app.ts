import fs from 'fs';
import path from 'path';
import express, { type Express } from 'express';
import { getEnvConfig } from './config/env.js';
import { checkDatabaseHealth } from './database/client.js';
import { buildOpenApiSpec, renderSwaggerUiHtml } from './docs/openapi.js';
import { getCashfreePublicConfig } from './integrations/cashfree.js';
import { applySecurityMiddleware, generalApiLimiter } from './middleware/security.js';
import {
  DEFAULT_PORTAL_SETTINGS,
  getPortalSettingsRepo,
  getSeoGlobalRepo,
  getSeoPagesRepo,
  listBlogPostsRepo,
} from './repositories/portalRepository.js';
import { partnerRouter } from './routes/partnerRoutes.js';
import { paymentRouter } from './routes/paymentRoutes.js';
import { portalRouter } from './routes/portalRoutes.js';
import { verificationRouter } from './routes/verificationRoutes.js';
import { asyncHandler, globalErrorHandler } from './utils/errors.js';
import { injectSeoIntoHtmlWithMeta } from './utils/seoRenderer.js';
import {
  DEFAULT_SEO_GLOBAL_SETTINGS,
  getCanonicalOrigin,
  isPrivateRoute,
  normalizeSeoPath,
} from '../../shared/seoConfig.js';

export interface CreateAppOptions {
  /** Path to the built Vite frontend directory (`dist/`) for same-origin production serving */
  staticDir?: string;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  applySecurityMiddleware(app);

  const withTimeoutFallback = <T,>(promise: Promise<T>, ms: number, fallback: T): Promise<T> => {
    let timer: NodeJS.Timeout | undefined;
    return Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
        timer.unref?.();
      }),
    ])
      .catch(() => fallback)
      .finally(() => {
        if (timer) clearTimeout(timer);
      });
  };

  // Prevent indexing of API endpoints and apply general rate limiter
  // (exempt webhook ingestion and health/readiness probes so orchestrator checks never get 429)
  app.use('/api', (req, res, next) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    if (
      req.path === '/webhooks/cashfree' ||
      req.path === '/health' ||
      req.path === '/ready'
    ) {
      return next();
    }
    return generalApiLimiter(req, res, next);
  });

  // Health probe (always returns 200 promptly with secret-free subsystem status)
  app.get(
    '/api/health',
    asyncHandler(async (_req, res) => {
      const cfg = getEnvConfig();
      const [dbHealth, settings] = await Promise.all([
        checkDatabaseHealth(),
        withTimeoutFallback(
          getPortalSettingsRepo(),
          3_000,
          { ...DEFAULT_PORTAL_SETTINGS, updatedAt: null },
        ),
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

  // SEO robots.txt: explicitly allow public content & guides; let noindex partner auth/status pages be crawled to honor noindex directives
  app.get(
    '/robots.txt',
    asyncHandler(async (_req, res) => {
      const seoSettings = await getSeoGlobalRepo().catch(() => DEFAULT_SEO_GLOBAL_SETTINGS);
      const canonicalOrigin = getCanonicalOrigin(seoSettings.siteUrlOverride);
      const lines = [
        'User-agent: *',
        'Allow: /',
        'Allow: /blog/',
        'Allow: /legal/',
        'Allow: /partners',
        'Allow: /partner/terms',
        'Allow: /partner/privacy',
        'Disallow: /admin',
        'Disallow: /dashboard',
        'Disallow: /payment',
        'Disallow: /payment-order',
        'Disallow: /auth/',
        'Disallow: /login',
        'Disallow: /partner/dashboard',
        'Disallow: /partner/rc',
        'Disallow: /partner/dl',
        'Disallow: /partner/downloads',
        'Disallow: /partner/payments',
        'Disallow: /partner/profile',
        'Disallow: /partner/notifications',
        'Disallow: /partner/support',
        'Disallow: /api/',
        '',
        `Sitemap: ${canonicalOrigin}/sitemap.xml`,
      ];
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(lines.join('\n'));
    }),
  );

  // Dynamic canonical sitemap.xml (all public indexable pages + published blogs, zero duplicates/private URLs)
  app.get(
    '/sitemap.xml',
    asyncHandler(async (_req, res) => {
      const [seoSettings, pagesMap, blogs] = await Promise.all([
        getSeoGlobalRepo().catch(() => DEFAULT_SEO_GLOBAL_SETTINGS),
        getSeoPagesRepo(),
        listBlogPostsRepo(true),
      ]);
      const canonicalOrigin = getCanonicalOrigin(seoSettings.siteUrlOverride);
      const todayIso = new Date().toISOString().slice(0, 10);
      const escapeXml = (val: string) =>
        String(val || '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&apos;');

      const seenLocs = new Set<string>();
      const urlEntries: string[] = [];

      const pushUrl = (loc: string, lastmod: string, changefreq: string, priority: string) => {
        if (seenLocs.has(loc)) return;
        seenLocs.add(loc);
        urlEntries.push(
          `  <url>\n    <loc>${escapeXml(loc)}</loc>\n    <lastmod>${escapeXml(lastmod)}</lastmod>\n    <changefreq>${escapeXml(changefreq)}</changefreq>\n    <priority>${escapeXml(priority)}</priority>\n  </url>`,
        );
      };

      const indexablePages = Object.values(pagesMap).filter((p) => {
        const norm = normalizeSeoPath(p.path);
        return (
          p.indexable &&
          !isPrivateRoute(norm) &&
          !norm.includes('fastag') &&
          !norm.includes('echallan') &&
          !norm.includes('challan')
        );
      });

      const isHomePageEntry = (rawPath: string, pageKey?: string) => {
        if (pageKey === 'home') return true;
        const clean = (rawPath || '/').split('?')[0].split('#')[0].trim();
        const unprefixed = clean.replace(/^\/+(?=https?:\/\/)/i, '');
        if (/^https?:\/\//i.test(unprefixed)) {
          try {
            const parsed = new URL(unprefixed);
            return (
              !parsed.pathname ||
              parsed.pathname === '/' ||
              /^\/+https?:\/\//i.test(parsed.pathname)
            );
          } catch {
            return false;
          }
        }
        return normalizeSeoPath(clean) === '/';
      };

      for (const p of indexablePages) {
        const isHome = isHomePageEntry(p.path, p.pageKey);
        const norm = normalizeSeoPath(p.canonicalPath || p.path);
        const loc = isHome || norm === '/' ? `${canonicalOrigin}/` : `${canonicalOrigin}${norm}`;
        const lastmod = p.updatedAt ? String(p.updatedAt).slice(0, 10) : todayIso;
        pushUrl(loc, lastmod, p.changefreq || 'weekly', p.priority || '0.7');
      }

      for (const b of blogs) {
        if (b.status !== 'published' || !b.slug) continue;
        const loc = `${canonicalOrigin}/blog/${encodeURIComponent(b.slug)}`;
        const lastmod = (b.updatedAtIso || b.publishedAtIso || todayIso).slice(0, 10);
        pushUrl(loc, lastmod, 'monthly', '0.72');
      }

      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.send(
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlEntries.join('\n')}\n</urlset>`,
      );
    }),
  );

  // Permanent server-side redirects for About/Contact aliases so crawlers consolidate to canonical URLs
  app.get(['/about', '/about-us'], (_req, res) => {
    res.redirect(301, '/legal/about');
  });
  app.get(['/contact', '/contact-us'], (_req, res) => {
    res.redirect(301, '/legal/contact');
  });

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

  // Same-origin production frontend serving (built Vite `dist/` + SSR SEO head injection)
  if (options.staticDir) {
    const distDir = path.resolve(options.staticDir);
    const indexHtmlPath = path.join(distDir, 'index.html');
    if (fs.existsSync(distDir)) {
      const cachedIndexHtml = fs.existsSync(indexHtmlPath)
        ? fs.readFileSync(indexHtmlPath, 'utf8')
        : '';

      app.use(
        '/assets',
        express.static(path.join(distDir, 'assets'), {
          maxAge: '1y',
          immutable: true,
        }),
      );
      app.use(
        '/images',
        express.static(path.join(distDir, 'images'), {
          maxAge: '7d',
        }),
      );
      app.use(
        express.static(distDir, {
          index: false,
          maxAge: '1d',
          setHeaders: (res, filePath) => {
            if (filePath.endsWith('.webmanifest')) {
              res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
            }
          },
        }),
      );
      app.get(
        '*',
        asyncHandler(async (req, res, next) => {
          if (req.path === '/api' || req.path.startsWith('/api/')) {
            return next();
          }
          const template =
            cachedIndexHtml ||
            (fs.existsSync(indexHtmlPath) ? fs.readFileSync(indexHtmlPath, 'utf8') : '');
          if (template) {
            const seoResult = await withTimeoutFallback(
              injectSeoIntoHtmlWithMeta(template, req.path),
              3_500,
              null,
            );
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
            if (seoResult) {
              if (isPrivateRoute(req.path) || /\bnoindex\b/i.test(seoResult.seo.robots)) {
                res.setHeader('X-Robots-Tag', seoResult.seo.robots);
              }
              res.send(seoResult.html);
            } else {
              if (isPrivateRoute(req.path)) {
                res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
              }
              res.send(template);
            }
            return;
          }
          res.status(404).send('Frontend build not found. Run npm run build.');
        }),
      );
    }
  }

  // Centralized error handler (always mounted last)
  app.use(globalErrorHandler);

  return app;
}

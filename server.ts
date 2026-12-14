import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { createApp } from './backend/src/app.js';
import { getEnvConfig } from './backend/src/config/env.js';
import { closeDatabasePool } from './backend/src/database/client.js';
import { startMaintenanceJobs, stopMaintenanceJobs } from './backend/src/jobs/maintenance.js';
import { logger } from './backend/src/utils/logger.js';
import { injectSeoIntoHtml } from './backend/src/utils/seoRenderer.js';

async function bootstrap() {
  const cfg = getEnvConfig();
  const isProd = cfg.nodeEnv === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  const app = createApp(isProd ? { staticDir: distDir } : {});

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    app.get('*', async (req, res, next) => {
      if (req.path === '/api' || req.path.startsWith('/api/')) {
        return next();
      }
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        const rawTemplate = fs.readFileSync(indexPath, 'utf8');
        const seoInjected = await injectSeoIntoHtml(rawTemplate, req.path);
        const transformed = await vite.transformIndexHtml(req.originalUrl, seoInjected);
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(transformed);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  }

  const server = app.listen(cfg.port, '0.0.0.0', () => {
    logger.info('VahanJankari server listening', {
      port: cfg.port,
      nodeEnv: cfg.nodeEnv,
      servingStaticDist: isProd,
      supabaseConfigured: cfg.supabase.configured,
      databaseConfigured: cfg.database.configured,
      cashfreeConfigured: cfg.cashfree.configured,
      way2apiConfigured: cfg.way2api.configured,
    });
    startMaintenanceJobs();
  });

  const shutdown = (signal: string) => {
    logger.info('Graceful shutdown initiated', { signal });
    stopMaintenanceJobs();
    server.close(() => {
      void closeDatabasePool().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

void bootstrap().catch((err) => {
  logger.error('Failed to start server', {
    message: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});

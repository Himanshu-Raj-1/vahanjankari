import cors from 'cors';
import type { Express, Request } from 'express';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { getEnvConfig } from '../config/env.js';

export interface RequestWithRawBody extends Request {
  rawBody?: string;
}

export function applySecurityMiddleware(app: Express): void {
  const cfg = getEnvConfig();

  // Trust reverse proxy headers (Cloud Run, Render, Railway, Nginx, Cloudflare)
  app.set('trust proxy', 1);

  // Helmet security headers tuned to allow Cashfree checkout SDK and iframe preview embedding
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
      frameguard: false,
    }),
  );

  // Strict CORS using configured origins plus same-host requests
  app.use(
    cors((req, callback) => {
      const origin = req.headers.origin;
      if (!origin) {
        return callback(null, { origin: true, credentials: true });
      }
      const normalized = origin.replace(/\/+$/, '');
      const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '');
      const host = rawHost.split(',')[0].trim();
      const sameHost =
        Boolean(host) &&
        (normalized === `https://${host}` || normalized === `http://${host}`) ||
        normalized.startsWith('http://localhost:') ||
        normalized.startsWith('http://127.0.0.1:');

      if (sameHost || cfg.allowedOrigins.includes(normalized)) {
        return callback(null, {
          origin: true,
          credentials: true,
          allowedHeaders: ['Content-Type', 'Authorization', 'Accept', 'X-Requested-With'],
        });
      }
      return callback(null, { origin: false });
    }),
  );

  // JSON body parser preserving rawBody string for cryptographic Cashfree webhook HMAC verification
  app.use(
    express.json({
      limit: '8mb',
      verify: (req, _res, buf) => {
        (req as RequestWithRawBody).rawBody = buf.toString('utf8');
      },
    }),
  );
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
}

export const generalApiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 180,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: {
    error: 'RATE_LIMITED',
    message: 'Too many requests. Please wait a moment before retrying.',
  },
});

export const verificationApiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: {
    error: 'RATE_LIMITED',
    message: 'Too many verification requests. Please wait a minute and try again.',
  },
});

export const paymentApiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: {
    error: 'RATE_LIMITED',
    message: 'Too many payment requests. Please wait briefly and try again.',
  },
});

export const authResolveLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: {
    error: 'RATE_LIMITED',
    message: 'Too many login attempts. Please wait a few minutes before trying again.',
  },
});

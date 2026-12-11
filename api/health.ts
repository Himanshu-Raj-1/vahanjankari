import type { IncomingMessage, ServerResponse } from 'http';
import {
  cleanEnv,
  getAppUrl,
  getCashfreePublicConfigPayload,
  getGeminiApiKey,
  getKwikApiEnvConfig,
  getMissingRequiredEnvKeys,
  getVahanEnvConfig,
  isDatabaseConfigured,
} from './_config.ts';

interface VercelResponse extends ServerResponse {
  status?: (code: number) => VercelResponse;
  json?: (body: unknown) => void;
}

function sendJson(res: VercelResponse, statusCode: number, payload: unknown): void {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (typeof res.status === 'function') {
    const chained = res.status(statusCode);
    if (typeof chained.json === 'function') {
      chained.json(payload);
      return;
    }
  }
  res.statusCode = statusCode;
  res.end(JSON.stringify(payload));
}

export default function handler(req: IncomingMessage, res: VercelResponse): void {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  const vahan = getVahanEnvConfig();
  const kwik = getKwikApiEnvConfig();
  const hasDatabaseUrl = isDatabaseConfigured();
  const cfPublic = getCashfreePublicConfigPayload(hasDatabaseUrl);
  const hasGeminiKey = Boolean(getGeminiApiKey());
  const missingKeys = getMissingRequiredEnvKeys();
  const configured = missingKeys.length === 0;

  const defaultReportPrice = Number(cleanEnv(process.env.DEFAULT_REPORT_PRICE_INR)) || 40;
  const partnerRegistrationFee =
    Number(cleanEnv(process.env.DEFAULT_PARTNER_REGISTRATION_FEE_INR)) || 255;

  sendJson(res, 200, {
    ok: true,
    configured,
    status: 'ok',
    env: process.env.VERCEL ? 'vercel' : 'local',
    appUrl: getAppUrl(),
    hasVahanKey: vahan.configured,
    hasKwikApiKey: kwik.configured,
    hasCashfreeKey: cfPublic.configured,
    hasDatabaseUrl,
    hasGeminiKey,
    missingKeys,
    portalMode: 'production',
    defaultReportPrice,
    partnerReportPrice: 20,
    partnerRegistrationFee,
    echallanReportPrice: 10,
    serviceFees: {
      fastagFetchingFee: 0,
      fastagPaymentFee: 0,
      echallanFetchingFee: 0,
      echallanPaymentFee: 40,
      echallanReportPrice: 10,
      updatedBy: 'system',
      updatedAtIso: new Date().toISOString(),
    },
    paymentGateway: 'cashfree',
    cashfree: cfPublic,
    database: {
      configured: hasDatabaseUrl,
      connected: hasDatabaseUrl,
    },
    timestamp: new Date().toISOString(),
  });
}

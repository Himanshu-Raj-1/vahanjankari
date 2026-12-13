import 'dotenv/config';

export interface BackendEnvConfig {
  nodeEnv: 'development' | 'production' | 'test';
  port: number;
  appUrl: string;
  frontendUrl: string;
  allowedOrigins: string[];
  adminEmails: string[];
  supabase: {
    url: string;
    anonKey: string;
    serviceRoleKey: string;
    configured: boolean;
    authConfigured: boolean;
    missingVariables: string[];
  };
  database: {
    url: string;
    configured: boolean;
  };
  cashfree: {
    clientId: string;
    clientSecret: string;
    environment: 'PRODUCTION';
    apiBaseUrl: string;
    apiVersion: string;
    webhookSecret: string;
    configured: boolean;
    missingVariables: string[];
  };
  way2api: {
    apiKey: string;
    baseUrl: string;
    rcUrl: string;
    dlUrl: string;
    timeoutMs: number;
    pendingLockMinutes: number;
    configured: boolean;
  };
  storage: {
    rcBucket: string;
    dlBucket: string;
    partnerBucket: string;
    signedUrlTtlSeconds: number;
  };
}

const DEFAULT_OWNER_ADMIN_EMAIL = 'ramchu819@gmail.com';
const CASHFREE_PROD_BASE = 'https://api.cashfree.com/pg';
const DEFAULT_CASHFREE_API_VERSION = '2025-01-01';
const DEFAULT_WAY2API_BASE = 'https://app.way2api.com/api/v1';

function readEnv(key: string): string {
  return (process.env[key] || '').trim();
}

function normalizeBaseUrl(raw: string, fallback: string): string {
  const value = (raw || fallback).trim().replace(/\/+$/, '');
  return value || fallback;
}

export function getEnvConfig(): BackendEnvConfig {
  const rawNodeEnv = readEnv('NODE_ENV');
  const nodeEnv: 'development' | 'production' | 'test' =
    rawNodeEnv === 'production' || rawNodeEnv === 'test' ? rawNodeEnv : 'development';

  const port = Math.max(1, Math.min(65535, Number(readEnv('PORT')) || 3000));
  const appUrl = normalizeBaseUrl(
    readEnv('APP_URL') || readEnv('RENDER_EXTERNAL_URL') || readEnv('FRONTEND_URL'),
    `http://localhost:${port}`,
  );
  const frontendUrl = normalizeBaseUrl(readEnv('FRONTEND_URL') || appUrl, appUrl);

  const rawAllowed = readEnv('ALLOWED_ORIGINS')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const allowedOrigins = Array.from(new Set([appUrl, frontendUrl, ...rawAllowed].filter(Boolean)));

  const extraAdminEmails = readEnv('ADMIN_EMAILS')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const adminEmails = Array.from(new Set([DEFAULT_OWNER_ADMIN_EMAIL, ...extraAdminEmails]));

  // Supabase config
  const supabaseUrl = normalizeBaseUrl(readEnv('SUPABASE_URL') || readEnv('VITE_SUPABASE_URL'), '');
  const supabaseAnonKey = readEnv('SUPABASE_ANON_KEY') || readEnv('VITE_SUPABASE_ANON_KEY');
  const supabaseServiceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY');
  const supabaseMissing: string[] = [];
  if (!supabaseUrl) supabaseMissing.push('SUPABASE_URL');
  if (!supabaseAnonKey) supabaseMissing.push('SUPABASE_ANON_KEY');
  if (!supabaseServiceRoleKey) supabaseMissing.push('SUPABASE_SERVICE_ROLE_KEY');

  // PostgreSQL direct connection string (Supabase Session/Transaction Pooler)
  const databaseUrl = readEnv('SUPABASE_DB_URL') || readEnv('DATABASE_URL');

  // Cashfree Production ONLY
  const cashfreeClientId = readEnv('CASHFREE_CLIENT_ID');
  const cashfreeClientSecret = readEnv('CASHFREE_CLIENT_SECRET');
  const cashfreeApiVersion = readEnv('CASHFREE_API_VERSION') || DEFAULT_CASHFREE_API_VERSION;
  const cashfreeWebhookSecret = readEnv('CASHFREE_WEBHOOK_SECRET') || cashfreeClientSecret;
  const cashfreeMissing: string[] = [];
  if (!cashfreeClientId) cashfreeMissing.push('CASHFREE_CLIENT_ID');
  if (!cashfreeClientSecret) cashfreeMissing.push('CASHFREE_CLIENT_SECRET');

  // Way2API RC & DL
  const way2ApiKey = readEnv('WAY2API_API_KEY') || readEnv('WAY2API_KEY');
  const way2BaseUrl = normalizeBaseUrl(readEnv('WAY2API_BASE_URL'), DEFAULT_WAY2API_BASE);
  const rcUrl = readEnv('WAY2API_RC_URL') || `${way2BaseUrl}/rc/text-pdf`;
  const dlUrl = readEnv('WAY2API_DL_URL') || `${way2BaseUrl}/driving-license/text-pdf`;
  const timeoutMs = Math.max(5000, Math.min(60000, Number(readEnv('WAY2API_TIMEOUT_MS')) || 20000));
  const pendingLockMinutes = Math.max(1, Math.min(120, Number(readEnv('WAY2API_PENDING_LOCK_MINUTES')) || 30));

  return {
    nodeEnv,
    port,
    appUrl,
    frontendUrl,
    allowedOrigins,
    adminEmails,
    supabase: {
      url: supabaseUrl,
      anonKey: supabaseAnonKey,
      serviceRoleKey: supabaseServiceRoleKey,
      configured: Boolean(supabaseUrl && supabaseServiceRoleKey),
      authConfigured: Boolean(supabaseUrl && (supabaseServiceRoleKey || supabaseAnonKey)),
      missingVariables: supabaseMissing,
    },
    database: {
      url: databaseUrl,
      configured: Boolean(databaseUrl),
    },
    cashfree: {
      clientId: cashfreeClientId,
      clientSecret: cashfreeClientSecret,
      environment: 'PRODUCTION',
      apiBaseUrl: CASHFREE_PROD_BASE,
      apiVersion: cashfreeApiVersion,
      webhookSecret: cashfreeWebhookSecret,
      configured: Boolean(cashfreeClientId && cashfreeClientSecret),
      missingVariables: cashfreeMissing,
    },
    way2api: {
      apiKey: way2ApiKey,
      baseUrl: way2BaseUrl,
      rcUrl,
      dlUrl,
      timeoutMs,
      pendingLockMinutes,
      configured: Boolean(way2ApiKey),
    },
    storage: {
      rcBucket: readEnv('SUPABASE_STORAGE_RC_BUCKET') || 'rc-reports',
      dlBucket: readEnv('SUPABASE_STORAGE_DL_BUCKET') || 'dl-reports',
      partnerBucket: readEnv('SUPABASE_STORAGE_PARTNER_BUCKET') || 'partner-documents',
      signedUrlTtlSeconds: Math.max(60, Math.min(3600, Number(readEnv('SIGNED_URL_TTL_SECONDS')) || 300)),
    },
  };
}

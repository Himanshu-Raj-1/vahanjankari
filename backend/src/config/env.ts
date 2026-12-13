import 'dotenv/config';

export interface CashfreeCredentialHygiene {
  apiHostname: string;
  credentialSource: 'process.env';
  clientIdPresent: boolean;
  clientIdLength: number;
  clientIdSanitizedChanged: boolean;
  clientIdHadQuotes: boolean;
  clientIdHadWhitespaceOrControl: boolean;
  clientIdHasUpper: boolean;
  clientIdHasLower: boolean;
  clientIdLeadingDigitCount: number;
  clientIdNonHexLetterCount: number;
  clientIdFormat:
    | 'MISSING'
    | 'TEST_SANDBOX_PREFIX'
    | 'CFSK_SECRET_SWAPPED'
    | 'PRODUCTION_PG_ID'
    | 'OTHER';
  clientSecretPresent: boolean;
  clientSecretLength: number;
  clientSecretSanitizedChanged: boolean;
  clientSecretHadQuotes: boolean;
  clientSecretHadWhitespaceOrControl: boolean;
  clientSecretFormat:
    | 'MISSING'
    | 'CFSK_MA_PROD'
    | 'CFSK_MA_TEST_SANDBOX'
    | 'HEX_40'
    | 'NUMERIC_ID_SWAPPED'
    | 'OTHER';
  webhookSecretSeparatelySet: boolean;
  environmentEnvValue: string;
  environmentMatchesProduction: boolean;
  apiVersionEnvValue: string;
  suspectedIssue:
    | 'NONE'
    | 'MISSING_CREDENTIALS'
    | 'SANDBOX_CREDENTIALS_IN_PRODUCTION'
    | 'CREDENTIALS_APPEAR_SWAPPED'
    | 'ENVIRONMENT_NOT_PRODUCTION';
  notes: string[];
}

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
    environmentEnvValue: string;
    apiBaseUrl: string;
    apiVersion: string;
    webhookSecret: string;
    configured: boolean;
    missingVariables: string[];
    hygiene: CashfreeCredentialHygiene;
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

const INVISIBLE_OR_CONTROL_RE = /[\u0000-\u001F\u007F\u00A0\u200B-\u200F\u2028\u2029\uFEFF]/g;

/**
 * Reads an env variable and strips accidental outer matching quotes ("..." or '...'),
 * BOM/zero-width/control characters, and leading/trailing whitespace.
 */
function readEnv(key: string): string {
  const raw = process.env[key];
  if (!raw) return '';
  let val = raw.replace(INVISIBLE_OR_CONTROL_RE, '').trim();
  if (
    (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
    (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
  ) {
    val = val.slice(1, -1).trim();
  }
  return val;
}

/**
 * Sanitizes an API credential/token by removing wrapping quotes, invisible/control characters,
 * and ALL whitespace (spaces, tabs, CR, LF) that can corrupt copied dashboard secrets.
 */
export function sanitizeCredentialValue(raw: string | undefined): {
  sanitized: string;
  hadQuotes: boolean;
  hadWhitespaceOrControl: boolean;
  changed: boolean;
} {
  const input = raw ?? '';
  if (!input) {
    return { sanitized: '', hadQuotes: false, hadWhitespaceOrControl: false, changed: false };
  }

  const trimmed = input.trim();
  const hadQuotes =
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"));
  const hadWhitespaceOrControl =
    /\s/.test(input) || INVISIBLE_OR_CONTROL_RE.test(input);
  // Reset lastIndex after global regex test
  INVISIBLE_OR_CONTROL_RE.lastIndex = 0;

  let clean = input.replace(INVISIBLE_OR_CONTROL_RE, '').trim();
  while (
    (clean.startsWith('"') && clean.endsWith('"') && clean.length >= 2) ||
    (clean.startsWith("'") && clean.endsWith("'") && clean.length >= 2)
  ) {
    clean = clean.slice(1, -1).trim();
  }
  clean = clean.replace(/\s+/g, '');

  return {
    sanitized: clean,
    hadQuotes,
    hadWhitespaceOrControl,
    changed: clean !== input,
  };
}

function classifyClientId(val: string): CashfreeCredentialHygiene['clientIdFormat'] {
  if (!val) return 'MISSING';
  if (/^TEST/i.test(val)) return 'TEST_SANDBOX_PREFIX';
  if (/^cfsk_/i.test(val)) return 'CFSK_SECRET_SWAPPED';
  if (/^[0-9A-Za-z_-]{8,64}$/.test(val)) return 'PRODUCTION_PG_ID';
  return 'OTHER';
}

function classifyClientSecret(val: string): CashfreeCredentialHygiene['clientSecretFormat'] {
  if (!val) return 'MISSING';
  if (/^cfsk_ma_prod_/i.test(val)) return 'CFSK_MA_PROD';
  if (/^cfsk_ma_test_/i.test(val)) return 'CFSK_MA_TEST_SANDBOX';
  if (/^[a-f0-9]{40}$/i.test(val)) return 'HEX_40';
  if (/^\d{8,24}$/.test(val)) return 'NUMERIC_ID_SWAPPED';
  return 'OTHER';
}

function buildCashfreeHygiene(): {
  clientId: string;
  clientSecret: string;
  environmentEnvValue: string;
  apiVersion: string;
  webhookSecret: string;
  hygiene: CashfreeCredentialHygiene;
} {
  const idInfo = sanitizeCredentialValue(process.env.CASHFREE_CLIENT_ID);
  const secretInfo = sanitizeCredentialValue(process.env.CASHFREE_CLIENT_SECRET);
  const webhookInfo = sanitizeCredentialValue(process.env.CASHFREE_WEBHOOK_SECRET);
  const environmentEnvValue = (readEnv('CASHFREE_ENVIRONMENT') || 'PRODUCTION').toUpperCase();
  const apiVersion = readEnv('CASHFREE_API_VERSION') || DEFAULT_CASHFREE_API_VERSION;

  const clientIdFormat = classifyClientId(idInfo.sanitized);
  const clientSecretFormat = classifyClientSecret(secretInfo.sanitized);
  const environmentMatchesProduction = environmentEnvValue === 'PRODUCTION';

  const notes: string[] = [];
  let suspectedIssue: CashfreeCredentialHygiene['suspectedIssue'] = 'NONE';

  if (!idInfo.sanitized || !secretInfo.sanitized) {
    suspectedIssue = 'MISSING_CREDENTIALS';
    notes.push('CASHFREE_CLIENT_ID or CASHFREE_CLIENT_SECRET is empty.');
  } else if (
    clientIdFormat === 'TEST_SANDBOX_PREFIX' ||
    clientSecretFormat === 'CFSK_MA_TEST_SANDBOX'
  ) {
    suspectedIssue = 'SANDBOX_CREDENTIALS_IN_PRODUCTION';
    notes.push(
      'Detected Sandbox key prefix (TEST* or cfsk_ma_test_*) while targeting Production https://api.cashfree.com/pg.',
    );
  } else if (
    clientIdFormat === 'CFSK_SECRET_SWAPPED' ||
    clientSecretFormat === 'NUMERIC_ID_SWAPPED'
  ) {
    suspectedIssue = 'CREDENTIALS_APPEAR_SWAPPED';
    notes.push(
      'CASHFREE_CLIENT_ID and CASHFREE_CLIENT_SECRET appear to be swapped (secret prefix found in Client ID or numeric Client ID found in Client Secret).',
    );
  } else if (!environmentMatchesProduction) {
    suspectedIssue = 'ENVIRONMENT_NOT_PRODUCTION';
    notes.push(
      `CASHFREE_ENVIRONMENT is set to "${environmentEnvValue}" instead of "PRODUCTION". Production API host is still enforced.`,
    );
  }

  if (idInfo.hadQuotes || secretInfo.hadQuotes) {
    notes.push(
      'Wrapping quotes were detected on Cashfree env variables and automatically stripped before signing requests.',
    );
  }
  if (idInfo.hadWhitespaceOrControl || secretInfo.hadWhitespaceOrControl) {
    notes.push(
      'Whitespace or hidden control characters were detected on Cashfree env variables and automatically stripped.',
    );
  }

  const clientIdHasUpper = /[A-Z]/.test(idInfo.sanitized);
  const clientIdHasLower = /[a-z]/.test(idInfo.sanitized);
  const clientIdLeadingDigitCount = (idInfo.sanitized.match(/^\d+/) || [''])[0].length;
  const clientIdNonHexLetterCount = (idInfo.sanitized.match(/[g-zG-Z]/g) || []).length;
  const webhookSecretSeparatelySet = Boolean(webhookInfo.sanitized);

  if (
    clientIdFormat === 'PRODUCTION_PG_ID' &&
    clientSecretFormat === 'CFSK_MA_PROD' &&
    clientIdHasUpper &&
    clientIdHasLower &&
    clientIdNonHexLetterCount >= 10 &&
    clientIdLeadingDigitCount <= 2
  ) {
    notes.push(
      `CASHFREE_CLIENT_ID (len ${idInfo.sanitized.length}) has mixed-case non-hex letters (${clientIdNonHexLetterCount}) with only ${clientIdLeadingDigitCount} leading digit(s). Verify it was copied from the exact same active Payment Gateway -> Developers -> API Keys row as your cfsk_ma_prod_* secret.`,
    );
  }

  return {
    clientId: idInfo.sanitized,
    clientSecret: secretInfo.sanitized,
    environmentEnvValue,
    apiVersion,
    webhookSecret: webhookInfo.sanitized || secretInfo.sanitized,
    hygiene: {
      apiHostname: 'api.cashfree.com',
      credentialSource: 'process.env',
      clientIdPresent: Boolean(idInfo.sanitized),
      clientIdLength: idInfo.sanitized.length,
      clientIdSanitizedChanged: idInfo.changed,
      clientIdHadQuotes: idInfo.hadQuotes,
      clientIdHadWhitespaceOrControl: idInfo.hadWhitespaceOrControl,
      clientIdHasUpper,
      clientIdHasLower,
      clientIdLeadingDigitCount,
      clientIdNonHexLetterCount,
      clientIdFormat,
      clientSecretPresent: Boolean(secretInfo.sanitized),
      clientSecretLength: secretInfo.sanitized.length,
      clientSecretSanitizedChanged: secretInfo.changed,
      clientSecretHadQuotes: secretInfo.hadQuotes,
      clientSecretHadWhitespaceOrControl: secretInfo.hadWhitespaceOrControl,
      clientSecretFormat,
      webhookSecretSeparatelySet,
      environmentEnvValue,
      environmentMatchesProduction,
      apiVersionEnvValue: apiVersion,
      suspectedIssue,
      notes,
    },
  };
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

  // Cashfree Production ONLY (strict credential sanitization + zero-secret hygiene audit)
  const cf = buildCashfreeHygiene();
  const cashfreeMissing: string[] = [];
  if (!cf.clientId) cashfreeMissing.push('CASHFREE_CLIENT_ID');
  if (!cf.clientSecret) cashfreeMissing.push('CASHFREE_CLIENT_SECRET');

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
      clientId: cf.clientId,
      clientSecret: cf.clientSecret,
      environment: 'PRODUCTION',
      environmentEnvValue: cf.environmentEnvValue,
      apiBaseUrl: CASHFREE_PROD_BASE,
      apiVersion: cf.apiVersion,
      webhookSecret: cf.webhookSecret,
      configured: Boolean(cf.clientId && cf.clientSecret),
      missingVariables: cashfreeMissing,
      hygiene: cf.hygiene,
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

/**
 * Server-side & Vercel Serverless configuration helper.
 * Prefixed with "_" so Vercel treats it as an internal module (not a standalone Serverless Function).
 * NEVER import this file from frontend src/ code.
 *
 * Security: Never hardcode real API keys or database passwords in source files.
 * Always set secrets in Vercel -> Project Settings -> Environment Variables (or AI Studio Settings -> Secrets).
 */

export type CashfreeEnvMode = 'PRODUCTION' | 'SANDBOX';

export const CASHFREE_DEFAULT_API_VERSION = '2025-01-01';
export const CASHFREE_PRODUCTION_BASE_URL = 'https://api.cashfree.com/pg';
export const CASHFREE_SANDBOX_BASE_URL = 'https://sandbox.cashfree.com/pg';

export function resolveCashfreeApiVersion(rawValue?: string): {
  version: string;
  valid: boolean;
  warning?: string;
} {
  const candidate = cleanEnv(
    typeof rawValue === 'string' ? rawValue : process.env.CASHFREE_API_VERSION,
  );
  if (!candidate) {
    return { version: CASHFREE_DEFAULT_API_VERSION, valid: true };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(candidate)) {
    return {
      version: CASHFREE_DEFAULT_API_VERSION,
      valid: false,
      warning: `Invalid CASHFREE_API_VERSION "${candidate}" (expected YYYY-MM-DD). Falling back to ${CASHFREE_DEFAULT_API_VERSION}.`,
    };
  }
  const [y, m, d] = candidate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d ||
    y < 2022 ||
    y > 2035
  ) {
    return {
      version: CASHFREE_DEFAULT_API_VERSION,
      valid: false,
      warning: `Out-of-range CASHFREE_API_VERSION "${candidate}". Falling back to ${CASHFREE_DEFAULT_API_VERSION}.`,
    };
  }
  return { version: candidate, valid: true };
}

const NON_SECRET_DEFAULTS = {
  CASHFREE_ENVIRONMENT: 'PRODUCTION',
  CASHFREE_API_VERSION: CASHFREE_DEFAULT_API_VERSION,
  WAY2API_RC_URL: 'https://app.way2api.com/api/v1/rc/text-pdf',
  WAY2API_DL_URL: 'https://app.way2api.com/api/v1/driving-license/text-pdf',
  WAY2API_TIMEOUT_MS: 20000,
  KWIKAPI_BASE_URL: 'https://www.kwikapi.com/api/v2',
  KWIKAPI_TIMEOUT_MS: 25000,
  VERCEL_DEFAULT_APP_URL: 'https://vahanjankari-4yf1.vercel.app',
  DEFAULT_APP_URL: 'http://localhost:3000',
} as const;

/**
 * Safely trims an environment variable value without variable expansion (`$` truncation)
 * or aggressive interior regex stripping. Strips ONLY leading/trailing whitespace and
 * a single matching pair of outer quotes (`"..."` or `'...'`).
 */
export function cleanEnv(value: string | undefined): string {
  if (typeof value !== 'string') return '';
  // Strip invisible zero-width / BOM / soft-hyphen chars that frequently sneak in via clipboard copy
  let cleaned = value.replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '').trim();
  if (
    ((cleaned.startsWith('"') && cleaned.endsWith('"')) ||
      (cleaned.startsWith("'") && cleaned.endsWith("'")) ||
      (cleaned.startsWith('“') && cleaned.endsWith('”')) ||
      (cleaned.startsWith('‘') && cleaned.endsWith('’'))) &&
    cleaned.length >= 2
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  // Treat unreplaced template placeholders as empty so they are never sent to upstream APIs
  if (/^\[PASTE_YOUR_[A-Z0-9_]+\]$/i.test(cleaned)) {
    return '';
  }
  return cleaned;
}

export function readFirstEnv(
  names: readonly string[],
  fallback = '',
): { value: string; source: string } {
  for (const name of names) {
    const cleaned = cleanEnv(process.env[name]);
    if (cleaned) {
      return { value: cleaned, source: name };
    }
  }
  return { value: cleanEnv(fallback), source: 'NONE' };
}

export function classifyCashfreeSecretPrefix(
  clientSecret: string,
): 'cfsk_ma_prod_' | 'cfsk_ma_test_' | 'other' | 'UNSET' {
  const trimmed = clientSecret.trim();
  if (!trimmed) return 'UNSET';
  if (trimmed.startsWith('cfsk_ma_prod_')) return 'cfsk_ma_prod_';
  if (trimmed.startsWith('cfsk_ma_test_')) return 'cfsk_ma_test_';
  return 'other';
}

export interface CashfreeKeyFormatCheck {
  idPreview: 'REDACTED' | 'UNSET';
  secretPreview: 'REDACTED' | 'UNSET';
  secretPrefix: 'cfsk_ma_prod_' | 'cfsk_ma_test_' | 'other' | 'UNSET';
  warnings: string[];
}

export function validateCashfreeKeyFormat(params: {
  clientId: string;
  clientSecret: string;
  requestedEnvRaw: string;
  resolvedEnvironment: CashfreeEnvMode;
}): CashfreeKeyFormatCheck {
  const id = params.clientId.trim();
  const secret = params.clientSecret.trim();
  const secretPrefix = classifyCashfreeSecretPrefix(secret);
  const warnings: string[] = [];

  if (!id) {
    warnings.push('CASHFREE_CLIENT_ID is empty or missing.');
  } else {
    if (/\s/.test(id)) {
      warnings.push('CASHFREE_CLIENT_ID contains internal whitespace or line breaks.');
    }
    if (id.length < 10) {
      warnings.push('CASHFREE_CLIENT_ID format looks unusually short.');
    }
    if (/^CF\d+/i.test(id)) {
      warnings.push(
        'CASHFREE_CLIENT_ID starts with "CF" (commonly a Cashfree Payouts/Verification ID rather than a Payment Gateway Client ID).',
      );
    }
  }

  if (!secret) {
    warnings.push('CASHFREE_CLIENT_SECRET is empty or missing.');
  } else {
    if (/\s/.test(secret)) {
      warnings.push('CASHFREE_CLIENT_SECRET contains internal whitespace or line breaks.');
    }
    if (secretPrefix === 'other') {
      warnings.push(
        'CASHFREE_CLIENT_SECRET does not match standard Cashfree Payment Gateway secret format (verify it is a Payment Gateway Client Secret).',
      );
    }
  }

  const upperRequestedEnv = params.requestedEnvRaw.trim().toUpperCase();
  const idLooksTest = id.toUpperCase().startsWith('TEST');

  if (
    (secretPrefix === 'cfsk_ma_test_' || idLooksTest) &&
    upperRequestedEnv === 'PRODUCTION'
  ) {
    warnings.push(
      'Sandbox credentials detected while CASHFREE_ENVIRONMENT=PRODUCTION — blocked (silent Sandbox fallback is disabled in Production).',
    );
  }
  if (secretPrefix === 'cfsk_ma_prod_' && upperRequestedEnv === 'SANDBOX') {
    warnings.push(
      'Production secret detected while CASHFREE_ENVIRONMENT=SANDBOX — blocked to prevent environment mismatch.',
    );
  }
  if (idLooksTest && secretPrefix === 'cfsk_ma_prod_') {
    warnings.push(
      'Sandbox Client ID is paired with a Production secret. Both keys must come from the same environment.',
    );
  }
  if (id && !idLooksTest && secretPrefix === 'cfsk_ma_test_') {
    warnings.push(
      'Non-TEST Client ID is paired with a Sandbox secret. Verify both keys are from the same Sandbox pair.',
    );
  }

  return {
    idPreview: id ? 'REDACTED' : 'UNSET',
    secretPreview: secret ? 'REDACTED' : 'UNSET',
    secretPrefix,
    warnings,
  };
}

export function getCashfreeEnvConfig(): {
  clientId: string;
  clientSecret: string;
  environment: CashfreeEnvMode;
  baseUrl: string;
  apiVersion: string;
  clientIdSource: 'CASHFREE_CLIENT_ID' | 'CASHFREE_APP_ID' | 'NONE';
  clientSecretSource: 'CASHFREE_CLIENT_SECRET' | 'CASHFREE_SECRET_KEY' | 'NONE';
  sourceSummary: string;
  idPreview: string;
  secretPreview: string;
  secretPrefix: 'cfsk_ma_prod_' | 'cfsk_ma_test_' | 'other' | 'UNSET';
  keyFormatWarnings: string[];
  aliasConflict: boolean;
  aliasConflictDetails: string[];
  productionKeyMismatch: boolean;
  configured: boolean;
} {
  const primaryId = cleanEnv(process.env.CASHFREE_CLIENT_ID);
  const fallbackId = cleanEnv(process.env.CASHFREE_APP_ID);
  const clientId = primaryId || fallbackId || '';
  const clientIdSource = primaryId
    ? 'CASHFREE_CLIENT_ID'
    : fallbackId
      ? 'CASHFREE_APP_ID'
      : 'NONE';

  const primarySecret = cleanEnv(process.env.CASHFREE_CLIENT_SECRET);
  const fallbackSecret = cleanEnv(process.env.CASHFREE_SECRET_KEY);
  const clientSecret = primarySecret || fallbackSecret || '';
  const clientSecretSource = primarySecret
    ? 'CASHFREE_CLIENT_SECRET'
    : fallbackSecret
      ? 'CASHFREE_SECRET_KEY'
      : 'NONE';

  const aliasConflictDetails: string[] = [];
  if (primaryId && fallbackId && primaryId !== fallbackId) {
    aliasConflictDetails.push(
      'Both CASHFREE_CLIENT_ID and CASHFREE_APP_ID are set with different values.',
    );
  }
  if (primarySecret && fallbackSecret && primarySecret !== fallbackSecret) {
    aliasConflictDetails.push(
      'Both CASHFREE_CLIENT_SECRET and CASHFREE_SECRET_KEY are set with different values.',
    );
  }

  const explicitEnvRaw = cleanEnv(process.env.CASHFREE_ENVIRONMENT || process.env.CASHFREE_ENV);
  const explicitEnvUpper = explicitEnvRaw.toUpperCase();
  const requestedEnvRaw = explicitEnvRaw || NON_SECRET_DEFAULTS.CASHFREE_ENVIRONMENT;
  const configuredEnv = requestedEnvRaw.toUpperCase();
  const isTestKey =
    clientId.toUpperCase().startsWith('TEST') || clientSecret.startsWith('cfsk_ma_test_');
  const isProdSecret = clientSecret.startsWith('cfsk_ma_prod_');

  let environment: CashfreeEnvMode;
  let productionKeyMismatch = false;

  if (
    explicitEnvUpper === 'PRODUCTION' ||
    explicitEnvUpper === 'PROD' ||
    explicitEnvUpper === 'LIVE'
  ) {
    // CRITICAL: Never silently fall back to Sandbox when PRODUCTION is explicitly requested.
    environment = 'PRODUCTION';
    productionKeyMismatch = Boolean(isTestKey);
  } else if (explicitEnvUpper === 'SANDBOX' || explicitEnvUpper === 'TEST') {
    environment = 'SANDBOX';
    productionKeyMismatch = Boolean(isProdSecret);
  } else {
    const isProduction = !isTestKey && (isProdSecret || configuredEnv === 'PRODUCTION');
    environment = isProduction ? 'PRODUCTION' : 'SANDBOX';
    productionKeyMismatch = false;
  }

  const baseUrl =
    environment === 'PRODUCTION' ? CASHFREE_PRODUCTION_BASE_URL : CASHFREE_SANDBOX_BASE_URL;
  const resolvedApiVersion = resolveCashfreeApiVersion();
  const apiVersion = resolvedApiVersion.version;

  const keyCheck = validateCashfreeKeyFormat({
    clientId,
    clientSecret,
    requestedEnvRaw: environment,
    resolvedEnvironment: environment,
  });

  const warnings = [...keyCheck.warnings];
  if (resolvedApiVersion.warning) {
    warnings.push(resolvedApiVersion.warning);
  }

  return {
    clientId,
    clientSecret,
    environment,
    baseUrl,
    apiVersion,
    clientIdSource,
    clientSecretSource,
    sourceSummary: `${clientIdSource} + ${clientSecretSource}`,
    idPreview: keyCheck.idPreview,
    secretPreview: keyCheck.secretPreview,
    secretPrefix: keyCheck.secretPrefix,
    keyFormatWarnings: warnings,
    aliasConflict: aliasConflictDetails.length > 0,
    aliasConflictDetails,
    productionKeyMismatch,
    configured: Boolean(clientId && clientSecret) && !productionKeyMismatch,
  };
}

export interface CashfreePublicConfigPayload {
  configured: boolean;
  databaseConfigured: boolean;
  ready: boolean;
  environment: CashfreeEnvMode;
  jsMode: 'sandbox' | 'production';
  apiVersion: string;
  webhookPath: string;
  missingVariables: string[];
}

export function getCashfreePublicConfigPayload(
  databaseConfiguredOverride?: boolean,
): CashfreePublicConfigPayload {
  const cf = getCashfreeEnvConfig();
  const databaseConfigured =
    typeof databaseConfiguredOverride === 'boolean'
      ? databaseConfiguredOverride
      : isDatabaseConfigured();
  const missingVariables: string[] = [];

  if (!cf.clientId) missingVariables.push('CASHFREE_CLIENT_ID (or CASHFREE_APP_ID)');
  if (!cf.clientSecret) missingVariables.push('CASHFREE_CLIENT_SECRET (or CASHFREE_SECRET_KEY)');
  if (cf.productionKeyMismatch) {
    missingVariables.push(
      cf.environment === 'PRODUCTION'
        ? 'CASHFREE_PRODUCTION_CREDENTIALS (Sandbox keys rejected in PRODUCTION)'
        : 'CASHFREE_SANDBOX_CREDENTIALS (Production keys rejected in SANDBOX)',
    );
  }
  if (!databaseConfigured) missingVariables.push('DATABASE_URL');

  return {
    configured: cf.configured,
    databaseConfigured,
    ready: cf.configured && databaseConfigured,
    environment: cf.environment,
    jsMode: cf.environment === 'PRODUCTION' ? 'production' : 'sandbox',
    apiVersion: cf.apiVersion,
    webhookPath: '/api/webhooks/cashfree',
    missingVariables,
  };
}

export function getVahanEnvConfig(): {
  apiKey: string;
  apiKeySource: string;
  rcUrl: string;
  dlUrl: string;
  timeoutMs: number;
  configured: boolean;
} {
  const resolved = readFirstEnv(['WAY2API_API_KEY', 'VAHAN_API_KEY']);
  const apiKey = resolved.value.replace(/^Bearer\s+/i, '').trim();
  const rcUrl = cleanEnv(process.env.WAY2API_RC_URL) || NON_SECRET_DEFAULTS.WAY2API_RC_URL;
  const dlUrl = cleanEnv(process.env.WAY2API_DL_URL) || NON_SECRET_DEFAULTS.WAY2API_DL_URL;
  const rawTimeout = Number(cleanEnv(process.env.WAY2API_TIMEOUT_MS));
  const timeoutMs =
    Number.isFinite(rawTimeout) && rawTimeout >= 3000 && rawTimeout <= 60000
      ? rawTimeout
      : NON_SECRET_DEFAULTS.WAY2API_TIMEOUT_MS;

  return {
    apiKey,
    apiKeySource: resolved.source,
    rcUrl,
    dlUrl,
    timeoutMs,
    configured: Boolean(apiKey),
  };
}

export function getKwikApiEnvConfig(): {
  apiKey: string;
  apiKeySource: string;
  environment: 'production' | 'uat';
  baseUrl: string;
  echallanValidationUrl: string;
  fastagValidationUrl: string;
  timeoutMs: number;
  configured: boolean;
} {
  const resolved = readFirstEnv(['KWIKAPI_API_KEY', 'KWIKAPI_UAT_API_KEY', 'BBPS_API_KEY']);
  const baseUrl = (
    cleanEnv(process.env.KWIKAPI_BASE_URL) || NON_SECRET_DEFAULTS.KWIKAPI_BASE_URL
  ).replace(/\/+$/, '');
  const echallanValidationUrl =
    cleanEnv(process.env.ECHALLAN_API_URL) || `${baseUrl}/bills/validation.php`;
  const fastagValidationUrl =
    cleanEnv(process.env.FASTAG_API_URL) || `${baseUrl}/bills/validation.php`;
  const rawTimeout = Number(cleanEnv(process.env.KWIKAPI_TIMEOUT_MS));
  const timeoutMs =
    Number.isFinite(rawTimeout) && rawTimeout >= 5000 && rawTimeout <= 60000
      ? rawTimeout
      : NON_SECRET_DEFAULTS.KWIKAPI_TIMEOUT_MS;
  const environment =
    cleanEnv(process.env.KWIKAPI_ENV).toLowerCase() === 'uat' ? 'uat' : 'production';

  return {
    apiKey: resolved.value,
    apiKeySource: resolved.source,
    environment,
    baseUrl,
    echallanValidationUrl,
    fastagValidationUrl,
    timeoutMs,
    configured: Boolean(resolved.value),
  };
}

export function getDatabaseUrl(): string {
  return readFirstEnv(['DATABASE_URL', 'POSTGRES_URL', 'NEON_DATABASE_URL']).value;
}

export function isDatabaseConfigured(): boolean {
  return /^postgres(ql)?:\/\//i.test(getDatabaseUrl());
}

export function getGeminiApiKey(): string {
  return cleanEnv(process.env.GEMINI_API_KEY);
}

export function getExplicitAppUrl(): string {
  const explicit = readFirstEnv(['APP_URL', 'SITE_URL', 'PUBLIC_APP_URL']).value;
  return explicit ? explicit.replace(/\/+$/, '') : '';
}

export function getAppUrl(): string {
  const explicit = getExplicitAppUrl();
  if (explicit) return explicit;
  const vercelUrl = cleanEnv(process.env.VERCEL_URL);
  if (vercelUrl) {
    const normalized =
      vercelUrl.startsWith('http://') || vercelUrl.startsWith('https://')
        ? vercelUrl
        : `https://${vercelUrl}`;
    return normalized.replace(/\/+$/, '');
  }
  return process.env.VERCEL
    ? NON_SECRET_DEFAULTS.VERCEL_DEFAULT_APP_URL
    : NON_SECRET_DEFAULTS.DEFAULT_APP_URL;
}

export function getMissingRequiredEnvKeys(): string[] {
  const vahan = getVahanEnvConfig();
  const kwik = getKwikApiEnvConfig();
  const cf = getCashfreeEnvConfig();
  const hasDb = isDatabaseConfigured();

  const missing: string[] = [];
  if (!vahan.configured) missing.push('WAY2API_API_KEY');
  if (!kwik.configured) missing.push('KWIKAPI_API_KEY');
  if (!cf.clientId) missing.push('CASHFREE_CLIENT_ID');
  if (!cf.clientSecret) missing.push('CASHFREE_CLIENT_SECRET');
  if (!hasDb) missing.push('DATABASE_URL');
  return missing;
}

export function buildMissingEnvError(
  keyName: string,
  extra?: { code?: string; providerStatus?: string },
): {
  ok: false;
  error: string;
  code: string;
  missingKey: string;
  message: string;
  providerStatus?: string;
} {
  const errorText = `Missing required environment variable: ${keyName}`;
  return {
    ok: false,
    error: errorText,
    code: extra?.code || 'MISSING_ENV_VAR',
    missingKey: keyName,
    message: `${errorText}. Add ${keyName} in Vercel Project Settings -> Environment Variables and redeploy.`,
    ...(extra?.providerStatus ? { providerStatus: extra.providerStatus } : {}),
  };
}

export function getServerConfig() {
  const vahan = getVahanEnvConfig();
  const kwik = getKwikApiEnvConfig();
  const cashfree = getCashfreeEnvConfig();
  const databaseUrl = getDatabaseUrl();
  const geminiApiKey = getGeminiApiKey();

  return {
    WAY2API_API_KEY: vahan.apiKey,
    KWIKAPI_API_KEY: kwik.apiKey,
    CASHFREE_CLIENT_ID: cashfree.clientId,
    CASHFREE_APP_ID: cashfree.clientId,
    CASHFREE_CLIENT_SECRET: cashfree.clientSecret,
    CASHFREE_SECRET_KEY: cashfree.clientSecret,
    CASHFREE_ENVIRONMENT: cashfree.environment,
    CASHFREE_BASE_URL: cashfree.baseUrl,
    CASHFREE_API_VERSION: cashfree.apiVersion,
    DATABASE_URL: databaseUrl,
    APP_URL: getAppUrl(),
    GEMINI_API_KEY: geminiApiKey,
  };
}

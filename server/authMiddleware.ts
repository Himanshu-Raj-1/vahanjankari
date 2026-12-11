import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';

export interface VerifiedUserContext {
  uid: string;
  email: string;
  emailVerified: boolean;
  phoneNumber: string;
  isAdmin: boolean;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: VerifiedUserContext;
    }
  }
}

function loadProjectId(): string {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      if (parsed.projectId && parsed.projectId !== 'remixed-project-id') {
        return parsed.projectId;
      }
    }
  } catch {
    // Fallback to env variable if provided on external hosting
  }
  return (process.env.FIREBASE_PROJECT_ID || '').trim() || 'sapient-marker-78gvj';
}

const projectId = loadProjectId();
const GOOGLE_SECURETOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

const GOOGLE_CERT_FETCH_TIMEOUT_MS = 5000;
const MAX_CLOCK_SKEW_SEC = 5;
const BASE64URL_SEGMENT_RE = /^[A-Za-z0-9_-]+$/;

function isRevocationCheckEnabled(): boolean {
  return /^(1|true|yes)$/i.test((process.env.FIREBASE_CHECK_REVOKED || '').trim());
}

function isModuleLoadError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err && typeof err.code === 'string' ? err.code : '';
  if (
    code === 'ERR_REQUIRE_ESM' ||
    code === 'ERR_MODULE_NOT_FOUND' ||
    code === 'MODULE_NOT_FOUND' ||
    code === 'ERR_PACKAGE_PATH_NOT_EXPORTED'
  ) {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /Cannot find module|Cannot find package|require\(\) of ES Module|Unexpected token 'export'/i.test(
    msg,
  );
}

interface DecodedFirebaseClaims {
  uid: string;
  email?: string;
  email_verified?: boolean;
  phone_number?: string;
}

let cachedAdminAuth: {
  verifyIdToken: (token: string, checkRevoked: boolean) => Promise<DecodedFirebaseClaims>;
} | null = null;
let adminSdkLoadFailed = false;

// Lazy-load firebase-admin so any ESM/CommonJS bundler incompatibility
// on a serverless runtime never crashes module initialization at cold start.
// Note: This catch ONLY handles module loading; token verification errors always propagate as 401.
async function loadFirebaseAdminAuth(): Promise<{
  verifyIdToken: (token: string, checkRevoked: boolean) => Promise<DecodedFirebaseClaims>;
} | null> {
  if (cachedAdminAuth) return cachedAdminAuth;
  if (adminSdkLoadFailed || !projectId) return null;

  try {
    const [{ getApp, getApps, initializeApp }, { getAuth }] = await Promise.all([
      import('firebase-admin/app'),
      import('firebase-admin/auth'),
    ]);
    const app = getApps().length ? getApp() : initializeApp({ projectId });
    const authInstance = getAuth(app);
    cachedAdminAuth = {
      verifyIdToken: async (token: string, checkRevoked: boolean) => {
        const decoded = await authInstance.verifyIdToken(token, checkRevoked);
        return {
          uid: decoded.uid,
          email: decoded.email,
          email_verified: decoded.email_verified,
          phone_number: decoded.phone_number,
        };
      },
    };
    return cachedAdminAuth;
  } catch (err) {
    if (isModuleLoadError(err)) {
      adminSdkLoadFailed = true;
    }
    console.warn(
      '[Auth] firebase-admin unavailable in this runtime (falling back to native Node crypto Google x509 verification):',
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

let cachedCerts: { map: Record<string, string>; expiresAtMs: number } | null = null;

function isValidPemCert(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.includes('-----BEGIN CERTIFICATE-----') &&
    value.includes('-----END CERTIFICATE-----')
  );
}

export async function fetchGooglePublicCerts(
  forceRefresh = false,
  timeoutMs = GOOGLE_CERT_FETCH_TIMEOUT_MS,
): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && cachedCerts.expiresAtMs > now) {
    return cachedCerts.map;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(500, timeoutMs));

  let res: globalThis.Response;
  try {
    res = await fetch(GOOGLE_SECURETOKEN_CERTS_URL, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Timed out fetching Google Firebase public certificates after ${timeoutMs}ms.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    throw new Error(`Unable to fetch Google Firebase public certificates (HTTP ${res.status}).`);
  }

  const rawJson = (await res.json()) as unknown;
  if (!rawJson || typeof rawJson !== 'object' || Array.isArray(rawJson)) {
    throw new Error('Malformed Google Firebase public certificate response.');
  }

  const map: Record<string, string> = {};
  for (const [kid, pem] of Object.entries(rawJson as Record<string, unknown>)) {
    if (kid && kid.length <= 128 && isValidPemCert(pem)) {
      map[kid] = pem;
    }
  }
  if (Object.keys(map).length === 0) {
    throw new Error('Google Firebase public certificate response contained no valid certificates.');
  }

  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const ttlSec = maxAgeMatch ? Math.min(86400, Math.max(60, Number(maxAgeMatch[1]))) : 3600;
  cachedCerts = { map, expiresAtMs: now + ttlSec * 1000 };
  return map;
}

function decodeBase64UrlJson<T>(segment: string): T {
  if (!segment || !BASE64URL_SEGMENT_RE.test(segment)) {
    throw new Error('Malformed base64url JWT segment.');
  }
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const parsed = JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Malformed JWT JSON object.');
  }
  return parsed as T;
}

export function verifyFirebaseJwtWithCerts(
  idToken: string,
  certs: Record<string, string>,
  options: { expectedProjectId?: string; nowSec?: number } = {},
): DecodedFirebaseClaims {
  const expectedProjectId = options.expectedProjectId || projectId;
  const nowSec =
    typeof options.nowSec === 'number' && Number.isFinite(options.nowSec)
      ? Math.floor(options.nowSec)
      : Math.floor(Date.now() / 1000);

  if (!idToken || idToken.length > 8192) {
    throw new Error('Malformed JWT.');
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  if (
    !BASE64URL_SEGMENT_RE.test(headerB64) ||
    !BASE64URL_SEGMENT_RE.test(payloadB64) ||
    !BASE64URL_SEGMENT_RE.test(sigB64)
  ) {
    throw new Error('Malformed JWT encoding.');
  }

  const header = decodeBase64UrlJson<{ alg?: unknown; kid?: unknown; typ?: unknown }>(headerB64);
  if (
    header.alg !== 'RS256' ||
    typeof header.kid !== 'string' ||
    !header.kid.trim() ||
    header.kid.length > 128
  ) {
    throw new Error('Unsupported Firebase ID token header.');
  }
  if (header.typ !== undefined && header.typ !== 'JWT') {
    throw new Error('Unexpected Firebase ID token type.');
  }

  const certPem = certs[header.kid];
  if (!isValidPemCert(certPem)) {
    throw new Error('Firebase ID token kid does not match any active Google public key.');
  }

  // Verify RS256 cryptographic signature BEFORE trusting any payload claims
  const normalizedSig = sigB64.replace(/-/g, '+').replace(/_/g, '/');
  const sigBuf = Buffer.from(
    normalizedSig + '='.repeat((4 - (normalizedSig.length % 4)) % 4),
    'base64',
  );
  if (sigBuf.length === 0) {
    throw new Error('Empty Firebase ID token signature.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  if (!verifier.verify(certPem, sigBuf)) {
    throw new Error('Firebase ID token signature verification failed.');
  }

  const payload = decodeBase64UrlJson<{
    aud?: unknown;
    iss?: unknown;
    sub?: unknown;
    user_id?: unknown;
    exp?: unknown;
    iat?: unknown;
    auth_time?: unknown;
    email?: unknown;
    email_verified?: unknown;
    phone_number?: unknown;
  }>(payloadB64);

  if (payload.aud !== expectedProjectId) {
    throw new Error('Invalid Firebase token audience.');
  }
  if (payload.iss !== `https://securetoken.google.com/${expectedProjectId}`) {
    throw new Error('Invalid Firebase token issuer.');
  }
  if (typeof payload.sub !== 'string' || !payload.sub.trim() || payload.sub.length > 128) {
    throw new Error('Invalid Firebase token subject.');
  }
  if (payload.user_id !== undefined && payload.user_id !== payload.sub) {
    throw new Error('Firebase token user_id does not match subject.');
  }

  // Strict expiry enforcement: reject immediately when exp <= current epoch time (zero post-expiry leeway)
  if (
    typeof payload.exp !== 'number' ||
    !Number.isInteger(payload.exp) ||
    payload.exp <= nowSec
  ) {
    throw new Error('Firebase ID token expired.');
  }

  // Issued-at must be positive integer, not in the future (beyond 5s clock skew), and <= exp
  if (
    typeof payload.iat !== 'number' ||
    !Number.isInteger(payload.iat) ||
    payload.iat <= 0 ||
    payload.iat > nowSec + MAX_CLOCK_SKEW_SEC ||
    payload.iat > payload.exp
  ) {
    throw new Error('Firebase ID token iat is invalid.');
  }

  // Firebase ID tokens always contain integer auth_time <= now and <= iat
  if (
    typeof payload.auth_time !== 'number' ||
    !Number.isInteger(payload.auth_time) ||
    payload.auth_time <= 0 ||
    payload.auth_time > nowSec + MAX_CLOCK_SKEW_SEC ||
    payload.auth_time > payload.iat + MAX_CLOCK_SKEW_SEC
  ) {
    throw new Error('Firebase ID token auth_time is invalid.');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    email_verified: typeof payload.email_verified === 'boolean' ? payload.email_verified : undefined,
    phone_number: typeof payload.phone_number === 'string' ? payload.phone_number : undefined,
  };
}

async function verifyIdTokenWithGoogleCerts(idToken: string): Promise<DecodedFirebaseClaims> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT.');
  }
  const header = decodeBase64UrlJson<{ kid?: unknown }>(parts[0]);
  const kid = typeof header.kid === 'string' ? header.kid : '';
  if (!kid || kid.length > 128) {
    throw new Error('Unsupported Firebase ID token header.');
  }

  let certs = await fetchGooglePublicCerts(false);
  if (!certs[kid]) {
    certs = await fetchGooglePublicCerts(true);
  }
  return verifyFirebaseJwtWithCerts(idToken, certs, { expectedProjectId: projectId });
}

async function verifyFirebaseIdToken(idToken: string): Promise<DecodedFirebaseClaims> {
  const checkRevoked = isRevocationCheckEnabled();
  const adminAuth = await loadFirebaseAdminAuth();
  if (adminAuth) {
    return adminAuth.verifyIdToken(idToken, checkRevoked);
  }
  if (checkRevoked) {
    throw new Error(
      'Firebase token revocation checking is enabled (FIREBASE_CHECK_REVOKED=true) but firebase-admin is unavailable.',
    );
  }
  return verifyIdTokenWithGoogleCerts(idToken);
}

const PRIMARY_ADMIN_EMAIL = 'ramchu819@gmail.com';

export function getConfiguredAdminEmails(): string[] {
  const raw = process.env.ADMIN_EMAILS || '';
  const list = raw
    .split(',')
    .map((e) => e.replace(/^["']|["']$/g, '').trim().toLowerCase())
    .filter(Boolean);
  if (!list.includes(PRIMARY_ADMIN_EMAIL)) {
    list.push(PRIMARY_ADMIN_EMAIL);
  }
  return list;
}

async function verifyBearerHeader(req: Request): Promise<VerifiedUserContext | null> {
  const customHeader = req.headers['x-firebase-auth'];
  let idToken = '';

  if (typeof customHeader === 'string' && customHeader.trim()) {
    idToken = customHeader.trim();
  } else {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      idToken = authHeader.slice('Bearer '.length).trim();
    }
  }

  if (!idToken || idToken.length > 8192) {
    return null;
  }

  const decoded = await verifyFirebaseIdToken(idToken);
  const email = (decoded.email || '').toLowerCase();
  const emailVerified = Boolean(decoded.email_verified);
  const phoneNumber = decoded.phone_number || '';
  const adminEmails = getConfiguredAdminEmails();
  const isAdmin = Boolean(email && emailVerified && adminEmails.includes(email));

  return {
    uid: decoded.uid,
    email,
    emailVerified,
    phoneNumber,
    isAdmin,
  };
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await verifyBearerHeader(req);
    if (!user) {
      res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Authentication required. Please sign in to continue.',
      });
      return;
    }
    req.authUser = user;
    next();
  } catch {
    res.status(401).json({
      error: 'INVALID_TOKEN',
      message: 'Your session token could not be verified. Please sign in again.',
    });
  }
}

export async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await verifyBearerHeader(req);
    if (!user) {
      res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Admin authentication required.',
      });
      return;
    }
    if (!user.isAdmin) {
      res.status(403).json({
        error: 'FORBIDDEN',
        message: 'Admin privileges are required for this action.',
      });
      return;
    }
    req.authUser = user;
    next();
  } catch {
    res.status(401).json({
      error: 'INVALID_TOKEN',
      message: 'Session verification failed.',
    });
  }
}

export async function optionalAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await verifyBearerHeader(req);
    if (user) {
      req.authUser = user;
    }
  } catch {
    // Ignore invalid optional token; route remains accessible as guest
  }
  next();
}

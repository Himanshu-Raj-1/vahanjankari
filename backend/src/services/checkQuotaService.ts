import crypto from 'crypto';
import type { Request, Response } from 'express';
import { and, desc, eq, lt, sql } from 'drizzle-orm';
import { getDb, getSqlClient } from '../database/client.js';
import { freeCheckEvents, guestCheckQuotas, userFreeCheckUsage } from '../database/schema.js';
import type { AuthenticatedUser } from '../middleware/auth.js';
import { ensureProfileRecord, resolveServerPricingForUser } from '../repositories/portalRepository.js';
import { logger } from '../utils/logger.js';

export const GUEST_FREE_CHECK_LIMIT = 2;
export const USER_FREE_CHECK_LIMIT = 1;
const GUEST_COOKIE_NAME = 'vj_gid';
const GUEST_COOKIE_MAX_AGE_SEC = 365 * 24 * 60 * 60;
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

export interface CheckQuotaStatus {
  actorType: 'guest' | 'user';
  guestUsed: number;
  guestLimit: number;
  guestRemaining: number;
  userUsed: number;
  userLimit: number;
  userRemaining: number;
  requiresLogin: boolean;
  requiresPayment: boolean;
  reportPrice: number;
  message: string;
}

export interface QuotaGateDecision {
  allowed: boolean;
  code?: 'GUEST_FREE_LIMIT_REACHED' | 'USER_FREE_LIMIT_REACHED';
  httpStatus?: number;
  message?: string;
  quota: CheckQuotaStatus;
}

// ============================================================================
// In-memory fallback used ONLY when PostgreSQL is not configured (e.g. unit tests)
// ============================================================================

interface MemGuestQuota {
  guestIdHash: string;
  fingerprintHash: string;
  successfulChecks: number;
  lastServiceType: string;
  linkedUserId: string | null;
}

interface MemUserQuota {
  userId: string;
  freeChecksUsed: number;
  firstFreeServiceType: string;
  firstFreeQueryHash: string;
  linkedGuestIdHash: string | null;
}

const memGuestById = new Map<string, MemGuestQuota>();
const memGuestByFingerprint = new Map<string, MemGuestQuota>();
const memUserById = new Map<string, MemUserQuota>();
const memEventKeys = new Set<string>();
const MAX_MEM_QUOTA_ENTRIES = 5_000;

function setBoundedMap<K, V>(map: Map<K, V>, key: K, value: V): void {
  if (!map.has(key) && map.size >= MAX_MEM_QUOTA_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, value);
}

function addBoundedSet<T>(set: Set<T>, value: T): void {
  if (!set.has(value) && set.size >= MAX_MEM_QUOTA_ENTRIES) {
    const oldestValue = set.values().next().value;
    if (oldestValue !== undefined) set.delete(oldestValue);
  }
  set.add(value);
}

const SCHEMA_RETRY_COOLDOWN_MS = 60_000;
let schemaEnsured = false;
let schemaUnavailableUntil = 0;
let schemaEnsurePromise: Promise<boolean> | null = null;

function isMissingQuotaSchemaError(err: unknown): boolean {
  const e = err as
    | { code?: string; message?: string; cause?: { code?: string; message?: string } }
    | null;
  const code = e?.code || e?.cause?.code || '';
  const msg = `${e?.message || ''} ${e?.cause?.message || ''}`;
  if (code === '42P01' || code === '42703') return true;
  return /relation .* does not exist|column .* does not exist/i.test(msg) &&
    /guest_check_quotas|user_free_check_usage|free_check_events/i.test(msg) ||
    (/failed query:/i.test(msg) && /guest_check_quotas|user_free_check_usage|free_check_events/i.test(msg));
}

function markQuotaSchemaUnavailable(context: string, err: unknown): void {
  schemaEnsured = false;
  schemaUnavailableUntil = Date.now() + SCHEMA_RETRY_COOLDOWN_MS;
  logger.warn('Free-check quota DB schema unavailable; using in-memory fallback temporarily', {
    context,
    message: err instanceof Error ? err.message : String(err),
  });
}

export async function ensureCheckQuotaSchema(): Promise<boolean> {
  const sqlClient = getSqlClient();
  if (!sqlClient) return false;
  if (schemaEnsured) return true;
  if (Date.now() < schemaUnavailableUntil) return false;
  if (schemaEnsurePromise) return schemaEnsurePromise;

  schemaEnsurePromise = (async () => {
    try {
      await sqlClient`
        CREATE TABLE IF NOT EXISTS public.guest_check_quotas (
          guest_id_hash TEXT PRIMARY KEY,
          fingerprint_hash TEXT NOT NULL DEFAULT '',
          successful_checks INTEGER NOT NULL DEFAULT 0,
          max_free_checks INTEGER NOT NULL DEFAULT 2,
          last_service_type TEXT NOT NULL DEFAULT '',
          linked_user_id TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sqlClient`
        CREATE INDEX IF NOT EXISTS idx_guest_check_quotas_fingerprint
          ON public.guest_check_quotas (fingerprint_hash)
      `;
      await sqlClient`
        CREATE INDEX IF NOT EXISTS idx_guest_check_quotas_linked_user
          ON public.guest_check_quotas (linked_user_id)
      `;
      await sqlClient`
        CREATE TABLE IF NOT EXISTS public.user_free_check_usage (
          user_id TEXT PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
          free_checks_used INTEGER NOT NULL DEFAULT 0,
          max_free_checks INTEGER NOT NULL DEFAULT 1,
          first_free_service_type TEXT NOT NULL DEFAULT '',
          first_free_query_hash TEXT NOT NULL DEFAULT '',
          linked_guest_id_hash TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sqlClient`
        CREATE INDEX IF NOT EXISTS idx_user_free_check_linked_guest
          ON public.user_free_check_usage (linked_guest_id_hash)
      `;
      await sqlClient`
        CREATE TABLE IF NOT EXISTS public.free_check_events (
          id SERIAL PRIMARY KEY,
          actor_type TEXT NOT NULL,
          actor_hash TEXT NOT NULL,
          user_id TEXT,
          guest_id_hash TEXT,
          fingerprint_hash TEXT NOT NULL DEFAULT '',
          service_type TEXT NOT NULL,
          query_hash TEXT NOT NULL DEFAULT '',
          idempotency_key TEXT NOT NULL UNIQUE,
          consumed_free BOOLEAN NOT NULL DEFAULT TRUE,
          status TEXT NOT NULL DEFAULT 'success',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sqlClient`
        CREATE INDEX IF NOT EXISTS idx_free_check_events_actor
          ON public.free_check_events (actor_type, actor_hash, created_at)
      `;
      await sqlClient`
        CREATE INDEX IF NOT EXISTS idx_free_check_events_user
          ON public.free_check_events (user_id, created_at)
      `;

      // Best-effort RLS hardening matching supabase/migrations/0004_free_check_limits.sql
      try {
        await sqlClient`ALTER TABLE public.guest_check_quotas ENABLE ROW LEVEL SECURITY`;
        await sqlClient`ALTER TABLE public.user_free_check_usage ENABLE ROW LEVEL SECURITY`;
        await sqlClient`ALTER TABLE public.free_check_events ENABLE ROW LEVEL SECURITY`;
      } catch {
        // Ignore if runtime DB role lacks ALTER TABLE ownership
      }

      schemaEnsured = true;
      schemaUnavailableUntil = 0;
      logger.info('Verified free-check quota database tables');
      return true;
    } catch (err) {
      markQuotaSchemaUnavailable('ensureCheckQuotaSchema', err);
      return false;
    } finally {
      schemaEnsurePromise = null;
    }
  })();

  return schemaEnsurePromise;
}

export function resetCheckQuotaMemoryForTesting(): void {
  memGuestById.clear();
  memGuestByFingerprint.clear();
  memUserById.clear();
  memEventKeys.clear();
  schemaEnsured = false;
  schemaUnavailableUntil = 0;
  schemaEnsurePromise = null;
}

// ============================================================================
// Signed HttpOnly Guest Cookie & Privacy-Preserving Hashing
// ============================================================================

function getTrackingSecret(): string {
  const configured = (process.env.GUEST_TRACKING_SECRET || process.env.SESSION_SECRET || '').trim();
  return configured || EPHEMERAL_SECRET;
}

function hmacHex(value: string): string {
  return crypto.createHmac('sha256', getTrackingSecret()).update(value).digest('hex');
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

function isHttpsRequest(req: Request): boolean {
  const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return Boolean(req.secure || forwarded === 'https' || process.env.NODE_ENV === 'production');
}

function setSignedGuestCookie(req: Request, res: Response, guestId: string): void {
  const sig = hmacHex(`gid:${guestId}`).slice(0, 32);
  const token = `${guestId}.${sig}`;
  const flags = [
    `${GUEST_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${GUEST_COOKIE_MAX_AGE_SEC}`,
    'HttpOnly',
  ];
  if (isHttpsRequest(req)) {
    flags.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    flags.push('SameSite=Lax');
  }

  const nextCookie = flags.join('; ');
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', nextCookie);
  } else if (Array.isArray(existing)) {
    const filtered = existing.filter((c) => !String(c).startsWith(`${GUEST_COOKIE_NAME}=`));
    res.setHeader('Set-Cookie', [...filtered, nextCookie]);
  } else {
    const existingStr = String(existing);
    if (existingStr.startsWith(`${GUEST_COOKIE_NAME}=`)) {
      res.setHeader('Set-Cookie', nextCookie);
    } else {
      res.setHeader('Set-Cookie', [existingStr, nextCookie]);
    }
  }
}

export function hashQueryValue(serviceType: 'vehicle' | 'dl', queryNumber: string): string {
  return hmacHex(`query:${serviceType}:${queryNumber.trim().toUpperCase()}`).slice(0, 32);
}

function resolveRequestFingerprintHash(req: Request): string {
  const forwardedFor = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = (forwardedFor || req.ip || req.socket?.remoteAddress || 'unknown').slice(0, 64);
  const ua = String(req.headers['user-agent'] || 'unknown').slice(0, 180);
  return hmacHex(`fp:${ip}|${ua}`).slice(0, 32);
}

function readOrIssueGuestIdentity(
  req: Request,
  res: Response,
  issueIfMissing: boolean,
): { guestIdHash: string | null; fingerprintHash: string; hadValidCookie: boolean } {
  const fingerprintHash = resolveRequestFingerprintHash(req);
  const cookies = parseCookieHeader(req.headers.cookie);
  const raw = cookies[GUEST_COOKIE_NAME] || '';

  if (raw.includes('.')) {
    const [guestId, sig] = raw.split('.');
    if (guestId && sig && /^[a-zA-Z0-9_-]{12,64}$/.test(guestId)) {
      const expected = hmacHex(`gid:${guestId}`).slice(0, 32);
      if (timingSafeEqualStr(sig, expected)) {
        return {
          guestIdHash: hmacHex(`gid-hash:${guestId}`).slice(0, 32),
          fingerprintHash,
          hadValidCookie: true,
        };
      }
    }
  }

  if (issueIfMissing) {
    const newGuestId = crypto.randomBytes(16).toString('hex');
    setSignedGuestCookie(req, res, newGuestId);
    return {
      guestIdHash: hmacHex(`gid-hash:${newGuestId}`).slice(0, 32),
      fingerprintHash,
      hadValidCookie: false,
    };
  }

  return { guestIdHash: null, fingerprintHash, hadValidCookie: false };
}

async function resolveReportPriceSafe(authUser?: AuthenticatedUser): Promise<number> {
  if (!authUser) return 40;
  try {
    const pricing = await resolveServerPricingForUser(authUser.id);
    return pricing.reportPrice;
  } catch {
    return 40;
  }
}

export function getGuestLimitMessage(): string {
  return 'You have used your 2 free checks. Please log in or create an account to continue checking RC and Driving Licence details.';
}

export function getUserLimitMessage(reportPrice: number): string {
  return `You have used your free check. Pay ₹${reportPrice} to continue and download your full report.`;
}

function buildQuotaResponse(params: {
  actorType: 'guest' | 'user';
  guestUsed: number;
  userUsed: number;
  reportPrice: number;
}): CheckQuotaStatus {
  const guestUsed = Math.max(0, Math.min(GUEST_FREE_CHECK_LIMIT, params.guestUsed));
  const userUsed = Math.max(0, Math.min(USER_FREE_CHECK_LIMIT, params.userUsed));
  const guestRemaining = Math.max(0, GUEST_FREE_CHECK_LIMIT - guestUsed);
  const userRemaining = Math.max(0, USER_FREE_CHECK_LIMIT - userUsed);

  const requiresLogin = params.actorType === 'guest' && guestUsed >= GUEST_FREE_CHECK_LIMIT;
  const requiresPayment = params.actorType === 'user' && userUsed >= USER_FREE_CHECK_LIMIT;

  let message = '';
  if (requiresLogin) {
    message = getGuestLimitMessage();
  } else if (requiresPayment) {
    message = getUserLimitMessage(params.reportPrice);
  }

  return {
    actorType: params.actorType,
    guestUsed,
    guestLimit: GUEST_FREE_CHECK_LIMIT,
    guestRemaining,
    userUsed,
    userLimit: USER_FREE_CHECK_LIMIT,
    userRemaining,
    requiresLogin,
    requiresPayment,
    reportPrice: params.reportPrice,
    message,
  };
}

// ============================================================================
// Guest -> User Association (Never resets guest count or grants extra checks)
// ============================================================================

export async function associateGuestWithUser(req: Request, res: Response, authUser: AuthenticatedUser): Promise<void> {
  const { guestIdHash, fingerprintHash } = readOrIssueGuestIdentity(req, res, false);
  if (!guestIdHash && !fingerprintHash) return;

  const db = getDb();
  if (!db) {
    if (guestIdHash) {
      const g = memGuestById.get(guestIdHash);
      if (g) g.linkedUserId = authUser.id;
    }
    const fpKey = `fp:${fingerprintHash}`;
    const fpRow = memGuestByFingerprint.get(fpKey);
    if (fpRow) fpRow.linkedUserId = authUser.id;
    const u = memUserById.get(authUser.id);
    if (u && guestIdHash && !u.linkedGuestIdHash) {
      u.linkedGuestIdHash = guestIdHash;
    }
    return;
  }

  try {
    const schemaReady = await ensureCheckQuotaSchema();
    if (!schemaReady) return;
    await ensureProfileRecord({
      id: authUser.id,
      email: authUser.email,
      displayName: authUser.displayName,
      phoneNumber: authUser.phoneNumber,
      isAdmin: authUser.isAdmin,
    });

    if (guestIdHash) {
      await db
        .update(guestCheckQuotas)
        .set({ linkedUserId: authUser.id, updatedAt: new Date() })
        .where(eq(guestCheckQuotas.guestIdHash, guestIdHash));
    }
    if (fingerprintHash) {
      await db
        .update(guestCheckQuotas)
        .set({ linkedUserId: authUser.id, updatedAt: new Date() })
        .where(and(eq(guestCheckQuotas.fingerprintHash, fingerprintHash)));
    }
    if (guestIdHash) {
      await db
        .insert(userFreeCheckUsage)
        .values({
          userId: authUser.id,
          freeChecksUsed: 0,
          maxFreeChecks: USER_FREE_CHECK_LIMIT,
          linkedGuestIdHash: guestIdHash,
        })
        .onConflictDoUpdate({
          target: userFreeCheckUsage.userId,
          set: {
            linkedGuestIdHash: sql`COALESCE(${userFreeCheckUsage.linkedGuestIdHash}, ${guestIdHash})`,
            updatedAt: new Date(),
          },
        });
    }
  } catch (err) {
    logger.warn('Guest-to-user quota association skipped', {
      message: err instanceof Error ? err.message : String(err),
    });
  }
}

// ============================================================================
// Quota Read & Pre-Check Gate (Runs BEFORE Way2API call)
// ============================================================================

function readGuestUsedCountFromMemory(guestIdHash: string | null, fingerprintHash: string): number {
  const byId = guestIdHash ? memGuestById.get(guestIdHash)?.successfulChecks || 0 : 0;
  const byFp = memGuestByFingerprint.get(`fp:${fingerprintHash}`)?.successfulChecks || 0;
  return Math.max(byId, byFp);
}

async function readGuestUsedCount(guestIdHash: string | null, fingerprintHash: string): Promise<number> {
  const db = getDb();
  if (!db) {
    return readGuestUsedCountFromMemory(guestIdHash, fingerprintHash);
  }

  const schemaReady = await ensureCheckQuotaSchema();
  if (!schemaReady) {
    return readGuestUsedCountFromMemory(guestIdHash, fingerprintHash);
  }

  try {
    let byId = 0;
    let byFp = 0;

    if (guestIdHash) {
      const [row] = await db
        .select({ successfulChecks: guestCheckQuotas.successfulChecks })
        .from(guestCheckQuotas)
        .where(eq(guestCheckQuotas.guestIdHash, guestIdHash))
        .limit(1);
      byId = row?.successfulChecks ?? 0;
    }

    if (fingerprintHash) {
      const [fpRow] = await db
        .select({ successfulChecks: guestCheckQuotas.successfulChecks })
        .from(guestCheckQuotas)
        .where(eq(guestCheckQuotas.fingerprintHash, fingerprintHash))
        .orderBy(desc(guestCheckQuotas.successfulChecks))
        .limit(1);
      byFp = fpRow?.successfulChecks ?? 0;
    }

    return Math.max(byId, byFp);
  } catch (err) {
    if (isMissingQuotaSchemaError(err)) {
      markQuotaSchemaUnavailable('readGuestUsedCount', err);
      return readGuestUsedCountFromMemory(guestIdHash, fingerprintHash);
    }
    throw err;
  }
}

async function readUserUsedCount(userId: string): Promise<number> {
  const db = getDb();
  if (!db) {
    return memUserById.get(userId)?.freeChecksUsed || 0;
  }

  const schemaReady = await ensureCheckQuotaSchema();
  if (!schemaReady) {
    return memUserById.get(userId)?.freeChecksUsed || 0;
  }

  try {
    const [row] = await db
      .select({ freeChecksUsed: userFreeCheckUsage.freeChecksUsed })
      .from(userFreeCheckUsage)
      .where(eq(userFreeCheckUsage.userId, userId))
      .limit(1);
    return row?.freeChecksUsed ?? 0;
  } catch (err) {
    if (isMissingQuotaSchemaError(err)) {
      markQuotaSchemaUnavailable('readUserUsedCount', err);
      return memUserById.get(userId)?.freeChecksUsed || 0;
    }
    throw err;
  }
}

export async function getCheckQuotaStatus(params: {
  req: Request;
  res: Response;
  authUser?: AuthenticatedUser;
}): Promise<CheckQuotaStatus> {
  const reportPrice = await resolveReportPriceSafe(params.authUser);

  if (params.authUser) {
    // Link any existing guest record non-destructively (never resets guest history)
    await associateGuestWithUser(params.req, params.res, params.authUser);
    const { guestIdHash, fingerprintHash } = readOrIssueGuestIdentity(params.req, params.res, false);
    const [guestUsed, userUsed] = await Promise.all([
      readGuestUsedCount(guestIdHash, fingerprintHash),
      readUserUsedCount(params.authUser.id),
    ]);
    return buildQuotaResponse({
      actorType: 'user',
      guestUsed,
      userUsed,
      reportPrice,
    });
  }

  const { guestIdHash, fingerprintHash } = readOrIssueGuestIdentity(params.req, params.res, true);
  const guestUsed = await readGuestUsedCount(guestIdHash, fingerprintHash);
  return buildQuotaResponse({
    actorType: 'guest',
    guestUsed,
    userUsed: 0,
    reportPrice,
  });
}

export async function checkQuotaAllowed(params: {
  req: Request;
  res: Response;
  authUser?: AuthenticatedUser;
}): Promise<QuotaGateDecision> {
  const quota = await getCheckQuotaStatus(params);

  if (quota.requiresLogin) {
    return {
      allowed: false,
      code: 'GUEST_FREE_LIMIT_REACHED',
      httpStatus: 403,
      message: getGuestLimitMessage(),
      quota,
    };
  }

  if (quota.requiresPayment) {
    return {
      allowed: false,
      code: 'USER_FREE_LIMIT_REACHED',
      httpStatus: 402,
      message: getUserLimitMessage(quota.reportPrice),
      quota,
    };
  }

  return { allowed: true, quota };
}

// ============================================================================
// Atomic Increment (Called ONLY after Way2API returns found: true && record)
// ============================================================================

function recordUserFreeCheckInMemory(params: {
  userId: string;
  guestIdHash: string | null;
  fingerprintHash: string;
  serviceType: 'vehicle' | 'dl';
  queryHash: string;
  idempotencyKey: string;
  reportPrice: number;
}): QuotaGateDecision {
  const guestUsed = readGuestUsedCountFromMemory(params.guestIdHash, params.fingerprintHash);
  if (memEventKeys.has(params.idempotencyKey)) {
    const userUsed = memUserById.get(params.userId)?.freeChecksUsed || 0;
    return {
      allowed: true,
      quota: buildQuotaResponse({
        actorType: 'user',
        guestUsed,
        userUsed,
        reportPrice: params.reportPrice,
      }),
    };
  }
  const existing = memUserById.get(params.userId) || {
    userId: params.userId,
    freeChecksUsed: 0,
    firstFreeServiceType: '',
    firstFreeQueryHash: '',
    linkedGuestIdHash: params.guestIdHash,
  };
  if (existing.freeChecksUsed >= USER_FREE_CHECK_LIMIT) {
    return {
      allowed: false,
      code: 'USER_FREE_LIMIT_REACHED',
      httpStatus: 402,
      message: getUserLimitMessage(params.reportPrice),
      quota: buildQuotaResponse({
        actorType: 'user',
        guestUsed,
        userUsed: existing.freeChecksUsed,
        reportPrice: params.reportPrice,
      }),
    };
  }
  existing.freeChecksUsed += 1;
  existing.firstFreeServiceType = existing.firstFreeServiceType || params.serviceType;
  existing.firstFreeQueryHash = existing.firstFreeQueryHash || params.queryHash;
  existing.linkedGuestIdHash = existing.linkedGuestIdHash || params.guestIdHash;
  setBoundedMap(memUserById, params.userId, existing);
  addBoundedSet(memEventKeys, params.idempotencyKey);

  return {
    allowed: true,
    quota: buildQuotaResponse({
      actorType: 'user',
      guestUsed,
      userUsed: existing.freeChecksUsed,
      reportPrice: params.reportPrice,
    }),
  };
}

function recordGuestFreeCheckInMemory(params: {
  guestIdHash: string | null;
  safeGuestKey: string;
  fpPrimaryKey: string;
  fingerprintHash: string;
  serviceType: 'vehicle' | 'dl';
  idempotencyKey: string;
  reportPrice: number;
}): QuotaGateDecision {
  if (memEventKeys.has(params.idempotencyKey)) {
    const guestUsed = readGuestUsedCountFromMemory(params.guestIdHash, params.fingerprintHash);
    return {
      allowed: true,
      quota: buildQuotaResponse({
        actorType: 'guest',
        guestUsed,
        userUsed: 0,
        reportPrice: params.reportPrice,
      }),
    };
  }

  const byId = memGuestById.get(params.safeGuestKey);
  const byFp = memGuestByFingerprint.get(params.fpPrimaryKey);
  const currentCount = Math.max(byId?.successfulChecks || 0, byFp?.successfulChecks || 0);

  if (currentCount >= GUEST_FREE_CHECK_LIMIT) {
    return {
      allowed: false,
      code: 'GUEST_FREE_LIMIT_REACHED',
      httpStatus: 403,
      message: getGuestLimitMessage(),
      quota: buildQuotaResponse({
        actorType: 'guest',
        guestUsed: currentCount,
        userUsed: 0,
        reportPrice: params.reportPrice,
      }),
    };
  }

  const nextCount = currentCount + 1;
  const nextRow: MemGuestQuota = {
    guestIdHash: params.safeGuestKey,
    fingerprintHash: params.fingerprintHash,
    successfulChecks: nextCount,
    lastServiceType: params.serviceType,
    linkedUserId: byId?.linkedUserId || byFp?.linkedUserId || null,
  };
  setBoundedMap(memGuestById, params.safeGuestKey, nextRow);
  setBoundedMap(memGuestByFingerprint, params.fpPrimaryKey, { ...nextRow, guestIdHash: params.fpPrimaryKey });
  addBoundedSet(memEventKeys, params.idempotencyKey);

  return {
    allowed: true,
    quota: buildQuotaResponse({
      actorType: 'guest',
      guestUsed: nextCount,
      userUsed: 0,
      reportPrice: params.reportPrice,
    }),
  };
}

export async function recordSuccessfulFreeCheck(params: {
  req: Request;
  res: Response;
  authUser?: AuthenticatedUser;
  serviceType: 'vehicle' | 'dl';
  queryHash: string;
}): Promise<QuotaGateDecision> {
  const clientIdem = String(params.req.headers['x-idempotency-key'] || '').trim().slice(0, 64);
  const eventNonce = clientIdem || crypto.randomUUID();
  const reportPrice = await resolveReportPriceSafe(params.authUser);

  if (params.authUser) {
    const { guestIdHash, fingerprintHash } = readOrIssueGuestIdentity(params.req, params.res, false);
    const idempotencyKey = `user:${params.authUser.id}:${params.serviceType}:${eventNonce}`;
    const db = getDb();

    if (!db || !(await ensureCheckQuotaSchema())) {
      return recordUserFreeCheckInMemory({
        userId: params.authUser.id,
        guestIdHash,
        fingerprintHash,
        serviceType: params.serviceType,
        queryHash: params.queryHash,
        idempotencyKey,
        reportPrice,
      });
    }

    try {
      await ensureProfileRecord({
        id: params.authUser.id,
        email: params.authUser.email,
        displayName: params.authUser.displayName,
        phoneNumber: params.authUser.phoneNumber,
        isAdmin: params.authUser.isAdmin,
      });

      const outcome = await db.transaction(async (tx) => {
        await tx
          .insert(userFreeCheckUsage)
          .values({
            userId: params.authUser!.id,
            freeChecksUsed: 0,
            maxFreeChecks: USER_FREE_CHECK_LIMIT,
            linkedGuestIdHash: guestIdHash,
          })
          .onConflictDoNothing();

        const insertedEvent = await tx
          .insert(freeCheckEvents)
          .values({
            actorType: 'user',
            actorHash: hmacHex(`uid:${params.authUser!.id}`).slice(0, 32),
            userId: params.authUser!.id,
            guestIdHash,
            fingerprintHash,
            serviceType: params.serviceType,
            queryHash: params.queryHash,
            idempotencyKey,
            consumedFree: true,
            status: 'success',
          })
          .onConflictDoNothing()
          .returning({ id: freeCheckEvents.id });

        if (insertedEvent.length === 0) {
          const [cur] = await tx
            .select({ freeChecksUsed: userFreeCheckUsage.freeChecksUsed })
            .from(userFreeCheckUsage)
            .where(eq(userFreeCheckUsage.userId, params.authUser!.id))
            .limit(1);
          return { allowed: true, userUsed: cur?.freeChecksUsed ?? 0 };
        }

        const updated = await tx
          .update(userFreeCheckUsage)
          .set({
            freeChecksUsed: sql`${userFreeCheckUsage.freeChecksUsed} + 1`,
            firstFreeServiceType: sql`CASE WHEN ${userFreeCheckUsage.firstFreeServiceType} = '' THEN ${params.serviceType} ELSE ${userFreeCheckUsage.firstFreeServiceType} END`,
            firstFreeQueryHash: sql`CASE WHEN ${userFreeCheckUsage.firstFreeQueryHash} = '' THEN ${params.queryHash} ELSE ${userFreeCheckUsage.firstFreeQueryHash} END`,
            linkedGuestIdHash: sql`COALESCE(${userFreeCheckUsage.linkedGuestIdHash}, ${guestIdHash})`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(userFreeCheckUsage.userId, params.authUser!.id),
              lt(userFreeCheckUsage.freeChecksUsed, USER_FREE_CHECK_LIMIT),
            ),
          )
          .returning({ freeChecksUsed: userFreeCheckUsage.freeChecksUsed });

        if (updated.length === 0) {
          await tx.delete(freeCheckEvents).where(eq(freeCheckEvents.id, insertedEvent[0].id));
          const [cur] = await tx
            .select({ freeChecksUsed: userFreeCheckUsage.freeChecksUsed })
            .from(userFreeCheckUsage)
            .where(eq(userFreeCheckUsage.userId, params.authUser!.id))
            .limit(1);
          return { allowed: false, userUsed: cur?.freeChecksUsed ?? USER_FREE_CHECK_LIMIT };
        }

        return { allowed: true, userUsed: updated[0].freeChecksUsed };
      });

      const guestUsed = await readGuestUsedCount(guestIdHash, fingerprintHash);
      const quota = buildQuotaResponse({
        actorType: 'user',
        guestUsed,
        userUsed: outcome.userUsed,
        reportPrice,
      });

      if (!outcome.allowed) {
        return {
          allowed: false,
          code: 'USER_FREE_LIMIT_REACHED',
          httpStatus: 402,
          message: getUserLimitMessage(reportPrice),
          quota,
        };
      }
      return { allowed: true, quota };
    } catch (err) {
      if (isMissingQuotaSchemaError(err)) {
        markQuotaSchemaUnavailable('recordSuccessfulFreeCheck:user', err);
        return recordUserFreeCheckInMemory({
          userId: params.authUser.id,
          guestIdHash,
          fingerprintHash,
          serviceType: params.serviceType,
          queryHash: params.queryHash,
          idempotencyKey,
          reportPrice,
        });
      }
      throw err;
    }
  }

  // Guest atomic increment (cookie ID + fingerprint resistant tracking)
  const { guestIdHash, fingerprintHash } = readOrIssueGuestIdentity(params.req, params.res, true);
  const safeGuestKey = guestIdHash || `fp:${fingerprintHash}`;
  const fpPrimaryKey = `fp:${fingerprintHash}`;
  const idempotencyKey = `guest:${safeGuestKey}:${params.serviceType}:${eventNonce}`;
  const db = getDb();

  if (!db || !(await ensureCheckQuotaSchema())) {
    return recordGuestFreeCheckInMemory({
      guestIdHash,
      safeGuestKey,
      fpPrimaryKey,
      fingerprintHash,
      serviceType: params.serviceType,
      idempotencyKey,
      reportPrice,
    });
  }

  try {
    const outcome = await db.transaction(async (tx) => {
      // Ensure rows exist for both signed cookie key and privacy-preserving fingerprint key
      await tx
        .insert(guestCheckQuotas)
        .values({
          guestIdHash: safeGuestKey,
          fingerprintHash,
          successfulChecks: 0,
          maxFreeChecks: GUEST_FREE_CHECK_LIMIT,
        })
        .onConflictDoNothing();

      await tx
        .insert(guestCheckQuotas)
        .values({
          guestIdHash: fpPrimaryKey,
          fingerprintHash,
          successfulChecks: 0,
          maxFreeChecks: GUEST_FREE_CHECK_LIMIT,
        })
        .onConflictDoNothing();

      const insertedEvent = await tx
        .insert(freeCheckEvents)
        .values({
          actorType: 'guest',
          actorHash: safeGuestKey,
          userId: null,
          guestIdHash: safeGuestKey,
          fingerprintHash,
          serviceType: params.serviceType,
          queryHash: params.queryHash,
          idempotencyKey,
          consumedFree: true,
          status: 'success',
        })
        .onConflictDoNothing()
        .returning({ id: freeCheckEvents.id });

      if (insertedEvent.length === 0) {
        const used = await readGuestUsedCount(safeGuestKey, fingerprintHash);
        return { allowed: true, guestUsed: used };
      }

      // Read locked counts inside transaction to prevent race condition bypass
      const lockedRows = await tx.execute(
        sql`SELECT guest_id_hash, successful_checks
            FROM public.guest_check_quotas
            WHERE guest_id_hash IN (${safeGuestKey}, ${fpPrimaryKey})
               OR fingerprint_hash = ${fingerprintHash}
            FOR UPDATE`,
      );
      const rowArray = Array.isArray(lockedRows) ? lockedRows : [];
      const maxUsed = rowArray.reduce(
        (max, r) => Math.max(max, Number((r as { successful_checks?: number }).successful_checks || 0)),
        0,
      );

      if (maxUsed >= GUEST_FREE_CHECK_LIMIT) {
        await tx.delete(freeCheckEvents).where(eq(freeCheckEvents.id, insertedEvent[0].id));
        return { allowed: false, guestUsed: maxUsed };
      }

      const nextCount = maxUsed + 1;
      await tx
        .update(guestCheckQuotas)
        .set({
          successfulChecks: nextCount,
          lastServiceType: params.serviceType,
          updatedAt: new Date(),
        })
        .where(eq(guestCheckQuotas.guestIdHash, safeGuestKey));

      await tx
        .update(guestCheckQuotas)
        .set({
          successfulChecks: nextCount,
          lastServiceType: params.serviceType,
          updatedAt: new Date(),
        })
        .where(eq(guestCheckQuotas.guestIdHash, fpPrimaryKey));

      return { allowed: true, guestUsed: nextCount };
    });

    const quota = buildQuotaResponse({
      actorType: 'guest',
      guestUsed: outcome.guestUsed,
      userUsed: 0,
      reportPrice,
    });

    if (!outcome.allowed) {
      return {
        allowed: false,
        code: 'GUEST_FREE_LIMIT_REACHED',
        httpStatus: 403,
        message: getGuestLimitMessage(),
        quota,
      };
    }
    return { allowed: true, quota };
  } catch (err) {
    if (isMissingQuotaSchemaError(err)) {
      markQuotaSchemaUnavailable('recordSuccessfulFreeCheck:guest', err);
      return recordGuestFreeCheckInMemory({
        guestIdHash,
        safeGuestKey,
        fpPrimaryKey,
        fingerprintHash,
        serviceType: params.serviceType,
        idempotencyKey,
        reportPrice,
      });
    }
    throw err;
  }
}

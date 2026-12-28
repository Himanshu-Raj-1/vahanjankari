import crypto from 'crypto';
import type { Request, Response } from 'express';
import { and, desc, eq, lt, sql } from 'drizzle-orm';
import { getDb } from '../database/client.js';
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

export function resetCheckQuotaMemoryForTesting(): void {
  memGuestById.clear();
  memGuestByFingerprint.clear();
  memUserById.clear();
  memEventKeys.clear();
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

async function readGuestUsedCount(guestIdHash: string | null, fingerprintHash: string): Promise<number> {
  const db = getDb();
  if (!db) {
    const byId = guestIdHash ? memGuestById.get(guestIdHash)?.successfulChecks || 0 : 0;
    const byFp = memGuestByFingerprint.get(`fp:${fingerprintHash}`)?.successfulChecks || 0;
    return Math.max(byId, byFp);
  }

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
}

async function readUserUsedCount(userId: string): Promise<number> {
  const db = getDb();
  if (!db) {
    return memUserById.get(userId)?.freeChecksUsed || 0;
  }
  const [row] = await db
    .select({ freeChecksUsed: userFreeCheckUsage.freeChecksUsed })
    .from(userFreeCheckUsage)
    .where(eq(userFreeCheckUsage.userId, userId))
    .limit(1);
  return row?.freeChecksUsed ?? 0;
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

    if (!db) {
      if (memEventKeys.has(idempotencyKey)) {
        const userUsed = memUserById.get(params.authUser.id)?.freeChecksUsed || 0;
        const guestUsed = await readGuestUsedCount(guestIdHash, fingerprintHash);
        return {
          allowed: true,
          quota: buildQuotaResponse({ actorType: 'user', guestUsed, userUsed, reportPrice }),
        };
      }
      const existing = memUserById.get(params.authUser.id) || {
        userId: params.authUser.id,
        freeChecksUsed: 0,
        firstFreeServiceType: '',
        firstFreeQueryHash: '',
        linkedGuestIdHash: guestIdHash,
      };
      if (existing.freeChecksUsed >= USER_FREE_CHECK_LIMIT) {
        const guestUsed = await readGuestUsedCount(guestIdHash, fingerprintHash);
        return {
          allowed: false,
          code: 'USER_FREE_LIMIT_REACHED',
          httpStatus: 402,
          message: getUserLimitMessage(reportPrice),
          quota: buildQuotaResponse({
            actorType: 'user',
            guestUsed,
            userUsed: existing.freeChecksUsed,
            reportPrice,
          }),
        };
      }
      existing.freeChecksUsed += 1;
      existing.firstFreeServiceType = existing.firstFreeServiceType || params.serviceType;
      existing.firstFreeQueryHash = existing.firstFreeQueryHash || params.queryHash;
      existing.linkedGuestIdHash = existing.linkedGuestIdHash || guestIdHash;
      memUserById.set(params.authUser.id, existing);
      memEventKeys.add(idempotencyKey);

      const guestUsed = await readGuestUsedCount(guestIdHash, fingerprintHash);
      return {
        allowed: true,
        quota: buildQuotaResponse({
          actorType: 'user',
          guestUsed,
          userUsed: existing.freeChecksUsed,
          reportPrice,
        }),
      };
    }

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
  }

  // Guest atomic increment (cookie ID + fingerprint resistant tracking)
  const { guestIdHash, fingerprintHash } = readOrIssueGuestIdentity(params.req, params.res, true);
  const safeGuestKey = guestIdHash || `fp:${fingerprintHash}`;
  const fpPrimaryKey = `fp:${fingerprintHash}`;
  const idempotencyKey = `guest:${safeGuestKey}:${params.serviceType}:${eventNonce}`;
  const db = getDb();

  if (!db) {
    if (memEventKeys.has(idempotencyKey)) {
      const guestUsed = await readGuestUsedCount(guestIdHash, fingerprintHash);
      return {
        allowed: true,
        quota: buildQuotaResponse({ actorType: 'guest', guestUsed, userUsed: 0, reportPrice }),
      };
    }

    const byId = memGuestById.get(safeGuestKey);
    const byFp = memGuestByFingerprint.get(fpPrimaryKey);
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
          reportPrice,
        }),
      };
    }

    const nextCount = currentCount + 1;
    const nextRow: MemGuestQuota = {
      guestIdHash: safeGuestKey,
      fingerprintHash,
      successfulChecks: nextCount,
      lastServiceType: params.serviceType,
      linkedUserId: byId?.linkedUserId || byFp?.linkedUserId || null,
    };
    memGuestById.set(safeGuestKey, nextRow);
    memGuestByFingerprint.set(fpPrimaryKey, { ...nextRow, guestIdHash: fpPrimaryKey });
    memEventKeys.add(idempotencyKey);

    return {
      allowed: true,
      quota: buildQuotaResponse({
        actorType: 'guest',
        guestUsed: nextCount,
        userUsed: 0,
        reportPrice,
      }),
    };
  }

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
}

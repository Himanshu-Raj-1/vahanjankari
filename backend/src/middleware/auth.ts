import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { getEnvConfig } from '../config/env.js';
import { getDb, getSupabaseAdmin, getSupabaseAnon } from '../database/client.js';
import { profiles, userRoles } from '../database/schema.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export interface AuthenticatedUser {
  id: string;
  uid: string; // Alias for frontend compatibility
  email: string;
  emailVerified: boolean;
  phoneNumber: string;
  displayName: string;
  isAdmin: boolean;
  role: 'user' | 'partner' | 'admin';
  accountStatus?: 'active' | 'suspended';
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthenticatedUser;
}

type TokenVerifier = (token: string) => Promise<AuthenticatedUser | null>;
let customTokenVerifierForTesting: TokenVerifier | null = null;

export function setAuthTokenVerifierForTesting(verifier: TokenVerifier | null): void {
  customTokenVerifierForTesting = verifier;
}

function extractBearerToken(req: Request): string {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

async function resolveUserAuthorizationFromDbOrEnv(
  userId: string,
  email: string,
): Promise<{ isAdmin: boolean; accountStatus: 'active' | 'suspended' }> {
  const cfg = getEnvConfig();
  const normalizedEmail = email.trim().toLowerCase();
  const envIsAdmin = Boolean(normalizedEmail && cfg.adminEmails.includes(normalizedEmail));

  const db = getDb();
  if (!db) {
    return { isAdmin: envIsAdmin, accountStatus: 'active' };
  }

  try {
    const [roles, profileRows] = await Promise.all([
      db
        .select({ role: userRoles.role })
        .from(userRoles)
        .where(eq(userRoles.userId, userId)),
      db
        .select({ role: profiles.role, status: profiles.status })
        .from(profiles)
        .where(eq(profiles.id, userId))
        .limit(1),
    ]);

    const profile = profileRows[0];
    const accountStatus: 'active' | 'suspended' =
      profile?.status === 'suspended' ? 'suspended' : 'active';

    if (accountStatus === 'suspended') {
      return { isAdmin: false, accountStatus: 'suspended' };
    }

    const hasDbAdminRole =
      roles.some((r) => r.role === 'admin') || Boolean(profile && profile.role === 'admin');

    return {
      isAdmin: envIsAdmin || hasDbAdminRole,
      accountStatus: 'active',
    };
  } catch (err) {
    logger.warn('Failed checking server-side user authorization in PostgreSQL', {
      message: err instanceof Error ? err.message : String(err),
    });
    return { isAdmin: envIsAdmin, accountStatus: 'active' };
  }
}

export async function verifySupabaseAccessToken(token: string): Promise<AuthenticatedUser | null> {
  if (!token) return null;

  if (customTokenVerifierForTesting) {
    return customTokenVerifierForTesting(token);
  }

  const client = getSupabaseAdmin() || getSupabaseAnon();
  if (!client) {
    return null;
  }

  const { data, error } = await client.auth.getUser(token);
  if (error || !data?.user) {
    return null;
  }

  const u = data.user;
  const email = (u.email || '').trim().toLowerCase();
  const meta = (u.user_metadata || {}) as Record<string, unknown>;
  const givenName = typeof meta.given_name === 'string' ? meta.given_name.trim() : '';
  const familyName = typeof meta.family_name === 'string' ? meta.family_name.trim() : '';
  const combinedName = `${givenName} ${familyName}`.trim();

  const displayName = String(
    meta.full_name || meta.name || combinedName || (email ? email.split('@')[0] : 'Portal User'),
  ).slice(0, 100);
  const phoneNumber = String(u.phone || meta.phone_number || '').slice(0, 20);
  const confirmedAt =
    u.email_confirmed_at || (u as unknown as { confirmed_at?: string | null }).confirmed_at;
  const emailVerified = Boolean(confirmedAt);
  const { isAdmin, accountStatus } = await resolveUserAuthorizationFromDbOrEnv(u.id, email);

  return {
    id: u.id,
    uid: u.id,
    email,
    emailVerified,
    phoneNumber,
    displayName,
    isAdmin,
    role: isAdmin ? 'admin' : 'user',
    accountStatus,
  };
}

export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      throw new UnauthorizedError('Missing authentication token. Please sign in to continue.');
    }
    const authUser = await verifySupabaseAccessToken(token);
    if (!authUser) {
      throw new UnauthorizedError('Invalid or expired session token. Please sign in again.');
    }
    if (authUser.accountStatus === 'suspended') {
      throw new ForbiddenError('Your account has been suspended. Please contact support.');
    }
    (req as AuthenticatedRequest).authUser = authUser;
    next();
  } catch (err) {
    next(err);
  }
}

export async function optionalAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const token = extractBearerToken(req);
    if (token) {
      const authUser = await verifySupabaseAccessToken(token);
      if (authUser && authUser.accountStatus !== 'suspended') {
        (req as AuthenticatedRequest).authUser = authUser;
      }
    }
    next();
  } catch {
    next();
  }
}

export async function requireAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  await requireAuth(req, res, (err) => {
    if (err) return next(err);
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser?.isAdmin) {
      return next(new ForbiddenError('Administrator privileges are required for this endpoint.'));
    }
    return next();
  });
}

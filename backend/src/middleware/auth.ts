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

async function resolveAdminStatusFromDbOrEnv(userId: string, email: string): Promise<boolean> {
  const cfg = getEnvConfig();
  const normalizedEmail = email.trim().toLowerCase();
  if (normalizedEmail && cfg.adminEmails.includes(normalizedEmail)) {
    return true;
  }

  const db = getDb();
  if (!db) return false;

  try {
    const roles = await db
      .select({ role: userRoles.role })
      .from(userRoles)
      .where(eq(userRoles.userId, userId));
    if (roles.some((r) => r.role === 'admin')) {
      return true;
    }
    const [profile] = await db
      .select({ role: profiles.role, status: profiles.status })
      .from(profiles)
      .where(eq(profiles.id, userId))
      .limit(1);
    return Boolean(profile && profile.role === 'admin' && profile.status === 'active');
  } catch (err) {
    logger.warn('Failed checking server-side admin role in PostgreSQL', {
      message: err instanceof Error ? err.message : String(err),
    });
    return false;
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
  const displayName = String(
    meta.full_name || meta.name || (email ? email.split('@')[0] : 'Portal User'),
  ).slice(0, 100);
  const phoneNumber = String(u.phone || meta.phone_number || '').slice(0, 20);
  const emailVerified = Boolean(u.email_confirmed_at);
  const isAdmin = await resolveAdminStatusFromDbOrEnv(u.id, email);

  return {
    id: u.id,
    uid: u.id,
    email,
    emailVerified,
    phoneNumber,
    displayName,
    isAdmin,
    role: isAdmin ? 'admin' : 'user',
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
      if (authUser) {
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

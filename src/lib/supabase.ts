import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const SUPABASE_AUTH_STORAGE_KEY = 'vahanjankari_supabase_auth';
export const AUTH_NEXT_PATH_STORAGE_KEY = 'vj_auth_next_path';

export const isSupabaseAuthConfigured = Boolean(supabaseUrl && supabaseAnonKey);
export const isSupabaseBrowserConfigured = isSupabaseAuthConfigured;

export const supabase: SupabaseClient | null = isSupabaseAuthConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        flowType: 'pkce',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: SUPABASE_AUTH_STORAGE_KEY,
      },
    })
  : null;

export type AuthErrorCode =
  | 'SUPABASE_NOT_CONFIGURED'
  | 'INVALID_CREDENTIALS'
  | 'EMAIL_NOT_CONFIRMED'
  | 'EMAIL_ALREADY_EXISTS'
  | 'WEAK_PASSWORD'
  | 'RATE_LIMITED'
  | 'AUTH_ERROR';

export class AuthFlowError extends Error {
  readonly code: AuthErrorCode;

  constructor(code: AuthErrorCode, message: string) {
    super(message);
    this.name = 'AuthFlowError';
    this.code = code;
  }
}

export interface AppAuthUser {
  uid: string;
  id: string;
  email: string | null;
  displayName: string | null;
  phoneNumber: string | null;
  photoURL: string | null;
  emailVerified: boolean;
  provider: string;
}

export function isValidEmail(email: string): boolean {
  const clean = email.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean) && clean.length <= 254;
}

export function validateSignupPassword(
  password: string,
): { valid: boolean; reasonEn?: string; reasonHi?: string } {
  if (password.length < 8) {
    return {
      valid: false,
      reasonEn: 'Password must be at least 8 characters long.',
      reasonHi: 'पासवर्ड कम से कम 8 अक्षरों का होना चाहिए।',
    };
  }
  if (password.length > 128) {
    return {
      valid: false,
      reasonEn: 'Password must be 128 characters or fewer.',
      reasonHi: 'पासवर्ड 128 अक्षरों से अधिक नहीं होना चाहिए।',
    };
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return {
      valid: false,
      reasonEn: 'Password must include at least one letter and one number.',
      reasonHi: 'पासवर्ड में कम से कम एक अक्षर और एक अंक होना चाहिए।',
    };
  }
  return { valid: true };
}

export function sanitizeNextPath(raw: string | null | undefined, fallback = '/dashboard'): string {
  const trimmed = (raw || '').trim();
  if (
    !trimmed ||
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    trimmed.startsWith('/auth/')
  ) {
    return fallback;
  }
  return trimmed;
}

export function saveAuthNextPath(nextPath?: string): void {
  if (typeof window === 'undefined') return;
  try {
    const safe = sanitizeNextPath(nextPath, '');
    if (safe) {
      sessionStorage.setItem(AUTH_NEXT_PATH_STORAGE_KEY, safe);
    } else {
      sessionStorage.removeItem(AUTH_NEXT_PATH_STORAGE_KEY);
    }
  } catch {
    // Ignore restricted storage
  }
}

export function consumeAuthNextPath(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = sessionStorage.getItem(AUTH_NEXT_PATH_STORAGE_KEY);
    sessionStorage.removeItem(AUTH_NEXT_PATH_STORAGE_KEY);
    return saved ? sanitizeNextPath(saved, '') || null : null;
  } catch {
    return null;
  }
}

export function mapSupabaseUser(user: User | null | undefined): AppAuthUser | null {
  if (!user) return null;
  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  const appMeta = (user.app_metadata || {}) as Record<string, unknown>;
  const givenName = typeof meta.given_name === 'string' ? meta.given_name.trim() : '';
  const familyName = typeof meta.family_name === 'string' ? meta.family_name.trim() : '';
  const combinedName = `${givenName} ${familyName}`.trim();

  const displayName =
    typeof meta.full_name === 'string' && meta.full_name.trim()
      ? meta.full_name.trim()
      : typeof meta.name === 'string' && meta.name.trim()
        ? meta.name.trim()
        : combinedName
          ? combinedName
          : user.email
            ? user.email.split('@')[0]
            : 'Portal User';

  const photoURL =
    typeof meta.avatar_url === 'string' && meta.avatar_url.trim()
      ? meta.avatar_url.trim()
      : typeof meta.picture === 'string' && meta.picture.trim()
        ? meta.picture.trim()
        : null;

  const confirmedAt =
    user.email_confirmed_at ||
    (user as unknown as { confirmed_at?: string | null }).confirmed_at ||
    null;

  const provider =
    typeof appMeta.provider === 'string' && appMeta.provider ? appMeta.provider : 'email';

  return {
    uid: user.id,
    id: user.id,
    email: user.email ?? null,
    displayName,
    phoneNumber: user.phone ?? (typeof meta.phone_number === 'string' ? meta.phone_number : null),
    photoURL,
    emailVerified: Boolean(confirmedAt),
    provider,
  };
}

function classifySupabaseAuthError(error: { message?: string; status?: number } | null): AuthFlowError {
  const msg = (error?.message || 'Authentication failed. Please try again.').trim();
  const lower = msg.toLowerCase();

  if (lower.includes('email not confirmed')) {
    return new AuthFlowError(
      'EMAIL_NOT_CONFIRMED',
      'Your email address has not been verified yet. Please check your inbox and verify your account before signing in.',
    );
  }
  if (lower.includes('invalid login credentials') || lower.includes('invalid credentials')) {
    return new AuthFlowError(
      'INVALID_CREDENTIALS',
      'Incorrect email or password. Please check your credentials and try again.',
    );
  }
  if (
    lower.includes('already registered') ||
    lower.includes('already exists') ||
    lower.includes('user already registered')
  ) {
    return new AuthFlowError(
      'EMAIL_ALREADY_EXISTS',
      'An account with this email already exists. Please sign in or reset your password.',
    );
  }
  if (lower.includes('rate limit') || error?.status === 429 || lower.includes('too many requests')) {
    return new AuthFlowError(
      'RATE_LIMITED',
      'Too many authentication attempts. Please wait a minute and try again.',
    );
  }
  if (lower.includes('password should be at least') || lower.includes('weak password')) {
    return new AuthFlowError('WEAK_PASSWORD', msg);
  }
  return new AuthFlowError('AUTH_ERROR', msg);
}

export async function getAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (session.expires_at && session.expires_at - nowSec < 30) {
    const { data: refreshed, error } = await supabase.auth.refreshSession();
    if (error || !refreshed.session) {
      return null;
    }
    return refreshed.session.access_token;
  }
  return session.access_token;
}

export async function getCurrentSession(): Promise<Session | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session ?? null;
}

function assertSupabaseConfigured(): SupabaseClient {
  if (!supabase) {
    throw new AuthFlowError(
      'SUPABASE_NOT_CONFIGURED',
      'Supabase Authentication is not configured yet. Please configure SUPABASE_URL and SUPABASE_ANON_KEY.',
    );
  }
  return supabase;
}

export async function signInWithEmailPassword(email: string, password: string): Promise<AppAuthUser> {
  const client = assertSupabaseConfigured();
  const cleanEmail = email.trim().toLowerCase();
  const { data, error } = await client.auth.signInWithPassword({
    email: cleanEmail,
    password,
  });
  if (error) {
    throw classifySupabaseAuthError(error);
  }
  const mapped = mapSupabaseUser(data.user);
  if (!mapped) {
    throw new AuthFlowError('AUTH_ERROR', 'Unable to establish user session.');
  }
  if (!mapped.emailVerified) {
    await client.auth.signOut({ scope: 'local' }).catch(() => {});
    throw new AuthFlowError(
      'EMAIL_NOT_CONFIRMED',
      'Your email address is not verified yet. Please click the verification link sent to your inbox, then sign in again.',
    );
  }
  return mapped;
}

export async function signUpWithEmailPassword(
  email: string,
  password: string,
  fullName?: string,
  phoneNumber?: string,
): Promise<{ user: AppAuthUser | null; needsEmailConfirmation: boolean }> {
  const client = assertSupabaseConfigured();
  const cleanEmail = email.trim().toLowerCase();
  const { data, error } = await client.auth.signUp({
    email: cleanEmail,
    password,
    options: {
      emailRedirectTo: `${window.location.origin}/auth/callback?type=signup`,
      data: {
        full_name: (fullName || '').trim(),
        phone_number: (phoneNumber || '').trim(),
      },
    },
  });
  if (error) {
    throw classifySupabaseAuthError(error);
  }

  // Supabase returns an empty `identities` array when an email is already registered
  // and email confirmations are enabled. Catch this explicitly to prevent silent duplicate signups.
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    throw new AuthFlowError(
      'EMAIL_ALREADY_EXISTS',
      'An account with this email already exists. Please sign in or use Forgot Password.',
    );
  }

  const mapped = mapSupabaseUser(data.user);
  return {
    user: mapped,
    needsEmailConfirmation: !data.session || !mapped?.emailVerified,
  };
}

export async function resendVerificationEmail(email: string): Promise<void> {
  const client = assertSupabaseConfigured();
  const cleanEmail = email.trim().toLowerCase();
  const { error } = await client.auth.resend({
    type: 'signup',
    email: cleanEmail,
    options: {
      emailRedirectTo: `${window.location.origin}/auth/callback?type=signup`,
    },
  });
  if (error) {
    throw classifySupabaseAuthError(error);
  }
}

export async function signInWithGoogleOAuth(nextPath?: string): Promise<void> {
  const client = assertSupabaseConfigured();
  saveAuthNextPath(nextPath);

  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${window.location.origin}/auth/callback`,
      queryParams: {
        prompt: 'select_account',
        access_type: 'offline',
      },
    },
  });
  if (error) {
    throw classifySupabaseAuthError(error);
  }
}

export async function sendPasswordReset(email: string): Promise<void> {
  const client = assertSupabaseConfigured();
  const cleanEmail = email.trim().toLowerCase();
  const { error } = await client.auth.resetPasswordForEmail(cleanEmail, {
    redirectTo: `${window.location.origin}/auth/reset-password`,
  });
  if (error) {
    throw classifySupabaseAuthError(error);
  }
}

export async function updateUserPassword(newPassword: string): Promise<void> {
  const client = assertSupabaseConfigured();
  const { error } = await client.auth.updateUser({
    password: newPassword,
  });
  if (error) {
    throw classifySupabaseAuthError(error);
  }
}

export async function signOutSupabase(): Promise<void> {
  try {
    if (supabase) {
      await supabase.auth.signOut({ scope: 'local' });
    }
  } finally {
    try {
      localStorage.removeItem(SUPABASE_AUTH_STORAGE_KEY);
      sessionStorage.removeItem(AUTH_NEXT_PATH_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}

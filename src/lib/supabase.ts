import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';

export const OWNER_ADMIN_EMAIL = 'ramchu819@gmail.com';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const isSupabaseAuthConfigured = Boolean(supabaseUrl && supabaseAnonKey);
export const isSupabaseBrowserConfigured = isSupabaseAuthConfigured;

export const supabase: SupabaseClient | null = isSupabaseAuthConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'vahanjankari_supabase_auth',
      },
    })
  : null;

export interface AppAuthUser {
  uid: string;
  id: string;
  email: string | null;
  displayName: string | null;
  phoneNumber: string | null;
  photoURL: string | null;
  emailVerified: boolean;
}

export function mapSupabaseUser(user: User | null | undefined): AppAuthUser | null {
  if (!user) return null;
  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  const displayName =
    typeof meta.full_name === 'string' && meta.full_name.trim()
      ? meta.full_name.trim()
      : typeof meta.name === 'string' && meta.name.trim()
        ? meta.name.trim()
        : user.email
          ? user.email.split('@')[0]
          : 'Portal User';

  return {
    uid: user.id,
    id: user.id,
    email: user.email ?? null,
    displayName,
    phoneNumber: user.phone ?? (typeof meta.phone_number === 'string' ? meta.phone_number : null),
    photoURL: typeof meta.avatar_url === 'string' ? meta.avatar_url : null,
    emailVerified: Boolean(user.email_confirmed_at),
  };
}

export function isPrimaryAdminUser(user: AppAuthUser | null): boolean {
  return Boolean(user?.email && user.email.toLowerCase() === OWNER_ADMIN_EMAIL);
}

export async function getAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function getCurrentSession(): Promise<Session | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session ?? null;
}

function assertSupabaseConfigured(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      'Supabase Authentication is not configured yet. Please set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
    );
  }
  return supabase;
}

export async function signInWithEmailPassword(email: string, password: string): Promise<AppAuthUser> {
  const client = assertSupabaseConfigured();
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) {
    throw new Error(error.message || 'Invalid email or password.');
  }
  const mapped = mapSupabaseUser(data.user);
  if (!mapped) {
    throw new Error('Unable to establish user session.');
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
  const { data, error } = await client.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: {
      emailRedirectTo: `${window.location.origin}/dashboard`,
      data: {
        full_name: (fullName || '').trim(),
        phone_number: (phoneNumber || '').trim(),
      },
    },
  });
  if (error) {
    throw new Error(error.message || 'Account creation failed.');
  }
  return {
    user: mapSupabaseUser(data.user),
    needsEmailConfirmation: !data.session,
  };
}


export async function signInWithGoogleOAuth(): Promise<void> {
  const client = assertSupabaseConfigured();

  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${window.location.origin}/dashboard`,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });

  if (error) {
    throw new Error(error.message || 'Unable to start Google sign-in.');
  }
}


export async function sendPasswordReset(email: string): Promise<void> {
  const client = assertSupabaseConfigured();
  const { error } = await client.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: `${window.location.origin}/dashboard`,
  });
  if (error) {
    throw new Error(error.message || 'Unable to send password reset email.');
  }
}

export async function signOutSupabase(): Promise<void> {
  if (!supabase) return;
  await supabase.auth.signOut();
}

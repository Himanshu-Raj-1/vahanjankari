import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { setAuthTokenVerifierForTesting } from '../src/middleware/auth.js';

describe('VahanJankari Authentication & Authorization Suite', () => {
  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    setAuthTokenVerifierForTesting(null);
  });

  afterEach(() => {
    setAuthTokenVerifierForTesting(null);
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it('validates emails, password strength, and open-redirect safe next paths', async () => {
    const authMod = await import('../../src/lib/supabase.ts');

    expect(authMod.isValidEmail('user@vahanjankari.in')).toBe(true);
    expect(authMod.isValidEmail('  USER+test@sub.domain.co.in  ')).toBe(true);
    expect(authMod.isValidEmail('not-an-email')).toBe(false);
    expect(authMod.isValidEmail('a@b')).toBe(false);

    expect(authMod.validateSignupPassword('short1').valid).toBe(false);
    expect(authMod.validateSignupPassword('alllettersonly').valid).toBe(false);
    expect(authMod.validateSignupPassword('12345678').valid).toBe(false);
    expect(authMod.validateSignupPassword('SecurePass1').valid).toBe(true);

    expect(authMod.sanitizeNextPath('/dashboard')).toBe('/dashboard');
    expect(authMod.sanitizeNextPath('/partner/dashboard?tab=orders')).toBe('/partner/dashboard?tab=orders');
    expect(authMod.sanitizeNextPath('https://evil.example.com')).toBe('/dashboard');
    expect(authMod.sanitizeNextPath('//evil.example.com/phish')).toBe('/dashboard');
    expect(authMod.sanitizeNextPath('/\\evil.example.com')).toBe('/dashboard');
    expect(authMod.sanitizeNextPath('/auth/callback?code=123')).toBe('/dashboard');
  });

  it('maps Google OAuth and Email Supabase users accurately (including given_name/family_name & confirmed_at)', async () => {
    const authMod = await import('../../src/lib/supabase.ts');

    const googleMapped = authMod.mapSupabaseUser({
      id: 'user-google-1',
      email: 'driver@gmail.com',
      phone: '',
      email_confirmed_at: '2026-01-01T00:00:00Z',
      app_metadata: { provider: 'google' },
      user_metadata: {
        given_name: 'Aarav',
        family_name: 'Patel',
        picture: 'https://lh3.googleusercontent.com/avatar.png',
      },
    } as never);

    expect(googleMapped).toMatchObject({
      uid: 'user-google-1',
      email: 'driver@gmail.com',
      displayName: 'Aarav Patel',
      photoURL: 'https://lh3.googleusercontent.com/avatar.png',
      emailVerified: true,
      provider: 'google',
    });

    const unverifiedEmailMapped = authMod.mapSupabaseUser({
      id: 'user-email-2',
      email: 'newuser@example.com',
      app_metadata: { provider: 'email' },
      user_metadata: { full_name: 'Neha Singh' },
    } as never);

    expect(unverifiedEmailMapped).toMatchObject({
      uid: 'user-email-2',
      displayName: 'Neha Singh',
      emailVerified: false,
      provider: 'email',
    });
  });

  it('configures Google OAuth with prompt=select_account, detects duplicate email signups, blocks unverified logins, and routes password reset to /auth/reset-password', async () => {
    const mockAuth = {
      signInWithOAuth: vi.fn().mockResolvedValue({ data: { url: 'https://accounts.google.com' }, error: null }),
      signUp: vi.fn(),
      signInWithPassword: vi.fn(),
      resend: vi.fn().mockResolvedValue({ data: {}, error: null }),
      resetPasswordForEmail: vi.fn().mockResolvedValue({ data: {}, error: null }),
      updateUser: vi.fn().mockResolvedValue({ data: {}, error: null }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      refreshSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
    };

    const storageMap = new Map<string, string>();
    const fakeStorage = {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storageMap.set(k, v);
      },
      removeItem: (k: string) => {
        storageMap.delete(k);
      },
    };

    vi.stubGlobal('window', { location: { origin: 'https://vahanjankari.onrender.com' } });
    vi.stubGlobal('localStorage', fakeStorage);
    vi.stubGlobal('sessionStorage', fakeStorage);

    vi.stubEnv('VITE_SUPABASE_URL', 'https://example-project.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-anon-key-test');

    vi.doMock('@supabase/supabase-js', () => ({
      createClient: vi.fn(() => ({ auth: mockAuth })),
    }));

    const authMod = await import('../../src/lib/supabase.ts');

    // 1. Google OAuth always requests account chooser & redirects to /auth/callback
    await authMod.signInWithGoogleOAuth('/partner/dashboard');
    expect(mockAuth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: {
        redirectTo: 'https://vahanjankari.onrender.com/auth/callback',
        queryParams: {
          prompt: 'select_account',
          access_type: 'offline',
        },
      },
    });
    expect(authMod.consumeAuthNextPath()).toBe('/partner/dashboard');

    // 2. Duplicate email signup (Supabase empty identities array) throws EMAIL_ALREADY_EXISTS
    mockAuth.signUp.mockResolvedValueOnce({
      data: {
        user: {
          id: 'dup-1',
          email: 'existing@example.com',
          identities: [],
          user_metadata: {},
          app_metadata: { provider: 'email' },
        },
        session: null,
      },
      error: null,
    });

    await expect(
      authMod.signUpWithEmailPassword('existing@example.com', 'StrongPass1', 'Existing User'),
    ).rejects.toMatchObject({ code: 'EMAIL_ALREADY_EXISTS' });

    // 3. New email signup sends verification link to /auth/callback?type=signup
    mockAuth.signUp.mockResolvedValueOnce({
      data: {
        user: {
          id: 'new-1',
          email: 'fresh@example.com',
          identities: [{ id: 'id-1' }],
          user_metadata: { full_name: 'Fresh User' },
          app_metadata: { provider: 'email' },
        },
        session: null,
      },
      error: null,
    });
    const signupResult = await authMod.signUpWithEmailPassword(
      'fresh@example.com',
      'StrongPass1',
      'Fresh User',
    );
    expect(signupResult.needsEmailConfirmation).toBe(true);
    expect(mockAuth.signUp).toHaveBeenLastCalledWith(
      expect.objectContaining({
        email: 'fresh@example.com',
        options: expect.objectContaining({
          emailRedirectTo: 'https://vahanjankari.onrender.com/auth/callback?type=signup',
        }),
      }),
    );

    // 4. Unverified email login is blocked and triggers local signOut
    mockAuth.signInWithPassword.mockResolvedValueOnce({
      data: {
        user: {
          id: 'unverified-1',
          email: 'fresh@example.com',
          email_confirmed_at: null,
          user_metadata: { full_name: 'Fresh User' },
          app_metadata: { provider: 'email' },
        },
        session: { access_token: 'tok' },
      },
      error: null,
    });
    await expect(
      authMod.signInWithEmailPassword('fresh@example.com', 'StrongPass1'),
    ).rejects.toMatchObject({ code: 'EMAIL_NOT_CONFIRMED' });
    expect(mockAuth.signOut).toHaveBeenCalledWith({ scope: 'local' });

    // 5. Resend verification & Forgot password redirect URLs
    await authMod.resendVerificationEmail('fresh@example.com');
    expect(mockAuth.resend).toHaveBeenCalledWith({
      type: 'signup',
      email: 'fresh@example.com',
      options: { emailRedirectTo: 'https://vahanjankari.onrender.com/auth/callback?type=signup' },
    });

    await authMod.sendPasswordReset('fresh@example.com');
    expect(mockAuth.resetPasswordForEmail).toHaveBeenCalledWith('fresh@example.com', {
      redirectTo: 'https://vahanjankari.onrender.com/auth/reset-password',
    });

    // 6. Update password & logout cleanup
    await authMod.updateUserPassword('NewStrongPass2');
    expect(mockAuth.updateUser).toHaveBeenCalledWith({ password: 'NewStrongPass2' });

    storageMap.set(authMod.SUPABASE_AUTH_STORAGE_KEY, '{"access_token":"abc"}');
    storageMap.set(authMod.AUTH_NEXT_PATH_STORAGE_KEY, '/dashboard');
    await authMod.signOutSupabase();
    expect(storageMap.has(authMod.SUPABASE_AUTH_STORAGE_KEY)).toBe(false);
    expect(storageMap.has(authMod.AUTH_NEXT_PATH_STORAGE_KEY)).toBe(false);

    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('enforces backend auth verification, suspended-account blocking, and admin separation on API routes', async () => {
    const app = createApp();

    // Unauthenticated requests -> 401
    expect((await request(app).post('/api/auth/verify')).status).toBe(401);
    expect((await request(app).get('/api/users/me')).status).toBe(401);
    expect((await request(app).get('/api/admin/health')).status).toBe(401);

    setAuthTokenVerifierForTesting(async (token) => {
      if (token === 'expired-token') return null;
      if (token === 'suspended-token') {
        return {
          id: '00000000-0000-4000-8000-000000000099',
          uid: '00000000-0000-4000-8000-000000000099',
          email: 'suspended@example.com',
          emailVerified: true,
          phoneNumber: '',
          displayName: 'Suspended User',
          isAdmin: false,
          role: 'user',
          accountStatus: 'suspended',
        };
      }
      if (token === 'regular-user-token') {
        return {
          id: '00000000-0000-4000-8000-000000000010',
          uid: '00000000-0000-4000-8000-000000000010',
          email: 'driver@example.com',
          emailVerified: true,
          phoneNumber: '9876543210',
          displayName: 'Regular Driver',
          isAdmin: false,
          role: 'user',
          accountStatus: 'active',
        };
      }
      if (token === 'verified-admin-token') {
        return {
          id: '00000000-0000-4000-8000-000000000011',
          uid: '00000000-0000-4000-8000-000000000011',
          email: 'admin@vahanjankari.in',
          emailVerified: true,
          phoneNumber: '9999999999',
          displayName: 'Portal Admin',
          isAdmin: true,
          role: 'admin',
          accountStatus: 'active',
        };
      }
      return null;
    });

    // Expired/invalid token -> 401
    expect(
      (await request(app).post('/api/auth/verify').set('Authorization', 'Bearer expired-token')).status,
    ).toBe(401);

    // Suspended account -> 403 even on /api/auth/verify and /api/users/me
    const suspendedVerify = await request(app)
      .post('/api/auth/verify')
      .set('Authorization', 'Bearer suspended-token');
    expect(suspendedVerify.status).toBe(403);
    expect(suspendedVerify.body.message).toMatch(/suspended/i);

    const suspendedMe = await request(app)
      .get('/api/users/me')
      .set('Authorization', 'Bearer suspended-token');
    expect(suspendedMe.status).toBe(403);

    // Regular user -> 200 on /api/auth/verify with isAdmin=false, 403 on /api/admin/*
    const userVerify = await request(app)
      .post('/api/auth/verify')
      .set('Authorization', 'Bearer regular-user-token');
    expect(userVerify.status).toBe(200);
    expect(userVerify.body.verified).toBe(true);
    expect(userVerify.body.user.isAdmin).toBe(false);

    expect(
      (await request(app).get('/api/admin/health').set('Authorization', 'Bearer regular-user-token')).status,
    ).toBe(403);

    // Admin user -> 200 on /api/auth/verify with isAdmin=true, 200 on /api/admin/health
    const adminVerify = await request(app)
      .post('/api/auth/verify')
      .set('Authorization', 'Bearer verified-admin-token');
    expect(adminVerify.status).toBe(200);
    expect(adminVerify.body.verified).toBe(true);
    expect(adminVerify.body.user.isAdmin).toBe(true);

    expect(
      (await request(app).get('/api/admin/health').set('Authorization', 'Bearer verified-admin-token')).status,
    ).toBe(200);
  });

  it('serves SPA routes /auth/callback and /auth/reset-password cleanly from production dist', async () => {
    const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), 'vj-auth-spa-'));
    try {
      fs.writeFileSync(
        path.join(tmpDist, 'index.html'),
        '<!doctype html><html><body><div id="root">VahanJankari Auth SPA</div></body></html>',
      );
      const app = createApp({ staticDir: tmpDist });

      const cbRes = await request(app).get('/auth/callback?code=pkce_test_code');
      expect(cbRes.status).toBe(200);
      expect(cbRes.headers['content-type']).toContain('text/html');
      expect(cbRes.text).toContain('VahanJankari Auth SPA');

      const resetRes = await request(app).get('/auth/reset-password?code=recovery_code');
      expect(resetRes.status).toBe(200);
      expect(resetRes.headers['content-type']).toContain('text/html');
      expect(resetRes.text).toContain('VahanJankari Auth SPA');
    } finally {
      fs.rmSync(tmpDist, { recursive: true, force: true });
    }
  });
});

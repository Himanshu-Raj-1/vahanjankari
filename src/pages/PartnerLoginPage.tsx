import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
} from 'firebase/auth';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { auth, signInWithGoogleFast } from '../lib/firebase';
import { resolvePartnerLoginEmailApi } from '../lib/apiClient';
import { getPartnerApplication, getPartnerProfile } from '../lib/partnerFirestoreService';
import { usePortal } from '../context/PortalContext';

export function PartnerLoginPage() {
  const navigate = useNavigate();
  const { refreshProfile, refreshPartnerState, portalSettings } = usePortal();
  const partnerRegFee = portalSettings.partnerRegistrationFee ?? 255;

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetMode, setResetMode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  async function routeAfterAuth(uid: string) {
    await refreshProfile();
    await refreshPartnerState();
    const [profileDoc, appDoc] = await Promise.all([
      getPartnerProfile(uid).catch(() => null),
      getPartnerApplication(uid).catch(() => null),
    ]);

    if (profileDoc && profileDoc.accountStatus === 'active' && profileDoc.applicationStatus === 'approved') {
      navigate('/partner/dashboard', { replace: true });
      return;
    }
    if (profileDoc && profileDoc.accountStatus === 'suspended') {
      navigate('/partner/dashboard', { replace: true });
      return;
    }
    if (appDoc) {
      navigate('/partner/status', { replace: true });
      return;
    }
    setError(
      'No Partner application was found for this account. Please register as a Used Car Dealer Partner first.',
    );
  }

  async function resolveLoginEmail(raw: string): Promise<string> {
    const clean = raw.trim();
    if (!clean) {
      throw new Error('Please enter your registered mobile number or email address.');
    }
    if (clean.includes('@')) {
      return clean.toLowerCase();
    }
    const res = await resolvePartnerLoginEmailApi(clean);
    return res.email;
  }

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const email = await resolveLoginEmail(identifier);
      if (resetMode) {
        await sendPasswordResetEmail(auth, email);
        setInfo(`Password reset link sent to ${email}. Check your inbox and spam folder.`);
        setResetMode(false);
        return;
      }
      if (!password) {
        throw new Error('Please enter your password.');
      }
      const cred = await signInWithEmailAndPassword(auth, email, password);
      if (!cred.user.emailVerified) {
        setError(
          'Your email is not verified yet. Please click the verification link sent to your email inbox, then sign in again.',
        );
        return;
      }
      await routeAfterAuth(cred.user.uid);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const msg = err instanceof Error ? err.message : 'Unable to sign in.';
      if (code === 'auth/operation-not-allowed' || msg.includes('auth/operation-not-allowed')) {
        setError(
          'Email/Password login is disabled on Firebase project "sapient-marker-78gvj". Enable Email/Password for this project in Firebase Console, or use Google Sign-In below.',
        );
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        msg.includes('auth/invalid-credential') ||
        msg.includes('auth/wrong-password')
      ) {
        setError('Invalid email/mobile or password. Please check your credentials and try again.');
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleLogin() {
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const signedInUser = await signInWithGoogleFast(25000);
      await routeAfterAuth(signedInUser.uid);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (
        code !== 'auth/popup-closed-by-user' &&
        code !== 'auth/popup-cancelled-by-app' &&
        code !== 'auth/cancelled-popup-request'
      ) {
        setError(err instanceof Error ? err.message : 'Google sign-in failed.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 py-12 px-4 sm:px-6">
      <div className="mx-auto max-w-md">
        <div className="mb-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#142B4A] text-white dark:bg-[#2563EB]">
            <Building2 className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-2xl font-extrabold text-[#142B4A] dark:text-white">
            Partner Panel Login
          </h1>
          <p className="mt-1 text-sm text-[#64748B] dark:text-slate-400">
            Sign in with your registered Partner mobile number, email, or Google account.
          </p>
        </div>

        <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-7 shadow-xs">
          {error && (
            <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 dark:border-red-900/50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {info && (
            <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/30 p-3 text-xs text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{info}</span>
            </div>
          )}

          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">
                Registered Mobile Number or Email
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
                <input
                  type="text"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="98XXXXXXXX or dealer@showroom.com"
                  required
                  className="w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2.5 text-sm text-[#172033] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
                />
              </div>
            </div>

            {!resetMode && (
              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setResetMode(true);
                      setError('');
                      setInfo('');
                    }}
                    className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                  >
                    Forgot Password?
                  </button>
                </div>
                <div className="relative mt-1.5">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    required
                    className="w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-10 py-2.5 text-sm text-[#172033] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#172033] dark:hover:text-slate-200 cursor-pointer"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#142B4A] dark:bg-[#2563EB] px-4 py-2.5 text-sm font-bold text-white hover:opacity-95 disabled:opacity-60 transition-opacity cursor-pointer"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  {resetMode ? 'Send Password Reset Link' : 'Sign In to Partner Panel'}
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>

            {resetMode && (
              <button
                type="button"
                onClick={() => setResetMode(false)}
                className="w-full text-center text-xs font-semibold text-[#64748B] hover:text-[#142B4A] dark:text-slate-400 cursor-pointer"
              >
                Back to Partner Sign In
              </button>
            )}
          </form>

          {!resetMode && (
            <>
              <div className="my-5 flex items-center gap-3">
                <div className="h-px flex-1 bg-[#E2E8F0] dark:bg-slate-800" />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Or Continue With
                </span>
                <div className="h-px flex-1 bg-[#E2E8F0] dark:bg-slate-800" />
              </div>

              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-4 py-2.5 text-sm font-semibold text-[#172033] dark:text-slate-200 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <ShieldCheck className="h-4 w-4 text-[#2563EB]" />
                Sign In with Google Account
              </button>
            </>
          )}

          <div className="mt-6 border-t border-[#E2E8F0] dark:border-slate-800 pt-4 text-center text-xs text-[#64748B] dark:text-slate-400">
            New Used Car Dealer?{' '}
            <Link to="/partner/register" className="font-bold text-[#2563EB] hover:underline">
              Register for ₹{partnerRegFee} Lifetime Access
            </Link>
            <div className="mt-2">
              <Link
                to="/partner/status"
                className="font-medium text-[#142B4A] dark:text-slate-300 hover:underline"
              >
                Check Application Status
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

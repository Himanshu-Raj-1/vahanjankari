import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';
import {
  consumeAuthNextPath,
  sanitizeNextPath,
  supabase,
} from '../lib/supabase';
import { verifySessionWithServer } from '../lib/apiClient';
import { getPartnerApplication, getPartnerProfile } from '../lib/partnerFirestoreService';
import { usePortal } from '../context/PortalContext';
import { SeoHead } from '../components/SeoHead';

export function AuthCallbackPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { language, refreshProfile, openAuthModal } = usePortal();
  const isHi = language === 'hi';

  const [status, setStatus] = useState<'processing' | 'success' | 'error'>('processing');
  const [message, setMessage] = useState(
    isHi
      ? 'आपके खाते की पुष्टि की जा रही है...'
      : 'Completing secure sign-in and syncing your profile...',
  );
  const ranRef = useRef(false);

  useEffect(() => {
    if (ranRef.current) return;
    ranRef.current = true;

    async function completeCallback() {
      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const errorCode = searchParams.get('error') || hashParams.get('error');
      const errorDesc =
        searchParams.get('error_description') || hashParams.get('error_description');
      const callbackType = searchParams.get('type') || hashParams.get('type') || '';

      if (errorCode) {
        setStatus('error');
        setMessage(
          errorDesc
            ? decodeURIComponent(errorDesc.replace(/\+/g, ' '))
            : isHi
              ? 'साइन-इन रद्द या विफल हो गया। कृपया पुनः प्रयास करें।'
              : 'Sign-in was cancelled or failed. Please try again.',
        );
        return;
      }

      if (callbackType === 'recovery') {
        navigate(`/auth/reset-password${window.location.search}${window.location.hash}`, {
          replace: true,
        });
        return;
      }

      if (!supabase) {
        setStatus('error');
        setMessage(
          isHi
            ? 'Supabase ऑथेंटिकेशन कॉन्फ़िगर नहीं है।'
            : 'Supabase Authentication is not configured on this deployment.',
        );
        return;
      }

      try {
        const code = searchParams.get('code');
        let session = (await supabase.auth.getSession()).data.session;

        // With detectSessionInUrl + PKCE, Supabase may already exchange the code automatically.
        // Only exchange manually if a code is present and no active session exists yet.
        if (code && !session) {
          const { data, error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) {
            // Re-check getSession in case detectSessionInUrl won the race
            const fallback = (await supabase.auth.getSession()).data.session;
            if (!fallback) {
              throw new Error(error.message || 'OAuth callback exchange failed.');
            }
            session = fallback;
          } else {
            session = data.session;
          }
        }

        // Wait briefly for implicit hash token processing if needed
        if (!session && hashParams.get('access_token')) {
          await new Promise((r) => setTimeout(r, 350));
          session = (await supabase.auth.getSession()).data.session;
        }

        if (!session?.user) {
          setStatus('error');
          setMessage(
            isHi
              ? 'आपका लॉगिन सत्र पूरा नहीं हो सका। कृपया दोबारा साइन इन करें।'
              : 'Your sign-in session could not be verified or the link has expired. Please sign in again.',
          );
          return;
        }

        // Clean sensitive OAuth query/hash params from browser URL immediately
        window.history.replaceState({}, document.title, '/auth/callback');

        // Verify JWT on backend, auto-create Supabase PostgreSQL profile, and check server admin role
        const [verified] = await Promise.all([
          verifySessionWithServer(8000).catch(() => null),
          refreshProfile().catch(() => {}),
        ]);

        const savedNext = consumeAuthNextPath();
        const queryNext = searchParams.get('next');
        const requestedNext = savedNext || (queryNext ? sanitizeNextPath(queryNext, '') : '');

        let target = '/dashboard';
        if (requestedNext === '/partner/dashboard' || requestedNext === '/partner/login') {
          const [partnerProf, partnerApp] = await Promise.all([
            getPartnerProfile(session.user.id).catch(() => null),
            getPartnerApplication(session.user.id).catch(() => null),
          ]);
          if (partnerProf) {
            target = '/partner/dashboard';
          } else if (partnerApp) {
            target = '/partner/status';
          } else {
            target = '/partner/register';
          }
        } else if (requestedNext) {
          target = requestedNext;
        } else if (verified?.user?.isAdmin) {
          target = '/admin';
        }

        setStatus('success');
        setMessage(
          callbackType === 'signup'
            ? isHi
              ? 'ईमेल सत्यापित हो गया! आपको डैशबोर्ड पर ले जाया जा रहा है...'
              : 'Email verified! Redirecting you to your dashboard...'
            : isHi
              ? 'साइन-इन सफल! आपको डैशबोर्ड पर ले जाया जा रहा है...'
              : 'Sign-in successful! Redirecting you now...',
        );

        navigate(target, { replace: true });
      } catch (err) {
        setStatus('error');
        setMessage(
          err instanceof Error
            ? err.message
            : isHi
              ? 'ऑथेंटिकेशन प्रक्रिया विफल हुई। कृपया पुनः प्रयास करें।'
              : 'Authentication callback failed. Please try signing in again.',
        );
      }
    }

    void completeCallback();
  }, [isHi, navigate, refreshProfile, searchParams]);

  return (
    <div className="max-w-lg mx-auto px-4 py-16 text-center">
      <SeoHead pageKey="dashboard" noindex />
      <div className="surface-card rounded-2xl p-8 sm:p-10 space-y-5">
        <div className="w-12 h-12 rounded-xl bg-navy-900 dark:bg-royal-600 text-white inline-flex items-center justify-center mx-auto">
          {status === 'processing' && <Loader2 className="w-6 h-6 animate-spin" />}
          {status === 'success' && <CheckCircle2 className="w-6 h-6 text-emerald-400" />}
          {status === 'error' && <AlertCircle className="w-6 h-6 text-red-400" />}
        </div>

        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-royal-600 dark:text-blue-400">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>VahanJankari Secure Authentication</span>
          </div>
          <h1 className="text-xl font-bold text-navy-900 dark:text-white">
            {status === 'processing'
              ? isHi
                ? 'खाता सत्यापित हो रहा है'
                : 'Verifying Your Account'
              : status === 'success'
                ? isHi
                  ? 'सत्यापन सफल'
                  : 'Signed In Successfully'
                : isHi
                  ? 'साइन-इन पूरा नहीं हो सका'
                  : 'Unable to Complete Sign-In'}
          </h1>
          <p className="text-sm text-[#64748B] dark:text-slate-400 leading-relaxed">{message}</p>
        </div>

        {status === 'error' && (
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => openAuthModal()}
              className="btn-press px-5 py-2.5 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 rounded-xl shadow-xs cursor-pointer"
            >
              {isHi ? 'दोबारा साइन इन करें' : 'Try Sign In Again'}
            </button>
            <Link
              to="/"
              className="px-5 py-2.5 text-sm font-semibold text-navy-900 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-colors"
            >
              {isHi ? 'होम पेज पर जाएं' : 'Back to Home'}
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

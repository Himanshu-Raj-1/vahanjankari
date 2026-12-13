import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import {
  isValidEmail,
  sendPasswordReset,
  signOutSupabase,
  supabase,
  updateUserPassword,
  validateSignupPassword,
} from '../lib/supabase';
import { usePortal } from '../context/PortalContext';
import { SeoHead } from '../components/SeoHead';

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { language, openAuthModal } = usePortal();
  const isHi = language === 'hi';

  const [checking, setChecking] = useState(true);
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [resendEmail, setResendEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [done, setDone] = useState(false);
  const initRef = useRef(false);

  useEffect(() => {
    if (initRef.current) return;
    initRef.current = true;

    async function initRecovery() {
      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const errCode = searchParams.get('error') || hashParams.get('error');
      const errDesc = searchParams.get('error_description') || hashParams.get('error_description');

      if (errCode) {
        setError(
          errDesc
            ? decodeURIComponent(errDesc.replace(/\+/g, ' '))
            : isHi
              ? 'पासवर्ड रीसेट लिंक अमान्य या समाप्त हो गया है। कृपया नया लिंक मंगवाएं।'
              : 'This password reset link is invalid or has expired. Please request a fresh link below.',
        );
        setRecoveryReady(false);
        setChecking(false);
        return;
      }

      if (!supabase) {
        setError(
          isHi
            ? 'Supabase ऑथेंटिकेशन कॉन्फ़िगर नहीं है।'
            : 'Supabase Authentication is not configured.',
        );
        setChecking(false);
        return;
      }

      try {
        const code = searchParams.get('code');
        let session = (await supabase.auth.getSession()).data.session;

        if (code && !session) {
          const { data, error: exchangeErr } = await supabase.auth.exchangeCodeForSession(code);
          if (!exchangeErr && data.session) {
            session = data.session;
          } else {
            session = (await supabase.auth.getSession()).data.session;
          }
        }

        if (!session && hashParams.get('access_token')) {
          await new Promise((r) => setTimeout(r, 350));
          session = (await supabase.auth.getSession()).data.session;
        }

        if (session) {
          window.history.replaceState({}, document.title, '/auth/reset-password');
          setRecoveryReady(true);
        } else {
          setRecoveryReady(false);
          setError(
            isHi
              ? 'पासवर्ड रीसेट सत्र नहीं मिला या लिंक समाप्त हो गया है। नीचे नया रीसेट लिंक मंगवाएं।'
              : 'Your password reset session has expired or is missing. Request a fresh password reset email below.',
          );
        }
      } catch (err) {
        setRecoveryReady(false);
        setError(
          err instanceof Error
            ? err.message
            : isHi
              ? 'रीसेट लिंक सत्यापित नहीं हो सका।'
              : 'Unable to validate password reset link.',
        );
      } finally {
        setChecking(false);
      }
    }

    void initRecovery();
  }, [isHi, searchParams]);

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setSuccess('');

    const strength = validateSignupPassword(newPassword);
    if (!strength.valid) {
      setError(isHi ? strength.reasonHi || '' : strength.reasonEn || 'Password is too weak.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(isHi ? 'दोनों पासवर्ड मेल नहीं खाते।' : 'Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await updateUserPassword(newPassword);
      // Clear recovery session so user signs in cleanly with their newly updated password
      await signOutSupabase();
      setDone(true);
      setNewPassword('');
      setConfirmPassword('');
      setSuccess(
        isHi
          ? 'आपका पासवर्ड सफलतापूर्वक बदल दिया गया है! अब आप नए पासवर्ड से साइन इन कर सकते हैं।'
          : 'Your password has been updated successfully! You can now sign in with your new password.',
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isHi
            ? 'पासवर्ड अपडेट करने में त्रुटि हुई। कृपया नया रीसेट लिंक मंगवाएं।'
            : 'Unable to update password. Please request a fresh reset link and try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestFreshReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setSuccess('');

    if (!isValidEmail(resendEmail)) {
      setError(isHi ? 'कृपया सही ईमेल पता दर्ज करें।' : 'Please enter a valid email address.');
      return;
    }

    setSubmitting(true);
    try {
      await sendPasswordReset(resendEmail);
      setSuccess(
        isHi
          ? `${resendEmail.trim()} पर नया पासवर्ड रीसेट लिंक भेज दिया गया है।`
          : `A fresh password reset link has been sent to ${resendEmail.trim()}. Please check your inbox and spam folder.`,
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isHi
            ? 'रीसेट ईमेल भेजने में समस्या आई।'
            : 'Unable to send password reset email.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-14">
      <SeoHead pageKey="dashboard" noindex />
      <div className="surface-card rounded-2xl overflow-hidden border border-[#E2E8F0] dark:border-slate-800 shadow-lg">
        <div className="bg-navy-900 dark:bg-navy-950 px-6 py-5 text-white space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-400">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>VahanJankari Account Security</span>
          </div>
          <h1 className="text-lg font-bold text-white">
            {isHi ? 'नया पासवर्ड सेट करें' : 'Reset Your Password'}
          </h1>
          <p className="text-xs text-slate-300 leading-relaxed">
            {isHi
              ? 'अपने VahanJankari खाते के लिए एक मजबूत नया पासवर्ड चुनें।'
              : 'Choose a strong new password for your VahanJankari account.'}
          </p>
        </div>

        <div className="p-6 space-y-4">
          {checking ? (
            <div className="py-8 flex flex-col items-center justify-center gap-3 text-sm text-[#64748B] dark:text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-royal-600" />
              <span>{isHi ? 'रीसेट लिंक की जांच हो रही है...' : 'Validating password reset link...'}</span>
            </div>
          ) : (
            <>
              {error && (
                <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 flex items-start gap-2.5 text-xs text-red-800 dark:text-red-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                  <span className="leading-relaxed">{error}</span>
                </div>
              )}

              {success && (
                <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 flex items-start gap-2.5 text-xs text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="leading-relaxed">{success}</span>
                </div>
              )}

              {done ? (
                <div className="flex flex-col gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigate('/', { replace: true });
                      openAuthModal(
                        isHi
                          ? 'कृपया अपने नए पासवर्ड से साइन इन करें।'
                          : 'Sign in with your new password.',
                      );
                    }}
                    className="btn-press w-full py-2.5 px-4 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 rounded-xl shadow-xs cursor-pointer"
                  >
                    {isHi ? 'नए पासवर्ड से साइन इन करें' : 'Sign In with New Password'}
                  </button>
                  <Link
                    to="/"
                    className="w-full text-center py-2.5 px-4 text-xs font-semibold text-[#64748B] hover:text-navy-900 dark:text-slate-400 dark:hover:text-white"
                  >
                    {isHi ? 'होम पेज पर लौटें' : 'Return to Home'}
                  </Link>
                </div>
              ) : recoveryReady ? (
                <form onSubmit={handleUpdatePassword} className="space-y-4">
                  <div>
                    <label
                      htmlFor="reset-new-pw"
                      className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1.5"
                    >
                      {isHi ? 'नया पासवर्ड' : 'New Password'}
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="reset-new-pw"
                        type={showNew ? 'text' : 'password'}
                        required
                        minLength={8}
                        disabled={submitting}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder={isHi ? 'कम से कम 8 अक्षर (अक्षर + अंक)' : 'Min. 8 chars (letter + number)'}
                        className="vj-input pl-10 pr-10 py-2.5 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNew((v) => !v)}
                        aria-label={showNew ? 'Hide password' : 'Show password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#172033] dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="reset-confirm-pw"
                      className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1.5"
                    >
                      {isHi ? 'नए पासवर्ड की पुष्टि करें' : 'Confirm New Password'}
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="reset-confirm-pw"
                        type={showConfirm ? 'text' : 'password'}
                        required
                        minLength={8}
                        disabled={submitting}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder={isHi ? 'पासवर्ड दोबारा दर्ज करें' : 'Re-enter new password'}
                        className="vj-input pl-10 pr-10 py-2.5 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirm((v) => !v)}
                        aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#172033] dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="btn-press w-full flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-xl shadow-xs cursor-pointer"
                  >
                    {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>
                      {submitting
                        ? isHi
                          ? 'अपडेट हो रहा है...'
                          : 'Updating Password...'
                        : isHi
                          ? 'नया पासवर्ड सेव करें'
                          : 'Update Password'}
                    </span>
                  </button>
                </form>
              ) : (
                <form onSubmit={handleRequestFreshReset} className="space-y-4">
                  <div>
                    <label
                      htmlFor="reset-resend-email"
                      className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1.5"
                    >
                      {isHi ? 'पंजीकृत ईमेल पता' : 'Registered Email Address'}
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="reset-resend-email"
                        type="email"
                        required
                        disabled={submitting}
                        value={resendEmail}
                        onChange={(e) => setResendEmail(e.target.value)}
                        placeholder="name@example.com"
                        className="vj-input pl-10 pr-3.5 py-2.5 text-sm"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="btn-press w-full flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-xl shadow-xs cursor-pointer"
                  >
                    {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>
                      {submitting
                        ? isHi
                          ? 'भेजा जा रहा है...'
                          : 'Sending Link...'
                        : isHi
                          ? 'नया रीसेट लिंक भेजें'
                          : 'Send Fresh Reset Link'}
                    </span>
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

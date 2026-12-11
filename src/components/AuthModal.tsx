import React, { useEffect, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, CheckCircle2, Loader2, Lock, Mail, User, X } from 'lucide-react';
import { auth, cancelPendingGooglePopup, signInWithGoogleFast } from '../lib/firebase';
import { usePortal } from '../context/PortalContext';

type AuthMode = 'signin' | 'signup';

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

export function AuthModal() {
  const { user, authModal, closeAuthModal, language, t } = usePortal();

  const [mode, setMode] = useState<AuthMode>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [googleLoading, setGoogleLoading] = useState(false);
  const [emailLoading, setEmailLoading] = useState(false);
  const [slowPopupHint, setSlowPopupHint] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const successHandledRef = useRef(false);

  const loading = googleLoading || emailLoading;

  useEffect(() => {
    if (!authModal.open) {
      cancelPendingGooglePopup();
      setGoogleLoading(false);
      setEmailLoading(false);
      setSlowPopupHint(false);
      setError('');
      setInfoMsg('');
      setPassword('');
      setConfirmPassword('');
      successHandledRef.current = false;
      return;
    }
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') closeAuthModal();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [authModal.open, closeAuthModal]);

  // Immediately close modal and invoke callback the millisecond Firebase verifies the user
  useEffect(() => {
    if (!authModal.open || !user || !user.emailVerified || successHandledRef.current) {
      return;
    }
    successHandledRef.current = true;
    setGoogleLoading(false);
    setEmailLoading(false);
    setSlowPopupHint(false);
    const callback = authModal.onSuccess;
    closeAuthModal();
    if (callback) callback();
  }, [authModal.open, authModal.onSuccess, closeAuthModal, user]);

  // Show a non-blocking Cancel & Retry hint if the Google popup takes more than 5 seconds
  useEffect(() => {
    if (!googleLoading) {
      setSlowPopupHint(false);
      return;
    }
    const tmr = setTimeout(() => setSlowPopupHint(true), 5000);
    return () => clearTimeout(tmr);
  }, [googleLoading]);

  const isHi = language === 'hi';

  const handleCancelGoogle = () => {
    cancelPendingGooglePopup();
    setGoogleLoading(false);
    setSlowPopupHint(false);
    setError('');
  };

  const handleGoogleAuth = async () => {
    if (googleLoading) return;
    setError('');
    setInfoMsg('');
    setSlowPopupHint(false);
    setGoogleLoading(true);
    try {
      await signInWithGoogleFast(25000);
      if (!successHandledRef.current) {
        successHandledRef.current = true;
        const callback = authModal.onSuccess;
        closeAuthModal();
        if (callback) callback();
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/popup-cancelled-by-app' ||
        code === 'auth/cancelled-popup-request'
      ) {
        // User dismissed or retried — reset silently without alarming error
      } else if (code === 'auth/popup-blocked') {
        setError(
          isHi
            ? 'आपके ब्राउज़र ने Google पॉपअप ब्लॉक कर दिया है। पॉपअप अनुमति दें और फिर से प्रयास करें, या नीचे ईमेल से साइन इन करें।'
            : 'Your browser blocked the Google sign-in popup. Please allow popups for this site and click again, or use Email Sign In below.',
        );
      } else if (code === 'auth/popup-timeout') {
        setError(
          isHi
            ? 'Google साइन इन में ज्यादा समय लग रहा है। जांचें कि Google विंडो पीछे खुली तो नहीं है, फिर से प्रयास करें।'
            : 'Google sign-in timed out. Check if a Google popup window is open behind this tab, or click Continue with Google to retry.',
        );
      } else if (code === 'auth/network-request-failed') {
        setError(
          isHi
            ? 'नेटवर्क धीमा या बाधित है। कृपया इंटरनेट जांचें और फिर से प्रयास करें।'
            : 'Network connection interrupted during sign-in. Please check your internet and try again.',
        );
      } else {
        setError(err instanceof Error ? err.message : 'Google sign-in failed. Please try again.');
      }
    } finally {
      setGoogleLoading(false);
      setSlowPopupHint(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');

    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError(isHi ? 'कृपया सही ईमेल पता दर्ज करें।' : 'Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError(
        isHi
          ? 'पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।'
          : 'Password must be at least 6 characters long.',
      );
      return;
    }

    if (mode === 'signup') {
      if (fullName.trim().length < 2) {
        setError(isHi ? 'कृपया अपना पूरा नाम दर्ज करें।' : 'Please enter your full name.');
        return;
      }
      if (password !== confirmPassword) {
        setError(isHi ? 'दोनों पासवर्ड मेल नहीं खाते।' : 'Passwords do not match.');
        return;
      }
    }

    setEmailLoading(true);
    try {
      if (mode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        await updateProfile(cred.user, { displayName: fullName.trim() });
        await sendEmailVerification(cred.user);
        setInfoMsg(
          isHi
            ? `खाता बन गया! ${cleanEmail} पर सत्यापन लिंक भेजा गया है। कृपया अपना ईमेल सत्यापित करें और फिर साइन इन करें।`
            : `Account created! A verification link has been sent to ${cleanEmail}. Please verify your inbox, then sign in to place orders.`,
        );
        setMode('signin');
        setPassword('');
        setConfirmPassword('');
      } else {
        const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
        if (!cred.user.emailVerified) {
          await sendEmailVerification(cred.user).catch(() => {});
          setInfoMsg(
            isHi
              ? 'आपका ईमेल अभी सत्यापित नहीं है। हमने एक नया सत्यापन लिंक भेजा है—लिंक पर क्लिक करें और फिर साइन इन करें।'
              : 'Your email is not verified yet. We sent a fresh verification link to your inbox—please click it and sign in again.',
          );
          return;
        }
        if (!successHandledRef.current) {
          successHandledRef.current = true;
          const callback = authModal.onSuccess;
          closeAuthModal();
          if (callback) callback();
        }
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/email-already-in-use') {
        setError(
          isHi
            ? 'इस ईमेल से पहले से खाता मौजूद है। कृपया Sign In का उपयोग करें।'
            : 'An account with this email already exists. Switch to Sign In instead.',
        );
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setError(
          isHi
            ? 'ईमेल या पासवर्ड गलत है। कृपया दोबारा जांचें।'
            : 'Incorrect email or password. Please check your credentials or sign up.',
        );
      } else if (code === 'auth/operation-not-allowed') {
        setError(
          isHi
            ? 'Firebase प्रोजेक्ट "sapient-marker-78gvj" में Email/Password लॉगिन चालू नहीं है। Firebase Console में इस प्रोजेक्ट के लिए Email/Password चालू करें या ऊपर Google से जारी रखें।'
            : 'Email/Password sign-in is disabled on Firebase project "sapient-marker-78gvj". Enable Email/Password for this project in Firebase Console, or continue with Google above.',
        );
      } else {
        setError(err instanceof Error ? err.message : 'Authentication failed. Please try again.');
      }
    } finally {
      setEmailLoading(false);
    }
  };

  const handlePasswordReset = async () => {
    setError('');
    setInfoMsg('');
    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Enter your email address first, then click Forgot Password.');
      return;
    }
    setEmailLoading(true);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setInfoMsg(`Password reset link sent to ${cleanEmail}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send password reset email.');
    } finally {
      setEmailLoading(false);
    }
  };

  return (
    <AnimatePresence>
      {authModal.open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeAuthModal();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/70 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-modal-title"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] overflow-y-auto"
          >
            {/* Header */}
            <div className="bg-navy-900 dark:bg-navy-950 px-6 py-5 text-white flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-accent-400">
                  <span>VahanJankari Account</span>
                </div>
                <h2 id="auth-modal-title" className="text-lg font-bold text-white leading-snug">
                  {mode === 'signin'
                    ? isHi
                      ? 'VahanJankari में साइन इन करें'
                      : 'Sign in to your account'
                    : isHi
                      ? 'नया VahanJankari खाता बनाएं'
                      : 'Create your VahanJankari account'}
                </h2>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {authModal.reason || t.auth.subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={closeAuthModal}
                aria-label="Close sign in dialog"
                className="p-2 text-slate-300 hover:text-white rounded-lg hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {/* Sign In / Sign Up Mode Switcher */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setError('');
                    setInfoMsg('');
                  }}
                  className={`py-2 px-3 text-xs font-semibold rounded-lg transition-all whitespace-nowrap cursor-pointer ${
                    mode === 'signin'
                      ? 'bg-white dark:bg-slate-900 text-navy-900 dark:text-white shadow-xs'
                      : 'text-[#64748B] dark:text-slate-400 hover:text-navy-900 dark:hover:text-white'
                  }`}
                >
                  {isHi ? 'साइन इन (Sign In)' : 'Sign In'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setError('');
                    setInfoMsg('');
                  }}
                  className={`py-2 px-3 text-xs font-semibold rounded-lg transition-all whitespace-nowrap cursor-pointer ${
                    mode === 'signup'
                      ? 'bg-white dark:bg-slate-900 text-navy-900 dark:text-white shadow-xs'
                      : 'text-[#64748B] dark:text-slate-400 hover:text-navy-900 dark:hover:text-white'
                  }`}
                >
                  {isHi ? 'नया खाता (Sign Up)' : 'Create Account'}
                </button>
              </div>

              {error && (
                <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 flex items-start gap-2.5 text-xs text-red-800 dark:text-red-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                  <span className="leading-relaxed">{error}</span>
                </div>
              )}

              {infoMsg && (
                <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 flex items-start gap-2.5 text-xs text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="leading-relaxed">{infoMsg}</span>
                </div>
              )}

              {/* Google Sign In / Sign Up First for Fast Access */}
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={googleLoading || emailLoading}
                  onClick={() => void handleGoogleAuth()}
                  className="btn-press w-full flex items-center justify-center gap-2.5 py-2.5 px-4 text-sm font-semibold text-[#172033] dark:text-slate-100 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-[#CBD5E1] dark:border-slate-700 disabled:opacity-60 rounded-xl shadow-xs cursor-pointer"
                >
                  {googleLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin text-royal-600 dark:text-blue-400 shrink-0" />
                  ) : (
                    <GoogleMark />
                  )}
                  <span>
                    {googleLoading
                      ? isHi
                        ? 'Google से जुड़ रहा है...'
                        : 'Opening Google Sign-In...'
                      : mode === 'signup'
                        ? isHi
                          ? 'Google से साइन अप करें'
                          : 'Continue with Google'
                        : t.auth.googleBtn}
                  </span>
                </button>

                {googleLoading && slowPopupHint && (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-[11px] text-amber-900 dark:text-amber-200">
                    <span>
                      {isHi
                        ? 'Google पॉपअप विंडो में साइन इन पूरा करें, या रीसेट करें।'
                        : 'Complete sign-in in the Google popup window, or cancel to retry.'}
                    </span>
                    <button
                      type="button"
                      onClick={handleCancelGoogle}
                      className="font-bold underline shrink-0 cursor-pointer hover:text-amber-700 dark:hover:text-amber-100"
                    >
                      {isHi ? 'रद्द करें' : 'Cancel'}
                    </button>
                  </div>
                )}
              </div>

              <div className="relative flex items-center">
                <div className="flex-grow border-t border-[#E2E8F0] dark:border-slate-800" />
                <span className="mx-3 text-xs font-medium text-[#64748B] dark:text-slate-500">
                  {isHi ? 'या ईमेल से जारी रखें' : 'or continue with email'}
                </span>
                <div className="flex-grow border-t border-[#E2E8F0] dark:border-slate-800" />
              </div>

              {/* Email & Password Form */}
              <form onSubmit={handleEmailSubmit} className="space-y-3.5">
                {mode === 'signup' && (
                  <div>
                    <label
                      htmlFor="auth-fullname"
                      className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1.5"
                    >
                      {isHi ? 'पूरा नाम' : 'Full Name'}
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-fullname"
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Rajesh Sharma"
                        className="vj-input pl-10 pr-3.5 py-2.5 text-sm"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1.5"
                  >
                    {isHi ? 'ईमेल पता' : 'Email Address'}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="vj-input pl-10 pr-3.5 py-2.5 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="auth-password"
                      className="block text-xs font-semibold text-[#172033] dark:text-slate-300"
                    >
                      {isHi ? 'पासवर्ड' : 'Password'}
                    </label>
                    {mode === 'signin' && (
                      <button
                        type="button"
                        onClick={() => void handlePasswordReset()}
                        className="text-xs font-semibold text-royal-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        {isHi ? 'पासवर्ड भूल गए?' : 'Forgot password?'}
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-password"
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min. 6 characters"
                      className="vj-input pl-10 pr-3.5 py-2.5 text-sm"
                    />
                  </div>
                </div>

                {mode === 'signup' && (
                  <div>
                    <label
                      htmlFor="auth-confirm"
                      className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1.5"
                    >
                      {isHi ? 'पासवर्ड की पुष्टि करें' : 'Confirm Password'}
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-confirm"
                        type="password"
                        required
                        minLength={6}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="vj-input pl-10 pr-3.5 py-2.5 text-sm"
                      />
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="btn-press w-full flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-xl shadow-xs mt-2 cursor-pointer"
                >
                  {emailLoading
                    ? 'Please wait...'
                    : mode === 'signup'
                      ? isHi
                        ? 'ईमेल से नया खाता बनाएं'
                        : 'Create Account'
                      : isHi
                        ? 'ईमेल से साइन इन करें'
                        : 'Sign In'}
                </button>
              </form>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

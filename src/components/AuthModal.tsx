import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  User,
  X,
} from 'lucide-react';
import {
  AuthFlowError,
  isValidEmail,
  resendVerificationEmail,
  sendPasswordReset,
  signInWithEmailPassword,
  signInWithGoogleOAuth,
  signUpWithEmailPassword,
  validateSignupPassword,
} from '../lib/supabase';
import { usePortal } from '../context/PortalContext';

type AuthMode = 'signin' | 'signup' | 'forgot';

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
  const { user, authModal, closeAuthModal, refreshProfile, language, t } = usePortal();
  const location = useLocation();
  const navigate = useNavigate();

  const [mode, setMode] = useState<AuthMode>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [emailLoading, setEmailLoading] = useState(false);
  const [resendingEmail, setResendingEmail] = useState(false);
  const [unverifiedEmail, setUnverifiedEmail] = useState('');
  const [slowRedirectHint, setSlowRedirectHint] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const successHandledRef = useRef(false);
  const submittingRef = useRef(false);

  const loading = googleLoading || emailLoading || resendingEmail;
  const isHi = language === 'hi';

  useEffect(() => {
    if (!authModal.open) {
      setMode('signin');
      setGoogleLoading(false);
      setEmailLoading(false);
      setResendingEmail(false);
      setUnverifiedEmail('');
      setSlowRedirectHint(false);
      setError('');
      setInfoMsg('');
      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setShowConfirmPassword(false);
      successHandledRef.current = false;
      submittingRef.current = false;
      return;
    }
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !submittingRef.current) closeAuthModal();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [authModal.open, closeAuthModal]);

  // Immediately close modal and invoke callback once Supabase verifies the authenticated user
  useEffect(() => {
    if (!authModal.open || !user || !user.emailVerified || successHandledRef.current) {
      return;
    }
    successHandledRef.current = true;
    submittingRef.current = false;
    setGoogleLoading(false);
    setEmailLoading(false);
    setSlowRedirectHint(false);
    const callback = authModal.onSuccess;
    closeAuthModal();
    if (callback) callback();
  }, [authModal.open, authModal.onSuccess, closeAuthModal, user]);

  // Show a non-blocking cancel hint if Google OAuth redirect takes longer than 6 seconds
  useEffect(() => {
    if (!googleLoading) {
      setSlowRedirectHint(false);
      return;
    }
    const tmr = setTimeout(() => setSlowRedirectHint(true), 6000);
    return () => clearTimeout(tmr);
  }, [googleLoading]);

  const localizeAuthError = (err: unknown): string => {
    if (err instanceof AuthFlowError) {
      switch (err.code) {
        case 'INVALID_CREDENTIALS':
          return isHi
            ? 'ईमेल या पासवर्ड गलत है। कृपया दोबारा जांचें या नया खाता बनाएं।'
            : 'Incorrect email or password. Please check your credentials and try again.';
        case 'EMAIL_ALREADY_EXISTS':
          return isHi
            ? 'इस ईमेल से पहले से खाता मौजूद है। कृपया Sign In या Forgot Password का उपयोग करें।'
            : 'An account with this email already exists. Please sign in or reset your password.';
        case 'EMAIL_NOT_CONFIRMED':
          return isHi
            ? 'आपका ईमेल अभी सत्यापित नहीं है। कृपया अपने इनबॉक्स में भेजे गए सत्यापन लिंक पर क्लिक करें।'
            : 'Your email address is not verified yet. Please check your inbox and verify your account before signing in.';
        case 'RATE_LIMITED':
          return isHi
            ? 'बहुत अधिक प्रयास किए गए हैं। कृपया एक मिनट प्रतीक्षा करें और पुनः प्रयास करें।'
            : 'Too many attempts. Please wait a minute and try again.';
        case 'WEAK_PASSWORD':
          return isHi
            ? 'कृपया अधिक मजबूत पासवर्ड चुनें (कम से कम 8 अक्षर, एक अक्षर और एक अंक)।'
            : 'Please choose a stronger password (at least 8 characters with a letter and a number).';
        case 'SUPABASE_NOT_CONFIGURED':
          return isHi
            ? 'ऑथेंटिकेशन सेवा अभी कॉन्फ़िगर नहीं है। कृपया थोड़ी देर बाद प्रयास करें।'
            : 'Authentication service is not configured on this deployment yet.';
        default:
          return err.message;
      }
    }
    return err instanceof Error
      ? err.message
      : isHi
        ? 'प्रमाणीकरण विफल रहा। कृपया पुनः प्रयास करें।'
        : 'Authentication failed. Please try again.';
  };

  const handleCancelGoogle = () => {
    submittingRef.current = false;
    setGoogleLoading(false);
    setSlowRedirectHint(false);
    setError('');
  };

  const handleGoogleAuth = async () => {
    if (submittingRef.current || loading) return;
    submittingRef.current = true;
    setError('');
    setInfoMsg('');
    setUnverifiedEmail('');
    setSlowRedirectHint(false);
    setGoogleLoading(true);
    try {
      const currentPath = `${location.pathname}${location.search}`;
      const nextPath =
        location.pathname === '/' || location.pathname.startsWith('/auth/')
          ? '/dashboard'
          : currentPath;
      await signInWithGoogleOAuth(nextPath);
    } catch (err) {
      setError(localizeAuthError(err));
      setGoogleLoading(false);
      setSlowRedirectHint(false);
      submittingRef.current = false;
    }
  };

  const handleResendVerification = async () => {
    const targetEmail = (unverifiedEmail || email).trim().toLowerCase();
    if (!isValidEmail(targetEmail) || resendingEmail) return;
    setResendingEmail(true);
    setError('');
    try {
      await resendVerificationEmail(targetEmail);
      setInfoMsg(
        isHi
          ? `${targetEmail} पर नया सत्यापन ईमेल भेज दिया गया है। कृपया अपना इनबॉक्स और स्पैम फ़ोल्डर जांचें।`
          : `A new verification email has been sent to ${targetEmail}. Please check your inbox and spam folder.`,
      );
    } catch (err) {
      setError(localizeAuthError(err));
    } finally {
      setResendingEmail(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || loading) return;

    setError('');
    setInfoMsg('');
    setUnverifiedEmail('');

    const cleanEmail = email.trim().toLowerCase();
    if (!isValidEmail(cleanEmail)) {
      setError(isHi ? 'कृपया सही ईमेल पता दर्ज करें।' : 'Please enter a valid email address.');
      return;
    }

    if (mode === 'forgot') {
      submittingRef.current = true;
      setEmailLoading(true);
      try {
        await sendPasswordReset(cleanEmail);
        setInfoMsg(
          isHi
            ? `${cleanEmail} पर पासवर्ड रीसेट लिंक भेजा गया है। कृपया अपना इनबॉक्स और स्पैम फ़ोल्डर जांचें।`
            : `Password reset link sent to ${cleanEmail}. Check your inbox and spam folder to set a new password.`,
        );
      } catch (err) {
        setError(localizeAuthError(err));
      } finally {
        setEmailLoading(false);
        submittingRef.current = false;
      }
      return;
    }

    if (mode === 'signup') {
      if (fullName.trim().length < 2) {
        setError(
          isHi ? 'कृपया अपना पूरा नाम दर्ज करें (कम से कम 2 अक्षर)।' : 'Please enter your full name.',
        );
        return;
      }
      const pwCheck = validateSignupPassword(password);
      if (!pwCheck.valid) {
        setError(isHi ? pwCheck.reasonHi || pwCheck.reasonEn || '' : pwCheck.reasonEn || '');
        return;
      }
      if (password !== confirmPassword) {
        setError(isHi ? 'दोनों पासवर्ड मेल नहीं खाते।' : 'Passwords do not match.');
        return;
      }
    } else if (password.length < 6) {
      setError(
        isHi
          ? 'कृपया अपना पासवर्ड दर्ज करें (कम से कम 6 अक्षर)।'
          : 'Please enter your password (at least 6 characters).',
      );
      return;
    }

    submittingRef.current = true;
    setEmailLoading(true);
    try {
      if (mode === 'signup') {
        const result = await signUpWithEmailPassword(cleanEmail, password, fullName.trim());
        if (result.needsEmailConfirmation) {
          setUnverifiedEmail(cleanEmail);
          setInfoMsg(
            isHi
              ? `खाता बन गया! ${cleanEmail} पर सत्यापन लिंक भेजा गया है। कृपया अपना ईमेल सत्यापित करें और फिर साइन इन करें।`
              : `Account created! A verification link has been sent to ${cleanEmail}. Please verify your email, then sign in.`,
          );
          setMode('signin');
          setPassword('');
          setConfirmPassword('');
        } else {
          const synced = await refreshProfile();
          if (!successHandledRef.current) {
            successHandledRef.current = true;
            const callback = authModal.onSuccess;
            closeAuthModal();
            if (callback) {
              callback();
            } else if (location.pathname === '/') {
              navigate(synced.isAdmin ? '/admin' : '/dashboard');
            }
          }
        }
      } else {
        await signInWithEmailPassword(cleanEmail, password);
        const synced = await refreshProfile();
        if (!successHandledRef.current) {
          successHandledRef.current = true;
          const callback = authModal.onSuccess;
          closeAuthModal();
          if (callback) {
            callback();
          } else if (location.pathname === '/') {
            navigate(synced.isAdmin ? '/admin' : '/dashboard');
          }
        }
      }
    } catch (err) {
      if (err instanceof AuthFlowError && err.code === 'EMAIL_NOT_CONFIRMED') {
        setUnverifiedEmail(cleanEmail);
      }
      setError(localizeAuthError(err));
    } finally {
      setEmailLoading(false);
      submittingRef.current = false;
    }
  };

  const switchMode = (nextMode: AuthMode) => {
    if (loading) return;
    setMode(nextMode);
    setError('');
    setInfoMsg('');
    setUnverifiedEmail('');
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
            if (e.target === e.currentTarget && !loading) closeAuthModal();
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
                  {mode === 'forgot'
                    ? isHi
                      ? 'अपना पासवर्ड रीसेट करें'
                      : 'Reset your password'
                    : mode === 'signin'
                      ? isHi
                        ? 'VahanJankari में साइन इन करें'
                        : 'Sign in to your account'
                      : isHi
                        ? 'नया VahanJankari खाता बनाएं'
                        : 'Create your VahanJankari account'}
                </h2>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {mode === 'forgot'
                    ? isHi
                      ? 'अपना पंजीकृत ईमेल दर्ज करें और हम आपको नया पासवर्ड सेट करने के लिए एक सुरक्षित लिंक भेजेंगे।'
                      : 'Enter your registered email and we will send you a secure link to set a new password.'
                    : authModal.reason || t.auth.subtitle}
                </p>
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={closeAuthModal}
                aria-label="Close sign in dialog"
                className="p-2 text-slate-300 hover:text-white rounded-lg hover:bg-white/10 disabled:opacity-50 transition-colors shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {/* Sign In / Sign Up Mode Switcher */}
              {mode !== 'forgot' && (
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => switchMode('signin')}
                    className={`py-2 px-3 text-xs font-semibold rounded-lg transition-all whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                      mode === 'signin'
                        ? 'bg-white dark:bg-slate-900 text-navy-900 dark:text-white shadow-xs'
                        : 'text-[#64748B] dark:text-slate-400 hover:text-navy-900 dark:hover:text-white'
                    }`}
                  >
                    {isHi ? 'साइन इन (Sign In)' : 'Sign In'}
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => switchMode('signup')}
                    className={`py-2 px-3 text-xs font-semibold rounded-lg transition-all whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                      mode === 'signup'
                        ? 'bg-white dark:bg-slate-900 text-navy-900 dark:text-white shadow-xs'
                        : 'text-[#64748B] dark:text-slate-400 hover:text-navy-900 dark:hover:text-white'
                    }`}
                  >
                    {isHi ? 'नया खाता (Sign Up)' : 'Create Account'}
                  </button>
                </div>
              )}

              {error && (
                <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 space-y-2 text-xs text-red-800 dark:text-red-300">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                    <span className="leading-relaxed">{error}</span>
                  </div>
                  {unverifiedEmail && (
                    <button
                      type="button"
                      disabled={resendingEmail}
                      onClick={() => void handleResendVerification()}
                      className="inline-flex items-center gap-1.5 ml-6 font-semibold text-red-900 dark:text-red-200 underline hover:opacity-80 disabled:opacity-60 cursor-pointer"
                    >
                      {resendingEmail ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isHi ? 'सत्यापन ईमेल फिर से भेजें' : 'Resend Verification Email'}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {infoMsg && (
                <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 space-y-2 text-xs text-emerald-800 dark:text-emerald-300">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                    <span className="leading-relaxed">{infoMsg}</span>
                  </div>
                  {unverifiedEmail && (
                    <button
                      type="button"
                      disabled={resendingEmail}
                      onClick={() => void handleResendVerification()}
                      className="inline-flex items-center gap-1.5 ml-6 font-semibold text-emerald-900 dark:text-emerald-200 underline hover:opacity-80 disabled:opacity-60 cursor-pointer"
                    >
                      {resendingEmail ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isHi ? 'ईमेल नहीं मिला? फिर से भेजें' : "Didn't receive email? Resend"}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {/* Google Sign In / Sign Up First for Fast Access */}
              {mode !== 'forgot' && (
                <>
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={loading}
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
                            ? 'Google खाता चयनकर्ता खुल रहा है...'
                            : 'Opening Google Account Chooser...'
                          : mode === 'signup'
                            ? isHi
                              ? 'Google से साइन अप करें'
                              : 'Continue with Google'
                            : t.auth.googleBtn}
                      </span>
                    </button>

                    {googleLoading && slowRedirectHint && (
                      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-[11px] text-amber-900 dark:text-amber-200">
                        <span>
                          {isHi
                            ? 'Google साइन-इन पेज लोड हो रहा है, या पुनः प्रयास के लिए रद्द करें।'
                            : 'Redirecting to Google Sign-In, or cancel to retry.'}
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
                </>
              )}

              {/* Email / Password / Forgot Form */}
              <form onSubmit={handleEmailSubmit} className="space-y-3.5" noValidate>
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
                        autoComplete="name"
                        required
                        disabled={loading}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Rajesh Sharma"
                        className="vj-input pl-10 pr-3.5 py-2.5 text-sm disabled:opacity-60"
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
                      autoComplete="email"
                      required
                      disabled={loading}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="vj-input pl-10 pr-3.5 py-2.5 text-sm disabled:opacity-60"
                    />
                  </div>
                </div>

                {mode !== 'forgot' && (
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
                          disabled={loading}
                          onClick={() => switchMode('forgot')}
                          className="text-xs font-semibold text-royal-600 dark:text-blue-400 hover:underline cursor-pointer disabled:opacity-60"
                        >
                          {isHi ? 'पासवर्ड भूल गए?' : 'Forgot password?'}
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                        required
                        minLength={mode === 'signup' ? 8 : 6}
                        disabled={loading}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={
                          mode === 'signup'
                            ? isHi
                              ? 'कम से कम 8 अक्षर (अक्षर + अंक)'
                              : 'Min. 8 chars (letters & numbers)'
                            : isHi
                              ? 'अपना पासवर्ड दर्ज करें'
                              : 'Enter your password'
                        }
                        className="vj-input pl-10 pr-10 py-2.5 text-sm disabled:opacity-60"
                      />
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#172033] dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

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
                        type={showConfirmPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        minLength={8}
                        disabled={loading}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder={isHi ? 'पासवर्ड दोबारा दर्ज करें' : 'Re-enter password'}
                        className="vj-input pl-10 pr-10 py-2.5 text-sm disabled:opacity-60"
                      />
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => setShowConfirmPassword((v) => !v)}
                        aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#172033] dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="btn-press w-full flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-xl shadow-xs mt-2 cursor-pointer"
                >
                  {emailLoading && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
                  <span>
                    {emailLoading
                      ? isHi
                        ? 'कृपया प्रतीक्षा करें...'
                        : 'Please wait...'
                      : mode === 'forgot'
                        ? isHi
                          ? 'पासवर्ड रीसेट लिंक भेजें'
                          : 'Send Password Reset Link'
                        : mode === 'signup'
                          ? isHi
                            ? 'ईमेल से नया खाता बनाएं'
                            : 'Create Account'
                          : isHi
                            ? 'ईमेल से साइन इन करें'
                            : 'Sign In'}
                  </span>
                </button>

                {mode === 'forgot' && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => switchMode('signin')}
                    className="w-full flex items-center justify-center gap-1.5 py-2 text-xs font-semibold text-[#64748B] hover:text-navy-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>{isHi ? 'साइन इन पर वापस जाएं' : 'Back to Sign In'}</span>
                  </button>
                )}
              </form>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

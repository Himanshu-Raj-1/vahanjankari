import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  updateProfile,
} from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Loader2,
  Lock,
  MailCheck,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { auth, signInWithGoogleFast } from '../lib/firebase';
import { usePortal } from '../context/PortalContext';
import {
  createPartnerApplication,
  submitPartnerRegistrationPayment,
  type PartnerApplicationDoc,
  type PartnerBusinessType,
  type PartnerPaymentDoc,
  type PartnerProofType,
} from '../lib/partnerFirestoreService';
import {
  buildFirestoreRefFromCashfree,
  markCashfreeFirestoreSynced,
  syncPartnerRegistrationToServer,
  uploadPartnerDocumentToServer,
  type CashfreeOrderDto,
  type CashfreeTransactionDto,
} from '../lib/apiClient';
import { CashfreeCheckoutCard } from '../components/CashfreeCheckoutCard';

const INDIAN_STATES = [
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
  'Andaman and Nicobar Islands',
  'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi',
  'Jammu and Kashmir',
  'Ladakh',
  'Lakshadweep',
  'Puducherry',
];

const BUSINESS_TYPES: PartnerBusinessType[] = [
  'Used Car Dealer',
  'Multi-brand Used Car Showroom',
  'Individual Car Dealer',
  'Other',
];

const PROOF_TYPES: PartnerProofType[] = [
  'Shop / Trade Licence',
  'GST Certificate',
  'Udyam Registration',
  'Other Business Proof',
];

function evaluatePasswordStrength(pw: string): { score: number; label: string; color: string } {
  if (!pw) return { score: 0, label: '', color: 'bg-slate-200' };
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw)) score += 1;
  if (score <= 1) return { score: 1, label: 'Weak', color: 'bg-red-500' };
  if (score === 2) return { score: 2, label: 'Fair', color: 'bg-amber-500' };
  if (score === 3) return { score: 3, label: 'Good', color: 'bg-blue-500' };
  return { score: 4, label: 'Strong', color: 'bg-emerald-500' };
}

function validateFileChoice(file: File): string | null {
  const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'application/pdf'];
  if (!allowed.includes(file.type)) {
    return 'Only JPG, JPEG, PNG, or PDF files are accepted.';
  }
  if (file.size > 5 * 1024 * 1024) {
    return 'File size must not exceed 5 MB.';
  }
  return null;
}

export function PartnerRegisterPage() {
  const {
    user,
    profile,
    partnerApplication,
    partnerProfile,
    isApprovedPartner,
    portalSettings,
    refreshProfile,
    refreshPartnerState,
  } = usePortal();

  const regFee = portalSettings.partnerRegistrationFee ?? 255;
  const partnerPrice = portalSettings.partnerReportPrice ?? 20;

  // Step: 1=Owner, 2=Business, 3=Docs, 4=Account/Review, 5=Payment Checkout, 6=Confirmation
  const [step, setStep] = useState<number>(1);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Step 1: Owner
  const [fullName, setFullName] = useState(profile?.displayName || user?.displayName || '');
  const [mobile, setMobile] = useState(profile?.phoneNumber?.replace(/\D/g, '').slice(-10) || '');
  const [sameAsMobile, setSameAsMobile] = useState(true);
  const [whatsapp, setWhatsapp] = useState('');
  const [email, setEmail] = useState(user?.email || '');

  // Step 2: Business
  const [shopName, setShopName] = useState('');
  const [businessType, setBusinessType] = useState<PartnerBusinessType>('Used Car Dealer');
  const [businessAddress, setBusinessAddress] = useState('');
  const [areaLocality, setAreaLocality] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('Maharashtra');
  const [pinCode, setPinCode] = useState('');

  // Step 3: Documents
  const [shopPhotoFile, setShopPhotoFile] = useState<File | null>(null);
  const [shopPhotoPreview, setShopPhotoPreview] = useState<string>('');
  const [shopUploadPct, setShopUploadPct] = useState(0);
  const [businessProofType, setBusinessProofType] = useState<PartnerProofType>('Shop / Trade Licence');
  const [businessProofFile, setBusinessProofFile] = useState<File | null>(null);
  const [businessProofPreview, setBusinessProofPreview] = useState<string>('');
  const [proofUploadPct, setProofUploadPct] = useState(0);

  // Step 4: Account Details (defaults to Google instant-verify since Google Auth is enabled by default)
  const [authMethod, setAuthMethod] = useState<'google' | 'email'>('google');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [awaitingEmailVerify, setAwaitingEmailVerify] = useState(false);
  const [emailAuthDisabledHint, setEmailAuthDisabledHint] = useState(false);

  // Step 5: Partner Registration Cashfree Payment
  const [activeApp, setActiveApp] = useState<PartnerApplicationDoc | null>(null);
  const [syncingPartnerPayment, setSyncingPartnerPayment] = useState(false);
  const [submittedPayment, setSubmittedPayment] = useState<PartnerPaymentDoc | null>(null);

  useEffect(() => {
    if (user?.email && !email) setEmail(user.email);
    if ((profile?.displayName || user?.displayName) && !fullName) {
      setFullName(profile?.displayName || user?.displayName || '');
    }
  }, [user, profile, email, fullName]);

  useEffect(() => {
    if (sameAsMobile) setWhatsapp(mobile);
  }, [sameAsMobile, mobile]);

  useEffect(() => {
    if (partnerApplication && !activeApp) {
      setActiveApp(partnerApplication);
      if (
        partnerApplication.applicationStatus === 'payment_pending' ||
        partnerApplication.applicationStatus === 'payment_failed'
      ) {
        setStep(5);
      }
    }
  }, [partnerApplication, activeApp]);

  useEffect(() => {
    return () => {
      if (shopPhotoPreview) URL.revokeObjectURL(shopPhotoPreview);
      if (businessProofPreview) URL.revokeObjectURL(businessProofPreview);
    };
  }, [shopPhotoPreview, businessProofPreview]);

  const passwordStrength = useMemo(() => evaluatePasswordStrength(password), [password]);
  const isAlreadySignedInVerified = Boolean(user && user.emailVerified);

  function handleSelectDoc(kind: 'shop' | 'proof', file: File | undefined) {
    setError('');
    if (!file) return;
    const err = validateFileChoice(file);
    if (err) {
      setError(err);
      return;
    }
    const isImage = file.type.startsWith('image/');
    if (kind === 'shop') {
      if (shopPhotoPreview) URL.revokeObjectURL(shopPhotoPreview);
      setShopPhotoFile(file);
      setShopPhotoPreview(isImage ? URL.createObjectURL(file) : '');
    } else {
      if (businessProofPreview) URL.revokeObjectURL(businessProofPreview);
      setBusinessProofFile(file);
      setBusinessProofPreview(isImage ? URL.createObjectURL(file) : '');
    }
  }

  function validateStep(targetStep: number): string | null {
    if (targetStep === 1) {
      if (fullName.trim().length < 2) return 'Full Name is required (minimum 2 characters).';
      if (!/^[6-9]\d{9}$/.test(mobile.replace(/\D/g, ''))) {
        return 'Enter a valid 10-digit Indian mobile number.';
      }
      const wa = (sameAsMobile ? mobile : whatsapp).replace(/\D/g, '');
      if (!/^[6-9]\d{9}$/.test(wa)) {
        return 'Enter a valid 10-digit WhatsApp number.';
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        return 'Enter a valid email address.';
      }
    }
    if (targetStep === 2) {
      if (shopName.trim().length < 2) return 'Shop / Showroom Name is required.';
      if (businessAddress.trim().length < 5) return 'Complete Business Address is required.';
      if (areaLocality.trim().length < 2) return 'Area / Locality is required.';
      if (city.trim().length < 2) return 'City is required.';
      if (!stateName) return 'State is required.';
      if (!/^\d{6}$/.test(pinCode.trim())) return 'PIN Code must be exactly 6 digits.';
    }
    if (targetStep === 3) {
      if (!shopPhotoFile) return 'Please upload your Shop Front Photo (JPG, PNG, or PDF, max 5 MB).';
      if (!businessProofFile) return 'Please upload your Business Proof document (JPG, PNG, or PDF, max 5 MB).';
    }
    if (targetStep === 4) {
      if (!isAlreadySignedInVerified && authMethod === 'email') {
        if (password.length < 8) return 'Password must be at least 8 characters long.';
        if (password !== confirmPassword) return 'Password and Confirm Password do not match.';
      }
      if (!termsAccepted) return 'You must accept the Partner Terms & Conditions to continue.';
      if (!privacyAccepted) return 'You must accept the Partner Privacy Policy to continue.';
    }
    return null;
  }

  function goNextStep() {
    setError('');
    const err = validateStep(step);
    if (err) {
      setError(err);
      return;
    }
    setStep((s) => Math.min(4, s + 1));
  }

  async function finalizeApplicationCreation(uid: string, accountEmail: string) {
    if (!shopPhotoFile || !businessProofFile) {
      throw new Error('Verification documents are required.');
    }

    setShopUploadPct(10);
    const uploadedShop = await uploadPartnerDocumentToServer(
      shopPhotoFile,
      'shop_photo',
      (pct) => setShopUploadPct(pct),
    );

    setProofUploadPct(10);
    const uploadedProof = await uploadPartnerDocumentToServer(
      businessProofFile,
      'business_proof',
      (pct) => setProofUploadPct(pct),
    );

    const cleanMobile = mobile.replace(/\D/g, '').slice(-10);
    const cleanWhatsapp = (sameAsMobile ? cleanMobile : whatsapp.replace(/\D/g, '').slice(-10));

    const created = await createPartnerApplication({
      userId: uid,
      fullName: fullName.trim(),
      mobile: cleanMobile,
      whatsapp: cleanWhatsapp,
      email: accountEmail.trim().toLowerCase(),
      shopName: shopName.trim(),
      businessType,
      businessAddress: businessAddress.trim(),
      areaLocality: areaLocality.trim(),
      city: city.trim(),
      state: stateName,
      pinCode: pinCode.trim(),
      shopPhotoUrl: uploadedShop.docUrl,
      shopPhotoName: uploadedShop.fileName,
      businessProofType,
      businessProofUrl: uploadedProof.docUrl,
      businessProofName: uploadedProof.fileName,
      registrationFee: regFee,
    });

    await syncPartnerRegistrationToServer({
      applicationRef: created.applicationRef,
      email: created.email,
      mobile: created.mobile,
      fullName: created.fullName,
      shopName: created.shopName,
    }).catch(() => undefined);

    await refreshProfile();
    await refreshPartnerState();
    setActiveApp(created);
    setAwaitingEmailVerify(false);
    setStep(5);
  }

  async function handleSubmitApplication(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setEmailAuthDisabledHint(false);
    const err = validateStep(4);
    if (err) {
      setError(err);
      return;
    }

    setSubmitting(true);
    try {
      let current = auth.currentUser;
      if (!current) {
        if (authMethod === 'google') {
          const signedInUser = await signInWithGoogleFast(25000);
          if (signedInUser.email) setEmail(signedInUser.email);
          await finalizeApplicationCreation(signedInUser.uid, signedInUser.email || email);
          return;
        }
        const cred = await createUserWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
        await updateProfile(cred.user, { displayName: fullName.trim() }).catch(() => undefined);
        await sendEmailVerification(cred.user);
        setAwaitingEmailVerify(true);
        setSubmitting(false);
        return;
      }

      if (!current.emailVerified) {
        await current.reload();
        current = auth.currentUser;
        if (!current?.emailVerified) {
          await sendEmailVerification(current!);
          setAwaitingEmailVerify(true);
          setSubmitting(false);
          return;
        }
        await current.getIdToken(true);
      }

      await finalizeApplicationCreation(current.uid, current.email || email);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const msg = err instanceof Error ? err.message : 'Unable to submit partner application.';
      if (code === 'auth/popup-closed-by-user') {
        setError('Google sign-in popup was closed. Please click Submit again to finish registration.');
      } else if (code === 'auth/operation-not-allowed' || msg.includes('auth/operation-not-allowed')) {
        setEmailAuthDisabledHint(true);
        setError(
          'Email/Password sign-up is still disabled on Firebase project "sapient-marker-78gvj". Enable Email/Password for project "sapient-marker-78gvj" in Firebase Console, or click "Submit with Google" below.',
        );
      } else if (code === 'auth/email-already-in-use' || msg.includes('auth/email-already-in-use')) {
        setError(
          'An account with this email already exists. Please sign in via Partner Login or use Google Sign-In below.',
        );
      } else {
        setError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmEmailVerified() {
    setError('');
    setSubmitting(true);
    try {
      const current = auth.currentUser;
      if (!current) {
        throw new Error('Session expired. Please sign in again.');
      }
      await current.reload();
      if (!current.emailVerified) {
        throw new Error(
          'Email is not verified yet. Please click the verification link in your inbox and try again.',
        );
      }
      await current.getIdToken(true);
      await finalizeApplicationCreation(current.uid, current.email || email);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification check failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleQuickSubmit() {
    setError('');
    if (!termsAccepted || !privacyAccepted) {
      setError('Please accept both Partner Terms & Conditions and Partner Privacy Policy first.');
      return;
    }
    setSubmitting(true);
    try {
      const signedInUser = await signInWithGoogleFast(25000);
      if (signedInUser.email) setEmail(signedInUser.email);
      await finalizeApplicationCreation(signedInUser.uid, signedInUser.email || email);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (
        code !== 'auth/popup-closed-by-user' &&
        code !== 'auth/popup-cancelled-by-app' &&
        code !== 'auth/cancelled-popup-request'
      ) {
        setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCashfreePartnerVerified(
    cfOrder: CashfreeOrderDto,
    cfTx: CashfreeTransactionDto | null,
  ) {
    setError('');
    if (!activeApp || !auth.currentUser) {
      setError('Please sign in to complete your registration payment.');
      return;
    }
    if (submittedPayment) return;

    setSyncingPartnerPayment(true);
    try {
      const refCode = buildFirestoreRefFromCashfree(cfOrder, cfTx);
      const res = await submitPartnerRegistrationPayment({
        userId: auth.currentUser.uid,
        application: activeApp,
        utr: refCode,
        upiIdUsed: `cashfree-${cfOrder.environment.toLowerCase()}`,
        screenshotUrl: '',
        paymentMethod: cfOrder.environment === 'SANDBOX' ? 'Cashfree PG (Sandbox)' : 'Cashfree PG',
        amountOverride: cfOrder.expectedAmount || regFee,
      });
      await markCashfreeFirestoreSynced(activeApp.applicationRef, {
        cashfreeOrderId: cfOrder.cashfreeOrderId,
        firestorePaymentId: res.payment.paymentId,
      }).catch(() => undefined);
      setSubmittedPayment(res.payment);
      setActiveApp(res.application);
      await refreshPartnerState();
      setStep(6);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Cashfree payment received, but recording your partner application status failed.',
      );
    } finally {
      setSyncingPartnerPayment(false);
    }
  }

  // Already approved partner guard
  if (partnerProfile?.accountStatus === 'active' && partnerProfile.applicationStatus === 'approved') {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 py-14 px-4">
        <div className="mx-auto max-w-lg rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-white dark:bg-slate-900 p-8 text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
          <h1 className="mt-4 text-xl font-bold text-[#142B4A] dark:text-white">
            You are Already an Approved Partner
          </h1>
          <p className="mt-2 text-sm text-[#64748B] dark:text-slate-400">
            Partner ID: <strong className="text-[#142B4A] dark:text-white">{partnerProfile.partnerId}</strong> ({partnerProfile.shopName})
          </p>
          <Link
            to="/partner/dashboard"
            className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[#142B4A] dark:bg-[#2563EB] px-5 py-2.5 text-sm font-bold text-white"
          >
            Go to Partner Panel
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    );
  }

  // Already submitted application (not payment_pending/payment_failed) guard — prevents duplicates
  if (
    partnerApplication &&
    step < 5 &&
    partnerApplication.applicationStatus !== 'payment_pending' &&
    partnerApplication.applicationStatus !== 'payment_failed'
  ) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 py-14 px-4">
        <div className="mx-auto max-w-lg rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
          <Building2 className="mx-auto h-11 w-11 text-[#2563EB]" />
          <h1 className="mt-4 text-xl font-bold text-[#142B4A] dark:text-white">
            Application Already Submitted
          </h1>
          <p className="mt-2 text-sm text-[#64748B] dark:text-slate-400">
            Reference <strong className="text-[#172033] dark:text-white">{partnerApplication.applicationRef}</strong> is already on file for your account. Duplicate partner applications are prevented automatically.
          </p>
          <Link
            to="/partner/status"
            className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[#142B4A] dark:bg-[#2563EB] px-5 py-2.5 text-sm font-bold text-white"
          >
            View Application Status
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    );
  }

  const wizardSteps = [
    { num: 1, label: 'Owner Info' },
    { num: 2, label: 'Business Info' },
    { num: 3, label: 'Documents' },
    { num: 4, label: 'Account' },
    { num: 5, label: `Pay ₹${regFee}` },
  ];

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 py-10 px-4 sm:px-6">
      <div className="mx-auto max-w-3xl">
        {/* Header */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link
              to="/partners"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Partner Program Overview
            </Link>
            <h1 className="mt-1 text-2xl font-extrabold text-[#142B4A] dark:text-white">
              Used Car Dealer Partner Registration
            </h1>
            <p className="text-xs text-[#64748B] dark:text-slate-400">
              One-Time Lifetime Fee: ₹{regFee} • No monthly subscription • ₹{partnerPrice} RC &amp; DL reports after approval
            </p>
          </div>
          <Link
            to="/partner/login"
            className="rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-[#142B4A] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Existing Partner Login
          </Link>
        </div>

        {/* Progress Bar */}
        {step <= 5 && (
          <div className="mb-6 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <div className="grid grid-cols-5 gap-2">
              {wizardSteps.map((ws) => {
                const done = step > ws.num;
                const current = step === ws.num;
                return (
                  <div key={ws.num} className="flex flex-col items-center text-center">
                    <div
                      className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold transition-colors ${
                        done
                          ? 'bg-emerald-600 text-white'
                          : current
                            ? 'bg-[#142B4A] dark:bg-[#2563EB] text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-[#64748B]'
                      }`}
                    >
                      {done ? <Check className="h-4 w-4" /> : ws.num}
                    </div>
                    <span
                      className={`mt-1.5 text-[11px] font-semibold ${
                        current
                          ? 'text-[#142B4A] dark:text-white'
                          : 'text-[#64748B] dark:text-slate-400'
                      }`}
                    >
                      {ws.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {error && (
          <div className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 dark:border-red-900/50 dark:bg-red-950/30 p-3.5 text-sm text-red-700 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Main Card */}
        <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-xs">
          {/* STEP 1: OWNER INFORMATION */}
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-bold text-[#142B4A] dark:text-white">
                  Step 1: Owner Information
                </h2>
                <p className="text-xs text-[#64748B] dark:text-slate-400">
                  Enter the dealership owner or authorized signatory details.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">
                    Full Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Rajesh Kumar Sharma"
                    className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-[#172033] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">
                    Mobile Number (10 digits) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="tel"
                    maxLength={10}
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    placeholder="98XXXXXXXX"
                    className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm tabular-nums text-[#172033] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">
                      WhatsApp Number <span className="text-red-500">*</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#2563EB] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sameAsMobile}
                        onChange={(e) => setSameAsMobile(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      Same as Mobile
                    </label>
                  </div>
                  <input
                    type="tel"
                    maxLength={10}
                    disabled={sameAsMobile}
                    value={sameAsMobile ? mobile : whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    placeholder="98XXXXXXXX"
                    className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm tabular-nums text-[#172033] dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/50 focus:border-[#2563EB] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">
                    Email Address <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="email"
                    value={email}
                    disabled={isAlreadySignedInVerified}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="dealer@showroom.com"
                    className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-[#172033] dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/50 focus:border-[#2563EB] focus:outline-none"
                  />
                  {isAlreadySignedInVerified && (
                    <p className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-400">
                      Signed in with verified email: {user?.email}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex justify-end pt-3">
                <button
                  type="button"
                  onClick={goNextStep}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#142B4A] dark:bg-[#2563EB] px-5 py-2.5 text-sm font-bold text-white hover:opacity-95 cursor-pointer"
                >
                  Next: Business Info
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: BUSINESS INFORMATION */}
          {step === 2 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-bold text-[#142B4A] dark:text-white">
                  Step 2: Business &amp; Showroom Information
                </h2>
                <p className="text-xs text-[#64748B] dark:text-slate-400">
                  Provide accurate dealership details matching your business verification proof.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">
                    Shop / Showroom Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                    placeholder="e.g. Metro Pre-Owned Cars"
                    className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-[#172033] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">
                    Business Type <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={businessType}
                    onChange={(e) => setBusinessType(e.target.value as PartnerBusinessType)}
                    className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-[#172033] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
                  >
                    {BUSINESS_TYPES.map((bt) => (
                      <option key={bt} value={bt}>
                        {bt}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">
                    Complete Business Address <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    rows={2}
                    value={businessAddress}
                    onChange={(e) => setBusinessAddress(e.target.value)}
                    placeholder="Shop No., Building / Plot, Street, Landmark"
                    className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-[#172033] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">
                    Area / Locality <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={areaLocality}
                    onChange={(e) => setAreaLocality(e.target.value)}
                    placeholder="e.g. Andheri West"
                    className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-[#172033] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">
                    City <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="e.g. Mumbai"
                    className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-[#172033] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">
                    State <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={stateName}
                    onChange={(e) => setStateName(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-[#172033] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
                  >
                    {INDIAN_STATES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">
                    PIN Code (6 digits) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    maxLength={6}
                    value={pinCode}
                    onChange={(e) => setPinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="400053"
                    className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm tabular-nums text-[#172033] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-3">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 px-4 py-2.5 text-sm font-semibold text-[#172033] dark:text-slate-200 cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </button>
                <button
                  type="button"
                  onClick={goNextStep}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#142B4A] dark:bg-[#2563EB] px-5 py-2.5 text-sm font-bold text-white hover:opacity-95 cursor-pointer"
                >
                  Next: Verification Documents
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: BUSINESS VERIFICATION DOCUMENTS */}
          {step === 3 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-bold text-[#142B4A] dark:text-white">
                  Step 3: Business Verification Documents
                </h2>
                <p className="text-xs text-[#64748B] dark:text-slate-400">
                  Accepted formats: JPG, JPEG, PNG, PDF (max 5 MB each). Aadhaar or PAN card is NOT required.
                </p>
              </div>

              {/* Shop Front Photo */}
              <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-700 p-4">
                <label className="block text-xs font-bold text-[#142B4A] dark:text-white">
                  1. Shop Front Photo <span className="text-red-500">*</span>
                </label>
                <p className="mt-0.5 text-xs text-[#64748B] dark:text-slate-400">
                  Clear photo showing your dealership signage / showroom exterior.
                </p>

                {!shopPhotoFile ? (
                  <label className="mt-3 flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-[#CBD5E1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800/40 px-4 py-6 text-center hover:border-[#2563EB]">
                    <Upload className="h-6 w-6 text-[#2563EB]" />
                    <span className="mt-2 text-xs font-semibold text-[#172033] dark:text-slate-200">
                      Click to select Shop Front Photo
                    </span>
                    <span className="mt-0.5 text-[11px] text-[#64748B]">JPG, PNG, or PDF • Max 5 MB</span>
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                      className="hidden"
                      onChange={(e) => handleSelectDoc('shop', e.target.files?.[0])}
                    />
                  </label>
                ) : (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/20 p-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {shopPhotoPreview ? (
                        <img
                          src={shopPhotoPreview}
                          alt="Shop Front Preview"
                          className="h-12 w-12 rounded-md object-cover border border-slate-200"
                        />
                      ) : (
                        <div className="flex h-12 w-12 items-center justify-center rounded-md bg-white border border-slate-200">
                          <FileText className="h-5 w-5 text-[#2563EB]" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[#172033] dark:text-white">
                          {shopPhotoFile.name}
                        </p>
                        <p className="text-[11px] text-[#64748B] tabular-nums">
                          {(shopPhotoFile.size / 1024 / 1024).toFixed(2)} MB
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="cursor-pointer rounded-md border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-[#142B4A] dark:text-slate-200 hover:bg-slate-50">
                        Replace
                        <input
                          type="file"
                          accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                          className="hidden"
                          onChange={(e) => handleSelectDoc('shop', e.target.files?.[0])}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setShopPhotoFile(null);
                          if (shopPhotoPreview) URL.revokeObjectURL(shopPhotoPreview);
                          setShopPhotoPreview('');
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Business Proof */}
              <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-700 p-4 space-y-3">
                <div>
                  <label className="block text-xs font-bold text-[#142B4A] dark:text-white">
                    2. Business Proof Type &amp; Document <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={businessProofType}
                    onChange={(e) => setBusinessProofType(e.target.value as PartnerProofType)}
                    className="mt-2 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-[#172033] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
                  >
                    {PROOF_TYPES.map((pt) => (
                      <option key={pt} value={pt}>
                        {pt}
                      </option>
                    ))}
                  </select>
                </div>

                {!businessProofFile ? (
                  <label className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-[#CBD5E1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800/40 px-4 py-6 text-center hover:border-[#2563EB]">
                    <Upload className="h-6 w-6 text-[#2563EB]" />
                    <span className="mt-2 text-xs font-semibold text-[#172033] dark:text-slate-200">
                      Click to upload {businessProofType}
                    </span>
                    <span className="mt-0.5 text-[11px] text-[#64748B]">JPG, PNG, or PDF • Max 5 MB</span>
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                      className="hidden"
                      onChange={(e) => handleSelectDoc('proof', e.target.files?.[0])}
                    />
                  </label>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/20 p-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {businessProofPreview ? (
                        <img
                          src={businessProofPreview}
                          alt="Business Proof Preview"
                          className="h-12 w-12 rounded-md object-cover border border-slate-200"
                        />
                      ) : (
                        <div className="flex h-12 w-12 items-center justify-center rounded-md bg-white border border-slate-200">
                          <FileText className="h-5 w-5 text-[#2563EB]" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[#172033] dark:text-white">
                          {businessProofFile.name}
                        </p>
                        <p className="text-[11px] text-[#64748B] tabular-nums">
                          {businessProofType} • {(businessProofFile.size / 1024 / 1024).toFixed(2)} MB
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="cursor-pointer rounded-md border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-[#142B4A] dark:text-slate-200 hover:bg-slate-50">
                        Replace
                        <input
                          type="file"
                          accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                          className="hidden"
                          onChange={(e) => handleSelectDoc('proof', e.target.files?.[0])}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setBusinessProofFile(null);
                          if (businessProofPreview) URL.revokeObjectURL(businessProofPreview);
                          setBusinessProofPreview('');
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-3">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 px-4 py-2.5 text-sm font-semibold text-[#172033] dark:text-slate-200 cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </button>
                <button
                  type="button"
                  onClick={goNextStep}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#142B4A] dark:bg-[#2563EB] px-5 py-2.5 text-sm font-bold text-white hover:opacity-95 cursor-pointer"
                >
                  Next: Account &amp; Review
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 4: ACCOUNT DETAILS & FINAL SUBMIT */}
          {step === 4 && (
            <form onSubmit={handleSubmitApplication} className="space-y-6">
              <div>
                <h2 className="text-lg font-bold text-[#142B4A] dark:text-white">
                  Step 4: Partner Account Security &amp; Submission
                </h2>
                <p className="text-xs text-[#64748B] dark:text-slate-400">
                  Your login email ({email}) and mobile ({mobile}) are carried forward automatically from Step 1.
                </p>
              </div>

              {/* Awaiting email verification banner */}
              {awaitingEmailVerify ? (
                <div className="rounded-xl border border-blue-200 dark:border-blue-900/50 bg-blue-50 dark:bg-blue-950/30 p-5 space-y-3">
                  <div className="flex items-start gap-3">
                    <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#2563EB]" />
                    <div>
                      <h3 className="text-sm font-bold text-[#142B4A] dark:text-white">
                        Verify Your Email to Complete Application
                      </h3>
                      <p className="mt-1 text-xs text-[#64748B] dark:text-slate-300">
                        We sent a verification link to <strong>{email}</strong>. Click the link in your email inbox, then click the button below to upload your documents and open the ₹{regFee} checkout.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleConfirmEmailVerified}
                      disabled={submitting}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
                    >
                      {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                      I&apos;ve Verified My Email — Continue to Pay ₹{regFee}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {!isAlreadySignedInVerified ? (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            setAuthMethod('google');
                            setError('');
                          }}
                          className={`rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                            authMethod === 'google'
                              ? 'border-[#2563EB] bg-blue-50/70 dark:bg-blue-950/30 ring-1 ring-[#2563EB]'
                              : 'border-[#E2E8F0] dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-[#142B4A] dark:text-white flex items-center gap-1.5">
                              <ShieldCheck className="h-4 w-4 text-[#2563EB]" />
                              Google Account
                            </span>
                            <span className="rounded bg-emerald-100 dark:bg-emerald-900/50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                              Instant
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-[#64748B] dark:text-slate-400">
                            Instant email verification — proceed straight to ₹{regFee} payment.
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setAuthMethod('email');
                            setError('');
                          }}
                          className={`rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                            authMethod === 'email'
                              ? 'border-[#2563EB] bg-blue-50/70 dark:bg-blue-950/30 ring-1 ring-[#2563EB]'
                              : 'border-[#E2E8F0] dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <span className="text-xs font-bold text-[#142B4A] dark:text-white flex items-center gap-1.5">
                            <Lock className="h-4 w-4 text-[#64748B]" />
                            Email &amp; Password
                          </span>
                          <p className="mt-1 text-[11px] text-[#64748B] dark:text-slate-400">
                            Create a password to sign in with your email or mobile number.
                          </p>
                        </button>
                      </div>

                      {emailAuthDisabledHint && (
                        <div className="rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
                          <span>
                            You can submit immediately with Google without losing your form data:
                          </span>
                          <button
                            type="button"
                            onClick={handleGoogleQuickSubmit}
                            disabled={submitting}
                            className="rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
                          >
                            Continue with Google Now
                          </button>
                        </div>
                      )}

                      {authMethod === 'email' && (
                        <div className="grid gap-4 sm:grid-cols-2">
                          <div>
                            <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">
                              Create Password <span className="text-red-500">*</span>
                            </label>
                            <div className="relative mt-1.5">
                              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
                              <input
                                type={showPassword ? 'text' : 'password'}
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="Minimum 8 characters"
                                className="w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-10 py-2.5 text-sm text-[#172033] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => setShowPassword((v) => !v)}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] cursor-pointer"
                              >
                                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                              </button>
                            </div>
                            {password && (
                              <div className="mt-2 flex items-center gap-2">
                                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                                  <div
                                    className={`h-full transition-all ${passwordStrength.color}`}
                                    style={{ width: `${passwordStrength.score * 25}%` }}
                                  />
                                </div>
                                <span className="text-[11px] font-semibold text-[#64748B]">
                                  {passwordStrength.label}
                                </span>
                              </div>
                            )}
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">
                              Confirm Password <span className="text-red-500">*</span>
                            </label>
                            <div className="relative mt-1.5">
                              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
                              <input
                                type={showConfirmPassword ? 'text' : 'password'}
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                                placeholder="Re-enter password"
                                className="w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-10 py-2.5 text-sm text-[#172033] dark:text-slate-100 focus:border-[#2563EB] focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => setShowConfirmPassword((v) => !v)}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] cursor-pointer"
                              >
                                {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center gap-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/20 p-3.5 text-xs text-emerald-800 dark:text-emerald-300">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>
                        Verified Account Linked: <strong>{user?.email}</strong>. Ready to upload documents and continue.
                      </span>
                    </div>
                  )}

                  {/* Upload progress indicators when submitting */}
                  {submitting && (shopUploadPct > 0 || proofUploadPct > 0) && (
                    <div className="space-y-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800/40 p-3.5 text-xs">
                      <div>
                        <div className="flex justify-between font-semibold">
                          <span>Uploading Shop Front Photo...</span>
                          <span className="tabular-nums">{shopUploadPct}%</span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                          <div
                            className="h-full bg-[#2563EB] transition-all"
                            style={{ width: `${shopUploadPct}%` }}
                          />
                        </div>
                      </div>
                      <div>
                        <div className="flex justify-between font-semibold">
                          <span>Uploading Business Proof...</span>
                          <span className="tabular-nums">{proofUploadPct}%</span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                          <div
                            className="h-full bg-emerald-600 transition-all"
                            style={{ width: `${proofUploadPct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* One-Time Fee Summary Box */}
                  <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800/40 p-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-xs font-bold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
                          VahanJankari Lifetime Partner Registration
                        </p>
                        <p className="mt-0.5 text-xs text-[#64748B] dark:text-slate-400">
                          One-Time Registration Fee • No monthly subscription • No renewal fee
                        </p>
                      </div>
                      <span className="text-2xl font-extrabold tabular-nums text-[#142B4A] dark:text-white">
                        ₹{regFee}
                      </span>
                    </div>
                  </div>

                  {/* Checkboxes */}
                  <div className="space-y-2.5 text-xs text-[#172033] dark:text-slate-200">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={termsAccepted}
                        onChange={(e) => setTermsAccepted(e.target.checked)}
                        className="mt-0.5 rounded border-slate-300"
                      />
                      <span>
                        I agree to the{' '}
                        <Link to="/partner/terms" target="_blank" className="font-semibold text-[#2563EB] underline">
                          Partner Terms &amp; Conditions
                        </Link>{' '}
                        and understand that ₹{regFee} is a one-time registration fee (not a wallet credit).
                      </span>
                    </label>
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={privacyAccepted}
                        onChange={(e) => setPrivacyAccepted(e.target.checked)}
                        className="mt-0.5 rounded border-slate-300"
                      />
                      <span>
                        I agree to the{' '}
                        <Link to="/partner/privacy" target="_blank" className="font-semibold text-[#2563EB] underline">
                          Partner Privacy Policy
                        </Link>{' '}
                        for secure verification of my uploaded dealership documents.
                      </span>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setStep(3)}
                      disabled={submitting}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 px-4 py-2.5 text-sm font-semibold text-[#172033] dark:text-slate-200 cursor-pointer"
                    >
                      <ArrowLeft className="h-4 w-4" />
                      Back
                    </button>

                    <div className="flex flex-wrap items-center gap-2.5">
                      {!isAlreadySignedInVerified && (
                        <button
                          type="button"
                          onClick={handleGoogleQuickSubmit}
                          disabled={submitting}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#2563EB] px-4 py-2.5 text-xs font-bold text-[#2563EB] hover:bg-blue-50 dark:hover:bg-blue-950/30 cursor-pointer"
                        >
                          <ShieldCheck className="h-4 w-4" />
                          Submit with Google (Instant Verify)
                        </button>
                      )}
                      <button
                        type="submit"
                        disabled={submitting}
                        className="inline-flex items-center gap-2 rounded-lg bg-[#F59E0B] px-6 py-2.5 text-sm font-extrabold text-[#142B4A] hover:bg-amber-400 disabled:opacity-60 cursor-pointer"
                      >
                        {submitting ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <>SUBMIT APPLICATION &amp; PAY ₹{regFee}</>
                        )}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </form>
          )}

          {/* STEP 5: PARTNER ONE-TIME REGISTRATION CHECKOUT (CASHFREE ONLY) */}
          {step === 5 && activeApp && (
            <div className="space-y-6">
              <div className="border-b border-[#E2E8F0] dark:border-slate-800 pb-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-[#2563EB]">
                      One-Time Registration Checkout
                    </p>
                    <h2 className="mt-0.5 text-xl font-extrabold text-[#142B4A] dark:text-white">
                      VahanJankari Lifetime Partner Registration
                    </h2>
                    <p className="mt-1 text-xs text-[#64748B] dark:text-slate-400">
                      Application Ref: <strong className="text-[#172033] dark:text-white">{activeApp.applicationRef}</strong> • Payment Type: <strong>One-Time</strong>
                    </p>
                  </div>
                  <div className="rounded-lg bg-[#142B4A] px-4 py-2.5 text-right text-white">
                    <p className="text-[11px] uppercase tracking-wider text-slate-300">Payable Amount</p>
                    <p className="text-2xl font-extrabold tabular-nums">
                      ₹{regFee}
                    </p>
                  </div>
                </div>
              </div>

              <CashfreeCheckoutCard
                vahanOrderId={activeApp.applicationRef}
                purpose="partner_registration"
                expectedAmountHint={regFee}
                customerName={activeApp.fullName}
                customerPhone={activeApp.mobile}
                description={`Partner Registration ${activeApp.applicationRef}`}
                autoLaunch
                firestoreSyncing={syncingPartnerPayment}
                firestoreSubmitted={Boolean(submittedPayment)}
                onServerVerified={handleCashfreePartnerVerified}
              />

              <div className="rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-900/40 dark:bg-amber-950/30 p-3.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                <strong>Manual Admin Approval Required:</strong> After Cashfree verifies your ₹{regFee} payment, your application moves automatically to <strong>Payment Received / Pending Admin Approval</strong>. Partner Dashboard access stays locked until an administrator reviews your dealership documents and approves your Partner ID.
              </div>
            </div>
          )}

          {/* STEP 6: CONFIRMATION SCREEN */}
          {step === 6 && activeApp && (
            <div className="py-4 text-center space-y-5">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <div>
                <h2 className="text-2xl font-extrabold text-[#142B4A] dark:text-white">
                  {isApprovedPartner
                    ? 'Partner Account Approved — Dashboard Unlocked!'
                    : `₹${submittedPayment?.amount ?? regFee} Payment Received — Pending Admin Approval`}
                </h2>
                <p className="mt-1.5 text-sm text-[#64748B] dark:text-slate-400">
                  {isApprovedPartner
                    ? `Your Partner ID (${partnerProfile?.partnerId}) is now active. You can open your Partner Dashboard immediately.`
                    : `Your ₹${submittedPayment?.amount ?? regFee} one-time lifetime registration payment has been verified via Cashfree and queued with your dealership documents for manual Admin approval. Your Partner Dashboard unlocks automatically the moment Admin approves.`}
                </p>
              </div>

              <div className="mx-auto max-w-md rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800/40 p-4 text-left text-xs space-y-2">
                <div className="flex justify-between">
                  <span className="text-[#64748B]">Application Reference</span>
                  <span className="font-mono font-bold text-[#142B4A] dark:text-white">
                    {activeApp.applicationRef}
                  </span>
                </div>
                {submittedPayment && (
                  <div className="flex justify-between">
                    <span className="text-[#64748B]">Payment Receipt ID</span>
                    <span className="font-mono font-semibold text-[#172033] dark:text-slate-200">
                      {submittedPayment.paymentId}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-[#64748B]">Cashfree Payment Ref</span>
                  <span className="font-mono font-semibold text-[#172033] dark:text-slate-200">
                    {activeApp.latestUtr}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#64748B]">Current Status</span>
                  <span
                    className={`font-bold ${
                      isApprovedPartner
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {isApprovedPartner
                      ? `Approved (${partnerProfile?.partnerId})`
                      : 'Pending Admin Review'}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap justify-center gap-3 pt-2">
                {isApprovedPartner ? (
                  <Link
                    to="/partner/dashboard"
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-emerald-700"
                  >
                    Open Partner Dashboard
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                ) : (
                  <Link
                    to="/partner/status"
                    className="inline-flex items-center gap-2 rounded-lg bg-[#142B4A] dark:bg-[#2563EB] px-6 py-2.5 text-sm font-bold text-white"
                  >
                    Track Application Status
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                )}
                <Link
                  to="/"
                  className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 px-5 py-2.5 text-sm font-semibold text-[#172033] dark:text-slate-200"
                >
                  Return Home
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

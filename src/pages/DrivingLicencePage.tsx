import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileText,
  Lock,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import {
  fetchCheckQuota,
  searchDlPreview,
  validateNewOrder,
  type CheckQuotaDto,
  type DlPreviewData,
} from '../lib/apiClient';
import {
  createOrderDoc,
  findDuplicateActiveOrder,
  logSearchHistory,
} from '../lib/firestoreService';
import { SeoHead } from '../components/SeoHead';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { PageTransition } from '../components/ui/MotionPrimitives';
import {
  buildBreadcrumbSchema,
  buildWebPageSchema,
  getCanonicalOrigin,
} from '../../shared/seoConfig';

const INDIAN_DL_REGEX = /^[A-Z]{2}[0-9]{2}[0-9A-Z]{9,14}$/;

export function DrivingLicencePage() {
  const {
    user,
    t,
    portalSettings,
    seoSettings,
    openAuthModal,
    effectiveReportPrice,
    isApprovedPartner,
    isSuspendedPartner,
    partnerProfile,
  } = usePortal();
  const navigate = useNavigate();
  const normalPrice = portalSettings.reportPrice || 40;
  const activePrice = effectiveReportPrice || normalPrice;

  const [dlInput, setDlInput] = useState('');
  const [dobInput, setDobInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pendingNotice, setPendingNotice] = useState('');
  const [preview, setPreview] = useState<DlPreviewData | null>(null);
  const [submittedDlNumber, setSubmittedDlNumber] = useState('');
  const [submittedDob, setSubmittedDob] = useState('');
  const [quota, setQuota] = useState<CheckQuotaDto | null>(null);
  const [guestLimitReached, setGuestLimitReached] = useState(false);
  const [paymentRequiredLimit, setPaymentRequiredLimit] = useState(false);
  const [cachedHit, setCachedHit] = useState(false);
  const [creatingOrder, setCreatingOrder] = useState(false);

  // Prevents accidental double-submit / duplicate Way2API billing
  const inFlightRef = useRef(false);

  useEffect(() => {
    let active = true;
    void fetchCheckQuota()
      .then((q) => {
        if (!active) return;
        setQuota(q);
        setGuestLimitReached(Boolean(q.requiresLogin));
        setPaymentRequiredLimit(Boolean(q.requiresPayment));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user?.uid]);

  const startDirectPaidOrder = async (rawDl: string, rawDob: string) => {
    if (creatingOrder) return;
    const normalizedDl = rawDl.replace(/[\s\-/]+/g, '').toUpperCase().trim();
    if (!INDIAN_DL_REGEX.test(normalizedDl)) {
      setError('Enter a valid Indian Driving Licence number (e.g. MH0320140001234).');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDob)) {
      setError('Please select a valid Date of Birth.');
      return;
    }
    if (isSuspendedPartner) {
      setError(
        'Your Partner account is currently suspended. DL Partner service access is disabled. Visit your Partner Dashboard for suspension details.',
      );
      return;
    }
    const activeUser = user;
    if (!activeUser || !activeUser.emailVerified) {
      openAuthModal(
        `Sign in to create your tracked ₹${activePrice} Cashfree verification order.`,
        () => {
          void startDirectPaidOrder(normalizedDl, rawDob);
        },
      );
      return;
    }

    setSubmittedDlNumber(normalizedDl);
    setSubmittedDob(rawDob);
    setCreatingOrder(true);
    setError('');
    try {
      const existing = await findDuplicateActiveOrder(activeUser.uid, 'dl', normalizedDl, rawDob);
      if (existing) {
        navigate(`/payment/${existing.orderId}`);
        return;
      }

      const validated = await validateNewOrder({
        serviceType: 'dl',
        queryNumber: normalizedDl,
        dob: rawDob,
        partnerId: isApprovedPartner ? partnerProfile?.partnerId : undefined,
      });

      const resolvedAmount = validated.expectedAmount ?? activePrice;
      const resolvedRole = validated.accountRole || (isApprovedPartner ? 'partner' : 'normal_user');
      const resolvedPartnerId =
        validated.partnerId || (isApprovedPartner ? partnerProfile?.partnerId || '' : '');

      await createOrderDoc({
        orderId: validated.orderId,
        userId: activeUser.uid,
        userPhone: activeUser.phoneNumber || '',
        userEmail: activeUser.email || '',
        serviceType: 'dl',
        queryNumber: normalizedDl,
        dob: rawDob,
        amount: resolvedAmount,
        mode: validated.mode || 'production',
        accountRole: resolvedRole,
        partnerId: resolvedPartnerId,
      });

      navigate(`/payment/${validated.orderId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create driving licence report order.');
    } finally {
      setCreatingOrder(false);
    }
  };

  const runSearch = async (rawDl: string, rawDob: string) => {
    if (inFlightRef.current) return;

    const normalizedDl = rawDl.replace(/[\s\-/]+/g, '').toUpperCase().trim();
    setError('');
    setPendingNotice('');

    if (!INDIAN_DL_REGEX.test(normalizedDl)) {
      setError('Enter a valid Indian Driving Licence number (e.g. MH0320140001234).');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDob)) {
      setError('Please select a valid Date of Birth.');
      return;
    }

    // Paid check flow: do NOT call free preview API once logged-in user exhausted free check
    if (user && user.emailVerified && paymentRequiredLimit) {
      setSubmittedDlNumber(normalizedDl);
      setSubmittedDob(rawDob);
      setPreview(null);
      await startDirectPaidOrder(normalizedDl, rawDob);
      return;
    }

    inFlightRef.current = true;
    setLoading(true);
    setPreview(null);
    setSubmittedDlNumber(normalizedDl);
    setSubmittedDob(rawDob);
    setCachedHit(false);
    try {
      const res = await searchDlPreview(normalizedDl, rawDob);
      if (res.quota) {
        setQuota(res.quota);
        setGuestLimitReached(Boolean(res.quota.requiresLogin));
        setPaymentRequiredLimit(Boolean(res.quota.requiresPayment));
      }

      if (res.providerStatus === 'PENDING' || !res.found || !res.preview) {
        if (res.providerStatus === 'PENDING') {
          setPendingNotice(
            res.message ||
              'Driving Licence verification is currently pending with the registry. Please wait 15–30 seconds and retry.',
          );
        } else {
          setError(res.message || 'No driving licence record matched the number and date of birth.');
        }
        return;
      }

      setPreview(res.preview);
      setCachedHit(Boolean(res.cached));

      if (user && user.emailVerified) {
        void logSearchHistory({
          userId: user.uid,
          serviceType: 'dl',
          queryNumber: normalizedDl,
          maskedSummary: `${res.preview.issuingRto} (${res.preview.status})`,
          mode: 'production',
          status: 'found',
        }).catch(() => {});
      }
    } catch (err) {
      const e = err as Error & { status?: number; code?: string; quota?: CheckQuotaDto };
      if (e.quota) {
        setQuota(e.quota);
        setGuestLimitReached(Boolean(e.quota.requiresLogin));
        setPaymentRequiredLimit(Boolean(e.quota.requiresPayment));
      }
      if (e.code === 'GUEST_FREE_LIMIT_REACHED' || e.status === 403) {
        setGuestLimitReached(true);
        setPreview(null);
        setError('');
        return;
      }
      if (e.code === 'USER_FREE_LIMIT_REACHED' || e.status === 402) {
        setPaymentRequiredLimit(true);
        setPreview(null);
        setError('');
        return;
      }
      const msg = e.message || 'Unable to fetch driving licence preview.';
      setError(msg);
      if (user && user.emailVerified) {
        void logSearchHistory({
          userId: user.uid,
          serviceType: 'dl',
          queryNumber: normalizedDl,
          maskedSummary: msg.slice(0, 120),
          mode: 'production',
          status: 'not_found',
        }).catch(() => {});
      }
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch(dlInput, dobInput);
  };

  const proceedToUnlockOrder = async () => {
    if (!preview || creatingOrder) return;
    if (isSuspendedPartner) {
      setError(
        'Your Partner account is currently suspended. DL Partner service access is disabled. Visit your Partner Dashboard for suspension details.',
      );
      return;
    }
    const targetDl = (submittedDlNumber || dlInput)
      .replace(/[\s\-/]+/g, '')
      .toUpperCase()
      .trim();
    const targetDob = submittedDob || dobInput;
    if (!INDIAN_DL_REGEX.test(targetDl) || !/^\d{4}-\d{2}-\d{2}$/.test(targetDob)) {
      setError('Enter a valid Indian Driving Licence number and Date of Birth.');
      return;
    }

    const activeUser = user;
    if (!activeUser || !activeUser.emailVerified) {
      openAuthModal(
        `Sign in to create your tracked ₹${activePrice} Cashfree verification order.`,
        () => {
          void proceedToUnlockOrder();
        },
      );
      return;
    }

    setCreatingOrder(true);
    setError('');
    try {
      const existing = await findDuplicateActiveOrder(
        activeUser.uid,
        'dl',
        targetDl,
        targetDob,
      );
      if (existing) {
        navigate(`/payment/${existing.orderId}`);
        return;
      }

      const validated = await validateNewOrder({
        serviceType: 'dl',
        queryNumber: targetDl,
        dob: targetDob,
        partnerId: isApprovedPartner ? partnerProfile?.partnerId : undefined,
      });

      const resolvedAmount = validated.expectedAmount ?? activePrice;
      const resolvedRole = validated.accountRole || (isApprovedPartner ? 'partner' : 'normal_user');
      const resolvedPartnerId =
        validated.partnerId || (isApprovedPartner ? partnerProfile?.partnerId || '' : '');

      await createOrderDoc({
        orderId: validated.orderId,
        userId: activeUser.uid,
        userPhone: activeUser.phoneNumber || '',
        userEmail: activeUser.email || '',
        serviceType: 'dl',
        queryNumber: targetDl,
        dob: targetDob,
        amount: resolvedAmount,
        mode: validated.mode || 'production',
        accountRole: resolvedRole,
        partnerId: resolvedPartnerId,
      });

      navigate(`/payment/${validated.orderId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create driving licence report order.');
    } finally {
      setCreatingOrder(false);
    }
  };

  const breadcrumbItems = useMemo(
    () => [
      { name: 'Home', path: '/' },
      { name: 'Driving Licence Verification', path: '/driving-licence' },
    ],
    [],
  );

  const breadcrumbJsonLd = useMemo(() => {
    const origin = getCanonicalOrigin(seoSettings.siteUrlOverride);
    return [
      buildWebPageSchema(origin, {
        path: '/driving-licence',
        title: 'DL Download & Driving Licence Check Online | VahanJankari',
        description:
          'Verify Indian Driving Licence validity, issuing RTO, vehicle classes (MCWG, LMV, Transport), and licence status online with DL number and date of birth.',
      }),
      buildBreadcrumbSchema(origin, breadcrumbItems),
    ];
  }, [breadcrumbItems, seoSettings.siteUrlOverride]);

  return (
    <PageTransition className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <SeoHead pageKey="driving-licence" jsonLd={breadcrumbJsonLd} />
      <Breadcrumbs items={breadcrumbItems} />

      <div className="mb-8">
        <div className="flex flex-wrap items-center gap-2 mb-1.5">
          <p className="text-xs font-semibold text-royal-600 dark:text-blue-400">
            DL Download · Free Masked Preview · ₹{activePrice} Full PDF Report
          </p>
          {isApprovedPartner && partnerProfile && (
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
              Partner Rate · {partnerProfile.partnerId}
              {normalPrice > activePrice ? ` · Save ₹${normalPrice - activePrice}` : ''}
            </span>
          )}
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink dark:text-white tracking-tight">
          {t.dl.title}
        </h1>
        <p className="text-sm text-muted dark:text-slate-300 mt-2 max-w-2xl leading-relaxed">
          {t.dl.subtitle}
        </p>
        {isSuspendedPartner && (
          <div className="mt-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3.5 text-xs text-red-800 dark:text-red-300 flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Partner Account Suspended:</strong> Partner DL pricing and downloads are
              temporarily restricted.
            </span>
            <Link to="/partner/dashboard" className="font-bold underline">
              View Details
            </Link>
          </div>
        )}
      </div>

      {/* Search Form Card */}
      <div className="surface-card p-6 sm:p-8 mb-8">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-6">
              <label
                htmlFor="dl-number"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                {t.dl.dlLabel}
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="dl-number"
                  type="text"
                  value={dlInput}
                  onChange={(e) => setDlInput(e.target.value.toUpperCase())}
                  placeholder={t.dl.dlPlaceholder}
                  className="vj-input w-full pl-10 pr-4 py-3 text-sm font-mono uppercase tracking-wider"
                  required
                />
              </div>
            </div>

            <div className="md:col-span-3">
              <label
                htmlFor="dl-dob"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                {t.dl.dobLabel}
              </label>
              <input
                id="dl-dob"
                type="date"
                value={dobInput}
                onChange={(e) => setDobInput(e.target.value)}
                className="vj-input w-full px-3.5 py-3 text-sm font-mono"
                required
              />
            </div>

            <div className="md:col-span-3">
              <button
                type="submit"
                disabled={loading || creatingOrder}
                className="btn-press w-full py-3 px-5 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
              >
                {loading || creatingOrder
                  ? t.common.loading
                  : user && user.emailVerified && paymentRequiredLimit
                    ? `Pay ₹${activePrice} & Download`
                    : t.dl.button}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted dark:text-slate-400">
            <span>
              Enter your Driving Licence number without spaces and select the Date of Birth printed on your licence.
            </span>
            <div className="flex flex-wrap items-center gap-3">
              {quota && (
                <span className="font-medium text-slate-600 dark:text-slate-300 tabular-nums">
                  {quota.actorType === 'guest'
                    ? `Free checks remaining: ${quota.guestRemaining} of ${quota.guestLimit}`
                    : quota.userRemaining > 0
                      ? `Account free check remaining: ${quota.userRemaining} of ${quota.userLimit}`
                      : `Free check used · Full report: ₹${activePrice}`}
                </span>
              )}
              {/^\d{4}-\d{2}-\d{2}$/.test(dobInput) && (() => {
                const [y, m, d] = dobInput.split('-');
                const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
                const mLabel = monthNames[Number(m) - 1] || m;
                return (
                  <span className="font-mono font-semibold text-royal-600 dark:text-blue-400">
                    DOB sent: {d} {mLabel} {y} ({d}/{m}/{y})
                  </span>
                );
              })()}
            </div>
          </div>
        </form>

        {guestLimitReached && !user && (
          <div className="mt-5 p-5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 space-y-3">
            <div className="flex items-start gap-2.5 text-sm text-amber-950 dark:text-amber-100">
              <Lock className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  You have used your 2 free checks. Please log in or sign up to continue.
                </p>
                <p className="text-xs text-amber-900/90 dark:text-amber-200/90 mt-1">
                  You have used your 2 free checks. Please log in or create an account to continue checking RC and Driving Licence details.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 pl-6">
              <button
                type="button"
                onClick={() => openAuthModal('You have used your 2 free checks. Please log in or create an account to continue checking RC and Driving Licence details.')}
                className="btn-press px-4 py-2 text-xs font-semibold text-white bg-royal-600 hover:bg-royal-700 rounded-lg transition-colors"
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => openAuthModal('Create your VahanJankari account to continue checking RC and Driving Licence details.')}
                className="btn-press px-4 py-2 text-xs font-semibold text-navy-950 dark:text-white bg-white dark:bg-slate-800 border border-amber-300 dark:border-slate-600 hover:bg-amber-100/60 dark:hover:bg-slate-700 rounded-lg transition-colors"
              >
                Create Account
              </button>
            </div>
          </div>
        )}

        {paymentRequiredLimit && user && !preview && (
          <div className="mt-5 p-5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 space-y-3">
            <div className="flex items-start gap-2.5 text-sm text-navy-950 dark:text-blue-100">
              <ShieldAlert className="w-4 h-4 text-royal-600 dark:text-blue-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  You have used your free check. Pay ₹{activePrice} to continue and download your full report.
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  Enter the Driving Licence number and Date of Birth above and proceed directly to secure Cashfree checkout. Your full PDF report unlocks automatically after payment confirmation.
                </p>
              </div>
            </div>
            <div className="pl-6">
              <button
                type="button"
                disabled={creatingOrder || isSuspendedPartner}
                onClick={() => void startDirectPaidOrder(dlInput || submittedDlNumber, dobInput || submittedDob)}
                className="btn-press inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-lg transition-colors"
              >
                {creatingOrder ? 'Creating Order...' : `Pay ₹${activePrice} & Download Full Report`}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {pendingNotice && (
          <div className="mt-5 p-4 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <Clock className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{pendingNotice}</span>
          </div>
        )}

        {error && (
          <div className="mt-5 p-4 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 flex items-start gap-2.5 text-xs text-red-800 dark:text-red-300">
            <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div className="surface-card p-6 sm:p-8 space-y-4 animate-pulse">
          <div className="h-5 w-48 bg-slate-200 dark:bg-slate-800 rounded" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-12 bg-slate-100 dark:bg-slate-800 rounded-lg" />
            ))}
          </div>
        </div>
      )}

      {/* Free Masked DL Preview */}
      {preview && !loading && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 surface-card overflow-hidden">
            <div className="px-6 py-4 bg-navy-900 text-white flex items-center justify-between gap-4 border-b border-navy-800">
              <div>
                <p className="text-xs text-slate-300">{t.dl.previewTitle}</p>
                <h2 className="text-lg font-mono font-bold tracking-wider mt-0.5">
                  {preview.licenceNumber}
                </h2>
              </div>
              <div className="text-right text-xs">
                <div className="font-semibold text-emerald-300">Status: {preview.status}</div>
                <div className="text-slate-300 mt-0.5">
                  {cachedHit ? 'Verified Record (Cached)' : 'Live VahanJankari Verification'}
                </div>
              </div>
            </div>

            <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {[
                ['Licence Number', preview.licenceNumber],
                ['Licence Status', preview.validityStatus],
                ['Holder Name (Masked)', preview.maskedHolderName],
                ['Issuing RTO Office', preview.issuingRto],
                ['Issuing State', preview.issuingState],
                ['Authorized Vehicle Classes', preview.vehicleClasses],
              ].map(([label, val]) => (
                <div key={label} className="px-6 py-3.5 grid grid-cols-1 sm:grid-cols-12 gap-1">
                  <dt className="sm:col-span-5 text-slate-500 dark:text-slate-400 text-xs sm:text-sm">
                    {label}
                  </dt>
                  <dd className="sm:col-span-7 font-medium text-navy-950 dark:text-slate-100 font-mono text-xs sm:text-sm break-words">
                    {val}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="lg:col-span-5 surface-card p-6 space-y-5">
            <div>
              <p className="text-xs font-medium text-muted dark:text-slate-400">
                {isApprovedPartner ? 'Approved Partner Price (One-Time UPI)' : 'One-Time UPI Payment'}
              </p>
              <div className="flex items-baseline justify-between mt-1">
                <h3 className="font-display text-lg font-bold text-ink dark:text-white">
                  {t.dl.lockedHeading}
                </h3>
                <div className="flex items-baseline gap-2">
                  {isApprovedPartner && normalPrice > activePrice && (
                    <span className="text-sm font-semibold text-slate-400 line-through tabular-nums">
                      ₹{normalPrice}
                    </span>
                  )}
                  <span className="font-display text-2xl font-bold text-royal-600 dark:text-blue-400 tabular-nums">
                    ₹{activePrice}
                  </span>
                </div>
              </div>
            </div>

            {preview.hasOfficialPdf && (
              <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-300">
                <FileText className="w-4 h-4 shrink-0" />
                <span>Printable DL PDF document is ready to unlock after payment verification.</span>
              </div>
            )}

            <ul className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300 border-y border-hairline dark:border-slate-800 py-4">
              {preview.lockedFields.map((field) => (
                <li key={field} className="flex items-start gap-2.5">
                  <Lock className="w-4 h-4 text-royal-600 dark:text-blue-400 shrink-0 mt-0.5" />
                  <span>{field.replace(/\bway\s*2\s*api\b|\bkwik\s*api\b/gi, 'VahanJankari')}</span>
                </li>
              ))}
            </ul>

            <button
              type="button"
              disabled={creatingOrder || isSuspendedPartner}
              onClick={() => void proceedToUnlockOrder()}
              className="btn-press w-full inline-flex items-center justify-center gap-2 py-3 px-5 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-lg transition-colors"
            >
              {creatingOrder
                ? 'Creating Order...'
                : isSuspendedPartner
                  ? 'Partner Account Suspended'
                  : `${t.dl.unlockCta} — ₹${activePrice}`}
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-hairline dark:border-slate-700 flex items-start gap-2.5 text-xs text-muted dark:text-slate-300 leading-relaxed">
              <ShieldAlert className="w-4 h-4 text-navy-900 dark:text-blue-400 shrink-0 mt-0.5" />
              <span>
                Pay securely via Cashfree (UPI, QR Code, or other available methods). Report
                unlocks automatically after server payment verification. Independent third-party
                informational document.
              </span>
            </div>

            <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Protected against duplicate active orders.</span>
            </div>
          </div>
        </div>
      )}

      {/* Helpful DL Resources Internal Links */}
      <section className="mt-10 pt-8 border-t border-hairline dark:border-slate-800">
        <h2 className="font-display text-base font-bold text-ink dark:text-white mb-3">
          Helpful Driving Licence &amp; Sarathi Guides
        </h2>
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs font-semibold text-royal-600 dark:text-blue-400">
          <Link to="/driving-licence-verification" className="hover:underline">
            Driving Licence Verification Online
          </Link>
          <Link to="/dl-status-check-guide" className="hover:underline">
            DL Status &amp; COV Classes Guide
          </Link>
          <Link to="/rto-code-list-india" className="hover:underline">
            All-India RTO Code List
          </Link>
          <Link to="/blog" className="hover:underline">
            RTO Guides &amp; Blog
          </Link>
        </div>
      </section>
    </PageTransition>
  );
}

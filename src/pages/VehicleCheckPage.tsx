import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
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
  searchVehiclePreview,
  validateNewOrder,
  type CheckQuotaDto,
  type VehiclePreviewData,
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

const INDIAN_RC_REGEX =
  /^([A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}|[0-9]{2}BH[0-9]{4}[A-Z]{1,2})$/;

export function VehicleCheckPage() {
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
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const normalPrice = portalSettings.reportPrice || 40;
  const activePrice = effectiveReportPrice || normalPrice;

  const [regInput, setRegInput] = useState(searchParams.get('reg') || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pendingNotice, setPendingNotice] = useState('');
  const [preview, setPreview] = useState<VehiclePreviewData | null>(null);
  const [submittedRegNumber, setSubmittedRegNumber] = useState('');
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

  const startDirectPaidOrder = async (rawNumber: string) => {
    if (creatingOrder) return;
    const normalized = rawNumber.replace(/[\s\-]+/g, '').toUpperCase().trim();
    if (!INDIAN_RC_REGEX.test(normalized)) {
      setError('Enter a valid Indian registration number (e.g. DL3CAB1234 or 22BH4821AA).');
      return;
    }
    if (isSuspendedPartner) {
      setError(
        'Your Partner account is currently suspended. RC Partner service access is disabled. Visit your Partner Dashboard for suspension details.',
      );
      return;
    }
    const activeUser = user;
    if (!activeUser || !activeUser.emailVerified) {
      openAuthModal(
        `Sign in to create your tracked ₹${activePrice} Cashfree verification order.`,
        () => {
          void startDirectPaidOrder(normalized);
        },
      );
      return;
    }

    setSubmittedRegNumber(normalized);
    setCreatingOrder(true);
    setError('');
    try {
      const existing = await findDuplicateActiveOrder(activeUser.uid, 'vehicle', normalized, '');
      if (existing) {
        navigate(`/payment/${existing.orderId}`);
        return;
      }

      const validated = await validateNewOrder({
        serviceType: 'vehicle',
        queryNumber: normalized,
        dob: '',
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
        serviceType: 'vehicle',
        queryNumber: normalized,
        dob: '',
        amount: resolvedAmount,
        mode: validated.mode || 'production',
        accountRole: resolvedRole,
        partnerId: resolvedPartnerId,
      });

      navigate(`/payment/${validated.orderId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create verification order.');
    } finally {
      setCreatingOrder(false);
    }
  };

  const runSearch = async (rawNumber: string) => {
    if (inFlightRef.current) return;

    const normalized = rawNumber.replace(/[\s\-]+/g, '').toUpperCase().trim();
    setError('');
    setPendingNotice('');

    if (!INDIAN_RC_REGEX.test(normalized)) {
      setError('Enter a valid Indian registration number (e.g. DL3CAB1234 or 22BH4821AA).');
      return;
    }

    // Paid check flow: do NOT call free preview API once logged-in user exhausted free check
    if (user && user.emailVerified && paymentRequiredLimit) {
      setSubmittedRegNumber(normalized);
      setPreview(null);
      await startDirectPaidOrder(normalized);
      return;
    }

    inFlightRef.current = true;
    setLoading(true);
    setPreview(null);
    setSubmittedRegNumber(normalized);
    setCachedHit(false);
    try {
      const res = await searchVehiclePreview(normalized);
      if (res.quota) {
        setQuota(res.quota);
        setGuestLimitReached(Boolean(res.quota.requiresLogin));
        setPaymentRequiredLimit(Boolean(res.quota.requiresPayment));
      }

      if (!res || typeof res !== 'object' || res.providerStatus === 'PENDING' || !res.found || !res.preview) {
        if (res?.providerStatus === 'PENDING') {
          setPendingNotice(
            res.message ||
              'RC verification is currently pending with the registry. Please wait 15–30 seconds and try again.',
          );
        } else {
          setError(res?.message || 'No vehicle registration record found for this number.');
        }
        return;
      }

      const safePreview: VehiclePreviewData = {
        ...res.preview,
        lockedFields: Array.isArray(res.preview.lockedFields) ? res.preview.lockedFields : [],
      };
      setPreview(safePreview);
      setCachedHit(Boolean(res.cached));

      if (user && user.emailVerified) {
        void logSearchHistory({
          userId: user.uid,
          serviceType: 'vehicle',
          queryNumber: normalized,
          maskedSummary: `${res.preview.manufacturer} ${res.preview.model} (${res.preview.registrationStatus})`,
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
      setError(e.message || 'Unable to retrieve vehicle registration details.');
      if (user && user.emailVerified) {
        void logSearchHistory({
          userId: user.uid,
          serviceType: 'vehicle',
          queryNumber: normalized,
          maskedSummary: e.message?.slice(0, 120) || 'Not found',
          mode: 'production',
          status: 'not_found',
        }).catch(() => {});
      }
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  useEffect(() => {
    const initial = searchParams.get('reg');
    if (initial) {
      setRegInput(initial);
      void runSearch(initial);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const proceedToUnlockOrder = async () => {
    if (!preview || creatingOrder) return;
    if (isSuspendedPartner) {
      setError(
        'Your Partner account is currently suspended. RC Partner service access is disabled. Visit your Partner Dashboard for suspension details.',
      );
      return;
    }
    const targetQueryNumber = (submittedRegNumber || regInput)
      .replace(/[\s\-]+/g, '')
      .toUpperCase()
      .trim();
    if (!INDIAN_RC_REGEX.test(targetQueryNumber)) {
      setError('Enter a valid Indian registration number (e.g. DL3CAB1234 or 22BH4821AA).');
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
        'vehicle',
        targetQueryNumber,
        '',
      );
      if (existing) {
        navigate(`/payment/${existing.orderId}`);
        return;
      }

      const validated = await validateNewOrder({
        serviceType: 'vehicle',
        queryNumber: targetQueryNumber,
        dob: '',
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
        serviceType: 'vehicle',
        queryNumber: targetQueryNumber,
        dob: '',
        amount: resolvedAmount,
        mode: validated.mode || 'production',
        accountRole: resolvedRole,
        partnerId: resolvedPartnerId,
      });

      navigate(`/payment/${validated.orderId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create verification order.');
    } finally {
      setCreatingOrder(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch(regInput);
  };

  const breadcrumbItems = useMemo(
    () => [
      { name: 'Home', path: '/' },
      { name: 'RC Verification & Download', path: '/vehicle-check' },
    ],
    [],
  );

  const breadcrumbJsonLd = useMemo(() => {
    const origin = getCanonicalOrigin(seoSettings.siteUrlOverride);
    return [
      buildWebPageSchema(origin, {
        path: '/vehicle-check',
        title: 'RC Download & Vehicle Registration Check Online | VahanJankari',
        description:
          'Enter any Indian vehicle number to view a free masked RC preview including RTO, fuel type, insurance status, and unlock a downloadable RC PDF summary online.',
      }),
      buildBreadcrumbSchema(origin, breadcrumbItems),
    ];
  }, [breadcrumbItems, seoSettings.siteUrlOverride]);

  return (
    <PageTransition className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <SeoHead pageKey="vehicle-check" jsonLd={breadcrumbJsonLd} />
      <Breadcrumbs items={breadcrumbItems} />

      <div className="mb-8">
        <div className="flex flex-wrap items-center gap-2 mb-1.5">
          <p className="text-xs font-semibold text-royal-600 dark:text-blue-400">
            RC Download · Free Masked Preview · ₹{activePrice} Full PDF Report
          </p>
          {isApprovedPartner && partnerProfile && (
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
              Partner Rate · {partnerProfile.partnerId}
              {normalPrice > activePrice ? ` · Save ₹${normalPrice - activePrice}` : ''}
            </span>
          )}
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink dark:text-white tracking-tight">
          {t.vehicle.title}
        </h1>
        <p className="text-sm text-muted dark:text-slate-300 mt-2 max-w-2xl leading-relaxed">
          {t.vehicle.subtitle}
        </p>
        {isSuspendedPartner && (
          <div className="mt-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3.5 text-xs text-red-800 dark:text-red-300 flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Partner Account Suspended:</strong> Partner RC pricing and downloads are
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
          <div>
            <label
              htmlFor="rc-number"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {t.vehicle.inputLabel}
            </label>
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="rc-number"
                  type="text"
                  value={regInput}
                  onChange={(e) => setRegInput(e.target.value.toUpperCase())}
                  placeholder={t.vehicle.placeholder}
                  className="vj-input w-full pl-10 pr-4 py-3 text-base font-mono uppercase tracking-wider"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={loading || creatingOrder}
                className="btn-press px-6 py-3 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {loading || creatingOrder
                  ? t.common.loading
                  : user && user.emailVerified && paymentRequiredLimit
                    ? `Pay ₹${activePrice} & Download Report`
                    : t.vehicle.button}
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
              <p className="text-xs text-muted dark:text-slate-400">
                Enter your Indian RTO registration number without spaces (e.g. DL3CAB1234 or 22BH4821AA).
              </p>
              {quota && (
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums">
                  {quota.actorType === 'guest'
                    ? `Free checks remaining: ${quota.guestRemaining} of ${quota.guestLimit}`
                    : quota.userRemaining > 0
                      ? `Account free check remaining: ${quota.userRemaining} of ${quota.userLimit}`
                      : `Free check used · Full report: ₹${activePrice}`}
                </p>
              )}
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
                  Enter the vehicle registration number above and proceed directly to secure Cashfree checkout. Your full PDF report unlocks automatically after payment confirmation.
                </p>
              </div>
            </div>
            <div className="pl-6">
              <button
                type="button"
                disabled={creatingOrder || isSuspendedPartner}
                onClick={() => void startDirectPaidOrder(regInput || submittedRegNumber)}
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
            <span className="leading-relaxed">{error}</span>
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

      {/* Free Masked Preview Result */}
      {preview && !loading && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 surface-card overflow-hidden">
            <div className="px-6 py-4 bg-navy-900 text-white flex items-center justify-between gap-4 border-b border-navy-800">
              <div>
                <p className="text-xs text-slate-300">{t.vehicle.previewTitle}</p>
                <h2 className="text-lg font-mono font-bold tracking-wider mt-0.5">
                  {preview.registrationNumber}
                </h2>
              </div>
              <div className="text-right text-xs">
                <div className="font-semibold text-emerald-300">
                  Status: {preview.registrationStatus}
                </div>
                <div className="text-slate-300 mt-0.5">
                  {cachedHit ? 'Verified Record (Cached)' : 'Live VahanJankari Verification'}
                </div>
              </div>
            </div>

            <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {[
                ['Manufacturer', preview.manufacturer],
                ['Model', preview.model],
                ['Vehicle Class', preview.vehicleClass],
                ['Fuel Type', preview.fuelType],
                ['Registration Year', preview.registrationYear],
                ['Registering Authority (RTO)', preview.rtoName],
                ['Insurance Status', preview.insuranceStatus],
                ['PUC Status', preview.pucStatus],
                ['Permitted Owner (Masked)', preview.maskedOwnerName],
                ['Chassis Number (Masked)', preview.maskedChassis],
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

          {/* Full Report Unlock Panel */}
          <div className="lg:col-span-5 surface-card p-6 space-y-5">
            <div>
              <p className="text-xs font-medium text-muted dark:text-slate-400">
                {isApprovedPartner ? 'Approved Partner Price (One-Time UPI)' : 'One-Time UPI Payment'}
              </p>
              <div className="flex items-baseline justify-between mt-1">
                <h3 className="font-display text-lg font-bold text-ink dark:text-white">
                  {t.vehicle.lockedHeading}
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
                <span>Printable RC PDF document is ready to unlock after payment verification.</span>
              </div>
            )}

            {(() => {
              const safeLockedFields = Array.isArray(preview.lockedFields) ? preview.lockedFields : [];
              if (safeLockedFields.length === 0) return null;
              return (
                <ul className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300 border-y border-hairline dark:border-slate-800 py-4">
                  {safeLockedFields.map((field) => (
                    <li key={field} className="flex items-start gap-2.5">
                      <Lock className="w-4 h-4 text-royal-600 dark:text-blue-400 shrink-0 mt-0.5" />
                      <span>{String(field).replace(/\bway\s*2\s*api\b|\bkwik\s*api\b/gi, 'VahanJankari')}</span>
                    </li>
                  ))}
                </ul>
              );
            })()}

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
                  : `${t.vehicle.unlockCta} — ₹${activePrice}`}
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-hairline dark:border-slate-700 flex items-start gap-2.5 text-xs text-muted dark:text-slate-300 leading-relaxed">
              <ShieldAlert className="w-4 h-4 text-navy-900 dark:text-blue-400 shrink-0 mt-0.5" />
              <span>
                Pay securely via Cashfree (UPI, QR Code, or other available methods). Reports
                unlock automatically after server payment verification. Third-party informational
                report only.
              </span>
            </div>

            <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Duplicate active orders for the same vehicle are automatically prevented.</span>
            </div>
          </div>
        </div>
      )}

      {/* Helpful RC Resources Internal Links */}
      <section className="mt-10 pt-8 border-t border-hairline dark:border-slate-800">
        <h2 className="font-display text-base font-bold text-ink dark:text-white mb-3">
          Helpful Vehicle RC &amp; RTO Guides
        </h2>
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs font-semibold text-royal-600 dark:text-blue-400">
          <Link to="/rc-verification-online" className="hover:underline">
            RC Verification Online Guide
          </Link>
          <Link to="/rc-status-check-guide" className="hover:underline">
            RC Status Check Step-by-Step
          </Link>
          <Link to="/rto-code-list-india" className="hover:underline">
            All-India RTO Code Directory
          </Link>
          <Link to="/vehicle-registration-information" className="hover:underline">
            Vehicle Registration &amp; BH Series Info
          </Link>
        </div>
      </section>
    </PageTransition>
  );
}

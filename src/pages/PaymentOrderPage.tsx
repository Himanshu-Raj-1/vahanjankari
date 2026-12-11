import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { SeoHead } from '../components/SeoHead';
import { CashfreeCheckoutCard } from '../components/CashfreeCheckoutCard';
import { PageTransition, StatusLabel } from '../components/ui/MotionPrimitives';
import {
  buildFirestoreRefFromCashfree,
  downloadReportPdf,
  fetchCashfreeOrderStatus,
  incrementCashfreeReportDownload,
  markCashfreeFirestoreSynced,
  unlockCashfreeVerifiedReport,
  type CashfreeOrderDto,
  type CashfreePurposeDto,
  type CashfreeTransactionDto,
  type CashfreeUnlockedReportDto,
} from '../lib/apiClient';
import {
  getOrderById,
  getReportById,
  getUserPayments,
  incrementReportDownload,
  submitUtrForOrder,
  type OrderDoc,
  type ReportDoc,
} from '../lib/firestoreService';

function getCashfreePurposeForOrder(serviceType: OrderDoc['serviceType']): CashfreePurposeDto {
  if (serviceType === 'vehicle') return 'rc_report';
  if (serviceType === 'dl') return 'dl_report';
  if (serviceType === 'echallan') return 'echallan_report';
  return 'fastag_payment';
}

function getServiceLabel(serviceType: OrderDoc['serviceType']): string {
  if (serviceType === 'vehicle') return 'RC Download';
  if (serviceType === 'dl') return 'DL Download';
  if (serviceType === 'echallan') return 'eChallan PDF Report';
  return 'FASTag Check';
}

function getServiceRoute(serviceType: OrderDoc['serviceType']): string {
  if (serviceType === 'vehicle') return '/vehicle-check';
  if (serviceType === 'dl') return '/driving-licence';
  if (serviceType === 'echallan') return '/echallan';
  return '/fastag';
}

interface UnifiedUnlockedReport {
  source: 'cashfree_pg' | 'firestore_legacy';
  reportId: string;
  orderId: string;
  serviceType: OrderDoc['serviceType'];
  queryNumber: string;
  mode: 'demo' | 'production';
  reportData: Record<string, unknown>;
  downloadCount: number;
  generatedAtIso?: string;
}

function mapCashfreeReportToUnified(r: CashfreeUnlockedReportDto): UnifiedUnlockedReport {
  return {
    source: 'cashfree_pg',
    reportId: r.reportId,
    orderId: r.vahanOrderId,
    serviceType: r.serviceType,
    queryNumber: r.queryNumber,
    mode: r.mode,
    reportData: r.reportData,
    downloadCount: r.downloadCount,
    generatedAtIso: r.createdAtIso,
  };
}

function mapFirestoreReportToUnified(r: ReportDoc): UnifiedUnlockedReport {
  return {
    source: 'firestore_legacy',
    reportId: r.reportId,
    orderId: r.orderId,
    serviceType: r.serviceType,
    queryNumber: r.queryNumber,
    mode: r.mode,
    reportData: r.reportData,
    downloadCount: r.downloadCount,
    generatedAtIso: r.generatedAt?.toDate().toISOString(),
  };
}

export function PaymentOrderPage() {
  const { orderId } = useParams<{ orderId: string }>();
  const { user, profile, authReady, isAdmin, t, openAuthModal } = usePortal();

  const [order, setOrder] = useState<OrderDoc | null>(null);
  const [unlockedReport, setUnlockedReport] = useState<UnifiedUnlockedReport | null>(null);
  const [cashfreeOrder, setCashfreeOrder] = useState<CashfreeOrderDto | null>(null);
  const [cashfreeTx, setCashfreeTx] = useState<CashfreeTransactionDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [unlockingReport, setUnlockingReport] = useState(false);
  const [syncingFirestore, setSyncingFirestore] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const autoUnlockAttemptedRef = useRef<string>('');

  const triggerAutoUnlockReport = useCallback(async (ord: OrderDoc) => {
    setUnlockingReport(true);
    setUnlockError('');
    try {
      const res = await unlockCashfreeVerifiedReport(ord.orderId, {
        serviceType: ord.serviceType,
        queryNumber: ord.queryNumber,
        dob: ord.dob || '',
      });
      if (res.cashfreeOrder) {
        setCashfreeOrder(res.cashfreeOrder);
      }
      if (res.unlocked && res.report) {
        setUnlockedReport(mapCashfreeReportToUnified(res.report));
      } else {
        setUnlockError(
          res.message ||
            'Your payment is verified, but the verification report is still preparing. Click Retry Unlock below.',
        );
      }
    } catch (err) {
      setUnlockError(
        err instanceof Error
          ? err.message
          : 'Your Cashfree payment is verified, but fetching the report encountered a temporary error. Please click Retry Unlock.',
      );
    } finally {
      setUnlockingReport(false);
    }
  }, []);

  const loadOrderData = useCallback(async () => {
    if (!orderId || !user) return;
    setLoading(true);
    setError('');
    try {
      const [ord, cfStatus] = await Promise.all([
        getOrderById(orderId),
        fetchCashfreeOrderStatus(orderId).catch(() => ({
          found: false,
          order: null,
          latestTransaction: null,
          unlockedReport: null,
        })),
      ]);

      if (!ord) {
        setError('Order not found or you do not have permission to view it.');
        setOrder(null);
        return;
      }
      setOrder(ord);
      if (cfStatus.found) {
        setCashfreeOrder(cfStatus.order);
        setCashfreeTx(cfStatus.latestTransaction);
      }

      if (cfStatus.unlockedReport) {
        setUnlockedReport(mapCashfreeReportToUnified(cfStatus.unlockedReport));
        return;
      }

      if (ord.status === 'approved' && ord.reportId) {
        const rep = await getReportById(ord.reportId);
        setUnlockedReport(rep ? mapFirestoreReportToUnified(rep) : null);
        return;
      }

      setUnlockedReport(null);

      // If Cashfree already verified PAID server-side, immediately auto-unlock report & PDF
      if (
        cfStatus.order?.paymentStatus === 'PAID' &&
        autoUnlockAttemptedRef.current !== ord.orderId
      ) {
        autoUnlockAttemptedRef.current = ord.orderId;
        void triggerAutoUnlockReport(ord);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load order details.');
    } finally {
      setLoading(false);
    }
  }, [orderId, user, triggerAutoUnlockReport]);

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setLoading(false);
      return;
    }
    void loadOrderData();
  }, [authReady, user, loadOrderData]);

  /**
   * Called strictly AFTER backend Cashfree verification confirms PAID.
   * 1. Records the rule-compliant payment reference in Firestore (background ledger continuity).
   * 2. Immediately calls the backend auto-unlock API so the verified report & PDF download
   *    unlock right away without waiting for Admin approval.
   */
  const handleCashfreeVerified = useCallback(
    async (cfOrder: CashfreeOrderDto, cfTx: CashfreeTransactionDto | null) => {
      setCashfreeOrder(cfOrder);
      setCashfreeTx(cfTx);
      if (!order || !user) return;

      // Sync Firestore ledger entry in parallel if still awaiting_payment
      const syncPromise = (async () => {
        if (order.status !== 'awaiting_payment') return;
        setSyncingFirestore(true);
        try {
          const refCode = buildFirestoreRefFromCashfree(cfOrder, cfTx);
          const firestorePaymentId = `CFPAY-${cfOrder.cashfreeOrderId}`.slice(0, 48);
          const existingPayments = await getUserPayments(order.userId);

          const alreadySubmitted = existingPayments.find(
            (p) => p.orderId === order.orderId && p.utr.toUpperCase() === refCode,
          );

          if (!alreadySubmitted) {
            await submitUtrForOrder({
              order,
              paymentId: firestorePaymentId,
              utr: refCode,
              upiIdUsed: `cashfree-${cfOrder.environment.toLowerCase()}`,
              screenshotUrl: '',
              actorEmail: user.email || user.uid,
              existingPayments,
            });
          }

          const syncRes = await markCashfreeFirestoreSynced(order.orderId, {
            cashfreeOrderId: cfOrder.cashfreeOrderId,
            firestorePaymentId: alreadySubmitted?.paymentId || firestorePaymentId,
          }).catch(() => null);

          if (syncRes?.order) {
            setCashfreeOrder(syncRes.order);
          }

          setOrder((prev) =>
            prev
              ? {
                  ...prev,
                  utr: refCode,
                  status: 'payment_pending',
                }
              : prev,
          );
        } catch {
          // Do not block instant report unlock if background Firestore sync hits a transient error
        } finally {
          setSyncingFirestore(false);
        }
      })();

      autoUnlockAttemptedRef.current = order.orderId;
      await Promise.all([syncPromise, triggerAutoUnlockReport(order)]);
    },
    [order, user, triggerAutoUnlockReport],
  );

  const handleDownloadPdf = async () => {
    if (!order || !unlockedReport) return;
    setDownloadingPdf(true);
    setError('');
    try {
      await downloadReportPdf({
        reportId: unlockedReport.reportId,
        orderId: order.orderId,
        serviceType: unlockedReport.serviceType,
        queryNumber: unlockedReport.queryNumber,
        mode: unlockedReport.mode,
        utr: cashfreeTx?.cfPaymentId || order.utr || unlockedReport.reportId,
        generatedAtIso: unlockedReport.generatedAtIso,
        reportData: unlockedReport.reportData,
      });

      if (unlockedReport.source === 'cashfree_pg') {
        const res = await incrementCashfreeReportDownload(unlockedReport.reportId).catch(() => null);
        if (res?.report) {
          setUnlockedReport(mapCashfreeReportToUnified(res.report));
        } else {
          setUnlockedReport((prev) =>
            prev ? { ...prev, downloadCount: prev.downloadCount + 1 } : prev,
          );
        }
      } else {
        await incrementReportDownload(unlockedReport.reportId, unlockedReport.downloadCount).catch(
          () => {},
        );
        await loadOrderData();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF download failed.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  if (!authReady || loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-14 text-center text-sm text-slate-600 dark:text-slate-400">
        <SeoHead pageKey="payment" noindex />
        Loading order checkout workspace...
      </div>
    );
  }

  if (!user) {
    return (
      <PageTransition className="max-w-lg mx-auto px-4 py-16 text-center">
        <SeoHead pageKey="payment" noindex />
        <div className="surface-card p-8">
          <h1 className="font-display text-xl font-bold text-ink dark:text-white mb-2">
            Sign in to view your order
          </h1>
          <p className="text-sm text-muted dark:text-slate-300 mb-6">
            Orders and payment records are strictly private to the account that created them.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal('Sign in to access your verification order.')}
            className="btn-press px-6 py-2.5 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 rounded-lg transition-colors"
          >
            {t.nav.signIn}
          </button>
        </div>
      </PageTransition>
    );
  }

  if (!order) {
    return (
      <PageTransition className="max-w-lg mx-auto px-4 py-16 text-center">
        <SeoHead pageKey="payment" noindex />
        <div className="surface-card p-8 space-y-4">
          <AlertCircle className="w-8 h-8 text-red-600 dark:text-red-400 mx-auto" />
          <p className="text-sm text-slate-700 dark:text-slate-300">{error || 'Order not found.'}</p>
          <Link
            to="/dashboard"
            className="btn-press inline-block px-6 py-2.5 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 rounded-lg transition-colors"
          >
            Go to Dashboard
          </Link>
        </div>
      </PageTransition>
    );
  }

  const isCashfreeVerified =
    cashfreeOrder?.paymentStatus === 'PAID' ||
    cashfreeOrder?.paymentStatus === 'PAYMENT_RECEIVED';

  const isReportUnlocked = Boolean(unlockedReport);
  const displayStatusLabel = isReportUnlocked
    ? 'Verified & Unlocked'
    : isCashfreeVerified
      ? 'Payment Verified'
      : order.status.replace('_', ' ');

  const orderTone =
    isReportUnlocked || order.status === 'approved' || isCashfreeVerified
      ? 'success'
      : order.status === 'rejected'
        ? 'danger'
        : 'warning';

  return (
    <PageTransition className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <SeoHead pageKey="payment" noindex />
      {/* Header & Order Meta */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-hairline dark:border-slate-800 pb-6">
        <div>
          <p className="text-xs font-mono text-muted dark:text-slate-400">
            Order ID: {order.orderId} · {getServiceLabel(order.serviceType)} ·{' '}
            {order.mode === 'demo' ? 'Sandbox Demo' : 'Production'}
          </p>
          <h1 className="font-display text-2xl font-bold text-ink dark:text-white mt-1">
            Order Checkout &amp; Report Status
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void loadOrderData()}
            className="btn-press inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-ink dark:text-slate-200 bg-white dark:bg-slate-900 border border-hairline dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh Status
          </button>
          <Link
            to="/dashboard"
            className="px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
          >
            My Dashboard
          </Link>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 flex items-start gap-2.5 text-xs text-red-800 dark:text-red-300">
          <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Order Summary Strip */}
      <div className="surface-card p-6 grid grid-cols-2 sm:grid-cols-4 gap-6 text-sm">
        <div>
          <div className="text-xs text-muted dark:text-slate-400">Subject Number</div>
          <div className="font-mono font-bold text-ink dark:text-white mt-0.5">
            {order.queryNumber}
          </div>
        </div>
        <div>
          <div className="text-xs text-muted dark:text-slate-400">{t.payment.exactAmountLabel}</div>
          <div className="font-mono font-bold text-royal-600 dark:text-blue-400 tabular-nums mt-0.5">
            ₹{order.amount.toFixed(2)} INR
          </div>
        </div>
        <div>
          <div className="text-xs text-muted dark:text-slate-400">Order Status</div>
          <div className="mt-1">
            <StatusLabel tone={orderTone} label={displayStatusLabel} />
          </div>
        </div>
        <div>
          <div className="text-xs text-muted dark:text-slate-400">Payment Reference</div>
          <div className="font-mono font-medium text-ink dark:text-slate-200 mt-0.5 break-all">
            {cashfreeTx?.cfPaymentId || order.utr || 'Awaiting Cashfree Payment'}
          </div>
        </div>
      </div>

      {/* STATE 1: Awaiting Cashfree Payment (Opens Cashfree payment modal automatically) */}
      {!isReportUnlocked && !isCashfreeVerified && order.status === 'awaiting_payment' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7">
            <CashfreeCheckoutCard
              vahanOrderId={order.orderId}
              purpose={getCashfreePurposeForOrder(order.serviceType)}
              expectedAmountHint={order.amount}
              customerName={profile?.displayName || user.displayName || ''}
              customerPhone={order.userPhone || profile?.phoneNumber || ''}
              partnerId={order.partnerId || undefined}
              description={`${getServiceLabel(order.serviceType)} ${order.queryNumber}`}
              autoLaunch
              firestoreSyncing={syncingFirestore || unlockingReport}
              firestoreSubmitted={isReportUnlocked}
              onServerVerified={handleCashfreeVerified}
            />
          </div>

          <div className="lg:col-span-5 surface-card p-6 space-y-4">
            <h2 className="font-display text-base font-bold text-ink dark:text-white flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-royal-600 dark:text-blue-400" />
              Instant Automated Verification
            </h2>
            <ol className="space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed list-decimal list-inside">
              <li>
                Complete payment in the <strong className="text-ink dark:text-white">Cashfree Payment</strong>{' '}
                window via UPI, Card, Net Banking, or Wallet (if closed early, click Retry on the left).
              </li>
              <li>
                VahanJankari immediately verifies your exact INR amount and Cashfree Payment ID
                directly with Cashfree servers — no manual UTR or screenshot upload needed.
              </li>
              <li>
                As soon as payment is verified, your full{' '}
                <strong className="text-ink dark:text-white">{getServiceLabel(order.serviceType)}</strong>{' '}
                and PDF download unlock automatically right here with zero waiting.
              </li>
            </ol>
          </div>
        </div>
      )}

      {/* STATE 2A: Cashfree Payment Verified — Automatically Fetching / Unlocking Report */}
      {!isReportUnlocked && isCashfreeVerified && (
        <div className="surface-card p-8 text-center max-w-2xl mx-auto space-y-5">
          <div className="w-12 h-12 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center mx-auto">
            {unlockingReport ? (
              <Loader2 className="w-6 h-6 animate-spin" />
            ) : (
              <CheckCircle2 className="w-6 h-6" />
            )}
          </div>
          <h2 className="font-display text-xl font-bold text-ink dark:text-white">
            {unlockingReport
              ? 'Cashfree Payment Verified — Unlocking Your Report & PDF...'
              : 'Cashfree Payment Verified — Ready to Unlock Report'}
          </h2>
          <p className="text-sm text-muted dark:text-slate-300 leading-relaxed">
            {unlockingReport
              ? 'Your Cashfree payment is confirmed on our server. We are automatically retrieving your full verified record and preparing your PDF download.'
              : 'Your payment is verified and saved securely. Click below to fetch and unlock your full verified report and PDF download immediately (no additional payment required).'}
          </p>

          {unlockError && (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-left flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-200 max-w-md mx-auto">
              <AlertCircle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>{unlockError}</span>
            </div>
          )}

          <div className="text-left bg-slate-50 dark:bg-slate-800 border border-hairline dark:border-slate-700 rounded-xl px-5 py-4 text-xs space-y-2 max-w-md mx-auto">
            <div className="flex justify-between gap-3">
              <span className="text-muted dark:text-slate-400">VahanJankari Order ID</span>
              <span className="font-mono font-semibold text-ink dark:text-white">{order.orderId}</span>
            </div>
            {cashfreeOrder && (
              <div className="flex justify-between gap-3">
                <span className="text-muted dark:text-slate-400">Cashfree Order ID</span>
                <span className="font-mono font-semibold text-ink dark:text-white">
                  {cashfreeOrder.cashfreeOrderId}
                </span>
              </div>
            )}
            <div className="flex justify-between gap-3">
              <span className="text-muted dark:text-slate-400">Payment Reference</span>
              <span className="font-mono font-semibold text-ink dark:text-white">
                {cashfreeTx?.cfPaymentId || order.utr}
              </span>
            </div>
            <div className="flex justify-between gap-3 pt-2 border-t border-hairline dark:border-slate-700">
              <span className="text-muted dark:text-slate-400">Gateway Verification</span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                Cashfree Verified ({cashfreeOrder?.environment})
              </span>
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={unlockingReport}
              onClick={() => void triggerAutoUnlockReport(order)}
              className="btn-press inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-lg transition-colors"
            >
              {unlockingReport ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Fetching Verified Report...
                </>
              ) : (
                <>
                  <RefreshCw className="w-4 h-4" />
                  Fetch &amp; Unlock Report Now
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* STATE 2B: Legacy Non-Cashfree Historical Order Pending Verification */}
      {!isReportUnlocked && !isCashfreeVerified && order.status === 'payment_pending' && (
        <div className="surface-card p-8 text-center max-w-2xl mx-auto space-y-5">
          <div className="w-12 h-12 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-accent-600 dark:text-amber-400 flex items-center justify-center mx-auto">
            <Clock className="w-6 h-6" />
          </div>
          <h2 className="font-display text-xl font-bold text-ink dark:text-white">
            {t.payment.pendingTitle}
          </h2>
          <p className="text-sm text-muted dark:text-slate-300 leading-relaxed">
            {t.payment.pendingDesc}
          </p>
          <div className="text-left bg-slate-50 dark:bg-slate-800 border border-hairline dark:border-slate-700 rounded-xl px-5 py-4 text-xs space-y-2 max-w-md mx-auto">
            <div className="flex justify-between gap-3">
              <span className="text-muted dark:text-slate-400">VahanJankari Order ID</span>
              <span className="font-mono font-semibold text-ink dark:text-white">{order.orderId}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-muted dark:text-slate-400">Payment Reference</span>
              <span className="font-mono font-semibold text-ink dark:text-white">{order.utr}</span>
            </div>
          </div>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void loadOrderData()}
              className="btn-press inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 rounded-lg transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              Check Approval Status
            </button>
            {isAdmin && (
              <Link
                to="/admin"
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-ink dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
              >
                Review in Admin Dashboard
              </Link>
            )}
          </div>
        </div>
      )}

      {/* STATE 3: Verified & Unlocked Full Report + Original PDF & VahanJankari Summary PDF Download */}
      {unlockedReport && (() => {
        const report = unlockedReport;
        const rawProviderPdf =
          typeof report.reportData.providerPdfUrl === 'string'
            ? report.reportData.providerPdfUrl.trim()
            : '';
        const safeProviderPdfUrl = /^https:\/\//i.test(rawProviderPdf) ? rawProviderPdf : '';
        const hiddenReportKeys = new Set([
          'providerPdfUrl',
          'providerRequestId',
          'providerCharged',
          'challansJson',
        ]);

        let unlockedChallans: Array<Record<string, unknown>> = [];
        if (report.serviceType === 'echallan' && typeof report.reportData.challansJson === 'string') {
          try {
            const parsed = JSON.parse(report.reportData.challansJson);
            if (Array.isArray(parsed)) unlockedChallans = parsed as Array<Record<string, unknown>>;
          } catch {
            unlockedChallans = [];
          }
        }

        return (
          <div className="space-y-6">
            <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-base font-bold text-emerald-950 dark:text-emerald-200">
                    {t.payment.approvedTitle}
                  </h2>
                  <p className="text-xs text-emerald-800 dark:text-emerald-300 mt-1">
                    {report.source === 'cashfree_pg'
                      ? 'Cashfree payment verified automatically on our server. Your full verification report and PDF downloads are unlocked and saved to your account.'
                      : t.payment.approvedDesc}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {safeProviderPdfUrl && (
                  <a
                    href={safeProviderPdfUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
                  >
                    <ExternalLink className="w-4 h-4" />
                    Download Original PDF
                  </a>
                )}
                <button
                  type="button"
                  disabled={downloadingPdf}
                  onClick={() => void handleDownloadPdf()}
                  className="btn-press inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-lg whitespace-nowrap transition-colors"
                >
                  <Download className="w-4 h-4" />
                  {downloadingPdf ? 'Generating PDF...' : t.common.downloadPdf}
                </button>
              </div>
            </div>

            <div className="surface-card overflow-hidden">
              <div className="px-6 py-4 bg-navy-900 text-white flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-slate-300">
                    Report Reference: {report.reportId} · {getServiceLabel(report.serviceType)}
                  </p>
                  <h3 className="text-lg font-mono font-bold mt-0.5">{report.queryNumber}</h3>
                </div>
                <div className="text-xs text-slate-300 tabular-nums">
                  Downloads: {report.downloadCount}
                </div>
              </div>

              <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {Object.entries(report.reportData)
                  .filter(([key]) => !hiddenReportKeys.has(key))
                  .map(([key, value]) => (
                    <div key={key} className="px-6 py-3.5 grid grid-cols-1 sm:grid-cols-12 gap-1">
                      <dt className="sm:col-span-4 text-xs font-medium text-slate-500 dark:text-slate-400 capitalize">
                        {key.replace(/([A-Z])/g, ' $1').trim()}
                      </dt>
                      <dd className="sm:col-span-8 font-medium text-navy-950 dark:text-slate-100 font-mono text-xs sm:text-sm break-words">
                        {value !== null && value !== undefined && String(value).trim() !== ''
                          ? String(value).replace(/\bway\s*2\s*api\b|\bkwik\s*api\b/gi, 'VahanJankari')
                          : 'Not Available'}
                      </dd>
                    </div>
                  ))}
              </dl>

              {/* Unlocked Multi-Challan Breakdown Table */}
              {report.serviceType === 'echallan' && unlockedChallans.length > 0 && (
                <div className="border-t border-slate-200 dark:border-slate-800">
                  <div className="px-6 py-3.5 bg-slate-50 dark:bg-slate-800/60 text-xs font-bold text-navy-950 dark:text-white">
                    Complete Unlocked eChallan Details ({unlockedChallans.length})
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {unlockedChallans.map((ch, idx) => {
                      const chPdf =
                        typeof ch.officialPdfUrl === 'string' && /^https:\/\//i.test(ch.officialPdfUrl)
                          ? ch.officialPdfUrl
                          : '';
                      return (
                        <div key={`${String(ch.challanNumber || idx)}-${idx}`} className="p-6 space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="font-mono font-bold text-sm text-navy-950 dark:text-white">
                              #{idx + 1} · {String(ch.challanNumber || 'Not Available')}
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="font-mono font-bold text-sm text-amber-700 dark:text-amber-400 tabular-nums">
                                ₹{Number(ch.amount || 0).toLocaleString('en-IN')}
                              </span>
                              <span className="font-semibold text-navy-900 dark:text-sky-400">
                                {String(ch.status || 'Pending')}
                              </span>
                            </div>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-600 dark:text-slate-300">
                            <div>
                              <span className="text-slate-400">Date:</span> {String(ch.challanDate || 'Not Available')}
                            </div>
                            <div>
                              <span className="text-slate-400">Violator / Owner:</span>{' '}
                              {String(ch.violatorName || 'Not Available')}
                            </div>
                            <div className="sm:col-span-2">
                              <span className="text-slate-400">Offense:</span> {String(ch.offense || 'Not Available')}
                            </div>
                            <div>
                              <span className="text-slate-400">Location / State:</span>{' '}
                              {String(ch.location || 'Not Available')} ({String(ch.state || 'IN')})
                            </div>
                            <div>
                              <span className="text-slate-400">Authority / Court:</span>{' '}
                              {String(ch.rtoOrAuthority || 'Not Available')} · {String(ch.courtName || 'N/A')}
                            </div>
                          </div>
                          {chPdf && (
                            <div className="pt-1">
                              <a
                                href={chPdf}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                Download Official Challan PDF
                              </a>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <strong className="text-navy-950 dark:text-white">
                  {report.serviceType === 'echallan'
                    ? 'Informational Report Only — Not a Challan Payment Receipt:'
                    : `${t.common.thirdPartyNoticeTitle}:`}
                </strong>{' '}
                {report.serviceType === 'echallan'
                  ? 'Your VahanJankari service fee covers eChallan record lookup and PDF reporting only. It does NOT pay any government traffic fine. Always settle pending fines only on official Parivahan / State Traffic Police portals.'
                  : t.common.thirdPartyNoticeBody}
              </div>
            </div>
          </div>
        );
      })()}

      {/* STATE 4: Rejected or Refunded */}
      {!isReportUnlocked && (order.status === 'rejected' || order.status === 'refunded') && (
        <div className="surface-card border-red-200 dark:border-red-900 p-8 max-w-2xl mx-auto text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-400 flex items-center justify-center mx-auto">
            <XCircle className="w-6 h-6" />
          </div>
          <h2 className="font-display text-xl font-bold text-ink dark:text-white">
            {order.status === 'refunded' ? 'Order Refunded' : t.payment.rejectedTitle}
          </h2>
          <p className="text-sm text-muted dark:text-slate-300">
            {order.adminNote || 'This payment order was rejected or refunded by the administrator.'}
          </p>
          <div className="pt-2 flex flex-wrap justify-center gap-3">
            <Link
              to={getServiceRoute(order.serviceType)}
              className="btn-press px-5 py-2.5 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 rounded-lg transition-colors"
            >
              Start a New Verification
            </Link>
            <Link
              to="/dashboard"
              className="px-5 py-2.5 text-sm font-semibold text-ink dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
            >
              Open Support in Dashboard
            </Link>
          </div>
        </div>
      )}
    </PageTransition>
  );
}

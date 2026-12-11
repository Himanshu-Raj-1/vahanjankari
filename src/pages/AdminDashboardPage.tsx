import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  CreditCard,
  Database,
  ExternalLink,
  FileText,
  Globe,
  Mail,
  Receipt,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import {
  adminExecuteBbpsPayment,
  adminFetchFullRecord,
  adminSyncBbpsFetchFeeStatus,
  adminUpdateRolePricingApi,
  adminUpdateServiceFees,
  checkBbpsStatus,
  fetchAdminApiHealth,
  type AdminHealthDiagnostics,
} from '../lib/apiClient';
import {
  adminApprovePaymentAndUnlockReport,
  adminListAuditLogs,
  adminListBbpsFetchOrders,
  adminListBbpsTransactions,
  adminListOrders,
  adminListPayments,
  adminListReports,
  adminListSearchHistory,
  adminListUsers,
  adminMarkRefunded,
  adminRecordBbpsPaymentResult,
  adminRecordBbpsStatusCheck,
  adminRefundBbpsTransaction,
  adminRejectBbpsTransaction,
  adminRejectPayment,
  adminUpdateBbpsFetchOrder,
  adminUpdateReportStatus,
  adminUpdateUserStatus,
  savePortalSettings,
  type AuditLogDoc,
  type BbpsFetchOrderDoc,
  type BbpsTransactionDoc,
  type OrderDoc,
  type PaymentDoc,
  type ReportDoc,
  type SearchHistoryDoc,
  type UserProfileDoc,
} from '../lib/firestoreService';
import { AdminBbpsCacheManager } from '../components/AdminBbpsCacheManager';
import { AdminCashfreeManager } from '../components/AdminCashfreeManager';
import { AdminPartnerManager } from '../components/AdminPartnerManager';
import { AdminSeoManager } from '../components/AdminSeoManager';
import { SeoHead } from '../components/SeoHead';
import {
  PageTransition,
  SkeletonTableRows,
  StatusLabel,
  type SemanticTone,
} from '../components/ui/MotionPrimitives';

type AdminTab =
  | 'cashfree'
  | 'payments'
  | 'bbps'
  | 'partners'
  | 'bbps_cache'
  | 'orders'
  | 'users'
  | 'reports'
  | 'settings'
  | 'seo'
  | 'health';

function fmtDate(ts: { toDate: () => Date } | null | undefined): string {
  if (!ts) return '—';
  try {
    return ts.toDate().toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

function formatServiceCode(serviceType: string): string {
  if (serviceType === 'vehicle') return 'RC';
  if (serviceType === 'dl') return 'DL';
  if (serviceType === 'echallan') return 'eChallan';
  if (serviceType === 'fastag') return 'FASTag';
  return serviceType.toUpperCase();
}

function statusToTone(status: string): SemanticTone {
  const s = status.toLowerCase();
  if (s === 'verified' || s === 'completed' || s === 'unlocked' || s === 'active' || s === 'success') {
    return 'success';
  }
  if (s === 'rejected' || s === 'failed' || s === 'suspended' || s === 'revoked' || s === 'error') {
    return 'danger';
  }
  if (s === 'pending_verification' || s === 'payment_pending' || s === 'pending' || s === 'refunded') {
    return 'warning';
  }
  return 'info';
}

const TAB_TITLES: Record<AdminTab, { title: string; subtitle: string }> = {
  cashfree: {
    title: 'Cashfree Payment Management',
    subtitle:
      'PostgreSQL-backed Cashfree transaction ledger, server verification, signed webhook logs, CSV export, and Admin reconciliation.',
  },
  payments: {
    title: 'Historical Legacy & Firestore Approval Queue',
    subtitle:
      'Review Firestore order approval queue to unlock RC/DL/eChallan PDF reports and access preserved historical pre-Cashfree payment records.',
  },
  bbps: {
    title: 'BBPS eChallan & FASTag Queue',
    subtitle: 'Reconcile customer payments and execute or check live BBPS transactions.',
  },
  partners: {
    title: 'Used Car Dealer Partner Panel',
    subtitle:
      'Verify partner registration payments (₹255 default), approve dealers, assign Partner IDs, manage suspensions, and answer partner tickets.',
  },
  bbps_cache: {
    title: 'FASTag & eChallan API Data',
    subtitle: 'Manage permanent Firestore-backed BBPS biller directory and manual OPID sync.',
  },
  orders: {
    title: 'Orders Ledger',
    subtitle: 'Complete audit log of customer RC, DL, eChallan, and FASTag orders.',
  },
  users: {
    title: 'Registered Users',
    subtitle: 'Inspect customer accounts, roles, and account access statuses.',
  },
  reports: {
    title: 'Unlocked Reports',
    subtitle: 'Manage customer report downloads and revoke or restore access.',
  },
  settings: {
    title: 'Pricing & Portal Settings',
    subtitle: 'Configure authoritative service pricing, role rates, and support desk details. Payments are handled exclusively via Cashfree.',
  },
  seo: {
    title: 'SEO & Blog Manager',
    subtitle: 'Edit page metadata, publish RTO guides, and monitor search indexing readiness.',
  },
  health: {
    title: 'API Health & Audit Logs',
    subtitle: 'Inspect upstream diagnostics, billing summaries, and immutable admin audit trails.',
  },
};

export function AdminDashboardPage() {
  const {
    user,
    authReady,
    isAdmin,
    portalSettings,
    refreshPortalSettings,
    openAuthModal,
  } = usePortal();

  const [tab, setTab] = useState<AdminTab>('cashfree');
  const [payFilter, setPayFilter] = useState<
    'all' | 'pending_verification' | 'verified' | 'rejected' | 'refunded'
  >('pending_verification');
  const [tableQuery, setTableQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [users, setUsers] = useState<UserProfileDoc[]>([]);
  const [orders, setOrders] = useState<OrderDoc[]>([]);
  const [payments, setPayments] = useState<PaymentDoc[]>([]);
  const [bbpsTxs, setBbpsTxs] = useState<BbpsTransactionDoc[]>([]);
  const [bbpsFetchOrders, setBbpsFetchOrders] = useState<BbpsFetchOrderDoc[]>([]);
  const [reports, setReports] = useState<ReportDoc[]>([]);
  const [searches, setSearches] = useState<SearchHistoryDoc[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogDoc[]>([]);
  const [health, setHealth] = useState<AdminHealthDiagnostics | null>(null);

  const [actionNotes, setActionNotes] = useState<Record<string, string>>({});
  const [confirmPricingChange, setConfirmPricingChange] = useState(false);
  const [settingsForm, setSettingsForm] = useState({
    reportPrice: portalSettings.reportPrice,
    partnerReportPrice: portalSettings.partnerReportPrice ?? 20,
    partnerRegistrationFee: portalSettings.partnerRegistrationFee ?? 255,
    fastagFetchingFee: portalSettings.fastagFetchingFee,
    fastagPaymentFee: portalSettings.fastagPaymentFee,
    echallanFetchingFee: portalSettings.echallanFetchingFee,
    echallanPaymentFee: portalSettings.echallanPaymentFee,
    echallanReportPrice: portalSettings.echallanReportPrice ?? 10,
    upiId: portalSettings.upiId,
    upiPayeeName: portalSettings.upiPayeeName,
    qrImageUrl: portalSettings.qrImageUrl,
    supportEmail: portalSettings.supportEmail,
    supportPhone: portalSettings.supportPhone,
    supportHours: portalSettings.supportHours,
  });

  useEffect(() => {
    setSettingsForm({
      reportPrice: portalSettings.reportPrice,
      partnerReportPrice: portalSettings.partnerReportPrice ?? 20,
      partnerRegistrationFee: portalSettings.partnerRegistrationFee ?? 255,
      fastagFetchingFee: portalSettings.fastagFetchingFee,
      fastagPaymentFee: portalSettings.fastagPaymentFee,
      echallanFetchingFee: portalSettings.echallanFetchingFee,
      echallanPaymentFee: portalSettings.echallanPaymentFee,
      echallanReportPrice: portalSettings.echallanReportPrice ?? 10,
      upiId: portalSettings.upiId,
      upiPayeeName: portalSettings.upiPayeeName,
      qrImageUrl: portalSettings.qrImageUrl,
      supportEmail: portalSettings.supportEmail,
      supportPhone: portalSettings.supportPhone,
      supportHours: portalSettings.supportHours,
    });
  }, [portalSettings]);

  const loadAdminData = useCallback(async () => {
    if (!user || !isAdmin) return;
    setLoading(true);
    setError('');
    try {
      const [u, o, p, b, f, r, s, a, h] = await Promise.all([
        adminListUsers(),
        adminListOrders(),
        adminListPayments(),
        adminListBbpsTransactions().catch(() => [] as BbpsTransactionDoc[]),
        adminListBbpsFetchOrders().catch(() => [] as BbpsFetchOrderDoc[]),
        adminListReports(),
        adminListSearchHistory(),
        adminListAuditLogs(),
        fetchAdminApiHealth().catch(() => null),
      ]);
      setUsers(u);
      setOrders(o);
      setPayments(p);
      setBbpsTxs(b);
      setBbpsFetchOrders(f);
      setReports(r);
      setSearches(s);
      setAuditLogs(a);
      setHealth(h);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin records.');
    } finally {
      setLoading(false);
    }
  }, [user, isAdmin]);

  useEffect(() => {
    if (!authReady) return;
    if (!user || !isAdmin) {
      setLoading(false);
      return;
    }
    void loadAdminData();
  }, [authReady, user, isAdmin, loadAdminData]);

  const handleApprove = async (payment: PaymentDoc) => {
    if (!user) return;
    const order = orders.find((o) => o.orderId === payment.orderId);
    if (!order) {
      setError(`Matching order ${payment.orderId} was not found.`);
      return;
    }

    setBusyId(payment.paymentId);
    setError('');
    setNotice('');
    try {
      // Server-side admin-only fetch of full unmasked VahanJankari record (uses server cache if fresh)
      const fullRes = await adminFetchFullRecord({
        serviceType: order.serviceType,
        queryNumber: order.queryNumber,
        dob: order.dob,
      });

      if (!fullRes.found || !fullRes.reportId || !fullRes.reportData) {
        setError(
          fullRes.providerStatus === 'PENDING'
            ? fullRes.message ||
                'VahanJankari verification is still PENDING. Please retry approval in 15–30 seconds.'
            : fullRes.message || 'Full record could not be fetched from VahanJankari.',
        );
        return;
      }

      await adminApprovePaymentAndUnlockReport({
        order,
        payment,
        reportId: fullRes.reportId,
        reportData: fullRes.reportData,
        mode: fullRes.mode || 'production',
        adminUid: user.uid,
        adminEmail: user.email || user.uid,
        adminNote: actionNotes[payment.paymentId] || '',
      });

      setNotice(
        `Verified UTR ${payment.utr} and unlocked report ${fullRes.reportId} for Order ${order.orderId}${fullRes.cached ? ' (reused cached VahanJankari result — no extra API credit charged)' : ''}.`,
      );
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to approve payment and unlock report.');
    } finally {
      setBusyId('');
    }
  };

  const handleReject = async (payment: PaymentDoc) => {
    if (!user) return;
    const order = orders.find((o) => o.orderId === payment.orderId);
    if (!order) return;

    setBusyId(payment.paymentId);
    setError('');
    setNotice('');
    try {
      await adminRejectPayment({
        order,
        payment,
        reason: actionNotes[payment.paymentId] || 'UTR did not match credited amount in UPI statement.',
        adminUid: user.uid,
        adminEmail: user.email || user.uid,
      });
      setNotice(`Rejected payment ${payment.paymentId} (UTR ${payment.utr}).`);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reject payment.');
    } finally {
      setBusyId('');
    }
  };

  const handleRefund = async (payment: PaymentDoc) => {
    if (!user) return;
    const order = orders.find((o) => o.orderId === payment.orderId);
    if (!order) return;

    const refundRef = (actionNotes[payment.paymentId] || '').trim();
    if (refundRef.length < 4) {
      setError('Enter a refund UTR / reference in the note field before marking as refunded.');
      return;
    }

    setBusyId(payment.paymentId);
    setError('');
    setNotice('');
    try {
      await adminMarkRefunded({
        order,
        payment,
        refundReference: refundRef,
        adminUid: user.uid,
        adminEmail: user.email || user.uid,
      });
      setNotice(`Logged refund ${refundRef} for Order ${order.orderId}.`);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark payment refunded.');
    } finally {
      setBusyId('');
    }
  };

  const handleExecuteBbpsTx = async (tx: BbpsTransactionDoc) => {
    if (!user) return;
    setBusyId(tx.txId);
    setError('');
    setNotice('');
    try {
      let parsedParams: Record<string, string> = {};
      try {
        parsedParams = JSON.parse(tx.paramsJson) as Record<string, string>;
      } catch {
        parsedParams = { number: tx.customerNumber };
      }

      const res = await adminExecuteBbpsPayment({
        serviceCategory: tx.serviceCategory,
        opid: tx.opid,
        amount: tx.original_bill_amount ?? tx.billAmount,
        params: parsedParams,
        referenceId: tx.referenceId,
        txId: tx.txId,
      });

      await adminRecordBbpsPaymentResult({
        txId: tx.txId,
        kwikOrderId: res.kwikOrderId,
        providerStatus: res.providerStatus,
        providerTxId: res.providerTxId,
        operatorRef: res.operatorRef,
        bbpsRefId: res.bbpsRefId,
        providerMessage: res.message,
        paymentResponse: res.rawResponse,
        adminUid: user.uid,
        adminEmail: user.email || user.uid,
        adminNote: actionNotes[tx.txId] || '',
        paymentServiceFee: tx.payment_service_fee ?? tx.serviceFee,
        fetchingFee: tx.fetching_fee || 0,
      });

      setNotice(
        `VahanJankari BBPS order ${res.kwikOrderId} executed (${res.environment.toUpperCase()}) -> Status: ${res.providerStatus}.`,
      );
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to execute VahanJankari BBPS payment.');
    } finally {
      setBusyId('');
    }
  };

  const handleCheckBbpsTxStatus = async (tx: BbpsTransactionDoc) => {
    if (!user || !tx.kwikOrderId) return;
    setBusyId(tx.txId);
    setError('');
    setNotice('');
    try {
      const res = await checkBbpsStatus({
        serviceCategory: tx.serviceCategory,
        orderId: tx.kwikOrderId,
      });
      await adminRecordBbpsStatusCheck({
        txId: tx.txId,
        providerStatus: res.providerStatus,
        providerTxId: res.providerTxId || tx.providerTxId,
        operatorRef: res.operatorRef || tx.operatorRef,
        bbpsRefId: res.bbpsRefId || tx.bbpsRefId,
        providerMessage: res.message,
        statusResponse: res.rawResponse,
        adminUid: user.uid,
        adminEmail: user.email || user.uid,
        paymentServiceFee: tx.payment_service_fee ?? tx.serviceFee,
        fetchingFee: tx.fetching_fee || 0,
      });
      setNotice(`VahanJankari BBPS status for ${tx.kwikOrderId}: ${res.providerStatus} — ${res.message}`);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify VahanJankari BBPS status.');
    } finally {
      setBusyId('');
    }
  };

  const handleRejectBbpsTx = async (tx: BbpsTransactionDoc) => {
    if (!user) return;
    setBusyId(tx.txId);
    setError('');
    setNotice('');
    try {
      await adminRejectBbpsTransaction({
        txId: tx.txId,
        reason: actionNotes[tx.txId] || 'UPI UTR could not be verified in merchant statement.',
        adminUid: user.uid,
        adminEmail: user.email || user.uid,
      });
      setNotice(`Rejected BBPS payment ${tx.txId}.`);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reject BBPS transaction.');
    } finally {
      setBusyId('');
    }
  };

  const handleRefundBbpsTx = async (tx: BbpsTransactionDoc) => {
    if (!user) return;
    const refundRef = (actionNotes[tx.txId] || '').trim();
    if (refundRef.length < 4) {
      setError('Enter a refund UTR / reference in the note field before logging a BBPS refund.');
      return;
    }
    setBusyId(tx.txId);
    setError('');
    setNotice('');
    try {
      await adminRefundBbpsTransaction({
        txId: tx.txId,
        refundReference: refundRef,
        adminNote: `Refunded via ${refundRef}`,
        adminUid: user.uid,
        adminEmail: user.email || user.uid,
      });
      setNotice(`Marked BBPS transaction ${tx.txId} as refunded (Ref: ${refundRef}).`);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not mark BBPS transaction refunded.');
    } finally {
      setBusyId('');
    }
  };

  const handleUpdateFetchOrder = async (
    fo: BbpsFetchOrderDoc,
    nextStatus: 'verified' | 'rejected' | 'refunded',
  ) => {
    if (!user) return;
    const note = (actionNotes[fo.fetchOrderId] || '').trim();
    if (nextStatus === 'refunded' && note.length < 4) {
      setError('Enter a refund UTR / reference in the note field before marking a fetching fee refunded.');
      return;
    }
    setBusyId(fo.fetchOrderId);
    setError('');
    setNotice('');
    try {
      await adminSyncBbpsFetchFeeStatus({
        fetchOrderId: fo.fetchOrderId,
        status: nextStatus,
        refundReference: nextStatus === 'refunded' ? note : '',
        fallbackRecord: {
          userId: fo.userId,
          serviceCategory: fo.serviceCategory,
          opid: fo.opid,
          customerNumber: fo.customerNumber,
          fetching_fee: fo.fetching_fee,
          utr: fo.utr,
        },
      });
      await adminUpdateBbpsFetchOrder({
        fetchOrderId: fo.fetchOrderId,
        status: nextStatus,
        adminNote:
          note ||
          (nextStatus === 'verified'
            ? 'Fetching fee UTR verified'
            : nextStatus === 'rejected'
              ? 'Fetching fee UTR could not be verified'
              : `Refunded ${note}`),
        refundReference: nextStatus === 'refunded' ? note : '',
        adminUid: user.uid,
        adminEmail: user.email || user.uid,
      });
      setNotice(
        `Fetching fee order ${fo.fetchOrderId} (₹${fo.fetching_fee}) marked ${nextStatus.toUpperCase()}.`,
      );
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update fetching fee order.');
    } finally {
      setBusyId('');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError('');
    setNotice('');

    const pricingChanged =
      Number(settingsForm.reportPrice) !== portalSettings.reportPrice ||
      Number(settingsForm.partnerReportPrice) !== (portalSettings.partnerReportPrice ?? 20) ||
      Number(settingsForm.partnerRegistrationFee) !== (portalSettings.partnerRegistrationFee ?? 255);

    if (pricingChanged && !confirmPricingChange) {
      setError(
        'Please tick the pricing change confirmation box before updating Normal User or Partner pricing.',
      );
      return;
    }

    setBusyId('settings');
    try {
      const reportPrice = Math.max(1, Number(settingsForm.reportPrice) || 40);
      const partnerReportPrice = Math.max(1, Number(settingsForm.partnerReportPrice) || 20);
      const partnerRegistrationFee = Math.max(
        1,
        Number(settingsForm.partnerRegistrationFee) || 255,
      );
      const fastagFetchingFee = Math.max(0, Number(settingsForm.fastagFetchingFee) || 0);
      const fastagPaymentFee = Math.max(0, Number(settingsForm.fastagPaymentFee) || 0);
      const echallanFetchingFee = Math.max(0, Number(settingsForm.echallanFetchingFee) || 0);
      const echallanPaymentFee = Math.max(0, Number(settingsForm.echallanPaymentFee) || 0);
      const echallanReportPrice = Math.max(1, Number(settingsForm.echallanReportPrice) || 10);

      // Keep server-side authoritative service fee config, role pricing, AND Firestore portalSettings strictly synchronized
      await Promise.all([
        adminUpdateServiceFees({
          fastagFetchingFee,
          fastagPaymentFee,
          echallanFetchingFee,
          echallanPaymentFee,
          echallanReportPrice,
        }),
        adminUpdateRolePricingApi({
          normalReportPrice: reportPrice,
          partnerReportPrice,
          partnerRegistrationFee,
        }),
      ]);

      await savePortalSettings(
        {
          ...settingsForm,
          reportPrice,
          partnerReportPrice,
          partnerRegistrationFee,
          fastagFetchingFee,
          fastagPaymentFee,
          echallanFetchingFee,
          echallanPaymentFee,
          echallanReportPrice,
          updatedBy: user.uid,
        },
        user.uid,
        user.email || user.uid,
      );
      await refreshPortalSettings();
      setConfirmPricingChange(false);
      setNotice(
        `Saved role pricing (Normal ₹${reportPrice} · Partner ₹${partnerReportPrice} · Reg ₹${partnerRegistrationFee} · eChallan Report ₹${echallanReportPrice}), UPI QR, and BBPS service fees.`,
      );
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save portal settings.');
    } finally {
      setBusyId('');
    }
  };

  const verifiedRevenue = useMemo(
    () =>
      payments
        .filter((p) => p.status === 'verified')
        .reduce((sum, p) => sum + (p.amount || 0), 0),
    [payments],
  );

  const pendingCount = useMemo(
    () => payments.filter((p) => p.status === 'pending_verification').length,
    [payments],
  );

  const pendingBbpsCount = useMemo(
    () =>
      bbpsTxs.filter(
        (t) => t.portalPaymentStatus === 'payment_pending' || t.providerStatus === 'PENDING',
      ).length +
      bbpsFetchOrders.filter((f) => f.status === 'payment_pending').length,
    [bbpsTxs, bbpsFetchOrders],
  );

  const bbpsFeeMetrics = useMemo(() => {
    const fetchFeesCollected = bbpsFetchOrders
      .filter((f) => f.status === 'verified')
      .reduce((sum, f) => sum + (f.fetching_fee || 0), 0);
    const paymentFeesCollected = bbpsTxs
      .filter((t) => t.portalPaymentStatus === 'payment_verified' && t.providerStatus === 'SUCCESS')
      .reduce((sum, t) => sum + (t.payment_service_fee ?? t.serviceFee ?? 0), 0);
    const pendingFetchCount = bbpsFetchOrders.filter((f) => f.status === 'payment_pending').length;
    const refundedCount =
      bbpsTxs.filter((t) => t.portalPaymentStatus === 'refunded').length +
      bbpsFetchOrders.filter((f) => f.status === 'refunded').length;
    return { fetchFeesCollected, paymentFeesCollected, pendingFetchCount, refundedCount };
  }, [bbpsFetchOrders, bbpsTxs]);

  const filteredPayments = useMemo(
    () => (payFilter === 'all' ? payments : payments.filter((p) => p.status === payFilter)),
    [payments, payFilter],
  );

  const normalizedQuery = tableQuery.trim().toLowerCase();

  const filteredOrders = useMemo(() => {
    if (!normalizedQuery) return orders;
    return orders.filter(
      (ord) =>
        ord.orderId.toLowerCase().includes(normalizedQuery) ||
        ord.queryNumber.toLowerCase().includes(normalizedQuery) ||
        (ord.userEmail || '').toLowerCase().includes(normalizedQuery) ||
        (ord.utr || '').toLowerCase().includes(normalizedQuery) ||
        (ord.partnerId || '').toLowerCase().includes(normalizedQuery) ||
        (ord.accountRole || '').toLowerCase().includes(normalizedQuery) ||
        ord.serviceType.toLowerCase().includes(normalizedQuery),
    );
  }, [orders, normalizedQuery]);

  const filteredUsers = useMemo(() => {
    if (!normalizedQuery) return users;
    return users.filter(
      (u) =>
        (u.displayName || '').toLowerCase().includes(normalizedQuery) ||
        (u.email || '').toLowerCase().includes(normalizedQuery) ||
        (u.phoneNumber || '').toLowerCase().includes(normalizedQuery) ||
        u.uid.toLowerCase().includes(normalizedQuery),
    );
  }, [users, normalizedQuery]);

  const filteredReports = useMemo(() => {
    if (!normalizedQuery) return reports;
    return reports.filter(
      (rep) =>
        rep.reportId.toLowerCase().includes(normalizedQuery) ||
        rep.orderId.toLowerCase().includes(normalizedQuery) ||
        rep.queryNumber.toLowerCase().includes(normalizedQuery) ||
        rep.serviceType.toLowerCase().includes(normalizedQuery),
    );
  }, [reports, normalizedQuery]);

  // Live computed operational breakdown (strictly derived from real Firestore records)
  const liveBreakdown = useMemo(() => {
    const totalPay = payments.length;
    const verifiedPay = payments.filter((p) => p.status === 'verified').length;
    const pendingPay = payments.filter((p) => p.status === 'pending_verification').length;
    const rejectedPay = payments.filter((p) => p.status === 'rejected').length;
    const refundedPay = payments.filter((p) => p.status === 'refunded').length;

    const rcOrders = orders.filter((o) => o.serviceType === 'vehicle').length;
    const dlOrders = orders.filter((o) => o.serviceType === 'dl').length;
    const echallanCount =
      orders.filter((o) => o.serviceType === 'echallan').length +
      bbpsTxs.filter((t) => t.serviceCategory === 'echallan').length;
    const fastagCount =
      orders.filter((o) => o.serviceType === 'fastag').length +
      bbpsTxs.filter((t) => t.serviceCategory === 'fastag').length;
    const totalServices = rcOrders + dlOrders + echallanCount + fastagCount;

    return {
      totalPay,
      verifiedPay,
      pendingPay,
      rejectedPay,
      refundedPay,
      rcOrders,
      dlOrders,
      echallanCount,
      fastagCount,
      totalServices,
    };
  }, [payments, orders, bbpsTxs]);

  if (!authReady) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-16 text-center text-sm text-slate-600 dark:text-slate-400">
        Verifying admin session...
      </div>
    );
  }

  if (!user || !isAdmin) {
    return (
      <PageTransition className="max-w-lg mx-auto px-4 py-16 text-center">
        <SeoHead pageKey="admin" noindex />
        <div className="surface-card p-8 sm:p-10 space-y-5">
          <div className="w-12 h-12 rounded-xl bg-navy-900 text-white flex items-center justify-center mx-auto">
            <ShieldCheck className="w-6 h-6 text-accent-500" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-xl font-bold text-ink dark:text-white">
              Admin Access Required
            </h1>
            <p className="text-sm text-muted dark:text-slate-400 leading-relaxed">
              This console is restricted to server-verified portal administrators. Sign in with the
              authorized administrator email or Google account to manage UTR verifications, pricing,
              and UPI QR settings.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openAuthModal('Sign in with your administrator account.')}
            className="btn-press px-6 py-2.5 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 rounded-lg transition-colors"
          >
            Administrator Sign In
          </button>
        </div>
      </PageTransition>
    );
  }

  const sidebarGroups: Array<{
    heading: string;
    items: Array<{
      id: AdminTab;
      label: string;
      icon: React.ReactNode;
      count?: number;
      highlight?: boolean;
    }>;
  }> = [
    {
      heading: 'Payments & Verification',
      items: [
        {
          id: 'cashfree',
          label: 'Cashfree Payments',
          icon: <CreditCard className="w-4 h-4" />,
        },
        {
          id: 'payments',
          label: 'Legacy & Approval Queue',
          icon: <Wallet className="w-4 h-4" />,
          count: pendingCount,
          highlight: pendingCount > 0,
        },
        {
          id: 'bbps',
          label: 'BBPS Transactions',
          icon: <Receipt className="w-4 h-4" />,
          count: pendingBbpsCount,
          highlight: pendingBbpsCount > 0,
        },
      ],
    },
    {
      heading: 'Partner Program',
      items: [
        {
          id: 'partners',
          label: 'Dealer Partners',
          icon: <ShieldCheck className="w-4 h-4" />,
        },
      ],
    },
    {
      heading: 'BBPS Operations',
      items: [
        {
          id: 'bbps_cache',
          label: 'FASTag & eChallan Data',
          icon: <Database className="w-4 h-4" />,
        },
      ],
    },
    {
      heading: 'Directory & Records',
      items: [
        {
          id: 'orders',
          label: 'Orders',
          icon: <ShoppingBag className="w-4 h-4" />,
          count: orders.length,
        },
        {
          id: 'users',
          label: 'Users',
          icon: <Users className="w-4 h-4" />,
          count: users.length,
        },
        {
          id: 'reports',
          label: 'Reports',
          icon: <FileText className="w-4 h-4" />,
          count: reports.length,
        },
      ],
    },
    {
      heading: 'Configuration & System',
      items: [
        {
          id: 'settings',
          label: 'Pricing & Portal',
          icon: <Settings className="w-4 h-4" />,
        },
        {
          id: 'seo',
          label: 'SEO & Blog Manager',
          icon: <Globe className="w-4 h-4" />,
        },
        {
          id: 'health',
          label: 'API Health & Audit',
          icon: <Activity className="w-4 h-4" />,
        },
      ],
    },
  ];

  const allNavItems = sidebarGroups.flatMap((g) => g.items);
  const activeMeta = TAB_TITLES[tab];

  return (
    <PageTransition className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <SeoHead pageKey="admin" noindex />

      <div className="flex flex-col lg:flex-row gap-8 items-start">
        {/* Enterprise SaaS Left Sidebar (Desktop) */}
        <aside className="hidden lg:block w-64 shrink-0 sticky top-24 space-y-5">
          <div className="surface-card p-4">
            <div className="flex items-center gap-3 pb-3 border-b border-hairline dark:border-slate-800">
              <div className="w-10 h-10 rounded-lg bg-navy-900 text-white flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5 text-accent-500" />
              </div>
              <div className="min-w-0">
                <div className="font-display text-sm font-bold text-ink dark:text-white truncate">
                  Admin Console
                </div>
                <div className="text-[11px] text-muted dark:text-slate-400 truncate">
                  {user.email}
                </div>
              </div>
            </div>

            <nav aria-label="Admin navigation" className="mt-3 space-y-4">
              {sidebarGroups.map((group) => (
                <div key={group.heading} className="space-y-1">
                  <div className="px-2.5 text-[11px] font-semibold text-muted dark:text-slate-500">
                    {group.heading}
                  </div>
                  {group.items.map((item) => {
                    const active = tab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setTab(item.id);
                          setTableQuery('');
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                          active
                            ? 'bg-royal-50 dark:bg-blue-950/50 text-royal-700 dark:text-blue-300'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2.5 min-w-0">
                          <span
                            className={
                              active
                                ? 'text-royal-600 dark:text-blue-400'
                                : 'text-slate-400 dark:text-slate-500'
                            }
                          >
                            {item.icon}
                          </span>
                          <span className="truncate">{item.label}</span>
                        </span>
                        {typeof item.count === 'number' && (
                          <span
                            className={`font-mono text-[11px] tabular-nums ${
                              item.highlight
                                ? 'text-accent-600 dark:text-amber-400 font-bold'
                                : active
                                  ? 'text-royal-600 dark:text-blue-400'
                                  : 'text-muted dark:text-slate-500'
                            }`}
                          >
                            {item.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>
          </div>
        </aside>

        {/* Main Operations Workspace */}
        <div className="flex-1 min-w-0 w-full space-y-6">
          {/* Top Breadcrumb & Sync Action Header */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-hairline dark:border-slate-800 pb-5">
            <div>
              <p className="text-xs font-medium text-muted dark:text-slate-400">
                Admin Console / <span className="text-ink dark:text-slate-200">{activeMeta.title}</span>
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink dark:text-white tracking-tight mt-1">
                {activeMeta.title}
              </h1>
              <p className="text-xs text-muted dark:text-slate-400 mt-1">{activeMeta.subtitle}</p>
            </div>
            <button
              type="button"
              onClick={() => void loadAdminData()}
              disabled={loading}
              className="btn-press inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-navy-900 dark:bg-royal-600 hover:bg-navy-800 dark:hover:bg-royal-700 disabled:opacity-60 rounded-lg whitespace-nowrap w-fit transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Sync Latest Records
            </button>
          </div>

          {/* Mobile Horizontal Tab Bar */}
          <div className="lg:hidden flex items-center gap-1.5 overflow-x-auto pb-1">
            {allNavItems.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    setTableQuery('');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-navy-900 dark:bg-royal-600 text-white border-navy-900 dark:border-royal-600'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-hairline dark:border-slate-800'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                  {typeof item.count === 'number' && (
                    <span className="font-mono text-[11px] opacity-80">({item.count})</span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Executive 5-Card KPI Metrics Row */}
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-4">
            <div className="surface-card p-4 sm:p-5">
              <div className="flex items-center justify-between text-xs text-muted dark:text-slate-400">
                <span>Total Users</span>
                <Users className="w-4 h-4 text-royal-600 dark:text-blue-400" />
              </div>
              <div className="font-display text-2xl font-bold text-ink dark:text-white tabular-nums mt-2">
                {users.length}
              </div>
            </div>

            <div className="surface-card p-4 sm:p-5">
              <div className="flex items-center justify-between text-xs text-muted dark:text-slate-400">
                <span>Total Orders</span>
                <ShoppingBag className="w-4 h-4 text-royal-600 dark:text-blue-400" />
              </div>
              <div className="font-display text-2xl font-bold text-ink dark:text-white tabular-nums mt-2">
                {orders.length}
              </div>
            </div>

            <div className="surface-card p-4 sm:p-5">
              <div className="flex items-center justify-between text-xs text-muted dark:text-slate-400">
                <span>Search Lookups</span>
                <Search className="w-4 h-4 text-navy-700 dark:text-slate-300" />
              </div>
              <div className="font-display text-2xl font-bold text-ink dark:text-white tabular-nums mt-2">
                {searches.length}
              </div>
            </div>

            <div className="surface-card p-4 sm:p-5">
              <div className="flex items-center justify-between text-xs text-muted dark:text-slate-400">
                <span>Verified Revenue</span>
                <Wallet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="font-display text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-2">
                ₹{verifiedRevenue.toLocaleString('en-IN')}
              </div>
            </div>

            <div className="surface-card p-4 sm:p-5 col-span-2 sm:col-span-1">
              <div className="flex items-center justify-between text-xs text-muted dark:text-slate-400">
                <span>Pending UTRs</span>
                <CreditCard className="w-4 h-4 text-accent-500" />
              </div>
              <div className="font-display text-2xl font-bold text-accent-600 dark:text-amber-400 tabular-nums mt-2">
                {pendingCount}
              </div>
            </div>
          </div>

          {/* Live Computed Operational Analytics Strip (100% live Firestore counts) */}
          {!loading && (liveBreakdown.totalPay > 0 || liveBreakdown.totalServices > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="surface-card p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink dark:text-white">
                    Payment Verification Distribution
                  </span>
                  <span className="text-xs font-mono text-muted dark:text-slate-400 tabular-nums">
                    {liveBreakdown.totalPay} total
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                  {liveBreakdown.totalPay > 0 && (
                    <>
                      <div
                        className="bg-emerald-600 h-full transition-all"
                        style={{
                          width: `${(liveBreakdown.verifiedPay / liveBreakdown.totalPay) * 100}%`,
                        }}
                      />
                      <div
                        className="bg-accent-500 h-full transition-all"
                        style={{
                          width: `${(liveBreakdown.pendingPay / liveBreakdown.totalPay) * 100}%`,
                        }}
                      />
                      <div
                        className="bg-red-500 h-full transition-all"
                        style={{
                          width: `${(liveBreakdown.rejectedPay / liveBreakdown.totalPay) * 100}%`,
                        }}
                      />
                      <div
                        className="bg-slate-400 h-full transition-all"
                        style={{
                          width: `${(liveBreakdown.refundedPay / liveBreakdown.totalPay) * 100}%`,
                        }}
                      />
                    </>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted dark:text-slate-400 tabular-nums">
                  <span>
                    <strong className="text-emerald-700 dark:text-emerald-400">
                      {liveBreakdown.verifiedPay}
                    </strong>{' '}
                    Verified
                  </span>
                  <span>
                    <strong className="text-accent-600 dark:text-amber-400">
                      {liveBreakdown.pendingPay}
                    </strong>{' '}
                    Pending
                  </span>
                  <span>
                    <strong className="text-red-600 dark:text-red-400">
                      {liveBreakdown.rejectedPay}
                    </strong>{' '}
                    Rejected
                  </span>
                  <span>
                    <strong className="text-slate-700 dark:text-slate-300">
                      {liveBreakdown.refundedPay}
                    </strong>{' '}
                    Refunded
                  </span>
                </div>
              </div>

              <div className="surface-card p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink dark:text-white">
                    Service Activity Mix
                  </span>
                  <span className="text-xs font-mono text-muted dark:text-slate-400 tabular-nums">
                    {liveBreakdown.totalServices} orders &amp; BBPS
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                  {liveBreakdown.totalServices > 0 && (
                    <>
                      <div
                        className="bg-navy-900 dark:bg-blue-400 h-full transition-all"
                        style={{
                          width: `${(liveBreakdown.rcOrders / liveBreakdown.totalServices) * 100}%`,
                        }}
                      />
                      <div
                        className="bg-royal-600 h-full transition-all"
                        style={{
                          width: `${(liveBreakdown.dlOrders / liveBreakdown.totalServices) * 100}%`,
                        }}
                      />
                      <div
                        className="bg-accent-500 h-full transition-all"
                        style={{
                          width: `${(liveBreakdown.echallanCount / liveBreakdown.totalServices) * 100}%`,
                        }}
                      />
                      <div
                        className="bg-emerald-600 h-full transition-all"
                        style={{
                          width: `${(liveBreakdown.fastagCount / liveBreakdown.totalServices) * 100}%`,
                        }}
                      />
                    </>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted dark:text-slate-400 tabular-nums">
                  <span>
                    <strong className="text-navy-900 dark:text-blue-300">
                      {liveBreakdown.rcOrders}
                    </strong>{' '}
                    RC Reports
                  </span>
                  <span>
                    <strong className="text-royal-600 dark:text-blue-400">
                      {liveBreakdown.dlOrders}
                    </strong>{' '}
                    DL Reports
                  </span>
                  <span>
                    <strong className="text-accent-600 dark:text-amber-400">
                      {liveBreakdown.echallanCount}
                    </strong>{' '}
                    eChallan
                  </span>
                  <span>
                    <strong className="text-emerald-700 dark:text-emerald-400">
                      {liveBreakdown.fastagCount}
                    </strong>{' '}
                    FASTag
                  </span>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 flex items-start gap-2.5 text-xs text-red-800 dark:text-red-300">
              <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 flex items-start gap-2.5 text-xs text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          {loading ? (
            <div className="surface-card overflow-hidden">
              <SkeletonTableRows rows={6} />
            </div>
          ) : (
            <>
              {/* 0. PRIMARY CASHFREE PAYMENT MANAGEMENT (POSTGRESQL LEDGER) */}
              {tab === 'cashfree' && <AdminCashfreeManager />}

              {/* 1. HISTORICAL LEGACY LEDGER & FIRESTORE REPORT APPROVAL QUEUE */}
              {tab === 'payments' && (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 text-xs text-blue-950 dark:text-blue-200 leading-relaxed">
                    <strong>Firestore Approval Queue &amp; Historical Legacy Archive:</strong>{' '}
                    Pre-Cashfree historical payment records are preserved read-only here. For new
                    Cashfree orders, verify server payment status in the{' '}
                    <button
                      type="button"
                      onClick={() => setTab('cashfree')}
                      className="font-bold underline cursor-pointer"
                    >
                      Cashfree Payments
                    </button>{' '}
                    tab before approving and unlocking RC/DL/eChallan reports below.
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        ['pending_verification', 'Pending Verification'],
                        ['verified', 'Verified'],
                        ['rejected', 'Rejected'],
                        ['refunded', 'Refunded'],
                        ['all', 'All Payments'],
                      ] as const
                    ).map(([f, lbl]) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setPayFilter(f)}
                        className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                          payFilter === f
                            ? 'bg-navy-900 dark:bg-royal-600 text-white border-navy-900 dark:border-royal-600'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-hairline dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>

                  <div className="surface-card overflow-hidden">
                    {filteredPayments.length === 0 ? (
                      <div className="p-12 text-center space-y-2">
                        <CreditCard className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
                        <p className="text-sm font-semibold text-ink dark:text-white">
                          Queue is clear
                        </p>
                        <p className="text-xs text-muted dark:text-slate-400">
                          No payment submissions match this filter right now.
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-hairline dark:divide-slate-800">
                        {filteredPayments.map((pay) => {
                          const ord = orders.find((o) => o.orderId === pay.orderId);
                          const isBusy = busyId === pay.paymentId;
                          return (
                            <div key={pay.paymentId} className="p-6 space-y-4">
                              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                                <div className="space-y-1.5">
                                  <div className="text-xs font-mono text-muted dark:text-slate-400">
                                    Payment {pay.paymentId} · Order {pay.orderId} ·{' '}
                                    {fmtDate(pay.createdAt)}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
                                    <span className="font-mono font-bold text-ink dark:text-white">
                                      UTR: {pay.utr}
                                    </span>
                                    <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                      ₹{pay.amount}
                                    </span>
                                    {ord && (
                                      <span className="font-mono text-slate-700 dark:text-slate-300">
                                        {formatServiceCode(ord.serviceType)}: {ord.queryNumber}
                                      </span>
                                    )}
                                    <StatusLabel
                                      tone={statusToTone(pay.status)}
                                      label={pay.status.replace('_', ' ')}
                                    />
                                  </div>
                                  {ord && (
                                    <div className="text-xs text-muted dark:text-slate-400">
                                      Customer: {ord.userEmail || ord.userPhone || ord.userId} ·
                                      UPI: <span className="font-mono">{pay.upiIdUsed}</span>
                                    </div>
                                  )}
                                </div>

                                {/^(https?:\/\/|\/api\/payments\/proof\/)/i.test(
                                  pay.screenshotUrl,
                                ) && (
                                  <a
                                    href={pay.screenshotUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-royal-600 dark:text-blue-400 hover:underline shrink-0"
                                  >
                                    View Uploaded Screenshot
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                )}
                              </div>

                              {(pay.status === 'pending_verification' ||
                                pay.status === 'verified') && (
                                <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3 pt-1">
                                  <input
                                    type="text"
                                    value={actionNotes[pay.paymentId] || ''}
                                    onChange={(e) =>
                                      setActionNotes((prev) => ({
                                        ...prev,
                                        [pay.paymentId]: e.target.value,
                                      }))
                                    }
                                    placeholder={
                                      pay.status === 'pending_verification'
                                        ? 'Optional verification note or rejection reason...'
                                        : 'Enter refund UTR reference to log refund...'
                                    }
                                    className="vj-input flex-1 px-3.5 py-2 text-xs"
                                  />

                                  {pay.status === 'pending_verification' && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => void handleApprove(pay)}
                                        className="btn-press inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg whitespace-nowrap transition-colors"
                                      >
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                        {isBusy ? 'Processing...' : 'Approve & Unlock Report'}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => void handleReject(pay)}
                                        className="btn-press inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-950 border border-red-200 dark:border-red-900/60 disabled:opacity-60 rounded-lg whitespace-nowrap transition-colors"
                                      >
                                        <XCircle className="w-3.5 h-3.5" />
                                        Reject Payment
                                      </button>
                                    </>
                                  )}

                                  {pay.status === 'verified' && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleRefund(pay)}
                                      className="btn-press px-4 py-2 text-xs font-semibold text-amber-900 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-950 border border-amber-200 dark:border-amber-900/60 rounded-lg whitespace-nowrap transition-colors"
                                    >
                                      Log Refund
                                    </button>
                                  )}
                                </div>
                              )}

                              {pay.refundReference && (
                                <div className="text-xs text-amber-800 dark:text-amber-400 font-mono">
                                  Refund Reference: {pay.refundReference}
                                </div>
                              )}
                              {pay.rejectionReason && (
                                <div className="text-xs text-red-700 dark:text-red-400">
                                  Rejection Note: {pay.rejectionReason}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 1b. VAHANJANKARI BBPS (ECHALLAN & FASTAG) EXECUTION, FETCH FEE & STATUS QUEUE */}
              {tab === 'bbps' && (
                <div className="space-y-6">
                  {/* Live BBPS Service Fee Summary Strip */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="surface-card p-4">
                      <div className="text-xs text-muted dark:text-slate-400">
                        Verified Fetching Fees
                      </div>
                      <div className="font-display text-xl font-bold text-ink dark:text-white tabular-nums mt-1">
                        ₹{bbpsFeeMetrics.fetchFeesCollected.toLocaleString('en-IN')}
                      </div>
                      <div className="text-[11px] text-muted dark:text-slate-400 mt-0.5">
                        Active config: FASTag ₹{portalSettings.fastagFetchingFee} · eChallan ₹{portalSettings.echallanFetchingFee}
                      </div>
                    </div>
                    <div className="surface-card p-4">
                      <div className="text-xs text-muted dark:text-slate-400">
                        Payment Service Fees (SUCCESS)
                      </div>
                      <div className="font-display text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-1">
                        ₹{bbpsFeeMetrics.paymentFeesCollected.toLocaleString('en-IN')}
                      </div>
                      <div className="text-[11px] text-muted dark:text-slate-400 mt-0.5">
                        Active config: FASTag ₹{portalSettings.fastagPaymentFee} · eChallan ₹{portalSettings.echallanPaymentFee}
                      </div>
                    </div>
                    <div className="surface-card p-4">
                      <div className="text-xs text-muted dark:text-slate-400">
                        Pending Fetch UTRs
                      </div>
                      <div className="font-display text-xl font-bold text-accent-600 dark:text-amber-400 tabular-nums mt-1">
                        {bbpsFeeMetrics.pendingFetchCount}
                      </div>
                    </div>
                    <div className="surface-card p-4">
                      <div className="text-xs text-muted dark:text-slate-400">
                        Refunded BBPS Records
                      </div>
                      <div className="font-display text-xl font-bold text-ink dark:text-white tabular-nums mt-1">
                        {bbpsFeeMetrics.refundedCount}
                      </div>
                    </div>
                  </div>

                  {/* Fetching Fee Verification Queue (eChallan ₹3) */}
                  <div className="surface-card overflow-hidden">
                    <div className="px-6 py-4 border-b border-hairline dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="font-display text-sm font-bold text-ink dark:text-white">
                          eChallan / BBPS Fetching Fee Verification Queue ({bbpsFetchOrders.length})
                        </h2>
                        <p className="text-xs text-muted dark:text-slate-400 mt-0.5">
                          Verifying a customer&apos;s fetching fee UTR unlocks live bill fetch for that lookup without duplicate charges.
                        </p>
                      </div>
                    </div>
                    {bbpsFetchOrders.length === 0 ? (
                      <div className="p-8 text-center text-xs text-muted dark:text-slate-400">
                        No fetching fee orders submitted yet.
                      </div>
                    ) : (
                      <div className="divide-y divide-hairline dark:divide-slate-800">
                        {bbpsFetchOrders.map((fo) => {
                          const isBusy = busyId === fo.fetchOrderId;
                          return (
                            <div key={fo.fetchOrderId} className="p-5 space-y-3 text-xs">
                              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                                <div className="space-y-1">
                                  <div className="font-mono text-muted dark:text-slate-400">
                                    {fo.fetchOrderId} · {fmtDate(fo.createdAt)}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                                    <span className="font-display font-bold text-ink dark:text-white">
                                      {fo.serviceCategory === 'fastag' ? 'FASTag' : 'eChallan'} Fetch ·{' '}
                                      {fo.billerName} (OPID: {fo.opid})
                                    </span>
                                    <span className="font-mono text-slate-700 dark:text-slate-300">
                                      {fo.customerNumber}
                                    </span>
                                    <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                      Fetching Fee: ₹{fo.fetching_fee}
                                    </span>
                                    <StatusLabel
                                      tone={statusToTone(fo.status)}
                                      label={fo.status.replace(/_/g, ' ')}
                                    />
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted dark:text-slate-400">
                                    <span>Customer: {fo.userEmail || fo.userId}</span>
                                    <span className="font-mono">UTR: {fo.utr || 'Not submitted'}</span>
                                    <span>
                                      Fee Status:{' '}
                                      <strong className="capitalize text-ink dark:text-slate-200">
                                        {fo.fee_status.replace(/_/g, ' ')}
                                      </strong>
                                    </span>
                                    {fo.refundReference && (
                                      <span className="font-mono text-amber-700 dark:text-amber-400">
                                        Refund Ref: {fo.refundReference}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                {/^(https?:\/\/|\/api\/payments\/proof\/)/i.test(fo.screenshotUrl) && (
                                  <a
                                    href={fo.screenshotUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-royal-600 dark:text-blue-400 hover:underline shrink-0"
                                  >
                                    View UPI Screenshot
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                )}
                              </div>

                              {(fo.status === 'payment_pending' || fo.status === 'verified') && (
                                <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3 pt-1">
                                  <input
                                    type="text"
                                    value={actionNotes[fo.fetchOrderId] || ''}
                                    onChange={(e) =>
                                      setActionNotes((prev) => ({
                                        ...prev,
                                        [fo.fetchOrderId]: e.target.value,
                                      }))
                                    }
                                    placeholder={
                                      fo.status === 'payment_pending'
                                        ? 'Optional verification note or rejection reason...'
                                        : 'Enter refund UTR reference to log refund...'
                                    }
                                    className="vj-input flex-1 px-3.5 py-2 text-xs"
                                  />
                                  {fo.status === 'payment_pending' && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => void handleUpdateFetchOrder(fo, 'verified')}
                                        className="btn-press inline-flex items-center justify-center gap-1.5 px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg whitespace-nowrap transition-colors"
                                      >
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                        {isBusy ? 'Verifying...' : `Verify ₹${fo.fetching_fee} Fetch UTR`}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => void handleUpdateFetchOrder(fo, 'rejected')}
                                        className="btn-press inline-flex items-center justify-center gap-1.5 px-4 py-2 font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900/60 rounded-lg whitespace-nowrap transition-colors"
                                      >
                                        <XCircle className="w-3.5 h-3.5" />
                                        Reject
                                      </button>
                                    </>
                                  )}
                                  {fo.status === 'verified' && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleUpdateFetchOrder(fo, 'refunded')}
                                      className="btn-press px-4 py-2 font-semibold text-amber-900 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-900/60 rounded-lg whitespace-nowrap transition-colors"
                                    >
                                      Log Refund
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* BBPS Bill / Challan Payment Execution Queue */}
                  <div className="surface-card overflow-hidden">
                    <div className="px-6 py-4 border-b border-hairline dark:border-slate-800">
                      <h2 className="font-display text-sm font-bold text-ink dark:text-white">
                        BBPS Payment &amp; Settlement Transactions ({bbpsTxs.length})
                      </h2>
                    </div>
                    {bbpsTxs.length === 0 ? (
                      <div className="p-12 text-center space-y-2">
                        <Receipt className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
                        <p className="text-sm font-semibold text-ink dark:text-white">
                          No BBPS transactions yet
                        </p>
                        <p className="text-xs text-muted dark:text-slate-400">
                          VahanJankari BBPS eChallan and FASTag payment transactions will appear here.
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-hairline dark:divide-slate-800">
                        {bbpsTxs.map((tx) => {
                          const isBusy = busyId === tx.txId;
                          const origBill = tx.original_bill_amount ?? tx.billAmount;
                          const payFee = tx.payment_service_fee ?? tx.serviceFee;
                          const fetchFee = tx.fetching_fee || 0;
                          const finalPaid = tx.final_payable_amount ?? tx.totalPayable;

                          return (
                            <div key={tx.txId} className="p-6 space-y-3 text-xs">
                              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                                <div className="space-y-1.5">
                                  <div className="font-mono text-muted dark:text-slate-400">
                                    {tx.txId} · Env: {tx.environment.toUpperCase()} ·{' '}
                                    {fmtDate(tx.createdAt)}
                                    {tx.kwikOrderId ? ` · Order: ${tx.kwikOrderId}` : ''}
                                    {tx.fetchOrderId ? ` · FetchRef: ${tx.fetchOrderId}` : ''}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                                    <span className="font-display font-bold text-ink dark:text-white">
                                      {tx.serviceCategory === 'fastag' ? 'FASTag' : 'eChallan'} ·{' '}
                                      {tx.billerName} (OPID: {tx.opid})
                                    </span>
                                    <span className="font-mono text-slate-700 dark:text-slate-300">
                                      {tx.customerNumber}
                                    </span>
                                    <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                      Bill ₹{origBill} + Pay Fee ₹{payFee} = ₹{finalPaid}
                                      {fetchFee > 0 ? ` (Fetch ₹${fetchFee} sep.)` : ''}
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-muted dark:text-slate-400">
                                    <span>Customer: {tx.userEmail || tx.userId}</span>
                                    <span className="font-mono">UTR: {tx.utr || 'Not submitted'}</span>
                                    <span>
                                      Portal:{' '}
                                      <strong className="capitalize text-ink dark:text-slate-200">
                                        {tx.portalPaymentStatus.replace(/_/g, ' ')}
                                      </strong>
                                    </span>
                                    {tx.fee_status && (
                                      <span>
                                        Fee Status:{' '}
                                        <strong className="capitalize text-ink dark:text-slate-200">
                                          {tx.fee_status.replace(/_/g, ' ')}
                                        </strong>
                                      </span>
                                    )}
                                    <span className="inline-flex items-center gap-1.5">
                                      <span>VahanJankari BBPS:</span>
                                      <StatusLabel
                                        tone={statusToTone(tx.providerStatus)}
                                        label={tx.providerStatus}
                                      />
                                    </span>
                                    {tx.refundReference && (
                                      <span className="font-mono text-amber-700 dark:text-amber-400">
                                        Refund Ref: {tx.refundReference}
                                      </span>
                                    )}
                                  </div>
                                  {tx.providerMessage && (
                                    <div className="text-muted dark:text-slate-400">
                                      Provider Response: {tx.providerMessage}
                                    </div>
                                  )}
                                </div>

                                {/^(https?:\/\/|\/api\/payments\/proof\/)/i.test(
                                  tx.screenshotUrl,
                                ) && (
                                  <a
                                    href={tx.screenshotUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-royal-600 dark:text-blue-400 hover:underline shrink-0"
                                  >
                                    View UPI Screenshot
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                )}
                              </div>

                              <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3 pt-1">
                                <input
                                  type="text"
                                  value={actionNotes[tx.txId] || ''}
                                  onChange={(e) =>
                                    setActionNotes((prev) => ({
                                      ...prev,
                                      [tx.txId]: e.target.value,
                                    }))
                                  }
                                  placeholder="Admin note, rejection reason, or refund UTR reference..."
                                  className="vj-input flex-1 px-3.5 py-2 text-xs"
                                />

                                {tx.portalPaymentStatus === 'payment_pending' &&
                                  tx.providerStatus === 'NOT_INITIATED' && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => void handleExecuteBbpsTx(tx)}
                                        className="btn-press inline-flex items-center justify-center gap-1.5 px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg whitespace-nowrap transition-colors"
                                      >
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                        {isBusy
                                          ? 'Processing VahanJankari BBPS...'
                                          : 'Verify UTR & Pay via VahanJankari'}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => void handleRejectBbpsTx(tx)}
                                        className="btn-press inline-flex items-center justify-center gap-1.5 px-4 py-2 font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900/60 rounded-lg whitespace-nowrap transition-colors"
                                      >
                                        <XCircle className="w-3.5 h-3.5" />
                                        Reject UTR
                                      </button>
                                    </>
                                  )}

                                {tx.kwikOrderId && tx.providerStatus === 'PENDING' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleCheckBbpsTxStatus(tx)}
                                    className="btn-press inline-flex items-center justify-center gap-1.5 px-4 py-2 font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-lg whitespace-nowrap transition-colors"
                                  >
                                    <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                                    {isBusy ? 'Checking live status...' : 'Verify Live Status'}
                                  </button>
                                )}

                                {tx.portalPaymentStatus !== 'refunded' &&
                                  (tx.providerStatus === 'FAILED' ||
                                    tx.portalPaymentStatus === 'payment_rejected' ||
                                    tx.portalPaymentStatus === 'payment_verified') && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleRefundBbpsTx(tx)}
                                      className="btn-press px-4 py-2 font-semibold text-amber-900 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-950 border border-amber-200 dark:border-amber-900/60 rounded-lg whitespace-nowrap transition-colors"
                                    >
                                      Log Refund
                                    </button>
                                  )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 2. ALL ORDERS */}
              {tab === 'orders' && (
                <div className="surface-card overflow-hidden">
                  <div className="px-5 py-4 border-b border-hairline dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs font-semibold text-ink dark:text-white">
                      Showing {filteredOrders.length} of {orders.length} orders
                    </div>
                    <div className="relative sm:w-72">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={tableQuery}
                        onChange={(e) => setTableQuery(e.target.value)}
                        placeholder="Search order, number, UTR, email..."
                        className="vj-input w-full pl-9 pr-3 py-2 text-xs"
                      />
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-hairline dark:border-slate-800 text-muted dark:text-slate-300">
                        <tr>
                          <th className="px-5 py-3.5 font-semibold">Order ID</th>
                          <th className="px-5 py-3.5 font-semibold">Customer</th>
                          <th className="px-5 py-3.5 font-semibold">Lookup</th>
                          <th className="px-5 py-3.5 font-semibold text-right">Amount</th>
                          <th className="px-5 py-3.5 font-semibold">UTR</th>
                          <th className="px-5 py-3.5 font-semibold">Status</th>
                          <th className="px-5 py-3.5 font-semibold">Created</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredOrders.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-5 py-10 text-center text-muted dark:text-slate-400">
                              No orders match your search.
                            </td>
                          </tr>
                        ) : (
                          filteredOrders.map((ord) => (
                            <tr
                              key={ord.orderId}
                              className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                            >
                              <td className="px-5 py-3.5 font-mono font-semibold text-ink dark:text-white">
                                {ord.orderId}
                              </td>
                              <td className="px-5 py-3.5 text-slate-700 dark:text-slate-300">
                                <div>{ord.userEmail || ord.userPhone || ord.userId.slice(0, 10)}</div>
                                {ord.accountRole === 'partner' && ord.partnerId ? (
                                  <span className="mt-0.5 inline-block rounded bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                    Partner · {ord.partnerId}
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-slate-400">Normal User</span>
                                )}
                              </td>
                              <td className="px-5 py-3.5 font-mono text-ink dark:text-slate-200">
                                {formatServiceCode(ord.serviceType)} · {ord.queryNumber}
                              </td>
                              <td className="px-5 py-3.5 text-right font-mono tabular-nums text-ink dark:text-slate-200">
                                ₹{ord.amount}
                              </td>
                              <td className="px-5 py-3.5 font-mono text-slate-700 dark:text-slate-300">
                                {ord.utr || '—'}
                              </td>
                              <td className="px-5 py-3.5">
                                <StatusLabel
                                  tone={statusToTone(ord.status)}
                                  label={ord.status.replace('_', ' ')}
                                />
                              </td>
                              <td className="px-5 py-3.5 text-muted dark:text-slate-400 tabular-nums whitespace-nowrap">
                                {fmtDate(ord.createdAt)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 3. MANAGE USERS */}
              {tab === 'users' && (
                <div className="surface-card overflow-hidden">
                  <div className="px-5 py-4 border-b border-hairline dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs font-semibold text-ink dark:text-white">
                      Showing {filteredUsers.length} of {users.length} users
                    </div>
                    <div className="relative sm:w-72">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={tableQuery}
                        onChange={(e) => setTableQuery(e.target.value)}
                        placeholder="Search by name, email, or phone..."
                        className="vj-input w-full pl-9 pr-3 py-2 text-xs"
                      />
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-hairline dark:border-slate-800 text-muted dark:text-slate-300">
                        <tr>
                          <th className="px-5 py-3.5 font-semibold">Name</th>
                          <th className="px-5 py-3.5 font-semibold">Email / Phone</th>
                          <th className="px-5 py-3.5 font-semibold">Role</th>
                          <th className="px-5 py-3.5 font-semibold">Status</th>
                          <th className="px-5 py-3.5 font-semibold text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredUsers.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-5 py-10 text-center text-muted dark:text-slate-400">
                              No users match your search.
                            </td>
                          </tr>
                        ) : (
                          filteredUsers.map((u) => (
                            <tr
                              key={u.uid}
                              className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                            >
                              <td className="px-5 py-3.5 font-semibold text-ink dark:text-white">
                                {u.displayName}
                              </td>
                              <td className="px-5 py-3.5 font-mono text-slate-700 dark:text-slate-300">
                                {u.email || u.phoneNumber || u.uid}
                              </td>
                              <td className="px-5 py-3.5 capitalize text-slate-700 dark:text-slate-300">
                                {u.role}
                              </td>
                              <td className="px-5 py-3.5">
                                <StatusLabel tone={statusToTone(u.status)} label={u.status} />
                              </td>
                              <td className="px-5 py-3.5 text-right">
                                {u.uid !== user.uid && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const next = u.status === 'active' ? 'suspended' : 'active';
                                      await adminUpdateUserStatus(
                                        u.uid,
                                        next,
                                        user.uid,
                                        user.email || user.uid,
                                      );
                                      await loadAdminData();
                                    }}
                                    className="font-semibold text-royal-600 dark:text-blue-400 hover:underline"
                                  >
                                    {u.status === 'active' ? 'Suspend' : 'Reactivate'}
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 4. MANAGE REPORTS */}
              {tab === 'reports' && (
                <div className="surface-card overflow-hidden">
                  <div className="px-5 py-4 border-b border-hairline dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs font-semibold text-ink dark:text-white">
                      Showing {filteredReports.length} of {reports.length} reports
                    </div>
                    <div className="relative sm:w-72">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={tableQuery}
                        onChange={(e) => setTableQuery(e.target.value)}
                        placeholder="Search report ID, order ID, RC/DL..."
                        className="vj-input w-full pl-9 pr-3 py-2 text-xs"
                      />
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-hairline dark:border-slate-800 text-muted dark:text-slate-300">
                        <tr>
                          <th className="px-5 py-3.5 font-semibold">Report ID</th>
                          <th className="px-5 py-3.5 font-semibold">Order ID</th>
                          <th className="px-5 py-3.5 font-semibold">Subject</th>
                          <th className="px-5 py-3.5 font-semibold text-right">Downloads</th>
                          <th className="px-5 py-3.5 font-semibold">Status</th>
                          <th className="px-5 py-3.5 font-semibold text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredReports.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-5 py-10 text-center text-muted dark:text-slate-400">
                              No reports match your search.
                            </td>
                          </tr>
                        ) : (
                          filteredReports.map((rep) => (
                            <tr
                              key={rep.reportId}
                              className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                            >
                              <td className="px-5 py-3.5 font-mono font-semibold text-ink dark:text-white">
                                {rep.reportId}
                              </td>
                              <td className="px-5 py-3.5 font-mono text-muted dark:text-slate-400">
                                {rep.orderId}
                              </td>
                              <td className="px-5 py-3.5 font-mono text-ink dark:text-slate-200">
                                {formatServiceCode(rep.serviceType)} · {rep.queryNumber}
                              </td>
                              <td className="px-5 py-3.5 text-right font-mono tabular-nums text-ink dark:text-slate-200">
                                {rep.downloadCount}
                              </td>
                              <td className="px-5 py-3.5">
                                <StatusLabel tone={statusToTone(rep.status)} label={rep.status} />
                              </td>
                              <td className="px-5 py-3.5 text-right">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const next = rep.status === 'unlocked' ? 'revoked' : 'unlocked';
                                    await adminUpdateReportStatus(
                                      rep.reportId,
                                      next,
                                      user.uid,
                                      user.email || user.uid,
                                    );
                                    await loadAdminData();
                                  }}
                                  className="font-semibold text-royal-600 dark:text-blue-400 hover:underline"
                                >
                                  {rep.status === 'unlocked' ? 'Revoke Access' : 'Restore Access'}
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 5. PRICING & PERSONAL UPI QR SETTINGS */}
              {tab === 'settings' && (
                <div className="surface-card p-6 sm:p-8 max-w-2xl">
                  <h2 className="font-display text-lg font-bold text-ink dark:text-white mb-1">
                    Pricing &amp; Personal UPI QR Configuration
                  </h2>
                  <p className="text-xs text-muted dark:text-slate-400 mb-6">
                    Changes take effect immediately across pricing displays, Firestore order
                    validation, and the payment QR screen.
                  </p>

                  <form onSubmit={handleSaveSettings} className="space-y-4">
                    {/* Role-Based Pricing Management (Normal Users vs Approved Partners) */}
                    <div className="p-4 rounded-xl bg-blue-50/50 dark:bg-blue-950/20 border border-blue-200/70 dark:border-blue-900/50 space-y-3">
                      <div>
                        <h3 className="font-display text-sm font-bold text-ink dark:text-white">
                          Role-Based Pricing Management (Server-Enforced)
                        </h3>
                        <p className="text-[11px] text-muted dark:text-slate-400 mt-0.5">
                          Normal Users pay standard RC/DL rate (default ₹40). Approved Active
                          Partners pay discounted rate (default ₹20). Partner onboarding is a
                          one-time lifetime fee (default ₹255) with no subscriptions. Existing
                          active partners and historical receipts are preserved untouched.
                        </p>
                        {(portalSettings.partnerRegistrationFee === 199 ||
                          portalSettings.partnerRegistrationFee === 249 ||
                          portalSettings.partnerRegistrationFee === 299) && (
                          <div className="mt-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
                            <span>
                              Firestore currently stores legacy{' '}
                              <strong>₹{portalSettings.partnerRegistrationFee}</strong> for Partner
                              Registration Fee. Set it to <strong>₹255</strong> and save to sync
                              live checkout &amp; Firestore validation.
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setSettingsForm((p) => ({ ...p, partnerRegistrationFee: 255 }));
                                setConfirmPricingChange(true);
                              }}
                              className="rounded bg-amber-600 hover:bg-amber-700 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                            >
                              Set to ₹255
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                          <label
                            htmlFor="set-price"
                            className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                          >
                            Normal User RC / DL (₹)
                          </label>
                          <input
                            id="set-price"
                            type="number"
                            min={1}
                            max={10000}
                            required
                            value={settingsForm.reportPrice}
                            onChange={(e) =>
                              setSettingsForm((p) => ({ ...p, reportPrice: Number(e.target.value) }))
                            }
                            className="vj-input w-full px-3.5 py-2 text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="set-partner-price"
                            className="block text-xs font-semibold text-emerald-700 dark:text-emerald-400 mb-1.5"
                          >
                            Approved Partner RC / DL (₹)
                          </label>
                          <input
                            id="set-partner-price"
                            type="number"
                            min={1}
                            max={10000}
                            required
                            value={settingsForm.partnerReportPrice}
                            onChange={(e) =>
                              setSettingsForm((p) => ({
                                ...p,
                                partnerReportPrice: Number(e.target.value),
                              }))
                            }
                            className="vj-input w-full px-3.5 py-2 text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="set-partner-reg"
                            className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                          >
                            Partner Lifetime Reg. Fee (₹)
                          </label>
                          <input
                            id="set-partner-reg"
                            type="number"
                            min={1}
                            max={50000}
                            required
                            value={settingsForm.partnerRegistrationFee}
                            onChange={(e) =>
                              setSettingsForm((p) => ({
                                ...p,
                                partnerRegistrationFee: Number(e.target.value),
                              }))
                            }
                            className="vj-input w-full px-3.5 py-2 text-sm font-mono"
                          />
                        </div>
                      </div>

                      <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 pt-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={confirmPricingChange}
                          onChange={(e) => setConfirmPricingChange(e.target.checked)}
                          className="mt-0.5 rounded border-slate-300"
                        />
                        <span>
                          I confirm any edits to Normal User / Approved Partner pricing should sync
                          immediately to backend validation and Firestore security rules.
                        </span>
                      </label>
                    </div>

                    <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 text-xs text-blue-950 dark:text-blue-200 leading-relaxed">
                      <strong>Cashfree-Only Payment Gateway Active:</strong> Merchant UPI QR codes,
                      manual UTR collection, and Razorpay settings have been retired. Configure
                      Cashfree credentials and PostgreSQL <span className="font-mono">DATABASE_URL</span>{' '}
                      securely via Google AI Studio → Settings → Secrets.
                    </div>

                    {/* Editable FASTag & eChallan Service Fee Configuration */}
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-hairline dark:border-slate-700 space-y-3">
                      <div>
                        <h3 className="font-display text-sm font-bold text-ink dark:text-white">
                          FASTag &amp; eChallan Service Fee Configuration
                        </h3>
                        <p className="text-[11px] text-muted dark:text-slate-400 mt-0.5">
                          Synchronized across server-side calculations, Firestore security rules, and customer checkout. Defaults: FASTag ₹0 / ₹0 · eChallan ₹3 fetch / ₹40 payment.
                        </p>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label
                            htmlFor="set-fastag-fetch"
                            className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                          >
                            FASTag Fetching Fee (₹)
                          </label>
                          <input
                            id="set-fastag-fetch"
                            type="number"
                            min={0}
                            max={1000}
                            step="1"
                            required
                            value={settingsForm.fastagFetchingFee}
                            onChange={(e) =>
                              setSettingsForm((p) => ({
                                ...p,
                                fastagFetchingFee: Math.max(0, Number(e.target.value)),
                              }))
                            }
                            className="vj-input w-full px-3.5 py-2 text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="set-fastag-pay"
                            className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                          >
                            FASTag Payment Service Fee (₹)
                          </label>
                          <input
                            id="set-fastag-pay"
                            type="number"
                            min={0}
                            max={1000}
                            step="1"
                            required
                            value={settingsForm.fastagPaymentFee}
                            onChange={(e) =>
                              setSettingsForm((p) => ({
                                ...p,
                                fastagPaymentFee: Math.max(0, Number(e.target.value)),
                              }))
                            }
                            className="vj-input w-full px-3.5 py-2 text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="set-echallan-fetch"
                            className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                          >
                            eChallan Fetching Fee (₹ · 0 = Free)
                          </label>
                          <input
                            id="set-echallan-fetch"
                            type="number"
                            min={0}
                            max={1000}
                            step="1"
                            required
                            value={settingsForm.echallanFetchingFee}
                            onChange={(e) =>
                              setSettingsForm((p) => ({
                                ...p,
                                echallanFetchingFee: Math.max(0, Number(e.target.value)),
                              }))
                            }
                            className="vj-input w-full px-3.5 py-2 text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="set-echallan-report"
                            className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                          >
                            eChallan PDF Report Download Price (₹)
                          </label>
                          <input
                            id="set-echallan-report"
                            type="number"
                            min={1}
                            max={1000}
                            step="1"
                            required
                            value={settingsForm.echallanReportPrice}
                            onChange={(e) =>
                              setSettingsForm((p) => ({
                                ...p,
                                echallanReportPrice: Math.max(1, Number(e.target.value)),
                              }))
                            }
                            className="vj-input w-full px-3.5 py-2 text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="set-echallan-pay"
                            className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                          >
                            eChallan Payment Service Fee (₹)
                          </label>
                          <input
                            id="set-echallan-pay"
                            type="number"
                            min={0}
                            max={1000}
                            step="1"
                            required
                            value={settingsForm.echallanPaymentFee}
                            onChange={(e) =>
                              setSettingsForm((p) => ({
                                ...p,
                                echallanPaymentFee: Math.max(0, Number(e.target.value)),
                              }))
                            }
                            className="vj-input w-full px-3.5 py-2 text-sm font-mono"
                          />
                        </div>
                      </div>
                    </div>


                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="set-email"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                        >
                          Support Email
                        </label>
                        <input
                          id="set-email"
                          type="email"
                          value={settingsForm.supportEmail}
                          onChange={(e) =>
                            setSettingsForm((p) => ({ ...p, supportEmail: e.target.value }))
                          }
                          className="vj-input w-full px-3.5 py-2.5 text-sm"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="set-phone"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                        >
                          Support Phone
                        </label>
                        <input
                          id="set-phone"
                          type="text"
                          value={settingsForm.supportPhone}
                          onChange={(e) =>
                            setSettingsForm((p) => ({ ...p, supportPhone: e.target.value }))
                          }
                          className="vj-input w-full px-3.5 py-2.5 text-sm font-mono"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="set-hours"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Support Desk Hours
                      </label>
                      <input
                        id="set-hours"
                        type="text"
                        value={settingsForm.supportHours}
                        onChange={(e) =>
                          setSettingsForm((p) => ({ ...p, supportHours: e.target.value }))
                        }
                        className="vj-input w-full px-3.5 py-2.5 text-sm"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={busyId === 'settings'}
                      className="btn-press px-6 py-2.5 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-lg transition-colors"
                    >
                      {busyId === 'settings' ? 'Saving...' : 'Save Portal Configuration'}
                    </button>
                  </form>
                </div>
              )}

              {/* 5a. USED CAR DEALER PARTNER MANAGEMENT */}
              {tab === 'partners' && <AdminPartnerManager />}

              {/* 5b. SEO & BLOG MANAGER */}
              {tab === 'seo' && <AdminSeoManager />}

              {/* 5c. FASTAG & ECHALLAN PERMANENT API DATA MANAGEMENT */}
              {tab === 'bbps_cache' && <AdminBbpsCacheManager />}

              {/* 6. VAHANJANKARI HEALTH, BILLING TRACKER & AUDIT LOGS */}
              {tab === 'health' && (
                <div className="space-y-6">
                  <div className="surface-card p-6 space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="font-display text-base font-bold text-ink dark:text-white">
                        VahanJankari Connection &amp; Billing Tracker
                      </h2>
                      {health && (
                        <span className="text-xs font-mono text-muted dark:text-slate-400">
                          Provider: VahanJankari · Uptime: {health.uptimeSeconds}s
                        </span>
                      )}
                    </div>

                    {health ? (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 text-xs">
                          <div className="p-4 bg-slate-50 dark:bg-slate-800/70 border border-hairline dark:border-slate-700 rounded-xl">
                            <div className="text-muted dark:text-slate-400">VahanJankari RC Service</div>
                            <div className="font-mono font-semibold text-ink dark:text-white mt-1">
                              {health.vehicleApi.configured
                                ? 'Configured (Live)'
                                : 'Missing RC API Key'}
                            </div>
                            <div className="font-mono text-[11px] text-muted dark:text-slate-400 mt-1 truncate">
                              /api/vehicle/search
                            </div>
                          </div>
                          <div className="p-4 bg-slate-50 dark:bg-slate-800/70 border border-hairline dark:border-slate-700 rounded-xl">
                            <div className="text-muted dark:text-slate-400">VahanJankari DL Service</div>
                            <div className="font-mono font-semibold text-ink dark:text-white mt-1">
                              {health.dlApi.configured
                                ? 'Configured (Live)'
                                : 'Missing DL API Key'}
                            </div>
                            <div className="font-mono text-[11px] text-muted dark:text-slate-400 mt-1 truncate">
                              /api/dl/search
                            </div>
                          </div>
                          <div className="p-4 bg-slate-50 dark:bg-slate-800/70 border border-hairline dark:border-slate-700 rounded-xl">
                            <div className="text-muted dark:text-slate-400">eChallan API Endpoint</div>
                            <div
                              className={`font-mono font-semibold mt-1 ${
                                health.echallanApi?.configured
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {health.echallanApi?.configured
                                ? 'Configured (Live)'
                                : 'Awaiting ECHALLAN_API_URL'}
                            </div>
                            <div className="font-mono text-[11px] text-muted dark:text-slate-400 mt-1 truncate">
                              {health.echallanApi?.endpoint || 'Not configured'}
                            </div>
                          </div>
                          <div className="p-4 bg-slate-50 dark:bg-slate-800/70 border border-hairline dark:border-slate-700 rounded-xl">
                            <div className="text-muted dark:text-slate-400">FASTag API Endpoint</div>
                            <div
                              className={`font-mono font-semibold mt-1 ${
                                health.fastagApi?.configured
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {health.fastagApi?.configured
                                ? 'Configured (Live)'
                                : 'Awaiting FASTAG_API_URL'}
                            </div>
                            <div className="font-mono text-[11px] text-muted dark:text-slate-400 mt-1 truncate">
                              {health.fastagApi?.endpoint || 'Not configured'}
                            </div>
                          </div>
                          <div className="p-4 bg-slate-50 dark:bg-slate-800/70 border border-hairline dark:border-slate-700 rounded-xl">
                            <div className="text-muted dark:text-slate-400">
                              Duplicate Call Protection
                            </div>
                            <div className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 mt-1">
                              Active (30m Cache + Dedup)
                            </div>
                            <div className="text-[11px] text-muted dark:text-slate-400 mt-1">
                              Prevents double billing on Preview → Unlock
                            </div>
                          </div>
                        </div>

                        {health.billingSummary && (
                          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 text-xs">
                            <div className="p-3.5 rounded-xl border border-hairline dark:border-slate-800 bg-white dark:bg-slate-950">
                              <div className="text-muted dark:text-slate-400">Total Requests</div>
                              <div className="text-lg font-bold font-mono text-ink dark:text-white tabular-nums mt-0.5">
                                {health.billingSummary.totalCalls}
                              </div>
                            </div>
                            <div className="p-3.5 rounded-xl border border-hairline dark:border-slate-800 bg-white dark:bg-slate-950">
                              <div className="text-muted dark:text-slate-400">Charged Calls</div>
                              <div className="text-lg font-bold font-mono text-amber-700 dark:text-amber-400 tabular-nums mt-0.5">
                                {health.billingSummary.chargedCalls}
                              </div>
                            </div>
                            <div className="p-3.5 rounded-xl border border-hairline dark:border-slate-800 bg-white dark:bg-slate-950">
                              <div className="text-muted dark:text-slate-400">Duplicates Saved</div>
                              <div className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                                {health.billingSummary.cachedSaves}
                              </div>
                            </div>
                            <div className="p-3.5 rounded-xl border border-hairline dark:border-slate-800 bg-white dark:bg-slate-950">
                              <div className="text-muted dark:text-slate-400">SUCCESS</div>
                              <div className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                                {health.billingSummary.successCalls}
                              </div>
                            </div>
                            <div className="p-3.5 rounded-xl border border-hairline dark:border-slate-800 bg-white dark:bg-slate-950">
                              <div className="text-muted dark:text-slate-400">PENDING</div>
                              <div className="text-lg font-bold font-mono text-amber-700 dark:text-amber-400 tabular-nums mt-0.5">
                                {health.billingSummary.pendingCalls}
                              </div>
                            </div>
                            <div className="p-3.5 rounded-xl border border-hairline dark:border-slate-800 bg-white dark:bg-slate-950">
                              <div className="text-muted dark:text-slate-400">FAILED / ERR</div>
                              <div className="text-lg font-bold font-mono text-red-700 dark:text-red-400 tabular-nums mt-0.5">
                                {health.billingSummary.failedCalls}
                              </div>
                            </div>
                          </div>
                        )}
                      </>
                    ) : (
                      <p className="text-xs text-muted dark:text-slate-400">
                        Unable to retrieve server diagnostics.
                      </p>
                    )}
                  </div>

                  {/* VahanJankari Server Request & Billing Log Table */}
                  <div className="surface-card overflow-hidden">
                    <div className="px-6 py-4 border-b border-hairline dark:border-slate-800 flex items-center justify-between">
                      <h2 className="font-display text-base font-bold text-ink dark:text-white">
                        VahanJankari Request &amp; Billing Logs
                      </h2>
                      <span className="text-xs text-muted dark:text-slate-400">
                        Tracks charged field, cache hits &amp; status
                      </span>
                    </div>
                    {!health?.recentLogs?.length ? (
                      <div className="p-8 text-center text-xs text-muted dark:text-slate-400">
                        No VahanJankari verification requests recorded in this server session yet.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-hairline dark:border-slate-800 text-muted dark:text-slate-300">
                            <tr>
                              <th className="px-4 py-3 font-semibold">Time</th>
                              <th className="px-4 py-3 font-semibold">Type &amp; Number</th>
                              <th className="px-4 py-3 font-semibold">Status</th>
                              <th className="px-4 py-3 font-semibold">Charged</th>
                              <th className="px-4 py-3 font-semibold">PDF</th>
                              <th className="px-4 py-3 font-semibold">Source</th>
                              <th className="px-4 py-3 font-semibold text-right">Latency</th>
                              <th className="px-4 py-3 font-semibold">Details</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {health.recentLogs.map((entry) => (
                              <tr
                                key={entry.logId}
                                className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                              >
                                <td className="px-4 py-3 text-muted dark:text-slate-400 tabular-nums whitespace-nowrap">
                                  {new Date(entry.timestamp).toLocaleTimeString('en-IN')}
                                </td>
                                <td className="px-4 py-3 font-mono font-semibold text-ink dark:text-white whitespace-nowrap">
                                  {entry.serviceType === 'vehicle' ? 'RC' : 'DL'} ·{' '}
                                  {entry.queryNumber}
                                </td>
                                <td className="px-4 py-3 whitespace-nowrap">
                                  <StatusLabel
                                    tone={statusToTone(entry.providerStatus)}
                                    label={entry.providerStatus}
                                  />
                                </td>
                                <td className="px-4 py-3 font-mono whitespace-nowrap">
                                  {entry.charged === true
                                    ? 'YES (Billed)'
                                    : entry.charged === false
                                      ? 'NO'
                                      : '—'}
                                </td>
                                <td className="px-4 py-3 font-mono whitespace-nowrap text-slate-700 dark:text-slate-300">
                                  {entry.hasPdf ? 'Yes' : 'No'}
                                </td>
                                <td className="px-4 py-3 text-muted dark:text-slate-400 whitespace-nowrap">
                                  {entry.cached
                                    ? 'Cache Hit'
                                    : entry.deduplicated
                                      ? 'Deduped'
                                      : 'Live API'}
                                </td>
                                <td className="px-4 py-3 text-right font-mono tabular-nums text-muted dark:text-slate-400">
                                  {entry.durationMs}ms
                                </td>
                                <td className="px-4 py-3 text-muted dark:text-slate-400 max-w-xs truncate">
                                  {(entry.message || '').replace(/\bway\s*2\s*api\b|\bkwik\s*api\b/gi, 'VahanJankari')}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* VahanJankari BBPS Health & Request/Billing Tracker */}
                  {health?.kwikapiBbps && (
                    <div className="surface-card p-6 space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="font-display text-base font-bold text-ink dark:text-white">
                          VahanJankari BBPS (eChallan &amp; FASTag) Diagnostics &amp; Billing Tracker
                        </h2>
                        <span className="text-xs font-mono text-muted dark:text-slate-400">
                          ENV: {health.kwikapiBbps.environment.toUpperCase()} ·{' '}
                          {health.kwikapiBbps.configured
                            ? 'BBPS API Key Set'
                            : 'Missing BBPS API Key'}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                        <div className="p-3.5 rounded-xl border border-hairline dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                          <div className="text-muted dark:text-slate-400">BBPS Calls</div>
                          <div className="text-lg font-bold font-mono text-ink dark:text-white tabular-nums mt-0.5">
                            {health.kwikapiBbps.billingSummary.totalCalls}
                          </div>
                        </div>
                        <div className="p-3.5 rounded-xl border border-hairline dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                          <div className="text-muted dark:text-slate-400">Wallet Payments</div>
                          <div className="text-lg font-bold font-mono text-amber-700 dark:text-amber-400 tabular-nums mt-0.5">
                            {health.kwikapiBbps.billingSummary.chargedCalls}
                          </div>
                        </div>
                        <div className="p-3.5 rounded-xl border border-hairline dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                          <div className="text-muted dark:text-slate-400">SUCCESS</div>
                          <div className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                            {health.kwikapiBbps.billingSummary.successCalls}
                          </div>
                        </div>
                        <div className="p-3.5 rounded-xl border border-hairline dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                          <div className="text-muted dark:text-slate-400">PENDING</div>
                          <div className="text-lg font-bold font-mono text-amber-700 dark:text-amber-400 tabular-nums mt-0.5">
                            {health.kwikapiBbps.billingSummary.pendingCalls}
                          </div>
                        </div>
                        <div className="p-3.5 rounded-xl border border-hairline dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                          <div className="text-muted dark:text-slate-400">Cached Billers</div>
                          <div className="text-lg font-bold font-mono text-ink dark:text-white tabular-nums mt-0.5">
                            {health.kwikapiBbps.cachedBillerCount}
                          </div>
                        </div>
                      </div>

                      {health.kwikapiBbps.recentCalls.length > 0 ? (
                        <div className="overflow-x-auto border border-hairline dark:border-slate-800 rounded-xl">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-hairline dark:border-slate-800 text-muted dark:text-slate-300">
                              <tr>
                                <th className="px-4 py-2.5 font-semibold">Time</th>
                                <th className="px-4 py-2.5 font-semibold">Action / Service</th>
                                <th className="px-4 py-2.5 font-semibold">OPID / Order</th>
                                <th className="px-4 py-2.5 font-semibold">Status</th>
                                <th className="px-4 py-2.5 font-semibold">Charged</th>
                                <th className="px-4 py-2.5 font-semibold text-right">Latency</th>
                                <th className="px-4 py-2.5 font-semibold">Message</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {health.kwikapiBbps.recentCalls.map((call) => (
                                <tr key={call.id}>
                                  <td className="px-4 py-2.5 text-muted tabular-nums whitespace-nowrap">
                                    {new Date(call.timestamp).toLocaleTimeString('en-IN')}
                                  </td>
                                  <td className="px-4 py-2.5 font-mono font-semibold text-ink dark:text-white whitespace-nowrap">
                                    {call.action} · {call.service}
                                  </td>
                                  <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                    {call.opid || '—'} {call.orderId ? `/ ${call.orderId}` : ''}
                                  </td>
                                  <td className="px-4 py-2.5 whitespace-nowrap">
                                    <StatusLabel
                                      tone={statusToTone(call.providerStatus)}
                                      label={call.providerStatus}
                                    />
                                  </td>
                                  <td className="px-4 py-2.5 font-mono whitespace-nowrap">
                                    {call.charged ? 'YES' : 'NO'}
                                  </td>
                                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-muted dark:text-slate-400">
                                    {call.durationMs}ms
                                  </td>
                                  <td className="px-4 py-2.5 text-muted dark:text-slate-400 max-w-xs truncate">
                                    {call.message}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <div className="text-xs text-muted dark:text-slate-400">
                          No VahanJankari BBPS requests recorded in this server session yet.
                        </div>
                      )}
                    </div>
                  )}

                  <div className="surface-card overflow-hidden">
                    <div className="px-6 py-4 border-b border-hairline dark:border-slate-800">
                      <h2 className="font-display text-base font-bold text-ink dark:text-white">
                        Immutable Audit Logs
                      </h2>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-hairline dark:border-slate-800 text-muted dark:text-slate-300">
                          <tr>
                            <th className="px-5 py-3 font-semibold">Timestamp</th>
                            <th className="px-5 py-3 font-semibold">Action</th>
                            <th className="px-5 py-3 font-semibold">Actor</th>
                            <th className="px-5 py-3 font-semibold">Target</th>
                            <th className="px-5 py-3 font-semibold">Details</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {auditLogs.map((log) => (
                            <tr
                              key={log.logId}
                              className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                            >
                              <td className="px-5 py-3 text-muted dark:text-slate-400 tabular-nums whitespace-nowrap">
                                {fmtDate(log.createdAt)}
                              </td>
                              <td className="px-5 py-3 font-mono font-semibold text-ink dark:text-white">
                                {log.action}
                              </td>
                              <td className="px-5 py-3 text-slate-700 dark:text-slate-300">
                                {log.actorEmail || log.actorUid}
                              </td>
                              <td className="px-5 py-3 font-mono text-muted dark:text-slate-400">
                                {log.targetType}:{log.targetId}
                              </td>
                              <td className="px-5 py-3 text-muted dark:text-slate-400">
                                {log.details}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </PageTransition>
  );
}

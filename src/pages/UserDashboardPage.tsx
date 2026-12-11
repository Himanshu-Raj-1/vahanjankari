import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  History,
  LifeBuoy,
  RefreshCw,
  Search,
  Send,
  ShoppingBag,
  Trash2,
  User,
  Zap,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { SeoHead } from '../components/SeoHead';
import {
  PageTransition,
  SkeletonTableRows,
  StatusLabel,
  type SemanticTone,
} from '../components/ui/MotionPrimitives';
import {
  checkBbpsStatus,
  downloadBbpsReceiptPdf,
  downloadReportPdf,
  fetchMyCashfreeUnlockedReports,
  incrementCashfreeReportDownload,
  type CashfreeUnlockedReportDto,
} from '../lib/apiClient';
import {
  createSupportTicket,
  deleteSearchHistoryEntry,
  getUserBbpsTransactions,
  getUserOrders,
  getUserPayments,
  getUserReports,
  getUserSearchHistory,
  getUserSupportTickets,
  incrementReportDownload,
  updateOwnUserProfile,
  type BbpsTransactionDoc,
  type OrderDoc,
  type PaymentDoc,
  type ReportDoc,
  type SearchHistoryDoc,
  type SupportTicketDoc,
} from '../lib/firestoreService';

type DashTab = 'orders' | 'bbps' | 'reports' | 'payments' | 'history' | 'profile' | 'support';

function formatServiceLabel(serviceType: OrderDoc['serviceType']): string {
  if (serviceType === 'vehicle') return 'RC Download';
  if (serviceType === 'dl') return 'DL Download';
  if (serviceType === 'echallan') return 'eChallan Check';
  return 'FASTag Check';
}

function getSearchAgainUrl(serviceType: SearchHistoryDoc['serviceType'], queryNumber: string): string {
  if (serviceType === 'vehicle') return `/vehicle-check?reg=${encodeURIComponent(queryNumber)}`;
  if (serviceType === 'echallan') return `/echallan?reg=${encodeURIComponent(queryNumber)}`;
  if (serviceType === 'fastag') return `/fastag?reg=${encodeURIComponent(queryNumber)}`;
  return '/driving-licence';
}

function formatTs(ts: { toDate: () => Date } | null | undefined): string {
  if (!ts) return '—';
  try {
    return ts.toDate().toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

interface DashboardReportItem {
  reportId: string;
  orderId: string;
  serviceType: 'vehicle' | 'dl' | 'echallan' | 'fastag';
  queryNumber: string;
  mode: 'demo' | 'production';
  reportData: Record<string, unknown>;
  generatedAtIso: string;
  downloadCount: number;
  source: 'cashfree_neon' | 'firestore';
}

function formatIsoTs(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getOrderStatusTone(status: string): SemanticTone {
  if (status === 'approved' || status === 'verified' || status === 'SUCCESS') return 'success';
  if (status === 'payment_pending' || status === 'pending_verification' || status === 'PENDING') return 'warning';
  if (status === 'rejected' || status === 'FAILED') return 'danger';
  return 'info';
}

export function UserDashboardPage() {
  const { user, profile, authReady, t, language, setLanguage, openAuthModal, refreshProfile, portalSettings } =
    usePortal();

  const [tab, setTab] = useState<DashTab>('orders');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const [orders, setOrders] = useState<OrderDoc[]>([]);
  const [bbpsTxs, setBbpsTxs] = useState<BbpsTransactionDoc[]>([]);
  const [reports, setReports] = useState<DashboardReportItem[]>([]);
  const [payments, setPayments] = useState<PaymentDoc[]>([]);
  const [history, setHistory] = useState<SearchHistoryDoc[]>([]);
  const [tickets, setTickets] = useState<SupportTicketDoc[]>([]);
  const [downloadingId, setDownloadingId] = useState('');
  const [checkingBbpsId, setCheckingBbpsId] = useState('');
  const [bbpsLiveStatus, setBbpsLiveStatus] = useState<Record<string, { status: string; message: string }>>({});

  const [profileName, setProfileName] = useState('');
  const [profilePhone, setProfilePhone] = useState('');
  const [profileLang, setProfileLang] = useState<'en' | 'hi'>(language);
  const [profileSaved, setProfileSaved] = useState('');

  const [ticketForm, setTicketForm] = useState({
    orderId: '',
    subject: '',
    message: '',
  });
  const [ticketSaved, setTicketSaved] = useState('');

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError('');
    try {
      const [ord, bbps, firestoreRep, neonRepRes, pay, hist, tkts] = await Promise.all([
        getUserOrders(user.uid),
        getUserBbpsTransactions(user.uid).catch(() => [] as BbpsTransactionDoc[]),
        getUserReports(user.uid).catch(() => [] as ReportDoc[]),
        fetchMyCashfreeUnlockedReports().catch(() => ({
          ok: false,
          reports: [] as CashfreeUnlockedReportDto[],
        })),
        getUserPayments(user.uid),
        getUserSearchHistory(user.uid),
        getUserSupportTickets(user.uid),
      ]);

      const mergedByOrder = new Map<string, DashboardReportItem>();
      for (const nr of neonRepRes.reports || []) {
        mergedByOrder.set(nr.vahanOrderId, {
          reportId: nr.reportId,
          orderId: nr.vahanOrderId,
          serviceType: nr.serviceType,
          queryNumber: nr.queryNumber,
          mode: nr.mode,
          reportData: nr.reportData || {},
          generatedAtIso: nr.createdAtIso || new Date().toISOString(),
          downloadCount: nr.downloadCount || 0,
          source: 'cashfree_neon',
        });
      }
      for (const fr of firestoreRep) {
        if (!mergedByOrder.has(fr.orderId)) {
          mergedByOrder.set(fr.orderId, {
            reportId: fr.reportId,
            orderId: fr.orderId,
            serviceType: fr.serviceType,
            queryNumber: fr.queryNumber,
            mode: fr.mode,
            reportData: fr.reportData || {},
            generatedAtIso: fr.generatedAt?.toDate().toISOString() || '',
            downloadCount: fr.downloadCount || 0,
            source: 'firestore',
          });
        }
      }
      const mergedReports = Array.from(mergedByOrder.values()).sort((a, b) =>
        (b.generatedAtIso || '').localeCompare(a.generatedAtIso || ''),
      );

      setOrders(ord);
      setBbpsTxs(bbps);
      setReports(mergedReports);
      setPayments(pay);
      setHistory(hist);
      setTickets(tkts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard records.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (profile) {
      setProfileName(profile.displayName || '');
      setProfilePhone(profile.phoneNumber || '');
      setProfileLang(profile.language || language);
    }
  }, [profile, language]);

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setLoading(false);
      return;
    }
    void loadAll();
  }, [authReady, user, loadAll]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter(
      (o) =>
        o.orderId.toLowerCase().includes(q) ||
        o.queryNumber.toLowerCase().includes(q) ||
        (o.utr || '').toLowerCase().includes(q) ||
        o.status.toLowerCase().includes(q),
    );
  }, [orders, searchQuery]);

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return reports;
    return reports.filter(
      (r) =>
        r.reportId.toLowerCase().includes(q) ||
        r.orderId.toLowerCase().includes(q) ||
        r.queryNumber.toLowerCase().includes(q),
    );
  }, [reports, searchQuery]);

  const unlockedOrderIds = useMemo(
    () => new Set(reports.map((r) => r.orderId)),
    [reports],
  );

  const handleDownload = async (rep: DashboardReportItem) => {
    setDownloadingId(rep.reportId);
    setError('');
    try {
      const matchingOrder = orders.find((o) => o.orderId === rep.orderId);
      await downloadReportPdf({
        reportId: rep.reportId,
        orderId: rep.orderId,
        serviceType: rep.serviceType,
        queryNumber: rep.queryNumber,
        mode: rep.mode,
        utr: matchingOrder?.utr || '',
        generatedAtIso: rep.generatedAtIso || undefined,
        reportData: rep.reportData,
      });
      if (rep.source === 'cashfree_neon') {
        await incrementCashfreeReportDownload(rep.reportId).catch(() => {});
      } else {
        await incrementReportDownload(rep.reportId, rep.downloadCount).catch(() => {});
      }
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF download failed.');
    } finally {
      setDownloadingId('');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setProfileSaved('');
    setError('');
    try {
      await updateOwnUserProfile(user.uid, {
        displayName: profileName,
        phoneNumber: profilePhone,
        language: profileLang,
      });
      setLanguage(profileLang);
      await refreshProfile();
      setProfileSaved('Profile preferences saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update profile.');
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setTicketSaved('');
    setError('');
    try {
      const id = await createSupportTicket({
        userId: user.uid,
        name: profile?.displayName || user.displayName || 'Customer',
        contact: user.phoneNumber || user.email || user.uid,
        orderId: ticketForm.orderId,
        subject: ticketForm.subject,
        message: ticketForm.message,
      });
      setTicketForm({ orderId: '', subject: '', message: '' });
      setTicketSaved(`Support ticket ${id} submitted successfully.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit support ticket.');
    }
  };

  if (!authReady) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-16 text-center text-sm text-[#64748B] dark:text-slate-400">
        <SeoHead pageKey="dashboard" noindex />
        Checking session...
      </div>
    );
  }

  if (!user) {
    return (
      <PageTransition className="max-w-lg mx-auto px-4 py-16 text-center">
        <SeoHead pageKey="dashboard" noindex />
        <div className="surface-card rounded-2xl p-8 sm:p-10 space-y-4">
          <div className="w-12 h-12 rounded-xl bg-navy-50 dark:bg-slate-800 text-navy-900 dark:text-blue-400 inline-flex items-center justify-center mx-auto">
            <User className="w-5 h-5" />
          </div>
          <h1 className="text-xl font-bold text-navy-900 dark:text-white">{t.dashboard.title}</h1>
          <p className="text-sm text-[#64748B] dark:text-slate-400 leading-relaxed">
            Sign in with Email &amp; Password or Google to view your RC &amp; DL download orders,
            FASTag &amp; eChallan receipts, UPI payment status, and downloadable PDF reports.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal('Sign in to access your customer dashboard.')}
            className="btn-press px-6 py-2.5 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 rounded-xl shadow-xs"
          >
            {t.nav.signIn}
          </button>
        </div>
      </PageTransition>
    );
  }

  const tabs: Array<{ id: DashTab; label: string; count?: number; icon: React.ReactNode }> = [
    { id: 'orders', label: t.dashboard.tabs.orders, count: orders.length, icon: <ShoppingBag className="w-4 h-4" /> },
    { id: 'bbps', label: 'FASTag & eChallan', count: bbpsTxs.length, icon: <Zap className="w-4 h-4" /> },
    { id: 'reports', label: t.dashboard.tabs.reports, count: reports.length, icon: <FileText className="w-4 h-4" /> },
    { id: 'payments', label: t.dashboard.tabs.payments, count: payments.length, icon: <CreditCard className="w-4 h-4" /> },
    { id: 'history', label: t.dashboard.tabs.history, count: history.length, icon: <History className="w-4 h-4" /> },
    { id: 'profile', label: t.dashboard.tabs.profile, icon: <User className="w-4 h-4" /> },
    { id: 'support', label: t.dashboard.tabs.support, count: tickets.length, icon: <LifeBuoy className="w-4 h-4" /> },
  ];

  const activeTabMeta = tabs.find((item) => item.id === tab) || tabs[0];
  const initials = (profile?.displayName || user.displayName || user.email || 'VJ')
    .trim()
    .slice(0, 2)
    .toUpperCase();

  return (
    <PageTransition className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10">
      <SeoHead pageKey="dashboard" noindex />

      <div className="flex flex-col lg:flex-row gap-8 items-start">
        {/* SaaS Sidebar Navigation (Desktop) */}
        <aside className="w-full lg:w-64 shrink-0 space-y-5">
          <div className="surface-card rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-navy-900 dark:bg-royal-600 text-white font-display font-bold text-sm flex items-center justify-center shrink-0">
                {initials}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-navy-900 dark:text-white truncate">
                  {profile?.displayName || user.displayName || 'Customer Account'}
                </div>
                <div className="text-xs text-[#64748B] dark:text-slate-400 truncate">
                  {user.email}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-3 border-t border-[#E2E8F0] dark:border-slate-800">
              <Link
                to="/vehicle-check"
                className="btn-press px-3 py-2 text-xs font-semibold text-center text-white bg-royal-600 hover:bg-royal-700 rounded-lg whitespace-nowrap"
              >
                New RC Check
              </Link>
              <Link
                to="/fastag"
                className="btn-press px-3 py-2 text-xs font-semibold text-center text-navy-900 dark:text-slate-100 bg-navy-50 dark:bg-slate-800 hover:bg-navy-100 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap"
              >
                FASTag
              </Link>
            </div>
          </div>

          {/* Navigation Items (Sidebar on lg, horizontal strip on smaller screens) */}
          <nav
            aria-label="Customer Dashboard Navigation"
            className="surface-card rounded-2xl p-2 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible"
          >
            {tabs.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    setSearchQuery('');
                  }}
                  className={`flex items-center justify-between gap-2.5 px-3.5 py-2.5 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 lg:w-full ${
                    active
                      ? 'bg-navy-900 dark:bg-royal-600 text-white shadow-xs'
                      : 'text-[#64748B] dark:text-slate-300 hover:bg-navy-50 dark:hover:bg-slate-800 hover:text-navy-900 dark:hover:text-white'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5">
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                  {item.count !== undefined && (
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        active ? 'text-slate-200' : 'text-[#64748B] dark:text-slate-400'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main SaaS Workspace Viewport */}
        <div className="flex-1 min-w-0 w-full space-y-6">
          {/* Top Workspace Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#E2E8F0] dark:border-slate-800">
            <div>
              <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">
                <span>Dashboard</span>
                <span className="mx-1.5" aria-hidden="true">/</span>
                <span className="text-navy-900 dark:text-slate-200 font-semibold">{activeTabMeta.label}</span>
              </div>
              <h1 className="text-2xl font-extrabold text-navy-900 dark:text-white mt-1">
                {t.dashboard.title}
              </h1>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => void loadAll()}
                className="btn-press inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-navy-900 dark:text-slate-200 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
              <Link
                to="/driving-licence"
                className="btn-press px-4 py-2 text-xs font-semibold text-white bg-navy-900 dark:bg-royal-600 hover:bg-royal-600 dark:hover:bg-royal-500 rounded-xl whitespace-nowrap"
              >
                {t.nav.dlCheck}
              </Link>
            </div>
          </div>

          {/* Executive Stat Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="surface-card rounded-2xl p-5">
              <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Total Orders</div>
              <div className="text-2xl font-extrabold text-navy-900 dark:text-white tabular-nums mt-1.5 font-display">
                {orders.length}
              </div>
            </div>
            <div className="surface-card rounded-2xl p-5">
              <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Unlocked PDF Reports</div>
              <div className="text-2xl font-extrabold text-royal-600 dark:text-blue-400 tabular-nums mt-1.5 font-display">
                {reports.length}
              </div>
            </div>
            <div className="surface-card rounded-2xl p-5">
              <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Pending Payment</div>
              <div className="text-2xl font-extrabold text-accent-600 dark:text-accent-400 tabular-nums mt-1.5 font-display">
                {orders.filter((o) => o.status === 'payment_pending' && !unlockedOrderIds.has(o.orderId)).length}
              </div>
            </div>
            <div className="surface-card rounded-2xl p-5">
              <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">FASTag &amp; eChallan</div>
              <div className="text-2xl font-extrabold text-navy-900 dark:text-white tabular-nums mt-1.5 font-display">
                {bbpsTxs.length}
              </div>
            </div>
          </div>

          {error && (
            <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 flex items-start gap-2.5 text-xs text-red-800 dark:text-red-300">
              <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Contextual Search Bar for Orders / Reports */}
          {(tab === 'orders' || tab === 'reports') && !loading && (
            <div className="relative max-w-sm">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  tab === 'orders'
                    ? 'Filter by Order ID, vehicle number, or UTR...'
                    : 'Filter by Report ID or registration number...'
                }
                aria-label="Filter dashboard records"
                className="vj-input pl-10 pr-3.5 py-2 text-xs"
              />
            </div>
          )}

          {loading ? (
            <div className="surface-card rounded-2xl overflow-hidden">
              <SkeletonTableRows rows={5} />
            </div>
          ) : (
            <>
              {/* FASTAG & ECHALLAN BBPS TAB */}
              {tab === 'bbps' && (
                <div className="surface-card rounded-2xl overflow-hidden">
                  {bbpsTxs.length === 0 ? (
                    <div className="p-12 text-center space-y-4">
                      <div className="w-11 h-11 rounded-xl bg-navy-50 dark:bg-slate-800 text-royal-600 dark:text-blue-400 inline-flex items-center justify-center mx-auto">
                        <Zap className="w-5 h-5" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-navy-900 dark:text-white">
                          No FASTag or eChallan transactions yet
                        </p>
                        <p className="text-xs text-[#64748B] dark:text-slate-400">
                          Recharge your FASTag with ₹{portalSettings.fastagPaymentFee} service fee or check eChallans for FREE (PDF Report: ₹{portalSettings.echallanReportPrice ?? 10}).
                        </p>
                      </div>
                      <div className="flex flex-wrap justify-center gap-3 pt-1">
                        <Link
                          to="/fastag"
                          className="btn-press px-4 py-2 text-xs font-semibold text-white bg-royal-600 hover:bg-royal-700 rounded-xl"
                        >
                          FASTag Recharge (₹{portalSettings.fastagPaymentFee} fee)
                        </Link>
                        <Link
                          to="/echallan"
                          className="btn-press px-4 py-2 text-xs font-semibold text-navy-900 dark:text-slate-100 bg-navy-50 dark:bg-slate-800 hover:bg-navy-100 dark:hover:bg-slate-700 rounded-xl"
                        >
                          eChallan Check (Free · ₹{portalSettings.echallanReportPrice ?? 10} Report)
                        </Link>
                      </div>
                    </div>
                  ) : (
                    <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                      {bbpsTxs.map((tx) => {
                        const live = bbpsLiveStatus[tx.txId];
                        const origBill = tx.original_bill_amount ?? tx.billAmount;
                        const payFee = tx.payment_service_fee ?? tx.serviceFee;
                        const fetchFee = tx.fetching_fee || 0;
                        const finalPaid = tx.final_payable_amount ?? tx.totalPayable;
                        return (
                          <div
                            key={tx.txId}
                            className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs hover:bg-[#F8FAFC] dark:hover:bg-slate-800/30 transition-colors"
                          >
                            <div className="space-y-1.5 min-w-0">
                              <div className="font-mono text-[#64748B] dark:text-slate-400">
                                {tx.txId} {tx.kwikOrderId ? `· VahanJankari Order: ${tx.kwikOrderId}` : ''} · {formatTs(tx.createdAt)}
                              </div>
                              <div className="font-bold text-navy-900 dark:text-white text-sm">
                                {tx.serviceCategory === 'fastag' ? 'FASTag Recharge' : 'eChallan BBPS'} · {tx.billerName} (OPID: {tx.opid})
                              </div>
                              <div className="font-mono text-[#172033] dark:text-slate-300 tabular-nums">
                                Vehicle / Consumer: {tx.customerNumber} · Bill: ₹{origBill} + Payment Fee: ₹{payFee} = ₹{finalPaid}
                                {fetchFee > 0 ? ` (Fetching Fee ₹${fetchFee} paid separately)` : ''}
                              </div>
                              <div className="flex flex-wrap items-center gap-4 pt-0.5 text-[#64748B] dark:text-slate-400">
                                <span>
                                  Portal: <strong className="capitalize text-navy-900 dark:text-slate-200">{tx.portalPaymentStatus.replace(/_/g, ' ')}</strong>
                                </span>
                                {tx.fee_status && (
                                  <span>
                                    Fee Status: <strong className="capitalize text-navy-900 dark:text-slate-200">{tx.fee_status.replace(/_/g, ' ')}</strong>
                                  </span>
                                )}
                                <StatusLabel tone={getOrderStatusTone(tx.providerStatus)} label={tx.providerStatus} />
                                {tx.providerTxId && <span className="font-mono">TxID: {tx.providerTxId}</span>}
                                {tx.refundReference && (
                                  <span className="font-mono text-amber-700 dark:text-amber-400">
                                    Refund Ref: {tx.refundReference}
                                  </span>
                                )}
                              </div>
                              {live && (
                                <div className="font-mono text-royal-600 dark:text-blue-300 pt-1">
                                  Live VahanJankari Status: <strong>{live.status}</strong> — {live.message}
                                </div>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {tx.providerStatus === 'PENDING' && tx.kwikOrderId && (
                                <button
                                  type="button"
                                  disabled={checkingBbpsId === tx.txId}
                                  onClick={async () => {
                                    setCheckingBbpsId(tx.txId);
                                    setError('');
                                    try {
                                      const res = await checkBbpsStatus({
                                        serviceCategory: tx.serviceCategory,
                                        orderId: tx.kwikOrderId,
                                      });
                                      setBbpsLiveStatus((prev) => ({
                                        ...prev,
                                        [tx.txId]: { status: res.providerStatus, message: res.message },
                                      }));
                                    } catch (err) {
                                      setError(err instanceof Error ? err.message : 'Status check failed.');
                                    } finally {
                                      setCheckingBbpsId('');
                                    }
                                  }}
                                  className="btn-press inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold text-navy-900 dark:text-slate-200 bg-navy-50 dark:bg-slate-800 hover:bg-navy-100 dark:hover:bg-slate-700 border border-[#E2E8F0] dark:border-slate-700 rounded-xl whitespace-nowrap"
                                >
                                  <RefreshCw className={`w-3.5 h-3.5 ${checkingBbpsId === tx.txId ? 'animate-spin' : ''}`} />
                                  <span>Verify Status</span>
                                </button>
                              )}
                              {tx.providerStatus === 'SUCCESS' && tx.kwikOrderId && (
                                <button
                                  type="button"
                                  disabled={downloadingId === tx.txId}
                                  onClick={async () => {
                                    setDownloadingId(tx.txId);
                                    setError('');
                                    try {
                                      await downloadBbpsReceiptPdf({
                                        txId: tx.txId,
                                        kwikOrderId: tx.kwikOrderId,
                                        serviceCategory: tx.serviceCategory,
                                        billerName: tx.billerName,
                                        opid: tx.opid,
                                        customerNumber: tx.customerNumber,
                                        customerName: tx.customerName,
                                        billAmount: tx.original_bill_amount ?? tx.billAmount,
                                        serviceFee: tx.payment_service_fee ?? tx.serviceFee,
                                        fetchingFee: tx.fetching_fee || 0,
                                        providerStatus: 'SUCCESS',
                                        providerTxId: tx.providerTxId,
                                        operatorRef: tx.operatorRef,
                                        bbpsRefId: tx.bbpsRefId,
                                        utr: tx.utr,
                                        environment: tx.environment,
                                        completedAtIso: tx.updatedAt?.toDate().toISOString(),
                                      });
                                    } catch (err) {
                                      setError(err instanceof Error ? err.message : 'PDF receipt download failed.');
                                    } finally {
                                      setDownloadingId('');
                                    }
                                  }}
                                  className="btn-press inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-xl whitespace-nowrap"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  <span>{downloadingId === tx.txId ? 'Downloading...' : 'PDF Receipt'}</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* ORDERS TAB */}
              {tab === 'orders' && (
                <div className="surface-card rounded-2xl overflow-hidden">
                  {filteredOrders.length === 0 ? (
                    <div className="p-12 text-center space-y-4">
                      <div className="w-11 h-11 rounded-xl bg-navy-50 dark:bg-slate-800 text-royal-600 dark:text-blue-400 inline-flex items-center justify-center mx-auto">
                        <ShoppingBag className="w-5 h-5" />
                      </div>
                      <p className="text-sm font-semibold text-navy-900 dark:text-white">
                        {orders.length === 0
                          ? 'You have not created any report orders yet.'
                          : 'No orders match your search filter.'}
                      </p>
                      {orders.length === 0 && (
                        <Link
                          to="/vehicle-check"
                          className="btn-press inline-block px-5 py-2.5 text-xs font-semibold text-white bg-royal-600 hover:bg-royal-700 rounded-xl"
                        >
                          Start Your First {t.nav.vehicleCheck}
                        </Link>
                      )}
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#F8FAFC] dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-300">
                          <tr>
                            <th className="px-5 py-3.5 font-semibold">Order ID</th>
                            <th className="px-5 py-3.5 font-semibold">Type &amp; Number</th>
                            <th className="px-5 py-3.5 font-semibold text-right">Amount</th>
                            <th className="px-5 py-3.5 font-semibold">UTR</th>
                            <th className="px-5 py-3.5 font-semibold">Status</th>
                            <th className="px-5 py-3.5 font-semibold">Created</th>
                            <th className="px-5 py-3.5 font-semibold text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                          {filteredOrders.map((ord) => {
                            const isUnlocked = ord.status === 'approved' || unlockedOrderIds.has(ord.orderId);
                            return (
                              <tr key={ord.orderId} className="hover:bg-[#F8FAFC] dark:hover:bg-slate-800/40 transition-colors">
                                <td className="px-5 py-3.5 font-mono font-semibold text-navy-900 dark:text-white whitespace-nowrap">
                                  {ord.orderId}
                                </td>
                                <td className="px-5 py-3.5 whitespace-nowrap">
                                  <span className="font-mono font-bold text-navy-900 dark:text-white">
                                    {ord.queryNumber}
                                  </span>
                                  <span className="text-[#64748B] dark:text-slate-400 ml-2">
                                    {formatServiceLabel(ord.serviceType)}
                                  </span>
                                </td>
                                <td className="px-5 py-3.5 text-right font-mono tabular-nums font-semibold text-navy-900 dark:text-slate-200 whitespace-nowrap">
                                  ₹{ord.amount}
                                </td>
                                <td className="px-5 py-3.5 font-mono text-[#172033] dark:text-slate-300 whitespace-nowrap">
                                  {ord.utr || '—'}
                                </td>
                                <td className="px-5 py-3.5 whitespace-nowrap">
                                  <StatusLabel
                                    tone={isUnlocked ? 'success' : getOrderStatusTone(ord.status)}
                                    label={isUnlocked ? 'Verified & Unlocked' : ord.status.replace('_', ' ')}
                                  />
                                </td>
                                <td className="px-5 py-3.5 text-[#64748B] dark:text-slate-400 tabular-nums whitespace-nowrap">
                                  {formatTs(ord.createdAt)}
                                </td>
                                <td className="px-5 py-3.5 text-right whitespace-nowrap">
                                  <Link
                                    to={`/payment/${ord.orderId}`}
                                    className="inline-flex items-center gap-1 font-semibold text-royal-600 dark:text-blue-400 hover:text-royal-700 dark:hover:text-blue-300"
                                  >
                                    <span>
                                      {isUnlocked
                                        ? 'Open Report & PDF'
                                        : ord.status === 'awaiting_payment'
                                          ? 'Pay via Cashfree'
                                          : 'Open Order'}
                                    </span>
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </Link>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* REPORTS TAB */}
              {tab === 'reports' && (
                <div className="surface-card rounded-2xl overflow-hidden">
                  {filteredReports.length === 0 ? (
                    <div className="p-12 text-center space-y-2">
                      <p className="text-sm font-semibold text-navy-900 dark:text-white">
                        {reports.length === 0
                          ? 'No unlocked reports yet.'
                          : 'No reports match your search.'}
                      </p>
                      <p className="text-xs text-[#64748B] dark:text-slate-400">
                        Reports appear here automatically as soon as your Cashfree payment is verified.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                      {filteredReports.map((rep) => (
                        <div
                          key={rep.reportId}
                          className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#F8FAFC] dark:hover:bg-slate-800/30 transition-colors"
                        >
                          <div>
                            <div className="text-xs text-[#64748B] dark:text-slate-400 font-mono">
                              {rep.reportId} · Order {rep.orderId} · {formatServiceLabel(rep.serviceType)}
                            </div>
                            <div className="text-base font-mono font-bold text-navy-900 dark:text-white mt-0.5">
                              {rep.queryNumber}
                            </div>
                            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1 tabular-nums">
                              Generated {formatIsoTs(rep.generatedAtIso)} · Downloads: {rep.downloadCount}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2.5">
                            <Link
                              to={`/payment/${rep.orderId}`}
                              className="btn-press px-3.5 py-2 text-xs font-semibold text-navy-900 dark:text-slate-200 bg-navy-50 dark:bg-slate-800 hover:bg-navy-100 dark:hover:bg-slate-700 border border-[#E2E8F0] dark:border-slate-700 rounded-xl whitespace-nowrap"
                            >
                              {t.common.viewReport}
                            </Link>
                            {typeof rep.reportData?.providerPdfUrl === 'string' &&
                              /^https:\/\//i.test(rep.reportData.providerPdfUrl.trim()) && (
                                <a
                                  href={rep.reportData.providerPdfUrl.trim()}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="btn-press inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl whitespace-nowrap"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                  <span>Official PDF</span>
                                </a>
                              )}
                            <button
                              type="button"
                              disabled={downloadingId === rep.reportId}
                              onClick={() => void handleDownload(rep)}
                              className="btn-press inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-xl whitespace-nowrap"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>{downloadingId === rep.reportId ? 'Preparing PDF...' : t.common.downloadPdf}</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* PAYMENTS TAB */}
              {tab === 'payments' && (
                <div className="surface-card rounded-2xl overflow-hidden">
                  {payments.length === 0 ? (
                    <div className="p-12 text-center text-sm text-[#64748B] dark:text-slate-400">
                      No UPI UTR submissions recorded yet.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#F8FAFC] dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-300">
                          <tr>
                            <th className="px-5 py-3.5 font-semibold">Payment ID</th>
                            <th className="px-5 py-3.5 font-semibold">Order ID</th>
                            <th className="px-5 py-3.5 font-semibold">UTR Reference</th>
                            <th className="px-5 py-3.5 font-semibold text-right">Amount</th>
                            <th className="px-5 py-3.5 font-semibold">Status</th>
                            <th className="px-5 py-3.5 font-semibold">Notes / Refund Ref</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                          {payments.map((pay) => (
                            <tr key={pay.paymentId} className="hover:bg-[#F8FAFC] dark:hover:bg-slate-800/40 transition-colors">
                              <td className="px-5 py-3.5 font-mono text-navy-900 dark:text-white whitespace-nowrap">
                                {pay.paymentId}
                              </td>
                              <td className="px-5 py-3.5 font-mono text-[#172033] dark:text-slate-300 whitespace-nowrap">
                                {pay.orderId}
                              </td>
                              <td className="px-5 py-3.5 font-mono font-bold text-navy-900 dark:text-white whitespace-nowrap">
                                {pay.utr}
                              </td>
                              <td className="px-5 py-3.5 text-right font-mono tabular-nums font-semibold text-navy-900 dark:text-slate-200 whitespace-nowrap">
                                ₹{pay.amount}
                              </td>
                              <td className="px-5 py-3.5 whitespace-nowrap">
                                <StatusLabel
                                  tone={getOrderStatusTone(pay.status)}
                                  label={pay.status.replace('_', ' ')}
                                />
                              </td>
                              <td className="px-5 py-3.5 text-[#64748B] dark:text-slate-400">
                                {pay.refundReference
                                  ? `Refund Ref: ${pay.refundReference}`
                                  : pay.rejectionReason || '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* SEARCH HISTORY TAB */}
              {tab === 'history' && (
                <div className="surface-card rounded-2xl overflow-hidden">
                  {history.length === 0 ? (
                    <div className="p-12 text-center text-sm text-[#64748B] dark:text-slate-400">
                      Your RC Download and DL Download preview lookups will appear here when signed in.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                      {history.map((item) => (
                        <div
                          key={item.searchId}
                          className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F8FAFC] dark:hover:bg-slate-800/30 transition-colors"
                        >
                          <div>
                            <div className="flex items-center gap-2 text-sm">
                              <span className="font-mono font-bold text-navy-900 dark:text-white">
                                {item.queryNumber}
                              </span>
                              <span className="text-xs text-[#64748B] dark:text-slate-400">
                                · {formatServiceLabel(item.serviceType)} · {item.status}
                              </span>
                            </div>
                            <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
                              {item.maskedSummary}
                            </p>
                            <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5 tabular-nums">
                              {formatTs(item.createdAt)}
                            </p>
                          </div>
                          <div className="flex items-center gap-3">
                            <Link
                              to={getSearchAgainUrl(item.serviceType, item.queryNumber)}
                              className="text-xs font-semibold text-royal-600 dark:text-blue-400 hover:text-royal-700 dark:hover:text-blue-300"
                            >
                              Search Again
                            </Link>
                            <button
                              type="button"
                              onClick={async () => {
                                await deleteSearchHistoryEntry(item.searchId);
                                await loadAll();
                              }}
                              aria-label="Delete search history entry"
                              className="p-2 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* PROFILE TAB */}
              {tab === 'profile' && (
                <div className="surface-card rounded-2xl p-6 sm:p-8 max-w-2xl">
                  <h2 className="text-lg font-bold text-navy-900 dark:text-white mb-5">Account Profile</h2>
                  <form onSubmit={handleSaveProfile} className="space-y-4">
                    <div>
                      <label
                        htmlFor="prof-name"
                        className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1.5"
                      >
                        Display Name
                      </label>
                      <input
                        id="prof-name"
                        type="text"
                        value={profileName}
                        onChange={(e) => setProfileName(e.target.value)}
                        className="vj-input px-3.5 py-2.5 text-sm"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="prof-phone"
                        className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1.5"
                      >
                        Contact Mobile Number (Optional)
                      </label>
                      <input
                        id="prof-phone"
                        type="tel"
                        value={profilePhone}
                        onChange={(e) => setProfilePhone(e.target.value)}
                        placeholder="+91 9876543210"
                        className="vj-input px-3.5 py-2.5 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="prof-lang"
                        className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1.5"
                      >
                        Preferred Language
                      </label>
                      <select
                        id="prof-lang"
                        value={profileLang}
                        onChange={(e) => setProfileLang(e.target.value === 'hi' ? 'hi' : 'en')}
                        className="vj-input px-3.5 py-2.5 text-sm"
                      >
                        <option value="en">English</option>
                        <option value="hi">हिंदी (Hindi)</option>
                      </select>
                    </div>

                    {profileSaved && (
                      <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>{profileSaved}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      className="btn-press px-5 py-2.5 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 rounded-xl shadow-xs"
                    >
                      Save Profile Changes
                    </button>
                  </form>
                </div>
              )}

              {/* SUPPORT TAB */}
              {tab === 'support' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-6 surface-card rounded-2xl p-6">
                    <h2 className="text-base font-bold text-navy-900 dark:text-white mb-4">
                      Submit Order Support Ticket
                    </h2>
                    <form onSubmit={handleCreateTicket} className="space-y-4">
                      <div>
                        <label
                          htmlFor="sup-order"
                          className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1.5"
                        >
                          Related Order ID (optional)
                        </label>
                        <select
                          id="sup-order"
                          value={ticketForm.orderId}
                          onChange={(e) => setTicketForm((p) => ({ ...p, orderId: e.target.value }))}
                          className="vj-input px-3.5 py-2.5 text-sm font-mono"
                        >
                          <option value="">General Inquiry</option>
                          {orders.map((o) => (
                            <option key={o.orderId} value={o.orderId}>
                              {o.orderId} — {o.queryNumber}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor="sup-sub"
                          className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1.5"
                        >
                          Subject
                        </label>
                        <input
                          id="sup-sub"
                          type="text"
                          required
                          value={ticketForm.subject}
                          onChange={(e) => setTicketForm((p) => ({ ...p, subject: e.target.value }))}
                          placeholder="UTR verification or report download help"
                          className="vj-input px-3.5 py-2.5 text-sm"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="sup-msg"
                          className="block text-xs font-semibold text-[#172033] dark:text-slate-300 mb-1.5"
                        >
                          Details
                        </label>
                        <textarea
                          id="sup-msg"
                          rows={4}
                          required
                          value={ticketForm.message}
                          onChange={(e) => setTicketForm((p) => ({ ...p, message: e.target.value }))}
                          className="vj-input px-3.5 py-2.5 text-sm"
                        />
                      </div>
                      {ticketSaved && (
                        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 text-xs text-emerald-800 dark:text-emerald-300">
                          {ticketSaved}
                        </div>
                      )}
                      <button
                        type="submit"
                        className="btn-press inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 rounded-xl shadow-xs"
                      >
                        <Send className="w-4 h-4" />
                        <span>Submit Ticket</span>
                      </button>
                    </form>
                  </div>

                  <div className="lg:col-span-6 surface-card rounded-2xl p-6">
                    <h2 className="text-base font-bold text-navy-900 dark:text-white mb-4">
                      Your Support Tickets
                    </h2>
                    {tickets.length === 0 ? (
                      <p className="text-sm text-[#64748B] dark:text-slate-400">
                        No support tickets submitted yet.
                      </p>
                    ) : (
                      <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                        {tickets.map((tk) => (
                          <div key={tk.ticketId} className="py-4 first:pt-0 last:pb-0">
                            <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-slate-400">
                              <span className="font-mono">{tk.ticketId}</span>
                              <StatusLabel tone={tk.status === 'resolved' ? 'success' : 'info'} label={tk.status} />
                            </div>
                            <div className="text-sm font-bold text-navy-900 dark:text-white mt-1.5">
                              {tk.subject}
                            </div>
                            <p className="text-xs text-[#64748B] dark:text-slate-400 mt-1 leading-relaxed">
                              {tk.message}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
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

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  FileText,
  Globe,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Users,
  Wallet,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import {
  adminUpdateRolePricingApi,
  fetchAdminApiHealth,
  type AdminHealthDiagnostics,
} from '../lib/apiClient';
import {
  adminListAuditLogs,
  adminListOrders,
  adminListPayments,
  adminListReports,
  adminListSearchHistory,
  adminListUsers,
  adminUpdateReportStatus,
  adminUpdateUserStatus,
  savePortalSettings,
  type AuditLogDoc,
  type OrderDoc,
  type PaymentDoc,
  type ReportDoc,
  type SearchHistoryDoc,
  type UserProfileDoc,
} from '../lib/firestoreService';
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
  | 'partners'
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
      'Supabase PostgreSQL-backed Cashfree transaction ledger, server verification, signed webhook logs, CSV export, and Admin reconciliation.',
  },
  payments: {
    title: 'Payment Ledger Archive',
    subtitle:
      'Read-only archive of synced payment records and preserved historical payments. Manage live verification in Cashfree Payments.',
  },
  partners: {
    title: 'Used Car Dealer Partner Panel',
    subtitle:
      'Verify partner registration payments (₹255 default), approve dealers, assign Partner IDs, manage suspensions, and answer partner tickets.',
  },
  orders: {
    title: 'Orders Ledger',
    subtitle: 'Complete audit log of customer RC and DL download orders.',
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
    subtitle: 'Configure authoritative RC/DL service pricing, role rates, and support desk details. Payments are handled exclusively via Cashfree.',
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
  const [reports, setReports] = useState<ReportDoc[]>([]);
  const [searches, setSearches] = useState<SearchHistoryDoc[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogDoc[]>([]);
  const [health, setHealth] = useState<AdminHealthDiagnostics | null>(null);

  const [confirmPricingChange, setConfirmPricingChange] = useState(false);
  const [settingsForm, setSettingsForm] = useState({
    reportPrice: portalSettings.reportPrice,
    partnerReportPrice: portalSettings.partnerReportPrice ?? 20,
    partnerRegistrationFee: portalSettings.partnerRegistrationFee ?? 255,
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
      const [u, o, p, r, s, a, h] = await Promise.all([
        adminListUsers(),
        adminListOrders(),
        adminListPayments(),
        adminListReports(),
        adminListSearchHistory(),
        adminListAuditLogs(),
        fetchAdminApiHealth().catch(() => null),
      ]);
      setUsers(u);
      setOrders(o);
      setPayments(p);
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

      await adminUpdateRolePricingApi({
        normalReportPrice: reportPrice,
        partnerReportPrice,
        partnerRegistrationFee,
      });

      await savePortalSettings(
        {
          ...settingsForm,
          reportPrice,
          partnerReportPrice,
          partnerRegistrationFee,
          updatedBy: user.uid,
        },
        user.uid,
        user.email || user.uid,
      );
      await refreshPortalSettings();
      setConfirmPricingChange(false);
      setNotice(
        `Saved role pricing (Normal ₹${reportPrice} · Partner ₹${partnerReportPrice} · Partner Reg ₹${partnerRegistrationFee}) and portal configuration.`,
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

  // Live computed operational breakdown
  const liveBreakdown = useMemo(() => {
    const totalPay = payments.length;
    const verifiedPay = payments.filter((p) => p.status === 'verified').length;
    const pendingPay = payments.filter((p) => p.status === 'pending_verification').length;
    const rejectedPay = payments.filter((p) => p.status === 'rejected').length;
    const refundedPay = payments.filter((p) => p.status === 'refunded').length;

    const rcOrders = orders.filter((o) => o.serviceType === 'vehicle').length;
    const dlOrders = orders.filter((o) => o.serviceType === 'dl').length;
    const totalServices = rcOrders + dlOrders;

    return {
      totalPay,
      verifiedPay,
      pendingPay,
      rejectedPay,
      refundedPay,
      rcOrders,
      dlOrders,
      totalServices,
    };
  }, [payments, orders]);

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
              This console is restricted to server-verified portal administrators. Sign in with an
              authorized administrator email or Google account to manage Cashfree payments,
              partners, orders, and portal settings.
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
          label: 'Payment Archive',
          icon: <Wallet className="w-4 h-4" />,
          count: payments.length,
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
                    {liveBreakdown.totalServices} RC &amp; DL orders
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

              {/* 1. PAYMENT LEDGER ARCHIVE (READ-ONLY — LIVE PAYMENTS VIA CASHFREE) */}
              {tab === 'payments' && (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 text-xs text-blue-950 dark:text-blue-200 leading-relaxed">
                    <strong>Payment Ledger Archive:</strong>{' '}
                    All active customer payments are verified automatically via Cashfree. Use the{' '}
                    <button
                      type="button"
                      onClick={() => setTab('cashfree')}
                      className="font-bold underline cursor-pointer"
                    >
                      Cashfree Payments
                    </button>{' '}
                    tab to re-verify orders, inspect signed webhooks, or reconcile RC and DL payments.
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        ['all', 'All Payments'],
                        ['verified', 'Verified'],
                        ['pending_verification', 'Pending'],
                        ['rejected', 'Rejected'],
                        ['refunded', 'Refunded'],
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
                          No payment records found
                        </p>
                        <p className="text-xs text-muted dark:text-slate-400">
                          No payment records match this filter right now.
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-hairline dark:divide-slate-800">
                        {filteredPayments.map((pay) => {
                          const ord = orders.find((o) => o.orderId === pay.orderId);
                          return (
                            <div key={pay.paymentId} className="p-6 space-y-2">
                              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                                <div className="space-y-1.5">
                                  <div className="text-xs font-mono text-muted dark:text-slate-400">
                                    Payment {pay.paymentId} · Order {pay.orderId} ·{' '}
                                    {fmtDate(pay.createdAt)}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
                                    <span className="font-mono font-bold text-ink dark:text-white">
                                      Ref: {pay.utr}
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
                                      Customer: {ord.userEmail || ord.userPhone || ord.userId}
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
                                    View Receipt
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                )}
                              </div>

                              {pay.refundReference && (
                                <div className="text-xs text-amber-800 dark:text-amber-400 font-mono">
                                  Refund Reference: {pay.refundReference}
                                </div>
                              )}
                              {pay.rejectionReason && (
                                <div className="text-xs text-red-700 dark:text-red-400">
                                  Note: {pay.rejectionReason}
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
                    Pricing &amp; Portal Configuration
                  </h2>
                  <p className="text-xs text-muted dark:text-slate-400 mb-6">
                    Changes take effect immediately across pricing displays, Supabase PostgreSQL
                    order validation, and Cashfree Production checkout.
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
                              Portal settings currently store legacy{' '}
                              <strong>₹{portalSettings.partnerRegistrationFee}</strong> for Partner
                              Registration Fee. Set it to <strong>₹255</strong> and save to sync
                              live checkout &amp; backend validation.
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
                          immediately to backend validation and Supabase PostgreSQL settings.
                        </span>
                      </label>
                    </div>

                    <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 text-xs text-blue-950 dark:text-blue-200 leading-relaxed">
                      <strong>Cashfree Production Payment Gateway Active:</strong> All customer RC,
                      DL, and Partner registration payments are processed exclusively through Cashfree
                      and persisted in Supabase PostgreSQL.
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
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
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

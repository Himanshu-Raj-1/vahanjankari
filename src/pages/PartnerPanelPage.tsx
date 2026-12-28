import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Building2,
  Car,
  CreditCard,
  Download,
  ExternalLink,
  Headphones,
  IdCard,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  ShieldAlert,
  ShieldCheck,
  User as UserIcon,
  X,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import {
  getUserOrders,
  getUserReports,
  type OrderDoc,
  type ReportDoc,
} from '../lib/firestoreService';
import {
  listMyPartnerNotifications,
  listMyPartnerPayments,
  listMyPartnerTickets,
  type PartnerNotificationDoc,
  type PartnerPaymentDoc,
  type PartnerSupportTicketDoc,
} from '../lib/partnerFirestoreService';
import {
  PartnerDlServiceView,
  PartnerDownloadHistoryView,
  PartnerNotificationsView,
  PartnerPaymentHistoryView,
  PartnerProfileView,
  PartnerRcServiceView,
  PartnerSupportView,
} from '../components/PartnerPanelSubViews';
import { SeoHead } from '../components/SeoHead';

export type PartnerTab =
  | 'dashboard'
  | 'rc'
  | 'dl'
  | 'downloads'
  | 'payments'
  | 'profile'
  | 'notifications'
  | 'support';

function pathToTab(pathname: string): PartnerTab {
  if (pathname.startsWith('/partner/rc')) return 'rc';
  if (pathname.startsWith('/partner/dl')) return 'dl';
  if (pathname.startsWith('/partner/downloads')) return 'downloads';
  if (pathname.startsWith('/partner/payments')) return 'payments';
  if (pathname.startsWith('/partner/profile')) return 'profile';
  if (pathname.startsWith('/partner/notifications')) return 'notifications';
  if (pathname.startsWith('/partner/support')) return 'support';
  return 'dashboard';
}

export function PartnerPanelPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    user,
    authReady,
    partnerApplication,
    partnerProfile,
    partnerLoading,
    isApprovedPartner,
    isSuspendedPartner,
    portalSettings,
    refreshPartnerState,
    logout,
  } = usePortal();

  const activeTab = pathToTab(location.pathname);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [orders, setOrders] = useState<OrderDoc[]>([]);
  const [reports, setReports] = useState<ReportDoc[]>([]);
  const [partnerPayments, setPartnerPayments] = useState<PartnerPaymentDoc[]>([]);
  const [notifications, setNotifications] = useState<PartnerNotificationDoc[]>([]);
  const [tickets, setTickets] = useState<PartnerSupportTicketDoc[]>([]);
  const [dataLoading, setDataLoading] = useState(true);

  const loadPartnerData = useCallback(async () => {
    if (!user?.uid || !user.emailVerified) {
      setDataLoading(false);
      return;
    }
    setDataLoading(true);
    try {
      const [ordList, repList, payList, notifList, tktList] = await Promise.all([
        getUserOrders(user.uid).catch(() => []),
        getUserReports(user.uid).catch(() => []),
        listMyPartnerPayments(user.uid).catch(() => []),
        listMyPartnerNotifications(user.uid).catch(() => []),
        listMyPartnerTickets(user.uid).catch(() => []),
      ]);
      setOrders(ordList);
      setReports(repList);
      setPartnerPayments(payList);
      setNotifications(notifList);
      setTickets(tktList);
    } finally {
      setDataLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadPartnerData();
  }, [loadPartnerData, isApprovedPartner]);

  const stats = useMemo(() => {
    const rcOrders = orders.filter((o) => o.serviceType === 'vehicle');
    const dlOrders = orders.filter((o) => o.serviceType === 'dl');
    const rcDlOrders = [...rcOrders, ...dlOrders];
    const successful = rcDlOrders.filter((o) => o.status === 'approved').length;
    const failed = rcDlOrders.filter(
      (o) => o.status === 'rejected' || o.status === 'refunded',
    ).length;
    const totalDownloads = reports
      .filter((r) => r.serviceType === 'vehicle' || r.serviceType === 'dl')
      .reduce((sum, r) => sum + Math.max(1, Number(r.downloadCount) || 0), 0);
    return {
      totalRc: rcOrders.length,
      totalDl: dlOrders.length,
      successful,
      failed,
      totalDownloads,
    };
  }, [orders, reports]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  const seoHead = (
    <SeoHead
      title="Partner Panel | VahanJankari"
      description="Private VahanJankari Dealer Partner dashboard."
      canonicalPath={location.pathname}
      noindex
    />
  );

  // Access Control Guard (Module 18 Cases 1–8)
  if (!authReady || partnerLoading) {
    return (
      <div className="flex min-h-[65vh] items-center justify-center bg-[#F8FAFC] dark:bg-slate-950">
        {seoHead}
        <Loader2 className="h-7 w-7 animate-spin text-[#2563EB]" />
      </div>
    );
  }

  // Case 1: Unauthenticated User
  if (!user) {
    return (
      <div className="min-h-[70vh] bg-[#F8FAFC] dark:bg-slate-950 py-16 px-4">
        {seoHead}
        <div className="mx-auto max-w-md rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
          <Building2 className="mx-auto h-11 w-11 text-[#142B4A] dark:text-[#2563EB]" />
          <h1 className="mt-4 text-xl font-bold text-[#142B4A] dark:text-white">
            Partner Sign-In Required
          </h1>
          <p className="mt-2 text-sm text-[#64748B] dark:text-slate-400">
            Please sign in with your approved VahanJankari Partner account to access the Partner Panel.
          </p>
          <div className="mt-6 flex flex-col gap-2.5">
            <Link
              to="/partner/login"
              className="rounded-lg bg-[#142B4A] dark:bg-[#2563EB] px-5 py-2.5 text-sm font-bold text-white"
            >
              Partner Login
            </Link>
            <Link
              to="/partner/register"
              className="rounded-lg border border-[#E2E8F0] dark:border-slate-700 px-5 py-2.5 text-sm font-semibold text-[#172033] dark:text-slate-200"
            >
              Become a Partner (₹{portalSettings.partnerRegistrationFee ?? 255})
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Case 2: No approved partner profile yet (Not registered, Paid & Pending Admin Approval, Under Review, Correction, Rejected)
  if (!partnerProfile || (!isApprovedPartner && !isSuspendedPartner)) {
    return (
      <div className="min-h-[70vh] bg-[#F8FAFC] dark:bg-slate-950 py-16 px-4">
        {seoHead}
        <div className="mx-auto max-w-lg rounded-xl border border-amber-200 dark:border-amber-900/50 bg-white dark:bg-slate-900 p-8 text-center space-y-4">
          <AlertTriangle className="mx-auto h-11 w-11 text-amber-600" />
          <h1 className="text-xl font-extrabold text-[#142B4A] dark:text-white">
            {partnerApplication
              ? 'Partner Panel Locked Pending Admin Approval'
              : 'Partner Registration Required'}
          </h1>
          <p className="text-sm text-[#64748B] dark:text-slate-400">
            {partnerApplication
              ? `Your application (${partnerApplication.applicationRef}) is currently "${partnerApplication.applicationStatus.replace(/_/g, ' ').toUpperCase()}". Partner RC & DL services at ₹${portalSettings.partnerReportPrice ?? 20} unlock immediately after Admin approves your verification.`
              : 'You do not have an approved Used Car Dealer Partner account yet. Register once for ₹' +
                (portalSettings.partnerRegistrationFee ?? 255) +
                ' lifetime access.'}
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            {partnerApplication ? (
              <Link
                to="/partner/status"
                className="inline-flex items-center gap-2 rounded-lg bg-[#142B4A] dark:bg-[#2563EB] px-5 py-2.5 text-sm font-bold text-white"
              >
                Track Application Status
                <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <Link
                to="/partner/register"
                className="inline-flex items-center gap-2 rounded-lg bg-[#F59E0B] px-5 py-2.5 text-sm font-bold text-[#142B4A]"
              >
                Register as a Partner
                <ArrowRight className="h-4 w-4" />
              </Link>
            )}
          </div>
        </div>
      </div>
    );
  }

  const navItems: Array<{
    key: PartnerTab;
    label: string;
    path: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    restricted?: boolean;
  }> = [
    { key: 'dashboard', label: 'Dashboard', path: '/partner/dashboard', icon: LayoutDashboard },
    { key: 'rc', label: 'RC Services', path: '/partner/rc', icon: Car, restricted: true },
    { key: 'dl', label: 'DL Services', path: '/partner/dl', icon: IdCard, restricted: true },
    { key: 'downloads', label: 'Download History', path: '/partner/downloads', icon: Download },
    { key: 'payments', label: 'Payment History', path: '/partner/payments', icon: CreditCard },
    { key: 'profile', label: 'My Profile', path: '/partner/profile', icon: UserIcon },
    {
      key: 'notifications',
      label: 'Notifications',
      path: '/partner/notifications',
      icon: Bell,
      badge: unreadCount,
    },
    { key: 'support', label: 'Support & Helpdesk', path: '/partner/support', icon: Headphones },
  ];

  async function handlePartnerLogout() {
    await logout();
    navigate('/partner/login', { replace: true });
  }

  const partnerPrice = portalSettings.partnerReportPrice ?? 20;

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950">
      {seoHead}
      <div className="mx-auto flex max-w-7xl flex-col lg:flex-row">
        {/* Mobile Top Bar */}
        <div className="flex items-center justify-between border-b border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 lg:hidden">
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-[#142B4A] dark:text-[#2563EB]" />
            <div>
              <p className="text-xs font-extrabold text-[#142B4A] dark:text-white">
                Partner Panel
              </p>
              <p className="font-mono text-[11px] font-bold text-[#2563EB]">
                {partnerProfile.partnerId}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileNavOpen((v) => !v)}
            className="rounded-lg border border-[#E2E8F0] dark:border-slate-700 p-2 text-[#142B4A] dark:text-slate-200 cursor-pointer"
          >
            {mobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {/* Left Sidebar (9 items — NO subscription/renewal/expiry items!) */}
        <aside
          className={`${
            mobileNavOpen ? 'block' : 'hidden'
          } w-full shrink-0 border-b border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 lg:block lg:min-h-[calc(100vh-4rem)] lg:w-64 lg:border-b-0 lg:border-r`}
        >
          <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
              Verified Dealer Partner
            </p>
            <p className="mt-1 truncate text-sm font-extrabold text-[#142B4A] dark:text-white">
              {partnerProfile.shopName}
            </p>
            <div className="mt-1.5 flex items-center justify-between text-xs">
              <span className="font-mono font-bold text-[#2563EB] dark:text-blue-400">
                {partnerProfile.partnerId}
              </span>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                  isApprovedPartner
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                    : 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'
                }`}
              >
                {partnerProfile.accountStatus}
              </span>
            </div>
          </div>

          <nav className="p-3 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.key;
              return (
                <Link
                  key={item.key}
                  to={item.path}
                  onClick={() => setMobileNavOpen(false)}
                  className={`flex items-center justify-between rounded-lg px-3 py-2.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#142B4A] text-white dark:bg-[#2563EB]'
                      : 'text-[#172033] dark:text-slate-300 hover:bg-[#F8FAFC] dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </span>
                  {item.badge && item.badge > 0 ? (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                        active ? 'bg-white text-[#142B4A]' : 'bg-[#2563EB] text-white'
                      }`}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </Link>
              );
            })}

            <button
              type="button"
              onClick={handlePartnerLogout}
              className="mt-3 flex w-full items-center gap-2.5 rounded-lg border-t border-[#E2E8F0] dark:border-slate-800 px-3 py-2.5 pt-3 text-xs font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
              Logout
            </button>
          </nav>
        </aside>

        {/* Main Workspace */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 space-y-6">
          {/* Suspended Partner Banner (Module 18 Case 5) */}
          {isSuspendedPartner && (
            <div className="rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-5">
              <div className="flex items-start gap-3">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                <div>
                  <h2 className="text-sm font-extrabold text-red-800 dark:text-red-300">
                    Partner Account Suspended — Restricted RC &amp; DL Services Disabled
                  </h2>
                  <p className="mt-1 text-xs text-red-700 dark:text-red-200">
                    <strong>Reason:</strong>{' '}
                    {partnerProfile.suspensionReason || 'Suspended by VahanJankari Administrator.'}
                  </p>
                  <p className="mt-1 text-xs text-red-700/90 dark:text-red-300/90">
                    You may still view your Payment History, Download History, Profile, Notifications, or raise a Support Ticket for reactivation review.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* TAB 1: DASHBOARD HOME (Module 8) */}
          {activeTab === 'dashboard' && (
            <div className="space-y-6">
              {/* Top Header */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#2563EB]">
                    VahanJankari Partner Dashboard
                  </p>
                  <h1 className="mt-1 text-2xl font-extrabold text-[#142B4A] dark:text-white">
                    Welcome, {partnerProfile.fullName}
                  </h1>
                  <p className="mt-0.5 text-xs text-[#64748B] dark:text-slate-400">
                    {partnerProfile.shopName} • {partnerProfile.city}, {partnerProfile.state}
                  </p>
                </div>
                <div className="rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800/60 px-4 py-3 text-right">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                    Permanent Partner ID
                  </p>
                  <p className="font-mono text-lg font-extrabold text-[#142B4A] dark:text-white">
                    {partnerProfile.partnerId}
                  </p>
                  <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    Lifetime Access • ₹{partnerProfile.registrationFeePaid} Paid Once
                  </p>
                </div>
              </div>

              {/* 5 Real Stat Cards */}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                {[
                  { label: 'Total RC Requests', val: stats.totalRc },
                  { label: 'Total DL Requests', val: stats.totalDl },
                  { label: 'Successful Requests', val: stats.successful },
                  { label: 'Failed Requests', val: stats.failed },
                  { label: 'Total Downloads', val: stats.totalDownloads },
                ].map((card) => (
                  <div
                    key={card.label}
                    className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-4"
                  >
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                      {card.label}
                    </p>
                    <p className="mt-2 text-2xl font-extrabold tabular-nums text-[#142B4A] dark:text-white">
                      {dataLoading ? '—' : card.val}
                    </p>
                  </div>
                ))}
              </div>

              {/* Account Info Card + Quick Actions */}
              <div className="grid gap-6 lg:grid-cols-12">
                <div className="lg:col-span-5 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                  <h2 className="text-sm font-extrabold text-[#142B4A] dark:text-white flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    Partner Account Summary
                  </h2>
                  <dl className="space-y-2 text-xs">
                    {[
                      ['Partner ID', partnerProfile.partnerId],
                      ['Account Status', partnerProfile.accountStatus.toUpperCase()],
                      ['Application Status', partnerProfile.applicationStatus.toUpperCase()],
                      ['One-Time Registration Fee', `₹${partnerProfile.registrationFeePaid} PAID`],
                      ['Subscription / Renewal', 'None (Lifetime Access)'],
                      ['Partner RC / DL Rate', `₹${partnerPrice} per report`],
                      [
                        'Activation Date',
                        new Date(partnerProfile.activatedAtIso).toLocaleDateString('en-IN'),
                      ],
                    ].map(([k, v]) => (
                      <div
                        key={k}
                        className="flex items-center justify-between border-b border-[#E2E8F0] dark:border-slate-800 pb-2 last:border-0 last:pb-0"
                      >
                        <dt className="text-[#64748B]">{k}</dt>
                        <dd className="font-bold text-[#172033] dark:text-white">{v}</dd>
                      </div>
                    ))}
                  </dl>
                </div>

                {/* 6 Quick Actions */}
                <div className="lg:col-span-7 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <h2 className="text-sm font-extrabold text-[#142B4A] dark:text-white">
                    Quick Actions
                  </h2>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {[
                      {
                        label: `RC Download (₹${partnerPrice})`,
                        desc: 'Verify vehicle registration & unlock PDF',
                        path: '/partner/rc',
                        icon: Car,
                      },
                      {
                        label: `DL Download (₹${partnerPrice})`,
                        desc: 'Verify driving licence & unlock PDF',
                        path: '/partner/dl',
                        icon: IdCard,
                      },
                      {
                        label: 'Download History',
                        desc: 'Filter & re-download unlocked PDFs',
                        path: '/partner/downloads',
                        icon: Download,
                      },
                      {
                        label: 'Payment History',
                        desc: 'View registration receipt & service payments',
                        path: '/partner/payments',
                        icon: CreditCard,
                      },
                      {
                        label: 'My Profile',
                        desc: 'Dealership details, docs & password',
                        path: '/partner/profile',
                        icon: UserIcon,
                      },
                      {
                        label: 'Raise Support Ticket',
                        desc: 'Contact VahanJankari Partner Desk',
                        path: '/partner/support',
                        icon: Headphones,
                      },
                    ].map((qa) => {
                      const Icon = qa.icon;
                      return (
                        <Link
                          key={qa.path}
                          to={qa.path}
                          className="flex items-start gap-3 rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-800/40 p-3.5 hover:border-[#2563EB] transition-colors"
                        >
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#142B4A] text-white dark:bg-[#2563EB]">
                            <Icon className="h-4 w-4" />
                          </div>
                          <div>
                            <p className="text-xs font-bold text-[#142B4A] dark:text-white">
                              {qa.label}
                            </p>
                            <p className="mt-0.5 text-[11px] text-[#64748B] dark:text-slate-400">
                              {qa.desc}
                            </p>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Recent Activity */}
              <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-extrabold text-[#142B4A] dark:text-white">
                    Recent RC &amp; DL Activity
                  </h2>
                  <Link
                    to="/partner/downloads"
                    className="text-xs font-semibold text-[#2563EB] hover:underline"
                  >
                    View All →
                  </Link>
                </div>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E2E8F0] dark:border-slate-800 text-[11px] font-bold uppercase text-[#64748B]">
                        <th className="py-2.5 pr-3">Order ID</th>
                        <th className="py-2.5 pr-3">Service</th>
                        <th className="py-2.5 pr-3">Query Ref</th>
                        <th className="py-2.5 pr-3">Amount</th>
                        <th className="py-2.5 pr-3">Status</th>
                        <th className="py-2.5">PDFs</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                      {orders.filter((o) => o.serviceType === 'vehicle' || o.serviceType === 'dl')
                        .length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-6 text-center text-[#64748B]">
                            No RC or DL requests yet. Start your first ₹{partnerPrice} verification above.
                          </td>
                        </tr>
                      ) : (
                        orders
                          .filter((o) => o.serviceType === 'vehicle' || o.serviceType === 'dl')
                          .slice(0, 6)
                          .map((o) => {
                            const rep = reports.find((r) => r.orderId === o.orderId);
                            const rawPdf =
                              typeof rep?.reportData?.providerPdfUrl === 'string'
                                ? rep.reportData.providerPdfUrl.trim()
                                : '';
                            const safeOriginalPdf = /^https:\/\//i.test(rawPdf) ? rawPdf : '';
                            return (
                              <tr key={o.orderId}>
                                <td className="py-2.5 pr-3 font-mono font-semibold">{o.orderId}</td>
                                <td className="py-2.5 pr-3 uppercase font-bold">
                                  {o.serviceType === 'vehicle' ? 'RC' : 'DL'}
                                </td>
                                <td className="py-2.5 pr-3 font-mono text-[#64748B]">
                                  {o.queryNumber}
                                </td>
                                <td className="py-2.5 pr-3 font-bold tabular-nums">₹{o.amount}</td>
                                <td className="py-2.5 pr-3 capitalize font-semibold">
                                  {o.status.replace(/_/g, ' ')}
                                </td>
                                <td className="py-2.5">
                                  {o.status === 'approved' && rep?.status === 'unlocked' ? (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {safeOriginalPdf && (
                                        <a
                                          href={safeOriginalPdf}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 rounded bg-emerald-700 hover:bg-emerald-800 px-2 py-1 text-[11px] font-bold text-white whitespace-nowrap"
                                        >
                                          <ExternalLink className="h-3 w-3" />
                                          Original PDF
                                        </a>
                                      )}
                                      <Link
                                        to={`/payment/${o.orderId}`}
                                        className="inline-flex items-center gap-1 rounded bg-[#142B4A] dark:bg-[#2563EB] hover:opacity-90 px-2 py-1 text-[11px] font-bold text-white whitespace-nowrap"
                                      >
                                        <Download className="h-3 w-3" />
                                        VahanJankari PDF
                                      </Link>
                                    </div>
                                  ) : (
                                    <Link
                                      to={`/payment/${o.orderId}`}
                                      className="text-[11px] font-semibold text-[#2563EB] hover:underline"
                                    >
                                      View →
                                    </Link>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: RC SERVICES */}
          {activeTab === 'rc' &&
            (isApprovedPartner ? (
              <PartnerRcServiceView
                partnerProfile={partnerProfile}
                onOrderCreated={loadPartnerData}
              />
            ) : (
              <div className="rounded-xl border border-red-200 bg-white dark:bg-slate-900 p-8 text-center text-sm text-red-700 dark:text-red-300">
                RC Partner Service is disabled while your partner account is suspended.
              </div>
            ))}

          {/* TAB 3: DL SERVICES */}
          {activeTab === 'dl' &&
            (isApprovedPartner ? (
              <PartnerDlServiceView
                partnerProfile={partnerProfile}
                onOrderCreated={loadPartnerData}
              />
            ) : (
              <div className="rounded-xl border border-red-200 bg-white dark:bg-slate-900 p-8 text-center text-sm text-red-700 dark:text-red-300">
                DL Partner Service is disabled while your partner account is suspended.
              </div>
            ))}

          {/* TAB 4: DOWNLOAD HISTORY */}
          {activeTab === 'downloads' && (
            <PartnerDownloadHistoryView
              orders={orders}
              reports={reports}
              onReload={loadPartnerData}
            />
          )}

          {/* TAB 5: PAYMENT HISTORY */}
          {activeTab === 'payments' && (
            <PartnerPaymentHistoryView
              partnerProfile={partnerProfile}
              partnerPayments={partnerPayments}
              orders={orders}
            />
          )}

          {/* TAB 6: MY PROFILE */}
          {activeTab === 'profile' && (
            <PartnerProfileView
              partnerProfile={partnerProfile}
              onProfileUpdated={refreshPartnerState}
            />
          )}

          {/* TAB 7: NOTIFICATIONS */}
          {activeTab === 'notifications' && (
            <PartnerNotificationsView
              userId={user.uid}
              notifications={notifications}
              onReload={loadPartnerData}
            />
          )}

          {/* TAB 8: SUPPORT & HELPDESK */}
          {activeTab === 'support' && (
            <PartnerSupportView
              userId={user.uid}
              partnerProfile={partnerProfile}
              tickets={tickets}
              onReload={loadPartnerData}
            />
          )}
        </main>
      </div>
    </div>
  );
}

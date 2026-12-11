import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  FileSearch,
  History,
  Loader2,
  Megaphone,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Store,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import {
  adminApprovePartnerApplication,
  adminBroadcastPartnerAnnouncement,
  adminGetPartnerOrdersAndReports,
  adminListPartnerActivityLogs,
  adminListPartnerApplications,
  adminListPartnerPayments,
  adminListPartnerProfiles,
  adminListPartnerTickets,
  adminMarkPartnerRegistrationPaymentFailed,
  adminMarkPartnerUnderReview,
  adminReactivatePartner,
  adminRejectPartnerApplication,
  adminRequestPartnerCorrection,
  adminSuspendPartner,
  adminVerifyPartnerRegistrationPayment,
  replyToPartnerTicket,
  type PartnerActivityLogDoc,
  type PartnerApplicationDoc,
  type PartnerPaymentDoc,
  type PartnerProfileDoc,
  type PartnerRefundStatus,
  type PartnerSupportTicketDoc,
  type PartnerTicketStatus,
} from '../lib/partnerFirestoreService';
import {
  adminBatchSyncPartnersToServer,
  adminSyncPartnerStateToServer,
} from '../lib/apiClient';
import type { OrderDoc, ReportDoc } from '../lib/firestoreService';
import { AuthorizedDocCard } from './AuthorizedDocViewer';

type PartnerAdminTab =
  | 'all'
  | 'pending'
  | 'under_review'
  | 'approved'
  | 'rejected'
  | 'correction'
  | 'active_partners'
  | 'suspended'
  | 'tickets'
  | 'logs';

const CORRECTION_FIELD_OPTIONS = [
  'Owner Full Name',
  'Mobile / WhatsApp Number',
  'Shop / Business Name',
  'Business Type',
  'Business Address / PIN',
  'Shop Front Photo (Clear Board Visible)',
  'Business Proof Document (GST / Shop Act / Visiting Card)',
];

function fmtTimestamp(ts: { toDate: () => Date } | null | undefined, fallbackIso?: string): string {
  try {
    if (ts) {
      return ts.toDate().toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
    if (fallbackIso) {
      return new Date(fallbackIso).toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
  } catch {
    return '—';
  }
  return '—';
}

function statusPillClasses(status: string): string {
  switch (status) {
    case 'approved':
    case 'active':
    case 'paid':
    case 'resolved':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900/50';
    case 'rejected':
    case 'suspended':
    case 'failed':
    case 'payment_failed':
      return 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900/50';
    case 'correction_required':
    case 'payment_pending':
    case 'pending_admin_review':
    case 'pending_verification':
    case 'open':
      return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900/50';
    default:
      return 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-900/50';
  }
}

export function AdminPartnerManager() {
  const { user, portalSettings } = usePortal();
  const [subTab, setSubTab] = useState<PartnerAdminTab>('all');
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [applications, setApplications] = useState<PartnerApplicationDoc[]>([]);
  const [profiles, setProfiles] = useState<PartnerProfileDoc[]>([]);
  const [payments, setPayments] = useState<PartnerPaymentDoc[]>([]);
  const [tickets, setTickets] = useState<PartnerSupportTicketDoc[]>([]);
  const [logs, setLogs] = useState<PartnerActivityLogDoc[]>([]);

  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [partnerActivity, setPartnerActivity] = useState<{
    orders: OrderDoc[];
    reports: ReportDoc[];
  } | null>(null);
  const [loadingActivity, setLoadingActivity] = useState(false);

  // Admin action form state
  const [remarks, setRemarks] = useState('');
  const [correctionFields, setCorrectionFields] = useState<string[]>([]);
  const [refundStatus, setRefundStatus] = useState<PartnerRefundStatus>('not_applicable');
  const [refundRef, setRefundRef] = useState('');
  const [paymentFailReason, setPaymentFailReason] = useState('');
  const [suspendReason, setSuspendReason] = useState('');

  // Broadcast announcement state
  const [showBroadcast, setShowBroadcast] = useState(false);
  const [announceTitle, setAnnounceTitle] = useState('');
  const [announceMsg, setAnnounceMsg] = useState('');

  // Support ticket reply state
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [ticketStatusDrafts, setTicketStatusDrafts] = useState<Record<string, PartnerTicketStatus>>(
    {},
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [apps, profs, pays, tkts, actLogs] = await Promise.all([
        adminListPartnerApplications(),
        adminListPartnerProfiles(),
        adminListPartnerPayments(),
        adminListPartnerTickets(),
        adminListPartnerActivityLogs(),
      ]);
      setApplications(apps);
      setProfiles(profs);
      setPayments(pays);
      setTickets(tkts);
      setLogs(actLogs);

      // Hydrate backend partner registry so server-side role pricing & mobile login stay in sync
      const profileMap = new Map(profs.map((p) => [p.userId, p]));
      const syncEntries = apps.map((app) => {
        const prof = profileMap.get(app.userId);
        return {
          uid: app.userId,
          partnerId: prof?.partnerId || app.partnerId || '',
          applicationRef: app.applicationRef,
          email: app.email,
          mobile: app.mobile,
          fullName: app.fullName,
          shopName: app.shopName,
          applicationStatus: app.applicationStatus,
          accountStatus: (prof?.accountStatus ||
            (app.applicationStatus === 'approved' ? 'active' : 'inactive')) as
            | 'inactive'
            | 'active'
            | 'suspended',
          paymentStatus: app.paymentStatus,
          suspensionReason: prof?.suspensionReason || '',
        };
      });
      if (syncEntries.length > 0) {
        void adminBatchSyncPartnersToServer(syncEntries).catch(() => undefined);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load partner management records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const profileByUserId = useMemo(
    () => new Map(profiles.map((p) => [p.userId, p])),
    [profiles],
  );

  const paymentsByUserId = useMemo(() => {
    const map = new Map<string, PartnerPaymentDoc[]>();
    payments.forEach((p) => {
      const arr = map.get(p.userId) || [];
      arr.push(p);
      map.set(p.userId, arr);
    });
    return map;
  }, [payments]);

  const selectedApp = useMemo(
    () => applications.find((a) => a.userId === selectedUserId) || null,
    [applications, selectedUserId],
  );
  const selectedProfile = selectedUserId ? profileByUserId.get(selectedUserId) || null : null;
  const selectedPayments = selectedUserId ? paymentsByUserId.get(selectedUserId) || [] : [];

  useEffect(() => {
    if (!selectedUserId) {
      setPartnerActivity(null);
      return;
    }
    setRemarks('');
    setCorrectionFields([]);
    setRefundStatus('not_applicable');
    setRefundRef('');
    setPaymentFailReason('');
    setSuspendReason('');

    let active = true;
    setLoadingActivity(true);
    adminGetPartnerOrdersAndReports(selectedUserId)
      .then((res) => {
        if (active) setPartnerActivity(res);
      })
      .catch(() => {
        if (active) setPartnerActivity({ orders: [], reports: [] });
      })
      .finally(() => {
        if (active) setLoadingActivity(false);
      });
    return () => {
      active = false;
    };
  }, [selectedUserId]);

  const uniqueStates = useMemo(() => {
    const set = new Set<string>();
    applications.forEach((a) => {
      if (a.state) set.add(a.state);
    });
    return Array.from(set).sort();
  }, [applications]);

  const counts = useMemo(() => {
    const pending = applications.filter(
      (a) =>
        a.applicationStatus === 'pending_admin_review' ||
        a.applicationStatus === 'payment_pending' ||
        a.applicationStatus === 'payment_failed',
    ).length;
    const underReview = applications.filter((a) => a.applicationStatus === 'under_review').length;
    const approved = applications.filter((a) => a.applicationStatus === 'approved').length;
    const rejected = applications.filter((a) => a.applicationStatus === 'rejected').length;
    const correction = applications.filter(
      (a) => a.applicationStatus === 'correction_required',
    ).length;
    const activePartners = profiles.filter((p) => p.accountStatus === 'active').length;
    const suspended = profiles.filter((p) => p.accountStatus === 'suspended').length;
    const openTickets = tickets.filter((t) => t.status === 'open' || t.status === 'in_progress').length;
    return {
      all: applications.length,
      pending,
      underReview,
      approved,
      rejected,
      correction,
      activePartners,
      suspended,
      openTickets,
    };
  }, [applications, profiles, tickets]);

  const filteredApps = useMemo(() => {
    const q = search.trim().toLowerCase();
    return applications.filter((a) => {
      const prof = profileByUserId.get(a.userId);
      if (subTab === 'pending') {
        if (
          a.applicationStatus !== 'pending_admin_review' &&
          a.applicationStatus !== 'payment_pending' &&
          a.applicationStatus !== 'payment_failed'
        ) {
          return false;
        }
      } else if (subTab === 'under_review' && a.applicationStatus !== 'under_review') {
        return false;
      } else if (subTab === 'approved' && a.applicationStatus !== 'approved') {
        return false;
      } else if (subTab === 'rejected' && a.applicationStatus !== 'rejected') {
        return false;
      } else if (subTab === 'correction' && a.applicationStatus !== 'correction_required') {
        return false;
      } else if (subTab === 'active_partners' && prof?.accountStatus !== 'active') {
        return false;
      } else if (subTab === 'suspended' && prof?.accountStatus !== 'suspended') {
        return false;
      }

      if (stateFilter && a.state !== stateFilter) return false;
      if (!q) return true;
      return (
        a.fullName.toLowerCase().includes(q) ||
        a.shopName.toLowerCase().includes(q) ||
        a.mobile.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.city.toLowerCase().includes(q) ||
        a.applicationRef.toLowerCase().includes(q) ||
        (a.partnerId || prof?.partnerId || '').toLowerCase().includes(q)
      );
    });
  }, [applications, profileByUserId, subTab, stateFilter, search]);

  async function syncSingleToServer(
    app: PartnerApplicationDoc,
    overrides: {
      partnerId?: string;
      applicationStatus: PartnerApplicationDoc['applicationStatus'];
      accountStatus: 'inactive' | 'active' | 'suspended';
      paymentStatus: PartnerApplicationDoc['paymentStatus'];
      suspensionReason?: string;
    },
  ) {
    await adminSyncPartnerStateToServer({
      uid: app.userId,
      partnerId: overrides.partnerId ?? app.partnerId ?? '',
      applicationRef: app.applicationRef,
      email: app.email,
      mobile: app.mobile,
      fullName: app.fullName,
      shopName: app.shopName,
      applicationStatus: overrides.applicationStatus,
      accountStatus: overrides.accountStatus,
      paymentStatus: overrides.paymentStatus,
      suspensionReason: overrides.suspensionReason || '',
    });
  }

  async function handleVerifyPayment(payment: PartnerPaymentDoc) {
    if (!user || !selectedApp) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await adminVerifyPartnerRegistrationPayment(payment, selectedApp, user.uid);
      const nextStatus =
        selectedApp.applicationStatus === 'approved' ? 'approved' : 'under_review';
      await syncSingleToServer(selectedApp, {
        applicationStatus: nextStatus,
        accountStatus: selectedProfile?.accountStatus || 'inactive',
        paymentStatus: 'paid',
      });
      setNotice(`Verified ₹${payment.amount} payment (UTR ${payment.transactionId}).`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify payment.');
    } finally {
      setBusy(false);
    }
  }

  async function handleFailPayment(payment: PartnerPaymentDoc) {
    if (!user || !selectedApp) return;
    const reason =
      paymentFailReason.trim() ||
      `UTR reference did not match ₹${payment.amount || selectedApp.registrationFee || 255} credit in bank statement.`;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await adminMarkPartnerRegistrationPaymentFailed(payment, selectedApp, user.uid, reason);
      await syncSingleToServer(selectedApp, {
        applicationStatus: 'payment_failed',
        accountStatus: 'inactive',
        paymentStatus: 'failed',
      });
      setNotice(`Marked payment ${payment.paymentId} as failed. Applicant can retry payment.`);
      setPaymentFailReason('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to mark payment failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleMarkUnderReview() {
    if (!user || !selectedApp) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await adminMarkPartnerUnderReview(
        selectedApp,
        user.uid,
        remarks || 'Documents and dealership details are being reviewed.',
      );
      await syncSingleToServer(selectedApp, {
        applicationStatus: 'under_review',
        accountStatus: selectedProfile?.accountStatus || 'inactive',
        paymentStatus: selectedApp.paymentStatus,
      });
      setNotice(`Moved ${selectedApp.applicationRef} to Under Review.`);
      setRemarks('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to mark under review.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestCorrection() {
    if (!user || !selectedApp) return;
    if (!remarks.trim()) {
      setError('Enter clear Admin Remarks explaining what the dealer needs to correct.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await adminRequestPartnerCorrection(
        selectedApp,
        user.uid,
        correctionFields.length > 0 ? correctionFields : ['See Admin Remarks'],
        remarks,
      );
      await syncSingleToServer(selectedApp, {
        applicationStatus: 'correction_required',
        accountStatus: 'inactive',
        paymentStatus: selectedApp.paymentStatus,
      });
      setNotice(
        `Correction requested for ${selectedApp.applicationRef}. Partner can resubmit without paying again.`,
      );
      setRemarks('');
      setCorrectionFields([]);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request correction.');
    } finally {
      setBusy(false);
    }
  }

  async function handleApprovePartner() {
    if (!user || !selectedApp) return;
    const latestPay = selectedPayments[0] || null;
    if (
      selectedApp.paymentStatus !== 'paid' &&
      (!latestPay || latestPay.verificationStatus !== 'pending_verification')
    ) {
      setError(
        `Cannot approve partner before a valid ₹${selectedApp.registrationFee || 255} registration payment is submitted and verified.`,
      );
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { partnerId } = await adminApprovePartnerApplication(
        selectedApp,
        user.uid,
        remarks || 'Documents and registration fee verified. Partner activated.',
        latestPay,
      );
      await syncSingleToServer(selectedApp, {
        partnerId,
        applicationStatus: 'approved',
        accountStatus: 'active',
        paymentStatus: 'paid',
      });
      setNotice(
        `Approved ${selectedApp.shopName}! Assigned permanent Partner ID ${partnerId} with ₹${portalSettings.partnerReportPrice ?? 20} Partner pricing.`,
      );
      setRemarks('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to approve partner.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRejectApplication() {
    if (!user || !selectedApp) return;
    if (!remarks.trim()) {
      setError('Enter a mandatory Rejection Reason in the Admin Remarks box.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await adminRejectPartnerApplication(
        selectedApp,
        user.uid,
        remarks,
        refundStatus,
        refundRef,
        selectedPayments[0] || null,
      );
      await syncSingleToServer(selectedApp, {
        applicationStatus: 'rejected',
        accountStatus: 'inactive',
        paymentStatus: refundStatus === 'processed' ? 'refunded' : selectedApp.paymentStatus,
      });
      setNotice(`Rejected application ${selectedApp.applicationRef}.`);
      setRemarks('');
      setRefundRef('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reject application.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSuspendPartner() {
    if (!user || !selectedApp || !selectedProfile) return;
    if (!suspendReason.trim()) {
      setError('Enter a mandatory Suspension Reason before suspending this Partner.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await adminSuspendPartner(selectedProfile, user.uid, suspendReason);
      await syncSingleToServer(selectedApp, {
        partnerId: selectedProfile.partnerId,
        applicationStatus: 'approved',
        accountStatus: 'suspended',
        paymentStatus: 'paid',
        suspensionReason: suspendReason.trim(),
      });
      setNotice(
        `Suspended Partner ${selectedProfile.partnerId}. Restricted RC/DL partner access blocked immediately.`,
      );
      setSuspendReason('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to suspend partner.');
    } finally {
      setBusy(false);
    }
  }

  async function handleReactivatePartner() {
    if (!user || !selectedApp || !selectedProfile) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await adminReactivatePartner(selectedProfile, user.uid);
      await syncSingleToServer(selectedApp, {
        partnerId: selectedProfile.partnerId,
        applicationStatus: 'approved',
        accountStatus: 'active',
        paymentStatus: 'paid',
        suspensionReason: '',
      });
      setNotice(
        `Reactivated Partner ${selectedProfile.partnerId}. Lifetime access & ₹${portalSettings.partnerReportPrice ?? 20} pricing restored.`,
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reactivate partner.');
    } finally {
      setBusy(false);
    }
  }

  async function handleBroadcast(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    if (!announceTitle.trim() || !announceMsg.trim()) {
      setError('Enter both an announcement title and message.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const sentCount = await adminBroadcastPartnerAnnouncement(
        profiles,
        user.uid,
        announceTitle,
        announceMsg,
      );
      setNotice(`Sent announcement to ${sentCount} active partner(s).`);
      setAnnounceTitle('');
      setAnnounceMsg('');
      setShowBroadcast(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to broadcast announcement.');
    } finally {
      setBusy(false);
    }
  }

  async function handleTicketReply(ticket: PartnerSupportTicketDoc) {
    if (!user) return;
    const msg = (replyDrafts[ticket.ticketId] || '').trim();
    const nextStatus = ticketStatusDrafts[ticket.ticketId] || 'in_progress';
    if (!msg) {
      setError('Enter a reply message for the support ticket.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await replyToPartnerTicket({
        ticket,
        senderRole: 'admin',
        senderName: 'VahanJankari Partner Support',
        message: msg,
        actorUid: user.uid,
        nextStatus,
      });
      setReplyDrafts((prev) => ({ ...prev, [ticket.ticketId]: '' }));
      setNotice(`Replied to ticket ${ticket.ticketId} (${nextStatus.replace('_', ' ')}).`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send ticket reply.');
    } finally {
      setBusy(false);
    }
  }

  const tabs: Array<{ id: PartnerAdminTab; label: string; count?: number }> = [
    { id: 'all', label: 'All Applications', count: counts.all },
    { id: 'pending', label: 'Pending', count: counts.pending },
    { id: 'under_review', label: 'Under Review', count: counts.underReview },
    { id: 'correction', label: 'Correction Req.', count: counts.correction },
    { id: 'approved', label: 'Approved', count: counts.approved },
    { id: 'rejected', label: 'Rejected', count: counts.rejected },
    { id: 'active_partners', label: 'Active Partners', count: counts.activePartners },
    { id: 'suspended', label: 'Suspended', count: counts.suspended },
    { id: 'tickets', label: 'Support Tickets', count: counts.openTickets },
    { id: 'logs', label: 'Activity Logs', count: logs.length },
  ];

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="surface-card p-4">
          <p className="text-xs text-[#64748B] dark:text-slate-400">Pending Review</p>
          <p className="mt-1 font-display text-2xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
            {counts.pending + counts.underReview}
          </p>
        </div>
        <div className="surface-card p-4">
          <p className="text-xs text-[#64748B] dark:text-slate-400">Active Partners</p>
          <p className="mt-1 font-display text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {counts.activePartners}
          </p>
        </div>
        <div className="surface-card p-4">
          <p className="text-xs text-[#64748B] dark:text-slate-400">Suspended Partners</p>
          <p className="mt-1 font-display text-2xl font-extrabold text-red-600 dark:text-red-400 tabular-nums">
            {counts.suspended}
          </p>
        </div>
        <div className="surface-card p-4">
          <p className="text-xs text-[#64748B] dark:text-slate-400">Open Support Tickets</p>
          <p className="mt-1 font-display text-2xl font-extrabold text-[#2563EB] dark:text-blue-400 tabular-nums">
            {counts.openTickets}
          </p>
        </div>
      </div>

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                subTab === t.id
                  ? 'bg-[#142B4A] dark:bg-[#2563EB] text-white border-[#142B4A] dark:border-[#2563EB]'
                  : 'bg-white dark:bg-slate-900 text-[#172033] dark:text-slate-300 border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {t.label}
              {typeof t.count === 'number' && (
                <span className="ml-1.5 font-mono opacity-80">({t.count})</span>
              )}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowBroadcast((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-[#142B4A] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Megaphone className="h-3.5 w-3.5 text-[#F59E0B]" />
            Broadcast Alert
          </button>
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#142B4A] dark:bg-[#2563EB] px-3 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Broadcast Announcement Drawer */}
      {showBroadcast && (
        <form
          onSubmit={handleBroadcast}
          className="surface-card p-5 space-y-3 border-l-4 border-l-[#F59E0B]"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#142B4A] dark:text-white flex items-center gap-2">
              <Megaphone className="h-4 w-4 text-[#F59E0B]" />
              Send Announcement to All Active Partners ({counts.activePartners})
            </h3>
            <button
              type="button"
              onClick={() => setShowBroadcast(false)}
              className="text-xs text-[#64748B] hover:text-[#172033] dark:hover:text-white cursor-pointer"
            >
              Close
            </button>
          </div>
          <input
            type="text"
            value={announceTitle}
            onChange={(e) => setAnnounceTitle(e.target.value)}
            placeholder="Announcement Subject (e.g. Scheduled API Maintenance Window)"
            className="vj-input w-full px-3.5 py-2 text-xs"
            required
          />
          <textarea
            rows={2}
            value={announceMsg}
            onChange={(e) => setAnnounceMsg(e.target.value)}
            placeholder="Write the message to deliver to all active partners' Notifications inbox..."
            className="vj-input w-full px-3.5 py-2 text-xs"
            required
          />
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" />
            Send Announcement
          </button>
        </form>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 flex items-start gap-2 text-xs text-red-800 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 flex items-start gap-2 text-xs text-emerald-800 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* SUPPORT TICKETS TAB */}
      {subTab === 'tickets' ? (
        <div className="space-y-4">
          {tickets.length === 0 ? (
            <div className="surface-card p-10 text-center text-xs text-[#64748B]">
              No partner support tickets raised yet.
            </div>
          ) : (
            tickets.map((tkt) => (
              <div key={tkt.ticketId} className="surface-card p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#142B4A] dark:text-white">
                        {tkt.ticketId}
                      </span>
                      <span className="text-xs font-semibold text-[#2563EB] dark:text-blue-400">
                        {tkt.partnerId} · {tkt.partnerName}
                      </span>
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase ${statusPillClasses(tkt.status)}`}
                      >
                        {tkt.status.replace('_', ' ')}
                      </span>
                    </div>
                    <h4 className="mt-1 text-sm font-bold text-[#172033] dark:text-white">
                      [{tkt.category}] {tkt.subject}
                    </h4>
                    <p className="mt-1 text-xs text-[#64748B] dark:text-slate-300 leading-relaxed">
                      {tkt.description}
                    </p>
                  </div>
                  <span className="text-[11px] text-[#64748B]">{fmtTimestamp(tkt.createdAt)}</span>
                </div>

                {tkt.screenshotUrl && (
                  <div className="max-w-xs">
                    <AuthorizedDocCard
                      label="Attached Screenshot"
                      docUrl={tkt.screenshotUrl}
                      fileName={tkt.screenshotName || 'screenshot'}
                    />
                  </div>
                )}

                {tkt.replies && tkt.replies.length > 0 && (
                  <div className="space-y-2 border-t border-[#E2E8F0] dark:border-slate-800 pt-3">
                    {tkt.replies.map((r, i) => (
                      <div
                        key={i}
                        className={`rounded-lg p-3 text-xs ${
                          r.senderRole === 'admin'
                            ? 'bg-blue-50/70 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50'
                            : 'bg-slate-50 dark:bg-slate-800/50 border border-[#E2E8F0] dark:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[11px] font-semibold">
                          <span className="text-[#142B4A] dark:text-white">
                            {r.senderName} ({r.senderRole.toUpperCase()})
                          </span>
                          <span className="text-[#64748B]">
                            {fmtTimestamp(null, r.createdAtIso)}
                          </span>
                        </div>
                        <p className="mt-1 text-[#172033] dark:text-slate-200">{r.message}</p>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
                  <input
                    type="text"
                    value={replyDrafts[tkt.ticketId] || ''}
                    onChange={(e) =>
                      setReplyDrafts((prev) => ({ ...prev, [tkt.ticketId]: e.target.value }))
                    }
                    placeholder="Write Admin reply..."
                    className="vj-input flex-1 px-3 py-2 text-xs"
                  />
                  <select
                    value={ticketStatusDrafts[tkt.ticketId] || tkt.status}
                    onChange={(e) =>
                      setTicketStatusDrafts((prev) => ({
                        ...prev,
                        [tkt.ticketId]: e.target.value as PartnerTicketStatus,
                      }))
                    }
                    className="vj-input px-3 py-2 text-xs"
                  >
                    <option value="open">Open</option>
                    <option value="in_progress">In Progress</option>
                    <option value="resolved">Resolved</option>
                    <option value="closed">Closed</option>
                  </select>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleTicketReply(tkt)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Send Reply
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : subTab === 'logs' ? (
        /* ACTIVITY LOGS TAB */
        <div className="surface-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-slate-800 text-xs font-bold text-[#142B4A] dark:text-white flex items-center gap-2">
            <History className="h-4 w-4 text-[#2563EB]" />
            Partner Audit &amp; Activity Logs ({logs.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Timestamp</th>
                  <th className="px-4 py-3 font-semibold">Partner ID</th>
                  <th className="px-4 py-3 font-semibold">Actor</th>
                  <th className="px-4 py-3 font-semibold">Action</th>
                  <th className="px-4 py-3 font-semibold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-[#64748B]">
                      No partner activity logs recorded yet.
                    </td>
                  </tr>
                ) : (
                  logs.map((lg) => (
                    <tr key={lg.logId}>
                      <td className="px-4 py-3 whitespace-nowrap text-[#64748B] tabular-nums">
                        {fmtTimestamp(lg.createdAt)}
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-[#142B4A] dark:text-white">
                        {lg.partnerId || '—'}
                      </td>
                      <td className="px-4 py-3 uppercase text-[11px] font-bold text-[#64748B]">
                        {lg.actorRole}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] font-semibold text-[#2563EB] dark:text-blue-400">
                        {lg.action}
                      </td>
                      <td className="px-4 py-3 text-[#172033] dark:text-slate-300">{lg.details}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* APPLICATIONS & PARTNERS MASTER-DETAIL VIEW */
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left Table */}
          <div className={`${selectedApp ? 'xl:col-span-7' : 'xl:col-span-12'} surface-card overflow-hidden`}>
            <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search owner, shop, Partner ID, mobile, city, ref..."
                  className="vj-input w-full pl-9 pr-3 py-2 text-xs"
                />
              </div>
              <select
                value={stateFilter}
                onChange={(e) => setStateFilter(e.target.value)}
                className="vj-input px-3 py-2 text-xs sm:w-44"
              >
                <option value="">All States</option>
                {uniqueStates.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            {loading ? (
              <div className="p-10 text-center text-xs text-[#64748B] flex items-center justify-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading dealer partner records...
              </div>
            ) : filteredApps.length === 0 ? (
              <div className="p-10 text-center text-xs text-[#64748B]">
                No partner applications match this filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Dealer &amp; Shop</th>
                      <th className="px-4 py-3 font-semibold">Location</th>
                      <th className="px-4 py-3 font-semibold">Fee Status</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold text-right">Inspect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredApps.map((app) => {
                      const prof = profileByUserId.get(app.userId);
                      const isSelected = app.userId === selectedUserId;
                      return (
                        <tr
                          key={app.userId}
                          onClick={() => setSelectedUserId(app.userId)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-blue-50/70 dark:bg-blue-950/30'
                              : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="px-4 py-3">
                            <div className="font-bold text-[#142B4A] dark:text-white">
                              {app.shopName}
                            </div>
                            <div className="text-[11px] text-[#64748B]">
                              {app.fullName} · {app.mobile}
                            </div>
                            <div className="mt-0.5 font-mono text-[10px] text-[#2563EB] dark:text-blue-400">
                              {prof?.partnerId || app.partnerId || app.applicationRef}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-[#64748B] dark:text-slate-300">
                            <div>{app.city}</div>
                            <div className="text-[11px]">{app.state}</div>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${statusPillClasses(app.paymentStatus)}`}
                            >
                              ₹{app.registrationFee} · {app.paymentStatus.replace('_', ' ')}
                            </span>
                          </td>
                          <td className="px-4 py-3 space-y-1">
                            <span
                              className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${statusPillClasses(app.applicationStatus)}`}
                            >
                              {app.applicationStatus.replace(/_/g, ' ')}
                            </span>
                            {prof?.accountStatus === 'suspended' && (
                              <span className="block w-fit rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-bold uppercase text-red-700">
                                SUSPENDED
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedUserId(app.userId);
                              }}
                              className="font-semibold text-[#2563EB] dark:text-blue-400 hover:underline cursor-pointer"
                            >
                              {isSelected ? 'Viewing' : 'Review'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Right Inspection & Action Drawer */}
          {selectedApp && (
            <div className="xl:col-span-5 surface-card p-5 space-y-5">
              <div className="flex items-start justify-between gap-2 border-b border-[#E2E8F0] dark:border-slate-800 pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[#2563EB] dark:text-blue-400">
                      {selectedProfile?.partnerId || selectedApp.partnerId || selectedApp.applicationRef}
                    </span>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${statusPillClasses(selectedApp.applicationStatus)}`}
                    >
                      {selectedApp.applicationStatus.replace(/_/g, ' ')}
                    </span>
                    {selectedProfile && (
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${statusPillClasses(selectedProfile.accountStatus)}`}
                      >
                        Account: {selectedProfile.accountStatus}
                      </span>
                    )}
                  </div>
                  <h3 className="mt-1 text-base font-extrabold text-[#142B4A] dark:text-white flex items-center gap-2">
                    <Store className="h-4 w-4 text-[#F59E0B]" />
                    {selectedApp.shopName}
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    {selectedApp.businessType} · Applied {fmtTimestamp(selectedApp.createdAt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedUserId('')}
                  className="text-xs text-[#64748B] hover:text-[#172033] dark:hover:text-white cursor-pointer"
                >
                  Close
                </button>
              </div>

              {/* Owner & Business Details */}
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg bg-slate-50 dark:bg-slate-800/50 p-3">
                  <p className="text-[10px] font-bold uppercase text-[#64748B]">Owner Name</p>
                  <p className="mt-0.5 font-semibold text-[#172033] dark:text-white">
                    {selectedApp.fullName}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-slate-800/50 p-3">
                  <p className="text-[10px] font-bold uppercase text-[#64748B]">Mobile / WhatsApp</p>
                  <p className="mt-0.5 font-mono font-semibold text-[#172033] dark:text-white">
                    {selectedApp.mobile} / {selectedApp.whatsapp}
                  </p>
                </div>
                <div className="col-span-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 p-3">
                  <p className="text-[10px] font-bold uppercase text-[#64748B]">Email</p>
                  <p className="mt-0.5 font-mono text-[#172033] dark:text-white">
                    {selectedApp.email}
                  </p>
                </div>
                <div className="col-span-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 p-3">
                  <p className="text-[10px] font-bold uppercase text-[#64748B]">
                    Dealership Address
                  </p>
                  <p className="mt-0.5 text-[#172033] dark:text-slate-200 leading-relaxed">
                    {selectedApp.businessAddress}, {selectedApp.areaLocality}, {selectedApp.city},{' '}
                    {selectedApp.state} — {selectedApp.pinCode}
                  </p>
                </div>
              </div>

              {selectedProfile?.pendingChangeRequest && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200">
                  <p className="font-bold">Pending Profile Update Request:</p>
                  <p className="mt-1">{selectedProfile.pendingChangeRequest}</p>
                </div>
              )}

              {/* Verification Documents */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#64748B] flex items-center gap-1.5">
                  <Building2 className="h-3.5 w-3.5" />
                  Verification Documents
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <AuthorizedDocCard
                    label="Shop Front Photo"
                    docUrl={selectedApp.shopPhotoUrl}
                    fileName={selectedApp.shopPhotoName || 'shop-photo'}
                  />
                  <AuthorizedDocCard
                    label={`Business Proof (${selectedApp.businessProofType})`}
                    docUrl={selectedApp.businessProofUrl}
                    fileName={selectedApp.businessProofName || 'business-proof'}
                  />
                </div>
              </div>

              {/* Registration Payment Verification */}
              <div className="space-y-2.5 border-t border-[#E2E8F0] dark:border-slate-800 pt-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#64748B] flex items-center gap-1.5">
                  <CreditCard className="h-3.5 w-3.5" />
                  ₹{selectedApp.registrationFee} One-Time Registration Payment(s)
                </h4>
                {selectedPayments.length === 0 ? (
                  <p className="text-xs text-[#64748B]">
                    No payment submitted yet (Status: {selectedApp.paymentStatus}).
                  </p>
                ) : (
                  selectedPayments.map((pay) => (
                    <div
                      key={pay.paymentId}
                      className="rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono font-bold text-[#142B4A] dark:text-white">
                            UTR: {pay.transactionId}
                          </span>
                          <span className="ml-2 font-mono text-[#64748B]">₹{pay.amount}</span>
                        </div>
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${statusPillClasses(pay.verificationStatus)}`}
                        >
                          {pay.verificationStatus.replace('_', ' ')}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#64748B]">
                        Payment ID: {pay.paymentId} · Method: {pay.paymentMethod} ·{' '}
                        {fmtTimestamp(pay.createdAt)}
                      </div>
                      {pay.screenshotUrl && (
                        <AuthorizedDocCard
                          label="UPI Payment Receipt"
                          docUrl={pay.screenshotUrl}
                          fileName={`receipt-${pay.paymentId}`}
                        />
                      )}
                      {pay.verificationStatus === 'pending_verification' && (
                        <div className="space-y-2 pt-1">
                          <input
                            type="text"
                            value={paymentFailReason}
                            onChange={(e) => setPaymentFailReason(e.target.value)}
                            placeholder="Optional failure reason (if marking payment failed)"
                            className="vj-input w-full px-2.5 py-1.5 text-xs"
                          />
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleVerifyPayment(pay)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Verify ₹{pay.amount} Payment
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleFailPayment(pay)}
                              className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-60 cursor-pointer"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Mark Failed
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              {/* Admin Review & Approval Decision Controls */}
              {selectedApp.applicationStatus !== 'approved' && (
                <div className="space-y-3 border-t border-[#E2E8F0] dark:border-slate-800 pt-4">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#64748B] flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Application Review Decision
                  </h4>

                  <textarea
                    rows={2}
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="Admin remarks (mandatory for Correction Request or Rejection)..."
                    className="vj-input w-full px-3 py-2 text-xs"
                  />

                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-[#64748B]">
                      Fields to Correct (if requesting correction):
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {CORRECTION_FIELD_OPTIONS.map((field) => {
                        const checked = correctionFields.includes(field);
                        return (
                          <button
                            key={field}
                            type="button"
                            onClick={() =>
                              setCorrectionFields((prev) =>
                                prev.includes(field)
                                  ? prev.filter((f) => f !== field)
                                  : [...prev, field],
                              )
                            }
                            className={`rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                              checked
                                ? 'border-amber-500 bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200'
                                : 'border-[#E2E8F0] dark:border-slate-700 text-[#64748B]'
                            }`}
                          >
                            {checked ? '✓ ' : '+ '}
                            {field}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
                        Refund Status (on Reject)
                      </label>
                      <select
                        value={refundStatus}
                        onChange={(e) => setRefundStatus(e.target.value as PartnerRefundStatus)}
                        className="vj-input w-full px-2.5 py-1.5 text-xs"
                      >
                        <option value="not_applicable">Not Applicable</option>
                        <option value="pending_refund">Pending Refund</option>
                        <option value="processed">Refund Processed</option>
                        <option value="non_refundable">Non-Refundable</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
                        Refund UTR Ref (Optional)
                      </label>
                      <input
                        type="text"
                        value={refundRef}
                        onChange={(e) => setRefundRef(e.target.value)}
                        placeholder="Refund UTR..."
                        className="vj-input w-full px-2.5 py-1.5 text-xs font-mono"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleApprovePartner()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      Approve &amp; Assign Partner ID
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleMarkUnderReview()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                    >
                      <Clock className="h-3.5 w-3.5" />
                      Under Review
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRequestCorrection()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#F59E0B] px-3 py-2 text-xs font-bold text-[#142B4A] hover:bg-amber-400 disabled:opacity-60 cursor-pointer"
                    >
                      Request Correction
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRejectApplication()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-60 cursor-pointer"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Reject
                    </button>
                  </div>
                </div>
              )}

              {/* Active / Suspended Partner Lifecycle Controls */}
              {selectedProfile && (
                <div className="space-y-3 border-t border-[#E2E8F0] dark:border-slate-800 pt-4">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Partner Account Lifecycle ({selectedProfile.partnerId})
                  </h4>
                  {selectedProfile.accountStatus === 'active' ? (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={suspendReason}
                        onChange={(e) => setSuspendReason(e.target.value)}
                        placeholder="Mandatory suspension reason (shown to partner)..."
                        className="vj-input w-full px-3 py-2 text-xs"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSuspendPartner()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-60 cursor-pointer"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        Suspend Partner Account
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {selectedProfile.suspensionReason && (
                        <p className="rounded-lg bg-red-50 dark:bg-red-950/30 p-2.5 text-xs text-red-700 dark:text-red-300">
                          <strong>Current Suspension Reason:</strong>{' '}
                          {selectedProfile.suspensionReason}
                        </p>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReactivatePartner()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Reactivate Partner Account
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Partner's RC / DL Orders & Reports */}
              <div className="space-y-2 border-t border-[#E2E8F0] dark:border-slate-800 pt-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#64748B] flex items-center gap-1.5">
                  <FileSearch className="h-3.5 w-3.5" />
                  Partner Service Usage (RC / DL Orders)
                </h4>
                {loadingActivity ? (
                  <p className="text-xs text-[#64748B]">Loading partner orders...</p>
                ) : !partnerActivity || partnerActivity.orders.length === 0 ? (
                  <p className="text-xs text-[#64748B]">
                    No RC or DL service orders placed by this partner yet.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                    {partnerActivity.orders.slice(0, 15).map((ord) => (
                      <div
                        key={ord.orderId}
                        className="flex items-center justify-between rounded-lg border border-[#E2E8F0] dark:border-slate-800 px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-mono font-bold text-[#142B4A] dark:text-white">
                            {ord.serviceType.toUpperCase()} · {ord.queryNumber}
                          </span>
                          <span className="ml-2 text-[11px] text-[#64748B]">{ord.orderId}</span>
                        </div>
                        <div className="text-right font-mono">
                          <span className="font-bold text-emerald-700 dark:text-emerald-400">
                            ₹{ord.amount}
                          </span>
                          <span className="ml-2 text-[10px] uppercase text-[#64748B]">
                            {ord.status}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Application Timeline */}
              {selectedApp.history && selectedApp.history.length > 0 && (
                <div className="space-y-2 border-t border-[#E2E8F0] dark:border-slate-800 pt-4">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Application History
                  </h4>
                  <ul className="space-y-1.5 text-[11px] text-[#64748B] dark:text-slate-400">
                    {selectedApp.history.slice(-8).map((item, idx) => (
                      <li key={idx} className="leading-snug">
                        • {item}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

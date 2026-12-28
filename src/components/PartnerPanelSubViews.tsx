import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Bell,
  Car,
  CheckCheck,
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  FileSearch,
  Headphones,
  IdCard,
  KeyRound,
  Loader2,
  MessageSquare,
  Search,
  Send,
  ShieldCheck,
  Upload,
  User as UserIcon,
} from 'lucide-react';
import { isSupabaseBrowserConfigured, signInWithEmailPassword, supabase } from '../lib/supabase';
import { usePortal } from '../context/PortalContext';
import {
  createOrderDoc,
  findDuplicateActiveOrder,
  incrementReportDownload,
  logSearchHistory,
  type OrderDoc,
  type ReportDoc,
} from '../lib/firestoreService';
import {
  downloadPartnerReceiptPdf,
  downloadReportPdf,
  searchDlPreview,
  searchVehiclePreview,
  uploadPartnerDocumentToServer,
  validateNewOrder,
  type DlPreviewData,
  type VehiclePreviewData,
} from '../lib/apiClient';
import {
  createPartnerSupportTicket,
  markAllPartnerNotificationsRead,
  markPartnerNotificationRead,
  replyToPartnerTicket,
  updatePartnerProfileContact,
  type PartnerNotificationDoc,
  type PartnerPaymentDoc,
  type PartnerProfileDoc,
  type PartnerSupportTicketDoc,
  type PartnerTicketCategory,
} from '../lib/partnerFirestoreService';
import { AuthorizedDocCard } from './AuthorizedDocViewer';

const TICKET_CATEGORIES: PartnerTicketCategory[] = [
  'RC Service Issue',
  'DL Service Issue',
  'Payment Issue',
  'Account Issue',
  'Document Verification',
  'Technical Issue',
  'Other',
];

function maskRef(val: string): string {
  const clean = (val || '').trim();
  if (clean.length <= 5) return clean;
  return `${clean.slice(0, 4)}••••${clean.slice(-3)}`;
}

// ============================================================================
// 1. Partner RC Services Module (Reuses Existing Way2API RC + ₹20 Partner Rate)
// ============================================================================
export function PartnerRcServiceView({
  partnerProfile,
  onOrderCreated,
}: {
  partnerProfile: PartnerProfileDoc;
  onOrderCreated: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const { user, profile, portalMode, portalSettings } = usePortal();
  const partnerPrice = portalSettings.partnerReportPrice ?? 20;
  const normalPrice = portalSettings.reportPrice ?? 40;

  const [regNo, setRegNo] = useState('');
  const [searching, setSearching] = useState(false);
  const [creatingOrder, setCreatingOrder] = useState(false);
  const [error, setError] = useState('');
  const [paymentRequired, setPaymentRequired] = useState(false);
  const [submittedRegNo, setSubmittedRegNo] = useState('');
  const [preview, setPreview] = useState<VehiclePreviewData | null>(null);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setPaymentRequired(false);
    setPreview(null);
    const cleaned = regNo.replace(/[\s\-]+/g, '').toUpperCase().trim();
    if (cleaned.length < 6) {
      setError('Enter a valid Indian vehicle registration number (e.g. MH12DE1433).');
      return;
    }
    setSubmittedRegNo(cleaned);
    setSearching(true);
    try {
      const res = await searchVehiclePreview(cleaned);
      if (res.providerStatus === 'PENDING' || !res.found || !res.preview) {
        setError(
          res.message ||
            (res.providerStatus === 'PENDING'
              ? 'RC verification is currently pending with the registry. Please wait 15–30 seconds and retry.'
              : 'No vehicle registration record found for this number.'),
        );
        return;
      }
      setPreview(res.preview);
      if (user?.uid) {
        void logSearchHistory({
          userId: user.uid,
          serviceType: 'vehicle',
          queryNumber: cleaned,
          maskedSummary: `${res.preview.manufacturer} ${res.preview.model} (${res.preview.rtoName})`,
          mode: res.mode,
          status: 'found',
        }).catch(() => undefined);
      }
    } catch (err) {
      const e2 = err as Error & { status?: number; code?: string };
      if (e2.code === 'USER_FREE_LIMIT_REACHED' || e2.status === 402) {
        setPaymentRequired(true);
        setError('');
        return;
      }
      setError(e2.message || 'Unable to fetch vehicle details.');
    } finally {
      setSearching(false);
    }
  }

  async function handleCreatePartnerOrder(rawOverride?: string) {
    const targetReg = (rawOverride || submittedRegNo || regNo)
      .replace(/[\s\-]+/g, '')
      .toUpperCase()
      .trim();
    if (!targetReg || !user) return;
    setError('');
    setCreatingOrder(true);
    try {
      const duplicate = await findDuplicateActiveOrder(user.uid, 'vehicle', targetReg, '');
      if (duplicate) {
        navigate(`/payment/${duplicate.orderId}`);
        return;
      }

      const validated = await validateNewOrder({
        serviceType: 'vehicle',
        queryNumber: targetReg,
        partnerId: partnerProfile.partnerId,
      });

      const orderAmount = validated.expectedAmount ?? partnerPrice;
      const order = await createOrderDoc({
        orderId: validated.orderId,
        userId: user.uid,
        userPhone: partnerProfile.mobile || profile?.phoneNumber || '',
        userEmail: user.email || partnerProfile.email,
        serviceType: 'vehicle',
        queryNumber: targetReg,
        dob: '',
        amount: orderAmount,
        mode: validated.mode || portalMode,
        accountRole: validated.accountRole || 'partner',
        partnerId: validated.partnerId || partnerProfile.partnerId,
      });

      await onOrderCreated();
      navigate(`/payment/${order.orderId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create RC order.');
    } finally {
      setCreatingOrder(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#142B4A] text-white dark:bg-[#2563EB]">
              <Car className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-[#142B4A] dark:text-white">
                Partner RC Download Service
              </h2>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Free instant masked preview • Full verified RC PDF report at exclusive Partner Price
              </p>
            </div>
          </div>
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2 text-right">
            <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Partner Price ({partnerProfile.partnerId})
            </p>
            <p className="text-lg font-extrabold tabular-nums text-emerald-800 dark:text-emerald-300">
              ₹{partnerPrice}{' '}
              <span className="text-xs font-medium line-through text-slate-400">₹{normalPrice}</span>
            </p>
          </div>
        </div>

        <form onSubmit={handleSearch} className="mt-5 flex flex-col gap-3 sm:flex-row">
          <input
            type="text"
            value={regNo}
            onChange={(e) => setRegNo(e.target.value.toUpperCase())}
            placeholder="Enter Vehicle Registration No. (e.g. MH12DE1433)"
            className="flex-1 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-4 py-3 text-sm font-mono uppercase text-[#172033] dark:text-white focus:border-[#2563EB] focus:outline-none"
          />
          <button
            type="submit"
            disabled={searching}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#142B4A] dark:bg-[#2563EB] px-6 py-3 text-sm font-bold text-white hover:opacity-95 disabled:opacity-60 cursor-pointer"
          >
            {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSearch className="h-4 w-4" />}
            Verify Vehicle
          </button>
        </form>

        {paymentRequired && !preview && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 dark:border-blue-900/50 dark:bg-blue-950/30 p-3.5 text-xs text-navy-950 dark:text-blue-200">
            <span>
              You have used your free check. Pay ₹{partnerPrice} to continue and download your full RC report.
            </span>
            <button
              type="button"
              onClick={() => void handleCreatePartnerOrder(submittedRegNo || regNo)}
              disabled={creatingOrder}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#F59E0B] px-4 py-2 text-xs font-extrabold text-[#142B4A] hover:bg-amber-400 cursor-pointer"
            >
              {creatingOrder ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <>Pay ₹{partnerPrice} &amp; Download <ArrowRight className="h-3.5 w-3.5" /></>}
            </button>
          </div>
        )}

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 dark:border-red-900/50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {preview && (
        <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] dark:border-slate-800 pb-4">
            <div>
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                Record Found — Masked Preview
              </p>
              <h3 className="font-mono text-xl font-extrabold text-[#142B4A] dark:text-white">
                {preview.registrationNumber}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => void handleCreatePartnerOrder()}
              disabled={creatingOrder}
              className="inline-flex items-center gap-2 rounded-lg bg-[#F59E0B] px-5 py-2.5 text-sm font-extrabold text-[#142B4A] hover:bg-amber-400 cursor-pointer"
            >
              {creatingOrder ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  Unlock Full RC Report — ₹{partnerPrice}
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-xs">
            {[
              ['Registration Status', preview.registrationStatus],
              ['Owner (Masked)', preview.maskedOwnerName],
              ['Manufacturer & Model', `${preview.manufacturer} ${preview.model}`],
              ['Fuel Type', preview.fuelType],
              ['Vehicle Class', preview.vehicleClass],
              ['RTO', preview.rtoName],
              ['Insurance Status', preview.insuranceStatus],
              ['PUC Status', preview.pucStatus],
              ['Chassis (Masked)', preview.maskedChassis],
            ].map(([label, val]) => (
              <div
                key={label}
                className="rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-800/40 p-3"
              >
                <p className="text-[11px] font-semibold text-[#64748B]">{label}</p>
                <p className="mt-0.5 font-bold text-[#172033] dark:text-white">{val || 'N/A'}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 2. Partner DL Services Module (Reuses Existing Way2API DL + ₹20 Partner Rate)
// ============================================================================
export function PartnerDlServiceView({
  partnerProfile,
  onOrderCreated,
}: {
  partnerProfile: PartnerProfileDoc;
  onOrderCreated: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const { user, profile, portalMode, portalSettings } = usePortal();
  const partnerPrice = portalSettings.partnerReportPrice ?? 20;
  const normalPrice = portalSettings.reportPrice ?? 40;

  const [licenceNumber, setLicenceNumber] = useState('');
  const [dob, setDob] = useState('');
  const [searching, setSearching] = useState(false);
  const [creatingOrder, setCreatingOrder] = useState(false);
  const [error, setError] = useState('');
  const [paymentRequired, setPaymentRequired] = useState(false);
  const [submittedDlNo, setSubmittedDlNo] = useState('');
  const [submittedDob, setSubmittedDob] = useState('');
  const [preview, setPreview] = useState<DlPreviewData | null>(null);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setPaymentRequired(false);
    setPreview(null);
    const cleaned = licenceNumber.replace(/[\s\-/]+/g, '').toUpperCase().trim();
    if (cleaned.length < 10 || !dob) {
      setError('Enter both a valid Driving Licence number and Date of Birth.');
      return;
    }
    setSubmittedDlNo(cleaned);
    setSubmittedDob(dob);
    setSearching(true);
    try {
      const res = await searchDlPreview(cleaned, dob);
      if (res.providerStatus === 'PENDING' || !res.found || !res.preview) {
        setError(
          res.message ||
            (res.providerStatus === 'PENDING'
              ? 'Driving Licence verification is currently pending with the registry. Please wait 15–30 seconds and retry.'
              : 'No driving licence record matched the number and date of birth.'),
        );
        return;
      }
      setPreview(res.preview);
      if (user?.uid) {
        void logSearchHistory({
          userId: user.uid,
          serviceType: 'dl',
          queryNumber: cleaned,
          maskedSummary: `${res.preview.maskedHolderName} (${res.preview.issuingRto})`,
          mode: res.mode,
          status: 'found',
        }).catch(() => undefined);
      }
    } catch (err) {
      const e2 = err as Error & { status?: number; code?: string };
      if (e2.code === 'USER_FREE_LIMIT_REACHED' || e2.status === 402) {
        setPaymentRequired(true);
        setError('');
        return;
      }
      setError(e2.message || 'Unable to fetch Driving Licence details.');
    } finally {
      setSearching(false);
    }
  }

  async function handleCreatePartnerOrder(rawDlOverride?: string, rawDobOverride?: string) {
    const targetDl = (rawDlOverride || submittedDlNo || licenceNumber)
      .replace(/[\s\-/]+/g, '')
      .toUpperCase()
      .trim();
    const targetDob = rawDobOverride || submittedDob || dob;
    if (!targetDl || !targetDob || !user) return;
    setError('');
    setCreatingOrder(true);
    try {
      const duplicate = await findDuplicateActiveOrder(user.uid, 'dl', targetDl, targetDob);
      if (duplicate) {
        navigate(`/payment/${duplicate.orderId}`);
        return;
      }

      const validated = await validateNewOrder({
        serviceType: 'dl',
        queryNumber: targetDl,
        dob: targetDob,
        partnerId: partnerProfile.partnerId,
      });

      const orderAmount = validated.expectedAmount ?? partnerPrice;
      const order = await createOrderDoc({
        orderId: validated.orderId,
        userId: user.uid,
        userPhone: partnerProfile.mobile || profile?.phoneNumber || '',
        userEmail: user.email || partnerProfile.email,
        serviceType: 'dl',
        queryNumber: targetDl,
        dob: targetDob,
        amount: orderAmount,
        mode: validated.mode || portalMode,
        accountRole: validated.accountRole || 'partner',
        partnerId: validated.partnerId || partnerProfile.partnerId,
      });

      await onOrderCreated();
      navigate(`/payment/${order.orderId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create DL order.');
    } finally {
      setCreatingOrder(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#142B4A] text-white dark:bg-[#2563EB]">
              <IdCard className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-[#142B4A] dark:text-white">
                Partner DL Download Service
              </h2>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Verify Driving Licence status, authorized classes &amp; unlock full PDF at Partner Rate
              </p>
            </div>
          </div>
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2 text-right">
            <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Partner Price ({partnerProfile.partnerId})
            </p>
            <p className="text-lg font-extrabold tabular-nums text-emerald-800 dark:text-emerald-300">
              ₹{partnerPrice}{' '}
              <span className="text-xs font-medium line-through text-slate-400">₹{normalPrice}</span>
            </p>
          </div>
        </div>

        <form onSubmit={handleSearch} className="mt-5 grid gap-3 sm:grid-cols-12">
          <input
            type="text"
            value={licenceNumber}
            onChange={(e) => setLicenceNumber(e.target.value.toUpperCase())}
            placeholder="DL Number (e.g. MH0320140001234)"
            className="sm:col-span-6 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-4 py-3 text-sm font-mono uppercase text-[#172033] dark:text-white focus:border-[#2563EB] focus:outline-none"
          />
          <input
            type="date"
            value={dob}
            onChange={(e) => setDob(e.target.value)}
            className="sm:col-span-3 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-3 text-sm text-[#172033] dark:text-white focus:border-[#2563EB] focus:outline-none"
          />
          <button
            type="submit"
            disabled={searching}
            className="sm:col-span-3 inline-flex items-center justify-center gap-2 rounded-lg bg-[#142B4A] dark:bg-[#2563EB] px-5 py-3 text-sm font-bold text-white hover:opacity-95 disabled:opacity-60 cursor-pointer"
          >
            {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSearch className="h-4 w-4" />}
            Verify DL
          </button>
        </form>

        {paymentRequired && !preview && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 dark:border-blue-900/50 dark:bg-blue-950/30 p-3.5 text-xs text-navy-950 dark:text-blue-200">
            <span>
              You have used your free check. Pay ₹{partnerPrice} to continue and download your full DL report.
            </span>
            <button
              type="button"
              onClick={() => void handleCreatePartnerOrder(submittedDlNo || licenceNumber, submittedDob || dob)}
              disabled={creatingOrder}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#F59E0B] px-4 py-2 text-xs font-extrabold text-[#142B4A] hover:bg-amber-400 cursor-pointer"
            >
              {creatingOrder ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <>Pay ₹{partnerPrice} &amp; Download <ArrowRight className="h-3.5 w-3.5" /></>}
            </button>
          </div>
        )}

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 dark:border-red-900/50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {preview && (
        <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] dark:border-slate-800 pb-4">
            <div>
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                Driving Licence Found — Masked Preview
              </p>
              <h3 className="font-mono text-xl font-extrabold text-[#142B4A] dark:text-white">
                {preview.licenceNumber}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => void handleCreatePartnerOrder()}
              disabled={creatingOrder}
              className="inline-flex items-center gap-2 rounded-lg bg-[#F59E0B] px-5 py-2.5 text-sm font-extrabold text-[#142B4A] hover:bg-amber-400 cursor-pointer"
            >
              {creatingOrder ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  Unlock Full DL Report — ₹{partnerPrice}
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-xs">
            {[
              ['Licence Status', preview.status],
              ['Holder Name (Masked)', preview.maskedHolderName],
              ['Issuing RTO', preview.issuingRto],
              ['State', preview.issuingState],
              ['Vehicle Classes', preview.vehicleClasses],
              ['Validity Status', preview.validityStatus],
            ].map(([label, val]) => (
              <div
                key={label}
                className="rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-800/40 p-3"
              >
                <p className="text-[11px] font-semibold text-[#64748B]">{label}</p>
                <p className="mt-0.5 font-bold text-[#172033] dark:text-white">{val || 'N/A'}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 3. Download History Module (Module 11)
// ============================================================================
export function PartnerDownloadHistoryView({
  orders,
  reports,
  onReload,
}: {
  orders: OrderDoc[];
  reports: ReportDoc[];
  onReload: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const [filterType, setFilterType] = useState<'all' | 'vehicle' | 'dl' | 'success' | 'failed'>('all');
  const [searchId, setSearchId] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [page, setPage] = useState(1);
  const [downloadingId, setDownloadingId] = useState('');
  const [error, setError] = useState('');
  const pageSize = 10;

  const reportByOrderId = useMemo(() => {
    const map = new Map<string, ReportDoc>();
    reports.forEach((r) => map.set(r.orderId, r));
    return map;
  }, [reports]);

  const filtered = useMemo(() => {
    return orders
      .filter((o) => o.serviceType === 'vehicle' || o.serviceType === 'dl')
      .filter((o) => {
        if (filterType === 'vehicle') return o.serviceType === 'vehicle';
        if (filterType === 'dl') return o.serviceType === 'dl';
        if (filterType === 'success') return o.status === 'approved';
        if (filterType === 'failed') return o.status === 'rejected' || o.status === 'refunded';
        return true;
      })
      .filter((o) => {
        if (!searchId.trim()) return true;
        const q = searchId.trim().toLowerCase();
        return (
          o.orderId.toLowerCase().includes(q) ||
          o.queryNumber.toLowerCase().includes(q) ||
          (o.reportId || '').toLowerCase().includes(q)
        );
      })
      .filter((o) => {
        if (!dateFilter) return true;
        const d = o.createdAt?.toDate();
        if (!d) return false;
        return d.toISOString().slice(0, 10) === dateFilter;
      });
  }, [orders, filterType, searchId, dateFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paginated = filtered.slice((page - 1) * pageSize, page * pageSize);

  async function handleDownload(order: OrderDoc, report: ReportDoc) {
    setError('');
    setDownloadingId(report.reportId);
    try {
      await downloadReportPdf({
        reportId: report.reportId,
        orderId: order.orderId,
        serviceType: report.serviceType,
        queryNumber: report.queryNumber,
        mode: report.mode,
        utr: order.utr,
        generatedAtIso: report.generatedAt?.toDate().toISOString(),
        reportData: report.reportData,
      });
      await incrementReportDownload(report.reportId, report.downloadCount).catch(() => undefined);
      await onReload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF download failed.');
    } finally {
      setDownloadingId('');
    }
  }

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-[#142B4A] dark:text-white">
              RC &amp; DL Download History
            </h2>
            <p className="text-xs text-[#64748B] dark:text-slate-400">
              All your partner RC and Driving Licence requests, verification statuses, and authorized PDF downloads.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'All'],
                ['vehicle', 'RC'],
                ['dl', 'DL'],
                ['success', 'Successful'],
                ['failed', 'Failed'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setFilterType(k);
                  setPage(1);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  filterType === k
                    ? 'bg-[#142B4A] dark:bg-[#2563EB] text-white'
                    : 'border border-[#E2E8F0] dark:border-slate-700 text-[#64748B] dark:text-slate-300'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
            <input
              type="text"
              value={searchId}
              onChange={(e) => {
                setSearchId(e.target.value);
                setPage(1);
              }}
              placeholder="Search by Request / Order ID or RC / DL Number..."
              className="w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-xs"
            />
          </div>
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => {
              setDateFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
          />
        </div>

        {error && <p className="mt-3 text-xs text-red-600">{error}</p>}

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-800/50 text-[11px] font-bold uppercase text-[#64748B]">
                <th className="px-3 py-3">Request ID</th>
                <th className="px-3 py-3">Service</th>
                <th className="px-3 py-3">RC / DL Ref</th>
                <th className="px-3 py-3">Date &amp; Time</th>
                <th className="px-3 py-3">Amount</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {paginated.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[#64748B]">
                    No RC or DL download records match your filters.
                  </td>
                </tr>
              ) : (
                paginated.map((ord) => {
                  const rep = reportByOrderId.get(ord.orderId);
                  const dt = ord.createdAt?.toDate();
                  return (
                    <tr key={ord.orderId}>
                      <td className="px-3 py-3 font-mono font-semibold text-[#142B4A] dark:text-slate-100">
                        {ord.orderId}
                      </td>
                      <td className="px-3 py-3 font-bold uppercase">
                        {ord.serviceType === 'vehicle' ? 'RC Download' : 'DL Download'}
                      </td>
                      <td className="px-3 py-3 font-mono text-[#64748B] dark:text-slate-300">
                        {maskRef(ord.queryNumber)}
                      </td>
                      <td className="px-3 py-3 tabular-nums text-[#64748B]">
                        {dt ? dt.toLocaleString('en-IN') : '—'}
                      </td>
                      <td className="px-3 py-3 font-bold tabular-nums">₹{ord.amount}</td>
                      <td className="px-3 py-3 capitalize font-semibold">
                        {ord.status.replace(/_/g, ' ')}
                      </td>
                      <td className="px-3 py-3">
                        {rep && rep.status === 'unlocked' ? (() => {
                          const rawPdf =
                            typeof rep.reportData?.providerPdfUrl === 'string'
                              ? rep.reportData.providerPdfUrl.trim()
                              : '';
                          const safeOriginalPdf = /^https:\/\//i.test(rawPdf) ? rawPdf : '';
                          return (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {safeOriginalPdf && (
                                <a
                                  href={safeOriginalPdf}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded-md bg-emerald-700 hover:bg-emerald-800 px-2.5 py-1.5 text-[11px] font-bold text-white whitespace-nowrap"
                                >
                                  <ExternalLink className="h-3 w-3" />
                                  Original PDF
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDownload(ord, rep)}
                                disabled={downloadingId === rep.reportId}
                                className="inline-flex items-center gap-1 rounded-md bg-[#142B4A] dark:bg-[#2563EB] hover:opacity-90 px-2.5 py-1.5 text-[11px] font-bold text-white whitespace-nowrap cursor-pointer"
                              >
                                {downloadingId === rep.reportId ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Download className="h-3 w-3" />
                                )}
                                VahanJankari PDF ({rep.downloadCount})
                              </button>
                            </div>
                          );
                        })() : (
                          <button
                            type="button"
                            onClick={() => navigate(`/payment/${ord.orderId}`)}
                            className="text-[11px] font-bold text-[#2563EB] hover:underline cursor-pointer"
                          >
                            View Order →
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="mt-4 flex items-center justify-between text-xs text-[#64748B]">
            <span>
              Page {page} of {totalPages} ({filtered.length} records)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="rounded border border-[#E2E8F0] px-3 py-1 disabled:opacity-40 cursor-pointer"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded border border-[#E2E8F0] px-3 py-1 disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 4. Payment History Module (Module 12 — Registration + RC/DL Orders)
// ============================================================================
export function PartnerPaymentHistoryView({
  partnerProfile,
  partnerPayments,
  orders,
}: {
  partnerProfile: PartnerProfileDoc | null;
  partnerPayments: PartnerPaymentDoc[];
  orders: OrderDoc[];
}) {
  const [downloadingId, setDownloadingId] = useState('');
  const [error, setError] = useState('');

  async function handleReceipt(row: {
    id: string;
    ref: string;
    amount: number;
    label: string;
    method: string;
    txId: string;
    status: string;
    dateIso?: string;
  }) {
    setError('');
    setDownloadingId(row.id);
    try {
      await downloadPartnerReceiptPdf({
        paymentId: row.id,
        applicationRef: row.ref,
        partnerId: partnerProfile?.partnerId || '',
        fullName: partnerProfile?.fullName || 'VahanJankari Partner',
        shopName: partnerProfile?.shopName || '',
        email: partnerProfile?.email || '',
        mobile: partnerProfile?.mobile || '',
        amount: row.amount,
        paymentTypeLabel: row.label,
        paymentMethod: row.method,
        transactionId: row.txId,
        status: row.status,
        paidAtIso: row.dateIso,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Receipt download failed.');
    } finally {
      setDownloadingId('');
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</div>
      )}

      {/* One-Time Lifetime Registration Payments */}
      <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-[#142B4A] dark:text-white flex items-center gap-2">
              <CreditCard className="h-5 w-5 text-[#2563EB]" />
              One-Time Lifetime Registration Payment
            </h2>
            <p className="text-xs text-[#64748B] dark:text-slate-400">
              One-time onboarding registration fee — no recurring subscription or renewal charges.
            </p>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-800/50 text-[11px] font-bold uppercase text-[#64748B]">
                <th className="px-3 py-3">Payment ID</th>
                <th className="px-3 py-3">Transaction / UTR</th>
                <th className="px-3 py-3">Application Ref</th>
                <th className="px-3 py-3">Amount</th>
                <th className="px-3 py-3">Method</th>
                <th className="px-3 py-3">Date</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {partnerPayments.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-center text-[#64748B]">
                    No registration payments recorded yet.
                  </td>
                </tr>
              ) : (
                partnerPayments.map((p) => (
                  <tr key={p.paymentId}>
                    <td className="px-3 py-3 font-mono font-semibold">{p.paymentId}</td>
                    <td className="px-3 py-3 font-mono">{p.transactionId}</td>
                    <td className="px-3 py-3 font-mono text-[#64748B]">{p.applicationRef}</td>
                    <td className="px-3 py-3 font-bold tabular-nums">₹{p.amount}</td>
                    <td className="px-3 py-3">{p.paymentMethod}</td>
                    <td className="px-3 py-3 tabular-nums text-[#64748B]">
                      {p.createdAt ? p.createdAt.toDate().toLocaleDateString('en-IN') : '—'}
                    </td>
                    <td className="px-3 py-3 font-semibold capitalize">
                      {p.verificationStatus.replace(/_/g, ' ')}
                    </td>
                    <td className="px-3 py-3">
                      <button
                        type="button"
                        disabled={downloadingId === p.paymentId}
                        onClick={() =>
                          handleReceipt({
                            id: p.paymentId,
                            ref: p.applicationRef,
                            amount: p.amount,
                            label: 'VahanJankari Lifetime Partner Registration (One-Time)',
                            method: p.paymentMethod,
                            txId: p.transactionId,
                            status: p.verificationStatus,
                            dateIso: p.createdAt?.toDate().toISOString(),
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-[#142B4A] dark:text-slate-200 hover:bg-slate-50 cursor-pointer"
                      >
                        {downloadingId === p.paymentId ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Download className="h-3 w-3" />
                        )}
                        Receipt PDF
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Partner RC / DL Service Payments */}
      <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <h3 className="text-base font-extrabold text-[#142B4A] dark:text-white">
          Partner Service Order Payments (RC &amp; DL)
        </h3>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-800/50 text-[11px] font-bold uppercase text-[#64748B]">
                <th className="px-3 py-3">Order ID</th>
                <th className="px-3 py-3">Service</th>
                <th className="px-3 py-3">UTR Reference</th>
                <th className="px-3 py-3">Amount</th>
                <th className="px-3 py-3">Date</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {orders.filter((o) => o.utr).length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-[#64748B]">
                    No RC or DL order payments submitted yet.
                  </td>
                </tr>
              ) : (
                orders
                  .filter((o) => o.utr)
                  .map((o) => (
                    <tr key={o.orderId}>
                      <td className="px-3 py-3 font-mono font-semibold">{o.orderId}</td>
                      <td className="px-3 py-3 uppercase font-bold">
                        {o.serviceType === 'vehicle' ? 'RC Download' : o.serviceType.toUpperCase()}
                      </td>
                      <td className="px-3 py-3 font-mono">{o.utr}</td>
                      <td className="px-3 py-3 font-bold tabular-nums">₹{o.amount}</td>
                      <td className="px-3 py-3 tabular-nums text-[#64748B]">
                        {o.createdAt ? o.createdAt.toDate().toLocaleDateString('en-IN') : '—'}
                      </td>
                      <td className="px-3 py-3 font-semibold capitalize">
                        {o.status.replace(/_/g, ' ')}
                      </td>
                      <td className="px-3 py-3">
                        <button
                          type="button"
                          disabled={downloadingId === o.orderId}
                          onClick={() =>
                            handleReceipt({
                              id: o.orderId,
                              ref: o.orderId,
                              amount: o.amount,
                              label: `Partner ${o.serviceType.toUpperCase()} Report Order (${maskRef(o.queryNumber)})`,
                              method: 'UPI QR / UTR',
                              txId: o.utr,
                              status: o.status === 'approved' ? 'paid' : o.status,
                              dateIso: o.createdAt?.toDate().toISOString(),
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                        >
                          <Download className="h-3 w-3" />
                          Receipt
                        </button>
                      </td>
                    </tr>
                  ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 5. My Profile Module (Module 13)
// ============================================================================
export function PartnerProfileView({
  partnerProfile,
  onProfileUpdated,
}: {
  partnerProfile: PartnerProfileDoc;
  onProfileUpdated: () => Promise<void>;
}) {
  const [whatsapp, setWhatsapp] = useState(partnerProfile.whatsapp);
  const [changeRequest, setChangeRequest] = useState(partnerProfile.pendingChangeRequest || '');
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [savingContact, setSavingContact] = useState(false);
  const [savingPw, setSavingPw] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function handleSaveContact(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setErr('');
    if (!/^[6-9]\d{9}$/.test(whatsapp.replace(/\D/g, ''))) {
      setErr('Enter a valid 10-digit WhatsApp number.');
      return;
    }
    setSavingContact(true);
    try {
      await updatePartnerProfileContact({
        userId: partnerProfile.userId,
        partnerId: partnerProfile.partnerId,
        whatsapp: whatsapp.replace(/\D/g, '').slice(-10),
        pendingChangeRequest: changeRequest,
      });
      await onProfileUpdated();
      setMsg('Profile contact / update request saved successfully.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to save profile changes.');
    } finally {
      setSavingContact(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setErr('');
    if (newPw.length < 8) {
      setErr('New password must be at least 8 characters.');
      return;
    }
    if (newPw !== confirmPw) {
      setErr('New password and confirmation do not match.');
      return;
    }
    if (!isSupabaseBrowserConfigured || !supabase || !partnerProfile.email) {
      setErr('Password change requires an active Supabase Auth email/password session.');
      return;
    }
    setSavingPw(true);
    try {
      await signInWithEmailPassword(partnerProfile.email, currentPw);
      const { error: updateErr } = await supabase.auth.updateUser({ password: newPw });
      if (updateErr) throw updateErr;
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
      setMsg('Your Partner account password has been updated.');
    } catch (error) {
      setErr(
        error instanceof Error
          ? error.message
          : 'Could not change password. Verify your current password or sign-in method.',
      );
    } finally {
      setSavingPw(false);
    }
  }

  return (
    <div className="space-y-6">
      {msg && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/30 p-3 text-xs text-emerald-800 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4" />
          {msg}
        </div>
      )}
      {err && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 dark:border-red-900/50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
          <AlertCircle className="h-4 w-4" />
          {err}
        </div>
      )}

      {/* Account & Business Overview */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <h3 className="text-sm font-extrabold text-[#142B4A] dark:text-white flex items-center gap-2">
            <UserIcon className="h-4 w-4 text-[#2563EB]" />
            Personal &amp; Account Information
          </h3>
          <dl className="grid grid-cols-2 gap-3 text-xs">
            {[
              ['Partner ID (Permanent)', partnerProfile.partnerId],
              ['Account Status', partnerProfile.accountStatus.toUpperCase()],
              ['Owner Full Name', partnerProfile.fullName],
              ['Registered Mobile', partnerProfile.mobile],
              ['WhatsApp Number', partnerProfile.whatsapp],
              ['Email Address', partnerProfile.email],
              ['Registration Fee', `₹${partnerProfile.registrationFeePaid} (One-Time Lifetime)`],
              ['Activation Date', new Date(partnerProfile.activatedAtIso).toLocaleDateString('en-IN')],
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg bg-[#F8FAFC] dark:bg-slate-800/40 p-2.5">
                <dt className="text-[11px] text-[#64748B]">{k}</dt>
                <dd className="mt-0.5 font-bold text-[#172033] dark:text-white break-all">{v}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <h3 className="text-sm font-extrabold text-[#142B4A] dark:text-white flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Business &amp; Verification Documents
          </h3>
          <dl className="grid grid-cols-2 gap-3 text-xs">
            {[
              ['Showroom Name', partnerProfile.shopName],
              ['Business Type', partnerProfile.businessType],
              ['City / State', `${partnerProfile.city}, ${partnerProfile.state}`],
              ['PIN Code', partnerProfile.pinCode],
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg bg-[#F8FAFC] dark:bg-slate-800/40 p-2.5">
                <dt className="text-[11px] text-[#64748B]">{k}</dt>
                <dd className="mt-0.5 font-bold text-[#172033] dark:text-white">{v}</dd>
              </div>
            ))}
            <div className="col-span-2 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/40 p-2.5">
              <dt className="text-[11px] text-[#64748B]">Full Business Address</dt>
              <dd className="mt-0.5 font-bold text-[#172033] dark:text-white">
                {partnerProfile.businessAddress}, {partnerProfile.areaLocality}
              </dd>
            </div>
          </dl>

          <div className="space-y-2 pt-1">
            <AuthorizedDocCard
              label="Verified Shop Front Photo"
              docUrl={partnerProfile.shopPhotoUrl}
              fileName={partnerProfile.shopPhotoName}
            />
            <AuthorizedDocCard
              label={`Verified ${partnerProfile.businessProofType}`}
              docUrl={partnerProfile.businessProofUrl}
              fileName={partnerProfile.businessProofName}
            />
          </div>
        </div>
      </div>

      {/* Edit Contact / Request Business Change + Change Password */}
      <div className="grid gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleSaveContact}
          className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <h3 className="text-sm font-extrabold text-[#142B4A] dark:text-white">
            Update Contact / Request Business Change
          </h3>
          <div>
            <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">
              WhatsApp Number (Direct Update)
            </label>
            <input
              type="tel"
              maxLength={10}
              disabled={partnerProfile.accountStatus !== 'active'}
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value.replace(/\D/g, '').slice(0, 10))}
              className="mt-1 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">
              Business / Document Update Request (Requires Admin Verification)
            </label>
            <textarea
              rows={3}
              disabled={partnerProfile.accountStatus !== 'active'}
              value={changeRequest}
              onChange={(e) => setChangeRequest(e.target.value)}
              placeholder="Describe any showroom name, address, or document update needed..."
              className="mt-1 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={savingContact || partnerProfile.accountStatus !== 'active'}
            className="rounded-lg bg-[#142B4A] dark:bg-[#2563EB] px-4 py-2 text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
          >
            {savingContact ? 'Saving...' : 'Save Contact / Submit Request'}
          </button>
        </form>

        <form
          onSubmit={handleChangePassword}
          className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
        >
          <h3 className="text-sm font-extrabold text-[#142B4A] dark:text-white flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[#2563EB]" />
            Change Account Password
          </h3>
          <input
            type="password"
            value={currentPw}
            onChange={(e) => setCurrentPw(e.target.value)}
            placeholder="Current Password"
            className="w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
          />
          <input
            type="password"
            value={newPw}
            onChange={(e) => setNewPw(e.target.value)}
            placeholder="New Password (min 8 chars)"
            className="w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
          />
          <input
            type="password"
            value={confirmPw}
            onChange={(e) => setConfirmPw(e.target.value)}
            placeholder="Confirm New Password"
            className="w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            disabled={savingPw}
            className="rounded-lg border border-[#142B4A] dark:border-[#2563EB] px-4 py-2 text-xs font-bold text-[#142B4A] dark:text-blue-400 hover:bg-slate-50 cursor-pointer"
          >
            {savingPw ? 'Updating...' : 'Update Password'}
          </button>
        </form>
      </div>
    </div>
  );
}

// ============================================================================
// 6. Notifications Module (Module 14)
// ============================================================================
export function PartnerNotificationsView({
  userId,
  notifications,
  onReload,
}: {
  userId: string;
  notifications: PartnerNotificationDoc[];
  onReload: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);

  async function handleMarkRead(id: string) {
    await markPartnerNotificationRead(id);
    await onReload();
  }

  async function handleMarkAll() {
    setBusy(true);
    try {
      await markAllPartnerNotificationsRead(userId);
      await onReload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-[#142B4A] dark:text-white flex items-center gap-2">
            <Bell className="h-5 w-5 text-[#2563EB]" />
            Partner Notifications
          </h2>
          <p className="text-xs text-[#64748B]">
            Application updates, payment verifications, support replies, and Admin announcements.
          </p>
        </div>
        {notifications.some((n) => !n.read) && (
          <button
            type="button"
            disabled={busy}
            onClick={handleMarkAll}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-[#142B4A] dark:text-slate-200 cursor-pointer"
          >
            <CheckCheck className="h-3.5 w-3.5 text-[#2563EB]" />
            Mark All Read
          </button>
        )}
      </div>

      {notifications.length === 0 ? (
        <p className="py-8 text-center text-xs text-[#64748B]">No notifications yet.</p>
      ) : (
        <div className="space-y-2.5">
          {notifications.map((n) => (
            <div
              key={n.notificationId}
              className={`flex flex-wrap items-start justify-between gap-3 rounded-lg border p-4 ${
                n.read
                  ? 'border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC]/60 dark:bg-slate-900'
                  : 'border-blue-200 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/20'
              }`}
            >
              <div className="space-y-1 max-w-2xl">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-bold text-[#142B4A] dark:text-white">{n.title}</p>
                  {!n.read && (
                    <span className="rounded bg-[#2563EB] px-1.5 py-0.5 text-[10px] font-bold text-white">
                      NEW
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#64748B] dark:text-slate-300">{n.message}</p>
                <p className="text-[11px] text-[#94A3B8]">
                  {n.createdAt ? n.createdAt.toDate().toLocaleString('en-IN') : 'Just now'}
                </p>
              </div>
              {!n.read && (
                <button
                  type="button"
                  onClick={() => handleMarkRead(n.notificationId)}
                  className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                >
                  Mark as Read
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 7. Support & Helpdesk Module (Module 15)
// ============================================================================
export function PartnerSupportView({
  userId,
  partnerProfile,
  tickets,
  onReload,
}: {
  userId: string;
  partnerProfile: PartnerProfileDoc | null;
  tickets: PartnerSupportTicketDoc[];
  onReload: () => Promise<void>;
}) {
  const [category, setCategory] = useState<PartnerTicketCategory>('RC Service Issue');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [uploadPct, setUploadPct] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function handleRaiseTicket(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (subject.trim().length < 3 || description.trim().length < 10) {
      setError('Please enter a subject (min 3 chars) and detailed description (min 10 chars).');
      return;
    }
    setSubmitting(true);
    try {
      let screenshotUrl = '';
      let screenshotName = '';
      if (file) {
        const up = await uploadPartnerDocumentToServer(file, 'support_screenshot', setUploadPct);
        screenshotUrl = up.docUrl;
        screenshotName = up.fileName;
      }
      await createPartnerSupportTicket({
        userId,
        partnerId: partnerProfile?.partnerId || '',
        partnerName: partnerProfile?.fullName || 'Partner',
        category,
        subject,
        description,
        screenshotUrl,
        screenshotName,
      });
      setSubject('');
      setDescription('');
      setFile(null);
      setUploadPct(0);
      setSuccess('Support ticket raised! Our Admin team will respond shortly.');
      await onReload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create ticket.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSendReply(ticket: PartnerSupportTicketDoc) {
    const text = (replyDrafts[ticket.ticketId] || '').trim();
    if (!text) return;
    setError('');
    try {
      await replyToPartnerTicket({
        ticket,
        senderRole: 'partner',
        senderName: partnerProfile?.fullName || 'Partner',
        message: text,
        actorUid: userId,
      });
      setReplyDrafts((prev) => ({ ...prev, [ticket.ticketId]: '' }));
      await onReload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send reply.');
    }
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleRaiseTicket}
        className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
      >
        <h2 className="text-lg font-extrabold text-[#142B4A] dark:text-white flex items-center gap-2">
          <Headphones className="h-5 w-5 text-[#2563EB]" />
          Raise Partner Support Ticket
        </h2>

        {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
        {success && <p className="text-xs font-semibold text-emerald-700">{success}</p>}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">
              Issue Category
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as PartnerTicketCategory)}
              className="mt-1 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            >
              {TICKET_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">
              Subject
            </label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Brief summary of the issue"
              className="mt-1 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">
              Description
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Include Order ID, Vehicle/DL reference, or payment UTR if applicable..."
              className="mt-1 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#172033] dark:text-slate-200">
              <Upload className="h-3.5 w-3.5 text-[#2563EB]" />
              Attach Screenshot / PDF (Optional, max 5 MB)
            </label>
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.pdf"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="mt-1 block w-full text-xs text-[#64748B]"
            />
            {uploadPct > 0 && submitting && (
              <p className="mt-1 text-[11px] text-[#2563EB] tabular-nums">Uploading: {uploadPct}%</p>
            )}
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center gap-2 rounded-lg bg-[#142B4A] dark:bg-[#2563EB] px-5 py-2.5 text-xs font-bold text-white cursor-pointer"
        >
          {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          Submit Support Ticket
        </button>
      </form>

      {/* Ticket List & Threads */}
      <div className="space-y-4">
        {tickets.length === 0 ? (
          <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-[#64748B]">
            No support tickets raised yet.
          </div>
        ) : (
          tickets.map((t) => (
            <div
              key={t.ticketId}
              className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-xs font-bold text-[#2563EB]">{t.ticketId}</span>
                  <span className="mx-2 text-xs text-[#94A3B8]">•</span>
                  <span className="text-xs font-semibold text-[#64748B]">{t.category}</span>
                  <h4 className="mt-0.5 text-sm font-bold text-[#142B4A] dark:text-white">{t.subject}</h4>
                </div>
                <span className="rounded-md border border-[#E2E8F0] dark:border-slate-700 px-2.5 py-1 text-[11px] font-bold uppercase">
                  {t.status.replace('_', ' ')}
                </span>
              </div>
              <p className="text-xs text-[#64748B] dark:text-slate-300">{t.description}</p>
              {t.screenshotUrl && (
                <AuthorizedDocCard
                  label="Ticket Attachment"
                  docUrl={t.screenshotUrl}
                  fileName={t.screenshotName}
                />
              )}

              {/* Replies Thread */}
              {t.replies.length > 0 && (
                <div className="space-y-2 border-t border-[#E2E8F0] dark:border-slate-800 pt-3">
                  {t.replies.map((r, idx) => (
                    <div
                      key={idx}
                      className={`rounded-lg p-3 text-xs ${
                        r.senderRole === 'admin'
                          ? 'bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50'
                          : 'bg-[#F8FAFC] dark:bg-slate-800/50 border border-[#E2E8F0] dark:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-bold">
                        <span className={r.senderRole === 'admin' ? 'text-[#2563EB]' : 'text-[#142B4A] dark:text-white'}>
                          {r.senderRole === 'admin' ? 'VahanJankari Support (Admin)' : r.senderName}
                        </span>
                        <span className="text-[#94A3B8]">
                          {new Date(r.createdAtIso).toLocaleString('en-IN')}
                        </span>
                      </div>
                      <p className="mt-1 text-[#172033] dark:text-slate-200">{r.message}</p>
                    </div>
                  ))}
                </div>
              )}

              {t.status !== 'closed' && (
                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={replyDrafts[t.ticketId] || ''}
                    onChange={(e) =>
                      setReplyDrafts((prev) => ({ ...prev, [t.ticketId]: e.target.value }))
                    }
                    placeholder="Write a follow-up reply..."
                    className="flex-1 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleSendReply(t)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#142B4A] dark:bg-[#2563EB] px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Reply
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

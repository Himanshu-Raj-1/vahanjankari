import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  FileEdit,
  Loader2,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import {
  listMyPartnerPayments,
  submitPartnerCorrections,
  submitPartnerRegistrationPayment,
  type PartnerApplicationStatus,
  type PartnerBusinessType,
  type PartnerPaymentDoc,
  type PartnerProofType,
} from '../lib/partnerFirestoreService';
import {
  buildFirestoreRefFromCashfree,
  markCashfreeFirestoreSynced,
  uploadPartnerDocumentToServer,
  type CashfreeOrderDto,
  type CashfreeTransactionDto,
} from '../lib/apiClient';
import { AuthorizedDocCard } from '../components/AuthorizedDocViewer';
import { CashfreeCheckoutCard } from '../components/CashfreeCheckoutCard';

const STATUS_META: Record<
  PartnerApplicationStatus,
  { label: string; tone: string; desc: string }
> = {
  payment_pending: {
    label: 'Payment Pending',
    tone: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300',
    desc: 'Your application details are saved. Complete your one-time partner registration fee to submit for Admin review.',
  },
  payment_failed: {
    label: 'Payment Failed',
    tone: 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300',
    desc: 'Your previous payment could not be verified. Retry payment below without re-entering your application.',
  },
  pending_admin_review: {
    label: 'Pending Admin Review',
    tone: 'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-300',
    desc: 'Your registration fee and documents have been received and are queued for Admin verification.',
  },
  under_review: {
    label: 'Under Review',
    tone: 'border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-900/50 dark:bg-indigo-950/30 dark:text-indigo-300',
    desc: 'Our verification team is currently reviewing your dealership details and uploaded proofs.',
  },
  correction_required: {
    label: 'Correction Required',
    tone: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200',
    desc: 'Admin requested updates on specific fields or documents. Submit corrections below at ₹0 extra charge.',
  },
  approved: {
    label: 'Approved',
    tone: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300',
    desc: 'Your VahanJankari Partner account is approved and active for lifetime use.',
  },
  rejected: {
    label: 'Rejected',
    tone: 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300',
    desc: 'Your application was not approved. Review the rejection reason and refund status below.',
  },
};

export function PartnerStatusPage() {
  const navigate = useNavigate();
  const {
    user,
    authReady,
    partnerApplication,
    partnerProfile,
    partnerLoading,
    isApprovedPartner,
    portalSettings,
    refreshPartnerState,
  } = usePortal();

  const [payments, setPayments] = useState<PartnerPaymentDoc[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const sawUnapprovedStateRef = useRef(false);

  // Instant real-time unlock: if partner was waiting on /partner/status after paying ₹255
  // and Admin clicks Approve, immediately redirect to /partner/dashboard.
  useEffect(() => {
    if (!authReady || partnerLoading) return;
    if (!isApprovedPartner) {
      sawUnapprovedStateRef.current = true;
      return;
    }
    if (sawUnapprovedStateRef.current && isApprovedPartner) {
      navigate('/partner/dashboard', { replace: true });
    }
  }, [authReady, partnerLoading, isApprovedPartner, navigate]);

  // Retry Payment state
  const [busyAction, setBusyAction] = useState(false);

  // Correction Form state
  const [editFullName, setEditFullName] = useState('');
  const [editMobile, setEditMobile] = useState('');
  const [editWhatsapp, setEditWhatsapp] = useState('');
  const [editShopName, setEditShopName] = useState('');
  const [editBusinessType, setEditBusinessType] = useState<PartnerBusinessType>('Used Car Dealer');
  const [editAddress, setEditAddress] = useState('');
  const [editArea, setEditArea] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editState, setEditState] = useState('');
  const [editPinCode, setEditPinCode] = useState('');
  const [editProofType, setEditProofType] = useState<PartnerProofType>('Shop / Trade Licence');
  const [newShopPhoto, setNewShopPhoto] = useState<File | null>(null);
  const [newProofFile, setNewProofFile] = useState<File | null>(null);
  const [uploadPct, setUploadPct] = useState(0);

  useEffect(() => {
    if (user?.uid && user.emailVerified) {
      void listMyPartnerPayments(user.uid)
        .then(setPayments)
        .catch(() => setPayments([]));
    }
  }, [user, partnerApplication?.latestPaymentId]);

  useEffect(() => {
    if (!partnerApplication) return;
    setEditFullName(partnerApplication.fullName);
    setEditMobile(partnerApplication.mobile);
    setEditWhatsapp(partnerApplication.whatsapp);
    setEditShopName(partnerApplication.shopName);
    setEditBusinessType(partnerApplication.businessType);
    setEditAddress(partnerApplication.businessAddress);
    setEditArea(partnerApplication.areaLocality);
    setEditCity(partnerApplication.city);
    setEditState(partnerApplication.state);
    setEditPinCode(partnerApplication.pinCode);
    setEditProofType(partnerApplication.businessProofType);
  }, [partnerApplication]);

  async function handleRefresh() {
    setRefreshing(true);
    setError('');
    try {
      await refreshPartnerState();
      if (user?.uid) {
        setPayments(await listMyPartnerPayments(user.uid));
      }
    } finally {
      setRefreshing(false);
    }
  }

  async function handleCashfreeRetryVerified(
    cfOrder: CashfreeOrderDto,
    cfTx: CashfreeTransactionDto | null,
  ) {
    if (!partnerApplication || !user) return;
    setError('');
    setSuccessMsg('');
    setBusyAction(true);
    try {
      const refCode = buildFirestoreRefFromCashfree(cfOrder, cfTx);
      const paidAmount = cfOrder.expectedAmount || (portalSettings.partnerRegistrationFee ?? 255);
      const res = await submitPartnerRegistrationPayment({
        userId: user.uid,
        application: partnerApplication,
        utr: refCode,
        upiIdUsed: `cashfree-${cfOrder.environment.toLowerCase()}`,
        screenshotUrl: '',
        paymentMethod: cfOrder.environment === 'SANDBOX' ? 'Cashfree PG (Sandbox)' : 'Cashfree PG',
        amountOverride: paidAmount,
      });
      await markCashfreeFirestoreSynced(partnerApplication.applicationRef, {
        cashfreeOrderId: cfOrder.cashfreeOrderId,
        firestorePaymentId: res.payment.paymentId,
      }).catch(() => undefined);
      setSuccessMsg(
        `₹${paidAmount} Cashfree payment received! Your application is now Pending Manual Admin Approval.`,
      );
      await handleRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record Cashfree payment.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleSubmitCorrections(e: React.FormEvent) {
    e.preventDefault();
    if (!partnerApplication || !user) return;
    setError('');
    setSuccessMsg('');
    if (!/^\d{6}$/.test(editPinCode.trim())) {
      setError('PIN Code must be exactly 6 digits.');
      return;
    }
    setBusyAction(true);
    try {
      let shopPhotoUrl = partnerApplication.shopPhotoUrl;
      let shopPhotoName = partnerApplication.shopPhotoName;
      let businessProofUrl = partnerApplication.businessProofUrl;
      let businessProofName = partnerApplication.businessProofName;

      if (newShopPhoto) {
        const up = await uploadPartnerDocumentToServer(newShopPhoto, 'shop_photo', setUploadPct);
        shopPhotoUrl = up.docUrl;
        shopPhotoName = up.fileName;
      }
      if (newProofFile) {
        const up = await uploadPartnerDocumentToServer(newProofFile, 'business_proof', setUploadPct);
        businessProofUrl = up.docUrl;
        businessProofName = up.fileName;
      }

      await submitPartnerCorrections({
        userId: user.uid,
        existing: partnerApplication,
        updates: {
          fullName: editFullName,
          mobile: editMobile,
          whatsapp: editWhatsapp,
          shopName: editShopName,
          businessType: editBusinessType,
          businessAddress: editAddress,
          areaLocality: editArea,
          city: editCity,
          state: editState,
          pinCode: editPinCode,
          shopPhotoUrl,
          shopPhotoName,
          businessProofType: editProofType,
          businessProofUrl,
          businessProofName,
        },
      });
      setNewShopPhoto(null);
      setNewProofFile(null);
      setUploadPct(0);
      setSuccessMsg('Corrections resubmitted successfully! Your application is now Under Review (₹0 extra fee).');
      await handleRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resubmit corrections.');
    } finally {
      setBusyAction(false);
    }
  }

  if (!authReady || partnerLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center bg-[#F8FAFC] dark:bg-slate-950">
        <Loader2 className="h-7 w-7 animate-spin text-[#2563EB]" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 py-14 px-4">
        <div className="mx-auto max-w-md rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
          <Building2 className="mx-auto h-11 w-11 text-[#142B4A] dark:text-[#2563EB]" />
          <h1 className="mt-4 text-xl font-bold text-[#142B4A] dark:text-white">
            Track Your Partner Application
          </h1>
          <p className="mt-2 text-sm text-[#64748B] dark:text-slate-400">
            Sign in with your Partner email or registered mobile number to check your verification status, retry payment, or submit requested corrections.
          </p>
          <div className="mt-6 flex flex-col gap-2.5">
            <Link
              to="/partner/login"
              className="rounded-lg bg-[#142B4A] dark:bg-[#2563EB] px-5 py-2.5 text-sm font-bold text-white"
            >
              Sign In to Track Status
            </Link>
            <Link
              to="/partner/register"
              className="rounded-lg border border-[#E2E8F0] dark:border-slate-700 px-5 py-2.5 text-sm font-semibold text-[#172033] dark:text-slate-200"
            >
              New Dealer? Register Now
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!partnerApplication) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 py-14 px-4">
        <div className="mx-auto max-w-md rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
          <Clock className="mx-auto h-11 w-11 text-[#64748B]" />
          <h1 className="mt-4 text-xl font-bold text-[#142B4A] dark:text-white">
            No Partner Application Found
          </h1>
          <p className="mt-2 text-sm text-[#64748B] dark:text-slate-400">
            This account ({user.email}) has not applied for the VahanJankari Used Car Dealer Partner Program yet.
          </p>
          <Link
            to="/partner/register"
            className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[#F59E0B] px-5 py-2.5 text-sm font-bold text-[#142B4A]"
          >
            Start Partner Registration (₹{portalSettings.partnerRegistrationFee ?? 255})
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    );
  }

  const meta = STATUS_META[partnerApplication.applicationStatus];
  const createdStr = partnerApplication.createdAt
    ? partnerApplication.createdAt.toDate().toLocaleString('en-IN')
    : 'Just now';
  const updatedStr = partnerApplication.updatedAt
    ? partnerApplication.updatedAt.toDate().toLocaleString('en-IN')
    : 'Just now';

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 py-10 px-4 sm:px-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-[#142B4A] dark:text-white">
              Partner Application Status
            </h1>
            <p className="text-xs text-[#64748B] dark:text-slate-400">
              Application Reference: <strong className="font-mono text-[#172033] dark:text-white">{partnerApplication.applicationRef}</strong>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-[#172033] dark:text-slate-200 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh Status
            </button>
            {partnerProfile?.accountStatus === 'active' && (
              <Link
                to="/partner/dashboard"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#142B4A] dark:bg-[#2563EB] px-4 py-2 text-xs font-bold text-white"
              >
                Open Partner Panel
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 dark:border-red-900/50 dark:bg-red-950/30 p-3.5 text-sm text-red-700 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {successMsg && (
          <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/30 p-3.5 text-sm text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Suspended Alert if applicable */}
        {partnerProfile?.accountStatus === 'suspended' && (
          <div className="rounded-xl border border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/40 p-5">
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
              <div>
                <h2 className="text-sm font-bold text-red-800 dark:text-red-300">
                  Partner Account Suspended ({partnerProfile.partnerId})
                </h2>
                <p className="mt-1 text-xs text-red-700 dark:text-red-200">
                  Reason: {partnerProfile.suspensionReason || 'Account suspended by administrator.'}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Status Hero Card */}
        <div className={`rounded-xl border p-5 ${meta.tone}`}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider opacity-80">
                Current Application Status
              </p>
              <h2 className="mt-0.5 text-xl font-extrabold">{meta.label}</h2>
              <p className="mt-1 text-xs opacity-90">{meta.desc}</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {partnerApplication.partnerId && (
                <div className="rounded-lg bg-white/80 dark:bg-slate-900/80 px-4 py-2 text-right">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                    Assigned Partner ID
                  </p>
                  <p className="font-mono text-base font-extrabold text-[#142B4A] dark:text-white">
                    {partnerApplication.partnerId}
                  </p>
                </div>
              )}
              {isApprovedPartner && (
                <Link
                  to="/partner/dashboard"
                  className="inline-flex items-center gap-2 rounded-lg bg-[#142B4A] dark:bg-[#2563EB] px-4 py-2.5 text-xs font-extrabold text-white shadow-sm hover:opacity-95"
                >
                  Open Partner Dashboard
                  <ArrowRight className="h-4 w-4" />
                </Link>
              )}
            </div>
          </div>
        </div>

        {/* Summary Metrics Grid */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-[11px] font-semibold uppercase text-[#64748B]">Registration Date</p>
            <p className="mt-1 text-sm font-bold text-[#172033] dark:text-white">{createdStr}</p>
          </div>
          <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-[11px] font-semibold uppercase text-[#64748B]">One-Time Fee Status</p>
            <p className="mt-1 text-sm font-bold text-[#172033] dark:text-white capitalize">
              ₹{partnerApplication.registrationFee} — {partnerApplication.paymentStatus.replace(/_/g, ' ')}
            </p>
          </div>
          <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-[11px] font-semibold uppercase text-[#64748B]">Dealership</p>
            <p className="mt-1 truncate text-sm font-bold text-[#172033] dark:text-white">
              {partnerApplication.shopName}
            </p>
          </div>
          <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-[11px] font-semibold uppercase text-[#64748B]">Last Updated</p>
            <p className="mt-1 text-sm font-bold text-[#172033] dark:text-white">{updatedStr}</p>
          </div>
        </div>

        {/* Admin Remarks / Rejection Details */}
        {(partnerApplication.adminRemarks || partnerApplication.rejectionReason) && (
          <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2">
            <h3 className="text-sm font-bold text-[#142B4A] dark:text-white flex items-center gap-2">
              {partnerApplication.applicationStatus === 'rejected' ? (
                <XCircle className="h-4 w-4 text-red-600" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-amber-600" />
              )}
              Latest Admin Remarks
            </h3>
            <p className="text-sm text-[#172033] dark:text-slate-200">
              {partnerApplication.rejectionReason || partnerApplication.adminRemarks}
            </p>
            {partnerApplication.applicationStatus === 'rejected' && (
              <div className="mt-2 rounded-lg bg-[#F8FAFC] dark:bg-slate-800/60 p-3 text-xs text-[#64748B] dark:text-slate-300">
                <strong>Refund Policy Status:</strong>{' '}
                <span className="uppercase font-bold text-[#142B4A] dark:text-white">
                  {partnerApplication.refundStatus.replace(/_/g, ' ')}
                </span>
                {partnerApplication.refundReference && (
                  <span> • Refund Ref: {partnerApplication.refundReference}</span>
                )}
              </div>
            )}
          </div>
        )}

        {/* RETRY PAYMENT PANEL (when payment_pending or payment_failed — Cashfree ONLY) */}
        {(partnerApplication.applicationStatus === 'payment_pending' ||
          partnerApplication.applicationStatus === 'payment_failed') && (
          <div className="rounded-xl border border-[#2563EB]/30 bg-white dark:bg-slate-900 p-6 space-y-5">
            <div>
              <h3 className="text-base font-bold text-[#142B4A] dark:text-white flex items-center gap-2">
                <CreditCard className="h-5 w-5 text-[#2563EB]" />
                Complete / Retry ₹{portalSettings.partnerRegistrationFee ?? 255} One-Time Registration Payment
              </h3>
              <p className="mt-1 text-xs text-[#64748B] dark:text-slate-400">
                Your application ({partnerApplication.applicationRef}) is preserved. Pay ₹{portalSettings.partnerRegistrationFee ?? 255} securely via Cashfree — your Partner Dashboard stays locked until manual Admin approval.
              </p>
            </div>

            <CashfreeCheckoutCard
              vahanOrderId={partnerApplication.applicationRef}
              purpose="partner_registration"
              expectedAmountHint={portalSettings.partnerRegistrationFee ?? 255}
              customerName={partnerApplication.fullName}
              customerPhone={partnerApplication.mobile}
              description={`Partner Registration ${partnerApplication.applicationRef}`}
              compact
              autoLaunch
              firestoreSyncing={busyAction}
              onServerVerified={handleCashfreeRetryVerified}
            />
          </div>
        )}

        {/* CORRECTION WORKFLOW FORM (when correction_required — ₹0 extra charge) */}
        {partnerApplication.applicationStatus === 'correction_required' && (
          <form
            onSubmit={handleSubmitCorrections}
            className="rounded-xl border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 p-6 space-y-5"
          >
            <div>
              <h3 className="text-base font-bold text-[#142B4A] dark:text-white flex items-center gap-2">
                <FileEdit className="h-5 w-5 text-amber-600" />
                Update Flagged Details &amp; Resubmit (No Additional Fee)
              </h3>
              {partnerApplication.correctionFields.length > 0 && (
                <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">
                  Flagged fields: <strong>{partnerApplication.correctionFields.join(', ')}</strong>
                </p>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">Full Name</label>
                <input
                  type="text"
                  value={editFullName}
                  onChange={(e) => setEditFullName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">Mobile</label>
                <input
                  type="tel"
                  value={editMobile}
                  onChange={(e) => setEditMobile(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">WhatsApp</label>
                <input
                  type="tel"
                  value={editWhatsapp}
                  onChange={(e) => setEditWhatsapp(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">Shop / Showroom Name</label>
                <input
                  type="text"
                  value={editShopName}
                  onChange={(e) => setEditShopName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">Business Address</label>
                <input
                  type="text"
                  value={editAddress}
                  onChange={(e) => setEditAddress(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">Area / Locality</label>
                <input
                  type="text"
                  value={editArea}
                  onChange={(e) => setEditArea(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">City</label>
                <input
                  type="text"
                  value={editCity}
                  onChange={(e) => setEditCity(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">State</label>
                <input
                  type="text"
                  value={editState}
                  onChange={(e) => setEditState(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">PIN Code</label>
                <input
                  type="text"
                  maxLength={6}
                  value={editPinCode}
                  onChange={(e) => setEditPinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="mt-1 w-full rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">
                  Replace Shop Front Photo (Optional)
                </label>
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.pdf"
                  onChange={(e) => setNewShopPhoto(e.target.files?.[0] || null)}
                  className="mt-1 block w-full text-xs text-[#64748B]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#172033] dark:text-slate-200">
                  Replace Business Proof Document (Optional)
                </label>
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.pdf"
                  onChange={(e) => setNewProofFile(e.target.files?.[0] || null)}
                  className="mt-1 block w-full text-xs text-[#64748B]"
                />
              </div>
            </div>

            {uploadPct > 0 && busyAction && (
              <p className="text-xs font-semibold text-[#2563EB] tabular-nums">
                Uploading updated document: {uploadPct}%
              </p>
            )}

            <button
              type="submit"
              disabled={busyAction}
              className="inline-flex items-center gap-2 rounded-lg bg-[#142B4A] dark:bg-[#2563EB] px-5 py-2.5 text-sm font-bold text-white cursor-pointer"
            >
              {busyAction ? <Loader2 className="h-4 w-4 animate-spin" /> : <BadgeCheck className="h-4 w-4" />}
              Submit Corrections for Review (₹0 Fee)
            </button>
          </form>
        )}

        {/* Uploaded Verification Documents & History */}
        <div className="grid gap-6 md:grid-cols-2">
          <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#142B4A] dark:text-white">
              Uploaded Verification Documents
            </h3>
            <AuthorizedDocCard
              label="Shop Front Photo"
              docUrl={partnerApplication.shopPhotoUrl}
              fileName={partnerApplication.shopPhotoName}
            />
            <AuthorizedDocCard
              label={`Business Proof (${partnerApplication.businessProofType})`}
              docUrl={partnerApplication.businessProofUrl}
              fileName={partnerApplication.businessProofName}
            />
          </div>

          <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h3 className="text-sm font-bold text-[#142B4A] dark:text-white">
              Application Timeline
            </h3>
            <ul className="mt-3 space-y-2.5 text-xs text-[#64748B] dark:text-slate-300">
              {(partnerApplication.history || []).slice().reverse().map((item, idx) => (
                <li
                  key={idx}
                  className="rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-800/40 px-3 py-2"
                >
                  {item}
                </li>
              ))}
            </ul>
            {payments.length > 0 && (
              <div className="mt-4 border-t border-[#E2E8F0] dark:border-slate-800 pt-3">
                <p className="text-[11px] font-bold uppercase text-[#64748B]">Registration Payment Attempts</p>
                <div className="mt-2 space-y-1.5">
                  {payments.map((p) => (
                    <div
                      key={p.paymentId}
                      className="flex items-center justify-between text-xs text-[#172033] dark:text-slate-200"
                    >
                      <span className="font-mono">{p.transactionId}</span>
                      <span className="font-semibold capitalize">
                        ₹{p.amount} • {p.verificationStatus.replace(/_/g, ' ')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

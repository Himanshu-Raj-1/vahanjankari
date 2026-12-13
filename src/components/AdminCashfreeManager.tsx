import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  CreditCard,
  Database,
  Download,
  Eye,
  Filter,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  adminGetCashfreeOrderDetails,
  adminListCashfreeTransactions,
  adminReconcileCashfreeOrder,
  adminReverifyCashfreeOrder,
  adminRunCashfreeAuthProbe,
  adminRunCashfreeProductionDiagnostic,
  downloadAdminCashfreeCsv,
  fetchCashfreeConfig,
  type AdminCashfreeTransactionsResponse,
  type CashfreeOrderDetailsDto,
  type CashfreePaymentStatusDto,
  type CashfreeProductionDiagnosticDto,
  type CashfreePublicConfigDto,
  type CashfreeReadOnlyAuthDiagnosticDto,
  type CashfreeReconciliationStatusDto,
} from '../lib/apiClient';

function formatIso(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function purposeLabel(purpose: string): string {
  const map: Record<string, string> = {
    rc_report: 'RC Report',
    dl_report: 'DL Report',
    partner_registration: 'Partner ₹255 Setup',
  };
  return map[purpose] || purpose;
}

function paymentStatusBadge(status: CashfreePaymentStatusDto): { label: string; cls: string } {
  switch (status) {
    case 'PAID':
      return {
        label: 'Cashfree Verified Paid',
        cls: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
      };
    case 'PAYMENT_RECEIVED':
      return {
        label: 'Payment Received (Partner ₹255)',
        cls: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
      };
    case 'PENDING':
    case 'CREATED':
      return {
        label: status === 'CREATED' ? 'Session Created' : 'Payment Pending',
        cls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
      };
    case 'EXPIRED':
      return {
        label: 'Payment Expired',
        cls: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
      };
    case 'USER_DROPPED':
      return {
        label: 'Checkout Dropped',
        cls: 'bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800',
      };
    case 'MISMATCH_BLOCKED':
      return {
        label: 'Mismatch Blocked',
        cls: 'bg-red-50 text-red-800 border-red-300 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
      };
    case 'FAILED':
    default:
      return {
        label: 'Payment Failed',
        cls: 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800',
      };
  }
}

function reconciliationBadge(status: CashfreeReconciliationStatusDto): { label: string; cls: string } {
  switch (status) {
    case 'SERVICE_FULFILLED':
      return {
        label: 'Service Fulfilled',
        cls: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
      };
    case 'ADMIN_APPROVED':
      return {
        label: 'Admin Approved',
        cls: 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800',
      };
    case 'PENDING_ADMIN_APPROVAL':
      return {
        label: 'Pending Admin Reconciliation',
        cls: 'bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
      };
    case 'ADMIN_REJECTED':
      return {
        label: 'Admin Rejected',
        cls: 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800',
      };
    case 'MISMATCH_REVIEW':
      return {
        label: 'Mismatch Review Required',
        cls: 'bg-red-50 text-red-900 border-red-300 dark:bg-red-950/60 dark:text-red-200 dark:border-red-800',
      };
    case 'PENDING_PAYMENT':
    default:
      return {
        label: 'Awaiting Gateway Payment',
        cls: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
      };
  }
}

function firestoreSyncLabel(status: string): string {
  switch (status) {
    case 'SUBMITTED_PENDING_ADMIN':
      return 'Ledger Synced';
    case 'ADMIN_APPROVED':
      return 'Admin Approved';
    case 'ADMIN_REJECTED':
      return 'Admin Rejected';
    default:
      return 'Pending Sync';
  }
}

export function AdminCashfreeManager() {
  const [config, setConfig] = useState<CashfreePublicConfigDto | null>(null);
  const [data, setData] = useState<AdminCashfreeTransactionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Filters
  const [search, setSearch] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [reconciliationStatus, setReconciliationStatus] = useState('');
  const [purpose, setPurpose] = useState('');
  const [environment, setEnvironment] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Detail modal & action states
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [details, setDetails] = useState<CashfreeOrderDetailsDto | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [busyActionId, setBusyActionId] = useState('');
  const [reconcileNote, setReconcileNote] = useState('');
  const [exportingCsv, setExportingCsv] = useState(false);
  const [runningAuthProbe, setRunningAuthProbe] = useState(false);
  const [authProbeResult, setAuthProbeResult] = useState<CashfreeReadOnlyAuthDiagnosticDto | null>(null);
  const [runningProdDiag, setRunningProdDiag] = useState(false);
  const [prodDiagResult, setProdDiagResult] = useState<CashfreeProductionDiagnosticDto | null>(null);

  const loadTransactions = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const cfg = await fetchCashfreeConfig();
      setConfig(cfg);
      if (!cfg.databaseConfigured) {
        setData(null);
        return;
      }
      const res = await adminListCashfreeTransactions({
        search: search.trim() || undefined,
        paymentStatus: paymentStatus || undefined,
        reconciliationStatus: reconciliationStatus || undefined,
        purpose: purpose || undefined,
        environment: environment || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        limit: 100,
        offset: 0,
      });
      setData(res);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load Cashfree transaction records from PostgreSQL.',
      );
    } finally {
      setLoading(false);
    }
  }, [search, paymentStatus, reconciliationStatus, purpose, environment, dateFrom, dateTo]);

  useEffect(() => {
    void loadTransactions();
  }, [loadTransactions]);

  const openDetails = async (cashfreeOrderId: string) => {
    setSelectedOrderId(cashfreeOrderId);
    setDetails(null);
    setReconcileNote('');
    setLoadingDetails(true);
    setError('');
    try {
      const res = await adminGetCashfreeOrderDetails(cashfreeOrderId);
      setDetails(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load order details.');
    } finally {
      setLoadingDetails(false);
    }
  };

  const handleReverify = async (cashfreeOrderId: string) => {
    setBusyActionId(cashfreeOrderId);
    setError('');
    setNotice('');
    try {
      const res = await adminReverifyCashfreeOrder(cashfreeOrderId);
      setNotice(`Cashfree API Re-verification (${cashfreeOrderId}): ${res.message}`);
      await loadTransactions();
      if (selectedOrderId === cashfreeOrderId) {
        const refreshed = await adminGetCashfreeOrderDetails(cashfreeOrderId);
        setDetails(refreshed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Server re-verification failed.');
    } finally {
      setBusyActionId('');
    }
  };

  const handleReconcile = async (
    cashfreeOrderId: string,
    action: 'ADMIN_APPROVED' | 'SERVICE_FULFILLED' | 'ADMIN_REJECTED',
  ) => {
    setBusyActionId(cashfreeOrderId);
    setError('');
    setNotice('');
    try {
      await adminReconcileCashfreeOrder({
        cashfreeOrderId,
        action,
        note: reconcileNote.trim() || undefined,
      });
      setNotice(`Order ${cashfreeOrderId} updated to ${action.replace(/_/g, ' ')}.`);
      setReconcileNote('');
      await loadTransactions();
      if (selectedOrderId === cashfreeOrderId) {
        const refreshed = await adminGetCashfreeOrderDetails(cashfreeOrderId);
        setDetails(refreshed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update reconciliation status.');
    } finally {
      setBusyActionId('');
    }
  };

  const handleExportCsv = async () => {
    setExportingCsv(true);
    setError('');
    try {
      await downloadAdminCashfreeCsv({
        search: search.trim() || undefined,
        paymentStatus: paymentStatus || undefined,
        reconciliationStatus: reconciliationStatus || undefined,
        purpose: purpose || undefined,
        environment: environment || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export CSV.');
    } finally {
      setExportingCsv(false);
    }
  };

  const handleRunReadOnlyAuthProbe = async () => {
    if (runningAuthProbe || runningProdDiag) return;
    setRunningAuthProbe(true);
    setError('');
    setNotice('');
    try {
      const res = await adminRunCashfreeAuthProbe();
      setAuthProbeResult(res);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to run read-only Cashfree auth probe.',
      );
    } finally {
      setRunningAuthProbe(false);
    }
  };

  const handleRunProductionDiagnostic = async () => {
    if (runningProdDiag || runningAuthProbe) return;
    setRunningProdDiag(true);
    setError('');
    setNotice('');
    try {
      const res = await adminRunCashfreeProductionDiagnostic();
      setProdDiagResult(res);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to run ₹1 Cashfree Production Create Order diagnostic.',
      );
    } finally {
      setRunningProdDiag(false);
    }
  };

  const summary = data?.summary;

  return (
    <div className="space-y-6">
      {/* Gateway & PostgreSQL Readiness Banner */}
      {config && (
        <div
          className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs ${
            config.ready
              ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-950 dark:text-emerald-200'
              : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900 text-amber-950 dark:text-amber-200'
          }`}
        >
          <div className="flex items-start gap-3">
            {config.ready ? (
              <ShieldCheck className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            )}
            <div className="space-y-1">
              <div className="font-bold text-sm">
                Cashfree Gateway ({config.environment}) · API {config.apiVersion} · PostgreSQL Ledger
              </div>
              {config.ready ? (
                <p>
                  Active Cashfree-only payment gateway with persistent PostgreSQL storage and signed
                  webhook endpoint <span className="font-mono">{config.webhookPath}</span>.
                </p>
              ) : (
                <p>
                  Configure missing backend environment variables:{' '}
                  <span className="font-mono font-bold">
                    {config.missingVariables.join(', ')}
                  </span>
                  . Admin approvals require server-side Cashfree verification in Supabase PostgreSQL.
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadTransactions()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-white dark:bg-slate-900 border border-hairline dark:border-slate-700 text-ink dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => void handleExportCsv()}
              disabled={exportingCsv || !config.databaseConfigured}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-navy-900 dark:bg-royal-600 hover:bg-royal-700 disabled:opacity-50 rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {exportingCsv ? 'Exporting...' : 'Export CSV'}
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-start gap-2.5 text-xs text-red-800 dark:text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 flex items-start gap-2.5 text-xs text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* Admin-Only Production Authentication & Order Session Diagnostic */}
      {config && config.environment === 'PRODUCTION' && (
        <div className="surface-card p-4 space-y-3 border border-slate-200 dark:border-slate-700">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-xs font-bold text-ink dark:text-white">
                Cashfree Production Live Authentication &amp; Order Diagnostic
              </div>
              <p className="text-[11px] text-muted dark:text-slate-400">
                Inspects live server-side Production credential format (zero secrets exposed), tests{' '}
                <span className="font-mono">GET /pg/orders</span> auth directly, and optionally verifies{' '}
                <span className="font-mono">POST /pg/orders</span> session creation without initiating checkout or writing to customer tables.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={runningAuthProbe || runningProdDiag || !config.configured}
                onClick={() => void handleRunReadOnlyAuthProbe()}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-ink dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 rounded-lg whitespace-nowrap cursor-pointer"
              >
                {runningAuthProbe ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Checking Auth...
                  </>
                ) : (
                  'Check Auth Only (GET)'
                )}
              </button>
              <button
                type="button"
                disabled={runningProdDiag || runningAuthProbe || !config.configured}
                onClick={() => void handleRunProductionDiagnostic()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-50 rounded-lg whitespace-nowrap cursor-pointer"
              >
                {runningProdDiag ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Running Test...
                  </>
                ) : (
                  'Test Auth + ₹1 Session (POST)'
                )}
              </button>
            </div>
          </div>

          {authProbeResult && (
            <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-hairline dark:border-slate-700 p-3.5 text-xs space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`font-mono font-bold ${
                    authProbeResult.authProbe.authenticated
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-red-700 dark:text-red-300'
                  }`}
                >
                  Auth Probe: {authProbeResult.authProbe.classification}
                </span>
                <span className="font-mono text-muted dark:text-slate-300">
                  HTTP {authProbeResult.authProbe.httpStatus ?? 'NETWORK_ERROR'} · API{' '}
                  {authProbeResult.apiVersion} · {authProbeResult.environment} ·{' '}
                  {authProbeResult.apiHostname || 'api.cashfree.com'}
                </span>
              </div>
              <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300 break-all">
                Endpoint: {authProbeResult.authProbe.endpoint}
                {authProbeResult.authProbe.cashfreeRequestId
                  ? ` · Cashfree Request ID: ${authProbeResult.authProbe.cashfreeRequestId}`
                  : ''}
                {authProbeResult.authProbe.cashfreeAmzCfId
                  ? ` · CF Trace: ${authProbeResult.authProbe.cashfreeAmzCfId}`
                  : ''}
              </div>
              <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                Source: {authProbeResult.hygiene.credentialSource || 'process.env'} · ID=
                {authProbeResult.hygiene.clientIdFormat} (len{' '}
                {authProbeResult.hygiene.clientIdLength}) · Secret=
                {authProbeResult.hygiene.clientSecretFormat} (len{' '}
                {authProbeResult.hygiene.clientSecretLength}) · Issue=
                {authProbeResult.hygiene.suspectedIssue}
              </div>
              {authProbeResult.webhookVerification && (
                <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                  Webhook HMAC Cross-Check: verified={authProbeResult.webhookVerification.verifiedCount} ·
                  invalid={authProbeResult.webhookVerification.invalidSignatureCount}
                  {authProbeResult.webhookVerification.lastEventType
                    ? ` · last=${authProbeResult.webhookVerification.lastEventType}`
                    : ''}
                </div>
              )}
              <div className="font-mono text-[11px] text-slate-700 dark:text-slate-200 break-all">
                Cashfree Body: {JSON.stringify(authProbeResult.authProbe.responseBody)}
              </div>
              {authProbeResult.hygiene.notes.length > 0 && (
                <ul className="list-disc pl-4 text-[11px] text-amber-800 dark:text-amber-300 space-y-0.5">
                  {authProbeResult.hygiene.notes.map((n, idx) => (
                    <li key={idx}>{n}</li>
                  ))}
                </ul>
              )}
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                {authProbeResult.diagnosis}
              </p>
            </div>
          )}

          {prodDiagResult && (
            <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-hairline dark:border-slate-700 p-3.5 text-xs space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`font-mono font-bold ${
                    prodDiagResult.result === 'AUTHENTICATION_SUCCESS'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-red-700 dark:text-red-300'
                  }`}
                >
                  Result: {prodDiagResult.result}
                </span>
                <span className="font-mono text-muted dark:text-slate-300">
                  HTTP {prodDiagResult.httpStatus ?? 'NETWORK_ERROR'} · API{' '}
                  {prodDiagResult.apiVersion} · {prodDiagResult.environment} ·{' '}
                  {prodDiagResult.apiHostname || 'api.cashfree.com'}
                </span>
              </div>
              <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300 break-all">
                Endpoint: {prodDiagResult.endpoint}
                {prodDiagResult.cashfreeRequestId
                  ? ` · Cashfree Request ID: ${prodDiagResult.cashfreeRequestId}`
                  : prodDiagResult.correlationId
                    ? ` · Correlation ID: ${prodDiagResult.correlationId}`
                    : ''}
                {prodDiagResult.cashfreeAmzCfId
                  ? ` · CF Trace: ${prodDiagResult.cashfreeAmzCfId}`
                  : ''}
              </div>
              {prodDiagResult.hygiene && (
                <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                  Source: {prodDiagResult.hygiene.credentialSource || 'process.env'} · ID=
                  {prodDiagResult.hygiene.clientIdFormat} (len{' '}
                  {prodDiagResult.hygiene.clientIdLength}) · Secret=
                  {prodDiagResult.hygiene.clientSecretFormat} (len{' '}
                  {prodDiagResult.hygiene.clientSecretLength}) · Issue=
                  {prodDiagResult.hygiene.suspectedIssue}
                </div>
              )}
              {prodDiagResult.webhookVerification && (
                <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                  Webhook HMAC Cross-Check: verified={prodDiagResult.webhookVerification.verifiedCount} ·
                  invalid={prodDiagResult.webhookVerification.invalidSignatureCount}
                </div>
              )}
              {prodDiagResult.orderId && (
                <div className="font-mono text-emerald-700 dark:text-emerald-400">
                  order_id: {prodDiagResult.orderId}
                  {prodDiagResult.orderStatus ? ` · order_status: ${prodDiagResult.orderStatus}` : ''}
                  {` · payment_session_id: ${prodDiagResult.hasPaymentSessionId ? 'PRESENT' : 'MISSING'}`}
                </div>
              )}
              {prodDiagResult.responseBody && Object.keys(prodDiagResult.responseBody).length > 0 && (
                <div className="font-mono text-[11px] text-slate-700 dark:text-slate-200 break-all">
                  Cashfree Body: {JSON.stringify(prodDiagResult.responseBody)}
                </div>
              )}
              <p className="text-[11px] text-slate-600 dark:text-slate-300">{prodDiagResult.note}</p>
            </div>
          )}
        </div>
      )}

      {/* KPI Metrics Strip */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="surface-card p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted dark:text-slate-400">
              Total Orders
            </div>
            <div className="font-mono text-2xl font-bold text-ink dark:text-white mt-1 tabular-nums">
              {summary.totalOrders}
            </div>
          </div>
          <div className="surface-card p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
              Cashfree Verified Paid
            </div>
            <div className="font-mono text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
              {summary.verifiedPaidCount}
            </div>
            <div className="text-[11px] text-muted dark:text-slate-400 font-mono mt-0.5">
              ₹{Number(summary.verifiedVolumeInr || 0).toLocaleString('en-IN')} INR
            </div>
          </div>
          <div className="surface-card p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
              Pending Admin Reconciliation
            </div>
            <div className="font-mono text-2xl font-bold text-amber-700 dark:text-amber-400 mt-1 tabular-nums">
              {summary.pendingReconciliationCount}
            </div>
            <div className="text-[11px] text-muted dark:text-slate-400 mt-0.5">
              Admin Approved: {summary.adminApprovedCount}
            </div>
          </div>
          <div className="surface-card p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-red-700 dark:text-red-400">
              Pending / Failed / Expired
            </div>
            <div className="font-mono text-lg font-bold text-ink dark:text-white mt-1 tabular-nums">
              {summary.pendingCount} / {summary.failedCount} / {summary.expiredCount}
            </div>
          </div>
        </div>
      )}

      {/* Filters Toolbar */}
      <div className="surface-card p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold text-ink dark:text-white">
          <Filter className="w-3.5 h-3.5 text-royal-600 dark:text-blue-400" />
          Search &amp; Filter Cashfree Transactions
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="relative lg:col-span-2">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Order ID, Cashfree Order ID, Payment ID, UID, Email, Phone..."
              className="vj-input w-full pl-8 pr-3 py-2 text-xs"
            />
          </div>

          <select
            value={paymentStatus}
            onChange={(e) => setPaymentStatus(e.target.value)}
            className="vj-input px-3 py-2 text-xs"
          >
            <option value="">All Gateway Statuses</option>
            <option value="PAID">PAID (Verified)</option>
            <option value="PAYMENT_RECEIVED">PAYMENT_RECEIVED (Partner ₹255)</option>
            <option value="PENDING">PENDING</option>
            <option value="CREATED">CREATED</option>
            <option value="FAILED">FAILED</option>
            <option value="USER_DROPPED">USER_DROPPED</option>
            <option value="EXPIRED">EXPIRED</option>
            <option value="MISMATCH_BLOCKED">MISMATCH_BLOCKED</option>
          </select>

          <select
            value={reconciliationStatus}
            onChange={(e) => setReconciliationStatus(e.target.value)}
            className="vj-input px-3 py-2 text-xs"
          >
            <option value="">All Reconciliation States</option>
            <option value="PENDING_ADMIN_APPROVAL">Pending Admin Reconciliation</option>
            <option value="ADMIN_APPROVED">Admin Approved</option>
            <option value="SERVICE_FULFILLED">Service Fulfilled</option>
            <option value="PENDING_PAYMENT">Pending Payment</option>
            <option value="MISMATCH_REVIEW">Mismatch Review</option>
            <option value="ADMIN_REJECTED">Admin Rejected</option>
          </select>

          <select
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            className="vj-input px-3 py-2 text-xs"
          >
            <option value="">All Services</option>
            <option value="rc_report">RC Report</option>
            <option value="dl_report">DL Report</option>
            <option value="partner_registration">Partner ₹255 Setup</option>
          </select>

          <select
            value={environment}
            onChange={(e) => setEnvironment(e.target.value)}
            className="vj-input px-3 py-2 text-xs"
          >
            <option value="">All Environments</option>
            <option value="SANDBOX">SANDBOX</option>
            <option value="PRODUCTION">PRODUCTION</option>
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Date From"
            className="vj-input px-3 py-2 text-xs"
          />

          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Date To"
            className="vj-input px-3 py-2 text-xs"
          />
        </div>
      </div>

      {/* Transactions Table */}
      <div className="surface-card overflow-hidden">
        {!config?.databaseConfigured ? (
          <div className="p-10 text-center space-y-3">
            <Database className="w-8 h-8 text-amber-600 dark:text-amber-400 mx-auto" />
            <h3 className="font-display text-base font-bold text-ink dark:text-white">
              PostgreSQL Database Connection Required
            </h3>
            <p className="text-xs text-muted dark:text-slate-400 max-w-lg mx-auto leading-relaxed">
              Configure your Supabase PostgreSQL <span className="font-mono font-semibold">DATABASE_URL</span>{' '}
              and Cashfree Production credentials (<span className="font-mono">CASHFREE_CLIENT_ID</span>,{' '}
              <span className="font-mono">CASHFREE_CLIENT_SECRET</span>) in server environment variables
              to view and reconcile live Cashfree transactions.
            </p>
          </div>
        ) : loading ? (
          <div className="p-10 flex items-center justify-center gap-2 text-xs text-muted dark:text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading Cashfree transactions from PostgreSQL...
          </div>
        ) : !data || data.items.length === 0 ? (
          <div className="p-10 text-center space-y-2 text-xs text-muted dark:text-slate-400">
            <CreditCard className="w-7 h-7 mx-auto text-slate-400" />
            <p className="font-semibold text-ink dark:text-slate-200">
              No Cashfree transactions match the current filter.
            </p>
            <p>New customer checkouts will appear here automatically once initiated.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-hairline dark:border-slate-800 text-[11px] uppercase tracking-wide text-muted dark:text-slate-400">
                  <th className="py-3 px-4 font-semibold">Order Mapping</th>
                  <th className="py-3 px-4 font-semibold">Customer</th>
                  <th className="py-3 px-4 font-semibold">Service &amp; Amount</th>
                  <th className="py-3 px-4 font-semibold">Cashfree Payment</th>
                  <th className="py-3 px-4 font-semibold">Gateway Verification</th>
                  <th className="py-3 px-4 font-semibold">Ledger &amp; Reconciliation</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.items.map(({ order, latestTransaction, latestWebhookStatus }) => {
                  const payBadge = paymentStatusBadge(order.paymentStatus);
                  const recBadge = reconciliationBadge(order.reconciliationStatus);
                  const canApprove =
                    order.paymentStatus === 'PAID' || order.paymentStatus === 'PAYMENT_RECEIVED';

                  return (
                    <tr
                      key={order.cashfreeOrderId}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 align-top"
                    >
                      <td className="py-3.5 px-4 space-y-1">
                        <div className="font-mono font-bold text-ink dark:text-white">
                          {order.vahanOrderId}
                        </div>
                        <div className="font-mono text-[11px] text-muted dark:text-slate-400">
                          {order.cashfreeOrderId}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500">
                          {formatIso(order.createdAtIso)} · {order.environment}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 space-y-0.5">
                        <div className="font-medium text-ink dark:text-slate-100">
                          {order.customerEmail || '—'}
                        </div>
                        <div className="font-mono text-[11px] text-muted dark:text-slate-400">
                          UID: {order.customerUid.slice(0, 14)}…
                        </div>
                        {order.customerPhone && (
                          <div className="font-mono text-[11px] text-slate-500">
                            {order.customerPhone}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 space-y-1">
                        <div className="font-semibold text-ink dark:text-white">
                          {purposeLabel(order.paymentPurpose)}
                        </div>
                        <div className="font-mono tabular-nums text-ink dark:text-slate-200">
                          Expected: <strong>₹{order.expectedAmount.toFixed(2)}</strong>
                        </div>
                        {latestTransaction && (
                          <div className="font-mono tabular-nums text-[11px] text-emerald-700 dark:text-emerald-400">
                            Paid: ₹{latestTransaction.paidAmount.toFixed(2)} {latestTransaction.currency}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 space-y-1">
                        <div className="font-mono font-semibold text-ink dark:text-slate-100">
                          {latestTransaction?.cfPaymentId || 'No Payment Yet'}
                        </div>
                        <div className="text-[11px] text-muted dark:text-slate-400">
                          {latestTransaction?.paymentMethod || '—'}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500">
                          Webhook: <strong>{latestWebhookStatus}</strong>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 space-y-1.5">
                        <span
                          className={`inline-block px-2 py-0.5 text-[11px] font-semibold border rounded ${payBadge.cls}`}
                        >
                          {payBadge.label}
                        </span>
                        <div className="text-[11px] font-mono text-muted dark:text-slate-400">
                          Gateway: {order.gatewayOrderStatus || '—'}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 space-y-1.5">
                        <span
                          className={`inline-block px-2 py-0.5 text-[11px] font-semibold border rounded ${recBadge.cls}`}
                        >
                          {recBadge.label}
                        </span>
                        <div className="text-[11px] text-muted dark:text-slate-400">
                          Firestore: <strong>{firestoreSyncLabel(order.firestoreSyncStatus)}</strong>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right space-y-1.5 whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void openDetails(order.cashfreeOrderId)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-ink dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Inspect
                          </button>
                          <button
                            type="button"
                            disabled={busyActionId === order.cashfreeOrderId}
                            onClick={() => void handleReverify(order.cashfreeOrderId)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-blue-50 dark:bg-blue-950/50 text-royal-600 dark:text-blue-300 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 rounded-md cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${
                                busyActionId === order.cashfreeOrderId ? 'animate-spin' : ''
                              }`}
                            />
                            Re-verify
                          </button>
                        </div>

                        {order.reconciliationStatus === 'PENDING_ADMIN_APPROVAL' && (
                          <button
                            type="button"
                            disabled={!canApprove || busyActionId === order.cashfreeOrderId}
                            title={
                              canApprove
                                ? 'Record Admin Approval in PostgreSQL reconciliation ledger'
                                : 'Blocked: Server-side Cashfree verification must confirm PAID first'
                            }
                            onClick={() =>
                              void handleReconcile(order.cashfreeOrderId, 'ADMIN_APPROVED')
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 rounded-md cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            Approve Reconciliation
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Detailed Inspection Modal */}
      {selectedOrderId && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-hairline dark:border-slate-800 rounded-2xl max-w-4xl w-full max-h-[88vh] overflow-y-auto shadow-2xl">
            <div className="sticky top-0 bg-white dark:bg-slate-900 border-b border-hairline dark:border-slate-800 px-6 py-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-[11px] font-mono text-muted dark:text-slate-400">
                  Cashfree Order Inspection
                </p>
                <h3 className="font-display text-base font-bold text-ink dark:text-white font-mono">
                  {selectedOrderId}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedOrderId('');
                  setDetails(null);
                }}
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-6 text-xs">
              {loadingDetails || !details ? (
                <div className="py-10 flex items-center justify-center gap-2 text-muted">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Loading full PostgreSQL audit details...
                </div>
              ) : (
                <>
                  {/* Order Summary Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 bg-slate-50 dark:bg-slate-800/60 border border-hairline dark:border-slate-700 rounded-xl p-4">
                    <div>
                      <div className="text-muted dark:text-slate-400">VahanJankari Order</div>
                      <div className="font-mono font-bold text-ink dark:text-white mt-0.5">
                        {details.order.vahanOrderId}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted dark:text-slate-400">Service / Purpose</div>
                      <div className="font-semibold text-ink dark:text-white mt-0.5">
                        {purposeLabel(details.order.paymentPurpose)}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted dark:text-slate-400">Expected Amount</div>
                      <div className="font-mono font-bold text-royal-600 dark:text-blue-400 mt-0.5">
                        ₹{details.order.expectedAmount.toFixed(2)} {details.order.currency}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted dark:text-slate-400">Gateway Status</div>
                      <div className="font-mono font-bold text-ink dark:text-white mt-0.5">
                        {details.order.paymentStatus}
                      </div>
                    </div>
                  </div>

                  {/* Admin Reconciliation Controls (Blocked unless server-verified PAID/PAYMENT_RECEIVED) */}
                  <div className="border border-hairline dark:border-slate-800 rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="font-bold text-ink dark:text-white">
                        Admin Reconciliation Actions
                      </h4>
                      <span className="font-mono text-[11px] text-muted dark:text-slate-400">
                        Current: {details.order.reconciliationStatus} · Firestore:{' '}
                        {details.order.firestoreSyncStatus}
                      </span>
                    </div>

                    {!(
                      details.order.paymentStatus === 'PAID' ||
                      details.order.paymentStatus === 'PAYMENT_RECEIVED'
                    ) && (
                      <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200 flex items-center gap-2">
                        <Clock className="w-4 h-4 shrink-0" />
                        <span>
                          Approval buttons are locked until server-side Cashfree verification confirms{' '}
                          <strong>PAID</strong> or <strong>PAYMENT_RECEIVED</strong>. Click
                          &ldquo;Re-verify with Cashfree API&rdquo; first.
                        </span>
                      </div>
                    )}

                    <input
                      type="text"
                      value={reconcileNote}
                      onChange={(e) => setReconcileNote(e.target.value)}
                      placeholder="Optional Admin reconciliation note..."
                      className="vj-input w-full px-3 py-2 text-xs"
                    />

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busyActionId === details.order.cashfreeOrderId}
                        onClick={() => void handleReverify(details.order.cashfreeOrderId)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold bg-royal-600 hover:bg-royal-700 text-white rounded-lg cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Re-verify with Cashfree API
                      </button>

                      <button
                        type="button"
                        disabled={
                          !(
                            details.order.paymentStatus === 'PAID' ||
                            details.order.paymentStatus === 'PAYMENT_RECEIVED'
                          ) || busyActionId === details.order.cashfreeOrderId
                        }
                        onClick={() =>
                          void handleReconcile(details.order.cashfreeOrderId, 'ADMIN_APPROVED')
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg cursor-pointer disabled:opacity-40"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Mark Admin Approved
                      </button>

                      <button
                        type="button"
                        disabled={
                          !(
                            details.order.paymentStatus === 'PAID' ||
                            details.order.paymentStatus === 'PAYMENT_RECEIVED'
                          ) || busyActionId === details.order.cashfreeOrderId
                        }
                        onClick={() =>
                          void handleReconcile(details.order.cashfreeOrderId, 'SERVICE_FULFILLED')
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold bg-navy-900 hover:bg-navy-800 text-white rounded-lg cursor-pointer disabled:opacity-40"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Mark Service Fulfilled
                      </button>

                      <button
                        type="button"
                        disabled={busyActionId === details.order.cashfreeOrderId}
                        onClick={() =>
                          void handleReconcile(details.order.cashfreeOrderId, 'ADMIN_REJECTED')
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold bg-red-600 hover:bg-red-700 text-white rounded-lg cursor-pointer disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    </div>
                  </div>

                  {/* Payment Attempts */}
                  <div className="space-y-2">
                    <h4 className="font-bold text-ink dark:text-white">
                      Cashfree Payment Transactions ({details.transactions.length})
                    </h4>
                    {details.transactions.length === 0 ? (
                      <p className="text-muted dark:text-slate-400">
                        No payment transaction recorded from Cashfree yet.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {details.transactions.map((tx) => (
                          <div
                            key={tx.cfPaymentId}
                            className="p-3 rounded-lg border border-hairline dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-3"
                          >
                            <div className="space-y-0.5">
                              <div className="font-mono font-bold text-ink dark:text-white">
                                CF Payment ID: {tx.cfPaymentId}
                              </div>
                              <div className="text-muted dark:text-slate-400">
                                Method: {tx.paymentMethod} · Bank Ref: {tx.bankReference || '—'} ·{' '}
                                {formatIso(tx.paymentTimeIso || tx.verifiedAtIso)}
                              </div>
                            </div>
                            <div className="text-right font-mono">
                              <div className="font-bold text-ink dark:text-white">
                                ₹{tx.paidAmount.toFixed(2)} {tx.currency}
                              </div>
                              <div className="text-[11px] font-semibold text-royal-600 dark:text-blue-400">
                                {tx.verificationStatus} ({tx.gatewayStatus})
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Webhook Verification Logs */}
                  <div className="space-y-2">
                    <h4 className="font-bold text-ink dark:text-white">
                      Signed Webhook Events ({details.webhookEvents.length})
                    </h4>
                    {details.webhookEvents.length === 0 ? (
                      <p className="text-muted dark:text-slate-400">
                        No webhook events received for this order yet.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {details.webhookEvents.map((ev) => (
                          <div
                            key={ev.id}
                            className="p-3 rounded-lg border border-hairline dark:border-slate-800 flex flex-wrap items-center justify-between gap-2"
                          >
                            <div className="space-y-0.5">
                              <div className="font-mono font-semibold text-ink dark:text-white">
                                {ev.eventType} · Sig Verified:{' '}
                                <span
                                  className={
                                    ev.signatureVerified ? 'text-emerald-600' : 'text-red-600'
                                  }
                                >
                                  {ev.signatureVerified ? 'YES' : 'NO'}
                                </span>
                              </div>
                              <div className="text-muted dark:text-slate-400">
                                {ev.processingNote || ev.eventKey}
                              </div>
                            </div>
                            <div className="text-right font-mono text-[11px]">
                              <div className="font-bold">{ev.processingStatus}</div>
                              <div className="text-muted">{formatIso(ev.receivedAtIso)}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Audit Trail */}
                  <div className="space-y-2">
                    <h4 className="font-bold text-ink dark:text-white">
                      Immutable Verification &amp; Reconciliation Audit Trail ({details.auditLogs.length})
                    </h4>
                    <div className="space-y-1.5">
                      {details.auditLogs.map((log) => (
                        <div
                          key={log.id}
                          className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-hairline dark:border-slate-800 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div>
                            <span className="font-mono font-bold text-ink dark:text-white">
                              {log.action}
                            </span>{' '}
                            <span className="text-muted">
                              ({log.previousStatus || 'NONE'} → {log.newStatus})
                            </span>
                            {log.reason && (
                              <div className="text-muted dark:text-slate-400 mt-0.5">{log.reason}</div>
                            )}
                          </div>
                          <div className="text-right font-mono text-[11px] text-muted">
                            <div>
                              {log.actorRole} · {log.actorEmail || log.actorUid}
                            </div>
                            <div>{formatIso(log.createdAtIso)}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

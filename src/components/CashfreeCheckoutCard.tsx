import React, { useCallback, useEffect, useRef, useState } from 'react';
import { load } from '@cashfreepayments/cashfree-js';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  CreditCard,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  createCashfreePaymentOrder,
  fetchCashfreeConfig,
  fetchCashfreeOrderStatus,
  verifyCashfreePaymentOrder,
  type CashfreeErrorDiagnosticsDto,
  type CashfreeOrderDto,
  type CashfreePublicConfigDto,
  type CashfreePurposeDto,
  type CashfreeTransactionDto,
} from '../lib/apiClient';

interface CashfreeCheckoutCardProps {
  vahanOrderId: string;
  purpose: CashfreePurposeDto;
  expectedAmountHint: number;
  customerName?: string;
  customerPhone?: string;
  partnerId?: string;
  description?: string;
  compact?: boolean;
  autoLaunch?: boolean;
  firestoreSyncing?: boolean;
  firestoreSubmitted?: boolean;
  onServerVerified: (
    order: CashfreeOrderDto,
    transaction: CashfreeTransactionDto | null,
  ) => void | Promise<void>;
  onStatusChange?: (
    order: CashfreeOrderDto | null,
    transaction: CashfreeTransactionDto | null,
  ) => void;
}

export function CashfreeCheckoutCard({
  vahanOrderId,
  purpose,
  expectedAmountHint,
  customerName,
  customerPhone,
  partnerId,
  description,
  compact = false,
  autoLaunch = false,
  firestoreSyncing = false,
  firestoreSubmitted = false,
  onServerVerified,
  onStatusChange,
}: CashfreeCheckoutCardProps) {
  const [config, setConfig] = useState<CashfreePublicConfigDto | null>(null);
  const [order, setOrder] = useState<CashfreeOrderDto | null>(null);
  const [transaction, setTransaction] = useState<CashfreeTransactionDto | null>(null);
  const [loadingInit, setLoadingInit] = useState(true);
  const [launching, setLaunching] = useState(false);
  const [autoLaunching, setAutoLaunching] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [error, setError] = useState('');
  const [errorDiagnostics, setErrorDiagnostics] = useState<CashfreeErrorDiagnosticsDto | null>(null);

  const notifiedVerifiedRef = useRef<string>('');
  const autoLaunchAttemptedForRef = useRef<string>('');
  const onServerVerifiedRef = useRef(onServerVerified);
  onServerVerifiedRef.current = onServerVerified;
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;
  const launchMetaRef = useRef({ customerName, customerPhone, partnerId, description });
  launchMetaRef.current = { customerName, customerPhone, partnerId, description };

  const triggerVerifiedCallback = useCallback(
    async (verifiedOrder: CashfreeOrderDto, verifiedTx: CashfreeTransactionDto | null) => {
      const key = `${verifiedOrder.cashfreeOrderId}:${verifiedTx?.cfPaymentId || verifiedOrder.paymentStatus}`;
      if (notifiedVerifiedRef.current === key) return;
      notifiedVerifiedRef.current = key;
      await onServerVerifiedRef.current(verifiedOrder, verifiedTx);
    },
    [],
  );

  const runServerVerify = useCallback(
    async (cashfreeOrderId?: string) => {
      setVerifying(true);
      setError('');
      setErrorDiagnostics(null);
      try {
        const res = await verifyCashfreePaymentOrder(vahanOrderId, cashfreeOrderId);
        setOrder(res.order);
        setTransaction(res.transaction);
        setStatusMessage(res.message);
        onStatusChangeRef.current?.(res.order, res.transaction);
        if (
          res.verified &&
          (res.order.paymentStatus === 'PAID' || res.order.paymentStatus === 'PAYMENT_RECEIVED')
        ) {
          await triggerVerifiedCallback(res.order, res.transaction);
        }
      } catch (err) {
        const typed = err as Error & { cashfreeError?: CashfreeErrorDiagnosticsDto };
        setError(typed.message || 'Unable to verify Cashfree payment status.');
        setErrorDiagnostics(typed.cashfreeError ?? null);
      } finally {
        setVerifying(false);
      }
    },
    [vahanOrderId, triggerVerifiedCallback],
  );

  const launchCheckoutInternal = useCallback(
    async (forceNewAttempt = false, jsModeHint?: 'sandbox' | 'production') => {
      setError('');
      setErrorDiagnostics(null);
      setStatusMessage('');
      setLaunching(true);
      try {
        // Preload Cashfree JS SDK in parallel with server-side payment session creation
        const sdkPromise = jsModeHint ? load({ mode: jsModeHint }).catch(() => null) : null;
        const meta = launchMetaRef.current;

        const created = await createCashfreePaymentOrder({
          vahanOrderId,
          purpose,
          customerName: meta.customerName,
          customerPhone: meta.customerPhone,
          partnerId: meta.partnerId,
          description: meta.description,
          forceNewAttempt,
        });

        setOrder(created.order);
        onStatusChangeRef.current?.(created.order, null);

        if (
          created.order.paymentStatus === 'PAID' ||
          created.order.paymentStatus === 'PAYMENT_RECEIVED'
        ) {
          await runServerVerify(created.order.cashfreeOrderId);
          return;
        }

        if (!created.order.paymentSessionId) {
          throw new Error('Cashfree did not return an active payment session. Please try again.');
        }

        const preloadedSdk = sdkPromise && jsModeHint === created.jsMode ? await sdkPromise : null;
        const cashfree = preloadedSdk || (await load({ mode: created.jsMode }));
        const checkoutResult = await cashfree.checkout({
          paymentSessionId: created.order.paymentSessionId,
          redirectTarget: '_modal',
        });

        if (checkoutResult?.error?.message) {
          setStatusMessage(checkoutResult.error.message);
        }

        // SECURITY: Never trust frontend checkoutResult as payment proof.
        // Always trigger authoritative server-side verification via Cashfree Orders + Payments APIs.
        await runServerVerify(created.order.cashfreeOrderId);
      } catch (err) {
        const typed = err as Error & { code?: string; cashfreeError?: CashfreeErrorDiagnosticsDto };
        setError(typed.message || 'Unable to launch Cashfree checkout.');
        setErrorDiagnostics(typed.cashfreeError ?? null);
      } finally {
        setLaunching(false);
        setAutoLaunching(false);
      }
    },
    [vahanOrderId, purpose, runServerVerify],
  );

  const loadInitialState = useCallback(async () => {
    setLoadingInit(true);
    setError('');
    setErrorDiagnostics(null);
    try {
      const [cfg, statusRes] = await Promise.all([
        fetchCashfreeConfig(),
        fetchCashfreeOrderStatus(vahanOrderId).catch(() => ({
          found: false,
          order: null,
          latestTransaction: null,
        })),
      ]);
      setConfig(cfg);

      let alreadyPaid = false;
      let existingStatus = statusRes.found && statusRes.order ? statusRes.order.paymentStatus : null;

      if (statusRes.found && statusRes.order) {
        setOrder(statusRes.order);
        setTransaction(statusRes.latestTransaction);
        onStatusChangeRef.current?.(statusRes.order, statusRes.latestTransaction);

        if (
          statusRes.order.paymentStatus === 'PAID' ||
          statusRes.order.paymentStatus === 'PAYMENT_RECEIVED'
        ) {
          alreadyPaid = true;
          await triggerVerifiedCallback(statusRes.order, statusRes.latestTransaction);
        }
      }

      // If Cashfree returned the user via redirect URL (?cf_order_id=...), always verify server-side
      const params = new URLSearchParams(window.location.search);
      const returnedCfOrderId = params.get('cf_order_id')?.trim();
      if (returnedCfOrderId && cfg.ready) {
        await runServerVerify(returnedCfOrderId);
        return;
      }

      // Auto-launch Cashfree payment interface directly on click (skip intermediate Pay button)
      if (
        autoLaunch &&
        cfg.ready &&
        !alreadyPaid &&
        existingStatus !== 'MISMATCH_BLOCKED' &&
        autoLaunchAttemptedForRef.current !== vahanOrderId
      ) {
        autoLaunchAttemptedForRef.current = vahanOrderId;
        const needsFreshAttempt =
          existingStatus === 'FAILED' ||
          existingStatus === 'EXPIRED' ||
          existingStatus === 'USER_DROPPED';
        setAutoLaunching(true);
        setLoadingInit(false);
        await launchCheckoutInternal(needsFreshAttempt, cfg.jsMode);
        return;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initialize Cashfree payment gateway.');
    } finally {
      setLoadingInit(false);
    }
  }, [vahanOrderId, autoLaunch, runServerVerify, triggerVerifiedCallback, launchCheckoutInternal]);

  useEffect(() => {
    void loadInitialState();
  }, [loadInitialState]);

  const handleLaunchCheckout = async (forceNewAttempt = false) => {
    await launchCheckoutInternal(forceNewAttempt, config?.jsMode);
  };

  const displayAmount = order?.expectedAmount ?? expectedAmountHint;
  const isVerifiedPaid =
    order?.paymentStatus === 'PAID' || order?.paymentStatus === 'PAYMENT_RECEIVED';
  const isPartnerSetup = purpose === 'partner_registration';
  const isRetryableFailure =
    order?.paymentStatus === 'FAILED' ||
    order?.paymentStatus === 'EXPIRED' ||
    order?.paymentStatus === 'USER_DROPPED';
  const isMismatchBlocked = order?.paymentStatus === 'MISMATCH_BLOCKED';
  const isPendingGateway =
    order?.paymentStatus === 'PENDING' || order?.paymentStatus === 'CREATED';

  if (loadingInit || autoLaunching) {
    return (
      <div className="surface-card p-6 sm:p-8 flex flex-col items-center justify-center gap-3 text-center">
        <Loader2 className="w-6 h-6 animate-spin text-royal-600 dark:text-blue-400" />
        <div className="space-y-1">
          <div className="text-sm font-bold text-ink dark:text-white">
            {verifying
              ? 'Verifying Cashfree Payment...'
              : `Opening Cashfree Payment (₹${Number(displayAmount || 0).toFixed(0)})...`}
          </div>
          <p className="text-xs text-muted dark:text-slate-400">
            UPI · Cards · Net Banking · Wallets — Please complete payment in the Cashfree window.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={`surface-card overflow-hidden ${compact ? '' : 'shadow-sm'}`}>
      {/* Top Gateway Header */}
      <div className="px-5 py-4 bg-navy-900 text-white flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
            <CreditCard className="w-5 h-5 text-sky-300" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-display text-sm sm:text-base font-bold leading-tight">
                Cashfree Secure Checkout
              </h3>
              {config && (
                <span
                  className={`text-[10px] font-mono font-bold uppercase px-1.5 py-0.5 rounded ${
                    config.environment === 'SANDBOX'
                      ? 'bg-amber-400/20 text-amber-200 border border-amber-300/30'
                      : 'bg-emerald-400/20 text-emerald-200 border border-emerald-300/30'
                  }`}
                >
                  {config.environment === 'SANDBOX' ? 'Sandbox Mode' : 'Live'}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-300 mt-0.5">
              UPI · Debit &amp; Credit Cards · Net Banking · Wallets
            </p>
          </div>
        </div>

        <div className="text-right">
          <div className="text-[10px] uppercase tracking-wider text-slate-300">Payable Amount</div>
          <div className="font-mono text-xl font-extrabold tabular-nums">
            ₹{Number(displayAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>
      </div>

      <div className="p-5 sm:p-6 space-y-5">
        {/* Gateway Configuration Notice (when Sandbox secrets or Neon DB URL not yet entered) */}
        {config && !config.ready && (
          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-950 dark:text-amber-200 space-y-2">
            <div className="flex items-start gap-2 font-bold">
              <ShieldAlert className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>Cashfree Payment Gateway Setup Pending</span>
            </div>
            <p className="leading-relaxed">
              The backend requires active PostgreSQL storage and Cashfree credentials before payment
              sessions can be created. Missing server environment variables:{' '}
              <span className="font-mono font-semibold">
                {config.missingVariables.join(', ')}
              </span>
              . Configure them in Google AI Studio Settings → Secrets and restart the server.
            </p>
          </div>
        )}

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 space-y-2.5 text-xs text-red-800 dark:text-red-300">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <span className="leading-relaxed break-words">{error}</span>
            </div>
            {errorDiagnostics && (
              <div className="rounded-lg bg-white/80 dark:bg-slate-900/70 border border-red-200/80 dark:border-red-900/70 p-2.5 font-mono text-[11px] text-red-950 dark:text-red-200 space-y-1">
                <div className="font-sans font-bold text-[10px] uppercase tracking-wider text-red-700 dark:text-red-400">
                  Cashfree Request Diagnostics (Safe / Non-Secret)
                </div>
                {errorDiagnostics.source && (
                  <div className="break-all">
                    <span className="text-red-700/80 dark:text-red-400/80">source:</span>{' '}
                    {errorDiagnostics.source}
                  </div>
                )}
                {errorDiagnostics.idPreview && (
                  <div className="break-all">
                    <span className="text-red-700/80 dark:text-red-400/80">idPreview:</span>{' '}
                    {errorDiagnostics.idPreview}
                  </div>
                )}
                {errorDiagnostics.secretPreview && (
                  <div className="break-all">
                    <span className="text-red-700/80 dark:text-red-400/80">secretPreview:</span>{' '}
                    {errorDiagnostics.secretPreview}
                  </div>
                )}
                {errorDiagnostics.endpoint && (
                  <div className="break-all">
                    <span className="text-red-700/80 dark:text-red-400/80">endpoint:</span>{' '}
                    {errorDiagnostics.endpoint}
                  </div>
                )}
                {(errorDiagnostics.xApiVersion || errorDiagnostics.apiVersion) && (
                  <div className="break-all">
                    <span className="text-red-700/80 dark:text-red-400/80">xApiVersion:</span>{' '}
                    {errorDiagnostics.xApiVersion || errorDiagnostics.apiVersion}
                  </div>
                )}
                {errorDiagnostics.keyFormatWarnings &&
                  errorDiagnostics.keyFormatWarnings.length > 0 && (
                    <div className="pt-1 border-t border-red-200/70 dark:border-red-900/60 font-sans text-amber-900 dark:text-amber-300">
                      {errorDiagnostics.keyFormatWarnings.join(' ')}
                    </div>
                  )}
              </div>
            )}
          </div>
        )}

        {/* Order Metadata Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 dark:bg-slate-800/60 border border-hairline dark:border-slate-700 rounded-xl p-3.5">
          <div>
            <span className="text-muted dark:text-slate-400">VahanJankari Order ID</span>
            <div className="font-mono font-semibold text-ink dark:text-white mt-0.5 break-all">
              {vahanOrderId}
            </div>
          </div>
          <div>
            <span className="text-muted dark:text-slate-400">Cashfree Order ID</span>
            <div className="font-mono font-semibold text-ink dark:text-white mt-0.5 break-all">
              {order?.cashfreeOrderId || 'Generated on Checkout'}
            </div>
          </div>
        </div>

        {/* VERIFIED PAID STATE */}
        {isVerifiedPaid && order && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-2.5">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="text-sm font-bold text-emerald-950 dark:text-emerald-200">
                    {isPartnerSetup
                      ? `₹${order.expectedAmount} Payment Received — Pending Manual Admin Approval`
                      : `Cashfree Payment Verified (₹${order.expectedAmount.toFixed(2)} INR)`}
                  </div>
                  <p className="text-xs text-emerald-900 dark:text-emerald-300 leading-relaxed">
                    {isPartnerSetup
                      ? `Your ₹${order.expectedAmount} one-time Partner registration payment has been independently verified with Cashfree. Your Partner Dashboard stays locked until an administrator manually reviews and approves your dealership application.`
                      : 'Your payment has been independently verified server-side via Cashfree Payments API. Your verified report and PDF download unlock automatically without waiting for manual Admin approval.'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-emerald-200/80 dark:border-emerald-800/80 text-xs">
                <div>
                  <span className="text-emerald-800/80 dark:text-emerald-300/80">Cashfree Payment ID</span>
                  <div className="font-mono font-bold text-emerald-950 dark:text-white">
                    {transaction?.cfPaymentId || 'Recorded'}
                  </div>
                </div>
                <div>
                  <span className="text-emerald-800/80 dark:text-emerald-300/80">Payment Method</span>
                  <div className="font-semibold text-emerald-950 dark:text-white">
                    {transaction?.paymentMethod || 'Cashfree PG'}
                  </div>
                </div>
                {transaction?.bankReference && (
                  <div className="col-span-2">
                    <span className="text-emerald-800/80 dark:text-emerald-300/80">Bank Reference</span>
                    <div className="font-mono font-semibold text-emerald-950 dark:text-white">
                      {transaction.bankReference}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Fulfillment / Sync Status */}
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-hairline dark:border-slate-700 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-ink dark:text-white">
                  1. Cashfree Server Verification
                </span>
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                  {order.paymentStatus}
                </span>
              </div>
              {isPartnerSetup ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink dark:text-white">
                    2. Partner Approval Queue
                  </span>
                  <span className="font-mono font-semibold text-amber-700 dark:text-amber-400">
                    {firestoreSyncing
                      ? 'SYNCING...'
                      : firestoreSubmitted || order.firestoreSyncStatus === 'SUBMITTED_PENDING_ADMIN'
                        ? 'PENDING ADMIN APPROVAL'
                        : 'QUEUED FOR SYNC'}
                  </span>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink dark:text-white">
                    2. Report &amp; PDF Unlock
                  </span>
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    {order.reconciliationStatus === 'SERVICE_FULFILLED'
                      ? 'UNLOCKED & READY'
                      : 'AUTO-UNLOCKING...'}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* MISMATCH BLOCKED STATE */}
        {isMismatchBlocked && order && (
          <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 space-y-2 text-xs text-red-900 dark:text-red-200">
            <div className="flex items-center gap-2 font-bold">
              <XCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
              <span>Payment Verification Blocked — Amount or Order Mismatch</span>
            </div>
            <p className="leading-relaxed">
              {order.failureReason ||
                'The payment details returned by Cashfree did not match the expected order amount or INR currency. This order has been flagged for administrator reconciliation.'}
            </p>
          </div>
        )}

        {/* FAILED / EXPIRED / DROPPED STATE */}
        {isRetryableFailure && order && (
          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 space-y-2 text-xs text-amber-950 dark:text-amber-200">
            <div className="flex items-center gap-2 font-bold">
              <AlertCircle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
              <span>
                {order.paymentStatus === 'EXPIRED'
                  ? 'Payment Session Expired'
                  : order.paymentStatus === 'USER_DROPPED'
                    ? 'Checkout Closed Before Completion'
                    : 'Payment Attempt Failed'}
              </span>
            </div>
            <p className="leading-relaxed">
              {order.failureReason ||
                statusMessage ||
                'Your previous payment attempt did not succeed. No service was unlocked. You can safely start a fresh Cashfree payment attempt below.'}
            </p>
          </div>
        )}

        {/* PENDING GATEWAY STATE */}
        {isPendingGateway && order && statusMessage && (
          <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 flex items-start gap-2.5 text-xs text-blue-900 dark:text-blue-200">
            <Clock className="w-4 h-4 text-royal-600 dark:text-blue-400 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{statusMessage}</span>
          </div>
        )}

        {/* PRIMARY CHECKOUT ACTIONS */}
        {!isVerifiedPaid && !isMismatchBlocked && (
          <div className="space-y-3">
            <button
              type="button"
              disabled={launching || verifying || !config?.ready}
              onClick={() => void handleLaunchCheckout(isRetryableFailure)}
              className="btn-press w-full py-3.5 px-5 text-sm font-bold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-55 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              {launching ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Opening Cashfree Checkout...</span>
                </>
              ) : verifying ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Verifying Payment with Cashfree...</span>
                </>
              ) : isRetryableFailure ? (
                <>
                  <RefreshCw className="w-4 h-4" />
                  <span>Retry ₹{Number(displayAmount || 0).toLocaleString('en-IN')} Payment with Cashfree</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4" />
                  <span>
                    Pay ₹{Number(displayAmount || 0).toLocaleString('en-IN')} Securely with Cashfree
                  </span>
                </>
              )}
            </button>

            {order && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={verifying || launching || !config?.ready}
                  onClick={() => void runServerVerify(order.cashfreeOrderId)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-ink dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
                  {verifying ? 'Verifying...' : 'Verify Payment Status'}
                </button>

                {!isRetryableFailure && (
                  <button
                    type="button"
                    disabled={launching || verifying || !config?.ready}
                    onClick={() => void handleLaunchCheckout(true)}
                    className="text-xs font-semibold text-royal-600 dark:text-blue-400 hover:underline disabled:opacity-50 cursor-pointer"
                  >
                    Start New Attempt
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Trust & Security Footer */}
        <div className="pt-3 border-t border-hairline dark:border-slate-800 flex items-start gap-2 text-[11px] text-muted dark:text-slate-400 leading-relaxed">
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <span>
            100% Cashfree Hosted Checkout. No manual UTR entry or screenshot upload is required.
            Every transaction is verified directly with Cashfree servers before updating your order.
          </span>
        </div>
      </div>
    </div>
  );
}

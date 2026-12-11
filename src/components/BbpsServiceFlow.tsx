import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileText,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { usePortal } from '../context/PortalContext';
import { StatusLabel } from './ui/MotionPrimitives';
import { CashfreeCheckoutCard } from './CashfreeCheckoutCard';
import {
  buildFirestoreRefFromCashfree,
  calculateServerBbpsFee,
  checkBbpsStatus,
  downloadBbpsReceiptPdf,
  fetchBbpsBillers,
  fetchBbpsOperatorDetails,
  initiateBbpsFetchFee,
  markCashfreeFirestoreSynced,
  validateBbpsBill,
  validateNewOrder,
  type BbpsBillerItem,
  type BbpsOperatorDetails,
  type BbpsValidationResponse,
  type CashfreeOrderDto,
  type CashfreeTransactionDto,
} from '../lib/apiClient';
import {
  createBbpsFetchOrderDoc,
  createBbpsTransactionDoc,
  createOrderDoc,
  findDuplicateActiveOrder,
  getCachedBbpsBillersFromDb,
  getCachedBbpsOperatorDetailFromDb,
  getUserBbpsFetchOrders,
  getUserBbpsTransactions,
  getUserOrders,
  submitBbpsFetchOrderUtr,
  submitBbpsTransactionUtr,
  type BbpsFetchOrderDoc,
  type BbpsTransactionDoc,
  type OrderDoc,
} from '../lib/firestoreService';

interface BbpsServiceFlowProps {
  serviceCategory: 'echallan' | 'fastag';
  kwikServiceFilter: 'eChallan' | 'FASTag';
  initialNumber?: string;
}

function formatTs(ts: { toDate: () => Date } | null | undefined): string {
  if (!ts) return 'Just now';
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

function normalizeLookupId(val: string): string {
  return val.trim().toUpperCase().replace(/\s+/g, '');
}

function formatFeeStatus(status?: string): string {
  if (!status || status === 'none') return 'No Fee';
  if (status === 'fetch_fee_collected') return 'Fetch Fee Paid';
  if (status === 'payment_fee_applied') return 'Payment Fee Applied';
  if (status === 'pending') return 'Pending';
  if (status === 'failed') return 'Failed';
  if (status === 'refunded') return 'Refunded';
  return status.replace(/_/g, ' ');
}

export function BbpsServiceFlow({
  serviceCategory,
  kwikServiceFilter,
  initialNumber = '',
}: BbpsServiceFlowProps) {
  const navigate = useNavigate();
  const { user, profile, portalSettings, openAuthModal } = usePortal();

  const fetchingFee =
    serviceCategory === 'fastag'
      ? Number(portalSettings.fastagFetchingFee ?? 0)
      : Number(portalSettings.echallanFetchingFee ?? 0);

  const echallanReportPrice = Number(portalSettings.echallanReportPrice ?? 10);

  const paymentServiceFee =
    serviceCategory === 'fastag'
      ? Number(portalSettings.fastagPaymentFee ?? 0)
      : Number(portalSettings.echallanPaymentFee ?? 40);

  const [environment, setEnvironment] = useState<'uat' | 'production'>('production');
  const [billers, setBillers] = useState<BbpsBillerItem[]>([]);
  const [billerSearch, setBillerSearch] = useState('');
  const [loadingBillers, setLoadingBillers] = useState(true);
  const [billerError, setBillerError] = useState('');
  const [billerNotice, setBillerNotice] = useState('');

  const [selectedOpid, setSelectedOpid] = useState('');
  const [operatorDetails, setOperatorDetails] = useState<BbpsOperatorDetails | null>(null);
  const [operatorUnavailableMsg, setOperatorUnavailableMsg] = useState('');
  const [loadingOperator, setLoadingOperator] = useState(false);

  const [paramValues, setParamValues] = useState<Record<string, string>>({});
  const [manualAmount, setManualAmount] = useState('');

  const [validating, setValidating] = useState(false);
  const [validationResult, setValidationResult] = useState<BbpsValidationResponse | null>(null);
  const [manualFallbackActive, setManualFallbackActive] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionNotice, setActionNotice] = useState('');

  // Stage 1: Fetch Fee Collection Flow (when fetchingFee > 0 — Cashfree ONLY)
  const [userFetchOrders, setUserFetchOrders] = useState<BbpsFetchOrderDoc[]>([]);
  const [activeFetchOrder, setActiveFetchOrder] = useState<BbpsFetchOrderDoc | null>(null);
  const [verifiedFetchOrderId, setVerifiedFetchOrderId] = useState('');
  const [submittingFetchUtr, setSubmittingFetchUtr] = useState(false);

  // Stage 2: Bill / Challan Payment Flow State (Cashfree ONLY)
  const [activeTx, setActiveTx] = useState<BbpsTransactionDoc | null>(null);
  const [creatingTx, setCreatingTx] = useState(false);
  const [submittingUtr, setSubmittingUtr] = useState(false);

  // User BBPS Transaction History & eChallan PDF Report Orders
  const [history, setHistory] = useState<BbpsTransactionDoc[]>([]);
  const [userReportOrders, setUserReportOrders] = useState<OrderDoc[]>([]);
  const [creatingReportOrder, setCreatingReportOrder] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [liveStatuses, setLiveStatuses] = useState<Record<string, { status: string; message: string }>>({});
  const [checkingStatusId, setCheckingStatusId] = useState('');
  const [downloadingId, setDownloadingId] = useState('');

  const loadOperator = useCallback(
    async (opid: string) => {
      if (!opid) return;
      setLoadingOperator(true);
      setActionError('');
      setOperatorUnavailableMsg('');
      setValidationResult(null);
      setManualFallbackActive(false);
      setActiveTx(null);
      setActiveFetchOrder(null);
      setVerifiedFetchOrderId('');
      try {
        // 1. Direct OPID Lookup: permanent Firestore database FIRST (0 KwikAPI calls)
        const dbCached = await getCachedBbpsOperatorDetailFromDb(opid);
        let rawDetails: BbpsOperatorDetails | null = null;

        if (dbCached && dbCached.opid) {
          rawDetails = {
            opid: dbCached.opid,
            operatorName: dbCached.operatorName,
            serviceType: dbCached.serviceType,
            bbpsEnabled: dbCached.bbpsEnabled,
            billFetchSupported: dbCached.billFetchSupported,
            minAmount: dbCached.minAmount,
            maxAmount: dbCached.maxAmount,
            allowManualAmount: dbCached.allowManualAmount,
            requiredParams: Array.isArray(dbCached.requiredParams) ? dbCached.requiredParams : [],
            paymentModes: Array.isArray(dbCached.paymentModes) ? dbCached.paymentModes : [],
            paymentChannels: Array.isArray(dbCached.paymentChannels) ? dbCached.paymentChannels : [],
            rawDetails: dbCached.rawDetails || {},
          };
        } else {
          // 2. Permanent backend database mirror (DB-ONLY — strictly 0 KwikAPI calls)
          const res = await fetchBbpsOperatorDetails(opid);
          setEnvironment(res?.environment === 'uat' ? 'uat' : 'production');
          if (res?.found && res.details) {
            rawDetails = res.details;
          } else {
            setOperatorDetails(null);
            const fallbackLabel = res?.billerSummary?.operatorName
              ? `${res.billerSummary.operatorName} (OPID: ${opid})`
              : `OPID ${opid}`;
            setOperatorUnavailableMsg(
              res?.message ||
                (res?.syncInProgress
                  ? `Biller details for ${fallbackLabel} are currently being synchronized. Please try again shortly.`
                  : `Biller configuration for ${fallbackLabel} is not yet synced. Please check back shortly or select another biller.`),
            );
            return;
          }
        }

        if (!rawDetails || typeof rawDetails !== 'object') {
          setOperatorDetails(null);
          setOperatorUnavailableMsg(
            `Biller configuration for OPID ${opid} is temporarily unavailable.`,
          );
          return;
        }

        const safeParams = Array.isArray(rawDetails.requiredParams) ? rawDetails.requiredParams : [];
        const normalizedDetails: BbpsOperatorDetails = {
          ...rawDetails,
          requiredParams: safeParams,
          minAmount: Number.isFinite(rawDetails.minAmount) ? rawDetails.minAmount : 1,
          maxAmount: Number.isFinite(rawDetails.maxAmount) ? rawDetails.maxAmount : 100000,
        };
        setOperatorDetails(normalizedDetails);
        const defaults: Record<string, string> = {};
        safeParams.forEach((p, idx) => {
          defaults[p.slot] = idx === 0 && initialNumber ? initialNumber.toUpperCase() : '';
        });
        setParamValues(defaults);
      } catch (err) {
        setOperatorDetails(null);
        setActionError(
          err instanceof Error ? err.message : 'Unable to load biller configuration.',
        );
      } finally {
        setLoadingOperator(false);
      }
    },
    [initialNumber],
  );

  const loadCategoriesAndBillers = useCallback(async () => {
    setLoadingBillers(true);
    setBillerError('');
    setBillerNotice('');
    try {
      // 1. Primary source: permanent Firestore database (ZERO KwikAPI calls)
      const dbBillers = await getCachedBbpsBillersFromDb(serviceCategory);
      let safeBillers: BbpsBillerItem[] = [];

      if (dbBillers.length > 0) {
        safeBillers = dbBillers.map((b) => ({
          opid: b.opid,
          operatorName: b.operatorName,
          serviceType: b.serviceType,
          bbpsEnabled: b.bbpsEnabled,
          billFetchSupported: b.billFetchSupported,
          minAmount: b.minAmount,
          maxAmount: b.maxAmount,
          status: b.status,
        }));
      } else {
        // 2. Permanent backend database mirror (DB-ONLY — strictly 0 KwikAPI calls)
        const billerRes = await fetchBbpsBillers(kwikServiceFilter);
        safeBillers = Array.isArray(billerRes?.billers) ? billerRes.billers : [];
        setEnvironment(billerRes?.environment === 'uat' ? 'uat' : 'production');
        if (billerRes?.notice) {
          setBillerNotice(billerRes.notice);
        }
      }

      setBillers(safeBillers);

      if (safeBillers.length === 1) {
        const only = safeBillers[0];
        setSelectedOpid(only.opid);
        void loadOperator(only.opid);
      } else if (selectedOpid && safeBillers.some((b) => b.opid === selectedOpid)) {
        void loadOperator(selectedOpid);
      }
    } catch (err) {
      setBillers([]);
      setBillerError(
        err instanceof Error
          ? err.message
          : `Unable to load ${kwikServiceFilter} billers.`,
      );
    } finally {
      setLoadingBillers(false);
    }
  }, [kwikServiceFilter, loadOperator, selectedOpid, serviceCategory]);

  const loadUserHistory = useCallback(async () => {
    if (!user) {
      setHistory([]);
      setUserFetchOrders([]);
      setUserReportOrders([]);
      return;
    }
    setLoadingHistory(true);
    try {
      const [allTxs, allFetch, allOrders] = await Promise.all([
        getUserBbpsTransactions(user.uid).catch(() => [] as BbpsTransactionDoc[]),
        getUserBbpsFetchOrders(user.uid).catch(() => [] as BbpsFetchOrderDoc[]),
        serviceCategory === 'echallan'
          ? getUserOrders(user.uid).catch(() => [] as OrderDoc[])
          : Promise.resolve([] as OrderDoc[]),
      ]);
      setHistory(Array.isArray(allTxs) ? allTxs.filter((t) => t.serviceCategory === serviceCategory) : []);
      setUserFetchOrders(
        Array.isArray(allFetch) ? allFetch.filter((f) => f.serviceCategory === serviceCategory) : [],
      );
      if (serviceCategory === 'echallan') {
        setUserReportOrders(
          Array.isArray(allOrders) ? allOrders.filter((o) => o.serviceType === 'echallan') : [],
        );
      }
    } catch {
      // Non-blocking
    } finally {
      setLoadingHistory(false);
    }
  }, [user, serviceCategory]);

  useEffect(() => {
    void loadCategoriesAndBillers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kwikServiceFilter]);

  useEffect(() => {
    void loadUserHistory();
  }, [loadUserHistory]);

  const safeBillers = Array.isArray(billers) ? billers : [];
  const safeHistory = Array.isArray(history) ? history : [];

  const filteredBillers = useMemo(() => {
    const q = billerSearch.trim().toLowerCase();
    if (!q) return safeBillers;
    return safeBillers.filter(
      (b) =>
        (b.operatorName || '').toLowerCase().includes(q) ||
        (b.opid || '').toLowerCase().includes(q),
    );
  }, [safeBillers, billerSearch]);

  const primaryCustomerNumber = useMemo(() => {
    const primarySlot = operatorDetails?.requiredParams?.[0]?.slot || 'number';
    return (paramValues[primarySlot] || paramValues.number || '').trim();
  }, [operatorDetails, paramValues]);

  // Check if the signed-in user already has a verified fetch order for this exact (opid, customerNumber)
  const matchingVerifiedFetchOrder = useMemo(() => {
    if (!operatorDetails || !primaryCustomerNumber) return null;
    const norm = normalizeLookupId(primaryCustomerNumber);
    return (
      userFetchOrders.find(
        (f) =>
          f.opid === operatorDetails.opid &&
          normalizeLookupId(f.customerNumber) === norm &&
          f.status === 'verified',
      ) || null
    );
  }, [operatorDetails, primaryCustomerNumber, userFetchOrders]);

  const handleSelectBiller = (opid: string) => {
    setSelectedOpid(opid);
    setManualAmount('');
    setActionNotice('');
    setActionError('');
    setOperatorUnavailableMsg('');
    setManualFallbackActive(false);
    setActiveFetchOrder(null);
    setVerifiedFetchOrderId('');
    if (opid) {
      void loadOperator(opid);
    } else {
      setOperatorDetails(null);
      setValidationResult(null);
    }
  };

  const validateRequiredParamInputs = (): boolean => {
    if (!operatorDetails) {
      setActionError('Select a biller first.');
      return false;
    }
    for (const p of operatorDetails.requiredParams || []) {
      const val = (paramValues[p.slot] || '').trim();
      if (p.required && !val) {
        setActionError(`Please enter ${p.label}.`);
        return false;
      }
      if (val && p.minLength > 0 && val.length < p.minLength) {
        setActionError(`${p.label} must be at least ${p.minLength} characters.`);
        return false;
      }
      if (val && p.maxLength > 0 && val.length > p.maxLength) {
        setActionError(`${p.label} must be at most ${p.maxLength} characters.`);
        return false;
      }
      if (val && p.regex) {
        try {
          const re = new RegExp(p.regex);
          if (!re.test(val)) {
            setActionError(`${p.label} format does not match biller requirements.`);
            return false;
          }
        } catch {
          // Ignore malformed upstream regex safely
        }
      }
    }
    return true;
  };

  const executeLiveBillFetch = async (fetchOrderIdToUse: string) => {
    if (!operatorDetails) return;
    setValidating(true);
    setValidationResult(null);
    setActiveTx(null);
    try {
      const sanitizedParams: Record<string, string> = {};
      for (const [slot, val] of Object.entries(paramValues)) {
        const paramMeta = operatorDetails.requiredParams?.find((p) => p.slot === slot);
        const shouldStrip =
          paramMeta?.dataType === 'alphanumeric' ||
          slot === 'number' ||
          /vehicle|registration|vrn|challan|fastag|tag/i.test(paramMeta?.label || '');
        sanitizedParams[slot] = shouldStrip
          ? val.trim().replace(/[\s-]+/g, '').toUpperCase()
          : val.trim();
      }
      const normalizedCustomerNumber = normalizeLookupId(primaryCustomerNumber);
      const res = await validateBbpsBill({
        serviceCategory,
        opid: operatorDetails.opid,
        params: sanitizedParams,
        fetchOrderId: fetchOrderIdToUse || undefined,
        customerNumber: normalizedCustomerNumber || undefined,
      });
      setValidationResult(res);
      setActiveFetchOrder(null);
      if (res.dueAmount > 0) {
        setManualAmount(String(res.dueAmount));
      }
      if (!res.valid) {
        if (res.manualFallbackAllowed && serviceCategory === 'fastag') {
          setManualFallbackActive(true);
          setActionNotice(res.statusMessage);
        } else if (res.noBillFound) {
          setManualFallbackActive(false);
          setActionError('');
        } else {
          setManualFallbackActive(false);
          setActionError(res.statusMessage || 'Unable to fetch bill details from VahanJankari.');
        }
      } else {
        setManualFallbackActive(false);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to fetch bill details.');
    } finally {
      setValidating(false);
    }
  };

  const handleFetchBillDetails = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setActionError('');
    setActionNotice('');
    if (!operatorDetails || !validateRequiredParamInputs()) return;

    const customerNumber = primaryCustomerNumber;

    // When a fetching fee applies (eChallan ₹3), enforce server-authoritative idempotent fee check first
    if (fetchingFee > 0) {
      const activeUser = auth.currentUser || user;
      if (!activeUser || !activeUser.emailVerified) {
        openAuthModal(
          `Sign in with Google to check live ${kwikServiceFilter} details (Fetching Fee: ₹${fetchingFee}).`,
          () => {
            void handleFetchBillDetails();
          },
        );
        return;
      }

      setValidating(true);
      try {
        const cleanNum = normalizeLookupId(customerNumber);
        const idempotencyKey = `fetch_${serviceCategory}_${operatorDetails.opid}_${cleanNum}`.slice(0, 80);
        const initRes = await initiateBbpsFetchFee({
          serviceCategory,
          opid: operatorDetails.opid,
          customerNumber,
          idempotencyKey,
        });

        if (!initRes.required || initRes.alreadyCollected) {
          const confirmedId =
            initRes.record?.fetchOrderId || matchingVerifiedFetchOrder?.fetchOrderId || '';
          setVerifiedFetchOrderId(confirmedId);
          setActiveFetchOrder(null);
          await executeLiveBillFetch(confirmedId);
          return;
        }

        if (initRes.record) {
          // Persist or load idempotent Firestore fetch order doc
          const fsOrder = await createBbpsFetchOrderDoc({
            fetchOrderId: initRes.record.fetchOrderId,
            userId: activeUser.uid,
            userEmail: activeUser.email || '',
            serviceCategory,
            opid: operatorDetails.opid,
            billerName: operatorDetails.operatorName,
            customerNumber,
            idempotencyKey: initRes.record.idempotencyKey,
            fetching_fee: initRes.fetching_fee,
            reused: Boolean(initRes.reused),
          });

          const effectiveStatus =
            fsOrder.status === 'verified'
              ? 'verified'
              : initRes.record.status === 'payment_pending' || fsOrder.status === 'payment_pending'
                ? 'payment_pending'
                : 'awaiting_payment';

          setActiveFetchOrder({
            ...fsOrder,
            status: effectiveStatus,
            utr: fsOrder.utr || initRes.record.utr || '',
          });

          if (effectiveStatus === 'payment_pending') {
            setActionNotice(
              `Your ₹${initRes.fetching_fee} fetching fee UTR is awaiting verification. No duplicate fee will be charged when you refresh.`,
            );
          } else if (initRes.reused) {
            setActionNotice(
              `Resumed existing ₹${initRes.fetching_fee} fetching fee order (${initRes.record.fetchOrderId}). No duplicate charge created.`,
            );
          }
          await loadUserHistory();
        }
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Unable to initiate bill fetch.');
      } finally {
        setValidating(false);
      }
      return;
    }

    // FASTag (or any service with fetchingFee === 0): fetch live details directly with zero fee
    await executeLiveBillFetch('');
  };

  const handleCashfreeFetchFeeVerified = async (
    cfOrder: CashfreeOrderDto,
    cfTx: CashfreeTransactionDto | null,
  ) => {
    if (!user || !activeFetchOrder) return;
    if (activeFetchOrder.status !== 'awaiting_payment') return;

    setSubmittingFetchUtr(true);
    setActionError('');
    setActionNotice('');
    try {
      const refCode = buildFirestoreRefFromCashfree(cfOrder, cfTx);
      await submitBbpsFetchOrderUtr({
        fetchOrderId: activeFetchOrder.fetchOrderId,
        utr: refCode,
        screenshotUrl: '',
        userUid: user.uid,
        userEmail: user.email || '',
      });
      await markCashfreeFirestoreSynced(activeFetchOrder.fetchOrderId, {
        cashfreeOrderId: cfOrder.cashfreeOrderId,
        firestorePaymentId: activeFetchOrder.fetchOrderId,
      }).catch(() => undefined);
      setActiveFetchOrder({
        ...activeFetchOrder,
        utr: refCode,
        screenshotUrl: '',
        status: 'payment_pending',
      });
      setActionNotice(
        `Cashfree payment verified (${refCode}) for Fetching Fee Order ${activeFetchOrder.fetchOrderId} (₹${activeFetchOrder.fetching_fee}). Queued for Admin reconciliation.`,
      );
      await loadUserHistory();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not sync fetching fee payment.');
    } finally {
      setSubmittingFetchUtr(false);
    }
  };

  const resolvedBillAmount = useMemo(() => {
    if (
      serviceCategory !== 'fastag' &&
      operatorDetails?.billFetchSupported &&
      validationResult?.valid &&
      validationResult.dueAmount > 0 &&
      !operatorDetails.allowManualAmount
    ) {
      return validationResult.dueAmount;
    }
    const n = Number(manualAmount);
    if (Number.isFinite(n) && n > 0) return n;
    if (validationResult?.valid && validationResult.dueAmount > 0) return validationResult.dueAmount;
    return 0;
  }, [serviceCategory, operatorDetails, validationResult, manualAmount]);

  // Display preview only; authoritative calculation happens strictly on the server before creating order
  const previewTotalPayable =
    resolvedBillAmount > 0 ? Number((resolvedBillAmount + paymentServiceFee).toFixed(2)) : 0;

  const canProceedWithoutFetch = Boolean(
    operatorDetails && (!operatorDetails.billFetchSupported || (serviceCategory === 'fastag' && manualFallbackActive)),
  );

  const matchingReportOrder = useMemo(() => {
    if (serviceCategory !== 'echallan' || !primaryCustomerNumber) return null;
    const norm = normalizeLookupId(primaryCustomerNumber);
    return (
      userReportOrders.find(
        (o) =>
          normalizeLookupId(o.queryNumber) === norm &&
          (o.status === 'approved' || o.status === 'payment_pending' || o.status === 'awaiting_payment'),
      ) || null
    );
  }, [serviceCategory, primaryCustomerNumber, userReportOrders]);

  const handleOrderEchallanReport = async () => {
    if (!operatorDetails || (!validationResult?.valid && !validationResult?.noBillFound)) return;
    setActionError('');
    setActionNotice('');

    const activeUser = auth.currentUser || user;
    if (!activeUser || !activeUser.emailVerified) {
      openAuthModal(
        `Sign in to pay ₹${echallanReportPrice} and instantly download your verified eChallan PDF Report.`,
        () => {
          void handleOrderEchallanReport();
        },
      );
      return;
    }

    const cleanQuery = normalizeLookupId(primaryCustomerNumber).slice(0, 32);
    if (cleanQuery.length < 4) {
      setActionError('Enter a valid vehicle or challan number (at least 4 characters) to generate a report.');
      return;
    }

    const opidTag = `opid:${operatorDetails.opid}`.slice(0, 16);
    setCreatingReportOrder(true);
    try {
      const existing = await findDuplicateActiveOrder(activeUser.uid, 'echallan', cleanQuery, opidTag);
      if (existing) {
        navigate(`/payment/${existing.orderId}`);
        return;
      }

      const validated = await validateNewOrder({
        serviceType: 'echallan',
        queryNumber: cleanQuery,
        dob: opidTag,
      });

      await createOrderDoc({
        orderId: validated.orderId,
        userId: activeUser.uid,
        userPhone: profile?.phoneNumber || activeUser.phoneNumber || '',
        userEmail: activeUser.email || '',
        serviceType: 'echallan',
        queryNumber: cleanQuery,
        dob: opidTag,
        amount: validated.expectedAmount ?? echallanReportPrice,
        mode: validated.mode === 'demo' ? 'demo' : 'production',
      });

      navigate(`/payment/${validated.orderId}`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to create eChallan PDF report order.',
      );
    } finally {
      setCreatingReportOrder(false);
    }
  };

  const handleProceedToUpi = async () => {
    setActionError('');
    setActionNotice('');

    if (!operatorDetails) {
      setActionError('Select a biller first.');
      return;
    }
    if (!validateRequiredParamInputs()) return;

    if (operatorDetails.billFetchSupported && !validationResult?.valid && !canProceedWithoutFetch) {
      setActionError('Fetch live details on VahanJankari first before proceeding to payment.');
      return;
    }

    if (resolvedBillAmount < operatorDetails.minAmount || resolvedBillAmount > operatorDetails.maxAmount) {
      setActionError(
        `Enter an amount between ₹${operatorDetails.minAmount} and ₹${operatorDetails.maxAmount} as required by ${operatorDetails.operatorName}.`,
      );
      return;
    }

    const activeUser = auth.currentUser || user;
    if (!activeUser || !activeUser.emailVerified) {
      const feeText =
        paymentServiceFee > 0
          ? `₹${resolvedBillAmount} + ₹${paymentServiceFee} payment service fee`
          : `₹${resolvedBillAmount} with ₹0 service fee`;
      openAuthModal(
        `Sign in with Google to continue your ${kwikServiceFilter} transaction (${feeText}).`,
        () => {
          void handleProceedToUpi();
        },
      );
      return;
    }

    setCreatingTx(true);
    try {
      const customerNumber = primaryCustomerNumber;
      const cleanNum = normalizeLookupId(customerNumber);
      const refSlug = (validationResult?.referenceId || new Date().toISOString().slice(0, 10))
        .replace(/[^A-Za-z0-9]/g, '')
        .slice(0, 24);
      const idempotencyKey =
        `pay_${serviceCategory}_${operatorDetails.opid}_${cleanNum}_${Math.round(resolvedBillAmount * 100)}_${refSlug}`.slice(
          0,
          80,
        );

      const effectiveFetchOrderId =
        verifiedFetchOrderId || matchingVerifiedFetchOrder?.fetchOrderId || '';

      // Server-authoritative fee calculation & idempotency guard (never trusts frontend amounts)
      const { quote, reused } = await calculateServerBbpsFee({
        serviceCategory,
        opid: operatorDetails.opid,
        customerNumber,
        billAmount: resolvedBillAmount,
        idempotencyKey,
        fetchOrderId: effectiveFetchOrderId || undefined,
      });

      const tx = await createBbpsTransactionDoc({
        txId: quote.txId,
        userId: activeUser.uid,
        userEmail: activeUser.email || '',
        serviceCategory,
        opid: operatorDetails.opid,
        billerName: operatorDetails.operatorName,
        customerNumber,
        customerName: validationResult?.customerName || '',
        mappedParams: paramValues,
        original_bill_amount: quote.original_bill_amount,
        fetching_fee: quote.fetching_fee,
        payment_service_fee: quote.payment_service_fee,
        final_payable_amount: quote.final_payable_amount,
        fee_status: quote.fee_status,
        idempotencyKey: quote.idempotencyKey,
        fetchOrderId: quote.fetchOrderId || '',
        referenceId: validationResult?.referenceId || '',
        validationResponse: validationResult?.rawResponse || null,
        environment,
        reused: Boolean(reused),
      });

      setActiveTx(tx);
      if (reused) {
        setActionNotice(`Resumed existing payment order ${tx.txId} (duplicate deduction prevented).`);
      }
      await loadUserHistory();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to initiate UPI payment order.');
    } finally {
      setCreatingTx(false);
    }
  };

  const handleCashfreeBbpsVerified = async (
    cfOrder: CashfreeOrderDto,
    cfTx: CashfreeTransactionDto | null,
  ) => {
    if (!user || !activeTx) return;
    if (activeTx.portalPaymentStatus !== 'awaiting_payment') return;

    setSubmittingUtr(true);
    setActionError('');
    try {
      const refCode = buildFirestoreRefFromCashfree(cfOrder, cfTx);
      await submitBbpsTransactionUtr({
        txId: activeTx.txId,
        utr: refCode,
        screenshotUrl: '',
        userUid: user.uid,
        userEmail: user.email || '',
      });
      await markCashfreeFirestoreSynced(activeTx.txId, {
        cashfreeOrderId: cfOrder.cashfreeOrderId,
        firestorePaymentId: activeTx.txId,
      }).catch(() => undefined);
      setActiveTx({
        ...activeTx,
        utr: refCode,
        screenshotUrl: '',
        portalPaymentStatus: 'payment_pending',
      });
      setActionNotice(
        `Cashfree payment verified (${refCode}) for ${activeTx.txId}. Queued for Admin BBPS execution — your PDF receipt unlocks strictly after BBPS confirms SUCCESS.`,
      );
      await loadUserHistory();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not record Cashfree payment.');
    } finally {
      setSubmittingUtr(false);
    }
  };

  const handleCheckLiveStatus = async (tx: BbpsTransactionDoc) => {
    if (!tx.kwikOrderId) return;
    setCheckingStatusId(tx.txId);
    setActionError('');
    try {
      const res = await checkBbpsStatus({
        serviceCategory: tx.serviceCategory,
        orderId: tx.kwikOrderId,
      });
      setLiveStatuses((prev) => ({
        ...prev,
        [tx.txId]: { status: res.providerStatus, message: res.message },
      }));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not check live VahanJankari status.');
    } finally {
      setCheckingStatusId('');
    }
  };

  const handleDownloadReceipt = async (tx: BbpsTransactionDoc) => {
    if (tx.providerStatus !== 'SUCCESS' || !tx.kwikOrderId) return;
    setDownloadingId(tx.txId);
    setActionError('');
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
      setActionError(err instanceof Error ? err.message : 'Unable to download receipt PDF.');
    } finally {
      setDownloadingId('');
    }
  };

  return (
    <div className="space-y-8">
      {/* Step 1: Dynamic Biller Selection (Zero Hardcoding) */}
      <div className="surface-card p-6 sm:p-8 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-ink dark:text-white flex items-center gap-2">
              <Building2 className="w-4 h-4 text-royal-600 dark:text-blue-400" />
              {serviceCategory === 'fastag'
                ? '01. Select FASTag Issuer Bank'
                : '01. Select eChallan Biller'}
            </h2>
            <p className="text-xs text-muted dark:text-slate-400 mt-0.5">
              {serviceCategory === 'fastag' ? (
                <>
                  Service fee:{' '}
                  <strong className="text-emerald-700 dark:text-emerald-400">
                    ₹{paymentServiceFee}
                  </strong>{' '}
                  (Fetching: ₹{fetchingFee})
                  {environment === 'uat' ? ' · UAT Mode' : ' · Live BBPS'}
                </>
              ) : (
                <>
                  Fetching fee:{' '}
                  <strong className="text-ink dark:text-slate-200">₹{fetchingFee}</strong>
                  {environment === 'uat' ? ' · UAT Mode' : ' · Live BBPS'}
                </>
              )}
            </p>
          </div>
        </div>

        {loadingBillers && (
          <div className="h-12 bg-slate-100 dark:bg-slate-800 rounded-lg animate-pulse" />
        )}

        {!loadingBillers && billerError && (
          <div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1 leading-relaxed">
              <div className="font-semibold">VahanJankari BBPS Biller List Unavailable</div>
              <p>{billerError}</p>
            </div>
          </div>
        )}

        {!loadingBillers && billerNotice && (
          <div className="p-3.5 rounded-lg bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900 flex items-start gap-2.5 text-xs text-sky-900 dark:text-sky-200">
            <AlertCircle className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">{billerNotice}</p>
          </div>
        )}

        {!loadingBillers && !billerError && safeBillers.length === 0 && !billerNotice && (
          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
            No {kwikServiceFilter} billers are available right now. Please check back shortly.
          </div>
        )}

        {!loadingBillers && safeBillers.length > 0 && (
          <div className="space-y-3">
            {safeBillers.length > 5 && (
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={billerSearch}
                  onChange={(e) => setBillerSearch(e.target.value)}
                  placeholder={`Search ${safeBillers.length} ${kwikServiceFilter} billers...`}
                  className="vj-input w-full pl-10 pr-4 py-2.5 text-sm"
                />
              </div>
            )}

            <div>
              <label
                htmlFor={`bbps-biller-${serviceCategory}`}
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Available {kwikServiceFilter} Billers ({filteredBillers.length})
              </label>
              <select
                id={`bbps-biller-${serviceCategory}`}
                value={selectedOpid}
                onChange={(e) => handleSelectBiller(e.target.value)}
                className="vj-input w-full px-3.5 py-3 text-sm"
              >
                <option value="">-- Select {kwikServiceFilter} Biller --</option>
                {filteredBillers.map((b) => (
                  <option key={b.opid} value={b.opid}>
                    {b.operatorName} (OPID: {b.opid})
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* Step 2: Stored Operator Parameters */}
        {loadingOperator && (
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3 animate-pulse">
            <div className="h-4 w-48 bg-slate-200 dark:bg-slate-800 rounded" />
            <div className="h-11 bg-slate-100 dark:bg-slate-800 rounded-lg" />
          </div>
        )}

        {!loadingOperator && !operatorDetails && operatorUnavailableMsg && (
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
              <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1 leading-relaxed">
                <div className="font-semibold">Biller Details Pending Synchronization</div>
                <p>{operatorUnavailableMsg}</p>
              </div>
            </div>
          </div>
        )}

        {operatorDetails && !loadingOperator && (
          <form
            onSubmit={
              operatorDetails.billFetchSupported && !canProceedWithoutFetch
                ? handleFetchBillDetails
                : (e) => {
                    e.preventDefault();
                    void handleProceedToUpi();
                  }
            }
            className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-4 py-3">
              <div className="font-semibold text-navy-950 dark:text-white">
                {operatorDetails.operatorName}{' '}
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  (OPID: {operatorDetails.opid})
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-300">
                <span>
                  Bill Fetch:{' '}
                  <strong
                    className={
                      operatorDetails.billFetchSupported
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }
                  >
                    {operatorDetails.billFetchSupported ? 'Supported' : 'Manual Amount'}
                  </strong>
                </span>
                <span className="tabular-nums">
                  Range: ₹{operatorDetails.minAmount ?? 1}–₹
                  {(operatorDetails.maxAmount ?? 100000).toLocaleString('en-IN')}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {(operatorDetails.requiredParams || []).map((param) => (
                <div key={param.slot}>
                  <label
                    htmlFor={`param-${param.slot}`}
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    {param.label} {param.required && '*'}{' '}
                    <span className="font-mono text-[11px] font-normal text-slate-400">
                      ({param.slot})
                    </span>
                  </label>
                  <input
                    id={`param-${param.slot}`}
                    type={param.dataType === 'date' ? 'date' : 'text'}
                    required={param.required}
                    maxLength={param.maxLength}
                    value={paramValues[param.slot] || ''}
                    onChange={(e) =>
                      setParamValues((prev) => ({
                        ...prev,
                        [param.slot]:
                          param.dataType === 'alphanumeric'
                            ? e.target.value.replace(/[\s-]+/g, '').toUpperCase()
                            : e.target.value,
                      }))
                    }
                    placeholder={param.placeholder}
                    className="vj-input w-full px-3.5 py-2.5 text-sm font-mono"
                  />
                </div>
              ))}

              {(!operatorDetails.billFetchSupported ||
                operatorDetails.allowManualAmount ||
                canProceedWithoutFetch) && (
                <div>
                  <label
                    htmlFor={`manual-amt-${serviceCategory}`}
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    {serviceCategory === 'fastag' ? 'Recharge Amount (₹) *' : 'Challan Amount (₹) *'}
                  </label>
                  <input
                    id={`manual-amt-${serviceCategory}`}
                    type="number"
                    min={operatorDetails.minAmount}
                    max={operatorDetails.maxAmount}
                    step="1"
                    required={!operatorDetails.billFetchSupported || canProceedWithoutFetch}
                    value={manualAmount}
                    onChange={(e) => setManualAmount(e.target.value)}
                    placeholder={`₹${operatorDetails.minAmount} – ₹${operatorDetails.maxAmount}`}
                    className="vj-input w-full px-3.5 py-2.5 text-sm font-mono"
                  />
                </div>
              )}
            </div>

            {/* Stage 1 Fetching Fee Notice (eChallan shows ONLY ₹3 fetching fee; NEVER displays ₹40 here) */}
            {operatorDetails.billFetchSupported && !canProceedWithoutFetch && fetchingFee > 0 && (
              matchingVerifiedFetchOrder ? (
                <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 flex items-center gap-2.5 text-xs text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>
                    <strong>Fetching Fee Verified (₹{matchingVerifiedFetchOrder.fetching_fee})</strong> — Order{' '}
                    <span className="font-mono">{matchingVerifiedFetchOrder.fetchOrderId}</span>. You can fetch live challan details without paying again.
                  </span>
                </div>
              ) : (
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-hairline dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <span>
                    Live {kwikServiceFilter} Fetching Fee:{' '}
                    <strong className="font-mono text-navy-900 dark:text-white">₹{fetchingFee}</strong>
                  </span>
                  <span className="text-muted dark:text-slate-400">
                    Charged once per lookup · retries do not deduct twice
                  </span>
                </div>
              )
            )}

            <div className="flex flex-wrap items-center gap-3">
              {operatorDetails.billFetchSupported && !canProceedWithoutFetch ? (
                <button
                  type="submit"
                  disabled={validating}
                  className="btn-press inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-lg transition-colors"
                >
                  {validating
                    ? 'Fetching Live Details...'
                    : fetchingFee > 0 && !matchingVerifiedFetchOrder
                      ? `Fetch Live Details (₹${fetchingFee} Fetching Fee)`
                      : 'Fetch Live Details'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={creatingTx || resolvedBillAmount <= 0}
                  className="btn-press inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-lg transition-colors"
                >
                  {creatingTx
                    ? 'Creating Payment Order...'
                    : paymentServiceFee > 0
                      ? `Proceed to Pay ₹${previewTotalPayable} (incl. ₹${paymentServiceFee} payment service fee)`
                      : `Proceed to Pay ₹${previewTotalPayable || 0} (₹0 Service Fee)`}
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </form>
        )}

        {actionError && (
          <div className="p-4 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 flex items-start gap-2.5 text-xs text-red-800 dark:text-red-300">
            <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{actionError}</span>
          </div>
        )}

        {actionNotice && (
          <div className="p-4 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 flex items-start gap-2.5 text-xs text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{actionNotice}</span>
          </div>
        )}
      </div>

      {/* Step 2b: Fetching Fee Collection Panel (Cashfree ONLY) */}
      {activeFetchOrder && activeFetchOrder.status !== 'verified' && (
        <div className="surface-card p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-hairline dark:border-slate-800">
            <div>
              <p className="text-xs font-mono text-muted dark:text-slate-400">
                Fetch Fee Order {activeFetchOrder.fetchOrderId}
              </p>
              <h3 className="font-display text-lg font-bold text-ink dark:text-white mt-0.5">
                Pay ₹{activeFetchOrder.fetching_fee} Fetching Fee to Retrieve Live {kwikServiceFilter} Details
              </h3>
            </div>
            <StatusLabel
              tone="warning"
              label={
                activeFetchOrder.status === 'payment_pending'
                  ? 'Cashfree Verified — Pending Admin Approval'
                  : 'Awaiting Cashfree Payment'
              }
            />
          </div>

          {activeFetchOrder.status === 'awaiting_payment' ? (
            <CashfreeCheckoutCard
              vahanOrderId={activeFetchOrder.fetchOrderId}
              purpose="echallan_fetch"
              expectedAmountHint={activeFetchOrder.fetching_fee}
              customerName={profile?.displayName || user?.displayName || ''}
              customerPhone={profile?.phoneNumber || ''}
              description={`eChallan Fetch Fee ${activeFetchOrder.fetchOrderId}`}
              compact
              autoLaunch
              firestoreSyncing={submittingFetchUtr}
              onServerVerified={handleCashfreeFetchFeeVerified}
            />
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-hairline dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300">
              <div className="flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Payment Ref <strong className="font-mono">{activeFetchOrder.utr}</strong> is recorded for your ₹
                  {activeFetchOrder.fetching_fee} fetching fee. Once confirmed by Admin, click the button to load live challan details without paying again.
                </span>
              </div>
              <button
                type="button"
                disabled={validating}
                onClick={() => void handleFetchBillDetails()}
                className="btn-press inline-flex items-center justify-center gap-1.5 px-4 py-2 font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-lg whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${validating ? 'animate-spin' : ''}`} />
                {validating ? 'Checking...' : 'Check Verification & Fetch'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Step 3a: Confirmed Zero-Dues / No Pending Bill Card */}
      {validationResult && !validationResult.valid && validationResult.noBillFound && operatorDetails && (
        <div className="surface-card overflow-hidden border border-emerald-200 dark:border-emerald-900/70">
          <div className="px-6 py-4 bg-emerald-700 text-white flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-200 shrink-0" />
              <div>
                <p className="text-xs text-emerald-100">
                  {serviceCategory === 'echallan'
                    ? 'Live eChallan Status · Clear (₹0 Due)'
                    : 'Live BBPS Status · No Bill Due'}
                </p>
                <h3 className="font-display text-base font-bold mt-0.5">
                  {serviceCategory === 'echallan'
                    ? `No Pending eChallan Found under ${operatorDetails.operatorName}`
                    : `No Active Bill Due under ${operatorDetails.operatorName}`}
                </h3>
              </div>
            </div>
            <span className="text-xs font-mono text-emerald-100">
              OPID: {operatorDetails.opid}
            </span>
          </div>
          <div className="p-6 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-hairline dark:border-slate-700">
                <p className="text-muted dark:text-slate-400">Vehicle / Query Number</p>
                <p className="font-mono text-sm font-bold text-ink dark:text-white mt-1">
                  {normalizeLookupId(primaryCustomerNumber) || '—'}
                </p>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-hairline dark:border-slate-700">
                <p className="text-muted dark:text-slate-400">Selected Biller</p>
                <p className="text-sm font-semibold text-ink dark:text-white mt-1">
                  {operatorDetails.operatorName}
                </p>
              </div>
              <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                <p className="text-emerald-700 dark:text-emerald-300">Pending Dues</p>
                <p className="font-mono text-sm font-bold text-emerald-800 dark:text-emerald-200 mt-1">
                  ₹0 (No Pending Challan)
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {validationResult.statusMessage}
            </p>

            {serviceCategory === 'echallan' && (
              <div className="p-5 rounded-xl border border-royal-600/20 dark:border-blue-500/30 bg-blue-50/40 dark:bg-blue-950/20 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-royal-600 dark:text-blue-400">
                    <FileText className="w-4 h-4" />
                    <span>Clear eChallan Status PDF Report · ₹{echallanReportPrice}</span>
                  </div>
                  <p className="text-xs text-muted dark:text-slate-300 leading-relaxed max-w-2xl">
                    Need a formatted VahanJankari PDF proof showing ₹0 pending dues for{' '}
                    <strong className="font-mono text-ink dark:text-white">
                      {normalizeLookupId(primaryCustomerNumber)}
                    </strong>
                    ? Pay ₹{echallanReportPrice} securely via Cashfree and download your verified report after Admin approval.
                  </p>
                </div>
                <div className="shrink-0">
                  {matchingReportOrder?.status === 'approved' ? (
                    <Link
                      to={`/payment/${matchingReportOrder.orderId}`}
                      className="btn-press inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
                    >
                      <Download className="w-4 h-4" />
                      View &amp; Download PDF Report
                    </Link>
                  ) : matchingReportOrder ? (
                    <Link
                      to={`/payment/${matchingReportOrder.orderId}`}
                      className="btn-press inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg whitespace-nowrap"
                    >
                      <Clock className="w-4 h-4" />
                      {matchingReportOrder.status === 'payment_pending'
                        ? 'Check Approval Status'
                        : `Complete ₹${matchingReportOrder.amount} Payment`}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      disabled={creatingReportOrder}
                      onClick={() => void handleOrderEchallanReport()}
                      className="btn-press inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-navy-900 dark:bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-lg whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      {creatingReportOrder
                        ? 'Creating Report Order...'
                        : `Pay ₹${echallanReportPrice} & Download Report`}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Step 3: Live Validation Response & Transparent Payment Breakdown */}
      {validationResult && validationResult.valid && operatorDetails && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 surface-card overflow-hidden">
            <div className="px-6 py-4 bg-navy-900 text-white flex items-center justify-between gap-4">
              <div>
                <p className="text-xs text-slate-300">Live VahanJankari BBPS Details</p>
                <h3 className="font-display text-base font-bold mt-0.5">{operatorDetails.operatorName}</h3>
              </div>
              <span className="text-xs font-mono text-emerald-300">
                OPID: {operatorDetails.opid}
              </span>
            </div>
            <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {[
                ['Customer / Owner Name', validationResult.customerName],
                ['Bill / Challan Number', validationResult.billNumber || '—'],
                ['Due / Outstanding Amount', `₹${(validationResult.dueAmount ?? 0).toLocaleString('en-IN')}`],
                ['Bill Date', validationResult.billDate || '—'],
                ['Due Date', validationResult.dueDate || '—'],
                ['VahanJankari Reference ID', validationResult.referenceId || '—'],
              ].map(([label, val]) => (
                <div key={label} className="px-6 py-3 grid grid-cols-1 sm:grid-cols-12 gap-1">
                  <dt className="sm:col-span-5 text-xs text-muted dark:text-slate-400">{label}</dt>
                  <dd className="sm:col-span-7 text-xs sm:text-sm font-mono font-semibold text-ink dark:text-white break-words">
                    {val}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="lg:col-span-5 surface-card p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-ink dark:text-white">
              Payment Confirmation Summary
            </h3>

            {(serviceCategory === 'fastag' || operatorDetails.allowManualAmount) && (
              <div>
                <label
                  htmlFor={`fetched-amt-${serviceCategory}`}
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Recharge / Payment Amount (₹)
                </label>
                <input
                  id={`fetched-amt-${serviceCategory}`}
                  type="number"
                  min={operatorDetails.minAmount}
                  max={operatorDetails.maxAmount}
                  value={manualAmount}
                  onChange={(e) => setManualAmount(e.target.value)}
                  placeholder={`₹${operatorDetails.minAmount} – ₹${operatorDetails.maxAmount}`}
                  className="vj-input w-full px-3.5 py-2.5 text-sm font-mono"
                />
              </div>
            )}

            <div className="space-y-2 text-sm border-y border-hairline dark:border-slate-800 py-3">
              <div className="flex justify-between">
                <span className="text-muted dark:text-slate-400">
                  {serviceCategory === 'fastag' ? 'Bill Amount' : 'Challan Amount'}
                </span>
                <span className="font-mono font-semibold text-ink dark:text-white tabular-nums">
                  ₹{resolvedBillAmount.toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted dark:text-slate-400">
                  {serviceCategory === 'fastag' ? 'Service Fee' : 'Payment Service Fee'}
                </span>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    paymentServiceFee === 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-ink dark:text-white'
                  }`}
                >
                  ₹{paymentServiceFee.toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex justify-between pt-2 border-t border-hairline dark:border-slate-800 text-base font-bold">
                <span className="text-ink dark:text-white">Total Payable</span>
                <span className="font-mono text-royal-600 dark:text-blue-400 tabular-nums">
                  ₹{previewTotalPayable.toLocaleString('en-IN')}
                </span>
              </div>
            </div>

            {serviceCategory === 'echallan' && fetchingFee > 0 && (
              <p className="text-[11px] text-muted dark:text-slate-400 leading-relaxed">
                Your ₹{fetchingFee} bill fetching fee was already collected separately and is{' '}
                <strong className="text-ink dark:text-slate-200">not added again</strong> to this payment.
              </p>
            )}

            <button
              type="button"
              disabled={creatingTx || resolvedBillAmount <= 0}
              onClick={() => void handleProceedToUpi()}
              className="btn-press w-full inline-flex items-center justify-center gap-2 py-3 px-5 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-lg transition-colors"
            >
              {creatingTx ? 'Calculating & Preparing Cashfree...' : `Proceed to Pay ₹${previewTotalPayable.toLocaleString('en-IN')} with Cashfree`}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {serviceCategory === 'echallan' && (
            <div className="lg:col-span-12 surface-card p-6 border-2 border-royal-600/20 dark:border-blue-500/30 bg-blue-50/40 dark:bg-blue-950/20 flex flex-col md:flex-row md:items-center justify-between gap-5">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-royal-600 dark:text-blue-400">
                  <FileText className="w-4 h-4" />
                  <span>eChallan PDF Report Download · ₹{echallanReportPrice}</span>
                </div>
                <h3 className="font-display text-base sm:text-lg font-bold text-ink dark:text-white">
                  {matchingReportOrder?.status === 'approved'
                    ? 'Your eChallan PDF Report is Approved & Ready to Download'
                    : matchingReportOrder?.status === 'payment_pending'
                      ? 'Your ₹' + matchingReportOrder.amount + ' Report Payment is Awaiting Admin Approval'
                      : `Download Verified eChallan PDF Report (₹${echallanReportPrice})`}
                </h3>
                <p className="text-xs text-muted dark:text-slate-300 max-w-2xl leading-relaxed">
                  {matchingReportOrder?.status === 'approved'
                    ? `Order ${matchingReportOrder.orderId} has been approved by Admin. Open your unlocked report to view and download the PDF anytime.`
                    : matchingReportOrder?.status === 'payment_pending'
                      ? `Payment Ref ${matchingReportOrder.utr} has been recorded for Order ${matchingReportOrder.orderId}. Once Admin approves your ₹${matchingReportOrder.amount} payment, your PDF report will appear here and in your dashboard.`
                      : `Live eChallan fetching is 100% FREE. To download the formatted VahanJankari PDF Report, pay ₹${echallanReportPrice} securely via Cashfree — your report unlocks immediately after Admin approval.`}
                </p>
              </div>
              <div className="shrink-0">
                {matchingReportOrder?.status === 'approved' ? (
                  <Link
                    to={`/payment/${matchingReportOrder.orderId}`}
                    className="btn-press inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
                  >
                    <Download className="w-4 h-4" />
                    View &amp; Download PDF Report
                  </Link>
                ) : matchingReportOrder ? (
                  <Link
                    to={`/payment/${matchingReportOrder.orderId}`}
                    className="btn-press inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg whitespace-nowrap"
                  >
                    <Clock className="w-4 h-4" />
                    {matchingReportOrder.status === 'payment_pending'
                      ? 'Check Approval Status'
                      : `Complete ₹${matchingReportOrder.amount} Payment`}
                  </Link>
                ) : (
                  <button
                    type="button"
                    disabled={creatingReportOrder}
                    onClick={() => void handleOrderEchallanReport()}
                    className="btn-press inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-navy-900 dark:bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    {creatingReportOrder
                      ? 'Creating Report Order...'
                      : `Pay ₹${echallanReportPrice} & Download Report`}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Step 4: Cashfree Hosted Checkout (Cashfree ONLY — zero QR or manual UTR inputs) */}
      {activeTx && (
        <div className="surface-card p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-hairline dark:border-slate-800">
            <div>
              <p className="text-xs font-mono text-muted dark:text-slate-400">
                Portal Transaction {activeTx.txId}
              </p>
              <h3 className="font-display text-lg font-bold text-ink dark:text-white mt-0.5">
                Pay ₹{(activeTx.final_payable_amount ?? activeTx.totalPayable).toLocaleString('en-IN')} via Cashfree
              </h3>
            </div>
            <StatusLabel
              tone="warning"
              label={
                activeTx.portalPaymentStatus === 'payment_pending'
                  ? 'Cashfree Verified — Pending Admin BBPS Execution'
                  : 'Awaiting Cashfree Payment'
              }
            />
          </div>

          {activeTx.portalPaymentStatus === 'awaiting_payment' ? (
            <div className="space-y-4">
              <CashfreeCheckoutCard
                vahanOrderId={activeTx.txId}
                purpose={serviceCategory === 'fastag' ? 'fastag_payment' : 'echallan_payment'}
                expectedAmountHint={activeTx.final_payable_amount ?? activeTx.totalPayable}
                customerName={profile?.displayName || user?.displayName || ''}
                customerPhone={profile?.phoneNumber || ''}
                description={`${kwikServiceFilter} Payment ${activeTx.txId}`}
                compact
                autoLaunch
                firestoreSyncing={submittingUtr}
                onServerVerified={handleCashfreeBbpsVerified}
              />

              <p className="text-xs text-muted dark:text-slate-400 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-royal-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <span>
                  After Cashfree verifies your payment, VahanJankari BBPS execution runs under Admin
                  approval, and your PDF receipt unlocks strictly when BBPS confirms{' '}
                  <strong>SUCCESS</strong>.
                </span>
              </p>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-hairline dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 flex items-start gap-2.5">
              <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>
                Payment Ref <strong className="font-mono">{activeTx.utr}</strong> is recorded for
                Admin review and BBPS settlement. Track live execution status and download your
                confirmed PDF receipt in the transaction history below or in your Dashboard.
              </span>
            </div>
          )}
        </div>
      )}

      {/* Step 4b: User's eChallan PDF Report Orders (₹10 Admin-Verified Reports) */}
      {user && serviceCategory === 'echallan' && userReportOrders.length > 0 && (
        <div className="surface-card overflow-hidden">
          <div className="px-6 py-4 border-b border-hairline dark:border-slate-800 flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-bold text-ink dark:text-white">
                My eChallan PDF Report Orders ({userReportOrders.length})
              </h2>
              <p className="text-xs text-muted dark:text-slate-400">
                Approved reports unlock instant PDF download right here and in your Dashboard.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadUserHistory()}
              className="text-xs font-semibold text-royal-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingHistory ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {userReportOrders.map((ord) => (
              <div
                key={ord.orderId}
                className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs"
              >
                <div className="space-y-1">
                  <div className="font-mono text-slate-500 dark:text-slate-400">
                    {ord.orderId} · {formatTs(ord.createdAt)}
                  </div>
                  <div className="font-semibold text-navy-950 dark:text-white text-sm">
                    Vehicle / Challan: <span className="font-mono">{ord.queryNumber}</span> · ₹{ord.amount}
                  </div>
                  <div className="text-slate-600 dark:text-slate-300">
                    Status:{' '}
                    <strong className="capitalize">
                      {ord.status === 'approved'
                        ? 'Approved — PDF Ready'
                        : ord.status === 'payment_pending'
                          ? 'Payment Submitted — Awaiting Admin Approval'
                          : ord.status.replace(/_/g, ' ')}
                    </strong>
                    {ord.utr ? ` · UTR: ${ord.utr}` : ''}
                  </div>
                </div>
                <Link
                  to={`/payment/${ord.orderId}`}
                  className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 font-semibold text-white rounded-lg whitespace-nowrap ${
                    ord.status === 'approved'
                      ? 'bg-emerald-700 hover:bg-emerald-800'
                      : 'bg-royal-600 hover:bg-royal-700'
                  }`}
                >
                  {ord.status === 'approved' ? (
                    <>
                      <Download className="w-3.5 h-3.5" />
                      Download PDF Report
                    </>
                  ) : ord.status === 'awaiting_payment' ? (
                    <>Pay ₹{ord.amount} Now</>
                  ) : (
                    <>View Order Status</>
                  )}
                </Link>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Step 5: User BBPS Transaction History & Status Verification */}
      {user && (
        <div className="surface-card overflow-hidden">
          <div className="px-6 py-4 border-b border-hairline dark:border-slate-800 flex items-center justify-between gap-3">
            <h2 className="font-display text-sm font-bold text-ink dark:text-white">
              Your {serviceCategory === 'fastag' ? 'FASTag Recharge' : 'eChallan BBPS'} Transaction History ({safeHistory.length})
            </h2>
            <button
              type="button"
              onClick={() => void loadUserHistory()}
              className="text-xs font-semibold text-royal-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingHistory ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          {safeHistory.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No {serviceCategory === 'fastag' ? 'FASTag' : 'eChallan'} BBPS transactions yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {safeHistory.map((tx) => {
                const live = liveStatuses[tx.txId];
                const origBill = tx.original_bill_amount ?? tx.billAmount;
                const payFee = tx.payment_service_fee ?? tx.serviceFee;
                const fetchFeeVal = tx.fetching_fee || 0;
                const finalPaid = tx.final_payable_amount ?? tx.totalPayable;

                return (
                  <div
                    key={tx.txId}
                    className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="font-mono text-slate-500 dark:text-slate-400">
                        {tx.txId} {tx.kwikOrderId ? `· Order: ${tx.kwikOrderId}` : ''} · {formatTs(tx.createdAt)}
                      </div>
                      <div className="font-semibold text-navy-950 dark:text-white text-sm">
                        {tx.billerName} (OPID: {tx.opid}) —{' '}
                        <span className="font-mono">{tx.customerNumber}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600 dark:text-slate-300 tabular-nums">
                        <span>Bill: ₹{origBill}</span>
                        <span>Payment Fee: ₹{payFee}</span>
                        {fetchFeeVal > 0 && <span>Fetch Fee (Sep.): ₹{fetchFeeVal}</span>}
                        <span className="font-semibold text-ink dark:text-white">
                          Total Payable: ₹{finalPaid}
                        </span>
                        <span>
                          Fee Status: <strong>{formatFeeStatus(tx.fee_status)}</strong>
                        </span>
                        <span>
                          Portal:{' '}
                          <strong className="capitalize">
                            {(tx.portalPaymentStatus || 'awaiting_payment').replace(/_/g, ' ')}
                          </strong>
                        </span>
                        <span>
                          Provider:{' '}
                          <strong
                            className={
                              tx.providerStatus === 'SUCCESS'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : tx.providerStatus === 'FAILED'
                                  ? 'text-red-700 dark:text-red-400'
                                  : 'text-amber-700 dark:text-amber-400'
                            }
                          >
                            {tx.providerStatus}
                          </strong>
                        </span>
                      </div>
                      {tx.refundReference && (
                        <div className="font-mono text-amber-700 dark:text-amber-400">
                          Refund Reference: {tx.refundReference}
                        </div>
                      )}
                      {tx.providerMessage && (
                        <div className="text-slate-500 dark:text-slate-400">{tx.providerMessage}</div>
                      )}
                      {live && (
                        <div className="text-navy-800 dark:text-sky-300 font-mono">
                          Live VahanJankari check: <strong>{live.status}</strong> — {live.message}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {tx.providerStatus === 'PENDING' && tx.kwikOrderId && (
                        <button
                          type="button"
                          disabled={checkingStatusId === tx.txId}
                          onClick={() => void handleCheckLiveStatus(tx)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 font-semibold text-navy-800 dark:text-sky-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${checkingStatusId === tx.txId ? 'animate-spin' : ''}`} />
                          Verify Status
                        </button>
                      )}

                      {tx.providerStatus === 'SUCCESS' && tx.kwikOrderId && (
                        <button
                          type="button"
                          disabled={downloadingId === tx.txId}
                          onClick={() => void handleDownloadReceipt(tx)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg"
                        >
                          <Download className="w-3.5 h-3.5" />
                          {downloadingId === tx.txId ? 'Generating...' : 'Download PDF Receipt'}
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
    </div>
  );
}

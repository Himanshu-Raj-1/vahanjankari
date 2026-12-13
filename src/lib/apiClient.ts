import { auth } from './firebase';

export type ProviderStatus = 'SUCCESS' | 'FAILED' | 'PENDING' | 'ERROR';

export interface VehiclePreviewData {
  registrationNumber: string;
  registrationStatus: string;
  manufacturer: string;
  model: string;
  fuelType: string;
  vehicleClass: string;
  registrationYear: string;
  rtoName: string;
  insuranceStatus: string;
  pucStatus: string;
  maskedOwnerName: string;
  maskedChassis: string;
  hasOfficialPdf: boolean;
  lockedFields: string[];
}

export interface DlPreviewData {
  licenceNumber: string;
  status: string;
  maskedHolderName: string;
  issuingRto: string;
  issuingState: string;
  vehicleClasses: string;
  validityStatus: string;
  hasOfficialPdf: boolean;
  lockedFields: string[];
}

export interface ServiceFeeConfig {
  fastagFetchingFee: number;
  fastagPaymentFee: number;
  echallanFetchingFee: number;
  echallanPaymentFee: number;
  echallanReportPrice?: number;
  updatedBy: string;
  updatedAtIso: string;
}

export type BbpsFeeStatus =
  | 'none'
  | 'pending'
  | 'fetch_fee_collected'
  | 'payment_fee_applied'
  | 'failed'
  | 'refunded';

export type FetchOrderStatus =
  | 'awaiting_payment'
  | 'payment_pending'
  | 'verified'
  | 'rejected'
  | 'refunded';

export interface ServerFetchFeeRecord {
  fetchOrderId: string;
  userId: string;
  serviceCategory: 'echallan' | 'fastag';
  opid: string;
  customerNumber: string;
  idempotencyKey: string;
  fetching_fee: number;
  fee_status: BbpsFeeStatus;
  status: FetchOrderStatus;
  utr: string;
  refundReference: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ServerPaymentQuoteRecord {
  txId: string;
  userId: string;
  serviceCategory: 'echallan' | 'fastag';
  opid: string;
  customerNumber: string;
  idempotencyKey: string;
  fetchOrderId: string;
  original_bill_amount: number;
  fetching_fee: number;
  payment_service_fee: number;
  final_payable_amount: number;
  fee_status: BbpsFeeStatus;
  providerStatus: 'NOT_INITIATED' | 'PENDING' | 'SUCCESS' | 'FAILED';
  portalPaymentStatus:
    | 'awaiting_payment'
    | 'payment_pending'
    | 'payment_verified'
    | 'payment_rejected'
    | 'refunded';
  createdAtIso: string;
  updatedAtIso: string;
}

export interface CashfreeErrorDiagnosticsDto {
  httpStatus?: number;
  message?: string;
  code?: string;
  type?: string;
  environment?: 'SANDBOX' | 'PRODUCTION';
  apiVersion?: string;
  source?: string;
  idPreview?: string;
  secretPreview?: string;
  endpoint?: string;
  xApiVersion?: string;
  keyFormatWarnings?: string[];
}

export interface CashfreePublicConfigDto {
  configured: boolean;
  databaseConfigured: boolean;
  ready: boolean;
  environment: 'SANDBOX' | 'PRODUCTION';
  jsMode: 'sandbox' | 'production';
  apiVersion: string;
  webhookPath: string;
  missingVariables: string[];
}

export interface PortalHealthInfo {
  status: string;
  portalMode: 'demo' | 'production';
  paymentGateway?: 'cashfree';
  defaultReportPrice: number;
  partnerReportPrice?: number;
  partnerRegistrationFee?: number;
  echallanReportPrice?: number;
  serviceFees?: ServiceFeeConfig;
  cashfree?: CashfreePublicConfigDto;
  database?: {
    configured: boolean;
    connected: boolean;
    message?: string;
  };
  timestamp: string;
}

export interface Way2ApiRequestLog {
  logId: string;
  timestamp: string;
  provider: 'VahanJankari' | 'Way2API';
  serviceType: 'vehicle' | 'dl';
  endpoint: string;
  queryNumber: string;
  providerStatus: ProviderStatus;
  httpStatus: number;
  charged: boolean | null;
  cached: boolean;
  deduplicated: boolean;
  hasPdf: boolean;
  durationMs: number;
  actorUid: string;
  requestId: string;
  message: string;
}

export type ApiServiceType = 'vehicle' | 'dl' | 'echallan' | 'fastag';

export interface MaskedChallanItemData {
  maskedChallanNumber: string;
  challanAmount: number;
  challanDate: string;
  status: string;
}

export interface EChallanPreviewData {
  maskedVehicleNumber: string;
  registrationNumber: string;
  maskedOwnerName: string;
  challanCount: number;
  totalChallanAmount: number;
  feePerChallan: number;
  serviceFee: number;
  hasOfficialPdf: boolean;
  challans: MaskedChallanItemData[];
  lockedFields: string[];
}

export interface FastagPreviewData {
  maskedVehicleNumber: string;
  registrationNumber: string;
  maskedTagId: string;
  tagStatus: string;
  issuerBank: string;
  vehicleClass: string;
  serviceFee: number;
  hasOfficialPdf: boolean;
  lockedFields: string[];
}

export interface AdminHealthDiagnostics {
  portalMode: 'demo' | 'production';
  provider: string;
  serverStatus: string;
  uptimeSeconds: number;
  vehicleApi: { configured: boolean; endpoint?: string; status: string };
  dlApi: { configured: boolean; endpoint?: string; status: string };
  echallanApi?: { configured: boolean; endpoint?: string; status: string };
  fastagApi?: { configured: boolean; endpoint?: string; status: string };
  billingSummary?: {
    totalCalls: number;
    chargedCalls: number;
    cachedSaves: number;
    successCalls: number;
    failedCalls: number;
    pendingCalls: number;
  };
  recentLogs?: Way2ApiRequestLog[];
  kwikapiBbps?: KwikApiBbpsDiagnostics;
  timestamp: string;
}

export interface BbpsCategorySummary {
  name: string;
  billerCount: number;
  matchesEchallan: boolean;
  matchesFastag: boolean;
}

export interface BbpsBillerItem {
  opid: string;
  operatorName: string;
  serviceType: string;
  bbpsEnabled: boolean;
  billFetchSupported: boolean;
  minAmount: number;
  maxAmount: number;
  status: string;
}

export interface BbpsRequiredParam {
  slot: 'number' | 'opt1' | 'opt2' | 'opt3' | 'opt4' | 'opt5' | 'opt6' | 'opt7' | 'opt8' | 'opt9' | 'opt10';
  name: string;
  label: string;
  placeholder: string;
  dataType: 'text' | 'number' | 'alphanumeric' | 'date';
  minLength: number;
  maxLength: number;
  regex: string;
  required: boolean;
}

export interface BbpsOperatorDetails {
  opid: string;
  operatorName: string;
  serviceType: string;
  bbpsEnabled: boolean;
  billFetchSupported: boolean;
  minAmount: number;
  maxAmount: number;
  allowManualAmount: boolean;
  requiredParams: BbpsRequiredParam[];
  paymentModes?: string[];
  paymentChannels?: string[];
  rawDetails: Record<string, unknown>;
}

export interface PermanentCategoryRecord {
  categoryId: string;
  name: string;
  serviceCategory: 'fastag' | 'echallan' | 'other';
  billerCount: number;
  syncStatus: 'synced' | 'partial' | 'failed';
  fetchedAtIso: string;
}

export type BbpsApiMetricKey =
  | 'fastag_biller_list'
  | 'fastag_biller_details'
  | 'echallan_biller_list'
  | 'echallan_biller_details'
  | 'live_bill_enquiry'
  | 'payment'
  | 'transaction_status';

export interface BbpsApiStatRecord {
  metricKey: BbpsApiMetricKey;
  label: string;
  totalRequests: number;
  successCount: number;
  failedCount: number;
  lastRequestAtIso: string;
  lastStatus: 'idle' | 'SUCCESS' | 'FAILED' | 'ERROR';
  lastMessage: string;
}

export interface BbpsQuotaInfo {
  limit: number | null;
  used: number | null;
  remaining: number | null;
  observedAtIso: string;
}

export interface BbpsSyncRunRecord {
  runId: string;
  syncType: 'initial_all' | 'missing_details' | 'individual_opid' | 'update_biller';
  serviceCategory: 'all' | 'fastag' | 'echallan';
  targetOpid: string;
  actorUid: string;
  actorEmail: string;
  status: 'completed' | 'partial' | 'failed';
  apiCallsMade: number;
  recordsSaved: number;
  recordsFailed: number;
  quotaRemaining: number;
  message: string;
  startedAtIso: string;
  completedAtIso: string;
}

export interface BbpsActiveSyncState {
  inProgress: boolean;
  syncType: string;
  startedAtIso: string;
  progressMessage: string;
}

export interface PermanentBillerRecord extends BbpsBillerItem {
  serviceCategory: 'fastag' | 'echallan';
  status: 'ACTIVE' | 'INACTIVE';
  description: string;
  hasFullDetails: boolean;
  detailsSyncStatus: 'pending' | 'synced' | 'failed';
  detailsSyncedAtIso: string;
  lastApiStatus: string;
  rawBiller: Record<string, unknown>;
  syncStatus: 'synced' | 'failed';
  fetchedAtIso: string;
}

export interface PermanentOperatorDetailRecord extends BbpsOperatorDetails {
  serviceCategory: 'fastag' | 'echallan';
  paymentModes: string[];
  paymentChannels: string[];
  syncStatus: 'synced' | 'failed';
  fetchedAtIso: string;
}

export interface PermanentCacheMeta {
  lastSuccessfulSyncIso: string;
  lastSyncStatus: 'idle' | 'synced' | 'partial' | 'failed';
  apiCallsMade: number;
  failedSyncAttempts: number;
  lastErrorMessage: string;
}

export interface PermanentCacheSnapshot {
  environment: 'uat' | 'production';
  configured: boolean;
  categories: PermanentCategoryRecord[];
  billers: PermanentBillerRecord[];
  operatorDetails: Record<string, PermanentOperatorDetailRecord>;
  counts: {
    totalCategories: number;
    totalBillers: number;
    fastagBillers: number;
    echallanBillers: number;
    totalBillerDetails: number;
    missingFastagDetails: number;
    missingEchallanDetails: number;
    totalMissingDetails: number;
  };
  meta: PermanentCacheMeta;
  apiStats: BbpsApiStatRecord[];
  syncHistory: BbpsSyncRunRecord[];
  quotaInfo: BbpsQuotaInfo;
  activeSync: BbpsActiveSyncState;
  expectedCalls: {
    initialAllBillers: number;
    allMissingDetails: number;
    fastagMissingDetails: number;
    echallanMissingDetails: number;
    individualOpid: number;
  };
}

export interface BbpsValidationResponse {
  valid: boolean;
  providerStatus: 'SUCCESS' | 'PENDING' | 'FAILED';
  opid: string;
  validationOrderId: string;
  referenceId: string;
  customerName: string;
  billNumber: string;
  billDate: string;
  dueDate: string;
  dueAmount: number;
  billPeriod: string;
  statusMessage: string;
  additionalDetails: Record<string, string>;
  rawResponse: Record<string, unknown>;
  environment: 'uat' | 'production';
  fetching_fee?: number;
  fee_status?: BbpsFeeStatus;
  fetchOrderId?: string;
  manualFallbackAllowed?: boolean;
  noBillFound?: boolean;
  providerErrorCode?: string;
}

export interface BbpsPaymentResponse {
  providerStatus: 'SUCCESS' | 'PENDING' | 'FAILED';
  kwikOrderId: string;
  providerTxId: string;
  operatorRef: string;
  bbpsRefId: string;
  opid: string;
  amount: number;
  message: string;
  rawResponse: Record<string, unknown>;
  environment: 'uat' | 'production';
}

export interface BbpsStatusResponse {
  providerStatus: 'SUCCESS' | 'PENDING' | 'FAILED';
  kwikOrderId: string;
  providerTxId: string;
  operatorRef: string;
  bbpsRefId: string;
  amount: number;
  message: string;
  rawResponse: Record<string, unknown>;
  environment: 'uat' | 'production';
}

export interface KwikApiCallLog {
  id: string;
  timestamp: string;
  environment: 'uat' | 'production';
  action: 'categories' | 'billers' | 'operatorFetch' | 'validation' | 'payment' | 'status';
  service: string;
  opid: string;
  orderId: string;
  providerStatus: string;
  httpStatus: number;
  charged: boolean;
  cached: boolean;
  durationMs: number;
  message: string;
}

export interface KwikApiBbpsDiagnostics {
  provider: string;
  environment: 'uat' | 'production';
  configured: boolean;
  endpoints: {
    billers: string;
    operatorFetch: string;
    echallanValidation: string;
    echallanPayment: string;
    echallanStatus: string;
    fastagValidation: string;
    fastagPayment: string;
    fastagStatus: string;
  };
  cachedBillerCount: number;
  cachedOperatorCount: number;
  billingSummary: {
    totalCalls: number;
    chargedCalls: number;
    successCalls: number;
    pendingCalls: number;
    failedCalls: number;
  };
  recentCalls: KwikApiCallLog[];
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const user = auth.currentUser;
  if (user) {
    const token = await user.getIdToken();
    headers['X-Firebase-Auth'] = token;
  }
  return headers;
}

async function parseResponse<T>(res: Response): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text().catch(() => '');
  let data: Record<string, unknown> | null = null;
  if (rawText) {
    try {
      const parsed: unknown = JSON.parse(rawText);
      if (parsed && typeof parsed === 'object') {
        data = parsed as Record<string, unknown>;
      }
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const message =
      (data && typeof data.message === 'string' && data.message) ||
      `Request failed with status ${res.status}`;
    const err = new Error(message) as Error & {
      status?: number;
      code?: string;
      providerStatus?: ProviderStatus;
      charged?: boolean | null;
      isNonJson?: boolean;
      cashfreeError?: CashfreeErrorDiagnosticsDto;
    };
    err.status = res.status;
    err.code = data && typeof data.error === 'string' ? data.error : undefined;
    err.providerStatus = data?.providerStatus as ProviderStatus | undefined;
    err.charged = (data?.charged as boolean | null | undefined) ?? undefined;
    err.isNonJson = data === null;
    if (data?.cashfreeError && typeof data.cashfreeError === 'object') {
      err.cashfreeError = data.cashfreeError as CashfreeErrorDiagnosticsDto;
    }
    throw err;
  }

  if (data === null || (!contentType.includes('application/json') && !rawText.trim().startsWith('{'))) {
    const err = new Error(
      `Server returned a non-JSON response (HTTP ${res.status}). The backend may be restarting — please retry in a few seconds.`,
    ) as Error & { status?: number; isNonJson?: boolean };
    err.status = res.status;
    err.isNonJson = true;
    throw err;
  }

  return data as T;
}

async function fetchJsonWithRetry<T>(
  input: string,
  init: RequestInit = {},
  maxRetries = 2,
): Promise<T> {
  const delays = [600, 1400];
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const mergedHeaders = new Headers(init.headers || {});
      if (!mergedHeaders.has('Accept')) {
        mergedHeaders.set('Accept', 'application/json');
      }
      const res = await fetch(input, {
        credentials: 'same-origin',
        ...init,
        headers: mergedHeaders,
      });
      return await parseResponse<T>(res);
    } catch (err) {
      lastError = err;
      const typed = err as Error & { status?: number; isNonJson?: boolean };
      const isRetryable =
        typed.isNonJson === true ||
        typed.status === 502 ||
        typed.status === 503 ||
        typed.status === 504 ||
        err instanceof TypeError;
      if (!isRetryable || attempt >= maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, delays[attempt] ?? 1200));
    }
  }

  throw lastError;
}

export async function fetchPortalHealth(): Promise<PortalHealthInfo> {
  const res = await fetch('/api/health');
  return parseResponse<PortalHealthInfo>(res);
}

export async function verifySessionWithServer(timeoutMs = 5000): Promise<{
  verified: boolean;
  user: { uid: string; email: string; emailVerified: boolean; phoneNumber: string; isAdmin: boolean };
}> {
  const headers = await getAuthHeaders();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('/api/auth/verify', {
      method: 'POST',
      headers,
      signal: controller.signal,
    });
    return parseResponse(res);
  } finally {
    clearTimeout(timer);
  }
}

export interface VehicleSearchResponse {
  found: boolean;
  mode: 'demo' | 'production';
  providerStatus: ProviderStatus;
  charged?: boolean | null;
  cached?: boolean;
  deduplicated?: boolean;
  requestId?: string;
  message?: string;
  preview?: VehiclePreviewData;
}

export async function searchVehiclePreview(
  registrationNumber: string,
): Promise<VehicleSearchResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/vehicle/search', {
    method: 'POST',
    headers,
    body: JSON.stringify({ registrationNumber }),
  });
  return parseResponse<VehicleSearchResponse>(res);
}

export interface DlSearchResponse {
  found: boolean;
  mode: 'demo' | 'production';
  providerStatus: ProviderStatus;
  charged?: boolean | null;
  cached?: boolean;
  deduplicated?: boolean;
  requestId?: string;
  message?: string;
  preview?: DlPreviewData;
}

export async function searchDlPreview(
  licenceNumber: string,
  dob: string,
): Promise<DlSearchResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/dl/search', {
    method: 'POST',
    headers,
    body: JSON.stringify({ licenceNumber, dob }),
  });
  return parseResponse<DlSearchResponse>(res);
}

export interface EChallanSearchResponse {
  found: boolean;
  mode: 'demo' | 'production';
  providerStatus: ProviderStatus;
  charged?: boolean | null;
  cached?: boolean;
  deduplicated?: boolean;
  requestId?: string;
  message?: string;
  preview?: EChallanPreviewData;
}

export async function searchEchallanPreview(
  registrationNumber: string,
): Promise<EChallanSearchResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/echallan/search', {
    method: 'POST',
    headers,
    body: JSON.stringify({ registrationNumber }),
  });
  return parseResponse<EChallanSearchResponse>(res);
}

export interface FastagSearchResponse {
  found: boolean;
  mode: 'demo' | 'production';
  providerStatus: ProviderStatus;
  charged?: boolean | null;
  cached?: boolean;
  deduplicated?: boolean;
  requestId?: string;
  message?: string;
  preview?: FastagPreviewData;
}

export async function searchFastagPreview(
  registrationNumber: string,
  tagId = '',
): Promise<FastagSearchResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/fastag/search', {
    method: 'POST',
    headers,
    body: JSON.stringify({ registrationNumber, tagId }),
  });
  return parseResponse<FastagSearchResponse>(res);
}

export async function validateNewOrder(payload: {
  serviceType: ApiServiceType;
  queryNumber: string;
  dob?: string;
  challanCount?: number;
  partnerId?: string;
}): Promise<{
  orderId: string;
  expectedAmount?: number;
  accountRole?: 'normal_user' | 'partner';
  partnerId?: string;
  mode: 'demo' | 'production';
  userId: string;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/orders/validate', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}


export async function adminFetchFullRecord(payload: {
  serviceType: ApiServiceType;
  queryNumber: string;
  dob?: string;
  forceRefresh?: boolean;
}): Promise<{
  found: boolean;
  mode?: 'demo' | 'production';
  providerStatus?: ProviderStatus;
  charged?: boolean | null;
  cached?: boolean;
  requestId?: string;
  message?: string;
  reportId?: string;
  reportData?: Record<string, string | number | boolean | null>;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/fetch-full-record', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function fetchAdminApiHealth(): Promise<AdminHealthDiagnostics> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/health', { headers });
  return parseResponse(res);
}

export async function adminSyncServerSeo(payload: {
  pages?: Record<string, unknown>;
  blogs?: Array<Record<string, unknown>>;
  settings?: Record<string, unknown>;
}): Promise<{ synced: boolean; timestamp: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/seo/sync', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function downloadReportPdf(payload: {
  reportId: string;
  orderId: string;
  serviceType: ApiServiceType;
  queryNumber: string;
  mode: 'demo' | 'production';
  utr?: string;
  generatedAtIso?: string;
  reportData: Record<string, unknown>;
}): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/reports/generate-pdf', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: 'PDF download failed' }));
    throw new Error(err.message || 'Unable to download PDF report.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `VahanJankari_${payload.serviceType.toUpperCase()}_${payload.queryNumber}_${payload.reportId}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function submitPublicContact(payload: {
  name: string;
  contact: string;
  orderId?: string;
  subject: string;
  message: string;
}): Promise<{ received: boolean; referenceId: string; message: string }> {
  const res = await fetch('/api/support/contact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

// ============================================================================
// Unified KwikAPI v3.0.1 BBPS API Client (eChallan & FASTag)
// ============================================================================
export async function fetchBbpsCategories(): Promise<{
  categories: BbpsCategorySummary[];
  cached: boolean;
  environment: 'uat' | 'production';
}> {
  const res = await fetch('/api/bbps/categories');
  return parseResponse(res);
}

export async function fetchBbpsBillers(service: string): Promise<{
  serviceFilter: string;
  billers: PermanentBillerRecord[];
  cached: boolean;
  source?: 'database';
  environment: 'uat' | 'production';
  syncInProgress?: boolean;
  notice?: string;
}> {
  const qs = new URLSearchParams({ service });
  const res = await fetch(`/api/bbps/billers?${qs.toString()}`);
  return parseResponse(res);
}

export async function fetchBbpsOperatorDetails(opid: string): Promise<{
  found: boolean;
  details: PermanentOperatorDetailRecord | null;
  billerSummary: PermanentBillerRecord | null;
  cached: boolean;
  source?: 'database';
  environment: 'uat' | 'production';
  syncInProgress?: boolean;
  message?: string;
}> {
  const res = await fetch(`/api/bbps/operator/${encodeURIComponent(opid)}`);
  return parseResponse(res);
}

export async function fetchAdminBbpsCacheSummary(): Promise<PermanentCacheSnapshot> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/bbps/cache/summary', { headers });
  return parseResponse<PermanentCacheSnapshot>(res);
}

export async function adminSyncAllBbpsCache(): Promise<{
  run: BbpsSyncRunRecord;
  snapshot: PermanentCacheSnapshot;
  syncedFastag: number;
  syncedEchallan: number;
  warnings: string[];
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/bbps/cache/sync-all', {
    method: 'POST',
    headers,
  });
  return parseResponse(res);
}

export async function adminSyncMissingBbpsDetailsApi(payload: {
  serviceCategory?: 'all' | 'fastag' | 'echallan';
  maxBatch?: number;
}): Promise<{
  run: BbpsSyncRunRecord;
  snapshot: PermanentCacheSnapshot;
  syncedOpids: string[];
  failedOpids: Array<{ opid: string; reason: string }>;
  remainingUnsynced: number;
  stoppedForQuota: boolean;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/bbps/cache/sync-missing-details', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function adminSyncSingleBbpsBillerApi(payload: {
  opid: string;
  serviceCategory?: 'fastag' | 'echallan';
  isManualUpdate?: boolean;
}): Promise<{
  skippedAlreadySynced?: boolean;
  run: BbpsSyncRunRecord | null;
  detail: PermanentOperatorDetailRecord;
  biller: PermanentBillerRecord;
  snapshot: PermanentCacheSnapshot;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/bbps/cache/sync-biller', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function adminHydrateBbpsServerCache(payload: {
  categories?: PermanentCategoryRecord[];
  billers?: PermanentBillerRecord[];
  operatorDetails?: PermanentOperatorDetailRecord[];
  meta?: Partial<PermanentCacheMeta>;
  apiStats?: BbpsApiStatRecord[];
  syncHistory?: BbpsSyncRunRecord[];
}): Promise<{ hydrated: boolean; snapshot: PermanentCacheSnapshot }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/bbps/cache/hydrate', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function fetchServiceFees(): Promise<ServiceFeeConfig> {
  const res = await fetch('/api/service-fees');
  return parseResponse<ServiceFeeConfig>(res);
}

export async function adminUpdateServiceFees(payload: {
  fastagFetchingFee: number;
  fastagPaymentFee: number;
  echallanFetchingFee: number;
  echallanPaymentFee: number;
  echallanReportPrice?: number;
}): Promise<{ updated: boolean; config: ServiceFeeConfig }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/service-fees', {
    method: 'PUT',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function initiateBbpsFetchFee(payload: {
  serviceCategory: 'echallan' | 'fastag';
  opid: string;
  customerNumber: string;
  idempotencyKey?: string;
}): Promise<{
  required: boolean;
  alreadyCollected: boolean;
  reused: boolean;
  fetching_fee: number;
  fee_status: BbpsFeeStatus;
  record: ServerFetchFeeRecord | null;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/bbps/fetch-fee/initiate', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}


export async function adminSyncBbpsFetchFeeStatus(payload: {
  fetchOrderId: string;
  status: FetchOrderStatus;
  refundReference?: string;
  fallbackRecord?: {
    userId: string;
    serviceCategory: 'echallan' | 'fastag';
    opid: string;
    customerNumber: string;
    fetching_fee: number;
    utr?: string;
  };
}): Promise<{ updated: boolean; record: ServerFetchFeeRecord }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/bbps/fetch-fee/status', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function calculateServerBbpsFee(payload: {
  serviceCategory: 'echallan' | 'fastag';
  opid: string;
  customerNumber: string;
  billAmount: number;
  idempotencyKey?: string;
  fetchOrderId?: string;
}): Promise<{ reused: boolean; quote: ServerPaymentQuoteRecord }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/bbps/calculate-fee', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function validateBbpsBill(payload: {
  serviceCategory: 'echallan' | 'fastag';
  opid: string;
  params: Record<string, string>;
  amount?: number;
  fetchOrderId?: string;
  customerNumber?: string;
}): Promise<BbpsValidationResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/bbps/validate', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse<BbpsValidationResponse>(res);
}

export async function adminExecuteBbpsPayment(payload: {
  serviceCategory: 'echallan' | 'fastag';
  opid: string;
  amount: number;
  params: Record<string, string>;
  referenceId?: string;
  customOrderId?: string;
  txId?: string;
}): Promise<BbpsPaymentResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/bbps/pay', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse<BbpsPaymentResponse>(res);
}

export async function checkBbpsStatus(payload: {
  serviceCategory: 'echallan' | 'fastag';
  orderId: string;
}): Promise<BbpsStatusResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/bbps/status', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse<BbpsStatusResponse>(res);
}

export async function downloadBbpsReceiptPdf(payload: {
  txId: string;
  kwikOrderId: string;
  serviceCategory: 'echallan' | 'fastag';
  billerName: string;
  opid: string;
  customerNumber: string;
  customerName?: string;
  billAmount: number;
  serviceFee: number;
  fetchingFee?: number;
  providerStatus: 'SUCCESS';
  providerTxId?: string;
  operatorRef?: string;
  bbpsRefId?: string;
  utr?: string;
  environment: 'uat' | 'production';
  completedAtIso?: string;
}): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/bbps/receipt/pdf', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: 'Receipt PDF download failed.' }));
    throw new Error(err.message || 'Receipt PDF is only available after confirmed SUCCESS.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `VahanJankari_${payload.serviceCategory.toUpperCase()}_Receipt_${payload.kwikOrderId}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// ============================================================================
// Partner Panel & Role-Based Pricing API Helpers
// ============================================================================

export async function resolvePartnerLoginEmailApi(identifier: string): Promise<{ email: string }> {
  const res = await fetch('/api/partner/resolve-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier }),
  });
  return parseResponse<{ email: string }>(res);
}

export async function syncPartnerRegistrationToServer(payload: {
  applicationRef: string;
  email: string;
  mobile: string;
  fullName: string;
  shopName: string;
}): Promise<{ synced: boolean }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/partner/register-sync', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function adminSyncPartnerStateToServer(payload: {
  uid: string;
  partnerId?: string;
  applicationRef?: string;
  email?: string;
  mobile?: string;
  fullName?: string;
  shopName?: string;
  applicationStatus:
    | 'payment_pending'
    | 'payment_failed'
    | 'pending_admin_review'
    | 'under_review'
    | 'correction_required'
    | 'approved'
    | 'rejected';
  accountStatus: 'inactive' | 'active' | 'suspended';
  paymentStatus: 'payment_pending' | 'pending_verification' | 'paid' | 'failed' | 'refunded';
  suspensionReason?: string;
}): Promise<{ synced: boolean }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/partner/sync-state', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function adminBatchSyncPartnersToServer(
  entries: Array<{
    uid: string;
    partnerId?: string;
    applicationRef?: string;
    email?: string;
    mobile?: string;
    fullName?: string;
    shopName?: string;
    applicationStatus:
      | 'payment_pending'
      | 'payment_failed'
      | 'pending_admin_review'
      | 'under_review'
      | 'correction_required'
      | 'approved'
      | 'rejected';
    accountStatus: 'inactive' | 'active' | 'suspended';
    paymentStatus: 'payment_pending' | 'pending_verification' | 'paid' | 'failed' | 'refunded';
    suspensionReason?: string;
  }>,
): Promise<{ synced: boolean; count: number }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/partner/sync-batch', {
    method: 'POST',
    headers,
    body: JSON.stringify({ entries }),
  });
  return parseResponse(res);
}

export async function adminUpdateRolePricingApi(payload: {
  normalReportPrice: number;
  partnerReportPrice: number;
  partnerRegistrationFee: number;
}): Promise<{
  updated: boolean;
  config: { normalReportPrice: number; partnerReportPrice: number; partnerRegistrationFee: number };
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/pricing-config', {
    method: 'PUT',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Unable to read selected file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

export async function uploadPartnerDocumentToServer(
  file: File,
  purpose: 'shop_photo' | 'business_proof' | 'support_screenshot' | 'payment_receipt',
  onProgress?: (percent: number) => void,
): Promise<{ docId: string; docUrl: string; fileName: string; mimeType: string; sizeBytes: number }> {
  const allowedMimes = ['image/jpeg', 'image/jpg', 'image/png', 'application/pdf'];
  if (!allowedMimes.includes(file.type)) {
    throw new Error('Only JPG, JPEG, PNG, or PDF files are allowed.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('File size must be 5 MB or less.');
  }

  onProgress?.(15);
  const dataUrl = await readFileAsDataUrl(file);
  onProgress?.(35);

  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in first to upload verification documents.');
  }
  const token = await user.getIdToken();

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/partner/docs/upload', true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.setRequestHeader('X-Firebase-Auth', token);

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        const pct = Math.min(95, Math.round(35 + (evt.loaded / evt.total) * 60));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      onProgress?.(100);
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed);
        } else {
          reject(new Error(parsed.message || 'Document upload failed.'));
        }
      } catch {
        reject(new Error('Document upload failed.'));
      }
    };

    xhr.onerror = () => reject(new Error('Network error while uploading document.'));
    xhr.send(
      JSON.stringify({
        dataUrl,
        fileName: file.name,
        purpose,
      }),
    );
  });
}

export async function fetchAuthorizedPartnerDocBlobUrl(
  docUrl: string,
): Promise<{ blobUrl: string; contentType: string }> {
  if (!docUrl.startsWith('/api/partner/docs/')) {
    return { blobUrl: docUrl, contentType: 'image/jpeg' };
  }
  const headers = await getAuthHeaders();
  const res = await fetch(docUrl, { headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: 'Unable to load document.' }));
    throw new Error(err.message || 'Unable to load document.');
  }
  const contentType = res.headers.get('Content-Type') || 'application/octet-stream';
  const blob = await res.blob();
  return { blobUrl: URL.createObjectURL(blob), contentType };
}

export async function downloadPartnerReceiptPdf(payload: {
  paymentId: string;
  applicationRef: string;
  partnerId?: string;
  fullName: string;
  shopName?: string;
  email?: string;
  mobile?: string;
  amount: number;
  paymentTypeLabel: string;
  paymentMethod: string;
  transactionId: string;
  status: string;
  paidAtIso?: string;
}): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/partner/receipt/pdf', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: 'Unable to generate receipt PDF.' }));
    throw new Error(err.message || 'Unable to generate receipt PDF.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `VahanJankari_Partner_Receipt_${payload.paymentId}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// ============================================================================
// Cashfree Payments PG (ONLY Payment Gateway) + PostgreSQL Ledger API Client
// ============================================================================

export type CashfreePurposeDto =
  | 'rc_report'
  | 'dl_report'
  | 'echallan_report'
  | 'echallan_fetch'
  | 'echallan_payment'
  | 'fastag_payment'
  | 'partner_registration';

export type CashfreePaymentStatusDto =
  | 'CREATED'
  | 'PENDING'
  | 'PAID'
  | 'PAYMENT_RECEIVED'
  | 'FAILED'
  | 'EXPIRED'
  | 'USER_DROPPED'
  | 'MISMATCH_BLOCKED';

export type CashfreeFirestoreSyncStatusDto =
  | 'NOT_SUBMITTED'
  | 'SUBMITTED_PENDING_ADMIN'
  | 'ADMIN_APPROVED'
  | 'ADMIN_REJECTED';

export type CashfreeReconciliationStatusDto =
  | 'PENDING_PAYMENT'
  | 'PENDING_ADMIN_APPROVAL'
  | 'ADMIN_APPROVED'
  | 'SERVICE_FULFILLED'
  | 'ADMIN_REJECTED'
  | 'MISMATCH_REVIEW';

export type CashfreeTransactionVerificationStatusDto =
  | 'VERIFIED_PAID'
  | 'VERIFIED_PAYMENT_RECEIVED'
  | 'PENDING'
  | 'FAILED'
  | 'USER_DROPPED'
  | 'EXPIRED'
  | 'AMOUNT_MISMATCH'
  | 'CURRENCY_MISMATCH'
  | 'ORDER_MISMATCH';

export type CashfreeWebhookProcessingStatusDto =
  | 'RECEIVED'
  | 'PROCESSED'
  | 'DUPLICATE_IGNORED'
  | 'INVALID_SIGNATURE'
  | 'MAPPING_MISSING'
  | 'MISMATCH_BLOCKED'
  | 'FAILED';

export interface CashfreeOrderDto {
  id: number;
  vahanOrderId: string;
  cashfreeOrderId: string;
  cfOrderId: string;
  paymentSessionId: string;
  customerUid: string;
  customerEmail: string;
  customerPhone: string;
  customerName: string;
  partnerId: string;
  paymentPurpose: CashfreePurposeDto;
  environment: 'SANDBOX' | 'PRODUCTION';
  expectedAmount: number;
  currency: 'INR';
  paymentStatus: CashfreePaymentStatusDto;
  gatewayOrderStatus: string;
  firestoreSyncStatus: CashfreeFirestoreSyncStatusDto;
  reconciliationStatus: CashfreeReconciliationStatusDto;
  failureReason: string;
  metadata: Record<string, unknown>;
  expiresAtIso: string | null;
  verifiedAtIso: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface CashfreeTransactionDto {
  id: number;
  cashfreeOrderId: string;
  vahanOrderId: string;
  cfPaymentId: string;
  bankReference: string;
  paymentMethod: string;
  paidAmount: number;
  currency: string;
  gatewayStatus: string;
  verificationStatus: CashfreeTransactionVerificationStatusDto;
  gatewayMessage: string;
  paymentTimeIso: string | null;
  verifiedAtIso: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface CashfreeWebhookEventDto {
  id: number;
  eventKey: string;
  cashfreeOrderId: string;
  cfPaymentId: string;
  eventType: string;
  webhookTimestamp: string;
  signatureVerified: boolean;
  processingStatus: CashfreeWebhookProcessingStatusDto;
  processingNote: string;
  payloadSummary: Record<string, unknown>;
  receivedAtIso: string;
  processedAtIso: string | null;
}

export interface CashfreeAuditLogDto {
  id: number;
  vahanOrderId: string;
  cashfreeOrderId: string;
  actorUid: string;
  actorEmail: string;
  actorRole: 'system' | 'customer' | 'admin' | 'webhook';
  action: string;
  previousStatus: string;
  newStatus: string;
  reason: string;
  details: Record<string, unknown>;
  createdAtIso: string;
}

export interface CashfreeOrderDetailsDto {
  order: CashfreeOrderDto;
  latestTransaction: CashfreeTransactionDto | null;
  transactions: CashfreeTransactionDto[];
  webhookEvents: CashfreeWebhookEventDto[];
  auditLogs: CashfreeAuditLogDto[];
}

export interface AdminCashfreeTransactionsResponse {
  items: Array<{
    order: CashfreeOrderDto;
    latestTransaction: CashfreeTransactionDto | null;
    latestWebhookStatus: CashfreeWebhookProcessingStatusDto | 'NONE';
  }>;
  total: number;
  summary: {
    totalOrders: number;
    verifiedPaidCount: number;
    pendingCount: number;
    failedCount: number;
    expiredCount: number;
    pendingReconciliationCount: number;
    adminApprovedCount: number;
    verifiedVolumeInr: number;
  };
}

/**
 * Formats a server-verified Cashfree Payment ID into a rule-compliant 6-40
 * alphanumeric Firestore reference without requiring any manual customer UTR entry.
 */
export function buildFirestoreRefFromCashfree(
  order: CashfreeOrderDto,
  tx: CashfreeTransactionDto | null,
): string {
  const raw = tx?.cfPaymentId || order.cfOrderId || order.cashfreeOrderId;
  const alnum = raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const prefixed = alnum.startsWith('CF') ? alnum : `CF${alnum}`;
  if (prefixed.length >= 6) {
    return prefixed.slice(0, 40);
  }
  return `${prefixed}000000`.slice(0, 12);
}

export async function fetchCashfreeConfig(): Promise<CashfreePublicConfigDto> {
  return fetchJsonWithRetry<CashfreePublicConfigDto>('/api/payments/cashfree/config');
}

export async function createCashfreePaymentOrder(payload: {
  vahanOrderId: string;
  purpose: CashfreePurposeDto;
  customerPhone?: string;
  customerName?: string;
  partnerId?: string;
  description?: string;
  forceNewAttempt?: boolean;
}): Promise<{
  order: CashfreeOrderDto;
  reused: boolean;
  jsMode: 'sandbox' | 'production';
}> {
  const headers = await getAuthHeaders();
  return fetchJsonWithRetry('/api/payments/cashfree/orders', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
}

export async function verifyCashfreePaymentOrder(
  vahanOrderId: string,
  cashfreeOrderId?: string,
): Promise<{
  order: CashfreeOrderDto;
  transaction: CashfreeTransactionDto | null;
  verified: boolean;
  message: string;
}> {
  const headers = await getAuthHeaders();
  return fetchJsonWithRetry(
    `/api/payments/cashfree/orders/${encodeURIComponent(vahanOrderId)}/verify`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(cashfreeOrderId ? { cashfreeOrderId } : {}),
    },
  );
}

export interface CashfreeUnlockedReportDto {
  reportId: string;
  vahanOrderId: string;
  cashfreeOrderId: string;
  customerUid: string;
  serviceType: 'vehicle' | 'dl' | 'echallan' | 'fastag';
  queryNumber: string;
  dob: string;
  mode: 'demo' | 'production';
  paymentReference: string;
  providerRequestId: string;
  reportData: Record<string, unknown>;
  downloadCount: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export async function fetchCashfreeOrderStatus(vahanOrderId: string): Promise<{
  found: boolean;
  order: CashfreeOrderDto | null;
  latestTransaction: CashfreeTransactionDto | null;
  unlockedReport?: CashfreeUnlockedReportDto | null;
}> {
  const headers = await getAuthHeaders();
  return fetchJsonWithRetry(
    `/api/payments/cashfree/orders/${encodeURIComponent(vahanOrderId)}/status`,
    {
      method: 'GET',
      headers,
    },
  );
}

export async function unlockCashfreeVerifiedReport(
  vahanOrderId: string,
  payload: {
    serviceType: 'vehicle' | 'dl' | 'echallan' | 'fastag';
    queryNumber: string;
    dob?: string;
  },
): Promise<{
  unlocked: boolean;
  cachedFromDb?: boolean;
  providerStatus?: string;
  message?: string;
  report?: CashfreeUnlockedReportDto;
  cashfreeOrder?: CashfreeOrderDto;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/payments/cashfree/orders/${encodeURIComponent(vahanOrderId)}/unlock-report`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    },
  );
  return parseResponse(res);
}

export async function fetchCashfreeUnlockedReport(vahanOrderId: string): Promise<{
  found: boolean;
  report: CashfreeUnlockedReportDto | null;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/payments/cashfree/orders/${encodeURIComponent(vahanOrderId)}/report`,
    {
      method: 'GET',
      headers,
    },
  );
  return parseResponse(res);
}

export async function fetchMyCashfreeUnlockedReports(): Promise<{
  reports: CashfreeUnlockedReportDto[];
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/payments/cashfree/my-reports', {
    method: 'GET',
    headers,
  });
  return parseResponse(res);
}

export async function incrementCashfreeReportDownload(
  reportId: string,
): Promise<{ updated: boolean; report: CashfreeUnlockedReportDto }> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/payments/cashfree/reports/${encodeURIComponent(reportId)}/download`,
    {
      method: 'POST',
      headers,
    },
  );
  return parseResponse(res);
}

export async function markCashfreeFirestoreSynced(
  vahanOrderId: string,
  payload: {
    cashfreeOrderId: string;
    firestorePaymentId?: string;
  },
): Promise<{ synced: boolean; order: CashfreeOrderDto }> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/payments/cashfree/orders/${encodeURIComponent(vahanOrderId)}/firestore-sync`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    },
  );
  return parseResponse(res);
}

export async function adminListCashfreeTransactions(filters?: {
  search?: string;
  paymentStatus?: string;
  reconciliationStatus?: string;
  purpose?: string;
  environment?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  offset?: number;
}): Promise<AdminCashfreeTransactionsResponse> {
  const headers = await getAuthHeaders();
  const qs = new URLSearchParams();
  if (filters) {
    for (const [k, v] of Object.entries(filters)) {
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        qs.set(k, String(v));
      }
    }
  }
  const query = qs.toString();
  const res = await fetch(`/api/admin/cashfree/transactions${query ? `?${query}` : ''}`, {
    method: 'GET',
    headers,
  });
  return parseResponse<AdminCashfreeTransactionsResponse>(res);
}

export async function adminGetCashfreeOrderDetails(
  cashfreeOrderId: string,
): Promise<CashfreeOrderDetailsDto> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/admin/cashfree/orders/${encodeURIComponent(cashfreeOrderId)}`,
    {
      method: 'GET',
      headers,
    },
  );
  return parseResponse<CashfreeOrderDetailsDto>(res);
}

export async function adminReverifyCashfreeOrder(cashfreeOrderId: string): Promise<{
  order: CashfreeOrderDto;
  transaction: CashfreeTransactionDto | null;
  verified: boolean;
  message: string;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    `/api/admin/cashfree/orders/${encodeURIComponent(cashfreeOrderId)}/verify`,
    {
      method: 'POST',
      headers,
    },
  );
  return parseResponse(res);
}

export async function adminReconcileCashfreeOrder(payload: {
  cashfreeOrderId: string;
  action: 'ADMIN_APPROVED' | 'SERVICE_FULFILLED' | 'ADMIN_REJECTED';
  note?: string;
}): Promise<{ reconciled: boolean; order: CashfreeOrderDto }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/cashfree/reconcile', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function downloadAdminCashfreeCsv(filters?: {
  search?: string;
  paymentStatus?: string;
  reconciliationStatus?: string;
  purpose?: string;
  environment?: string;
  dateFrom?: string;
  dateTo?: string;
}): Promise<void> {
  const headers = await getAuthHeaders();
  const qs = new URLSearchParams();
  if (filters) {
    for (const [k, v] of Object.entries(filters)) {
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        qs.set(k, String(v));
      }
    }
  }
  const query = qs.toString();
  const res = await fetch(`/api/admin/cashfree/export.csv${query ? `?${query}` : ''}`, {
    method: 'GET',
    headers,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: 'Unable to export CSV.' }));
    throw new Error(err.message || 'Unable to export Cashfree transactions CSV.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `VahanJankari_Cashfree_Transactions_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface CashfreeProductionDiagnosticDto {
  result:
    | 'AUTHENTICATION_SUCCESS'
    | 'AUTHENTICATION_FAILED'
    | 'REQUEST_VALIDATION_FAILED'
    | 'FORBIDDEN'
    | 'NETWORK_ERROR';
  authenticated: boolean;
  httpStatus: number | null;
  orderId: string | null;
  orderStatus: string | null;
  cashfreeType: string | null;
  cashfreeCode: string | null;
  cashfreeMessage: string | null;
  correlationId: string | null;
  environment: 'PRODUCTION';
  apiVersion: string;
  endpoint: string;
  checkedAtIso: string;
  note: string;
}

export async function adminRunCashfreeProductionDiagnostic(): Promise<CashfreeProductionDiagnosticDto> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/cashfree/diagnostic-create-order', {
    method: 'POST',
    headers,
  });
  return parseResponse<CashfreeProductionDiagnosticDto>(res);
}






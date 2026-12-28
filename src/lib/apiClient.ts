import { getAccessToken } from './supabase';

export type ProviderStatus = 'SUCCESS' | 'FAILED' | 'PENDING' | 'ERROR';
export type ApiServiceType = 'vehicle' | 'dl';

export function apiUrl(path: string): string {
  const trimmed = path.trim();
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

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

export interface CashfreeErrorDiagnosticsDto {
  httpStatus?: number;
  message?: string;
  code?: string;
  type?: string;
  requestId?: string | null;
  correlationId?: string | null;
  environment?: 'PRODUCTION';
  apiVersion?: string;
  endpoint?: string;
  suspectedIssue?: string;
}

export interface CashfreePublicConfigDto {
  configured: boolean;
  databaseConfigured: boolean;
  ready: boolean;
  environment: 'PRODUCTION';
  jsMode: 'production';
  apiVersion: string;
  webhookPath: string;
  missingVariables: string[];
}

export interface PortalHealthInfo {
  status: string;
  portalMode: 'production' | 'demo';
  paymentGateway?: 'cashfree';
  defaultReportPrice: number;
  partnerReportPrice?: number;
  partnerRegistrationFee?: number;
  cashfree?: CashfreePublicConfigDto;
  database?: {
    configured: boolean;
    connected: boolean;
    message?: string;
  };
  supabase?: {
    configured: boolean;
    authConfigured: boolean;
    missingVariables: string[];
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

export interface AdminHealthDiagnostics {
  portalMode: 'production' | 'demo';
  provider: string;
  serverStatus: string;
  uptimeSeconds: number;
  vehicleApi: { configured: boolean; endpoint?: string; status: string };
  dlApi: { configured: boolean; endpoint?: string; status: string };
  billingSummary?: {
    totalCalls: number;
    chargedCalls: number;
    cachedSaves: number;
    successCalls: number;
    failedCalls: number;
    pendingCalls: number;
  };
  recentLogs?: Way2ApiRequestLog[];
  timestamp: string;
}

export async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = await getAccessToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

export async function parseResponse<T>(res: Response): Promise<T> {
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
      quota?: CheckQuotaDto;
    };
    err.status = res.status;
    err.code =
      data && typeof data.code === 'string'
        ? data.code
        : data && typeof data.error === 'string'
          ? data.error
          : undefined;
    err.providerStatus = data?.providerStatus as ProviderStatus | undefined;
    err.charged = (data?.charged as boolean | null | undefined) ?? undefined;
    err.isNonJson = data === null;
    if (data?.cashfreeError && typeof data.cashfreeError === 'object') {
      err.cashfreeError = data.cashfreeError as CashfreeErrorDiagnosticsDto;
    }
    if (data?.quota && typeof data.quota === 'object') {
      err.quota = data.quota as CheckQuotaDto;
    }
    throw err;
  }

  if (data === null || (!contentType.includes('application/json') && !rawText.trim().startsWith('{'))) {
    const err = new Error(
      `Server returned a non-JSON response (HTTP ${res.status}). Please retry in a few seconds.`,
    ) as Error & { status?: number; isNonJson?: boolean };
    err.status = res.status;
    err.isNonJson = true;
    throw err;
  }

  return data as T;
}

export async function fetchJsonWithRetry<T>(
  path: string,
  init: RequestInit = {},
  maxRetries = 2,
): Promise<T> {
  const delays = [500, 1200];
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const mergedHeaders = new Headers(init.headers || {});
      if (!mergedHeaders.has('Accept')) {
        mergedHeaders.set('Accept', 'application/json');
      }
      const res = await fetch(apiUrl(path), {
        credentials: 'same-origin',
        ...init,
        headers: mergedHeaders,
      });
      return await parseResponse<T>(res);
    } catch (err) {
      lastError = err;
      const typed = err as Error & { status?: number; code?: string; isNonJson?: boolean };
      const retryable =
        typed.code !== 'CASHFREE_ORDER_CREATE_FAILED' &&
        (typed.isNonJson === true ||
          typed.status === 502 ||
          typed.status === 503 ||
          typed.status === 504 ||
          err instanceof TypeError);
      if (!retryable || attempt >= maxRetries) throw err;
      await new Promise((r) => setTimeout(r, delays[attempt] ?? 1000));
    }
  }
  throw lastError;
}

export async function fetchPortalHealth(): Promise<PortalHealthInfo> {
  const res = await fetch(apiUrl('/api/health'));
  return parseResponse<PortalHealthInfo>(res);
}

export async function verifySessionWithServer(timeoutMs = 6000): Promise<{
  verified: boolean;
  user: { uid: string; email: string; emailVerified: boolean; phoneNumber: string; isAdmin: boolean };
}> {
  const headers = await getAuthHeaders();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(apiUrl('/api/auth/verify'), {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      signal: controller.signal,
    });
    return parseResponse(res);
  } finally {
    clearTimeout(timer);
  }
}

export interface CheckQuotaDto {
  actorType: 'guest' | 'user';
  guestUsed: number;
  guestLimit: number;
  guestRemaining: number;
  userUsed: number;
  userLimit: number;
  userRemaining: number;
  requiresLogin: boolean;
  requiresPayment: boolean;
  reportPrice: number;
  message: string;
}

export async function fetchCheckQuota(): Promise<CheckQuotaDto> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/check-quota'), {
    method: 'GET',
    credentials: 'same-origin',
    headers,
  });
  return parseResponse<CheckQuotaDto>(res);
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
  code?: string;
  preview?: VehiclePreviewData;
  quota?: CheckQuotaDto;
}

export async function searchVehiclePreview(registrationNumber: string): Promise<VehicleSearchResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/vehicle/search'), {
    method: 'POST',
    credentials: 'same-origin',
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
  code?: string;
  preview?: DlPreviewData;
  quota?: CheckQuotaDto;
}

export async function searchDlPreview(licenceNumber: string, dob: string): Promise<DlSearchResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/dl/search'), {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify({ licenceNumber, dob }),
  });
  return parseResponse<DlSearchResponse>(res);
}

export async function validateNewOrder(payload: {
  serviceType: ApiServiceType;
  queryNumber: string;
  dob?: string;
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
  const res = await fetch(apiUrl('/api/orders/validate'), {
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
  const res = await fetch(apiUrl('/api/admin/fetch-full-record'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function fetchAdminApiHealth(): Promise<AdminHealthDiagnostics> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/health'), { headers });
  return parseResponse(res);
}

export async function adminSyncServerSeo(payload: {
  pages?: Record<string, unknown>;
  blogs?: Array<Record<string, unknown>>;
  settings?: Record<string, unknown>;
}): Promise<{ synced: boolean; timestamp: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/seo/sync'), {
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
  const res = await fetch(apiUrl('/api/reports/generate-pdf'), {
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
  const res = await fetch(apiUrl('/api/support/contact'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

// ============================================================================
// Partner Program API Helpers
// ============================================================================

export async function resolvePartnerLoginEmailApi(identifier: string): Promise<{ email: string }> {
  const res = await fetch(apiUrl('/api/partner/resolve-login'), {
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
  const res = await fetch(apiUrl('/api/partner/register-sync'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function adminSyncPartnerStateToServer(payload: Record<string, unknown>): Promise<{ synced: boolean }> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/partner/sync-state'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function adminBatchSyncPartnersToServer(
  entries: Array<Record<string, unknown>>,
): Promise<{ synced: boolean; count: number }> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/partner/sync-batch'), {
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
  const res = await fetch(apiUrl('/api/admin/pricing-config'), {
    method: 'PUT',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Read failed')));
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

  onProgress?.(20);
  const dataUrl = await readFileAsDataUrl(file);
  const token = await getAccessToken();
  if (!token) {
    throw new Error('Please sign in first to upload verification documents.');
  }
  onProgress?.(45);

  const res = await fetch(apiUrl('/api/partner/docs/upload'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ dataUrl, fileName: file.name, purpose }),
  });
  onProgress?.(100);
  return parseResponse(res);
}

export async function fetchAuthorizedPartnerDocBlobUrl(
  docUrl: string,
): Promise<{ blobUrl: string; contentType: string }> {
  if (!docUrl.startsWith('/api/partner/docs/')) {
    return { blobUrl: docUrl, contentType: 'image/jpeg' };
  }
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl(docUrl), { headers });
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
  const res = await fetch(apiUrl('/api/partner/receipt/pdf'), {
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
// Cashfree Production PG API Client (ONLY Payment Gateway)
// ============================================================================

export type CashfreePurposeDto = 'rc_report' | 'dl_report' | 'partner_registration';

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
  environment: 'PRODUCTION';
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
  id: string | number;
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

export interface CashfreeUnlockedReportDto {
  reportId: string;
  vahanOrderId: string;
  cashfreeOrderId: string;
  customerUid: string;
  serviceType: 'vehicle' | 'dl';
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

export function buildFirestoreRefFromCashfree(
  order: CashfreeOrderDto,
  tx: CashfreeTransactionDto | null,
): string {
  const raw = tx?.cfPaymentId || order.cfOrderId || order.cashfreeOrderId;
  const alnum = raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const prefixed = alnum.startsWith('CF') ? alnum : `CF${alnum}`;
  return prefixed.length >= 6 ? prefixed.slice(0, 40) : `${prefixed}000000`.slice(0, 12);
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
}): Promise<{ order: CashfreeOrderDto; reused: boolean; jsMode: 'production' }> {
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
  return fetchJsonWithRetry(`/api/payments/cashfree/orders/${encodeURIComponent(vahanOrderId)}/verify`, {
    method: 'POST',
    headers,
    body: JSON.stringify(cashfreeOrderId ? { cashfreeOrderId } : {}),
  });
}

export async function fetchCashfreeOrderStatus(vahanOrderId: string): Promise<{
  found: boolean;
  order: CashfreeOrderDto | null;
  latestTransaction: CashfreeTransactionDto | null;
  unlockedReport?: CashfreeUnlockedReportDto | null;
}> {
  const headers = await getAuthHeaders();
  return fetchJsonWithRetry(`/api/payments/cashfree/orders/${encodeURIComponent(vahanOrderId)}/status`, {
    method: 'GET',
    headers,
  });
}

export async function unlockCashfreeVerifiedReport(
  vahanOrderId: string,
  payload: { serviceType: 'vehicle' | 'dl'; queryNumber: string; dob?: string },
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
    apiUrl(`/api/payments/cashfree/orders/${encodeURIComponent(vahanOrderId)}/unlock-report`),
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
  const res = await fetch(apiUrl(`/api/payments/cashfree/orders/${encodeURIComponent(vahanOrderId)}/report`), {
    method: 'GET',
    headers,
  });
  return parseResponse(res);
}

export async function fetchMyCashfreeUnlockedReports(): Promise<{
  reports: CashfreeUnlockedReportDto[];
}> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/payments/cashfree/my-reports'), {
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
    apiUrl(`/api/payments/cashfree/reports/${encodeURIComponent(reportId)}/download`),
    { method: 'POST', headers },
  );
  return parseResponse(res);
}

export async function markCashfreeFirestoreSynced(
  vahanOrderId: string,
  payload: { cashfreeOrderId: string; firestorePaymentId?: string },
): Promise<{ synced: boolean; order: CashfreeOrderDto }> {
  const headers = await getAuthHeaders();
  const res = await fetch(
    apiUrl(`/api/payments/cashfree/orders/${encodeURIComponent(vahanOrderId)}/firestore-sync`),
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
      if (v !== undefined && v !== null && String(v).trim() !== '') qs.set(k, String(v));
    }
  }
  const query = qs.toString();
  const res = await fetch(apiUrl(`/api/admin/cashfree/transactions${query ? `?${query}` : ''}`), {
    method: 'GET',
    headers,
  });
  return parseResponse<AdminCashfreeTransactionsResponse>(res);
}

export async function adminGetCashfreeOrderDetails(cashfreeOrderId: string): Promise<CashfreeOrderDetailsDto> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl(`/api/admin/cashfree/orders/${encodeURIComponent(cashfreeOrderId)}`), {
    method: 'GET',
    headers,
  });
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
    apiUrl(`/api/admin/cashfree/orders/${encodeURIComponent(cashfreeOrderId)}/verify`),
    { method: 'POST', headers },
  );
  return parseResponse(res);
}

export async function adminReconcileCashfreeOrder(payload: {
  cashfreeOrderId: string;
  action: 'ADMIN_APPROVED' | 'SERVICE_FULFILLED' | 'ADMIN_REJECTED';
  note?: string;
}): Promise<{ reconciled: boolean; order: CashfreeOrderDto }> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/cashfree/reconcile'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function downloadAdminCashfreeCsv(filters?: Record<string, string | undefined>): Promise<void> {
  const headers = await getAuthHeaders();
  const qs = new URLSearchParams();
  if (filters) {
    for (const [k, v] of Object.entries(filters)) {
      if (v && v.trim() !== '') qs.set(k, v);
    }
  }
  const query = qs.toString();
  const res = await fetch(apiUrl(`/api/admin/cashfree/export.csv${query ? `?${query}` : ''}`), {
    method: 'GET',
    headers,
  });
  if (!res.ok) {
    throw new Error('Unable to export Cashfree transactions CSV.');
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

export interface CashfreeWebhookVerificationSummaryDto {
  totalReceived: number;
  verifiedCount: number;
  invalidSignatureCount: number;
  lastVerifiedAtIso: string | null;
  lastEventType: string | null;
}

export interface CashfreeCredentialHygieneDto {
  apiHostname?: string;
  credentialSource?: string;
  clientIdPresent: boolean;
  clientIdLength: number;
  clientIdSanitizedChanged: boolean;
  clientIdHadQuotes: boolean;
  clientIdHadWhitespaceOrControl: boolean;
  clientIdHasUpper?: boolean;
  clientIdHasLower?: boolean;
  clientIdLeadingDigitCount?: number;
  clientIdNonHexLetterCount?: number;
  clientIdFormat: string;
  clientSecretPresent: boolean;
  clientSecretLength: number;
  clientSecretSanitizedChanged: boolean;
  clientSecretHadQuotes: boolean;
  clientSecretHadWhitespaceOrControl: boolean;
  clientSecretFormat: string;
  webhookSecretSeparatelySet?: boolean;
  environmentEnvValue: string;
  environmentMatchesProduction: boolean;
  apiVersionEnvValue: string;
  suspectedIssue: string;
  notes: string[];
}

export interface CashfreeAuthProbeDto {
  endpoint: string;
  apiHostname?: string;
  method: 'GET';
  httpStatus: number | null;
  authenticated: boolean;
  classification:
    | 'AUTHENTICATION_SUCCESS'
    | 'AUTHENTICATION_FAILED'
    | 'FORBIDDEN'
    | 'BAD_REQUEST'
    | 'NETWORK_ERROR';
  cashfreeRequestId: string | null;
  cashfreeAmzCfId?: string | null;
  cashfreeDate?: string | null;
  correlationId: string | null;
  responseBody: Record<string, unknown>;
}

export interface CashfreeReadOnlyAuthDiagnosticDto {
  environment: 'PRODUCTION';
  apiHostname?: string;
  apiVersion: string;
  checkedAtIso: string;
  hygiene: CashfreeCredentialHygieneDto;
  authProbe: CashfreeAuthProbeDto;
  webhookVerification?: CashfreeWebhookVerificationSummaryDto | null;
  diagnosis: string;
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
  hasPaymentSessionId?: boolean;
  cashfreeType: string | null;
  cashfreeCode: string | null;
  cashfreeMessage: string | null;
  correlationId: string | null;
  cashfreeRequestId?: string | null;
  cashfreeAmzCfId?: string | null;
  cashfreeDate?: string | null;
  responseBody?: Record<string, unknown>;
  environment: 'PRODUCTION';
  apiHostname?: string;
  apiVersion: string;
  endpoint: string;
  checkedAtIso: string;
  note: string;
  hygiene?: CashfreeCredentialHygieneDto;
  authProbe?: CashfreeAuthProbeDto;
  webhookVerification?: CashfreeWebhookVerificationSummaryDto | null;
}

export async function adminRunCashfreeAuthProbe(): Promise<CashfreeReadOnlyAuthDiagnosticDto> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/cashfree/auth-diagnostic'), {
    method: 'GET',
    headers,
  });
  return parseResponse<CashfreeReadOnlyAuthDiagnosticDto>(res);
}

export async function adminRunCashfreeProductionDiagnostic(): Promise<CashfreeProductionDiagnosticDto> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/cashfree/diagnostic-create-order'), {
    method: 'POST',
    headers,
  });
  return parseResponse<CashfreeProductionDiagnosticDto>(res);
}

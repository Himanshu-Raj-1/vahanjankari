import type { AppAuthUser } from './supabase';
import { apiUrl, getAuthHeaders, parseResponse } from './apiClient';
import {
  DEFAULT_BLOG_ARTICLES,
  DEFAULT_SEO_GLOBAL_SETTINGS,
  DEFAULT_SEO_PAGES,
  type BlogArticleRecord,
  type SeoGlobalSettings,
  type SeoPageConfig,
} from '../../shared/seoConfig';

export interface CompatTimestamp {
  toDate: () => Date;
  toMillis: () => number;
  toISOString: () => string;
}

export function toCompatTimestamp(val: unknown): CompatTimestamp | null {
  if (!val) return null;
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as CompatTimestamp).toDate === 'function') {
    return val as CompatTimestamp;
  }
  const iso = typeof val === 'string' ? val : val instanceof Date ? val.toISOString() : '';
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  return {
    toDate: () => new Date(ms),
    toMillis: () => ms,
    toISOString: () => new Date(ms).toISOString(),
  };
}

export type PortalServiceType = 'vehicle' | 'dl';

export interface UserProfileDoc {
  uid: string;
  displayName: string;
  phoneNumber: string;
  email: string;
  role: 'user' | 'admin' | 'partner';
  language: 'en' | 'hi';
  status: 'active' | 'suspended';
  createdAt: CompatTimestamp | null;
  updatedAt: CompatTimestamp | null;
}

export interface OrderDoc {
  orderId: string;
  userId: string;
  userPhone: string;
  userEmail: string;
  serviceType: PortalServiceType;
  queryNumber: string;
  dob: string;
  amount: number;
  currency: 'INR';
  status: 'awaiting_payment' | 'payment_pending' | 'approved' | 'rejected' | 'refunded';
  mode: 'demo' | 'production';
  utr: string;
  screenshotUrl: string;
  reportId: string;
  adminNote: string;
  accountRole?: 'normal_user' | 'partner';
  partnerId?: string;
  createdAt: CompatTimestamp | null;
  updatedAt: CompatTimestamp | null;
}

export interface PaymentDoc {
  paymentId: string;
  orderId: string;
  userId: string;
  amount: number;
  utr: string;
  upiIdUsed: string;
  screenshotUrl: string;
  status: 'pending_verification' | 'verified' | 'rejected' | 'refunded';
  verifiedBy: string;
  rejectionReason: string;
  refundReference: string;
  createdAt: CompatTimestamp | null;
  updatedAt: CompatTimestamp | null;
}

export interface ReportDoc {
  reportId: string;
  orderId: string;
  userId: string;
  serviceType: PortalServiceType;
  queryNumber: string;
  mode: 'demo' | 'production';
  status: 'unlocked' | 'revoked';
  reportData: Record<string, string | number | boolean | null>;
  downloadCount: number;
  generatedAt: CompatTimestamp | null;
  updatedAt: CompatTimestamp | null;
}

export interface SearchHistoryDoc {
  searchId: string;
  userId: string;
  serviceType: PortalServiceType;
  queryNumber: string;
  maskedSummary: string;
  mode: 'demo' | 'production';
  status: 'found' | 'not_found' | 'error';
  createdAt: CompatTimestamp | null;
}

export interface PortalSettingsDoc {
  reportPrice: number;
  partnerReportPrice: number;
  partnerRegistrationFee: number;
  upiId: string;
  upiPayeeName: string;
  qrImageUrl: string;
  supportEmail: string;
  supportPhone: string;
  supportHours: string;
  updatedBy: string;
  updatedAt?: CompatTimestamp | null;
}

export interface AuditLogDoc {
  logId: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: CompatTimestamp | null;
}

export interface SupportTicketDoc {
  ticketId: string;
  userId: string;
  name: string;
  contact: string;
  orderId: string;
  subject: string;
  message: string;
  status: 'open' | 'resolved';
  createdAt: CompatTimestamp | null;
  updatedAt: CompatTimestamp | null;
}

export const DEFAULT_OWNER_QR_PATH = '';

export const DEFAULT_PORTAL_SETTINGS: PortalSettingsDoc = {
  reportPrice: 40,
  partnerReportPrice: 20,
  partnerRegistrationFee: 255,
  upiId: '',
  upiPayeeName: 'VahanJankari Information Services',
  qrImageUrl: '',
  supportEmail: 'support.vahanjankari@gmail.com',
  supportPhone: '+91 91101 79556',
  supportHours: 'Mon–Sat, 9:00 AM – 7:00 PM IST',
  updatedBy: 'system',
};

function hydrateTimestamps<T extends Record<string, unknown>>(obj: T): T {
  const out = { ...obj } as Record<string, unknown>;
  if ('createdAt' in out) out.createdAt = toCompatTimestamp(out.createdAt);
  if ('updatedAt' in out) out.updatedAt = toCompatTimestamp(out.updatedAt);
  if ('generatedAt' in out) out.generatedAt = toCompatTimestamp(out.generatedAt);
  return out as T;
}

export async function ensureUserProfile(
  user: AppAuthUser,
  isAdminAccount: boolean,
  preferredLang: 'en' | 'hi',
): Promise<UserProfileDoc> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(apiUrl('/api/users/me'), { headers });
    const data = await parseResponse<Record<string, unknown>>(res);
    return hydrateTimestamps(data) as unknown as UserProfileDoc;
  } catch {
    return {
      uid: user.uid,
      displayName: user.displayName || user.email?.split('@')[0] || 'Portal User',
      phoneNumber: user.phoneNumber || '',
      email: user.email || '',
      role: isAdminAccount ? 'admin' : 'user',
      language: preferredLang,
      status: 'active',
      createdAt: null,
      updatedAt: null,
    };
  }
}

export async function updateOwnUserProfile(
  _uid: string,
  updates: { displayName: string; phoneNumber: string; language: 'en' | 'hi' },
): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/users/me'), {
    method: 'PUT',
    headers,
    body: JSON.stringify(updates),
  });
  await parseResponse(res);
}

export async function getPortalSettings(): Promise<PortalSettingsDoc> {
  try {
    const res = await fetch(apiUrl('/api/settings'));
    const data = await parseResponse<Record<string, unknown>>(res);
    return hydrateTimestamps({ ...DEFAULT_PORTAL_SETTINGS, ...data }) as unknown as PortalSettingsDoc;
  } catch {
    return DEFAULT_PORTAL_SETTINGS;
  }
}

export async function savePortalSettings(
  settings: Omit<PortalSettingsDoc, 'updatedAt'>,
  _adminUid: string,
  _adminEmail: string,
): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/settings'), {
    method: 'PUT',
    headers,
    body: JSON.stringify(settings),
  });
  await parseResponse(res);
}

export async function logSearchHistory(params: {
  userId: string;
  serviceType: PortalServiceType;
  queryNumber: string;
  maskedSummary: string;
  mode: 'demo' | 'production';
  status: 'found' | 'not_found' | 'error';
}): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/search-history'), {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  await parseResponse(res);
}

export async function getUserSearchHistory(_uid: string): Promise<SearchHistoryDoc[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/search-history'), { headers });
  const data = await parseResponse<{ items: Array<Record<string, unknown>> }>(res);
  return (data.items || []).map((i) => hydrateTimestamps(i) as unknown as SearchHistoryDoc);
}

export async function deleteSearchHistoryEntry(searchId: string): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl(`/api/search-history/${encodeURIComponent(searchId)}`), {
    method: 'DELETE',
    headers,
  });
  await parseResponse(res);
}

export async function findDuplicateActiveOrder(
  uid: string,
  serviceType: PortalServiceType,
  queryNumber: string,
  dob: string,
): Promise<OrderDoc | null> {
  const list = await getUserOrders(uid);
  return (
    list.find(
      (o) =>
        o.serviceType === serviceType &&
        o.queryNumber === queryNumber &&
        o.dob === dob &&
        (o.status === 'awaiting_payment' || o.status === 'payment_pending' || o.status === 'approved'),
    ) || null
  );
}

export async function createOrderDoc(params: {
  orderId: string;
  userId: string;
  userPhone: string;
  userEmail: string;
  serviceType: PortalServiceType;
  queryNumber: string;
  dob: string;
  amount: number;
  mode: 'demo' | 'production';
  accountRole?: 'normal_user' | 'partner';
  partnerId?: string;
}): Promise<OrderDoc> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/orders'), {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = await parseResponse<Record<string, unknown>>(res);
  return hydrateTimestamps(data) as unknown as OrderDoc;
}

export async function getOrderById(orderId: string): Promise<OrderDoc | null> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl(`/api/orders/${encodeURIComponent(orderId)}`), { headers });
  if (res.status === 404) return null;
  const data = await parseResponse<Record<string, unknown>>(res);
  return hydrateTimestamps(data) as unknown as OrderDoc;
}

export async function getReportById(reportId: string): Promise<ReportDoc | null> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl(`/api/reports/${encodeURIComponent(reportId)}`), { headers });
  if (res.status === 404) return null;
  const data = await parseResponse<Record<string, unknown>>(res);
  return hydrateTimestamps(data) as unknown as ReportDoc;
}

export async function getUserOrders(_uid: string): Promise<OrderDoc[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/orders'), { headers });
  const data = await parseResponse<{ items: Array<Record<string, unknown>> }>(res);
  return (data.items || []).map((i) => hydrateTimestamps(i) as unknown as OrderDoc);
}

export async function getUserPayments(_uid: string): Promise<PaymentDoc[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/payments'), { headers });
  const data = await parseResponse<{ items: Array<Record<string, unknown>> }>(res);
  return (data.items || []).map((i) => hydrateTimestamps(i) as unknown as PaymentDoc);
}

export async function getUserReports(_uid: string): Promise<ReportDoc[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/reports'), { headers });
  const data = await parseResponse<{ items: Array<Record<string, unknown>> }>(res);
  return (data.items || []).map((i) => hydrateTimestamps(i) as unknown as ReportDoc);
}

export async function incrementReportDownload(reportId: string, _currentCount?: number): Promise<void> {
  const headers = await getAuthHeaders();
  await fetch(apiUrl(`/api/reports/${encodeURIComponent(reportId)}/download`), {
    method: 'POST',
    headers,
  });
}

export async function createSupportTicket(params: {
  userId: string;
  name: string;
  contact: string;
  orderId: string;
  subject: string;
  message: string;
}): Promise<string> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/support-tickets'), {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = await parseResponse<{ ticketId: string }>(res);
  return data.ticketId;
}

export async function getUserSupportTickets(_uid: string): Promise<SupportTicketDoc[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/support-tickets'), { headers });
  const data = await parseResponse<{ items: Array<Record<string, unknown>> }>(res);
  return (data.items || []).map((i) => hydrateTimestamps(i) as unknown as SupportTicketDoc);
}

// ============================================================================
// Admin Queries & Mutations (Express + Supabase PostgreSQL)
// ============================================================================

export async function adminListUsers(): Promise<UserProfileDoc[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/users'), { headers });
  const data = await parseResponse<{ items: Array<Record<string, unknown>> }>(res);
  return (data.items || []).map((i) => hydrateTimestamps(i) as unknown as UserProfileDoc);
}

export async function adminListOrders(): Promise<OrderDoc[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/orders'), { headers });
  const data = await parseResponse<{ items: Array<Record<string, unknown>> }>(res);
  return (data.items || []).map((i) => hydrateTimestamps(i) as unknown as OrderDoc);
}

export async function adminListPayments(): Promise<PaymentDoc[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/payments'), { headers });
  const data = await parseResponse<{ items: Array<Record<string, unknown>> }>(res);
  return (data.items || []).map((i) => hydrateTimestamps(i) as unknown as PaymentDoc);
}

export async function adminListReports(): Promise<ReportDoc[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/reports'), { headers });
  const data = await parseResponse<{ items: Array<Record<string, unknown>> }>(res);
  return (data.items || []).map((i) => hydrateTimestamps(i) as unknown as ReportDoc);
}

export async function adminListSearchHistory(): Promise<SearchHistoryDoc[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/search-history'), { headers });
  const data = await parseResponse<{ items: Array<Record<string, unknown>> }>(res);
  return (data.items || []).map((i) => hydrateTimestamps(i) as unknown as SearchHistoryDoc);
}

export async function adminListAuditLogs(): Promise<AuditLogDoc[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/audit-logs'), { headers });
  const data = await parseResponse<{ items: Array<Record<string, unknown>> }>(res);
  return (data.items || []).map((i) => hydrateTimestamps(i) as unknown as AuditLogDoc);
}

export async function adminUpdateUserStatus(
  targetUid: string,
  newStatus: 'active' | 'suspended',
  _adminUid: string,
  _adminEmail: string,
): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl(`/api/admin/users/${encodeURIComponent(targetUid)}/status`), {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ status: newStatus }),
  });
  await parseResponse(res);
}

export async function adminUpdateReportStatus(
  reportId: string,
  newStatus: 'unlocked' | 'revoked',
  _adminUid: string,
  _adminEmail: string,
): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl(`/api/admin/reports/${encodeURIComponent(reportId)}/status`), {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ status: newStatus }),
  });
  await parseResponse(res);
}

// ============================================================================
// SEO Pages, Global SEO Settings & Blog CMS
// ============================================================================

export async function getSeoPagesMap(): Promise<Record<string, SeoPageConfig>> {
  try {
    const res = await fetch(apiUrl('/api/seo/pages'));
    return await parseResponse<Record<string, SeoPageConfig>>(res);
  } catch {
    return Object.fromEntries(DEFAULT_SEO_PAGES.map((p) => [p.pageKey, p]));
  }
}

export async function saveSeoPageOverride(
  page: SeoPageConfig,
  _adminUid: string,
  _adminEmail: string,
): Promise<SeoPageConfig> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl(`/api/admin/seo/pages/${encodeURIComponent(page.pageKey)}`), {
    method: 'PUT',
    headers,
    body: JSON.stringify(page),
  });
  return parseResponse<SeoPageConfig>(res);
}

export async function getSeoGlobalSettings(): Promise<SeoGlobalSettings> {
  try {
    const res = await fetch(apiUrl('/api/seo/global'));
    return await parseResponse<SeoGlobalSettings>(res);
  } catch {
    return { ...DEFAULT_SEO_GLOBAL_SETTINGS };
  }
}

export async function saveSeoGlobalSettings(
  settings: SeoGlobalSettings,
  _adminUid: string,
  _adminEmail: string,
): Promise<SeoGlobalSettings> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/seo/global'), {
    method: 'PUT',
    headers,
    body: JSON.stringify(settings),
  });
  return parseResponse<SeoGlobalSettings>(res);
}

export async function listPublishedBlogPosts(): Promise<BlogArticleRecord[]> {
  try {
    const res = await fetch(apiUrl('/api/blogs'));
    const data = await parseResponse<{ posts: BlogArticleRecord[] }>(res);
    return data.posts || DEFAULT_BLOG_ARTICLES;
  } catch {
    return DEFAULT_BLOG_ARTICLES;
  }
}

export async function adminListAllBlogPosts(): Promise<BlogArticleRecord[]> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(apiUrl('/api/admin/blogs'), { headers });
    const data = await parseResponse<{ posts: BlogArticleRecord[] }>(res);
    return data.posts || DEFAULT_BLOG_ARTICLES;
  } catch {
    return DEFAULT_BLOG_ARTICLES;
  }
}

export async function adminSaveBlogPost(
  article: Omit<BlogArticleRecord, 'articleId' | 'updatedAtIso'> & { articleId?: string },
  _adminUid: string,
  _adminEmail: string,
): Promise<BlogArticleRecord> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/blogs'), {
    method: 'POST',
    headers,
    body: JSON.stringify(article),
  });
  return parseResponse<BlogArticleRecord>(res);
}

export async function adminDeleteBlogPost(
  articleId: string,
  _adminUid: string,
  _adminEmail: string,
): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl(`/api/admin/blogs/${encodeURIComponent(articleId)}`), {
    method: 'DELETE',
    headers,
  });
  await parseResponse(res);
}

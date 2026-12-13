import { apiUrl, getAuthHeaders, parseResponse } from './apiClient';
import { toCompatTimestamp, type CompatTimestamp, type OrderDoc, type ReportDoc } from './firestoreService';

export type PartnerBusinessType =
  | 'Used Car Dealer'
  | 'Multi-brand Used Car Showroom'
  | 'Individual Car Dealer'
  | 'Other';

export type PartnerProofType =
  | 'Shop / Trade Licence'
  | 'GST Certificate'
  | 'Udyam Registration'
  | 'Other Business Proof';

export type PartnerApplicationStatus =
  | 'payment_pending'
  | 'payment_failed'
  | 'pending_admin_review'
  | 'under_review'
  | 'correction_required'
  | 'approved'
  | 'rejected';

export type PartnerPaymentStatus =
  | 'payment_pending'
  | 'pending_verification'
  | 'paid'
  | 'failed'
  | 'refunded';

export type PartnerRefundStatus =
  | 'not_applicable'
  | 'under_review'
  | 'eligible'
  | 'processed'
  | 'non_refundable';

export type PartnerAccountStatus = 'active' | 'suspended';

export type PartnerTicketCategory =
  | 'RC Service Issue'
  | 'DL Service Issue'
  | 'Payment Issue'
  | 'Account Issue'
  | 'Document Verification'
  | 'Technical Issue'
  | 'Other';

export type PartnerTicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export interface PartnerApplicationDoc {
  userId: string;
  applicationRef: string;
  fullName: string;
  mobile: string;
  whatsapp: string;
  email: string;
  shopName: string;
  businessType: PartnerBusinessType;
  businessAddress: string;
  areaLocality: string;
  city: string;
  state: string;
  pinCode: string;
  shopPhotoUrl: string;
  shopPhotoName: string;
  businessProofType: PartnerProofType;
  businessProofUrl: string;
  businessProofName: string;
  termsAccepted: boolean;
  privacyAccepted: boolean;
  applicationStatus: PartnerApplicationStatus;
  paymentStatus: PartnerPaymentStatus;
  registrationFee: number;
  latestPaymentId: string;
  latestUtr: string;
  partnerId: string;
  adminRemarks: string;
  correctionFields: string[];
  rejectionReason: string;
  refundStatus: PartnerRefundStatus;
  refundReference: string;
  approvedBy: string;
  approvedAtIso: string;
  history: string[];
  createdAt: CompatTimestamp | null;
  updatedAt: CompatTimestamp | null;
}

export interface PartnerProfileDoc {
  userId: string;
  partnerId: string;
  applicationRef: string;
  fullName: string;
  mobile: string;
  whatsapp: string;
  email: string;
  shopName: string;
  businessType: string;
  businessAddress: string;
  areaLocality: string;
  city: string;
  state: string;
  pinCode: string;
  shopPhotoUrl: string;
  shopPhotoName: string;
  businessProofType: string;
  businessProofUrl: string;
  businessProofName: string;
  applicationStatus: 'approved';
  accountStatus: PartnerAccountStatus;
  paymentStatus: 'paid';
  registrationFeePaid: number;
  registrationPaymentId: string;
  suspensionReason: string;
  pendingChangeRequest: string;
  approvedBy: string;
  activatedAtIso: string;
  createdAt: CompatTimestamp | null;
  updatedAt: CompatTimestamp | null;
}

export interface PartnerPaymentDoc {
  paymentId: string;
  userId: string;
  applicationRef: string;
  amount: number;
  paymentType: 'ONE_TIME_LIFETIME_REGISTRATION';
  paymentMethod: string;
  transactionId: string;
  upiIdUsed: string;
  screenshotUrl: string;
  verificationStatus: 'pending_verification' | 'paid' | 'failed' | 'refunded';
  verifiedBy: string;
  verifiedAtIso: string;
  failureReason: string;
  refundStatus: PartnerRefundStatus;
  refundReference: string;
  createdAt: CompatTimestamp | null;
  updatedAt: CompatTimestamp | null;
}

export interface PartnerNotificationDoc {
  notificationId: string;
  userId: string;
  eventType: string;
  title: string;
  message: string;
  read: boolean;
  relatedId: string;
  createdAt: CompatTimestamp | null;
  updatedAt: CompatTimestamp | null;
}

export interface PartnerTicketReply {
  senderRole: 'partner' | 'admin';
  senderName: string;
  message: string;
  createdAtIso: string;
}

export interface PartnerSupportTicketDoc {
  ticketId: string;
  userId: string;
  partnerId: string;
  partnerName: string;
  category: PartnerTicketCategory;
  subject: string;
  description: string;
  screenshotUrl: string;
  screenshotName: string;
  status: PartnerTicketStatus;
  replies: PartnerTicketReply[];
  createdAt: CompatTimestamp | null;
  updatedAt: CompatTimestamp | null;
}

export interface PartnerActivityLogDoc {
  logId: string;
  userId: string;
  partnerId: string;
  actorUid: string;
  actorRole: 'partner' | 'admin';
  action: string;
  details: string;
  createdAt: CompatTimestamp | null;
}

function hydrate<T extends Record<string, unknown>>(row: T): T {
  const out = { ...row } as Record<string, unknown>;
  if ('createdAt' in out) out.createdAt = toCompatTimestamp(out.createdAt);
  if ('updatedAt' in out) out.updatedAt = toCompatTimestamp(out.updatedAt);
  if ('generatedAt' in out) out.generatedAt = toCompatTimestamp(out.generatedAt);
  return out as T;
}

export async function getPartnerApplication(_userId: string): Promise<PartnerApplicationDoc | null> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(apiUrl('/api/partner/application'), { headers });
    const data = await parseResponse<{ application: Record<string, unknown> | null }>(res);
    return data.application ? (hydrate(data.application) as unknown as PartnerApplicationDoc) : null;
  } catch {
    return null;
  }
}

export async function getPartnerProfile(_userId: string): Promise<PartnerProfileDoc | null> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(apiUrl('/api/partner/profile'), { headers });
    const data = await parseResponse<{ profile: Record<string, unknown> | null }>(res);
    return data.profile ? (hydrate(data.profile) as unknown as PartnerProfileDoc) : null;
  } catch {
    return null;
  }
}

export function subscribePartnerApplication(
  userId: string,
  onUpdate: (docData: PartnerApplicationDoc | null) => void,
): () => void {
  let active = true;
  const poll = () => {
    if (!active) return;
    void getPartnerApplication(userId).then((d) => {
      if (active) onUpdate(d);
    });
  };
  poll();
  const id = window.setInterval(poll, 30_000);
  return () => {
    active = false;
    window.clearInterval(id);
  };
}

export function subscribePartnerProfile(
  userId: string,
  onUpdate: (docData: PartnerProfileDoc | null) => void,
): () => void {
  let active = true;
  const poll = () => {
    if (!active) return;
    void getPartnerProfile(userId).then((d) => {
      if (active) onUpdate(d);
    });
  };
  poll();
  const id = window.setInterval(poll, 30_000);
  return () => {
    active = false;
    window.clearInterval(id);
  };
}

export async function createPartnerApplication(
  input: Omit<
    PartnerApplicationDoc,
    | 'applicationRef'
    | 'termsAccepted'
    | 'privacyAccepted'
    | 'applicationStatus'
    | 'paymentStatus'
    | 'latestPaymentId'
    | 'latestUtr'
    | 'partnerId'
    | 'adminRemarks'
    | 'correctionFields'
    | 'rejectionReason'
    | 'refundStatus'
    | 'refundReference'
    | 'approvedBy'
    | 'approvedAtIso'
    | 'history'
    | 'createdAt'
    | 'updatedAt'
  >,
): Promise<PartnerApplicationDoc> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/partner/application'), {
    method: 'POST',
    headers,
    body: JSON.stringify(input),
  });
  const data = await parseResponse<{ application: Record<string, unknown> }>(res);
  return hydrate(data.application) as unknown as PartnerApplicationDoc;
}

export async function submitPartnerCorrections(input: {
  userId: string;
  existing: PartnerApplicationDoc;
  updates: Record<string, unknown>;
}): Promise<PartnerApplicationDoc> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/partner/application/corrections'), {
    method: 'PUT',
    headers,
    body: JSON.stringify(input.updates),
  });
  const data = await parseResponse<{ application: Record<string, unknown> }>(res);
  return hydrate(data.application) as unknown as PartnerApplicationDoc;
}

export async function listMyPartnerPayments(_userId: string): Promise<PartnerPaymentDoc[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/partner/payments'), { headers });
  const data = await parseResponse<{ items: Array<Record<string, unknown>> }>(res);
  return (data.items || []).map((i) => hydrate(i) as unknown as PartnerPaymentDoc);
}

export async function listMyPartnerNotifications(_userId: string): Promise<PartnerNotificationDoc[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/partner/notifications'), { headers });
  const data = await parseResponse<{ items: Array<Record<string, unknown>> }>(res);
  return (data.items || []).map((i) => hydrate(i) as unknown as PartnerNotificationDoc);
}

export async function markPartnerNotificationRead(notificationId: string): Promise<void> {
  const headers = await getAuthHeaders();
  await fetch(apiUrl(`/api/partner/notifications/${encodeURIComponent(notificationId)}/read`), {
    method: 'POST',
    headers,
  });
}

export async function markAllPartnerNotificationsRead(_userId: string): Promise<void> {
  const headers = await getAuthHeaders();
  await fetch(apiUrl('/api/partner/notifications/read-all'), { method: 'POST', headers });
}

export async function listMyPartnerTickets(_userId: string): Promise<PartnerSupportTicketDoc[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/partner/tickets'), { headers });
  const data = await parseResponse<{ items: Array<Record<string, unknown>> }>(res);
  return (data.items || []).map((i) => hydrate(i) as unknown as PartnerSupportTicketDoc);
}

export async function createPartnerSupportTicket(input: {
  userId: string;
  partnerId: string;
  partnerName: string;
  category: PartnerTicketCategory;
  subject: string;
  description: string;
  screenshotUrl?: string;
  screenshotName?: string;
}): Promise<PartnerSupportTicketDoc> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/partner/tickets'), {
    method: 'POST',
    headers,
    body: JSON.stringify(input),
  });
  const data = await parseResponse<{ ticket: Record<string, unknown> }>(res);
  return hydrate(data.ticket) as unknown as PartnerSupportTicketDoc;
}

export async function replyToPartnerTicket(input: {
  ticket: PartnerSupportTicketDoc;
  senderRole: 'partner' | 'admin';
  senderName: string;
  message: string;
  actorUid: string;
  nextStatus?: PartnerTicketStatus;
}): Promise<PartnerSupportTicketDoc> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl(`/api/partner/tickets/${encodeURIComponent(input.ticket.ticketId)}/reply`), {
    method: 'POST',
    headers,
    body: JSON.stringify({
      senderRole: input.senderRole,
      senderName: input.senderName,
      message: input.message,
      nextStatus: input.nextStatus,
    }),
  });
  const data = await parseResponse<{ ticket: Record<string, unknown> }>(res);
  return hydrate(data.ticket) as unknown as PartnerSupportTicketDoc;
}

export async function updatePartnerProfileContact(input: {
  userId: string;
  partnerId: string;
  whatsapp?: string;
  pendingChangeRequest?: string;
}): Promise<PartnerProfileDoc> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/partner/profile/contact'), {
    method: 'PATCH',
    headers,
    body: JSON.stringify(input),
  });
  const data = await parseResponse<{ profile: Record<string, unknown> }>(res);
  return hydrate(data.profile) as unknown as PartnerProfileDoc;
}

export async function listMyPartnerActivityLogs(_userId: string): Promise<PartnerActivityLogDoc[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/partner/activity-logs'), { headers });
  const data = await parseResponse<{ items: Array<Record<string, unknown>> }>(res);
  return (data.items || []).map((i) => hydrate(i) as unknown as PartnerActivityLogDoc);
}

// Admin Partner Operations
export async function adminListPartnerApplications(): Promise<PartnerApplicationDoc[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/partner/applications'), { headers });
  const data = await parseResponse<{ items: Array<Record<string, unknown>> }>(res);
  return (data.items || []).map((i) => hydrate(i) as unknown as PartnerApplicationDoc);
}

export async function adminListPartnerProfiles(): Promise<PartnerProfileDoc[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/partner/profiles'), { headers });
  const data = await parseResponse<{ items: Array<Record<string, unknown>> }>(res);
  return (data.items || []).map((i) => hydrate(i) as unknown as PartnerProfileDoc);
}

export async function adminListPartnerPayments(): Promise<PartnerPaymentDoc[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/partner/payments'), { headers });
  const data = await parseResponse<{ items: Array<Record<string, unknown>> }>(res);
  return (data.items || []).map((i) => hydrate(i) as unknown as PartnerPaymentDoc);
}

export async function adminListPartnerTickets(): Promise<PartnerSupportTicketDoc[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/partner/tickets'), { headers });
  const data = await parseResponse<{ items: Array<Record<string, unknown>> }>(res);
  return (data.items || []).map((i) => hydrate(i) as unknown as PartnerSupportTicketDoc);
}

export async function adminListPartnerActivityLogs(): Promise<PartnerActivityLogDoc[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/partner/activity-logs'), { headers });
  const data = await parseResponse<{ items: Array<Record<string, unknown>> }>(res);
  return (data.items || []).map((i) => hydrate(i) as unknown as PartnerActivityLogDoc);
}

export async function adminMarkPartnerUnderReview(
  app: PartnerApplicationDoc,
  _adminUid: string,
  remarks: string,
): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl(`/api/admin/partner/${encodeURIComponent(app.userId)}/status`), {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'under_review', remarks }),
  });
  await parseResponse(res);
}

export async function adminRequestPartnerCorrection(
  app: PartnerApplicationDoc,
  _adminUid: string,
  correctionFields: string[],
  remarks: string,
): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl(`/api/admin/partner/${encodeURIComponent(app.userId)}/status`), {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'correction_required', correctionFields, remarks }),
  });
  await parseResponse(res);
}

export async function adminApprovePartnerApplication(
  app: PartnerApplicationDoc,
  _adminUid: string,
  adminRemarks: string,
  _latestPayment?: PartnerPaymentDoc | null,
): Promise<{ partnerId: string; profile: PartnerProfileDoc }> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl(`/api/admin/partner/${encodeURIComponent(app.userId)}/approve`), {
    method: 'POST',
    headers,
    body: JSON.stringify({ adminRemarks }),
  });
  const data = await parseResponse<{ partnerId: string; profile: Record<string, unknown> }>(res);
  return { partnerId: data.partnerId, profile: hydrate(data.profile) as unknown as PartnerProfileDoc };
}

export async function adminRejectPartnerApplication(
  app: PartnerApplicationDoc,
  _adminUid: string,
  rejectionReason: string,
  refundStatus: PartnerRefundStatus,
  refundReference: string,
  _latestPayment?: PartnerPaymentDoc | null,
): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl(`/api/admin/partner/${encodeURIComponent(app.userId)}/status`), {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'reject', rejectionReason, refundStatus, refundReference }),
  });
  await parseResponse(res);
}

export async function adminSuspendPartner(
  profile: PartnerProfileDoc,
  _adminUid: string,
  suspensionReason: string,
): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl(`/api/admin/partner/${encodeURIComponent(profile.userId)}/status`), {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'suspend', suspensionReason }),
  });
  await parseResponse(res);
}

export async function adminReactivatePartner(
  profile: PartnerProfileDoc,
  _adminUid: string,
): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl(`/api/admin/partner/${encodeURIComponent(profile.userId)}/status`), {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'reactivate' }),
  });
  await parseResponse(res);
}

export async function adminBroadcastPartnerAnnouncement(
  _profiles: PartnerProfileDoc[],
  _adminUid: string,
  title: string,
  message: string,
): Promise<number> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/partner/broadcast'), {
    method: 'POST',
    headers,
    body: JSON.stringify({ title, message }),
  });
  const data = await parseResponse<{ sentCount: number }>(res);
  return data.sentCount;
}

export async function adminGetPartnerOrdersAndReports(
  userId: string,
): Promise<{ orders: OrderDoc[]; reports: ReportDoc[] }> {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl(`/api/admin/partner/${encodeURIComponent(userId)}/orders-reports`), {
    headers,
  });
  const data = await parseResponse<{
    orders: Array<Record<string, unknown>>;
    reports: Array<Record<string, unknown>>;
  }>(res);
  return {
    orders: (data.orders || []).map((o) => hydrate(o) as unknown as OrderDoc),
    reports: (data.reports || []).map((r) => hydrate(r) as unknown as ReportDoc),
  };
}

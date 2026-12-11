import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  type Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type { OrderDoc, ReportDoc } from './firestoreService';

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
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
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
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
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
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface PartnerNotificationDoc {
  notificationId: string;
  userId: string;
  eventType: string;
  title: string;
  message: string;
  read: boolean;
  relatedId: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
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
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface PartnerActivityLogDoc {
  logId: string;
  userId: string;
  partnerId: string;
  actorUid: string;
  actorRole: 'partner' | 'admin';
  action: string;
  details: string;
  createdAt: Timestamp | null;
}

function makePartnerRecordId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${rand}`;
}

function nowHistoryStamp(): string {
  return new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function appendHistory(existing: string[] | undefined, entry: string): string[] {
  const list = Array.isArray(existing) ? existing.slice(-38) : [];
  list.push(`${nowHistoryStamp()} — ${entry.slice(0, 180)}`);
  return list;
}

export async function getPartnerApplication(userId: string): Promise<PartnerApplicationDoc | null> {
  const path = `partnerApplications/${userId}`;
  try {
    const snap = await getDoc(doc(db, 'partnerApplications', userId));
    if (!snap.exists()) return null;
    return snap.data() as PartnerApplicationDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getPartnerProfile(userId: string): Promise<PartnerProfileDoc | null> {
  const path = `partnerProfiles/${userId}`;
  try {
    const snap = await getDoc(doc(db, 'partnerProfiles', userId));
    if (!snap.exists()) return null;
    return snap.data() as PartnerProfileDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribePartnerApplication(
  userId: string,
  onUpdate: (docData: PartnerApplicationDoc | null) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'partnerApplications', userId),
    (snap) => {
      onUpdate(snap.exists() ? (snap.data() as PartnerApplicationDoc) : null);
    },
    (err) => {
      console.warn('[PartnerSync] partnerApplications listener error:', err.message);
    },
  );
}

export function subscribePartnerProfile(
  userId: string,
  onUpdate: (docData: PartnerProfileDoc | null) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'partnerProfiles', userId),
    (snap) => {
      onUpdate(snap.exists() ? (snap.data() as PartnerProfileDoc) : null);
    },
    (err) => {
      console.warn('[PartnerSync] partnerProfiles listener error:', err.message);
    },
  );
}

export async function writePartnerActivityLog(input: {
  userId: string;
  partnerId?: string;
  actorUid: string;
  actorRole: 'partner' | 'admin';
  action: string;
  details: string;
}): Promise<void> {
  const logId = makePartnerRecordId('PLOG');
  try {
    await setDoc(doc(db, 'partnerActivityLogs', logId), {
      logId,
      userId: input.userId,
      partnerId: (input.partnerId || '').slice(0, 32),
      actorUid: input.actorUid,
      actorRole: input.actorRole,
      action: input.action.slice(0, 64),
      details: input.details.slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking audit trail
  }
}

export async function createPartnerNotification(input: {
  userId: string;
  eventType: string;
  title: string;
  message: string;
  relatedId?: string;
}): Promise<void> {
  const notificationId = makePartnerRecordId('PNOTIF');
  try {
    await setDoc(doc(db, 'partnerNotifications', notificationId), {
      notificationId,
      userId: input.userId,
      eventType: input.eventType.slice(0, 64),
      title: input.title.slice(0, 140),
      message: input.message.slice(0, 600),
      read: false,
      relatedId: (input.relatedId || '').slice(0, 64),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking notification
  }
}

export async function createPartnerApplication(input: {
  userId: string;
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
  registrationFee: number;
}): Promise<PartnerApplicationDoc> {
  const path = `partnerApplications/${input.userId}`;
  const existing = await getPartnerApplication(input.userId);
  if (existing) {
    return existing;
  }

  const applicationRef = makePartnerRecordId('VJ-APP');
  const payload = {
    userId: input.userId,
    applicationRef,
    fullName: input.fullName.trim().slice(0, 100),
    mobile: input.mobile.trim().slice(0, 20),
    whatsapp: input.whatsapp.trim().slice(0, 20),
    email: input.email.trim().toLowerCase().slice(0, 120),
    shopName: input.shopName.trim().slice(0, 140),
    businessType: input.businessType,
    businessAddress: input.businessAddress.trim().slice(0, 300),
    areaLocality: input.areaLocality.trim().slice(0, 120),
    city: input.city.trim().slice(0, 80),
    state: input.state.trim().slice(0, 80),
    pinCode: input.pinCode.trim().slice(0, 6),
    shopPhotoUrl: input.shopPhotoUrl.trim().slice(0, 500),
    shopPhotoName: input.shopPhotoName.trim().slice(0, 160),
    businessProofType: input.businessProofType,
    businessProofUrl: input.businessProofUrl.trim().slice(0, 500),
    businessProofName: input.businessProofName.trim().slice(0, 160),
    termsAccepted: true,
    privacyAccepted: true,
    applicationStatus: 'payment_pending' as PartnerApplicationStatus,
    paymentStatus: 'payment_pending' as PartnerPaymentStatus,
    registrationFee: input.registrationFee,
    latestPaymentId: '',
    latestUtr: '',
    partnerId: '',
    adminRemarks: '',
    correctionFields: [] as string[],
    rejectionReason: '',
    refundStatus: 'not_applicable' as PartnerRefundStatus,
    refundReference: '',
    approvedBy: '',
    approvedAtIso: '',
    history: appendHistory([], `Application ${applicationRef} created. Awaiting ₹${input.registrationFee} one-time registration fee.`),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'partnerApplications', input.userId), payload);
    await createPartnerNotification({
      userId: input.userId,
      eventType: 'registration_submitted',
      title: 'Partner Application Created',
      message: `Application ${applicationRef} has been created for ${payload.shopName}. Complete the one-time ₹${input.registrationFee} registration fee to submit for admin verification.`,
      relatedId: applicationRef,
    });
    await writePartnerActivityLog({
      userId: input.userId,
      actorUid: input.userId,
      actorRole: 'partner',
      action: 'APPLICATION_CREATED',
      details: `Created Used Car Dealer partner application ${applicationRef} (${payload.shopName}, ${payload.city}).`,
    });
    const fresh = await getPartnerApplication(input.userId);
    return fresh!;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function submitPartnerRegistrationPayment(input: {
  userId: string;
  application: PartnerApplicationDoc;
  utr: string;
  upiIdUsed: string;
  screenshotUrl?: string;
  paymentMethod?: string;
  amountOverride?: number;
}): Promise<{ payment: PartnerPaymentDoc; application: PartnerApplicationDoc }> {
  const cleanUtr = input.utr.trim().toUpperCase();
  if (!/^[A-Za-z0-9]{6,40}$/.test(cleanUtr)) {
    throw new Error('UTR / Transaction reference must be 6–40 letters or digits.');
  }

  // Prevent duplicate submission with the same UTR for this partner
  const existingPayments = await listMyPartnerPayments(input.userId);
  const duplicate = existingPayments.find(
    (p) => p.transactionId.toUpperCase() === cleanUtr && p.verificationStatus !== 'failed',
  );
  if (duplicate) {
    throw new Error('This UTR reference has already been submitted for your registration payment.');
  }

  const paymentId = makePartnerRecordId('VJ-PPAY');
  const payPath = `partnerPayments/${paymentId}`;
  const appPath = `partnerApplications/${input.userId}`;

  const paymentPayload = {
    paymentId,
    userId: input.userId,
    applicationRef: input.application.applicationRef,
    amount: input.amountOverride ?? input.application.registrationFee,
    paymentType: 'ONE_TIME_LIFETIME_REGISTRATION' as const,
    paymentMethod: (input.paymentMethod || 'UPI QR / UTR').slice(0, 40),
    transactionId: cleanUtr,
    upiIdUsed: input.upiIdUsed.slice(0, 100),
    screenshotUrl: (input.screenshotUrl || '').slice(0, 500),
    verificationStatus: 'pending_verification' as const,
    verifiedBy: '',
    verifiedAtIso: '',
    failureReason: '',
    refundStatus: 'not_applicable' as PartnerRefundStatus,
    refundReference: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'partnerPayments', paymentId), paymentPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, payPath);
  }

  try {
    await updateDoc(doc(db, 'partnerApplications', input.userId), {
      latestPaymentId: paymentId,
      latestUtr: cleanUtr,
      paymentStatus: 'pending_verification',
      applicationStatus: 'pending_admin_review',
      history: appendHistory(
        input.application.history,
        `One-time ₹${input.application.registrationFee} payment submitted (UTR: ${cleanUtr}). Sent for Admin review.`,
      ),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, appPath);
  }

  await createPartnerNotification({
    userId: input.userId,
    eventType: 'payment_submitted',
    title: 'Registration Payment Submitted',
    message: `Your ₹${input.application.registrationFee} one-time lifetime registration fee (UTR: ${cleanUtr}) has been received and is pending Admin verification.`,
    relatedId: paymentId,
  });

  await writePartnerActivityLog({
    userId: input.userId,
    actorUid: input.userId,
    actorRole: 'partner',
    action: 'REGISTRATION_PAYMENT_SUBMITTED',
    details: `Submitted ₹${input.application.registrationFee} registration payment ${paymentId} with UTR ${cleanUtr}.`,
  });

  const [freshPaySnap, freshApp] = await Promise.all([
    getDoc(doc(db, 'partnerPayments', paymentId)),
    getPartnerApplication(input.userId),
  ]);

  return {
    payment: freshPaySnap.data() as PartnerPaymentDoc,
    application: freshApp!,
  };
}

export async function submitPartnerCorrections(input: {
  userId: string;
  existing: PartnerApplicationDoc;
  updates: {
    fullName: string;
    mobile: string;
    whatsapp: string;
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
  };
}): Promise<PartnerApplicationDoc> {
  const path = `partnerApplications/${input.userId}`;
  try {
    await updateDoc(doc(db, 'partnerApplications', input.userId), {
      fullName: input.updates.fullName.trim().slice(0, 100),
      mobile: input.updates.mobile.trim().slice(0, 20),
      whatsapp: input.updates.whatsapp.trim().slice(0, 20),
      shopName: input.updates.shopName.trim().slice(0, 140),
      businessType: input.updates.businessType,
      businessAddress: input.updates.businessAddress.trim().slice(0, 300),
      areaLocality: input.updates.areaLocality.trim().slice(0, 120),
      city: input.updates.city.trim().slice(0, 80),
      state: input.updates.state.trim().slice(0, 80),
      pinCode: input.updates.pinCode.trim().slice(0, 6),
      shopPhotoUrl: input.updates.shopPhotoUrl.trim().slice(0, 500),
      shopPhotoName: input.updates.shopPhotoName.trim().slice(0, 160),
      businessProofType: input.updates.businessProofType,
      businessProofUrl: input.updates.businessProofUrl.trim().slice(0, 500),
      businessProofName: input.updates.businessProofName.trim().slice(0, 160),
      applicationStatus: 'under_review',
      correctionFields: [],
      history: appendHistory(
        input.existing.history,
        'Partner submitted requested corrections. Moved back to Under Review (no additional fee charged).',
      ),
      updatedAt: serverTimestamp(),
    });

    await createPartnerNotification({
      userId: input.userId,
      eventType: 'correction_submitted',
      title: 'Corrections Resubmitted',
      message: `Your updated details and verification documents for ${input.existing.applicationRef} are now Under Review by our Admin team.`,
      relatedId: input.existing.applicationRef,
    });

    await writePartnerActivityLog({
      userId: input.userId,
      actorUid: input.userId,
      actorRole: 'partner',
      action: 'CORRECTION_RESUBMITTED',
      details: `Resubmitted corrected application ${input.existing.applicationRef}.`,
    });

    return (await getPartnerApplication(input.userId))!;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listMyPartnerPayments(userId: string): Promise<PartnerPaymentDoc[]> {
  const path = 'partnerPayments';
  try {
    const q = query(
      collection(db, 'partnerPayments'),
      where('userId', '==', userId),
      orderBy('createdAt', 'desc'),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PartnerPaymentDoc);
  } catch {
    // Fallback without composite index
    try {
      const q = query(collection(db, 'partnerPayments'), where('userId', '==', userId), limit(50));
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => d.data() as PartnerPaymentDoc)
        .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  }
}

export async function listMyPartnerNotifications(userId: string): Promise<PartnerNotificationDoc[]> {
  const path = 'partnerNotifications';
  try {
    const q = query(
      collection(db, 'partnerNotifications'),
      where('userId', '==', userId),
      orderBy('createdAt', 'desc'),
      limit(60),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PartnerNotificationDoc);
  } catch {
    try {
      const q = query(collection(db, 'partnerNotifications'), where('userId', '==', userId), limit(60));
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => d.data() as PartnerNotificationDoc)
        .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  }
}

export async function markPartnerNotificationRead(notificationId: string): Promise<void> {
  const path = `partnerNotifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'partnerNotifications', notificationId), {
      read: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markAllPartnerNotificationsRead(userId: string): Promise<void> {
  const list = await listMyPartnerNotifications(userId);
  const unread = list.filter((n) => !n.read);
  if (unread.length === 0) return;
  const batch = writeBatch(db);
  unread.forEach((n) => {
    batch.update(doc(db, 'partnerNotifications', n.notificationId), {
      read: true,
      updatedAt: serverTimestamp(),
    });
  });
  await batch.commit();
}

export async function listMyPartnerTickets(userId: string): Promise<PartnerSupportTicketDoc[]> {
  const path = 'partnerSupportTickets';
  try {
    const q = query(
      collection(db, 'partnerSupportTickets'),
      where('userId', '==', userId),
      orderBy('createdAt', 'desc'),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PartnerSupportTicketDoc);
  } catch {
    try {
      const q = query(collection(db, 'partnerSupportTickets'), where('userId', '==', userId), limit(50));
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => d.data() as PartnerSupportTicketDoc)
        .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  }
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
  const ticketId = makePartnerRecordId('PTKT');
  const path = `partnerSupportTickets/${ticketId}`;
  const payload = {
    ticketId,
    userId: input.userId,
    partnerId: input.partnerId.slice(0, 32),
    partnerName: input.partnerName.trim().slice(0, 120),
    category: input.category,
    subject: input.subject.trim().slice(0, 140),
    description: input.description.trim().slice(0, 1500),
    screenshotUrl: (input.screenshotUrl || '').slice(0, 500),
    screenshotName: (input.screenshotName || '').slice(0, 160),
    status: 'open' as PartnerTicketStatus,
    replies: [] as PartnerTicketReply[],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'partnerSupportTickets', ticketId), payload);
    await writePartnerActivityLog({
      userId: input.userId,
      partnerId: input.partnerId,
      actorUid: input.userId,
      actorRole: 'partner',
      action: 'SUPPORT_TICKET_CREATED',
      details: `Raised support ticket ${ticketId} (${input.category}): ${input.subject.slice(0, 80)}`,
    });
    const snap = await getDoc(doc(db, 'partnerSupportTickets', ticketId));
    return snap.data() as PartnerSupportTicketDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function replyToPartnerTicket(input: {
  ticket: PartnerSupportTicketDoc;
  senderRole: 'partner' | 'admin';
  senderName: string;
  message: string;
  actorUid: string;
  nextStatus?: PartnerTicketStatus;
}): Promise<PartnerSupportTicketDoc> {
  const path = `partnerSupportTickets/${input.ticket.ticketId}`;
  const nextReplies: PartnerTicketReply[] = [
    ...(Array.isArray(input.ticket.replies) ? input.ticket.replies.slice(-38) : []),
    {
      senderRole: input.senderRole,
      senderName: input.senderName.trim().slice(0, 80),
      message: input.message.trim().slice(0, 1000),
      createdAtIso: new Date().toISOString(),
    },
  ];

  const updateData: Record<string, unknown> = {
    replies: nextReplies,
    updatedAt: serverTimestamp(),
  };
  if (input.senderRole === 'admin' && input.nextStatus) {
    updateData.status = input.nextStatus;
  }

  try {
    await updateDoc(doc(db, 'partnerSupportTickets', input.ticket.ticketId), updateData);
    if (input.senderRole === 'admin') {
      await createPartnerNotification({
        userId: input.ticket.userId,
        eventType: 'support_ticket_reply',
        title: `Support Reply on ${input.ticket.ticketId}`,
        message: `Admin replied to your ticket "${input.ticket.subject}". Status: ${(input.nextStatus || input.ticket.status).replace('_', ' ').toUpperCase()}.`,
        relatedId: input.ticket.ticketId,
      });
    }
    const snap = await getDoc(doc(db, 'partnerSupportTickets', input.ticket.ticketId));
    return snap.data() as PartnerSupportTicketDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updatePartnerProfileContact(input: {
  userId: string;
  partnerId: string;
  whatsapp?: string;
  pendingChangeRequest?: string;
}): Promise<PartnerProfileDoc> {
  const path = `partnerProfiles/${input.userId}`;
  const updateData: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (typeof input.whatsapp === 'string' && input.whatsapp.trim().length >= 10) {
    updateData.whatsapp = input.whatsapp.trim().slice(0, 20);
  }
  if (typeof input.pendingChangeRequest === 'string') {
    updateData.pendingChangeRequest = input.pendingChangeRequest.trim().slice(0, 1500);
  }

  try {
    await updateDoc(doc(db, 'partnerProfiles', input.userId), updateData);
    await writePartnerActivityLog({
      userId: input.userId,
      partnerId: input.partnerId,
      actorUid: input.userId,
      actorRole: 'partner',
      action: input.pendingChangeRequest ? 'PROFILE_CHANGE_REQUESTED' : 'PROFILE_CONTACT_UPDATED',
      details: input.pendingChangeRequest
        ? 'Submitted business/document update request for Admin review.'
        : `Updated WhatsApp contact number to ${input.whatsapp}.`,
    });
    return (await getPartnerProfile(input.userId))!;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listMyPartnerActivityLogs(userId: string): Promise<PartnerActivityLogDoc[]> {
  const path = 'partnerActivityLogs';
  try {
    const q = query(
      collection(db, 'partnerActivityLogs'),
      where('userId', '==', userId),
      orderBy('createdAt', 'desc'),
      limit(60),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PartnerActivityLogDoc);
  } catch {
    try {
      const q = query(collection(db, 'partnerActivityLogs'), where('userId', '==', userId), limit(60));
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => d.data() as PartnerActivityLogDoc)
        .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  }
}

// ============================================================================
// Admin Partner Management Operations
// ============================================================================

export async function adminListPartnerApplications(): Promise<PartnerApplicationDoc[]> {
  const path = 'partnerApplications';
  try {
    const q = query(collection(db, 'partnerApplications'), orderBy('createdAt', 'desc'), limit(250));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PartnerApplicationDoc);
  } catch {
    try {
      const snap = await getDocs(query(collection(db, 'partnerApplications'), limit(250)));
      return snap.docs
        .map((d) => d.data() as PartnerApplicationDoc)
        .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  }
}

export async function adminListPartnerProfiles(): Promise<PartnerProfileDoc[]> {
  const path = 'partnerProfiles';
  try {
    const snap = await getDocs(query(collection(db, 'partnerProfiles'), limit(250)));
    return snap.docs
      .map((d) => d.data() as PartnerProfileDoc)
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminListPartnerPayments(): Promise<PartnerPaymentDoc[]> {
  const path = 'partnerPayments';
  try {
    const snap = await getDocs(query(collection(db, 'partnerPayments'), limit(300)));
    return snap.docs
      .map((d) => d.data() as PartnerPaymentDoc)
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminListPartnerTickets(): Promise<PartnerSupportTicketDoc[]> {
  const path = 'partnerSupportTickets';
  try {
    const snap = await getDocs(query(collection(db, 'partnerSupportTickets'), limit(200)));
    return snap.docs
      .map((d) => d.data() as PartnerSupportTicketDoc)
      .sort((a, b) => (b.updatedAt?.toMillis() || 0) - (a.updatedAt?.toMillis() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminListPartnerActivityLogs(): Promise<PartnerActivityLogDoc[]> {
  const path = 'partnerActivityLogs';
  try {
    const snap = await getDocs(query(collection(db, 'partnerActivityLogs'), limit(150)));
    return snap.docs
      .map((d) => d.data() as PartnerActivityLogDoc)
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminVerifyPartnerRegistrationPayment(
  payment: PartnerPaymentDoc,
  app: PartnerApplicationDoc,
  adminUid: string,
): Promise<void> {
  const nowIso = new Date().toISOString();
  await updateDoc(doc(db, 'partnerPayments', payment.paymentId), {
    verificationStatus: 'paid',
    verifiedBy: adminUid,
    verifiedAtIso: nowIso,
    failureReason: '',
    updatedAt: serverTimestamp(),
  });

  const nextAppStatus: PartnerApplicationStatus =
    app.applicationStatus === 'approved'
      ? 'approved'
      : app.applicationStatus === 'pending_admin_review' ||
          app.applicationStatus === 'payment_pending' ||
          app.applicationStatus === 'payment_failed'
        ? 'under_review'
        : app.applicationStatus;

  await updateDoc(doc(db, 'partnerApplications', app.userId), {
    paymentStatus: 'paid',
    applicationStatus: nextAppStatus,
    history: appendHistory(
      app.history,
      `Admin verified ₹${payment.amount} one-time registration payment (${payment.transactionId}).`,
    ),
    updatedAt: serverTimestamp(),
  });

  await createPartnerNotification({
    userId: app.userId,
    eventType: 'payment_verified',
    title: 'Registration Payment Verified',
    message: `Your ₹${payment.amount} one-time lifetime registration payment (UTR: ${payment.transactionId}) has been verified. Your application is now under Admin review.`,
    relatedId: payment.paymentId,
  });

  await writePartnerActivityLog({
    userId: app.userId,
    partnerId: app.partnerId,
    actorUid: adminUid,
    actorRole: 'admin',
    action: 'PAYMENT_VERIFIED',
    details: `Verified ₹${payment.amount} payment ${payment.paymentId} (UTR ${payment.transactionId}).`,
  });
}

export async function adminMarkPartnerRegistrationPaymentFailed(
  payment: PartnerPaymentDoc,
  app: PartnerApplicationDoc,
  adminUid: string,
  failureReason: string,
): Promise<void> {
  await updateDoc(doc(db, 'partnerPayments', payment.paymentId), {
    verificationStatus: 'failed',
    verifiedBy: adminUid,
    verifiedAtIso: new Date().toISOString(),
    failureReason: failureReason.trim().slice(0, 300),
    updatedAt: serverTimestamp(),
  });

  await updateDoc(doc(db, 'partnerApplications', app.userId), {
    paymentStatus: 'failed',
    applicationStatus: 'payment_failed',
    adminRemarks: failureReason.trim().slice(0, 500),
    history: appendHistory(
      app.history,
      `Registration payment (${payment.transactionId}) marked failed: ${failureReason.trim().slice(0, 120)}`,
    ),
    updatedAt: serverTimestamp(),
  });

  await createPartnerNotification({
    userId: app.userId,
    eventType: 'payment_failed',
    title: 'Registration Payment Verification Failed',
    message: `We could not verify UTR ${payment.transactionId}. Reason: ${failureReason.trim()}. You can retry payment from your Application Status page.`,
    relatedId: payment.paymentId,
  });

  await writePartnerActivityLog({
    userId: app.userId,
    actorUid: adminUid,
    actorRole: 'admin',
    action: 'PAYMENT_FAILED',
    details: `Marked payment ${payment.paymentId} failed: ${failureReason.trim().slice(0, 140)}`,
  });
}

export async function adminMarkPartnerUnderReview(
  app: PartnerApplicationDoc,
  adminUid: string,
  remarks: string,
): Promise<void> {
  await updateDoc(doc(db, 'partnerApplications', app.userId), {
    applicationStatus: 'under_review',
    adminRemarks: remarks.trim().slice(0, 500),
    history: appendHistory(app.history, `Application marked Under Review. ${remarks.trim().slice(0, 100)}`),
    updatedAt: serverTimestamp(),
  });

  await createPartnerNotification({
    userId: app.userId,
    eventType: 'application_under_review',
    title: 'Application Under Review',
    message: `Your partner application ${app.applicationRef} is currently being reviewed by the VahanJankari verification team.`,
    relatedId: app.applicationRef,
  });

  await writePartnerActivityLog({
    userId: app.userId,
    actorUid: adminUid,
    actorRole: 'admin',
    action: 'APPLICATION_UNDER_REVIEW',
    details: `Moved ${app.applicationRef} to Under Review.`,
  });
}

export async function adminRequestPartnerCorrection(
  app: PartnerApplicationDoc,
  adminUid: string,
  correctionFields: string[],
  remarks: string,
): Promise<void> {
  const cleanFields = correctionFields.slice(0, 15);
  await updateDoc(doc(db, 'partnerApplications', app.userId), {
    applicationStatus: 'correction_required',
    correctionFields: cleanFields,
    adminRemarks: remarks.trim().slice(0, 500),
    history: appendHistory(
      app.history,
      `Admin requested corrections (${cleanFields.join(', ') || 'See remarks'}): ${remarks.trim().slice(0, 120)}`,
    ),
    updatedAt: serverTimestamp(),
  });

  await createPartnerNotification({
    userId: app.userId,
    eventType: 'correction_required',
    title: 'Action Required: Update Your Partner Application',
    message: `Admin requested corrections on ${app.applicationRef}: ${remarks.trim()}. Please update the flagged fields from your Application Status page (no extra fee required).`,
    relatedId: app.applicationRef,
  });

  await writePartnerActivityLog({
    userId: app.userId,
    actorUid: adminUid,
    actorRole: 'admin',
    action: 'CORRECTION_REQUESTED',
    details: `Requested corrections on ${app.applicationRef}: ${remarks.trim().slice(0, 160)}`,
  });
}

async function allocateNextPartnerId(adminUid: string): Promise<string> {
  const counterRef = doc(db, 'partnerCounters', 'sequence');
  const nextNumber = await runTransaction(db, async (tx) => {
    const snap = await tx.get(counterRef);
    const currentLast = snap.exists() ? Number(snap.data()?.lastNumber || 1000) : 1000;
    const next = Math.max(1001, currentLast + 1);
    if (!snap.exists()) {
      tx.set(counterRef, {
        counterId: 'sequence',
        lastNumber: next,
        updatedBy: adminUid,
        updatedAt: serverTimestamp(),
      });
    } else {
      tx.update(counterRef, {
        lastNumber: next,
        updatedBy: adminUid,
        updatedAt: serverTimestamp(),
      });
    }
    return next;
  });
  return `VJ-PART-${nextNumber}`;
}

export async function adminApprovePartnerApplication(
  app: PartnerApplicationDoc,
  adminUid: string,
  adminRemarks: string,
  latestPayment?: PartnerPaymentDoc | null,
): Promise<{ partnerId: string; profile: PartnerProfileDoc }> {
  const existingProfile = await getPartnerProfile(app.userId);
  const partnerId = existingProfile?.partnerId || app.partnerId || (await allocateNextPartnerId(adminUid));
  const nowIso = new Date().toISOString();

  // If latest payment is still pending_verification, mark it verified atomically before approval
  if (latestPayment && latestPayment.verificationStatus === 'pending_verification') {
    await updateDoc(doc(db, 'partnerPayments', latestPayment.paymentId), {
      verificationStatus: 'paid',
      verifiedBy: adminUid,
      verifiedAtIso: nowIso,
      failureReason: '',
      updatedAt: serverTimestamp(),
    });
  }

  const profilePayload = {
    userId: app.userId,
    partnerId,
    applicationRef: app.applicationRef,
    fullName: app.fullName,
    mobile: app.mobile,
    whatsapp: app.whatsapp,
    email: app.email,
    shopName: app.shopName,
    businessType: app.businessType,
    businessAddress: app.businessAddress,
    areaLocality: app.areaLocality,
    city: app.city,
    state: app.state,
    pinCode: app.pinCode,
    shopPhotoUrl: app.shopPhotoUrl,
    shopPhotoName: app.shopPhotoName,
    businessProofType: app.businessProofType,
    businessProofUrl: app.businessProofUrl,
    businessProofName: app.businessProofName,
    applicationStatus: 'approved' as const,
    accountStatus: 'active' as const,
    paymentStatus: 'paid' as const,
    registrationFeePaid: app.registrationFee,
    registrationPaymentId: app.latestPaymentId || latestPayment?.paymentId || '',
    suspensionReason: '',
    pendingChangeRequest: '',
    approvedBy: adminUid,
    activatedAtIso: existingProfile?.activatedAtIso || nowIso,
    createdAt: existingProfile?.createdAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (existingProfile) {
    await updateDoc(doc(db, 'partnerProfiles', app.userId), {
      accountStatus: 'active',
      suspensionReason: '',
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(doc(db, 'partnerProfiles', app.userId), profilePayload);
  }

  await updateDoc(doc(db, 'partnerApplications', app.userId), {
    applicationStatus: 'approved',
    paymentStatus: 'paid',
    partnerId,
    adminRemarks: adminRemarks.trim().slice(0, 500),
    correctionFields: [],
    rejectionReason: '',
    approvedBy: adminUid,
    approvedAtIso: nowIso,
    history: appendHistory(
      app.history,
      `Application APPROVED by Admin. Assigned Partner ID: ${partnerId}. Lifetime partner access activated.`,
    ),
    updatedAt: serverTimestamp(),
  });

  await createPartnerNotification({
    userId: app.userId,
    eventType: 'application_approved',
    title: `Partner Account Approved — ID: ${partnerId}`,
    message: `Congratulations! Your VahanJankari Partner account (${partnerId}) is now ACTIVE with lifetime access and ₹20 partner pricing on RC & DL downloads.`,
    relatedId: partnerId,
  });

  await writePartnerActivityLog({
    userId: app.userId,
    partnerId,
    actorUid: adminUid,
    actorRole: 'admin',
    action: 'PARTNER_APPROVED',
    details: `Approved ${app.applicationRef} (${app.shopName}) and assigned immutable Partner ID ${partnerId}.`,
  });

  const freshProfile = (await getPartnerProfile(app.userId))!;
  return { partnerId, profile: freshProfile };
}

export async function adminRejectPartnerApplication(
  app: PartnerApplicationDoc,
  adminUid: string,
  rejectionReason: string,
  refundStatus: PartnerRefundStatus,
  refundReference: string,
  latestPayment?: PartnerPaymentDoc | null,
): Promise<void> {
  if (!rejectionReason.trim()) {
    throw new Error('Rejection reason is mandatory.');
  }

  await updateDoc(doc(db, 'partnerApplications', app.userId), {
    applicationStatus: 'rejected',
    rejectionReason: rejectionReason.trim().slice(0, 500),
    adminRemarks: rejectionReason.trim().slice(0, 500),
    refundStatus,
    refundReference: refundReference.trim().slice(0, 64),
    paymentStatus: refundStatus === 'processed' ? 'refunded' : app.paymentStatus,
    history: appendHistory(
      app.history,
      `Application REJECTED by Admin. Reason: ${rejectionReason.trim().slice(0, 120)} (Refund: ${refundStatus}).`,
    ),
    updatedAt: serverTimestamp(),
  });

  if (latestPayment) {
    await updateDoc(doc(db, 'partnerPayments', latestPayment.paymentId), {
      refundStatus,
      refundReference: refundReference.trim().slice(0, 64),
      verificationStatus:
        refundStatus === 'processed' ? 'refunded' : latestPayment.verificationStatus,
      updatedAt: serverTimestamp(),
    });
  }

  await createPartnerNotification({
    userId: app.userId,
    eventType: 'application_rejected',
    title: 'Partner Application Rejected',
    message: `Your partner application ${app.applicationRef} was not approved. Reason: ${rejectionReason.trim()}. Refund status: ${refundStatus.replace('_', ' ')}.`,
    relatedId: app.applicationRef,
  });

  await writePartnerActivityLog({
    userId: app.userId,
    actorUid: adminUid,
    actorRole: 'admin',
    action: 'PARTNER_REJECTED',
    details: `Rejected ${app.applicationRef}. Reason: ${rejectionReason.trim().slice(0, 140)}`,
  });
}

export async function adminSuspendPartner(
  profile: PartnerProfileDoc,
  adminUid: string,
  suspensionReason: string,
): Promise<void> {
  if (!suspensionReason.trim()) {
    throw new Error('Suspension reason is mandatory.');
  }
  await updateDoc(doc(db, 'partnerProfiles', profile.userId), {
    accountStatus: 'suspended',
    suspensionReason: suspensionReason.trim().slice(0, 500),
    updatedAt: serverTimestamp(),
  });

  await createPartnerNotification({
    userId: profile.userId,
    eventType: 'account_suspended',
    title: 'Partner Account Suspended',
    message: `Your partner account (${profile.partnerId}) has been suspended. Reason: ${suspensionReason.trim()}. Restricted RC & DL partner services are temporarily disabled.`,
    relatedId: profile.partnerId,
  });

  await writePartnerActivityLog({
    userId: profile.userId,
    partnerId: profile.partnerId,
    actorUid: adminUid,
    actorRole: 'admin',
    action: 'PARTNER_SUSPENDED',
    details: `Suspended partner ${profile.partnerId}: ${suspensionReason.trim().slice(0, 160)}`,
  });
}

export async function adminReactivatePartner(
  profile: PartnerProfileDoc,
  adminUid: string,
): Promise<void> {
  await updateDoc(doc(db, 'partnerProfiles', profile.userId), {
    accountStatus: 'active',
    suspensionReason: '',
    updatedAt: serverTimestamp(),
  });

  await createPartnerNotification({
    userId: profile.userId,
    eventType: 'account_reactivated',
    title: 'Partner Account Reactivated',
    message: `Your partner account (${profile.partnerId}) has been reactivated. Full partner RC & DL services at ₹20 are restored.`,
    relatedId: profile.partnerId,
  });

  await writePartnerActivityLog({
    userId: profile.userId,
    partnerId: profile.partnerId,
    actorUid: adminUid,
    actorRole: 'admin',
    action: 'PARTNER_REACTIVATED',
    details: `Reactivated partner ${profile.partnerId}.`,
  });
}

export async function adminBroadcastPartnerAnnouncement(
  profiles: PartnerProfileDoc[],
  adminUid: string,
  title: string,
  message: string,
): Promise<number> {
  const activeTargets = profiles.filter((p) => p.accountStatus === 'active');
  for (const target of activeTargets) {
    await createPartnerNotification({
      userId: target.userId,
      eventType: 'admin_announcement',
      title: title.trim().slice(0, 140),
      message: message.trim().slice(0, 600),
      relatedId: target.partnerId,
    });
  }
  if (activeTargets.length > 0) {
    await writePartnerActivityLog({
      userId: activeTargets[0].userId,
      partnerId: 'BROADCAST',
      actorUid: adminUid,
      actorRole: 'admin',
      action: 'PARTNER_ANNOUNCEMENT_SENT',
      details: `Sent announcement "${title.slice(0, 60)}" to ${activeTargets.length} active partner(s).`,
    });
  }
  return activeTargets.length;
}

export async function adminGetPartnerOrdersAndReports(
  userId: string,
): Promise<{ orders: OrderDoc[]; reports: ReportDoc[] }> {
  const [ordSnap, repSnap] = await Promise.all([
    getDocs(query(collection(db, 'orders'), where('userId', '==', userId), limit(100))),
    getDocs(query(collection(db, 'reports'), where('userId', '==', userId), limit(100))),
  ]);
  const orders = ordSnap.docs
    .map((d) => d.data() as OrderDoc)
    .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  const reports = repSnap.docs
    .map((d) => d.data() as ReportDoc)
    .sort((a, b) => (b.generatedAt?.toMillis() || 0) - (a.generatedAt?.toMillis() || 0));
  return { orders, reports };
}

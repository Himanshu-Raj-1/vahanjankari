import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import {
  buildStorageObjectPath,
  downloadPrivateFileBuffer,
  parseAndValidateBase64DataUrl,
  uploadPrivateFile,
} from '../integrations/storage.js';
import { requireAdmin, requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { authResolveLimiter } from '../middleware/security.js';
import {
  allocatePartnerIdTx,
  ensureProfileRecord,
  getPortalSettingsRepo,
  makeId,
  orders,
  partnerActivityLogs,
  partnerApplications,
  partnerDocuments,
  partnerNotifications,
  partnerPayments,
  partnerProfiles,
  partnerSupportTickets,
  reports,
  requireDb,
  resolvePartnerEmailByIdentifier,
} from '../repositories/portalRepository.js';
import { generatePartnerReceiptPdfBytes, sendPdfResponse } from '../services/pdfService.js';
import { asyncHandler, BadRequestError, ForbiddenError, NotFoundError } from '../utils/errors.js';
import { partnerApplicationCreateSchema, partnerDocUploadSchema } from '../validators/schemas.js';

export const partnerRouter = Router();

function appendHistory(existing: unknown, entry: string): string[] {
  const list = Array.isArray(existing) ? existing.map(String).slice(-38) : [];
  const stamp = new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  list.push(`${stamp} — ${entry.slice(0, 180)}`);
  return list;
}

function withIsoTimestamps<T extends { createdAt?: Date | null; updatedAt?: Date | null }>(row: T) {
  return {
    ...row,
    createdAt: row.createdAt ? row.createdAt.toISOString() : null,
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : null,
  };
}

// Public: resolve Partner ID / Mobile / Email -> Email for Supabase Auth sign-in
partnerRouter.post(
  '/partner/resolve-login',
  authResolveLimiter,
  asyncHandler(async (req, res) => {
    const identifier = String((req.body as Record<string, unknown>)?.identifier || '').trim();
    if (!identifier) {
      throw new BadRequestError('Please enter your Partner ID, Email, or Mobile number.');
    }
    if (identifier.includes('@')) {
      res.json({ email: identifier.toLowerCase() });
      return;
    }
    const email = await resolvePartnerEmailByIdentifier(identifier);
    if (!email) {
      throw new NotFoundError('No partner account found for the provided Partner ID or mobile number.');
    }
    res.json({ email });
  }),
);

// Authenticated: get own partner application & profile
partnerRouter.get(
  '/partner/application',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const [app] = await db
      .select()
      .from(partnerApplications)
      .where(eq(partnerApplications.userId, authUser.id))
      .limit(1);
    res.json({ application: app ? withIsoTimestamps(app) : null });
  }),
);

partnerRouter.get(
  '/partner/profile',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const [profile] = await db
      .select()
      .from(partnerProfiles)
      .where(eq(partnerProfiles.userId, authUser.id))
      .limit(1);
    res.json({ profile: profile ? withIsoTimestamps(profile) : null });
  }),
);

partnerRouter.post(
  '/partner/application',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const parsed = partnerApplicationCreateSchema.parse(req.body);
    const db = requireDb();

    await ensureProfileRecord({
      id: authUser.id,
      email: authUser.email || parsed.email,
      displayName: parsed.fullName,
      phoneNumber: parsed.mobile,
      isAdmin: authUser.isAdmin,
    });

    const [existing] = await db
      .select()
      .from(partnerApplications)
      .where(eq(partnerApplications.userId, authUser.id))
      .limit(1);
    if (existing) {
      res.json({ application: withIsoTimestamps(existing) });
      return;
    }

    const settings = await getPortalSettingsRepo();
    const applicationRef = makeId('VJ-APP');
    const [created] = await db
      .insert(partnerApplications)
      .values({
        userId: authUser.id,
        applicationRef,
        fullName: parsed.fullName,
        mobile: parsed.mobile,
        whatsapp: parsed.whatsapp || parsed.mobile,
        email: parsed.email.toLowerCase(),
        shopName: parsed.shopName,
        businessType: parsed.businessType,
        businessAddress: parsed.businessAddress,
        areaLocality: parsed.areaLocality,
        city: parsed.city,
        state: parsed.state,
        pinCode: parsed.pinCode,
        shopPhotoUrl: parsed.shopPhotoUrl,
        shopPhotoName: parsed.shopPhotoName,
        businessProofType: parsed.businessProofType,
        businessProofUrl: parsed.businessProofUrl,
        businessProofName: parsed.businessProofName,
        registrationFee: settings.partnerRegistrationFee,
        history: appendHistory(
          [],
          `Application ${applicationRef} created. Awaiting ₹${settings.partnerRegistrationFee} one-time registration fee.`,
        ),
      })
      .returning();

    await db.insert(partnerNotifications).values({
      notificationId: makeId('PNOTIF'),
      userId: authUser.id,
      eventType: 'registration_submitted',
      title: 'Partner Application Created',
      message: `Application ${applicationRef} has been created for ${parsed.shopName}. Complete the ₹${settings.partnerRegistrationFee} registration fee via Cashfree to submit for verification.`,
      relatedId: applicationRef,
    });

    await db.insert(partnerActivityLogs).values({
      logId: makeId('PLOG'),
      userId: authUser.id,
      actorUid: authUser.id,
      actorRole: 'partner',
      action: 'APPLICATION_CREATED',
      details: `Created Used Car Dealer partner application ${applicationRef} (${parsed.shopName}).`,
    });

    res.status(201).json({ application: withIsoTimestamps(created) });
  }),
);

partnerRouter.put(
  '/partner/application/corrections',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const [existing] = await db
      .select()
      .from(partnerApplications)
      .where(eq(partnerApplications.userId, authUser.id))
      .limit(1);
    if (!existing) throw new NotFoundError('Partner application not found.');

    const updates = req.body as Record<string, unknown>;
    const [updated] = await db
      .update(partnerApplications)
      .set({
        fullName: String(updates.fullName || existing.fullName).slice(0, 100),
        mobile: String(updates.mobile || existing.mobile).slice(0, 20),
        whatsapp: String(updates.whatsapp || existing.whatsapp).slice(0, 20),
        shopName: String(updates.shopName || existing.shopName).slice(0, 140),
        businessType: String(updates.businessType || existing.businessType),
        businessAddress: String(updates.businessAddress || existing.businessAddress).slice(0, 300),
        areaLocality: String(updates.areaLocality || existing.areaLocality).slice(0, 120),
        city: String(updates.city || existing.city).slice(0, 80),
        state: String(updates.state || existing.state).slice(0, 80),
        pinCode: String(updates.pinCode || existing.pinCode).slice(0, 6),
        shopPhotoUrl: String(updates.shopPhotoUrl ?? existing.shopPhotoUrl).slice(0, 500),
        shopPhotoName: String(updates.shopPhotoName ?? existing.shopPhotoName).slice(0, 160),
        businessProofType: String(updates.businessProofType || existing.businessProofType),
        businessProofUrl: String(updates.businessProofUrl ?? existing.businessProofUrl).slice(0, 500),
        businessProofName: String(updates.businessProofName ?? existing.businessProofName).slice(0, 160),
        applicationStatus: 'under_review',
        correctionFields: [],
        history: appendHistory(existing.history, 'Partner submitted requested corrections. Moved back to Under Review.'),
        updatedAt: new Date(),
      })
      .where(eq(partnerApplications.userId, authUser.id))
      .returning();

    res.json({ application: withIsoTimestamps(updated) });
  }),
);

partnerRouter.post(
  '/partner/register-sync',
  requireAuth,
  asyncHandler(async (_req, res) => {
    res.json({ synced: true });
  }),
);

// Private Supabase Storage upload for Partner Documents (shop photo, GST/trade licence, screenshots)
partnerRouter.post(
  '/partner/docs/upload',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const parsed = partnerDocUploadSchema.parse(req.body);
    const validated = parseAndValidateBase64DataUrl(parsed.dataUrl, parsed.fileName);

    const db = requireDb();
    await ensureProfileRecord({
      id: authUser.id,
      email: authUser.email,
      displayName: authUser.displayName,
      isAdmin: authUser.isAdmin,
    });

    const docId = makeId('PDOC');
    const storagePath = buildStorageObjectPath(authUser.id, parsed.purpose, validated.extension);
    await uploadPrivateFile({
      bucket: 'partner-documents',
      objectPath: storagePath,
      buffer: validated.buffer,
      contentType: validated.mimeType,
    });

    await db.insert(partnerDocuments).values({
      docId,
      userId: authUser.id,
      purpose: parsed.purpose,
      fileName: validated.safeFileName,
      mimeType: validated.mimeType,
      sizeBytes: validated.buffer.length,
      storageBucket: 'partner-documents',
      storagePath,
    });

    res.status(201).json({
      docId,
      docUrl: `/api/partner/docs/${docId}`,
      fileName: validated.safeFileName,
      mimeType: validated.mimeType,
      sizeBytes: validated.buffer.length,
    });
  }),
);

partnerRouter.get(
  '/partner/docs/:docId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const docId = String(req.params.docId || '');
    const [docRow] = await db
      .select()
      .from(partnerDocuments)
      .where(eq(partnerDocuments.docId, docId))
      .limit(1);
    if (!docRow) throw new NotFoundError('Document not found.');
    if (!authUser.isAdmin && docRow.userId !== authUser.id) {
      throw new ForbiddenError('You are not authorized to access this document.');
    }

    const buf = await downloadPrivateFileBuffer('partner-documents', docRow.storagePath);
    res.setHeader('Content-Type', docRow.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${docRow.fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(buf);
  }),
);

// Partner payments, notifications, tickets, activity logs, profile contact & receipt PDF
partnerRouter.get(
  '/partner/payments',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const rows = await db
      .select()
      .from(partnerPayments)
      .where(eq(partnerPayments.userId, authUser.id))
      .orderBy(desc(partnerPayments.createdAt))
      .limit(50);
    res.json({ items: rows.map(withIsoTimestamps) });
  }),
);

partnerRouter.get(
  '/partner/notifications',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const rows = await db
      .select()
      .from(partnerNotifications)
      .where(eq(partnerNotifications.userId, authUser.id))
      .orderBy(desc(partnerNotifications.createdAt))
      .limit(60);
    res.json({ items: rows.map(withIsoTimestamps) });
  }),
);

partnerRouter.post(
  '/partner/notifications/:notificationId/read',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const notificationId = String(req.params.notificationId || '');
    const [row] = await db
      .select()
      .from(partnerNotifications)
      .where(eq(partnerNotifications.notificationId, notificationId))
      .limit(1);
    if (!row) throw new NotFoundError('Notification not found.');
    if (!authUser.isAdmin && row.userId !== authUser.id) throw new ForbiddenError('Access denied.');
    await db
      .update(partnerNotifications)
      .set({ read: true, updatedAt: new Date() })
      .where(eq(partnerNotifications.notificationId, notificationId));
    res.json({ updated: true });
  }),
);

partnerRouter.post(
  '/partner/notifications/read-all',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    await db
      .update(partnerNotifications)
      .set({ read: true, updatedAt: new Date() })
      .where(eq(partnerNotifications.userId, authUser.id));
    res.json({ updated: true });
  }),
);

partnerRouter.get(
  '/partner/tickets',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const rows = await db
      .select()
      .from(partnerSupportTickets)
      .where(eq(partnerSupportTickets.userId, authUser.id))
      .orderBy(desc(partnerSupportTickets.createdAt))
      .limit(50);
    res.json({ items: rows.map(withIsoTimestamps) });
  }),
);

partnerRouter.post(
  '/partner/tickets',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const body = req.body as Record<string, unknown>;
    const ticketId = makeId('PTKT');
    const [created] = await db
      .insert(partnerSupportTickets)
      .values({
        ticketId,
        userId: authUser.id,
        partnerId: String(body.partnerId || '').slice(0, 32),
        partnerName: String(body.partnerName || authUser.displayName).slice(0, 120),
        category: String(body.category || 'Other').slice(0, 60),
        subject: String(body.subject || '').trim().slice(0, 140),
        description: String(body.description || '').trim().slice(0, 1500),
        screenshotUrl: String(body.screenshotUrl || '').slice(0, 500),
        screenshotName: String(body.screenshotName || '').slice(0, 160),
        status: 'open',
        replies: [],
      })
      .returning();
    res.status(201).json({ ticket: withIsoTimestamps(created) });
  }),
);

partnerRouter.post(
  '/partner/tickets/:ticketId/reply',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const ticketId = String(req.params.ticketId || '');
    const [ticket] = await db
      .select()
      .from(partnerSupportTickets)
      .where(eq(partnerSupportTickets.ticketId, ticketId))
      .limit(1);
    if (!ticket) throw new NotFoundError('Partner support ticket not found.');
    if (!authUser.isAdmin && ticket.userId !== authUser.id) throw new ForbiddenError('Access denied.');

    const body = req.body as Record<string, unknown>;
    const senderRole = authUser.isAdmin && body.senderRole === 'admin' ? 'admin' : 'partner';
    const existingReplies = Array.isArray(ticket.replies) ? ticket.replies : [];
    const nextReplies = [
      ...existingReplies.slice(-38),
      {
        senderRole,
        senderName: String(body.senderName || authUser.displayName).slice(0, 80),
        message: String(body.message || '').trim().slice(0, 1000),
        createdAtIso: new Date().toISOString(),
      },
    ];

    const [updated] = await db
      .update(partnerSupportTickets)
      .set({
        replies: nextReplies,
        ...(senderRole === 'admin' && typeof body.nextStatus === 'string' ? { status: body.nextStatus } : {}),
        updatedAt: new Date(),
      })
      .where(eq(partnerSupportTickets.ticketId, ticketId))
      .returning();

    res.json({ ticket: withIsoTimestamps(updated) });
  }),
);

partnerRouter.patch(
  '/partner/profile/contact',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const body = req.body as Record<string, unknown>;
    const updates: Partial<typeof partnerProfiles.$inferInsert> = { updatedAt: new Date() };
    if (typeof body.whatsapp === 'string' && body.whatsapp.trim().length >= 10) {
      updates.whatsapp = body.whatsapp.trim().slice(0, 20);
    }
    if (typeof body.pendingChangeRequest === 'string') {
      updates.pendingChangeRequest = body.pendingChangeRequest.trim().slice(0, 1500);
    }
    const [updated] = await db
      .update(partnerProfiles)
      .set(updates)
      .where(eq(partnerProfiles.userId, authUser.id))
      .returning();
    if (!updated) throw new NotFoundError('Partner profile not found.');
    res.json({ profile: withIsoTimestamps(updated) });
  }),
);

partnerRouter.get(
  '/partner/activity-logs',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const rows = await db
      .select()
      .from(partnerActivityLogs)
      .where(eq(partnerActivityLogs.userId, authUser.id))
      .orderBy(desc(partnerActivityLogs.createdAt))
      .limit(60);
    res.json({ items: rows.map(withIsoTimestamps) });
  }),
);

partnerRouter.post(
  '/partner/receipt/pdf',
  requireAuth,
  asyncHandler(async (req, res) => {
    const body = req.body as Record<string, unknown>;
    const pdfBytes = await generatePartnerReceiptPdfBytes({
      paymentId: String(body.paymentId || 'REC'),
      applicationRef: String(body.applicationRef || ''),
      partnerId: typeof body.partnerId === 'string' ? body.partnerId : undefined,
      fullName: String(body.fullName || 'Partner'),
      shopName: typeof body.shopName === 'string' ? body.shopName : undefined,
      email: typeof body.email === 'string' ? body.email : undefined,
      mobile: typeof body.mobile === 'string' ? body.mobile : undefined,
      amount: Number(body.amount || 255),
      paymentTypeLabel: String(body.paymentTypeLabel || 'Partner Registration Fee'),
      paymentMethod: String(body.paymentMethod || 'Cashfree PG'),
      transactionId: String(body.transactionId || ''),
      status: String(body.status || 'PAID'),
      paidAtIso: typeof body.paidAtIso === 'string' ? body.paidAtIso : undefined,
    });
    const safeId = String(body.paymentId || 'receipt').replace(/[^A-Z0-9-]/gi, '');
    sendPdfResponse(res, `VahanJankari_Partner_Receipt_${safeId}.pdf`, pdfBytes);
  }),
);

// ============================================================================
// Admin Partner Management
// ============================================================================

partnerRouter.get(
  '/admin/partner/applications',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const db = requireDb();
    const rows = await db.select().from(partnerApplications).orderBy(desc(partnerApplications.createdAt)).limit(250);
    res.json({ items: rows.map(withIsoTimestamps) });
  }),
);

partnerRouter.get(
  '/admin/partner/profiles',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const db = requireDb();
    const rows = await db.select().from(partnerProfiles).orderBy(desc(partnerProfiles.createdAt)).limit(250);
    res.json({ items: rows.map(withIsoTimestamps) });
  }),
);

partnerRouter.get(
  '/admin/partner/payments',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const db = requireDb();
    const rows = await db.select().from(partnerPayments).orderBy(desc(partnerPayments.createdAt)).limit(300);
    res.json({ items: rows.map(withIsoTimestamps) });
  }),
);

partnerRouter.get(
  '/admin/partner/tickets',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const db = requireDb();
    const rows = await db.select().from(partnerSupportTickets).orderBy(desc(partnerSupportTickets.updatedAt)).limit(200);
    res.json({ items: rows.map(withIsoTimestamps) });
  }),
);

partnerRouter.get(
  '/admin/partner/activity-logs',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const db = requireDb();
    const rows = await db.select().from(partnerActivityLogs).orderBy(desc(partnerActivityLogs.createdAt)).limit(150);
    res.json({ items: rows.map(withIsoTimestamps) });
  }),
);

partnerRouter.post(
  '/admin/partner/:userId/approve',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const targetUserId = String(req.params.userId || '');
    const adminRemarks = String((req.body as Record<string, unknown>)?.adminRemarks || '').trim().slice(0, 500);

    const [app] = await db
      .select()
      .from(partnerApplications)
      .where(eq(partnerApplications.userId, targetUserId))
      .limit(1);
    if (!app) throw new NotFoundError('Partner application not found.');

    const [existingProfile] = await db
      .select()
      .from(partnerProfiles)
      .where(eq(partnerProfiles.userId, targetUserId))
      .limit(1);

    const partnerId = existingProfile?.partnerId || app.partnerId || (await allocatePartnerIdTx(authUser.id));
    const nowIso = new Date().toISOString();

    const [profile] = await db
      .insert(partnerProfiles)
      .values({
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
        applicationStatus: 'approved',
        accountStatus: 'active',
        paymentStatus: 'paid',
        registrationFeePaid: app.registrationFee,
        registrationPaymentId: app.latestPaymentId,
        approvedBy: authUser.id,
        activatedAtIso: existingProfile?.activatedAtIso || nowIso,
      })
      .onConflictDoUpdate({
        target: partnerProfiles.userId,
        set: { accountStatus: 'active', suspensionReason: '', updatedAt: new Date() },
      })
      .returning();

    await db
      .update(partnerApplications)
      .set({
        applicationStatus: 'approved',
        paymentStatus: 'paid',
        partnerId,
        adminRemarks,
        correctionFields: [],
        rejectionReason: '',
        approvedBy: authUser.id,
        approvedAtIso: nowIso,
        history: appendHistory(app.history, `Application APPROVED. Partner ID: ${partnerId}.`),
        updatedAt: new Date(),
      })
      .where(eq(partnerApplications.userId, targetUserId));

    await db.insert(partnerNotifications).values({
      notificationId: makeId('PNOTIF'),
      userId: targetUserId,
      eventType: 'application_approved',
      title: `Partner Account Approved — ID: ${partnerId}`,
      message: `Congratulations! Your VahanJankari Partner account (${partnerId}) is now ACTIVE with partner pricing on RC & DL reports.`,
      relatedId: partnerId,
    });

    res.json({ partnerId, profile: withIsoTimestamps(profile) });
  }),
);

partnerRouter.post(
  '/admin/partner/:userId/status',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const targetUserId = String(req.params.userId || '');
    const body = req.body as Record<string, unknown>;
    const action = String(body.action || '');

    const [app] = await db
      .select()
      .from(partnerApplications)
      .where(eq(partnerApplications.userId, targetUserId))
      .limit(1);

    if (action === 'under_review' && app) {
      const remarks = String(body.remarks || '').trim().slice(0, 500);
      await db
        .update(partnerApplications)
        .set({
          applicationStatus: 'under_review',
          adminRemarks: remarks,
          history: appendHistory(app.history, `Marked Under Review. ${remarks.slice(0, 100)}`),
          updatedAt: new Date(),
        })
        .where(eq(partnerApplications.userId, targetUserId));
      res.json({ updated: true });
      return;
    }

    if (action === 'correction_required' && app) {
      const remarks = String(body.remarks || '').trim().slice(0, 500);
      const correctionFields = Array.isArray(body.correctionFields) ? body.correctionFields.slice(0, 15) : [];
      await db
        .update(partnerApplications)
        .set({
          applicationStatus: 'correction_required',
          correctionFields,
          adminRemarks: remarks,
          history: appendHistory(app.history, `Correction requested: ${remarks.slice(0, 120)}`),
          updatedAt: new Date(),
        })
        .where(eq(partnerApplications.userId, targetUserId));
      res.json({ updated: true });
      return;
    }

    if (action === 'reject' && app) {
      const reason = String(body.rejectionReason || '').trim().slice(0, 500);
      const refundStatus = String(body.refundStatus || 'under_review');
      const refundReference = String(body.refundReference || '').trim().slice(0, 64);
      await db
        .update(partnerApplications)
        .set({
          applicationStatus: 'rejected',
          rejectionReason: reason,
          adminRemarks: reason,
          refundStatus,
          refundReference,
          paymentStatus: refundStatus === 'processed' ? 'refunded' : app.paymentStatus,
          history: appendHistory(app.history, `Rejected: ${reason.slice(0, 120)}`),
          updatedAt: new Date(),
        })
        .where(eq(partnerApplications.userId, targetUserId));
      res.json({ updated: true });
      return;
    }

    if (action === 'suspend') {
      const reason = String(body.suspensionReason || '').trim().slice(0, 500);
      await db
        .update(partnerProfiles)
        .set({ accountStatus: 'suspended', suspensionReason: reason, updatedAt: new Date() })
        .where(eq(partnerProfiles.userId, targetUserId));
      await db.insert(partnerActivityLogs).values({
        logId: makeId('PLOG'),
        userId: targetUserId,
        actorUid: authUser.id,
        actorRole: 'admin',
        action: 'PARTNER_SUSPENDED',
        details: `Suspended partner: ${reason.slice(0, 160)}`,
      });
      res.json({ updated: true });
      return;
    }

    if (action === 'reactivate') {
      await db
        .update(partnerProfiles)
        .set({ accountStatus: 'active', suspensionReason: '', updatedAt: new Date() })
        .where(eq(partnerProfiles.userId, targetUserId));
      res.json({ updated: true });
      return;
    }

    throw new BadRequestError('Invalid partner admin action.');
  }),
);

partnerRouter.post(
  '/admin/partner/broadcast',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const db = requireDb();
    const body = req.body as Record<string, unknown>;
    const title = String(body.title || '').trim().slice(0, 140);
    const message = String(body.message || '').trim().slice(0, 600);
    const activeProfiles = await db
      .select()
      .from(partnerProfiles)
      .where(eq(partnerProfiles.accountStatus, 'active'));

    for (const p of activeProfiles) {
      await db.insert(partnerNotifications).values({
        notificationId: makeId('PNOTIF'),
        userId: p.userId,
        eventType: 'admin_announcement',
        title,
        message,
        relatedId: p.partnerId,
      });
    }
    res.json({ sentCount: activeProfiles.length });
  }),
);

partnerRouter.get(
  '/admin/partner/:userId/orders-reports',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const db = requireDb();
    const targetUserId = String(req.params.userId || '');
    const [ordRows, repRows] = await Promise.all([
      db.select().from(orders).where(eq(orders.userId, targetUserId)).orderBy(desc(orders.createdAt)).limit(100),
      db.select().from(reports).where(eq(reports.userId, targetUserId)).orderBy(desc(reports.generatedAt)).limit(100),
    ]);
    res.json({
      orders: ordRows.map((o) => ({
        ...o,
        amount: Number(o.amount),
        createdAt: o.createdAt.toISOString(),
        updatedAt: o.updatedAt.toISOString(),
      })),
      reports: repRows.map((r) => ({
        ...r,
        generatedAt: r.generatedAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      })),
    });
  }),
);

partnerRouter.post('/admin/partner/sync-state', requireAdmin, (_req, res) => {
  res.json({ synced: true });
});

partnerRouter.post('/admin/partner/sync-batch', requireAdmin, (req, res) => {
  const entries = Array.isArray((req.body as Record<string, unknown>)?.entries)
    ? ((req.body as Record<string, unknown>).entries as unknown[]).length
    : 0;
  res.json({ synced: true, count: entries });
});

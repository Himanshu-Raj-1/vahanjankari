import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { requireAdmin, requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  auditLogs,
  contactInquiries,
  deleteBlogPostRepo,
  ensureProfileRecord,
  getPortalSettingsRepo,
  getSeoGlobalRepo,
  getSeoPagesRepo,
  listBlogPostsRepo,
  makeId,
  orders,
  payments,
  profiles,
  reports,
  requireDb,
  resolveServerPricingForUser,
  saveBlogPostRepo,
  savePortalSettingsRepo,
  saveSeoGlobalRepo,
  saveSeoPageRepo,
  searchHistory,
  supportTickets,
  writeAuditEntry,
} from '../repositories/portalRepository.js';
import { asyncHandler, BadRequestError, ForbiddenError, NotFoundError } from '../utils/errors.js';
import {
  createOrderSchema,
  portalSettingsUpdateSchema,
  searchHistoryCreateSchema,
  supportTicketCreateSchema,
  updateProfileSchema,
} from '../validators/schemas.js';
import { associateGuestWithUser } from '../services/checkQuotaService.js';
import type { BlogArticleRecord, SeoGlobalSettings, SeoPageConfig } from '../../../shared/seoConfig.js';

export const portalRouter = Router();

// ============================================================================
// Auth Verification & User Profile
// ============================================================================

portalRouter.post(
  '/auth/verify',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    let profile: Record<string, unknown> | null = null;
    try {
      const p = await ensureProfileRecord({
        id: authUser.id,
        email: authUser.email,
        displayName: authUser.displayName,
        phoneNumber: authUser.phoneNumber,
        isAdmin: authUser.isAdmin,
      });
      profile = {
        uid: p.id,
        displayName: p.displayName,
        phoneNumber: p.phoneNumber,
        email: p.email,
        role: p.role,
        language: p.language,
        status: p.status,
        createdAt: p.createdAt?.toISOString() ?? null,
        updatedAt: p.updatedAt?.toISOString() ?? null,
      };
      // Non-destructively link guest free-check history to authenticated account
      await associateGuestWithUser(req, res, authUser);
    } catch {
      // Allow auth verification even before DB is provisioned
    }

    res.json({
      verified: true,
      user: {
        uid: authUser.id,
        email: authUser.email,
        emailVerified: authUser.emailVerified,
        phoneNumber: authUser.phoneNumber,
        isAdmin: authUser.isAdmin,
      },
      profile,
    });
  }),
);

portalRouter.get(
  '/users/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const p = await ensureProfileRecord({
      id: authUser.id,
      email: authUser.email,
      displayName: authUser.displayName,
      phoneNumber: authUser.phoneNumber,
      isAdmin: authUser.isAdmin,
    });
    res.json({
      uid: p.id,
      displayName: p.displayName,
      phoneNumber: p.phoneNumber,
      email: p.email,
      role: p.role,
      language: p.language,
      status: p.status,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    });
  }),
);

portalRouter.put(
  '/users/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const parsed = updateProfileSchema.parse(req.body);
    const db = requireDb();

    await ensureProfileRecord({
      id: authUser.id,
      email: authUser.email,
      displayName: parsed.displayName,
      phoneNumber: parsed.phoneNumber,
      isAdmin: authUser.isAdmin,
      language: parsed.language,
    });

    const [updated] = await db
      .update(profiles)
      .set({
        displayName: parsed.displayName,
        phoneNumber: parsed.phoneNumber,
        language: parsed.language,
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, authUser.id))
      .returning();

    res.json({
      uid: updated.id,
      displayName: updated.displayName,
      phoneNumber: updated.phoneNumber,
      email: updated.email,
      role: updated.role,
      language: updated.language,
      status: updated.status,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    });
  }),
);

// ============================================================================
// Public Settings, SEO, Blog CMS & Contact Inquiry
// ============================================================================

portalRouter.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    res.json(await getPortalSettingsRepo());
  }),
);

portalRouter.get(
  '/seo/pages',
  asyncHandler(async (_req, res) => {
    res.json(await getSeoPagesRepo());
  }),
);

portalRouter.get(
  '/seo/global',
  asyncHandler(async (_req, res) => {
    res.json(await getSeoGlobalRepo());
  }),
);

portalRouter.get(
  '/blogs',
  asyncHandler(async (_req, res) => {
    res.json({ posts: await listBlogPostsRepo(true) });
  }),
);

portalRouter.post(
  '/support/contact',
  asyncHandler(async (req, res) => {
    const parsed = supportTicketCreateSchema.parse(req.body);
    const referenceId = makeId('INQ');
    try {
      const db = requireDb();
      await db.insert(contactInquiries).values({
        referenceId,
        name: parsed.name,
        contact: parsed.contact,
        orderId: parsed.orderId,
        subject: parsed.subject,
        message: parsed.message,
      });
    } catch {
      // Do not fail public contact submission if DB is still provisioning
    }
    res.status(201).json({
      received: true,
      referenceId,
      message: 'Your inquiry has been received. Our support team will respond shortly.',
    });
  }),
);

// ============================================================================
// Authenticated User Search History, Orders, Payments, Reports & Tickets
// ============================================================================

portalRouter.get(
  '/search-history',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const rows = await db
      .select()
      .from(searchHistory)
      .where(eq(searchHistory.userId, authUser.id))
      .orderBy(desc(searchHistory.createdAt))
      .limit(30);
    res.json({
      items: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
    });
  }),
);

portalRouter.post(
  '/search-history',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const parsed = searchHistoryCreateSchema.parse(req.body);
    const db = requireDb();
    await ensureProfileRecord({
      id: authUser.id,
      email: authUser.email,
      displayName: authUser.displayName,
      isAdmin: authUser.isAdmin,
    });
    const searchId = makeId('SRC');
    const [saved] = await db
      .insert(searchHistory)
      .values({
        searchId,
        userId: authUser.id,
        serviceType: parsed.serviceType,
        queryNumber: parsed.queryNumber,
        maskedSummary: parsed.maskedSummary,
        mode: parsed.mode,
        status: parsed.status,
      })
      .returning();
    res.status(201).json({ ...saved, createdAt: saved.createdAt.toISOString() });
  }),
);

portalRouter.delete(
  '/search-history/:searchId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const searchId = String(req.params.searchId || '');
    const [row] = await db
      .select()
      .from(searchHistory)
      .where(eq(searchHistory.searchId, searchId))
      .limit(1);
    if (!row) throw new NotFoundError('Search history entry not found.');
    if (!authUser.isAdmin && row.userId !== authUser.id) {
      throw new ForbiddenError('Cannot delete another user’s search history.');
    }
    await db.delete(searchHistory).where(eq(searchHistory.searchId, searchId));
    res.json({ deleted: true });
  }),
);

portalRouter.get(
  '/orders',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const rows = await db
      .select()
      .from(orders)
      .where(eq(orders.userId, authUser.id))
      .orderBy(desc(orders.createdAt))
      .limit(50);
    res.json({
      items: rows.map((o) => ({
        ...o,
        amount: Number(o.amount),
        createdAt: o.createdAt.toISOString(),
        updatedAt: o.updatedAt.toISOString(),
      })),
    });
  }),
);

portalRouter.post(
  '/orders',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const parsed = createOrderSchema.parse(req.body);
    const db = requireDb();
    await ensureProfileRecord({
      id: authUser.id,
      email: authUser.email,
      displayName: authUser.displayName,
      phoneNumber: parsed.userPhone || authUser.phoneNumber,
      isAdmin: authUser.isAdmin,
    });

    const pricing = await resolveServerPricingForUser(authUser.id);
    const orderId = parsed.orderId || makeId('VJ');

    // Prevent orderId conflict from touching another user's order
    const [existingOrder] = await db
      .select()
      .from(orders)
      .where(eq(orders.orderId, orderId))
      .limit(1);
    if (existingOrder && !authUser.isAdmin && existingOrder.userId !== authUser.id) {
      throw new ForbiddenError('Order ID belongs to another user.');
    }

    const [saved] = await db
      .insert(orders)
      .values({
        orderId,
        userId: authUser.id,
        userPhone: parsed.userPhone || authUser.phoneNumber,
        userEmail: parsed.userEmail || authUser.email,
        serviceType: parsed.serviceType,
        queryNumber: parsed.queryNumber,
        dob: parsed.dob,
        amount: pricing.reportPrice.toFixed(2),
        currency: 'INR',
        status: 'awaiting_payment',
        mode: 'production',
        accountRole: pricing.accountRole,
        partnerId: pricing.partnerId,
      })
      .onConflictDoUpdate({
        target: orders.orderId,
        set: { updatedAt: new Date() },
      })
      .returning();

    await writeAuditEntry({
      actorUid: authUser.id,
      actorEmail: authUser.email,
      actorRole: 'customer',
      action: 'CREATE_ORDER',
      targetType: 'order',
      targetId: orderId,
      details: `Created ${parsed.serviceType} order for ${parsed.queryNumber} (₹${pricing.reportPrice})`,
    });

    res.status(201).json({
      ...saved,
      amount: Number(saved.amount),
      createdAt: saved.createdAt.toISOString(),
      updatedAt: saved.updatedAt.toISOString(),
    });
  }),
);

portalRouter.get(
  '/orders/:orderId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const [row] = await db
      .select()
      .from(orders)
      .where(eq(orders.orderId, String(req.params.orderId || '')))
      .limit(1);
    if (!row) throw new NotFoundError('Order not found.');
    if (!authUser.isAdmin && row.userId !== authUser.id) {
      throw new ForbiddenError('Order belongs to another user.');
    }
    res.json({
      ...row,
      amount: Number(row.amount),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    });
  }),
);

portalRouter.get(
  '/payments',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const rows = await db
      .select()
      .from(payments)
      .where(eq(payments.userId, authUser.id))
      .orderBy(desc(payments.createdAt))
      .limit(50);
    res.json({
      items: rows.map((p) => ({
        ...p,
        amount: Number(p.amount),
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      })),
    });
  }),
);

portalRouter.get(
  '/reports',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const rows = await db
      .select()
      .from(reports)
      .where(and(eq(reports.userId, authUser.id), eq(reports.status, 'unlocked')))
      .orderBy(desc(reports.generatedAt))
      .limit(50);
    res.json({
      items: rows.map((r) => ({
        ...r,
        generatedAt: r.generatedAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      })),
    });
  }),
);

portalRouter.get(
  '/reports/:reportId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const [row] = await db
      .select()
      .from(reports)
      .where(eq(reports.reportId, String(req.params.reportId || '')))
      .limit(1);
    if (!row) throw new NotFoundError('Report not found.');
    if (!authUser.isAdmin && (row.userId !== authUser.id || row.status !== 'unlocked')) {
      throw new ForbiddenError('You do not have access to this report.');
    }
    res.json({
      ...row,
      generatedAt: row.generatedAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    });
  }),
);

portalRouter.post(
  '/reports/:reportId/download',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const reportId = String(req.params.reportId || '');
    const [row] = await db.select().from(reports).where(eq(reports.reportId, reportId)).limit(1);
    if (!row) throw new NotFoundError('Report not found.');
    if (!authUser.isAdmin && row.userId !== authUser.id) {
      throw new ForbiddenError('You do not have access to this report.');
    }
    await db
      .update(reports)
      .set({ downloadCount: row.downloadCount + 1, updatedAt: new Date() })
      .where(eq(reports.reportId, reportId));
    res.json({ updated: true, downloadCount: row.downloadCount + 1 });
  }),
);

portalRouter.get(
  '/support-tickets',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const rows = await db
      .select()
      .from(supportTickets)
      .where(eq(supportTickets.userId, authUser.id))
      .orderBy(desc(supportTickets.createdAt))
      .limit(25);
    res.json({
      items: rows.map((t) => ({
        ...t,
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
      })),
    });
  }),
);

portalRouter.post(
  '/support-tickets',
  requireAuth,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const parsed = supportTicketCreateSchema.parse(req.body);
    const db = requireDb();
    await ensureProfileRecord({
      id: authUser.id,
      email: authUser.email,
      displayName: authUser.displayName,
      isAdmin: authUser.isAdmin,
    });
    const ticketId = makeId('TKT');
    const [saved] = await db
      .insert(supportTickets)
      .values({
        ticketId,
        userId: authUser.id,
        name: parsed.name,
        contact: parsed.contact,
        orderId: parsed.orderId,
        subject: parsed.subject,
        message: parsed.message,
        status: 'open',
      })
      .returning();
    res.status(201).json({
      ticketId: saved.ticketId,
      ticket: {
        ...saved,
        createdAt: saved.createdAt.toISOString(),
        updatedAt: saved.updatedAt.toISOString(),
      },
    });
  }),
);

// ============================================================================
// Admin Portal Management Endpoints (Strictly requireAdmin)
// ============================================================================

portalRouter.get(
  '/admin/users',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const db = requireDb();
    const rows = await db.select().from(profiles).orderBy(desc(profiles.createdAt)).limit(200);
    res.json({
      items: rows.map((u) => ({
        uid: u.id,
        displayName: u.displayName,
        phoneNumber: u.phoneNumber,
        email: u.email,
        role: u.role,
        language: u.language,
        status: u.status,
        createdAt: u.createdAt.toISOString(),
        updatedAt: u.updatedAt.toISOString(),
      })),
    });
  }),
);

portalRouter.patch(
  '/admin/users/:uid/status',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const status = String((req.body as Record<string, unknown>)?.status || '');
    if (status !== 'active' && status !== 'suspended') {
      throw new BadRequestError('Status must be active or suspended.');
    }
    const targetUid = String(req.params.uid || '');
    await db
      .update(profiles)
      .set({ status, updatedAt: new Date() })
      .where(eq(profiles.id, targetUid));
    await writeAuditEntry({
      actorUid: authUser.id,
      actorEmail: authUser.email,
      actorRole: 'admin',
      action: 'UPDATE_USER_STATUS',
      targetType: 'user',
      targetId: targetUid,
      newStatus: status,
      details: `Set user status to ${status}`,
    });
    res.json({ updated: true });
  }),
);

portalRouter.get(
  '/admin/orders',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const db = requireDb();
    const rows = await db.select().from(orders).orderBy(desc(orders.createdAt)).limit(200);
    res.json({
      items: rows.map((o) => ({
        ...o,
        amount: Number(o.amount),
        createdAt: o.createdAt.toISOString(),
        updatedAt: o.updatedAt.toISOString(),
      })),
    });
  }),
);

portalRouter.get(
  '/admin/payments',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const db = requireDb();
    const rows = await db.select().from(payments).orderBy(desc(payments.createdAt)).limit(200);
    res.json({
      items: rows.map((p) => ({
        ...p,
        amount: Number(p.amount),
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      })),
    });
  }),
);

portalRouter.get(
  '/admin/reports',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const db = requireDb();
    const rows = await db.select().from(reports).orderBy(desc(reports.generatedAt)).limit(200);
    res.json({
      items: rows.map((r) => ({
        ...r,
        generatedAt: r.generatedAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      })),
    });
  }),
);

portalRouter.patch(
  '/admin/reports/:reportId/status',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const db = requireDb();
    const status = String((req.body as Record<string, unknown>)?.status || '');
    if (status !== 'unlocked' && status !== 'revoked') {
      throw new BadRequestError('Report status must be unlocked or revoked.');
    }
    const reportId = String(req.params.reportId || '');
    await db
      .update(reports)
      .set({ status, updatedAt: new Date() })
      .where(eq(reports.reportId, reportId));
    await writeAuditEntry({
      actorUid: authUser.id,
      actorEmail: authUser.email,
      actorRole: 'admin',
      action: 'UPDATE_REPORT_STATUS',
      targetType: 'report',
      targetId: reportId,
      newStatus: status,
    });
    res.json({ updated: true });
  }),
);

portalRouter.get(
  '/admin/search-history',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const db = requireDb();
    const rows = await db.select().from(searchHistory).orderBy(desc(searchHistory.createdAt)).limit(200);
    res.json({ items: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })) });
  }),
);

portalRouter.get(
  '/admin/audit-logs',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const db = requireDb();
    const rows = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(200);
    res.json({ items: rows.map((l) => ({ ...l, createdAt: l.createdAt.toISOString() })) });
  }),
);

portalRouter.put(
  '/admin/settings',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const parsed = portalSettingsUpdateSchema.parse(req.body);
    const saved = await savePortalSettingsRepo(
      { ...parsed, updatedBy: authUser.id },
      authUser.id,
      authUser.email,
    );
    res.json({ updated: true, settings: saved });
  }),
);

portalRouter.put(
  '/admin/pricing-config',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const body = req.body as Record<string, unknown>;
    const current = await getPortalSettingsRepo();
    const normalReportPrice = Math.max(1, Math.min(10000, Number(body.normalReportPrice) || current.reportPrice));
    const partnerReportPrice = Math.max(1, Math.min(10000, Number(body.partnerReportPrice) || current.partnerReportPrice));
    const partnerRegistrationFee = Math.max(
      1,
      Math.min(50000, Number(body.partnerRegistrationFee) || current.partnerRegistrationFee),
    );
    await savePortalSettingsRepo(
      {
        ...current,
        reportPrice: normalReportPrice,
        partnerReportPrice,
        partnerRegistrationFee,
        updatedBy: authUser.id,
      },
      authUser.id,
      authUser.email,
    );
    res.json({
      updated: true,
      config: { normalReportPrice, partnerReportPrice, partnerRegistrationFee },
    });
  }),
);

// Admin SEO & Blog CMS
portalRouter.put(
  '/admin/seo/pages/:pageKey',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const page = req.body as SeoPageConfig;
    const saved = await saveSeoPageRepo(
      { ...page, pageKey: String(req.params.pageKey || page.pageKey) },
      authUser.id,
      authUser.email,
    );
    res.json(saved);
  }),
);

portalRouter.put(
  '/admin/seo/global',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const saved = await saveSeoGlobalRepo(req.body as SeoGlobalSettings, authUser.id, authUser.email);
    res.json(saved);
  }),
);

portalRouter.post(
  '/admin/seo/sync',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    res.json({ synced: true, timestamp: new Date().toISOString() });
  }),
);

portalRouter.get(
  '/admin/blogs',
  requireAdmin,
  asyncHandler(async (_req, res) => {
    res.json({ posts: await listBlogPostsRepo(false) });
  }),
);

portalRouter.post(
  '/admin/blogs',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const saved = await saveBlogPostRepo(
      req.body as Omit<BlogArticleRecord, 'articleId' | 'updatedAtIso'> & { articleId?: string },
      authUser.id,
      authUser.email,
    );
    res.json(saved);
  }),
);

portalRouter.delete(
  '/admin/blogs/:articleId',
  requireAdmin,
  asyncHandler(async (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    await deleteBlogPostRepo(String(req.params.articleId || ''), authUser.id, authUser.email);
    res.json({ deleted: true });
  }),
);

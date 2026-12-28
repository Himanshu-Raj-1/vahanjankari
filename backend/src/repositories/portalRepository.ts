import crypto from 'crypto';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { getDb } from '../database/client.js';
import {
  appSettings,
  auditLogs,
  blogPosts,
  cashfreeOrders,
  contactInquiries,
  orders,
  partnerActivityLogs,
  partnerApplications,
  partnerDocuments,
  partnerNotifications,
  partnerPayments,
  partnerProfiles,
  partnerSequences,
  partnerSupportTickets,
  payments,
  paymentTransactions,
  profiles,
  reports,
  searchHistory,
  seoGlobalSettings,
  seoPages,
  supportTickets,
  userRoles,
  webhookEvents,
} from '../database/schema.js';
import { ServiceUnavailableError } from '../utils/errors.js';
import {
  DEFAULT_BLOG_ARTICLES,
  DEFAULT_SEO_GLOBAL_SETTINGS,
  DEFAULT_SEO_PAGES,
  isPrivateRoute,
  normalizeSeoPath,
  type BlogArticleRecord,
  type SeoGlobalSettings,
  type SeoPageConfig,
} from '../../../shared/seoConfig.js';

export function makeId(prefix: string): string {
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${rand}`;
}

export const DEFAULT_PORTAL_SETTINGS = {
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

function requireDb() {
  const db = getDb();
  if (!db) {
    throw new ServiceUnavailableError(
      'Supabase PostgreSQL database is not configured yet. Please set DATABASE_URL.',
      'DATABASE_NOT_CONFIGURED',
    );
  }
  return db;
}

// ============================================================================
// Profiles & Audit Logging
// ============================================================================

export async function ensureProfileRecord(input: {
  id: string;
  email: string;
  displayName: string;
  phoneNumber?: string;
  isAdmin?: boolean;
  language?: 'en' | 'hi';
}) {
  const db = requireDb();
  const [existing] = await db.select().from(profiles).where(eq(profiles.id, input.id)).limit(1);
  if (existing) {
    if (input.isAdmin && existing.role !== 'admin') {
      await db.update(profiles).set({ role: 'admin' }).where(eq(profiles.id, input.id));
      await db
        .insert(userRoles)
        .values({ userId: input.id, role: 'admin', grantedBy: 'admin_policy' })
        .onConflictDoNothing();
      return { ...existing, role: 'admin' };
    }
    return existing;
  }

  const role = input.isAdmin ? 'admin' : 'user';
  const [created] = await db
    .insert(profiles)
    .values({
      id: input.id,
      email: input.email.slice(0, 120),
      displayName: (input.displayName || 'Portal User').slice(0, 100),
      phoneNumber: (input.phoneNumber || '').slice(0, 20),
      role,
      language: input.language === 'hi' ? 'hi' : 'en',
      status: 'active',
    })
    .onConflictDoUpdate({
      target: profiles.id,
      set: { email: input.email.slice(0, 120), updatedAt: new Date() },
    })
    .returning();

  await db
    .insert(userRoles)
    .values({ userId: input.id, role, grantedBy: 'profile_init' })
    .onConflictDoNothing();

  return created;
}

export async function writeAuditEntry(input: {
  actorUid: string;
  actorEmail?: string;
  actorRole?: 'system' | 'customer' | 'admin' | 'webhook';
  action: string;
  targetType?: string;
  targetId?: string;
  vahanOrderId?: string;
  cashfreeOrderId?: string;
  previousStatus?: string;
  newStatus?: string;
  reason?: string;
  details?: string;
  metadata?: Record<string, unknown>;
}) {
  const db = getDb();
  if (!db) return;
  try {
    await db.insert(auditLogs).values({
      logId: makeId('LOG'),
      actorUid: input.actorUid.slice(0, 128),
      actorEmail: (input.actorEmail || '').slice(0, 120),
      actorRole: input.actorRole || 'system',
      action: input.action.slice(0, 64),
      targetType: (input.targetType || 'system').slice(0, 32),
      targetId: (input.targetId || '').slice(0, 64),
      vahanOrderId: (input.vahanOrderId || '').slice(0, 64),
      cashfreeOrderId: (input.cashfreeOrderId || '').slice(0, 64),
      previousStatus: (input.previousStatus || '').slice(0, 64),
      newStatus: (input.newStatus || '').slice(0, 64),
      reason: (input.reason || '').slice(0, 400),
      details: (input.details || '').slice(0, 500),
      metadata: input.metadata || {},
    });
  } catch {
    // Non-blocking audit trail
  }
}

// ============================================================================
// App Settings, SEO & Blog CMS (Graceful fallback when DB not configured)
// ============================================================================

export async function getPortalSettingsRepo() {
  const db = getDb();
  if (!db) return { ...DEFAULT_PORTAL_SETTINGS, updatedAt: null };
  try {
    const [row] = await db.select().from(appSettings).where(eq(appSettings.key, 'portal')).limit(1);
    if (!row) return { ...DEFAULT_PORTAL_SETTINGS, updatedAt: null };
    return {
      reportPrice: row.reportPrice,
      partnerReportPrice: row.partnerReportPrice,
      partnerRegistrationFee: row.partnerRegistrationFee,
      upiId: row.upiId,
      upiPayeeName: row.upiPayeeName,
      qrImageUrl: row.qrImageUrl,
      supportEmail: row.supportEmail,
      supportPhone: row.supportPhone,
      supportHours: row.supportHours,
      updatedBy: row.updatedBy,
      updatedAt: row.updatedAt?.toISOString() ?? null,
    };
  } catch {
    return { ...DEFAULT_PORTAL_SETTINGS, updatedAt: null };
  }
}

export async function savePortalSettingsRepo(
  input: typeof DEFAULT_PORTAL_SETTINGS,
  adminUid: string,
  adminEmail: string,
) {
  const db = requireDb();
  const [saved] = await db
    .insert(appSettings)
    .values({
      key: 'portal',
      reportPrice: input.reportPrice,
      partnerReportPrice: input.partnerReportPrice,
      partnerRegistrationFee: input.partnerRegistrationFee,
      upiId: input.upiId,
      upiPayeeName: input.upiPayeeName,
      qrImageUrl: input.qrImageUrl,
      supportEmail: input.supportEmail,
      supportPhone: input.supportPhone,
      supportHours: input.supportHours,
      updatedBy: adminUid,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: {
        reportPrice: input.reportPrice,
        partnerReportPrice: input.partnerReportPrice,
        partnerRegistrationFee: input.partnerRegistrationFee,
        upiId: input.upiId,
        upiPayeeName: input.upiPayeeName,
        qrImageUrl: input.qrImageUrl,
        supportEmail: input.supportEmail,
        supportPhone: input.supportPhone,
        supportHours: input.supportHours,
        updatedBy: adminUid,
        updatedAt: new Date(),
      },
    })
    .returning();

  await writeAuditEntry({
    actorUid: adminUid,
    actorEmail: adminEmail,
    actorRole: 'admin',
    action: 'UPDATE_PORTAL_SETTINGS',
    targetType: 'app_settings',
    targetId: 'portal',
    details: `Updated pricing: Normal=₹${input.reportPrice}, Partner=₹${input.partnerReportPrice}, PartnerReg=₹${input.partnerRegistrationFee}`,
  });

  return saved;
}

export async function getSeoPagesRepo(): Promise<Record<string, SeoPageConfig>> {
  const base: Record<string, SeoPageConfig> = Object.fromEntries(
    DEFAULT_SEO_PAGES.map((p) => [p.pageKey, p]),
  );
  const db = getDb();
  if (!db) return base;
  try {
    const rows = await db.select().from(seoPages).limit(100);
    for (const row of rows) {
      const cleanPath = normalizeSeoPath(row.path || '/');
      base[row.pageKey] = {
        pageKey: row.pageKey,
        path: cleanPath,
        title: row.title,
        description: row.description,
        keywords: row.keywords,
        canonicalPath: normalizeSeoPath(row.canonicalPath || cleanPath),
        ogImage: row.ogImage,
        indexable: isPrivateRoute(cleanPath) ? false : row.indexable,
        priority: row.priority,
        changefreq: (row.changefreq as SeoPageConfig['changefreq']) || 'weekly',
        pageType: (row.pageType as SeoPageConfig['pageType']) || 'website',
      };
    }
  } catch {
    // Graceful fallback to default SEO definitions
  }
  return base;
}

export async function saveSeoPageRepo(page: SeoPageConfig, adminUid: string, adminEmail: string) {
  const db = requireDb();
  const cleanPath = normalizeSeoPath(page.path);
  const safeKey = page.pageKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const normalized: SeoPageConfig = {
    pageKey: safeKey,
    path: cleanPath.slice(0, 160),
    title: page.title.trim().slice(0, 120),
    description: page.description.trim().slice(0, 320),
    keywords: (page.keywords || '').trim().slice(0, 300),
    canonicalPath: normalizeSeoPath(page.canonicalPath || cleanPath).slice(0, 240),
    ogImage: (page.ogImage || '').trim().slice(0, 500),
    indexable: isPrivateRoute(cleanPath) ? false : Boolean(page.indexable),
    priority: (page.priority || '0.7').slice(0, 8),
    changefreq: page.changefreq || 'weekly',
    pageType: page.pageType || 'website',
  };

  await db
    .insert(seoPages)
    .values({ ...normalized, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: seoPages.pageKey,
      set: { ...normalized, updatedAt: new Date() },
    });

  await writeAuditEntry({
    actorUid: adminUid,
    actorEmail: adminEmail,
    actorRole: 'admin',
    action: 'UPDATE_SEO_PAGE',
    targetType: 'seo_page',
    targetId: safeKey,
    details: `Updated SEO metadata for ${normalized.path}`,
  });
  return normalized;
}

export async function getSeoGlobalRepo(): Promise<SeoGlobalSettings> {
  const db = getDb();
  if (!db) return { ...DEFAULT_SEO_GLOBAL_SETTINGS };
  try {
    const [row] = await db
      .select()
      .from(seoGlobalSettings)
      .where(eq(seoGlobalSettings.key, 'global'))
      .limit(1);
    if (!row) return { ...DEFAULT_SEO_GLOBAL_SETTINGS };
    return {
      siteName: row.siteName,
      defaultOgImage: row.defaultOgImage,
      siteUrlOverride: row.siteUrlOverride,
      googleSiteVerification: row.googleSiteVerification,
      googleAnalyticsId: row.googleAnalyticsId,
      updatedBy: row.updatedBy,
    };
  } catch {
    return { ...DEFAULT_SEO_GLOBAL_SETTINGS };
  }
}

export async function saveSeoGlobalRepo(
  settings: SeoGlobalSettings,
  adminUid: string,
  adminEmail: string,
) {
  const db = requireDb();
  const payload = {
    key: 'global',
    siteName: (settings.siteName || DEFAULT_SEO_GLOBAL_SETTINGS.siteName).trim().slice(0, 80),
    defaultOgImage: (settings.defaultOgImage || DEFAULT_SEO_GLOBAL_SETTINGS.defaultOgImage).trim().slice(0, 500),
    siteUrlOverride: (settings.siteUrlOverride || '').trim().slice(0, 200),
    googleSiteVerification: (settings.googleSiteVerification || '').trim().slice(0, 140),
    googleAnalyticsId: (settings.googleAnalyticsId || '').trim().toUpperCase().slice(0, 40),
    updatedBy: (adminEmail || adminUid).slice(0, 128),
    updatedAt: new Date(),
  };

  await db
    .insert(seoGlobalSettings)
    .values(payload)
    .onConflictDoUpdate({ target: seoGlobalSettings.key, set: payload });

  return payload;
}

export async function listBlogPostsRepo(publishedOnly: boolean): Promise<BlogArticleRecord[]> {
  const bySlug = new Map<string, BlogArticleRecord>(
    DEFAULT_BLOG_ARTICLES.map((post) => [post.slug, post]),
  );
  const db = getDb();
  if (db) {
    try {
      const rows = publishedOnly
        ? await db.select().from(blogPosts).where(eq(blogPosts.status, 'published')).limit(150)
        : await db.select().from(blogPosts).limit(150);
      for (const row of rows) {
        bySlug.set(row.slug, {
          articleId: row.articleId,
          slug: row.slug,
          title: row.title,
          description: row.description,
          content: row.content,
          featuredImage: row.featuredImage,
          featuredImageAlt: row.featuredImageAlt,
          keywords: row.keywords,
          category: row.category,
          author: row.author,
          readingTimeMinutes: row.readingTimeMinutes,
          status: row.status === 'draft' ? 'draft' : 'published',
          faqs: Array.isArray(row.faqs) ? (row.faqs as BlogArticleRecord['faqs']) : [],
          publishedAtIso: row.publishedAtIso,
          updatedAtIso: row.updatedAtIso,
        });
      }
    } catch {
      // Fallback to default curated guides
    }
  }
  return Array.from(bySlug.values()).sort((a, b) =>
    (b.publishedAtIso || '').localeCompare(a.publishedAtIso || ''),
  );
}

export async function saveBlogPostRepo(
  article: Omit<BlogArticleRecord, 'articleId' | 'updatedAtIso'> & { articleId?: string },
  adminUid: string,
  adminEmail: string,
): Promise<BlogArticleRecord> {
  const db = requireDb();
  const cleanSlug = article.slug
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 140);
  const articleId = (article.articleId || makeId('POST')).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  const nowIso = new Date().toISOString();
  const words = article.content.trim().split(/\s+/).filter(Boolean).length;
  const readingTimeMinutes = Math.max(1, Math.min(60, Math.round(words / 180) || 3));

  const payload: BlogArticleRecord = {
    articleId,
    slug: cleanSlug,
    title: article.title.trim().slice(0, 160),
    description: article.description.trim().slice(0, 320),
    content: article.content.trim().slice(0, 30000),
    featuredImage: (article.featuredImage || '').trim().slice(0, 500),
    featuredImageAlt: (article.featuredImageAlt || article.title).trim().slice(0, 200),
    keywords: (article.keywords || '').trim().slice(0, 300),
    category: (article.category || 'RC Verification').trim().slice(0, 60),
    author: (article.author || 'VahanJankari Editorial Desk').trim().slice(0, 80),
    readingTimeMinutes,
    status: article.status === 'published' ? 'published' : 'draft',
    faqs: (article.faqs || []).slice(0, 15),
    publishedAtIso: article.publishedAtIso || nowIso,
    updatedAtIso: nowIso,
  };

  await db
    .insert(blogPosts)
    .values({ ...payload, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: blogPosts.articleId,
      set: { ...payload, updatedAt: new Date() },
    });

  await writeAuditEntry({
    actorUid: adminUid,
    actorEmail: adminEmail,
    actorRole: 'admin',
    action: 'SAVE_BLOG_POST',
    targetType: 'blog_post',
    targetId: articleId,
    details: `Saved article "${payload.title}" (${payload.status})`,
  });

  return payload;
}

export async function deleteBlogPostRepo(articleId: string, adminUid: string, adminEmail: string) {
  const db = requireDb();
  await db.delete(blogPosts).where(eq(blogPosts.articleId, articleId));
  await writeAuditEntry({
    actorUid: adminUid,
    actorEmail: adminEmail,
    actorRole: 'admin',
    action: 'DELETE_BLOG_POST',
    targetType: 'blog_post',
    targetId: articleId,
    details: `Deleted blog post ${articleId}`,
  });
}

// ============================================================================
// Partner Pricing Helper (Server-Authoritative)
// ============================================================================

export async function resolveServerPricingForUser(userId: string): Promise<{
  accountRole: 'normal_user' | 'partner';
  partnerId: string;
  reportPrice: number;
  partnerRegistrationFee: number;
}> {
  const settings = await getPortalSettingsRepo();
  const db = getDb();
  if (!db) {
    return {
      accountRole: 'normal_user',
      partnerId: '',
      reportPrice: settings.reportPrice,
      partnerRegistrationFee: settings.partnerRegistrationFee,
    };
  }
  try {
    const [partner] = await db
      .select()
      .from(partnerProfiles)
      .where(and(eq(partnerProfiles.userId, userId), eq(partnerProfiles.accountStatus, 'active')))
      .limit(1);

    if (partner) {
      return {
        accountRole: 'partner',
        partnerId: partner.partnerId,
        reportPrice: settings.partnerReportPrice,
        partnerRegistrationFee: settings.partnerRegistrationFee,
      };
    }
  } catch {
    // Fallback to normal pricing
  }
  return {
    accountRole: 'normal_user',
    partnerId: '',
    reportPrice: settings.reportPrice,
    partnerRegistrationFee: settings.partnerRegistrationFee,
  };
}

export async function allocatePartnerIdTx(adminUid: string): Promise<string> {
  const db = requireDb();
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(partnerSequences)
      .where(eq(partnerSequences.counterId, 'sequence'))
      .limit(1);
    const nextNum = Math.max(1001, (row?.lastNumber ?? 1000) + 1);
    await tx
      .insert(partnerSequences)
      .values({ counterId: 'sequence', lastNumber: nextNum, updatedBy: adminUid, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: partnerSequences.counterId,
        set: { lastNumber: nextNum, updatedBy: adminUid, updatedAt: new Date() },
      });
    return `VJ-PART-${nextNum}`;
  });
}

export async function resolvePartnerEmailByIdentifier(identifier: string): Promise<string | null> {
  const db = requireDb();
  const clean = identifier.trim();
  const digits = clean.replace(/\D/g, '').slice(-10);

  const [profileMatch] = await db
    .select({ email: partnerProfiles.email })
    .from(partnerProfiles)
    .where(
      or(
        ilike(partnerProfiles.email, clean),
        ilike(partnerProfiles.partnerId, clean),
        digits.length === 10 ? ilike(partnerProfiles.mobile, `%${digits}`) : sql`FALSE`,
      ),
    )
    .limit(1);

  if (profileMatch?.email) return profileMatch.email;

  const [appMatch] = await db
    .select({ email: partnerApplications.email })
    .from(partnerApplications)
    .where(
      or(
        ilike(partnerApplications.email, clean),
        ilike(partnerApplications.applicationRef, clean),
        digits.length === 10 ? ilike(partnerApplications.mobile, `%${digits}`) : sql`FALSE`,
      ),
    )
    .limit(1);

  return appMatch?.email || null;
}

export {
  orders,
  payments,
  cashfreeOrders,
  paymentTransactions,
  webhookEvents,
  reports,
  searchHistory,
  supportTickets,
  contactInquiries,
  auditLogs,
  profiles,
  partnerApplications,
  partnerProfiles,
  partnerDocuments,
  partnerPayments,
  partnerNotifications,
  partnerSupportTickets,
  partnerActivityLogs,
  requireDb,
  desc,
  eq,
  and,
};

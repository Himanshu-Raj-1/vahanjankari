import {
  pgTable,
  text,
  integer,
  numeric,
  boolean,
  timestamp,
  jsonb,
  serial,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// ============================================================================
// 1. Users, Profiles & Server-Side RBAC
// ============================================================================

export const profiles = pgTable(
  'profiles',
  {
    id: text('id').primaryKey(), // Matches Supabase auth.users.id (UUID string)
    email: text('email').notNull().default(''),
    displayName: text('display_name').notNull().default('Portal User'),
    phoneNumber: text('phone_number').notNull().default(''),
    role: text('role').notNull().default('user'), // 'user' | 'partner' | 'admin'
    language: text('language').notNull().default('en'), // 'en' | 'hi'
    status: text('status').notNull().default('active'), // 'active' | 'suspended'
    legacyFirebaseUid: text('legacy_firebase_uid'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    emailIdx: index('idx_profiles_email').on(table.email),
    roleIdx: index('idx_profiles_role').on(table.role),
    legacyUidIdx: uniqueIndex('idx_profiles_legacy_uid').on(table.legacyFirebaseUid),
  }),
);

export const userRoles = pgTable(
  'user_roles',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    role: text('role').notNull(), // 'user' | 'partner' | 'admin'
    grantedBy: text('granted_by').notNull().default('system'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    userRoleUnique: uniqueIndex('uq_user_roles_user_role').on(table.userId, table.role),
  }),
);

// ============================================================================
// 2. Service Orders, Portal Payments & Cashfree Production Ledger (RC & DL ONLY)
// ============================================================================

export const orders = pgTable(
  'orders',
  {
    orderId: text('order_id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    userPhone: text('user_phone').notNull().default(''),
    userEmail: text('user_email').notNull().default(''),
    serviceType: text('service_type').notNull(), // 'vehicle' | 'dl'
    queryNumber: text('query_number').notNull(),
    dob: text('dob').notNull().default(''),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('INR'),
    status: text('status').notNull().default('awaiting_payment'), // awaiting_payment | payment_pending | approved | rejected | refunded
    mode: text('mode').notNull().default('production'),
    utr: text('utr').notNull().default(''),
    screenshotUrl: text('screenshot_url').notNull().default(''),
    reportId: text('report_id').notNull().default(''),
    adminNote: text('admin_note').notNull().default(''),
    accountRole: text('account_role').notNull().default('normal_user'), // normal_user | partner
    partnerId: text('partner_id').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    userCreatedIdx: index('idx_orders_user_created').on(table.userId, table.createdAt),
    statusIdx: index('idx_orders_status').on(table.status),
    serviceQueryIdx: index('idx_orders_service_query').on(table.serviceType, table.queryNumber),
  }),
);

export const payments = pgTable(
  'payments',
  {
    paymentId: text('payment_id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.orderId, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    utr: text('utr').notNull().default(''),
    upiIdUsed: text('upi_id_used').notNull().default('CASHFREE_PG'),
    screenshotUrl: text('screenshot_url').notNull().default(''),
    status: text('status').notNull().default('pending_verification'), // pending_verification | verified | rejected | refunded
    verifiedBy: text('verified_by').notNull().default(''),
    rejectionReason: text('rejection_reason').notNull().default(''),
    refundReference: text('refund_reference').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    userIdx: index('idx_payments_user').on(table.userId),
    orderIdx: index('idx_payments_order').on(table.orderId),
  }),
);

export const cashfreeOrders = pgTable(
  'cashfree_orders',
  {
    id: serial('id').primaryKey(),
    vahanOrderId: text('vahan_order_id').notNull(),
    cashfreeOrderId: text('cashfree_order_id').notNull().unique(),
    cfOrderId: text('cf_order_id').notNull().default(''),
    paymentSessionId: text('payment_session_id').notNull().default(''),
    customerUid: text('customer_uid')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    customerEmail: text('customer_email').notNull().default(''),
    customerPhone: text('customer_phone').notNull().default(''),
    customerName: text('customer_name').notNull().default(''),
    partnerId: text('partner_id').notNull().default(''),
    paymentPurpose: text('payment_purpose').notNull(), // rc_report | dl_report | partner_registration
    environment: text('environment').notNull().default('PRODUCTION'),
    expectedAmount: numeric('expected_amount', { precision: 12, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('INR'),
    paymentStatus: text('payment_status').notNull().default('CREATED'),
    gatewayOrderStatus: text('gateway_order_status').notNull().default('ACTIVE'),
    syncStatus: text('sync_status').notNull().default('NOT_SUBMITTED'),
    reconciliationStatus: text('reconciliation_status').notNull().default('PENDING_PAYMENT'),
    failureReason: text('failure_reason').notNull().default(''),
    metadata: jsonb('metadata').notNull().default({}),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    vahanOrderIdx: index('idx_cf_orders_vahan_id').on(table.vahanOrderId),
    customerIdx: index('idx_cf_orders_customer').on(table.customerUid, table.createdAt),
    statusIdx: index('idx_cf_orders_status').on(table.paymentStatus, table.reconciliationStatus),
  }),
);

export const paymentTransactions = pgTable(
  'payment_transactions',
  {
    id: serial('id').primaryKey(),
    cashfreeOrderId: text('cashfree_order_id')
      .notNull()
      .references(() => cashfreeOrders.cashfreeOrderId, { onDelete: 'cascade' }),
    vahanOrderId: text('vahan_order_id').notNull(),
    cfPaymentId: text('cf_payment_id').notNull().unique(),
    bankReference: text('bank_reference').notNull().default(''),
    paymentMethod: text('payment_method').notNull().default(''),
    paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('INR'),
    gatewayStatus: text('gateway_status').notNull(),
    verificationStatus: text('verification_status').notNull(),
    gatewayMessage: text('gateway_message').notNull().default(''),
    rawSummary: jsonb('raw_summary').notNull().default({}),
    paymentTime: timestamp('payment_time', { withTimezone: true }),
    verifiedAt: timestamp('verified_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    cfOrderIdx: index('idx_pay_tx_cf_order').on(table.cashfreeOrderId),
    vahanOrderIdx: index('idx_pay_tx_vahan_order').on(table.vahanOrderId),
  }),
);

export const webhookEvents = pgTable(
  'webhook_events',
  {
    id: serial('id').primaryKey(),
    eventKey: text('event_key').notNull().unique(),
    cashfreeOrderId: text('cashfree_order_id').notNull().default(''),
    cfPaymentId: text('cf_payment_id').notNull().default(''),
    eventType: text('event_type').notNull().default('UNKNOWN'),
    webhookTimestamp: text('webhook_timestamp').notNull().default(''),
    signatureVerified: boolean('signature_verified').notNull().default(false),
    processingStatus: text('processing_status').notNull().default('RECEIVED'),
    processingNote: text('processing_note').notNull().default(''),
    payloadSummary: jsonb('payload_summary').notNull().default({}),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
  },
  (table) => ({
    cfOrderIdx: index('idx_webhook_cf_order').on(table.cashfreeOrderId),
    statusIdx: index('idx_webhook_status').on(table.processingStatus),
  }),
);

// ============================================================================
// 3. Unlocked RC/DL Reports, Search History & Way2API Request Logs
// ============================================================================

export const reports = pgTable(
  'reports',
  {
    reportId: text('report_id').primaryKey(),
    orderId: text('order_id').notNull().unique(),
    cashfreeOrderId: text('cashfree_order_id').notNull().default(''),
    userId: text('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    serviceType: text('service_type').notNull(), // 'vehicle' | 'dl'
    queryNumber: text('query_number').notNull(),
    dob: text('dob').notNull().default(''),
    mode: text('mode').notNull().default('production'),
    status: text('status').notNull().default('unlocked'), // 'unlocked' | 'revoked'
    paymentReference: text('payment_reference').notNull().default(''),
    providerRequestId: text('provider_request_id').notNull().default(''),
    storageBucket: text('storage_bucket').notNull().default(''),
    storagePath: text('storage_path').notNull().default(''),
    reportData: jsonb('report_data').notNull().default({}),
    downloadCount: integer('download_count').notNull().default(0),
    generatedAt: timestamp('generated_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    userIdx: index('idx_reports_user_generated').on(table.userId, table.generatedAt),
    serviceQueryIdx: index('idx_reports_service_query').on(table.serviceType, table.queryNumber),
  }),
);

export const searchHistory = pgTable(
  'search_history',
  {
    searchId: text('search_id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    serviceType: text('service_type').notNull(), // 'vehicle' | 'dl'
    queryNumber: text('query_number').notNull(),
    maskedSummary: text('masked_summary').notNull().default(''),
    mode: text('mode').notNull().default('production'),
    status: text('status').notNull().default('found'), // 'found' | 'not_found' | 'error'
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    userCreatedIdx: index('idx_search_history_user_created').on(table.userId, table.createdAt),
  }),
);

export const apiRequestLogs = pgTable(
  'api_request_logs',
  {
    logId: text('log_id').primaryKey(),
    provider: text('provider').notNull().default('Way2API'),
    serviceType: text('service_type').notNull(), // 'vehicle' | 'dl'
    endpoint: text('endpoint').notNull(),
    queryHash: text('query_hash').notNull().default(''),
    maskedQuery: text('masked_query').notNull().default(''),
    providerStatus: text('provider_status').notNull(), // SUCCESS | FAILED | PENDING | ERROR
    httpStatus: integer('http_status').notNull().default(200),
    messageCode: text('message_code'),
    providerStatusCode: text('provider_status_code'),
    providerOrderId: text('provider_order_id'),
    charged: boolean('charged'),
    cached: boolean('cached').notNull().default(false),
    deduplicated: boolean('deduplicated').notNull().default(false),
    hasPdf: boolean('has_pdf').notNull().default(false),
    durationMs: integer('duration_ms').notNull().default(0),
    actorUid: text('actor_uid').notNull().default('anonymous'),
    requestId: text('request_id').notNull().default(''),
    message: text('message').notNull().default(''),
    pendingLockUntil: timestamp('pending_lock_until', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    serviceCreatedIdx: index('idx_api_logs_service_created').on(table.serviceType, table.createdAt),
    pendingLookupIdx: index('idx_api_logs_pending_lock').on(
      table.serviceType,
      table.queryHash,
      table.pendingLockUntil,
    ),
  }),
);

// ============================================================================
// 4. Settings, SEO, Blog CMS, Support Tickets & Audit Logs
// ============================================================================

export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey().default('portal'),
  reportPrice: integer('report_price').notNull().default(40),
  partnerReportPrice: integer('partner_report_price').notNull().default(20),
  partnerRegistrationFee: integer('partner_registration_fee').notNull().default(255),
  upiId: text('upi_id').notNull().default(''),
  upiPayeeName: text('upi_payee_name').notNull().default('VahanJankari Information Services'),
  qrImageUrl: text('qr_image_url').notNull().default(''),
  supportEmail: text('support_email').notNull().default('support.vahanjankari@gmail.com'),
  supportPhone: text('support_phone').notNull().default('+91 91101 79556'),
  supportHours: text('support_hours').notNull().default('Mon–Sat, 9:00 AM – 7:00 PM IST'),
  updatedBy: text('updated_by').notNull().default('system'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const seoPages = pgTable('seo_pages', {
  pageKey: text('page_key').primaryKey(),
  path: text('path').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  keywords: text('keywords').notNull().default(''),
  canonicalPath: text('canonical_path').notNull().default(''),
  ogImage: text('og_image').notNull().default(''),
  indexable: boolean('indexable').notNull().default(true),
  priority: text('priority').notNull().default('0.7'),
  changefreq: text('changefreq').notNull().default('weekly'),
  pageType: text('page_type').notNull().default('website'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const seoGlobalSettings = pgTable('seo_global_settings', {
  key: text('key').primaryKey().default('global'),
  siteName: text('site_name').notNull().default('VahanJankari'),
  defaultOgImage: text('default_og_image').notNull().default(''),
  siteUrlOverride: text('site_url_override').notNull().default(''),
  googleSiteVerification: text('google_site_verification').notNull().default(''),
  googleAnalyticsId: text('google_analytics_id').notNull().default(''),
  updatedBy: text('updated_by').notNull().default('system'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const blogPosts = pgTable(
  'blog_posts',
  {
    articleId: text('article_id').primaryKey(),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    content: text('content').notNull(),
    featuredImage: text('featured_image').notNull().default(''),
    featuredImageAlt: text('featured_image_alt').notNull().default(''),
    keywords: text('keywords').notNull().default(''),
    category: text('category').notNull().default('RC Verification'),
    author: text('author').notNull().default('VahanJankari Editorial Desk'),
    readingTimeMinutes: integer('reading_time_minutes').notNull().default(3),
    status: text('status').notNull().default('published'), // 'draft' | 'published'
    faqs: jsonb('faqs').notNull().default([]),
    publishedAtIso: text('published_at_iso').notNull(),
    updatedAtIso: text('updated_at_iso').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    statusIdx: index('idx_blog_posts_status').on(table.status),
  }),
);

export const supportTickets = pgTable(
  'support_tickets',
  {
    ticketId: text('ticket_id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    contact: text('contact').notNull(),
    orderId: text('order_id').notNull().default(''),
    subject: text('subject').notNull(),
    message: text('message').notNull(),
    status: text('status').notNull().default('open'), // 'open' | 'resolved'
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    userIdx: index('idx_support_tickets_user').on(table.userId),
  }),
);

export const contactInquiries = pgTable('contact_inquiries', {
  referenceId: text('reference_id').primaryKey(),
  name: text('name').notNull(),
  contact: text('contact').notNull(),
  orderId: text('order_id').notNull().default(''),
  subject: text('subject').notNull(),
  message: text('message').notNull(),
  status: text('status').notNull().default('received'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    logId: text('log_id').primaryKey(),
    actorUid: text('actor_uid').notNull().default('system'),
    actorEmail: text('actor_email').notNull().default(''),
    actorRole: text('actor_role').notNull().default('system'),
    action: text('action').notNull(),
    targetType: text('target_type').notNull().default('system'),
    targetId: text('target_id').notNull().default(''),
    vahanOrderId: text('vahan_order_id').notNull().default(''),
    cashfreeOrderId: text('cashfree_order_id').notNull().default(''),
    previousStatus: text('previous_status').notNull().default(''),
    newStatus: text('new_status').notNull().default(''),
    reason: text('reason').notNull().default(''),
    details: text('details').notNull().default(''),
    metadata: jsonb('metadata').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    createdIdx: index('idx_audit_logs_created').on(table.createdAt),
    cfOrderIdx: index('idx_audit_logs_cf_order').on(table.cashfreeOrderId),
  }),
);

// ============================================================================
// 5. Partner Program Tables
// ============================================================================

export const partnerApplications = pgTable(
  'partner_applications',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    applicationRef: text('application_ref').notNull().unique(),
    fullName: text('full_name').notNull(),
    mobile: text('mobile').notNull(),
    whatsapp: text('whatsapp').notNull().default(''),
    email: text('email').notNull(),
    shopName: text('shop_name').notNull(),
    businessType: text('business_type').notNull(),
    businessAddress: text('business_address').notNull(),
    areaLocality: text('area_locality').notNull().default(''),
    city: text('city').notNull(),
    state: text('state').notNull(),
    pinCode: text('pin_code').notNull(),
    shopPhotoUrl: text('shop_photo_url').notNull().default(''),
    shopPhotoName: text('shop_photo_name').notNull().default(''),
    businessProofType: text('business_proof_type').notNull().default('Shop / Trade Licence'),
    businessProofUrl: text('business_proof_url').notNull().default(''),
    businessProofName: text('business_proof_name').notNull().default(''),
    termsAccepted: boolean('terms_accepted').notNull().default(true),
    privacyAccepted: boolean('privacy_accepted').notNull().default(true),
    applicationStatus: text('application_status').notNull().default('payment_pending'),
    paymentStatus: text('payment_status').notNull().default('payment_pending'),
    registrationFee: integer('registration_fee').notNull().default(255),
    latestPaymentId: text('latest_payment_id').notNull().default(''),
    latestUtr: text('latest_utr').notNull().default(''),
    partnerId: text('partner_id').notNull().default(''),
    adminRemarks: text('admin_remarks').notNull().default(''),
    correctionFields: jsonb('correction_fields').notNull().default([]),
    rejectionReason: text('rejection_reason').notNull().default(''),
    refundStatus: text('refund_status').notNull().default('not_applicable'),
    refundReference: text('refund_reference').notNull().default(''),
    approvedBy: text('approved_by').notNull().default(''),
    approvedAtIso: text('approved_at_iso').notNull().default(''),
    history: jsonb('history').notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    emailIdx: index('idx_partner_apps_email').on(table.email),
    mobileIdx: index('idx_partner_apps_mobile').on(table.mobile),
    statusIdx: index('idx_partner_apps_status').on(table.applicationStatus),
  }),
);

export const partnerProfiles = pgTable(
  'partner_profiles',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    partnerId: text('partner_id').notNull().unique(),
    applicationRef: text('application_ref').notNull(),
    fullName: text('full_name').notNull(),
    mobile: text('mobile').notNull(),
    whatsapp: text('whatsapp').notNull().default(''),
    email: text('email').notNull(),
    shopName: text('shop_name').notNull(),
    businessType: text('business_type').notNull(),
    businessAddress: text('business_address').notNull(),
    areaLocality: text('area_locality').notNull().default(''),
    city: text('city').notNull(),
    state: text('state').notNull(),
    pinCode: text('pin_code').notNull(),
    shopPhotoUrl: text('shop_photo_url').notNull().default(''),
    shopPhotoName: text('shop_photo_name').notNull().default(''),
    businessProofType: text('business_proof_type').notNull().default(''),
    businessProofUrl: text('business_proof_url').notNull().default(''),
    businessProofName: text('business_proof_name').notNull().default(''),
    applicationStatus: text('application_status').notNull().default('approved'),
    accountStatus: text('account_status').notNull().default('active'), // active | suspended
    paymentStatus: text('payment_status').notNull().default('paid'),
    registrationFeePaid: integer('registration_fee_paid').notNull().default(255),
    registrationPaymentId: text('registration_payment_id').notNull().default(''),
    suspensionReason: text('suspension_reason').notNull().default(''),
    pendingChangeRequest: text('pending_change_request').notNull().default(''),
    approvedBy: text('approved_by').notNull().default(''),
    activatedAtIso: text('activated_at_iso').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    emailIdx: index('idx_partner_profiles_email').on(table.email),
    mobileIdx: index('idx_partner_profiles_mobile').on(table.mobile),
  }),
);

export const partnerDocuments = pgTable(
  'partner_documents',
  {
    docId: text('doc_id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    purpose: text('purpose').notNull(), // shop_photo | business_proof | support_screenshot | payment_receipt
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    storageBucket: text('storage_bucket').notNull().default('partner-documents'),
    storagePath: text('storage_path').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    userIdx: index('idx_partner_docs_user').on(table.userId),
  }),
);

export const partnerPayments = pgTable(
  'partner_payments',
  {
    paymentId: text('payment_id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    applicationRef: text('application_ref').notNull(),
    amount: integer('amount').notNull().default(255),
    paymentType: text('payment_type').notNull().default('ONE_TIME_LIFETIME_REGISTRATION'),
    paymentMethod: text('payment_method').notNull().default('Cashfree PG'),
    transactionId: text('transaction_id').notNull(),
    upiIdUsed: text('upi_id_used').notNull().default('CASHFREE_PG'),
    screenshotUrl: text('screenshot_url').notNull().default(''),
    verificationStatus: text('verification_status').notNull().default('pending_verification'),
    verifiedBy: text('verified_by').notNull().default(''),
    verifiedAtIso: text('verified_at_iso').notNull().default(''),
    failureReason: text('failure_reason').notNull().default(''),
    refundStatus: text('refund_status').notNull().default('not_applicable'),
    refundReference: text('refund_reference').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    userIdx: index('idx_partner_payments_user').on(table.userId),
  }),
);

export const partnerNotifications = pgTable(
  'partner_notifications',
  {
    notificationId: text('notification_id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    read: boolean('read').notNull().default(false),
    relatedId: text('related_id').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    userIdx: index('idx_partner_notifs_user').on(table.userId, table.createdAt),
  }),
);

export const partnerSupportTickets = pgTable(
  'partner_support_tickets',
  {
    ticketId: text('ticket_id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    partnerId: text('partner_id').notNull().default(''),
    partnerName: text('partner_name').notNull(),
    category: text('category').notNull(),
    subject: text('subject').notNull(),
    description: text('description').notNull(),
    screenshotUrl: text('screenshot_url').notNull().default(''),
    screenshotName: text('screenshot_name').notNull().default(''),
    status: text('status').notNull().default('open'),
    replies: jsonb('replies').notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    userIdx: index('idx_partner_tickets_user').on(table.userId),
  }),
);

export const partnerActivityLogs = pgTable(
  'partner_activity_logs',
  {
    logId: text('log_id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    partnerId: text('partner_id').notNull().default(''),
    actorUid: text('actor_uid').notNull(),
    actorRole: text('actor_role').notNull().default('partner'),
    action: text('action').notNull(),
    details: text('details').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    userIdx: index('idx_partner_activity_user').on(table.userId, table.createdAt),
  }),
);

export const partnerSequences = pgTable('partner_sequences', {
  counterId: text('counter_id').primaryKey().default('sequence'),
  lastNumber: integer('last_number').notNull().default(1000),
  updatedBy: text('updated_by').notNull().default('system'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// ============================================================================
// 6. Free Check Quota Tracking (Shared RC + DL Combined Limits)
// ============================================================================

export const guestCheckQuotas = pgTable(
  'guest_check_quotas',
  {
    guestIdHash: text('guest_id_hash').primaryKey(),
    fingerprintHash: text('fingerprint_hash').notNull().default(''),
    successfulChecks: integer('successful_checks').notNull().default(0),
    maxFreeChecks: integer('max_free_checks').notNull().default(2),
    lastServiceType: text('last_service_type').notNull().default(''),
    linkedUserId: text('linked_user_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    fingerprintIdx: index('idx_guest_check_quotas_fingerprint').on(table.fingerprintHash),
    linkedUserIdx: index('idx_guest_check_quotas_linked_user').on(table.linkedUserId),
  }),
);

export const userFreeCheckUsage = pgTable(
  'user_free_check_usage',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    freeChecksUsed: integer('free_checks_used').notNull().default(0),
    maxFreeChecks: integer('max_free_checks').notNull().default(1),
    firstFreeServiceType: text('first_free_service_type').notNull().default(''),
    firstFreeQueryHash: text('first_free_query_hash').notNull().default(''),
    linkedGuestIdHash: text('linked_guest_id_hash'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    linkedGuestIdx: index('idx_user_free_check_linked_guest').on(table.linkedGuestIdHash),
  }),
);

export const freeCheckEvents = pgTable(
  'free_check_events',
  {
    id: serial('id').primaryKey(),
    actorType: text('actor_type').notNull(), // 'guest' | 'user'
    actorHash: text('actor_hash').notNull(),
    userId: text('user_id'),
    guestIdHash: text('guest_id_hash'),
    fingerprintHash: text('fingerprint_hash').notNull().default(''),
    serviceType: text('service_type').notNull(), // 'vehicle' | 'dl'
    queryHash: text('query_hash').notNull().default(''),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    consumedFree: boolean('consumed_free').notNull().default(true),
    status: text('status').notNull().default('success'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    actorIdx: index('idx_free_check_events_actor').on(table.actorType, table.actorHash, table.createdAt),
    userIdx: index('idx_free_check_events_user').on(table.userId, table.createdAt),
  }),
);

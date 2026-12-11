import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { runPostgresMigrations } from './db/migrations.ts';
import { isPostgresConfigured, pgQuery } from './db/postgres.ts';

export interface RolePricingConfig {
  normalReportPrice: number;
  partnerReportPrice: number;
  partnerRegistrationFee: number;
  updatedAtIso: string;
  updatedBy: string;
}

export type PartnerAppStatus =
  | 'payment_pending'
  | 'payment_failed'
  | 'pending_admin_review'
  | 'under_review'
  | 'correction_required'
  | 'approved'
  | 'rejected';

export type PartnerAccountStatus = 'inactive' | 'active' | 'suspended';

export interface PartnerRegistryEntry {
  uid: string;
  partnerId: string;
  applicationRef: string;
  email: string;
  mobile: string;
  fullName: string;
  shopName: string;
  applicationStatus: PartnerAppStatus;
  accountStatus: PartnerAccountStatus;
  paymentStatus: 'payment_pending' | 'pending_verification' | 'paid' | 'failed' | 'refunded';
  suspensionReason: string;
  updatedAtIso: string;
}

export type PartnerDocPurpose =
  | 'shop_photo'
  | 'business_proof'
  | 'support_screenshot'
  | 'payment_receipt';

export interface PartnerDocMeta {
  docId: string;
  ownerUid: string;
  filename: string;
  originalName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'application/pdf';
  sizeBytes: number;
  purpose: PartnerDocPurpose;
  uploadedAtIso: string;
}

interface PartnerStoreFile {
  pricing: RolePricingConfig;
  partners: Record<string, PartnerRegistryEntry>;
  documents: Record<string, PartnerDocMeta>;
}

const DATA_DIR = process.env.VERCEL
  ? path.join('/tmp', 'vahanjankari-data')
  : path.resolve(process.cwd(), '.data');
const STORE_PATH = path.resolve(DATA_DIR, 'partner-registry.json');
const PARTNER_DOCS_DIR = process.env.VERCEL
  ? path.join('/tmp', 'vahanjankari-uploads', 'partner-docs')
  : path.resolve(process.cwd(), 'uploads', 'partner-docs');
const MAX_PARTNER_DOC_BYTES = 5 * 1024 * 1024; // 5 MB strict limit
const ROLE_PRICING_CONFIG_KEY = 'role_pricing';

const DEFAULT_PRICING: RolePricingConfig = {
  normalReportPrice: 40,
  partnerReportPrice: 20,
  partnerRegistrationFee: Number(process.env.DEFAULT_PARTNER_REGISTRATION_FEE_INR) || 255,
  updatedAtIso: new Date().toISOString(),
  updatedBy: 'system',
};

let storeCache: PartnerStoreFile | null = null;

function sanitizeRolePricing(raw: Partial<RolePricingConfig> | undefined): RolePricingConfig {
  const rawUpdatedBy = raw?.updatedBy || 'system';
  const rawRegFee = raw?.partnerRegistrationFee;
  const shouldUpgradeLegacyDefault =
    rawUpdatedBy === 'system' && (rawRegFee === 199 || rawRegFee === 249 || rawRegFee === 299);

  return {
    normalReportPrice:
      typeof raw?.normalReportPrice === 'number' && raw.normalReportPrice >= 1
        ? raw.normalReportPrice
        : DEFAULT_PRICING.normalReportPrice,
    partnerReportPrice:
      typeof raw?.partnerReportPrice === 'number' && raw.partnerReportPrice >= 1
        ? raw.partnerReportPrice
        : DEFAULT_PRICING.partnerReportPrice,
    partnerRegistrationFee: shouldUpgradeLegacyDefault
      ? DEFAULT_PRICING.partnerRegistrationFee
      : typeof rawRegFee === 'number' && rawRegFee >= 1
        ? rawRegFee
        : DEFAULT_PRICING.partnerRegistrationFee,
    updatedAtIso: shouldUpgradeLegacyDefault
      ? new Date().toISOString()
      : raw?.updatedAtIso || DEFAULT_PRICING.updatedAtIso,
    updatedBy: rawUpdatedBy,
  };
}

// Local offline-dev fallback helpers (used ONLY when DATABASE_URL is not configured)
function ensureLocalDirs(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(PARTNER_DOCS_DIR)) {
      fs.mkdirSync(PARTNER_DOCS_DIR, { recursive: true });
    }
  } catch {
    // Ignore read-only filesystem errors on serverless runtimes
  }
}

function loadLocalStore(): PartnerStoreFile {
  if (storeCache) return storeCache;
  ensureLocalDirs();
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PartnerStoreFile>;
      storeCache = {
        pricing: sanitizeRolePricing(parsed.pricing),
        partners: parsed.partners && typeof parsed.partners === 'object' ? parsed.partners : {},
        documents: parsed.documents && typeof parsed.documents === 'object' ? parsed.documents : {},
      };
      return storeCache;
    }
  } catch {
    // Recover cleanly with empty store if corrupted
  }
  storeCache = {
    pricing: { ...DEFAULT_PRICING },
    partners: {},
    documents: {},
  };
  saveLocalStore(storeCache);
  return storeCache;
}

function saveLocalStore(state: PartnerStoreFile): void {
  try {
    ensureLocalDirs();
    const tempPath = `${STORE_PATH}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tempPath, STORE_PATH);
  } catch {
    // Keep in-memory storeCache active if filesystem is read-only
  }
}

interface PartnerRegistryRow {
  uid: string;
  partner_id: string;
  application_ref: string;
  email: string;
  mobile: string;
  full_name: string;
  shop_name: string;
  application_status: PartnerAppStatus;
  account_status: PartnerAccountStatus;
  payment_status: PartnerRegistryEntry['paymentStatus'];
  suspension_reason: string;
  updated_at: Date | string;
}

function mapPartnerRegistryRow(row: PartnerRegistryRow): PartnerRegistryEntry {
  return {
    uid: row.uid,
    partnerId: row.partner_id || '',
    applicationRef: row.application_ref || '',
    email: row.email || '',
    mobile: row.mobile || '',
    fullName: row.full_name || '',
    shopName: row.shop_name || '',
    applicationStatus: row.application_status,
    accountStatus: row.account_status,
    paymentStatus: row.payment_status,
    suspensionReason: row.suspension_reason || '',
    updatedAtIso:
      row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  };
}

interface PartnerDocRow {
  doc_id: string;
  owner_uid: string;
  filename: string;
  original_name: string;
  mime_type: PartnerDocMeta['mimeType'];
  size_bytes: number;
  purpose: PartnerDocPurpose;
  file_bytes: Buffer;
  uploaded_at: Date | string;
}

export function normalizeIndianMobile(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

export async function getRolePricingConfig(): Promise<RolePricingConfig> {
  if (isPostgresConfigured()) {
    await runPostgresMigrations();
    const res = await pgQuery<{
      config_json: Partial<RolePricingConfig>;
      updated_by: string;
      updated_at: Date | string;
    }>(
      `SELECT config_json, updated_by, updated_at
       FROM portal_pricing_config
       WHERE config_key = $1`,
      [ROLE_PRICING_CONFIG_KEY],
    );
    if (res.rows[0]) {
      const row = res.rows[0];
      return sanitizeRolePricing({
        ...row.config_json,
        updatedBy: row.updated_by || row.config_json?.updatedBy || 'system',
        updatedAtIso:
          row.updated_at instanceof Date
            ? row.updated_at.toISOString()
            : String(row.updated_at || DEFAULT_PRICING.updatedAtIso),
      });
    }
    return { ...DEFAULT_PRICING };
  }

  const store = loadLocalStore();
  return { ...store.pricing };
}

export async function updateRolePricingConfig(
  input: {
    normalReportPrice: number;
    partnerReportPrice: number;
    partnerRegistrationFee: number;
  },
  updatedBy: string,
): Promise<RolePricingConfig> {
  const updated: RolePricingConfig = {
    normalReportPrice: Math.round(input.normalReportPrice),
    partnerReportPrice: Math.round(input.partnerReportPrice),
    partnerRegistrationFee: Math.round(input.partnerRegistrationFee),
    updatedAtIso: new Date().toISOString(),
    updatedBy: updatedBy.slice(0, 120),
  };

  if (isPostgresConfigured()) {
    await runPostgresMigrations();
    await pgQuery(
      `INSERT INTO portal_pricing_config (config_key, config_json, updated_by, updated_at)
       VALUES ($1, $2::jsonb, $3, $4::timestamptz)
       ON CONFLICT (config_key) DO UPDATE SET
         config_json = EXCLUDED.config_json,
         updated_by = EXCLUDED.updated_by,
         updated_at = EXCLUDED.updated_at`,
      [ROLE_PRICING_CONFIG_KEY, JSON.stringify(updated), updated.updatedBy, updated.updatedAtIso],
    );
    return { ...updated };
  }

  const store = loadLocalStore();
  store.pricing = updated;
  saveLocalStore(store);
  return { ...store.pricing };
}

/**
 * Applicant-callable sync: records email/mobile/shopName for login resolution ONLY.
 * NEVER permits self-promotion of applicationStatus, accountStatus, paymentStatus, or partnerId.
 */
export async function upsertPartnerRegistryFromApplicant(input: {
  uid: string;
  email: string;
  mobile: string;
  fullName: string;
  shopName: string;
  applicationRef: string;
}): Promise<PartnerRegistryEntry> {
  const nowIso = new Date().toISOString();
  const cleanEmail = input.email.trim().toLowerCase();
  const cleanMobile = normalizeIndianMobile(input.mobile);
  const cleanName = input.fullName.trim().slice(0, 100);
  const cleanShop = input.shopName.trim().slice(0, 140);
  const cleanRef = input.applicationRef.trim().slice(0, 80);

  if (isPostgresConfigured()) {
    await runPostgresMigrations();
    const res = await pgQuery<PartnerRegistryRow>(
      `INSERT INTO partner_registry (
         uid, partner_id, application_ref, email, mobile, full_name, shop_name,
         application_status, account_status, payment_status, suspension_reason, updated_at
       )
       VALUES ($1, '', $2, $3, $4, $5, $6, 'payment_pending', 'inactive', 'payment_pending', '', $7::timestamptz)
       ON CONFLICT (uid) DO UPDATE SET
         application_ref = CASE
           WHEN partner_registry.application_ref = '' THEN EXCLUDED.application_ref
           ELSE partner_registry.application_ref
         END,
         email = EXCLUDED.email,
         mobile = EXCLUDED.mobile,
         full_name = EXCLUDED.full_name,
         shop_name = EXCLUDED.shop_name,
         updated_at = EXCLUDED.updated_at
       RETURNING *`,
      [input.uid, cleanRef, cleanEmail, cleanMobile, cleanName, cleanShop, nowIso],
    );
    return mapPartnerRegistryRow(res.rows[0]);
  }

  const store = loadLocalStore();
  const existing = store.partners[input.uid];
  const entry: PartnerRegistryEntry = {
    uid: input.uid,
    partnerId: existing?.partnerId || '',
    applicationRef: existing?.applicationRef || cleanRef,
    email: cleanEmail,
    mobile: cleanMobile,
    fullName: cleanName,
    shopName: cleanShop,
    applicationStatus: existing?.applicationStatus || 'payment_pending',
    accountStatus: existing?.accountStatus || 'inactive',
    paymentStatus: existing?.paymentStatus || 'payment_pending',
    suspensionReason: existing?.suspensionReason || '',
    updatedAtIso: nowIso,
  };
  store.partners[input.uid] = entry;
  saveLocalStore(store);
  return { ...entry };
}

/**
 * Admin-only authoritative sync called whenever Admin approves, suspends,
 * reactivates, rejects, or updates a partner's verification status.
 */
export async function adminSyncPartnerRegistry(input: {
  uid: string;
  partnerId?: string;
  applicationRef?: string;
  email?: string;
  mobile?: string;
  fullName?: string;
  shopName?: string;
  applicationStatus: PartnerAppStatus;
  accountStatus: PartnerAccountStatus;
  paymentStatus: 'payment_pending' | 'pending_verification' | 'paid' | 'failed' | 'refunded';
  suspensionReason?: string;
}): Promise<PartnerRegistryEntry> {
  const nowIso = new Date().toISOString();

  if (isPostgresConfigured()) {
    await runPostgresMigrations();
    const existing = await getPartnerRegistryByUid(input.uid);
    const partnerId = input.partnerId !== undefined ? input.partnerId : existing?.partnerId || '';
    const applicationRef =
      input.applicationRef !== undefined ? input.applicationRef : existing?.applicationRef || '';
    const email = (input.email ?? existing?.email ?? '').trim().toLowerCase();
    const mobile = normalizeIndianMobile(input.mobile ?? existing?.mobile ?? '');
    const fullName = (input.fullName ?? existing?.fullName ?? '').trim().slice(0, 100);
    const shopName = (input.shopName ?? existing?.shopName ?? '').trim().slice(0, 140);
    const suspensionReason = (input.suspensionReason ?? existing?.suspensionReason ?? '').slice(0, 500);

    const res = await pgQuery<PartnerRegistryRow>(
      `INSERT INTO partner_registry (
         uid, partner_id, application_ref, email, mobile, full_name, shop_name,
         application_status, account_status, payment_status, suspension_reason, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::timestamptz)
       ON CONFLICT (uid) DO UPDATE SET
         partner_id = EXCLUDED.partner_id,
         application_ref = EXCLUDED.application_ref,
         email = EXCLUDED.email,
         mobile = EXCLUDED.mobile,
         full_name = EXCLUDED.full_name,
         shop_name = EXCLUDED.shop_name,
         application_status = EXCLUDED.application_status,
         account_status = EXCLUDED.account_status,
         payment_status = EXCLUDED.payment_status,
         suspension_reason = EXCLUDED.suspension_reason,
         updated_at = EXCLUDED.updated_at
       RETURNING *`,
      [
        input.uid,
        partnerId,
        applicationRef,
        email,
        mobile,
        fullName,
        shopName,
        input.applicationStatus,
        input.accountStatus,
        input.paymentStatus,
        suspensionReason,
        nowIso,
      ],
    );
    return mapPartnerRegistryRow(res.rows[0]);
  }

  const store = loadLocalStore();
  const existing = store.partners[input.uid];
  const entry: PartnerRegistryEntry = {
    uid: input.uid,
    partnerId: input.partnerId !== undefined ? input.partnerId : existing?.partnerId || '',
    applicationRef:
      input.applicationRef !== undefined ? input.applicationRef : existing?.applicationRef || '',
    email: (input.email ?? existing?.email ?? '').trim().toLowerCase(),
    mobile: normalizeIndianMobile(input.mobile ?? existing?.mobile ?? ''),
    fullName: (input.fullName ?? existing?.fullName ?? '').trim().slice(0, 100),
    shopName: (input.shopName ?? existing?.shopName ?? '').trim().slice(0, 140),
    applicationStatus: input.applicationStatus,
    accountStatus: input.accountStatus,
    paymentStatus: input.paymentStatus,
    suspensionReason: (input.suspensionReason ?? existing?.suspensionReason ?? '').slice(0, 500),
    updatedAtIso: nowIso,
  };
  store.partners[input.uid] = entry;
  saveLocalStore(store);
  return { ...entry };
}

export async function getPartnerRegistryByUid(uid: string): Promise<PartnerRegistryEntry | null> {
  if (!uid.trim()) return null;

  if (isPostgresConfigured()) {
    await runPostgresMigrations();
    const res = await pgQuery<PartnerRegistryRow>(
      'SELECT * FROM partner_registry WHERE uid = $1',
      [uid],
    );
    return res.rows[0] ? mapPartnerRegistryRow(res.rows[0]) : null;
  }

  const store = loadLocalStore();
  const found = store.partners[uid];
  return found ? { ...found } : null;
}

export function isPartnerActiveAndApproved(entry: PartnerRegistryEntry | null): boolean {
  if (!entry) return false;
  return (
    entry.accountStatus === 'active' &&
    entry.applicationStatus === 'approved' &&
    entry.paymentStatus === 'paid' &&
    /^VJ-PART-\d{4,}$/.test(entry.partnerId)
  );
}

/**
 * Resolves a registered partner's email from either a 10-digit mobile number or email.
 */
export async function resolvePartnerLoginEmail(identifier: string): Promise<{ email: string } | null> {
  const trimmed = identifier.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();

  if (isPostgresConfigured()) {
    await runPostgresMigrations();
    if (lower.includes('@')) {
      const res = await pgQuery<{ email: string }>(
        'SELECT email FROM partner_registry WHERE LOWER(email) = $1 LIMIT 1',
        [lower],
      );
      return { email: res.rows[0]?.email || lower };
    }

    const mobile = normalizeIndianMobile(trimmed);
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      return null;
    }

    const res = await pgQuery<{ email: string }>(
      'SELECT email FROM partner_registry WHERE mobile = $1 AND email <> \'\' ORDER BY updated_at DESC LIMIT 1',
      [mobile],
    );
    if (!res.rows[0]?.email) return null;
    return { email: res.rows[0].email };
  }

  const store = loadLocalStore();
  if (lower.includes('@')) {
    const byEmail = Object.values(store.partners).find((p) => p.email.toLowerCase() === lower);
    if (byEmail) return { email: byEmail.email };
    return { email: lower };
  }

  const mobile = normalizeIndianMobile(trimmed);
  if (!/^[6-9]\d{9}$/.test(mobile)) {
    return null;
  }

  const byMobile = Object.values(store.partners).find((p) => p.mobile === mobile);
  if (!byMobile || !byMobile.email) return null;
  return { email: byMobile.email };
}

export function detectAllowedPartnerDocMime(
  buffer: Buffer,
): { mimeType: 'image/jpeg' | 'image/png' | 'application/pdf'; ext: string } | null {
  if (buffer.length < 8) return null;
  // JPEG magic bytes: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', ext: 'jpg' };
  }
  // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: 'image/png', ext: 'png' };
  }
  // PDF magic bytes: %PDF-
  if (
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return { mimeType: 'application/pdf', ext: 'pdf' };
  }
  return null;
}

export async function savePartnerDocument(input: {
  ownerUid: string;
  dataUrl: string;
  fileName: string;
  purpose: PartnerDocPurpose;
}): Promise<{ ok: true; meta: PartnerDocMeta; docUrl: string } | { ok: false; error: string }> {
  const match = /^data:(image\/jpeg|image\/jpg|image\/png|application\/pdf);base64,([A-Za-z0-9+/=\s]+)$/.exec(
    input.dataUrl.trim(),
  );
  if (!match) {
    return { ok: false, error: 'Only JPG, JPEG, PNG, or PDF files are accepted.' };
  }

  const base64Body = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64Body, 'base64');
  if (buffer.length < 32 || buffer.length > MAX_PARTNER_DOC_BYTES) {
    return { ok: false, error: 'Document must be between 32 bytes and 5 MB.' };
  }

  const detected = detectAllowedPartnerDocMime(buffer);
  if (!detected) {
    return {
      ok: false,
      error: 'Invalid file signature. Please upload a genuine JPG, PNG, or PDF document.',
    };
  }

  const docId = `pdoc_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  const filename = `${docId}.${detected.ext}`;
  const safeOriginal =
    input.fileName
      .replace(/[^a-zA-Z0-9._\- ]/g, '')
      .trim()
      .slice(0, 140) || `document.${detected.ext}`;
  const uploadedAtIso = new Date().toISOString();

  const meta: PartnerDocMeta = {
    docId,
    ownerUid: input.ownerUid,
    filename,
    originalName: safeOriginal,
    mimeType: detected.mimeType,
    sizeBytes: buffer.length,
    purpose: input.purpose,
    uploadedAtIso,
  };

  if (isPostgresConfigured()) {
    await runPostgresMigrations();
    await pgQuery(
      `INSERT INTO partner_documents (
         doc_id, owner_uid, filename, original_name, mime_type, size_bytes, purpose, file_bytes, uploaded_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz)`,
      [
        meta.docId,
        meta.ownerUid,
        meta.filename,
        meta.originalName,
        meta.mimeType,
        meta.sizeBytes,
        meta.purpose,
        buffer,
        meta.uploadedAtIso,
      ],
    );
    return {
      ok: true,
      meta,
      docUrl: `/api/partner/docs/${docId}`,
    };
  }

  ensureLocalDirs();
  const resolvedPath = path.resolve(PARTNER_DOCS_DIR, filename);
  if (!resolvedPath.startsWith(`${PARTNER_DOCS_DIR}${path.sep}`)) {
    return { ok: false, error: 'Invalid file storage path.' };
  }

  try {
    fs.writeFileSync(resolvedPath, buffer);
  } catch {
    return { ok: false, error: 'Unable to store uploaded document on server.' };
  }

  const store = loadLocalStore();
  store.documents[docId] = meta;
  saveLocalStore(store);

  return {
    ok: true,
    meta,
    docUrl: `/api/partner/docs/${docId}`,
  };
}

export async function getAuthorizedPartnerDocument(
  docId: string,
  requesterUid: string,
  isAdmin: boolean,
): Promise<
  | { ok: true; buffer: Buffer; meta: PartnerDocMeta }
  | { ok: false; status: number; error: string }
> {
  if (!/^[a-zA-Z0-9_\-]{8,64}$/.test(docId)) {
    return { ok: false, status: 400, error: 'Invalid document ID.' };
  }

  if (isPostgresConfigured()) {
    await runPostgresMigrations();
    const res = await pgQuery<PartnerDocRow>(
      `SELECT doc_id, owner_uid, filename, original_name, mime_type, size_bytes, purpose, file_bytes, uploaded_at
       FROM partner_documents
       WHERE doc_id = $1`,
      [docId],
    );
    if (res.rows[0]) {
      const row = res.rows[0];
      if (!isAdmin && row.owner_uid !== requesterUid) {
        return { ok: false, status: 403, error: 'You are not authorized to access this document.' };
      }
      const meta: PartnerDocMeta = {
        docId: row.doc_id,
        ownerUid: row.owner_uid,
        filename: row.filename,
        originalName: row.original_name,
        mimeType: row.mime_type,
        sizeBytes: Number(row.size_bytes),
        purpose: row.purpose,
        uploadedAtIso:
          row.uploaded_at instanceof Date ? row.uploaded_at.toISOString() : String(row.uploaded_at),
      };
      const fileBuffer = Buffer.isBuffer(row.file_bytes)
        ? row.file_bytes
        : Buffer.from(row.file_bytes);
      return { ok: true, buffer: fileBuffer, meta };
    }

    // Legacy local-file read fallback for pre-migration uploads in non-Vercel local environments
    if (!process.env.VERCEL) {
      const store = loadLocalStore();
      const legacyMeta = store.documents[docId];
      if (legacyMeta) {
        if (!isAdmin && legacyMeta.ownerUid !== requesterUid) {
          return {
            ok: false,
            status: 403,
            error: 'You are not authorized to access this document.',
          };
        }
        const resolvedPath = path.resolve(PARTNER_DOCS_DIR, legacyMeta.filename);
        if (resolvedPath.startsWith(`${PARTNER_DOCS_DIR}${path.sep}`) && fs.existsSync(resolvedPath)) {
          return { ok: true, buffer: fs.readFileSync(resolvedPath), meta: legacyMeta };
        }
      }
    }

    return { ok: false, status: 404, error: 'Document not found.' };
  }

  const store = loadLocalStore();
  const meta = store.documents[docId];
  if (!meta) {
    return { ok: false, status: 404, error: 'Document not found.' };
  }
  if (!isAdmin && meta.ownerUid !== requesterUid) {
    return { ok: false, status: 403, error: 'You are not authorized to access this document.' };
  }
  const resolvedPath = path.resolve(PARTNER_DOCS_DIR, meta.filename);
  if (!resolvedPath.startsWith(`${PARTNER_DOCS_DIR}${path.sep}`)) {
    return { ok: false, status: 400, error: 'Invalid document path.' };
  }
  if (!fs.existsSync(resolvedPath)) {
    return { ok: false, status: 404, error: 'Document file is no longer available on server.' };
  }
  return { ok: true, buffer: fs.readFileSync(resolvedPath), meta };
}

import { z } from 'zod';

const RC_REGEX = /^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}$/;
const BH_REGEX = /^[0-9]{2}BH[0-9]{4}[A-Z]{1,2}$/;
const DL_REGEX = /^[A-Z]{2}[0-9A-Z]{10,16}$/;

export function normalizeRcNumber(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase().trim();
}

export function isValidRcNumber(raw: string): boolean {
  const clean = normalizeRcNumber(raw);
  return RC_REGEX.test(clean) || BH_REGEX.test(clean);
}

export function normalizeDlNumber(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase().trim();
}

export function isValidDlNumber(raw: string): boolean {
  const clean = normalizeDlNumber(raw);
  return DL_REGEX.test(clean);
}

/**
 * Accepts DD/MM/YYYY, DD-MM-YYYY, or YYYY-MM-DD and normalizes to Way2API DD/MM/YYYY.
 */
export function normalizeDobToWay2Api(raw: string): string | null {
  const trimmed = raw.trim();
  let day = 0;
  let month = 0;
  let year = 0;

  const ymd = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
  const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(trimmed);

  if (ymd) {
    year = Number(ymd[1]);
    month = Number(ymd[2]);
    day = Number(ymd[3]);
  } else if (dmy) {
    day = Number(dmy[1]);
    month = Number(dmy[2]);
    year = Number(dmy[3]);
  } else {
    return null;
  }

  if (year < 1920 || year > new Date().getFullYear() - 15) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return null;
  }

  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
}

export const serviceTypeSchema = z.enum(['vehicle', 'dl'], {
  error: 'Only Vehicle RC (vehicle) and Driving Licence (dl) services are supported.',
});

export const cashfreePurposeSchema = z.enum(['rc_report', 'dl_report', 'partner_registration'], {
  error: 'Unsupported payment purpose. Only RC report, DL report, and Partner registration are supported.',
});

export const vehicleSearchSchema = z.object({
  registrationNumber: z
    .string()
    .trim()
    .min(6, 'Please enter a valid Indian vehicle registration number.')
    .max(20)
    .transform(normalizeRcNumber)
    .refine(isValidRcNumber, 'Invalid Indian vehicle registration format (e.g. DL01AB1234 or 22BH1234AA).'),
});

export const dlSearchSchema = z.object({
  licenceNumber: z
    .string()
    .trim()
    .min(10, 'Please enter a valid Driving Licence number.')
    .max(24)
    .transform(normalizeDlNumber)
    .refine(isValidDlNumber, 'Invalid Indian Driving Licence number format (e.g. DL0120180012345).'),
  dob: z
    .string()
    .trim()
    .min(8, 'Date of Birth is required.')
    .max(20)
    .refine((v) => normalizeDobToWay2Api(v) !== null, 'Invalid Date of Birth. Use YYYY-MM-DD or DD/MM/YYYY.'),
});

export const validateOrderSchema = z.object({
  serviceType: serviceTypeSchema,
  queryNumber: z.string().trim().min(4).max(32),
  dob: z.string().trim().max(40).optional().default(''),
  partnerId: z.string().trim().max(32).optional().default(''),
});

export const createOrderSchema = z.object({
  orderId: z.string().trim().min(4).max(64).optional(),
  serviceType: serviceTypeSchema,
  queryNumber: z.string().trim().min(4).max(32),
  dob: z.string().trim().max(40).optional().default(''),
  userPhone: z.string().trim().max(20).optional().default(''),
  userEmail: z.string().trim().max(120).optional().default(''),
  partnerId: z.string().trim().max(32).optional().default(''),
});

export const createCashfreeOrderSchema = z.object({
  vahanOrderId: z.string().trim().min(4).max(64),
  purpose: cashfreePurposeSchema,
  customerPhone: z.string().trim().max(20).optional().default(''),
  customerName: z.string().trim().max(100).optional().default(''),
  partnerId: z.string().trim().max(32).optional().default(''),
  description: z.string().trim().max(200).optional().default(''),
  forceNewAttempt: z.boolean().optional().default(false),
});

export const verifyCashfreeOrderSchema = z.object({
  cashfreeOrderId: z.string().trim().max(64).optional(),
});

export const unlockReportSchema = z.object({
  serviceType: serviceTypeSchema,
  queryNumber: z.string().trim().min(4).max(32),
  dob: z.string().trim().max(40).optional().default(''),
});

export const updateProfileSchema = z.object({
  displayName: z.string().trim().min(1).max(100),
  phoneNumber: z.string().trim().max(20).optional().default(''),
  language: z.enum(['en', 'hi']).optional().default('en'),
});

export const searchHistoryCreateSchema = z.object({
  serviceType: serviceTypeSchema,
  queryNumber: z.string().trim().min(4).max(32),
  maskedSummary: z.string().trim().max(200).optional().default(''),
  mode: z.enum(['production', 'demo']).optional().default('production'),
  status: z.enum(['found', 'not_found', 'error']).optional().default('found'),
});

export const supportTicketCreateSchema = z.object({
  name: z.string().trim().min(2).max(100),
  contact: z.string().trim().min(4).max(120),
  orderId: z.string().trim().max(64).optional().default(''),
  subject: z.string().trim().min(3).max(140),
  message: z.string().trim().min(5).max(1500),
});

export const partnerApplicationCreateSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  mobile: z.string().trim().min(10).max(20),
  whatsapp: z.string().trim().max(20).optional().default(''),
  email: z.string().trim().email().max(120),
  shopName: z.string().trim().min(2).max(140),
  businessType: z.enum([
    'Used Car Dealer',
    'Multi-brand Used Car Showroom',
    'Individual Car Dealer',
    'Other',
  ]),
  businessAddress: z.string().trim().min(5).max(300),
  areaLocality: z.string().trim().max(120).optional().default(''),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  pinCode: z.string().trim().regex(/^\d{6}$/, 'PIN code must be 6 digits.'),
  shopPhotoUrl: z.string().trim().max(500).optional().default(''),
  shopPhotoName: z.string().trim().max(160).optional().default(''),
  businessProofType: z.enum([
    'Shop / Trade Licence',
    'GST Certificate',
    'Udyam Registration',
    'Other Business Proof',
  ]),
  businessProofUrl: z.string().trim().max(500).optional().default(''),
  businessProofName: z.string().trim().max(160).optional().default(''),
});

export const partnerDocUploadSchema = z.object({
  dataUrl: z.string().min(20),
  fileName: z.string().trim().min(1).max(160),
  purpose: z.enum(['shop_photo', 'business_proof', 'support_screenshot', 'payment_receipt']),
});

export const portalSettingsUpdateSchema = z.object({
  reportPrice: z.coerce.number().int().min(1).max(10000),
  partnerReportPrice: z.coerce.number().int().min(1).max(10000),
  partnerRegistrationFee: z.coerce.number().int().min(1).max(50000),
  upiId: z.string().trim().max(100).optional().default(''),
  upiPayeeName: z.string().trim().max(100).optional().default('VahanJankari Information Services'),
  qrImageUrl: z.string().trim().max(500).optional().default(''),
  supportEmail: z.string().trim().email().max(120),
  supportPhone: z.string().trim().min(6).max(30),
  supportHours: z.string().trim().min(3).max(100),
});

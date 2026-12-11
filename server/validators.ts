import { z } from 'zod';

/**
 * Normalizes Indian Vehicle Registration Number (strips spaces, hyphens, uppercase)
 */
export function normalizeVehicleNumber(raw: string): string {
  return raw.replace(/[\s\-]+/g, '').toUpperCase().trim();
}

/**
 * Validates standard Indian RTO format (e.g., DL3CAB1234, MH12DE1433)
 * and Bharat Series (BH) format (e.g., 22BH4821AA).
 */
export const INDIAN_VEHICLE_REGEX =
  /^([A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}|[0-9]{2}BH[0-9]{4}[A-Z]{1,2})$/;

export function normalizeDlNumber(raw: string): string {
  return raw.replace(/[\s\-/]+/g, '').toUpperCase().trim();
}

/**
 * Validates Indian Driving Licence number (State code + 2-digit RTO + 9-14 alphanumeric chars)
 * e.g., MH0320140001234
 */
export const INDIAN_DL_REGEX = /^[A-Z]{2}[0-9]{2}[0-9A-Z]{9,14}$/;

/**
 * Accepts either YYYY-MM-DD (from HTML date input) or DD/MM/YYYY / DD-MM-YYYY
 * and normalizes to Way2API's required DD/MM/YYYY format (e.g. "15/06/1992").
 */
export function normalizeDobToWay2Api(raw: string): string | null {
  const trimmed = raw.trim();
  let day: number;
  let month: number;
  let year: number;

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  const dmyMatch = /^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/.exec(trimmed);

  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else if (dmyMatch) {
    day = Number(dmyMatch[1]);
    month = Number(dmyMatch[2]);
    year = Number(dmyMatch[3]);
  } else {
    return null;
  }

  const nowYear = new Date().getUTCFullYear();
  if (year < 1920 || year > nowYear - 16) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
}

export const UTR_REGEX = /^[A-Za-z0-9]{6,40}$/;

export const vehicleSearchSchema = z.object({
  registrationNumber: z
    .string()
    .min(6, 'Enter a valid vehicle registration number')
    .max(20, 'Vehicle registration number is too long')
    .transform(normalizeVehicleNumber)
    .refine((val) => INDIAN_VEHICLE_REGEX.test(val), {
      message: 'Invalid Indian registration format (e.g., DL3CAB1234 or 22BH4821AA)',
    }),
});

export const dlSearchSchema = z.object({
  licenceNumber: z
    .string()
    .min(10, 'Enter a valid driving licence number')
    .max(24, 'Driving licence number is too long')
    .transform(normalizeDlNumber)
    .refine((val) => INDIAN_DL_REGEX.test(val), {
      message: 'Invalid Indian DL format (e.g., MH0320140001234)',
    }),
  dob: z
    .string()
    .min(8, 'Enter a valid date of birth')
    .max(16, 'Invalid date of birth')
    .transform((val) => normalizeDobToWay2Api(val) || '')
    .refine((val) => /^\d{2}\/\d{2}\/\d{4}$/.test(val), {
      message: 'Date of birth must be valid (DD/MM/YYYY or YYYY-MM-DD, minimum age 16)',
    }),
});

export const fastagSearchSchema = z.object({
  registrationNumber: z
    .string()
    .min(6, 'Enter a valid vehicle registration number')
    .max(20, 'Vehicle registration number is too long')
    .transform(normalizeVehicleNumber)
    .refine((val) => INDIAN_VEHICLE_REGEX.test(val), {
      message: 'Invalid Indian registration format (e.g., DL3CAB1234 or 22BH4821AA)',
    }),
  tagId: z
    .string()
    .trim()
    .max(40, 'FASTag ID is too long')
    .optional()
    .default(''),
});

export const orderValidateSchema = z.object({
  serviceType: z.enum(['vehicle', 'dl', 'echallan', 'fastag']),
  queryNumber: z.string().min(4).max(32),
  dob: z.string().max(16).optional().default(''),
  challanCount: z.number().int().min(1).max(200).optional(),
});

export const cashfreePurposeSchema = z.enum([
  'rc_report',
  'dl_report',
  'echallan_report',
  'echallan_fetch',
  'echallan_payment',
  'fastag_payment',
  'partner_registration',
]);

export const cashfreeCreateOrderSchema = z.object({
  purpose: cashfreePurposeSchema,
  vahanOrderId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_\-]{4,64}$/, 'Valid VahanJankari order ID is required'),
  partnerId: z.string().trim().max(32).optional().default(''),
  customerPhone: z
    .string()
    .trim()
    .max(20)
    .optional()
    .default(''),
  customerName: z.string().trim().max(100).optional().default(''),
  description: z.string().trim().max(140).optional().default(''),
  forceNewAttempt: z.boolean().optional().default(false),
});

export const cashfreeVerifyOrderSchema = z.object({
  cashfreeOrderId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_\-]{4,64}$/, 'Invalid Cashfree order ID')
    .optional(),
});

export const cashfreeFirestoreSyncSchema = z.object({
  cashfreeOrderId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_\-]{4,64}$/, 'Valid Cashfree order ID is required'),
  firestorePaymentId: z.string().trim().max(64).optional().default(''),
});

export const adminCashfreeReconcileSchema = z.object({
  cashfreeOrderId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_\-]{4,64}$/, 'Valid Cashfree order ID is required'),
  action: z.enum(['ADMIN_APPROVED', 'ADMIN_REJECTED', 'SERVICE_FULFILLED']),
  note: z.string().trim().max(500).optional().default(''),
});

export const pdfReportRequestSchema = z.object({
  reportId: z.string().regex(/^[a-zA-Z0-9_\-]{6,64}$/),
  orderId: z.string().regex(/^[a-zA-Z0-9_\-]{6,64}$/),
  serviceType: z.enum(['vehicle', 'dl', 'echallan', 'fastag']),
  queryNumber: z.string().min(4).max(32),
  mode: z.enum(['demo', 'production']),
  utr: z.string().max(40).optional().default(''),
  generatedAtIso: z.string().max(64).optional(),
  reportData: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
});

export const contactInquirySchema = z.object({
  name: z.string().trim().min(2, 'Please enter your name').max(100),
  contact: z.string().trim().min(5, 'Enter a valid phone number or email').max(120),
  orderId: z.string().trim().max(64).optional().default(''),
  subject: z.string().trim().min(3, 'Enter a short subject').max(120),
  message: z.string().trim().min(10, 'Message must be at least 10 characters').max(1000),
});

export const bbpsValidateSchema = z.object({
  serviceCategory: z.enum(['echallan', 'fastag']),
  opid: z.string().trim().regex(/^[A-Za-z0-9_\-]{1,32}$/, 'Valid VahanJankari operator ID (opid) is required'),
  params: z.record(z.string(), z.string().max(120)),
  amount: z.number().min(0).max(500000).optional(),
  mobile: z.string().trim().max(16).optional(),
  fetchOrderId: z.string().trim().max(64).optional(),
  customerNumber: z.string().trim().max(64).optional(),
});

export const serviceFeeConfigUpdateSchema = z.object({
  fastagFetchingFee: z.number().min(0).max(5000),
  fastagPaymentFee: z.number().min(0).max(5000),
  echallanFetchingFee: z.number().min(0).max(5000),
  echallanPaymentFee: z.number().min(0).max(5000),
  echallanReportPrice: z.number().min(1).max(5000).optional(),
});

export const bbpsFetchFeeInitiateSchema = z.object({
  serviceCategory: z.enum(['echallan', 'fastag']),
  opid: z.string().trim().regex(/^[A-Za-z0-9_\-]{1,32}$/, 'Valid operator ID (opid) is required'),
  customerNumber: z.string().trim().min(2).max(64),
  idempotencyKey: z.string().trim().max(80).optional(),
});



export const adminFetchFeeStatusSchema = z.object({
  fetchOrderId: z.string().trim().regex(/^[A-Za-z0-9_\-]{6,64}$/),
  status: z.enum(['awaiting_payment', 'payment_pending', 'verified', 'rejected', 'refunded']),
  refundReference: z.string().trim().max(64).optional(),
  fallbackRecord: z
    .object({
      userId: z.string().trim().min(1).max(128),
      serviceCategory: z.enum(['echallan', 'fastag']),
      opid: z.string().trim().min(1).max(32),
      customerNumber: z.string().trim().min(2).max(64),
      fetching_fee: z.number().min(0).max(5000),
      utr: z.string().trim().max(40).optional(),
    })
    .optional(),
});

export const bbpsCalculateFeeSchema = z.object({
  serviceCategory: z.enum(['echallan', 'fastag']),
  opid: z.string().trim().regex(/^[A-Za-z0-9_\-]{1,32}$/, 'Valid operator ID (opid) is required'),
  customerNumber: z.string().trim().min(2).max(64),
  billAmount: z.number().positive('Bill amount must be greater than 0').max(500000),
  idempotencyKey: z.string().trim().max(80).optional(),
  fetchOrderId: z.string().trim().max(64).optional(),
});

export const bbpsPaySchema = z.object({
  serviceCategory: z.enum(['echallan', 'fastag']),
  opid: z.string().trim().regex(/^[A-Za-z0-9_\-]{1,32}$/, 'Valid VahanJankari operator ID (opid) is required'),
  amount: z.number().positive('Payment amount must be greater than 0').max(500000),
  params: z.record(z.string(), z.string().max(120)),
  referenceId: z.string().trim().max(120).optional().default(''),
  customOrderId: z.string().trim().max(36).optional(),
  txId: z.string().trim().max(64).optional(),
  mobile: z.string().trim().max(16).optional(),
});

export const bbpsStatusSchema = z.object({
  serviceCategory: z.enum(['echallan', 'fastag']),
  orderId: z.string().trim().regex(/^[A-Za-z0-9_\-]{6,64}$/, 'Valid VahanJankari order ID is required'),
});

export const bbpsReceiptPdfSchema = z.object({
  txId: z.string().trim().regex(/^[A-Za-z0-9_\-]{6,64}$/),
  kwikOrderId: z.string().trim().regex(/^[A-Za-z0-9_\-]{6,64}$/),
  serviceCategory: z.enum(['echallan', 'fastag']),
  billerName: z.string().trim().min(2).max(160),
  opid: z.string().trim().min(1).max(32),
  customerNumber: z.string().trim().min(2).max(64),
  customerName: z.string().trim().max(120).optional().default(''),
  billAmount: z.number().positive().max(500000),
  serviceFee: z.number().min(0).max(5000).default(0),
  fetchingFee: z.number().min(0).max(5000).optional().default(0),
  providerStatus: z.literal('SUCCESS'),
  providerTxId: z.string().trim().max(100).optional().default(''),
  operatorRef: z.string().trim().max(100).optional().default(''),
  bbpsRefId: z.string().trim().max(100).optional().default(''),
  utr: z.string().trim().max(40).optional().default(''),
  environment: z.enum(['uat', 'production']).default('production'),
  completedAtIso: z.string().trim().max(64).optional(),
});

export const partnerResolveLoginSchema = z.object({
  identifier: z.string().trim().min(5, 'Enter registered mobile number or email').max(120),
});

export const partnerRegisterSyncSchema = z.object({
  applicationRef: z.string().trim().regex(/^[A-Za-z0-9_\-]{6,64}$/),
  email: z.string().trim().email().max(120),
  mobile: z.string().trim().min(10).max(20),
  fullName: z.string().trim().min(2).max(100),
  shopName: z.string().trim().min(2).max(140),
});

export const adminPartnerSyncSchema = z.object({
  uid: z.string().trim().regex(/^[A-Za-z0-9_\-]{4,128}$/),
  partnerId: z.string().trim().max(32).optional(),
  applicationRef: z.string().trim().max(64).optional(),
  email: z.string().trim().max(120).optional(),
  mobile: z.string().trim().max(20).optional(),
  fullName: z.string().trim().max(100).optional(),
  shopName: z.string().trim().max(140).optional(),
  applicationStatus: z.enum([
    'payment_pending',
    'payment_failed',
    'pending_admin_review',
    'under_review',
    'correction_required',
    'approved',
    'rejected',
  ]),
  accountStatus: z.enum(['inactive', 'active', 'suspended']),
  paymentStatus: z.enum([
    'payment_pending',
    'pending_verification',
    'paid',
    'failed',
    'refunded',
  ]),
  suspensionReason: z.string().trim().max(500).optional(),
});

export const rolePricingUpdateSchema = z.object({
  normalReportPrice: z.number().min(1).max(10000),
  partnerReportPrice: z.number().min(1).max(10000),
  partnerRegistrationFee: z.number().min(1).max(50000),
});

export const partnerDocUploadSchema = z.object({
  dataUrl: z.string().min(40).max(8_000_000),
  fileName: z.string().trim().min(1).max(160),
  purpose: z.enum(['shop_photo', 'business_proof', 'support_screenshot', 'payment_receipt']),
});

export const partnerReceiptPdfSchema = z.object({
  paymentId: z.string().trim().regex(/^[A-Za-z0-9_\-]{6,64}$/),
  applicationRef: z.string().trim().max(64),
  partnerId: z.string().trim().max(32).optional().default(''),
  fullName: z.string().trim().min(2).max(120),
  shopName: z.string().trim().max(140).optional().default(''),
  email: z.string().trim().max(120).optional().default(''),
  mobile: z.string().trim().max(20).optional().default(''),
  amount: z.number().positive().max(100000),
  paymentTypeLabel: z.string().trim().min(2).max(120),
  paymentMethod: z.string().trim().min(2).max(60),
  transactionId: z.string().trim().min(4).max(60),
  status: z.string().trim().min(2).max(40),
  paidAtIso: z.string().trim().max(64).optional(),
});


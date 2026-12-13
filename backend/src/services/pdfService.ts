import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { Response } from 'express';

export interface VerificationPdfInput {
  reportId: string;
  orderId: string;
  serviceType: 'vehicle' | 'dl';
  queryNumber: string;
  mode: 'demo' | 'production';
  utr?: string;
  generatedAtIso?: string;
  reportData: Record<string, string | number | boolean | null>;
}

export interface PartnerReceiptPdfInput {
  paymentId: string;
  applicationRef: string;
  partnerId?: string;
  fullName: string;
  shopName?: string;
  email?: string;
  mobile?: string;
  amount: number;
  paymentTypeLabel: string;
  paymentMethod: string;
  transactionId: string;
  status: string;
  paidAtIso?: string;
}

const VEHICLE_SECTIONS: Array<{ title: string; fields: Array<[string, string]> }> = [
  {
    title: 'Registration & Identity',
    fields: [
      ['Registration Number', 'registrationNumber'],
      ['Registration Status', 'registrationStatus'],
      ['Registration Date', 'registrationDate'],
      ['Registering Authority (RTO)', 'rtoName'],
      ['State / UT', 'rtoState'],
      ['Permitted Owner Name', 'ownerName'],
      ['Father / Guardian Name', 'fatherName'],
      ['Ownership Serial', 'ownershipSerial'],
      ['Present Address', 'presentAddress'],
      ['Permanent Address', 'permanentAddress'],
    ],
  },
  {
    title: 'Vehicle Specifications',
    fields: [
      ['Manufacturer', 'manufacturer'],
      ['Model Description', 'model'],
      ['Vehicle Class', 'vehicleClass'],
      ['Fuel Type', 'fuelType'],
      ['Emission Norms', 'normsType'],
      ['Color', 'vehicleColor'],
      ['Manufacturing Date', 'manufacturingDate'],
      ['Seating Capacity', 'seatingCapacity'],
      ['Chassis Number', 'chassisNumber'],
      ['Engine Number', 'engineNumber'],
    ],
  },
  {
    title: 'Compliance, Insurance & Tax Validity',
    fields: [
      ['Insurance Status', 'insuranceStatus'],
      ['Insurance Provider', 'insuranceProvider'],
      ['Insurance Policy Number', 'insurancePolicyNumber'],
      ['Insurance Valid Upto', 'insuranceValidUpto'],
      ['PUC Status', 'pucStatus'],
      ['PUC Number', 'pucNumber'],
      ['PUC Valid Upto', 'pucValidUpto'],
      ['Fitness Valid Upto', 'fitnessValidUpto'],
      ['Road Tax Status', 'roadTaxStatus'],
      ['Road Tax Valid Upto', 'roadTaxValidUpto'],
      ['Hypothecation / Financier', 'financier'],
      ['Information Source', 'dataSource'],
    ],
  },
];

const DL_SECTIONS: Array<{ title: string; fields: Array<[string, string]> }> = [
  {
    title: 'Driving Licence Overview',
    fields: [
      ['Driving Licence Number', 'licenceNumber'],
      ['Current Status', 'status'],
      ['Licence Holder Name', 'holderName'],
      ['Father / Guardian Name', 'fatherOrHusbandName'],
      ['Date of Birth', 'dateOfBirth'],
      ['Blood Group', 'bloodGroup'],
      ['Present Address', 'addressCityState'],
      ['Permanent Address', 'permanentAddress'],
    ],
  },
  {
    title: 'Issuing Authority & Validity',
    fields: [
      ['Issuing RTO Office', 'issuingRto'],
      ['Issuing State', 'issuingState'],
      ['Initial Issue Date', 'issueDate'],
      ['Non-Transport Valid From', 'nonTransportValidFrom'],
      ['Non-Transport Valid Upto', 'nonTransportValidUpto'],
      ['Transport Valid From', 'transportValidFrom'],
      ['Transport Valid Upto', 'transportValidUpto'],
    ],
  },
  {
    title: 'Authorized Vehicle Classes & Endorsements',
    fields: [
      ['Authorized Classes of Vehicle (COV)', 'vehicleClasses'],
      ['Endorsements / Remarks', 'endorsements'],
      ['Information Source', 'dataSource'],
    ],
  },
];

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MARGIN_X = 44;
const CONTENT_WIDTH = A4_WIDTH - MARGIN_X * 2;

function hexRgb(hex: string) {
  const clean = hex.replace('#', '');
  return rgb(
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  );
}

function toWinAnsi(raw: unknown): string {
  return String(raw ?? '')
    .replace(/₹/g, 'INR ')
    .replace(/[—–]/g, '-')
    .replace(/[•·]/g, '|')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\u00A0/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E\xA1-\xFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function wrapText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const clean = toWinAnsi(text);
  if (!clean) return [''];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) {
      lines.push(current);
      current = '';
    }
    if (font.widthOfTextAtSize(word, fontSize) <= maxWidth) {
      current = word;
    } else {
      let chunk = '';
      for (const ch of word) {
        if (font.widthOfTextAtSize(chunk + ch, fontSize) > maxWidth && chunk) {
          lines.push(chunk);
          chunk = ch;
        } else {
          chunk += ch;
        }
      }
      current = chunk;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

function formatIst(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return `${new Date().toISOString().slice(0, 19).replace('T', ' ')} UTC`;
  return (
    d.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }) + ' IST'
  );
}

class PdfCanvas {
  doc: PDFDocument;
  page: PDFPage;
  regular: PDFFont;
  bold: PDFFont;
  cursorY = 44;

  constructor(doc: PDFDocument, regular: PDFFont, bold: PDFFont) {
    this.doc = doc;
    this.regular = regular;
    this.bold = bold;
    this.page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
  }

  private toY(topY: number): number {
    return A4_HEIGHT - topY;
  }

  ensureSpace(neededHeight: number, bottomReserve = 64): void {
    if (this.cursorY + neededHeight > A4_HEIGHT - bottomReserve) {
      this.page = this.doc.addPage([A4_WIDTH, A4_HEIGHT]);
      this.cursorY = 44;
    }
  }

  fillRect(x: number, topY: number, width: number, height: number, fillHex: string, borderHex?: string): void {
    this.page.drawRectangle({
      x,
      y: this.toY(topY + height),
      width,
      height,
      color: hexRgb(fillHex),
      ...(borderHex ? { borderColor: hexRgb(borderHex), borderWidth: 0.75 } : {}),
    });
  }

  drawLine(x1: number, topY: number, x2: number, colorHex: string, thickness = 0.75): void {
    const y = this.toY(topY);
    this.page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, color: hexRgb(colorHex), thickness });
  }

  drawText(
    text: string,
    x: number,
    topY: number,
    opts: { font?: PDFFont; size?: number; color?: string; maxWidth?: number; align?: 'left' | 'right' | 'center'; lineHeight?: number } = {},
  ): number {
    const font = opts.font || this.regular;
    const size = opts.size || 9;
    const color = hexRgb(opts.color || '#1E293B');
    const maxWidth = opts.maxWidth ?? CONTENT_WIDTH;
    const align = opts.align || 'left';
    const lineHeight = opts.lineHeight ?? size * 1.35;
    const lines = wrapText(text, font, size, maxWidth);

    lines.forEach((line, idx) => {
      const w = font.widthOfTextAtSize(line, size);
      let drawX = x;
      if (align === 'right') drawX = x + Math.max(0, maxWidth - w);
      else if (align === 'center') drawX = x + Math.max(0, (maxWidth - w) / 2);
      this.page.drawText(line, { x: drawX, y: this.toY(topY + size + idx * lineHeight), size, font, color });
    });
    return lines.length * lineHeight;
  }

  drawSectionHeader(title: string, navyHex: string): void {
    this.ensureSpace(44, 72);
    this.drawText(title, MARGIN_X, this.cursorY, { font: this.bold, size: 11, color: navyHex });
    this.cursorY += 17;
    this.drawLine(MARGIN_X, this.cursorY, A4_WIDTH - MARGIN_X, navyHex, 1);
    this.cursorY += 6;
  }

  drawRow(label: string, value: string, idx: number, labelWidth = 185): void {
    const fontSize = 9;
    const valX = MARGIN_X + 8 + labelWidth + 8;
    const valWidth = A4_WIDTH - MARGIN_X - 8 - valX;
    const labelLines = wrapText(label, this.regular, fontSize, labelWidth);
    const valLines = wrapText(value, this.bold, fontSize, valWidth);
    const lineH = fontSize * 1.32;
    const rowHeight = Math.max(20, Math.max(labelLines.length, valLines.length, 1) * lineH + 8);

    this.ensureSpace(rowHeight + 4, 70);
    if (idx % 2 === 0) this.fillRect(MARGIN_X, this.cursorY, CONTENT_WIDTH, rowHeight, '#F8FAFC');
    this.drawText(label, MARGIN_X + 8, this.cursorY + 5, { font: this.regular, size: fontSize, color: '#475569', maxWidth: labelWidth, lineHeight: lineH });
    this.drawText(value, valX, this.cursorY + 5, { font: this.bold, size: fontSize, color: '#1E293B', maxWidth: valWidth, lineHeight: lineH });
    this.drawLine(MARGIN_X, this.cursorY + rowHeight, A4_WIDTH - MARGIN_X, '#E2E8F0', 0.5);
    this.cursorY += rowHeight;
  }

  drawFooter(footerText: string): void {
    const pages = this.doc.getPages();
    pages.forEach((p, i) => {
      const txt = toWinAnsi(pages.length > 1 ? `${footerText} | Page ${i + 1} of ${pages.length}` : footerText);
      const size = 7.6;
      const w = this.regular.widthOfTextAtSize(txt, size);
      p.drawText(txt, { x: Math.max(MARGIN_X, (A4_WIDTH - w) / 2), y: 22, size, font: this.regular, color: hexRgb('#64748B') });
    });
  }
}

export async function generateVerificationPdfBytes(input: VerificationPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(toWinAnsi(`VahanJankari Verification Report - ${input.queryNumber}`));
  doc.setAuthor('VahanJankari Information Services');
  doc.setSubject(input.serviceType === 'vehicle' ? 'RC Verification Report' : 'Driving Licence Verification Report');

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const canvas = new PdfCanvas(doc, regular, bold);
  const navy = '#0B1F3A';

  canvas.fillRect(0, 0, A4_WIDTH, 94, navy);
  canvas.drawText('VahanJankari', MARGIN_X, 22, { font: bold, size: 20, color: '#FFFFFF', maxWidth: 260 });
  canvas.drawText(
    input.serviceType === 'vehicle'
      ? 'RC Download - Vehicle Registration Summary Report'
      : 'DL Download - Driving Licence Summary Report',
    MARGIN_X,
    50,
    { font: regular, size: 9.5, color: '#CBD5E1', maxWidth: 295 },
  );

  canvas.drawText(`Report Ref: ${input.reportId}`, 335, 24, { font: bold, size: 8.8, color: '#FFFFFF', maxWidth: 216, align: 'right' });
  canvas.drawText(`Order ID: ${input.orderId}`, 335, 40, { font: regular, size: 8.3, color: '#CBD5E1', maxWidth: 216, align: 'right' });
  canvas.drawText(`Generated: ${formatIst(input.generatedAtIso)}`, 335, 54, { font: regular, size: 8.3, color: '#CBD5E1', maxWidth: 216, align: 'right' });

  canvas.cursorY = 112;
  canvas.fillRect(MARGIN_X, canvas.cursorY, CONTENT_WIDTH, 46, '#F8FAFC', '#CBD5E1');
  canvas.drawText(input.serviceType === 'dl' ? 'DRIVING LICENCE NUMBER' : 'VEHICLE REGISTRATION NUMBER', MARGIN_X + 12, canvas.cursorY + 8, {
    font: regular,
    size: 8,
    color: '#475569',
    maxWidth: 260,
  });
  canvas.drawText(input.queryNumber, MARGIN_X + 12, canvas.cursorY + 20, { font: bold, size: 14.5, color: navy, maxWidth: 270 });

  if (input.utr) {
    canvas.drawText('VERIFIED PAYMENT REFERENCE', 330, canvas.cursorY + 8, { font: regular, size: 8, color: '#475569', maxWidth: 210, align: 'right' });
    canvas.drawText(input.utr, 330, canvas.cursorY + 21, { font: bold, size: 10, color: '#1E293B', maxWidth: 210, align: 'right' });
  }
  canvas.cursorY += 60;

  const sections = input.serviceType === 'vehicle' ? VEHICLE_SECTIONS : DL_SECTIONS;
  for (const section of sections) {
    canvas.drawSectionHeader(section.title, navy);
    section.fields.forEach(([label, key], idx) => {
      const val = input.reportData[key];
      const text = val !== undefined && val !== null && String(val).trim() !== '' ? String(val) : 'Not Available';
      canvas.drawRow(label, text.replace(/\bway\s*2\s*api\b/gi, 'VahanJankari'), idx);
    });
    canvas.cursorY += 14;
  }

  const disclaimer =
    'This document is an independent third-party informational report generated by VahanJankari based on authorized API records at the time of generation. It is NOT an official government-issued Registration Certificate (RC) or Driving Licence (DL) from MoRTH / Parivahan.';
  canvas.ensureSpace(74, 48);
  canvas.fillRect(MARGIN_X, canvas.cursorY, CONTENT_WIDTH, 60, '#F1F5F9', '#94A3B8');
  canvas.drawText('IMPORTANT NOTICE - THIRD-PARTY INFORMATION REPORT', MARGIN_X + 10, canvas.cursorY + 8, { font: bold, size: 8.3, color: navy, maxWidth: CONTENT_WIDTH - 20 });
  canvas.drawText(disclaimer, MARGIN_X + 10, canvas.cursorY + 22, { font: regular, size: 7.8, color: '#475569', maxWidth: CONTENT_WIDTH - 20, lineHeight: 10.5 });

  canvas.drawFooter(`VahanJankari | Support: support.vahanjankari@gmail.com | +91 91101 79556 | Ref: ${input.reportId}`);
  return doc.save();
}

export async function generatePartnerReceiptPdfBytes(input: PartnerReceiptPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(toWinAnsi(`VahanJankari Partner Receipt - ${input.paymentId}`));
  doc.setAuthor('VahanJankari Partner Program');

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const canvas = new PdfCanvas(doc, regular, bold);
  const navy = '#142B4A';

  canvas.fillRect(0, 0, A4_WIDTH, 94, navy);
  canvas.drawText('VahanJankari', MARGIN_X, 22, { font: bold, size: 20, color: '#FFFFFF', maxWidth: 260 });
  canvas.drawText('Used Car Dealer Partner Program - Payment Receipt', MARGIN_X, 50, { font: regular, size: 9.5, color: '#CBD5E1', maxWidth: 310 });
  canvas.drawText(`Receipt ID: ${input.paymentId}`, 340, 24, { font: bold, size: 8.8, color: '#FFFFFF', maxWidth: 211, align: 'right' });
  canvas.drawText(`Reference: ${input.applicationRef}`, 340, 40, { font: regular, size: 8.3, color: '#CBD5E1', maxWidth: 211, align: 'right' });
  canvas.drawText(`Issued: ${formatIst(input.paidAtIso)}`, 340, 54, { font: regular, size: 8.3, color: '#CBD5E1', maxWidth: 211, align: 'right' });

  canvas.cursorY = 114;
  const isPaid = ['paid', 'verified'].includes(input.status.toLowerCase());
  canvas.fillRect(MARGIN_X, canvas.cursorY, CONTENT_WIDTH, 48, isPaid ? '#ECFDF5' : '#FEF3C7', isPaid ? '#10B981' : '#F59E0B');
  canvas.drawText(isPaid ? 'PAYMENT STATUS: VERIFIED & PAID' : `PAYMENT STATUS: ${input.status.toUpperCase()}`, MARGIN_X + 12, canvas.cursorY + 10, {
    font: bold,
    size: 11.5,
    color: isPaid ? '#047857' : '#92400E',
    maxWidth: CONTENT_WIDTH - 24,
  });
  canvas.drawText(`${input.paymentTypeLabel} - INR ${Number(input.amount).toFixed(2)}`, MARGIN_X + 12, canvas.cursorY + 28, {
    font: regular,
    size: 8.8,
    color: '#172033',
    maxWidth: CONTENT_WIDTH - 24,
  });
  canvas.cursorY += 64;

  const rows: Array<[string, string]> = [
    ['Payment Purpose', input.paymentTypeLabel],
    ['Partner / Owner Name', input.fullName],
    ['Showroom / Dealership', input.shopName || 'Not Specified'],
    ['Partner ID', input.partnerId || 'Assigned upon Admin Approval'],
    ['Application Ref', input.applicationRef],
    ['Registered Email', input.email || 'Not Specified'],
    ['Registered Mobile', input.mobile || 'Not Specified'],
    ['Amount Paid (INR)', `INR ${Number(input.amount).toFixed(2)}`],
    ['Payment Method', input.paymentMethod],
    ['Transaction / Reference ID', input.transactionId],
    ['Payment Status', input.status.toUpperCase()],
  ];

  canvas.drawSectionHeader('Payment Summary', navy);
  rows.forEach(([label, val], idx) => canvas.drawRow(label, val, idx, 190));

  canvas.drawFooter(`VahanJankari Partner Program | Support: support.vahanjankari@gmail.com | Receipt: ${input.paymentId}`);
  return doc.save();
}

export function sendPdfResponse(res: Response, filename: string, pdfBytes: Uint8Array): void {
  if (res.headersSent) return;
  const buf = Buffer.from(pdfBytes);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Length', String(buf.length));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).end(buf);
}

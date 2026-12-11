import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { Response } from 'express';

export interface PdfReportInput {
  reportId: string;
  orderId: string;
  serviceType: 'vehicle' | 'dl' | 'echallan' | 'fastag';
  queryNumber: string;
  mode: 'demo' | 'production';
  utr?: string;
  generatedAtIso?: string;
  reportData: Record<string, string | number | boolean | null>;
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
      ['Seating / Cubic Capacity', 'seatingCapacity'],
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

const ECHALLAN_SUMMARY_SECTIONS: Array<{ title: string; fields: Array<[string, string]> }> = [
  {
    title: 'eChallan Verification Summary',
    fields: [
      ['Vehicle Registration Number', 'registrationNumber'],
      ['Owner / Violator Name', 'ownerName'],
      ['Total Challans Found', 'challanCount'],
      ['Total Challan Fine Amount (INR)', 'totalChallanAmount'],
      ['VahanJankari Service Fee Paid (INR)', 'serviceFeeInr'],
      ['Information Source', 'dataSource'],
    ],
  },
];

const FASTAG_SECTIONS: Array<{ title: string; fields: Array<[string, string]> }> = [
  {
    title: 'FASTag Identification & Status',
    fields: [
      ['Vehicle Registration Number', 'registrationNumber'],
      ['FASTag ID', 'tagId'],
      ['TID / EPC', 'tid'],
      ['Tag Status', 'tagStatus'],
      ['Issuer Bank', 'issuerBank'],
      ['Vehicle Class', 'vehicleClass'],
      ['Commercial Vehicle', 'commercialVehicle'],
    ],
  },
  {
    title: 'KYC, Activation & NPCI Status',
    fields: [
      ['KYC Status', 'kycStatus'],
      ['Issue Date', 'issueDate'],
      ['Activation Date', 'activationDate'],
      ['NPCI Status / Exception', 'npciStatus'],
      ['Wallet Status', 'walletStatus'],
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
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return rgb(r, g, b);
}

/**
 * Standard PDF Type1 Helvetica uses WinAnsi encoding.
 * Normalize Rupee symbol, dashes, bullets, and non-ASCII characters so pdf-lib
 * never throws WinAnsi encoding exceptions on any user/RTO string.
 */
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
      // Break long unbroken tokens (URLs, IDs, long chassis strings) cleanly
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

function formatIstTimestamp(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) {
    return new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  }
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
  cursorY: number;

  constructor(doc: PDFDocument, regular: PDFFont, bold: PDFFont) {
    this.doc = doc;
    this.regular = regular;
    this.bold = bold;
    this.page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
    this.cursorY = 44;
  }

  private toPdfY(topY: number): number {
    return A4_HEIGHT - topY;
  }

  newPage(): void {
    this.page = this.doc.addPage([A4_WIDTH, A4_HEIGHT]);
    this.cursorY = 44;
  }

  ensureSpace(neededHeight: number, bottomReserve = 64): void {
    if (this.cursorY + neededHeight > A4_HEIGHT - bottomReserve) {
      this.newPage();
    }
  }

  fillRect(x: number, topY: number, width: number, height: number, fillHex: string, borderHex?: string): void {
    this.page.drawRectangle({
      x,
      y: this.toPdfY(topY + height),
      width,
      height,
      color: hexRgb(fillHex),
      ...(borderHex ? { borderColor: hexRgb(borderHex), borderWidth: 0.75 } : {}),
    });
  }

  drawLine(x1: number, topY: number, x2: number, colorHex: string, thickness = 0.75): void {
    const y = this.toPdfY(topY);
    this.page.drawLine({
      start: { x: x1, y },
      end: { x: x2, y },
      color: hexRgb(colorHex),
      thickness,
    });
  }

  drawText(
    text: string,
    x: number,
    topY: number,
    options: {
      font?: PDFFont;
      size?: number;
      color?: string;
      maxWidth?: number;
      align?: 'left' | 'right' | 'center';
      lineHeight?: number;
    } = {},
  ): number {
    const font = options.font || this.regular;
    const size = options.size || 9;
    const color = hexRgb(options.color || '#1E293B');
    const maxWidth = options.maxWidth ?? CONTENT_WIDTH;
    const align = options.align || 'left';
    const lineHeight = options.lineHeight ?? size * 1.35;

    const lines = wrapText(text, font, size, maxWidth);
    lines.forEach((line, idx) => {
      const lineWidth = font.widthOfTextAtSize(line, size);
      let drawX = x;
      if (align === 'right') {
        drawX = x + Math.max(0, maxWidth - lineWidth);
      } else if (align === 'center') {
        drawX = x + Math.max(0, (maxWidth - lineWidth) / 2);
      }
      const baselineTopY = topY + size + idx * lineHeight;
      this.page.drawText(line, {
        x: drawX,
        y: this.toPdfY(baselineTopY),
        size,
        font,
        color,
      });
    });

    return lines.length * lineHeight;
  }

  drawSectionHeader(title: string, navyHex: string): void {
    this.ensureSpace(44, 72);
    this.drawText(title, MARGIN_X, this.cursorY, {
      font: this.bold,
      size: 11,
      color: navyHex,
    });
    this.cursorY += 17;
    this.drawLine(MARGIN_X, this.cursorY, A4_WIDTH - MARGIN_X, navyHex, 1);
    this.cursorY += 6;
  }

  drawKeyValueRow(
    label: string,
    value: string,
    rowIndex: number,
    options?: { fontSize?: number; labelWidth?: number },
  ): void {
    const fontSize = options?.fontSize ?? 9;
    const labelWidth = options?.labelWidth ?? 185;
    const valX = MARGIN_X + 8 + labelWidth + 8;
    const valWidth = A4_WIDTH - MARGIN_X - 8 - valX;

    const labelLines = wrapText(label, this.regular, fontSize, labelWidth);
    const valLines = wrapText(value, this.bold, fontSize, valWidth);
    const maxLines = Math.max(labelLines.length, valLines.length, 1);
    const lineH = fontSize * 1.32;
    const rowHeight = Math.max(20, maxLines * lineH + 8);

    this.ensureSpace(rowHeight + 4, 70);

    if (rowIndex % 2 === 0) {
      this.fillRect(MARGIN_X, this.cursorY, CONTENT_WIDTH, rowHeight, '#F8FAFC');
    }

    this.drawText(label, MARGIN_X + 8, this.cursorY + 5, {
      font: this.regular,
      size: fontSize,
      color: '#475569',
      maxWidth: labelWidth,
      lineHeight: lineH,
    });

    this.drawText(value, valX, this.cursorY + 5, {
      font: this.bold,
      size: fontSize,
      color: '#1E293B',
      maxWidth: valWidth,
      lineHeight: lineH,
    });

    this.drawLine(MARGIN_X, this.cursorY + rowHeight, A4_WIDTH - MARGIN_X, '#E2E8F0', 0.5);
    this.cursorY += rowHeight;
  }

  drawFooterOnAllPages(footerText: string): void {
    const pages = this.doc.getPages();
    const total = pages.length;
    pages.forEach((p, idx) => {
      const text = toWinAnsi(total > 1 ? `${footerText} | Page ${idx + 1} of ${total}` : footerText);
      const size = 7.6;
      const w = this.regular.widthOfTextAtSize(text, size);
      p.drawText(text, {
        x: Math.max(MARGIN_X, (A4_WIDTH - w) / 2),
        y: 22,
        size,
        font: this.regular,
        color: hexRgb('#64748B'),
      });
    });
  }
}

function getServiceSubject(serviceType: PdfReportInput['serviceType']): string {
  if (serviceType === 'vehicle') return 'RC Download Verification Report';
  if (serviceType === 'dl') return 'DL Download Verification Report';
  if (serviceType === 'echallan') return 'eChallan Informational Summary Report';
  return 'FASTag Verification Summary Report';
}

function getServiceSubtitle(serviceType: PdfReportInput['serviceType']): string {
  if (serviceType === 'vehicle') return 'RC Download - Vehicle Registration Summary Report';
  if (serviceType === 'dl') return 'DL Download - Driving Licence Summary Report';
  if (serviceType === 'echallan') return 'eChallan Check - Informational Traffic Challan Report (Not a Payment Receipt)';
  return 'FASTag Check - Vehicle FASTag Status & Issuer Summary Report';
}

async function sendPdfBuffer(res: Response, filename: string, pdfBytes: Uint8Array): Promise<void> {
  if (res.headersSent) return;
  const buf = Buffer.from(pdfBytes);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Length', String(buf.length));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).end(buf);
}

export async function generateVerificationPdfBytes(input: PdfReportInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(toWinAnsi(`VahanJankari Verification Report - ${input.queryNumber}`));
  doc.setAuthor('VahanJankari Information Services');
  doc.setSubject(toWinAnsi(getServiceSubject(input.serviceType)));

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const canvas = new PdfCanvas(doc, regular, bold);

  const navy = '#0B1F3A';
  const slateText = '#1E293B';
  const mutedText = '#475569';

  // Header Banner
  canvas.fillRect(0, 0, A4_WIDTH, 94, navy);
  canvas.drawText('VahanJankari', MARGIN_X, 22, { font: bold, size: 20, color: '#FFFFFF', maxWidth: 260 });
  canvas.drawText(getServiceSubtitle(input.serviceType), MARGIN_X, 50, {
    font: regular,
    size: 9.5,
    color: '#CBD5E1',
    maxWidth: 295,
  });

  const formattedDate = formatIstTimestamp(input.generatedAtIso);
  canvas.drawText(`Report Ref: ${input.reportId}`, 335, 24, {
    font: bold,
    size: 8.8,
    color: '#FFFFFF',
    maxWidth: 216,
    align: 'right',
  });
  canvas.drawText(`Order ID: ${input.orderId}`, 335, 40, {
    font: regular,
    size: 8.3,
    color: '#CBD5E1',
    maxWidth: 216,
    align: 'right',
  });
  canvas.drawText(`Generated: ${formattedDate}`, 335, 54, {
    font: regular,
    size: 8.3,
    color: '#CBD5E1',
    maxWidth: 216,
    align: 'right',
  });

  canvas.cursorY = 110;

  if (input.mode === 'demo') {
    canvas.fillRect(MARGIN_X, canvas.cursorY, CONTENT_WIDTH, 30, '#FEF3C7', '#F59E0B');
    canvas.drawText(
      'SANDBOX / DEMO MODE REPORT - Generated using documented sample test data for portal verification.',
      MARGIN_X + 10,
      canvas.cursorY + 9,
      { font: bold, size: 8.6, color: '#92400E', maxWidth: CONTENT_WIDTH - 20 },
    );
    canvas.cursorY += 40;
  }

  // Primary Subject Banner
  canvas.fillRect(MARGIN_X, canvas.cursorY, CONTENT_WIDTH, 46, '#F8FAFC', '#CBD5E1');
  canvas.drawText(
    input.serviceType === 'dl' ? 'DRIVING LICENCE NUMBER' : 'VEHICLE REGISTRATION NUMBER',
    MARGIN_X + 12,
    canvas.cursorY + 8,
    { font: regular, size: 8, color: mutedText, maxWidth: 260 },
  );
  canvas.drawText(input.queryNumber, MARGIN_X + 12, canvas.cursorY + 20, {
    font: bold,
    size: 14.5,
    color: navy,
    maxWidth: 270,
  });

  if (input.utr) {
    canvas.drawText('VERIFIED PAYMENT REFERENCE', 330, canvas.cursorY + 8, {
      font: regular,
      size: 8,
      color: mutedText,
      maxWidth: 210,
      align: 'right',
    });
    canvas.drawText(input.utr, 330, canvas.cursorY + 21, {
      font: bold,
      size: 10,
      color: slateText,
      maxWidth: 210,
      align: 'right',
    });
  }

  canvas.cursorY += 60;

  const sections =
    input.serviceType === 'vehicle'
      ? VEHICLE_SECTIONS
      : input.serviceType === 'dl'
        ? DL_SECTIONS
        : input.serviceType === 'echallan'
          ? ECHALLAN_SUMMARY_SECTIONS
          : FASTAG_SECTIONS;

  for (const section of sections) {
    canvas.drawSectionHeader(section.title, navy);
    section.fields.forEach(([label, key], idx) => {
      const rawVal = input.reportData[key];
      const rawText =
        rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== ''
          ? String(rawVal)
          : 'Not Available';
      const displayVal = rawText.replace(/\bway\s*2\s*api\b|\bkwik\s*api\b/gi, 'VahanJankari');
      canvas.drawKeyValueRow(label, displayVal, idx);
    });
    canvas.cursorY += 14;
  }

  // Render Individual eChallan Records if serviceType === 'echallan'
  if (input.serviceType === 'echallan' && typeof input.reportData.challansJson === 'string') {
    let challans: Array<Record<string, unknown>> = [];
    try {
      const parsed = JSON.parse(input.reportData.challansJson);
      if (Array.isArray(parsed)) challans = parsed as Array<Record<string, unknown>>;
    } catch {
      challans = [];
    }

    if (challans.length > 0) {
      canvas.drawSectionHeader(`Detailed eChallan Records (${challans.length})`, navy);
      challans.forEach((ch, index) => {
        const rows: Array<[string, string]> = [
          [`Challan #${index + 1} Number`, String(ch.challanNumber || 'Not Available')],
          ['Date', String(ch.challanDate || 'Not Available')],
          ['Challan Fine Amount', `INR ${String(ch.amount ?? 0)}`],
          ['Status', String(ch.status || 'Not Available')],
          ['Violator / Owner Name', String(ch.violatorName || 'Not Available')],
          ['Offense / Violation', String(ch.offense || 'Not Available')],
          ['Location / State', `${String(ch.location || 'Not Available')} (${String(ch.state || 'IN')})`],
          ['Authority / Court', `${String(ch.rtoOrAuthority || 'Not Available')} / ${String(ch.courtName || 'N/A')}`],
        ];
        rows.forEach(([label, val], rIdx) => {
          canvas.drawKeyValueRow(label, val, rIdx, { fontSize: 8.5, labelWidth: 175 });
        });
        canvas.cursorY += 10;
      });
    }
  }

  // Mandatory Third-Party Information Disclaimer
  const disclaimerText =
    input.serviceType === 'echallan'
      ? 'This document is an independent informational eChallan report generated by VahanJankari from verified API data. The VahanJankari service fee covers information retrieval ONLY - it does NOT pay any government traffic challan and is NOT a government receipt. Pay pending fines only on official Parivahan / State Traffic Police portals.'
      : 'This document is an independent third-party informational report generated by VahanJankari based on available authorized API records at the time of generation. It is NOT an official government-issued Registration Certificate (RC), Driving Licence (DL), FASTag statement, or statutory document from MoRTH / Parivahan / NPCI.';

  const disclaimerLines = wrapText(disclaimerText, regular, 7.8, CONTENT_WIDTH - 20);
  const boxHeight = Math.max(60, 26 + disclaimerLines.length * 10.5);
  canvas.ensureSpace(boxHeight + 16, 48);

  canvas.fillRect(MARGIN_X, canvas.cursorY, CONTENT_WIDTH, boxHeight, '#F1F5F9', '#94A3B8');
  canvas.drawText(
    input.serviceType === 'echallan'
      ? 'IMPORTANT NOTICE - INFORMATIONAL REPORT ONLY (NOT A CHALLAN PAYMENT RECEIPT)'
      : 'IMPORTANT NOTICE - THIRD-PARTY INFORMATION REPORT',
    MARGIN_X + 10,
    canvas.cursorY + 8,
    { font: bold, size: 8.3, color: navy, maxWidth: CONTENT_WIDTH - 20 },
  );
  canvas.drawText(disclaimerText, MARGIN_X + 10, canvas.cursorY + 22, {
    font: regular,
    size: 7.8,
    color: mutedText,
    maxWidth: CONTENT_WIDTH - 20,
    lineHeight: 10.5,
  });

  canvas.drawFooterOnAllPages(
    `VahanJankari | Support: support.vahanjankari@gmail.com | +91 91101 79556 | Ref: ${input.reportId}`,
  );

  return doc.save();
}

export function streamVerificationPdf(res: Response, input: PdfReportInput): void {
  const safeFilename = `VahanJankari_${input.serviceType.toUpperCase()}_${input.queryNumber.replace(/[^A-Z0-9]/gi, '')}_${input.reportId.replace(/[^A-Z0-9\-]/gi, '')}.pdf`;
  void generateVerificationPdfBytes(input)
    .then((bytes) => sendPdfBuffer(res, safeFilename, bytes))
    .catch((err) => {
      console.error('[PDF Report Error]', err instanceof Error ? err.message : err);
      if (!res.headersSent) {
        res.status(500).json({
          error: 'PDF_GENERATION_FAILED',
          message: 'Unable to generate PDF report right now. Please retry.',
        });
      }
    });
}

export interface BbpsReceiptPdfInput {
  txId: string;
  kwikOrderId: string;
  serviceCategory: 'echallan' | 'fastag';
  billerName: string;
  opid: string;
  customerNumber: string;
  customerName?: string;
  billAmount: number;
  serviceFee: number;
  fetchingFee?: number;
  providerStatus: 'SUCCESS';
  providerTxId?: string;
  operatorRef?: string;
  bbpsRefId?: string;
  utr?: string;
  environment: 'uat' | 'production';
  completedAtIso?: string;
}

export async function generateBbpsReceiptPdfBytes(input: BbpsReceiptPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(toWinAnsi(`VahanJankari BBPS Receipt - ${input.kwikOrderId}`));
  doc.setAuthor('VahanJankari BBPS Services');
  doc.setSubject(
    input.serviceCategory === 'fastag'
      ? 'FASTag BBPS Recharge Receipt'
      : 'eChallan BBPS Payment Receipt',
  );

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const canvas = new PdfCanvas(doc, regular, bold);

  const navy = '#0B1F3A';
  const slateText = '#1E293B';
  const emerald = '#047857';

  canvas.fillRect(0, 0, A4_WIDTH, 94, navy);
  canvas.drawText('VahanJankari', MARGIN_X, 22, { font: bold, size: 20, color: '#FFFFFF', maxWidth: 260 });
  canvas.drawText(
    input.serviceCategory === 'fastag'
      ? 'BBPS FASTag Recharge Confirmation Receipt'
      : 'BBPS eChallan Payment Confirmation Receipt',
    MARGIN_X,
    50,
    { font: regular, size: 9.8, color: '#CBD5E1', maxWidth: 295 },
  );

  const formattedTs = formatIstTimestamp(input.completedAtIso);
  canvas.drawText(`Order ID: ${input.kwikOrderId}`, 335, 24, {
    font: bold,
    size: 8.8,
    color: '#FFFFFF',
    maxWidth: 216,
    align: 'right',
  });
  canvas.drawText(`Portal Ref: ${input.txId}`, 335, 40, {
    font: regular,
    size: 8.3,
    color: '#CBD5E1',
    maxWidth: 216,
    align: 'right',
  });
  canvas.drawText(`Confirmed: ${formattedTs}`, 335, 54, {
    font: regular,
    size: 8.3,
    color: '#CBD5E1',
    maxWidth: 216,
    align: 'right',
  });

  canvas.cursorY = 112;

  if (input.environment === 'uat') {
    canvas.fillRect(MARGIN_X, canvas.cursorY, CONTENT_WIDTH, 28, '#FEF3C7', '#F59E0B');
    canvas.drawText(
      'UAT / SANDBOX TEST RECEIPT - Executed in VahanJankari UAT testing environment.',
      MARGIN_X + 10,
      canvas.cursorY + 9,
      { font: bold, size: 8.6, color: '#92400E', maxWidth: CONTENT_WIDTH - 20 },
    );
    canvas.cursorY += 38;
  }

  // Confirmed SUCCESS Banner
  canvas.fillRect(MARGIN_X, canvas.cursorY, CONTENT_WIDTH, 48, '#ECFDF5', '#10B981');
  canvas.drawText('PAYMENT STATUS: CONFIRMED SUCCESS', MARGIN_X + 12, canvas.cursorY + 10, {
    font: bold,
    size: 11.5,
    color: emerald,
    maxWidth: CONTENT_WIDTH - 24,
  });
  canvas.drawText(
    `VahanJankari confirmed successful ${input.serviceCategory === 'fastag' ? 'FASTag recharge' : 'eChallan BBPS payment'} via VahanJankari BBPS.`,
    MARGIN_X + 12,
    canvas.cursorY + 28,
    { font: regular, size: 8.6, color: slateText, maxWidth: CONTENT_WIDTH - 24 },
  );
  canvas.cursorY += 64;

  const paymentServiceFee = Number(input.serviceFee || 0);
  const fetchingFee = Number(input.fetchingFee || 0);
  const totalPaid = Number(input.billAmount) + paymentServiceFee;
  const rows: Array<[string, string]> = [
    ['Service Category', input.serviceCategory === 'fastag' ? 'FASTag Recharge (BBPS)' : 'eChallan Payment (BBPS)'],
    ['Biller / Bank Name', `${input.billerName} (OPID: ${input.opid})`],
    ['Vehicle / Consumer Number', input.customerNumber],
    ['Customer Name', input.customerName || 'Not Provided by Biller'],
    [
      input.serviceCategory === 'fastag' ? 'Original Bill / Recharge Amount' : 'Original Challan Amount',
      `INR ${Number(input.billAmount).toFixed(2)}`,
    ],
    [
      input.serviceCategory === 'fastag' ? 'Service Fee' : 'Payment Service Fee',
      `INR ${paymentServiceFee.toFixed(2)}`,
    ],
    ...(fetchingFee > 0
      ? ([
          [
            'Bill Fetching Fee (Collected Separately)',
            `INR ${fetchingFee.toFixed(2)} (Not added to payment total)`,
          ],
        ] as Array<[string, string]>)
      : []),
    ['Final Payable Amount Paid', `INR ${totalPaid.toFixed(2)}`],
    ['VahanJankari Order ID', input.kwikOrderId],
    ['Provider Transaction ID', input.providerTxId || 'Not Provided'],
    ['Operator / Bank Reference', input.operatorRef || 'Not Provided'],
    ['BBPS Reference ID', input.bbpsRefId || 'Not Provided'],
    ['Customer Payment Reference', input.utr || 'Verified via Portal'],
    ['Confirmed Status', input.providerStatus],
  ];

  canvas.drawSectionHeader('Transaction Details', navy);
  rows.forEach(([label, val], idx) => {
    canvas.drawKeyValueRow(label, val, idx, { fontSize: 9, labelWidth: 190 });
  });

  canvas.drawFooterOnAllPages(
    `VahanJankari BBPS Portal | Support: support.vahanjankari@gmail.com | +91 91101 79556 | Order: ${input.kwikOrderId}`,
  );

  return doc.save();
}

export function streamBbpsReceiptPdf(res: Response, input: BbpsReceiptPdfInput): void {
  const safeFilename = `VahanJankari_${input.serviceCategory.toUpperCase()}_Receipt_${input.kwikOrderId.replace(/[^A-Z0-9\-]/gi, '')}.pdf`;
  void generateBbpsReceiptPdfBytes(input)
    .then((bytes) => sendPdfBuffer(res, safeFilename, bytes))
    .catch((err) => {
      console.error('[BBPS PDF Receipt Error]', err instanceof Error ? err.message : err);
      if (!res.headersSent) {
        res.status(500).json({
          error: 'PDF_GENERATION_FAILED',
          message: 'Unable to generate BBPS receipt PDF right now. Please retry.',
        });
      }
    });
}

export interface PartnerPaymentReceiptPdfInput {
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

export async function generatePartnerReceiptPdfBytes(
  input: PartnerPaymentReceiptPdfInput,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(toWinAnsi(`VahanJankari Partner Payment Receipt - ${input.paymentId}`));
  doc.setAuthor('VahanJankari Partner Program');
  doc.setSubject(toWinAnsi(input.paymentTypeLabel));

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const canvas = new PdfCanvas(doc, regular, bold);

  const navy = '#142B4A';
  const slateText = '#172033';
  const mutedText = '#475569';
  const emerald = '#047857';

  canvas.fillRect(0, 0, A4_WIDTH, 94, navy);
  canvas.drawText('VahanJankari', MARGIN_X, 22, { font: bold, size: 20, color: '#FFFFFF', maxWidth: 260 });
  canvas.drawText('Used Car Dealer Partner Program - Official Payment Receipt', MARGIN_X, 50, {
    font: regular,
    size: 9.5,
    color: '#CBD5E1',
    maxWidth: 310,
  });

  const formattedTs = formatIstTimestamp(input.paidAtIso);
  canvas.drawText(`Receipt ID: ${input.paymentId}`, 340, 24, {
    font: bold,
    size: 8.8,
    color: '#FFFFFF',
    maxWidth: 211,
    align: 'right',
  });
  canvas.drawText(`Reference: ${input.applicationRef}`, 340, 40, {
    font: regular,
    size: 8.3,
    color: '#CBD5E1',
    maxWidth: 211,
    align: 'right',
  });
  canvas.drawText(`Issued: ${formattedTs}`, 340, 54, {
    font: regular,
    size: 8.3,
    color: '#CBD5E1',
    maxWidth: 211,
    align: 'right',
  });

  canvas.cursorY = 114;

  const isPaid = input.status.toLowerCase() === 'paid' || input.status.toLowerCase() === 'verified';
  canvas.fillRect(
    MARGIN_X,
    canvas.cursorY,
    CONTENT_WIDTH,
    48,
    isPaid ? '#ECFDF5' : '#FEF3C7',
    isPaid ? '#10B981' : '#F59E0B',
  );
  canvas.drawText(
    isPaid ? 'PAYMENT STATUS: VERIFIED & PAID' : `PAYMENT STATUS: ${input.status.toUpperCase()}`,
    MARGIN_X + 12,
    canvas.cursorY + 10,
    { font: bold, size: 11.5, color: isPaid ? emerald : '#92400E', maxWidth: CONTENT_WIDTH - 24 },
  );
  canvas.drawText(
    `${input.paymentTypeLabel} - INR ${Number(input.amount).toFixed(2)}`,
    MARGIN_X + 12,
    canvas.cursorY + 28,
    { font: regular, size: 8.8, color: slateText, maxWidth: CONTENT_WIDTH - 24 },
  );
  canvas.cursorY += 64;

  const rows: Array<[string, string]> = [
    ['Payment Purpose', input.paymentTypeLabel],
    ['Partner / Owner Name', input.fullName],
    ['Showroom / Dealership', input.shopName || 'Not Specified'],
    ['Partner ID', input.partnerId || 'Assigned upon Admin Approval'],
    ['Application / Order Ref', input.applicationRef],
    ['Registered Email', input.email || 'Not Specified'],
    ['Registered Mobile', input.mobile || 'Not Specified'],
    ['Amount Paid (INR)', `INR ${Number(input.amount).toFixed(2)}`],
    ['Payment Method', input.paymentMethod],
    ['Transaction / Reference ID', input.transactionId],
    ['Payment Status', input.status.toUpperCase()],
    ['Fee Structure Notice', 'One-Time Registration Fee - No Monthly Subscription or Renewal Fee'],
  ];

  canvas.drawSectionHeader('Payment Summary', navy);
  rows.forEach(([label, val], idx) => {
    canvas.drawKeyValueRow(label, val, idx, { fontSize: 9, labelWidth: 190 });
  });

  canvas.cursorY += 18;
  canvas.ensureSpace(64, 48);
  canvas.fillRect(MARGIN_X, canvas.cursorY, CONTENT_WIDTH, 54, '#F8FAFC', '#CBD5E1');
  canvas.drawText('IMPORTANT PROGRAM NOTICE', MARGIN_X + 10, canvas.cursorY + 9, {
    font: bold,
    size: 8.5,
    color: navy,
    maxWidth: CONTENT_WIDTH - 20,
  });
  canvas.drawText(
    `VahanJankari is a private information service and is not affiliated with MoRTH, Parivahan, or any RTO. The one-time Partner Registration Fee (INR ${input.amount}) is not a wallet deposit and carries no recurring subscription or renewal fee.`,
    MARGIN_X + 10,
    canvas.cursorY + 22,
    { font: regular, size: 7.8, color: mutedText, maxWidth: CONTENT_WIDTH - 20, lineHeight: 10.5 },
  );

  canvas.drawFooterOnAllPages(
    `VahanJankari Partner Program | Support: support.vahanjankari@gmail.com | +91 91101 79556 | Receipt: ${input.paymentId}`,
  );

  return doc.save();
}

export function streamPartnerPaymentReceiptPdf(
  res: Response,
  input: PartnerPaymentReceiptPdfInput,
): void {
  const safeFilename = `VahanJankari_Partner_Receipt_${input.paymentId.replace(/[^A-Z0-9\-]/gi, '')}.pdf`;
  void generatePartnerReceiptPdfBytes(input)
    .then((bytes) => sendPdfBuffer(res, safeFilename, bytes))
    .catch((err) => {
      console.error('[Partner PDF Receipt Error]', err instanceof Error ? err.message : err);
      if (!res.headersSent) {
        res.status(500).json({
          error: 'PDF_GENERATION_FAILED',
          message: 'Unable to generate partner payment receipt PDF right now. Please retry.',
        });
      }
    });
}

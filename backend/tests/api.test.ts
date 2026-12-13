import crypto from 'crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import {
  createCashfreeOrderRemote,
  setCashfreeFetchForTesting,
  verifyCashfreeWebhookSignature,
} from '../src/integrations/cashfree.js';
import {
  buildStorageObjectPath,
  parseAndValidateBase64DataUrl,
} from '../src/integrations/storage.js';
import { setWay2ApiFetchForTesting } from '../src/integrations/way2api.js';
import { setAuthTokenVerifierForTesting } from '../src/middleware/auth.js';
import {
  generatePartnerReceiptPdfBytes,
  generateVerificationPdfBytes,
} from '../src/services/pdfService.js';

const ORIGINAL_ENV = { ...process.env };

function restoreEnv() {
  for (const key of Object.keys(process.env)) {
    if (!(key in ORIGINAL_ENV)) {
      delete process.env[key];
    }
  }
  Object.assign(process.env, ORIGINAL_ENV);
}

describe('VahanJankari Supabase Backend Integration & Security Suite', () => {
  beforeEach(() => {
    restoreEnv();
    process.env.NODE_ENV = 'test';
    process.env.WAY2API_API_KEY = 'test-way2api-key';
    process.env.CASHFREE_ENVIRONMENT = 'PRODUCTION';
    process.env.CASHFREE_CLIENT_ID = 'cf-prod-client-id-test';
    process.env.CASHFREE_CLIENT_SECRET = 'cf-prod-client-secret-test';
    process.env.CASHFREE_API_VERSION = '2025-01-01';
    setAuthTokenVerifierForTesting(null);
    setWay2ApiFetchForTesting(null);
    setCashfreeFetchForTesting(null);
  });

  afterEach(() => {
    setAuthTokenVerifierForTesting(null);
    setWay2ApiFetchForTesting(null);
    setCashfreeFetchForTesting(null);
    restoreEnv();
  });

  it('serves /api/health, /api/openapi.json, /api/docs, /robots.txt, and /sitemap.xml without FASTag/eChallan', async () => {
    const app = createApp();

    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(['ok', 'degraded']).toContain(health.body.status);
    expect(health.body.services).toBeDefined();

    const openapi = await request(app).get('/api/openapi.json');
    expect(openapi.status).toBe(200);
    expect(openapi.body.openapi).toMatch(/^3\./);
    expect(JSON.stringify(openapi.body).toLowerCase()).not.toContain('fastag');
    expect(JSON.stringify(openapi.body).toLowerCase()).not.toContain('echallan');

    const docs = await request(app).get('/api/docs');
    expect(docs.status).toBe(200);
    expect(docs.text).toContain('swagger-ui');

    const robots = await request(app).get('/robots.txt');
    expect(robots.status).toBe(200);
    expect(robots.text).toContain('Sitemap:');

    const sitemap = await request(app).get('/sitemap.xml');
    expect(sitemap.status).toBe(200);
    expect(sitemap.text.toLowerCase()).not.toContain('fastag');
    expect(sitemap.text.toLowerCase()).not.toContain('echallan');
  });

  it('returns 404 for permanently removed FASTag, eChallan, and BBPS endpoints', async () => {
    const app = createApp();

    const fastagRes = await request(app).post('/api/fastag/search').send({ vehicleNumber: 'MH12DE1433' });
    expect(fastagRes.status).toBe(404);

    const echallanRes = await request(app).post('/api/echallan/search').send({ vehicleNumber: 'MH12DE1433' });
    expect(echallanRes.status).toBe(404);

    const bbpsRes = await request(app).get('/api/bbps/billers');
    expect(bbpsRes.status).toBe(404);
  });

  it('enforces JWT authentication and admin RBAC on protected routes', async () => {
    const app = createApp();

    // Missing token -> 401
    const unauth = await request(app).get('/api/admin/health');
    expect(unauth.status).toBe(401);

    // Non-admin user token -> 403 on admin endpoint
    setAuthTokenVerifierForTesting(async (token) => {
      if (token === 'user-token') {
        return {
          id: '00000000-0000-4000-8000-000000000001',
          uid: '00000000-0000-4000-8000-000000000001',
          email: 'customer@example.com',
          emailVerified: true,
          phoneNumber: '9876543210',
          displayName: 'Customer User',
          isAdmin: false,
          role: 'user',
        };
      }
      if (token === 'admin-token') {
        return {
          id: '00000000-0000-4000-8000-000000000002',
          uid: '00000000-0000-4000-8000-000000000002',
          email: 'admin@example.com',
          emailVerified: true,
          phoneNumber: '9999999999',
          displayName: 'Portal Admin',
          isAdmin: true,
          role: 'admin',
        };
      }
      return null;
    });

    const forbidden = await request(app)
      .get('/api/admin/health')
      .set('Authorization', 'Bearer user-token');
    expect(forbidden.status).toBe(403);

    const allowed = await request(app)
      .get('/api/admin/health')
      .set('Authorization', 'Bearer admin-token');
    expect(allowed.status).toBe(200);
    expect(allowed.body.provider).toBe('Way2API');
  });

  it('masks sensitive RC fields server-side on Way2API SUCCESS and enforces 30-min PENDING lock', async () => {
    const app = createApp();
    let callCount = 0;

    setWay2ApiFetchForTesting(async (input, init) => {
      callCount += 1;
      const headers = (init?.headers || {}) as Record<string, string>;
      expect(headers.Authorization).toBe('Bearer test-way2api-key');
      expect(String(input)).toContain('/api/v1/rc/text-pdf');

      const body = JSON.parse(String(init?.body || '{}')) as { rc_number?: string };
      if (body.rc_number === 'DL01AB9999') {
        return new Response(
          JSON.stringify({
            status: 'PENDING',
            message: 'Registry verification in progress',
            order_id: 'ORD-PEND-1',
            charged: true,
          }),
          { status: 202, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response(
        JSON.stringify({
          status: 'SUCCESS',
          order_id: 'ORD-RC-1',
          charged: true,
          data: {
            result: {
              rc_number: 'MH12DE1433',
              rc_status: 'ACTIVE',
              owner_name: 'RAJESH KUMAR SHARMA',
              father_name: 'MAHESH SHARMA',
              maker_description: 'MARUTI SUZUKI INDIA LTD',
              maker_model: 'SWIFT VXI',
              fuel_type: 'PETROL',
              vehicle_category_description: 'Motor Car(LMV)',
              registration_date: '2021-06-15',
              registered_at: 'PUNE RTO',
              vehicle_chasi_number: 'MA3EJKD1S00987654',
              vehicle_engine_number: 'K12MN4567890',
              pdf_url: 'https://cdn.example.com/reports/rc.pdf',
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    // 1. SUCCESS -> masked preview ONLY (no raw owner/chassis/engine/pdf_url leak)
    const rcRes = await request(app)
      .post('/api/vehicle/search')
      .send({ registrationNumber: 'MH12DE1433' });

    expect(rcRes.status).toBe(200);
    expect(rcRes.body.found).toBe(true);
    expect(rcRes.body.preview.registrationNumber).toBe('MH12DE1433');
    expect(rcRes.body.preview.maskedOwnerName).not.toContain('RAJESH');
    expect(rcRes.body.preview.maskedChassis).not.toContain('00987654');
    expect(JSON.stringify(rcRes.body)).not.toContain('K12MN4567890');
    expect(JSON.stringify(rcRes.body)).not.toContain('https://cdn.example.com/reports/rc.pdf');
    expect(rcRes.body.preview.hasOfficialPdf).toBe(true);

    // 2. PENDING -> second identical call must be deduplicated without hitting upstream again
    const callsBeforePending = callCount;
    const pend1 = await request(app)
      .post('/api/vehicle/search')
      .send({ registrationNumber: 'DL01AB9999' });
    expect(pend1.status).toBe(200);
    expect(pend1.body.providerStatus).toBe('PENDING');
    expect(pend1.body.deduplicated).toBe(false);
    expect(callCount).toBe(callsBeforePending + 1);

    const pend2 = await request(app)
      .post('/api/vehicle/search')
      .send({ registrationNumber: 'DL01AB9999' });
    expect(pend2.status).toBe(200);
    expect(pend2.body.providerStatus).toBe('PENDING');
    expect(pend2.body.deduplicated).toBe(true);
    expect(callCount).toBe(callsBeforePending + 1); // Upstream NOT called a second time!
  });

  it('masks sensitive DL fields server-side and converts YYYY-MM-DD DOB to DD/MM/YYYY for Way2API', async () => {
    const app = createApp();

    setWay2ApiFetchForTesting(async (input, init) => {
      expect(String(input)).toContain('/api/v1/driving-license/text-pdf');
      const body = JSON.parse(String(init?.body || '{}')) as { dl_number?: string; dob?: string };
      expect(body.dl_number).toBe('MH1220210012345');
      expect(body.dob).toBe('15/08/1995');

      return new Response(
        JSON.stringify({
          status: 'SUCCESS',
          order_id: 'ORD-DL-1',
          charged: true,
          data: {
            result: {
              dl_number: 'MH1220210012345',
              current_status: 'ACTIVE',
              name: 'ANITA VERMA',
              father_or_husband_name: 'SURESH VERMA',
              ola_name: 'PUNE RTO',
              state: 'Maharashtra',
              cov_details: ['LMV', 'MCWG'],
              permanent_address: '123 SECRET STREET, PUNE',
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const dlRes = await request(app)
      .post('/api/dl/search')
      .send({ licenceNumber: 'MH12-20210012345', dob: '1995-08-15' });

    expect(dlRes.status).toBe(200);
    expect(dlRes.body.found).toBe(true);
    expect(dlRes.body.preview.maskedHolderName).not.toContain('ANITA');
    expect(JSON.stringify(dlRes.body)).not.toContain('SURESH VERMA');
    expect(JSON.stringify(dlRes.body)).not.toContain('123 SECRET STREET');
  });

  it('verifies Cashfree Production host, headers, and raw-body HMAC-SHA256 webhook signatures', async () => {
    let capturedUrl = '';
    let capturedHeaders: Record<string, string> = {};

    setCashfreeFetchForTesting(async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = (init?.headers || {}) as Record<string, string>;
      return new Response(
        JSON.stringify({
          cf_order_id: '99887766',
          order_id: 'VJCF_TEST_1',
          order_status: 'ACTIVE',
          order_amount: 40,
          order_currency: 'INR',
          payment_session_id: 'session_prod_abc123',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const order = await createCashfreeOrderRemote({
      order_id: 'VJCF_TEST_1',
      order_amount: 40,
      order_currency: 'INR',
      customer_details: {
        customer_id: 'cust_1',
        customer_email: 'user@example.com',
        customer_phone: '9876543210',
      },
      order_meta: { return_url: 'https://vahanjankari.example.com/payment-order' },
    });

    expect(capturedUrl).toBe('https://api.cashfree.com/pg/orders');
    expect(capturedHeaders['x-api-version']).toBe('2025-01-01');
    expect(capturedHeaders['x-client-id']).toBe('cf-prod-client-id-test');
    expect(capturedHeaders['x-client-secret']).toBe('cf-prod-client-secret-test');
    expect(order.payment_session_id).toBe('session_prod_abc123');

    // Webhook HMAC-SHA256 verification (valid, tampered, expired replay timestamp)
    const rawBody = JSON.stringify({ type: 'PAYMENT_SUCCESS_WEBHOOK', data: { order: { order_id: 'VJCF_TEST_1' } } });
    const nowTs = String(Date.now());
    const secret = 'cf-prod-client-secret-test';
    const validSig = crypto.createHmac('sha256', secret).update(`${nowTs}${rawBody}`).digest('base64');

    expect(
      verifyCashfreeWebhookSignature({ rawBody, signature: validSig, timestamp: nowTs, secretOverride: secret }).valid,
    ).toBe(true);

    expect(
      verifyCashfreeWebhookSignature({
        rawBody: `${rawBody} `,
        signature: validSig,
        timestamp: nowTs,
        secretOverride: secret,
      }).valid,
    ).toBe(false);

    const oldTs = String(Date.now() - 25 * 60 * 1000);
    const oldSig = crypto.createHmac('sha256', secret).update(`${oldTs}${rawBody}`).digest('base64');
    expect(
      verifyCashfreeWebhookSignature({ rawBody, signature: oldSig, timestamp: oldTs, secretOverride: secret }).valid,
    ).toBe(false);
  });

  it('validates private Storage file magic bytes and generates valid RC, DL, and Partner Receipt PDFs', async () => {
    // Valid PDF magic bytes
    const validPdfB64 = Buffer.from('%PDF-1.4\n%fake-pdf-body').toString('base64');
    const parsedPdf = parseAndValidateBase64DataUrl(`data:application/pdf;base64,${validPdfB64}`, 'aadhaar.pdf');
    expect(parsedPdf.mimeType).toBe('application/pdf');
    expect(parsedPdf.extension).toBe('pdf');

    // Spoofed MIME (plain text disguised as PNG) must fail
    const spoofB64 = Buffer.from('not-a-png-file').toString('base64');
    expect(() =>
      parseAndValidateBase64DataUrl(`data:image/png;base64,${spoofB64}`, 'fake.png'),
    ).toThrow(/does not match/);

    const objPath = buildStorageObjectPath('user-123', 'pan_front', 'pdf');
    expect(objPath).toMatch(/^user-123\/pan_front_.*\.pdf$/);

    // Real PDF generation checks (%PDF- signature)
    const rcPdf = await generateVerificationPdfBytes({
      reportId: 'RPT-RC-1',
      orderId: 'VJ-1001',
      serviceType: 'vehicle',
      queryNumber: 'MH12DE1433',
      mode: 'production',
      utr: 'CFPAY123456',
      reportData: { registrationNumber: 'MH12DE1433', ownerName: 'Test Owner', manufacturer: 'Maruti' },
    });
    expect(Buffer.from(rcPdf).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const dlPdf = await generateVerificationPdfBytes({
      reportId: 'RPT-DL-1',
      orderId: 'VJ-1002',
      serviceType: 'dl',
      queryNumber: 'MH1220210012345',
      mode: 'production',
      reportData: { licenceNumber: 'MH1220210012345', holderName: 'Test Holder', status: 'ACTIVE' },
    });
    expect(Buffer.from(dlPdf).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const receiptPdf = await generatePartnerReceiptPdfBytes({
      paymentId: 'RCPT-1',
      applicationRef: 'VJAPP-1',
      fullName: 'Dealer Owner',
      amount: 255,
      paymentTypeLabel: 'Partner Lifetime Onboarding',
      paymentMethod: 'Cashfree UPI',
      transactionId: 'CF999',
      status: 'PAID',
    });
    expect(Buffer.from(receiptPdf).subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('serves production frontend dist and SPA fallback without intercepting /api/* routes', async () => {
    const fs = await import('fs');
    const os = await import('os');
    const path = await import('path');

    const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), 'vj-dist-test-'));
    try {
      fs.writeFileSync(
        path.join(tmpDist, 'index.html'),
        '<!doctype html><html><body><div id="root">VahanJankari SPA</div></body></html>',
      );
      fs.mkdirSync(path.join(tmpDist, 'assets'));
      fs.writeFileSync(path.join(tmpDist, 'assets', 'app.js'), 'console.log("ok");');

      const app = createApp({ staticDir: tmpDist });

      const rootRes = await request(app).get('/');
      expect(rootRes.status).toBe(200);
      expect(rootRes.headers['content-type']).toContain('text/html');
      expect(rootRes.text).toContain('VahanJankari SPA');

      const spaRouteRes = await request(app).get('/vehicle-check');
      expect(spaRouteRes.status).toBe(200);
      expect(spaRouteRes.headers['content-type']).toContain('text/html');
      expect(spaRouteRes.text).toContain('VahanJankari SPA');

      const partnerRouteRes = await request(app).get('/partner/dashboard');
      expect(partnerRouteRes.status).toBe(200);
      expect(partnerRouteRes.text).toContain('VahanJankari SPA');

      const assetRes = await request(app).get('/assets/app.js');
      expect(assetRes.status).toBe(200);
      expect(assetRes.text).toContain('console.log("ok")');

      // /api/* must NEVER fall back to index.html
      const healthRes = await request(app).get('/api/health');
      expect(healthRes.status).toBe(200);
      expect(healthRes.headers['content-type']).toContain('application/json');

      const missingApiRes = await request(app).get('/api/nonexistent-endpoint');
      expect(missingApiRes.status).toBe(404);
      expect(missingApiRes.headers['content-type']).toContain('application/json');
      expect(missingApiRes.body.error).toBe('API_ENDPOINT_NOT_FOUND');
    } finally {
      fs.rmSync(tmpDist, { recursive: true, force: true });
    }
  });
});

import crypto from 'crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { getEnvConfig, sanitizeCredentialValue } from '../src/config/env.js';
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
import { resetCheckQuotaMemoryForTesting } from '../src/services/checkQuotaService.js';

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
    resetCheckQuotaMemoryForTesting();
  });

  afterEach(() => {
    setAuthTokenVerifierForTesting(null);
    setWay2ApiFetchForTesting(null);
    setCashfreeFetchForTesting(null);
    resetCheckQuotaMemoryForTesting();
    restoreEnv();
  });

  it('serves /api/health, /api/openapi.json, /api/docs, /robots.txt, and /sitemap.xml without FASTag/eChallan', async () => {
    const app = createApp();

    const healthStart = Date.now();
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(Date.now() - healthStart).toBeLessThan(5_000);
    expect(['ok', 'degraded']).toContain(health.body.status);
    expect(health.body.services).toBeDefined();
    expect(health.body.database).toBeDefined();
    expect(health.body.supabase).toBeDefined();
    expect(health.body.cashfree).toBeDefined();
    expect(health.body.way2api).toBeDefined();
    expect(typeof health.body.defaultReportPrice).toBe('number');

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
    expect(rcRes.body.preview.registrationNumber).toBe('M********3');
    expect(rcRes.body.preview.registrationStatus).toBe('A****E');
    expect(rcRes.body.preview.registrationYear).toBe('****');
    expect(rcRes.body.preview.maskedOwnerName).toBe('R*****************A');
    expect(rcRes.body.preview.maskedChassis).toBe('M***************4');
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
    expect(dlRes.body.preview.licenceNumber).toBe('M*************5');
    expect(dlRes.body.preview.status).toBe('A****E');
    expect(dlRes.body.preview.maskedHolderName).toBe('A*********A');
    expect(dlRes.body.preview.issuingRto).toBe('P******O');
    expect(dlRes.body.preview.issuingState).toBe('M*********a');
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

  it('sanitizes quoted/whitespace-corrupted Cashfree credentials and detects sandbox or swapped keys without leaking secrets', async () => {
    // 1. Quotes + newlines + zero-width BOM stripped cleanly
    const quoted = sanitizeCredentialValue(' "\uFEFF1234567890abcdef \r\n" ');
    expect(quoted.sanitized).toBe('1234567890abcdef');
    expect(quoted.hadQuotes).toBe(true);
    expect(quoted.hadWhitespaceOrControl).toBe(true);
    expect(quoted.changed).toBe(true);

    // 2. Quoted env vars produce clean Production headers on real request
    process.env.CASHFREE_CLIENT_ID = '"1234567890123456"\n';
    process.env.CASHFREE_CLIENT_SECRET = "'cfsk_ma_prod_secretvalue1234567890' ";
    process.env.CASHFREE_API_VERSION = '"2025-01-01"';

    const cleanCfg = getEnvConfig();
    expect(cleanCfg.cashfree.clientId).toBe('1234567890123456');
    expect(cleanCfg.cashfree.clientSecret).toBe('cfsk_ma_prod_secretvalue1234567890');
    expect(cleanCfg.cashfree.apiVersion).toBe('2025-01-01');
    expect(cleanCfg.cashfree.hygiene.suspectedIssue).toBe('NONE');
    expect(cleanCfg.cashfree.hygiene.clientIdHadQuotes).toBe(true);
    expect(cleanCfg.cashfree.hygiene.clientSecretHadQuotes).toBe(true);
    expect(cleanCfg.cashfree.hygiene.clientIdFormat).toBe('PRODUCTION_PG_ID');
    expect(cleanCfg.cashfree.hygiene.clientSecretFormat).toBe('CFSK_MA_PROD');

    // 3. Sandbox prefix detection
    process.env.CASHFREE_CLIENT_ID = 'TEST101234567890';
    process.env.CASHFREE_CLIENT_SECRET = 'cfsk_ma_test_9999999999999999';
    expect(getEnvConfig().cashfree.hygiene.suspectedIssue).toBe('SANDBOX_CREDENTIALS_IN_PRODUCTION');

    // 4. Swapped client ID / secret detection
    process.env.CASHFREE_CLIENT_ID = 'cfsk_ma_prod_accidentally_in_id';
    process.env.CASHFREE_CLIENT_SECRET = '12345678901234';
    expect(getEnvConfig().cashfree.hygiene.suspectedIssue).toBe('CREDENTIALS_APPEAR_SWAPPED');
  });

  it('runs admin-only Cashfree Production auth probe and two-step diagnostic without exposing credentials', async () => {
    const app = createApp();
    process.env.CASHFREE_CLIENT_ID = '1122334455667788';
    process.env.CASHFREE_CLIENT_SECRET = 'cfsk_ma_prod_super_secret_do_not_leak_999';

    // Unauthenticated -> 401
    const unauth = await request(app).get('/api/admin/cashfree/auth-diagnostic');
    expect(unauth.status).toBe(401);

    setAuthTokenVerifierForTesting(async (token) => {
      if (token === 'user-token') {
        return {
          id: '00000000-0000-4000-8000-000000000001',
          uid: '00000000-0000-4000-8000-000000000001',
          email: 'customer@example.com',
          emailVerified: true,
          phoneNumber: '9876543210',
          displayName: 'Customer',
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

    // Non-admin -> 403
    const forbidden = await request(app)
      .get('/api/admin/cashfree/auth-diagnostic')
      .set('Authorization', 'Bearer user-token');
    expect(forbidden.status).toBe(403);

    // Case 1: Cashfree returns 401 authentication_error -> captures native x-request-id + x-amz-cf-id + body, never leaks secret
    let fetchCalls = 0;
    setCashfreeFetchForTesting(async (input, init) => {
      fetchCalls += 1;
      expect(String(input)).toBe('https://api.cashfree.com/pg/orders/VJ_AUTH_PROBE_NONEXISTENT');
      expect(init?.method).toBe('GET');
      const sentHeaders = (init?.headers || {}) as Record<string, string>;
      expect(sentHeaders['x-request-id']).toBeUndefined();
      expect(sentHeaders['x-api-version']).toBe('2025-01-01');
      return new Response(
        JSON.stringify({
          message: 'authentication Failed',
          code: 'request_failed',
          type: 'authentication_error',
        }),
        {
          status: 401,
          headers: {
            'Content-Type': 'application/json',
            'x-request-id': 'cf-req-401-trace-xyz',
            'x-amz-cf-id': 'amz-cf-trace-123',
          },
        },
      );
    });

    const probe401 = await request(app)
      .get('/api/admin/cashfree/auth-diagnostic')
      .set('Authorization', 'Bearer admin-token');
    expect(probe401.status).toBe(200);
    expect(probe401.body.apiHostname).toBe('api.cashfree.com');
    expect(probe401.body.hygiene.credentialSource).toBe('process.env');
    expect(probe401.body.authProbe.httpStatus).toBe(401);
    expect(probe401.body.authProbe.authenticated).toBe(false);
    expect(probe401.body.authProbe.classification).toBe('AUTHENTICATION_FAILED');
    expect(probe401.body.authProbe.cashfreeRequestId).toBe('cf-req-401-trace-xyz');
    expect(probe401.body.authProbe.cashfreeAmzCfId).toBe('amz-cf-trace-123');
    expect(probe401.body.authProbe.responseBody.type).toBe('authentication_error');
    expect(JSON.stringify(probe401.body)).not.toContain('cfsk_ma_prod_super_secret');
    expect(JSON.stringify(probe401.body)).not.toContain('1122334455667788');

    // Step B short-circuits when Step A fails with 401 (only 1 GET call, no POST /orders)
    fetchCalls = 0;
    const diag401 = await request(app)
      .post('/api/admin/cashfree/diagnostic-create-order')
      .set('Authorization', 'Bearer admin-token')
      .send({});
    expect(diag401.status).toBe(200);
    expect(fetchCalls).toBe(1);
    expect(diag401.body.result).toBe('AUTHENTICATION_FAILED');
    expect(diag401.body.authenticated).toBe(false);
    expect(diag401.body.cashfreeRequestId).toBe('cf-req-401-trace-xyz');

    // Case 2: Step A returns 404 (auth verified) -> Step B creates ₹1 order and verifies payment_session_id
    const methodsCalled: string[] = [];
    setCashfreeFetchForTesting(async (input, init) => {
      const method = String(init?.method || 'GET');
      methodsCalled.push(`${method} ${String(input)}`);
      if (method === 'GET') {
        return new Response(
          JSON.stringify({
            message: 'Order does not exist',
            code: 'order_not_found',
            type: 'invalid_request_error',
          }),
          {
            status: 404,
            headers: { 'Content-Type': 'application/json', 'x-request-id': 'cf-req-probe-404' },
          },
        );
      }
      const parsedBody = JSON.parse(String(init?.body || '{}')) as { order_amount: number; order_currency: string };
      expect(parsedBody.order_amount).toBe(1);
      expect(parsedBody.order_currency).toBe('INR');
      return new Response(
        JSON.stringify({
          cf_order_id: '777888999',
          order_id: 'VJDIAG_TEST',
          order_status: 'ACTIVE',
          order_amount: 1,
          order_currency: 'INR',
          payment_session_id: 'session_live_prod_secret_token',
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'x-request-id': 'cf-req-post-200' },
        },
      );
    });

    const diagSuccess = await request(app)
      .post('/api/admin/cashfree/diagnostic-create-order')
      .set('Authorization', 'Bearer admin-token')
      .send({});
    expect(diagSuccess.status).toBe(200);
    expect(methodsCalled).toEqual([
      'GET https://api.cashfree.com/pg/orders/VJ_AUTH_PROBE_NONEXISTENT',
      'POST https://api.cashfree.com/pg/orders',
    ]);
    expect(diagSuccess.body.result).toBe('AUTHENTICATION_SUCCESS');
    expect(diagSuccess.body.authenticated).toBe(true);
    expect(diagSuccess.body.hasPaymentSessionId).toBe(true);
    expect(diagSuccess.body.cashfreeRequestId).toBe('cf-req-post-200');
    // Payment session token itself is NOT echoed in diagnostic payload; only boolean flag is returned
    expect(JSON.stringify(diagSuccess.body)).not.toContain('session_live_prod_secret_token');
    expect(JSON.stringify(diagSuccess.body)).not.toContain('cfsk_ma_prod_super_secret');
  });

  it('serves canonical https://vahanjankari.com sitemap.xml, strict robots.txt, SSR SEO metadata per route, and all brand favicons', async () => {
    const fs = await import('fs');
    const path = await import('path');

    const publicDir = path.resolve(process.cwd(), 'public');
    const rootIndexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');

    // Verify all 7 required favicon assets + site.webmanifest exist on disk
    const requiredAssets = [
      'favicon.ico',
      'favicon.svg',
      'favicon-16x16.png',
      'favicon-32x32.png',
      'apple-touch-icon.png',
      'android-chrome-192x192.png',
      'android-chrome-512x512.png',
      'site.webmanifest',
    ];
    for (const file of requiredAssets) {
      const fullPath = path.join(publicDir, file);
      expect(fs.existsSync(fullPath), `Missing public/${file}`).toBe(true);
      expect(fs.statSync(fullPath).size).toBeGreaterThan(100);
    }

    // Verify manifest JSON structure
    const manifest = JSON.parse(fs.readFileSync(path.join(publicDir, 'site.webmanifest'), 'utf8')) as {
      name: string;
      short_name: string;
      theme_color: string;
      background_color: string;
      display: string;
      icons: Array<{ src: string; sizes: string; type: string }>;
    };
    expect(manifest.name).toBe('VahanJankari');
    expect(manifest.short_name).toBe('VahanJankari');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));

    // Verify index.html has all favicon links and no duplicate icon refs
    expect(rootIndexHtml).toContain('href="/favicon.ico"');
    expect(rootIndexHtml).toContain('href="/favicon.svg"');
    expect(rootIndexHtml).toContain('href="/favicon-32x32.png"');
    expect(rootIndexHtml).toContain('href="/favicon-16x16.png"');
    expect(rootIndexHtml).toContain('href="/apple-touch-icon.png"');
    expect(rootIndexHtml).toContain('href="/site.webmanifest"');
    expect(rootIndexHtml).toContain('name="theme-color" content="#142B4A"');

    // Test robots.txt & sitemap.xml
    const app = createApp();
    const robotsRes = await request(app).get('/robots.txt');
    expect(robotsRes.status).toBe(200);
    expect(robotsRes.headers['content-type']).toContain('text/plain');
    expect(robotsRes.text).toContain('Allow: /');
    expect(robotsRes.text).toContain('Allow: /blog/');
    expect(robotsRes.text).toContain('Allow: /legal/');
    expect(robotsRes.text).toContain('Allow: /partners');
    expect(robotsRes.text).toContain('Allow: /partner/terms');
    expect(robotsRes.text).toContain('Allow: /partner/privacy');
    // Private workspace & backend paths remain disallowed
    expect(robotsRes.text).toContain('Disallow: /admin');
    expect(robotsRes.text).toContain('Disallow: /dashboard');
    expect(robotsRes.text).toContain('Disallow: /payment');
    expect(robotsRes.text).toContain('Disallow: /partner/dashboard');
    expect(robotsRes.text).toContain('Disallow: /api/');
    // Login/status/register must be crawlable so Googlebot honors their noindex directives
    expect(robotsRes.text).not.toContain('Disallow: /partner/login');
    expect(robotsRes.text).not.toContain('Disallow: /partner/status');
    expect(robotsRes.text).not.toContain('Disallow: /partner/register');
    expect(robotsRes.text).toContain('Sitemap: https://vahanjankari.com/sitemap.xml');

    const sitemapRes = await request(app).get('/sitemap.xml');
    expect(sitemapRes.status).toBe(200);
    expect(sitemapRes.headers['content-type']).toContain('application/xml');
    expect(sitemapRes.text).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(sitemapRes.text).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(sitemapRes.text).toContain('</urlset>');
    const locs = Array.from(sitemapRes.text.matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) => m[1]);
    // Exactly 28 valid, unique URLs
    expect(locs.length).toBe(28);
    expect(new Set(locs).size).toBe(28);
    // Strict XML tag balance & URL validation
    expect((sitemapRes.text.match(/<url>/g) || []).length).toBe(28);
    expect((sitemapRes.text.match(/<\/url>/g) || []).length).toBe(28);
    expect((sitemapRes.text.match(/<lastmod>/g) || []).length).toBe(28);
    expect((sitemapRes.text.match(/<changefreq>/g) || []).length).toBe(28);
    expect((sitemapRes.text.match(/<priority>/g) || []).length).toBe(28);
    // All URLs parse cleanly, use canonical https://vahanjankari.com origin, and have no double protocol or malformed path
    for (const loc of locs) {
      const parsed = new URL(loc);
      expect(parsed.origin).toBe('https://vahanjankari.com');
      expect((loc.match(/https?:\/\//gi) || []).length).toBe(1);
      expect(parsed.pathname).not.toContain('//');
    }
    expect(sitemapRes.text).not.toContain('https://vahanjankari.com/https://vahanjankari.com');
    // Core public routes + required legal & blog articles present
    expect(locs).toContain('https://vahanjankari.com/');
    expect(locs).toContain('https://vahanjankari.com/vehicle-check');
    expect(locs).toContain('https://vahanjankari.com/driving-licence');
    expect(locs).toContain('https://vahanjankari.com/rc-verification-online');
    expect(locs).toContain('https://vahanjankari.com/driving-licence-verification');
    expect(locs).toContain('https://vahanjankari.com/vehicle-information');
    expect(locs).toContain('https://vahanjankari.com/rto-code-list-india');
    expect(locs).toContain('https://vahanjankari.com/rc-status-check-guide');
    expect(locs).toContain('https://vahanjankari.com/dl-status-check-guide');
    expect(locs).toContain('https://vahanjankari.com/vehicle-registration-information');
    expect(locs).toContain('https://vahanjankari.com/legal/privacy');
    expect(locs).toContain('https://vahanjankari.com/legal/refund');
    expect(locs).toContain('https://vahanjankari.com/partner/terms');
    expect(locs).toContain('https://vahanjankari.com/partner/privacy');
    expect(locs).toContain('https://vahanjankari.com/blog');
    expect(locs).toContain('https://vahanjankari.com/blog/how-to-check-vehicle-registration-status-india');
    expect(locs).toContain('https://vahanjankari.com/blog/how-to-download-rc-online-india');
    expect(locs).toContain('https://vahanjankari.com/blog/how-to-verify-rc-before-buying-used-car-india');
    expect(locs).toContain('https://vahanjankari.com/blog/check-driving-licence-validity-cov-classes-india');
    expect(locs).toContain('https://vahanjankari.com/blog/difference-between-rc-and-driving-licence-india');
    // Private routes never included in sitemap
    expect(sitemapRes.text).not.toContain('/admin');
    expect(sitemapRes.text).not.toContain('/dashboard');
    expect(sitemapRes.text).not.toContain('/payment');
    expect(sitemapRes.text).not.toContain('/partner/dashboard');
    expect(sitemapRes.text).not.toContain('/partner/login');
    expect(sitemapRes.text).not.toContain('/partner/status');
    expect(sitemapRes.text).not.toContain('/partner/register');

    // /api/* emits X-Robots-Tag: noindex, nofollow
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.headers['x-robots-tag']).toBe('noindex, nofollow');

    // Verify SSR HTML SEO injection on public, blog, and private routes
    const { injectSeoIntoHtml } = await import('../src/utils/seoRenderer.js');

    const homeHtml = await injectSeoIntoHtml(rootIndexHtml, '/');
    expect(homeHtml).toContain('<title>VahanJankari – RC Verification &amp; Driving Licence Check India</title>');
    expect(homeHtml).toContain('<link rel="canonical" href="https://vahanjankari.com/" />');
    expect(homeHtml).toContain('"@type":"Organization"');
    expect(homeHtml).toContain('"@type":"WebSite"');

    const rcHtml = await injectSeoIntoHtml(rootIndexHtml, '/vehicle-check');
    expect(rcHtml).toContain('<title>RC Download &amp; Vehicle Registration Check Online | VahanJankari</title>');
    expect(rcHtml).toContain('<link rel="canonical" href="https://vahanjankari.com/vehicle-check" />');
    expect(rcHtml).toContain('"@type":"BreadcrumbList"');

    const blogHtml = await injectSeoIntoHtml(rootIndexHtml, '/blog/how-to-download-rc-online-india');
    expect(blogHtml).toContain('How to Download RC Online in India');
    expect(blogHtml).toContain('<link rel="canonical" href="https://vahanjankari.com/blog/how-to-download-rc-online-india" />');
    expect(blogHtml).toContain('"@type":"BlogPosting"');
    expect(blogHtml).toContain('"@type":"FAQPage"');

    const adminHtml = await injectSeoIntoHtml(rootIndexHtml, '/admin');
    expect(adminHtml).toContain('<meta name="robots" content="noindex, nofollow, noarchive" />');

    const paymentHtml = await injectSeoIntoHtml(rootIndexHtml, '/payment/VJ-ORD-123');
    expect(paymentHtml).toContain('<meta name="robots" content="noindex, nofollow, noarchive" />');

    // Verify live Express SPA handler emits matching X-Robots-Tag + canonical HTML
    const os = await import('os');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vj-seo-static-'));
    try {
      fs.writeFileSync(path.join(tmpDir, 'index.html'), rootIndexHtml, 'utf8');
      const ssrApp = createApp({ staticDir: tmpDir });

      for (const noindexPath of ['/partner/login', '/partner/status', '/partner/register']) {
        const res = await request(ssrApp).get(noindexPath);
        expect(res.status).toBe(200);
        expect(res.headers['x-robots-tag']).toBe('noindex, nofollow, noarchive');
        expect(res.text).toContain('<meta name="robots" content="noindex, nofollow, noarchive" />');
      }

      const publicPaths = [
        '/blog/how-to-check-vehicle-registration-status-india',
        '/blog/how-to-download-rc-online-india',
        '/blog/how-to-verify-rc-before-buying-used-car-india',
        '/blog/check-driving-licence-validity-cov-classes-india',
        '/blog/difference-between-rc-and-driving-licence-india',
        '/legal/privacy',
        '/legal/refund',
        '/partner/terms',
        '/partner/privacy',
      ];
      for (const pubPath of publicPaths) {
        const res = await request(ssrApp).get(pubPath);
        expect(res.status).toBe(200);
        expect(res.headers['x-robots-tag']).toBeUndefined();
        expect(res.text).toContain('<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />');
        expect(res.text).toContain(`<link rel="canonical" href="https://vahanjankari.com${pubPath}" />`);
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('normalizes malformed homepage canonical URLs in sitemap.xml to https://vahanjankari.com/ without changing the other 27 URLs', async () => {
    const { vi } = await import('vitest');
    const portalRepo = await import('../src/repositories/portalRepository.js');
    const { DEFAULT_SEO_PAGES } = await import('../../shared/seoConfig.js');
    const app = createApp();

    const baselineRes = await request(app).get('/sitemap.xml');
    expect(baselineRes.status).toBe(200);
    const baselineLocs = Array.from(baselineRes.text.matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) => m[1]);
    expect(baselineLocs.length).toBe(28);
    expect(baselineLocs[0]).toBe('https://vahanjankari.com/');

    const malformedCases = [
      { path: '/', canonicalPath: '/https://vahanjankari.com/' },
      { path: '/', canonicalPath: 'https://vahanjankari.com' },
      { path: '/', canonicalPath: 'https://vahanjankari.com/' },
      { path: '/', canonicalPath: '/https://vahanjankari.com' },
      { path: 'https://vahanjankari.com/', canonicalPath: 'https://vahanjankari.com/' },
      { path: 'https://vahanjankari.com/https://vahanjankari.com', canonicalPath: 'https://vahanjankari.com/https://vahanjankari.com' },
    ];

    const os = await import('os');
    const fs = await import('fs');
    const path = await import('path');
    const rootIndexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vj-home-canon-'));
    try {
      fs.writeFileSync(path.join(tmpDir, 'index.html'), rootIndexHtml, 'utf8');
      const prodApp = createApp({ staticDir: tmpDir });

      for (const tc of malformedCases) {
        const basePages = Object.fromEntries(DEFAULT_SEO_PAGES.map((p) => [p.pageKey, { ...p }]));
        basePages.home = { ...basePages.home, path: tc.path, canonicalPath: tc.canonicalPath };
        const spy = vi.spyOn(portalRepo, 'getSeoPagesRepo').mockResolvedValue(basePages);
        try {
          const res = await request(prodApp).get('/sitemap.xml');
          expect(res.status).toBe(200);
          expect(res.text).not.toContain('https://vahanjankari.com/https://vahanjankari.com');
          const locs = Array.from(res.text.matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) => m[1]);
          expect(locs.length).toBe(28);
          expect(new Set(locs).size).toBe(28);
          expect(locs).toEqual(baselineLocs);
          // Preserve homepage changefreq and priority
          const firstUrlBlock = res.text.match(/<url>[\s\S]*?<\/url>/)?.[0] || '';
          expect(firstUrlBlock).toContain('<loc>https://vahanjankari.com/</loc>');
          expect(firstUrlBlock).toContain('<changefreq>daily</changefreq>');
          expect(firstUrlBlock).toContain('<priority>1.0</priority>');

          // Verify SSR homepage HTML canonical & og:url also stay clean
          const homeRes = await request(prodApp).get('/');
          expect(homeRes.status).toBe(200);
          expect(homeRes.text).toContain('<link rel="canonical" href="https://vahanjankari.com/" />');
          expect(homeRes.text).toContain('<meta property="og:url" content="https://vahanjankari.com/" />');
          expect(homeRes.text).not.toContain('https://vahanjankari.com/https://vahanjankari.com');
        } finally {
          spy.mockRestore();
        }
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('serves /legal/about and /legal/contact with indexable SSR SEO and 301-redirects alias routes', async () => {
    const os = await import('os');
    const fs = await import('fs');
    const path = await import('path');
    const rootIndexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vj-about-contact-'));
    try {
      fs.writeFileSync(path.join(tmpDir, 'index.html'), rootIndexHtml, 'utf8');
      const prodApp = createApp({ staticDir: tmpDir });

      // Canonical pages return HTTP 200, indexable SSR metadata, self-canonical, and JSON-LD
      for (const item of [
        {
          route: '/legal/about',
          title: 'About Us | VahanJankari India',
        },
        {
          route: '/legal/contact',
          title: 'Contact Us &amp; Grievance Officer | VahanJankari',
        },
      ]) {
        const res = await request(prodApp).get(item.route);
        expect(res.status).toBe(200);
        expect(res.headers['x-robots-tag']).toBeUndefined();
        expect(res.text).toContain(`<title>${item.title}</title>`);
        expect(res.text).toContain(
          '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />',
        );
        expect(res.text).toContain(`<link rel="canonical" href="https://vahanjankari.com${item.route}" />`);
        expect(res.text).toContain(`<meta property="og:url" content="https://vahanjankari.com${item.route}" />`);
        expect(res.text).toContain('"@type":"WebPage"');
        expect(res.text).toContain('"@type":"BreadcrumbList"');
        expect(res.text).not.toMatch(/noindex/i);
      }

      // Alias routes permanently redirect (HTTP 301) instead of returning soft-404 HTTP 200
      for (const [alias, target] of [
        ['/about', '/legal/about'],
        ['/about-us', '/legal/about'],
        ['/contact', '/legal/contact'],
        ['/contact-us', '/legal/contact'],
      ]) {
        const res = await request(prodApp).get(alias).redirects(0);
        expect(res.status).toBe(301);
        expect(res.headers.location).toBe(target);
      }

      // Both URLs present in sitemap.xml
      const sitemapRes = await request(prodApp).get('/sitemap.xml');
      expect(sitemapRes.status).toBe(200);
      expect(sitemapRes.text).toContain('<loc>https://vahanjankari.com/legal/about</loc>');
      expect(sitemapRes.text).toContain('<loc>https://vahanjankari.com/legal/contact</loc>');

      // Footer contains crawlable internal links
      const footerSource = fs.readFileSync(
        path.resolve(process.cwd(), 'src/components/LayoutChrome.tsx'),
        'utf8',
      );
      expect(footerSource).toContain('to="/legal/about"');
      expect(footerSource).toContain('to="/legal/contact"');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

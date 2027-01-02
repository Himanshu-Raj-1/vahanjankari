import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import {
  buildDlPreview,
  buildVehiclePreview,
  maskComplianceStatus,
  maskDateFully,
  maskEmailAddress,
  maskKeepFirstLast,
  maskPhoneNumber,
  setWay2ApiFetchForTesting,
} from '../src/integrations/way2api.js';
import { setAuthTokenVerifierForTesting } from '../src/middleware/auth.js';
import { resetCheckQuotaMemoryForTesting } from '../src/services/checkQuotaService.js';

function makeRcSuccessResponse(rcNumber: string, owner = 'RAHUL KUMAR') {
  return new Response(
    JSON.stringify({
      status: 'SUCCESS',
      order_id: `ORD-RC-${rcNumber}`,
      charged: true,
      data: {
        result: {
          rc_number: rcNumber,
          rc_status: 'ACTIVE',
          owner_name: owner,
          maker_description: 'MARUTI SUZUKI',
          maker_model: 'BALENO',
          fuel_type: 'PETROL',
          vehicle_category_description: 'LMV',
          registration_date: '2022-04-12',
          registered_at: 'PATNA BIHAR',
          insurance_upto: '2027-05-01',
          pucc_upto: '2026-12-31',
          vehicle_chasi_number: 'MA3ABCDE123456789',
          vehicle_engine_number: 'ENG987654321',
          pdf_url: 'https://cdn.example.com/rc.pdf',
        },
      },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

function makeDlSuccessResponse(dlNumber: string, holder = 'RAHUL KUMAR') {
  return new Response(
    JSON.stringify({
      status: 'SUCCESS',
      order_id: `ORD-DL-${dlNumber}`,
      charged: true,
      data: {
        result: {
          dl_number: dlNumber,
          current_status: 'ACTIVE',
          name: holder,
          ola_name: 'PATNA BIHAR',
          state: 'Bihar',
          cov_details: ['LMV', 'MCWG'],
          dob: '15/08/1995',
          permanent_address: '123 PRIVATE ROAD PATNA',
        },
      },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

describe('Complete Masking & Shared Free Check Limit Suite', () => {
  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    process.env.WAY2API_API_KEY = 'test-way2api-key';
    resetCheckQuotaMemoryForTesting();
    setAuthTokenVerifierForTesting(async (token) => {
      if (token === 'user-a') {
        return {
          id: '11111111-1111-4111-8111-111111111111',
          uid: '11111111-1111-4111-8111-111111111111',
          email: 'usera@example.com',
          emailVerified: true,
          phoneNumber: '9876543210',
          displayName: 'User A',
          isAdmin: false,
          role: 'user',
        };
      }
      if (token === 'user-b') {
        return {
          id: '22222222-2222-4222-8222-222222222222',
          uid: '22222222-2222-4222-8222-222222222222',
          email: 'userb@example.com',
          emailVerified: true,
          phoneNumber: '9876543211',
          displayName: 'User B',
          isAdmin: false,
          role: 'user',
        };
      }
      return null;
    });
  });

  afterEach(() => {
    setWay2ApiFetchForTesting(null);
    setAuthTokenVerifierForTesting(null);
    resetCheckQuotaMemoryForTesting();
  });

  it('masks all text, alphanumeric, dates, phone numbers, and emails according to strict rules', () => {
    expect(maskKeepFirstLast('BR01AB1234')).toBe('B********4');
    expect(maskKeepFirstLast('MH1234567895')).toBe('M**********5');
    expect(maskKeepFirstLast('RAHUL KUMAR')).toBe('R*********R');
    expect(maskKeepFirstLast('PATNA BIHAR')).toBe('P*********R');
    expect(maskKeepFirstLast('A')).toBe('*');
    expect(maskKeepFirstLast('AB')).toBe('A*');
    expect(maskKeepFirstLast('Not Available')).toBe('Not Available');
    expect(maskDateFully('15/08/1995')).toBe('**/**/****');
    expect(maskPhoneNumber('9876543210')).toBe('********10');
    expect(maskEmailAddress('rahul.kumar@example.com')).toBe('r***@***.***');
    expect(maskComplianceStatus('Valid Upto 2027-05-01')).toBe('V***d U**o **/**/****');

    const rcPreview = buildVehiclePreview({
      registrationNumber: 'BR01AB1234',
      registrationStatus: 'ACTIVE',
      manufacturer: 'TATA',
      model: 'NEXON',
      fuelType: 'PETROL',
      vehicleClass: 'LMV',
      registrationDate: '2022-04-12',
      rtoName: 'PATNA BIHAR',
      rtoState: 'Bihar',
      insuranceStatus: 'Valid Upto 2027-05-01',
      insuranceProvider: 'ICICI',
      insurancePolicyNumber: 'POL123456',
      insuranceValidUpto: '2027-05-01',
      pucStatus: 'Valid Upto 2026-12-31',
      pucNumber: 'PUC123',
      pucValidUpto: '2026-12-31',
      fitnessValidUpto: '2037-04-11',
      roadTaxStatus: 'PAID',
      roadTaxValidUpto: '2037-04-11',
      ownerName: 'RAHUL KUMAR',
      fatherName: 'RAM KUMAR',
      ownershipSerial: '1',
      presentAddress: 'SECRET ADDRESS',
      permanentAddress: 'SECRET ADDRESS',
      financier: 'HDFC BANK',
      chassisNumber: 'MA3ABCDE123456789',
      engineNumber: 'ENG987654321',
      normsType: 'BS6',
      vehicleColor: 'WHITE',
      manufacturingDate: '04/2022',
      seatingCapacity: '5',
      cubicCapacity: '1199',
      providerPdfUrl: 'https://cdn.example.com/secret.pdf',
      providerRequestId: 'REQ-1',
      providerCharged: true,
      dataSource: 'Test',
    });

    expect(rcPreview.registrationNumber).toBe('B********4');
    expect(rcPreview.registrationStatus).toBe('A****E');
    expect(rcPreview.manufacturer).toBe('T**A');
    expect(rcPreview.model).toBe('N***N');
    expect(rcPreview.fuelType).toBe('P****L');
    expect(rcPreview.vehicleClass).toBe('L*V');
    expect(rcPreview.registrationYear).toBe('****');
    expect(rcPreview.rtoName).toBe('P*********R');
    expect(rcPreview.insuranceStatus).toBe('V***d U**o **/**/****');
    expect(rcPreview.pucStatus).toBe('V***d U**o **/**/****');
    expect(rcPreview.maskedOwnerName).toBe('R*********R');
    expect(rcPreview.maskedChassis).toBe('M***************9');
    expect(JSON.stringify(rcPreview)).not.toContain('ENG987654321');
    expect(JSON.stringify(rcPreview)).not.toContain('SECRET ADDRESS');
    expect(JSON.stringify(rcPreview)).not.toContain('secret.pdf');
    expect(JSON.stringify(rcPreview)).not.toContain('2027-05-01');

    const dlPreview = buildDlPreview({
      licenceNumber: 'MH1234567895',
      status: 'ACTIVE',
      holderName: 'RAHUL KUMAR',
      fatherOrHusbandName: 'RAM KUMAR',
      dateOfBirth: '15/08/1995',
      bloodGroup: 'O+',
      issuingRto: 'PATNA BIHAR',
      issuingState: 'BIHAR',
      issueDate: '01/01/2018',
      nonTransportValidFrom: '01/01/2018',
      nonTransportValidUpto: '01/01/2038',
      transportValidFrom: 'Not Applicable',
      transportValidUpto: 'Not Applicable',
      vehicleClasses: 'LMV, MCWG',
      endorsements: 'None',
      addressCityState: 'SECRET',
      permanentAddress: 'SECRET',
      providerPdfUrl: '',
      providerRequestId: 'REQ-DL-1',
      providerCharged: true,
      dataSource: 'Test',
    });

    expect(dlPreview.licenceNumber).toBe('M**********5');
    expect(dlPreview.status).toBe('A****E');
    expect(dlPreview.maskedHolderName).toBe('R*********R');
    expect(dlPreview.issuingRto).toBe('P*********R');
    expect(dlPreview.issuingState).toBe('B***R');
    expect(dlPreview.vehicleClasses).toBe('L*******G');
    expect(dlPreview.validityStatus).toBe('A****E');
    expect(JSON.stringify(dlPreview)).not.toContain('15/08/1995');
    expect(JSON.stringify(dlPreview)).not.toContain('SECRET');
  });

  it('allows guest 2 shared checks (RC + DL), blocks 3rd before Way2API, and resists cookie clearing via fingerprint', async () => {
    const app = createApp();
    let upstreamCalls = 0;

    setWay2ApiFetchForTesting(async (input) => {
      upstreamCalls += 1;
      const url = String(input);
      if (url.includes('/rc/')) return makeRcSuccessResponse('BR01AB1234');
      return makeDlSuccessResponse('BR0120200012345');
    });

    // Check 1: Guest RC
    const res1 = await request(app)
      .post('/api/vehicle/search')
      .set('X-Forwarded-For', '10.20.30.40')
      .set('User-Agent', 'TestBrowser/1.0')
      .send({ registrationNumber: 'BR01AB1234' });
    expect(res1.status).toBe(200);
    expect(res1.body.found).toBe(true);
    expect(res1.body.quota.guestUsed).toBe(1);
    expect(res1.body.quota.guestRemaining).toBe(1);
    const cookieHeader = res1.headers['set-cookie'];
    expect(cookieHeader).toBeDefined();

    // Check 2: Guest DL (using cookie)
    const res2 = await request(app)
      .post('/api/dl/search')
      .set('X-Forwarded-For', '10.20.30.40')
      .set('User-Agent', 'TestBrowser/1.0')
      .set('Cookie', cookieHeader)
      .send({ licenceNumber: 'BR0120200012345', dob: '1995-08-15' });
    expect(res2.status).toBe(200);
    expect(res2.body.found).toBe(true);
    expect(res2.body.quota.guestUsed).toBe(2);
    expect(res2.body.quota.guestRemaining).toBe(0);

    // Check 3: Guest blocked (no Way2API call!)
    const callsBeforeBlock = upstreamCalls;
    const res3 = await request(app)
      .post('/api/vehicle/search')
      .set('X-Forwarded-For', '10.20.30.40')
      .set('User-Agent', 'TestBrowser/1.0')
      .set('Cookie', cookieHeader)
      .send({ registrationNumber: 'MH12DE1433' });
    expect(res3.status).toBe(403);
    expect(res3.body.code).toBe('GUEST_FREE_LIMIT_REACHED');
    expect(res3.body.preview).toBeUndefined();
    expect(upstreamCalls).toBe(callsBeforeBlock);

    // Check 4: Guest clears cookie on same IP/UA -> STILL blocked via hashed fingerprint!
    const resClearCookie = await request(app)
      .post('/api/vehicle/search')
      .set('X-Forwarded-For', '10.20.30.40')
      .set('User-Agent', 'TestBrowser/1.0')
      .send({ registrationNumber: 'MH12DE1433' });
    expect(resClearCookie.status).toBe(403);
    expect(resClearCookie.body.code).toBe('GUEST_FREE_LIMIT_REACHED');
    expect(upstreamCalls).toBe(callsBeforeBlock);
  });

  it('allows guest -> login 1 additional free check, then enforces ₹40 payment on 2nd check across logout/login and devices', async () => {
    const app = createApp();
    let upstreamCalls = 0;

    setWay2ApiFetchForTesting(async (input) => {
      upstreamCalls += 1;
      const url = String(input);
      if (url.includes('/rc/')) return makeRcSuccessResponse(`BR01AB000${upstreamCalls}`);
      return makeDlSuccessResponse(`BR012020001234${upstreamCalls}`);
    });

    // Guest consumes both free checks
    const g1 = await request(app)
      .post('/api/dl/search')
      .set('X-Forwarded-For', '10.50.60.70')
      .set('User-Agent', 'MobileSafari/17')
      .send({ licenceNumber: 'BR0120200012345', dob: '1995-08-15' });
    expect(g1.status).toBe(200);
    const cookie = g1.headers['set-cookie'];

    const g2 = await request(app)
      .post('/api/vehicle/search')
      .set('X-Forwarded-For', '10.50.60.70')
      .set('User-Agent', 'MobileSafari/17')
      .set('Cookie', cookie)
      .send({ registrationNumber: 'BR01AB1234' });
    expect(g2.status).toBe(200);

    // Guest 3rd blocked
    const g3 = await request(app)
      .post('/api/vehicle/search')
      .set('X-Forwarded-For', '10.50.60.70')
      .set('User-Agent', 'MobileSafari/17')
      .set('Cookie', cookie)
      .send({ registrationNumber: 'DL01AB1234' });
    expect(g3.status).toBe(403);

    // User logs in -> gets EXACTLY 1 additional free check
    const u1 = await request(app)
      .post('/api/vehicle/search')
      .set('Authorization', 'Bearer user-a')
      .set('X-Forwarded-For', '10.50.60.70')
      .set('User-Agent', 'MobileSafari/17')
      .set('Cookie', cookie)
      .send({ registrationNumber: 'DL01AB1234' });
    expect(u1.status).toBe(200);
    expect(u1.body.found).toBe(true);
    expect(u1.body.quota.userUsed).toBe(1);
    expect(u1.body.quota.userRemaining).toBe(0);
    expect(u1.body.quota.requiresPayment).toBe(true);

    // 2nd logged-in check (different IP, different browser, no cookies — simulates logout/login/device switch)
    const callsBeforePaid = upstreamCalls;
    const u2 = await request(app)
      .post('/api/dl/search')
      .set('Authorization', 'Bearer user-a')
      .set('X-Forwarded-For', '198.51.100.88')
      .set('User-Agent', 'DesktopChrome/120')
      .send({ licenceNumber: 'MH1220210012345', dob: '1992-01-01' });
    expect(u2.status).toBe(402);
    expect(u2.body.code).toBe('USER_FREE_LIMIT_REACHED');
    expect(u2.body.message).toContain('Pay ₹40');
    expect(u2.body.preview).toBeUndefined();
    expect(upstreamCalls).toBe(callsBeforePaid); // NO Way2API call before payment!

    // Separate user-b still has their own 1 free check
    const ub1 = await request(app)
      .post('/api/vehicle/search')
      .set('Authorization', 'Bearer user-b')
      .set('X-Forwarded-For', '198.51.100.99')
      .set('User-Agent', 'Firefox/130')
      .send({ registrationNumber: 'KA01AB1234' });
    expect(ub1.status).toBe(200);
    expect(ub1.body.quota.userUsed).toBe(1);
  });

  it('does NOT consume free checks on invalid input, found:false, PENDING, or upstream errors', async () => {
    const app = createApp();

    // 1. Invalid RC -> 400
    const badRc = await request(app)
      .post('/api/vehicle/search')
      .set('X-Forwarded-For', '10.90.0.1')
      .set('User-Agent', 'QA/1')
      .send({ registrationNumber: 'INVALID' });
    expect(badRc.status).toBe(400);

    // 2. Way2API returns not found
    setWay2ApiFetchForTesting(async () => {
      return new Response(JSON.stringify({ status: 'FAILED', message: 'Record not found' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    const nf = await request(app)
      .post('/api/vehicle/search')
      .set('X-Forwarded-For', '10.90.0.1')
      .set('User-Agent', 'QA/1')
      .send({ registrationNumber: 'MH12DE0001' });
    expect(nf.status).toBe(200);
    expect(nf.body.found).toBe(false);
    expect(nf.body.quota.guestUsed).toBe(0);

    // 3. Way2API returns PENDING
    setWay2ApiFetchForTesting(async () => {
      return new Response(JSON.stringify({ status: 'PENDING', message: 'Pending' }), {
        status: 202,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    const pend = await request(app)
      .post('/api/vehicle/search')
      .set('X-Forwarded-For', '10.90.0.1')
      .set('User-Agent', 'QA/1')
      .send({ registrationNumber: 'MH12DE0002' });
    expect(pend.status).toBe(200);
    expect(pend.body.providerStatus).toBe('PENDING');
    expect(pend.body.quota.guestUsed).toBe(0);

    // 4. Way2API returns 500 error
    setWay2ApiFetchForTesting(async () => {
      return new Response(JSON.stringify({ status: 'ERROR', message: 'Server error' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    const errRes = await request(app)
      .post('/api/vehicle/search')
      .set('X-Forwarded-For', '10.90.0.1')
      .set('User-Agent', 'QA/1')
      .send({ registrationNumber: 'MH12DE0003' });
    expect(errRes.status).toBe(503);
    expect(errRes.body.quota.guestUsed).toBe(0);

    // 5. Verify quota is STILL 0 used / 2 remaining
    const quota = await request(app)
      .get('/api/check-quota')
      .set('X-Forwarded-For', '10.90.0.1')
      .set('User-Agent', 'QA/1');
    expect(quota.status).toBe(200);
    expect(quota.body.guestUsed).toBe(0);
    expect(quota.body.guestRemaining).toBe(2);
  });

  it('prevents concurrent race requests from bypassing the 2-guest / 1-user free check limits', async () => {
    const app = createApp();
    setWay2ApiFetchForTesting(async (input) => {
      const url = String(input);
      if (url.includes('/rc/')) return makeRcSuccessResponse('MH12DE1111');
      return makeDlSuccessResponse('MH1220210012345');
    });

    // 5 concurrent requests from same guest -> at most 2 succeed!
    const guestResults = await Promise.all(
      ['MH12DE1111', 'MH12DE2222', 'MH12DE3333', 'MH12DE4444', 'MH12DE5555'].map((rc) =>
        request(app)
          .post('/api/vehicle/search')
          .set('X-Forwarded-For', '10.77.77.77')
          .set('User-Agent', 'RaceBot/1')
          .send({ registrationNumber: rc }),
      ),
    );
    const guestSucceeded = guestResults.filter((r) => r.status === 200 && r.body.found === true);
    const guestBlocked = guestResults.filter((r) => r.status === 403);
    expect(guestSucceeded.length).toBe(2);
    expect(guestBlocked.length).toBe(3);

    // 3 concurrent requests from same logged-in user -> at most 1 succeeds!
    const userResults = await Promise.all(
      ['KA01AB1111', 'KA01AB2222', 'KA01AB3333'].map((rc) =>
        request(app)
          .post('/api/vehicle/search')
          .set('Authorization', 'Bearer user-a')
          .set('X-Forwarded-For', '10.88.88.88')
          .set('User-Agent', 'RaceUser/1')
          .send({ registrationNumber: rc }),
      ),
    );
    const userSucceeded = userResults.filter((r) => r.status === 200 && r.body.found === true);
    const userBlocked = userResults.filter((r) => r.status === 402);
    expect(userSucceeded.length).toBe(1);
    expect(userBlocked.length).toBe(2);
  });

  it('auto-ensures or gracefully falls back when guest_check_quotas table is missing in PostgreSQL', async () => {
    const { vi } = await import('vitest');
    const dbClient = await import('../src/database/client.js');

    const missingErr = new Error(
      'Failed query: select "successful_checks" from "guest_check_quotas" where "guest_check_quotas"."guest_id_hash" = $1 limit $2',
    );
    (missingErr as Error & { cause?: { code: string; message: string } }).cause = {
      code: '42P01',
      message: 'relation "guest_check_quotas" does not exist',
    };

    const fakeDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => {
              throw missingErr;
            },
            orderBy: () => ({
              limit: async () => {
                throw missingErr;
              },
            }),
          }),
        }),
      }),
      transaction: async () => {
        throw missingErr;
      },
    };

    const fakeSql = (async () => []) as unknown as ReturnType<typeof dbClient.getSqlClient>;
    const dbSpy = vi.spyOn(dbClient, 'getDb').mockReturnValue(fakeDb as never);
    const sqlSpy = vi.spyOn(dbClient, 'getSqlClient').mockReturnValue(fakeSql);

    try {
      const app = createApp();
      setWay2ApiFetchForTesting(async () => makeDlSuccessResponse('BR0120200012345'));

      // GET /api/check-quota must return 200 (never 500)
      const qRes = await request(app)
        .get('/api/check-quota')
        .set('X-Forwarded-For', '10.66.0.1')
        .set('User-Agent', 'MissingTableTest/1');
      expect(qRes.status).toBe(200);
      expect(qRes.body.guestUsed).toBe(0);
      expect(qRes.body.guestRemaining).toBe(2);

      // POST /api/dl/search must return 200 and still track quota cleanly in memory
      const dlRes = await request(app)
        .post('/api/dl/search')
        .set('X-Forwarded-For', '10.66.0.1')
        .set('User-Agent', 'MissingTableTest/1')
        .send({ licenceNumber: 'BR0120200012345', dob: '1995-08-15' });
      expect(dlRes.status).toBe(200);
      expect(dlRes.body.found).toBe(true);
      expect(dlRes.body.quota.guestUsed).toBe(1);
      expect(dlRes.body.quota.guestRemaining).toBe(1);
    } finally {
      dbSpy.mockRestore();
      sqlSpy.mockRestore();
    }
  });
});

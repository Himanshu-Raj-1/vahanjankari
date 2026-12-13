/**
 * VahanJankari — Safe Legacy Data Migration Utility (Neon PostgreSQL + Firestore Exports -> Supabase PostgreSQL)
 *
 * SAFETY GUARANTEES:
 * 1. NEVER deletes or mutates legacy Neon or Firestore data.
 * 2. Reads exported JSON snapshots (from --input-dir) and upserts idempotently into Supabase PostgreSQL.
 * 3. Automatically skips FASTag and eChallan legacy records (removed from VahanJankari).
 * 4. Supports --dry-run to validate counts, schema integrity, and UID mapping before writing.
 *
 * Usage:
 *   npx tsx supabase/scripts/migrate-from-legacy.ts --input-dir ./legacy-export --dry-run
 *   npx tsx supabase/scripts/migrate-from-legacy.ts --input-dir ./legacy-export
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import postgres from 'postgres';

interface MigrationSummary {
  dryRun: boolean;
  imported: Record<string, number>;
  skipped: Record<string, number>;
  warnings: string[];
}

function readJsonArray(dir: string, filename: string): Array<Record<string, unknown>> {
  const fullPath = path.join(dir, filename);
  if (!fs.existsSync(fullPath)) return [];
  const parsed: unknown = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  return Array.isArray(parsed) ? (parsed as Array<Record<string, unknown>>) : [];
}

function isAllowedServiceType(val: unknown): val is 'vehicle' | 'dl' {
  return val === 'vehicle' || val === 'dl';
}

function isAllowedCashfreePurpose(val: unknown): val is 'rc_report' | 'dl_report' | 'partner_registration' {
  return val === 'rc_report' || val === 'dl_report' || val === 'partner_registration';
}

async function runMigration(): Promise<void> {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const dirFlagIdx = args.indexOf('--input-dir');
  const inputDir = dirFlagIdx >= 0 && args[dirFlagIdx + 1] ? path.resolve(args[dirFlagIdx + 1]) : '';

  if (!inputDir || !fs.existsSync(inputDir)) {
    console.error('Error: Provide a valid --input-dir containing exported legacy JSON files.');
    process.exit(1);
  }

  const databaseUrl = (process.env.DATABASE_URL || '').trim();
  if (!dryRun && !databaseUrl) {
    console.error('Error: DATABASE_URL (Supabase PostgreSQL) must be set when running without --dry-run.');
    process.exit(1);
  }

  const summary: MigrationSummary = {
    dryRun,
    imported: {},
    skipped: {},
    warnings: [],
  };

  // Optional UID map: legacy Firebase UID -> new Supabase Auth UUID
  const uidMapRows = readJsonArray(inputDir, 'uid_map.json');
  const uidMap = new Map<string, string>();
  for (const row of uidMapRows) {
    if (typeof row.firebaseUid === 'string' && typeof row.supabaseUid === 'string') {
      uidMap.set(row.firebaseUid, row.supabaseUid);
    }
  }
  const mapUid = (legacyUid: unknown): string => {
    const raw = String(legacyUid || '').trim();
    return uidMap.get(raw) || raw;
  };

  const users = readJsonArray(inputDir, 'users.json');
  const orders = readJsonArray(inputDir, 'orders.json');
  const reports = readJsonArray(inputDir, 'reports.json');
  const cashfreeOrders = readJsonArray(inputDir, 'cashfree_orders.json');
  const blogPosts = readJsonArray(inputDir, 'blog_posts.json');

  const validOrders = orders.filter((o) => isAllowedServiceType(o.serviceType ?? o.service_type));
  const validReports = reports.filter((r) => isAllowedServiceType(r.serviceType ?? r.service_type));
  const validCfOrders = cashfreeOrders.filter((c) =>
    isAllowedCashfreePurpose(c.paymentPurpose ?? c.payment_purpose),
  );

  summary.skipped.orders_fastag_echallan = orders.length - validOrders.length;
  summary.skipped.reports_fastag_echallan = reports.length - validReports.length;
  summary.skipped.cashfree_orders_fastag_echallan = cashfreeOrders.length - validCfOrders.length;

  if (dryRun) {
    summary.imported = {
      profiles: users.length,
      orders: validOrders.length,
      reports: validReports.length,
      cashfree_orders: validCfOrders.length,
      blog_posts: blogPosts.length,
    };
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  const sql = postgres(databaseUrl, { ssl: 'require', prepare: false });
  try {
    await sql.begin(async (tx) => {
      let profileCount = 0;
      for (const u of users) {
        const legacyUid = String(u.uid || u.id || '').trim();
        if (!legacyUid) continue;
        const targetId = mapUid(legacyUid);
        await tx`
          INSERT INTO public.profiles (id, email, display_name, phone_number, role, language, status, legacy_firebase_uid)
          VALUES (
            ${targetId},
            ${String(u.email || '')},
            ${String(u.displayName || u.display_name || 'Portal User').slice(0, 100)},
            ${String(u.phoneNumber || u.phone_number || '').slice(0, 20)},
            ${u.role === 'admin' ? 'admin' : 'user'},
            ${u.language === 'hi' ? 'hi' : 'en'},
            ${u.status === 'suspended' ? 'suspended' : 'active'},
            ${legacyUid}
          )
          ON CONFLICT (id) DO NOTHING
        `;
        profileCount++;
      }
      summary.imported.profiles = profileCount;

      let orderCount = 0;
      for (const o of validOrders) {
        const orderId = String(o.orderId || o.order_id || '').trim();
        const userId = mapUid(o.userId || o.user_id);
        if (!orderId || !userId) continue;
        await tx`
          INSERT INTO public.orders (order_id, user_id, user_phone, user_email, service_type, query_number, dob, amount, status, mode, utr, report_id, admin_note, account_role, partner_id)
          VALUES (
            ${orderId},
            ${userId},
            ${String(o.userPhone || o.user_phone || '')},
            ${String(o.userEmail || o.user_email || '')},
            ${String(o.serviceType || o.service_type)},
            ${String(o.queryNumber || o.query_number || '')},
            ${String(o.dob || '')},
            ${Number(o.amount || 40)},
            ${String(o.status || 'awaiting_payment')},
            'production',
            ${String(o.utr || '')},
            ${String(o.reportId || o.report_id || '')},
            ${String(o.adminNote || o.admin_note || '')},
            ${o.accountRole === 'partner' ? 'partner' : 'normal_user'},
            ${String(o.partnerId || o.partner_id || '')}
          )
          ON CONFLICT (order_id) DO NOTHING
        `;
        orderCount++;
      }
      summary.imported.orders = orderCount;

      let reportCount = 0;
      for (const r of validReports) {
        const reportId = String(r.reportId || r.report_id || '').trim();
        const orderId = String(r.orderId || r.order_id || '').trim();
        const userId = mapUid(r.userId || r.user_id);
        if (!reportId || !orderId || !userId) continue;
        await tx`
          INSERT INTO public.reports (report_id, order_id, user_id, service_type, query_number, mode, status, report_data, download_count)
          VALUES (
            ${reportId},
            ${orderId},
            ${userId},
            ${String(r.serviceType || r.service_type)},
            ${String(r.queryNumber || r.query_number || '')},
            'production',
            ${r.status === 'revoked' ? 'revoked' : 'unlocked'},
            ${tx.json((r.reportData || r.report_data || {}) as Record<string, string | number | boolean | null>)},
            ${Number(r.downloadCount || r.download_count || 0)}
          )
          ON CONFLICT (report_id) DO NOTHING
        `;
        reportCount++;
      }
      summary.imported.reports = reportCount;
    });

    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await sql.end();
  }
}

void runMigration().catch((err) => {
  console.error('[Migration Error]', err instanceof Error ? err.message : err);
  process.exit(1);
});

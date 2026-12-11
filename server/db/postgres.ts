import pg, {
  type Pool as PgPool,
  type PoolClient,
  type QueryResult,
  type QueryResultRow,
} from 'pg';
import { getDatabaseUrl, isDatabaseConfigured } from '../../api/_env.ts';
const { Pool } = pg;

declare global {
  var _vjPostgresPool: PgPool | undefined;
}

function getConnectionString(): string {
  return getDatabaseUrl();
}

export function isPostgresConfigured(): boolean {
  return isDatabaseConfigured();
}

function resolveSslConfig(connectionString: string): boolean | { rejectUnauthorized: boolean } {
  try {
    const parsed = new URL(connectionString);
    const host = parsed.hostname.toLowerCase();
    const sslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
    if (sslMode === 'disable' || host === 'localhost' || host === '127.0.0.1') {
      return false;
    }
    return { rejectUnauthorized: true };
  } catch {
    return { rejectUnauthorized: true };
  }
}

function normalizeConnectionString(connectionString: string): string {
  try {
    const parsed = new URL(connectionString);
    const host = parsed.hostname.toLowerCase();
    const sslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
    if (
      host !== 'localhost' &&
      host !== '127.0.0.1' &&
      (sslMode === 'require' || sslMode === 'prefer' || sslMode === 'verify-ca')
    ) {
      parsed.searchParams.set('sslmode', 'verify-full');
      return parsed.toString();
    }
  } catch {
    // Keep original connection string if URL parsing fails
  }
  return connectionString;
}

export function getPostgresPool(): PgPool {
  const rawConnectionString = getConnectionString();
  if (!isPostgresConfigured()) {
    const err = new Error(
      'Persistent PostgreSQL database is not configured. Add DATABASE_URL in AI Studio Settings → Secrets.',
    ) as Error & { code?: string; statusCode?: number };
    err.code = 'DATABASE_NOT_CONFIGURED';
    err.statusCode = 503;
    throw err;
  }

  if (!global._vjPostgresPool) {
    const connectionString = normalizeConnectionString(rawConnectionString);
    const isServerless = Boolean(process.env.VERCEL);
    global._vjPostgresPool = new Pool({
      connectionString,
      ssl: resolveSslConfig(connectionString),
      max: isServerless ? 3 : 10,
      idleTimeoutMillis: isServerless ? 10_000 : 30_000,
      connectionTimeoutMillis: 15_000,
    });

    global._vjPostgresPool.on('error', (err) => {
      console.error('[PostgreSQL] Idle pool client error:', err.message);
    });
  }

  return global._vjPostgresPool;
}

export async function pgQuery<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<QueryResult<T>> {
  const pool = getPostgresPool();
  try {
    return await pool.query<T>(text, params);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Database query failed';
    console.error('[PostgreSQL] Query error:', msg);
    const wrapped = new Error('Persistent payment database error. Please retry shortly.', {
      cause: err,
    }) as Error & { code?: string; statusCode?: number; pgCode?: string };
    wrapped.code = 'DATABASE_ERROR';
    wrapped.statusCode = 503;
    if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') {
      wrapped.pgCode = err.code;
    }
    throw wrapped;
  }
}

export async function withPgTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const pool = getPostgresPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback error if connection already closed
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function checkPostgresHealth(): Promise<{
  configured: boolean;
  connected: boolean;
  schemaReady: boolean;
  provider: string;
  tlsEnforced: boolean;
  tlsActive: boolean | null;
  isNeonHost: boolean;
  appliedMigrations: string[];
  tableCounts?: {
    orders: number;
    transactions: number;
    webhookEvents: number;
    unlockedReports: number;
    partnerDocuments?: number;
    partnerRegistry?: number;
    echallanSnapshots?: number;
  };
  latencyMs?: number;
  error?: string;
}> {
  if (!isPostgresConfigured()) {
    return {
      configured: false,
      connected: false,
      schemaReady: false,
      provider: 'PostgreSQL (Not Configured)',
      tlsEnforced: false,
      tlsActive: null,
      isNeonHost: false,
      appliedMigrations: [],
      error: 'DATABASE_URL secret is not set.',
    };
  }
  const connectionString = getConnectionString();
  const tlsEnforced = resolveSslConfig(connectionString) !== false;
  let isNeonHost = false;
  try {
    isNeonHost = new URL(connectionString).hostname.toLowerCase().includes('neon.tech');
  } catch {
    isNeonHost = false;
  }

  const started = Date.now();
  try {
    const pool = getPostgresPool();
    const res = await pool.query<{ schema_ready: boolean; persistent_state_ready: boolean }>(`
      SELECT
        (
          to_regclass('public.schema_migrations') IS NOT NULL AND
          to_regclass('public.cashfree_payment_orders') IS NOT NULL AND
          to_regclass('public.cashfree_payment_transactions') IS NOT NULL AND
          to_regclass('public.cashfree_webhook_events') IS NOT NULL AND
          to_regclass('public.cashfree_reconciliation_audit') IS NOT NULL AND
          to_regclass('public.cashfree_unlocked_reports') IS NOT NULL
        ) AS schema_ready,
        (
          to_regclass('public.partner_documents') IS NOT NULL AND
          to_regclass('public.partner_registry') IS NOT NULL AND
          to_regclass('public.portal_pricing_config') IS NOT NULL AND
          to_regclass('public.bbps_fetch_fee_orders') IS NOT NULL AND
          to_regclass('public.bbps_payment_quotes') IS NOT NULL AND
          to_regclass('public.bbps_echallan_snapshots') IS NOT NULL
        ) AS persistent_state_ready
    `);
    const schemaReady = Boolean(res.rows[0]?.schema_ready && res.rows[0]?.persistent_state_ready);

    let tlsActive: boolean | null = null;
    try {
      const sslRes = await pool.query<{ ssl: boolean }>(
        'SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()',
      );
      if (sslRes.rows[0] && typeof sslRes.rows[0].ssl === 'boolean') {
        tlsActive = sslRes.rows[0].ssl;
      }
    } catch {
      tlsActive = null;
    }

    let appliedMigrations: string[] = [];
    let tableCounts:
      | {
          orders: number;
          transactions: number;
          webhookEvents: number;
          unlockedReports: number;
          partnerDocuments?: number;
          partnerRegistry?: number;
          echallanSnapshots?: number;
        }
      | undefined;

    if (res.rows[0]?.schema_ready) {
      const [migRes, cntRes] = await Promise.all([
        pool
          .query<{ version: string }>('SELECT version FROM schema_migrations ORDER BY version ASC')
          .catch(() => ({ rows: [] as Array<{ version: string }> })),
        pool
          .query<{
            orders: string;
            transactions: string;
            webhook_events: string;
            unlocked_reports: string;
            partner_documents: string;
            partner_registry: string;
            echallan_snapshots: string;
          }>(`
            SELECT
              (SELECT COUNT(*) FROM cashfree_payment_orders)::text AS orders,
              (SELECT COUNT(*) FROM cashfree_payment_transactions)::text AS transactions,
              (SELECT COUNT(*) FROM cashfree_webhook_events)::text AS webhook_events,
              (SELECT COUNT(*) FROM cashfree_unlocked_reports)::text AS unlocked_reports,
              CASE WHEN to_regclass('public.partner_documents') IS NOT NULL
                THEN (SELECT COUNT(*) FROM partner_documents)::text ELSE '0' END AS partner_documents,
              CASE WHEN to_regclass('public.partner_registry') IS NOT NULL
                THEN (SELECT COUNT(*) FROM partner_registry)::text ELSE '0' END AS partner_registry,
              CASE WHEN to_regclass('public.bbps_echallan_snapshots') IS NOT NULL
                THEN (SELECT COUNT(*) FROM bbps_echallan_snapshots)::text ELSE '0' END AS echallan_snapshots
          `)
          .catch(() => ({ rows: [] })),
      ]);
      appliedMigrations = migRes.rows.map((r) => r.version);
      if (cntRes.rows[0]) {
        tableCounts = {
          orders: Number(cntRes.rows[0].orders) || 0,
          transactions: Number(cntRes.rows[0].transactions) || 0,
          webhookEvents: Number(cntRes.rows[0].webhook_events) || 0,
          unlockedReports: Number(cntRes.rows[0].unlocked_reports) || 0,
          partnerDocuments: Number(cntRes.rows[0].partner_documents) || 0,
          partnerRegistry: Number(cntRes.rows[0].partner_registry) || 0,
          echallanSnapshots: Number(cntRes.rows[0].echallan_snapshots) || 0,
        };
      }
    }

    return {
      configured: true,
      connected: true,
      schemaReady,
      provider: isNeonHost ? 'Neon PostgreSQL (TLS Pooled)' : 'PostgreSQL (TLS Pooled)',
      tlsEnforced,
      tlsActive,
      isNeonHost,
      appliedMigrations,
      tableCounts,
      latencyMs: Date.now() - started,
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      schemaReady: false,
      provider: isNeonHost ? 'Neon PostgreSQL (TLS Pooled)' : 'PostgreSQL (TLS Pooled)',
      tlsEnforced,
      tlsActive: null,
      isNeonHost,
      appliedMigrations: [],
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'Unable to reach PostgreSQL database.',
    };
  }
}

export async function closePostgresPool(): Promise<void> {
  if (global._vjPostgresPool) {
    const pool = global._vjPostgresPool;
    global._vjPostgresPool = undefined;
    await pool.end().catch(() => {});
  }
}

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import { getEnvConfig } from '../config/env.js';
import { logger } from '../utils/logger.js';
import * as schema from './schema.js';

export type DrizzleDb = PostgresJsDatabase<typeof schema>;

let sqlClient: Sql | null = null;
let drizzleInstance: DrizzleDb | null = null;
let supabaseAdminInstance: SupabaseClient | null = null;
let supabaseAnonInstance: SupabaseClient | null = null;

export function getDb(): DrizzleDb | null {
  const cfg = getEnvConfig();
  if (!cfg.database.configured) {
    return null;
  }
  if (!drizzleInstance) {
    sqlClient = postgres(cfg.database.url, {
      ssl: cfg.database.url.includes('localhost') || cfg.database.url.includes('127.0.0.1')
        ? false
        : 'require',
      max: 10,
      idle_timeout: 20,
      connect_timeout: 10,
      max_lifetime: 60 * 15,
      keep_alive: 15,
      prepare: false, // Required for Supabase PgBouncer Transaction Pooler compatibility
    });
    drizzleInstance = drizzle(sqlClient, { schema });
  }
  return drizzleInstance;
}

export function getSqlClient(): Sql | null {
  getDb();
  return sqlClient;
}

export function getSupabaseAdmin(): SupabaseClient | null {
  const cfg = getEnvConfig();
  if (!cfg.supabase.configured) {
    return null;
  }
  if (!supabaseAdminInstance) {
    supabaseAdminInstance = createClient(cfg.supabase.url, cfg.supabase.serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }
  return supabaseAdminInstance;
}

export function getSupabaseAnon(): SupabaseClient | null {
  const cfg = getEnvConfig();
  if (!cfg.supabase.url || !cfg.supabase.anonKey) {
    return null;
  }
  if (!supabaseAnonInstance) {
    supabaseAnonInstance = createClient(cfg.supabase.url, cfg.supabase.anonKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }
  return supabaseAnonInstance;
}

interface HealthCacheEntry {
  result: { configured: boolean; connected: boolean; message: string };
  expiresAt: number;
}
let healthCache: HealthCacheEntry | null = null;

export async function checkDatabaseHealth(): Promise<{
  configured: boolean;
  connected: boolean;
  message: string;
}> {
  const cfg = getEnvConfig();
  if (!cfg.database.configured) {
    return {
      configured: false,
      connected: false,
      message: 'DATABASE_URL (Supabase PostgreSQL) is not configured yet.',
    };
  }

  if (healthCache && healthCache.expiresAt > Date.now()) {
    return healthCache.result;
  }

  try {
    const sql = getSqlClient();
    if (!sql) {
      return { configured: false, connected: false, message: 'PostgreSQL client not initialized.' };
    }
    let probeTimer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        sql`SELECT 1`,
        new Promise<never>((_, reject) => {
          probeTimer = setTimeout(() => reject(new Error('DB health probe timeout')), 4_000);
          probeTimer.unref?.();
        }),
      ]);
    } finally {
      if (probeTimer) clearTimeout(probeTimer);
    }
    const okResult = {
      configured: true,
      connected: true,
      message: 'Connected to Supabase PostgreSQL',
    };
    healthCache = { result: okResult, expiresAt: Date.now() + 10_000 };
    return okResult;
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : '';
    const isTimeout = /timeout|ETIMEDOUT/i.test(rawMsg);
    logger.info('Database health probe unreachable', {
      reason: isTimeout ? 'connect_timeout' : 'connection_error',
    });
    const failResult = {
      configured: true,
      connected: false,
      message: isTimeout
        ? 'PostgreSQL connection timed out. Update DATABASE_URL to your active Supabase PostgreSQL connection string.'
        : 'PostgreSQL connection unavailable. Verify DATABASE_URL configuration.',
    };
    healthCache = { result: failResult, expiresAt: Date.now() + 5_000 };
    return failResult;
  }
}

export async function closeDatabasePool(): Promise<void> {
  if (sqlClient) {
    const client = sqlClient;
    sqlClient = null;
    drizzleInstance = null;
    try {
      await client.end({ timeout: 5 });
    } catch {
      // Ignore pool close errors during shutdown
    }
  }
}

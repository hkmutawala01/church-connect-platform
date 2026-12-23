import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Pool, type PoolClient } from 'pg';

export interface QueryResultLike<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number | null;
}

export interface SqlExecutor {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<QueryResultLike<T>>;
  exec?(sql: string): Promise<void>;
}

export interface DatabaseHandle extends SqlExecutor {
  withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createPgDatabase(connectionString: string): DatabaseHandle {
  const pool = new Pool({
    connectionString,
    max: 20,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });

  return {
    async query<T = Record<string, unknown>>(text: string, params?: unknown[]) {
      const result = await pool.query(text, params);
      return { rows: result.rows as T[], rowCount: result.rowCount };
    },
    async exec(sql: string) {
      await pool.query(sql);
    },
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      const client: PoolClient = await pool.connect();
      try {
        await client.query('BEGIN');
        const tx: SqlExecutor = {
          async query<R = Record<string, unknown>>(text: string, params?: unknown[]) {
            const result = await client.query(text, params);
            return { rows: result.rows as R[], rowCount: result.rowCount };
          },
        };
        const out = await fn(tx);
        await client.query('COMMIT');
        return out;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}

/**
 * Executes work inside a transaction pinned to a verified tenant context.
 * Switches to the restricted non-owner `app_runtime` role when `switchRole` is enabled
 * so PostgreSQL FORCE ROW LEVEL SECURITY is strictly evaluated even on owner connections.
 */
export async function withTenantContext<T>(
  db: DatabaseHandle,
  tenantId: string,
  fn: (tx: SqlExecutor) => Promise<T>,
  options: { switchRole?: boolean } = {},
): Promise<T> {
  if (!UUID_REGEX.test(tenantId)) {
    throw new Error('Invalid tenant UUID for transaction context.');
  }
  return db.withTransaction(async (tx) => {
    if (options.switchRole) {
      await tx.query('SET LOCAL ROLE app_runtime');
    }
    await tx.query("SELECT set_config('app.current_scope', 'tenant', true)");
    await tx.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
    return fn(tx);
  });
}

export async function withPlatformContext<T>(
  db: DatabaseHandle,
  fn: (tx: SqlExecutor) => Promise<T>,
  options: { switchRole?: boolean } = {},
): Promise<T> {
  return db.withTransaction(async (tx) => {
    if (options.switchRole) {
      await tx.query('SET LOCAL ROLE app_runtime');
    }
    await tx.query("SELECT set_config('app.current_scope', 'platform', true)");
    await tx.query("SELECT set_config('app.current_tenant_id', '', true)");
    await tx.query("SELECT set_config('app.current_user_id', '', true)");
    return fn(tx);
  });
}

/**
 * Narrowly scoped transaction context for unauthenticated provider webhooks
 * (e.g. payment callbacks). Only allows global provider rows with no tenant_id.
 */
export async function withProviderContext<T>(
  db: DatabaseHandle,
  fn: (tx: SqlExecutor) => Promise<T>,
  options: { switchRole?: boolean } = {},
): Promise<T> {
  return db.withTransaction(async (tx) => {
    if (options.switchRole) {
      await tx.query('SET LOCAL ROLE app_runtime');
    }
    await tx.query("SELECT set_config('app.current_scope', 'provider', true)");
    await tx.query("SELECT set_config('app.current_tenant_id', '', true)");
    await tx.query("SELECT set_config('app.current_user_id', '', true)");
    return fn(tx);
  });
}

/**
 * Narrowly scoped transaction context solely for resolving an authenticated user's
 * active tenant memberships without bypassing RLS on other users or tables.
 */
export async function withAuthLookupContext<T>(
  db: DatabaseHandle,
  userId: string,
  fn: (tx: SqlExecutor) => Promise<T>,
  options: { switchRole?: boolean } = {},
): Promise<T> {
  if (!UUID_REGEX.test(userId)) {
    throw new Error('Invalid user UUID for auth lookup context.');
  }
  return db.withTransaction(async (tx) => {
    if (options.switchRole) {
      await tx.query('SET LOCAL ROLE app_runtime');
    }
    await tx.query("SELECT set_config('app.current_scope', 'auth_lookup', true)");
    await tx.query("SELECT set_config('app.current_tenant_id', '', true)");
    await tx.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    return fn(tx);
  });
}

export function getMigrationsDir(): string {
  return join(__dirname, '..', 'migrations');
}

export async function applyMigrations(db: DatabaseHandle, migrationsDir = getMigrationsDir()): Promise<string[]> {
  const files = (await readdir(migrationsDir))
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const applied: string[] = [];
  for (const file of files) {
    const existsTable = await db.query<{ exists: boolean }>(
      "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'schema_migrations') AS exists",
    );
    if (existsTable.rows[0]?.exists) {
      const check = await db.query<{ version: string }>(
        'SELECT version FROM schema_migrations WHERE version = $1',
        [file],
      );
      if (check.rows.length > 0) {
        continue;
      }
    }

    const sql = await readFile(join(migrationsDir, file), 'utf8');
    if (db.exec) {
      await db.exec(sql);
    } else {
      await db.query(sql);
    }
    await db.query('INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING', [file]);
    applied.push(file);
  }
  return applied;
}

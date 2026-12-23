import { PGlite } from '@electric-sql/pglite';
import { applyMigrations, type DatabaseHandle, type SqlExecutor } from './client';
import { seedBaseline } from './seed-baseline';

export function createPgliteHandle(pg: PGlite): DatabaseHandle {
  return {
    async query<T = Record<string, unknown>>(text: string, params?: unknown[]) {
      const result = await pg.query<T>(text, params);
      return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
    },
    async exec(sql: string) {
      await pg.exec(sql);
    },
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      return pg.transaction(async (trx) => {
        const tx: SqlExecutor = {
          async query<R = Record<string, unknown>>(text: string, params?: unknown[]) {
            const res = await trx.query<R>(text, params);
            return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
          },
        };
        return fn(tx);
      });
    },
    async close() {
      await pg.close();
    },
  };
}

/**
 * Spins up an isolated in-memory PostgreSQL instance with all versioned migrations
 * and baseline seed applied for automated RLS and HTTP integration testing.
 */
export async function createEmbeddedTestDatabase(): Promise<{
  db: DatabaseHandle;
  initialTenantId: string;
}> {
  const pg = new PGlite();
  const db = createPgliteHandle(pg);
  await applyMigrations(db);
  const { tenantId } = await seedBaseline(db);
  return { db, initialTenantId: tenantId };
}

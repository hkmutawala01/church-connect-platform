import { Inject, Injectable, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import {
  createPgDatabase,
  type DatabaseHandle,
  type SqlExecutor,
  withAuthLookupContext,
  withPlatformContext,
  withProviderContext,
  withTenantContext,
} from '@church-connect/database';
import { getEnv } from './env';

export const DATABASE_HANDLE_TOKEN = 'CHURCH_CONNECT_DATABASE_HANDLE';
export const RLS_SWITCH_ROLE_TOKEN = 'CHURCH_CONNECT_RLS_SWITCH_ROLE';

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly handle: DatabaseHandle;
  private readonly ownsHandle: boolean;
  private readonly switchRole: boolean;

  constructor(
    @Optional() @Inject(DATABASE_HANDLE_TOKEN) injectedHandle?: DatabaseHandle,
    @Optional() @Inject(RLS_SWITCH_ROLE_TOKEN) switchRole?: boolean,
  ) {
    if (injectedHandle) {
      this.handle = injectedHandle;
      this.ownsHandle = false;
    } else {
      this.handle = createPgDatabase(getEnv().DATABASE_URL);
      this.ownsHandle = true;
    }
    this.switchRole = Boolean(switchRole);
  }

  get db(): DatabaseHandle {
    return this.handle;
  }

  query<T = Record<string, unknown>>(text: string, params?: unknown[]) {
    return this.handle.query<T>(text, params);
  }

  withTenant<T>(tenantId: string, fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
    return withTenantContext(this.handle, tenantId, fn, { switchRole: this.switchRole });
  }

  withPlatform<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
    return withPlatformContext(this.handle, fn, { switchRole: this.switchRole });
  }

  withProvider<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
    return withProviderContext(this.handle, fn, { switchRole: this.switchRole });
  }

  withAuthLookup<T>(userId: string, fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
    return withAuthLookupContext(this.handle, userId, fn, { switchRole: this.switchRole });
  }

  /**
   * Refuse to silently start in production on a superuser / BYPASSRLS / table-owner
   * connection, because that would defeat FORCE ROW LEVEL SECURITY.
   */
  async onModuleInit(): Promise<void> {
    if (this.switchRole || getEnv().NODE_ENV !== 'production') {
      return;
    }
    const res = await this.handle.query<{
      current_user: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
      owns_tenant_tables: boolean;
    }>(
      `SELECT current_user,
              r.rolsuper,
              r.rolbypassrls,
              EXISTS (
                SELECT 1 FROM pg_tables t
                WHERE t.schemaname = 'public' AND t.tablename = 'members' AND t.tableowner = current_user
              ) AS owns_tenant_tables
       FROM pg_roles r WHERE r.rolname = current_user`,
    );
    const row = res.rows[0];
    if (!row || row.rolsuper || row.rolbypassrls || row.owns_tenant_tables) {
      throw new Error(
        'Production startup blocked: DATABASE_URL must connect as a non-owner, non-superuser, NOBYPASSRLS runtime role (e.g. app_runtime) so row-level security is enforced.',
      );
    }
  }

  async checkReady(): Promise<boolean> {
    try {
      await this.handle.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.ownsHandle) {
      await this.handle.close();
    }
  }
}

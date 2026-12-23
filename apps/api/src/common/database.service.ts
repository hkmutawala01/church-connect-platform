import { Inject, Injectable, OnModuleDestroy, Optional } from '@nestjs/common';
import {
  createPgDatabase,
  type DatabaseHandle,
  type SqlExecutor,
  withAuthLookupContext,
  withPlatformContext,
  withTenantContext,
} from '@church-connect/database';
import { getEnv } from './env';

export const DATABASE_HANDLE_TOKEN = 'CHURCH_CONNECT_DATABASE_HANDLE';
export const RLS_SWITCH_ROLE_TOKEN = 'CHURCH_CONNECT_RLS_SWITCH_ROLE';

@Injectable()
export class DatabaseService implements OnModuleDestroy {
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

  withAuthLookup<T>(userId: string, fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
    return withAuthLookupContext(this.handle, userId, fn, { switchRole: this.switchRole });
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

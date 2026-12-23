import { Injectable } from '@nestjs/common';
import type { SqlExecutor } from '@church-connect/database';
import { getRequestId } from './request-context';

@Injectable()
export class AuditService {
  async record(
    tx: SqlExecutor,
    entry: {
      tenantId: string | null;
      actorUserId: string | null;
      scope: 'platform' | 'tenant';
      action: string;
      resourceType: string;
      resourceId?: string | null;
      requestId?: string | null;
      metadata?: Record<string, unknown>;
    },
  ): Promise<void> {
    await tx.query(
      `INSERT INTO audit_logs (tenant_id, actor_user_id, scope, action, resource_type, resource_id, request_id, metadata_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
      [
        entry.tenantId,
        entry.actorUserId,
        entry.scope,
        entry.action,
        entry.resourceType,
        entry.resourceId ?? null,
        entry.requestId ?? getRequestId(),
        JSON.stringify(entry.metadata ?? {}),
      ],
    );
  }
}

import { CanActivate, ExecutionContext, HttpStatus, Inject, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { evaluateEntitlement } from '@church-connect/permissions';
import type { RequestWithPrincipal } from './auth.guard';
import { DatabaseService } from './database.service';
import { DomainError } from './errors';

export const REQUIRED_FEATURE_KEY = 'cc_required_feature';

export const RequireFeature = (feature: string) => SetMetadata(REQUIRED_FEATURE_KEY, feature);

/**
 * Enforces commercial subscription plan feature entitlements without tying logic
 * to any customer/church name.
 */
@Injectable()
export class EntitlementGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(DatabaseService) private readonly database: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredFeature = this.reflector.getAllAndOverride<string | undefined>(REQUIRED_FEATURE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredFeature) {
      return true;
    }

    const req = context.switchToHttp().getRequest<RequestWithPrincipal>();
    const tenantId = req.principal?.activeTenantId;
    if (!tenantId) {
      return true;
    }

    const sub = await this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query<{
        status: string;
        period_end: string | null;
        features_json: string[];
        feature_overrides_json: string[];
      }>(
        `SELECT ts.status, ts.period_end, sp.features_json, ts.feature_overrides_json
         FROM tenant_subscriptions ts
         INNER JOIN subscription_plans sp ON sp.id = ts.plan_id
         ORDER BY ts.created_at DESC
         LIMIT 1`,
      );
      return res.rows[0];
    });

    if (!sub || !['trialing', 'active'].includes(sub.status)) {
      throw new DomainError(
        HttpStatus.PAYMENT_REQUIRED,
        'SUBSCRIPTION_INACTIVE',
        'Active subscription is required for this feature.',
      );
    }
    if (sub.period_end && new Date(sub.period_end).getTime() < Date.now()) {
      throw new DomainError(
        HttpStatus.PAYMENT_REQUIRED,
        'SUBSCRIPTION_EXPIRED',
        'Subscription period has ended; renewal is required for this feature.',
      );
    }

    const combined = [
      ...(Array.isArray(sub.features_json) ? sub.features_json : []),
      ...(Array.isArray(sub.feature_overrides_json) ? sub.feature_overrides_json : []),
    ];

    if (!evaluateEntitlement(combined, requiredFeature)) {
      throw new DomainError(
        HttpStatus.FORBIDDEN,
        'FEATURE_NOT_ENTITLED',
        `Current subscription plan does not include the "${requiredFeature}" feature.`,
      );
    }

    return true;
  }
}

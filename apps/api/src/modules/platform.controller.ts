import { Body, Controller, Get, HttpStatus, Inject, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { randomBytes, randomUUID } from 'node:crypto';
import { generateOpaqueToken, sha256Hex } from '@church-connect/auth';
import type { AuthenticatedPrincipal } from '@church-connect/types';
import {
  createPlatformInvoiceSchema,
  createTenantSchema,
  updatePlatformInvoiceStatusSchema,
  updateTenantStatusSchema,
} from '@church-connect/validation';
import { AuditService } from '../common/audit.service';
import { CurrentPrincipal, RequirePermissions, RequirePlatformOperator } from '../common/auth.guard';
import { DatabaseService } from '../common/database.service';
import { DomainError } from '../common/errors';

/**
 * Platform Owner Console API.
 * Strictly restricted to commercial & operational tenant metadata.
 * Does NOT expose confidential member records, giving histories, or pastoral notes.
 */
@ApiTags('platform')
@ApiBearerAuth()
@RequirePlatformOperator()
@Controller('api/v1/platform')
export class PlatformController {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Get('overview')
  @RequirePermissions('platform:tenants:read')
  async overview() {
    const counts = await this.database.query<{
      total_tenants: string;
      active_tenants: string;
      suspended_tenants: string;
    }>(
      `SELECT
         COUNT(*) AS total_tenants,
         COUNT(*) FILTER (WHERE status = 'active') AS active_tenants,
         COUNT(*) FILTER (WHERE status = 'suspended') AS suspended_tenants
       FROM tenants`,
    );
    const planCount = await this.database.query<{ total: string }>(
      'SELECT COUNT(*) AS total FROM subscription_plans WHERE is_active = TRUE',
    );
    const dbReady = await this.database.checkReady();
    return {
      totalTenants: Number(counts.rows[0]?.total_tenants ?? 0),
      activeTenants: Number(counts.rows[0]?.active_tenants ?? 0),
      suspendedTenants: Number(counts.rows[0]?.suspended_tenants ?? 0),
      activePlans: Number(planCount.rows[0]?.total ?? 0),
      systemHealth: {
        database: dbReady ? 'healthy' : 'degraded',
        queue: process.env.QUEUE_ENABLED === 'true' ? 'configured' : 'disabled_local',
        mpesa: process.env.MPESA_MODE ?? 'disabled',
        storage: process.env.S3_ENDPOINT ? 'configured' : 'pending_configuration',
      },
    };
  }

  @Get('plans')
  @RequirePermissions('platform:tenants:read')
  async plans() {
    const res = await this.database.query(
      'SELECT id, code, name, description, monthly_price, currency, limits_json, features_json, is_active FROM subscription_plans ORDER BY monthly_price',
    );
    return res.rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      monthlyPrice: { amount: String(r.monthly_price), currency: String(r.currency).trim() },
      limits: r.limits_json,
      features: r.features_json,
      isActive: r.is_active,
    }));
  }

  @Get('tenants')
  @RequirePermissions('platform:tenants:read')
  async listTenants() {
    return this.database.withPlatform(async (tx) => {
      const res = await tx.query(
        `SELECT t.id, t.name, t.slug, t.status, t.timezone, t.currency, t.locale, t.created_at,
                b.display_name, b.short_name, b.tagline, b.primary_color, b.secondary_color, b.accent_color,
                sp.code AS plan_code, ts.status AS subscription_status
         FROM tenants t
         LEFT JOIN tenant_branding b ON b.tenant_id = t.id
         LEFT JOIN LATERAL (
           SELECT plan_id, status FROM tenant_subscriptions WHERE tenant_id = t.id ORDER BY created_at DESC LIMIT 1
         ) ts ON TRUE
         LEFT JOIN subscription_plans sp ON sp.id = ts.plan_id
         ORDER BY t.created_at DESC`,
      );
      return res.rows.map((r) => ({
        id: r.id,
        name: r.name,
        slug: r.slug,
        status: r.status,
        timezone: r.timezone,
        currency: String(r.currency).trim(),
        locale: r.locale,
        planCode: r.plan_code ?? undefined,
        subscriptionStatus: r.subscription_status ?? undefined,
        branding: r.display_name
          ? {
              tenantId: r.id,
              displayName: r.display_name,
              shortName: r.short_name,
              tagline: r.tagline ?? '',
              logoUrl: null,
              faviconUrl: null,
              primaryColor: String(r.primary_color ?? '#0B1F3A').trim(),
              secondaryColor: String(r.secondary_color ?? '#1E3A5F').trim(),
              accentColor: String(r.accent_color ?? '#C69C4A').trim(),
              fontFamily: 'Inter',
              themeMode: 'light',
            }
          : null,
        createdAt: r.created_at,
      }));
    });
  }

  @Post('tenants')
  @RequirePermissions('platform:tenants:manage')
  async onboardTenant(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const input = createTenantSchema.parse(body);
    const planRes = await this.database.query<{ id: string }>(
      'SELECT id FROM subscription_plans WHERE code = $1 AND is_active = TRUE',
      [input.planCode],
    );
    if (!planRes.rows[0]) {
      throw new DomainError(HttpStatus.BAD_REQUEST, 'INVALID_PLAN', `Subscription plan "${input.planCode}" not found.`);
    }
    const planId = planRes.rows[0].id;

    const tenantId = randomUUID();
    const ownerInviteToken = input.ownerEmail ? generateOpaqueToken(32) : null;
    const ownerEmail = input.ownerEmail?.toLowerCase() ?? null;
    const inviteExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    // Atomic provisioning: tenant row + all tenant-scoped defaults commit together or roll back.
    const createdAt = await this.database.withTenant(tenantId, async (tx) => {
      const tenantRes = await tx.query<{ created_at: string }>(
        `INSERT INTO tenants (id, name, slug, status, timezone, currency, locale)
         VALUES ($1, $2, $3, 'active', $4, $5, $6) RETURNING created_at`,
        [tenantId, input.name, input.slug, input.timezone, input.currency, input.locale],
      );
      await tx.query(
        `INSERT INTO tenant_branding (tenant_id, display_name, short_name, tagline, primary_color, secondary_color, accent_color)
         VALUES ($1, $2, $3, 'Welcome to our church community', $4, '#1E3A5F', $5)`,
        [tenantId, input.name, input.name.slice(0, 3).toUpperCase(), input.primaryColor, input.accentColor],
      );
      await tx.query(
        'INSERT INTO tenant_settings (tenant_id, settings_json) VALUES ($1, $2::jsonb)',
        [tenantId, JSON.stringify({ onboardingStatus: 'new', publicWebsiteEnabled: true })],
      );
      await tx.query(
        "INSERT INTO tenant_subscriptions (tenant_id, plan_id, status) VALUES ($1, $2, 'trialing')",
        [tenantId, planId],
      );
      for (const f of [
        { code: 'GENERAL', name: 'General Offering', restricted: false },
        { code: 'TITHE', name: 'Tithes', restricted: false },
      ]) {
        await tx.query(
          'INSERT INTO funds (tenant_id, code, name, restricted, currency) VALUES ($1, $2, $3, $4, $5)',
          [tenantId, f.code, f.name, f.restricted, input.currency],
        );
      }
      for (const acc of [
        { code: '1000', name: 'Cash & Bank Clearing', type: 'asset' },
        { code: '4000', name: 'Tithes & Offerings Income', type: 'income' },
      ]) {
        await tx.query(
          'INSERT INTO accounts (tenant_id, account_code, name, account_type, currency) VALUES ($1, $2, $3, $4, $5)',
          [tenantId, acc.code, acc.name, acc.type, input.currency],
        );
      }
      for (const provider of ['mpesa_daraja', 'smtp', 'sms', 'whatsapp']) {
        await tx.query(
          "INSERT INTO integration_connections (tenant_id, provider, status) VALUES ($1, $2, 'pending_configuration')",
          [tenantId, provider],
        );
      }
      await tx.query(
        `INSERT INTO cms_pages (tenant_id, slug, title, summary, body, is_published)
         VALUES ($1, 'about', $2, 'Editable church profile placeholder.', 'Configure your church mission and history in the administration portal.', TRUE)
         ON CONFLICT (tenant_id, slug) DO NOTHING`,
        [tenantId, `About ${input.name}`],
      );
      if (ownerEmail) {
        const ownerRole = await tx.query<{ id: string }>(
          "SELECT id FROM roles WHERE tenant_id IS NULL AND slug = 'church_owner'",
        );
        const existingUser = await tx.query<{ id: string; status: string; password_hash: string | null }>(
          'SELECT id, status, password_hash FROM users WHERE email = $1',
          [ownerEmail],
        );
        let ownerUserId: string;
        let ownerStatus: 'active' | 'invited' = 'invited';
        if (existingUser.rows[0]) {
          ownerUserId = existingUser.rows[0].id;
          if (existingUser.rows[0].status === 'active' && existingUser.rows[0].password_hash) {
            ownerStatus = 'active';
            await tx.query(
              'UPDATE users SET invite_token_hash = NULL, invite_expires_at = NULL WHERE id = $1',
              [ownerUserId],
            );
          } else {
            await tx.query(
              "UPDATE users SET status = 'invited', password_hash = NULL, invite_token_hash = $1, invite_expires_at = $2, updated_at = NOW() WHERE id = $3",
              [sha256Hex(ownerInviteToken!), inviteExpiresAt, ownerUserId],
            );
          }
        } else {
          const userRes = await tx.query<{ id: string }>(
            `INSERT INTO users (email, status, invite_token_hash, invite_expires_at)
             VALUES ($1, 'invited', $2, $3) RETURNING id`,
            [ownerEmail, sha256Hex(ownerInviteToken!), inviteExpiresAt],
          );
          ownerUserId = userRes.rows[0]!.id;
          await tx.query(
            `INSERT INTO user_profiles (user_id, first_name, last_name) VALUES ($1, 'Church', 'Owner')
             ON CONFLICT (user_id) DO NOTHING`,
            [ownerUserId],
          );
        }
        if (ownerRole.rows[0]) {
          await tx.query(
            `INSERT INTO tenant_memberships (tenant_id, user_id, role_id, status) VALUES ($1, $2, $3, $4)
             ON CONFLICT (tenant_id, user_id) DO UPDATE SET role_id = EXCLUDED.role_id, status = EXCLUDED.status`,
            [tenantId, ownerUserId, ownerRole.rows[0].id, ownerStatus],
          );
        }
      }
      return tenantRes.rows[0]!.created_at;
    });

    await this.database.withPlatform((tx) =>
      this.audit.record(tx, {
        tenantId: null,
        actorUserId: principal.userId,
        scope: 'platform',
        action: 'tenant.onboarded',
        resourceType: 'tenant',
        resourceId: tenantId,
        metadata: { slug: input.slug, planCode: input.planCode },
      }),
    );

    return {
      id: tenantId,
      name: input.name,
      slug: input.slug,
      status: 'active',
      timezone: input.timezone,
      currency: input.currency,
      locale: input.locale,
      planCode: input.planCode,
      subscriptionStatus: 'trialing',
      createdAt,
      ownerInviteToken: ownerInviteToken ?? undefined,
    };
  }

  @Patch('tenants/:id/subscription')
  @RequirePermissions('platform:plans:manage')
  async updateTenantPlan(
    @Param('id') id: string,
    @Body() body: { planCode?: string; status?: 'trialing' | 'active' | 'past_due' | 'canceled' | 'expired' },
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    if (!body?.planCode) {
      throw new DomainError(HttpStatus.BAD_REQUEST, 'MISSING_PLAN_CODE', 'planCode is required.');
    }
    const planRes = await this.database.query<{ id: string; code: string }>(
      'SELECT id, code FROM subscription_plans WHERE code = $1 AND is_active = TRUE',
      [body.planCode],
    );
    const plan = planRes.rows[0];
    if (!plan) {
      throw new DomainError(HttpStatus.BAD_REQUEST, 'INVALID_PLAN', `Subscription plan "${body.planCode}" not found.`);
    }
    const nextStatus = body.status ?? 'active';
    const updated = await this.database.withPlatform(async (tx) => {
      const existing = await tx.query<{ id: string }>(
        'SELECT id FROM tenant_subscriptions WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 1',
        [id],
      );
      if (existing.rows[0]) {
        const res = await tx.query(
          'UPDATE tenant_subscriptions SET plan_id = $1, status = $2, updated_at = NOW() WHERE id = $3 RETURNING id, tenant_id, plan_id, status',
          [plan.id, nextStatus, existing.rows[0].id],
        );
        return res.rows[0];
      }
      const res = await tx.query(
        'INSERT INTO tenant_subscriptions (tenant_id, plan_id, status) VALUES ($1, $2, $3) RETURNING id, tenant_id, plan_id, status',
        [id, plan.id, nextStatus],
      );
      return res.rows[0];
    });
    await this.database.withPlatform((tx) =>
      this.audit.record(tx, {
        tenantId: null,
        actorUserId: principal.userId,
        scope: 'platform',
        action: 'tenant.subscription_updated',
        resourceType: 'tenant_subscription',
        resourceId: id,
        metadata: { planCode: plan.code, status: nextStatus },
      }),
    );
    return { ...updated, planCode: plan.code };
  }

  @Patch('tenants/:id/status')
  @RequirePermissions('platform:tenants:manage')
  async updateTenantStatus(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const input = updateTenantStatusSchema.parse(body);
    const updated = await this.database.query(
      'UPDATE tenants SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING id, name, slug, status, timezone, currency, locale, created_at',
      [input.status, id],
    );
    if (!updated.rows[0]) {
      throw new DomainError(HttpStatus.NOT_FOUND, 'TENANT_NOT_FOUND', 'Tenant not found.');
    }
    await this.database.withPlatform((tx) =>
      this.audit.record(tx, {
        tenantId: null,
        actorUserId: principal.userId,
        scope: 'platform',
        action: 'tenant.status_changed',
        resourceType: 'tenant',
        resourceId: id,
        metadata: { status: input.status, reason: input.reason ?? null },
      }),
    );
    return updated.rows[0];
  }

  @Get('invoices')
  @RequirePermissions('platform:plans:manage')
  async listInvoices() {
    return this.database.withPlatform(async (tx) => {
      const res = await tx.query(
        `SELECT pi.id, pi.tenant_id, t.name AS tenant_name, t.slug AS tenant_slug,
                sp.code AS plan_code, pi.invoice_number, pi.amount::text, pi.currency,
                pi.period_start::text, pi.period_end::text, pi.status, pi.paid_at, pi.created_at
         FROM platform_invoices pi
         INNER JOIN tenants t ON t.id = pi.tenant_id
         INNER JOIN subscription_plans sp ON sp.id = pi.plan_id
         ORDER BY pi.created_at DESC
         LIMIT 100`,
      );
      return res.rows;
    });
  }

  @Post('invoices')
  @RequirePermissions('platform:plans:manage')
  async createInvoice(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const input = createPlatformInvoiceSchema.parse(body);
    const planRes = await this.database.query<{ id: string }>(
      'SELECT id FROM subscription_plans WHERE code = $1',
      [input.planCode],
    );
    const plan = planRes.rows[0];
    if (!plan) {
      throw new DomainError(HttpStatus.BAD_REQUEST, 'INVALID_PLAN', `Plan "${input.planCode}" not found.`);
    }
    const invoiceNumber = `CC-INV-${Date.now().toString(36).toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`;
    const invoice = await this.database.withPlatform(async (tx) => {
      const res = await tx.query<{ id: string }>(
        `INSERT INTO platform_invoices (tenant_id, plan_id, invoice_number, amount, currency, period_start, period_end, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'issued') RETURNING *`,
        [input.tenantId, plan.id, invoiceNumber, input.amount, input.currency, input.periodStart, input.periodEnd],
      );
      await this.audit.record(tx, {
        tenantId: null,
        actorUserId: principal.userId,
        scope: 'platform',
        action: 'platform_invoice.issued',
        resourceType: 'platform_invoice',
        resourceId: res.rows[0]!.id,
        metadata: { invoiceNumber, tenantId: input.tenantId, amount: input.amount, currency: input.currency },
      });
      return res.rows[0];
    });
    return invoice;
  }

  @Patch('invoices/:id/status')
  @RequirePermissions('platform:plans:manage')
  async updateInvoiceStatus(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const { status } = updatePlatformInvoiceStatusSchema.parse(body);
    return this.database.withPlatform(async (tx) => {
      const res = await tx.query(
        `UPDATE platform_invoices
         SET status = $1, paid_at = CASE WHEN $1 = 'paid' THEN NOW() ELSE paid_at END
         WHERE id = $2 RETURNING *`,
        [status, id],
      );
      if (!res.rows[0]) {
        throw new DomainError(HttpStatus.NOT_FOUND, 'INVOICE_NOT_FOUND', 'Platform invoice not found.');
      }
      await this.audit.record(tx, {
        tenantId: null,
        actorUserId: principal.userId,
        scope: 'platform',
        action: 'platform_invoice.status_changed',
        resourceType: 'platform_invoice',
        resourceId: id,
        metadata: { status },
      });
      return res.rows[0];
    });
  }

  @Get('tenants/:id/export-metadata')
  @RequirePermissions('platform:tenants:read')
  async exportTenantMetadata(@Param('id') id: string, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantRes = await this.database.query(
      'SELECT id, name, slug, status, timezone, currency, locale, created_at FROM tenants WHERE id = $1',
      [id],
    );
    if (!tenantRes.rows[0]) {
      throw new DomainError(HttpStatus.NOT_FOUND, 'TENANT_NOT_FOUND', 'Tenant not found.');
    }
    const result = await this.database.withPlatform(async (tx) => {
      const branding = await tx.query('SELECT * FROM tenant_branding WHERE tenant_id = $1', [id]);
      const subscriptions = await tx.query(
        `SELECT ts.status, sp.code AS plan_code, ts.period_start, ts.period_end
         FROM tenant_subscriptions ts INNER JOIN subscription_plans sp ON sp.id = ts.plan_id
         WHERE ts.tenant_id = $1 ORDER BY ts.created_at DESC`,
        [id],
      );
      const invoices = await tx.query(
        'SELECT invoice_number, amount::text, currency, period_start::text, period_end::text, status FROM platform_invoices WHERE tenant_id = $1 ORDER BY created_at DESC',
        [id],
      );
      await this.audit.record(tx, {
        tenantId: null,
        actorUserId: principal.userId,
        scope: 'platform',
        action: 'tenant.metadata_exported',
        resourceType: 'tenant',
        resourceId: id,
      });
      return {
        exportedAt: new Date().toISOString(),
        scope: 'platform_commercial_metadata_only',
        note: 'Confidential church records (members, donations, pastoral notes, children) are excluded by privacy boundary.',
        tenant: tenantRes.rows[0],
        branding: branding.rows[0] ?? null,
        subscriptions: subscriptions.rows,
        invoices: invoices.rows,
      };
    });
    return result;
  }

  @Get('audit-logs')
  @RequirePermissions('platform:audit:read')
  async auditLogs() {
    return this.database.withPlatform(async (tx) => {
      const res = await tx.query(
        "SELECT id, actor_user_id, action, resource_type, resource_id, metadata_json, created_at FROM audit_logs WHERE scope = 'platform' ORDER BY created_at DESC LIMIT 100",
      );
      return res.rows;
    });
  }
}

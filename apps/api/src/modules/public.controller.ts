import { Body, Controller, Get, HttpStatus, Inject, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  accountDeletionRequestSchema,
  createPrayerRequestSchema,
  createVisitorSchema,
} from '@church-connect/validation';
import { Public } from '../common/auth.guard';
import { DatabaseService } from '../common/database.service';
import { DomainError } from '../common/errors';
import {
  serializeBranch,
  serializeEvent,
  serializeFund,
  serializeMinistry,
  serializeService,
} from '../common/serializers';

@ApiTags('public')
@Public()
@Controller('api/v1/public/:slug')
export class PublicSiteController {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  private async resolveActiveTenant(slug: string) {
    const res = await this.database.query<{
      id: string;
      name: string;
      slug: string;
      timezone: string;
      currency: string;
      status: string;
    }>('SELECT id, name, slug, timezone, currency, status FROM tenants WHERE slug = $1', [slug]);
    const tenant = res.rows[0];
    if (!tenant || tenant.status !== 'active') {
      throw new DomainError(HttpStatus.NOT_FOUND, 'TENANT_NOT_FOUND', 'Church environment not found.');
    }
    return tenant;
  }

  @Get('site')
  async getSite(@Param('slug') slug: string) {
    const tenant = await this.resolveActiveTenant(slug);
    return this.database.withTenant(tenant.id, async (tx) => {
      const brandingRes = await tx.query<{
        tenant_id: string;
        display_name: string;
        short_name: string;
        tagline: string;
        logo_url: string | null;
        favicon_url: string | null;
        primary_color: string;
        secondary_color: string;
        accent_color: string;
        font_family: string;
        theme_mode: 'light' | 'system';
      }>('SELECT * FROM tenant_branding WHERE tenant_id = $1', [tenant.id]);

      const servicesRes = await tx.query(
        'SELECT id, tenant_id, branch_id, name, service_type, day_of_week, start_time, is_active FROM services WHERE is_active = TRUE ORDER BY day_of_week, start_time',
      );
      const ministriesRes = await tx.query(
        "SELECT id, tenant_id, branch_id, name, category, description, status FROM ministries WHERE status = 'active' ORDER BY name",
      );
      const eventsRes = await tx.query(
        "SELECT id, tenant_id, branch_id, title, description, location, starts_at, ends_at, capacity, is_public, status FROM events WHERE is_public = TRUE AND status = 'published' ORDER BY starts_at LIMIT 12",
      );
      const branchesRes = await tx.query(
        "SELECT id, tenant_id, name, code, city, country, address, is_headquarters, status FROM branches WHERE status = 'active' ORDER BY is_headquarters DESC, name",
      );
      const fundsRes = await tx.query(
        'SELECT id, name, code, restricted, currency FROM funds WHERE is_active = TRUE ORDER BY name',
      );
      const cmsRes = await tx.query(
        'SELECT slug, title, summary, body FROM cms_pages WHERE is_published = TRUE ORDER BY slug',
      );
      const mpesaRes = await tx.query<{ status: string }>(
        "SELECT status FROM integration_connections WHERE provider = 'mpesa_daraja' LIMIT 1",
      );

      const b = brandingRes.rows[0];
      return {
        tenant: {
          id: tenant.id,
          name: tenant.name,
          slug: tenant.slug,
          timezone: tenant.timezone,
          currency: tenant.currency.trim(),
        },
        branding: {
          tenantId: tenant.id,
          displayName: b?.display_name ?? tenant.name,
          shortName: b?.short_name ?? tenant.name.slice(0, 3).toUpperCase(),
          tagline: b?.tagline ?? '',
          logoUrl: b?.logo_url ?? null,
          faviconUrl: b?.favicon_url ?? null,
          primaryColor: b?.primary_color?.trim() ?? '#0B1F3A',
          secondaryColor: b?.secondary_color?.trim() ?? '#1E3A5F',
          accentColor: b?.accent_color?.trim() ?? '#C69C4A',
          fontFamily: b?.font_family ?? 'Inter',
          themeMode: b?.theme_mode ?? 'light',
        },
        services: servicesRes.rows.map((r) => serializeService(r as Record<string, any>)),
        ministries: ministriesRes.rows.map((r) => serializeMinistry(r as Record<string, any>)),
        events: eventsRes.rows.map((r) => serializeEvent(r as Record<string, any>)),
        branches: branchesRes.rows.map((r) => serializeBranch(r as Record<string, any>)),
        funds: fundsRes.rows.map((r) => serializeFund(r as Record<string, any>)),
        cmsPages: cmsRes.rows,
        integrationState: {
          mpesa: mpesaRes.rows[0]?.status ?? 'pending_configuration',
        },
      };
    });
  }

  @Get('events')
  async publicEvents(@Param('slug') slug: string) {
    const tenant = await this.resolveActiveTenant(slug);
    return this.database.withTenant(tenant.id, async (tx) => {
      const res = await tx.query(
        "SELECT id, tenant_id, branch_id, title, description, location, starts_at, ends_at, capacity, is_public, status FROM events WHERE is_public = TRUE AND status = 'published' ORDER BY starts_at LIMIT 50",
      );
      return res.rows.map((r) => serializeEvent(r as Record<string, any>));
    });
  }

  @Get('sermons')
  async publicSermons(@Param('slug') slug: string, @Query('q') q?: string) {
    const tenant = await this.resolveActiveTenant(slug);
    const term = (q ?? '').trim();
    return this.database.withTenant(tenant.id, async (tx) => {
      if (!term) {
        const res = await tx.query(
          'SELECT id, title, speaker_name, scripture_reference, summary, published_at FROM sermons WHERE published_at IS NOT NULL ORDER BY published_at DESC LIMIT 50',
        );
        return res.rows;
      }
      const res = await tx.query(
        `SELECT id, title, speaker_name, scripture_reference, summary, published_at
         FROM sermons
         WHERE published_at IS NOT NULL AND search_vector @@ plainto_tsquery('english', $1)
         ORDER BY published_at DESC LIMIT 50`,
        [term],
      );
      return res.rows;
    });
  }

  @Get('reading-plans')
  async publicReadingPlans(@Param('slug') slug: string) {
    const tenant = await this.resolveActiveTenant(slug);
    return this.database.withTenant(tenant.id, async (tx) => {
      const res = await tx.query('SELECT id, title, source, duration_days FROM bible_reading_plans ORDER BY title');
      return res.rows;
    });
  }

  @Post('visitors')
  async submitVisitor(@Param('slug') slug: string, @Body() body: unknown) {
    const tenant = await this.resolveActiveTenant(slug);
    const input = createVisitorSchema.parse(body);
    return this.database.withTenant(tenant.id, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `INSERT INTO visitor_records (tenant_id, branch_id, first_name, last_name, email, phone, visitor_source, notes, consent_contact)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [
          tenant.id,
          input.branchId ?? null,
          input.firstName,
          input.lastName,
          input.email ?? null,
          input.phone ?? null,
          input.visitorSource,
          input.notes ?? null,
          input.consentContact,
        ],
      );
      return { id: res.rows[0]!.id, message: 'Thank you. Your visitor registration has been received.' };
    });
  }

  @Post('prayer-requests')
  async submitPrayer(@Param('slug') slug: string, @Body() body: unknown) {
    const tenant = await this.resolveActiveTenant(slug);
    const input = createPrayerRequestSchema.parse(body);
    return this.database.withTenant(tenant.id, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `INSERT INTO prayer_requests (tenant_id, title, body, visibility, is_anonymous)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [tenant.id, input.title, input.body, input.visibility, input.isAnonymous],
      );
      return { id: res.rows[0]!.id, message: 'Your prayer request has been received securely.' };
    });
  }

  @Post('account-deletion-requests')
  async requestAccountDeletion(@Param('slug') slug: string, @Body() body: unknown) {
    const tenant = await this.resolveActiveTenant(slug);
    const input = accountDeletionRequestSchema.parse(body);
    return this.database.withTenant(tenant.id, async (tx) => {
      const res = await tx.query<{ id: string; status: string }>(
        `INSERT INTO data_subject_requests (tenant_id, requester_email, requester_phone, request_type, reason, status)
         VALUES ($1, $2, $3, 'account_deletion', $4, 'pending') RETURNING id, status`,
        [tenant.id, input.email.toLowerCase(), input.phone ?? null, input.reason ?? null],
      );
      return {
        id: res.rows[0]!.id,
        status: res.rows[0]!.status,
        message: 'Account deletion request logged for identity verification and processing.',
      };
    });
  }
}

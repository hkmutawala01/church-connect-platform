import { Body, Controller, Get, HttpStatus, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { randomBytes } from 'node:crypto';
import type { AuthenticatedPrincipal } from '@church-connect/types';
import {
  assignVolunteerSchema,
  checkinSchema,
  createAnnouncementSchema,
  createAttendanceSessionSchema,
  createBranchSchema,
  createEventRegistrationSchema,
  createEventSchema,
  createFollowupSchema,
  createGroupSchema,
  createMemberSchema,
  createMinistrySchema,
  createSermonSchema,
  createServiceSchema,
  createVisitorSchema,
  createVolunteerSchema,
  createVolunteerShiftSchema,
  importMembersSchema,
  paginationSchema,
  createMembershipSchema,
  updateMembershipSchema,
  updateBrandingSchema,
  updateDsrStatusSchema,
} from '@church-connect/validation';
import { generateOpaqueToken, sha256Hex } from '@church-connect/auth';
import { AuditService } from '../common/audit.service';
import { CurrentPrincipal, RequirePermissions } from '../common/auth.guard';
import { assertRecordBranch, branchScopeId, enforceBranchWrite } from '../common/branch-scope';
import { DatabaseService } from '../common/database.service';
import { RequireFeature } from '../common/entitlement.guard';
import { DomainError } from '../common/errors';
import {
  serializeBranch,
  serializeEvent,
  serializeGroup,
  serializeMember,
  serializeMinistry,
  serializeService,
  serializeVisitor,
} from '../common/serializers';

function requireTenantId(principal: AuthenticatedPrincipal): string {
  if (!principal.activeTenantId) {
    throw new DomainError(HttpStatus.BAD_REQUEST, 'NO_ACTIVE_TENANT', 'An active church tenant context is required.');
  }
  return principal.activeTenantId;
}

@ApiTags('operations')
@ApiBearerAuth()
@Controller('api/v1')
export class OperationsController {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Get('tenant/current')
  @RequirePermissions('tenant:settings:read')
  async currentTenant(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const t = await tx.query('SELECT id, name, slug, status, timezone, currency, locale FROM tenants WHERE id = $1', [tenantId]);
      const b = await tx.query('SELECT * FROM tenant_branding WHERE tenant_id = $1', [tenantId]);
      return { tenant: t.rows[0], branding: b.rows[0] ?? null };
    });
  }

  @Patch('tenant/branding')
  @RequirePermissions('tenant:settings:write')
  async updateBranding(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = updateBrandingSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `UPDATE tenant_branding
         SET display_name = COALESCE($1, display_name),
             short_name = COALESCE($2, short_name),
             tagline = COALESCE($3, tagline),
             logo_url = COALESCE($4, logo_url),
             favicon_url = COALESCE($5, favicon_url),
             primary_color = COALESCE($6, primary_color),
             secondary_color = COALESCE($7, secondary_color),
             accent_color = COALESCE($8, accent_color),
             font_family = COALESCE($9, font_family),
             updated_at = NOW()
         WHERE tenant_id = $10
         RETURNING *`,
        [
          input.displayName ?? null,
          input.shortName ?? null,
          input.tagline ?? null,
          input.logoUrl ?? null,
          input.faviconUrl ?? null,
          input.primaryColor ?? null,
          input.secondaryColor ?? null,
          input.accentColor ?? null,
          input.fontFamily ?? null,
          tenantId,
        ],
      );
      await this.audit.record(tx, {
        tenantId,
        actorUserId: principal.userId,
        scope: 'tenant',
        action: 'tenant.branding_updated',
        resourceType: 'tenant_branding',
        resourceId: tenantId,
      });
      return res.rows[0];
    });
  }

  @Get('tenant/branches')
  @RequirePermissions('tenant:settings:read')
  async listBranches(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const branchId = branchScopeId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = branchId
        ? await tx.query('SELECT * FROM branches WHERE id = $1 ORDER BY is_headquarters DESC, name', [branchId])
        : await tx.query('SELECT * FROM branches ORDER BY is_headquarters DESC, name');
      return res.rows.map((r) => serializeBranch(r as Record<string, any>));
    });
  }

  @Post('tenant/branches')
  @RequirePermissions('tenant:branches:manage')
  async createBranch(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createBranchSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `INSERT INTO branches (tenant_id, name, code, city, country, address, is_headquarters)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [tenantId, input.name, input.code, input.city ?? null, input.country, input.address ?? null, input.isHeadquarters],
      );
      await this.audit.record(tx, {
        tenantId,
        actorUserId: principal.userId,
        scope: 'tenant',
        action: 'branch.created',
        resourceType: 'branch',
        resourceId: res.rows[0]!.id,
      });
      return res.rows[0];
    });
  }

  @Get('dashboard/admin')
  @RequirePermissions('dashboard:admin')
  async adminDashboard(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const branchId = branchScopeId(principal);
    const canSeeFinance = principal.permissions.includes('finance:summary:read');
    return this.database.withTenant(tenantId, async (tx) => {
      const counts = await tx.query<{
        members: string;
        visitors: string;
        ministries: string;
        groups: string;
        upcoming_events: string;
        open_prayers: string;
      }>(
        `SELECT
           (SELECT COUNT(*) FROM members WHERE membership_status <> 'archived' AND ($1::uuid IS NULL OR branch_id = $1::uuid)) AS members,
           (SELECT COUNT(*) FROM visitor_records WHERE followup_status IN ('new', 'assigned') AND ($1::uuid IS NULL OR branch_id = $1::uuid)) AS visitors,
           (SELECT COUNT(*) FROM ministries WHERE status = 'active' AND ($1::uuid IS NULL OR branch_id = $1::uuid OR branch_id IS NULL)) AS ministries,
           (SELECT COUNT(*) FROM small_groups WHERE status = 'active' AND ($1::uuid IS NULL OR branch_id = $1::uuid OR branch_id IS NULL)) AS groups,
           (SELECT COUNT(*) FROM events WHERE status = 'published' AND starts_at >= NOW() AND ($1::uuid IS NULL OR branch_id = $1::uuid OR branch_id IS NULL)) AS upcoming_events,
           (SELECT COUNT(*) FROM prayer_requests WHERE status IN ('open', 'assigned', 'praying')) AS open_prayers`,
        [branchId],
      );
      const attendance = await tx.query<{ total: string }>(
        `SELECT COUNT(*) AS total
         FROM attendance_records ar
         INNER JOIN attendance_sessions s ON s.id = ar.session_id
         INNER JOIN services sv ON sv.id = s.service_id
         WHERE ($1::uuid IS NULL OR sv.branch_id = $1::uuid OR sv.branch_id IS NULL)`,
        [branchId],
      );
      let givingTotal: string | null = null;
      if (canSeeFinance) {
        const fin = await tx.query<{ total: string }>(
          "SELECT COALESCE(SUM(amount), 0)::text AS total FROM donations WHERE status = 'confirmed'",
        );
        givingTotal = fin.rows[0]?.total ?? '0.00';
      }
      return {
        membersCount: Number(counts.rows[0]?.members ?? 0),
        pendingVisitorsCount: Number(counts.rows[0]?.visitors ?? 0),
        ministriesCount: Number(counts.rows[0]?.ministries ?? 0),
        groupsCount: Number(counts.rows[0]?.groups ?? 0),
        upcomingEventsCount: Number(counts.rows[0]?.upcoming_events ?? 0),
        openPrayerCount: Number(counts.rows[0]?.open_prayers ?? 0),
        totalCheckins: Number(attendance.rows[0]?.total ?? 0),
        givingSummaryTotal: givingTotal,
      };
    });
  }

  @Get('dashboard/pastor')
  @RequirePermissions('dashboard:pastor')
  async pastorDashboard(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const branchId = branchScopeId(principal);
    const canSeeFinanceSummary = principal.permissions.includes('finance:summary:read');
    return this.database.withTenant(tenantId, async (tx) => {
      const counts = await tx.query<{
        members: string;
        followups: string;
        prayers: string;
        branches: string;
      }>(
        `SELECT
           (SELECT COUNT(*) FROM members WHERE membership_status = 'active' AND ($1::uuid IS NULL OR branch_id = $1::uuid)) AS members,
           (SELECT COUNT(*) FROM visitor_records WHERE followup_status IN ('new', 'assigned') AND ($1::uuid IS NULL OR branch_id = $1::uuid)) AS followups,
           (SELECT COUNT(*) FROM prayer_requests WHERE status IN ('open', 'assigned', 'praying')) AS prayers,
           (SELECT COUNT(*) FROM branches WHERE status = 'active' AND ($1::uuid IS NULL OR id = $1::uuid)) AS branches`,
        [branchId],
      );
      let aggregatedGiving: string | null = null;
      if (canSeeFinanceSummary) {
        const fin = await tx.query<{ total: string }>(
          "SELECT COALESCE(SUM(amount), 0)::text AS total FROM donations WHERE status = 'confirmed'",
        );
        aggregatedGiving = fin.rows[0]?.total ?? '0.00';
      }
      return {
        activeMembers: Number(counts.rows[0]?.members ?? 0),
        openVisitorFollowups: Number(counts.rows[0]?.followups ?? 0),
        activePrayerRequests: Number(counts.rows[0]?.prayers ?? 0),
        activeBranches: Number(counts.rows[0]?.branches ?? 0),
        aggregatedGiving,
        note: 'Individual donor identities and private counselling notes require explicit permission grants.',
      };
    });
  }

  @Get('members')
  @RequirePermissions('members:read')
  async listMembers(@Query() query: Record<string, unknown>, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const branchId = branchScopeId(principal);
    const { limit, offset } = paginationSchema.parse(query);
    return this.database.withTenant(tenantId, async (tx) => {
      const items = await tx.query(
        `SELECT id, tenant_id, branch_id, membership_number, first_name, last_name, email, phone, membership_status, joined_at, created_at
         FROM members
         WHERE ($1::uuid IS NULL OR branch_id = $1::uuid)
         ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
        [branchId, limit, offset],
      );
      const count = await tx.query<{ total: string }>(
        'SELECT COUNT(*) AS total FROM members WHERE ($1::uuid IS NULL OR branch_id = $1::uuid)',
        [branchId],
      );
      return {
        items: items.rows.map((r) => serializeMember(r as Record<string, any>)),
        total: Number(count.rows[0]?.total ?? 0),
        limit,
        offset,
      };
    });
  }

  @Post('members')
  @RequirePermissions('members:write')
  async createMember(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createMemberSchema.parse(body);
    const branchId = enforceBranchWrite(principal, input.branchId ?? null);
    const membershipNumber = `MEM-${Date.now().toString(36).toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`;
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `INSERT INTO members (tenant_id, branch_id, membership_number, first_name, last_name, email, phone, membership_status, joined_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
        [
          tenantId,
          branchId,
          membershipNumber,
          input.firstName,
          input.lastName,
          input.email ?? null,
          input.phone ?? null,
          input.membershipStatus,
          input.joinedAt ?? new Date().toISOString(),
        ],
      );
      await this.audit.record(tx, {
        tenantId,
        actorUserId: principal.userId,
        scope: 'tenant',
        action: 'member.created',
        resourceType: 'member',
        resourceId: res.rows[0]!.id,
      });
      return serializeMember(res.rows[0] as Record<string, any>);
    });
  }

  @Post('members/import')
  @RequirePermissions('members:write')
  async importMembers(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const { rows } = importMembersSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      let imported = 0;
      let skippedDuplicates = 0;
      const ids: string[] = [];

      for (const row of rows) {
        if (row.email || row.phone) {
          const dup = await tx.query<{ id: string }>(
            `SELECT id FROM members
             WHERE (email IS NOT NULL AND lower(email) = lower($1))
                OR (phone IS NOT NULL AND phone = $2)
             LIMIT 1`,
            [row.email ?? '', row.phone ?? ''],
          );
          if (dup.rows.length > 0) {
            skippedDuplicates += 1;
            continue;
          }
        }
        const membershipNumber = `MEM-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString('hex').toUpperCase()}`;
        const res = await tx.query<{ id: string }>(
          `INSERT INTO members (tenant_id, branch_id, membership_number, first_name, last_name, email, phone, membership_status, joined_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
          [
            tenantId,
            enforceBranchWrite(principal, row.branchId ?? null),
            membershipNumber,
            row.firstName,
            row.lastName,
            row.email ?? null,
            row.phone ?? null,
            row.membershipStatus,
            row.joinedAt ?? new Date().toISOString(),
          ],
        );
        ids.push(res.rows[0]!.id);
        imported += 1;
      }

      await this.audit.record(tx, {
        tenantId,
        actorUserId: principal.userId,
        scope: 'tenant',
        action: 'member.bulk_imported',
        resourceType: 'member',
        metadata: { imported, skippedDuplicates },
      });

      return { imported, skippedDuplicates, ids };
    });
  }

  @Get('visitors')
  @RequirePermissions('visitors:read')
  async listVisitors(@Query() query: Record<string, unknown>, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const branchId = branchScopeId(principal);
    const { limit, offset } = paginationSchema.parse(query);
    return this.database.withTenant(tenantId, async (tx) => {
      const items = await tx.query(
        `SELECT * FROM visitor_records
         WHERE ($1::uuid IS NULL OR branch_id = $1::uuid)
         ORDER BY visited_at DESC LIMIT $2 OFFSET $3`,
        [branchId, limit, offset],
      );
      const count = await tx.query<{ total: string }>(
        'SELECT COUNT(*) AS total FROM visitor_records WHERE ($1::uuid IS NULL OR branch_id = $1::uuid)',
        [branchId],
      );
      return {
        items: items.rows.map((r) => serializeVisitor(r as Record<string, any>)),
        total: Number(count.rows[0]?.total ?? 0),
        limit,
        offset,
      };
    });
  }

  @Post('visitors')
  @RequirePermissions('visitors:write')
  async createVisitor(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createVisitorSchema.parse(body);
    const branchId = enforceBranchWrite(principal, input.branchId ?? null);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `INSERT INTO visitor_records (tenant_id, branch_id, first_name, last_name, email, phone, visitor_source, notes, consent_contact)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
        [
          tenantId,
          branchId,
          input.firstName,
          input.lastName,
          input.email ?? null,
          input.phone ?? null,
          input.visitorSource,
          input.notes ?? null,
          input.consentContact,
        ],
      );
      await this.audit.record(tx, {
        tenantId,
        actorUserId: principal.userId,
        scope: 'tenant',
        action: 'visitor.created',
        resourceType: 'visitor',
        resourceId: res.rows[0]!.id,
      });
      return serializeVisitor(res.rows[0] as Record<string, any>);
    });
  }

  @Post('visitors/:id/followups')
  @RequirePermissions('visitors:write')
  async addFollowup(
    @Param('id') visitorId: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const tenantId = requireTenantId(principal);
    const input = createFollowupSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const visitorRes = await tx.query<{ branch_id: string | null }>(
        'SELECT branch_id FROM visitor_records WHERE id = $1',
        [visitorId],
      );
      if (!visitorRes.rows[0]) {
        throw new DomainError(HttpStatus.NOT_FOUND, 'VISITOR_NOT_FOUND', 'Visitor record not found.');
      }
      assertRecordBranch(principal, visitorRes.rows[0].branch_id);
      const act = await tx.query(
        `INSERT INTO followup_activities (tenant_id, visitor_id, actor_user_id, activity_type, notes)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [tenantId, visitorId, principal.userId, input.activityType, input.notes],
      );
      if (input.followupStatus) {
        await tx.query('UPDATE visitor_records SET followup_status = $1, updated_at = NOW() WHERE id = $2', [
          input.followupStatus,
          visitorId,
        ]);
      }
      return act.rows[0];
    });
  }

  @Get('attendance/services')
  @RequirePermissions('attendance:read')
  async listServices(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const branchId = branchScopeId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `SELECT * FROM services
         WHERE ($1::uuid IS NULL OR branch_id = $1::uuid OR branch_id IS NULL)
         ORDER BY day_of_week, start_time`,
        [branchId],
      );
      return res.rows.map((r) => serializeService(r as Record<string, any>));
    });
  }

  @Post('attendance/services')
  @RequirePermissions('attendance:write')
  async createService(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createServiceSchema.parse(body);
    const branchId = enforceBranchWrite(principal, input.branchId ?? null);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `INSERT INTO services (tenant_id, branch_id, name, service_type, day_of_week, start_time)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [tenantId, branchId, input.name, input.serviceType, input.dayOfWeek, input.startTime],
      );
      return serializeService(res.rows[0] as Record<string, any>);
    });
  }

  @Get('attendance/sessions')
  @RequirePermissions('attendance:read')
  async listSessions(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const branchId = branchScopeId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `SELECT s.id, s.service_id, sv.name AS service_name, s.session_date, s.status, s.notes,
                COUNT(ar.id)::int AS checkin_count
         FROM attendance_sessions s
         INNER JOIN services sv ON sv.id = s.service_id
         LEFT JOIN attendance_records ar ON ar.session_id = s.id
         WHERE ($1::uuid IS NULL OR sv.branch_id = $1::uuid OR sv.branch_id IS NULL)
         GROUP BY s.id, sv.name
         ORDER BY s.session_date DESC
         LIMIT 50`,
        [branchId],
      );
      return res.rows;
    });
  }

  @Post('attendance/sessions')
  @RequirePermissions('attendance:write')
  async createSession(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createAttendanceSessionSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const svcRes = await tx.query<{ branch_id: string | null }>('SELECT branch_id FROM services WHERE id = $1', [
        input.serviceId,
      ]);
      if (!svcRes.rows[0]) {
        throw new DomainError(HttpStatus.NOT_FOUND, 'SERVICE_NOT_FOUND', 'Service not found.');
      }
      if (svcRes.rows[0].branch_id) {
        assertRecordBranch(principal, svcRes.rows[0].branch_id);
      }
      const res = await tx.query(
        `INSERT INTO attendance_sessions (tenant_id, service_id, session_date, notes)
         VALUES ($1, $2, $3, $4) RETURNING *`,
        [tenantId, input.serviceId, input.sessionDate, input.notes ?? null],
      );
      return res.rows[0];
    });
  }

  @Post('attendance/sessions/:id/checkins')
  @RequirePermissions('attendance:write')
  async checkin(
    @Param('id') sessionId: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const tenantId = requireTenantId(principal);
    const input = checkinSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const scopeRes = await tx.query<{ service_branch_id: string | null; member_branch_id: string | null }>(
        `SELECT sv.branch_id AS service_branch_id, m.branch_id AS member_branch_id
         FROM attendance_sessions s
         INNER JOIN services sv ON sv.id = s.service_id
         CROSS JOIN members m
         WHERE s.id = $1 AND m.id = $2`,
        [sessionId, input.memberId],
      );
      const scope = scopeRes.rows[0];
      if (!scope) {
        throw new DomainError(HttpStatus.BAD_REQUEST, 'INVALID_ATTENDANCE_REFERENCE', 'Session or member does not exist within this tenant.');
      }
      if (scope.service_branch_id) assertRecordBranch(principal, scope.service_branch_id);
      assertRecordBranch(principal, scope.member_branch_id);
      if (input.idempotencyKey) {
        const existing = await tx.query(
          'SELECT * FROM attendance_records WHERE idempotency_key = $1',
          [input.idempotencyKey],
        );
        if (existing.rows[0]) {
          return { ...existing.rows[0], deduplicated: true };
        }
      }
      const res = await tx.query(
        `INSERT INTO attendance_records (tenant_id, session_id, member_id, checkin_method, idempotency_key)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [tenantId, sessionId, input.memberId, input.method, input.idempotencyKey ?? null],
      );
      return res.rows[0];
    });
  }

  @Get('attendance/summary')
  @RequirePermissions('attendance:read')
  async attendanceSummary(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const branchId = branchScopeId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `SELECT s.session_date::text AS date, sv.name AS service_name, COUNT(ar.id)::int AS count
         FROM attendance_sessions s
         INNER JOIN services sv ON sv.id = s.service_id
         LEFT JOIN attendance_records ar ON ar.session_id = s.id
         WHERE ($1::uuid IS NULL OR sv.branch_id = $1::uuid OR sv.branch_id IS NULL)
         GROUP BY s.id, s.session_date, sv.name
         ORDER BY s.session_date ASC
         LIMIT 12`,
        [branchId],
      );
      return res.rows;
    });
  }

  @Get('ministries')
  @RequirePermissions('ministries:read')
  async listMinistries(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const branchId = branchScopeId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `SELECT * FROM ministries
         WHERE ($1::uuid IS NULL OR branch_id = $1::uuid OR branch_id IS NULL)
         ORDER BY name`,
        [branchId],
      );
      return res.rows.map((r) => serializeMinistry(r as Record<string, any>));
    });
  }

  @Post('ministries')
  @RequirePermissions('ministries:write')
  async createMinistry(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createMinistrySchema.parse(body);
    const branchId = enforceBranchWrite(principal, input.branchId ?? null);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `INSERT INTO ministries (tenant_id, branch_id, name, category, description)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [tenantId, branchId, input.name, input.category, input.description ?? null],
      );
      return serializeMinistry(res.rows[0] as Record<string, any>);
    });
  }

  @Get('groups')
  @RequirePermissions('groups:read')
  async listGroups(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const branchId = branchScopeId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `SELECT * FROM small_groups
         WHERE ($1::uuid IS NULL OR branch_id = $1::uuid OR branch_id IS NULL)
         ORDER BY name`,
        [branchId],
      );
      return res.rows.map((r) => serializeGroup(r as Record<string, any>));
    });
  }

  @Post('groups')
  @RequirePermissions('groups:write')
  async createGroup(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createGroupSchema.parse(body);
    const branchId = enforceBranchWrite(principal, input.branchId ?? null);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `INSERT INTO small_groups (tenant_id, branch_id, name, location, meeting_day, meeting_time)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [tenantId, branchId, input.name, input.location ?? null, input.meetingDay ?? null, input.meetingTime ?? null],
      );
      return serializeGroup(res.rows[0] as Record<string, any>);
    });
  }

  @Get('events')
  @RequirePermissions('events:read')
  async listEvents(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const branchId = branchScopeId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `SELECT * FROM events
         WHERE ($1::uuid IS NULL OR branch_id = $1::uuid OR branch_id IS NULL)
         ORDER BY starts_at DESC LIMIT 100`,
        [branchId],
      );
      return res.rows.map((r) => serializeEvent(r as Record<string, any>));
    });
  }

  @Post('events')
  @RequirePermissions('events:write')
  async createEvent(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createEventSchema.parse(body);
    const branchId = enforceBranchWrite(principal, input.branchId ?? null);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `INSERT INTO events (tenant_id, branch_id, title, description, location, starts_at, ends_at, capacity, is_public, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
        [
          tenantId,
          branchId,
          input.title,
          input.description ?? null,
          input.location ?? null,
          input.startsAt,
          input.endsAt,
          input.capacity ?? null,
          input.isPublic,
          input.status,
        ],
      );
      return serializeEvent(res.rows[0] as Record<string, any>);
    });
  }

  @Get('events/:id/registrations')
  @RequirePermissions('events:read')
  async listEventRegistrations(@Param('id') eventId: string, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const evRes = await tx.query<{ branch_id: string | null }>('SELECT branch_id FROM events WHERE id = $1', [eventId]);
      if (!evRes.rows[0]) {
        throw new DomainError(HttpStatus.NOT_FOUND, 'EVENT_NOT_FOUND', 'Event not found.');
      }
      if (evRes.rows[0].branch_id) assertRecordBranch(principal, evRes.rows[0].branch_id);
      const res = await tx.query(
        `SELECT r.id, r.event_id, r.member_id, r.guest_name, r.guest_email, r.status, r.created_at,
                t.ticket_code, c.checked_in_at
         FROM event_registrations r
         LEFT JOIN event_tickets t ON t.registration_id = r.id
         LEFT JOIN event_checkins c ON c.ticket_id = t.id
         WHERE r.event_id = $1
         ORDER BY r.created_at DESC`,
        [eventId],
      );
      return res.rows;
    });
  }

  @Post('events/:id/registrations')
  @RequirePermissions('events:write')
  async registerForEvent(
    @Param('id') eventId: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const tenantId = requireTenantId(principal);
    const input = createEventRegistrationSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const evRes = await tx.query<{ capacity: number | null; branch_id: string | null }>(
        'SELECT capacity, branch_id FROM events WHERE id = $1 FOR UPDATE',
        [eventId],
      );
      const ev = evRes.rows[0];
      if (!ev) {
        throw new DomainError(HttpStatus.NOT_FOUND, 'EVENT_NOT_FOUND', 'Event not found.');
      }
      if (ev.branch_id) assertRecordBranch(principal, ev.branch_id);
      if (input.memberId) {
        const dup = await tx.query<{ id: string }>(
          "SELECT id FROM event_registrations WHERE event_id = $1 AND member_id = $2 AND status <> 'cancelled' LIMIT 1",
          [eventId, input.memberId],
        );
        if (dup.rows[0]) {
          throw new DomainError(HttpStatus.CONFLICT, 'ALREADY_REGISTERED', 'This member is already registered for the event.');
        }
      }
      let status: 'confirmed' | 'waitlisted' = 'confirmed';
      if (ev.capacity !== null) {
        const countRes = await tx.query<{ total: string }>(
          "SELECT COUNT(*) AS total FROM event_registrations WHERE event_id = $1 AND status = 'confirmed'",
          [eventId],
        );
        if (Number(countRes.rows[0]?.total ?? 0) >= ev.capacity) {
          status = 'waitlisted';
        }
      }
      const regRes = await tx.query<{ id: string }>(
        `INSERT INTO event_registrations (tenant_id, event_id, member_id, guest_name, guest_email, status)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [tenantId, eventId, input.memberId ?? null, input.guestName ?? null, input.guestEmail ?? null, status],
      );
      const regId = regRes.rows[0]!.id;
      let ticketCode: string | null = null;
      if (status === 'confirmed') {
        ticketCode = `TCK-${randomBytes(4).toString('hex').toUpperCase()}`;
        await tx.query(
          'INSERT INTO event_tickets (tenant_id, registration_id, ticket_code) VALUES ($1, $2, $3)',
          [tenantId, regId, ticketCode],
        );
      }
      return { registrationId: regId, eventId, status, ticketCode };
    });
  }

  @Post('events/tickets/:code/checkin')
  @RequirePermissions('events:write')
  async checkinEventTicket(@Param('code') ticketCode: string, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query<{ id: string; registration_status: string; branch_id: string | null }>(
        `SELECT t.id, r.status AS registration_status, e.branch_id
         FROM event_tickets t
         INNER JOIN event_registrations r ON r.id = t.registration_id
         INNER JOIN events e ON e.id = r.event_id
         WHERE t.ticket_code = $1`,
        [ticketCode],
      );
      const ticket = res.rows[0];
      if (!ticket) {
        throw new DomainError(HttpStatus.NOT_FOUND, 'TICKET_NOT_FOUND', 'Event ticket code not found.');
      }
      if (ticket.branch_id) assertRecordBranch(principal, ticket.branch_id);
      if (ticket.registration_status !== 'confirmed') {
        throw new DomainError(
          HttpStatus.CONFLICT,
          'REGISTRATION_NOT_CONFIRMED',
          'Only confirmed event registrations may be checked in.',
        );
      }
      const checkin = await tx.query(
        'INSERT INTO event_checkins (tenant_id, ticket_id) VALUES ($1, $2) RETURNING *',
        [tenantId, ticket.id],
      );
      return checkin.rows[0];
    });
  }

  @Get('volunteers')
  @RequirePermissions('volunteers:manage')
  @RequireFeature('volunteers')
  async listVolunteers(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `SELECT v.id, v.member_id, v.status, m.first_name, m.last_name,
                COALESCE(ARRAY_AGG(vs.skill) FILTER (WHERE vs.skill IS NOT NULL), '{}') AS skills
         FROM volunteers v
         INNER JOIN members m ON m.id = v.member_id
         LEFT JOIN volunteer_skills vs ON vs.volunteer_id = v.id
         GROUP BY v.id, m.first_name, m.last_name
         ORDER BY m.first_name`,
      );
      return res.rows;
    });
  }

  @Post('volunteers')
  @RequirePermissions('volunteers:manage')
  @RequireFeature('volunteers')
  async createVolunteer(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createVolunteerSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const memberRes = await tx.query<{ branch_id: string | null }>('SELECT branch_id FROM members WHERE id = $1', [
        input.memberId,
      ]);
      if (!memberRes.rows[0]) {
        throw new DomainError(HttpStatus.BAD_REQUEST, 'INVALID_MEMBER', 'Member does not exist within this tenant.');
      }
      assertRecordBranch(principal, memberRes.rows[0].branch_id);
      const vRes = await tx.query<{ id: string }>(
        'INSERT INTO volunteers (tenant_id, member_id) VALUES ($1, $2) RETURNING id',
        [tenantId, input.memberId],
      );
      const volunteerId = vRes.rows[0]!.id;
      for (const skill of input.skills) {
        await tx.query(
          'INSERT INTO volunteer_skills (tenant_id, volunteer_id, skill) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
          [tenantId, volunteerId, skill],
        );
      }
      return { id: volunteerId, memberId: input.memberId, skills: input.skills };
    });
  }

  @Get('volunteers/shifts')
  @RequirePermissions('volunteers:manage')
  @RequireFeature('volunteers')
  async listShifts(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query('SELECT * FROM volunteer_shifts ORDER BY starts_at DESC LIMIT 50');
      return res.rows;
    });
  }

  @Post('volunteers/shifts')
  @RequirePermissions('volunteers:manage')
  @RequireFeature('volunteers')
  async createShift(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createVolunteerShiftSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `INSERT INTO volunteer_shifts (tenant_id, event_id, title, starts_at, ends_at)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [tenantId, input.eventId ?? null, input.title, input.startsAt, input.endsAt],
      );
      return res.rows[0];
    });
  }

  @Post('volunteers/shifts/:id/assign')
  @RequirePermissions('volunteers:manage')
  @RequireFeature('volunteers')
  async assignVolunteer(
    @Param('id') shiftId: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const tenantId = requireTenantId(principal);
    const { volunteerId } = assignVolunteerSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const targetRes = await tx.query<{ starts_at: string; ends_at: string }>(
        'SELECT starts_at, ends_at FROM volunteer_shifts WHERE id = $1',
        [shiftId],
      );
      const target = targetRes.rows[0];
      if (!target) {
        throw new DomainError(HttpStatus.NOT_FOUND, 'SHIFT_NOT_FOUND', 'Volunteer shift not found.');
      }
      // Conflict detection: overlap when existing.starts_at < target.ends_at AND existing.ends_at > target.starts_at
      const conflict = await tx.query<{ title: string }>(
        `SELECT vs.title
         FROM volunteer_assignments va
         INNER JOIN volunteer_shifts vs ON vs.id = va.shift_id
         WHERE va.volunteer_id = $1
           AND va.shift_id <> $2
           AND va.status IN ('scheduled', 'confirmed')
           AND vs.starts_at < $4::timestamptz
           AND vs.ends_at > $3::timestamptz
         LIMIT 1`,
        [volunteerId, shiftId, target.starts_at, target.ends_at],
      );
      if (conflict.rows[0]) {
        throw new DomainError(
          HttpStatus.CONFLICT,
          'SHIFT_CONFLICT',
          `Volunteer is already assigned to overlapping shift "${conflict.rows[0].title}".`,
        );
      }
      if (branchScopeId(principal)) {
        const volMember = await tx.query<{ branch_id: string | null }>(
          `SELECT m.branch_id FROM volunteers v INNER JOIN members m ON m.id = v.member_id WHERE v.id = $1`,
          [volunteerId],
        );
        if (!volMember.rows[0]) {
          throw new DomainError(HttpStatus.BAD_REQUEST, 'INVALID_VOLUNTEER', 'Volunteer does not exist within this tenant.');
        }
        assertRecordBranch(principal, volMember.rows[0].branch_id);
      }
      const res = await tx.query(
        'INSERT INTO volunteer_assignments (tenant_id, shift_id, volunteer_id, status) VALUES ($1, $2, $3, $4) RETURNING *',
        [tenantId, shiftId, volunteerId, 'scheduled'],
      );
      return res.rows[0];
    });
  }

  @Get('announcements')
  @RequirePermissions('tenant:settings:read')
  async listAnnouncements(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query('SELECT * FROM announcements ORDER BY created_at DESC LIMIT 50');
      return res.rows;
    });
  }

  @Post('announcements')
  @RequirePermissions('comms:send')
  async createAnnouncement(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createAnnouncementSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `INSERT INTO announcements (tenant_id, title, content, published_at)
         VALUES ($1, $2, $3, $4) RETURNING *`,
        [tenantId, input.title, input.content, input.publishNow ? new Date().toISOString() : null],
      );
      return res.rows[0];
    });
  }

  @Get('sermons')
  @RequirePermissions('tenant:settings:read')
  async listSermons(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query('SELECT id, title, speaker_name, scripture_reference, summary, published_at, created_at FROM sermons ORDER BY created_at DESC LIMIT 50');
      return res.rows;
    });
  }

  @Post('sermons')
  @RequirePermissions('media:manage')
  async createSermon(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createSermonSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `INSERT INTO sermons (tenant_id, title, speaker_name, scripture_reference, summary, published_at)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, title, speaker_name, scripture_reference, summary, published_at`,
        [
          tenantId,
          input.title,
          input.speakerName ?? null,
          input.scriptureReference ?? null,
          input.summary ?? null,
          input.publishNow ? new Date().toISOString() : null,
        ],
      );
      return res.rows[0];
    });
  }

  @Get('privacy/dsr')
  @RequirePermissions('audit:read')
  async listDsr(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query('SELECT * FROM data_subject_requests ORDER BY created_at DESC LIMIT 100');
      return res.rows;
    });
  }

  @Patch('privacy/dsr/:id')
  @RequirePermissions('audit:read')
  async updateDsr(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const tenantId = requireTenantId(principal);
    const { status } = updateDsrStatusSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `UPDATE data_subject_requests
         SET status = $1, resolved_at = CASE WHEN $1 IN ('completed', 'rejected') THEN NOW() ELSE resolved_at END
         WHERE id = $2
         RETURNING *`,
        [status, id],
      );
      if (!res.rows[0]) {
        throw new DomainError(HttpStatus.NOT_FOUND, 'DSR_NOT_FOUND', 'Data subject request not found.');
      }
      await this.audit.record(tx, {
        tenantId,
        actorUserId: principal.userId,
        scope: 'tenant',
        action: 'privacy.dsr_updated',
        resourceType: 'data_subject_request',
        resourceId: id,
        metadata: { status },
      });
      return res.rows[0];
    });
  }

  @Get('privacy/export-member/:memberId')
  @RequirePermissions('audit:read')
  async exportMemberData(@Param('memberId') memberId: string, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const member = await tx.query(
        'SELECT id, membership_number, first_name, last_name, email, phone, membership_status, joined_at FROM members WHERE id = $1',
        [memberId],
      );
      if (!member.rows[0]) {
        throw new DomainError(HttpStatus.NOT_FOUND, 'MEMBER_NOT_FOUND', 'Member not found.');
      }
      const consents = await tx.query(
        'SELECT consent_type, granted, granted_at, withdrawn_at FROM member_consents WHERE member_id = $1',
        [memberId],
      );
      const attendance = await tx.query(
        'SELECT session_id, checkin_method, checked_in_at FROM attendance_records WHERE member_id = $1 ORDER BY checked_in_at DESC',
        [memberId],
      );
      await this.audit.record(tx, {
        tenantId,
        actorUserId: principal.userId,
        scope: 'tenant',
        action: 'privacy.member_exported',
        resourceType: 'member',
        resourceId: memberId,
      });
      return {
        exportedAt: new Date().toISOString(),
        member: member.rows[0],
        consents: consents.rows,
        attendance: attendance.rows,
        note: 'Pastoral notes and children safeguarding records are excluded from standard member exports.',
      };
    });
  }

  @Get('tenant/billing/invoices')
  @RequirePermissions('tenant:settings:read')
  async listTenantPlatformInvoices(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        'SELECT id, invoice_number, amount::text, currency, period_start::text, period_end::text, status, paid_at FROM platform_invoices ORDER BY created_at DESC LIMIT 50',
      );
      return res.rows;
    });
  }

  @Get('audit-logs')
  @RequirePermissions('audit:read')
  async auditLogs(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100');
      return res.rows;
    });
  }

  // =========================================================================
  // Staff membership & role administration
  // =========================================================================
  @Get('tenant/roles')
  @RequirePermissions('tenant:roles:manage')
  async listTenantRoles(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `SELECT id, slug, name, scope, description, is_system
         FROM roles
         WHERE tenant_id IS NULL OR tenant_id = $1
         ORDER BY is_system DESC, name`,
        [tenantId],
      );
      return res.rows;
    });
  }

  @Get('tenant/memberships')
  @RequirePermissions('tenant:roles:manage')
  async listMemberships(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const branchId = branchScopeId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `SELECT tm.id, tm.tenant_id, tm.user_id, tm.branch_id, tm.status, tm.role_id,
                r.slug AS role_slug, r.name AS role_name,
                u.email, u.status AS user_status,
                p.first_name, p.last_name
         FROM tenant_memberships tm
         INNER JOIN roles r ON r.id = tm.role_id
         INNER JOIN users u ON u.id = tm.user_id
         LEFT JOIN user_profiles p ON p.user_id = tm.user_id
         WHERE ($1::uuid IS NULL OR tm.branch_id = $1::uuid OR tm.branch_id IS NULL)
         ORDER BY tm.created_at DESC`,
        [branchId],
      );
      return res.rows.map((r: Record<string, any>) => ({
        id: r.id,
        tenantId: r.tenant_id,
        userId: r.user_id,
        branchId: r.branch_id ?? null,
        status: r.status,
        roleId: r.role_id,
        roleSlug: r.role_slug,
        roleName: r.role_name,
        email: r.email,
        userStatus: r.user_status,
        firstName: r.first_name ?? '',
        lastName: r.last_name ?? '',
      }));
    });
  }

  @Post('tenant/memberships')
  @RequirePermissions('tenant:roles:manage')
  async addMembership(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createMembershipSchema.parse(body);
    const branchId = input.branchId ? enforceBranchWrite(principal, input.branchId) : null;
    return this.database.withTenant(tenantId, async (tx) => {
      const roleRes = await tx.query<{ id: string; slug: string; name: string }>(
        'SELECT id, slug, name FROM roles WHERE slug = $1 AND (tenant_id IS NULL OR tenant_id = $2)',
        [input.roleSlug, tenantId],
      );
      const role = roleRes.rows[0];
      if (!role) {
        throw new DomainError(HttpStatus.BAD_REQUEST, 'INVALID_ROLE', `Role "${input.roleSlug}" not found.`);
      }
      if (branchId) {
        const branchRes = await tx.query<{ id: string }>('SELECT id FROM branches WHERE id = $1', [branchId]);
        if (!branchRes.rows[0]) {
          throw new DomainError(HttpStatus.BAD_REQUEST, 'INVALID_BRANCH', 'Branch not found in this tenant.');
        }
      }
      const email = input.email.toLowerCase();
      const existingUser = await tx.query<{ id: string; status: string; password_hash: string | null }>(
        'SELECT id, status, password_hash FROM users WHERE email = $1',
        [email],
      );
      const existing = existingUser.rows[0];
      if (existing && (existing.status === 'suspended' || existing.status === 'deactivated')) {
        throw new DomainError(
          HttpStatus.CONFLICT,
          'USER_NOT_ACTIVE',
          'Target account is suspended or deactivated and cannot receive a membership.',
        );
      }

      let userId: string;
      let inviteToken: string | null = null;
      if (existing && existing.status === 'active' && existing.password_hash) {
        userId = existing.id;
        await tx.query(
          `INSERT INTO tenant_memberships (tenant_id, user_id, role_id, branch_id, status)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (tenant_id, user_id)
           DO UPDATE SET role_id = EXCLUDED.role_id, branch_id = EXCLUDED.branch_id, status = EXCLUDED.status, updated_at = NOW()`,
          [tenantId, userId, role.id, branchId, 'active'],
        );
      } else {
        inviteToken = generateOpaqueToken(32);
        const tokenHash = sha256Hex(inviteToken);
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
        if (existing) {
          userId = existing.id;
          await tx.query(
            `UPDATE users
             SET status = 'invited', password_hash = NULL, invite_token_hash = $1, invite_expires_at = $2, updated_at = NOW()
             WHERE id = $3`,
            [tokenHash, expiresAt, userId],
          );
        } else {
          const userRes = await tx.query<{ id: string }>(
            `INSERT INTO users (email, status, invite_token_hash, invite_expires_at)
             VALUES ($1, 'invited', $2, $3) RETURNING id`,
            [email, tokenHash, expiresAt],
          );
          userId = userRes.rows[0]!.id;
        }
        await tx.query(
          `INSERT INTO user_profiles (user_id, first_name, last_name) VALUES ($1, 'Invited', 'User')
           ON CONFLICT (user_id) DO NOTHING`,
          [userId],
        );
        await tx.query(
          `INSERT INTO tenant_memberships (tenant_id, user_id, role_id, branch_id, status)
           VALUES ($1, $2, $3, $4, 'invited')
           ON CONFLICT (tenant_id, user_id)
           DO UPDATE SET role_id = EXCLUDED.role_id, branch_id = EXCLUDED.branch_id, status = 'invited', updated_at = NOW()`,
          [tenantId, userId, role.id, branchId],
        );
      }
      await this.audit.record(tx, {
        tenantId,
        actorUserId: principal.userId,
        scope: 'tenant',
        action: 'membership.upserted',
        resourceType: 'tenant_membership',
        resourceId: userId,
        metadata: { roleSlug: role.slug, branchId, invited: Boolean(inviteToken) },
      });
      return {
        userId,
        email,
        roleSlug: role.slug,
        roleName: role.name,
        branchId,
        status: inviteToken ? 'invited' : 'active',
        inviteToken: inviteToken ?? undefined,
      };
    });
  }

  @Patch('tenant/memberships/:id')
  @RequirePermissions('tenant:roles:manage')
  async updateMembership(
    @Param('id') membershipId: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const tenantId = requireTenantId(principal);
    const input = updateMembershipSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const existingRes = await tx.query<{
        id: string;
        user_id: string;
        role_id: string;
        branch_id: string | null;
        status: string;
      }>('SELECT id, user_id, role_id, branch_id, status FROM tenant_memberships WHERE id = $1', [membershipId]);
      const existing = existingRes.rows[0];
      if (!existing) {
        throw new DomainError(HttpStatus.NOT_FOUND, 'MEMBERSHIP_NOT_FOUND', 'Membership not found.');
      }
      let roleId = existing.role_id;
      if (input.roleSlug) {
        const roleRes = await tx.query<{ id: string }>(
          'SELECT id FROM roles WHERE slug = $1 AND (tenant_id IS NULL OR tenant_id = $2)',
          [input.roleSlug, tenantId],
        );
        if (!roleRes.rows[0]) {
          throw new DomainError(HttpStatus.BAD_REQUEST, 'INVALID_ROLE', `Role "${input.roleSlug}" not found.`);
        }
        roleId = roleRes.rows[0].id;
      }
      const branchId =
        input.branchId !== undefined ? enforceBranchWrite(principal, input.branchId ?? null) : existing.branch_id;
      const status = input.status ?? existing.status;
      if (existing.user_id === principal.userId && status !== 'active') {
        throw new DomainError(HttpStatus.BAD_REQUEST, 'SELF_LOCKOUT_FORBIDDEN', 'You cannot suspend your own membership.');
      }
      const res = await tx.query(
        `UPDATE tenant_memberships
         SET role_id = $1, branch_id = $2, status = $3, updated_at = NOW()
         WHERE id = $4
         RETURNING id, tenant_id, user_id, role_id, branch_id, status`,
        [roleId, branchId, status, membershipId],
      );
      await this.audit.record(tx, {
        tenantId,
        actorUserId: principal.userId,
        scope: 'tenant',
        action: 'membership.updated',
        resourceType: 'tenant_membership',
        resourceId: membershipId,
        metadata: { roleId, branchId, status },
      });
      const row = res.rows[0] as Record<string, any>;
      return {
        id: row.id,
        tenantId: row.tenant_id,
        userId: row.user_id,
        roleId: row.role_id,
        branchId: row.branch_id ?? null,
        status: row.status,
      };
    });
  }
}

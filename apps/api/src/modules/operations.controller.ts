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
  updateBrandingSchema,
  updateDsrStatusSchema,
} from '@church-connect/validation';
import { AuditService } from '../common/audit.service';
import { CurrentPrincipal, RequirePermissions } from '../common/auth.guard';
import { DatabaseService } from '../common/database.service';
import { RequireFeature } from '../common/entitlement.guard';
import { DomainError } from '../common/errors';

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
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query('SELECT * FROM branches ORDER BY is_headquarters DESC, name');
      return res.rows;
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
           (SELECT COUNT(*) FROM members WHERE membership_status <> 'archived') AS members,
           (SELECT COUNT(*) FROM visitor_records WHERE followup_status IN ('new', 'assigned')) AS visitors,
           (SELECT COUNT(*) FROM ministries WHERE status = 'active') AS ministries,
           (SELECT COUNT(*) FROM small_groups WHERE status = 'active') AS groups,
           (SELECT COUNT(*) FROM events WHERE status = 'published' AND starts_at >= NOW()) AS upcoming_events,
           (SELECT COUNT(*) FROM prayer_requests WHERE status IN ('open', 'assigned', 'praying')) AS open_prayers`,
      );
      const attendance = await tx.query<{ total: string }>('SELECT COUNT(*) AS total FROM attendance_records');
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
    const canSeeFinanceSummary = principal.permissions.includes('finance:summary:read');
    return this.database.withTenant(tenantId, async (tx) => {
      const counts = await tx.query<{
        members: string;
        followups: string;
        prayers: string;
        branches: string;
      }>(
        `SELECT
           (SELECT COUNT(*) FROM members WHERE membership_status = 'active') AS members,
           (SELECT COUNT(*) FROM visitor_records WHERE followup_status IN ('new', 'assigned')) AS followups,
           (SELECT COUNT(*) FROM prayer_requests WHERE status IN ('open', 'assigned', 'praying')) AS prayers,
           (SELECT COUNT(*) FROM branches WHERE status = 'active') AS branches`,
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
    const { limit, offset } = paginationSchema.parse(query);
    return this.database.withTenant(tenantId, async (tx) => {
      const items = await tx.query(
        'SELECT id, tenant_id, branch_id, membership_number, first_name, last_name, email, phone, membership_status, joined_at, created_at FROM members ORDER BY created_at DESC LIMIT $1 OFFSET $2',
        [limit, offset],
      );
      const count = await tx.query<{ total: string }>('SELECT COUNT(*) AS total FROM members');
      return { items: items.rows, total: Number(count.rows[0]?.total ?? 0), limit, offset };
    });
  }

  @Post('members')
  @RequirePermissions('members:write')
  async createMember(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createMemberSchema.parse(body);
    const membershipNumber = `MEM-${Date.now().toString(36).toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`;
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `INSERT INTO members (tenant_id, branch_id, membership_number, first_name, last_name, email, phone, membership_status, joined_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
        [
          tenantId,
          input.branchId ?? null,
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
      return res.rows[0];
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
            row.branchId ?? null,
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
    const { limit, offset } = paginationSchema.parse(query);
    return this.database.withTenant(tenantId, async (tx) => {
      const items = await tx.query(
        'SELECT * FROM visitor_records ORDER BY visited_at DESC LIMIT $1 OFFSET $2',
        [limit, offset],
      );
      const count = await tx.query<{ total: string }>('SELECT COUNT(*) AS total FROM visitor_records');
      return { items: items.rows, total: Number(count.rows[0]?.total ?? 0), limit, offset };
    });
  }

  @Post('visitors')
  @RequirePermissions('visitors:write')
  async createVisitor(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createVisitorSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `INSERT INTO visitor_records (tenant_id, branch_id, first_name, last_name, email, phone, visitor_source, notes, consent_contact)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
        [
          tenantId,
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
      await this.audit.record(tx, {
        tenantId,
        actorUserId: principal.userId,
        scope: 'tenant',
        action: 'visitor.created',
        resourceType: 'visitor',
        resourceId: res.rows[0]!.id,
      });
      return res.rows[0];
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
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query('SELECT * FROM services ORDER BY day_of_week, start_time');
      return res.rows;
    });
  }

  @Post('attendance/services')
  @RequirePermissions('attendance:write')
  async createService(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createServiceSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `INSERT INTO services (tenant_id, branch_id, name, service_type, day_of_week, start_time)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [tenantId, input.branchId ?? null, input.name, input.serviceType, input.dayOfWeek, input.startTime],
      );
      return res.rows[0];
    });
  }

  @Get('attendance/sessions')
  @RequirePermissions('attendance:read')
  async listSessions(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `SELECT s.id, s.service_id, sv.name AS service_name, s.session_date, s.status, s.notes,
                COUNT(ar.id)::int AS checkin_count
         FROM attendance_sessions s
         INNER JOIN services sv ON sv.id = s.service_id
         LEFT JOIN attendance_records ar ON ar.session_id = s.id
         GROUP BY s.id, sv.name
         ORDER BY s.session_date DESC
         LIMIT 50`,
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
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `SELECT s.session_date::text AS date, sv.name AS service_name, COUNT(ar.id)::int AS count
         FROM attendance_sessions s
         INNER JOIN services sv ON sv.id = s.service_id
         LEFT JOIN attendance_records ar ON ar.session_id = s.id
         GROUP BY s.id, s.session_date, sv.name
         ORDER BY s.session_date ASC
         LIMIT 12`,
      );
      return res.rows;
    });
  }

  @Get('ministries')
  @RequirePermissions('ministries:read')
  async listMinistries(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query('SELECT * FROM ministries ORDER BY name');
      return res.rows;
    });
  }

  @Post('ministries')
  @RequirePermissions('ministries:write')
  async createMinistry(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createMinistrySchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `INSERT INTO ministries (tenant_id, branch_id, name, category, description)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [tenantId, input.branchId ?? null, input.name, input.category, input.description ?? null],
      );
      return res.rows[0];
    });
  }

  @Get('groups')
  @RequirePermissions('groups:read')
  async listGroups(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query('SELECT * FROM small_groups ORDER BY name');
      return res.rows;
    });
  }

  @Post('groups')
  @RequirePermissions('groups:write')
  async createGroup(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createGroupSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `INSERT INTO small_groups (tenant_id, branch_id, name, location, meeting_day, meeting_time)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [tenantId, input.branchId ?? null, input.name, input.location ?? null, input.meetingDay ?? null, input.meetingTime ?? null],
      );
      return res.rows[0];
    });
  }

  @Get('events')
  @RequirePermissions('events:read')
  async listEvents(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query('SELECT * FROM events ORDER BY starts_at DESC LIMIT 100');
      return res.rows;
    });
  }

  @Post('events')
  @RequirePermissions('events:write')
  async createEvent(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createEventSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `INSERT INTO events (tenant_id, branch_id, title, description, location, starts_at, ends_at, capacity, is_public, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
        [
          tenantId,
          input.branchId ?? null,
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
      return res.rows[0];
    });
  }

  @Get('events/:id/registrations')
  @RequirePermissions('events:read')
  async listEventRegistrations(@Param('id') eventId: string, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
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
      const evRes = await tx.query<{ capacity: number | null }>('SELECT capacity FROM events WHERE id = $1', [eventId]);
      const ev = evRes.rows[0];
      if (!ev) {
        throw new DomainError(HttpStatus.NOT_FOUND, 'EVENT_NOT_FOUND', 'Event not found.');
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
      const ticketCode = `TCK-${randomBytes(4).toString('hex').toUpperCase()}`;
      await tx.query(
        'INSERT INTO event_tickets (tenant_id, registration_id, ticket_code) VALUES ($1, $2, $3)',
        [tenantId, regId, ticketCode],
      );
      return { registrationId: regId, eventId, status, ticketCode };
    });
  }

  @Post('events/tickets/:code/checkin')
  @RequirePermissions('events:write')
  async checkinEventTicket(@Param('code') ticketCode: string, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query<{ id: string }>('SELECT id FROM event_tickets WHERE ticket_code = $1', [ticketCode]);
      const ticket = res.rows[0];
      if (!ticket) {
        throw new DomainError(HttpStatus.NOT_FOUND, 'TICKET_NOT_FOUND', 'Event ticket code not found.');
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
}

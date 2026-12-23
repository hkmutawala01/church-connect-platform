import { Body, Controller, Get, HttpStatus, Inject, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { decryptSecretField, encryptSecretField, sha256Hex } from '@church-connect/auth';
import type { AuthenticatedPrincipal } from '@church-connect/types';
import {
  createChildCheckinSchema,
  createChildCheckoutSchema,
  createChildSchema,
  createPastoralCaseSchema,
  createPrayerRequestSchema,
  createSafeguardingIncidentSchema,
  createWelfareCaseSchema,
  createWelfareDisbursementSchema,
  updatePrayerStatusSchema,
} from '@church-connect/validation';
import { AuditService } from '../common/audit.service';
import { CurrentPrincipal, RequirePermissions } from '../common/auth.guard';
import { assertRecordBranch, branchScopeId } from '../common/branch-scope';
import { DatabaseService } from '../common/database.service';
import { RequireFeature } from '../common/entitlement.guard';
import { getEnv } from '../common/env';
import { DomainError } from '../common/errors';

const PICKUP_MAX_FAILED_ATTEMPTS = 5;
const PICKUP_LOCK_MINUTES = 15;

function canViewPastorsOnlyPrayers(principal: AuthenticatedPrincipal): boolean {
  return (
    principal.permissions.includes('pastoral:cases:read') ||
    ['senior_pastor', 'assistant_pastor', 'branch_pastor'].includes(principal.activeRoleSlug ?? '')
  );
}

function requireTenantId(principal: AuthenticatedPrincipal): string {
  if (!principal.activeTenantId) {
    throw new DomainError(HttpStatus.BAD_REQUEST, 'NO_ACTIVE_TENANT', 'An active church tenant context is required.');
  }
  return principal.activeTenantId;
}

@ApiTags('care-and-safeguarding')
@ApiBearerAuth()
@Controller('api/v1')
export class CareController {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Get('prayer-requests')
  @RequirePermissions('prayer:read')
  async listPrayers(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const canSeePastorsOnly = canViewPastorsOnlyPrayers(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = canSeePastorsOnly
        ? await tx.query(
            "SELECT id, tenant_id, title, body, visibility, is_anonymous, status, created_at FROM prayer_requests WHERE visibility = 'public_wall' OR visibility = 'prayer_team' OR visibility = 'pastors_only' ORDER BY created_at DESC LIMIT 100",
          )
        : await tx.query(
            "SELECT id, tenant_id, title, body, visibility, is_anonymous, status, created_at FROM prayer_requests WHERE visibility IN ('public_wall', 'prayer_team') ORDER BY created_at DESC LIMIT 100",
          );
      return res.rows;
    });
  }

  @Post('prayer-requests')
  @RequirePermissions('prayer:write')
  async createPrayer(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createPrayerRequestSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `INSERT INTO prayer_requests (tenant_id, submitted_by_user_id, title, body, visibility, is_anonymous)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, title, visibility, status, created_at`,
        [tenantId, input.isAnonymous ? null : principal.userId, input.title, input.body, input.visibility, input.isAnonymous],
      );
      return res.rows[0];
    });
  }

  @Patch('prayer-requests/:id/status')
  @RequirePermissions('prayer:read')
  async updatePrayerStatus(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const tenantId = requireTenantId(principal);
    const { status } = updatePrayerStatusSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const existing = await tx.query<{ visibility: string }>(
        'SELECT visibility FROM prayer_requests WHERE id = $1',
        [id],
      );
      const prayer = existing.rows[0];
      if (!prayer) {
        throw new DomainError(HttpStatus.NOT_FOUND, 'PRAYER_NOT_FOUND', 'Prayer request not found.');
      }
      if (
        prayer.visibility === 'private' &&
        !principal.permissions.includes('pastoral:cases:read')
      ) {
        throw new DomainError(
          HttpStatus.FORBIDDEN,
          'PRAYER_VISIBILITY_RESTRICTED',
          'Private prayer requests can only be managed by authorized pastoral staff.',
        );
      }
      if (prayer.visibility === 'pastors_only' && !canViewPastorsOnlyPrayers(principal)) {
        throw new DomainError(
          HttpStatus.FORBIDDEN,
          'PRAYER_VISIBILITY_RESTRICTED',
          'This prayer request is restricted and cannot be managed by your role.',
        );
      }
      const res = await tx.query(
        'UPDATE prayer_requests SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING id, title, visibility, status',
        [status, id],
      );
      if (!res.rows[0]) {
        throw new DomainError(HttpStatus.NOT_FOUND, 'PRAYER_NOT_FOUND', 'Prayer request not found.');
      }
      return res.rows[0];
    });
  }

  @Get('pastoral-cases')
  @RequirePermissions('pastoral:cases:read')
  @RequireFeature('pastoral')
  async listPastoralCases(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const canDecryptNotes = principal.permissions.includes('pastoral:notes:read');
    const canSeeAllCases = canDecryptNotes || principal.activeRoleSlug === 'senior_pastor';
    return this.database.withTenant(tenantId, async (tx) => {
      const cases = canSeeAllCases
        ? await tx.query<{
            id: string;
            case_type: string;
            priority: string;
            summary: string;
            status: string;
            created_at: string;
          }>('SELECT id, case_type, priority, summary, status, created_at FROM pastoral_cases ORDER BY created_at DESC LIMIT 50')
        : await tx.query<{
            id: string;
            case_type: string;
            priority: string;
            summary: string;
            status: string;
            created_at: string;
          }>(
            'SELECT id, case_type, priority, summary, status, created_at FROM pastoral_cases WHERE assigned_pastor_user_id = $1 ORDER BY created_at DESC LIMIT 50',
            [principal.userId],
          );

      if (!canDecryptNotes) {
        return cases.rows.map((c) => ({ ...c, notes: undefined, notesRestricted: true }));
      }

      const key = getEnv().DATA_ENCRYPTION_KEY;
      const result = [];
      for (const c of cases.rows) {
        const notesRes = await tx.query<{ encrypted_content: string; created_at: string }>(
          'SELECT encrypted_content, created_at FROM pastoral_case_notes WHERE case_id = $1 ORDER BY created_at',
          [c.id],
        );
        result.push({
          ...c,
          notesRestricted: false,
          notes: notesRes.rows.map((n) => ({
            content: decryptSecretField(n.encrypted_content, key),
            createdAt: n.created_at,
          })),
        });
      }
      return result;
    });
  }

  @Post('pastoral-cases')
  @RequirePermissions('pastoral:notes:write')
  @RequireFeature('pastoral')
  async createPastoralCase(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createPastoralCaseSchema.parse(body);
    const encryptedNote = encryptSecretField(input.confidentialNote, getEnv().DATA_ENCRYPTION_KEY);
    return this.database.withTenant(tenantId, async (tx) => {
      const caseRes = await tx.query<{ id: string }>(
        `INSERT INTO pastoral_cases (tenant_id, member_id, assigned_pastor_user_id, case_type, priority, summary)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [tenantId, input.memberId ?? null, principal.userId, input.caseType, input.priority, input.summary],
      );
      const caseId = caseRes.rows[0]!.id;
      await tx.query(
        'INSERT INTO pastoral_case_notes (tenant_id, case_id, author_user_id, encrypted_content) VALUES ($1, $2, $3, $4)',
        [tenantId, caseId, principal.userId, encryptedNote],
      );
      await this.audit.record(tx, {
        tenantId,
        actorUserId: principal.userId,
        scope: 'tenant',
        action: 'pastoral_case.created',
        resourceType: 'pastoral_case',
        resourceId: caseId,
      });
      return { id: caseId, status: 'open' };
    });
  }

  @Get('children/classrooms')
  @RequirePermissions('children:safeguarding:read')
  @RequireFeature('children')
  async listClassrooms(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query('SELECT id, branch_id, name, capacity FROM classrooms ORDER BY name');
      return res.rows;
    });
  }

  @Get('children/profiles')
  @RequirePermissions('children:safeguarding:read')
  @RequireFeature('children')
  async listChildren(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const branchId = branchScopeId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = branchId
        ? await tx.query(
            `SELECT c.id, c.first_name, c.last_name, c.date_of_birth, c.created_at
             FROM children c
             WHERE EXISTS (
               SELECT 1 FROM classroom_assignments ca
               INNER JOIN classrooms cr ON cr.id = ca.classroom_id
               WHERE ca.child_id = c.id AND cr.branch_id = $1
             )
             ORDER BY c.created_at DESC LIMIT 100`,
            [branchId],
          )
        : await tx.query(
            'SELECT id, first_name, last_name, date_of_birth, created_at FROM children ORDER BY created_at DESC LIMIT 100',
          );
      return res.rows;
    });
  }

  @Post('children/profiles')
  @RequirePermissions('children:checkin:manage')
  @RequireFeature('children')
  async createChild(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createChildSchema.parse(body);
    const allergiesEncrypted = input.allergiesNote
      ? encryptSecretField(input.allergiesNote, getEnv().DATA_ENCRYPTION_KEY)
      : null;

    return this.database.withTenant(tenantId, async (tx) => {
      const guardianRes = await tx.query<{ branch_id: string | null }>(
        'SELECT branch_id FROM members WHERE id = $1',
        [input.guardianMemberId],
      );
      if (!guardianRes.rows[0]) {
        throw new DomainError(HttpStatus.BAD_REQUEST, 'INVALID_GUARDIAN', 'Guardian member does not exist in this tenant.');
      }
      assertRecordBranch(principal, guardianRes.rows[0].branch_id);
      const childRes = await tx.query<{ id: string }>(
        `INSERT INTO children (tenant_id, first_name, last_name, date_of_birth, allergies_encrypted)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [tenantId, input.firstName, input.lastName, input.dateOfBirth ?? null, allergiesEncrypted],
      );
      const childId = childRes.rows[0]!.id;
      await tx.query(
        `INSERT INTO child_guardians (tenant_id, child_id, member_id, relationship)
         VALUES ($1, $2, $3, $4)`,
        [tenantId, childId, input.guardianMemberId, input.relationship],
      );
      await tx.query(
        `INSERT INTO authorized_pickups (tenant_id, child_id, member_id, verification_status)
         VALUES ($1, $2, $3, 'verified')`,
        [tenantId, childId, input.guardianMemberId],
      );
      await this.audit.record(tx, {
        tenantId,
        actorUserId: principal.userId,
        scope: 'tenant',
        action: 'child.registered',
        resourceType: 'child',
        resourceId: childId,
      });
      return { id: childId, firstName: input.firstName, lastName: input.lastName };
    });
  }

  @Post('children/checkins')
  @RequirePermissions('children:checkin:manage')
  @RequireFeature('children')
  async checkInChild(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createChildCheckinSchema.parse(body);
    const pickupCode = randomBytes(5).toString('hex').toUpperCase();
    const pickupCodeHash = sha256Hex(pickupCode);

    return this.database.withTenant(tenantId, async (tx) => {
      const branchId = branchScopeId(principal);
      if (branchId) {
        const access = await tx.query<{ ok: boolean }>(
          `SELECT EXISTS (
             SELECT 1 FROM classroom_assignments ca
             INNER JOIN classrooms cr ON cr.id = ca.classroom_id
             WHERE ca.child_id = $1 AND cr.branch_id = $2
           ) AS ok`,
          [input.childId, branchId],
        );
        if (!access.rows[0]?.ok) {
          throw new DomainError(
            HttpStatus.FORBIDDEN,
            'BRANCH_SCOPE_VIOLATION',
            'This child is not assigned to a classroom in your branch.',
          );
        }
      }
      const res = await tx.query<{ id: string }>(
        `INSERT INTO child_checkins (tenant_id, child_id, session_id, pickup_code_hash)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [tenantId, input.childId, input.sessionId, pickupCodeHash],
      );
      return { checkinId: res.rows[0]!.id, pickupCode };
    });
  }

  @Post('children/checkins/:id/checkout')
  @RequirePermissions('children:checkin:manage')
  @RequireFeature('children')
  async checkOutChild(
    @Param('id') checkinId: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const tenantId = requireTenantId(principal);
    const input = createChildCheckoutSchema.parse(body);

    return this.database.withTenant(tenantId, async (tx) => {
      const ciRes = await tx.query<{
        id: string;
        child_id: string;
        pickup_code_hash: string;
        failed_pickup_attempts: number;
        pickup_locked_until: string | null;
      }>(
        'SELECT id, child_id, pickup_code_hash, failed_pickup_attempts, pickup_locked_until FROM child_checkins WHERE id = $1',
        [checkinId],
      );
      const checkin = ciRes.rows[0];
      if (!checkin) {
        throw new DomainError(HttpStatus.NOT_FOUND, 'CHECKIN_NOT_FOUND', 'Child check-in record not found.');
      }
      if (checkin.pickup_locked_until && new Date(checkin.pickup_locked_until).getTime() > Date.now()) {
        throw new DomainError(
          HttpStatus.TOO_MANY_REQUESTS,
          'PICKUP_TEMPORARILY_LOCKED',
          'Too many failed pickup code attempts. Please wait before retrying.',
        );
      }

      const authRes = await tx.query<{ verification_status: string }>(
        `SELECT verification_status FROM authorized_pickups
         WHERE child_id = $1 AND member_id = $2`,
        [checkin.child_id, input.pickedUpByMemberId],
      );
      if (authRes.rows[0]?.verification_status !== 'verified') {
        throw new DomainError(
          HttpStatus.FORBIDDEN,
          'PICKUP_NOT_AUTHORIZED',
          'Selected person is not a verified authorized pickup contact for this child.',
        );
      }

      const receivedHash = Buffer.from(sha256Hex(input.pickupCode.toUpperCase()), 'utf8');
      const storedHash = Buffer.from(checkin.pickup_code_hash, 'utf8');
      if (receivedHash.length !== storedHash.length || !timingSafeEqual(receivedHash, storedHash)) {
        const attempts = checkin.failed_pickup_attempts + 1;
        if (attempts >= PICKUP_MAX_FAILED_ATTEMPTS) {
          await tx.query(
            "UPDATE child_checkins SET failed_pickup_attempts = 0, pickup_locked_until = NOW() + ($2 || ' minutes')::interval WHERE id = $1",
            [checkinId, String(PICKUP_LOCK_MINUTES)],
          );
          throw new DomainError(
            HttpStatus.TOO_MANY_REQUESTS,
            'PICKUP_TEMPORARILY_LOCKED',
            'Too many failed pickup code attempts. Please wait before retrying.',
          );
        }
        await tx.query('UPDATE child_checkins SET failed_pickup_attempts = $1 WHERE id = $2', [attempts, checkinId]);
        throw new DomainError(HttpStatus.FORBIDDEN, 'INVALID_PICKUP_CODE', 'Pickup verification code does not match.');
      }

      const outRes = await tx.query(
        `INSERT INTO child_checkouts (tenant_id, checkin_id, picked_up_by_member_id)
         VALUES ($1, $2, $3) RETURNING *`,
        [tenantId, checkinId, input.pickedUpByMemberId],
      );
      await tx.query(
        'UPDATE child_checkins SET failed_pickup_attempts = 0, pickup_locked_until = NULL WHERE id = $1',
        [checkinId],
      );
      await this.audit.record(tx, {
        tenantId,
        actorUserId: principal.userId,
        scope: 'tenant',
        action: 'child.checked_out',
        resourceType: 'child_checkin',
        resourceId: checkinId,
      });
      return outRes.rows[0];
    });
  }

  @Post('children/safeguarding-incidents')
  @RequirePermissions('children:safeguarding:read')
  @RequireFeature('children')
  async createSafeguardingIncident(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createSafeguardingIncidentSchema.parse(body);
    const encrypted = encryptSecretField(input.reportText, getEnv().DATA_ENCRYPTION_KEY);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query<{ id: string; status: string }>(
        `INSERT INTO safeguarding_incidents (tenant_id, encrypted_report, reported_by_user_id, status)
         VALUES ($1, $2, $3, 'open') RETURNING id, status`,
        [tenantId, encrypted, principal.userId],
      );
      await this.audit.record(tx, {
        tenantId,
        actorUserId: principal.userId,
        scope: 'tenant',
        action: 'safeguarding.incident_reported',
        resourceType: 'safeguarding_incident',
        resourceId: res.rows[0]!.id,
      });
      return res.rows[0];
    });
  }

  @Get('welfare/cases')
  @RequirePermissions('welfare:cases:manage')
  async listWelfareCases(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const key = getEnv().DATA_ENCRYPTION_KEY;
    return this.database.withTenant(tenantId, async (tx) => {
      const cases = await tx.query<{ id: string; case_type: string; status: string; created_at: string }>(
        'SELECT id, case_type, status, created_at FROM welfare_cases ORDER BY created_at DESC LIMIT 50',
      );
      const output = [];
      for (const c of cases.rows) {
        const assessments = await tx.query<{ encrypted_notes: string; assessed_at: string }>(
          'SELECT encrypted_notes, assessed_at FROM welfare_assessments WHERE case_id = $1 ORDER BY assessed_at',
          [c.id],
        );
        const disbursements = await tx.query(
          'SELECT amount::text, currency, disbursed_at FROM welfare_disbursements WHERE case_id = $1 ORDER BY disbursed_at',
          [c.id],
        );
        output.push({
          ...c,
          assessments: assessments.rows.map((a) => ({
            notes: decryptSecretField(a.encrypted_notes, key),
            assessedAt: a.assessed_at,
          })),
          disbursements: disbursements.rows,
        });
      }
      return output;
    });
  }

  @Post('welfare/cases')
  @RequirePermissions('welfare:cases:manage')
  async createWelfareCase(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createWelfareCaseSchema.parse(body);
    const encryptedNotes = encryptSecretField(input.assessmentNote, getEnv().DATA_ENCRYPTION_KEY);
    return this.database.withTenant(tenantId, async (tx) => {
      const cRes = await tx.query<{ id: string }>(
        `INSERT INTO welfare_cases (tenant_id, member_id, case_type, status)
         VALUES ($1, $2, $3, 'assessed') RETURNING id`,
        [tenantId, input.memberId ?? null, input.caseType],
      );
      const caseId = cRes.rows[0]!.id;
      await tx.query(
        'INSERT INTO welfare_assessments (tenant_id, case_id, assessor_user_id, encrypted_notes) VALUES ($1, $2, $3, $4)',
        [tenantId, caseId, principal.userId, encryptedNotes],
      );
      await this.audit.record(tx, {
        tenantId,
        actorUserId: principal.userId,
        scope: 'tenant',
        action: 'welfare.case_created',
        resourceType: 'welfare_case',
        resourceId: caseId,
      });
      return { id: caseId, status: 'assessed' };
    });
  }

  @Post('welfare/cases/:id/disbursements')
  @RequirePermissions('welfare:cases:manage')
  async addWelfareDisbursement(
    @Param('id') caseId: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const tenantId = requireTenantId(principal);
    const input = createWelfareDisbursementSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `INSERT INTO welfare_disbursements (tenant_id, case_id, amount, currency, approved_by_user_id)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [tenantId, caseId, input.amount, input.currency, principal.userId],
      );
      await tx.query("UPDATE welfare_cases SET status = 'disbursed' WHERE id = $1", [caseId]);
      return res.rows[0];
    });
  }
}

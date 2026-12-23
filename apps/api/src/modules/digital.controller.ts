import { Body, Controller, Get, HttpStatus, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { randomBytes } from 'node:crypto';
import type { AuthenticatedPrincipal } from '@church-connect/types';
import {
  aiAssistRequestSchema,
  createAutomationRuleSchema,
  createCampaignSchema,
  createCourseModuleSchema,
  createCourseSchema,
  createLessonSchema,
  createMediaUploadPlanSchema,
  createReadingPlanSchema,
  createSermonSeriesSchema,
  createWorshipPlanItemSchema,
  createWorshipPlanSchema,
  enrollCourseSchema,
  updateReadingProgressSchema,
} from '@church-connect/validation';
import { AuditService } from '../common/audit.service';
import { CurrentPrincipal, RequirePermissions } from '../common/auth.guard';
import { assertRecordBranch, branchScopeId, enforceBranchWrite } from '../common/branch-scope';
import { DatabaseService } from '../common/database.service';
import { RequireFeature } from '../common/entitlement.guard';
import { getEnv } from '../common/env';
import { DomainError } from '../common/errors';

function requireTenantId(principal: AuthenticatedPrincipal): string {
  if (!principal.activeTenantId) {
    throw new DomainError(HttpStatus.BAD_REQUEST, 'NO_ACTIVE_TENANT', 'An active church tenant context is required.');
  }
  return principal.activeTenantId;
}

@ApiTags('digital-ministry-and-automation')
@ApiBearerAuth()
@Controller('api/v1')
export class DigitalMinistryController {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  // =========================================================================
  // Bible Reading Plans & Progress
  // =========================================================================
  @Get('reading-plans')
  @RequirePermissions('tenant:settings:read')
  async listReadingPlans(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query('SELECT * FROM bible_reading_plans ORDER BY title');
      return res.rows;
    });
  }

  @Post('reading-plans')
  @RequirePermissions('discipleship:manage')
  @RequireFeature('discipleship')
  async createReadingPlan(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createReadingPlanSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        'INSERT INTO bible_reading_plans (tenant_id, title, source, duration_days) VALUES ($1, $2, $3, $4) RETURNING *',
        [tenantId, input.title, input.source, input.durationDays],
      );
      return res.rows[0];
    });
  }

  @Post('reading-plans/:id/progress')
  @RequirePermissions('discipleship:manage')
  @RequireFeature('discipleship')
  async updateReadingProgress(
    @Param('id') planId: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const tenantId = requireTenantId(principal);
    const input = updateReadingProgressSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `INSERT INTO member_reading_progress (tenant_id, member_id, plan_id, current_day, updated_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (tenant_id, member_id, plan_id)
         DO UPDATE SET current_day = EXCLUDED.current_day, updated_at = NOW()
         RETURNING *`,
        [tenantId, input.memberId, planId, input.currentDay],
      );
      return res.rows[0];
    });
  }

  // =========================================================================
  // Discipleship Courses, Modules, Lessons & Enrollments
  // =========================================================================
  @Get('courses')
  @RequirePermissions('tenant:settings:read')
  async listCourses(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `SELECT c.id, c.title, c.status,
                COUNT(DISTINCT cm.id)::int AS module_count,
                COUNT(DISTINCT e.id)::int AS enrollment_count
         FROM courses c
         LEFT JOIN course_modules cm ON cm.course_id = c.id
         LEFT JOIN enrollments e ON e.course_id = c.id
         GROUP BY c.id
         ORDER BY c.title`,
      );
      return res.rows;
    });
  }

  @Post('courses')
  @RequirePermissions('discipleship:manage')
  @RequireFeature('discipleship')
  async createCourse(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createCourseSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        'INSERT INTO courses (tenant_id, title, status) VALUES ($1, $2, $3) RETURNING *',
        [tenantId, input.title, input.status],
      );
      return res.rows[0];
    });
  }

  @Post('courses/:id/modules')
  @RequirePermissions('discipleship:manage')
  @RequireFeature('discipleship')
  async createModule(
    @Param('id') courseId: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const tenantId = requireTenantId(principal);
    const input = createCourseModuleSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        'INSERT INTO course_modules (tenant_id, course_id, title, position) VALUES ($1, $2, $3, $4) RETURNING *',
        [tenantId, courseId, input.title, input.position],
      );
      return res.rows[0];
    });
  }

  @Post('courses/modules/:moduleId/lessons')
  @RequirePermissions('discipleship:manage')
  @RequireFeature('discipleship')
  async createLesson(
    @Param('moduleId') moduleId: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const tenantId = requireTenantId(principal);
    const input = createLessonSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        'INSERT INTO lessons (tenant_id, module_id, title, content) VALUES ($1, $2, $3, $4) RETURNING *',
        [tenantId, moduleId, input.title, input.content],
      );
      return res.rows[0];
    });
  }

  @Post('courses/:id/enroll')
  @RequirePermissions('discipleship:manage')
  @RequireFeature('discipleship')
  async enrollCourse(
    @Param('id') courseId: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const tenantId = requireTenantId(principal);
    const input = enrollCourseSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        'INSERT INTO enrollments (tenant_id, member_id, course_id, status) VALUES ($1, $2, $3, $4) RETURNING *',
        [tenantId, input.memberId, courseId, 'active'],
      );
      return res.rows[0];
    });
  }

  @Post('courses/enrollments/:enrollmentId/lessons/:lessonId/complete')
  @RequirePermissions('discipleship:manage')
  @RequireFeature('discipleship')
  async completeLesson(
    @Param('enrollmentId') enrollmentId: string,
    @Param('lessonId') lessonId: string,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const belongs = await tx.query<{ ok: boolean }>(
        `SELECT EXISTS (
           SELECT 1
           FROM enrollments e
           INNER JOIN course_modules cm ON cm.course_id = e.course_id
           INNER JOIN lessons l ON l.module_id = cm.id
           WHERE e.id = $1 AND l.id = $2
         ) AS ok`,
        [enrollmentId, lessonId],
      );
      if (!belongs.rows[0]?.ok) {
        throw new DomainError(
          HttpStatus.BAD_REQUEST,
          'LESSON_NOT_IN_ENROLLED_COURSE',
          'Lesson does not belong to the course for this enrollment.',
        );
      }
      const res = await tx.query(
        `INSERT INTO lesson_progress (tenant_id, enrollment_id, lesson_id)
         VALUES ($1, $2, $3)
         ON CONFLICT (tenant_id, enrollment_id, lesson_id) DO NOTHING
         RETURNING *`,
        [tenantId, enrollmentId, lessonId],
      );
      return res.rows[0] ?? { enrollment_id: enrollmentId, lesson_id: lessonId, status: 'already_completed' };
    });
  }

  // =========================================================================
  // Worship Planning
  // =========================================================================
  @Get('worship/plans')
  @RequirePermissions('worship:manage')
  async listWorshipPlans(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const branchId = branchScopeId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `SELECT wp.*, COUNT(wpi.id)::int AS item_count
         FROM worship_plans wp
         LEFT JOIN worship_plan_items wpi ON wpi.plan_id = wp.id
         WHERE ($1::uuid IS NULL OR wp.branch_id = $1::uuid OR wp.branch_id IS NULL)
         GROUP BY wp.id
         ORDER BY wp.service_date DESC
         LIMIT 50`,
        [branchId],
      );
      return res.rows;
    });
  }

  @Post('worship/plans')
  @RequirePermissions('worship:manage')
  async createWorshipPlan(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createWorshipPlanSchema.parse(body);
    const branchId = enforceBranchWrite(principal, input.branchId ?? null);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `INSERT INTO worship_plans (tenant_id, branch_id, title, service_date, leader_member_id, notes, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [
          tenantId,
          branchId,
          input.title,
          input.serviceDate,
          input.leaderMemberId ?? null,
          input.notes ?? null,
          input.status,
        ],
      );
      return res.rows[0];
    });
  }

  @Post('worship/plans/:id/items')
  @RequirePermissions('worship:manage')
  async addWorshipPlanItem(
    @Param('id') planId: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ) {
    const tenantId = requireTenantId(principal);
    const input = createWorshipPlanItemSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const planRes = await tx.query<{ branch_id: string | null }>(
        'SELECT branch_id FROM worship_plans WHERE id = $1',
        [planId],
      );
      if (!planRes.rows[0]) {
        throw new DomainError(HttpStatus.NOT_FOUND, 'WORSHIP_PLAN_NOT_FOUND', 'Worship plan not found.');
      }
      if (planRes.rows[0].branch_id) assertRecordBranch(principal, planRes.rows[0].branch_id);
      const res = await tx.query(
        `INSERT INTO worship_plan_items (tenant_id, plan_id, position, item_type, title, duration_minutes, musical_key, assigned_member_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
        [
          tenantId,
          planId,
          input.position,
          input.itemType,
          input.title,
          input.durationMinutes ?? null,
          input.musicalKey ?? null,
          input.assignedMemberId ?? null,
        ],
      );
      return res.rows[0];
    });
  }

  // =========================================================================
  // Sermon Series, Full-Text Search & Tenant-Scoped S3 Upload Plan
  // =========================================================================
  @Get('sermon-series')
  @RequirePermissions('tenant:settings:read')
  async listSermonSeries(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query('SELECT * FROM sermon_series ORDER BY title');
      return res.rows;
    });
  }

  @Post('sermon-series')
  @RequirePermissions('media:manage')
  @RequireFeature('media')
  async createSermonSeries(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createSermonSeriesSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        'INSERT INTO sermon_series (tenant_id, title, description) VALUES ($1, $2, $3) RETURNING *',
        [tenantId, input.title, input.description ?? null],
      );
      return res.rows[0];
    });
  }

  @Get('sermons/search')
  @RequirePermissions('tenant:settings:read')
  async searchSermons(@Query('q') q: string | undefined, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const queryText = (q ?? '').trim();
    return this.database.withTenant(tenantId, async (tx) => {
      if (!queryText) {
        const res = await tx.query(
          'SELECT id, title, speaker_name, scripture_reference, summary, published_at FROM sermons ORDER BY created_at DESC LIMIT 50',
        );
        return res.rows;
      }
      const res = await tx.query(
        `SELECT id, title, speaker_name, scripture_reference, summary, published_at
         FROM sermons
         WHERE search_vector @@ plainto_tsquery('english', $1)
         ORDER BY published_at DESC NULLS LAST
         LIMIT 50`,
        [queryText],
      );
      return res.rows;
    });
  }

  @Post('media/upload-plan')
  @RequirePermissions('media:manage')
  @RequireFeature('media')
  async createMediaUploadPlan(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createMediaUploadPlanSchema.parse(body);
    const safeName = input.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storageKey = `tenants/${tenantId}/media/${randomBytes(6).toString('hex')}-${safeName}`;
    const env = getEnv();

    const asset = await this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        'INSERT INTO media_assets (tenant_id, storage_key, media_type, size_bytes) VALUES ($1, $2, $3, $4) RETURNING *',
        [tenantId, storageKey, input.mediaType, input.sizeBytes],
      );
      return res.rows[0];
    });

    if (!env.S3_ENDPOINT) {
      return {
        asset,
        uploadStatus: 'pending_configuration',
        message: 'Object storage endpoint (SeaweedFS / S3-compatible) is not configured in this environment.',
      };
    }

    return {
      asset,
      uploadStatus: 'ready_for_signed_upload',
      bucket: env.S3_BUCKET ?? 'church-connect-media',
      storageKey,
    };
  }

  // =========================================================================
  // Notifications, Consent-Aware Campaigns & Automation Engine
  // =========================================================================
  @Get('notifications')
  async myNotifications(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        'SELECT id, notification_type, title, body, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50',
        [principal.userId],
      );
      return res.rows;
    });
  }

  @Patch('notifications/:id/read')
  async markNotificationRead(@Param('id') id: string, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        'UPDATE notifications SET read_at = NOW() WHERE id = $1 AND user_id = $2 RETURNING id, read_at',
        [id, principal.userId],
      );
      if (!res.rows[0]) {
        throw new DomainError(HttpStatus.NOT_FOUND, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
      }
      return res.rows[0];
    });
  }

  @Get('communications/campaigns')
  @RequirePermissions('comms:send')
  @RequireFeature('comms')
  async listCampaigns(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query('SELECT * FROM message_campaigns ORDER BY created_at DESC LIMIT 50');
      return res.rows;
    });
  }

  @Post('communications/campaigns')
  @RequirePermissions('comms:send')
  @RequireFeature('comms')
  async createCampaign(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createCampaignSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `INSERT INTO message_campaigns (tenant_id, channel, subject, body, status)
         VALUES ($1, $2, $3, $4, 'draft') RETURNING *`,
        [tenantId, input.channel, input.subject ?? null, input.body],
      );
      return {
        ...res.rows[0],
        dispatchState: input.channel === 'in_app' ? 'ready' : 'pending_configuration',
      };
    });
  }

  @Get('automation/rules')
  @RequirePermissions('tenant:settings:write')
  async listAutomationRules(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query('SELECT * FROM automation_rules ORDER BY name');
      return res.rows;
    });
  }

  @Post('automation/rules')
  @RequirePermissions('tenant:settings:write')
  async createAutomationRule(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    const input = createAutomationRuleSchema.parse(body);
    return this.database.withTenant(tenantId, async (tx) => {
      const res = await tx.query(
        `INSERT INTO automation_rules (tenant_id, name, trigger_event, conditions_json, actions_json, is_active)
         VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6) RETURNING *`,
        [tenantId, input.name, input.triggerEvent, JSON.stringify(input.conditions), JSON.stringify(input.actions), input.isActive],
      );
      return res.rows[0];
    });
  }

  @Post('automation/rules/:id/test-run')
  @RequirePermissions('tenant:settings:write')
  async testRunAutomationRule(@Param('id') ruleId: string, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const tenantId = requireTenantId(principal);
    return this.database.withTenant(tenantId, async (tx) => {
      const rule = await tx.query('SELECT id, name, trigger_event FROM automation_rules WHERE id = $1', [ruleId]);
      if (!rule.rows[0]) {
        throw new DomainError(HttpStatus.NOT_FOUND, 'RULE_NOT_FOUND', 'Automation rule not found.');
      }
      const run = await tx.query(
        `INSERT INTO automation_runs (tenant_id, rule_id, status)
         VALUES ($1, $2, 'simulated') RETURNING *`,
        [tenantId, ruleId],
      );
      await this.audit.record(tx, {
        tenantId,
        actorUserId: principal.userId,
        scope: 'tenant',
        action: 'automation.rule_simulated',
        resourceType: 'automation_rule',
        resourceId: ruleId,
      });
      return {
        run: run.rows[0],
        note: 'Dry-run simulation recorded; background worker dispatch requires Valkey queue activation.',
      };
    });
  }

  // =========================================================================
  // Optional AI Assistant Adapter (Permission-Filtered, Disabled by Default)
  // =========================================================================
  @Post('ai/assist')
  @RequirePermissions('comms:send')
  async aiAssist(@Body() body: unknown, @CurrentPrincipal() principal: AuthenticatedPrincipal) {
    const input = aiAssistRequestSchema.parse(body);
    const env = getEnv();
    if (env.AI_MODE === 'disabled') {
      throw new DomainError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'PENDING_CONFIGURATION',
        'Optional AI assistant service is disabled. Configure a self-hosted endpoint (AI_MODE + AI_ENDPOINT_URL + AI_MODEL) to enable permission-scoped assistance.',
        { task: input.task, generated: false, confidentialDataExposed: false },
      );
    }
    return {
      status: 'pending_configuration',
      aiGenerated: false,
      requestedBy: principal.userId,
      task: input.task,
      message: 'Live model invocation is not yet wired to an external provider in this build.',
    };
  }
}

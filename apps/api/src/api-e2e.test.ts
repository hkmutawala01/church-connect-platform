import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import { generateTotpCode, hashPassword } from '@church-connect/auth';
import { type DatabaseHandle, withTenantContext } from '@church-connect/database';
import { createEmbeddedTestDatabase } from '@church-connect/database/testing';
import { AppModule } from './app.module';
import { DATABASE_HANDLE_TOKEN, RLS_SWITCH_ROLE_TOKEN } from './common/database.service';
import { GlobalExceptionFilter } from './common/errors';

describe('HTTP End-to-End integration suite (real NestJS + PostgreSQL FORCE RLS)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let db: DatabaseHandle;
  let tenantAId: string;
  let tenantBId: string;

  let platformToken: string;
  let ownerAToken: string;
  let treasurerAToken: string;
  let pastorAToken: string;
  let childrenWorkerAToken: string;
  let memberAToken: string;
  let ownerBToken: string;
  let dualChurchToken: string;

  let userOwnerAId: string;
  let memberA1Id: string;
  let memberA2Id: string;

  const callbackSecret = 'test-mpesa-callback-secret-token-2026';

  async function apiFetch(
    path: string,
    opts: { method?: string; token?: string; tenantId?: string; body?: unknown; headers?: Record<string, string> } = {},
  ) {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.tenantId) headers['X-Tenant-Id'] = opts.tenantId;
    const res = await fetch(`${baseUrl}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    let json: Record<string, unknown> | unknown[] | null = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, json, text };
  }

  async function createSeededUser(
    email: string,
    password: string,
    opts: { isPlatformOperator?: boolean; tenantId?: string; roleSlug?: string; branchId?: string } = {},
  ) {
    const hash = await hashPassword(password);
    const uRes = await db.query<{ id: string }>(
      'INSERT INTO users (email, password_hash, is_platform_operator, status) VALUES ($1, $2, $3, $4) RETURNING id',
      [email, hash, Boolean(opts.isPlatformOperator), 'active'],
    );
    const userId = uRes.rows[0]!.id;
    await db.query('INSERT INTO user_profiles (user_id, first_name, last_name) VALUES ($1, $2, $3)', [
      userId,
      'Test',
      email.split('@')[0]!,
    ]);
    if (opts.isPlatformOperator) {
      await db.query('INSERT INTO platform_users (user_id, operator_role, status) VALUES ($1, $2, $3)', [
        userId,
        'platform_admin',
        'active',
      ]);
    }
    if (opts.tenantId && opts.roleSlug) {
      const roleRes = await db.query<{ id: string }>('SELECT id FROM roles WHERE tenant_id IS NULL AND slug = $1', [
        opts.roleSlug,
      ]);
      await withTenantContext(db, opts.tenantId, (tx) =>
        tx.query(
          'INSERT INTO tenant_memberships (tenant_id, user_id, role_id, branch_id, status) VALUES ($1, $2, $3, $4, $5)',
          [opts.tenantId, userId, roleRes.rows[0]!.id, opts.branchId ?? null, 'active'],
        ),
      );
    }
    return userId;
  }

  async function grantCustomPermission(tenantId: string, userId: string, permKeys: string[], customSlug: string) {
    const roleRes = await db.query<{ id: string }>(
      `INSERT INTO roles (tenant_id, slug, name, scope, is_system) VALUES ($1, $2, $3, 'tenant', FALSE) RETURNING id`,
      [tenantId, customSlug, customSlug],
    );
    const roleId = roleRes.rows[0]!.id;
    for (const key of permKeys) {
      const pRes = await db.query<{ id: string }>('SELECT id FROM permissions WHERE key = $1', [key]);
      await db.query('INSERT INTO role_permissions (role_id, permission_id) VALUES ($1, $2)', [roleId, pRes.rows[0]!.id]);
    }
    await withTenantContext(db, tenantId, (tx) =>
      tx.query('UPDATE tenant_memberships SET role_id = $1 WHERE tenant_id = $2 AND user_id = $3', [
        roleId,
        tenantId,
        userId,
      ]),
    );
  }

  beforeAll(async () => {
    process.env.MPESA_MODE = 'disabled';
    process.env.MPESA_CALLBACK_TOKEN = callbackSecret;

    const embedded = await createEmbeddedTestDatabase();
    db = embedded.db;
    tenantAId = embedded.initialTenantId;

    // Override DatabaseService handle with embedded PostgreSQL enforcing app_runtime RLS
    const TestModule = AppModule;
    const { Test } = await import('@nestjs/core').then(async () => {
      // Build a minimal dynamic wrapper module providing the embedded DB handle
      const { Module } = await import('@nestjs/common');
      const { APP_GUARD } = await import('@nestjs/core');
      const { AuditService } = await import('./common/audit.service');
      const { AuthAndPermissionsGuard, AuthPrincipalService, TokenService } = await import('./common/auth.guard');
      const { DatabaseService } = await import('./common/database.service');
      const { EntitlementGuard } = await import('./common/entitlement.guard');
      const { AuthController } = await import('./modules/auth.controller');
      const { CareController } = await import('./modules/care.controller');
      const { DigitalMinistryController } = await import('./modules/digital.controller');
      const { FinanceController } = await import('./modules/finance.controller');
      const { HealthController } = await import('./modules/health.controller');
      const { OperationsController } = await import('./modules/operations.controller');
      const { PlatformController } = await import('./modules/platform.controller');
      const { PublicSiteController } = await import('./modules/public.controller');

      @Module({
        controllers: [
          HealthController,
          AuthController,
          PublicSiteController,
          PlatformController,
          OperationsController,
          FinanceController,
          CareController,
          DigitalMinistryController,
        ],
        providers: [
          { provide: DATABASE_HANDLE_TOKEN, useValue: db },
          { provide: RLS_SWITCH_ROLE_TOKEN, useValue: true },
          DatabaseService,
          AuditService,
          TokenService,
          AuthPrincipalService,
          { provide: APP_GUARD, useClass: AuthAndPermissionsGuard },
          { provide: APP_GUARD, useClass: EntitlementGuard },
        ],
      })
      class DynamicE2EModule {}
      return { Test: DynamicE2EModule };
    });
    void TestModule;

    app = await NestFactory.create(Test, { logger: ['error'] });
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();

    // Seed platform operator and Tenant A users
    await createSeededUser('operator@e2e.local', 'StrongPass123', { isPlatformOperator: true });
    userOwnerAId = await createSeededUser('owner-a@e2e.local', 'StrongPass123', { tenantId: tenantAId, roleSlug: 'church_owner' });
    await createSeededUser('treasurer-a@e2e.local', 'StrongPass123', { tenantId: tenantAId, roleSlug: 'treasurer' });
    await createSeededUser('pastor-a@e2e.local', 'StrongPass123', { tenantId: tenantAId, roleSlug: 'senior_pastor' });
    await createSeededUser('children-a@e2e.local', 'StrongPass123', { tenantId: tenantAId, roleSlug: 'children_worker' });

    const login = async (email: string, tenantSlug?: string) => {
      const r = await apiFetch('/api/v1/auth/login', {
        method: 'POST',
        body: { email, password: 'StrongPass123', tenantSlug },
      });
      if (r.status !== 201) {
        console.error('LOGIN FAILED:', email, r.status, r.text);
      }
      expect(r.status).toBe(201);
      return (r.json as { tokens: { accessToken: string } }).tokens.accessToken;
    };

    platformToken = await login('operator@e2e.local');
    ownerAToken = await login('owner-a@e2e.local', 'hkm-ministries');
    treasurerAToken = await login('treasurer-a@e2e.local', 'hkm-ministries');
    pastorAToken = await login('pastor-a@e2e.local', 'hkm-ministries');
    childrenWorkerAToken = await login('children-a@e2e.local', 'hkm-ministries');
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await db?.close();
  });

  it('onboards an independent second church (Starter plan) via Platform Control Centre', async () => {
    const res = await apiFetch('/api/v1/platform/tenants', {
      method: 'POST',
      token: platformToken,
      body: { name: 'Second Church E2E', slug: 'second-church-e2e', currency: 'KES', planCode: 'starter' },
    });
    expect(res.status).toBe(201);
    tenantBId = (res.json as { id: string }).id;
    expect(tenantBId).toBeTruthy();

    const listRes = await apiFetch('/api/v1/platform/tenants', { token: platformToken });
    expect(listRes.status).toBe(200);
    const tenants = listRes.json as Array<{ slug: string; planCode: string; branding: { displayName: string } | null }>;
    const second = tenants.find((t) => t.slug === 'second-church-e2e');
    expect(second?.planCode).toBe('starter');
    expect(second?.branding?.displayName).toBe('Second Church E2E');

    // Platform operator cannot access confidential church records
    const blocked = await apiFetch('/api/v1/members', { token: platformToken, tenantId: tenantAId });
    expect(blocked.status).toBe(403);
  });

  it('registers member, supports multi-church membership, tenant switching, and blocks spoofed tenant header', async () => {
    const reg = await apiFetch('/api/v1/auth/register', {
      method: 'POST',
      body: {
        email: 'member-a@e2e.local',
        password: 'StrongPass123',
        firstName: 'Mercy',
        lastName: 'Member',
        phone: '0712345678',
        tenantSlug: 'hkm-ministries',
      },
    });
    expect(reg.status).toBe(201);
    memberAToken = (reg.json as { tokens: { accessToken: string } }).tokens.accessToken;
    // Public self-registration no longer auto-joins a tenant unless explicitly enabled.
    expect((reg.json as { principal: { activeTenantId: string | null } }).principal.activeTenantId).toBeNull();

    // Member cannot read admin dashboard or create members
    expect((await apiFetch('/api/v1/dashboard/admin', { token: memberAToken })).status).toBe(403);
    expect((await apiFetch('/api/v1/members', { method: 'POST', token: memberAToken, body: { firstName: 'X', lastName: 'Y' } })).status).toBe(403);

    // Create Owner B and Dual-church user
    await createSeededUser('owner-b@e2e.local', 'StrongPass123', { tenantId: tenantBId, roleSlug: 'church_owner' });
    const loginB = await apiFetch('/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'owner-b@e2e.local', password: 'StrongPass123', tenantSlug: 'second-church-e2e' },
    });
    ownerBToken = (loginB.json as { tokens: { accessToken: string } }).tokens.accessToken;

    // Spoofed X-Tenant-Id targeting Tenant A by Owner B is rejected
    const spoof = await apiFetch('/api/v1/members', { token: ownerBToken, tenantId: tenantAId });
    expect(spoof.status).toBe(403);

    // Multi-church user switches cleanly between Tenant A and Tenant B
    const dualId = await createSeededUser('dual@e2e.local', 'StrongPass123', { tenantId: tenantAId, roleSlug: 'church_admin' });
    const roleAdmin = await db.query<{ id: string }>("SELECT id FROM roles WHERE tenant_id IS NULL AND slug = 'church_admin'");
    await withTenantContext(db, tenantBId, (tx) =>
      tx.query('INSERT INTO tenant_memberships (tenant_id, user_id, role_id, status) VALUES ($1, $2, $3, $4)', [
        tenantBId,
        dualId,
        roleAdmin.rows[0]!.id,
        'active',
      ]),
    );
    const loginDual = await apiFetch('/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'dual@e2e.local', password: 'StrongPass123', tenantSlug: 'hkm-ministries' },
    });
    dualChurchToken = (loginDual.json as { tokens: { accessToken: string } }).tokens.accessToken;
    const sw = await apiFetch('/api/v1/auth/switch-tenant', {
      method: 'POST',
      token: dualChurchToken,
      body: { tenantId: tenantBId },
    });
    expect(sw.status).toBe(201);
    expect((sw.json as { principal: { activeTenantId: string } }).principal.activeTenantId).toBe(tenantBId);
  });

  it('enforces cross-tenant isolation on members, bulk import dedup, visitors, and attendance', async () => {
    const m1 = await apiFetch('/api/v1/members', {
      method: 'POST',
      token: ownerAToken,
      body: { firstName: 'Alice', lastName: 'One', email: 'alice@example.org', phone: '0700111222' },
    });
    expect(m1.status).toBe(201);
    memberA1Id = (m1.json as { id: string }).id;

    // Bulk import deduplicates Alice and imports Bob
    const imp = await apiFetch('/api/v1/members/import', {
      method: 'POST',
      token: ownerAToken,
      body: {
        rows: [
          { firstName: 'Alice', lastName: 'Dup', email: 'ALICE@example.org' },
          { firstName: 'Bob', lastName: 'Two', phone: '0700333444' },
        ],
      },
    });
    expect(imp.status).toBe(201);
    expect((imp.json as { imported: number; skippedDuplicates: number }).imported).toBe(1);
    expect((imp.json as { skippedDuplicates: number }).skippedDuplicates).toBe(1);
    memberA2Id = (imp.json as { ids: string[] }).ids[0]!;

    // Tenant B sees ZERO of Tenant A's members
    const listB = await apiFetch('/api/v1/members', { token: ownerBToken });
    expect(listB.status).toBe(200);
    expect((listB.json as { total: number }).total).toBe(0);

    // Public visitor registration + follow-up
    const vis = await apiFetch('/api/v1/public/hkm-ministries/visitors', {
      method: 'POST',
      body: { firstName: 'Vicki', lastName: 'Visitor', phone: '0711222333', consentContact: true },
    });
    expect(vis.status).toBe(201);
    const fu = await apiFetch(`/api/v1/visitors/${(vis.json as { id: string }).id}/followups`, {
      method: 'POST',
      token: ownerAToken,
      body: { activityType: 'call', notes: 'Welcomed for Sunday.', followupStatus: 'contacted' },
    });
    expect(fu.status).toBe(201);

    // Attendance check-in + duplicate rejection + offline idempotency
    const svc = await apiFetch('/api/v1/attendance/services', {
      method: 'POST',
      token: ownerAToken,
      body: { name: 'First Service', dayOfWeek: 0, startTime: '09:00' },
    });
    expect(svc.status).toBe(201);
    const sess = await apiFetch('/api/v1/attendance/sessions', {
      method: 'POST',
      token: ownerAToken,
      body: { serviceId: (svc.json as { id: string }).id, sessionDate: '2026-12-20' },
    });
    expect(sess.status).toBe(201);
    const sessId = (sess.json as { id: string }).id;

    const ci1 = await apiFetch(`/api/v1/attendance/sessions/${sessId}/checkins`, {
      method: 'POST',
      token: ownerAToken,
      body: { memberId: memberA1Id, method: 'mobile_offline', idempotencyKey: 'offline-key-0001' },
    });
    expect(ci1.status).toBe(201);
    const ciDupKey = await apiFetch(`/api/v1/attendance/sessions/${sessId}/checkins`, {
      method: 'POST',
      token: ownerAToken,
      body: { memberId: memberA1Id, method: 'mobile_offline', idempotencyKey: 'offline-key-0001' },
    });
    expect(ciDupKey.status).toBe(201);
    expect((ciDupKey.json as { deduplicated: boolean }).deduplicated).toBe(true);

    const ciDupMember = await apiFetch(`/api/v1/attendance/sessions/${sessId}/checkins`, {
      method: 'POST',
      token: ownerAToken,
      body: { memberId: memberA1Id, method: 'manual' },
    });
    expect(ciDupMember.status).toBe(409);
  });

  it('enforces subscription plan entitlements and preserves data on upgrade', async () => {
    // Tenant B is on starter plan -> accounting & volunteers blocked
    expect((await apiFetch('/api/v1/finance/journal-entries', { token: ownerBToken })).status).toBe(403);
    expect((await apiFetch('/api/v1/volunteers', { token: ownerBToken })).status).toBe(403);

    // Platform operator upgrades Tenant B to professional
    const upg = await apiFetch(`/api/v1/platform/tenants/${tenantBId}/subscription`, {
      method: 'PATCH',
      token: platformToken,
      body: { planCode: 'professional', status: 'active' },
    });
    expect(upg.status).toBe(200);
    expect((upg.json as { planCode: string }).planCode).toBe('professional');

    // Now Tenant B can access volunteers
    expect((await apiFetch('/api/v1/volunteers', { token: ownerBToken })).status).toBe(200);
  });

  it('validates double-entry accounting, immutable reversal, expense separation-of-duties, and M-Pesa callback idempotency', async () => {
    // Senior pastor sees aggregated summary, blocked from individual donor list
    expect((await apiFetch('/api/v1/finance/summary', { token: pastorAToken })).status).toBe(200);
    expect((await apiFetch('/api/v1/finance/donations', { token: pastorAToken })).status).toBe(403);

    // M-Pesa STK push reports pending configuration cleanly
    const fundsRes = await apiFetch('/api/v1/finance/funds', { token: treasurerAToken });
    const fundId = (fundsRes.json as Array<{ id: string }>)[0]!.id;
    const stk = await apiFetch('/api/v1/payments/mpesa/stk-push', {
      method: 'POST',
      token: treasurerAToken,
      body: { fundId, amount: '500.00', currency: 'KES', phone: '0712345678', accountReference: 'TITHE01' },
    });
    expect(stk.status).toBe(503);
    expect((stk.json as { code: string }).code).toBe('PENDING_CONFIGURATION');

    // M-Pesa callback auth & deduplication
    expect((await apiFetch('/api/v1/payments/mpesa/callback', { method: 'POST', body: { CheckoutRequestID: 'CB-1' } })).status).toBe(401);
    const cb1 = await apiFetch('/api/v1/payments/mpesa/callback', {
      method: 'POST',
      headers: { 'x-callback-token': callbackSecret },
      body: { CheckoutRequestID: 'CB-1' },
    });
    expect(cb1.status).toBe(201);
    expect((cb1.json as { status: string }).status).toBe('accepted');
    const cb2 = await apiFetch('/api/v1/payments/mpesa/callback', {
      method: 'POST',
      headers: { 'x-callback-token': callbackSecret },
      body: { CheckoutRequestID: 'CB-1' },
    });
    expect((cb2.json as { status: string }).status).toBe('duplicate_ignored');

    // Accounts & journals
    const accRes = await apiFetch('/api/v1/finance/accounts', { token: treasurerAToken });
    const accs = accRes.json as Array<{ id: string; accountCode: string }>;
    const cashId = accs.find((a) => a.accountCode === '1000')!.id;
    const incomeId = accs.find((a) => a.accountCode === '4000')!.id;

    // Unbalanced post rejected
    const badJe = await apiFetch('/api/v1/finance/journal-entries', {
      method: 'POST',
      token: treasurerAToken,
      body: {
        reference: 'JE-UNBAL',
        description: 'Unbalanced',
        entryDate: '2026-12-23',
        postImmediately: true,
        lines: [
          { accountId: cashId, debit: '100.00', credit: '0.00' },
          { accountId: incomeId, debit: '0.00', credit: '90.00' },
        ],
      },
    });
    expect(badJe.status).toBe(400);

    // Balanced post succeeds, then reversal creates mirrored posted entry; second reversal fails
    const okJe = await apiFetch('/api/v1/finance/journal-entries', {
      method: 'POST',
      token: treasurerAToken,
      body: {
        reference: 'JE-E2E-1',
        description: 'Weekly offering',
        entryDate: '2026-12-23',
        postImmediately: true,
        lines: [
          { accountId: cashId, debit: '2500.00', credit: '0.00' },
          { accountId: incomeId, debit: '0.00', credit: '2500.00' },
        ],
      },
    });
    expect(okJe.status).toBe(201);
    const jeId = (okJe.json as { id: string }).id;

    const rev = await apiFetch(`/api/v1/finance/journal-entries/${jeId}/reverse`, {
      method: 'POST',
      token: treasurerAToken,
      body: { reason: 'Duplicate batch correction' },
    });
    expect(rev.status).toBe(201);
    const revAgain = await apiFetch(`/api/v1/finance/journal-entries/${jeId}/reverse`, {
      method: 'POST',
      token: treasurerAToken,
      body: { reason: 'Retry' },
    });
    expect(revAgain.status).toBe(422);

    // Expense separation of duties
    const exp = await apiFetch('/api/v1/finance/expenses', {
      method: 'POST',
      token: treasurerAToken,
      body: { description: 'Sound cable', amount: '1200.00', currency: 'KES' },
    });
    expect(exp.status).toBe(201);
    const expId = (exp.json as { id: string }).id;
    const selfApprove = await apiFetch(`/api/v1/finance/expenses/${expId}/decision`, {
      method: 'POST',
      token: treasurerAToken,
      body: { decision: 'approved' },
    });
    expect(selfApprove.status).toBe(403);

    // Second treasurer approves
    await createSeededUser('approver@e2e.local', 'StrongPass123', { tenantId: tenantAId, roleSlug: 'treasurer' });
    const approverLogin = await apiFetch('/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'approver@e2e.local', password: 'StrongPass123', tenantSlug: 'hkm-ministries' },
    });
    const approverToken = (approverLogin.json as { tokens: { accessToken: string } }).tokens.accessToken;
    const approved = await apiFetch(`/api/v1/finance/expenses/${expId}/decision`, {
      method: 'POST',
      token: approverToken,
      body: { decision: 'approved', comment: 'Receipt verified.' },
    });
    expect(approved.status).toBe(201);
  });

  it('handles event capacity waitlist, volunteer shift conflict detection, children pickup verification, pastoral encryption, and DSR workflows', async () => {
    // Event with capacity 1 -> second registration is waitlisted
    const ev = await apiFetch('/api/v1/events', {
      method: 'POST',
      token: ownerAToken,
      body: {
        title: 'Leaders Retreat',
        startsAt: '2027-01-15T09:00:00.000Z',
        endsAt: '2027-01-15T17:00:00.000Z',
        capacity: 1,
      },
    });
    const eventId = (ev.json as { id: string }).id;
    const r1 = await apiFetch(`/api/v1/events/${eventId}/registrations`, {
      method: 'POST',
      token: ownerAToken,
      body: { memberId: memberA1Id },
    });
    expect((r1.json as { status: string }).status).toBe('confirmed');
    const r2 = await apiFetch(`/api/v1/events/${eventId}/registrations`, {
      method: 'POST',
      token: ownerAToken,
      body: { guestName: 'Guest Two' },
    });
    expect((r2.json as { status: string }).status).toBe('waitlisted');
    // Waitlisted registrants must not receive usable tickets.
    expect((r2.json as { ticketCode: string | null }).ticketCode).toBeNull();
    // Duplicate active registration by the same member is rejected.
    const dupReg = await apiFetch(`/api/v1/events/${eventId}/registrations`, {
      method: 'POST',
      token: ownerAToken,
      body: { memberId: memberA1Id },
    });
    expect(dupReg.status).toBe(409);

    // Ticket check-in succeeds once
    const tck = (r1.json as { ticketCode: string }).ticketCode;
    expect((await apiFetch(`/api/v1/events/tickets/${tck}/checkin`, { method: 'POST', token: ownerAToken })).status).toBe(201);

    // Volunteer shift conflict detection
    const vol = await apiFetch('/api/v1/volunteers', {
      method: 'POST',
      token: ownerAToken,
      body: { memberId: memberA1Id, skills: ['ushering'] },
    });
    const volId = (vol.json as { id: string }).id;
    const sh1 = await apiFetch('/api/v1/volunteers/shifts', {
      method: 'POST',
      token: ownerAToken,
      body: { title: 'Morning Ushers', startsAt: '2027-01-20T08:00:00.000Z', endsAt: '2027-01-20T10:00:00.000Z' },
    });
    const sh2 = await apiFetch('/api/v1/volunteers/shifts', {
      method: 'POST',
      token: ownerAToken,
      body: { title: 'Overlap Media', startsAt: '2027-01-20T09:00:00.000Z', endsAt: '2027-01-20T11:00:00.000Z' },
    });
    expect((await apiFetch(`/api/v1/volunteers/shifts/${(sh1.json as { id: string }).id}/assign`, { method: 'POST', token: ownerAToken, body: { volunteerId: volId } })).status).toBe(201);
    const conflict = await apiFetch(`/api/v1/volunteers/shifts/${(sh2.json as { id: string }).id}/assign`, {
      method: 'POST',
      token: ownerAToken,
      body: { volunteerId: volId },
    });
    expect(conflict.status).toBe(409);

    // Children safeguarding & pickup verification
    expect((await apiFetch('/api/v1/children/profiles', { token: ownerAToken })).status).toBe(403);
    const child = await apiFetch('/api/v1/children/profiles', {
      method: 'POST',
      token: childrenWorkerAToken,
      body: { firstName: 'Sam', lastName: 'Kid', guardianMemberId: memberA1Id, allergiesNote: 'Peanut allergy' },
    });
    expect(child.status).toBe(201);
    const childId = (child.json as { id: string }).id;
    const sessList = await apiFetch('/api/v1/attendance/sessions', { token: ownerAToken });
    const sessionId = (sessList.json as Array<{ id: string }>)[0]!.id;

    const cci = await apiFetch('/api/v1/children/checkins', {
      method: 'POST',
      token: childrenWorkerAToken,
      body: { childId, sessionId },
    });
    const { checkinId, pickupCode } = cci.json as { checkinId: string; pickupCode: string };

    // Wrong member rejected
    const badPickupUser = await apiFetch(`/api/v1/children/checkins/${checkinId}/checkout`, {
      method: 'POST',
      token: childrenWorkerAToken,
      body: { pickedUpByMemberId: memberA2Id, pickupCode },
    });
    expect(badPickupUser.status).toBe(403);

    // Wrong code rejected
    const badPickupCode = await apiFetch(`/api/v1/children/checkins/${checkinId}/checkout`, {
      method: 'POST',
      token: childrenWorkerAToken,
      body: { pickedUpByMemberId: memberA1Id, pickupCode: 'WRONG1' },
    });
    expect(badPickupCode.status).toBe(403);

    // Valid authorized guardian + matching code succeeds
    const okPickup = await apiFetch(`/api/v1/children/checkins/${checkinId}/checkout`, {
      method: 'POST',
      token: childrenWorkerAToken,
      body: { pickedUpByMemberId: memberA1Id, pickupCode },
    });
    expect(okPickup.status).toBe(201);

    // Pastoral case note confidentiality: default senior pastor cannot decrypt notes
    const counsellorId = await createSeededUser('counsellor@e2e.local', 'StrongPass123', { tenantId: tenantAId, roleSlug: 'senior_pastor' });
    await grantCustomPermission(
      tenantAId,
      counsellorId,
      ['pastoral:cases:read', 'pastoral:notes:read', 'pastoral:notes:write'],
      'custom_counsellor',
    );
    const cLogin = await apiFetch('/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'counsellor@e2e.local', password: 'StrongPass123', tenantSlug: 'hkm-ministries' },
    });
    const counsellorToken = (cLogin.json as { tokens: { accessToken: string } }).tokens.accessToken;

    const pCase = await apiFetch('/api/v1/pastoral-cases', {
      method: 'POST',
      token: counsellorToken,
      body: { caseType: 'counselling', summary: 'Family visit', confidentialNote: 'Strictly private pastoral note' },
    });
    expect(pCase.status).toBe(201);

    // Default senior pastor gets restricted flag and NO note text
    const seenByPastor = await apiFetch('/api/v1/pastoral-cases', { token: pastorAToken });
    expect((seenByPastor.json as Array<{ notesRestricted: boolean; notes?: unknown }>)[0]!.notesRestricted).toBe(true);
    expect((seenByPastor.json as Array<{ notes?: unknown }>)[0]!.notes).toBeUndefined();

    // Authorized counsellor decrypts note cleanly
    const seenByCounsellor = await apiFetch('/api/v1/pastoral-cases', { token: counsellorToken });
    expect((seenByCounsellor.json as Array<{ notes: Array<{ content: string }> }>)[0]!.notes[0]!.content).toBe(
      'Strictly private pastoral note',
    );

    // Privacy export & account deletion request
    const expMember = await apiFetch(`/api/v1/privacy/export-member/${memberA1Id}`, { token: ownerAToken });
    expect(expMember.status).toBe(200);
    expect(JSON.stringify(expMember.json)).not.toContain('Strictly private pastoral note');

    const del = await apiFetch('/api/v1/public/hkm-ministries/account-deletion-requests', {
      method: 'POST',
      body: { email: 'member-a@e2e.local', reason: 'Moving away', confirmDeletion: true },
    });
    expect(del.status).toBe(201);
    const dsrList = await apiFetch('/api/v1/privacy/dsr', { token: ownerAToken });
    expect((dsrList.json as Array<{ requester_email: string }>).some((d) => d.requester_email === 'member-a@e2e.local')).toBe(true);
    const dsrId = (del.json as { id: string }).id;
    const dsrDone = await apiFetch(`/api/v1/privacy/dsr/${dsrId}`, {
      method: 'PATCH',
      token: ownerAToken,
      body: { status: 'verifying' },
    });
    expect(dsrDone.status).toBe(200);
    void userOwnerAId;
  });

  it('supports Phase 4–5 digital ministry, worship plans, full-text sermon search, automation dry-run, welfare boundary, AI pending config, and commercial billing separation', async () => {
    // Reading plan & progress
    const rp = await apiFetch('/api/v1/reading-plans', {
      method: 'POST',
      token: ownerAToken,
      body: { title: 'Psalms 30-Day Journey', source: 'church_curated', durationDays: 30 },
    });
    expect(rp.status).toBe(201);
    const rpId = (rp.json as { id: string }).id;
    const prog = await apiFetch(`/api/v1/reading-plans/${rpId}/progress`, {
      method: 'POST',
      token: ownerAToken,
      body: { memberId: memberA1Id, currentDay: 4 },
    });
    expect(prog.status).toBe(201);

    // Discipleship course -> module -> lesson -> enrollment -> complete
    const course = await apiFetch('/api/v1/courses', {
      method: 'POST',
      token: ownerAToken,
      body: { title: 'New Believers Foundations' },
    });
    expect(course.status).toBe(201);
    const courseId = (course.json as { id: string }).id;
    const mod = await apiFetch(`/api/v1/courses/${courseId}/modules`, {
      method: 'POST',
      token: ownerAToken,
      body: { title: 'Week 1: Grace', position: 1 },
    });
    const lesson = await apiFetch(`/api/v1/courses/modules/${(mod.json as { id: string }).id}/lessons`, {
      method: 'POST',
      token: ownerAToken,
      body: { title: 'Understanding Grace', content: 'Lesson content body.' },
    });
    const enroll = await apiFetch(`/api/v1/courses/${courseId}/enroll`, {
      method: 'POST',
      token: ownerAToken,
      body: { memberId: memberA1Id },
    });
    const done = await apiFetch(
      `/api/v1/courses/enrollments/${(enroll.json as { id: string }).id}/lessons/${(lesson.json as { id: string }).id}/complete`,
      { method: 'POST', token: ownerAToken },
    );
    expect(done.status).toBe(201);

    // Worship plan & item
    const wp = await apiFetch('/api/v1/worship/plans', {
      method: 'POST',
      token: ownerAToken,
      body: { title: 'Sunday Order', serviceDate: '2026-12-27', status: 'ready' },
    });
    expect(wp.status).toBe(201);
    const wpi = await apiFetch(`/api/v1/worship/plans/${(wp.json as { id: string }).id}/items`, {
      method: 'POST',
      token: ownerAToken,
      body: { position: 1, itemType: 'song', title: 'Opening Hymn', durationMinutes: 5, musicalKey: 'G' },
    });
    expect(wpi.status).toBe(201);

    // Sermon publish + PostgreSQL full-text search (authenticated & public)
    const ser = await apiFetch('/api/v1/sermons', {
      method: 'POST',
      token: ownerAToken,
      body: {
        title: 'Steadfast Hope in Trials',
        speakerName: 'Guest Speaker',
        scriptureReference: 'Romans 5:3-5',
        summary: 'Encouragement about perseverance and steadfast hope.',
        publishNow: true,
      },
    });
    expect(ser.status).toBe(201);
    const found = await apiFetch('/api/v1/public/hkm-ministries/sermons?q=steadfast');
    expect(found.status).toBe(200);
    expect((found.json as Array<{ title: string }>).some((s) => s.title.includes('Steadfast'))).toBe(true);

    // Tenant-scoped S3 media upload key prefix
    const media = await apiFetch('/api/v1/media/upload-plan', {
      method: 'POST',
      token: ownerAToken,
      body: { fileName: 'Sunday Sermon.mp3', mediaType: 'audio', sizeBytes: 1024000 },
    });
    expect(media.status).toBe(201);
    expect((media.json as { asset: { storage_key: string } }).asset.storage_key).toContain(`tenants/${tenantAId}/media/`);

    // Automation rule creation & dry-run simulation
    const rule = await apiFetch('/api/v1/automation/rules', {
      method: 'POST',
      token: ownerAToken,
      body: {
        name: 'Welcome Visitor SMS',
        triggerEvent: 'visitor.created',
        conditions: { consentContact: true },
        actions: [{ type: 'send_sms_template', template: 'welcome' }],
        isActive: false,
      },
    });
    expect(rule.status).toBe(201);
    const sim = await apiFetch(`/api/v1/automation/rules/${(rule.json as { id: string }).id}/test-run`, {
      method: 'POST',
      token: ownerAToken,
    });
    expect(sim.status).toBe(201);

    // Optional AI assistant reports PENDING_CONFIGURATION when disabled
    const ai = await apiFetch('/api/v1/ai/assist', {
      method: 'POST',
      token: ownerAToken,
      body: { task: 'announcement_draft', prompt: 'Draft a short reminder for Sunday gathering.' },
    });
    expect(ai.status).toBe(503);
    expect((ai.json as { code: string }).code).toBe('PENDING_CONFIGURATION');

    // Welfare confidentiality: default church owner denied; explicit grant works & encrypts notes
    expect((await apiFetch('/api/v1/welfare/cases', { token: ownerAToken })).status).toBe(403);
    const welfareUserId = await createSeededUser('welfare@e2e.local', 'StrongPass123', { tenantId: tenantAId, roleSlug: 'church_owner' });
    await grantCustomPermission(tenantAId, welfareUserId, ['welfare:cases:manage'], 'custom_welfare_officer');
    const wLogin = await apiFetch('/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'welfare@e2e.local', password: 'StrongPass123', tenantSlug: 'hkm-ministries' },
    });
    const wToken = (wLogin.json as { tokens: { accessToken: string } }).tokens.accessToken;
    const wc = await apiFetch('/api/v1/welfare/cases', {
      method: 'POST',
      token: wToken,
      body: { caseType: 'medical_support', assessmentNote: 'Confidential household assessment' },
    });
    expect(wc.status).toBe(201);
    const disb = await apiFetch(`/api/v1/welfare/cases/${(wc.json as { id: string }).id}/disbursements`, {
      method: 'POST',
      token: wToken,
      body: { amount: '5000.00', currency: 'KES' },
    });
    expect(disb.status).toBe(201);
    const wList = await apiFetch('/api/v1/welfare/cases', { token: wToken });
    expect((wList.json as Array<{ assessments: Array<{ notes: string }> }>)[0]!.assessments[0]!.notes).toBe(
      'Confidential household assessment',
    );

    // Safeguarding incident report encrypted & gated
    const inc = await apiFetch('/api/v1/children/safeguarding-incidents', {
      method: 'POST',
      token: childrenWorkerAToken,
      body: { reportText: 'Restricted incident logged for safeguarding review.' },
    });
    expect(inc.status).toBe(201);

    // Commercial SaaS platform invoice strictly separated from church donations
    const inv = await apiFetch('/api/v1/platform/invoices', {
      method: 'POST',
      token: platformToken,
      body: {
        tenantId: tenantAId,
        planCode: 'professional',
        amount: '12000.00',
        currency: 'KES',
        periodStart: '2026-12-01',
        periodEnd: '2026-12-31',
      },
    });
    expect(inv.status).toBe(201);
    const invPaid = await apiFetch(`/api/v1/platform/invoices/${(inv.json as { id: string }).id}/status`, {
      method: 'PATCH',
      token: platformToken,
      body: { status: 'paid' },
    });
    expect(invPaid.status).toBe(200);
    expect((invPaid.json as { status: string }).status).toBe('paid');

    // Tenant A sees its own commercial invoice; Tenant B sees zero
    const tAInvs = await apiFetch('/api/v1/tenant/billing/invoices', { token: ownerAToken });
    expect(tAInvs.status).toBe(200);
    expect((tAInvs.json as unknown[]).length).toBe(1);
    const tBInvs = await apiFetch('/api/v1/tenant/billing/invoices', { token: ownerBToken });
    expect((tBInvs.json as unknown[]).length).toBe(0);

    // Platform metadata export excludes confidential member records
    const meta = await apiFetch(`/api/v1/platform/tenants/${tenantAId}/export-metadata`, { token: platformToken });
    expect(meta.status).toBe(200);
    expect(JSON.stringify(meta.json)).not.toContain('alice@example.org');
    expect(JSON.stringify(meta.json)).not.toContain('Confidential household assessment');
  });

  it('returns camelCase DTOs for members, services, events, and public site payloads', async () => {
    const members = await apiFetch('/api/v1/members', { token: ownerAToken });
    expect(members.status).toBe(200);
    const items = (members.json as { items: Array<Record<string, unknown>> }).items;
    expect(items.length).toBeGreaterThan(0);
    expect(typeof items[0]!.membershipNumber).toBe('string');
    expect(typeof items[0]!.firstName).toBe('string');
    expect(typeof items[0]!.membershipStatus).toBe('string');

    const site = await apiFetch('/api/v1/public/hkm-ministries/site');
    expect(site.status).toBe(200);
    const payload = site.json as {
      services: Array<Record<string, unknown>>;
      events: Array<Record<string, unknown>>;
    };
    expect(payload.services.length).toBeGreaterThan(0);
    expect(typeof payload.services[0]!.startTime).toBe('string');
    expect(payload.events.length).toBeGreaterThan(0);
    expect(typeof payload.events[0]!.startsAt).toBe('string');

    const services = await apiFetch('/api/v1/attendance/services', { token: ownerAToken });
    expect(services.status).toBe(200);
    expect(typeof (services.json as Array<Record<string, unknown>>)[0]!.startTime).toBe('string');
  });

  it('enforces branch-scoped authorization and membership invitation flow', async () => {
    const b1 = await apiFetch('/api/v1/tenant/branches', {
      method: 'POST',
      token: ownerAToken,
      body: { name: 'Branch One', code: 'BR1' },
    });
    const b2 = await apiFetch('/api/v1/tenant/branches', {
      method: 'POST',
      token: ownerAToken,
      body: { name: 'Branch Two', code: 'BR2' },
    });
    expect(b1.status).toBe(201);
    expect(b2.status).toBe(201);
    const branch1Id = (b1.json as { id: string }).id;
    const branch2Id = (b2.json as { id: string }).id;

    const m1 = await apiFetch('/api/v1/members', {
      method: 'POST',
      token: ownerAToken,
      body: { firstName: 'BranchOne', lastName: 'Member', branchId: branch1Id },
    });
    const m2 = await apiFetch('/api/v1/members', {
      method: 'POST',
      token: ownerAToken,
      body: { firstName: 'BranchTwo', lastName: 'Member', branchId: branch2Id },
    });
    expect(m1.status).toBe(201);
    expect(m2.status).toBe(201);

    // Owner invites a branch-pinned secretary; invited user cannot login until accepting.
    const invite = await apiFetch('/api/v1/tenant/memberships', {
      method: 'POST',
      token: ownerAToken,
      body: { email: 'branch-secretary@e2e.local', roleSlug: 'secretary', branchId: branch1Id, status: 'invited' },
    });
    expect(invite.status).toBe(201);
    const inviteToken = (invite.json as { inviteToken?: string }).inviteToken;
    expect(inviteToken).toBeTruthy();

    const earlyLogin = await apiFetch('/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'branch-secretary@e2e.local', password: 'StrongPass123', tenantSlug: 'hkm-ministries' },
    });
    expect(earlyLogin.status).toBe(401);

    const accepted = await apiFetch('/api/v1/auth/accept-invite', {
      method: 'POST',
      body: {
        token: inviteToken,
        password: 'StrongPass123',
        firstName: 'Branch',
        lastName: 'Secretary',
      },
    });
    expect(accepted.status).toBe(201);
    const secretaryToken = (accepted.json as { tokens: { accessToken: string } }).tokens.accessToken;
    expect((accepted.json as { principal: { activeBranchId: string | null } }).principal.activeBranchId).toBe(branch1Id);

    // Reusing the invite token fails.
    const replay = await apiFetch('/api/v1/auth/accept-invite', {
      method: 'POST',
      body: { token: inviteToken, password: 'StrongPass123', firstName: 'Branch', lastName: 'Secretary' },
    });
    expect(replay.status).toBe(400);

    // Branch-pinned secretary sees only branch 1 members and cannot write into branch 2.
    const seen = await apiFetch('/api/v1/members', { token: secretaryToken });
    expect(seen.status).toBe(200);
    const seenBody = seen.json as { items: Array<{ branchId: string | null }>; total: number };
    expect(seenBody.total).toBe(1);
    expect(seenBody.items.every((m) => m.branchId === branch1Id)).toBe(true);

    const crossBranchCreate = await apiFetch('/api/v1/members', {
      method: 'POST',
      token: secretaryToken,
      body: { firstName: 'Cross', lastName: 'Branch', branchId: branch2Id },
    });
    expect(crossBranchCreate.status).toBe(403);
    expect((crossBranchCreate.json as { code: string }).code).toBe('BRANCH_SCOPE_VIOLATION');

    // Visitor follow-up across branches is blocked as well.
    const visitorB2 = await apiFetch('/api/v1/public/hkm-ministries/visitors', {
      method: 'POST',
      body: { firstName: 'Other', lastName: 'Visitor' },
    });
    expect(visitorB2.status).toBe(201);
    // Public visitor has no branch; branch-pinned staff cannot access unassigned branch records.
    const crossFollowup = await apiFetch(`/api/v1/visitors/${(visitorB2.json as { id: string }).id}/followups`, {
      method: 'POST',
      token: secretaryToken,
      body: { activityType: 'call', notes: 'Attempt outside branch scope' },
    });
    expect(crossFollowup.status).toBe(403);

    // Owner can list roles/memberships.
    const roles = await apiFetch('/api/v1/tenant/roles', { token: ownerAToken });
    expect(roles.status).toBe(200);
    expect((roles.json as Array<Record<string, unknown>>).some((r) => r.slug === 'secretary')).toBe(true);
    const memberships = await apiFetch('/api/v1/tenant/memberships', { token: ownerAToken });
    expect(memberships.status).toBe(200);
    expect(
      (memberships.json as Array<Record<string, unknown>>).some((m) => m.email === 'branch-secretary@e2e.local'),
    ).toBe(true);
  });

  it('enforces prayer visibility and status update restrictions', async () => {
    const branchPastorId = await createSeededUser('branch-pastor@e2e.local', 'StrongPass123', {
      tenantId: tenantAId,
      roleSlug: 'branch_pastor',
    });
    void branchPastorId;
    const pLogin = await apiFetch('/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'branch-pastor@e2e.local', password: 'StrongPass123', tenantSlug: 'hkm-ministries' },
    });
    expect(pLogin.status).toBe(201);
    const pastorBranchToken = (pLogin.json as { tokens: { accessToken: string } }).tokens.accessToken;

    const privateReq = await apiFetch('/api/v1/prayer-requests', {
      method: 'POST',
      token: ownerAToken,
      body: { title: 'Private matter', body: 'Private prayer details', visibility: 'private' },
    });
    expect(privateReq.status).toBe(201);
    const privateId = (privateReq.json as { id: string }).id;

    const pastorsOnly = await apiFetch('/api/v1/prayer-requests', {
      method: 'POST',
      token: ownerAToken,
      body: { title: 'Pastors only matter', body: 'Pastoral prayer details', visibility: 'pastors_only' },
    });
    const pastorsOnlyId = (pastorsOnly.json as { id: string }).id;
    const prayerTeam = await apiFetch('/api/v1/prayer-requests', {
      method: 'POST',
      token: ownerAToken,
      body: { title: 'Prayer team matter', body: 'Team prayer details', visibility: 'prayer_team' },
    });
    expect(prayerTeam.status).toBe(201);

    const pastorList = await apiFetch('/api/v1/prayer-requests', { token: pastorBranchToken });
    expect(pastorList.status).toBe(200);
    const list = pastorList.json as Array<{ id: string; visibility: string }>;
    expect(list.some((p) => p.visibility === 'prayer_team')).toBe(true);
    expect(list.some((p) => p.id === pastorsOnlyId)).toBe(true);
    expect(list.some((p) => p.id === privateId)).toBe(false);

    const forbiddenUpdate = await apiFetch(`/api/v1/prayer-requests/${pastorsOnlyId}/status`, {
      method: 'PATCH',
      token: ownerAToken,
      body: { status: 'praying' },
    });
    expect(forbiddenUpdate.status).toBe(403);

    const privateUpdate = await apiFetch(`/api/v1/prayer-requests/${privateId}/status`, {
      method: 'PATCH',
      token: pastorBranchToken,
      body: { status: 'praying' },
    });
    expect(privateUpdate.status).toBe(403);
  });

  it('requires password re-auth for MFA enrollment and rejects TOTP replay', async () => {
    await createSeededUser('mfa@e2e.local', 'StrongPass123', { tenantId: tenantAId, roleSlug: 'church_admin' });
    const login = await apiFetch('/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'mfa@e2e.local', password: 'StrongPass123', tenantSlug: 'hkm-ministries' },
    });
    expect(login.status).toBe(201);
    const token = (login.json as { tokens: { accessToken: string } }).tokens.accessToken;

    const badEnroll = await apiFetch('/api/v1/auth/mfa/enroll', {
      method: 'POST',
      token,
      body: { password: 'WrongPass123' },
    });
    expect(badEnroll.status).toBe(401);

    const enroll = await apiFetch('/api/v1/auth/mfa/enroll', {
      method: 'POST',
      token,
      body: { password: 'StrongPass123' },
    });
    expect(enroll.status).toBe(201);
    const secret = (enroll.json as { secret: string }).secret;

    const now = Date.now();
    const code = generateTotpCode(secret, now);
    const verify = await apiFetch('/api/v1/auth/mfa/verify', {
      method: 'POST',
      token,
      body: { code },
    });
    expect(verify.status).toBe(201);

    const noCode = await apiFetch('/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'mfa@e2e.local', password: 'StrongPass123', tenantSlug: 'hkm-ministries' },
    });
    expect(noCode.status).toBe(401);
    expect((noCode.json as { code: string }).code).toBe('MFA_REQUIRED');

    // Same TOTP step cannot be replayed.
    const replayLogin = await apiFetch('/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'mfa@e2e.local', password: 'StrongPass123', tenantSlug: 'hkm-ministries', totpCode: code },
    });
    expect(replayLogin.status).toBe(401);
    expect((replayLogin.json as { code: string }).code).toBe('MFA_INVALID');

    const nextCode = generateTotpCode(secret, now + 30_000);
    const goodLogin = await apiFetch('/api/v1/auth/login', {
      method: 'POST',
      body: {
        email: 'mfa@e2e.local',
        password: 'StrongPass123',
        tenantSlug: 'hkm-ministries',
        totpCode: nextCode,
      },
    });
    expect(goodLogin.status).toBe(201);
  });

  it('rejects cross-currency donations/journals, expired entitlements, and malformed JSON cleanly', async () => {
    const fundsRes = await apiFetch('/api/v1/finance/funds', { token: treasurerAToken });
    expect(fundsRes.status).toBe(200);
    const fundId = (fundsRes.json as Array<{ id: string; currency: string }>)[0]!.id;

    const badDonation = await apiFetch('/api/v1/finance/donations', {
      method: 'POST',
      token: treasurerAToken,
      body: {
        fundId,
        amount: '10.00',
        currency: 'USD',
        channel: 'cash',
        reference: 'CUR-MISMATCH-1',
      },
    });
    expect(badDonation.status).toBe(422);
    expect((badDonation.json as { code: string }).code).toBe('CURRENCY_MISMATCH');

    const accs = await apiFetch('/api/v1/finance/accounts', { token: treasurerAToken });
    const accList = accs.json as Array<{ id: string; accountCode: string }>;
    const cashId = accList.find((a) => a.accountCode === '1000')!.id;
    const incomeId = accList.find((a) => a.accountCode === '4000')!.id;
    const badJournal = await apiFetch('/api/v1/finance/journal-entries', {
      method: 'POST',
      token: treasurerAToken,
      body: {
        reference: 'JE-CUR-MISMATCH',
        description: 'USD journal on KES accounts',
        currency: 'USD',
        entryDate: '2026-12-23',
        postImmediately: true,
        lines: [
          { accountId: cashId, debit: '10.00', credit: '0.00' },
          { accountId: incomeId, debit: '0.00', credit: '10.00' },
        ],
      },
    });
    expect(badJournal.status).toBe(422);
    expect((badJournal.json as { code: string }).code).toBe('CURRENCY_MISMATCH');

    const malformed = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not-valid-json',
    });
    expect(malformed.status).toBe(400);
    const malformedJson = (await malformed.json()) as { code: string };
    expect(malformedJson.code).toBe('INVALID_JSON');

    // Expire Tenant B's subscription and confirm feature endpoints reject it.
    await withTenantContext(db, tenantBId, (tx) =>
      tx.query("UPDATE tenant_subscriptions SET period_end = NOW() - INTERVAL '1 day' WHERE tenant_id = $1", [tenantBId]),
    );
    const expired = await apiFetch('/api/v1/volunteers', { token: ownerBToken });
    expect(expired.status).toBe(402);
    expect((expired.json as { code: string }).code).toBe('SUBSCRIPTION_EXPIRED');
  });
});

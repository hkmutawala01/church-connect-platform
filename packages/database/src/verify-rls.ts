import { PGlite } from '@electric-sql/pglite';
import {
  applyMigrations,
  type DatabaseHandle,
  type SqlExecutor,
  withAuthLookupContext,
  withPlatformContext,
  withProviderContext,
  withTenantContext,
} from './client';
import { seedBaseline } from './seed-baseline';

function createPgliteHandle(pg: PGlite): DatabaseHandle {
  return {
    async query<T = Record<string, unknown>>(text: string, params?: unknown[]) {
      const result = await pg.query<T>(text, params);
      return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
    },
    async exec(sql: string) {
      await pg.exec(sql);
    },
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      return pg.transaction(async (trx) => {
        const tx: SqlExecutor = {
          async query<R = Record<string, unknown>>(text: string, params?: unknown[]) {
            const res = await trx.query<R>(text, params);
            return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
          },
        };
        return fn(tx);
      });
    },
    async close() {
      await pg.close();
    },
  };
}

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

async function expectError(label: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    console.log(`PASS [rejected as expected]: ${label} -> ${(err as Error).message.split('\n')[0]}`);
    return;
  }
  throw new Error(`ASSERTION FAILED: expected rejection for "${label}", but succeeded.`);
}

export async function runRlsVerification(): Promise<void> {
  const pg = new PGlite();
  const db = createPgliteHandle(pg);

  try {
    const applied = await applyMigrations(db);
    assert(applied.length >= 2, 'Expected both migrations to apply.');
    console.log(`PASS: applied migrations (${applied.join(', ')})`);

    const { tenantId: tenantA } = await seedBaseline(db);
    const tenantBRes = await db.query<{ id: string }>(
      "INSERT INTO tenants (name, slug, status, currency) VALUES ('Second Church', 'second-church', 'active', 'KES') RETURNING id",
    );
    const tenantB = tenantBRes.rows[0]!.id;

    // Seed isolated members in Tenant A and Tenant B
    const memberARes = await withTenantContext(db, tenantA, async (tx) =>
      tx.query<{ id: string }>(
        "INSERT INTO members (tenant_id, membership_number, first_name, last_name) VALUES ($1, 'A-001', 'Alice', 'TenantA') RETURNING id",
        [tenantA],
      ),
    );
    const memberA = memberARes.rows[0]!.id;

    const branchBRes = await withTenantContext(db, tenantB, async (tx) =>
      tx.query<{ id: string }>(
        "INSERT INTO branches (tenant_id, name, code) VALUES ($1, 'Branch B', 'BR-B') RETURNING id",
        [tenantB],
      ),
    );
    const branchB = branchBRes.rows[0]!.id;

    await withTenantContext(db, tenantB, async (tx) =>
      tx.query(
        "INSERT INTO members (tenant_id, branch_id, membership_number, first_name, last_name) VALUES ($1, $2, 'B-001', 'Bob', 'TenantB')",
        [tenantB, branchB],
      ),
    );

    // 1. Fail-closed check under restricted role with NO tenant context
    const unsetRows = await db.withTransaction(async (tx) => {
      await tx.query('SET LOCAL ROLE app_runtime');
      return tx.query('SELECT id FROM members');
    });
    assert(unsetRows.rows.length === 0, 'Unset tenant context must return zero rows.');
    console.log('PASS: fail-closed RLS returns zero rows when tenant context is unset');

    // 2. Tenant A sees only Tenant A rows under app_runtime
    const seenByA = await withTenantContext(
      db,
      tenantA,
      (tx) => tx.query<{ membership_number: string }>('SELECT membership_number FROM members'),
      { switchRole: true },
    );
    assert(
      seenByA.rows.length === 1 && seenByA.rows[0]!.membership_number === 'A-001',
      'Tenant A must see strictly its own member record.',
    );
    console.log('PASS: cross-tenant read isolation verified (Tenant A cannot read Tenant B)');

    // 3. Tenant A cannot INSERT row stamped with Tenant B id under app_runtime
    await expectError('cross-tenant INSERT blocked by RLS WITH CHECK', () =>
      withTenantContext(
        db,
        tenantA,
        (tx) =>
          tx.query(
            "INSERT INTO members (tenant_id, membership_number, first_name, last_name) VALUES ($1, 'EVIL-1', 'Eve', 'Spoof')",
            [tenantB],
          ),
        { switchRole: true },
      ),
    );

    // 4. Composite FK prevents linking Tenant A member to Tenant B branch
    await expectError('cross-tenant composite FK violation', () =>
      withTenantContext(db, tenantA, (tx) =>
        tx.query('UPDATE members SET branch_id = $1 WHERE id = $2', [branchB, memberA]),
      ),
    );

    // 5. Duplicate attendance check-in rejected
    const { sessionId } = await withTenantContext(db, tenantA, async (tx) => {
      const svc = await tx.query<{ id: string }>(
        "INSERT INTO services (tenant_id, name, day_of_week, start_time) VALUES ($1, 'Main', 0, '09:00') RETURNING id",
        [tenantA],
      );
      const sess = await tx.query<{ id: string }>(
        "INSERT INTO attendance_sessions (tenant_id, service_id, session_date) VALUES ($1, $2, '2026-12-20') RETURNING id",
        [tenantA, svc.rows[0]!.id],
      );
      await tx.query(
        'INSERT INTO attendance_records (tenant_id, session_id, member_id) VALUES ($1, $2, $3)',
        [tenantA, sess.rows[0]!.id, memberA],
      );
      return { sessionId: sess.rows[0]!.id };
    });
    await expectError('duplicate attendance check-in', () =>
      withTenantContext(db, tenantA, (tx) =>
        tx.query('INSERT INTO attendance_records (tenant_id, session_id, member_id) VALUES ($1, $2, $3)', [
          tenantA,
          sessionId,
          memberA,
        ]),
      ),
    );

    // 6. Double-entry balanced journal validation & immutability
    const { cashId, incomeId, badJeId, goodJeId } = await withTenantContext(db, tenantA, async (tx) => {
      const accs = await tx.query<{ id: string; account_code: string }>(
        'SELECT id, account_code FROM accounts ORDER BY account_code',
      );
      const cId = accs.rows.find((a) => a.account_code === '1000')!.id;
      const iId = accs.rows.find((a) => a.account_code === '4000')!.id;

      const badJe = await tx.query<{ id: string }>(
        "INSERT INTO journal_entries (tenant_id, reference, description, currency, entry_date, status) VALUES ($1, 'JE-BAD', 'Bad entry', 'KES', '2026-12-20', 'draft') RETURNING id",
        [tenantA],
      );
      await tx.query(
        'INSERT INTO journal_lines (tenant_id, journal_entry_id, account_id, debit, credit) VALUES ($1, $2, $3, 100.00, 0.00)',
        [tenantA, badJe.rows[0]!.id, cId],
      );
      await tx.query(
        'INSERT INTO journal_lines (tenant_id, journal_entry_id, account_id, debit, credit) VALUES ($1, $2, $3, 0.00, 80.00)',
        [tenantA, badJe.rows[0]!.id, iId],
      );

      const goodJe = await tx.query<{ id: string }>(
        "INSERT INTO journal_entries (tenant_id, reference, description, currency, entry_date, status) VALUES ($1, 'JE-OK', 'Tithe receipt', 'KES', '2026-12-20', 'draft') RETURNING id",
        [tenantA],
      );
      await tx.query(
        'INSERT INTO journal_lines (tenant_id, journal_entry_id, account_id, debit, credit) VALUES ($1, $2, $3, 500.00, 0.00)',
        [tenantA, goodJe.rows[0]!.id, cId],
      );
      await tx.query(
        'INSERT INTO journal_lines (tenant_id, journal_entry_id, account_id, debit, credit) VALUES ($1, $2, $3, 0.00, 500.00)',
        [tenantA, goodJe.rows[0]!.id, iId],
      );
      await tx.query("UPDATE journal_entries SET status = 'posted' WHERE id = $1", [goodJe.rows[0]!.id]);
      console.log('PASS: balanced double-entry journal posted successfully');

      return { cashId: cId, incomeId: iId, badJeId: badJe.rows[0]!.id, goodJeId: goodJe.rows[0]!.id };
    });
    void cashId;
    void incomeId;

    await expectError('unbalanced journal posting blocked by DB trigger', () =>
      withTenantContext(db, tenantA, (tx) =>
        tx.query("UPDATE journal_entries SET status = 'posted' WHERE id = $1", [badJeId]),
      ),
    );
    await expectError('posted journal deletion blocked', () =>
      withTenantContext(db, tenantA, (tx) => tx.query('DELETE FROM journal_entries WHERE id = $1', [goodJeId])),
    );
    await expectError('posted journal line mutation blocked', () =>
      withTenantContext(db, tenantA, (tx) =>
        tx.query('UPDATE journal_lines SET debit = 999.00 WHERE journal_entry_id = $1', [goodJeId]),
      ),
    );

    // 7. Duplicate payment callback reference blocked (provider scope allows only tenant-less callback rows)
    await withProviderContext(db, (tx) =>
      tx.query(
        "INSERT INTO payment_callbacks (provider, external_reference, payload_hash, verified) VALUES ('mpesa_daraja', 'MPESA-REF-001', 'abc', TRUE)",
      ),
    );
    await expectError('duplicate payment callback reference rejected', () =>
      withProviderContext(db, (tx) =>
        tx.query(
          "INSERT INTO payment_callbacks (provider, external_reference, payload_hash, verified) VALUES ('mpesa_daraja', 'MPESA-REF-001', 'abc', TRUE)",
        ),
      ),
    );

    // 8. Append-only audit logs cannot be mutated/deleted & are isolated by scope
    const logRes = await withTenantContext(db, tenantA, (tx) =>
      tx.query<{ id: string }>(
        "INSERT INTO audit_logs (tenant_id, scope, action, resource_type) VALUES ($1, 'tenant', 'member.created', 'member') RETURNING id",
        [tenantA],
      ),
    );
    await expectError('audit log mutation blocked', () =>
      db.query("UPDATE audit_logs SET action = 'tampered' WHERE id = $1", [logRes.rows[0]!.id]),
    );
    const platformAuditSeen = await withPlatformContext(
      db,
      (tx) => tx.query('SELECT id FROM audit_logs'),
      { switchRole: true },
    );
    assert(platformAuditSeen.rows.length === 0, 'Platform scope must not read tenant audit logs.');
    console.log('PASS: platform audit scope isolated from tenant audit logs');

    // 9. Scoped auth_lookup allows reading only own memberships
    const roleMember = await db.query<{ id: string }>("SELECT id FROM roles WHERE tenant_id IS NULL AND slug = 'member'");
    const userA = (
      await db.query<{ id: string }>("INSERT INTO users (email, status) VALUES ('rls-a@test.local', 'active') RETURNING id")
    ).rows[0]!.id;
    const userB = (
      await db.query<{ id: string }>("INSERT INTO users (email, status) VALUES ('rls-b@test.local', 'active') RETURNING id")
    ).rows[0]!.id;
    await withTenantContext(db, tenantA, (tx) =>
      tx.query('INSERT INTO tenant_memberships (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
        tenantA,
        userA,
        roleMember.rows[0]!.id,
      ]),
    );
    await withTenantContext(db, tenantB, (tx) =>
      tx.query('INSERT INTO tenant_memberships (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
        tenantB,
        userB,
        roleMember.rows[0]!.id,
      ]),
    );
    const seenByAuthA = await withAuthLookupContext(
      db,
      userA,
      (tx) => tx.query<{ user_id: string }>('SELECT user_id FROM tenant_memberships'),
      { switchRole: true },
    );
    assert(
      seenByAuthA.rows.length === 1 && seenByAuthA.rows[0]!.user_id === userA,
      'auth_lookup scope must only return memberships for the specified user.',
    );
    console.log('PASS: auth_lookup RLS strictly isolates membership reads per user');

    // 10. Platform scope can read commercial metadata (branding/subscriptions) but NOT members
    const platformBranding = await withPlatformContext(
      db,
      (tx) => tx.query('SELECT tenant_id FROM tenant_branding'),
      { switchRole: true },
    );
    assert(platformBranding.rows.length >= 1, 'Platform scope should read non-confidential branding metadata.');
    const platformMembers = await withPlatformContext(
      db,
      (tx) => tx.query('SELECT id FROM members'),
      { switchRole: true },
    );
    assert(platformMembers.rows.length === 0, 'Platform scope MUST see zero confidential member rows.');
    console.log('PASS: platform scope reads branding metadata while seeing zero members');

    // 11. Migration 0004: worship_plans tenant isolation + platform_invoices separation
    const wpA = await withTenantContext(db, tenantA, (tx) =>
      tx.query<{ id: string }>(
        "INSERT INTO worship_plans (tenant_id, title, service_date) VALUES ($1, 'Sunday Plan A', '2026-12-27') RETURNING id",
        [tenantA],
      ),
    );
    assert(Boolean(wpA.rows[0]?.id), 'Tenant A worship plan should be created.');
    const wpSeenByB = await withTenantContext(
      db,
      tenantB,
      (tx) => tx.query('SELECT id FROM worship_plans'),
      { switchRole: true },
    );
    assert(wpSeenByB.rows.length === 0, 'Tenant B must not read Tenant A worship plans.');

    const starterPlan = await db.query<{ id: string }>("SELECT id FROM subscription_plans WHERE code = 'starter'");
    await withPlatformContext(
      db,
      (tx) =>
        tx.query(
          "INSERT INTO platform_invoices (tenant_id, plan_id, invoice_number, amount, currency, period_start, period_end) VALUES ($1, $2, 'INV-RLS-001', 4500.00, 'KES', '2026-12-01', '2026-12-31')",
          [tenantA, starterPlan.rows[0]!.id],
        ),
      { switchRole: true },
    );
    const invSeenByB = await withTenantContext(
      db,
      tenantB,
      (tx) => tx.query('SELECT invoice_number FROM platform_invoices'),
      { switchRole: true },
    );
    assert(invSeenByB.rows.length === 0, 'Tenant B must not see Tenant A platform invoices.');
    const invSeenByA = await withTenantContext(
      db,
      tenantA,
      (tx) => tx.query<{ invoice_number: string }>('SELECT invoice_number FROM platform_invoices'),
      { switchRole: true },
    );
    assert(invSeenByA.rows.length === 1, 'Tenant A should read its own platform invoice.');
    await expectError('tenant scope cannot insert commercial platform invoices', () =>
      withTenantContext(
        db,
        tenantA,
        (tx) =>
          tx.query(
            "INSERT INTO platform_invoices (tenant_id, plan_id, invoice_number, amount, currency, period_start, period_end) VALUES ($1, $2, 'INV-FORGED', 0.00, 'KES', '2026-12-01', '2026-12-31')",
            [tenantA, starterPlan.rows[0]!.id],
          ),
        { switchRole: true },
      ),
    );
    console.log('PASS: worship_plans and platform_invoices RLS strictly enforced');

    // 12. Migration 0005: hardening RLS on remaining tables
    await withTenantContext(db, tenantA, (tx) =>
      tx.query(
        "INSERT INTO device_tokens (tenant_id, user_id, platform, token) VALUES ($1, $2, 'android', 'device-token-a')",
        [tenantA, userA],
      ),
    );
    const deviceSeenByB = await withTenantContext(
      db,
      tenantB,
      (tx) => tx.query('SELECT id FROM device_tokens'),
      { switchRole: true },
    );
    assert(deviceSeenByB.rows.length === 0, 'Tenant B must not read Tenant A device tokens.');

    await withTenantContext(db, tenantA, (tx) =>
      tx.query(
        "INSERT INTO payment_callbacks (tenant_id, provider, external_reference, payload_hash, verified) VALUES ($1, 'mpesa_daraja', 'TENANT-A-CB', 'h', TRUE)",
        [tenantA],
      ),
    );
    const tenantCallbackSeenByB = await withTenantContext(
      db,
      tenantB,
      (tx) => tx.query('SELECT id FROM payment_callbacks'),
      { switchRole: true },
    );
    assert(tenantCallbackSeenByB.rows.length === 0, 'Tenant B must not read Tenant A payment callbacks.');
    const globalCallbackSeenByTenant = await withTenantContext(
      db,
      tenantA,
      (tx) => tx.query("SELECT id FROM payment_callbacks WHERE external_reference = 'MPESA-REF-001'"),
      { switchRole: true },
    );
    assert(globalCallbackSeenByTenant.rows.length === 0, 'Tenant scope must not read provider-global callbacks.');

    await withTenantContext(db, tenantA, (tx) =>
      tx.query(
        "INSERT INTO audit_log_events (audit_log_id, field_name, before_value, after_value) VALUES ($1, 'status', 'new', 'active')",
        [logRes.rows[0]!.id],
      ),
    );
    const auditEventsSeenByB = await withTenantContext(
      db,
      tenantB,
      (tx) => tx.query('SELECT id FROM audit_log_events'),
      { switchRole: true },
    );
    assert(auditEventsSeenByB.rows.length === 0, 'Tenant B must not read Tenant A audit log events.');

    await withTenantContext(db, tenantA, (tx) =>
      tx.query(
        "INSERT INTO roles (tenant_id, slug, name, scope, is_system) VALUES ($1, 'branch_custom', 'Custom', 'branch', FALSE)",
        [tenantA],
      ),
    );
    const roleSeenByB = await withTenantContext(
      db,
      tenantB,
      (tx) => tx.query("SELECT id FROM roles WHERE slug = 'branch_custom'"),
      { switchRole: true },
    );
    assert(roleSeenByB.rows.length === 0, 'Tenant B must not read Tenant A custom roles.');
    const systemRolesSeen = await withTenantContext(
      db,
      tenantB,
      (tx) => tx.query("SELECT id FROM roles WHERE tenant_id IS NULL AND slug = 'member'"),
      { switchRole: true },
    );
    assert(systemRolesSeen.rows.length === 1, 'System role templates must remain globally readable.');
    console.log('PASS: 0005 RLS hardening covers device_tokens, payment_callbacks, audit_log_events, and roles');

    console.log('\nALL POSTGRESQL RLS & INTEGRITY CHECKS PASSED.');
  } finally {
    await db.close();
  }
}

if (require.main === module) {
  runRlsVerification().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

import { hashPassword } from '@church-connect/auth';
import { createPgDatabase, type DatabaseHandle, type SqlExecutor, withTenantContext } from './client';
import { seedBaseline } from './seed-baseline';

const DEMO_PASSWORD = 'DemoPass2026!';

interface TenantDemoOptions {
  slug: string;
  name: string;
  tagline: string;
  primaryColor: string;
  accentColor: string;
  branches: Array<{ code: string; name: string; city: string; isHeadquarters: boolean }>;
  memberPrefix: string;
}

interface SeededUser {
  id: string;
  email: string;
  roleSlug: string;
  tenantId: string;
  branchId?: string | null;
  label: string;
}

async function upsertUser(
  db: DatabaseHandle,
  email: string,
  firstName: string,
  lastName: string,
  passwordHash: string,
  isPlatformOperator = false,
): Promise<string> {
  const normalized = email.toLowerCase();
  const res = await db.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, status, is_platform_operator, email_verified_at)
     VALUES ($1, $2, 'active', $3, NOW())
     ON CONFLICT (email) DO UPDATE SET
       password_hash = EXCLUDED.password_hash,
       status = 'active',
       is_platform_operator = EXCLUDED.is_platform_operator,
       email_verified_at = COALESCE(users.email_verified_at, NOW()),
       invite_token_hash = NULL,
       invite_expires_at = NULL,
       updated_at = NOW()
     RETURNING id`,
    [normalized, passwordHash, isPlatformOperator],
  );
  const userId = res.rows[0]!.id;
  await db.query(
    `INSERT INTO user_profiles (user_id, first_name, last_name)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO UPDATE SET first_name = EXCLUDED.first_name, last_name = EXCLUDED.last_name, updated_at = NOW()`,
    [userId, firstName, lastName],
  );
  if (isPlatformOperator) {
    await db.query(
      `INSERT INTO platform_users (user_id, operator_role, status)
       VALUES ($1, 'platform_admin', 'active')
       ON CONFLICT (user_id) DO UPDATE SET operator_role = 'platform_admin', status = 'active'`,
      [userId],
    );
  }
  return userId;
}

async function addMembership(
  db: DatabaseHandle,
  tenantId: string,
  userId: string,
  roleSlug: string,
  branchId?: string | null,
): Promise<void> {
  const roleRes = await db.query<{ id: string }>(
    "SELECT id FROM roles WHERE tenant_id IS NULL AND slug = $1",
    [roleSlug],
  );
  const role = roleRes.rows[0];
  if (!role) {
    throw new Error(`System role "${roleSlug}" not found. Run baseline seed first.`);
  }
  await withTenantContext(db, tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO tenant_memberships (tenant_id, user_id, role_id, branch_id, status)
       VALUES ($1, $2, $3, $4, 'active')
       ON CONFLICT (tenant_id, user_id)
       DO UPDATE SET role_id = EXCLUDED.role_id, branch_id = EXCLUDED.branch_id, status = 'active', updated_at = NOW()`,
      [tenantId, userId, role.id, branchId ?? null],
    );
  });
}

async function seedTenantData(
  db: DatabaseHandle,
  tenantId: string,
  opts: TenantDemoOptions,
): Promise<{ mainBranchId: string; secondBranchId: string | null; demoUserId: string }> {
  const branchIds = new Map<string, string>();
  let demoUserId = '';
  let mainBranchId = '';
  let secondBranchId: string | null = null;

  await withTenantContext(db, tenantId, async (tx: SqlExecutor) => {
    // Branding, settings, subscription, funds, accounts, integrations, CMS
    await tx.query(
      `INSERT INTO tenant_branding (tenant_id, display_name, short_name, tagline, primary_color, secondary_color, accent_color)
       VALUES ($1, $2, $3, $4, $5, '#1E3A5F', $6)
       ON CONFLICT (tenant_id) DO UPDATE SET
         display_name = EXCLUDED.display_name, short_name = EXCLUDED.short_name, tagline = EXCLUDED.tagline,
         primary_color = EXCLUDED.primary_color, accent_color = EXCLUDED.accent_color, updated_at = NOW()`,
      [tenantId, opts.name, opts.name.slice(0, 3).toUpperCase(), opts.tagline, opts.primaryColor, opts.accentColor],
    );
    await tx.query(
      `INSERT INTO tenant_settings (tenant_id, settings_json)
       VALUES ($1, $2::jsonb) ON CONFLICT (tenant_id) DO NOTHING`,
      [tenantId, JSON.stringify({ onboardingStatus: 'demo_ready', publicWebsiteEnabled: true })],
    );
    const profPlan = await tx.query<{ id: string }>(
      "SELECT id FROM subscription_plans WHERE code = 'professional' LIMIT 1",
    );
    const existingSub = await tx.query<{ id: string }>(
      'SELECT id FROM tenant_subscriptions WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 1',
      [tenantId],
    );
    if (existingSub.rows[0] && profPlan.rows[0]) {
      await tx.query(
        "UPDATE tenant_subscriptions SET plan_id = $1, status = 'active', period_end = NULL, updated_at = NOW() WHERE tenant_id = $2",
        [profPlan.rows[0].id, tenantId],
      );
    } else if (profPlan.rows[0]) {
      await tx.query(
        "INSERT INTO tenant_subscriptions (tenant_id, plan_id, status) VALUES ($1, $2, 'active')",
        [tenantId, profPlan.rows[0].id],
      );
    }

    for (const f of [
      { code: 'GENERAL', name: 'General Offering', restricted: false },
      { code: 'TITHE', name: 'Tithes', restricted: false },
      { code: 'MISSIONS', name: 'Missions & Outreach', restricted: true },
      { code: 'WELFARE', name: 'Welfare & Benevolence', restricted: true },
    ]) {
      await tx.query(
        `INSERT INTO funds (tenant_id, code, name, restricted, currency) VALUES ($1, $2, $3, $4, 'KES')
         ON CONFLICT (tenant_id, code) DO NOTHING`,
        [tenantId, f.code, f.name, f.restricted],
      );
    }
    for (const acc of [
      { code: '1000', name: 'Cash & Bank Clearing', type: 'asset' },
      { code: '1010', name: 'M-Pesa Settlement Clearing', type: 'asset' },
      { code: '3000', name: 'General Net Assets', type: 'equity' },
      { code: '4000', name: 'Tithes & Offerings Income', type: 'income' },
      { code: '5000', name: 'Ministry Operations Expense', type: 'expense' },
    ]) {
      await tx.query(
        `INSERT INTO accounts (tenant_id, account_code, name, account_type, currency) VALUES ($1, $2, $3, $4, 'KES')
         ON CONFLICT (tenant_id, account_code) DO NOTHING`,
        [tenantId, acc.code, acc.name, acc.type],
      );
    }
    for (const provider of ['mpesa_daraja', 'smtp', 'sms', 'whatsapp']) {
      await tx.query(
        "INSERT INTO integration_connections (tenant_id, provider, status) VALUES ($1, $2, 'pending_configuration') ON CONFLICT (tenant_id, provider) DO NOTHING",
        [tenantId, provider],
      );
    }
    await tx.query(
      `INSERT INTO cms_pages (tenant_id, slug, title, summary, body, is_published)
       VALUES ($1, 'about', $2, $3, $4, TRUE)
       ON CONFLICT (tenant_id, slug) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary, body = EXCLUDED.body, updated_at = NOW()`,
      [
        tenantId,
        `About ${opts.name}`,
        `${opts.name} demo church profile.`,
        `${opts.name} is a demonstration tenant used for end-to-end platform testing.`,
      ],
    );

    // Branches
    for (const branch of opts.branches) {
      const res = await tx.query<{ id: string }>(
        `INSERT INTO branches (tenant_id, name, code, city, country, is_headquarters)
         VALUES ($1, $2, $3, $4, 'Kenya', $5)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name, city = EXCLUDED.city, is_headquarters = EXCLUDED.is_headquarters
         RETURNING id`,
        [tenantId, branch.name, branch.code, branch.city, branch.isHeadquarters],
      );
      branchIds.set(branch.code, res.rows[0]!.id);
    }
    mainBranchId = branchIds.get(opts.branches[0]!.code)!;
    secondBranchId = opts.branches[1] ? branchIds.get(opts.branches[1].code)! : null;

    // Services
    for (const svc of [
      { name: 'Sunday Celebration Service', type: 'sunday_service', day: 0, time: '09:00', branchId: mainBranchId },
      { name: 'Midweek Bible Study', type: 'midweek', day: 3, time: '18:00', branchId: mainBranchId },
    ]) {
      const existing = await tx.query<{ id: string }>(
        'SELECT id FROM services WHERE tenant_id = $1 AND name = $2 LIMIT 1',
        [tenantId, svc.name],
      );
      if (!existing.rows[0]) {
        await tx.query(
          `INSERT INTO services (tenant_id, branch_id, name, service_type, day_of_week, start_time)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [tenantId, svc.branchId, svc.name, svc.type, svc.day, svc.time],
        );
      }
    }

    // Members (demo records only; clearly marked)
    const memberRows = [
      { num: `${opts.memberPrefix}-001`, first: 'Demo', last: 'One', email: `demo.one@${opts.slug}.local`, branchId: mainBranchId },
      { num: `${opts.memberPrefix}-002`, first: 'Demo', last: 'Two', email: `demo.two@${opts.slug}.local`, branchId: mainBranchId },
      { num: `${opts.memberPrefix}-003`, first: 'Demo', last: 'Three', email: `demo.three@${opts.slug}.local`, branchId: secondBranchId ?? mainBranchId },
    ];
    const memberIds: string[] = [];
    for (const m of memberRows) {
      const res = await tx.query<{ id: string }>(
        `INSERT INTO members (tenant_id, branch_id, membership_number, first_name, last_name, email, phone, membership_status, joined_at)
         VALUES ($1, $2, $3, $4, $5, $6, '0700000000', 'active', NOW() - INTERVAL '60 days')
         ON CONFLICT (tenant_id, membership_number) DO UPDATE SET
           branch_id = EXCLUDED.branch_id, first_name = EXCLUDED.first_name, last_name = EXCLUDED.last_name,
           email = EXCLUDED.email, updated_at = NOW()
         RETURNING id`,
        [tenantId, m.branchId, m.num, m.first, m.last, m.email],
      );
      memberIds.push(res.rows[0]!.id);
    }
    demoUserId = memberIds[0]!;

    // Visitor
    const visitorEmail = `visitor@${opts.slug}.local`;
    const visitorExisting = await tx.query<{ id: string }>(
      'SELECT id FROM visitor_records WHERE tenant_id = $1 AND email = $2 LIMIT 1',
      [tenantId, visitorEmail],
    );
    let visitorId = visitorExisting.rows[0]?.id;
    if (!visitorId) {
      const res = await tx.query<{ id: string }>(
        `INSERT INTO visitor_records (tenant_id, branch_id, first_name, last_name, email, phone, visitor_source, consent_contact, followup_status)
         VALUES ($1, $2, 'Demo', 'Visitor', $3, '0711000000', 'website', TRUE, 'new') RETURNING id`,
        [tenantId, mainBranchId, visitorEmail],
      );
      visitorId = res.rows[0]!.id;
    }
    const followup = await tx.query<{ id: string }>(
      'SELECT id FROM followup_activities WHERE tenant_id = $1 AND visitor_id = $2 LIMIT 1',
      [tenantId, visitorId],
    );
    if (!followup.rows[0]) {
      await tx.query(
        `INSERT INTO followup_activities (tenant_id, visitor_id, activity_type, notes) VALUES ($1, $2, 'call', 'Welcome call logged by demo seed.')`,
        [tenantId, visitorId],
      );
    }

    // Ministries & small groups
    for (const min of [
      { name: 'Worship & Music', category: 'worship' },
      { name: 'Children & Families', category: 'children' },
    ]) {
      await tx.query(
        `INSERT INTO ministries (tenant_id, branch_id, name, category, description) VALUES ($1, $2, $3, $4, 'Demo ministry')
         ON CONFLICT (tenant_id, name) DO NOTHING`,
        [tenantId, mainBranchId, min.name, min.category],
      );
    }
    const groupExisting = await tx.query<{ id: string }>(
      "SELECT id FROM small_groups WHERE tenant_id = $1 AND name = 'Demo Fellowship Group' LIMIT 1",
      [tenantId],
    );
    if (!groupExisting.rows[0]) {
      await tx.query(
        `INSERT INTO small_groups (tenant_id, branch_id, name, location, meeting_day, meeting_time, status)
         VALUES ($1, $2, 'Demo Fellowship Group', 'Main Hall', 'Wednesday', '18:00', 'active')`,
        [tenantId, mainBranchId],
      );
    }

    // Events (public + internal)
    for (const ev of [
      { title: 'Demo Community Sunday', isPublic: true },
      { title: 'Demo Leaders Retreat', isPublic: false },
    ]) {
      const existing = await tx.query<{ id: string }>(
        'SELECT id FROM events WHERE tenant_id = $1 AND title = $2 LIMIT 1',
        [tenantId, ev.title],
      );
      if (!existing.rows[0]) {
        const starts = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
        const ends = new Date(starts.getTime() + 2 * 60 * 60 * 1000);
        await tx.query(
          `INSERT INTO events (tenant_id, branch_id, title, description, location, starts_at, ends_at, capacity, is_public, status)
           VALUES ($1, $2, $3, 'Demo event for platform testing.', 'Main Sanctuary', $4, $5, 100, $6, 'published')`,
          [tenantId, mainBranchId, ev.title, starts.toISOString(), ends.toISOString(), ev.isPublic],
        );
      }
    }

    // Attendance history for dashboard charts
    const svcRes = await tx.query<{ id: string }>(
      'SELECT id FROM services WHERE tenant_id = $1 ORDER BY name LIMIT 1',
      [tenantId],
    );
    if (svcRes.rows[0]) {
      for (const daysAgo of [7, 14, 21]) {
        const sessionDate = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        const sessionRes = await tx.query<{ id: string }>(
          `INSERT INTO attendance_sessions (tenant_id, service_id, session_date, notes)
           VALUES ($1, $2, $3, 'Demo attendance session')
           ON CONFLICT (tenant_id, service_id, session_date) DO UPDATE SET notes = EXCLUDED.notes
           RETURNING id`,
          [tenantId, svcRes.rows[0].id, sessionDate],
        );
        for (const memberId of memberIds.slice(0, 2)) {
          await tx.query(
            `INSERT INTO attendance_records (tenant_id, session_id, member_id, checkin_method)
             VALUES ($1, $2, $3, 'manual') ON CONFLICT (tenant_id, session_id, member_id) DO NOTHING`,
            [tenantId, sessionRes.rows[0]!.id, memberId],
          );
        }
      }
    }

    // Sermon + announcement + reading plan
    const sermonExisting = await tx.query<{ id: string }>(
      "SELECT id FROM sermons WHERE tenant_id = $1 AND title = 'Demo Sermon: Walking in Faith' LIMIT 1",
      [tenantId],
    );
    if (!sermonExisting.rows[0]) {
      await tx.query(
        `INSERT INTO sermons (tenant_id, title, speaker_name, scripture_reference, summary, published_at)
         VALUES ($1, 'Demo Sermon: Walking in Faith', 'Demo Pastor', 'Hebrews 11:1', 'Demo sermon summary for search and public pages.', NOW())`,
        [tenantId],
      );
    }
    const annExisting = await tx.query<{ id: string }>(
      "SELECT id FROM announcements WHERE tenant_id = $1 AND title = 'Welcome to the Demo Portal' LIMIT 1",
      [tenantId],
    );
    if (!annExisting.rows[0]) {
      await tx.query(
        `INSERT INTO announcements (tenant_id, title, content, published_at)
         VALUES ($1, 'Welcome to the Demo Portal', 'This announcement is seeded for demo testing.', NOW())`,
        [tenantId],
      );
    }
    const planExisting = await tx.query<{ id: string }>(
      "SELECT id FROM bible_reading_plans WHERE tenant_id = $1 AND title = 'Demo 7-Day Reading Plan' LIMIT 1",
      [tenantId],
    );
    if (!planExisting.rows[0]) {
      await tx.query(
        `INSERT INTO bible_reading_plans (tenant_id, title, source, duration_days)
         VALUES ($1, 'Demo 7-Day Reading Plan', 'church_curated', 7)`,
        [tenantId],
      );
    }

    // Donation + posted balanced journal entry
    const fundRes = await tx.query<{ id: string }>(
      "SELECT id FROM funds WHERE tenant_id = $1 AND code = 'GENERAL' LIMIT 1",
      [tenantId],
    );
    if (fundRes.rows[0]) {
      await tx.query(
        `INSERT INTO donations (tenant_id, fund_id, member_id, amount, currency, channel, reference, status)
         VALUES ($1, $2, $3, 2500.00, 'KES', 'cash', 'DEMO-DON-001', 'confirmed')
         ON CONFLICT (tenant_id, reference) DO NOTHING`,
        [tenantId, fundRes.rows[0].id, memberIds[0]],
      );
    }
    const jeExisting = await tx.query<{ id: string }>(
      "SELECT id FROM journal_entries WHERE tenant_id = $1 AND reference = 'DEMO-JE-001' LIMIT 1",
      [tenantId],
    );
    if (!jeExisting.rows[0]) {
      const cash = await tx.query<{ id: string }>(
        "SELECT id FROM accounts WHERE tenant_id = $1 AND account_code = '1000'",
        [tenantId],
      );
      const income = await tx.query<{ id: string }>(
        "SELECT id FROM accounts WHERE tenant_id = $1 AND account_code = '4000'",
        [tenantId],
      );
      if (cash.rows[0] && income.rows[0]) {
        const jeRes = await tx.query<{ id: string }>(
          `INSERT INTO journal_entries (tenant_id, reference, description, currency, entry_date, status)
           VALUES ($1, 'DEMO-JE-001', 'Demo seed offering journal', 'KES', CURRENT_DATE, 'draft') RETURNING id`,
          [tenantId],
        );
        const jeId = jeRes.rows[0]!.id;
        await tx.query(
          `INSERT INTO journal_lines (tenant_id, journal_entry_id, account_id, debit, credit, memo)
           VALUES ($1, $2, $3, 2500.00, 0.00, 'Demo debit'), ($1, $2, $4, 0.00, 2500.00, 'Demo credit')`,
          [tenantId, jeId, cash.rows[0].id, income.rows[0].id],
        );
        await tx.query("UPDATE journal_entries SET status = 'posted' WHERE id = $1", [jeId]);
      }
    }

    // Children's ministry demo record
    const classroomExisting = await tx.query<{ id: string }>(
      "SELECT id FROM classrooms WHERE tenant_id = $1 AND name = 'Demo Kids Classroom' LIMIT 1",
      [tenantId],
    );
    let classroomId = classroomExisting.rows[0]?.id;
    if (!classroomId) {
      const res = await tx.query<{ id: string }>(
        `INSERT INTO classrooms (tenant_id, branch_id, name, capacity) VALUES ($1, $2, 'Demo Kids Classroom', 20) RETURNING id`,
        [tenantId, mainBranchId],
      );
      classroomId = res.rows[0]!.id;
    }
    const childExisting = await tx.query<{ id: string }>(
      "SELECT id FROM children WHERE tenant_id = $1 AND first_name = 'Demo' AND last_name = 'Child' LIMIT 1",
      [tenantId],
    );
    let childId = childExisting.rows[0]?.id;
    if (!childId) {
      const res = await tx.query<{ id: string }>(
        `INSERT INTO children (tenant_id, first_name, last_name) VALUES ($1, 'Demo', 'Child') RETURNING id`,
        [tenantId],
      );
      childId = res.rows[0]!.id;
    }
    await tx.query(
      `INSERT INTO child_guardians (tenant_id, child_id, member_id, relationship)
       VALUES ($1, $2, $3, 'parent') ON CONFLICT DO NOTHING`,
      [tenantId, childId, memberIds[0]],
    );
    await tx.query(
      `INSERT INTO authorized_pickups (tenant_id, child_id, member_id, verification_status)
       VALUES ($1, $2, $3, 'verified') ON CONFLICT (tenant_id, child_id, member_id) DO NOTHING`,
      [tenantId, childId, memberIds[0]],
    );
    await tx.query(
      `INSERT INTO classroom_assignments (tenant_id, child_id, classroom_id)
       VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [tenantId, childId, classroomId],
    );
  });

  return { mainBranchId, secondBranchId, demoUserId };
}

/**
 * Isolated demonstration seed strictly for non-production testing.
 * Guarded by ALLOW_DEMO_SEED=true so demo records never enter production.
 *
 * Creates two tenants (HKM Ministries + Grace Fellowship Demo) with demo data and
 * ready-to-login accounts for every platform: public website, admin portal,
 * pastor portal, platform console, and mobile app.
 */
async function main() {
  if (process.env.ALLOW_DEMO_SEED !== 'true') {
    throw new Error('Refusing to run demo seed: set ALLOW_DEMO_SEED=true in a non-production environment.');
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo seed is prohibited when NODE_ENV=production.');
  }
  const url = process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_MIGRATION_URL or DATABASE_URL is required.');
  }

  const db = createPgDatabase(url);
  try {
    const baseline = await seedBaseline(db);
    const hkmTenantId = baseline.tenantId;
    const passwordHash = await hashPassword(DEMO_PASSWORD);

    // Second independent demo tenant
    const graceSlug = 'grace-demo';
    const graceRes = await db.query<{ id: string }>(
      `INSERT INTO tenants (name, slug, status, timezone, currency, locale)
       VALUES ('Grace Fellowship Demo', $1, 'active', 'Africa/Nairobi', 'KES', 'en-KE')
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, status = 'active'
       RETURNING id`,
      [graceSlug],
    );
    const graceTenantId = graceRes.rows[0]!.id;

    const hkmData = await seedTenantData(db, hkmTenantId, {
      slug: 'hkm-ministries',
      name: 'HKM Ministries',
      tagline: 'Connected in Faith, Service & Community',
      primaryColor: '#0B1F3A',
      accentColor: '#C69C4A',
      branches: [
        { code: 'MAIN', name: 'Main Campus', city: 'Nairobi', isHeadquarters: true },
        { code: 'EAST', name: 'East Campus', city: 'Ruiru', isHeadquarters: false },
      ],
      memberPrefix: 'HKM-DEMO',
    });
    const graceData = await seedTenantData(db, graceTenantId, {
      slug: graceSlug,
      name: 'Grace Fellowship Demo',
      tagline: 'Second Independent Tenant',
      primaryColor: '#1B4332',
      accentColor: '#D4A373',
      branches: [{ code: 'MAIN', name: 'Grace Main Campus', city: 'Nairobi', isHeadquarters: true }],
      memberPrefix: 'GFD-DEMO',
    });

    // Platform console operator
    const operatorId = await upsertUser(db, 'operator@demo.local', 'Platform', 'Operator', passwordHash, true);
    void operatorId;

    const seededAccounts: SeededUser[] = [];

    // HKM Ministries accounts
    const hkmOwnerId = await upsertUser(db, 'owner@hkm-demo.local', 'HKM', 'Owner', passwordHash);
    await addMembership(db, hkmTenantId, hkmOwnerId, 'church_owner');
    seededAccounts.push({ id: hkmOwnerId, email: 'owner@hkm-demo.local', roleSlug: 'church_owner', tenantId: hkmTenantId, label: 'Admin Portal (full owner)' });

    const hkmAdminId = await upsertUser(db, 'admin@hkm-demo.local', 'HKM', 'Admin', passwordHash);
    await addMembership(db, hkmTenantId, hkmAdminId, 'church_admin');
    seededAccounts.push({ id: hkmAdminId, email: 'admin@hkm-demo.local', roleSlug: 'church_admin', tenantId: hkmTenantId, label: 'Admin Portal (church admin)' });

    const hkmTreasurerId = await upsertUser(db, 'treasurer@hkm-demo.local', 'HKM', 'Treasurer', passwordHash);
    await addMembership(db, hkmTenantId, hkmTreasurerId, 'treasurer');
    seededAccounts.push({ id: hkmTreasurerId, email: 'treasurer@hkm-demo.local', roleSlug: 'treasurer', tenantId: hkmTenantId, label: 'Admin Portal (finance/ledger)' });

    const hkmSecretaryId = await upsertUser(db, 'secretary@hkm-demo.local', 'HKM', 'Secretary', passwordHash);
    await addMembership(db, hkmTenantId, hkmSecretaryId, 'secretary', hkmData.mainBranchId);
    seededAccounts.push({ id: hkmSecretaryId, email: 'secretary@hkm-demo.local', roleSlug: 'secretary', tenantId: hkmTenantId, branchId: hkmData.mainBranchId, label: 'Admin Portal (branch-pinned secretary)' });

    const hkmChildrenId = await upsertUser(db, 'children@hkm-demo.local', 'HKM', 'Children Worker', passwordHash);
    await addMembership(db, hkmTenantId, hkmChildrenId, 'children_worker', hkmData.mainBranchId);
    seededAccounts.push({ id: hkmChildrenId, email: 'children@hkm-demo.local', roleSlug: 'children_worker', tenantId: hkmTenantId, branchId: hkmData.mainBranchId, label: 'Safeguarding / children demo' });

    const hkmPastorId = await upsertUser(db, 'pastor@hkm-demo.local', 'HKM', 'Senior Pastor', passwordHash);
    await addMembership(db, hkmTenantId, hkmPastorId, 'senior_pastor');
    seededAccounts.push({ id: hkmPastorId, email: 'pastor@hkm-demo.local', roleSlug: 'senior_pastor', tenantId: hkmTenantId, label: 'Pastor Portal' });

    const hkmBranchPastorId = await upsertUser(db, 'branchpastor@hkm-demo.local', 'HKM', 'Branch Pastor', passwordHash);
    await addMembership(db, hkmTenantId, hkmBranchPastorId, 'branch_pastor', hkmData.secondBranchId);
    seededAccounts.push({ id: hkmBranchPastorId, email: 'branchpastor@hkm-demo.local', roleSlug: 'branch_pastor', tenantId: hkmTenantId, branchId: hkmData.secondBranchId, label: 'Pastor Portal (branch-pinned East Campus)' });

    // Grace Fellowship Demo accounts
    const graceOwnerId = await upsertUser(db, 'owner@grace-demo.local', 'Grace', 'Owner', passwordHash);
    await addMembership(db, graceTenantId, graceOwnerId, 'church_owner');
    seededAccounts.push({ id: graceOwnerId, email: 'owner@grace-demo.local', roleSlug: 'church_owner', tenantId: graceTenantId, label: 'Admin Portal (second tenant owner)' });

    const graceAdminId = await upsertUser(db, 'admin@grace-demo.local', 'Grace', 'Admin', passwordHash);
    await addMembership(db, graceTenantId, graceAdminId, 'church_admin');
    seededAccounts.push({ id: graceAdminId, email: 'admin@grace-demo.local', roleSlug: 'church_admin', tenantId: graceTenantId, label: 'Admin Portal (second tenant admin)' });

    const gracePastorId = await upsertUser(db, 'pastor@grace-demo.local', 'Grace', 'Pastor', passwordHash);
    await addMembership(db, graceTenantId, gracePastorId, 'senior_pastor');
    seededAccounts.push({ id: gracePastorId, email: 'pastor@grace-demo.local', roleSlug: 'senior_pastor', tenantId: graceTenantId, label: 'Pastor Portal (second tenant)' });

    // Mobile member account (member of both demo churches to test tenant switching)
    const mobileMemberId = await upsertUser(db, 'member@demo.local', 'Demo', 'Member', passwordHash);
    await addMembership(db, hkmTenantId, mobileMemberId, 'member');
    await addMembership(db, graceTenantId, mobileMemberId, 'member');
    seededAccounts.push({ id: mobileMemberId, email: 'member@demo.local', roleSlug: 'member', tenantId: hkmTenantId, label: 'Mobile App (member of both demo churches)' });

    console.log('\nDemo seed complete.');
    console.log('='.repeat(84));
    console.log(`Password for ALL demo accounts: ${DEMO_PASSWORD}`);
    console.log('='.repeat(84));
    console.log('\nPLATFORM CONSOLE  (http://localhost:3003)');
    console.log('  operator@demo.local        role: platform_admin');
    console.log('\nADMIN PORTAL      (http://localhost:3001)');
    for (const account of seededAccounts.filter((a) => ['church_owner', 'church_admin', 'treasurer', 'secretary', 'children_worker'].includes(a.roleSlug))) {
      const tenantSlug = account.tenantId === hkmTenantId ? 'hkm-ministries' : graceSlug;
      console.log(
        `  ${account.email.padEnd(26)} slug: ${tenantSlug.padEnd(15)} role: ${account.roleSlug}${account.branchId ? ' (branch-pinned)' : ''}`,
      );
    }
    console.log('\nPASTOR PORTAL     (http://localhost:3002)');
    for (const account of seededAccounts.filter((a) => ['senior_pastor', 'branch_pastor'].includes(a.roleSlug))) {
      const tenantSlug = account.tenantId === hkmTenantId ? 'hkm-ministries' : graceSlug;
      console.log(
        `  ${account.email.padEnd(26)} slug: ${tenantSlug.padEnd(15)} role: ${account.roleSlug}${account.branchId ? ' (branch-pinned)' : ''}`,
      );
    }
    console.log('\nMOBILE APP / PUBLIC WEBSITE');
    console.log('  Mobile email: member@demo.local    (select church slug hkm-ministries or grace-demo)');
    console.log('  Public website tenants: hkm-ministries, grace-demo');
    console.log('\nDemo records created/verified for both tenants: branches, services, members, visitors, attendance,');
    console.log('ministries, groups, events, sermons, announcements, reading plans, donations, posted journal entry, children demo.');
    console.log('='.repeat(84));
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

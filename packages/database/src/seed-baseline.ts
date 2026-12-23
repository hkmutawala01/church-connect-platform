import { DEFAULT_ROLE_TEMPLATES, PERMISSION_CATALOG } from '@church-connect/permissions';
import { generateOpaqueToken, hashPassword, sha256Hex } from '@church-connect/auth';
import type { DatabaseHandle } from './client';
import { withTenantContext } from './client';

export interface SeedOptions {
  initialTenantSlug?: string;
  initialTenantName?: string;
  initialTenantTimezone?: string;
  initialTenantCurrency?: string;
  initialAdminInviteEmail?: string;
  bootstrapPassword?: string;
}

const DEFAULT_PLANS = [
  {
    code: 'starter',
    name: 'Starter',
    description: 'Core membership, visitors, attendance, events, and public church website.',
    monthlyPrice: '0.00',
    currency: 'KES',
    limits: { maxMembers: 250, maxBranches: 1, maxStorageMb: 2048, maxStaffAccounts: 5 },
    features: ['members', 'visitors', 'attendance', 'events', 'ministries', 'groups', 'website', 'prayer'],
  },
  {
    code: 'growth',
    name: 'Growth',
    description: 'Adds giving, receipts, communications, volunteer rosters, and discipleship.',
    monthlyPrice: '4500.00',
    currency: 'KES',
    limits: { maxMembers: 1000, maxBranches: 3, maxStorageMb: 10240, maxStaffAccounts: 20 },
    features: ['members', 'visitors', 'attendance', 'events', 'ministries', 'groups', 'website', 'prayer', 'giving', 'volunteers', 'discipleship', 'media', 'comms'],
  },
  {
    code: 'professional',
    name: 'Professional',
    description: 'Multi-branch operations, double-entry accounting, children safeguarding, and pastoral care.',
    monthlyPrice: '12000.00',
    currency: 'KES',
    limits: { maxMembers: 5000, maxBranches: 15, maxStorageMb: 51200, maxStaffAccounts: 75 },
    features: ['members', 'visitors', 'attendance', 'events', 'ministries', 'groups', 'website', 'prayer', 'giving', 'volunteers', 'discipleship', 'media', 'comms', 'accounting', 'pastoral', 'children', 'reports'],
  },
  {
    code: 'enterprise',
    name: 'Enterprise',
    description: 'Custom limits, white-label options, automation workflows, and dedicated database option.',
    monthlyPrice: '35000.00',
    currency: 'KES',
    limits: { maxMembers: 100000, maxBranches: 250, maxStorageMb: 512000, maxStaffAccounts: 1000 },
    features: ['*'],
  },
];

/**
 * Controlled, idempotent seed.
 * Seeds platform plans, permission catalog, 17 system role templates, and
 * initial tenant configuration placeholders for HKM Ministries.
 * Does NOT invent real branches, members, staff identities, or financial figures.
 */
export async function seedBaseline(db: DatabaseHandle, options: SeedOptions = {}): Promise<{ tenantId: string; inviteToken?: string }> {
  const tenantSlug = options.initialTenantSlug ?? process.env.INITIAL_TENANT_SLUG ?? 'hkm-ministries';
  const tenantName = options.initialTenantName ?? process.env.INITIAL_TENANT_NAME ?? 'HKM Ministries';
  const timezone = options.initialTenantTimezone ?? process.env.INITIAL_TENANT_TIMEZONE ?? 'Africa/Nairobi';
  const currency = (options.initialTenantCurrency ?? process.env.INITIAL_TENANT_CURRENCY ?? 'KES').toUpperCase();
  let inviteToken: string | undefined;

  // 1. Subscription plans
  let growthPlanId = '';
  for (const plan of DEFAULT_PLANS) {
    const res = await db.query<{ id: string }>(
      `INSERT INTO subscription_plans (code, name, description, monthly_price, currency, limits_json, features_json)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description
       RETURNING id`,
      [plan.code, plan.name, plan.description, plan.monthlyPrice, plan.currency, JSON.stringify(plan.limits), JSON.stringify(plan.features)],
    );
    if (plan.code === 'professional') {
      growthPlanId = res.rows[0]!.id;
    }
  }

  // 2. Permission catalog
  const permIds = new Map<string, string>();
  for (const perm of PERMISSION_CATALOG) {
    const res = await db.query<{ id: string }>(
      `INSERT INTO permissions (key, resource, action, scope, is_confidential, description)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description, is_confidential = EXCLUDED.is_confidential
       RETURNING id`,
      [perm.key, perm.resource, perm.action, perm.scope, perm.confidential, perm.description],
    );
    permIds.set(perm.key, res.rows[0]!.id);
  }

  // 3. System role templates (tenant_id IS NULL)
  const roleIds = new Map<string, string>();
  for (const role of DEFAULT_ROLE_TEMPLATES) {
    const existing = await db.query<{ id: string }>(
      'SELECT id FROM roles WHERE tenant_id IS NULL AND slug = $1',
      [role.slug],
    );
    let roleId: string;
    if (existing.rows[0]) {
      roleId = existing.rows[0].id;
    } else {
      const inserted = await db.query<{ id: string }>(
        `INSERT INTO roles (tenant_id, slug, name, scope, description, is_system)
         VALUES (NULL, $1, $2, $3, $4, TRUE) RETURNING id`,
        [role.slug, role.name, role.scope, role.description],
      );
      roleId = inserted.rows[0]!.id;
    }
    roleIds.set(role.slug, roleId);

    for (const permKey of role.permissions) {
      const permId = permIds.get(permKey);
      if (permId) {
        await db.query(
          'INSERT INTO role_permissions (role_id, permission_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [roleId, permId],
        );
      }
    }
  }

  // 4. Initial tenant configuration (HKM Ministries — placeholder config only)
  const tenantRes = await db.query<{ id: string }>(
    `INSERT INTO tenants (name, slug, status, timezone, currency, locale)
     VALUES ($1, $2, 'active', $3, $4, 'en-KE')
     ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`,
    [tenantName, tenantSlug, timezone, currency],
  );
  const tenantId = tenantRes.rows[0]!.id;

  await withTenantContext(db, tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO tenant_branding (tenant_id, display_name, short_name, tagline, primary_color, secondary_color, accent_color)
       VALUES ($1, $2, $3, $4, '#0B1F3A', '#1E3A5F', '#C69C4A')
       ON CONFLICT (tenant_id) DO NOTHING`,
      [tenantId, tenantName, 'HKM', 'Connected in Faith, Service & Community'],
    );

    await tx.query(
      `INSERT INTO tenant_settings (tenant_id, settings_json)
       VALUES ($1, $2::jsonb)
       ON CONFLICT (tenant_id) DO NOTHING`,
      [
        tenantId,
        JSON.stringify({
          onboardingStatus: 'configuration_placeholders',
          publicWebsiteEnabled: true,
          visitorAutoFollowup: false,
          note: 'Replace placeholder schedules, branches, policies, and funds via authorized church configuration.',
        }),
      ],
    );

    if (growthPlanId) {
      const subExists = await tx.query<{ id: string }>(
        'SELECT id FROM tenant_subscriptions WHERE tenant_id = $1 LIMIT 1',
        [tenantId],
      );
      if (subExists.rows.length === 0) {
        await tx.query(
          `INSERT INTO tenant_subscriptions (tenant_id, plan_id, status)
           VALUES ($1, $2, 'active')`,
          [tenantId, growthPlanId],
        );
      }
    }

    // Standard generic fund categories (no amounts or historical records invented)
    const defaultFunds = [
      { code: 'GENERAL', name: 'General Offering', restricted: false },
      { code: 'TITHE', name: 'Tithes', restricted: false },
      { code: 'MISSIONS', name: 'Missions & Outreach', restricted: true },
      { code: 'BENEVOLENCE', name: 'Welfare & Benevolence', restricted: true },
    ];
    for (const f of defaultFunds) {
      await tx.query(
        `INSERT INTO funds (tenant_id, code, name, restricted, currency)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (tenant_id, code) DO NOTHING`,
        [tenantId, f.code, f.name, f.restricted, currency],
      );
    }

    // Minimal starter chart of accounts (codes only — zero ledger entries posted)
    const defaultAccounts = [
      { code: '1000', name: 'Cash & Bank Clearing', type: 'asset' },
      { code: '1010', name: 'M-Pesa Settlement Clearing', type: 'asset' },
      { code: '3000', name: 'General Net Assets', type: 'equity' },
      { code: '4000', name: 'Tithes & Offerings Income', type: 'income' },
      { code: '4100', name: 'Designated Missions Income', type: 'income' },
      { code: '5000', name: 'Ministry Operations Expense', type: 'expense' },
      { code: '5100', name: 'Welfare & Outreach Expense', type: 'expense' },
    ];
    for (const acc of defaultAccounts) {
      await tx.query(
        `INSERT INTO accounts (tenant_id, account_code, name, account_type, currency)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (tenant_id, account_code) DO NOTHING`,
        [tenantId, acc.code, acc.name, acc.type, currency],
      );
    }

    // Pending external integration rows (explicitly disabled/pending configuration)
    for (const provider of ['mpesa_daraja', 'smtp', 'sms', 'whatsapp', 'ai_assistant']) {
      await tx.query(
        `INSERT INTO integration_connections (tenant_id, provider, status, config_meta_json)
         VALUES ($1, $2, 'pending_configuration', '{}'::jsonb)
         ON CONFLICT (tenant_id, provider) DO NOTHING`,
        [tenantId, provider],
      );
    }

    // CMS placeholder pages (zero invented church history/leadership identities)
    const cmsPages = [
      {
        slug: 'about',
        title: `About ${tenantName}`,
        summary: 'Editable church profile placeholder.',
        body: 'Configure your church mission, history, and statement of faith from the administration portal.',
      },
      {
        slug: 'privacy',
        title: 'Privacy Notice',
        summary: 'Draft data protection notice pending legal sign-off.',
        body: 'This placeholder notice must be replaced with the legal-counsel-approved privacy policy before processing live member records.',
      },
    ];
    for (const page of cmsPages) {
      await tx.query(
        `INSERT INTO cms_pages (tenant_id, slug, title, summary, body, is_published)
         VALUES ($1, $2, $3, $4, $5, TRUE)
         ON CONFLICT (tenant_id, slug) DO NOTHING`,
        [tenantId, page.slug, page.title, page.summary, page.body],
      );
    }

    // Optional invited initial owner account (only if email provided explicitly)
    if (options.initialAdminInviteEmail) {
      const passwordHash = options.bootstrapPassword ? await hashPassword(options.bootstrapPassword) : null;
      const token = passwordHash ? null : generateOpaqueToken(32);
      if (token) {
        inviteToken = token;
      }
      const inviteExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const userRes = await tx.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, status, invite_token_hash, invite_expires_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email
         RETURNING id`,
        [
          options.initialAdminInviteEmail.toLowerCase(),
          passwordHash,
          passwordHash ? 'active' : 'invited',
          token ? sha256Hex(token) : null,
          token ? inviteExpiresAt : null,
        ],
      );
      if (token) {
        await tx.query(
          "UPDATE users SET invite_token_hash = $1, invite_expires_at = $2, status = 'invited', password_hash = NULL WHERE id = $3",
          [sha256Hex(token), inviteExpiresAt, userRes.rows[0]!.id],
        );
      }
      const userId = userRes.rows[0]!.id;
      await tx.query(
        `INSERT INTO user_profiles (user_id, first_name, last_name)
         VALUES ($1, 'Tenant', 'Administrator')
         ON CONFLICT (user_id) DO NOTHING`,
        [userId],
      );
      const ownerRoleId = roleIds.get('church_owner')!;
      await tx.query(
        `INSERT INTO tenant_memberships (tenant_id, user_id, role_id, status)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (tenant_id, user_id) DO NOTHING`,
        [tenantId, userId, ownerRoleId, passwordHash ? 'active' : 'invited'],
      );
    }
  });

  return { tenantId, inviteToken };
}

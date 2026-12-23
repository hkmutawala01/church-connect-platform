import { hashPassword } from '@church-connect/auth';
import { createPgDatabase, withTenantContext } from './client';
import { seedBaseline } from './seed-baseline';

/**
 * Isolated demonstration seed strictly for non-production testing.
 * Guarded by ALLOW_DEMO_SEED=true so demo records never enter production.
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
    await seedBaseline(db);
    const pw = await hashPassword('DemoPass2026!');

    const tenantBRes = await db.query<{ id: string }>(
      `INSERT INTO tenants (name, slug, status, timezone, currency)
       VALUES ('Grace Fellowship Demo', 'grace-demo', 'active', 'Africa/Nairobi', 'KES')
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    );
    const tenantBId = tenantBRes.rows[0]!.id;

    const ownerRole = await db.query<{ id: string }>(
      "SELECT id FROM roles WHERE tenant_id IS NULL AND slug = 'church_owner'",
    );
    const platformRole = await db.query<{ id: string }>(
      "SELECT id FROM roles WHERE tenant_id IS NULL AND slug = 'platform_admin'",
    );

    const demoAdmin = await db.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, is_platform_operator, status)
       VALUES ('operator@demo.local', $1, TRUE, 'active')
       ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash RETURNING id`,
      [pw],
    );
    await db.query(
      `INSERT INTO platform_users (user_id, operator_role, status)
       VALUES ($1, 'platform_admin', 'active') ON CONFLICT (user_id) DO NOTHING`,
      [demoAdmin.rows[0]!.id],
    );
    await db.query(
      `INSERT INTO user_profiles (user_id, first_name, last_name)
       VALUES ($1, 'Platform', 'Operator') ON CONFLICT (user_id) DO NOTHING`,
      [demoAdmin.rows[0]!.id],
    );
    void platformRole;

    const tenantUser = await db.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, status)
       VALUES ('owner@grace-demo.local', $1, 'active')
       ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash RETURNING id`,
      [pw],
    );
    await db.query(
      `INSERT INTO user_profiles (user_id, first_name, last_name)
       VALUES ($1, 'Demo', 'Owner') ON CONFLICT (user_id) DO NOTHING`,
      [tenantUser.rows[0]!.id],
    );

    await withTenantContext(db, tenantBId, async (tx) => {
      await tx.query(
        `INSERT INTO tenant_branding (tenant_id, display_name, short_name, tagline, primary_color, accent_color)
         VALUES ($1, 'Grace Fellowship Demo', 'GFD', 'Second Independent Tenant', '#1B4332', '#D4A373')
         ON CONFLICT (tenant_id) DO NOTHING`,
        [tenantBId],
      );
      await tx.query(
        `INSERT INTO tenant_memberships (tenant_id, user_id, role_id, status)
         VALUES ($1, $2, $3, 'active') ON CONFLICT (tenant_id, user_id) DO NOTHING`,
        [tenantBId, tenantUser.rows[0]!.id, ownerRole.rows[0]!.id],
      );
      await tx.query(
        `INSERT INTO funds (tenant_id, code, name, restricted, currency)
         VALUES ($1, 'GENERAL', 'General Offering', FALSE, 'KES')
         ON CONFLICT (tenant_id, code) DO NOTHING`,
        [tenantBId],
      );
      const profPlan = await tx.query<{ id: string }>(
        "SELECT id FROM subscription_plans WHERE code = 'professional' LIMIT 1",
      );
      if (profPlan.rows[0]) {
        const subExists = await tx.query('SELECT id FROM tenant_subscriptions WHERE tenant_id = $1 LIMIT 1', [tenantBId]);
        if (subExists.rows.length === 0) {
          await tx.query(
            "INSERT INTO tenant_subscriptions (tenant_id, plan_id, status) VALUES ($1, $2, 'active')",
            [tenantBId, profPlan.rows[0].id],
          );
        }
      }
      for (const acc of [
        { code: '1000', name: 'Cash & Bank Clearing', type: 'asset' },
        { code: '4000', name: 'Tithes & Offerings Income', type: 'income' },
      ]) {
        await tx.query(
          `INSERT INTO accounts (tenant_id, account_code, name, account_type, currency)
           VALUES ($1, $2, $3, $4, 'KES')
           ON CONFLICT (tenant_id, account_code) DO NOTHING`,
          [tenantBId, acc.code, acc.name, acc.type],
        );
      }
    });

    console.log('Demo seed complete (Grace Fellowship Demo + platform operator).');
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

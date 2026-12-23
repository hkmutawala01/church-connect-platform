import { createPgDatabase } from './client';

/**
 * Ensures the runtime login role referenced by DATABASE_URL exists, can log in,
 * inherits the restricted `app_runtime` role, and is NOT a superuser or BYPASSRLS.
 * Runs using the privileged DATABASE_MIGRATION_URL connection.
 */
async function main() {
  const migrationUrl = process.env.DATABASE_MIGRATION_URL;
  const runtimeUrl = process.env.DATABASE_URL;
  if (!migrationUrl || !runtimeUrl) {
    throw new Error('DATABASE_MIGRATION_URL and DATABASE_URL are both required.');
  }
  const parsed = new URL(runtimeUrl);
  const username = decodeURIComponent(parsed.username);
  const password = decodeURIComponent(parsed.password);
  if (!/^[a-z_][a-z0-9_]*$/.test(username)) {
    throw new Error('DATABASE_URL username must match ^[a-z_][a-z0-9_]*$');
  }
  if (!password) {
    throw new Error('DATABASE_URL must include a password.');
  }
  if (username === decodeURIComponent(new URL(migrationUrl).username)) {
    throw new Error('DATABASE_URL must not reuse the migration/owner role; use a dedicated runtime login role.');
  }

  const db = createPgDatabase(migrationUrl);
  try {
    const exists = await db.query<{ exists: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $1) AS exists',
      [username],
    );
    const escapedPassword = password.replace(/'/g, "''");
    let roleSql: string;
    if (username === 'app_runtime') {
      roleSql = `ALTER ROLE app_runtime LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '${escapedPassword}'`;
    } else if (exists.rows[0]?.exists) {
      roleSql = `ALTER ROLE "${username}" LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '${escapedPassword}'`;
    } else {
      roleSql = `CREATE ROLE "${username}" LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '${escapedPassword}' IN ROLE app_runtime`;
    }
    await db.query(roleSql);
    await db.query(`GRANT app_runtime TO "${username}"`);
    const check = await db.query<{ rolsuper: boolean; rolbypassrls: boolean; rolcanlogin: boolean }>(
      'SELECT rolsuper, rolbypassrls, rolcanlogin FROM pg_roles WHERE rolname = $1',
      [username],
    );
    const row = check.rows[0];
    if (!row || row.rolsuper || row.rolbypassrls || !row.rolcanlogin) {
      throw new Error('Runtime role verification failed: role must be LOGIN, NOSUPERUSER, NOBYPASSRLS.');
    }
    console.log(`Runtime login role "${username}" is ready (LOGIN, NOSUPERUSER, NOBYPASSRLS, member of app_runtime).`);
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

import { createPgDatabase } from './client';
import { seedBaseline } from './seed-baseline';

async function main() {
  const url = process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_MIGRATION_URL or DATABASE_URL is required.');
  }
  const db = createPgDatabase(url);
  try {
    const result = await seedBaseline(db, {
      initialAdminInviteEmail: process.env.INITIAL_ADMIN_INVITE_EMAIL,
      bootstrapPassword: process.env.INITIAL_ADMIN_BOOTSTRAP_PASSWORD,
    });
    console.log(`Baseline seed complete. Initial tenant ID: ${result.tenantId}`);
    if (result.inviteToken) {
      console.log(`Initial owner invite token (single-use, expires in 7 days): ${result.inviteToken}`);
    }
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

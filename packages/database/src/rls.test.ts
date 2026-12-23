import { describe, expect, it } from 'vitest';
import { runRlsVerification } from './verify-rls';

describe('PostgreSQL multi-tenant RLS and accounting integrity', () => {
  it('enforces isolation, composite FKs, duplicate prevention, balanced journals, and immutable audits', async () => {
    await expect(runRlsVerification()).resolves.toBeUndefined();
  }, 60_000);
});

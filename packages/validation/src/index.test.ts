import { describe, expect, it } from 'vitest';
import {
  createJournalEntrySchema,
  formatMinorUnitsToMoney,
  normalizePhone,
  parseMoneyToMinorUnits,
  tenantSlugSchema,
} from './index';

describe('validation helpers', () => {
  it('normalizes Kenyan phone numbers to E.164', () => {
    expect(normalizePhone('0712 345 678')).toBe('+254712345678');
    expect(normalizePhone('254712345678')).toBe('+254712345678');
    expect(normalizePhone('+254112345678')).toBe('+254112345678');
  });

  it('uses exact integer minor units for money math', () => {
    const a = parseMoneyToMinorUnits('100.10');
    const b = parseMoneyToMinorUnits('200.20');
    expect(formatMinorUnitsToMoney(a + b)).toBe('300.30');
  });

  it('rejects unbalanced immediately posted journal entries', () => {
    const res = createJournalEntrySchema.safeParse({
      reference: 'JE-001',
      description: 'Test unbalanced',
      currency: 'KES',
      entryDate: '2026-12-23',
      postImmediately: true,
      lines: [
        { accountId: '11111111-1111-4111-8111-111111111111', debit: '1000.00', credit: '0.00' },
        { accountId: '22222222-2222-4222-8222-222222222222', debit: '0.00', credit: '900.00' },
      ],
    });
    expect(res.success).toBe(false);
  });

  it('accepts balanced immediately posted journal entries', () => {
    const res = createJournalEntrySchema.safeParse({
      reference: 'JE-002',
      description: 'Tithe receipt',
      currency: 'KES',
      entryDate: '2026-12-23',
      postImmediately: true,
      lines: [
        { accountId: '11111111-1111-4111-8111-111111111111', debit: '1500.50', credit: '0.00' },
        { accountId: '22222222-2222-4222-8222-222222222222', debit: '0.00', credit: '1500.50' },
      ],
    });
    expect(res.success).toBe(true);
  });

  it('validates tenant slugs', () => {
    expect(tenantSlugSchema.safeParse('hkm-ministries').success).toBe(true);
    expect(tenantSlugSchema.safeParse('Bad Slug!').success).toBe(false);
  });
});

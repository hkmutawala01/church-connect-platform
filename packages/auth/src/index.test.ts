import { describe, expect, it } from 'vitest';
import {
  decryptSecretField,
  encryptSecretField,
  generateTotpCode,
  generateTotpSecret,
  hashPassword,
  verifyPassword,
  verifyTotpCode,
  verifyTotpCodeStep,
  verifyWebhookToken,
} from './index';

describe('auth crypto helpers', () => {
  it('hashes and verifies passwords with scrypt', async () => {
    const hash = await hashPassword('StrongPass123');
    expect(await verifyPassword('StrongPass123', hash)).toBe(true);
    expect(await verifyPassword('WrongPass123', hash)).toBe(false);
  });

  it('generates and verifies RFC 6238 TOTP codes', () => {
    const secret = generateTotpSecret();
    const now = Date.now();
    const code = generateTotpCode(secret, now);
    expect(verifyTotpCode(secret, code, now)).toBe(true);
    expect(verifyTotpCode(secret, '000000', now + 600_000)).toBe(false);
  });

  it('performs replay-resistant TOTP step verification', () => {
    const secret = generateTotpSecret();
    const now = Date.now();
    const code = generateTotpCode(secret, now);
    const step = verifyTotpCodeStep(secret, code, now);
    expect(step).not.toBeNull();
    expect(verifyTotpCodeStep(secret, '000000', now + 600_000)).toBeNull();
  });

  it('encrypts and decrypts confidential pastoral fields with AES-256-GCM', () => {
    const key = 'test-envelope-key-material-only-for-unit-test';
    const ciphertext = encryptSecretField('Confidential counselling note', key);
    expect(ciphertext).not.toContain('Confidential');
    expect(decryptSecretField(ciphertext, key)).toBe('Confidential counselling note');
  });

  it('performs timing-safe webhook token checks', () => {
    expect(verifyWebhookToken('abc-123', 'abc-123')).toBe(true);
    expect(verifyWebhookToken('abc-123', 'abc-124')).toBe(false);
    expect(verifyWebhookToken('abc-123', undefined)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { getRoleTemplate, hasPermission } from '@church-connect/permissions';
import { verifyWebhookToken } from '@church-connect/auth';
import { TokenService } from './common/auth.guard';
import { assertProductionEnvSafe } from './common/env';
import { createRateLimitMiddleware, requestIdMiddleware } from './common/security.middleware';

describe('API security & boundary controls', () => {
  it('signs and verifies access tokens and rejects tampered tokens', async () => {
    const tokens = new TokenService();
    const jwt = await tokens.signAccessToken({
      sub: '00000000-0000-4000-8000-000000000001',
      email: 'user@example.org',
      tenantId: '00000000-0000-4000-8000-000000000010',
    });
    const verified = await tokens.verifyAccessToken(jwt);
    expect(verified.sub).toBe('00000000-0000-4000-8000-000000000001');
    expect(verified.tid).toBe('00000000-0000-4000-8000-000000000010');

    const tampered = `${jwt.slice(0, -4)}AAAA`;
    await expect(tokens.verifyAccessToken(tampered)).rejects.toThrow();
  });

  it('denies platform operator access to individual giving and pastoral notes', () => {
    const role = getRoleTemplate('platform_admin')!;
    const principal = {
      userId: 'u-op',
      isPlatformOperator: true,
      activeTenantId: null,
      activeBranchId: null,
      permissions: role.permissions,
    };
    expect(hasPermission(principal, { permission: 'giving:individual:read', resourceTenantId: 't-1' })).toBe(false);
    expect(hasPermission(principal, { permission: 'pastoral:notes:read', resourceTenantId: 't-1' })).toBe(false);
    expect(hasPermission(principal, { permission: 'children:safeguarding:read', resourceTenantId: 't-1' })).toBe(false);
  });

  it('denies non-safeguarding church admin access to children safeguarding records', () => {
    const admin = getRoleTemplate('church_admin')!;
    const principal = {
      userId: 'u-admin',
      isPlatformOperator: false,
      activeTenantId: 't-1',
      activeBranchId: null,
      permissions: admin.permissions,
    };
    expect(hasPermission(principal, { permission: 'children:safeguarding:read', resourceTenantId: 't-1' })).toBe(false);
    expect(hasPermission(principal, { permission: 'pastoral:notes:read', resourceTenantId: 't-1' })).toBe(false);
  });

  it('validates webhook callback tokens with constant-time comparison', () => {
    expect(verifyWebhookToken('secret-token-value', 'secret-token-value')).toBe(true);
    expect(verifyWebhookToken('secret-token-value', 'wrong-token-value!')).toBe(false);
  });

  it('blocks production startup with placeholder secrets or OIDC misconfiguration', () => {
    const base = {
      NODE_ENV: 'production' as const,
      JWT_SECRET: 'a'.repeat(64),
      DATA_ENCRYPTION_KEY: 'b'.repeat(64),
      AUTH_MODE: 'local' as const,
      OIDC_ISSUER_URL: undefined,
      OIDC_AUDIENCE: undefined,
    };
    expect(() => assertProductionEnvSafe(base)).not.toThrow();
    expect(() =>
      assertProductionEnvSafe({
        ...base,
        JWT_SECRET: 'replace-with-at-least-64-random-hex-characters-in-non-dev-env',
      }),
    ).toThrow(/JWT_SECRET/);
    expect(() =>
      assertProductionEnvSafe({ ...base, DATA_ENCRYPTION_KEY: 'change-me-please-change-me-please-change-me' }),
    ).toThrow(/DATA_ENCRYPTION_KEY/);
    expect(() =>
      assertProductionEnvSafe({ ...base, AUTH_MODE: 'oidc', OIDC_ISSUER_URL: undefined, OIDC_AUDIENCE: undefined }),
    ).toThrow(/OIDC_ISSUER_URL/);
  });

  it('attaches X-Request-Id and enforces sliding-window rate limits', () => {
    const req = { headers: {}, path: '/api/v1/auth/login', ip: '127.0.0.1', socket: { remoteAddress: '127.0.0.1' } } as unknown as import('express').Request;
    const headersOut: Record<string, string> = {};
    let statusCode = 200;
    const res = {
      setHeader(k: string, v: string) { headersOut[k] = v; },
      status(code: number) { statusCode = code; return this; },
      json() { return this; },
    } as unknown as import('express').Response;
    let nextCount = 0;
    requestIdMiddleware(req, res, () => { nextCount += 1; });
    expect(headersOut['X-Request-Id']).toMatch(/^req_/);
    const limiter = createRateLimitMiddleware({ windowMs: 60_000, authMaxRequests: 2 });
    limiter(req, res, () => { nextCount += 1; });
    limiter(req, res, () => { nextCount += 1; });
    limiter(req, res, () => { nextCount += 1; });
    expect(nextCount).toBe(3);
    expect(statusCode).toBe(429);
  });
});

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROLE_TEMPLATES,
  evaluateEntitlement,
  getRoleTemplate,
  hasPermission,
} from './index';

describe('RBAC + ABAC permission engine', () => {
  it('defines all 17 default roles', () => {
    expect(DEFAULT_ROLE_TEMPLATES.length).toBe(17);
  });

  it('prevents platform admin from reading confidential church records', () => {
    const platform = getRoleTemplate('platform_admin')!;
    const subject = {
      userId: 'u1',
      isPlatformOperator: true,
      activeTenantId: null,
      activeBranchId: null,
      permissions: platform.permissions,
    };
    expect(hasPermission(subject, { permission: 'platform:tenants:manage' })).toBe(true);
    expect(hasPermission(subject, { permission: 'members:read', resourceTenantId: 't1' })).toBe(false);
    expect(hasPermission(subject, { permission: 'pastoral:notes:read', resourceTenantId: 't1' })).toBe(false);
    expect(hasPermission(subject, { permission: 'giving:individual:read', resourceTenantId: 't1' })).toBe(false);
  });

  it('blocks senior pastor from automatic individual giving or private pastoral notes', () => {
    const pastor = getRoleTemplate('senior_pastor')!;
    const subject = {
      userId: 'p1',
      isPlatformOperator: false,
      activeTenantId: 't1',
      activeBranchId: null,
      permissions: pastor.permissions,
    };
    expect(hasPermission(subject, { permission: 'finance:summary:read', resourceTenantId: 't1' })).toBe(true);
    expect(hasPermission(subject, { permission: 'giving:individual:read', resourceTenantId: 't1' })).toBe(false);
    expect(hasPermission(subject, { permission: 'pastoral:notes:read', resourceTenantId: 't1' })).toBe(false);
  });

  it('prevents cross-tenant access even with matching permission', () => {
    const admin = getRoleTemplate('church_admin')!;
    const subject = {
      userId: 'a1',
      isPlatformOperator: false,
      activeTenantId: 'tenant-a',
      activeBranchId: null,
      permissions: admin.permissions,
    };
    expect(hasPermission(subject, { permission: 'members:read', resourceTenantId: 'tenant-a' })).toBe(true);
    expect(hasPermission(subject, { permission: 'members:read', resourceTenantId: 'tenant-b' })).toBe(false);
  });

  it('enforces branch scope when subject is branch-pinned', () => {
    const branchPastor = getRoleTemplate('branch_pastor')!;
    const subject = {
      userId: 'bp1',
      isPlatformOperator: false,
      activeTenantId: 'tenant-a',
      activeBranchId: 'branch-1',
      permissions: branchPastor.permissions,
    };
    expect(hasPermission(subject, { permission: 'members:read', resourceTenantId: 'tenant-a', resourceBranchId: 'branch-1' })).toBe(true);
    expect(hasPermission(subject, { permission: 'members:read', resourceTenantId: 'tenant-a', resourceBranchId: 'branch-2' })).toBe(false);
  });

  it('evaluates subscription entitlements cleanly', () => {
    expect(evaluateEntitlement(['members', 'attendance'], 'members')).toBe(true);
    expect(evaluateEntitlement(['members', 'attendance'], 'accounting')).toBe(false);
  });
});

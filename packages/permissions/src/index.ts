import type { PermissionScope, RoleSlug } from '@church-connect/types';

export interface PermissionDefinition {
  key: string;
  resource: string;
  action: string;
  scope: PermissionScope;
  confidential: boolean;
  description: string;
}

export const PERMISSION_CATALOG: readonly PermissionDefinition[] = [
  // Platform level (never grants confidential church record reads)
  { key: 'platform:tenants:read', resource: 'platform_tenants', action: 'read', scope: 'platform', confidential: false, description: 'View tenant directory and lifecycle metadata.' },
  { key: 'platform:tenants:manage', resource: 'platform_tenants', action: 'manage', scope: 'platform', confidential: false, description: 'Onboard, suspend, reactivate, and configure tenants.' },
  { key: 'platform:plans:manage', resource: 'platform_plans', action: 'manage', scope: 'platform', confidential: false, description: 'Manage subscription plans and feature entitlements.' },
  { key: 'platform:audit:read', resource: 'platform_audit', action: 'read', scope: 'platform', confidential: false, description: 'View platform-level technical audit metadata.' },
  { key: 'platform:health:read', resource: 'platform_health', action: 'read', scope: 'platform', confidential: false, description: 'View system and integration health metrics.' },

  // Tenant configuration
  { key: 'tenant:settings:read', resource: 'tenant_settings', action: 'read', scope: 'tenant', confidential: false, description: 'View church configuration and branding.' },
  { key: 'tenant:settings:write', resource: 'tenant_settings', action: 'write', scope: 'tenant', confidential: false, description: 'Update branding, schedules, and configuration.' },
  { key: 'tenant:branches:manage', resource: 'branches', action: 'manage', scope: 'tenant', confidential: false, description: 'Create and manage church branches.' },
  { key: 'tenant:roles:manage', resource: 'roles', action: 'manage', scope: 'tenant', confidential: false, description: 'Manage tenant roles and permission grants.' },

  // People & Visitors
  { key: 'members:read', resource: 'members', action: 'read', scope: 'branch', confidential: false, description: 'View member directory records within scope.' },
  { key: 'members:write', resource: 'members', action: 'write', scope: 'branch', confidential: false, description: 'Create and update member profiles.' },
  { key: 'visitors:read', resource: 'visitors', action: 'read', scope: 'branch', confidential: false, description: 'View visitors and follow-up assignments.' },
  { key: 'visitors:write', resource: 'visitors', action: 'write', scope: 'branch', confidential: false, description: 'Register visitors and record follow-up activities.' },

  // Attendance
  { key: 'attendance:read', resource: 'attendance', action: 'read', scope: 'branch', confidential: false, description: 'View service attendance records and summaries.' },
  { key: 'attendance:write', resource: 'attendance', action: 'write', scope: 'branch', confidential: false, description: 'Create attendance sessions and check in members.' },

  // Ministries, Groups, Events, Volunteers, Worship
  { key: 'ministries:read', resource: 'ministries', action: 'read', scope: 'branch', confidential: false, description: 'View ministries and department rosters.' },
  { key: 'ministries:write', resource: 'ministries', action: 'write', scope: 'ministry', confidential: false, description: 'Manage ministries and tasks.' },
  { key: 'groups:read', resource: 'groups', action: 'read', scope: 'branch', confidential: false, description: 'View small groups and fellowship listings.' },
  { key: 'groups:write', resource: 'groups', action: 'write', scope: 'group', confidential: false, description: 'Manage small groups and membership.' },
  { key: 'events:read', resource: 'events', action: 'read', scope: 'tenant', confidential: false, description: 'View church events.' },
  { key: 'events:write', resource: 'events', action: 'write', scope: 'branch', confidential: false, description: 'Create and update events and registrations.' },
  { key: 'volunteers:manage', resource: 'volunteers', action: 'manage', scope: 'branch', confidential: false, description: 'Manage volunteer rosters and shifts.' },
  { key: 'worship:manage', resource: 'worship', action: 'manage', scope: 'ministry', confidential: false, description: 'Plan worship orders and rehearsals.' },

  // Finance & Giving (strict split between aggregates and donor identity)
  { key: 'finance:summary:read', resource: 'finance_summary', action: 'read', scope: 'branch', confidential: false, description: 'View aggregated giving and financial summaries.' },
  { key: 'giving:individual:read', resource: 'giving_individual', action: 'read', scope: 'tenant', confidential: true, description: 'View individual donor identities and giving histories.' },
  { key: 'giving:record', resource: 'giving', action: 'write', scope: 'tenant', confidential: true, description: 'Record donations and manage funds.' },
  { key: 'accounting:read', resource: 'accounting', action: 'read', scope: 'tenant', confidential: true, description: 'View chart of accounts and journal entries.' },
  { key: 'accounting:journal:post', resource: 'accounting_journal', action: 'post', scope: 'tenant', confidential: true, description: 'Create and post balanced double-entry journals.' },
  { key: 'expenses:approve', resource: 'expenses', action: 'approve', scope: 'tenant', confidential: true, description: 'Approve or reject expense requests.' },

  // Pastoral care, prayer, welfare (explicitly separated)
  { key: 'prayer:read', resource: 'prayer', action: 'read', scope: 'tenant', confidential: false, description: 'View non-private prayer requests assigned to scope.' },
  { key: 'prayer:write', resource: 'prayer', action: 'write', scope: 'record', confidential: false, description: 'Submit and update prayer requests.' },
  { key: 'pastoral:cases:read', resource: 'pastoral_cases', action: 'read', scope: 'record', confidential: true, description: 'View assigned pastoral case metadata.' },
  { key: 'pastoral:notes:read', resource: 'pastoral_notes', action: 'read', scope: 'record', confidential: true, description: 'Decrypt and view confidential pastoral case notes.' },
  { key: 'pastoral:notes:write', resource: 'pastoral_notes', action: 'write', scope: 'record', confidential: true, description: 'Create encrypted pastoral case notes.' },
  { key: 'welfare:cases:manage', resource: 'welfare', action: 'manage', scope: 'tenant', confidential: true, description: 'Assess and disburse welfare assistance.' },

  // Children & safeguarding (dedicated permission domain)
  { key: 'children:checkin:manage', resource: 'children_checkin', action: 'manage', scope: 'branch', confidential: true, description: 'Perform verified child check-in and guardian pickup.' },
  { key: 'children:safeguarding:read', resource: 'children_safeguarding', action: 'read', scope: 'tenant', confidential: true, description: 'View restricted child profiles and safeguarding logs.' },

  // Media, Discipleship, Comms, Audit
  { key: 'media:manage', resource: 'media', action: 'manage', scope: 'tenant', confidential: false, description: 'Publish sermons, series, and media assets.' },
  { key: 'discipleship:manage', resource: 'discipleship', action: 'manage', scope: 'tenant', confidential: false, description: 'Manage reading plans, courses, and enrollments.' },
  { key: 'comms:send', resource: 'comms', action: 'send', scope: 'branch', confidential: false, description: 'Publish announcements and consented campaigns.' },
  { key: 'audit:read', resource: 'audit', action: 'read', scope: 'tenant', confidential: true, description: 'Read tenant audit logs.' },
  { key: 'dashboard:admin', resource: 'dashboard', action: 'admin', scope: 'tenant', confidential: false, description: 'Access church administration dashboard.' },
  { key: 'dashboard:pastor', resource: 'dashboard', action: 'pastor', scope: 'branch', confidential: false, description: 'Access pastor leadership dashboard.' },
] as const;

export interface RoleTemplate {
  slug: RoleSlug;
  name: string;
  scope: PermissionScope;
  description: string;
  permissions: string[];
}

export const DEFAULT_ROLE_TEMPLATES: readonly RoleTemplate[] = [
  {
    slug: 'platform_admin',
    name: 'Platform Administrator',
    scope: 'platform',
    description: 'Manages multi-tenant SaaS operations without automatic access to confidential church records.',
    permissions: [
      'platform:tenants:read',
      'platform:tenants:manage',
      'platform:plans:manage',
      'platform:audit:read',
      'platform:health:read',
    ],
  },
  {
    slug: 'church_owner',
    name: 'Church Owner',
    scope: 'tenant',
    description: 'Primary tenant governance owner (confidential pastoral notes still require explicit grant).',
    permissions: [
      'tenant:settings:read', 'tenant:settings:write', 'tenant:branches:manage', 'tenant:roles:manage',
      'members:read', 'members:write', 'visitors:read', 'visitors:write',
      'attendance:read', 'attendance:write', 'ministries:read', 'ministries:write',
      'groups:read', 'groups:write', 'events:read', 'events:write',
      'volunteers:manage', 'worship:manage', 'finance:summary:read',
      'media:manage', 'discipleship:manage', 'comms:send', 'audit:read',
      'prayer:read', 'prayer:write', 'dashboard:admin', 'dashboard:pastor',
    ],
  },
  {
    slug: 'senior_pastor',
    name: 'Senior Pastor',
    scope: 'tenant',
    description: 'Church-wide spiritual oversight and leadership dashboards. Individual donor identities and private notes remain explicit opt-in permissions.',
    permissions: [
      'tenant:settings:read', 'members:read', 'visitors:read', 'visitors:write',
      'attendance:read', 'ministries:read', 'groups:read', 'events:read',
      'finance:summary:read', 'prayer:read', 'prayer:write', 'pastoral:cases:read',
      'media:manage', 'discipleship:manage', 'comms:send', 'dashboard:pastor',
    ],
  },
  {
    slug: 'assistant_pastor',
    name: 'Assistant Pastor',
    scope: 'branch',
    description: 'Supports pastoral care, visitation, and congregation oversight.',
    permissions: [
      'members:read', 'visitors:read', 'visitors:write', 'attendance:read',
      'ministries:read', 'groups:read', 'events:read', 'prayer:read', 'prayer:write',
      'pastoral:cases:read', 'dashboard:pastor',
    ],
  },
  {
    slug: 'branch_pastor',
    name: 'Branch Pastor',
    scope: 'branch',
    description: 'Branch-scoped leadership oversight.',
    permissions: [
      'members:read', 'visitors:read', 'visitors:write', 'attendance:read',
      'ministries:read', 'groups:read', 'events:read', 'finance:summary:read',
      'prayer:read', 'prayer:write', 'dashboard:pastor',
    ],
  },
  {
    slug: 'church_admin',
    name: 'Church Administrator',
    scope: 'tenant',
    description: 'Day-to-day administration across operations, people, events, and communications.',
    permissions: [
      'tenant:settings:read', 'tenant:settings:write', 'tenant:branches:manage',
      'members:read', 'members:write', 'visitors:read', 'visitors:write',
      'attendance:read', 'attendance:write', 'ministries:read', 'ministries:write',
      'groups:read', 'groups:write', 'events:read', 'events:write',
      'volunteers:manage', 'media:manage', 'discipleship:manage', 'comms:send',
      'prayer:read', 'audit:read', 'dashboard:admin',
    ],
  },
  {
    slug: 'secretary',
    name: 'Secretary',
    scope: 'branch',
    description: 'Handles records, correspondence, attendance logs, and event registrations.',
    permissions: [
      'members:read', 'members:write', 'visitors:read', 'visitors:write',
      'attendance:read', 'attendance:write', 'events:read', 'events:write',
      'comms:send', 'dashboard:admin',
    ],
  },
  {
    slug: 'treasurer',
    name: 'Treasurer',
    scope: 'tenant',
    description: 'Full financial oversight, double-entry posting, and expense approval.',
    permissions: [
      'finance:summary:read', 'giving:individual:read', 'giving:record',
      'accounting:read', 'accounting:journal:post', 'expenses:approve',
      'audit:read', 'dashboard:admin',
    ],
  },
  {
    slug: 'finance_officer',
    name: 'Finance Officer',
    scope: 'tenant',
    description: 'Records donations and prepares journal entries for review.',
    permissions: ['finance:summary:read', 'giving:individual:read', 'giving:record', 'accounting:read', 'dashboard:admin'],
  },
  {
    slug: 'ministry_leader',
    name: 'Ministry Leader',
    scope: 'ministry',
    description: 'Manages assigned ministry members, events, and meetings.',
    permissions: ['ministries:read', 'ministries:write', 'events:read', 'volunteers:manage', 'attendance:read'],
  },
  {
    slug: 'fellowship_leader',
    name: 'Fellowship Leader',
    scope: 'group',
    description: 'Coordinates small group meetings and fellowship attendance.',
    permissions: ['groups:read', 'groups:write', 'prayer:write', 'events:read'],
  },
  {
    slug: 'worship_leader',
    name: 'Worship Leader',
    scope: 'ministry',
    description: 'Plans worship service orders, songs, and rehearsal teams.',
    permissions: ['worship:manage', 'ministries:read', 'events:read', 'volunteers:manage'],
  },
  {
    slug: 'usher',
    name: 'Usher',
    scope: 'branch',
    description: 'Service check-in and visitor welcome desk operations.',
    permissions: ['attendance:read', 'attendance:write', 'visitors:write', 'events:read'],
  },
  {
    slug: 'children_worker',
    name: "Children's Ministry Worker",
    scope: 'branch',
    description: 'Authorized guardian check-in and classroom pickup verification.',
    permissions: ['children:checkin:manage', 'children:safeguarding:read', 'events:read'],
  },
  {
    slug: 'volunteer',
    name: 'Volunteer',
    scope: 'record',
    description: 'Views personal shift schedules and public church activities.',
    permissions: ['events:read', 'prayer:write'],
  },
  {
    slug: 'member',
    name: 'Member',
    scope: 'record',
    description: 'Standard congregation member access.',
    permissions: ['events:read', 'ministries:read', 'groups:read', 'prayer:write'],
  },
  {
    slug: 'visitor',
    name: 'Visitor',
    scope: 'record',
    description: 'Public events and prayer submission access.',
    permissions: ['events:read', 'prayer:write'],
  },
] as const;

export interface AuthorizationSubject {
  userId: string;
  isPlatformOperator: boolean;
  activeTenantId: string | null;
  activeBranchId: string | null;
  permissions: readonly string[];
}

export interface AuthorizationRequest {
  permission: string;
  resourceTenantId?: string | null;
  resourceBranchId?: string | null;
  resourceOwnerUserId?: string | null;
}

const CONFIDENTIAL_KEYS = new Set(
  PERMISSION_CATALOG.filter((p) => p.confidential).map((p) => p.key),
);

export function isConfidentialPermission(permission: string): boolean {
  return CONFIDENTIAL_KEYS.has(permission);
}

/**
 * Evaluates RBAC + ABAC boundaries.
 * Platform operators are explicitly barred from confidential church data unless they
 * separately hold an authorized tenant membership granting that permission.
 */
export function hasPermission(subject: AuthorizationSubject, req: AuthorizationRequest): boolean {
  if (req.permission.startsWith('platform:')) {
    return subject.isPlatformOperator && subject.permissions.includes(req.permission);
  }

  // Tenant-scoped permission must match active verified tenant context.
  if (!subject.activeTenantId) {
    return false;
  }

  if (req.resourceTenantId && req.resourceTenantId !== subject.activeTenantId) {
    return false;
  }

  if (!subject.permissions.includes(req.permission)) {
    return false;
  }

  // Enforce branch boundary when the subject is pinned to a specific branch.
  if (subject.activeBranchId && req.resourceBranchId && subject.activeBranchId !== req.resourceBranchId) {
    return false;
  }

  return true;
}

export function getRoleTemplate(slug: string): RoleTemplate | undefined {
  return DEFAULT_ROLE_TEMPLATES.find((role) => role.slug === slug);
}

export function evaluateEntitlement(enabledFeatures: readonly string[], requiredFeature: string): boolean {
  return enabledFeatures.includes(requiredFeature) || enabledFeatures.includes('*');
}

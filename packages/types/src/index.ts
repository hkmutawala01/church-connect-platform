export type TenantStatus = 'pending' | 'active' | 'suspended' | 'offboarding' | 'archived';

export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'canceled' | 'expired';

export type PermissionScope = 'platform' | 'tenant' | 'branch' | 'ministry' | 'group' | 'record';

export type IntegrationStatus = 'disabled' | 'pending_configuration' | 'sandbox' | 'active' | 'error';

export type RoleSlug =
  | 'platform_admin'
  | 'church_owner'
  | 'senior_pastor'
  | 'assistant_pastor'
  | 'branch_pastor'
  | 'church_admin'
  | 'secretary'
  | 'treasurer'
  | 'finance_officer'
  | 'ministry_leader'
  | 'fellowship_leader'
  | 'worship_leader'
  | 'usher'
  | 'children_worker'
  | 'volunteer'
  | 'member'
  | 'visitor';

export interface MoneyValue {
  /** Fixed-precision decimal string, e.g. "1500.00". Never a floating-point number. */
  amount: string;
  /** ISO-4217 currency code, e.g. "KES", "USD". */
  currency: string;
}

export interface TenantBranding {
  tenantId: string;
  displayName: string;
  shortName: string;
  tagline: string;
  logoUrl: string | null;
  faviconUrl: string | null;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  fontFamily: string;
  themeMode: 'light' | 'system';
}

export interface TenantSummary {
  id: string;
  name: string;
  slug: string;
  status: TenantStatus;
  timezone: string;
  currency: string;
  locale: string;
  branding: TenantBranding | null;
  planCode?: string;
  subscriptionStatus?: SubscriptionStatus;
  createdAt: string;
}

export interface BranchSummary {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  city: string | null;
  country: string;
  address: string | null;
  isHeadquarters: boolean;
  status: 'active' | 'inactive';
}

export interface AuthMembership {
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  roleSlug: string;
  roleName: string;
  branchId: string | null;
  status: 'active' | 'invited' | 'suspended';
  permissions: string[];
}

export interface AuthenticatedPrincipal {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  isPlatformOperator: boolean;
  mfaEnabled: boolean;
  activeTenantId: string | null;
  activeTenantSlug: string | null;
  activeRoleSlug: string | null;
  activeBranchId: string | null;
  permissions: string[];
  memberships: AuthMembership[];
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
}

export interface SubscriptionPlanSummary {
  id: string;
  code: string;
  name: string;
  description: string;
  monthlyPrice: MoneyValue;
  limits: {
    maxMembers: number;
    maxBranches: number;
    maxStorageMb: number;
    maxStaffAccounts: number;
  };
  features: string[];
  isActive: boolean;
}

export interface MemberRecord {
  id: string;
  tenantId: string;
  branchId: string | null;
  membershipNumber: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  membershipStatus: 'visitor' | 'new_convert' | 'active' | 'inactive' | 'transferred' | 'archived';
  joinedAt: string | null;
  createdAt: string;
}

export interface VisitorRecord {
  id: string;
  tenantId: string;
  branchId: string | null;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
  visitorSource: string;
  notes: string | null;
  followupStatus: 'new' | 'assigned' | 'contacted' | 'integrated' | 'closed';
  visitedAt: string;
}

export interface ServiceSchedule {
  id: string;
  tenantId: string;
  branchId: string | null;
  name: string;
  serviceType: string;
  dayOfWeek: number;
  startTime: string;
  isActive: boolean;
}

export interface MinistrySummary {
  id: string;
  tenantId: string;
  branchId: string | null;
  name: string;
  category: string;
  description: string | null;
  status: 'active' | 'inactive';
}

export interface GroupSummary {
  id: string;
  tenantId: string;
  branchId: string | null;
  name: string;
  location: string | null;
  meetingDay: string | null;
  meetingTime: string | null;
  status: 'active' | 'inactive';
}

export interface EventSummary {
  id: string;
  tenantId: string;
  branchId: string | null;
  title: string;
  description: string | null;
  location: string | null;
  startsAt: string;
  endsAt: string;
  capacity: number | null;
  isPublic: boolean;
  status: 'draft' | 'published' | 'cancelled' | 'completed';
}

export interface FundSummary {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  restricted: boolean;
  currency: string;
  isActive: boolean;
}

export interface AccountSummary {
  id: string;
  tenantId: string;
  accountCode: string;
  name: string;
  accountType: 'asset' | 'liability' | 'equity' | 'income' | 'expense';
  currency: string;
  isActive: boolean;
}

export interface JournalLineInput {
  accountId: string;
  debit: string;
  credit: string;
  memo?: string;
}

export interface JournalEntrySummary {
  id: string;
  tenantId: string;
  reference: string;
  description: string;
  currency: string;
  status: 'draft' | 'posted' | 'reversed';
  entryDate: string;
  totalDebit: string;
  totalCredit: string;
  createdAt: string;
}

export interface DonationSummary {
  id: string;
  tenantId: string;
  fundId: string;
  memberId: string | null;
  amount: MoneyValue;
  channel: string;
  status: 'pending' | 'confirmed' | 'reversed' | 'failed';
  reference: string;
  donatedAt: string;
}

export interface PrayerRequestSummary {
  id: string;
  tenantId: string;
  title: string;
  body: string;
  visibility: 'public_wall' | 'prayer_team' | 'pastors_only' | 'private';
  status: 'open' | 'assigned' | 'praying' | 'answered' | 'archived';
  createdAt: string;
}

export interface ApiErrorEnvelope {
  statusCode: number;
  code: string;
  message: string;
  requestId?: string;
  timestamp: string;
  details?: unknown;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface PublicSitePayload {
  tenant: {
    id: string;
    name: string;
    slug: string;
    timezone: string;
    currency: string;
  };
  branding: TenantBranding;
  services: ServiceSchedule[];
  ministries: MinistrySummary[];
  events: EventSummary[];
  branches: BranchSummary[];
  funds: Array<Pick<FundSummary, 'id' | 'name' | 'code' | 'restricted' | 'currency'>>;
  cmsPages: Array<{ slug: string; title: string; summary: string; body: string }>;
  integrationState: {
    mpesa: IntegrationStatus;
  };
}

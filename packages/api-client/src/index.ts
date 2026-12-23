import type {
  AccountSummary,
  ApiErrorEnvelope,
  AuthenticatedPrincipal,
  AuthTokens,
  BranchSummary,
  DonationSummary,
  EventSummary,
  FundSummary,
  GroupSummary,
  JournalEntrySummary,
  MemberRecord,
  MinistrySummary,
  PaginatedResponse,
  PrayerRequestSummary,
  PublicSitePayload,
  ServiceSchedule,
  SubscriptionPlanSummary,
  TenantSummary,
  VisitorRecord,
} from '@church-connect/types';

export class ApiClientError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  getAccessToken?: () => string | null;
  getTenantId?: () => string | null;
  getRefreshToken?: () => string | null;
  onTokensRefreshed?: (tokens: AuthTokens) => void | Promise<void>;
}

export class ChurchConnectApiClient {
  private readonly baseUrl: string;
  private readonly getAccessToken?: () => string | null;
  private readonly getTenantId?: () => string | null;
  private readonly getRefreshToken?: () => string | null;
  private readonly onTokensRefreshed?: (tokens: AuthTokens) => void | Promise<void>;
  private refreshInFlight: Promise<AuthTokens | null> | null = null;

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.getAccessToken = options.getAccessToken;
    this.getTenantId = options.getTenantId;
    this.getRefreshToken = options.getRefreshToken;
    this.onTokensRefreshed = options.onTokensRefreshed;
  }

  private async tryRefreshTokens(): Promise<AuthTokens | null> {
    const refreshToken = this.getRefreshToken?.();
    if (!refreshToken) {
      return null;
    }
    if (!this.refreshInFlight) {
      this.refreshInFlight = (async () => {
        const res = await fetch(`${this.baseUrl}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        });
        if (!res.ok) {
          return null;
        }
        const data = (await res.json()) as { tokens: AuthTokens };
        await this.onTokensRefreshed?.(data.tokens);
        return data.tokens;
      })().finally(() => {
        this.refreshInFlight = null;
      });
    }
    return this.refreshInFlight;
  }

  private async request<T>(path: string, init: RequestInit = {}, allowRefreshRetry = true): Promise<T> {
    const headers = new Headers(init.headers);
    if (!headers.has('Content-Type') && init.body) {
      headers.set('Content-Type', 'application/json');
    }
    const token = this.getAccessToken?.();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    const tenantId = this.getTenantId?.();
    if (tenantId) {
      headers.set('X-Tenant-Id', tenantId);
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers,
    });

    if (res.status === 401 && allowRefreshRetry && !path.startsWith('/auth/login') && !path.startsWith('/auth/refresh') && !path.startsWith('/auth/register')) {
      const refreshed = await this.tryRefreshTokens();
      if (refreshed) {
        return this.request<T>(path, init, false);
      }
    }

    if (!res.ok) {
      let envelope: Partial<ApiErrorEnvelope> = {};
      try {
        envelope = (await res.json()) as Partial<ApiErrorEnvelope>;
      } catch {
        // non-JSON response
      }
      throw new ApiClientError(
        res.status,
        envelope.code ?? 'API_ERROR',
        envelope.message ?? `Request failed with status ${res.status}.`,
        envelope.details,
      );
    }

    if (res.status === 204) {
      return undefined as T;
    }

    return (await res.json()) as T;
  }

  getPublicSite(slug: string): Promise<PublicSitePayload> {
    return this.request(`/public/${encodeURIComponent(slug)}/site`);
  }

  submitPublicVisitor(slug: string, payload: Record<string, unknown>): Promise<{ id: string; message: string }> {
    return this.request(`/public/${encodeURIComponent(slug)}/visitors`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  submitPublicPrayer(slug: string, payload: Record<string, unknown>): Promise<{ id: string; message: string }> {
    return this.request(`/public/${encodeURIComponent(slug)}/prayer-requests`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  submitAccountDeletionRequest(slug: string, payload: Record<string, unknown>): Promise<{ id: string; status: string }> {
    return this.request(`/public/${encodeURIComponent(slug)}/account-deletion-requests`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  login(payload: { email: string; password: string; tenantSlug?: string; totpCode?: string }): Promise<{ tokens: AuthTokens; principal: AuthenticatedPrincipal }> {
    return this.request('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  register(payload: Record<string, unknown>): Promise<{ tokens: AuthTokens; principal: AuthenticatedPrincipal }> {
    return this.request('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  me(): Promise<AuthenticatedPrincipal> {
    return this.request('/auth/me');
  }

  refresh(refreshToken: string): Promise<{ tokens: AuthTokens; principal: AuthenticatedPrincipal }> {
    return this.request('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    });
  }

  logout(refreshToken?: string): Promise<{ status: string }> {
    return this.request('/auth/logout', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    });
  }

  acceptInvite(payload: {
    token: string;
    password: string;
    firstName: string;
    lastName: string;
    phone?: string;
  }): Promise<{ tokens: AuthTokens; principal: AuthenticatedPrincipal }> {
    return this.request('/auth/accept-invite', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  mfaEnroll(payload: { password: string; totpCode?: string }): Promise<{ secret: string; otpauthUri: string }> {
    return this.request('/auth/mfa/enroll', { method: 'POST', body: JSON.stringify(payload) });
  }

  mfaVerify(code: string): Promise<{ mfaEnabled: boolean }> {
    return this.request('/auth/mfa/verify', { method: 'POST', body: JSON.stringify({ code }) });
  }

  listTenantRoles(): Promise<Array<Record<string, unknown>>> {
    return this.request('/tenant/roles');
  }

  listMemberships(): Promise<Array<Record<string, unknown>>> {
    return this.request('/tenant/memberships');
  }

  addMembership(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request('/tenant/memberships', { method: 'POST', body: JSON.stringify(payload) });
  }

  updateMembership(id: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request(`/tenant/memberships/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  switchTenant(tenantId: string): Promise<{ tokens: AuthTokens; principal: AuthenticatedPrincipal }> {
    return this.request('/auth/switch-tenant', {
      method: 'POST',
      body: JSON.stringify({ tenantId }),
    });
  }

  getAdminDashboard(): Promise<Record<string, unknown>> {
    return this.request('/dashboard/admin');
  }

  getPastorDashboard(): Promise<Record<string, unknown>> {
    return this.request('/dashboard/pastor');
  }

  updateBranding(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request('/tenant/branding', { method: 'PATCH', body: JSON.stringify(payload) });
  }

  listBranches(): Promise<BranchSummary[]> {
    return this.request('/tenant/branches');
  }

  createBranch(payload: Record<string, unknown>): Promise<BranchSummary> {
    return this.request('/tenant/branches', { method: 'POST', body: JSON.stringify(payload) });
  }

  listMembers(): Promise<PaginatedResponse<MemberRecord>> {
    return this.request('/members');
  }

  createMember(payload: Record<string, unknown>): Promise<MemberRecord> {
    return this.request('/members', { method: 'POST', body: JSON.stringify(payload) });
  }

  importMembers(rows: Array<Record<string, unknown>>): Promise<{ imported: number; skippedDuplicates: number; ids: string[] }> {
    return this.request('/members/import', { method: 'POST', body: JSON.stringify({ rows }) });
  }

  listVisitors(): Promise<PaginatedResponse<VisitorRecord>> {
    return this.request('/visitors');
  }

  addVisitorFollowup(visitorId: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request(`/visitors/${encodeURIComponent(visitorId)}/followups`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  listServices(): Promise<ServiceSchedule[]> {
    return this.request('/attendance/services');
  }

  createService(payload: Record<string, unknown>): Promise<ServiceSchedule> {
    return this.request('/attendance/services', { method: 'POST', body: JSON.stringify(payload) });
  }

  listAttendanceSessions(): Promise<Array<Record<string, unknown>>> {
    return this.request('/attendance/sessions');
  }

  createAttendanceSession(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request('/attendance/sessions', { method: 'POST', body: JSON.stringify(payload) });
  }

  checkinMember(sessionId: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request(`/attendance/sessions/${encodeURIComponent(sessionId)}/checkins`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  getAttendanceSummary(): Promise<Array<{ date: string; service_name: string; count: number }>> {
    return this.request('/attendance/summary');
  }

  listMinistries(): Promise<MinistrySummary[]> {
    return this.request('/ministries');
  }

  createMinistry(payload: Record<string, unknown>): Promise<MinistrySummary> {
    return this.request('/ministries', { method: 'POST', body: JSON.stringify(payload) });
  }

  listGroups(): Promise<GroupSummary[]> {
    return this.request('/groups');
  }

  createGroup(payload: Record<string, unknown>): Promise<GroupSummary> {
    return this.request('/groups', { method: 'POST', body: JSON.stringify(payload) });
  }

  listEvents(): Promise<EventSummary[]> {
    return this.request('/events');
  }

  createEvent(payload: Record<string, unknown>): Promise<EventSummary> {
    return this.request('/events', { method: 'POST', body: JSON.stringify(payload) });
  }

  listFunds(): Promise<FundSummary[]> {
    return this.request('/finance/funds');
  }

  createFund(payload: Record<string, unknown>): Promise<FundSummary> {
    return this.request('/finance/funds', { method: 'POST', body: JSON.stringify(payload) });
  }

  listAccounts(): Promise<AccountSummary[]> {
    return this.request('/finance/accounts');
  }

  listJournalEntries(): Promise<JournalEntrySummary[]> {
    return this.request('/finance/journal-entries');
  }

  createJournalEntry(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request('/finance/journal-entries', { method: 'POST', body: JSON.stringify(payload) });
  }

  reverseJournalEntry(id: string, reason: string): Promise<Record<string, unknown>> {
    return this.request(`/finance/journal-entries/${encodeURIComponent(id)}/reverse`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  }

  listDonations(): Promise<DonationSummary[]> {
    return this.request('/finance/donations');
  }

  createDonation(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request('/finance/donations', { method: 'POST', body: JSON.stringify(payload) });
  }

  listExpenses(): Promise<Array<Record<string, unknown>>> {
    return this.request('/finance/expenses');
  }

  createExpense(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request('/finance/expenses', { method: 'POST', body: JSON.stringify(payload) });
  }

  decideExpense(id: string, decision: 'approved' | 'rejected', comment?: string): Promise<Record<string, unknown>> {
    return this.request(`/finance/expenses/${encodeURIComponent(id)}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, comment }),
    });
  }

  getFinanceSummary(): Promise<Record<string, unknown>> {
    return this.request('/finance/summary');
  }

  listPrayerRequests(): Promise<PrayerRequestSummary[]> {
    return this.request('/prayer-requests');
  }

  updatePrayerStatus(id: string, status: string): Promise<PrayerRequestSummary> {
    return this.request(`/prayer-requests/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  }

  listDsr(): Promise<Array<Record<string, unknown>>> {
    return this.request('/privacy/dsr');
  }

  updateDsrStatus(id: string, status: string): Promise<Record<string, unknown>> {
    return this.request(`/privacy/dsr/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  }

  listAnnouncements(): Promise<Array<Record<string, unknown>>> {
    return this.request('/announcements');
  }

  createAnnouncement(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request('/announcements', { method: 'POST', body: JSON.stringify(payload) });
  }

  listSermons(): Promise<Array<Record<string, unknown>>> {
    return this.request('/sermons');
  }

  createSermon(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request('/sermons', { method: 'POST', body: JSON.stringify(payload) });
  }

  getPlatformOverview(): Promise<Record<string, unknown>> {
    return this.request('/platform/overview');
  }

  listPlatformPlans(): Promise<SubscriptionPlanSummary[]> {
    return this.request('/platform/plans');
  }

  listPlatformTenants(): Promise<TenantSummary[]> {
    return this.request('/platform/tenants');
  }

  createPlatformTenant(payload: Record<string, unknown>): Promise<TenantSummary> {
    return this.request('/platform/tenants', { method: 'POST', body: JSON.stringify(payload) });
  }

  updateTenantStatus(id: string, status: string, reason?: string): Promise<TenantSummary> {
    return this.request(`/platform/tenants/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, reason }),
    });
  }

  updateTenantSubscription(id: string, planCode: string, status?: string): Promise<Record<string, unknown>> {
    return this.request(`/platform/tenants/${encodeURIComponent(id)}/subscription`, {
      method: 'PATCH',
      body: JSON.stringify({ planCode, status }),
    });
  }

  listPlatformAuditLogs(): Promise<Array<Record<string, unknown>>> {
    return this.request('/platform/audit-logs');
  }

  listVolunteers(): Promise<Array<Record<string, unknown>>> {
    return this.request('/volunteers');
  }

  createVolunteer(payload: { memberId: string; skills: string[] }): Promise<Record<string, unknown>> {
    return this.request('/volunteers', { method: 'POST', body: JSON.stringify(payload) });
  }

  listShifts(): Promise<Array<Record<string, unknown>>> {
    return this.request('/volunteers/shifts');
  }

  createShift(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request('/volunteers/shifts', { method: 'POST', body: JSON.stringify(payload) });
  }

  assignVolunteer(shiftId: string, volunteerId: string): Promise<Record<string, unknown>> {
    return this.request(`/volunteers/shifts/${encodeURIComponent(shiftId)}/assign`, {
      method: 'POST',
      body: JSON.stringify({ volunteerId }),
    });
  }

  listPastoralCases(): Promise<Array<Record<string, unknown>>> {
    return this.request('/pastoral-cases');
  }

  listChildren(): Promise<Array<Record<string, unknown>>> {
    return this.request('/children/profiles');
  }

  listEventRegistrations(eventId: string): Promise<Array<Record<string, unknown>>> {
    return this.request(`/events/${encodeURIComponent(eventId)}/registrations`);
  }

  registerForEvent(eventId: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request(`/events/${encodeURIComponent(eventId)}/registrations`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  exportMemberData(memberId: string): Promise<Record<string, unknown>> {
    return this.request(`/privacy/export-member/${encodeURIComponent(memberId)}`);
  }

  getPublicSermons(slug: string, q?: string): Promise<Array<Record<string, unknown>>> {
    const suffix = q ? `?q=${encodeURIComponent(q)}` : '';
    return this.request(`/public/${encodeURIComponent(slug)}/sermons${suffix}`);
  }

  getPublicReadingPlans(slug: string): Promise<Array<Record<string, unknown>>> {
    return this.request(`/public/${encodeURIComponent(slug)}/reading-plans`);
  }

  listReadingPlans(): Promise<Array<Record<string, unknown>>> {
    return this.request('/reading-plans');
  }

  createReadingPlan(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request('/reading-plans', { method: 'POST', body: JSON.stringify(payload) });
  }

  listCourses(): Promise<Array<Record<string, unknown>>> {
    return this.request('/courses');
  }

  createCourse(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request('/courses', { method: 'POST', body: JSON.stringify(payload) });
  }

  listWorshipPlans(): Promise<Array<Record<string, unknown>>> {
    return this.request('/worship/plans');
  }

  createWorshipPlan(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request('/worship/plans', { method: 'POST', body: JSON.stringify(payload) });
  }

  listAutomationRules(): Promise<Array<Record<string, unknown>>> {
    return this.request('/automation/rules');
  }

  createAutomationRule(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request('/automation/rules', { method: 'POST', body: JSON.stringify(payload) });
  }

  testRunAutomationRule(id: string): Promise<Record<string, unknown>> {
    return this.request(`/automation/rules/${encodeURIComponent(id)}/test-run`, { method: 'POST' });
  }

  listPlatformInvoices(): Promise<Array<Record<string, unknown>>> {
    return this.request('/platform/invoices');
  }

  createPlatformInvoice(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request('/platform/invoices', { method: 'POST', body: JSON.stringify(payload) });
  }

  updatePlatformInvoiceStatus(id: string, status: string): Promise<Record<string, unknown>> {
    return this.request(`/platform/invoices/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  }

  exportTenantMetadata(id: string): Promise<Record<string, unknown>> {
    return this.request(`/platform/tenants/${encodeURIComponent(id)}/export-metadata`);
  }

  listTenantPlatformInvoices(): Promise<Array<Record<string, unknown>>> {
    return this.request('/tenant/billing/invoices');
  }
}

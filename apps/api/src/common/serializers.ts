/**
 * Explicit row → API DTO serializers.
 * The database uses snake_case columns while the shared `@church-connect/types`
 * contracts use camelCase; controllers must map at the boundary.
 */
type Row = Record<string, any>;

export function serializeMember(r: Row) {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    branchId: r.branch_id ?? null,
    membershipNumber: r.membership_number,
    firstName: r.first_name,
    lastName: r.last_name,
    email: r.email ?? null,
    phone: r.phone ?? null,
    membershipStatus: r.membership_status,
    joinedAt: r.joined_at ?? null,
    createdAt: r.created_at,
  };
}

export function serializeVisitor(r: Row) {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    branchId: r.branch_id ?? null,
    firstName: r.first_name,
    lastName: r.last_name,
    email: r.email ?? null,
    phone: r.phone ?? null,
    visitorSource: r.visitor_source,
    notes: r.notes ?? null,
    consentContact: r.consent_contact,
    followupStatus: r.followup_status,
    visitedAt: r.visited_at,
  };
}

export function serializeService(r: Row) {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    branchId: r.branch_id ?? null,
    name: r.name,
    serviceType: r.service_type,
    dayOfWeek: Number(r.day_of_week),
    startTime: r.start_time,
    isActive: r.is_active,
  };
}

export function serializeEvent(r: Row) {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    branchId: r.branch_id ?? null,
    title: r.title,
    description: r.description ?? null,
    location: r.location ?? null,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    capacity: r.capacity ?? null,
    isPublic: r.is_public,
    status: r.status,
  };
}

export function serializeMinistry(r: Row) {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    branchId: r.branch_id ?? null,
    name: r.name,
    category: r.category,
    description: r.description ?? null,
    status: r.status,
  };
}

export function serializeGroup(r: Row) {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    branchId: r.branch_id ?? null,
    name: r.name,
    location: r.location ?? null,
    meetingDay: r.meeting_day ?? null,
    meetingTime: r.meeting_time ?? null,
    status: r.status,
  };
}

export function serializeBranch(r: Row) {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    name: r.name,
    code: r.code,
    city: r.city ?? null,
    country: r.country,
    address: r.address ?? null,
    isHeadquarters: r.is_headquarters,
    status: r.status,
  };
}

export function serializeFund(r: Row) {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    name: r.name,
    code: r.code,
    description: r.description ?? null,
    restricted: r.restricted,
    currency: String(r.currency).trim(),
    isActive: r.is_active,
  };
}

export function serializeAccount(r: Row) {
  return {
    id: r.id,
    tenantId: r.tenant_id,
    accountCode: r.account_code,
    name: r.name,
    accountType: r.account_type,
    currency: String(r.currency).trim(),
    isActive: r.is_active,
  };
}

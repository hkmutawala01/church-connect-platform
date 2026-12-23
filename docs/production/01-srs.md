# 01 — Software Requirements Specification (SRS)

**Document ID:** DOC-01  
**Product:** CHURCH CONNECT  
**Initial Tenant:** HKM Ministries  
**Target Market:** Kenya and East Africa (multi-currency, multi-timezone capable)

## 1. Product Purpose

CHURCH CONNECT is a multi-tenant church management, member engagement, and digital ministry platform. HKM Ministries operates as the first production tenant, while the underlying software supports independent onboarding of additional churches through configuration rather than forked codebases.

## 2. Product Identity Separation

The platform enforces strict separation across four identity layers:

1. **Platform identity:** Commercial SaaS operator, subscription plans, tenant lifecycle, technical support, health monitoring.
2. **Tenant identity:** Individual church name, slug, domain, branding, timezone, currency, policies, roles, funds, and isolated data boundary.
3. **Branch identity:** Campuses/branches within a tenant, scoped roles and branch reporting.
4. **User identity:** Global login identity separated from church membership (`tenant_memberships`), enabling one person to belong to multiple churches when authorized.

No shared component, database schema, or API service may hardcode tenant-specific names, branches, leadership identities, or financial figures.

## 3. Connected Applications

| Application | Path | Audience |
| --- | --- | --- |
| Public Church Website | `apps/web` | Visitors, prospective members, public search |
| Church Administration Portal | `apps/admin` | Administrators, secretaries, treasurers, ministry coordinators |
| Pastor & Leadership Portal | `apps/pastor` | Senior pastors, assistant pastors, branch pastors |
| Platform Owner Console | `apps/platform-console` | SaaS operators managing tenants, plans, entitlements, health |
| Member Mobile Application | `apps/mobile` | Members, families, visitors, volunteers (Android & iOS) |
| Unified Backend API | `apps/api` | All frontends and authorized integrations |

## 4. Functional Requirements

- **FR-01 Multi-Tenancy:** Every tenant-owned record carries `tenant_id`, enforced by application guards and PostgreSQL row-level security.
- **FR-02 Identity & Auth:** Email/phone authentication, password recovery, verification hooks, MFA (TOTP), session revocation, device registration, deactivation, and deletion requests.
- **FR-03 RBAC + ABAC:** Permissions scoped to `platform`, `tenant`, `branch`, `ministry`, `group`, or `record`. Default roles include Platform Admin, Church Owner, Senior Pastor, Assistant Pastor, Branch Pastor, Church Administrator, Secretary, Treasurer, Finance Officer, Ministry Leader, Fellowship Leader, Worship Leader, Usher, Children's Ministry Worker, Volunteer, Member, and Visitor, plus custom roles.
- **FR-04 Confidential Boundaries:** Platform operators have no default read access to confidential member records, giving histories, children's records, welfare disbursements, or pastoral notes. Senior pastors do not receive automatic access to individual donor histories or private pastoral case notes without explicit permission grants.
- **FR-05 Core Operations:** Members, families, consents, visitor intake and follow-ups, services and attendance sessions (with duplicate prevention), ministries, small groups, events/registrations/tickets, volunteers/shifts/conflict checks, worship planning.
- **FR-06 Financial Engine:** Fixed-precision numeric amounts (`NUMERIC(18,2)`), explicit ISO-4217 currency, double-entry chart of accounts, balanced immutable posted journal entries, reversal entries, funds, donations, pledges, receipts, budgets, expense approvals, bank reconciliation, and provider-abstracted M-Pesa Daraja integration with idempotent verified callbacks.
- **FR-07 Pastoral, Prayer, Welfare & Children:** Separate access domains for prayer visibility, encrypted pastoral case notes, welfare assessments/disbursements, and children's guardian/authorized pickup safeguarding verification.
- **FR-08 Digital Ministry & Communications:** Sermons, media assets, reading plans, courses/lessons/enrollments, announcements, consented messaging campaigns, automation rules, and audit logging.
- **FR-09 Commercial SaaS:** Configurable plans (`Starter`, `Growth`, `Professional`, `Enterprise`), feature entitlements, usage limits, tenant suspension/reactivation, data export, and offboarding — strictly separated from church tithes/offerings.
- **FR-10 Privacy & Account Deletion:** Consent records, data subject access/correction/export requests, and both in-app and external web account deletion request mechanisms.

## 5. Non-Functional Requirements

- **Security:** TLS in transit, encryption at rest for sensitive storage and pastoral notes, scrypt password hashing (or OIDC via Keycloak), timing-safe comparisons, rate limiting, strict input validation, structured audit trails.
- **Integrity:** Zero floating-point money; database-enforced foreign keys, composite tenant constraints, and balanced-journal triggers.
- **Observability:** Prometheus `/metrics`, correlation `X-Request-Id` propagation into audit logs, liveness and readiness probes (`/health/ready` returns 503 when the database is unreachable). Structured JSON logging and OpenTelemetry export hooks are still pending (collector config exists but is not wired to the API).
- **Portability & Standards:** Containerized OCI images, declarative Kubernetes manifests, OpenTofu infrastructure definitions, REST + OpenAPI 3 specification.
- **Accessibility & Performance:** Accessible contrast, keyboard-friendly navigation, semantic HTML, responsive web layouts, low-bandwidth mobile API payloads, offline SQLite attendance queue for intermittent connectivity.

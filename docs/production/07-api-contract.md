# 07 — REST API Contract (`/api/v1`)

**Document ID:** DOC-07  
**Specification:** REST JSON + generated OpenAPI 3 document served at `/api/docs` when the API runs.

## 1. Conventions

- Base prefix: `/api/v1`
- Authentication: `Authorization: Bearer <accessToken>`
- Active tenant resolution: Server resolves tenant from authenticated user's verified `tenant_memberships` and optional `X-Tenant-Id` selector **only** if the authenticated user holds an active membership in that tenant (or explicit public slug routes under `/api/v1/public/:tenantSlug/...`).
- Money representation: String decimal with explicit currency (`{ "amount": "1500.00", "currency": "KES" }`), never floating-point.
- Pagination: `?limit=25&offset=0` (max `limit=100`).
- Idempotency: Payment callbacks use unique provider `external_reference` keys; offline attendance sync accepts an `idempotencyKey` body field.
- Standard error envelope:

```json
{
  "statusCode": 403,
  "code": "FORBIDDEN_PERMISSION",
  "message": "Insufficient permission for requested resource.",
  "requestId": "req_...",
  "timestamp": "2026-12-23T00:00:00.000Z"
}
```

## 2. Implemented Endpoint Groups

| Group | Method & Path | Access | Description |
| --- | --- | --- | --- |
| Health | `GET /health/live`, `GET /health/ready`, `GET /metrics` | Public / Internal | Probes & Prometheus metrics |
| Auth | `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`, `POST /api/v1/auth/logout`, `POST /api/v1/auth/accept-invite`, `POST /api/v1/auth/switch-tenant`, `GET /api/v1/auth/me` | Public / Auth | Session lifecycle, invitation acceptance, multi-church switching |
| MFA | `POST /api/v1/auth/mfa/enroll`, `POST /api/v1/auth/mfa/verify` | Auth | TOTP enrollment & verification |
| Public Tenant | `GET /api/v1/public/:slug/site`, `GET /api/v1/public/:slug/events`, `GET /api/v1/public/:slug/sermons`, `POST /api/v1/public/:slug/visitors`, `POST /api/v1/public/:slug/prayer-requests`, `POST /api/v1/public/:slug/account-deletion-requests` | Public (scoped) | CMS branding, visitor intake, prayer, deletion request |
| Platform Console | `GET /api/v1/platform/overview`, `GET /api/v1/platform/plans`, `GET /api/v1/platform/tenants`, `POST /api/v1/platform/tenants`, `PATCH /api/v1/platform/tenants/:id/subscription`, `PATCH /api/v1/platform/tenants/:id/status`, `GET /api/v1/platform/audit-logs` | Platform Operator | Multi-church onboarding, plan upgrades, & lifecycle (no confidential church records) |
| Tenant Admin | `GET /api/v1/tenant/current`, `PATCH /api/v1/tenant/branding`, `GET /api/v1/tenant/branches`, `POST /api/v1/tenant/branches`, `GET /api/v1/tenant/roles`, `GET/POST /api/v1/tenant/memberships`, `PATCH /api/v1/tenant/memberships/:id` | Tenant Admin (`tenant:roles:manage` for staff) | Branding, configuration, branches, staff invitation & role/branch membership management |
| People | `GET /api/v1/members`, `POST /api/v1/members`, `POST /api/v1/members/import` | `members:read/write` | Member directory, creation, & duplicate-safe bulk import |
| Visitors | `GET /api/v1/visitors`, `POST /api/v1/visitors`, `POST /api/v1/visitors/:id/followups` | `visitors:read/write` | Visitor tracking & follow-up log |
| Attendance | `GET/POST /api/v1/attendance/services`, `GET/POST /api/v1/attendance/sessions`, `POST /api/v1/attendance/sessions/:id/checkins`, `GET /api/v1/attendance/summary` | `attendance:read/write` | Services, sessions, offline-idempotent check-in, trends |
| Ministries & Groups | `GET/POST /api/v1/ministries`, `GET/POST /api/v1/groups` | `ministries:*` / `groups:*` | Departments & fellowships |
| Events | `GET/POST /api/v1/events`, `GET/POST /api/v1/events/:id/registrations`, `POST /api/v1/events/tickets/:code/checkin` | `events:*` | Scheduling, capacity waitlist, tickets & check-in |
| Volunteers | `GET/POST /api/v1/volunteers`, `GET/POST /api/v1/volunteers/shifts`, `POST /api/v1/volunteers/shifts/:id/assign` | `volunteers:manage` + feature `volunteers` | Roster, shifts, overlap conflict detection (`409`) |
| Finance | `GET /api/v1/finance/summary`, `GET/POST /api/v1/finance/funds`, `GET/POST /api/v1/finance/accounts`, `GET/POST /api/v1/finance/journal-entries`, `POST /api/v1/finance/journal-entries/:id/reverse`, `GET/POST /api/v1/finance/expenses`, `POST /api/v1/finance/expenses/:id/decision`, `GET/POST /api/v1/finance/donations` | Strict finance perms + entitlements | Double-entry ledger, immutable reversals, expense separation-of-duties |
| Payments | `POST /api/v1/payments/mpesa/stk-push`, `POST /api/v1/payments/mpesa/callback` | Auth / Verified webhook | Provider-abstracted M-Pesa adapter (`503 PENDING_CONFIGURATION` when disabled) |
| Pastoral & Prayer | `GET/POST /api/v1/prayer-requests`, `PATCH /api/v1/prayer-requests/:id/status`, `GET/POST /api/v1/pastoral-cases` | Explicit pastoral perms + feature `pastoral` | Confidential care boundaries & AES-256-GCM notes |
| Children | `GET /api/v1/children/classrooms`, `GET/POST /api/v1/children/profiles`, `POST /api/v1/children/checkins`, `POST /api/v1/children/checkins/:id/checkout` | `children:*` + feature `children` | Safeguarding profiles, authorized guardian pickup code check |
| Content & Comms | `GET/POST /api/v1/announcements`, `GET/POST /api/v1/sermons`, `GET /api/v1/sermons/search?q=`, `GET/POST /api/v1/sermon-series`, `POST /api/v1/media/upload-plan`, `GET/POST /api/v1/communications/campaigns`, `GET /api/v1/notifications`, `PATCH /api/v1/notifications/:id/read` | `comms:send` / `media:manage` | Announcements, full-text sermon search, tenant-prefixed S3 plan, notifications |
| Discipleship & Worship | `GET/POST /api/v1/reading-plans`, `POST /api/v1/reading-plans/:id/progress`, `GET/POST /api/v1/courses`, `POST /api/v1/courses/:id/modules`, `POST /api/v1/courses/modules/:moduleId/lessons`, `POST /api/v1/courses/:id/enroll`, `POST /api/v1/courses/enrollments/:enrollmentId/lessons/:lessonId/complete`, `GET/POST /api/v1/worship/plans`, `POST /api/v1/worship/plans/:id/items` | `discipleship:manage` / `worship:manage` | Reading plans, courses/progress, worship service orders |
| Automation & AI | `GET/POST /api/v1/automation/rules`, `POST /api/v1/automation/rules/:id/test-run`, `POST /api/v1/ai/assist` | `tenant:settings:write` / `comms:send` | Dry-run rule simulation; AI returns `503 PENDING_CONFIGURATION` when disabled |
| Commercial Billing | `GET/POST /api/v1/platform/invoices`, `PATCH /api/v1/platform/invoices/:id/status`, `GET /api/v1/platform/tenants/:id/export-metadata`, `GET /api/v1/tenant/billing/invoices` | Platform / Tenant Read | Commercial invoices strictly isolated from church donations |
| Welfare & Safeguarding | `GET/POST /api/v1/welfare/cases`, `POST /api/v1/welfare/cases/:id/disbursements`, `POST /api/v1/children/safeguarding-incidents` | `welfare:cases:manage` / `children:safeguarding:read` | Encrypted assessment notes & safeguarding incident logs |
| Privacy & Audit | `GET /api/v1/privacy/dsr`, `PATCH /api/v1/privacy/dsr/:id`, `GET /api/v1/privacy/export-member/:memberId`, `GET /api/v1/audit-logs` | `audit:read` | DSR workflow, member export (excludes private notes), append-only audit log |

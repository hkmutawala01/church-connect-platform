# 03 — Entity Relationship Diagram & Data Dictionary

**Document ID:** DOC-03  
**Database Engine:** PostgreSQL 17  
**ORM & Migrations:** Drizzle ORM + versioned SQL migrations (`packages/database/migrations/`)

## 1. Core Entity Relationship Diagram

```mermaid
erDiagram
  TENANTS ||--o{ TENANT_DOMAINS : has
  TENANTS ||--|| TENANT_BRANDING : configures
  TENANTS ||--|| TENANT_SETTINGS : configures
  TENANTS ||--o{ TENANT_SUBSCRIPTIONS : holds
  SUBSCRIPTION_PLANS ||--o{ TENANT_SUBSCRIPTIONS : defines
  TENANTS ||--o{ BRANCHES : operates
  TENANTS ||--o{ ROLES : defines
  ROLES ||--o{ ROLE_PERMISSIONS : grants
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : assigned
  USERS ||--o{ TENANT_MEMBERSHIPS : joins
  TENANTS ||--o{ TENANT_MEMBERSHIPS : scopes
  USERS ||--|| USER_PROFILES : describes
  TENANTS ||--o{ MEMBERS : contains
  BRANCHES ||--o{ MEMBERS : hosts
  FAMILIES ||--o{ FAMILY_MEMBERS : groups
  MEMBERS ||--o{ FAMILY_MEMBERS : belongs
  TENANTS ||--o{ MINISTRIES : runs
  TENANTS ||--o{ SMALL_GROUPS : runs
  SERVICES ||--o{ ATTENDANCE_SESSIONS : schedules
  ATTENDANCE_SESSIONS ||--o{ ATTENDANCE_RECORDS : logs
  MEMBERS ||--o{ ATTENDANCE_RECORDS : attends
  TENANTS ||--o{ EVENTS : hosts
  EVENTS ||--o{ EVENT_REGISTRATIONS : accepts
  FUNDS ||--o{ DONATIONS : receives
  DONATIONS ||--o{ PAYMENT_TRANSACTIONS : settles
  ACCOUNTS ||--o{ JOURNAL_LINES : posts
  JOURNAL_ENTRIES ||--o{ JOURNAL_LINES : contains
  TENANTS ||--o{ PASTORAL_CASES : protects
  PASTORAL_CASES ||--o{ PASTORAL_CASE_NOTES : encrypts
  TENANTS ||--o{ CHILDREN : safeguards
  CHILDREN ||--o{ CHILD_CHECKINS : tracks
  TENANTS ||--o{ AUDIT_LOGS : records
```

## 2. Database Standards

- Primary keys: UUID (`gen_random_uuid()`).
- Tenant isolation: Every tenant-owned table includes `tenant_id UUID NOT NULL REFERENCES tenants(id)` plus `UNIQUE (tenant_id, id)` where referenced by child tables so composite foreign keys `(tenant_id, fk_id)` guarantee cross-tenant references are structurally impossible.
- Monetary fields: `NUMERIC(18, 2)` paired with explicit `currency CHAR(3)`.
- Timestamps: `TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
- Deletion & retention: Core records support soft deactivation/archival; financial journal entries and audit logs are strictly append-only (enforced by database triggers).
- Search: Generated `tsvector` GIN indexes on `members` and `sermons` for fast full-text search without external search infrastructure initially.
- Row-level security: `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` on all tenant-owned tables, enforced against the non-owner `app_runtime` role.

## 3. Domain Summary (A–J)

| Domain | Tables | Protection Level | Retention Baseline |
| --- | --- | --- | --- |
| A. Platform & Tenants | `subscription_plans`, `tenants`, `tenant_domains`, `tenant_branding`, `tenant_settings`, `tenant_subscriptions`, `platform_users`, `branches`, `tenant_memberships` | Platform / Tenant | Tenant lifecycle + legal hold |
| B. Identity, Access & People | `users`, `user_profiles`, `auth_sessions`, `device_tokens`, `roles`, `permissions`, `role_permissions`, `user_roles`, `members`, `families`, `family_members`, `member_consents`, `visitor_records`, `membership_events` | Restricted PII | Active membership + policy window |
| C. Ministries & Groups | `ministries`, `ministry_members`, `member_ministries`, `small_groups`, `group_members`, `ministry_tasks`, `ministry_meetings`, `group_meetings`, `ministry_budgets` | Tenant | Active + 3 years |
| D. Attendance & Follow-Up | `services`, `attendance_sessions`, `attendance_records`, `attendance_headcounts`, `visitor_followups`, `followup_activities`, `checkin_devices` | Tenant | 5 years aggregated |
| E. Events & Volunteers | `events`, `event_registrations`, `event_tickets`, `event_checkins`, `resources`, `event_resources`, `volunteers`, `volunteer_skills`, `volunteer_shifts`, `volunteer_assignments` | Tenant | 3 years |
| F. Giving & Accounting | `funds`, `donations`, `payment_transactions`, `payment_callbacks`, `receipts`, `pledges`, `accounts`, `fiscal_periods`, `journal_entries`, `journal_lines`, `expense_requests`, `expense_approvals`, `bank_accounts`, `bank_transactions`, `reconciliations` | High-integrity financial | 7+ years statutory |
| G. Pastoral, Prayer & Welfare | `prayer_requests`, `prayer_assignments`, `pastoral_cases`, `pastoral_case_notes`, `pastoral_visits`, `welfare_cases`, `welfare_assessments`, `welfare_disbursements` | Highly restricted | Strict policy review |
| H. Media, Bible & Discipleship | `sermon_series`, `sermons`, `media_assets`, `sermon_series_items`, `bible_reading_plans`, `member_reading_progress`, `courses`, `course_modules`, `lessons`, `enrollments`, `lesson_progress` | Tenant / Public | Active + archive |
| I. Children & Safeguarding | `children`, `child_guardians`, `authorized_pickups`, `classrooms`, `classroom_assignments`, `child_checkins`, `child_checkouts`, `safeguarding_incidents`, `child_media_consents` | Highly restricted safeguarding | Legal / safeguarding policy |
| J. Comms, Automation & Audit | `announcements`, `message_campaigns`, `message_recipients`, `notifications`, `automation_rules`, `automation_runs`, `audit_logs`, `audit_log_events`, `data_subject_requests`, `integration_connections`, `webhook_events`, `cms_pages` | Tenant / Append-only Audit | Audit 7 years |

## 4. Integrity Triggers

1. **`enforce_balanced_journal_entry()`**: Prevents transitioning a `journal_entries` row to `posted` unless `SUM(debit) = SUM(credit)` and `SUM(debit) > 0` with at least two lines.
2. **`prevent_posted_journal_mutation()`**: Blocks `UPDATE` or `DELETE` on posted `journal_entries` and their `journal_lines`; corrections must use reversal entries.
3. **`prevent_audit_log_mutation()`**: Blocks `UPDATE` and `DELETE` on `audit_logs` and `audit_log_events`.
4. **`touch_updated_at()`**: Automatically updates `updated_at` timestamps on record modifications.
5. **Composite Tenant Foreign Keys**: Guarantees, for example, that a `member`'s `branch_id`, an `attendance_record`'s `member_id` and `session_id`, and a `journal_line`'s `account_id` always belong to the exact same `tenant_id`.

## 5. RLS Policy Pattern

```sql
ALTER TABLE members ENABLE ROW LEVEL SECURITY;
ALTER TABLE members FORCE ROW LEVEL SECURITY;

CREATE POLICY members_tenant_isolation ON members
  USING (
    current_setting('app.current_scope', true) = 'tenant'
    AND tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
  )
  WITH CHECK (
    current_setting('app.current_scope', true) = 'tenant'
    AND tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
  );
```

Notice that `current_setting(..., true)` fails **closed**: when no tenant context is explicitly established inside a transaction, zero rows are visible and inserts fail.

Migration `0003_auth_and_platform_rls_policies.sql` adds two narrowly scoped exceptions:
- `auth_lookup` scope (`SELECT`-only on `tenant_memberships` for the exact `app.current_user_id`), enabling multi-church login resolution without exposing other users' memberships.
- `platform` scope (`SELECT` on `tenant_branding` and lifecycle access on `tenant_subscriptions`), allowing the SaaS control centre to list commercial tenant metadata while confidential church tables (`members`, `donations`, `pastoral_cases`, `children`) remain completely invisible.

Migration `0004_phase4_5_extensions.sql` adds `worship_plans`, `worship_plan_items` (tenant-scoped `FORCE ROW LEVEL SECURITY`), and `platform_invoices` (writable only in `platform` scope, readable in `platform` or matching `tenant` scope, strictly separate from church tithes/offerings).

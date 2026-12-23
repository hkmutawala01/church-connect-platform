# 06 — Implementation & Testing Plan

**Document ID:** DOC-06

## 1. Phase Sequence

| Phase | Scope | Status |
| --- | --- | --- |
| Phase 1 | Monorepo, docs, design system, DB schema (A–J), RLS (`0001`–`0003`), auth, permissions, platform console | Implemented & Verified |
| Phase 2 | Admin & pastor portals, mobile foundation, members + bulk import, visitors/follow-ups, attendance + offline idempotency, ministries, groups, events + waitlist/tickets | Implemented & Verified (HTTP E2E) |
| Phase 3 | Double-entry accounting + reversals, expense separation-of-duties, Daraja adapter, pastoral encryption, prayer, children pickup verification, volunteer shift conflicts | Implemented & Verified (Daraja live creds pending) |
| Phase 4 | Sermons + full-text search, reading plans, discipleship courses/modules/lessons, worship planning, announcements, media upload plan, public website, mobile Word/Connect/Give/More | Implemented & Verified (HTTP E2E; live S3 pending) |
| Phase 5 | Entitlement guard, plan switching, commercial invoices (separate from donations), metadata export, automation rule dry-run, welfare encryption, AI adapter | Implemented & Verified (live worker/AI creds pending) |
| Phase 6 | Security review, load testing, device QA, store submission, HKM pilot, live second-church deployment | Pending release gates |

## 2. Mandatory QA Test Matrix (22 Cases)

| # | Mandatory Test Case | Automated Coverage | Status |
| --- | --- | --- | --- |
| 1 | Member registration | `api-e2e.test.ts` (HTTP + RLS) | Passed |
| 2 | Church onboarding (independent tenant) | `api-e2e.test.ts` (`POST /platform/tenants`) | Passed |
| 3 | Multiple church memberships | `api-e2e.test.ts` (multi-tenant user) | Passed |
| 4 | Tenant switching | `api-e2e.test.ts` (`POST /auth/switch-tenant`) | Passed |
| 5 | Cross-tenant access prevention | `verify-rls.ts` + `api-e2e.test.ts` (spoofed `X-Tenant-Id` -> `403`) | Passed |
| 6 | Role permission enforcement | `permissions` unit suite + `api-e2e.test.ts` | Passed |
| 7 | Visitor registration | `api-e2e.test.ts` (public intake + follow-up) | Passed |
| 8 | Attendance check-in (duplicate guard) | `verify-rls.ts` + `api-e2e.test.ts` (`409`) | Passed |
| 9 | Offline attendance synchronization | `api-e2e.test.ts` idempotency key dedup + `offline-store.ts` sync helper | API Passed; Device E2E pending |
| 10 | Payment initiation | `api-e2e.test.ts` (`503 PENDING_CONFIGURATION`) | Pending Daraja credentials |
| 11 | Payment callback verification | `api-e2e.test.ts` (`401` invalid token, `201` verified) | Passed |
| 12 | Duplicate payment prevention | `verify-rls.ts` + `api-e2e.test.ts` (`duplicate_ignored`) | Passed |
| 13 | Accounting balance validation & reversal | `verify-rls.ts` + `api-e2e.test.ts` (`400`, `201`, reversal `422` retry) | Passed |
| 14 | Expense approvals (separation of duties) | `api-e2e.test.ts` (self-approve `403`, peer approve `201`) | Passed |
| 15 | Event registration & capacity waitlist | `api-e2e.test.ts` (`confirmed`, `waitlisted`, ticket check-in) | Passed |
| 16 | Volunteer conflict detection | `api-e2e.test.ts` (overlapping shift -> `409`) | Passed |
| 17 | Children's secure pickup | `api-e2e.test.ts` (wrong guardian `403`, wrong code `403`, verified `201`) | Passed |
| 18 | Pastoral record confidentiality | `api-e2e.test.ts` (default pastor restricted; explicit grant decrypts) | Passed |
| 19 | Data export | `api-e2e.test.ts` (`GET /privacy/export-member/:id`) | Passed (excludes private notes) |
| 20 | Account deletion workflow | `api-e2e.test.ts` + web `/account-deletion` + mobile screen | Passed (intake & status tracking) |
| 21 | Mobile push notifications | Device token registry schema | Pending mobile device test |
| 22 | Subscription enforcement | `api-e2e.test.ts` (Starter blocks accounting/volunteers; Professional unlocks) | Passed |

## 3. Release Gates

1. **Alpha:** Clean monorepo typecheck, unit tests, PostgreSQL RLS isolation suite, ledger balance suite, container build.
2. **Beta:** Selected church administrators & ministry leaders validate workflows with staging test data.
3. **Pilot:** Selected HKM members & branches with completed backup restoration drill and sandbox Daraja verification.
4. **Production:** Security review signed off, ODPC registration confirmed, privacy policy & DPA approved, production secrets rotated.
5. **Commercial Pilot:** Second independent church onboarded strictly via configuration and console workflow with zero code modifications.

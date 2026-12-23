# 10 — Initial Workspace Audit & Remediation Log

**Document ID:** DOC-10  
**Audit Date:** 2026-12-23  
**Target Directory:** `D:\HKM OVERALL`

## 1. Initial State Findings

| Check | Observation | Severity | Remediation Applied |
| --- | --- | --- | --- |
| Workspace contents | Only `PRODUCTION MD.txt` (1,931 lines, 69,465 bytes) existed; zero source code, packages, migrations, tests, or infrastructure files | Critical | Initialized monorepo (`apps/`, `packages/`, `infrastructure/`, `docs/`) |
| Missing controlled docs | `PRODUCTION MD.txt` referenced `docs/production/README.md` as existing, and claimed implementation was underway, though neither existed | High | Created `docs/production/` register (DOC-00..DOC-10) with honest implementation state tracking |
| Version control | No `.git` repository initialized | Medium | Executed `git init` and added `.gitignore` / `.editorconfig` |
| External draft links | `PRODUCTION MD.txt` contained external mockup URLs and draft citations unsuitable for controlled specs | Medium | Excluded all external draft links from controlled docs and application assets |
| Environment toolchains | Present: `node v26.13.1`, `pnpm 12.18.0`, `git 2.55.0`, `python 3.13`, `javac/java 25`, `docker 29.9.2` (daemon stopped), `rustc/cargo`. Absent: `podman`, native `postgres`/`psql`, `redis-server`/Valkey | Info | Provided Podman/Docker-compatible `compose.yaml` and self-contained embedded PostgreSQL test runner for automated RLS & trigger verification |
| Disk capacity | `D:` drive has 46.28 GB free | Info | Adequate for monorepo, dependencies, and builds |
| Tenant configuration hygiene | Source brief explicitly prohibits inventing HKM branch names, staff identities, members, or financials | High | Seed scripts create HKM Ministries configuration placeholders only; demo data isolated in guarded `seed-demo.ts` |

## 2. Architecture & Component Alignment

- Retained the modular monolith backend (`NestJS`), multi-app web layer (`Next.js`), native mobile architecture (`React Native + Expo`), relational database (`PostgreSQL 17` + `Drizzle ORM`), cache/queue (`Valkey` + `BullMQ`), identity (`Keycloak` OIDC/MFA + local `scrypt`/`JWT`/`TOTP` dev mode), object storage (`SeaweedFS` S3-compatible), observability (`OpenTelemetry` + `Prometheus` + `Grafana`), container tooling (`Containerfile` + `compose.yaml`), CI (`.woodpecker.yml`), orchestration (`Kubernetes`), and infrastructure definitions (`OpenTofu`).
- Aligned `infrastructure/terraform/` from the original draft sketch to `infrastructure/opentofu/` to match the specified infrastructure tooling.
- Replaced any implicit vendor-specific analytics or remote cache dependencies with self-hosted/local equivalents (`Recharts`/custom SVG charts, local Turborepo task caching).
- Kept external carrier/financial services (Safaricom Daraja M-Pesa, SMTP, SMS, WhatsApp Business, optional AI HTTP endpoint) behind explicit disabled-by-default provider abstractions until credentials are supplied.

## 3. Verification Evidence & Remaining Boundaries

- **Real PostgreSQL 18 Container Drill:** Applied migrations `0001`–`0004`, confirmed idempotent baseline seeding (`hkm-ministries`), confirmed `app_runtime` has `rolsuper = false` and `rolbypassrls = false` with 105 RLS policies in `pg_policies`, and verified full `pg_dump --format=custom` → `pg_restore` recovery (`1` tenant, `4` plans, `17` roles).
- **HTTP E2E & RLS Suite:** Verified full API behavior under `FORCE ROW LEVEL SECURITY` using `app_runtime`, plus sliding-window rate limiting and `X-Request-Id` correlation middleware.
- **Draft Brief Hygiene:** Local draft brief `PRODUCTION MD.txt` is excluded via `.gitignore` so external mockup URLs and draft notes do not enter the versioned production repository.
- Android SDK / Xcode toolchains are not present on this host; `apps/mobile` is typechecked and verified at source/config level, with native binary compilation deferred to Android/iOS build hosts.
- Production credentials (Daraja, SMTP, SMS, Keycloak realm secrets, KMS/encryption keys) are not provisioned and remain gated as documented in [09-kenya-readiness-checklist.md](./09-kenya-readiness-checklist.md).

## 4. Full Repository Audit & Remediation (2026-12-23)

A full read-only audit of source, migrations, infrastructure, and docs was performed and all identified findings were remediated:

- **API/frontend contract:** explicit snake_case → camelCase serializers added at the API boundary for members, visitors, services, events, ministries, groups, branches, funds, accounts, and public site payloads; E2E tests assert DTO shapes.
- **Branch scoping:** branch-pinned memberships now filter reads and reject cross-branch writes (`BRANCH_SCOPE_VIOLATION`) across people, visitors, attendance, ministries, groups, events, children, volunteers, worship, and dashboards.
- **Tenant isolation hardening (migration `0005`):** RLS added to `device_tokens`, `payment_callbacks`/`webhook_events` (provider-scope + tenant-scope), `roles` (system templates global, tenant roles isolated), and `audit_log_events` (visibility inherited from parent `audit_logs`); runtime-role grants narrowed (`schema_migrations`, plans/permissions/roles/platform_users no longer writable). Runtime webhook inserts use a dedicated provider context.
- **Runtime role bootstrap:** `pnpm db:bootstrap-runtime` creates/verifies a LOGIN NOSUPERUSER NOBYPASSRLS role for `DATABASE_URL`; production startup refuses owner/superuser/BYPASSRLS connections; `.env.example` placeholders (`replace-with`, `change-me`, `dev-only`) are rejected in production; `AUTH_MODE=oidc` requires issuer/audience.
- **Identity lifecycle:** public self-join is disabled by default (`ALLOW_PUBLIC_TENANT_SELF_JOIN=false`); invitation flow (`POST /auth/accept-invite`, hashed 7-day single-use tokens, dashboard-issued owner invite token, atomic tenant onboarding) and membership/role administration endpoints (`GET/POST/PATCH /tenant/memberships`, `GET /tenant/roles`) added.
- **MFA/session:** MFA enrollment requires current password (and current TOTP when already enabled); TOTP replay blocked via persisted last-used step; login forms accept TOTP codes; API client auto-refreshes on 401 and portals restore sessions via `/auth/me` + sessionStorage; mobile restores principal and refreshes tokens via SecureStore.
- **Domain logic:** waitlisted registrants no longer receive tickets and cannot check in, capacity registration locked with `FOR UPDATE` and duplicate registration blocked; lesson completion verifies course membership; expense decisions are atomic; subscription expiry enforced (`SUBSCRIPTION_EXPIRED`); donations and journals enforce matching currency and reports break down balances by currency; prayer visibility/status updates restricted; pastoral case list scoped unless senior/notes permission; child pickup codes expanded to 40-bit with lockout after 5 failures.
- **Error handling/ops:** malformed JSON returns `400 INVALID_JSON`; audit entries automatically carry `X-Request-Id`; auth lifecycle events are audited; `TRUST_PROXY` supported; `/health/ready` returns 503 when database is down; backup script enforces AES-256 encryption via passphrase; Grafana datasource/dashboard provisioning mounted; Kubernetes web ingress policy, numeric non-root users, seccomp/resource limits added; container builds use frozen lockfiles with `.dockerignore`; CI runs frozen install, typecheck, build, tests, and RLS verification; no-op lint script removed; mobile mojibake fixed.
- **Verification:** `pnpm typecheck`, `pnpm build`, and `pnpm test` all pass (expanded E2E suite covers DTO shapes, branch scoping, invitation flow, prayer visibility, MFA replay prevention, currency mismatches, entitlement expiry, malformed JSON).

# CHURCH CONNECT — Controlled Production Documentation

**Product:** CHURCH CONNECT (Multi-tenant Church Management & Digital Ministry Platform)  
**Initial Tenant:** HKM Ministries (configuration-driven; zero hardcoded tenant assumptions in application code)  
**Baseline Date:** 2026-12-23  
**Status:** Controlled Draft Baseline — Phase 1 Implementation Active

This register tracks every controlled engineering and compliance document and distinguishes **current implementation state** from **target product scope** and **release gates**.

## Document Register

| ID | Document | Scope | State | Approval Required |
| --- | --- | --- | --- | --- |
| DOC-00 | [README.md](./README.md) | Controlled documentation register | Draft | Product & Tech Lead |
| DOC-01 | [01-srs.md](./01-srs.md) | Software Requirements Specification | Draft | Product Owner & Church Governance |
| DOC-02 | [02-system-architecture.md](./02-system-architecture.md) | Architecture, module boundaries, ADRs | Draft | Architecture Lead |
| DOC-03 | [03-erd-data-dictionary.md](./03-erd-data-dictionary.md) | ERD, Domains A–J, constraints, RLS, retention | Draft | Data Engineering & Security |
| DOC-04 | [04-ui-ux-blueprint.md](./04-ui-ux-blueprint.md) | Design tokens, IA, screen inventory (5 apps) | Draft | Design & Product Lead |
| DOC-05 | [05-security-and-data-protection.md](./05-security-and-data-protection.md) | Threat model, RBAC/ABAC, RLS, draft DPIA | Draft | Security & Legal/Privacy |
| DOC-06 | [06-implementation-and-testing-plan.md](./06-implementation-and-testing-plan.md) | Phases 1–6, QA matrix (22 mandatory cases) | Draft | Engineering & QA Lead |
| DOC-07 | [07-api-contract.md](./07-api-contract.md) | REST `/api/v1` surface, error contract, idempotency | Draft | Backend & Mobile Leads |
| DOC-08 | [08-operations-runbook.md](./08-operations-runbook.md) | Local, container, K8s, OpenTofu, backup/restore | Draft | Operations & SRE |
| DOC-09 | [09-kenya-readiness-checklist.md](./09-kenya-readiness-checklist.md) | ODPC, Daraja, store account deletion, governance | Draft | Compliance & Finance |
| DOC-10 | [10-workspace-audit.md](./10-workspace-audit.md) | Initial audit of `D:\HKM OVERALL` and remediation | Complete | Engineering Lead |

## Implementation Status Summary ( Honest State )

| Layer / Module | Current State | Notes |
| --- | --- | --- |
| Monorepo (`pnpm` + Turborepo) | Active — Phase 1–5 | Shared config, types, validation, design system, permissions, auth, api-client, UI |
| Database Schema (Domains A–J) | Active — Verified | Migrations `0001`–`0004` (`worship_plans`, `worship_plan_items`, `platform_invoices`), composite tenant FKs, fail-closed `FORCE ROW LEVEL SECURITY`, ledger & audit triggers |
| Backend API (`apps/api` — NestJS) | Active — Verified HTTP E2E | Phases 1–5 core modules: auth/MFA/tenant switching, entitlements, onboarding/invoices/metadata export, members + import dedup, visitors/follow-ups, attendance + offline idempotency, ministries/groups, events/waitlist/tickets, volunteers/conflict check, double-entry ledger/reversals/expenses, prayer/pastoral/welfare/safeguarding encryption, reading plans, discipleship courses/lessons/progress, worship planning, full-text sermon search, media upload planning, notifications, campaigns, automation dry-run, AI adapter (`503 PENDING_CONFIGURATION`) |
| Public Website (`apps/web` — Next.js) | Active — Built | Tenant-branded homepage, ministries, events, visitor registration, prayer submission, giving info, account deletion request page |
| Admin Portal (`apps/admin` — Next.js) | Active — Built | Operations, finance/ledger, sermons/announcements, reading plans, discipleship courses, worship plans, automation rule simulator, subscription invoices (separate from giving), DSRs, branding & branches |
| Pastor Portal (`apps/pastor` — Next.js) | Active — Built | Leadership overview, attendance chart, follow-ups, prayer status updates, branches, explicit confidentiality boundaries |
| Platform Console (`apps/platform-console` — Next.js) | Active — Built | Tenant onboarding, plan upgrades, commercial invoices (separate from donations), metadata export (excludes confidential records), suspend/reactivate, audit logs, health view |
| Member Mobile App (`apps/mobile` — Expo) | Active Foundation — Typechecked | `MobileProvider` tenant context with session restoration & token refresh, 5-tab navigation: live branded Home, searchable Word (sermons + reading plans), Connect (events + prayer), Give (funds + pending Daraja state), More (church switcher, sign-in, deletion request), `SecureStore`, `SQLite` offline queue & sync |
| M-Pesa Daraja Integration | Adapter ready — **Pending credentials** | STK Push returns explicit `503 PENDING_CONFIGURATION` when disabled; verified idempotent callback endpoint tested end-to-end |
| Keycloak OIDC / MFA | Config + verifier ready — **Pending container start** | Realm manifest provided; local scrypt+JWT+TOTP auth verified end-to-end |
| Valkey + BullMQ | Config + queue interface ready — **Pending container start** | `compose.yaml` provisions Valkey; `QUEUE_ENABLED=false` locally until Valkey runs |
| SeaweedFS S3 Storage | Adapter ready — **Pending container start** | S3-compatible client abstraction; `compose.yaml` provisions SeaweedFS |
| SMS / WhatsApp / SMTP / AI | Disabled — **Pending configuration** | Abstracted provider interfaces; no live external calls until configured |
| Native Android / iOS store binaries | Not built in this environment | Requires Android SDK / Xcode build hosts and store developer accounts |

> **Release Gate Notice:** No module listed as scaffolded or pending configuration is approved for live church member or financial data processing until every gate in [09-kenya-readiness-checklist.md](./09-kenya-readiness-checklist.md) and [06-implementation-and-testing-plan.md](./06-implementation-and-testing-plan.md) has recorded evidence.

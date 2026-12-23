# 02 — System Architecture & Decisions

**Document ID:** DOC-02  
**Architecture Style:** Modular monolith backend, independently deployable frontends, API-first, shared-schema multi-tenant PostgreSQL with row-level security.

## 1. High-Level Topology

```mermaid
flowchart TB
  subgraph Clients["Connected Applications"]
    WEB["apps/web (Next.js Public Website)"]
    ADMIN["apps/admin (Next.js Admin Portal)"]
    PASTOR["apps/pastor (Next.js Pastor Portal)"]
    PLATFORM["apps/platform-console (Next.js SaaS Console)"]
    MOBILE["apps/mobile (Expo React Native iOS/Android)"]
  end

  subgraph Edge["Gateway / Ingress"]
    API["apps/api (NestJS Modular Monolith + REST/OpenAPI + WebSockets)"]
  end

  subgraph Data["Core Data & Runtime Services"]
    PG[("PostgreSQL 17 (RLS + Composite Tenant FKs)")]
    VK[("Valkey 8 (Cache & BullMQ Queues)")]
    S3[("SeaweedFS (S3-compatible Object Storage)")]
    KC["Keycloak (OIDC / MFA / Identity)"]
  end

  subgraph Obs["Observability"]
    OTEL["OpenTelemetry Collector"]
    PROM["Prometheus"]
    GRAF["Grafana"]
  end

  WEB --> API
  ADMIN --> API
  PASTOR --> API
  PLATFORM --> API
  MOBILE --> API

  API --> PG
  API --> VK
  API --> S3
  API --> KC
  API --> OTEL
  OTEL --> PROM
  PROM --> GRAF
```

## 2. Monorepo Layout

```text
.
├── apps/
│   ├── api/                 # NestJS backend API (port 4000)
│   ├── web/                 # Public church website (port 3000)
│   ├── admin/               # Church administration portal (port 3001)
│   ├── pastor/              # Pastor & leadership portal (port 3002)
│   ├── platform-console/    # Platform owner SaaS console (port 3003)
│   └── mobile/              # Expo React Native member app (Android & iOS)
├── packages/
│   ├── config/              # Shared TypeScript & lint settings
│   ├── types/               # Shared domain TypeScript interfaces
│   ├── validation/          # Zod schemas, Kenya phone normalization, money helpers
│   ├── design-system/       # Tokens, tenant theme CSS variable mapper, Tailwind preset
│   ├── permissions/         # RBAC + ABAC evaluator & 17 default role definitions
│   ├── auth/                # TOTP (RFC 6238), PKCE, token & session helpers
│   ├── database/            # Drizzle schema, SQL migrations, RLS wrappers, seeds
│   ├── api-client/          # Typed REST client for web and mobile
│   └── ui/                  # Shared accessible web React UI primitives
├── infrastructure/
│   ├── container/           # OCI Containerfile & Podman/Docker compose.yaml
│   ├── keycloak/            # Realm configuration baseline
│   ├── kubernetes/          # Kustomize base manifests & network policies
│   ├── monitoring/          # Prometheus, OpenTelemetry Collector, Grafana configs
│   └── opentofu/            # Infrastructure definitions
└── docs/
    └── production/          # Controlled documentation register (DOC-00..DOC-10)
```

## 3. Multi-Tenant Isolation Model

Every request executes through four layers of enforcement:

1. **Verified Identity:** JWT/OIDC bearer token verified server-side.
2. **Derived Tenant Context:** Active `tenant_id` is resolved strictly from verified `tenant_memberships` for the authenticated user (never trusted directly from browser headers or body without membership check).
3. **Application Authorization:** `@church-connect/permissions` evaluates role permissions, branch/ministry/group scope, and explicit confidential flags (`pastoral_notes:read`, `giving_individual:read`, `safeguarding:manage`, etc.).
4. **Database Row-Level Security:** Every tenant-scoped database query runs inside a transaction that executes `SET LOCAL app.current_tenant_id = '<uuid>'` and `SET LOCAL app.current_scope = 'tenant'`, connected via a non-owner, non-superuser `app_runtime` role with `FORCE ROW LEVEL SECURITY` enabled on every tenant-owned table.

## 4. Architecture Decision Records (ADRs)

| ADR | Decision | Rationale |
| --- | --- | --- |
| ADR-001 | Modular monolith (`apps/api`) before microservices | Domain isolation via NestJS modules avoids distributed transaction and ops overhead during initial growth |
| ADR-002 | Shared-schema PostgreSQL + `tenant_id` + RLS | Cost-efficient isolation for hundreds of churches; future enterprise tenants can migrate to dedicated DBs without changing domain logic |
| ADR-003 | Double-entry immutable ledger with `NUMERIC(18,2)` | Prevents rounding drift and enforces auditability; posted entries cannot be updated or deleted, only reversed |
| ADR-004 | Separate `platform-console` from `admin` | Ensures strict RBAC and UI separation between commercial operator workflows and confidential church operations |
| ADR-005 | Shared mobile binary with in-app tenant branding | Minimizes store release overhead initially while keeping white-label builds architecturally supported |
| ADR-006 | Provider abstractions for Auth, Payments, Storage, Messaging, AI | Supports local development and self-hosted infrastructure alongside external carrier/payment APIs without vendor lock-in |
| ADR-007 | Dual-mode Auth (`local` scrypt/JWT/TOTP and `oidc` Keycloak) | Enables immediate local/test execution with zero external dependency while using Keycloak OIDC/MFA in container/production deployments |
| ADR-008 | Valkey + BullMQ for caching & background jobs | Predictable Redis-protocol queue and cache runtime with tenant-tagged job payloads |
| ADR-009 | SeaweedFS for S3-compatible object storage | Tenant-prefixed namespaces (`tenants/<tenant_id>/...`) with pre-signed access policies |
| ADR-010 | Platform configuration over hardcoded HKM values | Initial tenant HKM Ministries is seeded via controlled idempotent scripts driven by environment configuration |

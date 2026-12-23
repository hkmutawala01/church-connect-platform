# CHURCH CONNECT

Multi-tenant church management, member engagement, and digital ministry platform. **HKM Ministries** is configured as the initial tenant without hardcoding church identity into shared application logic.

## Controlled Documentation

All requirements, architecture decisions, database specifications, security/DPIA drafts, API contracts, runbooks, Kenya release gates, and workspace audit findings are maintained in [`docs/production/README.md`](docs/production/README.md).

## Monorepo Structure

- `apps/api` — Unified NestJS REST + OpenAPI backend (`:4000`)
- `apps/web` — Public CMS-driven church website (`:3000`)
- `apps/admin` — Church administration portal (`:3001`)
- `apps/pastor` — Pastor & leadership portal (`:3002`)
- `apps/platform-console` — Platform operator console (`:3003`)
- `apps/mobile` — React Native + Expo member application (Android & iOS)
- `packages/*` — Shared config, types, validation, design tokens, permissions, auth utilities, database schema/migrations/RLS helpers, API client, and web UI library
- `infrastructure/*` — OCI containers, compose stack, Keycloak realm baseline, Kubernetes manifests, OpenTofu definitions, and observability configs

## Quick Start

```sh
cp .env.example .env
pnpm install
docker compose -f infrastructure/container/compose.yaml up -d
pnpm db:migrate
pnpm db:bootstrap-runtime
pnpm db:seed
pnpm db:verify-rls
pnpm build
pnpm dev
```

For Podman environments, replace `docker compose` with `podman compose`.

## Key Commands

| Command | Purpose |
| --- | --- |
| `pnpm build` | Build all packages and applications |
| `pnpm typecheck` | Run TypeScript typechecking across the workspace |
| `pnpm test` | Run automated unit and integration tests |
| `pnpm db:migrate` | Apply versioned SQL migrations |
| `pnpm db:bootstrap-runtime` | Create/verify the non-owner NOBYPASSRLS runtime login role referenced by `DATABASE_URL` |
| `pnpm db:seed` | Seed platform plans, permissions, role templates, and HKM tenant config (prints owner invite token when no bootstrap password is set) |
| `pnpm db:verify-rls` | Verify PostgreSQL row-level security isolation and ledger triggers |

## External Integration State

Safaricom Daraja (M-Pesa), SMTP, SMS, WhatsApp Business, and optional AI endpoints are abstracted behind provider interfaces and remain disabled (`pending configuration`) until authorized credentials are supplied.

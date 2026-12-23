# 08 — Operations Runbook

**Document ID:** DOC-08

## 1. Local Development

1. Copy `.env.example` to `.env` and populate non-placeholder secrets.
2. Start core backing services using either Podman Compose or Docker Compose:
   ```sh
   docker compose -f infrastructure/container/compose.yaml up -d
   # or
   podman compose -f infrastructure/container/compose.yaml up -d
   ```
3. Install dependencies and run migrations + controlled initial seed:
   ```sh
   pnpm install
   pnpm db:migrate
   pnpm db:seed
   ```
4. Verify PostgreSQL row-level security isolation and accounting triggers:
   ```sh
   pnpm db:verify-rls
   ```
5. Build and run all applications:
   ```sh
   pnpm build
   pnpm dev
   ```

Default local ports:
- `apps/api`: `http://localhost:4000` (OpenAPI: `/api/docs`, metrics: `/metrics`)
- `apps/web`: `http://localhost:3000`
- `apps/admin`: `http://localhost:3001`
- `apps/pastor`: `http://localhost:3002`
- `apps/platform-console`: `http://localhost:3003`

## 2. Production Deployment Architecture

- Container images built from `infrastructure/container/Containerfile.api` (reproducible `--frozen-lockfile`) and `infrastructure/container/Containerfile.web` (`--build-arg APP_NAME=<web|admin|pastor|platform-console>`), all multi-stage non-root runtime users.
- CI pipeline defined in `.woodpecker.yml` (install, typecheck, test, RLS verification, build).
- Cluster orchestration manifests under `infrastructure/kubernetes/` (`kustomization.yaml`, `api.yaml`, `web-apps.yaml`, `network-policy.yaml`).
- Infrastructure provisioning templates under `infrastructure/opentofu/`.
- Observability stack under `infrastructure/monitoring/` (`prometheus.yml`, `otel-collector.yaml`, `grafana-dashboard.json`).
- Automated backup and restore script at `infrastructure/scripts/backup-and-verify.sh`.

### Production-Mode Smoke Test Checklist
Executed against real PostgreSQL 18 using a non-owner runtime login role (`NOSUPERUSER NOBYPASSRLS IN ROLE app_runtime`) with `NODE_ENV=production`:
- `GET /health/live` -> `200` with `X-Request-Id` correlation header
- `GET /health/ready` -> `200` (`database: "up"`)
- `GET /metrics` -> `200` (`church_connect_*` Prometheus series)
- `GET /api/docs/` -> `200` (OpenAPI documentation UI)
- `GET /api/v1/public/hkm-ministries/site` -> `200` (tenant branding + funds + `mpesa: "pending_configuration"`)
- Unauthenticated `GET /api/v1/members` and `POST /api/v1/payments/mpesa/callback` -> `401`

## 3. Backup & Restoration Drill Procedure

1. Daily encrypted `pg_dump --format=custom` snapshot written to isolated off-site S3-compatible bucket with lifecycle retention.
2. Weekly automated restore into an ephemeral PostgreSQL instance, followed by:
   - Row count comparison across key domains (`tenants`, `members`, `journal_entries`, `audit_logs`).
   - Execution of `pnpm db:verify-rls` to verify policies remain active after restore.
   - Verification of balanced trial balance (`SUM(debit) = SUM(credit)`).
3. Record restoration duration (RTO), data point timestamp (RPO), operator, and checksum in release logs.

## 4. Incident Response Checklist

1. Triage severity (S1 data exposure/financial integrity, S2 outage, S3 degraded integration).
2. Preserve logs and audit records; never truncate `audit_logs`.
3. Rotate compromised credentials/JWT signing secrets/API keys immediately.
4. For suspected cross-tenant leakage: freeze offending route, verify `app_runtime` role privileges (`rolsuper = false`, `rolbypassrls = false`), inspect `SET LOCAL app.current_tenant_id` middleware.
5. Notify governance and legal/privacy counsel if personal data breach thresholds are met.
6. Produce post-incident review with regression test added before closing.

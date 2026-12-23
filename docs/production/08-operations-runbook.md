# 08 — Operations Runbook

**Document ID:** DOC-08

## 1. Local Development

1. Copy `.env.example` to `.env` and replace **all** secret placeholders (production rejects `replace-with`/`change-me`/`dev-only` values).
2. Start core backing services using either Podman Compose or Docker Compose:
   ```sh
   docker compose -f infrastructure/container/compose.yaml up -d
   # or
   podman compose -f infrastructure/container/compose.yaml up -d
   ```
3. Install dependencies and run migrations + runtime-role bootstrap + controlled initial seed:
   ```sh
   pnpm install
   pnpm db:migrate
   pnpm db:bootstrap-runtime
   pnpm db:seed
   ```
   `db:bootstrap-runtime` creates/verifies the `LOGIN NOSUPERUSER NOBYPASSRLS` runtime role referenced by `DATABASE_URL` and grants it `app_runtime`. `db:seed` prints a single-use owner invite token (7-day expiry) when `INITIAL_ADMIN_BOOTSTRAP_PASSWORD` is not set; redeem it via `POST /api/v1/auth/accept-invite`.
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

- Container images built from `infrastructure/container/Containerfile.api` (reproducible `--frozen-lockfile`) and `infrastructure/container/Containerfile.web` (`--build-arg APP_NAME=<web|admin|pastor|platform-console>`, also frozen lockfile), all multi-stage non-root numeric (`1000:1000`) runtime users; `.dockerignore` excludes `node_modules`, `.next`, `dist`, and `.env`.
- CI pipeline defined in `.woodpecker.yml` (frozen install, typecheck + build, test + RLS verification).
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

1. Daily `pg_dump --format=custom` snapshot encrypted with `openssl enc -aes-256-cbc -pbkdf2` using `BACKUP_ENCRYPTION_PASSPHRASE` (the script refuses plaintext output unless `ALLOW_PLAINTEXT_BACKUP=true` is explicitly set for a local drill), written to an isolated off-site S3-compatible bucket with lifecycle retention.
2. Weekly automated restore into an ephemeral PostgreSQL instance, followed by:
   - Row count comparison across key domains (`tenants`, `members`, `journal_entries`, `audit_logs`).
   - Verification of balanced trial balance (`SUM(debit) = SUM(credit)`) and a fresh `pnpm db:verify-rls` run against the restored migration baseline.
3. Record restoration duration (RTO), data point timestamp (RPO), operator, and checksum in release logs.

## 4. Incident Response Checklist

1. Triage severity (S1 data exposure/financial integrity, S2 outage, S3 degraded integration).
2. Preserve logs and audit records; never truncate `audit_logs`.
3. Rotate compromised credentials/JWT signing secrets/API keys immediately.
4. For suspected cross-tenant leakage: freeze offending route, verify `app_runtime` role privileges (`rolsuper = false`, `rolbypassrls = false`), inspect `SET LOCAL app.current_tenant_id` middleware.
5. Notify governance and legal/privacy counsel if personal data breach thresholds are met.
6. Produce post-incident review with regression test added before closing.

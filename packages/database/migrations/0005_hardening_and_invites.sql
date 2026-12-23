-- CHURCH CONNECT — 0005_hardening_and_invites.sql
-- Hardening migration covering:
-- 1. Composite FK corrected SET NULL semantics (only nullable column cleared)
-- 2. Invitation tokens, TOTP replay protection, and child pickup throttling columns
-- 3. Fail-closed RLS on remaining tenant-bearing tables
-- 4. Narrowed runtime-role grants (least privilege)

-- 1. Composite FK: only clear event_id (tenant_id is NOT NULL)
ALTER TABLE volunteer_shifts DROP CONSTRAINT IF EXISTS volunteer_shifts_tenant_id_event_id_fkey;
ALTER TABLE volunteer_shifts
  ADD CONSTRAINT volunteer_shifts_tenant_id_event_id_fkey
  FOREIGN KEY (tenant_id, event_id) REFERENCES events(tenant_id, id) ON DELETE SET NULL (event_id);

-- 2. Auth & safeguarding hardening columns
ALTER TABLE users ADD COLUMN IF NOT EXISTS invite_token_hash TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS invite_expires_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_last_totp_step BIGINT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_invite_token_hash ON users(invite_token_hash) WHERE invite_token_hash IS NOT NULL;

ALTER TABLE child_checkins ADD COLUMN IF NOT EXISTS failed_pickup_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE child_checkins ADD COLUMN IF NOT EXISTS pickup_locked_until TIMESTAMPTZ;

-- 3. RLS for remaining tenant-bearing / related tables
ALTER TABLE device_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE device_tokens FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON device_tokens;
CREATE POLICY tenant_isolation ON device_tokens
  USING (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id())
  WITH CHECK (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id());

ALTER TABLE payment_callbacks ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_callbacks FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON payment_callbacks;
DROP POLICY IF EXISTS payment_callbacks_isolation ON payment_callbacks;
CREATE POLICY payment_callbacks_isolation ON payment_callbacks
  USING (
    (app_current_scope() = 'provider' AND tenant_id IS NULL)
    OR (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id())
  )
  WITH CHECK (
    (app_current_scope() = 'provider' AND tenant_id IS NULL)
    OR (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id())
  );

ALTER TABLE webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON webhook_events;
DROP POLICY IF EXISTS webhook_events_isolation ON webhook_events;
CREATE POLICY webhook_events_isolation ON webhook_events
  USING (
    (app_current_scope() = 'provider' AND tenant_id IS NULL)
    OR (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id())
  )
  WITH CHECK (
    (app_current_scope() = 'provider' AND tenant_id IS NULL)
    OR (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id())
  );

-- Roles: system roles (tenant_id IS NULL) are globally readable metadata; tenant-defined roles stay tenant-scoped.
ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON roles;
DROP POLICY IF EXISTS roles_select ON roles;
DROP POLICY IF EXISTS roles_insert ON roles;
DROP POLICY IF EXISTS roles_update ON roles;
DROP POLICY IF EXISTS roles_delete ON roles;
CREATE POLICY roles_select ON roles
  FOR SELECT
  USING (
    tenant_id IS NULL
    OR (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id())
    OR (
      app_current_scope() = 'auth_lookup'
      AND EXISTS (
        SELECT 1 FROM tenant_memberships tm
        WHERE tm.role_id = roles.id AND tm.user_id = app_current_user_id()
      )
    )
  );
CREATE POLICY roles_insert ON roles
  FOR INSERT
  WITH CHECK (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id());
CREATE POLICY roles_update ON roles
  FOR UPDATE
  USING (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id())
  WITH CHECK (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id());
CREATE POLICY roles_delete ON roles
  FOR DELETE
  USING (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id());

-- audit_log_events inherits visibility strictly from its parent audit_logs row (which is already RLS protected)
ALTER TABLE audit_log_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON audit_log_events;
DROP POLICY IF EXISTS audit_log_events_isolation ON audit_log_events;
CREATE POLICY audit_log_events_isolation ON audit_log_events
  USING (EXISTS (SELECT 1 FROM audit_logs a WHERE a.id = audit_log_id))
  WITH CHECK (EXISTS (SELECT 1 FROM audit_logs a WHERE a.id = audit_log_id));

-- 4. Narrow runtime-role grants
REVOKE ALL ON schema_migrations FROM app_runtime;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON subscription_plans, permissions, role_permissions, platform_users, roles FROM app_runtime;
REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM app_runtime;
GRANT SELECT ON subscription_plans, permissions, role_permissions, roles TO app_runtime;

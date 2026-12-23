-- CHURCH CONNECT — 0003_auth_and_platform_rls_policies.sql
-- Adds narrowly scoped read policies so authentication lookup and platform console
-- commercial metadata queries work cleanly under FORCE ROW LEVEL SECURITY without
-- granting cross-user or confidential church record access.

-- Helper for auth membership lookup (strictly scoped to one verified user ID)
CREATE OR REPLACE FUNCTION app_current_user_id() RETURNS UUID
LANGUAGE SQL STABLE AS $$
  SELECT NULLIF(current_setting('app.current_user_id', true), '')::uuid
$$;

-- tenant_memberships: full CRUD in tenant scope; SELECT-only in auth_lookup scope for the exact user_id
DROP POLICY IF EXISTS tenant_isolation ON tenant_memberships;
DROP POLICY IF EXISTS tenant_memberships_select ON tenant_memberships;
DROP POLICY IF EXISTS tenant_memberships_modify ON tenant_memberships;

CREATE POLICY tenant_memberships_select ON tenant_memberships
  FOR SELECT
  USING (
    (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id())
    OR (app_current_scope() = 'auth_lookup' AND user_id = app_current_user_id())
  );

CREATE POLICY tenant_memberships_insert ON tenant_memberships
  FOR INSERT
  WITH CHECK (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id());

CREATE POLICY tenant_memberships_update ON tenant_memberships
  FOR UPDATE
  USING (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id())
  WITH CHECK (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id());

CREATE POLICY tenant_memberships_delete ON tenant_memberships
  FOR DELETE
  USING (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id());

-- tenant_branding: non-confidential visual identity; SELECT allowed in platform scope for tenant directory
DROP POLICY IF EXISTS tenant_isolation ON tenant_branding;
DROP POLICY IF EXISTS tenant_branding_select ON tenant_branding;

CREATE POLICY tenant_branding_select ON tenant_branding
  FOR SELECT
  USING (
    (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id())
    OR (app_current_scope() = 'platform')
  );

CREATE POLICY tenant_branding_insert ON tenant_branding
  FOR INSERT
  WITH CHECK (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id());

CREATE POLICY tenant_branding_update ON tenant_branding
  FOR UPDATE
  USING (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id())
  WITH CHECK (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id());

CREATE POLICY tenant_branding_delete ON tenant_branding
  FOR DELETE
  USING (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id());

-- tenant_subscriptions: commercial lifecycle metadata; SELECT/INSERT/UPDATE allowed in platform scope
DROP POLICY IF EXISTS tenant_isolation ON tenant_subscriptions;
DROP POLICY IF EXISTS tenant_subscriptions_select ON tenant_subscriptions;

CREATE POLICY tenant_subscriptions_select ON tenant_subscriptions
  FOR SELECT
  USING (
    (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id())
    OR (app_current_scope() = 'platform')
  );

CREATE POLICY tenant_subscriptions_insert ON tenant_subscriptions
  FOR INSERT
  WITH CHECK (
    (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id())
    OR (app_current_scope() = 'platform')
  );

CREATE POLICY tenant_subscriptions_update ON tenant_subscriptions
  FOR UPDATE
  USING (
    (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id())
    OR (app_current_scope() = 'platform')
  )
  WITH CHECK (
    (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id())
    OR (app_current_scope() = 'platform')
  );

CREATE POLICY tenant_subscriptions_delete ON tenant_subscriptions
  FOR DELETE
  USING (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id());

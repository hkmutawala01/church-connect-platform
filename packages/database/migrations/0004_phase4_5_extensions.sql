-- CHURCH CONNECT — 0004_phase4_5_extensions.sql
-- Adds worship planning tables and commercial SaaS subscription invoices
-- (strictly separated from church internal tithes, offerings, and donations).

CREATE TABLE IF NOT EXISTS worship_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  branch_id UUID,
  title TEXT NOT NULL,
  service_date DATE NOT NULL,
  leader_member_id UUID,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ready', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id),
  FOREIGN KEY (tenant_id, leader_member_id) REFERENCES members(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS worship_plan_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plan_id UUID NOT NULL,
  position INTEGER NOT NULL DEFAULT 1,
  item_type TEXT NOT NULL CHECK (item_type IN ('song', 'scripture', 'prayer', 'sermon', 'announcement', 'offering', 'other')),
  title TEXT NOT NULL,
  duration_minutes INTEGER CHECK (duration_minutes IS NULL OR duration_minutes > 0),
  musical_key TEXT,
  assigned_member_id UUID,
  FOREIGN KEY (tenant_id, plan_id) REFERENCES worship_plans(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, assigned_member_id) REFERENCES members(tenant_id, id)
);

-- Commercial SaaS platform billing invoices — NEVER mixed with church donations/funds
CREATE TABLE IF NOT EXISTS platform_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plan_id UUID NOT NULL REFERENCES subscription_plans(id),
  invoice_number TEXT NOT NULL UNIQUE,
  amount NUMERIC(18,2) NOT NULL CHECK (amount >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'KES',
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('draft', 'issued', 'paid', 'overdue', 'void')),
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (period_end >= period_start)
);

-- Apply privileges for restricted runtime role
GRANT SELECT, INSERT, UPDATE, DELETE ON worship_plans, worship_plan_items, platform_invoices TO app_runtime;

-- Tenant-scoped FORCE ROW LEVEL SECURITY on worship tables
ALTER TABLE worship_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE worship_plans FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON worship_plans;
CREATE POLICY tenant_isolation ON worship_plans
  USING (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id())
  WITH CHECK (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id());

ALTER TABLE worship_plan_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE worship_plan_items FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON worship_plan_items;
CREATE POLICY tenant_isolation ON worship_plan_items
  USING (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id())
  WITH CHECK (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id());

-- Commercial invoice RLS: platform scope manages lifecycle; tenant scope can READ its own invoices only
ALTER TABLE platform_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_invoices FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_invoices_select ON platform_invoices;
CREATE POLICY platform_invoices_select ON platform_invoices
  FOR SELECT
  USING (
    (app_current_scope() = 'platform')
    OR (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id())
  );

DROP POLICY IF EXISTS platform_invoices_write ON platform_invoices;
CREATE POLICY platform_invoices_insert ON platform_invoices
  FOR INSERT
  WITH CHECK (app_current_scope() = 'platform');

CREATE POLICY platform_invoices_update ON platform_invoices
  FOR UPDATE
  USING (app_current_scope() = 'platform')
  WITH CHECK (app_current_scope() = 'platform');

CREATE POLICY platform_invoices_delete ON platform_invoices
  FOR DELETE
  USING (app_current_scope() = 'platform');

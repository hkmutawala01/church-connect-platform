-- CHURCH CONNECT — 0002_rls_and_integrity_triggers.sql
-- Enforces:
-- 1. Restricted non-owner runtime role (app_runtime) with NOBYPASSRLS
-- 2. Fail-closed FORCE ROW LEVEL SECURITY across every tenant-owned table
-- 3. Balanced double-entry journal posting validation
-- 4. Immutability of posted journal entries and lines
-- 5. Append-only audit logs

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    CREATE ROLE app_runtime NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_runtime;

-- Restrict mutations on append-only audit logs at privilege level too
REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs FROM app_runtime;
REVOKE UPDATE, DELETE, TRUNCATE ON audit_log_events FROM app_runtime;

-- Helper functions for transaction-scoped tenant & platform context
CREATE OR REPLACE FUNCTION app_current_tenant_id() RETURNS UUID
LANGUAGE SQL STABLE AS $$
  SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION app_current_scope() RETURNS TEXT
LANGUAGE SQL STABLE AS $$
  SELECT COALESCE(current_setting('app.current_scope', true), '')
$$;

-- Apply fail-closed FORCE ROW LEVEL SECURITY to all tenant-owned tables
DO $$
DECLARE
  tbl TEXT;
  tenant_tables TEXT[] := ARRAY[
    'tenant_domains',
    'tenant_branding',
    'tenant_settings',
    'tenant_subscriptions',
    'branches',
    'tenant_memberships',
    'user_roles',
    'members',
    'families',
    'family_members',
    'member_consents',
    'visitor_records',
    'membership_events',
    'ministries',
    'ministry_members',
    'small_groups',
    'group_members',
    'ministry_tasks',
    'ministry_meetings',
    'group_meetings',
    'services',
    'attendance_sessions',
    'attendance_records',
    'attendance_headcounts',
    'visitor_followups',
    'followup_activities',
    'checkin_devices',
    'events',
    'event_registrations',
    'event_tickets',
    'event_checkins',
    'resources',
    'event_resources',
    'volunteers',
    'volunteer_skills',
    'volunteer_shifts',
    'volunteer_assignments',
    'funds',
    'fiscal_periods',
    'ministry_budgets',
    'accounts',
    'journal_entries',
    'journal_lines',
    'donations',
    'payment_transactions',
    'receipts',
    'pledges',
    'expense_requests',
    'expense_approvals',
    'bank_accounts',
    'bank_transactions',
    'reconciliations',
    'prayer_requests',
    'prayer_assignments',
    'pastoral_cases',
    'pastoral_case_notes',
    'pastoral_visits',
    'welfare_cases',
    'welfare_assessments',
    'welfare_disbursements',
    'media_assets',
    'sermon_series',
    'sermons',
    'sermon_series_items',
    'bible_reading_plans',
    'member_reading_progress',
    'courses',
    'course_modules',
    'lessons',
    'enrollments',
    'lesson_progress',
    'children',
    'child_guardians',
    'authorized_pickups',
    'classrooms',
    'classroom_assignments',
    'child_checkins',
    'child_checkouts',
    'safeguarding_incidents',
    'child_media_consents',
    'announcements',
    'message_campaigns',
    'message_recipients',
    'notifications',
    'automation_rules',
    'automation_runs',
    'data_subject_requests',
    'integration_connections',
    'cms_pages'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (app_current_scope() = ''tenant'' AND tenant_id = app_current_tenant_id()) WITH CHECK (app_current_scope() = ''tenant'' AND tenant_id = app_current_tenant_id());',
      tbl
    );
  END LOOP;
END
$$;

-- Audit log RLS: tenant scope sees own tenant logs; platform scope sees platform-scoped logs only
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS audit_logs_isolation ON audit_logs;
CREATE POLICY audit_logs_isolation ON audit_logs
  USING (
    (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id())
    OR (app_current_scope() = 'platform' AND scope = 'platform')
  )
  WITH CHECK (
    (app_current_scope() = 'tenant' AND tenant_id = app_current_tenant_id())
    OR (app_current_scope() = 'platform' AND scope = 'platform')
  );

-- Balanced double-entry trigger on journal_entries
CREATE OR REPLACE FUNCTION enforce_balanced_journal_entry() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
  v_debit NUMERIC(18,2);
  v_credit NUMERIC(18,2);
  v_lines INTEGER;
BEGIN
  IF NEW.status = 'posted' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'posted') THEN
    SELECT COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0), COUNT(*)
      INTO v_debit, v_credit, v_lines
      FROM journal_lines
      WHERE journal_entry_id = NEW.id AND tenant_id = NEW.tenant_id;

    IF v_lines < 2 THEN
      RAISE EXCEPTION 'Posted journal entry % must have at least two lines.', NEW.id
        USING ERRCODE = '23514';
    END IF;

    IF v_debit <= 0 OR v_debit <> v_credit THEN
      RAISE EXCEPTION 'Posted journal entry % is unbalanced (debit=%, credit=%).', NEW.id, v_debit, v_credit
        USING ERRCODE = '23514';
    END IF;

    IF NEW.posted_at IS NULL THEN
      NEW.posted_at := NOW();
    END IF;
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS trg_enforce_balanced_journal_entry ON journal_entries;
CREATE TRIGGER trg_enforce_balanced_journal_entry
  BEFORE INSERT OR UPDATE ON journal_entries
  FOR EACH ROW
  EXECUTE FUNCTION enforce_balanced_journal_entry();

-- Prevent mutating posted journal entries (allow only transitioning status posted -> reversed)
CREATE OR REPLACE FUNCTION prevent_posted_journal_mutation() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('posted', 'reversed') THEN
      RAISE EXCEPTION 'Posted or reversed journal entries are immutable and cannot be deleted.'
        USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status = 'posted' THEN
    IF NEW.status = 'reversed'
       AND NEW.reference = OLD.reference
       AND NEW.description = OLD.description
       AND NEW.currency = OLD.currency
       AND NEW.entry_date = OLD.entry_date
       AND NEW.tenant_id = OLD.tenant_id THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Posted journal entry % is immutable; create a reversal entry instead.', OLD.id
      USING ERRCODE = '42501';
  END IF;

  IF OLD.status = 'reversed' THEN
    RAISE EXCEPTION 'Reversed journal entry % is immutable.', OLD.id
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS trg_prevent_posted_journal_mutation ON journal_entries;
CREATE TRIGGER trg_prevent_posted_journal_mutation
  BEFORE UPDATE OR DELETE ON journal_entries
  FOR EACH ROW
  EXECUTE FUNCTION prevent_posted_journal_mutation();

-- Prevent altering or deleting lines belonging to posted/reversed journal entries
CREATE OR REPLACE FUNCTION prevent_posted_journal_line_mutation() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
  v_status TEXT;
  v_entry_id UUID;
BEGIN
  v_entry_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.journal_entry_id ELSE NEW.journal_entry_id END;
  SELECT status INTO v_status FROM journal_entries WHERE id = v_entry_id;
  IF v_status IN ('posted', 'reversed') THEN
    RAISE EXCEPTION 'Journal lines for posted/reversed entry % are immutable.', v_entry_id
      USING ERRCODE = '42501';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;

DROP TRIGGER IF EXISTS trg_prevent_posted_journal_line_mutation ON journal_lines;
CREATE TRIGGER trg_prevent_posted_journal_line_mutation
  BEFORE INSERT OR UPDATE OR DELETE ON journal_lines
  FOR EACH ROW
  EXECUTE FUNCTION prevent_posted_journal_line_mutation();

-- Append-only audit logs trigger
CREATE OR REPLACE FUNCTION prevent_audit_mutation() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Audit logs are append-only and cannot be modified or deleted.'
    USING ERRCODE = '42501';
END
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_mutation();

DROP TRIGGER IF EXISTS trg_audit_log_events_immutable ON audit_log_events;
CREATE TRIGGER trg_audit_log_events_immutable
  BEFORE UPDATE OR DELETE ON audit_log_events
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_mutation();

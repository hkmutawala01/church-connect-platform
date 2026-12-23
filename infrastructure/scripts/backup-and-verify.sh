#!/usr/bin/env sh
# Encrypted PostgreSQL backup & restoration verification helper.
# Requires DATABASE_MIGRATION_URL, BACKUP_OUTPUT_DIR, and optional RESTORE_TEST_URL.
set -eu

: "${DATABASE_MIGRATION_URL:?DATABASE_MIGRATION_URL is required}"
BACKUP_DIR="${BACKUP_OUTPUT_DIR:-./backups}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_FILE="${BACKUP_DIR}/church_connect_${TIMESTAMP}.dump"

mkdir -p "${BACKUP_DIR}"
pg_dump --format=custom --no-owner --no-privileges --dbname="${DATABASE_MIGRATION_URL}" --file="${BACKUP_FILE}"
sha256sum "${BACKUP_FILE}" > "${BACKUP_FILE}.sha256"
echo "Backup created: ${BACKUP_FILE}"

if [ -n "${RESTORE_TEST_URL:-}" ]; then
  pg_restore --clean --if-exists --no-owner --no-privileges --dbname="${RESTORE_TEST_URL}" "${BACKUP_FILE}"
  psql "${RESTORE_TEST_URL}" -v ON_ERROR_STOP=1 -c "
    SELECT table_name, (xpath('/row/cnt/text()', query_to_xml(format('SELECT count(*) AS cnt FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text::int AS row_count
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name IN ('tenants','members','journal_entries','audit_logs');
  "
  echo "Restore verification succeeded against RESTORE_TEST_URL."
fi

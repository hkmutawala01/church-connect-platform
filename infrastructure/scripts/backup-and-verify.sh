#!/usr/bin/env sh
# Encrypted PostgreSQL backup & restoration verification helper.
# Requires DATABASE_MIGRATION_URL, BACKUP_OUTPUT_DIR, and BACKUP_ENCRYPTION_PASSPHRASE
# (unless ALLOW_PLAINTEXT_BACKUP=true is explicitly set for local drills).
# Optional RESTORE_TEST_URL triggers a restore + row-count verification.
set -eu

: "${DATABASE_MIGRATION_URL:?DATABASE_MIGRATION_URL is required}"
if [ -z "${BACKUP_ENCRYPTION_PASSPHRASE:-}" ] && [ "${ALLOW_PLAINTEXT_BACKUP:-false}" != "true" ]; then
  echo "Refusing to write an unencrypted backup: set BACKUP_ENCRYPTION_PASSPHRASE (recommended) or ALLOW_PLAINTEXT_BACKUP=true for local drills." >&2
  exit 1
fi
BACKUP_DIR="${BACKUP_OUTPUT_DIR:-./backups}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_FILE="${BACKUP_DIR}/church_connect_${TIMESTAMP}.dump"

mkdir -p "${BACKUP_DIR}"
TMP_FILE="${BACKUP_FILE}.plain.tmp"
pg_dump --format=custom --no-owner --no-privileges --dbname="${DATABASE_MIGRATION_URL}" --file="${TMP_FILE}"

if [ -n "${BACKUP_ENCRYPTION_PASSPHRASE:-}" ]; then
  openssl enc -aes-256-cbc -salt -pbkdf2 -iter 200000 \
    -pass env:BACKUP_ENCRYPTION_PASSPHRASE \
    -in "${TMP_FILE}" -out "${BACKUP_FILE}"
  rm -f "${TMP_FILE}"
  echo "Encrypted backup created: ${BACKUP_FILE}"
else
  mv "${TMP_FILE}" "${BACKUP_FILE}"
  echo "WARNING: plaintext backup created (ALLOW_PLAINTEXT_BACKUP=true): ${BACKUP_FILE}" >&2
fi
sha256sum "${BACKUP_FILE}" > "${BACKUP_FILE}.sha256"

if [ -n "${RESTORE_TEST_URL:-}" ]; then
  RESTORE_FILE="${BACKUP_FILE}"
  if [ -n "${BACKUP_ENCRYPTION_PASSPHRASE:-}" ]; then
    RESTORE_FILE="${BACKUP_FILE}.restore.tmp"
    openssl enc -d -aes-256-cbc -salt -pbkdf2 -iter 200000 \
      -pass env:BACKUP_ENCRYPTION_PASSPHRASE \
      -in "${BACKUP_FILE}" -out "${RESTORE_FILE}"
  fi
  pg_restore --clean --if-exists --no-owner --no-privileges --dbname="${RESTORE_TEST_URL}" "${RESTORE_FILE}"
  if [ -n "${BACKUP_ENCRYPTION_PASSPHRASE:-}" ]; then
    rm -f "${RESTORE_FILE}"
  fi
  psql "${RESTORE_TEST_URL}" -v ON_ERROR_STOP=1 -c "
    SELECT table_name, (xpath('/row/cnt/text()', query_to_xml(format('SELECT count(*) AS cnt FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text::int AS row_count
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name IN ('tenants','members','journal_entries','audit_logs');
  "
  echo "Restore verification succeeded against RESTORE_TEST_URL."
fi

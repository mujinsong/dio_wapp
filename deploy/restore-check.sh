#!/bin/sh

set -eu

# Require an admin client option file (e.g. [client] with localhost socket access,
# CREATE/DROP DATABASE privileges on dio_restore_*, SELECT/INSERT/CREATE/CHECK TABLE).
# Recommend chmod 600 on the option file.
MYSQL_ADMIN_CONFIG=${MYSQL_ADMIN_CONFIG:-/etc/song-space-mysql-admin.cnf}

if [ "$#" -ne 1 ]; then
  echo "usage: $0 BACKUP.sql.gz" >&2
  exit 2
fi

backup_file=$1
checksum_file="$backup_file.sha256"

if [ ! -f "$MYSQL_ADMIN_CONFIG" ]; then
  echo "mysql admin config not found: $MYSQL_ADMIN_CONFIG" >&2
  exit 1
fi
if [ ! -f "$backup_file" ]; then
  echo "backup file not found: $backup_file" >&2
  exit 1
fi
if [ ! -f "$checksum_file" ]; then
  echo "backup checksum not found: $checksum_file" >&2
  exit 1
fi
if ! command -v mysql >/dev/null 2>&1; then
  echo "mysql client is required for restore checks" >&2
  exit 1
fi

backup_dir=$(CDPATH= cd -- "$(dirname -- "$backup_file")" && pwd)
backup_name=$(basename "$backup_file")
checksum_name=$(basename "$checksum_file")

if command -v sha256sum >/dev/null 2>&1; then
  (cd "$backup_dir" && sha256sum -c "$checksum_name")
else
  (cd "$backup_dir" && shasum -a 256 -c "$checksum_name")
fi
gzip -t "$backup_file"

restore_database="dio_restore_$(date -u +%Y%m%d%H%M%S)_$$"
created=0

mysql_admin() {
  mysql --defaults-file="$MYSQL_ADMIN_CONFIG" --protocol=socket "$@"
}

cleanup() {
  if [ "$created" -eq 1 ]; then
    mysql_admin -e "DROP DATABASE IF EXISTS \`$restore_database\`" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT HUP INT TERM

mysql_admin -e "CREATE DATABASE \`$restore_database\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci"
created=1

gzip -dc "$backup_file" | mysql_admin "$restore_database"

table_count=$(mysql_admin --batch --skip-column-names "$restore_database" -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('schema_migrations', 'agencies', 'idol_groups', 'users', 'agency_point_accounts', 'admin_members', 'staff_members', 'staff_member_audit_logs', 'identity_qr_tokens', 'point_ledgers', 'point_grant_requests', 'staff_point_daily_usages', 'point_correction_requests', 'goods', 'stock_movements', 'goods_change_requests', 'exchange_orders', 'idempotency_records')")
if [ "$table_count" -ne 18 ]; then
  echo "restore check failed: one or more core tables are missing ($table_count/18)" >&2
  exit 1
fi

schema_version=$(mysql_admin --batch --skip-column-names "$restore_database" -e "SELECT COALESCE(MAX(version), 0) FROM schema_migrations")
if [ "$schema_version" -lt 8 ]; then
  echo "restore check failed: unexpected schema version ($schema_version < 8)" >&2
  exit 1
fi

check_sql=$(mysql_admin --batch --skip-column-names "$restore_database" -e "SELECT CONCAT('CHECK TABLE ', CHAR(96), REPLACE(table_name, CHAR(96), CONCAT(CHAR(96), CHAR(96))), CHAR(96), ';') FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'")
if [ -z "$check_sql" ]; then
  echo "restore check failed: no tables found to verify" >&2
  exit 1
fi
check_out=$(printf '%s\n' "$check_sql" | mysql_admin --batch --skip-column-names "$restore_database")
if [ -z "$check_out" ]; then
  echo "restore check failed: CHECK TABLE produced no output" >&2
  exit 1
fi
printf '%s\n' "$check_out" | \
  awk -F '\t' '$3 == "error" || ($3 == "status" && $4 != "OK") { print "table check failed: " $0 > "/dev/stderr"; bad = 1 } END { exit bad + 0 }'

echo "restore check passed: $backup_name (schema version $schema_version)"

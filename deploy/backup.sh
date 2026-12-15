#!/bin/sh

set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
ENV_FILE=${ENV_FILE:-"$SCRIPT_DIR/.env.prod"}
BACKUP_DIR=${BACKUP_DIR:-"$SCRIPT_DIR/backups"}
BACKUP_RETENTION_DAYS=${BACKUP_RETENTION_DAYS:-14}

if [ ! -f "$ENV_FILE" ]; then
  echo "environment file not found: $ENV_FILE" >&2
  exit 1
fi
if ! command -v mysqldump >/dev/null 2>&1; then
  echo "mysqldump is required for host MySQL backups" >&2
  exit 1
fi

read_env() {
  key=$1
  awk -v k="$key" '
    {
      line = $0
      sub(/\r$/, "", line)
      sub(/^[[:space:]]+/, "", line)
      if (line == "" || line ~ /^#/) next
      sub(/^export[[:space:]]+/, "", line)
      eq = index(line, "=")
      if (eq <= 0) next
      lhs = substr(line, 1, eq - 1)
      sub(/^[[:space:]]+|[[:space:]]+$/, "", lhs)
      if (lhs != k) next
      val = substr(line, eq + 1)
      sub(/^[[:space:]]+|[[:space:]]+$/, "", val)
      if (length(val) >= 2) {
        q = sprintf("%c", 39)
        first = substr(val, 1, 1)
        last = substr(val, length(val), 1)
        if ((first == "\"" && last == "\"") || (first == q && last == q)) {
          val = substr(val, 2, length(val) - 2)
        }
      }
      found = val
    }
    END { print found }
  ' "$ENV_FILE"
}

MYSQL_HOST=${MYSQL_HOST:-$(read_env MYSQL_HOST)}
MYSQL_HOST=${MYSQL_HOST:-127.0.0.1}
MYSQL_PORT=${MYSQL_PORT:-$(read_env MYSQL_PORT)}
MYSQL_PORT=${MYSQL_PORT:-3306}
MYSQL_DATABASE=${MYSQL_DATABASE:-$(read_env MYSQL_DATABASE)}
MYSQL_DATABASE=${MYSQL_DATABASE:-dio_wapp}
BACKUP_MYSQL_USER=${BACKUP_MYSQL_USER:-$(read_env BACKUP_MYSQL_USER)}
MYSQL_USER=${BACKUP_MYSQL_USER:-${MYSQL_USER:-$(read_env MYSQL_USER)}}
MYSQL_USER=${MYSQL_USER:-dio_app}
BACKUP_MYSQL_PASSWORD=${BACKUP_MYSQL_PASSWORD:-$(read_env BACKUP_MYSQL_PASSWORD)}
MYSQL_PASSWORD=${BACKUP_MYSQL_PASSWORD:-${MYSQL_PASSWORD:-$(read_env MYSQL_PASSWORD)}}

if [ -z "$MYSQL_PASSWORD" ]; then
  echo "BACKUP_MYSQL_PASSWORD or MYSQL_PASSWORD is required in $ENV_FILE" >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
umask 077

timestamp=$(date -u +%Y%m%dT%H%M%SZ)
backup_file="$BACKUP_DIR/dio_wapp-$timestamp.sql.gz"
backup_name=$(basename "$backup_file")
checksum_name="$backup_name.sha256"
raw_file=$(mktemp "$BACKUP_DIR/.dio_wapp-$timestamp.XXXXXX.sql")
defaults_file=$(mktemp "$BACKUP_DIR/.dio_wapp-my.XXXXXX.cnf")
chmod 600 "$defaults_file"
escaped_password=$(printf '%s' "$MYSQL_PASSWORD" | sed 's/\\/\\\\/g; s/"/\\"/g')
printf '[client]\npassword="%s"\n' "$escaped_password" > "$defaults_file"
compressed_file="$backup_file.tmp"

cleanup() {
  rm -f "$raw_file" "$compressed_file" "$defaults_file"
}
trap cleanup EXIT HUP INT TERM

gtid_flag=
if mysqldump --help 2>/dev/null | grep -q -- '--set-gtid-purged'; then
  gtid_flag='--set-gtid-purged=OFF'
fi

mysqldump \
  --defaults-extra-file="$defaults_file" \
  --protocol=tcp -h "$MYSQL_HOST" -P "$MYSQL_PORT" -u "$MYSQL_USER" \
  --single-transaction --quick --no-tablespaces --routines --triggers $gtid_flag \
  "$MYSQL_DATABASE" \
  > "$raw_file"

if [ ! -s "$raw_file" ]; then
  echo "database backup is empty" >&2
  exit 1
fi
if ! tail -n 5 "$raw_file" | grep -q "Dump completed"; then
  echo "database backup is incomplete (missing mysqldump completion marker)" >&2
  exit 1
fi

gzip -c "$raw_file" > "$compressed_file"
gzip -t "$compressed_file"
mv "$compressed_file" "$backup_file"

if command -v sha256sum >/dev/null 2>&1; then
  (cd "$BACKUP_DIR" && sha256sum "$backup_name" > "$checksum_name")
else
  (cd "$BACKUP_DIR" && shasum -a 256 "$backup_name" > "$checksum_name")
fi

find "$BACKUP_DIR" -maxdepth 1 -type f \( -name '.dio_wapp-*.sql' -o -name '.dio_wapp-my.*.cnf' -o -name 'dio_wapp-*.sql.gz.tmp' \) -mtime +0 -delete

case "$BACKUP_RETENTION_DAYS" in
  ''|*[!0-9]*)
    ;;
  0)
    ;;
  *)
    find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'dio_wapp-*.sql.gz' -o -name 'dio_wapp-*.sql.gz.sha256' \) -mtime "+$BACKUP_RETENTION_DAYS" -delete
    ;;
esac

echo "$backup_file"

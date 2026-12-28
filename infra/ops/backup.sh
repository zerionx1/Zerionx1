#!/usr/bin/env bash
# Run hourly on a trusted backup runner. Use a read-only PG service and PGPASSFILE.
set -euo pipefail
umask 077
: "${PGSERVICE:?}" "${BACKUP_DIR:?}" "${BACKUP_AGE_RECIPIENT:?}"
[[ "$BACKUP_DIR" = /* && -d "$BACKUP_DIR" && "$BACKUP_AGE_RECIPIENT" = age1* ]]
export PGSSLMODE=verify-full
out="$BACKUP_DIR/zerion-$(date -u +%Y%m%dT%H%M%SZ).dump.age"
tmp=$(mktemp "$BACKUP_DIR/.zerion-XXXXXXXX")
trap 'rm -f "$tmp"' EXIT
pg_dump --no-password --format=custom --schema=public --schema=auth --no-owner |
  age -r "$BACKUP_AGE_RECIPIENT" >"$tmp"
test -s "$tmp"
ln "$tmp" "$out"
sha256sum "$out" >"$out.sha256"

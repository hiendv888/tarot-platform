#!/usr/bin/env bash
# Implements: NFR-OPS-003
# Backup logic DB của một môi trường bằng pg_dump (custom format), không in connection string.
#   DIRECT_URL=... scripts/db-backup.sh [thư-mục-đích]
# Khôi phục thử vào Docker local:
#   docker exec -i $(docker ps -qf name=postgres) pg_restore -U tarot -d tarot_restore --clean --no-owner < backup.dump
set -euo pipefail
URL="${DIRECT_URL:-${POSTGRES_URL_NON_POOLING:-}}"
if [ -z "$URL" ]; then
  echo "db-backup: cần DIRECT_URL hoặc POSTGRES_URL_NON_POOLING" >&2
  exit 1
fi
OUT_DIR="${1:-backups}"
mkdir -p "$OUT_DIR"
FILE="$OUT_DIR/tarot-$(date -u +%Y%m%dT%H%M%SZ).dump"
# pg_dump trong container postgres:16 để không phụ thuộc client trên máy chạy.
docker run --rm -e PGURL="$URL" postgres:16-alpine sh -c 'pg_dump --format=custom --no-owner --no-privileges "$PGURL"' > "$FILE"
echo "db-backup: đã ghi $FILE ($(wc -c < "$FILE") bytes)"

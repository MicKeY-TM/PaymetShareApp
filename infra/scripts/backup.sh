#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/opt/pymetsharing/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
mkdir -p "$BACKUP_DIR"

docker compose exec -T postgres pg_dump -U "${POSTGRES_USER:-pymet_user}" "${POSTGRES_DB:-pymet_sharing}" | gzip > "${BACKUP_DIR}/pymet_${TIMESTAMP}.sql.gz"
find "$BACKUP_DIR" -name "pymet_*.sql.gz" -mtime +"$RETENTION_DAYS" -delete
echo "Backup created: ${BACKUP_DIR}/pymet_${TIMESTAMP}.sql.gz"

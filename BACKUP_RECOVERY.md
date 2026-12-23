# PymetSharing Backup & Disaster Recovery

## Logical Snapshots (Admin UI)
1. Open `/admin/backups` (or `/admin/database`) as `SUPER_ADMIN` or `SYSTEM_ADMIN`.
2. Click **Create Verified Snapshot** (`POST /api/v1/admin/backups`).
3. The backend exports a logical JSON snapshot, computes a SHA-256 checksum (`checksumSha256`), records file size and status in `BackupRecord`, and logs the action in `PlatformAuditLog`.

## Host-Level PostgreSQL Backup & Restore (Oracle VM)
- Automated / manual PostgreSQL dump:
  ```bash
  docker compose exec -T postgres pg_dump -U pymet pymetsharing > backup_$(date +%F_%H%M).sql
  ```
- Restore from SQL dump (requires maintenance window and Super Admin approval):
  ```bash
  cat backup_YYYY-MM-DD_HHMM.sql | docker compose exec -T postgres psql -U pymet pymetsharing
  ```

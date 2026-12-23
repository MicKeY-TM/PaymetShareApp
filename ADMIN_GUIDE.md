# PymetSharing Enterprise Super Admin Guide

## Overview
The Enterprise Super Admin Control Center provides centralized governance, telemetry, user/group administration, SMTP configuration, database snapshots, and read-only financial oversight at `/admin/*` (with `/moni-mickey-krishna-admin` preserved as a direct alias).

## Admin Routes
- `/admin/dashboard` — Executive KPIs (users, groups, expenses, settlements, RAM/CPU, PostgreSQL latency, API traffic, SMTP status).
- `/admin/users` — Paginated user directory, status suspension/activation, and RBAC role assignment.
- `/admin/groups` — Platform-wide group directory, member/expense counts, and archive/restore controls.
- `/admin/invitations` — Masked invitation prefix listing (`codePrefix••••`), usage counters, expiration, and revocation.
- `/admin/analytics` — Time-filtered (`1h`, `24h`, `7d`, `30d`, `90d`) registrations, expense/settlement trends, currency & category breakdown, CSV export.
- `/admin/monitoring` — Real-time host CPU, memory, disk, Node heap, HTTP 4xx/5xx, latency, and PostgreSQL query latency.
- `/admin/database` — PostgreSQL connection pool stats, database size, and per-table size/row estimates.
- `/admin/backups` — Verified logical JSON snapshot creation with SHA-256 checksums and history.
- `/admin/email-settings` — SMTP server configuration, test email dispatch, and delivery logs.
- `/admin/security` — 24h failed login, lockout, and rate-limit counters plus recent `SecurityEvent` feed.
- `/admin/notifications` — Bilingual (English & Bengali) system announcements.
- `/admin/audit-logs` — Tamper-evident `PlatformAuditLog` viewer and CSV export.
- `/admin/financial-monitoring` — Read-only platform expense/settlement totals and top group volume.
- `/admin/settings` — Global application settings (`appName`, `defaultCurrency`, `defaultLanguage`, `maintenanceMode`).
- `/admin/system` — Runtime environment, OS architecture, IST server time, and uptime.

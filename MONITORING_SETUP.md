# PymetSharing Lightweight Server Monitoring Setup

## Architecture for 1 GB RAM Oracle Cloud VMs
Instead of running heavyweight external containers (such as Prometheus + Grafana) that can exhaust a 1 GB RAM VM, PymetSharing collects live telemetry directly inside the NestJS backend:

- **HTTP Telemetry (`TrafficMiddleware`)**: Tracks `totalRequests`, `requestsLastMinute`, `error4xxCount`, `error5xxCount`, and `avgLatencyMs` in-memory with a rolling 60-second window.
- **OS & Runtime Metrics (`AdminService.getSystemHealthSummary`)**: Reads Node `os` CPU load averages, core count, RAM utilization (`totalRamMb`, `usedRamMb`, `ramUsedPercent`), Node heap usage, and disk capacity (`df -k`).
- **Database Probe**: Executes a lightweight `SELECT 1` probe to measure live PostgreSQL query latency (`dbLatencyMs`) and queries `pg_stat_activity` for active/max connections.

## Viewing Metrics
Navigate to `/admin/monitoring` or `/admin/dashboard` as an authenticated administrator.

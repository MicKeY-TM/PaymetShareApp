# PymetSharing Admin Security & RBAC

## Role-Based Access Control (RBAC)
All `/api/v1/admin/*` endpoints are protected server-side by `JwtAuthGuard` and `AdminPermissionGuard` (`@RequireAdminPermission(...)`).

| Role | Key Permissions |
| --- | --- |
| `SUPER_ADMIN` | Full access including `roles.assign`, `database.restore`, `settings.update` |
| `SYSTEM_ADMIN` | `users.read`, `groups.read`, `analytics.read`, `monitoring.read`, `database.backup`, `email.configure`, `security.manage`, `settings.update`, `audit.read`, `announcements.manage` |
| `SUPPORT_ADMIN` | `users.read`, `users.update`, `users.suspend`, `groups.read`, `invitations.manage`, `audit.read` |
| `FINANCE_AUDITOR` | Read-only `users.read`, `groups.read`, `analytics.read`, `audit.read` |
| `MODERATOR` | `users.read`, `users.suspend`, `groups.read`, `groups.manage`, `audit.read` |

## TOTP MFA & Re-Authentication
- **RFC 6238 TOTP MFA**: Super Admins can generate a Base32 secret (`POST /api/v1/admin/mfa/setup`) and enable 6-digit TOTP verification (`POST /api/v1/admin/mfa/enable`).
- **Recent Re-Authentication**: Sensitive operations (`PATCH /api/v1/admin/users/:userId/role`, `PUT /api/v1/admin/settings`) require a verified re-authentication timestamp (`lastReauthAt` within 15 minutes via `POST /api/v1/admin/reauth`).

## Secret Handling
- SMTP passwords and user password hashes are never returned in API responses.
- Invitation codes are stored as hashes; admin tables only display masked `codePrefix`.
- Financial records cannot be silently modified or deleted from `/admin/financial-monitoring`.

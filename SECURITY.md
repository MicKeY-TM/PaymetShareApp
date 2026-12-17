# Security Architecture & Testing Checklist

## 1. Security Controls (OWASP ASVS & Top 10)
- **Password Hashing**: Argon2id (`argon2`) with per-user salts. Plaintext passwords are never stored or logged.
- **Session Management**: Short-lived access tokens + opaque refresh tokens hashed with SHA-256 in `UserSession`, supporting per-device and global revocation.
- **Local Testing Mode Guard**: `ENABLE_LOCAL_TEST_AUTH=true` is rejected at startup if `NODE_ENV=production`.
- **Input Validation & Injection Defense**: Global NestJS `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`) + Prisma parameterized queries.
- **Security Headers & Rate Limiting**: `helmet`, strict CORS, and `@nestjs/throttler` rate limiting on auth and write endpoints.
- **Concurrency & Replay Protection**: `idempotencyKey` uniqueness and optimistic locking (`version`) on expenses and settlements.
- **File Uploads**: Server-side MIME + magic-byte verification, size caps, randomized UUID filenames stored outside public webroot.

## 2. Security Testing Checklist
- [ ] Verify `NODE_ENV=production` refuses to boot if `ENABLE_LOCAL_TEST_AUTH=true`.
- [ ] Verify brute-force login rate limiting locks/throttles repeated failures.
- [ ] Verify IDOR isolation: User A cannot read/modify User B's personal finance or non-member group data.
- [ ] Verify non-creditor cannot approve a settlement (`403 Forbidden`).
- [ ] Verify duplicate/concurrent settlement approval requests cannot double-post ledger entries.
- [ ] Verify WebSocket connections reject unauthenticated or non-member group subscriptions.
- [ ] Verify XSS payloads in expense titles/notes are escaped and blocked by CSP.
- [ ] Verify PostgreSQL port `5432` is never exposed publicly in production `docker-compose.yml`.

> Note: No system is completely attack-proof. All controls must be continuously verified via automated tests and dependency audits (`npm audit`).

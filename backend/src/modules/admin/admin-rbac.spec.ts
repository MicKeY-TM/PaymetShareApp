import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHmac } from 'node:crypto';
import { AdminPermissionGuard } from './admin-permission.guard';
import {
  ADMIN_ROLE_PERMISSIONS,
  decryptAdminSessionCookie,
  encryptAdminSessionCookie,
  generateBase32Secret,
  hasAdminPermission,
  verifyTotp,
} from './admin-rbac';

describe('Admin RBAC & TOTP', () => {
  it('grants SUPER_ADMIN all permissions and restricts FINANCE_AUDITOR / SUPPORT_ADMIN', () => {
    expect(ADMIN_ROLE_PERMISSIONS.SUPER_ADMIN).toContain('roles.assign');
    expect(ADMIN_ROLE_PERMISSIONS.SUPER_ADMIN).toContain('database.restore');
    expect(hasAdminPermission('SUPER_ADMIN', 'settings.update')).toBe(true);

    expect(hasAdminPermission('FINANCE_AUDITOR', 'analytics.read')).toBe(true);
    expect(hasAdminPermission('FINANCE_AUDITOR', 'users.suspend')).toBe(false);
    expect(hasAdminPermission('FINANCE_AUDITOR', 'settings.update')).toBe(false);

    expect(hasAdminPermission('SUPPORT_ADMIN', 'users.suspend')).toBe(true);
    expect(hasAdminPermission('SUPPORT_ADMIN', 'email.configure')).toBe(false);
    expect(hasAdminPermission(null, 'users.read')).toBe(false);
  });

  it('generates a valid Base32 secret and verifies current RFC 6238 TOTP code', () => {
    const secret = generateBase32Secret(20);
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);

    // Decode base32 manually to compute current 6-digit TOTP
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let bits = 0;
    let value = 0;
    const bytes: number[] = [];
    for (const ch of secret) {
      value = (value << 5) | alphabet.indexOf(ch);
      bits += 5;
      if (bits >= 8) {
        bytes.push((value >>> (bits - 8)) & 255);
        bits -= 8;
      }
    }
    const step = Math.floor(Date.now() / 1000 / 30);
    const msg = Buffer.alloc(8);
    msg.writeBigUInt64BE(BigInt(step));
    const hmac = createHmac('sha1', Buffer.from(bytes)).update(msg).digest();
    const pos = hmac[hmac.length - 1] & 0x0f;
    const bin =
      ((hmac[pos] & 0x7f) << 24) |
      ((hmac[pos + 1] & 0xff) << 16) |
      ((hmac[pos + 2] & 0xff) << 8) |
      (hmac[pos + 3] & 0xff);
    const otp = String(bin % 1_000_000).padStart(6, '0');

    expect(verifyTotp(secret, otp)).toBe(true);
    expect(verifyTotp(secret, '000000')).toBe(otp === '000000');
    expect(verifyTotp(secret, 'invalid')).toBe(false);
  });

  describe('AdminPermissionGuard', () => {
    const mockContext = (user?: { userId: string; platformRole: string }): ExecutionContext =>
      ({
        switchToHttp: () => ({
          getRequest: () => ({ user }),
        }),
        getHandler: () => ({}),
        getClass: () => ({}),
      }) as unknown as ExecutionContext;

    it('rejects non-platform-admin users with ForbiddenException', async () => {
      const reflector = new Reflector();
      const prisma = { user: { findUnique: jest.fn() } } as never;
      const guard = new AdminPermissionGuard(reflector, prisma);

      await expect(
        guard.canActivate(mockContext({ userId: 'u1', platformRole: 'USER' })),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects suspended admin or missing permission', async () => {
      const reflector = {
        getAllAndOverride: jest.fn().mockReturnValue('settings.update'),
      } as unknown as Reflector;
      const prisma = {
        user: {
          findUnique: jest.fn().mockResolvedValue({
            platformRole: 'PLATFORM_ADMIN',
            adminRole: 'FINANCE_AUDITOR',
            status: 'ACTIVE',
          }),
        },
      } as never;
      const guard = new AdminPermissionGuard(reflector, prisma);

      await expect(
        guard.canActivate(mockContext({ userId: 'a1', platformRole: 'PLATFORM_ADMIN' })),
      ).rejects.toThrow(ForbiddenException);
    });

    it('allows active admin with required permission', async () => {
      const reflector = {
        getAllAndOverride: jest.fn().mockReturnValue('analytics.read'),
      } as unknown as Reflector;
      const prisma = {
        user: {
          findUnique: jest.fn().mockResolvedValue({
            platformRole: 'PLATFORM_ADMIN',
            adminRole: 'FINANCE_AUDITOR',
            status: 'ACTIVE',
          }),
        },
      } as never;
      const guard = new AdminPermissionGuard(reflector, prisma);

      await expect(
        guard.canActivate(mockContext({ userId: 'a1', platformRole: 'PLATFORM_ADMIN' })),
      ).resolves.toBe(true);
    });
  });

  it('encrypts and decrypts AES-256-GCM admin session cookies and rejects tampering or expiry', () => {
    const token = encryptAdminSessionCookie({
      userId: 'u-mickey',
      sessionId: 'sess-123',
      exp: Date.now() + 60_000,
    });
    expect(token.split('.')).toHaveLength(3);

    const decoded = decryptAdminSessionCookie(token);
    expect(decoded?.userId).toBe('u-mickey');
    expect(decoded?.sessionId).toBe('sess-123');

    // Tampered token must fail GCM authTag verification
    const tampered = `${token.slice(0, -4)}AAAA`;
    expect(decryptAdminSessionCookie(tampered)).toBeNull();

    // Expired token must be rejected
    const expired = encryptAdminSessionCookie({
      userId: 'u-mickey',
      sessionId: 'sess-123',
      exp: Date.now() - 1000,
    });
    expect(decryptAdminSessionCookie(expired)).toBeNull();
  });
});

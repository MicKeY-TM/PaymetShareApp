import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { AdminRole, UserStatus } from '@prisma/client';
import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, statfs, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { getTrafficStats } from '../../common/traffic.middleware';
import { formatIstNow } from '../../health/health.controller';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService } from '../auth/email.service';
import {
  decryptAdminSessionCookie,
  encryptAdminSessionCookie,
  generateBase32Secret,
  verifyTotp,
} from './admin-rbac';

const ADMIN_CONFIG_KEY = 'ADMIN_MICKEY_CONFIG';
const ADMIN_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface BruteForceEntry {
  failures: number;
  lockedUntil: number;
  lastFailureAt: number;
}

@Injectable()
export class AdminService {
  private readonly bruteForceByIp = new Map<string, BruteForceEntry>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
  ) {}

  private assertNotBruteForceLocked(ipKey: string) {
    const now = Date.now();
    const entry = this.bruteForceByIp.get(ipKey);
    if (!entry) return;
    if (entry.lockedUntil > now) {
      const waitSec = Math.ceil((entry.lockedUntil - now) / 1000);
      throw new HttpException(
        `Too many failed admin login attempts. Locked for ${waitSec} seconds.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (now - entry.lastFailureAt > 30 * 60 * 1000) {
      this.bruteForceByIp.delete(ipKey);
    }
  }

  private async recordAdminLoginFailure(ipAddress: string, reason: string, userId?: string) {
    const now = Date.now();
    const prev = this.bruteForceByIp.get(ipAddress) ?? {
      failures: 0,
      lockedUntil: 0,
      lastFailureAt: now,
    };
    const failures = prev.failures + 1;
    let lockedUntil = prev.lockedUntil;
    if (failures >= 10) {
      lockedUntil = now + 60 * 60 * 1000; // 60 minutes
    } else if (failures >= 5) {
      lockedUntil = now + 15 * 60 * 1000; // 15 minutes
    }
    this.bruteForceByIp.set(ipAddress, { failures, lockedUntil, lastFailureAt: now });

    await this.prisma.securityEvent.create({
      data: {
        userId: userId ?? null,
        eventType: lockedUntil > now ? 'ADMIN_LOGIN_LOCKED' : 'ADMIN_LOGIN_FAILED',
        ipAddress,
        detailsJson: { reason, failures, severity: lockedUntil > now ? 'HIGH' : 'MEDIUM' },
      },
    });
  }

  async getDedicatedAdminAuthStatus(cookieToken?: string) {
    const cfg = await this.prisma.systemConfig.findUnique({
      where: { key: ADMIN_CONFIG_KEY },
    });
    const cfgVal = cfg?.value
      ? (JSON.parse(cfg.value) as { configured?: boolean; adminUserId?: string })
      : null;
    const configured = Boolean(cfgVal?.configured && cfgVal?.adminUserId);

    let mfaRequired = false;
    if (configured && cfgVal?.adminUserId) {
      const adminRec = await this.prisma.user.findUnique({
        where: { id: cfgVal.adminUserId },
        select: { adminMfaEnabled: true },
      });
      mfaRequired = Boolean(adminRec?.adminMfaEnabled);
    }

    if (cookieToken) {
      const payload = decryptAdminSessionCookie(cookieToken);
      if (payload) {
        const session = await this.prisma.userSession.findUnique({
          where: { id: payload.sessionId },
          select: {
            id: true,
            revokedAt: true,
            expiresAt: true,
            user: {
              select: {
                id: true,
                email: true,
                fullName: true,
                platformRole: true,
                adminRole: true,
                adminMfaEnabled: true,
                status: true,
              },
            },
          },
        });
        if (
          session &&
          session.revokedAt === null &&
          session.expiresAt > new Date() &&
          session.user.status === 'ACTIVE' &&
          session.user.platformRole === 'PLATFORM_ADMIN'
        ) {
          return {
            configured,
            username: 'MicKeY',
            authenticated: true,
            mfaRequired: session.user.adminMfaEnabled,
            adminUser: {
              id: session.user.id,
              email: session.user.email,
              fullName: session.user.fullName,
              platformRole: session.user.platformRole,
              adminRole: session.user.adminRole ?? 'SUPER_ADMIN',
            },
          };
        }
      }
    }

    return {
      configured,
      username: 'MicKeY',
      authenticated: false,
      mfaRequired,
      adminUser: null,
    };
  }

  async setupFirstTimeAdminPassword(
    password: string,
    confirmPassword: string,
    ipAddress = 'unknown',
    userAgent?: string,
  ) {
    const existing = await this.prisma.systemConfig.findUnique({
      where: { key: ADMIN_CONFIG_KEY },
    });
    const existingVal = existing?.value
      ? (JSON.parse(existing.value) as { configured?: boolean })
      : null;
    if (existingVal?.configured) {
      throw new ForbiddenException('Admin password is already set. Please sign in.');
    }

    if (password !== confirmPassword) {
      throw new BadRequestException('Passwords do not match');
    }
    if (
      password.length < 8 ||
      !/[A-Z]/.test(password) ||
      !/[a-z]/.test(password) ||
      !/[0-9]/.test(password) ||
      !/[^A-Za-z0-9]/.test(password)
    ) {
      throw new BadRequestException(
        'Password must be at least 8 characters and include uppercase, lowercase, number, and symbol.',
      );
    }

    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const adminEmail = 'mickey@admin.pymet.local';

    let adminUser = await this.prisma.user.findUnique({ where: { email: adminEmail } });
    if (!adminUser) {
      adminUser = await this.prisma.user.create({
        data: {
          email: adminEmail,
          fullName: 'MicKeY',
          passwordHash,
          platformRole: 'PLATFORM_ADMIN',
          adminRole: 'SUPER_ADMIN',
          status: 'ACTIVE',
          preferredLanguage: 'EN',
          emailVerifiedAt: new Date(),
          lastReauthAt: new Date(),
          lastLoginAt: new Date(),
        },
      });
    } else {
      adminUser = await this.prisma.user.update({
        where: { id: adminUser.id },
        data: {
          fullName: 'MicKeY',
          passwordHash,
          platformRole: 'PLATFORM_ADMIN',
          adminRole: 'SUPER_ADMIN',
          status: 'ACTIVE',
          lastReauthAt: new Date(),
          lastLoginAt: new Date(),
        },
      });
    }

    await this.prisma.systemConfig.upsert({
      where: { key: ADMIN_CONFIG_KEY },
      create: {
        key: ADMIN_CONFIG_KEY,
        value: JSON.stringify({ configured: true, username: 'MicKeY', adminUserId: adminUser.id }),
      },
      update: {
        value: JSON.stringify({ configured: true, username: 'MicKeY', adminUserId: adminUser.id }),
      },
    });

    const session = await this.prisma.userSession.create({
      data: {
        userId: adminUser.id,
        refreshTokenHash: createHash('sha256').update(randomBytes(32)).digest('hex'),
        deviceName: 'Admin Control Center',
        userAgent: userAgent?.slice(0, 500) ?? null,
        ipAddress,
        expiresAt: new Date(Date.now() + ADMIN_SESSION_TTL_MS),
      },
    });

    await this.prisma.platformAuditLog.create({
      data: {
        actorId: adminUser.id,
        action: 'ADMIN_FIRST_TIME_PASSWORD_SET',
        targetType: 'USER',
        targetId: adminUser.id,
        ipAddress,
      },
    });

    const cookieToken = encryptAdminSessionCookie({
      userId: adminUser.id,
      sessionId: session.id,
      exp: Date.now() + ADMIN_SESSION_TTL_MS,
    });

    return {
      cookieToken,
      adminUser: {
        id: adminUser.id,
        email: adminUser.email,
        fullName: adminUser.fullName,
        platformRole: adminUser.platformRole,
        adminRole: adminUser.adminRole ?? 'SUPER_ADMIN',
      },
    };
  }

  async loginDedicatedAdmin(
    password: string,
    totpCode: string | undefined,
    ipAddress = 'unknown',
    userAgent?: string,
  ) {
    this.assertNotBruteForceLocked(ipAddress);

    const cfg = await this.prisma.systemConfig.findUnique({
      where: { key: ADMIN_CONFIG_KEY },
    });
    const cfgVal = cfg?.value
      ? (JSON.parse(cfg.value) as { configured?: boolean; adminUserId?: string })
      : null;
    if (!cfgVal?.configured || !cfgVal?.adminUserId) {
      throw new BadRequestException('First-time admin password setup is required');
    }

    const adminUser = await this.prisma.user.findUnique({
      where: { id: cfgVal.adminUserId },
    });
    if (!adminUser || adminUser.status !== 'ACTIVE' || adminUser.platformRole !== 'PLATFORM_ADMIN') {
      await this.recordAdminLoginFailure(ipAddress, 'Admin account inactive');
      throw new UnauthorizedException('Invalid admin credentials');
    }

    const ok = await argon2.verify(adminUser.passwordHash, password);
    if (!ok) {
      await this.recordAdminLoginFailure(ipAddress, 'Invalid password', adminUser.id);
      throw new UnauthorizedException('Invalid password for MicKeY');
    }

    if (adminUser.adminMfaEnabled) {
      if (!totpCode || !adminUser.adminMfaSecret || !verifyTotp(adminUser.adminMfaSecret, totpCode)) {
        await this.recordAdminLoginFailure(ipAddress, 'Invalid TOTP MFA code', adminUser.id);
        throw new UnauthorizedException('Valid 6-digit TOTP MFA code required');
      }
    }

    this.bruteForceByIp.delete(ipAddress);

    await this.prisma.user.update({
      where: { id: adminUser.id },
      data: { lastLoginAt: new Date(), lastReauthAt: new Date() },
    });

    const session = await this.prisma.userSession.create({
      data: {
        userId: adminUser.id,
        refreshTokenHash: createHash('sha256').update(randomBytes(32)).digest('hex'),
        deviceName: 'Admin Control Center',
        userAgent: userAgent?.slice(0, 500) ?? null,
        ipAddress,
        expiresAt: new Date(Date.now() + ADMIN_SESSION_TTL_MS),
      },
    });

    await this.prisma.platformAuditLog.create({
      data: {
        actorId: adminUser.id,
        action: 'ADMIN_COOKIE_LOGIN_SUCCESS',
        targetType: 'USER',
        targetId: adminUser.id,
        ipAddress,
      },
    });

    const cookieToken = encryptAdminSessionCookie({
      userId: adminUser.id,
      sessionId: session.id,
      exp: Date.now() + ADMIN_SESSION_TTL_MS,
    });

    return {
      cookieToken,
      adminUser: {
        id: adminUser.id,
        email: adminUser.email,
        fullName: adminUser.fullName,
        platformRole: adminUser.platformRole,
        adminRole: adminUser.adminRole ?? 'SUPER_ADMIN',
      },
    };
  }

  async logoutDedicatedAdmin(cookieToken?: string) {
    const payload = decryptAdminSessionCookie(cookieToken);
    if (payload?.sessionId) {
      await this.prisma.userSession
        .updateMany({
          where: { id: payload.sessionId, revokedAt: null },
          data: { revokedAt: new Date() },
        })
        .catch(() => {});
    }
    return { loggedOut: true };
  }

  private async assertRecentReauth(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { lastReauthAt: true },
    });
    const fifteenMinsAgo = new Date(Date.now() - 15 * 60 * 1000);
    if (!user?.lastReauthAt || user.lastReauthAt < fifteenMinsAgo) {
      throw new ForbiddenException('Recent re-authentication required for this sensitive action');
    }
  }

  async unlockAdminPanel(userId: string, passcode: string, ipAddress?: string) {
    const expected = process.env.ADMIN_PANEL_PASSCODE;
    if (!expected || passcode !== expected) {
      throw new ForbiddenException('Invalid admin passcode');
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        platformRole: 'PLATFORM_ADMIN',
        adminRole: 'SUPER_ADMIN',
        lastReauthAt: new Date(),
      },
      select: { id: true, email: true, fullName: true, platformRole: true, adminRole: true },
    });

    await this.prisma.platformAuditLog.create({
      data: {
        actorId: userId,
        action: 'ADMIN_PANEL_UNLOCKED',
        targetType: 'USER',
        targetId: userId,
        ipAddress,
      },
    });

    return updated;
  }

  async reauthenticate(userId: string, password: string, totpCode?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    const ok = await argon2.verify(user.passwordHash, password);
    if (!ok) throw new ForbiddenException('Invalid password');

    if (user.adminMfaEnabled && user.adminMfaSecret) {
      if (!totpCode || !verifyTotp(user.adminMfaSecret, totpCode)) {
        throw new ForbiddenException('Valid 6-digit MFA code required');
      }
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: { lastReauthAt: new Date() },
    });

    return { reauthenticated: true, validForMinutes: 15 };
  }

  async setupMfa(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const secret = generateBase32Secret();
    await this.prisma.user.update({
      where: { id: userId },
      data: { adminMfaSecret: secret },
    });
    const label = encodeURIComponent(user.email ?? user.fullName);
    return {
      secret,
      otpauthUri: `otpauth://totp/PymetSharing:${label}?secret=${secret}&issuer=PymetSharing`,
    };
  }

  async enableMfa(userId: string, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.adminMfaSecret) throw new BadRequestException('Run MFA setup first');
    if (!verifyTotp(user.adminMfaSecret, code)) {
      throw new BadRequestException('Invalid 6-digit TOTP code');
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: { adminMfaEnabled: true },
    });
    await this.prisma.platformAuditLog.create({
      data: { actorId: userId, action: 'ADMIN_MFA_ENABLED', targetType: 'USER', targetId: userId },
    });
    return { enabled: true };
  }

  async getSystemHealthSummary() {
    const dbStart = Date.now();
    await this.prisma.$queryRaw`SELECT 1`;
    const dbLatencyMs = Date.now() - dbStart;

    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);

    const [
      userCount,
      activeUserCount,
      suspendedUserCount,
      newTodayCount,
      groupCount,
      archivedGroupCount,
      expenseCount,
      settlementCount,
      pendingSettlementCount,
      approvedSettlementCount,
      activeSessions,
      failedLoginEvents,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { status: 'ACTIVE' } }),
      this.prisma.user.count({ where: { status: 'SUSPENDED' } }),
      this.prisma.user.count({ where: { createdAt: { gte: todayStart } } }),
      this.prisma.group.count(),
      this.prisma.group.count({ where: { isArchived: true } }),
      this.prisma.expense.count({ where: { status: 'POSTED' } }),
      this.prisma.settlement.count(),
      this.prisma.settlement.count({ where: { status: 'PENDING_APPROVAL' } }),
      this.prisma.settlement.count({ where: { status: 'APPROVED' } }),
      this.prisma.userSession.count({
        where: { revokedAt: null, expiresAt: { gt: new Date() } },
      }),
      this.prisma.user.count({ where: { failedLoginAttempts: { gt: 0 } } }),
    ]);

    const totalMemBytes = os.totalmem();
    const freeMemBytes = os.freemem();
    const usedMemBytes = totalMemBytes - freeMemBytes;
    const cpus = os.cpus();
    const load1m = os.loadavg()[0] ?? 0;

    let diskTotalGb = 0;
    let diskFreeGb = 0;
    let diskUsedPercent = 0;
    try {
      const fsStat = await statfs(process.cwd());
      const total = Number(fsStat.blocks) * Number(fsStat.bsize);
      const free = Number(fsStat.bavail) * Number(fsStat.bsize);
      diskTotalGb = Number((total / 1024 ** 3).toFixed(1));
      diskFreeGb = Number((free / 1024 ** 3).toFixed(1));
      diskUsedPercent = total > 0 ? Math.round(((total - free) / total) * 100) : 0;
    } catch {
      // Ignore if unsupported
    }

    const smtp = await this.getSmtpSettings();

    return {
      appVersion: '1.0.0',
      nodeEnv: process.env.NODE_ENV ?? 'development',
      localTestAuthEnabled: process.env.ENABLE_LOCAL_TEST_AUTH === 'true',
      serverTimeIst: formatIstNow(),
      uptimeSeconds: Math.floor(process.uptime()),
      dbLatencyMs,
      smtpConfigured: Boolean(smtp.SMTP_HOST && smtp.SMTP_USER && smtp.SMTP_PASS_CONFIGURED),
      system: {
        platform: os.platform(),
        arch: os.arch(),
        cpuCores: cpus.length,
        cpuModel: cpus[0]?.model ?? 'Unknown',
        loadAverage1m: Number(load1m.toFixed(2)),
        totalRamMb: Math.round(totalMemBytes / 1024 / 1024),
        usedRamMb: Math.round(usedMemBytes / 1024 / 1024),
        freeRamMb: Math.round(freeMemBytes / 1024 / 1024),
        ramUsedPercent: Math.round((usedMemBytes / totalMemBytes) * 100),
        nodeHeapUsedMb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
        diskTotalGb,
        diskFreeGb,
        diskUsedPercent,
      },
      traffic: getTrafficStats(),
      counts: {
        userCount,
        activeUserCount,
        suspendedUserCount,
        newTodayCount,
        groupCount,
        activeGroupCount: groupCount - archivedGroupCount,
        archivedGroupCount,
        expenseCount,
        settlementCount,
        pendingSettlementCount,
        approvedSettlementCount,
        activeSessions,
        failedLoginEvents,
      },
    };
  }

  async listUsers(params: { q?: string; status?: UserStatus; page?: number; limit?: number }) {
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(100, Math.max(1, params.limit ?? 25));
    const where = {
      ...(params.status ? { status: params.status } : {}),
      ...(params.q
        ? {
            OR: [
              { fullName: { contains: params.q, mode: 'insensitive' as const } },
              { email: { contains: params.q, mode: 'insensitive' as const } },
              { mobileNumber: { contains: params.q } },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        select: {
          id: true,
          email: true,
          mobileNumber: true,
          fullName: true,
          platformRole: true,
          adminRole: true,
          status: true,
          emailVerifiedAt: true,
          mobileVerifiedAt: true,
          lastLoginAt: true,
          createdAt: true,
          _count: {
            select: {
              sessions: { where: { revokedAt: null } },
              groupMemberships: { where: { status: 'ACTIVE' } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return { total, page, limit, items };
  }

  async getUserDetails(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        mobileNumber: true,
        fullName: true,
        platformRole: true,
        adminRole: true,
        status: true,
        preferredLanguage: true,
        defaultCurrency: true,
        emailVerifiedAt: true,
        lastLoginAt: true,
        failedLoginAttempts: true,
        lockedUntil: true,
        createdAt: true,
        sessions: {
          select: { id: true, deviceName: true, ipAddress: true, lastActiveAt: true, revokedAt: true },
          orderBy: { lastActiveAt: 'desc' },
          take: 10,
        },
        groupMemberships: {
          where: { status: 'ACTIVE' },
          include: { group: { select: { id: true, name: true, currencyCode: true } } },
        },
      },
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async setUserStatus(actorId: string, targetUserId: string, status: UserStatus, ip?: string) {
    const target = await this.prisma.user.findUnique({ where: { id: targetUserId } });
    if (!target) throw new NotFoundException('User not found');

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: targetUserId },
        data: { status },
      }),
      this.prisma.platformAuditLog.create({
        data: {
          actorId,
          action: 'ADMIN_USER_STATUS_CHANGED',
          targetType: 'USER',
          targetId: targetUserId,
          ipAddress: ip,
          detailsJson: { from: target.status, to: status },
        },
      }),
    ]);

    return { updated: true, targetUserId, status };
  }

  async assignAdminRole(actorId: string, targetUserId: string, adminRole: AdminRole | null, ip?: string) {
    await this.assertRecentReauth(actorId);
    const target = await this.prisma.user.findUnique({ where: { id: targetUserId } });
    if (!target) throw new NotFoundException('User not found');

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: targetUserId },
        data: {
          platformRole: adminRole ? 'PLATFORM_ADMIN' : 'USER',
          adminRole,
        },
      }),
      this.prisma.platformAuditLog.create({
        data: {
          actorId,
          action: 'ADMIN_ROLE_ASSIGNED',
          targetType: 'USER',
          targetId: targetUserId,
          ipAddress: ip,
          detailsJson: { adminRole },
        },
      }),
    ]);

    return { updated: true, targetUserId, adminRole };
  }

  async listGroups(q?: string) {
    const groups = await this.prisma.group.findMany({
      where: q ? { name: { contains: q, mode: 'insensitive' } } : undefined,
      include: {
        createdBy: { select: { id: true, fullName: true, email: true } },
        _count: { select: { members: { where: { status: 'ACTIVE' } }, expenses: true, settlements: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const sums = await this.prisma.expense.groupBy({
      by: ['groupId'],
      where: { status: 'POSTED', isPersonalOnly: false },
      _sum: { amountMinor: true },
    });
    const sumMap = new Map(sums.map((s) => [s.groupId, (s._sum.amountMinor ?? 0n).toString()]));

    return groups.map((g) => ({
      id: g.id,
      name: g.name,
      type: g.type,
      currencyCode: g.currencyCode,
      isArchived: g.isArchived,
      createdAt: g.createdAt,
      updatedAt: g.updatedAt,
      owner: g.createdBy,
      memberCount: g._count.members,
      expenseCount: g._count.expenses,
      settlementCount: g._count.settlements,
      totalVolumeMinor: sumMap.get(g.id) ?? '0',
    }));
  }

  async setGroupArchive(actorId: string, groupId: string, isArchived: boolean, ip?: string) {
    await this.prisma.$transaction([
      this.prisma.group.update({ where: { id: groupId }, data: { isArchived } }),
      this.prisma.platformAuditLog.create({
        data: {
          actorId,
          action: isArchived ? 'ADMIN_GROUP_ARCHIVED' : 'ADMIN_GROUP_RESTORED',
          targetType: 'GROUP',
          targetId: groupId,
          ipAddress: ip,
        },
      }),
    ]);
    return { updated: true, groupId, isArchived };
  }

  async listInvitations() {
    const rows = await this.prisma.groupInvitation.findMany({
      include: {
        group: { select: { id: true, name: true } },
        invitedBy: { select: { id: true, fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((r) => ({
      id: r.id,
      maskedHash: `${r.codeHash.slice(0, 8)}...`,
      group: r.group,
      invitedBy: r.invitedBy,
      role: r.role,
      status: r.status,
      maxUses: r.maxUses,
      usedCount: r.usedCount,
      expiresAt: r.expiresAt,
      createdAt: r.createdAt,
    }));
  }

  async revokeInvitation(actorId: string, invitationId: string, ip?: string) {
    await this.prisma.$transaction([
      this.prisma.groupInvitation.update({
        where: { id: invitationId },
        data: { status: 'REVOKED' },
      }),
      this.prisma.platformAuditLog.create({
        data: {
          actorId,
          action: 'ADMIN_INVITATION_REVOKED',
          targetType: 'GROUP_INVITATION',
          targetId: invitationId,
          ipAddress: ip,
        },
      }),
    ]);
    return { revoked: true };
  }

  async getAnalytics(range: '1h' | '24h' | '7d' | '30d' | '90d' = '30d') {
    const hoursMap = { '1h': 1, '24h': 24, '7d': 24 * 7, '30d': 24 * 30, '90d': 24 * 90 };
    const since = new Date(Date.now() - (hoursMap[range] ?? 720) * 3600 * 1000);

    const [users, expenses, settlements, currencyDist, categoryDist] = await Promise.all([
      this.prisma.user.findMany({
        where: { createdAt: { gte: since } },
        select: { createdAt: true },
      }),
      this.prisma.expense.findMany({
        where: { createdAt: { gte: since }, status: 'POSTED' },
        select: { createdAt: true, amountMinor: true, currencyCode: true },
      }),
      this.prisma.settlement.findMany({
        where: { createdAt: { gte: since } },
        select: { status: true, amountMinor: true, currencyCode: true },
      }),
      this.prisma.group.groupBy({ by: ['currencyCode'], _count: { id: true } }),
      this.prisma.expense.groupBy({
        by: ['category'],
        where: { status: 'POSTED', createdAt: { gte: since } },
        _count: { id: true },
      }),
    ]);

    const regByDay = new Map<string, number>();
    for (const u of users) {
      const day = u.createdAt.toISOString().slice(0, 10);
      regByDay.set(day, (regByDay.get(day) ?? 0) + 1);
    }

    const expByDay = new Map<string, number>();
    for (const e of expenses) {
      const day = e.createdAt.toISOString().slice(0, 10);
      expByDay.set(day, (expByDay.get(day) ?? 0) + 1);
    }

    return {
      range,
      registrationsSeries: Array.from(regByDay.entries()).map(([date, count]) => ({ date, count })),
      expensesSeries: Array.from(expByDay.entries()).map(([date, count]) => ({ date, count })),
      settlementBreakdown: {
        pending: settlements.filter((s) => s.status === 'PENDING_APPROVAL').length,
        approved: settlements.filter((s) => s.status === 'APPROVED').length,
        rejected: settlements.filter((s) => s.status === 'REJECTED').length,
      },
      currencyDistribution: currencyDist.map((c) => ({ currency: c.currencyCode, groups: c._count.id })),
      categoryDistribution: categoryDist.map((c) => ({ category: c.category, count: c._count.id })),
    };
  }

  async getDatabaseStats() {
    const dbSizeRows = await this.prisma.$queryRaw<Array<{ size: string }>>`
      SELECT pg_size_pretty(pg_database_size(current_database())) AS size
    `;
    const activeConnRows = await this.prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT count(*) AS count FROM pg_stat_activity WHERE datname = current_database()
    `;
    const tableSizes = await this.prisma.$queryRaw<Array<{ table_name: string; total_size: string }>>`
      SELECT relname AS table_name, pg_size_pretty(pg_total_relation_size(relid)) AS total_size
      FROM pg_catalog.pg_statio_user_tables
      ORDER BY pg_total_relation_size(relid) DESC
      LIMIT 12
    `;
    const backups = await this.prisma.backupRecord.findMany({
      orderBy: { createdAt: 'desc' },
      take: 20,
    });

    return {
      databaseSize: dbSizeRows[0]?.size ?? 'Unknown',
      activeConnections: Number(activeConnRows[0]?.count ?? 0n),
      tableSizes,
      backups,
    };
  }

  async createLogicalBackup(actorId: string, ip?: string) {
    const backupDir = resolveBackupDir();
    await mkdir(backupDir, { recursive: true });
    const filename = `pymet_snapshot_${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    const [usersCount, groupsCount, expensesCount, settlementsCount] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.group.count(),
      this.prisma.expense.count(),
      this.prisma.settlement.count(),
    ]);

    const snapshot = JSON.stringify({
      generatedAt: new Date().toISOString(),
      counts: { usersCount, groupsCount, expensesCount, settlementsCount },
      note: 'Metadata verification snapshot; full PostgreSQL pg_dump runs via infra/scripts/backup.sh',
    });
    const filePath = join(backupDir, filename);
    await writeFile(filePath, snapshot);
    const checksum = createHash('sha256').update(snapshot).digest('hex');

    const record = await this.prisma.backupRecord.create({
      data: {
        filename,
        sizeBytes: Buffer.byteLength(snapshot),
        sha256Checksum: checksum,
        status: 'VERIFIED',
        location: filePath,
        createdById: actorId,
      },
    });

    await this.prisma.platformAuditLog.create({
      data: {
        actorId,
        action: 'ADMIN_BACKUP_CREATED',
        targetType: 'BACKUP',
        targetId: record.id,
        ipAddress: ip,
      },
    });

    return record;
  }

  async getSecurityOverview() {
    const [lockedUsers, recentAudits, recentEvents] = await Promise.all([
      this.prisma.user.findMany({
        where: { lockedUntil: { gt: new Date() } },
        select: { id: true, email: true, fullName: true, lockedUntil: true },
      }),
      this.prisma.platformAuditLog.findMany({
        include: { actor: { select: { fullName: true, email: true } } },
        orderBy: { createdAt: 'desc' },
        take: 40,
      }),
      this.prisma.securityEvent.findMany({
        orderBy: { createdAt: 'desc' },
        take: 40,
      }),
    ]);
    return { lockedUsers, recentAudits, recentEvents };
  }

  async getFinancialMonitoring() {
    const [expenseTotals, settlementStats, categoryStats] = await Promise.all([
      this.prisma.expense.groupBy({
        by: ['currencyCode'],
        where: { status: 'POSTED', isPersonalOnly: false },
        _sum: { amountMinor: true },
        _count: { id: true },
      }),
      this.prisma.settlement.groupBy({
        by: ['status', 'currencyCode'],
        _sum: { amountMinor: true },
        _count: { id: true },
      }),
      this.prisma.expense.groupBy({
        by: ['category'],
        where: { status: 'POSTED', isPersonalOnly: false },
        _count: { id: true },
      }),
    ]);

    return {
      expenseTotals: expenseTotals.map((e) => ({
        currencyCode: e.currencyCode,
        totalMinor: (e._sum.amountMinor ?? 0n).toString(),
        count: e._count.id,
      })),
      settlementStats: settlementStats.map((s) => ({
        status: s.status,
        currencyCode: s.currencyCode,
        totalMinor: (s._sum.amountMinor ?? 0n).toString(),
        count: s._count.id,
      })),
      categoryStats: categoryStats.map((c) => ({ category: c.category, count: c._count.id })),
    };
  }

  async getGlobalSettings() {
    const keys = [
      'APP_NAME',
      'DEFAULT_CURRENCY',
      'DEFAULT_LANGUAGE',
      'MAINTENANCE_MODE',
      'REGISTRATION_OPEN',
      'MAX_GROUP_MEMBERS',
    ];
    const rows = await this.prisma.systemConfig.findMany({ where: { key: { in: keys } } });
    const map = new Map(rows.map((r) => [r.key, r.value]));
    return {
      APP_NAME: map.get('APP_NAME') || 'PymetSharing',
      DEFAULT_CURRENCY: map.get('DEFAULT_CURRENCY') || 'INR',
      DEFAULT_LANGUAGE: map.get('DEFAULT_LANGUAGE') || 'EN',
      MAINTENANCE_MODE: map.get('MAINTENANCE_MODE') === 'true',
      REGISTRATION_OPEN: map.get('REGISTRATION_OPEN') !== 'false',
      MAX_GROUP_MEMBERS: Number(map.get('MAX_GROUP_MEMBERS') || 50),
    };
  }

  async updateGlobalSettings(actorId: string, body: Record<string, unknown>, ip?: string) {
    await this.assertRecentReauth(actorId);
    const allowed = [
      'APP_NAME',
      'DEFAULT_CURRENCY',
      'DEFAULT_LANGUAGE',
      'MAINTENANCE_MODE',
      'REGISTRATION_OPEN',
      'MAX_GROUP_MEMBERS',
    ];

    await this.prisma.$transaction(async (tx) => {
      for (const key of allowed) {
        if (body[key] !== undefined) {
          await tx.systemConfig.upsert({
            where: { key },
            create: { key, value: String(body[key]), isSecret: false },
            update: { value: String(body[key]) },
          });
        }
      }
      await tx.platformAuditLog.create({
        data: {
          actorId,
          action: 'ADMIN_GLOBAL_SETTINGS_UPDATED',
          targetType: 'SYSTEM_CONFIG',
          ipAddress: ip,
          detailsJson: body as object,
        },
      });
    });

    return this.getGlobalSettings();
  }

  async listAnnouncements() {
    return this.prisma.systemAnnouncement.findMany({ orderBy: { createdAt: 'desc' }, take: 20 });
  }

  async createAnnouncement(
    actorId: string,
    dto: { titleEn: string; titleBn: string; bodyEn: string; bodyBn: string },
  ) {
    return this.prisma.systemAnnouncement.create({
      data: {
        ...dto,
        createdById: actorId,
      },
    });
  }

  listAuditLogs(limit = 100) {
    return this.prisma.platformAuditLog.findMany({
      include: { actor: { select: { id: true, email: true, fullName: true, adminRole: true } } },
      orderBy: { createdAt: 'desc' },
      take: Math.min(limit, 250),
    });
  }

  async getSmtpSettings() {
    const keys = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM'];
    const rows = await this.prisma.systemConfig.findMany({ where: { key: { in: keys } } });
    const map = new Map(rows.map((r) => [r.key, r.value]));
    const rawPass = map.get('SMTP_PASS') || process.env.SMTP_PASS || '';
    return {
      SMTP_HOST: map.get('SMTP_HOST') || process.env.SMTP_HOST || '',
      SMTP_PORT: map.get('SMTP_PORT') || process.env.SMTP_PORT || '587',
      SMTP_USER: map.get('SMTP_USER') || process.env.SMTP_USER || '',
      SMTP_PASS_CONFIGURED: Boolean(rawPass),
      SMTP_FROM: map.get('SMTP_FROM') || process.env.SMTP_FROM || '',
    };
  }

  async updateSmtpSettings(
    actorId: string,
    body: {
      SMTP_HOST?: string;
      SMTP_PORT?: string;
      SMTP_USER?: string;
      SMTP_PASS?: string;
      SMTP_FROM?: string;
    },
    ip?: string,
  ) {
    const entries: Array<[string, string, boolean]> = [];
    if (body.SMTP_HOST !== undefined) entries.push(['SMTP_HOST', body.SMTP_HOST.trim(), false]);
    if (body.SMTP_PORT !== undefined) entries.push(['SMTP_PORT', body.SMTP_PORT.trim(), false]);
    if (body.SMTP_USER !== undefined) entries.push(['SMTP_USER', body.SMTP_USER.trim(), false]);
    if (body.SMTP_PASS !== undefined && body.SMTP_PASS.trim() !== '') {
      entries.push(['SMTP_PASS', body.SMTP_PASS.trim(), true]);
    }
    if (body.SMTP_FROM !== undefined) entries.push(['SMTP_FROM', body.SMTP_FROM.trim(), false]);

    await this.prisma.$transaction(async (tx) => {
      for (const [key, value, isSecret] of entries) {
        await tx.systemConfig.upsert({
          where: { key },
          create: { key, value, isSecret },
          update: { value, isSecret },
        });
      }
      await tx.platformAuditLog.create({
        data: {
          actorId,
          action: 'ADMIN_SMTP_UPDATED',
          targetType: 'SYSTEM_CONFIG',
          ipAddress: ip,
          detailsJson: { updatedKeys: entries.map(([k]) => k) },
        },
      });
    });

    return this.getSmtpSettings();
  }

  async testSmtp(toEmail: string) {
    try {
      const res = await this.emailService.sendTestEmail(toEmail);
      await this.prisma.emailDeliveryLog.create({
        data: {
          toEmail,
          subject: 'PymetSharing — SMTP Test',
          template: 'SMTP_TEST',
          status: res.sent ? 'SENT' : 'FAILED',
          errorMessage: res.sent ? null : res.message,
        },
      });
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'SMTP test error';
      await this.prisma.emailDeliveryLog.create({
        data: {
          toEmail,
          subject: 'PymetSharing — SMTP Test',
          template: 'SMTP_TEST',
          status: 'FAILED',
          errorMessage: msg.slice(0, 490),
        },
      });
      return { sent: false, message: msg };
    }
  }

  listEmailLogs() {
    return this.prisma.emailDeliveryLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }
}

function resolveBackupDir(): string {
  return process.env.BACKUP_DIR || join(process.cwd(), 'backups');
}

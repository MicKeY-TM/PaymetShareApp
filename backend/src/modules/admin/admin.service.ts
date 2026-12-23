import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { UserStatus } from '@prisma/client';
import os from 'node:os';
import { getTrafficStats } from '../../common/traffic.middleware';
import { formatIstNow } from '../../health/health.controller';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService } from '../auth/email.service';

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
  ) {}

  async unlockAdminPanel(userId: string, passcode: string) {
    const expected = process.env.ADMIN_PANEL_PASSCODE;
    if (!expected || passcode !== expected) {
      throw new ForbiddenException('Invalid admin passcode');
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { platformRole: 'PLATFORM_ADMIN' },
      select: { id: true, email: true, fullName: true, platformRole: true },
    });

    await this.prisma.platformAuditLog.create({
      data: {
        actorId: userId,
        action: 'ADMIN_PANEL_UNLOCKED',
        targetType: 'USER',
        targetId: userId,
      },
    });

    return updated;
  }

  async listUsers() {
    return this.prisma.user.findMany({
      select: {
        id: true,
        email: true,
        mobileNumber: true,
        fullName: true,
        platformRole: true,
        status: true,
        emailVerifiedAt: true,
        lastLoginAt: true,
        createdAt: true,
        _count: { select: { sessions: { where: { revokedAt: null } } } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async setUserStatus(actorId: string, targetUserId: string, status: UserStatus) {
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
          detailsJson: { from: target.status, to: status },
        },
      }),
    ]);

    return { updated: true, targetUserId, status };
  }

  listAuditLogs(limit = 100) {
    return this.prisma.platformAuditLog.findMany({
      include: { actor: { select: { id: true, email: true, fullName: true } } },
      orderBy: { createdAt: 'desc' },
      take: Math.min(limit, 250),
    });
  }

  async getSystemHealthSummary() {
    const [userCount, groupCount, expenseCount, settlementCount, activeSessions] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.group.count(),
      this.prisma.expense.count(),
      this.prisma.settlement.count(),
      this.prisma.userSession.count({
        where: { revokedAt: null, expiresAt: { gt: new Date() } },
      }),
    ]);

    const totalMemBytes = os.totalmem();
    const freeMemBytes = os.freemem();
    const usedMemBytes = totalMemBytes - freeMemBytes;
    const cpus = os.cpus();
    const load1m = os.loadavg()[0] ?? 0;

    return {
      nodeEnv: process.env.NODE_ENV ?? 'development',
      localTestAuthEnabled: process.env.ENABLE_LOCAL_TEST_AUTH === 'true',
      serverTimeIst: formatIstNow(),
      uptimeSeconds: Math.floor(process.uptime()),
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
      },
      traffic: getTrafficStats(),
      counts: { userCount, groupCount, expenseCount, settlementCount, activeSessions },
    };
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
    body: { SMTP_HOST?: string; SMTP_PORT?: string; SMTP_USER?: string; SMTP_PASS?: string; SMTP_FROM?: string },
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
          detailsJson: { updatedKeys: entries.map(([k]) => k) },
        },
      });
    });

    return this.getSmtpSettings();
  }

  testSmtp(toEmail: string) {
    return this.emailService.sendTestEmail(toEmail);
  }
}

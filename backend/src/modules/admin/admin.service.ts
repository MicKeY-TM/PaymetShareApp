import { Injectable, NotFoundException } from '@nestjs/common';
import { UserStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async listUsers() {
    // Platform admins see account metadata only, never private personal finance records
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
    const [userCount, groupCount, expenseCount, settlementCount] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.group.count(),
      this.prisma.expense.count(),
      this.prisma.settlement.count(),
    ]);

    return {
      nodeEnv: process.env.NODE_ENV ?? 'development',
      localTestAuthEnabled: process.env.ENABLE_LOCAL_TEST_AUTH === 'true',
      counts: { userCount, groupCount, expenseCount, settlementCount },
      uptimeSeconds: Math.floor(process.uptime()),
    };
  }
}

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { GroupRole, Prisma } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import type {
  CreateGroupDto,
  CreateInvitationDto,
  JoinGroupDto,
  TransferOwnershipDto,
  UpdateGroupDto,
  UpdateMemberRoleDto,
} from './dto/groups.dto';

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

@Injectable()
export class GroupsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime?: RealtimeGateway,
  ) {}

  async assertActiveMember(groupId: string, userId: string, minRole?: GroupRole) {
    const member = await this.prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId, userId } },
    });
    if (!member || member.status !== 'ACTIVE') {
      throw new ForbiddenException('You are not an active member of this group');
    }
    if (minRole) {
      const rank: Record<GroupRole, number> = {
        VIEWER: 0,
        MEMBER: 1,
        ADMIN: 2,
        OWNER: 3,
      };
      if (rank[member.role] < rank[minRole]) {
        throw new ForbiddenException(`Requires ${minRole} role or higher`);
      }
    }
    return member;
  }

  async createGroup(userId: string, dto: CreateGroupDto) {
    return this.prisma.$transaction(async (tx) => {
      const group = await tx.group.create({
        data: {
          name: dto.name.trim(),
          description: dto.description?.trim(),
          type: dto.type ?? 'CUSTOM',
          currencyCode: (dto.currencyCode ?? 'INR').toUpperCase(),
          minorUnitDigits: dto.minorUnitDigits ?? 2,
          createdById: userId,
        },
      });

      await tx.groupMember.create({
        data: {
          groupId: group.id,
          userId,
          role: 'OWNER',
          status: 'ACTIVE',
        },
      });

      await tx.groupActivity.create({
        data: {
          groupId: group.id,
          actorId: userId,
          action: 'GROUP_CREATED',
          entityType: 'GROUP',
          entityId: group.id,
          summary: `Created group "${group.name}"`,
        },
      });

      return {
        ...group,
        syncSequence: group.syncSequence.toString(),
      };
    });
  }

  async listUserGroups(userId: string) {
    const memberships = await this.prisma.groupMember.findMany({
      where: { userId, status: 'ACTIVE' },
      include: {
        group: {
          include: {
            _count: {
              select: {
                members: { where: { status: 'ACTIVE' } },
                expenses: true,
                settlements: { where: { status: 'PENDING_APPROVAL' } },
              },
            },
          },
        },
      },
      orderBy: { joinedAt: 'desc' },
    });

    const groupIds = memberships.map((m) => m.groupId);
    const ledgerSums =
      groupIds.length > 0
        ? await this.prisma.ledgerEntry.groupBy({
            by: ['groupId'],
            where: { groupId: { in: groupIds }, userId },
            _sum: { amountMinor: true },
          })
        : [];
    const balanceByGroup = new Map(
      ledgerSums.map((l) => [l.groupId, (l._sum.amountMinor ?? 0n).toString()]),
    );

    const cursors =
      groupIds.length > 0
        ? await this.prisma.groupChatReadCursor.findMany({
            where: { groupId: { in: groupIds }, userId },
          })
        : [];
    const cursorMap = new Map(cursors.map((c) => [c.groupId, c.lastReadAt]));

    const unreadCounts = await Promise.all(
      memberships.map(async (m) => {
        const lastRead = cursorMap.get(m.groupId);
        const count = await this.prisma.groupChatMessage.count({
          where: {
            groupId: m.groupId,
            senderId: { not: userId },
            ...(lastRead ? { createdAt: { gt: lastRead } } : {}),
          },
        });
        return [m.groupId, count] as const;
      }),
    );
    const unreadMap = new Map(unreadCounts);

    return memberships.map((m) => ({
      ...m.group,
      syncSequence: m.group.syncSequence.toString(),
      myRole: m.role,
      memberCount: m.group._count.members,
      expenseCount: m.group._count.expenses,
      pendingCount: m.group._count.settlements,
      myBalanceMinor: balanceByGroup.get(m.groupId) ?? '0',
      unreadChatCount: unreadMap.get(m.groupId) ?? 0,
    }));
  }

  async getGroupDetails(groupId: string, userId: string) {
    await this.assertActiveMember(groupId, userId);

    const group = await this.prisma.group.findUnique({
      where: { id: groupId },
      include: {
        members: {
          where: { status: 'ACTIVE' },
          include: {
            user: {
              select: { id: true, fullName: true, email: true, mobileNumber: true, avatarUrl: true },
            },
          },
          orderBy: { joinedAt: 'asc' },
        },
      },
    });
    if (!group) throw new NotFoundException('Group not found');

    return {
      ...group,
      syncSequence: group.syncSequence.toString(),
    };
  }

  async updateGroup(groupId: string, userId: string, dto: UpdateGroupDto) {
    await this.assertActiveMember(groupId, userId, 'ADMIN');

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.group.update({
        where: { id: groupId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description.trim() } : {}),
          ...(dto.type !== undefined ? { type: dto.type } : {}),
          ...(dto.isArchived !== undefined ? { isArchived: dto.isArchived } : {}),
          ...(dto.settingsJson !== undefined
            ? { settingsJson: dto.settingsJson as Prisma.InputJsonValue }
            : {}),
        },
      });

      await tx.groupActivity.create({
        data: {
          groupId,
          actorId: userId,
          action: 'GROUP_UPDATED',
          entityType: 'GROUP',
          entityId: groupId,
          summary: `Updated group settings`,
          changesJson: dto as unknown as Prisma.InputJsonValue,
        },
      });

      return { ...updated, syncSequence: updated.syncSequence.toString() };
    });
  }

  async createInvitation(groupId: string, userId: string, dto: CreateInvitationDto) {
    await this.assertActiveMember(groupId, userId, 'ADMIN');

    if (dto.role === 'OWNER') {
      throw new BadRequestException('Cannot invite directly as OWNER; use ownership transfer');
    }

    const rawCode = randomBytes(12).toString('hex');
    const expiresAt = new Date(Date.now() + (dto.expiresInHours ?? 72) * 60 * 60 * 1000);

    const invitation = await this.prisma.groupInvitation.create({
      data: {
        groupId,
        invitedById: userId,
        invitedEmail: dto.invitedEmail?.trim().toLowerCase(),
        invitedMobile: dto.invitedMobile?.trim(),
        codeHash: sha256(rawCode),
        role: dto.role ?? 'MEMBER',
        maxUses: dto.maxUses ?? 1,
        expiresAt,
      },
    });

    await this.prisma.groupActivity.create({
      data: {
        groupId,
        actorId: userId,
        action: 'INVITATION_CREATED',
        entityType: 'GROUP_INVITATION',
        entityId: invitation.id,
        summary: `Created group invitation`,
      },
    });

    return {
      id: invitation.id,
      inviteCode: rawCode,
      role: invitation.role,
      maxUses: invitation.maxUses,
      expiresAt: invitation.expiresAt,
    };
  }

  async joinByCode(userId: string, dto: JoinGroupDto) {
    const codeHash = sha256(dto.code.trim());

    return this.prisma.$transaction(async (tx) => {
      const invitation = await tx.groupInvitation.findUnique({ where: { codeHash } });
      if (
        !invitation ||
        invitation.status !== 'PENDING' ||
        invitation.expiresAt < new Date() ||
        invitation.usedCount >= invitation.maxUses
      ) {
        throw new BadRequestException('Invitation code is invalid or expired');
      }

      const existing = await tx.groupMember.findUnique({
        where: { groupId_userId: { groupId: invitation.groupId, userId } },
      });

      if (existing && existing.status === 'ACTIVE') {
        return { groupId: invitation.groupId, alreadyMember: true };
      }

      const activeCount = await tx.groupMember.count({
        where: { groupId: invitation.groupId, status: 'ACTIVE' },
      });
      if (activeCount >= 50) {
        throw new BadRequestException('This group has reached the maximum limit of 50 members');
      }

      if (existing) {
        await tx.groupMember.update({
          where: { id: existing.id },
          data: { status: 'ACTIVE', role: invitation.role, leftAt: null, joinedAt: new Date() },
        });
      } else {
        await tx.groupMember.create({
          data: {
            groupId: invitation.groupId,
            userId,
            role: invitation.role,
            status: 'ACTIVE',
          },
        });
      }

      const nextUsed = invitation.usedCount + 1;
      await tx.groupInvitation.update({
        where: { id: invitation.id },
        data: {
          usedCount: nextUsed,
          status: nextUsed >= invitation.maxUses ? 'ACCEPTED' : 'PENDING',
        },
      });

      await tx.groupActivity.create({
        data: {
          groupId: invitation.groupId,
          actorId: userId,
          action: 'MEMBER_JOINED',
          entityType: 'GROUP_MEMBER',
          entityId: userId,
          summary: `Joined group via invitation`,
        },
      });

      return { groupId: invitation.groupId, joined: true, role: invitation.role };
    });
  }

  async listInvitations(groupId: string, userId: string) {
    await this.assertActiveMember(groupId, userId, 'ADMIN');
    return this.prisma.groupInvitation.findMany({
      where: { groupId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        invitedEmail: true,
        invitedMobile: true,
        role: true,
        status: true,
        maxUses: true,
        usedCount: true,
        expiresAt: true,
        createdAt: true,
      },
    });
  }

  async updateMemberRole(
    groupId: string,
    actorId: string,
    targetUserId: string,
    dto: UpdateMemberRoleDto,
  ) {
    const actor = await this.assertActiveMember(groupId, actorId, 'ADMIN');
    if (dto.role === 'OWNER') {
      throw new BadRequestException('Use transfer-ownership endpoint to assign OWNER');
    }

    const target = await this.prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId, userId: targetUserId } },
    });
    if (!target || target.status !== 'ACTIVE') {
      throw new NotFoundException('Target member not found');
    }
    if (target.role === 'OWNER' && actor.role !== 'OWNER') {
      throw new ForbiddenException('Only owner can modify owner');
    }
    if (target.role === 'OWNER') {
      throw new BadRequestException('Owner must transfer ownership before changing role');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.groupMember.update({
        where: { id: target.id },
        data: {
          role: dto.role,
          ...(dto.permissionsJson
            ? { permissionsJson: dto.permissionsJson as Prisma.InputJsonValue }
            : {}),
        },
      });

      await tx.groupActivity.create({
        data: {
          groupId,
          actorId,
          action: 'PERMISSION_CHANGED',
          entityType: 'GROUP_MEMBER',
          entityId: targetUserId,
          summary: `Changed member role from ${target.role} to ${dto.role}`,
          changesJson: { from: target.role, to: dto.role },
        },
      });

      return updated;
    });
  }

  async removeMember(groupId: string, actorId: string, targetUserId: string) {
    const actor = await this.assertActiveMember(groupId, actorId, 'ADMIN');
    const target = await this.prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId, userId: targetUserId } },
    });
    if (!target || target.status !== 'ACTIVE') {
      throw new NotFoundException('Target member not found');
    }
    if (target.role === 'OWNER') {
      throw new BadRequestException('Cannot remove group owner; transfer ownership first');
    }
    if (target.role === 'ADMIN' && actor.role !== 'OWNER') {
      throw new ForbiddenException('Only owner can remove an administrator');
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.groupMember.update({
        where: { id: target.id },
        data: { status: 'REMOVED', leftAt: new Date() },
      });

      await tx.groupActivity.create({
        data: {
          groupId,
          actorId,
          action: 'MEMBER_REMOVED',
          entityType: 'GROUP_MEMBER',
          entityId: targetUserId,
          summary: `Removed member from group`,
        },
      });

      return { removed: true, userId: targetUserId };
    });
  }

  async transferOwnership(groupId: string, actorId: string, dto: TransferOwnershipDto) {
    await this.assertActiveMember(groupId, actorId, 'OWNER');
    if (dto.newOwnerId === actorId) {
      throw new BadRequestException('You are already the owner');
    }

    const target = await this.prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId, userId: dto.newOwnerId } },
    });
    if (!target || target.status !== 'ACTIVE') {
      throw new NotFoundException('New owner must be an active member of the group');
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.groupMember.update({
        where: { groupId_userId: { groupId, userId: actorId } },
        data: { role: 'ADMIN' },
      });
      await tx.groupMember.update({
        where: { id: target.id },
        data: { role: 'OWNER' },
      });
      await tx.groupActivity.create({
        data: {
          groupId,
          actorId,
          action: 'OWNERSHIP_TRANSFERRED',
          entityType: 'GROUP',
          entityId: groupId,
          summary: `Transferred group ownership`,
          changesJson: { fromUserId: actorId, toUserId: dto.newOwnerId },
        },
      });
      return { transferred: true, newOwnerId: dto.newOwnerId };
    });
  }

  async getActivities(groupId: string, userId: string, limit = 50) {
    await this.assertActiveMember(groupId, userId);
    return this.prisma.groupActivity.findMany({
      where: { groupId },
      include: { actor: { select: { id: true, fullName: true } } },
      orderBy: { createdAt: 'desc' },
      take: Math.min(limit, 200),
    });
  }

  async deleteGroup(groupId: string, actorId: string) {
    await this.assertActiveMember(groupId, actorId, 'ADMIN');

    return this.prisma.$transaction(async (tx) => {
      await tx.ledgerEntry.deleteMany({ where: { groupId } });
      await tx.settlementEvent.deleteMany({ where: { settlement: { groupId } } });
      await tx.settlement.deleteMany({ where: { groupId } });
      await tx.receiptAttachment.deleteMany({ where: { expense: { groupId } } });
      await tx.expensePayer.deleteMany({ where: { expense: { groupId } } });
      await tx.expenseSplit.deleteMany({ where: { expense: { groupId } } });
      await tx.expense.deleteMany({ where: { groupId } });
      await tx.groupActivity.deleteMany({ where: { groupId } });
      await tx.groupInvitation.deleteMany({ where: { groupId } });
      await tx.syncEvent.deleteMany({ where: { groupId } });
      await tx.groupMember.deleteMany({ where: { groupId } });
      await tx.group.delete({ where: { id: groupId } });
      return { deleted: true, groupId };
    });
  }

  async getChatMessages(groupId: string, userId: string, limit = 100) {
    await this.assertActiveMember(groupId, userId);
    const rows = await this.prisma.groupChatMessage.findMany({
      where: { groupId },
      include: { sender: { select: { id: true, fullName: true } } },
      orderBy: { createdAt: 'asc' },
      take: Math.min(limit, 200),
    });
    return rows;
  }

  async sendChatMessage(groupId: string, userId: string, content: string) {
    await this.assertActiveMember(groupId, userId, 'MEMBER');
    const trimmed = content.trim();
    if (!trimmed) {
      throw new BadRequestException('Message content cannot be empty');
    }

    const msg = await this.prisma.groupChatMessage.create({
      data: {
        groupId,
        senderId: userId,
        content: trimmed,
      },
      include: { sender: { select: { id: true, fullName: true } } },
    });

    await this.prisma.groupChatReadCursor.upsert({
      where: { groupId_userId: { groupId, userId } },
      create: { groupId, userId, lastReadAt: new Date() },
      update: { lastReadAt: new Date() },
    });

    this.realtime?.emitToGroup(groupId, 'chat:message', msg);

    // Notify other active group members for mobile/browser notifications & notification slide
    const [groupRow, otherMembers] = await Promise.all([
      this.prisma.group.findUnique({ where: { id: groupId }, select: { name: true } }),
      this.prisma.groupMember.findMany({
        where: { groupId, status: 'ACTIVE', userId: { not: userId } },
        select: { userId: true },
      }),
    ]);

    if (otherMembers.length > 0) {
      await this.prisma.notification.createMany({
        data: otherMembers.map((m) => ({
          userId: m.userId,
          groupId,
          type: 'GROUP_MEMBER_JOINED',
          titleKey: 'notification.chat_message.title',
          bodyKey: 'notification.chat_message.body',
          paramsJson: {
            kind: 'CHAT_MESSAGE',
            groupId,
            groupName: groupRow?.name ?? 'Group',
            senderName: msg.sender.fullName,
            preview: trimmed.slice(0, 100),
          },
        })),
      });
    }

    for (const m of otherMembers) {
      this.realtime?.emitToUser(m.userId, 'notification', {
        type: 'CHAT_MESSAGE',
        groupId,
        groupName: groupRow?.name ?? 'Group',
        senderName: msg.sender.fullName,
        preview: trimmed.slice(0, 80),
      });
    }

    return msg;
  }

  async markChatRead(groupId: string, userId: string) {
    await this.assertActiveMember(groupId, userId);
    await this.prisma.groupChatReadCursor.upsert({
      where: { groupId_userId: { groupId, userId } },
      create: { groupId, userId, lastReadAt: new Date() },
      update: { lastReadAt: new Date() },
    });
    return { ok: true };
  }

  async leaveGroup(groupId: string, userId: string) {
    const member = await this.assertActiveMember(groupId, userId);
    if (member.role === 'OWNER') {
      throw new BadRequestException('Group owner must transfer ownership before exiting the group');
    }

    const [ledgerAgg, pendingCount] = await Promise.all([
      this.prisma.ledgerEntry.aggregate({
        where: { groupId, userId },
        _sum: { amountMinor: true },
      }),
      this.prisma.settlement.count({
        where: {
          groupId,
          status: { in: ['UNPAID', 'PAYMENT_REQUESTED', 'PENDING_APPROVAL'] },
          OR: [{ debtorId: userId }, { creditorId: userId }],
        },
      }),
    ]);

    const net = ledgerAgg._sum.amountMinor ?? 0n;
    if (net !== 0n) {
      throw new BadRequestException(
        'Cannot exit group until all balances are settled (both payable and receivable must be zero).',
      );
    }
    if (pendingCount > 0) {
      throw new BadRequestException(
        'Cannot exit group while you have pending settlement requests.',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.groupMember.update({
        where: { groupId_userId: { groupId, userId } },
        data: { status: 'LEFT', leftAt: new Date() },
      });
      await tx.groupActivity.create({
        data: {
          groupId,
          actorId: userId,
          action: 'MEMBER_LEFT',
          entityType: 'GROUP_MEMBER',
          entityId: userId,
          summary: 'Exited the group after settling all dues',
        },
      });
      await tx.group.update({
        where: { id: groupId },
        data: { syncSequence: { increment: 1 } },
      });
    });

    this.realtime?.emitToGroup(groupId, 'group:updated', { eventType: 'MEMBER_LEFT', userId });
    return { left: true, groupId };
  }

  async getUnifiedTimeline(
    groupId: string,
    userId: string,
    filter: 'all' | 'chat' | 'expenses' | 'settlements' | 'members' = 'all',
  ) {
    await this.assertActiveMember(groupId, userId);

    const includeChat = filter === 'all' || filter === 'chat';
    const includeActivity = filter !== 'chat';

    const activityActionFilter: string[] | undefined =
      filter === 'expenses'
        ? ['EXPENSE_CREATED', 'EXPENSE_UPDATED', 'EXPENSE_REVERSED', 'EXPENSE_DELETED', 'EXPENSE_REPORTED']
        : filter === 'settlements'
          ? [
              'PAYMENT_REQUESTED',
              'PAYMENT_MARKED_PAID',
              'PAYMENT_APPROVED',
              'PAYMENT_REJECTED',
              'PAYMENT_CANCELLED',
              'SETTLEMENT_REPORTED',
            ]
          : filter === 'members'
            ? [
                'GROUP_CREATED',
                'GROUP_UPDATED',
                'INVITATION_CREATED',
                'MEMBER_JOINED',
                'MEMBER_REMOVED',
                'PERMISSION_CHANGED',
                'OWNERSHIP_TRANSFERRED',
              ]
            : undefined;

    const [activities, messages] = await Promise.all([
      includeActivity
        ? this.prisma.groupActivity.findMany({
            where: {
              groupId,
              ...(activityActionFilter ? { action: { in: activityActionFilter } } : {}),
            },
            include: { actor: { select: { id: true, fullName: true } } },
            orderBy: { createdAt: 'desc' },
            take: 100,
          })
        : Promise.resolve([]),
      includeChat
        ? this.prisma.groupChatMessage.findMany({
            where: { groupId },
            include: { sender: { select: { id: true, fullName: true } } },
            orderBy: { createdAt: 'desc' },
            take: 100,
          })
        : Promise.resolve([]),
    ]);

    const formatLegacySummary = (text: string) =>
      text.replace(
        /(?<![\d.])(\d+)(?!\.\d)\s+(INR|BDT|USD|EUR|GBP|AED|SAR|SGD|CAD|AUD)\b/g,
        (_m, num: string, cur: string) => {
          const n = BigInt(num);
          const whole = n / 100n;
          const frac = (n % 100n).toString().padStart(2, '0');
          return `${whole.toString()}.${frac} ${cur}`;
        },
      );

    const timeline = [
      ...activities.map((a) => ({
        id: a.id,
        kind: 'SYSTEM_ACTIVITY' as const,
        action: a.action,
        entityType: a.entityType,
        entityId: a.entityId,
        actorId: a.actorId,
        actorName: a.actor.fullName,
        summary: formatLegacySummary(a.summary),
        createdAt: a.createdAt,
      })),
      ...messages.map((m) => ({
        id: m.id,
        kind: 'CHAT_MESSAGE' as const,
        action: 'CHAT_MESSAGE',
        entityType: 'CHAT',
        entityId: m.id,
        actorId: m.senderId,
        actorName: m.sender.fullName,
        summary: m.content,
        createdAt: m.createdAt,
      })),
    ];

    timeline.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return timeline;
  }
}

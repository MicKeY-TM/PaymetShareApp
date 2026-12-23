import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { SettlementStatus } from '@prisma/client';
import { formatMinorAmount } from '../../common/money';
import { PrismaService } from '../../prisma/prisma.service';
import { GroupsService } from '../groups/groups.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import type {
  ApproveSettlementDto,
  CancelSettlementDto,
  CreateSettlementDto,
  MarkPaidDto,
  RejectSettlementDto,
  ReportSettlementDto,
} from './dto/settlements.dto';

@Injectable()
export class SettlementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly groupsService: GroupsService,
    private readonly realtime?: RealtimeGateway,
  ) {}

  async createRequest(actorId: string, dto: CreateSettlementDto) {
    await this.groupsService.assertActiveMember(dto.groupId, actorId, 'MEMBER');
    if (dto.debtorId === dto.creditorId) {
      throw new BadRequestException('Debtor and creditor cannot be the same user');
    }
    if (actorId !== dto.debtorId && actorId !== dto.creditorId) {
      throw new ForbiddenException('Only the debtor or creditor can initiate a settlement');
    }

    const existing = await this.prisma.settlement.findUnique({
      where: { idempotencyKey: dto.idempotencyKey },
    });
    if (existing) {
      return this.serialize(existing);
    }

    const activeBetweenPair = await this.prisma.settlement.findFirst({
      where: {
        groupId: dto.groupId,
        debtorId: dto.debtorId,
        creditorId: dto.creditorId,
        status: { in: ['UNPAID', 'PAYMENT_REQUESTED', 'PENDING_APPROVAL'] },
      },
    });
    if (activeBetweenPair) {
      throw new ConflictException(
        'A settlement request is already active between these members',
      );
    }

    const amountMinor = BigInt(dto.amountMinor);
    if (amountMinor <= 0n) {
      throw new BadRequestException('Settlement amount must be positive');
    }

    await this.groupsService.assertActiveMember(dto.groupId, dto.debtorId);
    await this.groupsService.assertActiveMember(dto.groupId, dto.creditorId);

    const group = await this.prisma.group.findUnique({ where: { id: dto.groupId } });
    if (!group) throw new NotFoundException('Group not found');

    const initialStatus: SettlementStatus =
      actorId === dto.creditorId ? 'PAYMENT_REQUESTED' : 'UNPAID';

    return this.prisma.$transaction(async (tx) => {
      const settlement = await tx.settlement.create({
        data: {
          groupId: dto.groupId,
          debtorId: dto.debtorId,
          creditorId: dto.creditorId,
          amountMinor,
          currencyCode: group.currencyCode,
          minorUnitDigits: group.minorUnitDigits,
          status: initialStatus,
          note: dto.note?.trim(),
          idempotencyKey: dto.idempotencyKey,
        },
      });

      await tx.settlementEvent.create({
        data: {
          settlementId: settlement.id,
          actorId,
          fromStatus: initialStatus,
          toStatus: initialStatus,
          note: dto.note?.trim() ?? 'Settlement created',
        },
      });

      const recipientId = actorId === dto.creditorId ? dto.debtorId : dto.creditorId;
      await tx.notification.create({
        data: {
          userId: recipientId,
          groupId: dto.groupId,
          type: 'SETTLEMENT_REQUESTED',
          titleKey: 'notification.settlement_requested.title',
          bodyKey: 'notification.settlement_requested.body',
          paramsJson: { settlementId: settlement.id, amountMinor: amountMinor.toString() },
        },
      });

      await tx.groupActivity.create({
        data: {
          groupId: dto.groupId,
          actorId,
          action: 'PAYMENT_REQUESTED',
          entityType: 'SETTLEMENT',
          entityId: settlement.id,
          summary: `Initiated settlement of ${formatMinorAmount(amountMinor, group.currencyCode, group.minorUnitDigits)}`,
        },
      });

      this.realtime?.emitToGroup(dto.groupId, 'group:updated', {
        eventType: 'SETTLEMENT_CREATED',
        settlementId: settlement.id,
      });
      this.realtime?.emitToUser(recipientId, 'notification', {
        type: 'SETTLEMENT_REQUESTED',
        settlementId: settlement.id,
      });

      return this.serialize(settlement);
    });
  }

  async markAsPaid(settlementId: string, actorId: string, dto: MarkPaidDto) {
    const settlement = await this.prisma.settlement.findUnique({ where: { id: settlementId } });
    if (!settlement) throw new NotFoundException('Settlement not found');
    await this.groupsService.assertActiveMember(settlement.groupId, actorId);

    if (settlement.debtorId !== actorId) {
      throw new ForbiddenException('Only the debtor can mark a settlement as paid');
    }
    if (settlement.status !== 'UNPAID' && settlement.status !== 'PAYMENT_REQUESTED') {
      throw new ConflictException(`Cannot mark as paid from status ${settlement.status}`);
    }

    const nextAmount = dto.amountMinor ? BigInt(dto.amountMinor) : settlement.amountMinor;
    if (nextAmount <= 0n || nextAmount > settlement.amountMinor) {
      throw new BadRequestException('Payment amount must be > 0 and <= requested amount');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.settlement.updateMany({
        where: {
          id: settlementId,
          version: dto.version,
          status: { in: ['UNPAID', 'PAYMENT_REQUESTED'] },
        },
        data: {
          amountMinor: nextAmount,
          status: 'PENDING_APPROVAL',
          paymentMethod: dto.paymentMethod.trim(),
          paymentRef: dto.paymentRef?.trim(),
          note: dto.note?.trim() ?? settlement.note,
          markedPaidAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (updated.count === 0) {
        throw new ConflictException('Concurrent update or invalid settlement state');
      }

      await tx.settlementEvent.create({
        data: {
          settlementId,
          actorId,
          fromStatus: settlement.status,
          toStatus: 'PENDING_APPROVAL',
          note: `Marked paid via ${dto.paymentMethod.trim()} (awaiting receiver confirmation — not yet posted to ledger)`,
        },
      });

      await tx.notification.create({
        data: {
          userId: settlement.creditorId,
          groupId: settlement.groupId,
          type: 'SETTLEMENT_MARKED_PAID',
          titleKey: 'notification.settlement_marked_paid.title',
          bodyKey: 'notification.settlement_marked_paid.body',
          paramsJson: {
            settlementId,
            amountMinor: nextAmount.toString(),
            paymentMethod: dto.paymentMethod.trim(),
          },
        },
      });

      await tx.groupActivity.create({
        data: {
          groupId: settlement.groupId,
          actorId,
          action: 'PAYMENT_MARKED_PAID',
          entityType: 'SETTLEMENT',
          entityId: settlementId,
          summary: `Marked ${formatMinorAmount(nextAmount, settlement.currencyCode, settlement.minorUnitDigits)} as paid (${dto.paymentMethod.trim()}) — pending receiver approval`,
        },
      });

      const latest = await tx.settlement.findUniqueOrThrow({ where: { id: settlementId } });
      this.realtime?.emitToGroup(settlement.groupId, 'group:updated', {
        eventType: 'SETTLEMENT_MARKED_PAID',
        settlementId,
      });
      this.realtime?.emitToUser(settlement.creditorId, 'notification', {
        type: 'SETTLEMENT_MARKED_PAID',
        settlementId,
      });
      return this.serialize(latest);
    });
  }

  async approve(settlementId: string, actorId: string, dto: ApproveSettlementDto) {
    const settlement = await this.prisma.settlement.findUnique({ where: { id: settlementId } });
    if (!settlement) throw new NotFoundException('Settlement not found');
    await this.groupsService.assertActiveMember(settlement.groupId, actorId);

    if (settlement.creditorId !== actorId) {
      throw new ForbiddenException('Only the receiver (creditor) can approve this payment');
    }
    if (settlement.status !== 'PENDING_APPROVAL') {
      throw new ConflictException(`Cannot approve settlement in status ${settlement.status}`);
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.settlement.updateMany({
        where: {
          id: settlementId,
          version: dto.version,
          status: 'PENDING_APPROVAL',
        },
        data: {
          status: 'APPROVED',
          resolvedAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (updated.count === 0) {
        throw new ConflictException('Duplicate or concurrent approval detected');
      }

      // Post offsetting ledger entries ONLY upon receiver approval
      await tx.ledgerEntry.createMany({
        data: [
          {
            groupId: settlement.groupId,
            userId: settlement.debtorId,
            settlementId,
            entryType: 'SETTLEMENT_APPROVED',
            currencyCode: settlement.currencyCode,
            amountMinor: settlement.amountMinor, // Reduces debtor's negative balance
            description: `Settlement payment approved (${settlement.paymentMethod ?? 'transfer'})`,
          },
          {
            groupId: settlement.groupId,
            userId: settlement.creditorId,
            settlementId,
            entryType: 'SETTLEMENT_APPROVED',
            currencyCode: settlement.currencyCode,
            amountMinor: -settlement.amountMinor, // Reduces creditor's positive receivable
            description: `Settlement payment received (${settlement.paymentMethod ?? 'transfer'})`,
          },
        ],
      });

      await tx.settlementEvent.create({
        data: {
          settlementId,
          actorId,
          fromStatus: 'PENDING_APPROVAL',
          toStatus: 'APPROVED',
          note: dto.note?.trim() ?? 'Approved by receiver and posted to ledger',
        },
      });

      await tx.notification.create({
        data: {
          userId: settlement.debtorId,
          groupId: settlement.groupId,
          type: 'SETTLEMENT_APPROVED',
          titleKey: 'notification.settlement_approved.title',
          bodyKey: 'notification.settlement_approved.body',
          paramsJson: { settlementId, amountMinor: settlement.amountMinor.toString() },
        },
      });

      await tx.groupActivity.create({
        data: {
          groupId: settlement.groupId,
          actorId,
          action: 'PAYMENT_APPROVED',
          entityType: 'SETTLEMENT',
          entityId: settlementId,
          summary: `Approved settlement of ${formatMinorAmount(settlement.amountMinor, settlement.currencyCode, settlement.minorUnitDigits)}`,
        },
      });

      const updatedGroup = await tx.group.update({
        where: { id: settlement.groupId },
        data: { syncSequence: { increment: 1 } },
        select: { syncSequence: true },
      });

      await tx.syncEvent.create({
        data: {
          groupId: settlement.groupId,
          sequence: updatedGroup.syncSequence,
          eventType: 'SETTLEMENT_APPROVED',
          payloadJson: { settlementId },
        },
      });

      const latest = await tx.settlement.findUniqueOrThrow({ where: { id: settlementId } });
      this.realtime?.emitToGroup(settlement.groupId, 'group:updated', {
        eventType: 'SETTLEMENT_APPROVED',
        settlementId,
      });
      this.realtime?.emitToUser(settlement.debtorId, 'notification', {
        type: 'SETTLEMENT_APPROVED',
        settlementId,
      });
      return this.serialize(latest);
    });
  }

  async reject(settlementId: string, actorId: string, dto: RejectSettlementDto) {
    const settlement = await this.prisma.settlement.findUnique({ where: { id: settlementId } });
    if (!settlement) throw new NotFoundException('Settlement not found');
    await this.groupsService.assertActiveMember(settlement.groupId, actorId);

    if (settlement.creditorId !== actorId) {
      throw new ForbiddenException('Only the receiver (creditor) can reject this payment');
    }
    if (settlement.status !== 'PENDING_APPROVAL') {
      throw new ConflictException(`Cannot reject settlement in status ${settlement.status}`);
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.settlement.updateMany({
        where: { id: settlementId, version: dto.version, status: 'PENDING_APPROVAL' },
        data: {
          status: 'REJECTED',
          rejectionReason: dto.reason.trim(),
          resolvedAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (updated.count === 0) {
        throw new ConflictException('Concurrent modification detected');
      }

      await tx.settlementEvent.create({
        data: {
          settlementId,
          actorId,
          fromStatus: 'PENDING_APPROVAL',
          toStatus: 'REJECTED',
          note: dto.reason.trim(),
        },
      });

      await tx.notification.create({
        data: {
          userId: settlement.debtorId,
          groupId: settlement.groupId,
          type: 'SETTLEMENT_REJECTED',
          titleKey: 'notification.settlement_rejected.title',
          bodyKey: 'notification.settlement_rejected.body',
          paramsJson: { settlementId, reason: dto.reason.trim() },
        },
      });

      await tx.groupActivity.create({
        data: {
          groupId: settlement.groupId,
          actorId,
          action: 'PAYMENT_REJECTED',
          entityType: 'SETTLEMENT',
          entityId: settlementId,
          summary: `Rejected settlement: ${dto.reason.trim()}`,
        },
      });

      const latest = await tx.settlement.findUniqueOrThrow({ where: { id: settlementId } });
      this.realtime?.emitToGroup(settlement.groupId, 'group:updated', {
        eventType: 'SETTLEMENT_APPROVED',
        settlementId,
      });
      this.realtime?.emitToUser(settlement.debtorId, 'notification', {
        type: 'SETTLEMENT_APPROVED',
        settlementId,
      });
      return this.serialize(latest);
    });
  }

  async cancel(settlementId: string, actorId: string, dto: CancelSettlementDto) {
    const settlement = await this.prisma.settlement.findUnique({ where: { id: settlementId } });
    if (!settlement) throw new NotFoundException('Settlement not found');
    await this.groupsService.assertActiveMember(settlement.groupId, actorId);

    if (settlement.debtorId !== actorId && settlement.creditorId !== actorId) {
      throw new ForbiddenException('Only the payer or receiver involved can cancel this settlement');
    }

    if (!['UNPAID', 'PAYMENT_REQUESTED', 'PENDING_APPROVAL'].includes(settlement.status)) {
      throw new ConflictException(`Cannot cancel settlement in status ${settlement.status}`);
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.settlement.updateMany({
        where: {
          id: settlementId,
          version: dto.version,
          status: { in: ['UNPAID', 'PAYMENT_REQUESTED', 'PENDING_APPROVAL'] },
        },
        data: {
          status: 'CANCELLED',
          resolvedAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (updated.count === 0) {
        throw new ConflictException('Concurrent modification detected');
      }

      await tx.settlementEvent.create({
        data: {
          settlementId,
          actorId,
          fromStatus: settlement.status,
          toStatus: 'CANCELLED',
          note: dto.reason?.trim() ?? 'Cancelled',
        },
      });

      const latest = await tx.settlement.findUniqueOrThrow({ where: { id: settlementId } });
      this.realtime?.emitToGroup(settlement.groupId, 'group:updated', {
        eventType: 'SETTLEMENT_APPROVED',
        settlementId,
      });
      this.realtime?.emitToUser(settlement.debtorId, 'notification', {
        type: 'SETTLEMENT_APPROVED',
        settlementId,
      });
      return this.serialize(latest);
    });
  }

  async report(settlementId: string, actorId: string, dto: ReportSettlementDto) {
    const settlement = await this.prisma.settlement.findUnique({ where: { id: settlementId } });
    if (!settlement) throw new NotFoundException('Settlement not found');
    await this.groupsService.assertActiveMember(settlement.groupId, actorId);

    if (settlement.debtorId !== actorId && settlement.creditorId !== actorId) {
      throw new ForbiddenException('Only the debtor or creditor in this settlement can report it');
    }

    const admins = await this.prisma.groupMember.findMany({
      where: { groupId: settlement.groupId, status: 'ACTIVE', role: { in: ['OWNER', 'ADMIN'] } },
      select: { userId: true },
    });
    const recipientIds = Array.from(
      new Set([settlement.debtorId, settlement.creditorId, ...admins.map((a) => a.userId)]),
    ).filter((id) => id !== actorId);

    await this.prisma.$transaction(async (tx) => {
      await tx.groupActivity.create({
        data: {
          groupId: settlement.groupId,
          actorId,
          action: 'SETTLEMENT_REPORTED',
          entityType: 'SETTLEMENT',
          entityId: settlementId,
          summary: `Reported settlement (${formatMinorAmount(settlement.amountMinor, settlement.currencyCode, settlement.minorUnitDigits)}): ${dto.reason.trim()}`,
        },
      });
      if (recipientIds.length > 0) {
        await tx.notification.createMany({
          data: recipientIds.map((uid) => ({
            userId: uid,
            groupId: settlement.groupId,
            type: 'SETTLEMENT_REJECTED',
            titleKey: 'notification.settlement_reported.title',
            bodyKey: 'notification.settlement_reported.body',
            paramsJson: { settlementId, reason: dto.reason.trim() },
          })),
        });
      }
    });

    this.realtime?.emitToGroup(settlement.groupId, 'group:updated', {
      eventType: 'SETTLEMENT_REPORTED',
      settlementId,
    });
    for (const uid of recipientIds) {
      this.realtime?.emitToUser(uid, 'notification', {
        type: 'SETTLEMENT_REPORTED',
        settlementId,
      });
    }

    return { reported: true, settlementId };
  }

  async listForGroup(groupId: string, userId: string) {
    await this.groupsService.assertActiveMember(groupId, userId);
    const items = await this.prisma.settlement.findMany({
      where: { groupId },
      include: {
        debtor: { select: { id: true, fullName: true } },
        creditor: { select: { id: true, fullName: true } },
        events: { orderBy: { createdAt: 'asc' } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return items.map((s) => this.serialize(s));
  }

  async listPendingApprovalsForUser(userId: string) {
    const items = await this.prisma.settlement.findMany({
      where: { creditorId: userId, status: 'PENDING_APPROVAL' },
      include: {
        group: { select: { id: true, name: true } },
        debtor: { select: { id: true, fullName: true } },
      },
      orderBy: { markedPaidAt: 'desc' },
    });
    return items.map((s) => this.serialize(s));
  }

  private serialize<T extends { amountMinor: bigint }>(item: T) {
    return {
      ...item,
      amountMinor: item.amountMinor.toString(),
    };
  }
}

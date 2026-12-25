import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { SplitMethod } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  allocateByBasisPoints,
  allocateByWeights,
  allocateEqual,
  formatMinorAmount,
} from '../../common/money';
import { PrismaService } from '../../prisma/prisma.service';
import { GroupsService } from '../groups/groups.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import type {
  CreateExpenseDto,
  ReportExpenseDto,
  ReverseExpenseDto,
  SplitInputDto,
  UpdateExpenseDto,
} from './dto/expenses.dto';

export interface ComputedSplit {
  userId: string;
  owedAmountMinor: bigint;
  shareWeight: number | null;
  percentageBps: number | null;
  isParticipant: boolean;
}

export function computeSplits(
  amountMinor: bigint,
  method: SplitMethod,
  inputs: SplitInputDto[],
): ComputedSplit[] {
  if (amountMinor <= 0n) {
    throw new BadRequestException('Expense amount must be positive');
  }
  if (inputs.length === 0) {
    throw new BadRequestException('At least one split participant is required');
  }

  // Deterministic ordering by userId so rounding remainder is always deterministic
  const sorted = [...inputs].sort((a, b) => a.userId.localeCompare(b.userId));

  if (method === 'PERSONAL') {
    if (sorted.length !== 1) {
      throw new BadRequestException('PERSONAL expense must have exactly 1 participant');
    }
    return [
      {
        userId: sorted[0].userId,
        owedAmountMinor: amountMinor,
        shareWeight: null,
        percentageBps: null,
        isParticipant: true,
      },
    ];
  }

  if (method === 'EQUAL') {
    const shares = allocateEqual(amountMinor, sorted.length);
    return sorted.map((s, idx) => ({
      userId: s.userId,
      owedAmountMinor: shares[idx],
      shareWeight: 1,
      percentageBps: null,
      isParticipant: true,
    }));
  }

  if (method === 'SELECTED') {
    const active = sorted.filter((s) => s.isParticipant !== false);
    if (active.length === 0) {
      throw new BadRequestException('SELECTED split requires at least one active participant');
    }
    const shares = allocateEqual(amountMinor, active.length);
    const activeMap = new Map(active.map((s, idx) => [s.userId, shares[idx]]));
    return sorted.map((s) => ({
      userId: s.userId,
      owedAmountMinor: activeMap.get(s.userId) ?? 0n,
      shareWeight: null,
      percentageBps: null,
      isParticipant: activeMap.has(s.userId),
    }));
  }

  if (method === 'PERCENTAGE') {
    const bps = sorted.map((s) => {
      if (s.percentageBps === undefined || s.percentageBps < 0) {
        throw new BadRequestException('Each split must provide non-negative percentageBps');
      }
      return s.percentageBps;
    });
    try {
      const shares = allocateByBasisPoints(amountMinor, bps);
      return sorted.map((s, idx) => ({
        userId: s.userId,
        owedAmountMinor: shares[idx],
        shareWeight: null,
        percentageBps: bps[idx],
        isParticipant: shares[idx] > 0n,
      }));
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Invalid percentages');
    }
  }

  if (method === 'SHARES') {
    const milliWeights = sorted.map((s) => {
      if (s.shareWeight === undefined || s.shareWeight < 0) {
        throw new BadRequestException('Each split must provide non-negative shareWeight');
      }
      return Math.round(s.shareWeight * 1000);
    });
    try {
      const shares = allocateByWeights(
        amountMinor,
        milliWeights.map((w) => BigInt(w)),
      );
      return sorted.map((s, idx) => ({
        userId: s.userId,
        owedAmountMinor: shares[idx],
        shareWeight: milliWeights[idx],
        percentageBps: null,
        isParticipant: shares[idx] > 0n,
      }));
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Invalid share weights');
    }
  }

  // UNEQUAL or CUSTOM: exact amounts provided by caller
  let sum = 0n;
  const computed = sorted.map((s) => {
    if (!s.owedAmountMinor) {
      throw new BadRequestException(`${method} split requires owedAmountMinor for every entry`);
    }
    const amt = BigInt(s.owedAmountMinor);
    if (amt < 0n) {
      throw new BadRequestException('owedAmountMinor cannot be negative');
    }
    sum += amt;
    return {
      userId: s.userId,
      owedAmountMinor: amt,
      shareWeight: null,
      percentageBps: null,
      isParticipant: amt > 0n,
    };
  });

  if (sum !== amountMinor) {
    throw new BadRequestException(
      `Allocated shares (${sum.toString()}) must equal expense amount (${amountMinor.toString()})`,
    );
  }

  return computed;
}

function validateMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 4) return false;
  if (mimeType === 'application/pdf') {
    return buffer.subarray(0, 4).toString('ascii') === '%PDF';
  }
  if (mimeType === 'image/png') {
    return (
      buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
    );
  }
  if (mimeType === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly groupsService: GroupsService,
    private readonly realtime?: RealtimeGateway,
  ) {}

  async createExpense(actorId: string, dto: CreateExpenseDto) {
    await this.groupsService.assertActiveMember(dto.groupId, actorId, 'MEMBER');

    if (dto.idempotencyKey) {
      const existing = await this.prisma.expense.findUnique({
        where: { idempotencyKey: dto.idempotencyKey },
        include: { payers: true, splits: true },
      });
      if (existing) {
        return this.serializeExpense(existing);
      }
    }

    const amountMinor = BigInt(dto.amountMinor);
    if (amountMinor <= 0n) {
      throw new BadRequestException('Expense amount must be positive');
    }

    const payerSum = dto.payers.reduce((acc, p) => {
      const amt = BigInt(p.paidAmountMinor);
      if (amt <= 0n) throw new BadRequestException('Payer amount must be positive');
      return acc + amt;
    }, 0n);

    if (payerSum !== amountMinor) {
      throw new BadRequestException(
        `Total paid (${payerSum.toString()}) must equal expense amount (${amountMinor.toString()})`,
      );
    }

    if (dto.payers.length === 1 && dto.payers[0].userId !== actorId) {
      throw new ForbiddenException(
        'Single-payer expense must be paid from your own account. Use multiple payers when paying together.',
      );
    }

    const isPersonalOnly = Boolean(dto.isPersonalOnly) || dto.splitMethod === 'PERSONAL';
    const computedSplits = computeSplits(amountMinor, dto.splitMethod, dto.splits);

    // Verify all referenced users are active group members
    const referencedIds = Array.from(
      new Set([...dto.payers.map((p) => p.userId), ...computedSplits.map((s) => s.userId)]),
    );
    const activeMembers = await this.prisma.groupMember.findMany({
      where: { groupId: dto.groupId, userId: { in: referencedIds }, status: 'ACTIVE' },
      select: { userId: true },
    });
    if (activeMembers.length !== referencedIds.length) {
      throw new BadRequestException('All payers and split participants must be active group members');
    }

    const group = await this.prisma.group.findUnique({ where: { id: dto.groupId } });
    if (!group) throw new NotFoundException('Group not found');

    const currencyCode = (dto.currencyCode ?? group.currencyCode).toUpperCase();

    return this.prisma.$transaction(async (tx) => {
      const expense = await tx.expense.create({
        data: {
          groupId: dto.groupId,
          title: dto.title.trim(),
          description: dto.description?.trim(),
          amountMinor,
          currencyCode,
          minorUnitDigits: group.minorUnitDigits,
          category: dto.category.trim(),
          expenseDate: new Date(dto.expenseDate),
          splitMethod: dto.splitMethod,
          isPersonalOnly,
          idempotencyKey: dto.idempotencyKey,
          createdById: actorId,
          lastModifiedById: actorId,
          payers: {
            create: dto.payers.map((p) => ({
              userId: p.userId,
              paidAmountMinor: BigInt(p.paidAmountMinor),
            })),
          },
          splits: {
            create: computedSplits.map((s) => ({
              userId: s.userId,
              owedAmountMinor: s.owedAmountMinor,
              shareWeight: s.shareWeight,
              percentageBps: s.percentageBps,
              isParticipant: s.isParticipant,
            })),
          },
        },
        include: { payers: true, splits: true },
      });

      if (!isPersonalOnly) {
        const ledgerRows = [
          ...dto.payers.map((p) => ({
            groupId: dto.groupId,
            userId: p.userId,
            expenseId: expense.id,
            entryType: 'EXPENSE_PAID' as const,
            currencyCode,
            amountMinor: BigInt(p.paidAmountMinor),
            description: `Paid for: ${expense.title}`,
          })),
          ...computedSplits
            .filter((s) => s.owedAmountMinor > 0n)
            .map((s) => ({
              groupId: dto.groupId,
              userId: s.userId,
              expenseId: expense.id,
              entryType: 'EXPENSE_SHARE' as const,
              currencyCode,
              amountMinor: -s.owedAmountMinor,
              description: `Share of: ${expense.title}`,
            })),
        ];

        await tx.ledgerEntry.createMany({ data: ledgerRows });
      }

      await tx.groupActivity.create({
        data: {
          groupId: dto.groupId,
          actorId,
          action: 'EXPENSE_CREATED',
          entityType: 'EXPENSE',
          entityId: expense.id,
          summary: `Added expense "${expense.title}" (${formatMinorAmount(amountMinor, currencyCode, group.minorUnitDigits)})`,
        },
      });

      const updatedGroup = await tx.group.update({
        where: { id: dto.groupId },
        data: { syncSequence: { increment: 1 } },
        select: { syncSequence: true },
      });

      await tx.syncEvent.create({
        data: {
          groupId: dto.groupId,
          sequence: updatedGroup.syncSequence,
          eventType: 'EXPENSE_CREATED',
          payloadJson: { expenseId: expense.id, title: expense.title },
        },
      });

      const formattedAmt = formatMinorAmount(amountMinor, currencyCode, group.minorUnitDigits);
      const notifyUserIds = Array.from(
        new Set([
          ...dto.payers.map((p) => p.userId),
          ...computedSplits.filter((s) => s.owedAmountMinor > 0n).map((s) => s.userId),
        ]),
      ).filter((uid) => uid !== actorId);

      if (!dto.isPersonalOnly && notifyUserIds.length > 0) {
        await tx.notification.createMany({
          data: notifyUserIds.map((uid) => ({
            userId: uid,
            groupId: dto.groupId,
            type: 'EXPENSE_CREATED',
            titleKey: 'notification.expense_created.title',
            bodyKey: 'notification.expense_created.body',
            paramsJson: {
              expenseId: expense.id,
              groupId: dto.groupId,
              title: expense.title,
              amountFormatted: formattedAmt,
            },
          })),
        });
      }

      this.realtime?.emitToGroup(dto.groupId, 'group:updated', {
        eventType: 'EXPENSE_CREATED',
        expenseId: expense.id,
      });

      if (!dto.isPersonalOnly) {
        for (const uid of notifyUserIds) {
          this.realtime?.emitToUser(uid, 'notification', {
            type: 'EXPENSE_CREATED',
            groupId: dto.groupId,
            preview: `New expense "${expense.title}" (${formattedAmt})`,
          });
        }
      }

      return this.serializeExpense(expense);
    });
  }

  async listGroupExpenses(groupId: string, userId: string) {
    await this.groupsService.assertActiveMember(groupId, userId);
    const expenses = await this.prisma.expense.findMany({
      where: {
        groupId,
        OR: [{ isPersonalOnly: false }, { createdById: userId }],
      },
      include: {
        payers: { include: { user: { select: { id: true, fullName: true } } } },
        splits: { include: { user: { select: { id: true, fullName: true } } } },
        receipts: { select: { id: true, originalFilename: true, mimeType: true, sizeBytes: true } },
      },
      orderBy: { expenseDate: 'desc' },
    });
    return expenses.map((e) => this.serializeExpense(e));
  }

  async reverseExpense(expenseId: string, actorId: string, dto: ReverseExpenseDto) {
    const expense = await this.prisma.expense.findUnique({
      where: { id: expenseId },
      include: { ledgerEntries: true },
    });
    if (!expense) throw new NotFoundException('Expense not found');

    const member = await this.groupsService.assertActiveMember(expense.groupId, actorId, 'MEMBER');
    const isAdminOrOwner = member.role === 'ADMIN' || member.role === 'OWNER';
    if (expense.createdById !== actorId && !isAdminOrOwner) {
      throw new ForbiddenException('Only the expense creator or group admin can reverse/delete');
    }

    if (expense.status !== 'POSTED') {
      throw new ConflictException(`Expense is already ${expense.status}`);
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.expense.updateMany({
        where: { id: expenseId, status: 'POSTED', version: expense.version },
        data: {
          status: 'REVERSED',
          lastModifiedById: actorId,
          version: { increment: 1 },
        },
      });
      if (updated.count === 0) {
        throw new ConflictException('Concurrent modification detected');
      }

      if (expense.ledgerEntries.length > 0) {
        await tx.ledgerEntry.createMany({
          data: expense.ledgerEntries.map((entry) => ({
            groupId: entry.groupId,
            userId: entry.userId,
            expenseId: expense.id,
            entryType: 'EXPENSE_REVERSAL',
            currencyCode: entry.currencyCode,
            amountMinor: -entry.amountMinor,
            description: `Reversal (${dto.reason ?? 'voided'}): ${entry.description}`,
          })),
        });
      }

      await tx.groupActivity.create({
        data: {
          groupId: expense.groupId,
          actorId,
          action: 'EXPENSE_REVERSED',
          entityType: 'EXPENSE',
          entityId: expense.id,
          summary: `Reversed expense "${expense.title}"`,
        },
      });

      if (expense.createdById !== actorId) {
        await tx.notification.create({
          data: {
            userId: expense.createdById,
            groupId: expense.groupId,
            type: 'EXPENSE_REVERSED',
            titleKey: 'notification.expense_reversed.title',
            bodyKey: 'notification.expense_reversed.body',
            paramsJson: { expenseId: expense.id, title: expense.title },
          },
        });
      }

      const updatedGroup = await tx.group.update({
        where: { id: expense.groupId },
        data: { syncSequence: { increment: 1 } },
        select: { syncSequence: true },
      });

      await tx.syncEvent.create({
        data: {
          groupId: expense.groupId,
          sequence: updatedGroup.syncSequence,
          eventType: 'EXPENSE_REVERSED',
          payloadJson: { expenseId: expense.id },
        },
      });

      this.realtime?.emitToGroup(expense.groupId, 'group:updated', {
        eventType: 'EXPENSE_REVERSED',
        expenseId: expense.id,
      });
      if (expense.createdById !== actorId) {
        this.realtime?.emitToUser(expense.createdById, 'notification', {
          type: 'EXPENSE_REVERSED',
          preview: `Admin reversed "${expense.title}". Please review and re-add if needed.`,
        });
      }

      return { reversed: true, expenseId: expense.id };
    });
  }

  async updateExpense(expenseId: string, actorId: string, dto: UpdateExpenseDto) {
    const existing = await this.prisma.expense.findUnique({ where: { id: expenseId } });
    if (!existing) throw new NotFoundException('Expense not found');
    if (existing.status !== 'POSTED') {
      throw new ConflictException(`Cannot edit expense in status ${existing.status}`);
    }

    await this.groupsService.assertActiveMember(existing.groupId, actorId, 'MEMBER');
    if (existing.createdById !== actorId) {
      throw new ForbiddenException('Only the user who added this expense can edit it');
    }

    const amountMinor = BigInt(dto.amountMinor);
    if (amountMinor <= 0n) throw new BadRequestException('Expense amount must be positive');

    const payerSum = dto.payers.reduce((acc, p) => {
      const amt = BigInt(p.paidAmountMinor);
      if (amt <= 0n) throw new BadRequestException('Payer amount must be positive');
      return acc + amt;
    }, 0n);
    if (payerSum !== amountMinor) {
      throw new BadRequestException('Total paid must equal expense amount');
    }
    if (dto.payers.length === 1 && dto.payers[0].userId !== existing.createdById) {
      throw new ForbiddenException('Single-payer expense must belong to the creator');
    }

    const isPersonalOnly = Boolean(dto.isPersonalOnly) || dto.splitMethod === 'PERSONAL';
    const computedSplits = computeSplits(amountMinor, dto.splitMethod, dto.splits);

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.ledgerEntry.deleteMany({ where: { expenseId } });
      await tx.expensePayer.deleteMany({ where: { expenseId } });
      await tx.expenseSplit.deleteMany({ where: { expenseId } });

      const expense = await tx.expense.update({
        where: { id: expenseId },
        data: {
          title: dto.title.trim(),
          description: dto.description?.trim(),
          amountMinor,
          category: dto.category.trim(),
          expenseDate: new Date(dto.expenseDate),
          splitMethod: dto.splitMethod,
          isPersonalOnly,
          lastModifiedById: actorId,
          version: { increment: 1 },
          payers: {
            create: dto.payers.map((p) => ({
              userId: p.userId,
              paidAmountMinor: BigInt(p.paidAmountMinor),
            })),
          },
          splits: {
            create: computedSplits.map((s) => ({
              userId: s.userId,
              owedAmountMinor: s.owedAmountMinor,
              shareWeight: s.shareWeight,
              percentageBps: s.percentageBps,
              isParticipant: s.isParticipant,
            })),
          },
        },
        include: { payers: true, splits: true },
      });

      if (!isPersonalOnly) {
        await tx.ledgerEntry.createMany({
          data: [
            ...dto.payers.map((p) => ({
              groupId: existing.groupId,
              userId: p.userId,
              expenseId: expense.id,
              entryType: 'EXPENSE_PAID' as const,
              currencyCode: existing.currencyCode,
              amountMinor: BigInt(p.paidAmountMinor),
              description: `Paid for: ${expense.title}`,
            })),
            ...computedSplits
              .filter((s) => s.owedAmountMinor > 0n)
              .map((s) => ({
                groupId: existing.groupId,
                userId: s.userId,
                expenseId: expense.id,
                entryType: 'EXPENSE_SHARE' as const,
                currencyCode: existing.currencyCode,
                amountMinor: -s.owedAmountMinor,
                description: `Share of: ${expense.title}`,
              })),
          ],
        });
      }

      await tx.groupActivity.create({
        data: {
          groupId: existing.groupId,
          actorId,
          action: 'EXPENSE_UPDATED',
          entityType: 'EXPENSE',
          entityId: expense.id,
          summary: `Edited expense "${expense.title}" (${formatMinorAmount(amountMinor, existing.currencyCode, existing.minorUnitDigits)})`,
          changesJson: {
            previousTitle: existing.title,
            previousAmountMinor: existing.amountMinor.toString(),
            newTitle: expense.title,
            newAmountMinor: amountMinor.toString(),
          },
        },
      });

      const updatedGroup = await tx.group.update({
        where: { id: existing.groupId },
        data: { syncSequence: { increment: 1 } },
        select: { syncSequence: true },
      });

      await tx.syncEvent.create({
        data: {
          groupId: existing.groupId,
          sequence: updatedGroup.syncSequence,
          eventType: 'EXPENSE_UPDATED',
          payloadJson: { expenseId: expense.id },
        },
      });

      const formattedAmt = formatMinorAmount(amountMinor, existing.currencyCode, existing.minorUnitDigits);
      const notifyUserIds = Array.from(
        new Set([
          ...dto.payers.map((p) => p.userId),
          ...computedSplits.filter((s) => s.owedAmountMinor > 0n).map((s) => s.userId),
        ]),
      ).filter((uid) => uid !== actorId);

      if (!isPersonalOnly && notifyUserIds.length > 0) {
        await tx.notification.createMany({
          data: notifyUserIds.map((uid) => ({
            userId: uid,
            groupId: existing.groupId,
            type: 'EXPENSE_UPDATED',
            titleKey: 'notification.expense_updated.title',
            bodyKey: 'notification.expense_updated.body',
            paramsJson: {
              expenseId: expense.id,
              groupId: existing.groupId,
              title: expense.title,
              amountFormatted: formattedAmt,
            },
          })),
        });
      }

      return { expense, notifyUserIds, formattedAmt };
    });

    this.realtime?.emitToGroup(existing.groupId, 'group:updated', {
      eventType: 'EXPENSE_UPDATED',
      expenseId: updated.expense.id,
    });
    if (!isPersonalOnly) {
      for (const uid of updated.notifyUserIds) {
        this.realtime?.emitToUser(uid, 'notification', {
          type: 'EXPENSE_UPDATED',
          groupId: existing.groupId,
          preview: `Updated expense "${updated.expense.title}" (${updated.formattedAmt})`,
        });
      }
    }

    return this.serializeExpense(updated.expense);
  }

  async reportExpense(expenseId: string, actorId: string, dto: ReportExpenseDto) {
    const expense = await this.prisma.expense.findUnique({ where: { id: expenseId } });
    if (!expense) throw new NotFoundException('Expense not found');
    await this.groupsService.assertActiveMember(expense.groupId, actorId);

    const admins = await this.prisma.groupMember.findMany({
      where: { groupId: expense.groupId, status: 'ACTIVE', role: { in: ['OWNER', 'ADMIN'] } },
      select: { userId: true },
    });

    const recipientIds = Array.from(
      new Set([expense.createdById, ...admins.map((a) => a.userId)]),
    ).filter((id) => id !== actorId);

    await this.prisma.$transaction(async (tx) => {
      await tx.groupActivity.create({
        data: {
          groupId: expense.groupId,
          actorId,
          action: 'EXPENSE_REPORTED',
          entityType: 'EXPENSE',
          entityId: expense.id,
          summary: `Reported issue on "${expense.title}": ${dto.reason.trim()}`,
        },
      });

      if (recipientIds.length > 0) {
        await tx.notification.createMany({
          data: recipientIds.map((uid) => ({
            userId: uid,
            groupId: expense.groupId,
            type: 'EXPENSE_UPDATED',
            titleKey: 'notification.expense_reported.title',
            bodyKey: 'notification.expense_reported.body',
            paramsJson: {
              expenseId: expense.id,
              title: expense.title,
              reason: dto.reason.trim(),
            },
          })),
        });
      }
    });

    this.realtime?.emitToGroup(expense.groupId, 'group:updated', {
      eventType: 'EXPENSE_REPORTED',
      expenseId: expense.id,
    });
    for (const uid of recipientIds) {
      this.realtime?.emitToUser(uid, 'notification', { expenseId: expense.id });
    }

    return { reported: true, expenseId: expense.id };
  }

  async attachReceipt(
    expenseId: string,
    actorId: string,
    file: { originalname: string; mimetype: string; size: number; buffer: Buffer },
  ) {
    const expense = await this.prisma.expense.findUnique({ where: { id: expenseId } });
    if (!expense) throw new NotFoundException('Expense not found');
    await this.groupsService.assertActiveMember(expense.groupId, actorId, 'MEMBER');

    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.mimetype)) {
      throw new BadRequestException('Unsupported receipt file type');
    }
    const maxBytes = Number(process.env.MAX_UPLOAD_BYTES ?? 5242880);
    if (file.size > maxBytes) {
      throw new BadRequestException('Receipt file exceeds maximum allowed size');
    }
    if (!validateMagicBytes(file.buffer, file.mimetype)) {
      throw new BadRequestException('File contents do not match declared MIME type');
    }

    const uploadDir = process.env.UPLOAD_DIR ?? './uploads';
    await mkdir(uploadDir, { recursive: true });
    const ext = file.mimetype === 'application/pdf' ? 'pdf' : file.mimetype.split('/')[1];
    const storedFilename = `${randomUUID()}.${ext}`;
    await writeFile(join(uploadDir, storedFilename), file.buffer);

    const sha256Checksum = createHash('sha256').update(file.buffer).digest('hex');

    return this.prisma.receiptAttachment.create({
      data: {
        expenseId,
        uploadedById: actorId,
        originalFilename: file.originalname.slice(0, 255),
        storedFilename,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        sha256Checksum,
      },
    });
  }

  private serializeExpense(expense: {
    amountMinor: bigint;
    payers?: Array<{ paidAmountMinor: bigint; [k: string]: unknown }>;
    splits?: Array<{ owedAmountMinor: bigint; [k: string]: unknown }>;
    [k: string]: unknown;
  }) {
    return {
      ...expense,
      amountMinor: expense.amountMinor.toString(),
      ...(expense.payers
        ? {
            payers: expense.payers.map((p) => ({
              ...p,
              paidAmountMinor: p.paidAmountMinor.toString(),
            })),
          }
        : {}),
      ...(expense.splits
        ? {
            splits: expense.splits.map((s) => ({
              ...s,
              owedAmountMinor: s.owedAmountMinor.toString(),
            })),
          }
        : {}),
    };
  }
}

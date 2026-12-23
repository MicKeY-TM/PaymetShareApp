import { Injectable, NotFoundException } from '@nestjs/common';
import { formatMinorAmount } from '../../common/money';
import { PrismaService } from '../../prisma/prisma.service';
import { GroupsService } from '../groups/groups.service';

export interface MemberBalance {
  userId: string;
  fullName: string;
  totalPaidMinor: bigint;
  totalConsumedMinor: bigint;
  totalSettledOutMinor: bigint;
  totalSettledInMinor: bigint;
  netBalanceMinor: bigint;
  owedMinor: bigint;
  receivableMinor: bigint;
  explanation: string;
}

export interface SuggestedSettlement {
  fromUserId: string;
  fromName: string;
  toUserId: string;
  toName: string;
  amountMinor: bigint;
}

export function computeMinCashFlowSettlements(
  balances: Array<{ userId: string; fullName: string; netBalanceMinor: bigint }>,
): SuggestedSettlement[] {
  const debtors = balances
    .filter((b) => b.netBalanceMinor < 0n)
    .map((b) => ({ userId: b.userId, fullName: b.fullName, remaining: -b.netBalanceMinor }))
    .sort((a, b) => (b.remaining > a.remaining ? 1 : b.remaining < a.remaining ? -1 : 0));

  const creditors = balances
    .filter((b) => b.netBalanceMinor > 0n)
    .map((b) => ({ userId: b.userId, fullName: b.fullName, remaining: b.netBalanceMinor }))
    .sort((a, b) => (b.remaining > a.remaining ? 1 : b.remaining < a.remaining ? -1 : 0));

  const suggestions: SuggestedSettlement[] = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const d = debtors[i];
    const c = creditors[j];
    const transfer = d.remaining < c.remaining ? d.remaining : c.remaining;

    if (transfer > 0n) {
      suggestions.push({
        fromUserId: d.userId,
        fromName: d.fullName,
        toUserId: c.userId,
        toName: c.fullName,
        amountMinor: transfer,
      });
      d.remaining -= transfer;
      c.remaining -= transfer;
    }

    if (d.remaining === 0n) i++;
    if (c.remaining === 0n) j++;
  }

  return suggestions;
}

@Injectable()
export class LedgerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly groupsService: GroupsService,
  ) {}

  async getGroupBalances(groupId: string, userId: string) {
    await this.groupsService.assertActiveMember(groupId, userId);

    const group = await this.prisma.group.findUnique({
      where: { id: groupId },
      include: {
        members: {
          where: { status: 'ACTIVE' },
          include: { user: { select: { id: true, fullName: true } } },
        },
      },
    });
    if (!group) throw new NotFoundException('Group not found');

    const entries = await this.prisma.ledgerEntry.findMany({
      where: { groupId, currencyCode: group.currencyCode },
    });

    const stats = new Map<
      string,
      {
        fullName: string;
        paid: bigint;
        consumed: bigint;
        settledOut: bigint;
        settledIn: bigint;
        net: bigint;
      }
    >();

    for (const m of group.members) {
      stats.set(m.userId, {
        fullName: m.user.fullName,
        paid: 0n,
        consumed: 0n,
        settledOut: 0n,
        settledIn: 0n,
        net: 0n,
      });
    }

    for (const e of entries) {
      const s = stats.get(e.userId) ?? {
        fullName: 'Former Member',
        paid: 0n,
        consumed: 0n,
        settledOut: 0n,
        settledIn: 0n,
        net: 0n,
      };
      s.net += e.amountMinor;
      if (e.entryType === 'EXPENSE_PAID') {
        s.paid += e.amountMinor;
      } else if (e.entryType === 'EXPENSE_SHARE') {
        s.consumed += -e.amountMinor;
      } else if (e.entryType === 'EXPENSE_REVERSAL') {
        // Reversal offsets either paid or consumed depending on sign
        if (e.amountMinor < 0n) s.paid += e.amountMinor;
        else s.consumed -= e.amountMinor;
      } else if (e.entryType === 'SETTLEMENT_APPROVED') {
        if (e.amountMinor > 0n) s.settledOut += e.amountMinor;
        else s.settledIn += -e.amountMinor;
      }
      stats.set(e.userId, s);
    }

    const balances: MemberBalance[] = Array.from(stats.entries()).map(([uid, s]) => {
      const owedMinor = s.net < 0n ? -s.net : 0n;
      const receivableMinor = s.net > 0n ? s.net : 0n;
      const statusText =
        s.net > 0n
          ? `Receives ${formatMinorAmount(receivableMinor, group.currencyCode, group.minorUnitDigits)}`
          : s.net < 0n
            ? `Owes ${formatMinorAmount(owedMinor, group.currencyCode, group.minorUnitDigits)}`
            : 'Settled up';
      return {
        userId: uid,
        fullName: s.fullName,
        totalPaidMinor: s.paid,
        totalConsumedMinor: s.consumed,
        totalSettledOutMinor: s.settledOut,
        totalSettledInMinor: s.settledIn,
        netBalanceMinor: s.net,
        owedMinor,
        receivableMinor,
        explanation: `Paid ${formatMinorAmount(s.paid, group.currencyCode, group.minorUnitDigits)}, consumed ${formatMinorAmount(s.consumed, group.currencyCode, group.minorUnitDigits)} => ${statusText}`,
      };
    });

    const netSum = balances.reduce((acc, b) => acc + b.netBalanceMinor, 0n);
    const suggestions = computeMinCashFlowSettlements(balances);

    return {
      groupId,
      currencyCode: group.currencyCode,
      minorUnitDigits: group.minorUnitDigits,
      zeroSumVerified: netSum === 0n,
      netSumMinor: netSum.toString(),
      balances: balances.map((b) => ({
        ...b,
        totalPaidMinor: b.totalPaidMinor.toString(),
        totalConsumedMinor: b.totalConsumedMinor.toString(),
        totalSettledOutMinor: b.totalSettledOutMinor.toString(),
        totalSettledInMinor: b.totalSettledInMinor.toString(),
        netBalanceMinor: b.netBalanceMinor.toString(),
        owedMinor: b.owedMinor.toString(),
        receivableMinor: b.receivableMinor.toString(),
      })),
      suggestedSettlements: suggestions.map((s) => ({
        ...s,
        amountMinor: s.amountMinor.toString(),
      })),
    };
  }

  async getDashboardSummary(userId: string) {
    const memberships = await this.prisma.groupMember.findMany({
      where: { userId, status: 'ACTIVE' },
      include: { group: { select: { id: true, name: true, currencyCode: true, minorUnitDigits: true } } },
    });
    const groupIds = memberships.map((m) => m.groupId);

    const ledgerByGroup =
      groupIds.length > 0
        ? await this.prisma.ledgerEntry.groupBy({
            by: ['groupId', 'currencyCode'],
            where: { groupId: { in: groupIds }, userId },
            _sum: { amountMinor: true },
          })
        : [];

    const owedByCurrency = new Map<string, bigint>();
    const receivableByCurrency = new Map<string, bigint>();

    for (const row of ledgerByGroup) {
      const net = row._sum.amountMinor ?? 0n;
      if (net < 0n) {
        owedByCurrency.set(row.currencyCode, (owedByCurrency.get(row.currencyCode) ?? 0n) + -net);
      } else if (net > 0n) {
        receivableByCurrency.set(
          row.currencyCode,
          (receivableByCurrency.get(row.currencyCode) ?? 0n) + net,
        );
      }
    }

    const currencies = Array.from(
      new Set([...owedByCurrency.keys(), ...receivableByCurrency.keys()]),
    );

    const [pendingApprovalsCount, outgoingPendingCount, recentActivities] = await Promise.all([
      this.prisma.settlement.count({
        where: { creditorId: userId, status: 'PENDING_APPROVAL' },
      }),
      this.prisma.settlement.count({
        where: { debtorId: userId, status: { in: ['UNPAID', 'PAYMENT_REQUESTED', 'PENDING_APPROVAL'] } },
      }),
      groupIds.length > 0
        ? this.prisma.groupActivity.findMany({
            where: { groupId: { in: groupIds } },
            include: {
              actor: { select: { id: true, fullName: true } },
              group: { select: { id: true, name: true } },
            },
            orderBy: { createdAt: 'desc' },
            take: 8,
          })
        : Promise.resolve([]),
    ]);

    return {
      currencyTotals: currencies.map((code) => ({
        currencyCode: code,
        totalOwedMinor: (owedByCurrency.get(code) ?? 0n).toString(),
        totalReceivableMinor: (receivableByCurrency.get(code) ?? 0n).toString(),
      })),
      pendingApprovalsCount,
      outgoingPendingCount,
      recentActivities,
    };
  }
}

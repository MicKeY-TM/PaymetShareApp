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

export function toIstYearMonth(dateInput: Date | string): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(d);
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  return `${year}-${month}`;
}

export function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return new Intl.DateTimeFormat('en-IN', {
    month: 'long',
    year: 'numeric',
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

function getEntryMonthKey(entry: {
  createdAt?: Date;
  expense?: { expenseDate: Date } | null;
  settlement?: { createdAt: Date; note?: string | null } | null;
}): string {
  if (entry.expense?.expenseDate) {
    return entry.expense.expenseDate.toISOString().slice(0, 7);
  }
  if (entry.settlement?.note) {
    const match = entry.settlement.note.match(/\[Month:(\d{4}-\d{2})\]/);
    if (match) return match[1];
  }
  if (entry.settlement?.createdAt) {
    return toIstYearMonth(entry.settlement.createdAt);
  }
  return toIstYearMonth(entry.createdAt ?? new Date());
}

@Injectable()
export class LedgerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly groupsService: GroupsService,
  ) {}

  async getGroupBalances(groupId: string, userId: string, month?: string) {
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

    const allEntries = await this.prisma.ledgerEntry.findMany({
      where: { groupId, currencyCode: group.currencyCode },
      include: {
        expense: { select: { expenseDate: true } },
        settlement: { select: { createdAt: true, note: true } },
      },
    });

    const currentIstMonth = toIstYearMonth(new Date());
    const monthSet = new Set<string>([currentIstMonth]);
    const netByMonthAndUser = new Map<string, Map<string, bigint>>();

    for (const e of allEntries) {
      const mKey = getEntryMonthKey(e);
      monthSet.add(mKey);
      const userMap = netByMonthAndUser.get(mKey) ?? new Map<string, bigint>();
      userMap.set(e.userId, (userMap.get(e.userId) ?? 0n) + e.amountMinor);
      netByMonthAndUser.set(mKey, userMap);
    }

    const availableMonths = Array.from(monthSet).sort((a, b) => b.localeCompare(a));
    const memberNameMap = new Map(group.members.map((m) => [m.userId, m.user.fullName]));

    const dueMonths = availableMonths
      .map((mKey) => {
        const userMap = netByMonthAndUser.get(mKey) ?? new Map<string, bigint>();
        const unsettledMembers = Array.from(userMap.entries())
          .filter(([, net]) => net !== 0n)
          .map(([uid, net]) => ({
            userId: uid,
            fullName: memberNameMap.get(uid) ?? 'Member',
            netBalanceMinor: net.toString(),
            owedMinor: (net < 0n ? -net : 0n).toString(),
            receivableMinor: (net > 0n ? net : 0n).toString(),
          }));
        const totalDueMinor = unsettledMembers.reduce(
          (sum, u) => sum + BigInt(u.owedMinor),
          0n,
        );
        return {
          month: mKey,
          label: formatMonthLabel(mKey),
          isSettled: unsettledMembers.length === 0,
          totalDueMinor: totalDueMinor.toString(),
          unsettledMembers,
        };
      })
      .filter((d) => !d.isSettled);

    const activeMonth = month && /^\d{4}-\d{2}$/.test(month) ? month : 'all';
    const entries =
      activeMonth === 'all'
        ? allEntries
        : allEntries.filter((e) => getEntryMonthKey(e) === activeMonth);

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
      month: activeMonth,
      availableMonths,
      dueMonths,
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

    const [pendingApprovalsCount, outgoingPendingCount, recentActivities, allUserEntries] =
      await Promise.all([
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
        groupIds.length > 0
          ? this.prisma.ledgerEntry.findMany({
              where: { groupId: { in: groupIds }, userId },
              include: {
                expense: { select: { expenseDate: true } },
                settlement: { select: { createdAt: true, note: true } },
              },
            })
          : Promise.resolve([]),
      ]);

    const groupInfoMap = new Map(memberships.map((m) => [m.groupId, m.group]));
    const monthNetByGroup = new Map<string, bigint>();
    for (const e of allUserEntries) {
      const mKey = getEntryMonthKey(e);
      const composite = `${e.groupId}|${mKey}`;
      monthNetByGroup.set(composite, (monthNetByGroup.get(composite) ?? 0n) + e.amountMinor);
    }

    const dueMonthsSummary = Array.from(monthNetByGroup.entries())
      .filter(([, net]) => net !== 0n)
      .map(([composite, net]) => {
        const [gId, mKey] = composite.split('|');
        const grp = groupInfoMap.get(gId);
        return {
          groupId: gId,
          groupName: grp?.name ?? 'Group',
          currencyCode: grp?.currencyCode ?? 'INR',
          minorUnitDigits: grp?.minorUnitDigits ?? 2,
          month: mKey,
          monthLabel: formatMonthLabel(mKey),
          netBalanceMinor: net.toString(),
          owedMinor: (net < 0n ? -net : 0n).toString(),
          receivableMinor: (net > 0n ? net : 0n).toString(),
        };
      })
      .sort((a, b) => b.month.localeCompare(a.month));

    return {
      currencyTotals: currencies.map((code) => ({
        currencyCode: code,
        totalOwedMinor: (owedByCurrency.get(code) ?? 0n).toString(),
        totalReceivableMinor: (receivableByCurrency.get(code) ?? 0n).toString(),
      })),
      pendingApprovalsCount,
      outgoingPendingCount,
      dueMonthsSummary,
      recentActivities,
    };
  }
}

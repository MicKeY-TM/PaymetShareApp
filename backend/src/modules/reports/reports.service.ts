import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { PrismaService } from '../../prisma/prisma.service';
import { GroupsService } from '../groups/groups.service';
import { computeMinCashFlowSettlements } from '../ledger/ledger.service';

function formatIstDateTime(d: Date): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export interface ReportRow {
  date: string;
  title: string;
  category: string;
  amountMinor: string;
  currency: string;
  status: string;
}

function escapeCsv(val: string): string {
  if (val.includes(',') || val.includes('"') || val.includes('\n')) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly groupsService: GroupsService,
  ) {}

  async getGroupReport(groupId: string, userId: string, year?: number, month?: number) {
    await this.groupsService.assertActiveMember(groupId, userId);

    let dateFilter: { gte: Date; lt: Date } | undefined;
    if (year && month) {
      dateFilter = {
        gte: new Date(Date.UTC(year, month - 1, 1)),
        lt: new Date(Date.UTC(year, month, 1)),
      };
    } else if (year) {
      dateFilter = {
        gte: new Date(Date.UTC(year, 0, 1)),
        lt: new Date(Date.UTC(year + 1, 0, 1)),
      };
    }

    const expenses = await this.prisma.expense.findMany({
      where: {
        groupId,
        isPersonalOnly: false,
        status: 'POSTED',
        ...(dateFilter ? { expenseDate: dateFilter } : {}),
      },
      include: {
        payers: { include: { user: { select: { id: true, fullName: true } } } },
        splits: { include: { user: { select: { id: true, fullName: true } } } },
      },
      orderBy: { expenseDate: 'desc' },
    });

    const settlements = await this.prisma.settlement.findMany({
      where: { groupId },
      include: {
        debtor: { select: { fullName: true } },
        creditor: { select: { fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const categoryTotals: Record<string, string> = {};
    let totalMinor = 0n;
    const catMap = new Map<string, bigint>();

    for (const e of expenses) {
      totalMinor += e.amountMinor;
      catMap.set(e.category, (catMap.get(e.category) ?? 0n) + e.amountMinor);
    }
    for (const [cat, amt] of catMap.entries()) {
      categoryTotals[cat] = amt.toString();
    }

    const rows: ReportRow[] = expenses.map((e) => ({
      date: e.expenseDate.toISOString().slice(0, 10),
      title: e.title,
      category: e.category,
      amountMinor: e.amountMinor.toString(),
      currency: e.currencyCode,
      status: e.status,
    }));

    return {
      groupId,
      totalMinor: totalMinor.toString(),
      expenseCount: expenses.length,
      categoryTotals,
      pendingSettlementCount: settlements.filter((s) => s.status === 'PENDING_APPROVAL').length,
      approvedSettlementCount: settlements.filter((s) => s.status === 'APPROVED').length,
      rows,
    };
  }

  async getTallyStatement(groupId: string, userId: string, month?: string) {
    await this.groupsService.assertActiveMember(groupId, userId);

    const group = await this.prisma.group.findUniqueOrThrow({
      where: { id: groupId },
      include: {
        members: {
          where: { status: 'ACTIVE' },
          include: { user: { select: { id: true, fullName: true } } },
        },
      },
    });

    const activeMonth = month && /^\d{4}-\d{2}$/.test(month) ? month : 'all';
    const [allExpenses, allEntries, allSettlements] = await Promise.all([
      this.prisma.expense.findMany({
        where: { groupId, isPersonalOnly: false, status: 'POSTED' },
        include: {
          payers: { include: { user: { select: { id: true, fullName: true } } } },
          splits: { include: { user: { select: { id: true, fullName: true } } } },
        },
        orderBy: [{ expenseDate: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.ledgerEntry.findMany({
        where: { groupId, currencyCode: group.currencyCode },
        include: {
          expense: { select: { expenseDate: true } },
          settlement: { select: { createdAt: true, note: true } },
        },
      }),
      this.prisma.settlement.findMany({
        where: { groupId, status: 'APPROVED' },
        include: {
          debtor: { select: { id: true, fullName: true } },
          creditor: { select: { id: true, fullName: true } },
        },
        orderBy: { resolvedAt: 'asc' },
      }),
    ]);

    const getSettlementMonth = (s: { createdAt: Date; note?: string | null }) => {
      const m = s.note?.match(/\[Month:(\d{4}-\d{2})\]/);
      if (m) return m[1];
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
      }).format(s.createdAt).slice(0, 7);
    };

    const expenses =
      activeMonth === 'all'
        ? allExpenses
        : allExpenses.filter((e) => e.expenseDate.toISOString().slice(0, 7) === activeMonth);

    const settlements =
      activeMonth === 'all'
        ? allSettlements
        : allSettlements.filter((s) => getSettlementMonth(s) === activeMonth);

    const entries =
      activeMonth === 'all'
        ? allEntries
        : allEntries.filter((e) => {
            if (e.expense?.expenseDate) {
              return e.expense.expenseDate.toISOString().slice(0, 7) === activeMonth;
            }
            if (e.settlement) {
              return getSettlementMonth(e.settlement) === activeMonth;
            }
            return (
              new Intl.DateTimeFormat('en-CA', {
                timeZone: 'Asia/Kolkata',
                year: 'numeric',
                month: '2-digit',
              })
                .format(e.createdAt)
                .slice(0, 7) === activeMonth
            );
          });

    const formatAmt = (minor: bigint) => {
      const sign = minor < 0n ? '-' : '';
      const abs = minor < 0n ? -minor : minor;
      if (group.minorUnitDigits === 0) return `${sign}${abs.toString()}`;
      const div = 10n ** BigInt(group.minorUnitDigits);
      return `${sign}${(abs / div).toString()}.${(abs % div).toString().padStart(group.minorUnitDigits, '0')}`;
    };

    const memberStats = new Map<
      string,
      { userId: string; name: string; paid: bigint; share: bigint; settledOut: bigint; settledIn: bigint; net: bigint }
    >();
    for (const m of group.members) {
      memberStats.set(m.userId, {
        userId: m.userId,
        name: m.user.fullName,
        paid: 0n,
        share: 0n,
        settledOut: 0n,
        settledIn: 0n,
        net: 0n,
      });
    }
    for (const e of entries) {
      const st = memberStats.get(e.userId);
      if (!st) continue;
      st.net += e.amountMinor;
      if (e.entryType === 'EXPENSE_PAID') st.paid += e.amountMinor;
      else if (e.entryType === 'EXPENSE_SHARE') st.share += -e.amountMinor;
      else if (e.entryType === 'EXPENSE_REVERSAL') {
        if (e.amountMinor < 0n) st.paid += e.amountMinor;
        else st.share -= e.amountMinor;
      } else if (e.entryType === 'SETTLEMENT_APPROVED') {
        if (e.amountMinor > 0n) st.settledOut += e.amountMinor;
        else st.settledIn += -e.amountMinor;
      }
    }

    const memberList = Array.from(memberStats.values());
    const runningMap = new Map<string, bigint>(memberList.map((m) => [m.userId, 0n]));

    type RawPassbookEvent = {
      sortTime: number;
      dateTimeIst: string;
      expenseDate: string;
      voucherNo: string;
      entryType: 'Expense' | 'Settlement';
      title: string;
      category: string;
      splitMethod: string;
      paidByDetail: string;
      splitDetail: string;
      amountMinor: bigint;
      deltas: Map<string, bigint>;
    };

    const rawEvents: RawPassbookEvent[] = [
      ...expenses.map((ex, idx) => {
        const deltas = new Map<string, bigint>();
        for (const p of ex.payers) {
          deltas.set(p.userId, (deltas.get(p.userId) ?? 0n) + p.paidAmountMinor);
        }
        for (const sp of ex.splits) {
          deltas.set(sp.userId, (deltas.get(sp.userId) ?? 0n) - sp.owedAmountMinor);
        }
        return {
          sortTime: ex.expenseDate.getTime(),
          dateTimeIst: formatIstDateTime(ex.createdAt),
          expenseDate: ex.expenseDate.toISOString().slice(0, 10),
          voucherNo: `VCH-${String(idx + 1).padStart(3, '0')}`,
          entryType: 'Expense' as const,
          title: ex.title,
          category: ex.category,
          splitMethod: ex.splitMethod,
          paidByDetail: ex.payers.map((p) => `${p.user.fullName}: ${formatAmt(p.paidAmountMinor)}`).join(', '),
          splitDetail: ex.splits.map((sp) => `${sp.user.fullName}: ${formatAmt(sp.owedAmountMinor)}`).join(', '),
          amountMinor: ex.amountMinor,
          deltas,
        };
      }),
      ...settlements.map((s, idx) => {
        const deltas = new Map<string, bigint>();
        deltas.set(s.debtorId, s.amountMinor);
        deltas.set(s.creditorId, -s.amountMinor);
        const dt = s.resolvedAt ?? s.createdAt;
        return {
          sortTime: dt.getTime(),
          dateTimeIst: formatIstDateTime(dt),
          expenseDate: dt.toISOString().slice(0, 10),
          voucherNo: `STL-${String(idx + 1).padStart(3, '0')}`,
          entryType: 'Settlement' as const,
          title: `${s.debtor.fullName} paid ${s.creditor.fullName}`,
          category: s.paymentMethod ?? 'Transfer',
          splitMethod: 'SETTLEMENT',
          paidByDetail: `${s.debtor.fullName}: ${formatAmt(s.amountMinor)}`,
          splitDetail: `Received by ${s.creditor.fullName}: ${formatAmt(s.amountMinor)}`,
          amountMinor: s.amountMinor,
          deltas,
        };
      }),
    ].sort((a, b) => a.sortTime - b.sortTime);

    const passbookRows = rawEvents.map((ev) => {
      const memberCells = memberList.map((m) => {
        const delta = ev.deltas.get(m.userId) ?? 0n;
        const nextRunning = (runningMap.get(m.userId) ?? 0n) + delta;
        runningMap.set(m.userId, nextRunning);
        return {
          member: m.name,
          delta: formatAmt(delta),
          runningBalance: formatAmt(nextRunning),
        };
      });
      return {
        dateTimeIst: ev.dateTimeIst,
        expenseDate: ev.expenseDate,
        voucherNo: ev.voucherNo,
        entryType: ev.entryType,
        title: ev.title,
        category: ev.category,
        splitMethod: ev.splitMethod,
        paidByDetail: ev.paidByDetail,
        splitDetail: ev.splitDetail,
        amount: formatAmt(ev.amountMinor),
        memberCells,
      };
    });

    const totalExpensesMinor = expenses.reduce((sum, e) => sum + e.amountMinor, 0n);
    const totalSettlementsMinor = settlements.reduce((sum, s) => sum + s.amountMinor, 0n);
    const suggestedSettlements = computeMinCashFlowSettlements(
      memberList.map((m) => ({ userId: m.userId, fullName: m.name, netBalanceMinor: m.net })),
    );

    return {
      groupName: group.name,
      currencyCode: group.currencyCode,
      month: activeMonth,
      generatedAt: formatIstDateTime(new Date()),
      totalExpenses: formatAmt(totalExpensesMinor),
      totalSettlements: formatAmt(totalSettlementsMinor),
      memberNames: memberList.map((m) => m.name),
      memberSummary: memberList.map((s) => ({
        member: s.name,
        paid: formatAmt(s.paid),
        share: formatAmt(s.share),
        settledOut: formatAmt(s.settledOut),
        settledIn: formatAmt(s.settledIn),
        netBalance: formatAmt(s.net),
        status: s.net > 0n ? 'Receivable' : s.net < 0n ? 'Payable' : 'Settled',
      })),
      suggestedSettlements: suggestedSettlements.map((s) => ({
        from: s.fromName,
        to: s.toName,
        amount: formatAmt(s.amountMinor),
      })),
      passbookRows,
      vouchers: expenses.map((ex, idx) => ({
        voucherNo: `VCH-${String(idx + 1).padStart(3, '0')}`,
        date: ex.expenseDate.toISOString().slice(0, 10),
        entryTimeIst: formatIstDateTime(ex.createdAt),
        particulars: ex.title,
        category: ex.category,
        paidBy: ex.payers.map((p) => `${p.user.fullName} (${formatAmt(p.paidAmountMinor)})`).join(', '),
        splitBreakdown: ex.splits.map((sp) => `${sp.user.fullName} (${formatAmt(sp.owedAmountMinor)})`).join(', '),
        splitMethod: ex.splitMethod,
        amount: formatAmt(ex.amountMinor),
      })),
      settlements: settlements.map((s, idx) => ({
        voucherNo: `STL-${String(idx + 1).padStart(3, '0')}`,
        date: formatIstDateTime(s.resolvedAt ?? s.createdAt),
        from: s.debtor.fullName,
        to: s.creditor.fullName,
        method: s.paymentMethod ?? 'Transfer',
        amount: formatAmt(s.amountMinor),
      })),
    };
  }

  async tallyToExcelBuffer(
    data: Awaited<ReturnType<ReportsService['getTallyStatement']>>,
  ): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();

    // Sheet 1: Complete Passbook with Per-Member Running Calculation
    const passbook = wb.addWorksheet('Passbook & Calculations');
    passbook.addRow([`PymetSharing Passbook Statement: ${data.groupName} (${data.currencyCode})`]).font = {
      bold: true,
      size: 13,
    };
    passbook.addRow([`Generated (IST): ${data.generatedAt} | Total Expenses: ${data.totalExpenses} ${data.currencyCode} | Total Settled: ${data.totalSettlements} ${data.currencyCode}`]);
    passbook.addRow([]);

    const passHeaders = [
      'Voucher No',
      'Expense Date',
      'Entry Time (IST)',
      'Type',
      'Particulars / Title',
      'Category',
      'Split Mode',
      `Paid By (${data.currencyCode})`,
      `Split Shares (${data.currencyCode})`,
      `Total Amount (${data.currencyCode})`,
      ...data.memberNames.flatMap((m) => [`${m} Net (+/-)`, `${m} Running Bal`]),
    ];
    const passHeaderRow = passbook.addRow(passHeaders);
    passHeaderRow.font = { bold: true };

    for (const row of data.passbookRows) {
      passbook.addRow([
        row.voucherNo,
        row.expenseDate,
        row.dateTimeIst,
        row.entryType,
        row.title,
        row.category,
        row.splitMethod,
        row.paidByDetail,
        row.splitDetail,
        row.amount,
        ...row.memberCells.flatMap((c) => [c.delta, c.runningBalance]),
      ]);
    }

    passbook.addRow([]);
    const closingRow = passbook.addRow([
      'CLOSING TOTAL',
      '',
      '',
      '',
      `Expenses: ${data.totalExpenses} | Settled: ${data.totalSettlements}`,
      '',
      '',
      '',
      '',
      data.totalExpenses,
      ...data.memberSummary.flatMap((m) => [m.netBalance, m.status]),
    ]);
    closingRow.font = { bold: true };

    passbook.columns.forEach((col) => {
      col.width = 22;
    });

    // Sheet 2: Tally Member Ledger + Suggested Settlements
    const ledgerSheet = wb.addWorksheet('Tally Member Ledger');
    ledgerSheet.addRow([`Group Tally Statement: ${data.groupName} (${data.currencyCode})`]).font = {
      bold: true,
      size: 13,
    };
    ledgerSheet.addRow([`Generated (IST): ${data.generatedAt}`]);
    ledgerSheet.addRow([]);
    const ledgerHeader = ledgerSheet.addRow([
      'Member',
      `Total Paid (${data.currencyCode})`,
      `Total Share (${data.currencyCode})`,
      'Settled Out',
      'Received In',
      'Net Balance',
      'Status',
    ]);
    ledgerHeader.font = { bold: true };
    for (const m of data.memberSummary) {
      ledgerSheet.addRow([
        m.member,
        m.paid,
        m.share,
        m.settledOut,
        m.settledIn,
        m.netBalance,
        m.status,
      ]);
    }
    ledgerSheet.addRow([]);
    ledgerSheet.addRow(['Suggested Settlements (Who Pays Whom)', 'Receiver', `Amount (${data.currencyCode})`]).font = {
      bold: true,
    };
    for (const s of data.suggestedSettlements) {
      ledgerSheet.addRow([`${s.from} pays`, s.to, s.amount]);
    }
    ledgerSheet.columns.forEach((col) => {
      col.width = 22;
    });

    // Sheet 3: Expense Vouchers
    const voucherSheet = wb.addWorksheet('Expense Vouchers');
    voucherSheet.addRow([
      'Voucher No',
      'Expense Date',
      'Entry Time (IST)',
      'Particulars',
      'Category',
      'Paid By',
      'Split Breakdown',
      'Split Mode',
      `Amount (${data.currencyCode})`,
    ]).font = { bold: true };
    for (const v of data.vouchers) {
      voucherSheet.addRow([
        v.voucherNo,
        v.date,
        v.entryTimeIst,
        v.particulars,
        v.category,
        v.paidBy,
        v.splitBreakdown,
        v.splitMethod,
        v.amount,
      ]);
    }
    voucherSheet.columns.forEach((col) => {
      col.width = 22;
    });

    // Sheet 4: Approved Settlements
    const settlementSheet = wb.addWorksheet('Approved Settlements');
    settlementSheet.addRow(['Voucher No', 'Date (IST)', 'From', 'To', 'Method', `Amount (${data.currencyCode})`]).font =
      { bold: true };
    for (const s of data.settlements) {
      settlementSheet.addRow([s.voucherNo, s.date, s.from, s.to, s.method, s.amount]);
    }
    settlementSheet.columns.forEach((col) => {
      col.width = 22;
    });

    const buf = await wb.xlsx.writeBuffer();
    return Buffer.from(buf);
  }

  async tallyToPdfBuffer(
    data: Awaited<ReturnType<ReportsService['getTallyStatement']>>,
  ): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 36 });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      doc.fontSize(16).text(`Tally Ledger Statement — ${data.groupName}`, { underline: true });
      doc
        .fontSize(10)
        .text(
          `Period: ${data.month === 'all' ? 'All Months' : data.month}   |   Currency: ${data.currencyCode}   |   Generated (IST): ${data.generatedAt}`,
        );
      doc.moveDown(1);

      doc.fontSize(12).text('1. Member Balance Summary', { underline: true });
      doc.moveDown(0.3);
      doc.fontSize(9);
      for (const m of data.memberSummary) {
        doc.text(
          `${m.member}: Paid ${m.paid} | Share ${m.share} | Settled Out ${m.settledOut} | Received ${m.settledIn} | Net ${m.netBalance} ${data.currencyCode} (${m.status})`,
        );
      }

      doc.moveDown(1);
      doc.fontSize(12).text('2. Suggested Settlements (Who Pays Whom)', { underline: true });
      doc.moveDown(0.3);
      doc.fontSize(9);
      if (data.suggestedSettlements.length === 0) {
        doc.text('All members are settled up for this period.');
      } else {
        for (const s of data.suggestedSettlements) {
          doc.text(`${s.from} pays ${s.to}: ${s.amount} ${data.currencyCode}`);
        }
      }

      doc.moveDown(1);
      doc.fontSize(12).text('3. Expense Voucher Register (Paid By & Split Breakdown)', { underline: true });
      doc.moveDown(0.3);
      doc.fontSize(9);
      if (data.vouchers.length === 0) {
        doc.text('No posted expenses.');
      } else {
        for (const v of data.vouchers) {
          doc.text(
            `${v.voucherNo} | ${v.date} (${v.entryTimeIst}) | ${v.particulars} [${v.category}] — Total: ${v.amount} ${data.currencyCode}`,
          );
          doc.text(`   Paid By: ${v.paidBy}`, { indent: 12 });
          doc.text(`   Split (${v.splitMethod}): ${v.splitBreakdown}`, { indent: 12 });
        }
      }

      doc.moveDown(1);
      doc.fontSize(12).text('4. Approved Settlements', { underline: true });
      doc.moveDown(0.3);
      doc.fontSize(9);
      if (data.settlements.length === 0) {
        doc.text('No approved settlements.');
      } else {
        for (const s of data.settlements) {
          doc.text(
            `${s.voucherNo} | ${s.date} | ${s.from} -> ${s.to} (${s.method}) | ${s.amount} ${data.currencyCode}`,
          );
        }
      }

      doc.end();
    });
  }

  async getPersonalReport(userId: string, year?: number, month?: number) {
    let dateFilter: { gte: Date; lt: Date } | undefined;
    if (year && month) {
      dateFilter = {
        gte: new Date(Date.UTC(year, month - 1, 1)),
        lt: new Date(Date.UTC(year, month, 1)),
      };
    } else if (year) {
      dateFilter = {
        gte: new Date(Date.UTC(year, 0, 1)),
        lt: new Date(Date.UTC(year + 1, 0, 1)),
      };
    }

    const txs = await this.prisma.personalTransaction.findMany({
      where: { userId, isVoided: false, ...(dateFilter ? { occurredAt: dateFilter } : {}) },
      include: { category: true },
      orderBy: { occurredAt: 'desc' },
    });

    const rows: ReportRow[] = txs.map((t) => ({
      date: t.occurredAt.toISOString().slice(0, 10),
      title: t.title,
      category: t.category?.name ?? t.type,
      amountMinor: t.amountMinor.toString(),
      currency: t.currencyCode,
      status: t.type,
    }));

    return { rows, count: rows.length };
  }

  toCsv(rows: ReportRow[]): string {
    const header = 'Date,Title,Category,AmountMinor,Currency,Status';
    const lines = rows.map((r) =>
      [r.date, r.title, r.category, r.amountMinor, r.currency, r.status]
        .map((v) => escapeCsv(String(v)))
        .join(','),
    );
    return [header, ...lines].join('\n');
  }

  async toExcelBuffer(title: string, rows: ReportRow[]): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(title.slice(0, 31));
    sheet.columns = [
      { header: 'Date', key: 'date', width: 14 },
      { header: 'Title', key: 'title', width: 32 },
      { header: 'Category', key: 'category', width: 18 },
      { header: 'Amount (Minor)', key: 'amountMinor', width: 16 },
      { header: 'Currency', key: 'currency', width: 10 },
      { header: 'Status', key: 'status', width: 16 },
    ];
    for (const r of rows) {
      sheet.addRow(r);
    }
    const arrayBuffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(arrayBuffer);
  }

  async toPdfBuffer(title: string, rows: ReportRow[]): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 40 });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      doc.fontSize(16).text(`PymetSharing Report: ${title}`, { underline: true });
      doc.moveDown(0.5);
      doc.fontSize(10).text(`Generated: ${new Date().toISOString()}`);
      doc.moveDown(1);

      if (rows.length === 0) {
        doc.text('No records found for this period.');
      } else {
        for (const r of rows) {
          doc.text(
            `${r.date} | ${r.title} | ${r.category} | ${r.amountMinor} ${r.currency} (${r.status})`,
          );
        }
      }

      doc.end();
    });
  }
}

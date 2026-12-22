import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { PrismaService } from '../../prisma/prisma.service';
import { GroupsService } from '../groups/groups.service';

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

  async getTallyStatement(groupId: string, userId: string) {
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

    const [expenses, entries, settlements] = await Promise.all([
      this.prisma.expense.findMany({
        where: { groupId, isPersonalOnly: false, status: 'POSTED' },
        include: { payers: { include: { user: { select: { fullName: true } } } } },
        orderBy: { expenseDate: 'asc' },
      }),
      this.prisma.ledgerEntry.findMany({
        where: { groupId, currencyCode: group.currencyCode },
      }),
      this.prisma.settlement.findMany({
        where: { groupId, status: 'APPROVED' },
        include: {
          debtor: { select: { fullName: true } },
          creditor: { select: { fullName: true } },
        },
        orderBy: { resolvedAt: 'asc' },
      }),
    ]);

    const formatAmt = (minor: bigint) => {
      const sign = minor < 0n ? '-' : '';
      const abs = minor < 0n ? -minor : minor;
      if (group.minorUnitDigits === 0) return `${sign}${abs.toString()}`;
      const div = 10n ** BigInt(group.minorUnitDigits);
      return `${sign}${(abs / div).toString()}.${(abs % div).toString().padStart(group.minorUnitDigits, '0')}`;
    };

    const memberStats = new Map<
      string,
      { name: string; paid: bigint; share: bigint; settledOut: bigint; settledIn: bigint; net: bigint }
    >();
    for (const m of group.members) {
      memberStats.set(m.userId, {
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
      else if (e.entryType === 'SETTLEMENT_APPROVED') {
        if (e.amountMinor > 0n) st.settledOut += e.amountMinor;
        else st.settledIn += -e.amountMinor;
      }
    }

    return {
      groupName: group.name,
      currencyCode: group.currencyCode,
      generatedAt: new Date().toISOString().slice(0, 10),
      memberSummary: Array.from(memberStats.values()).map((s) => ({
        member: s.name,
        paid: formatAmt(s.paid),
        share: formatAmt(s.share),
        settledOut: formatAmt(s.settledOut),
        settledIn: formatAmt(s.settledIn),
        netBalance: formatAmt(s.net),
        status: s.net > 0n ? 'Receivable' : s.net < 0n ? 'Payable' : 'Settled',
      })),
      vouchers: expenses.map((ex, idx) => ({
        voucherNo: `VCH-${String(idx + 1).padStart(3, '0')}`,
        date: ex.expenseDate.toISOString().slice(0, 10),
        particulars: ex.title,
        category: ex.category,
        paidBy: ex.payers.map((p) => p.user.fullName).join(', '),
        splitMethod: ex.splitMethod,
        amount: formatAmt(ex.amountMinor),
      })),
      settlements: settlements.map((s, idx) => ({
        voucherNo: `STL-${String(idx + 1).padStart(3, '0')}`,
        date: (s.resolvedAt ?? s.createdAt).toISOString().slice(0, 10),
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
    const ledgerSheet = wb.addWorksheet('Tally Member Ledger');
    ledgerSheet.addRow([`Group Tally Statement: ${data.groupName} (${data.currencyCode})`]);
    ledgerSheet.addRow([`Generated: ${data.generatedAt}`]);
    ledgerSheet.addRow([]);
    ledgerSheet.addRow([
      'Member',
      `Paid (${data.currencyCode})`,
      `Share (${data.currencyCode})`,
      'Settled Out',
      'Received In',
      'Net Balance',
      'Status',
    ]);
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

    const voucherSheet = wb.addWorksheet('Expense Vouchers');
    voucherSheet.addRow([
      'Voucher No',
      'Date',
      'Particulars',
      'Category',
      'Paid By',
      'Split',
      `Amount (${data.currencyCode})`,
    ]);
    for (const v of data.vouchers) {
      voucherSheet.addRow([
        v.voucherNo,
        v.date,
        v.particulars,
        v.category,
        v.paidBy,
        v.splitMethod,
        v.amount,
      ]);
    }

    const settlementSheet = wb.addWorksheet('Approved Settlements');
    settlementSheet.addRow(['Voucher No', 'Date', 'From', 'To', 'Method', `Amount (${data.currencyCode})`]);
    for (const s of data.settlements) {
      settlementSheet.addRow([s.voucherNo, s.date, s.from, s.to, s.method, s.amount]);
    }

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
      doc.fontSize(10).text(`Currency: ${data.currencyCode}   |   Date: ${data.generatedAt}`);
      doc.moveDown(1);

      doc.fontSize(12).text('1. Member Balance Summary', { underline: true });
      doc.moveDown(0.3);
      doc.fontSize(9);
      for (const m of data.memberSummary) {
        doc.text(
          `${m.member}: Paid ${m.paid} | Share ${m.share} | Net ${m.netBalance} ${data.currencyCode} (${m.status})`,
        );
      }

      doc.moveDown(1);
      doc.fontSize(12).text('2. Expense Voucher Register', { underline: true });
      doc.moveDown(0.3);
      doc.fontSize(9);
      if (data.vouchers.length === 0) {
        doc.text('No posted expenses.');
      } else {
        for (const v of data.vouchers) {
          doc.text(
            `${v.voucherNo} | ${v.date} | ${v.particulars} (${v.category}) | Paid by ${v.paidBy} | ${v.amount} ${data.currencyCode}`,
          );
        }
      }

      doc.moveDown(1);
      doc.fontSize(12).text('3. Approved Settlements', { underline: true });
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

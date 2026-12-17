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

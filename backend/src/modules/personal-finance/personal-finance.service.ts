import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type {
  ContributeSavingsDto,
  CreatePersonalCategoryDto,
  CreatePersonalDebtDto,
  CreatePersonalTransactionDto,
  CreateSavingsGoalDto,
  RecordDebtPaymentDto,
  UpsertBudgetDto,
} from './dto/personal-finance.dto';

@Injectable()
export class PersonalFinanceService {
  constructor(private readonly prisma: PrismaService) {}

  async createCategory(userId: string, dto: CreatePersonalCategoryDto) {
    return this.prisma.personalCategory.create({
      data: {
        userId,
        name: dto.name.trim(),
        type: dto.type,
        color: dto.color,
      },
    });
  }

  listCategories(userId: string) {
    return this.prisma.personalCategory.findMany({
      where: { userId },
      orderBy: { name: 'asc' },
    });
  }

  async createTransaction(userId: string, dto: CreatePersonalTransactionDto) {
    const amountMinor = BigInt(dto.amountMinor);
    if (amountMinor <= 0n) throw new BadRequestException('Amount must be positive');

    if (dto.categoryId) {
      const cat = await this.prisma.personalCategory.findFirst({
        where: { id: dto.categoryId, userId },
      });
      if (!cat) throw new BadRequestException('Category not found');
    }

    const tx = await this.prisma.personalTransaction.create({
      data: {
        userId,
        categoryId: dto.categoryId,
        type: dto.type,
        title: dto.title.trim(),
        notes: dto.notes?.trim(),
        amountMinor,
        currencyCode: (dto.currencyCode ?? 'INR').toUpperCase(),
        occurredAt: new Date(dto.occurredAt),
      },
      include: { category: true },
    });

    return { ...tx, amountMinor: tx.amountMinor.toString() };
  }

  async listTransactions(userId: string, year?: number, month?: number) {
    let occurredAtFilter: { gte: Date; lt: Date } | undefined;
    if (year && month) {
      const start = new Date(Date.UTC(year, month - 1, 1));
      const end = new Date(Date.UTC(year, month, 1));
      occurredAtFilter = { gte: start, lt: end };
    } else if (year) {
      const start = new Date(Date.UTC(year, 0, 1));
      const end = new Date(Date.UTC(year + 1, 0, 1));
      occurredAtFilter = { gte: start, lt: end };
    }

    const rows = await this.prisma.personalTransaction.findMany({
      where: { userId, isVoided: false, ...(occurredAtFilter ? { occurredAt: occurredAtFilter } : {}) },
      include: { category: true },
      orderBy: { occurredAt: 'desc' },
    });

    return rows.map((r) => ({ ...r, amountMinor: r.amountMinor.toString() }));
  }

  async voidTransaction(userId: string, transactionId: string) {
    const res = await this.prisma.personalTransaction.updateMany({
      where: { id: transactionId, userId, isVoided: false },
      data: { isVoided: true },
    });
    if (res.count === 0) throw new NotFoundException('Transaction not found');
    return { voided: true };
  }

  async updateTransaction(userId: string, transactionId: string, dto: CreatePersonalTransactionDto) {
    const existing = await this.prisma.personalTransaction.findFirst({
      where: { id: transactionId, userId, isVoided: false },
    });
    if (!existing) throw new NotFoundException('Transaction not found');
    const amountMinor = BigInt(dto.amountMinor);
    if (amountMinor <= 0n) throw new BadRequestException('Amount must be positive');

    const updated = await this.prisma.personalTransaction.update({
      where: { id: existing.id },
      data: {
        type: dto.type,
        title: dto.title.trim(),
        notes: dto.notes?.trim(),
        amountMinor,
        currencyCode: (dto.currencyCode ?? existing.currencyCode).toUpperCase(),
        occurredAt: new Date(dto.occurredAt),
      },
      include: { category: true },
    });
    return { ...updated, amountMinor: updated.amountMinor.toString() };
  }

  async upsertBudget(userId: string, dto: UpsertBudgetDto) {
    const limitMinor = BigInt(dto.limitMinor);
    if (limitMinor <= 0n) throw new BadRequestException('Budget limit must be positive');

    const currencyCode = (dto.currencyCode ?? 'INR').toUpperCase();
    const existing = await this.prisma.personalBudget.findFirst({
      where: {
        userId,
        categoryId: dto.categoryId ?? null,
        year: dto.year,
        month: dto.month,
        currencyCode,
      },
    });

    const budget = existing
      ? await this.prisma.personalBudget.update({
          where: { id: existing.id },
          data: { limitMinor },
        })
      : await this.prisma.personalBudget.create({
          data: {
            userId,
            categoryId: dto.categoryId ?? null,
            year: dto.year,
            month: dto.month,
            limitMinor,
            currencyCode,
          },
        });

    return { ...budget, limitMinor: budget.limitMinor.toString() };
  }

  async listBudgets(userId: string, year: number, month: number) {
    const rows = await this.prisma.personalBudget.findMany({
      where: { userId, year, month },
      include: { category: true },
    });
    return rows.map((b) => ({ ...b, limitMinor: b.limitMinor.toString() }));
  }

  async createSavingsGoal(userId: string, dto: CreateSavingsGoalDto) {
    const targetMinor = BigInt(dto.targetMinor);
    if (targetMinor <= 0n) throw new BadRequestException('Target must be positive');
    const goal = await this.prisma.personalSavingsGoal.create({
      data: {
        userId,
        name: dto.name.trim(),
        targetMinor,
        currencyCode: (dto.currencyCode ?? 'INR').toUpperCase(),
        targetDate: dto.targetDate ? new Date(dto.targetDate) : null,
      },
    });
    return {
      ...goal,
      targetMinor: goal.targetMinor.toString(),
      savedMinor: goal.savedMinor.toString(),
    };
  }

  async listSavingsGoals(userId: string) {
    const rows = await this.prisma.personalSavingsGoal.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((g) => ({
      ...g,
      targetMinor: g.targetMinor.toString(),
      savedMinor: g.savedMinor.toString(),
    }));
  }

  async contributeSavings(userId: string, goalId: string, dto: ContributeSavingsDto) {
    const amt = BigInt(dto.amountMinor);
    if (amt <= 0n) throw new BadRequestException('Contribution must be positive');

    const goal = await this.prisma.personalSavingsGoal.findFirst({ where: { id: goalId, userId } });
    if (!goal) throw new NotFoundException('Savings goal not found');

    const updated = await this.prisma.personalSavingsGoal.update({
      where: { id: goal.id },
      data: { savedMinor: goal.savedMinor + amt },
    });
    return {
      ...updated,
      targetMinor: updated.targetMinor.toString(),
      savedMinor: updated.savedMinor.toString(),
    };
  }

  async createDebt(userId: string, dto: CreatePersonalDebtDto) {
    const totalMinor = BigInt(dto.totalMinor);
    if (totalMinor <= 0n) throw new BadRequestException('Debt amount must be positive');
    const debt = await this.prisma.personalDebt.create({
      data: {
        userId,
        counterparty: dto.counterparty.trim(),
        direction: dto.direction,
        totalMinor,
        currencyCode: (dto.currencyCode ?? 'INR').toUpperCase(),
        dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
        notes: dto.notes?.trim(),
      },
    });
    return {
      ...debt,
      totalMinor: debt.totalMinor.toString(),
      paidMinor: debt.paidMinor.toString(),
    };
  }

  async listDebts(userId: string) {
    const rows = await this.prisma.personalDebt.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((d) => ({
      ...d,
      totalMinor: d.totalMinor.toString(),
      paidMinor: d.paidMinor.toString(),
    }));
  }

  async recordDebtPayment(userId: string, debtId: string, dto: RecordDebtPaymentDto) {
    const amt = BigInt(dto.amountMinor);
    if (amt <= 0n) throw new BadRequestException('Payment amount must be positive');

    const debt = await this.prisma.personalDebt.findFirst({ where: { id: debtId, userId } });
    if (!debt) throw new NotFoundException('Debt record not found');

    const nextPaid = debt.paidMinor + amt;
    if (nextPaid > debt.totalMinor) {
      throw new BadRequestException('Payment exceeds remaining debt');
    }

    const updated = await this.prisma.personalDebt.update({
      where: { id: debt.id },
      data: {
        paidMinor: nextPaid,
        status: nextPaid === debt.totalMinor ? 'SETTLED' : 'PARTIAL',
      },
    });
    return {
      ...updated,
      totalMinor: updated.totalMinor.toString(),
      paidMinor: updated.paidMinor.toString(),
    };
  }

  async getSummary(userId: string, year: number, month?: number) {
    const start = month ? new Date(Date.UTC(year, month - 1, 1)) : new Date(Date.UTC(year, 0, 1));
    const end = month ? new Date(Date.UTC(year, month, 1)) : new Date(Date.UTC(year + 1, 0, 1));

    const txs = await this.prisma.personalTransaction.findMany({
      where: { userId, isVoided: false, occurredAt: { gte: start, lt: end } },
    });

    let incomeMinor = 0n;
    let expenseMinor = 0n;
    let savingsMinor = 0n;

    for (const tx of txs) {
      if (tx.type === 'INCOME') incomeMinor += tx.amountMinor;
      else if (tx.type === 'EXPENSE') expenseMinor += tx.amountMinor;
      else if (tx.type === 'SAVINGS_TRANSFER') savingsMinor += tx.amountMinor;
    }

    const netCashflowMinor = incomeMinor - expenseMinor - savingsMinor;

    return {
      year,
      month: month ?? null,
      incomeMinor: incomeMinor.toString(),
      expenseMinor: expenseMinor.toString(),
      savingsMinor: savingsMinor.toString(),
      netCashflowMinor: netCashflowMinor.toString(),
      transactionCount: txs.length,
    };
  }
}

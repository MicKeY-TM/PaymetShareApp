import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  ContributeSavingsDto,
  CreatePersonalCategoryDto,
  CreatePersonalDebtDto,
  CreatePersonalTransactionDto,
  CreateSavingsGoalDto,
  RecordDebtPaymentDto,
  UpsertBudgetDto,
} from './dto/personal-finance.dto';
import { PersonalFinanceService } from './personal-finance.service';

@Controller('personal-finance')
@UseGuards(JwtAuthGuard)
export class PersonalFinanceController {
  constructor(private readonly service: PersonalFinanceService) {}

  @Post('categories')
  createCategory(@CurrentUser() user: AuthUser, @Body() dto: CreatePersonalCategoryDto) {
    return this.service.createCategory(user.userId, dto);
  }

  @Get('categories')
  listCategories(@CurrentUser() user: AuthUser) {
    return this.service.listCategories(user.userId);
  }

  @Post('transactions')
  createTransaction(@CurrentUser() user: AuthUser, @Body() dto: CreatePersonalTransactionDto) {
    return this.service.createTransaction(user.userId, dto);
  }

  @Get('transactions')
  listTransactions(
    @CurrentUser() user: AuthUser,
    @Query('year') year?: string,
    @Query('month') month?: string,
  ) {
    return this.service.listTransactions(
      user.userId,
      year ? Number(year) : undefined,
      month ? Number(month) : undefined,
    );
  }

  @Post('transactions/:id/void')
  voidTransaction(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.voidTransaction(user.userId, id);
  }

  @Patch('transactions/:id')
  updateTransaction(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CreatePersonalTransactionDto,
  ) {
    return this.service.updateTransaction(user.userId, id, dto);
  }

  @Post('budgets')
  upsertBudget(@CurrentUser() user: AuthUser, @Body() dto: UpsertBudgetDto) {
    return this.service.upsertBudget(user.userId, dto);
  }

  @Get('budgets')
  listBudgets(
    @CurrentUser() user: AuthUser,
    @Query('year') year: string,
    @Query('month') month: string,
  ) {
    return this.service.listBudgets(
      user.userId,
      Number(year || new Date().getUTCFullYear()),
      Number(month || new Date().getUTCMonth() + 1),
    );
  }

  @Post('savings')
  createSavings(@CurrentUser() user: AuthUser, @Body() dto: CreateSavingsGoalDto) {
    return this.service.createSavingsGoal(user.userId, dto);
  }

  @Get('savings')
  listSavings(@CurrentUser() user: AuthUser) {
    return this.service.listSavingsGoals(user.userId);
  }

  @Post('savings/:id/contribute')
  contributeSavings(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ContributeSavingsDto,
  ) {
    return this.service.contributeSavings(user.userId, id, dto);
  }

  @Post('debts')
  createDebt(@CurrentUser() user: AuthUser, @Body() dto: CreatePersonalDebtDto) {
    return this.service.createDebt(user.userId, dto);
  }

  @Get('debts')
  listDebts(@CurrentUser() user: AuthUser) {
    return this.service.listDebts(user.userId);
  }

  @Post('debts/:id/payment')
  recordDebtPayment(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: RecordDebtPaymentDto,
  ) {
    return this.service.recordDebtPayment(user.userId, id, dto);
  }

  @Get('summary')
  getSummary(
    @CurrentUser() user: AuthUser,
    @Query('year') year?: string,
    @Query('month') month?: string,
  ) {
    return this.service.getSummary(
      user.userId,
      year ? Number(year) : new Date().getUTCFullYear(),
      month ? Number(month) : undefined,
    );
  }
}

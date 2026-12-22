import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  CreateExpenseDto,
  ReportExpenseDto,
  ReverseExpenseDto,
  UpdateExpenseDto,
} from './dto/expenses.dto';
import { ExpensesService } from './expenses.service';

@Controller('expenses')
@UseGuards(JwtAuthGuard)
export class ExpensesController {
  constructor(private readonly expensesService: ExpensesService) {}

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateExpenseDto) {
    return this.expensesService.createExpense(user.userId, dto);
  }

  @Get('group/:groupId')
  listByGroup(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string) {
    return this.expensesService.listGroupExpenses(groupId, user.userId);
  }

  @Patch(':expenseId')
  update(
    @CurrentUser() user: AuthUser,
    @Param('expenseId') expenseId: string,
    @Body() dto: UpdateExpenseDto,
  ) {
    return this.expensesService.updateExpense(expenseId, user.userId, dto);
  }

  @Post(':expenseId/report')
  report(
    @CurrentUser() user: AuthUser,
    @Param('expenseId') expenseId: string,
    @Body() dto: ReportExpenseDto,
  ) {
    return this.expensesService.reportExpense(expenseId, user.userId, dto);
  }

  @Post(':expenseId/reverse')
  reverse(
    @CurrentUser() user: AuthUser,
    @Param('expenseId') expenseId: string,
    @Body() dto: ReverseExpenseDto,
  ) {
    return this.expensesService.reverseExpense(expenseId, user.userId, dto);
  }

  @Post(':expenseId/receipt')
  @UseInterceptors(FileInterceptor('file'))
  uploadReceipt(
    @CurrentUser() user: AuthUser,
    @Param('expenseId') expenseId: string,
    @UploadedFile() file?: { originalname: string; mimetype: string; size: number; buffer: Buffer },
  ) {
    if (!file) throw new BadRequestException('No file uploaded');
    return this.expensesService.attachReceipt(expenseId, user.userId, file);
  }
}

import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { LedgerService } from './ledger.service';

@Controller('ledger')
@UseGuards(JwtAuthGuard)
export class LedgerController {
  constructor(private readonly ledgerService: LedgerService) {}

  @Get('dashboard-summary')
  getDashboardSummary(@CurrentUser() user: AuthUser) {
    return this.ledgerService.getDashboardSummary(user.userId);
  }

  @Get('group/:groupId/balances')
  getGroupBalances(
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Query('month') month?: string,
  ) {
    return this.ledgerService.getGroupBalances(groupId, user.userId, month);
  }
}

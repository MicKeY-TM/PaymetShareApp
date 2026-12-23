import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  ApproveSettlementDto,
  CancelSettlementDto,
  CreateSettlementDto,
  MarkPaidDto,
  RejectSettlementDto,
  ReportSettlementDto,
} from './dto/settlements.dto';
import { SettlementsService } from './settlements.service';

@Controller('settlements')
@UseGuards(JwtAuthGuard)
export class SettlementsController {
  constructor(private readonly settlementsService: SettlementsService) {}

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateSettlementDto) {
    return this.settlementsService.createRequest(user.userId, dto);
  }

  @Get('group/:groupId')
  listForGroup(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string) {
    return this.settlementsService.listForGroup(groupId, user.userId);
  }

  @Get('pending-approvals')
  listPendingApprovals(@CurrentUser() user: AuthUser) {
    return this.settlementsService.listPendingApprovalsForUser(user.userId);
  }

  @Post(':id/mark-paid')
  markPaid(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: MarkPaidDto,
  ) {
    return this.settlementsService.markAsPaid(id, user.userId, dto);
  }

  @Post(':id/approve')
  approve(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ApproveSettlementDto,
  ) {
    return this.settlementsService.approve(id, user.userId, dto);
  }

  @Post(':id/reject')
  reject(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: RejectSettlementDto,
  ) {
    return this.settlementsService.reject(id, user.userId, dto);
  }

  @Post(':id/cancel')
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: CancelSettlementDto,
  ) {
    return this.settlementsService.cancel(id, user.userId, dto);
  }

  @Post(':id/report')
  report(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ReportSettlementDto,
  ) {
    return this.settlementsService.report(id, user.userId, dto);
  }
}

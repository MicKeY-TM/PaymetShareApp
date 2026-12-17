import { Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { UserStatus } from '@prisma/client';
import { IsEnum } from 'class-validator';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PlatformAdminGuard } from '../auth/platform-admin.guard';
import { AdminService } from './admin.service';

class UpdateUserStatusDto {
  @IsEnum(UserStatus)
  status!: UserStatus;
}

@Controller('admin')
@UseGuards(JwtAuthGuard, PlatformAdminGuard)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('users')
  listUsers() {
    return this.adminService.listUsers();
  }

  @Patch('users/:userId/status')
  updateUserStatus(
    @CurrentUser() user: AuthUser,
    @Param('userId') userId: string,
    @Body() dto: UpdateUserStatusDto,
  ) {
    return this.adminService.setUserStatus(user.userId, userId, dto.status);
  }

  @Get('audit-logs')
  listAuditLogs(@Query('limit') limit?: string) {
    return this.adminService.listAuditLogs(limit ? Number(limit) : 100);
  }

  @Get('system')
  systemSummary() {
    return this.adminService.getSystemHealthSummary();
  }
}

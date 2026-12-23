import { Body, Controller, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { UserStatus } from '@prisma/client';
import { IsEmail, IsEnum, IsOptional, IsString } from 'class-validator';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PlatformAdminGuard } from '../auth/platform-admin.guard';
import { AdminService } from './admin.service';

class UpdateUserStatusDto {
  @IsEnum(UserStatus)
  status!: UserStatus;
}

class UnlockAdminDto {
  @IsString()
  passcode!: string;
}

class UpdateSmtpDto {
  @IsOptional() @IsString() SMTP_HOST?: string;
  @IsOptional() @IsString() SMTP_PORT?: string;
  @IsOptional() @IsString() SMTP_USER?: string;
  @IsOptional() @IsString() SMTP_PASS?: string;
  @IsOptional() @IsString() SMTP_FROM?: string;
}

class TestSmtpDto {
  @IsEmail()
  toEmail!: string;
}

@Controller('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Post('unlock')
  @UseGuards(JwtAuthGuard)
  unlock(@CurrentUser() user: AuthUser, @Body() dto: UnlockAdminDto) {
    return this.adminService.unlockAdminPanel(user.userId, dto.passcode);
  }

  @Get('users')
  @UseGuards(JwtAuthGuard, PlatformAdminGuard)
  listUsers() {
    return this.adminService.listUsers();
  }

  @Patch('users/:userId/status')
  @UseGuards(JwtAuthGuard, PlatformAdminGuard)
  updateUserStatus(
    @CurrentUser() user: AuthUser,
    @Param('userId') userId: string,
    @Body() dto: UpdateUserStatusDto,
  ) {
    return this.adminService.setUserStatus(user.userId, userId, dto.status);
  }

  @Get('audit-logs')
  @UseGuards(JwtAuthGuard, PlatformAdminGuard)
  listAuditLogs(@Query('limit') limit?: string) {
    return this.adminService.listAuditLogs(limit ? Number(limit) : 100);
  }

  @Get('system')
  @UseGuards(JwtAuthGuard, PlatformAdminGuard)
  systemSummary() {
    return this.adminService.getSystemHealthSummary();
  }

  @Get('smtp')
  @UseGuards(JwtAuthGuard, PlatformAdminGuard)
  getSmtp() {
    return this.adminService.getSmtpSettings();
  }

  @Put('smtp')
  @UseGuards(JwtAuthGuard, PlatformAdminGuard)
  updateSmtp(@CurrentUser() user: AuthUser, @Body() dto: UpdateSmtpDto) {
    return this.adminService.updateSmtpSettings(user.userId, dto);
  }

  @Post('smtp/test')
  @UseGuards(JwtAuthGuard, PlatformAdminGuard)
  testSmtp(@Body() dto: TestSmtpDto) {
    return this.adminService.testSmtp(dto.toEmail);
  }
}

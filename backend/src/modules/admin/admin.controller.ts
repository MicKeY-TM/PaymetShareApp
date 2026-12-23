import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { AdminRole, UserStatus } from '@prisma/client';
import { IsBoolean, IsEmail, IsEnum, IsObject, IsOptional, IsString } from 'class-validator';
import type { Request, Response } from 'express';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator';
import { AdminAuthGuard } from './admin-auth.guard';
import { AdminPermissionGuard, RequireAdminPermission } from './admin-permission.guard';
import { ADMIN_COOKIE_NAME } from './admin-rbac';
import { AdminService } from './admin.service';

class UpdateUserStatusDto {
  @IsEnum(UserStatus)
  status!: UserStatus;
}

class AssignRoleDto {
  @IsOptional()
  @IsEnum(AdminRole)
  adminRole!: AdminRole | null;
}

class UnlockAdminDto {
  @IsString()
  passcode!: string;
}

class ReauthDto {
  @IsString()
  password!: string;

  @IsOptional()
  @IsString()
  totpCode?: string;
}

class MfaVerifyDto {
  @IsString()
  code!: string;
}

class ArchiveGroupDto {
  @IsBoolean()
  isArchived!: boolean;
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

class GlobalSettingsDto {
  @IsObject()
  settings!: Record<string, unknown>;
}

class AnnouncementDto {
  @IsString() titleEn!: string;
  @IsString() titleBn!: string;
  @IsString() bodyEn!: string;
  @IsString() bodyBn!: string;
}

class SetupAdminPasswordDto {
  @IsString()
  password!: string;

  @IsString()
  confirmPassword!: string;
}

class AdminCookieLoginDto {
  @IsString()
  password!: string;

  @IsOptional()
  @IsString()
  totpCode?: string;
}

@Controller('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  private setAdminCookie(req: Request, res: Response, token: string) {
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.cookie(ADMIN_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: Boolean(isHttps),
      path: '/',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
  }

  @Get('auth/status')
  getAuthStatus(@Req() req: Request) {
    return this.adminService.getDedicatedAdminAuthStatus(
      req.cookies?.[ADMIN_COOKIE_NAME] as string | undefined,
    );
  }

  @Post('auth/setup')
  async setupFirstTimePassword(
    @Body() dto: SetupAdminPasswordDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.adminService.setupFirstTimeAdminPassword(
      dto.password,
      dto.confirmPassword,
      req.ip,
      req.headers['user-agent'],
    );
    this.setAdminCookie(req, res, result.cookieToken);
    return { authenticated: true, adminUser: result.adminUser };
  }

  @Post('auth/login')
  async loginDedicated(
    @Body() dto: AdminCookieLoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.adminService.loginDedicatedAdmin(
      dto.password,
      dto.totpCode,
      req.ip,
      req.headers['user-agent'],
    );
    this.setAdminCookie(req, res, result.cookieToken);
    return { authenticated: true, adminUser: result.adminUser };
  }

  @Post('auth/logout')
  async logoutDedicated(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.adminService.logoutDedicatedAdmin(
      req.cookies?.[ADMIN_COOKIE_NAME] as string | undefined,
    );
    res.clearCookie(ADMIN_COOKIE_NAME, { path: '/' });
    return { loggedOut: true };
  }

  @Post('unlock')
  @UseGuards(AdminAuthGuard)
  unlock(@CurrentUser() user: AuthUser, @Body() dto: UnlockAdminDto, @Req() req: Request) {
    return this.adminService.unlockAdminPanel(user.userId, dto.passcode, req.ip);
  }

  @Post('reauth')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  reauth(@CurrentUser() user: AuthUser, @Body() dto: ReauthDto) {
    return this.adminService.reauthenticate(user.userId, dto.password, dto.totpCode);
  }

  @Post('mfa/setup')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  setupMfa(@CurrentUser() user: AuthUser) {
    return this.adminService.setupMfa(user.userId);
  }

  @Post('mfa/enable')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  enableMfa(@CurrentUser() user: AuthUser, @Body() dto: MfaVerifyDto) {
    return this.adminService.enableMfa(user.userId, dto.code);
  }

  @Get('system')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('monitoring.read')
  systemSummary() {
    return this.adminService.getSystemHealthSummary();
  }

  @Get('users')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('users.read')
  listUsers(
    @Query('q') q?: string,
    @Query('status') status?: UserStatus,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.adminService.listUsers({
      q,
      status,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 25,
    });
  }

  @Get('users/:userId')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('users.read')
  getUserDetails(@Param('userId') userId: string) {
    return this.adminService.getUserDetails(userId);
  }

  @Patch('users/:userId/status')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('users.suspend')
  updateUserStatus(
    @CurrentUser() user: AuthUser,
    @Param('userId') userId: string,
    @Body() dto: UpdateUserStatusDto,
    @Req() req: Request,
  ) {
    return this.adminService.setUserStatus(user.userId, userId, dto.status, req.ip);
  }

  @Patch('users/:userId/role')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('roles.assign')
  assignRole(
    @CurrentUser() user: AuthUser,
    @Param('userId') userId: string,
    @Body() dto: AssignRoleDto,
    @Req() req: Request,
  ) {
    return this.adminService.assignAdminRole(user.userId, userId, dto.adminRole, req.ip);
  }

  @Get('groups')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('groups.read')
  listGroups(@Query('q') q?: string) {
    return this.adminService.listGroups(q);
  }

  @Patch('groups/:groupId/archive')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('groups.manage')
  archiveGroup(
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Body() dto: ArchiveGroupDto,
    @Req() req: Request,
  ) {
    return this.adminService.setGroupArchive(user.userId, groupId, dto.isArchived, req.ip);
  }

  @Get('invitations')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('invitations.manage')
  listInvitations() {
    return this.adminService.listInvitations();
  }

  @Post('invitations/:id/revoke')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('invitations.manage')
  revokeInvitation(@CurrentUser() user: AuthUser, @Param('id') id: string, @Req() req: Request) {
    return this.adminService.revokeInvitation(user.userId, id, req.ip);
  }

  @Get('analytics')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('analytics.read')
  getAnalytics(@Query('range') range?: '1h' | '24h' | '7d' | '30d' | '90d') {
    return this.adminService.getAnalytics(range ?? '30d');
  }

  @Get('database')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('monitoring.read')
  getDatabaseStats() {
    return this.adminService.getDatabaseStats();
  }

  @Post('backups')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('database.backup')
  createBackup(@CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.adminService.createLogicalBackup(user.userId, req.ip);
  }

  @Get('security')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('security.manage')
  getSecurityOverview() {
    return this.adminService.getSecurityOverview();
  }

  @Get('financial-monitoring')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('analytics.read')
  getFinancialMonitoring() {
    return this.adminService.getFinancialMonitoring();
  }

  @Get('settings')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('monitoring.read')
  getGlobalSettings() {
    return this.adminService.getGlobalSettings();
  }

  @Put('settings')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('settings.update')
  updateGlobalSettings(
    @CurrentUser() user: AuthUser,
    @Body() dto: GlobalSettingsDto,
    @Req() req: Request,
  ) {
    return this.adminService.updateGlobalSettings(user.userId, dto.settings, req.ip);
  }

  @Get('announcements')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('announcements.manage')
  listAnnouncements() {
    return this.adminService.listAnnouncements();
  }

  @Post('announcements')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('announcements.manage')
  createAnnouncement(@CurrentUser() user: AuthUser, @Body() dto: AnnouncementDto) {
    return this.adminService.createAnnouncement(user.userId, dto);
  }

  @Get('audit-logs')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('audit.read')
  listAuditLogs(@Query('limit') limit?: string) {
    return this.adminService.listAuditLogs(limit ? Number(limit) : 100);
  }

  @Get('smtp')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('email.configure')
  getSmtp() {
    return this.adminService.getSmtpSettings();
  }

  @Put('smtp')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('email.configure')
  updateSmtp(@CurrentUser() user: AuthUser, @Body() dto: UpdateSmtpDto, @Req() req: Request) {
    return this.adminService.updateSmtpSettings(user.userId, dto, req.ip);
  }

  @Post('smtp/test')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('email.configure')
  testSmtp(@Body() dto: TestSmtpDto) {
    return this.adminService.testSmtp(dto.toEmail);
  }

  @Get('email-logs')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  @RequireAdminPermission('email.configure')
  listEmailLogs() {
    return this.adminService.listEmailLogs();
  }
}

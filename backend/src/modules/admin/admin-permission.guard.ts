import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthUser } from '../auth/current-user.decorator';
import { type AdminPermission, hasAdminPermission } from './admin-rbac';

export const ADMIN_PERMISSION_KEY = 'admin_permission';
export const RequireAdminPermission = (permission: AdminPermission) =>
  SetMetadata(ADMIN_PERMISSION_KEY, permission);

@Injectable()
export class AdminPermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{ user?: AuthUser }>();
    const authUser = request.user;
    if (!authUser || authUser.platformRole !== 'PLATFORM_ADMIN') {
      throw new ForbiddenException('Administrator access required');
    }

    const required = this.reflector.getAllAndOverride<AdminPermission | undefined>(
      ADMIN_PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );

    const dbUser = await this.prisma.user.findUnique({
      where: { id: authUser.userId },
      select: { platformRole: true, adminRole: true, status: true },
    });

    if (!dbUser || dbUser.platformRole !== 'PLATFORM_ADMIN' || dbUser.status !== 'ACTIVE') {
      throw new ForbiddenException('Active administrator account required');
    }

    const effectiveRole = dbUser.adminRole ?? 'SUPER_ADMIN';
    if (required && !hasAdminPermission(effectiveRole, required)) {
      throw new ForbiddenException(`Missing required permission: ${required}`);
    }

    return true;
  }
}

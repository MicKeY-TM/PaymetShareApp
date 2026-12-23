import { ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ADMIN_COOKIE_NAME, decryptAdminSessionCookie } from './admin-rbac';

@Injectable()
export class AdminAuthGuard extends JwtAuthGuard {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  override async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const cookieToken = req.cookies?.[ADMIN_COOKIE_NAME] as string | undefined;

    if (cookieToken) {
      const payload = decryptAdminSessionCookie(cookieToken);
      if (!payload) {
        throw new UnauthorizedException('Invalid or expired encrypted admin cookie');
      }

      const session = await this.prisma.userSession.findUnique({
        where: { id: payload.sessionId },
        select: {
          id: true,
          userId: true,
          revokedAt: true,
          expiresAt: true,
          user: { select: { email: true, platformRole: true, status: true } },
        },
      });

      if (
        !session ||
        session.userId !== payload.userId ||
        session.revokedAt !== null ||
        session.expiresAt < new Date() ||
        session.user.status !== 'ACTIVE' ||
        session.user.platformRole !== 'PLATFORM_ADMIN'
      ) {
        throw new UnauthorizedException('Admin session revoked or expired');
      }

      req.user = {
        userId: session.userId,
        email: session.user.email,
        platformRole: session.user.platformRole,
        sessionId: session.id,
      };
      return true;
    }

    // Fallback to Bearer JWT if present
    return (await super.canActivate(context)) as boolean;
  }
}

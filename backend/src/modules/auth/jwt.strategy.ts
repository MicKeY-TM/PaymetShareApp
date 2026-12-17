import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthUser } from './current-user.decorator';

interface JwtPayload {
  sub: string;
  email: string | null;
  role: string;
  sid: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get<string>('JWT_ACCESS_SECRET')!,
    });
  }

  async validate(payload: JwtPayload): Promise<AuthUser> {
    const session = await this.prisma.userSession.findUnique({
      where: { id: payload.sid },
      select: { id: true, revokedAt: true, expiresAt: true, user: { select: { status: true } } },
    });

    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt < new Date() ||
      session.user.status === 'SUSPENDED' ||
      session.user.status === 'DELETED'
    ) {
      throw new UnauthorizedException('Session is invalid or revoked');
    }

    return {
      userId: payload.sub,
      email: payload.email,
      platformRole: payload.role,
      sessionId: payload.sid,
    };
  }
}

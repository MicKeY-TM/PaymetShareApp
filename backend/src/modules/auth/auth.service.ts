import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import type {
  ForgotPasswordDto,
  LocalTestLoginDto,
  LoginDto,
  RefreshTokenDto,
  RegisterDto,
  ResendOtpDto,
  ResetPasswordDto,
  UpdateProfileDto,
  VerifyEmailDto,
  VerifyEmailOtpDto,
} from './dto/auth.dto';
import { EmailService } from './email.service';

const MAX_ACTIVE_DEVICES = 2;

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function generateOpaqueToken(): string {
  return randomBytes(32).toString('hex');
}

function generateNumericOtp(): string {
  return String(randomInt(100000, 1000000));
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly emailService?: EmailService,
  ) {}

  private sanitizeUser(user: {
    id: string;
    email: string | null;
    mobileNumber: string | null;
    fullName: string;
    avatarUrl: string | null;
    platformRole: string;
    status: string;
    emailVerifiedAt: Date | null;
    preferredLanguage: string;
    defaultCurrency: string;
    createdAt: Date;
  }) {
    return {
      id: user.id,
      email: user.email,
      mobileNumber: user.mobileNumber,
      fullName: user.fullName,
      avatarUrl: user.avatarUrl,
      platformRole: user.platformRole,
      status: user.status,
      emailVerified: Boolean(user.emailVerifiedAt),
      preferredLanguage: user.preferredLanguage,
      defaultCurrency: user.defaultCurrency,
      createdAt: user.createdAt,
    };
  }

  private async issueSessionTokens(
    user: { id: string; email: string | null; platformRole: string },
    meta: { deviceName?: string; userAgent?: string; ipAddress?: string },
  ) {
    // Enforce maximum 2 concurrent active devices per user
    const activeSessions = await this.prisma.userSession.findMany({
      where: { userId: user.id, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastActiveAt: 'asc' },
      select: { id: true },
    });

    if (activeSessions.length >= MAX_ACTIVE_DEVICES) {
      const toRevoke = activeSessions.slice(0, activeSessions.length - MAX_ACTIVE_DEVICES + 1);
      await this.prisma.userSession.updateMany({
        where: { id: { in: toRevoke.map((s) => s.id) } },
        data: { revokedAt: new Date() },
      });
    }

    const rawRefreshToken = generateOpaqueToken();
    const refreshTokenHash = sha256(rawRefreshToken);
    const ttlDays = this.config.get<number>('REFRESH_TOKEN_TTL_DAYS') ?? 30;
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

    const session = await this.prisma.userSession.create({
      data: {
        userId: user.id,
        refreshTokenHash,
        deviceName: meta.deviceName ?? 'Web Browser',
        userAgent: meta.userAgent?.slice(0, 500),
        ipAddress: meta.ipAddress?.slice(0, 64),
        expiresAt,
      },
    });

    const accessToken = await this.jwtService.signAsync({
      sub: user.id,
      email: user.email,
      role: user.platformRole,
      sid: session.id,
    });

    return { accessToken, refreshToken: rawRefreshToken, sessionId: session.id };
  }

  async register(dto: RegisterDto, meta: { userAgent?: string; ipAddress?: string }) {
    if (!dto.email && !dto.mobileNumber) {
      throw new BadRequestException('Either email or mobileNumber is required');
    }

    const email = dto.email?.trim().toLowerCase() ?? null;
    const mobileNumber = dto.mobileNumber?.trim() ?? null;

    if (email) {
      const existing = await this.prisma.user.findUnique({ where: { email } });
      if (existing) throw new ConflictException('Email is already registered');
    }
    if (mobileNumber) {
      const existing = await this.prisma.user.findUnique({ where: { mobileNumber } });
      if (existing) throw new ConflictException('Mobile number is already registered');
    }

    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });

    const user = await this.prisma.user.create({
      data: {
        email,
        mobileNumber,
        fullName: dto.fullName.trim(),
        passwordHash,
        preferredLanguage: dto.preferredLanguage ?? 'EN',
        defaultCurrency: (dto.defaultCurrency ?? 'INR').toUpperCase(),
        status: email ? 'PENDING_VERIFICATION' : 'ACTIVE',
      },
    });

    let devOtp: string | undefined;
    if (email) {
      const otp = generateNumericOtp();
      await this.prisma.emailVerificationToken.create({
        data: {
          userId: user.id,
          tokenHash: sha256(`${user.id}:${otp}`),
          expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        },
      });
      const sent = await this.emailService?.sendVerificationOtp(email, user.fullName, otp);
      if (!sent && this.config.get<string>('NODE_ENV') !== 'production') {
        devOtp = otp;
      }
    }

    const tokens = await this.issueSessionTokens(user, {
      deviceName: dto.deviceName,
      userAgent: meta.userAgent,
      ipAddress: meta.ipAddress,
    });

    return {
      user: this.sanitizeUser(user),
      ...tokens,
      ...(devOtp ? { devOtp } : {}),
    };
  }

  async verifyEmailOtp(dto: VerifyEmailOtpDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) throw new BadRequestException('Invalid email or OTP');

    const tokenHash = sha256(`${user.id}:${dto.otp.trim()}`);
    const record = await this.prisma.emailVerificationToken.findUnique({
      where: { tokenHash },
    });

    if (!record || record.usedAt !== null || record.expiresAt < new Date()) {
      throw new BadRequestException('OTP is invalid or expired');
    }

    await this.prisma.$transaction([
      this.prisma.emailVerificationToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
      this.prisma.user.update({
        where: { id: user.id },
        data: { emailVerifiedAt: new Date(), status: 'ACTIVE' },
      }),
    ]);

    return { verified: true };
  }

  async resendEmailOtp(dto: ResendOtpDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.emailVerifiedAt) {
      return { sent: true };
    }

    const otp = generateNumericOtp();
    await this.prisma.emailVerificationToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(`${user.id}:${otp}`),
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      },
    });
    const sent = await this.emailService?.sendVerificationOtp(email, user.fullName, otp);
    return {
      sent: true,
      ...(!sent && this.config.get<string>('NODE_ENV') !== 'production' ? { devOtp: otp } : {}),
    };
  }

  async login(dto: LoginDto, meta: { userAgent?: string; ipAddress?: string }) {
    const identifier = dto.identifier.trim();
    const isEmail = identifier.includes('@');
    const user = await this.prisma.user.findFirst({
      where: isEmail ? { email: identifier.toLowerCase() } : { mobileNumber: identifier },
    });

    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (user.status === 'SUSPENDED' || user.status === 'DELETED') {
      throw new ForbiddenException('Account is disabled');
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new ForbiddenException('Account temporarily locked due to repeated failed attempts');
    }

    const valid = await argon2.verify(user.passwordHash, dto.password);
    if (!valid) {
      const nextAttempts = user.failedLoginAttempts + 1;
      const shouldLock = nextAttempts >= 5;
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: shouldLock ? 0 : nextAttempts,
          lockedUntil: shouldLock ? new Date(Date.now() + 15 * 60 * 1000) : null,
        },
      });
      throw new UnauthorizedException('Invalid credentials');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
      },
    });

    const tokens = await this.issueSessionTokens(user, {
      deviceName: dto.deviceName,
      userAgent: meta.userAgent,
      ipAddress: meta.ipAddress,
    });

    return {
      user: this.sanitizeUser(user),
      ...tokens,
    };
  }

  async refresh(dto: RefreshTokenDto, meta: { userAgent?: string; ipAddress?: string }) {
    const tokenHash = sha256(dto.refreshToken);
    const session = await this.prisma.userSession.findUnique({
      where: { refreshTokenHash: tokenHash },
      include: { user: true },
    });

    if (!session || session.revokedAt !== null || session.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token is invalid or expired');
    }

    if (session.user.status === 'SUSPENDED' || session.user.status === 'DELETED') {
      throw new ForbiddenException('Account is disabled');
    }

    const newRawRefresh = generateOpaqueToken();
    const ttlDays = this.config.get<number>('REFRESH_TOKEN_TTL_DAYS') ?? 30;
    await this.prisma.userSession.update({
      where: { id: session.id },
      data: {
        refreshTokenHash: sha256(newRawRefresh),
        lastActiveAt: new Date(),
        expiresAt: new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000),
        userAgent: meta.userAgent?.slice(0, 500) ?? session.userAgent,
        ipAddress: meta.ipAddress?.slice(0, 64) ?? session.ipAddress,
      },
    });

    const accessToken = await this.jwtService.signAsync({
      sub: session.user.id,
      email: session.user.email,
      role: session.user.platformRole,
      sid: session.id,
    });

    return {
      accessToken,
      refreshToken: newRawRefresh,
      sessionId: session.id,
      user: this.sanitizeUser(session.user),
    };
  }

  async listSessions(userId: string) {
    return this.prisma.userSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: {
        id: true,
        deviceName: true,
        ipAddress: true,
        userAgent: true,
        lastActiveAt: true,
        createdAt: true,
        expiresAt: true,
      },
      orderBy: { lastActiveAt: 'desc' },
    });
  }

  async revokeSession(userId: string, sessionId: string) {
    const updated = await this.prisma.userSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (updated.count === 0) {
      throw new BadRequestException('Session not found or already revoked');
    }
    return { revoked: true, sessionId };
  }

  async logoutAll(userId: string) {
    const result = await this.prisma.userSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { revokedCount: result.count };
  }

  async verifyEmail(dto: VerifyEmailDto) {
    const record = await this.prisma.emailVerificationToken.findUnique({
      where: { tokenHash: sha256(dto.token) },
    });
    if (!record || record.usedAt !== null || record.expiresAt < new Date()) {
      throw new BadRequestException('Verification token is invalid or expired');
    }

    await this.prisma.$transaction([
      this.prisma.emailVerificationToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
      this.prisma.user.update({
        where: { id: record.userId },
        data: { emailVerifiedAt: new Date(), status: 'ACTIVE' },
      }),
    ]);

    return { verified: true };
  }

  async forgotPassword(dto: ForgotPasswordDto) {
    const identifier = dto.identifier.trim();
    const user = await this.prisma.user.findFirst({
      where: identifier.includes('@')
        ? { email: identifier.toLowerCase() }
        : { mobileNumber: identifier },
    });

    if (!user) {
      return { requested: true };
    }

    const rawToken = randomBytes(6).toString('hex').toUpperCase();
    await this.prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(rawToken),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    let sent = false;
    if (user.email) {
      sent = Boolean(
        await this.emailService?.sendPasswordResetToken(user.email, user.fullName, rawToken),
      );
    }

    return {
      requested: true,
      ...(!sent && this.config.get<string>('NODE_ENV') !== 'production'
        ? { devResetToken: rawToken }
        : {}),
    };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: sha256(dto.token) },
    });
    if (!record || record.usedAt !== null || record.expiresAt < new Date()) {
      throw new BadRequestException('Reset token is invalid or expired');
    }

    const passwordHash = await argon2.hash(dto.newPassword, { type: argon2.argon2id });

    await this.prisma.$transaction([
      this.prisma.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
      this.prisma.user.update({
        where: { id: record.userId },
        data: { passwordHash, failedLoginAttempts: 0, lockedUntil: null },
      }),
      this.prisma.userSession.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    return { reset: true };
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('User not found');
    return this.sanitizeUser(user);
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(dto.fullName !== undefined ? { fullName: dto.fullName.trim() } : {}),
        ...(dto.preferredLanguage !== undefined
          ? { preferredLanguage: dto.preferredLanguage }
          : {}),
        ...(dto.defaultCurrency !== undefined
          ? { defaultCurrency: dto.defaultCurrency.toUpperCase() }
          : {}),
      },
    });
    return this.sanitizeUser(user);
  }

  async localTestLogin(dto: LocalTestLoginDto, meta: { userAgent?: string; ipAddress?: string }) {
    const nodeEnv = this.config.get<string>('NODE_ENV');
    const enabled = this.config.get<boolean>('ENABLE_LOCAL_TEST_AUTH');
    if (nodeEnv === 'production' || !enabled) {
      throw new ForbiddenException('Local testing authentication mode is disabled');
    }

    const email = dto.email.trim().toLowerCase();
    let user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) {
      const randomPassword = await argon2.hash(generateOpaqueToken(), { type: argon2.argon2id });
      user = await this.prisma.user.create({
        data: {
          email,
          fullName: dto.fullName?.trim() || email.split('@')[0],
          passwordHash: randomPassword,
          status: 'ACTIVE',
          emailVerifiedAt: new Date(),
        },
      });
    }

    const tokens = await this.issueSessionTokens(user, {
      deviceName: 'Local Test Mode',
      userAgent: meta.userAgent,
      ipAddress: meta.ipAddress,
    });

    return {
      user: this.sanitizeUser(user),
      ...tokens,
    };
  }
}

import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { AuthService } from './auth.service';

describe('AuthService security invariants', () => {
  const createMockPrisma = () => ({
    user: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    userSession: {
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockResolvedValue({ id: 'sess-1' }),
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    emailVerificationToken: {
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    $transaction: jest.fn((ops: unknown[]) => Promise.all(ops)),
  });

  it('hashes passwords using Argon2id on registration and never stores plaintext', async () => {
    const prisma = createMockPrisma();
    prisma.user.create.mockImplementation(async ({ data }) => ({
      ...data,
      id: 'user-1',
      avatarUrl: null,
      platformRole: 'USER',
      emailVerifiedAt: null,
      createdAt: new Date(),
    }));

    const config = {
      get: jest.fn((k: string) => (k === 'NODE_ENV' ? 'development' : 30)),
    } as unknown as ConfigService;
    const jwt = { signAsync: jest.fn().mockResolvedValue('jwt-token') } as unknown as JwtService;

    const service = new AuthService(prisma as never, jwt, config);
    const res = await service.register(
      { email: 'alice@example.com', fullName: 'Alice', password: 'StrongPassword123!' },
      {},
    );

    const createdData = prisma.user.create.mock.calls[0][0].data;
    expect(createdData.passwordHash).toMatch(/^\$argon2id\$/);
    expect(createdData.passwordHash).not.toContain('StrongPassword123!');
    expect(res.accessToken).toBe('jwt-token');
    expect(res.devOtp).toMatch(/^[0-9]{6}$/);
  });

  it('enforces maximum 2 concurrent device sessions by revoking oldest session', async () => {
    const prisma = createMockPrisma();
    const hash = await argon2.hash('StrongPass123!', { type: argon2.argon2id });
    prisma.user.findFirst.mockResolvedValue({
      id: 'user-1',
      email: 'alice@example.com',
      passwordHash: hash,
      status: 'ACTIVE',
      failedLoginAttempts: 0,
      lockedUntil: null,
    });
    prisma.userSession.findMany.mockResolvedValue([{ id: 'old-1' }, { id: 'old-2' }]);

    const config = { get: jest.fn(() => 30) } as unknown as ConfigService;
    const jwt = { signAsync: jest.fn().mockResolvedValue('jwt-token') } as unknown as JwtService;
    const service = new AuthService(prisma as never, jwt, config);

    await service.login({ identifier: 'alice@example.com', password: 'StrongPass123!' }, {});

    expect(prisma.userSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['old-1'] } },
        data: expect.objectContaining({ revokedAt: expect.any(Date) }),
      }),
    );
  });

  it('locks account after 5 consecutive failed logins', async () => {
    const prisma = createMockPrisma();
    const hash = await argon2.hash('CorrectPass123!', { type: argon2.argon2id });
    prisma.user.findFirst.mockResolvedValue({
      id: 'user-1',
      email: 'bob@example.com',
      passwordHash: hash,
      status: 'ACTIVE',
      failedLoginAttempts: 4,
      lockedUntil: null,
    });

    const config = { get: jest.fn() } as unknown as ConfigService;
    const jwt = { signAsync: jest.fn() } as unknown as JwtService;
    const service = new AuthService(prisma as never, jwt, config);

    await expect(
      service.login({ identifier: 'bob@example.com', password: 'WrongPassword' }, {}),
    ).rejects.toThrow(UnauthorizedException);

    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          failedLoginAttempts: 0,
          lockedUntil: expect.any(Date),
        }),
      }),
    );
  });

  it('blocks localTestLogin in production even if called directly', async () => {
    const prisma = createMockPrisma();
    const config = {
      get: jest.fn((k: string) => (k === 'NODE_ENV' ? 'production' : true)),
    } as unknown as ConfigService;
    const jwt = { signAsync: jest.fn() } as unknown as JwtService;
    const service = new AuthService(prisma as never, jwt, config);

    await expect(service.localTestLogin({ email: 'dev@example.com' }, {})).rejects.toThrow(
      ForbiddenException,
    );
  });
});

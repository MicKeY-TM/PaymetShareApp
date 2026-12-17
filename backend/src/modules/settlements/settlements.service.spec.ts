import { ConflictException, ForbiddenException } from '@nestjs/common';
import { SettlementsService } from './settlements.service';

describe('SettlementsService two-party approval invariants', () => {
  const groupsService = {
    assertActiveMember: jest.fn().mockResolvedValue({ role: 'MEMBER' }),
  };

  it('forbids debtor from approving their own payment', async () => {
    const prisma = {
      settlement: {
        findUnique: jest.fn().mockResolvedValue({
          id: 's1',
          groupId: 'g1',
          debtorId: 'debtor-1',
          creditorId: 'creditor-1',
          status: 'PENDING_APPROVAL',
          amountMinor: 500n,
          version: 2,
        }),
      },
    };
    const service = new SettlementsService(prisma as never, groupsService as never);
    await expect(service.approve('s1', 'debtor-1', { version: 2 })).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('rejects duplicate/concurrent approval via optimistic locking', async () => {
    const tx = {
      settlement: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    const prisma = {
      settlement: {
        findUnique: jest.fn().mockResolvedValue({
          id: 's1',
          groupId: 'g1',
          debtorId: 'debtor-1',
          creditorId: 'creditor-1',
          status: 'PENDING_APPROVAL',
          amountMinor: 500n,
          version: 2,
        }),
      },
      $transaction: jest.fn((cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
    };
    const service = new SettlementsService(prisma as never, groupsService as never);
    await expect(service.approve('s1', 'creditor-1', { version: 2 })).rejects.toThrow(
      ConflictException,
    );
  });
});

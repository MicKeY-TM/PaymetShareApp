import { ForbiddenException } from '@nestjs/common';
import { computeSplits } from './modules/expenses/expenses.service';
import { computeMinCashFlowSettlements } from './modules/ledger/ledger.service';
import { GroupsService } from './modules/groups/groups.service';

describe('Three-user end-to-end financial & isolation scenario', () => {
  it('simulates Alice, Bob, and Carol splitting expenses, isolating non-member Dave, and settling to zero-sum', async () => {
    const members = new Map<string, { role: string; status: string }>([
      ['alice', { role: 'OWNER', status: 'ACTIVE' }],
      ['bob', { role: 'MEMBER', status: 'ACTIVE' }],
      ['carol', { role: 'MEMBER', status: 'ACTIVE' }],
    ]);

    const prismaMock = {
      groupMember: {
        findUnique: jest.fn(async ({ where }: { where: { groupId_userId: { userId: string } } }) =>
          members.get(where.groupId_userId.userId) ?? null,
        ),
      },
    };
    const groupsService = new GroupsService(prismaMock as never);

    // 1. Group isolation: Dave (non-member) is blocked
    await expect(groupsService.assertActiveMember('grp-1', 'dave')).rejects.toThrow(
      ForbiddenException,
    );

    // 2. Alice pays 1000 minor units split equally among Alice, Bob, Carol
    const splits = computeSplits(1000n, 'EQUAL', [
      { userId: 'alice' },
      { userId: 'bob' },
      { userId: 'carol' },
    ]);
    expect(splits.reduce((a, b) => a + b.owedAmountMinor, 0n)).toBe(1000n);

    // Net balances after expense: Alice paid 1000, owes 334 -> +666; Bob -> -333; Carol -> -333
    const balances = [
      { userId: 'alice', fullName: 'Alice', netBalanceMinor: 1000n - splits[0].owedAmountMinor },
      { userId: 'bob', fullName: 'Bob', netBalanceMinor: -splits[1].owedAmountMinor },
      { userId: 'carol', fullName: 'Carol', netBalanceMinor: -splits[2].owedAmountMinor },
    ];

    // 3. Zero-sum invariant
    expect(balances.reduce((a, b) => a + b.netBalanceMinor, 0n)).toBe(0n);

    // 4. Optimized settlements: Bob pays Alice 333, Carol pays Alice 333
    const suggestions = computeMinCashFlowSettlements(balances);
    expect(suggestions).toHaveLength(2);
    expect(suggestions.reduce((a, s) => a + s.amountMinor, 0n)).toBe(666n);
  });
});

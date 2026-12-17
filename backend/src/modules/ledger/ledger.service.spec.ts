import { computeMinCashFlowSettlements } from './ledger.service';

describe('Ledger & Settlement Suggestion Engine', () => {
  it('minimizes settlement transactions while preserving zero-sum balance', () => {
    const balances = [
      { userId: 'alice', fullName: 'Alice', netBalanceMinor: 2000n },
      { userId: 'bob', fullName: 'Bob', netBalanceMinor: -1200n },
      { userId: 'carol', fullName: 'Carol', netBalanceMinor: -800n },
    ];

    const suggestions = computeMinCashFlowSettlements(balances);
    expect(suggestions).toHaveLength(2);
    expect(suggestions[0]).toEqual({
      fromUserId: 'bob',
      fromName: 'Bob',
      toUserId: 'alice',
      toName: 'Alice',
      amountMinor: 1200n,
    });
    expect(suggestions[1]).toEqual({
      fromUserId: 'carol',
      fromName: 'Carol',
      toUserId: 'alice',
      toName: 'Alice',
      amountMinor: 800n,
    });
    const totalSettled = suggestions.reduce((a, s) => a + s.amountMinor, 0n);
    expect(totalSettled).toBe(2000n);
  });

  it('returns empty suggestions when everyone is settled up', () => {
    const suggestions = computeMinCashFlowSettlements([
      { userId: 'alice', fullName: 'Alice', netBalanceMinor: 0n },
      { userId: 'bob', fullName: 'Bob', netBalanceMinor: 0n },
    ]);
    expect(suggestions).toEqual([]);
  });
});

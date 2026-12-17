import { BadRequestException } from '@nestjs/common';
import { computeSplits } from './expenses.service';

describe('Advanced Expense Split Engine (computeSplits)', () => {
  it('computes EQUAL split with exact sum invariant', () => {
    const splits = computeSplits(1000n, 'EQUAL', [
      { userId: 'u1' },
      { userId: 'u2' },
      { userId: 'u3' },
    ]);
    expect(splits.map((s) => s.owedAmountMinor)).toEqual([334n, 333n, 333n]);
    expect(splits.reduce((a, b) => a + b.owedAmountMinor, 0n)).toBe(1000n);
  });

  it('computes PERCENTAGE split in basis points', () => {
    const splits = computeSplits(2500n, 'PERCENTAGE', [
      { userId: 'u1', percentageBps: 5000 },
      { userId: 'u2', percentageBps: 3000 },
      { userId: 'u3', percentageBps: 2000 },
    ]);
    expect(splits.map((s) => s.owedAmountMinor)).toEqual([1250n, 750n, 500n]);
  });

  it('computes SHARES split including fractional 0.5 shares', () => {
    const splits = computeSplits(1000n, 'SHARES', [
      { userId: 'u1', shareWeight: 2 },
      { userId: 'u2', shareWeight: 1 },
      { userId: 'u3', shareWeight: 1 },
    ]);
    expect(splits.map((s) => s.owedAmountMinor)).toEqual([500n, 250n, 250n]);

    const halfSplits = computeSplits(300n, 'SHARES', [
      { userId: 'u1', shareWeight: 0.5 },
      { userId: 'u2', shareWeight: 1 },
      { userId: 'u3', shareWeight: 1.5 },
    ]);
    expect(halfSplits.map((s) => s.owedAmountMinor)).toEqual([50n, 100n, 150n]);
  });

  it('computes SELECTED split excluding non-participants', () => {
    const splits = computeSplits(900n, 'SELECTED', [
      { userId: 'u1', isParticipant: true },
      { userId: 'u2', isParticipant: false },
      { userId: 'u3', isParticipant: true },
    ]);
    expect(splits.find((s) => s.userId === 'u2')?.owedAmountMinor).toBe(0n);
    expect(splits.find((s) => s.userId === 'u1')?.owedAmountMinor).toBe(450n);
    expect(splits.find((s) => s.userId === 'u3')?.owedAmountMinor).toBe(450n);
  });

  it('computes UNEQUAL and CUSTOM splits and rejects mismatched totals', () => {
    const valid = computeSplits(1000n, 'UNEQUAL', [
      { userId: 'u1', owedAmountMinor: '700' },
      { userId: 'u2', owedAmountMinor: '300' },
    ]);
    expect(valid.reduce((a, b) => a + b.owedAmountMinor, 0n)).toBe(1000n);

    expect(() =>
      computeSplits(1000n, 'CUSTOM', [
        { userId: 'u1', owedAmountMinor: '600' },
        { userId: 'u2', owedAmountMinor: '300' },
      ]),
    ).toThrow(BadRequestException);
  });

  it('computes PERSONAL split for 1 user', () => {
    const splits = computeSplits(500n, 'PERSONAL', [{ userId: 'u1' }]);
    expect(splits).toHaveLength(1);
    expect(splits[0].owedAmountMinor).toBe(500n);
  });
});

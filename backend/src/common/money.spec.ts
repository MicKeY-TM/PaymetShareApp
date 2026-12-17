import { allocateByBasisPoints, allocateByWeights, allocateEqual } from './money';

describe('Money integer allocation utilities', () => {
  it('allocates equal split with deterministic remainder', () => {
    const shares = allocateEqual(1000n, 3);
    expect(shares).toEqual([334n, 333n, 333n]);
    expect(shares.reduce((a, b) => a + b, 0n)).toBe(1000n);
  });

  it('allocates by basis points summing to 10000', () => {
    const shares = allocateByBasisPoints(1000n, [5000, 3000, 2000]);
    expect(shares).toEqual([500n, 300n, 200n]);
  });

  it('rejects basis points not summing to 10000', () => {
    expect(() => allocateByBasisPoints(1000n, [5000, 4000])).toThrow();
  });

  it('allocates by arbitrary integer weights without losing a single minor unit', () => {
    const shares = allocateByWeights(10001n, [3n, 2n, 2n]);
    expect(shares.reduce((a, b) => a + b, 0n)).toBe(10001n);
  });
});

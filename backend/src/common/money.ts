/**
 * Exact integer minor-unit monetary utilities.
 * All financial calculations use BigInt minor units (e.g., cents, paise, poisha).
 * Floating-point arithmetic is strictly prohibited.
 */

export function allocateByWeights(totalMinor: bigint, weights: bigint[]): bigint[] {
  if (totalMinor < 0n) {
    throw new Error('totalMinor must be non-negative');
  }
  if (weights.length === 0) {
    throw new Error('weights must not be empty');
  }
  const totalWeight = weights.reduce((acc, w) => {
    if (w < 0n) {
      throw new Error('weights must be non-negative');
    }
    return acc + w;
  }, 0n);

  if (totalWeight <= 0n) {
    throw new Error('total weight must be positive');
  }

  const baseShares = weights.map((w) => (totalMinor * w) / totalWeight);
  const allocatedSum = baseShares.reduce((acc, s) => acc + s, 0n);
  let remainder = totalMinor - allocatedSum;

  // Deterministic distribution: 1 minor unit to each participant in order until remainder is exhausted
  const result = [...baseShares];
  let idx = 0;
  while (remainder > 0n) {
    if (weights[idx] > 0n) {
      result[idx] += 1n;
      remainder -= 1n;
    }
    idx = (idx + 1) % result.length;
  }

  return result;
}

export function allocateEqual(totalMinor: bigint, participantCount: number): bigint[] {
  if (!Number.isInteger(participantCount) || participantCount <= 0) {
    throw new Error('participantCount must be a positive integer');
  }
  return allocateByWeights(
    totalMinor,
    Array.from({ length: participantCount }, () => 1n),
  );
}

export function allocateByBasisPoints(totalMinor: bigint, basisPoints: number[]): bigint[] {
  const sumBps = basisPoints.reduce((acc, bp) => acc + bp, 0);
  if (sumBps !== 10000) {
    throw new Error(`Basis points must sum to 10000 (100.00%), got ${sumBps}`);
  }
  return allocateByWeights(
    totalMinor,
    basisPoints.map((bp) => BigInt(bp)),
  );
}

export function formatMinorAmount(
  amountMinor: bigint,
  currencyCode = 'INR',
  digits = 2,
): string {
  const sign = amountMinor < 0n ? '-' : '';
  const abs = amountMinor < 0n ? -amountMinor : amountMinor;
  if (digits === 0) return `${sign}${abs.toString()} ${currencyCode}`;
  const div = 10n ** BigInt(digits);
  const whole = abs / div;
  const frac = (abs % div).toString().padStart(digits, '0');
  return `${sign}${whole.toString()}.${frac} ${currencyCode}`;
}

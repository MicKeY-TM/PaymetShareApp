/**
 * Exact BigInt minor-unit formatting & parsing without floating-point math.
 */

const CURRENCY_SYMBOLS: Record<string, string> = {
  INR: '₹',
  BDT: '৳',
  USD: '$',
  EUR: '€',
  GBP: '£',
  JPY: '¥',
  AED: 'AED ',
  SAR: 'SAR ',
  SGD: 'S$',
  CAD: 'C$',
  AUD: 'A$',
};

export function getCurrencySymbol(currencyCode = 'INR'): string {
  return CURRENCY_SYMBOLS[currencyCode.toUpperCase()] ?? `${currencyCode.toUpperCase()} `;
}

export function formatMinor(
  amountMinor: string | bigint,
  currencyCode = 'INR',
  digits = 2,
): string {
  const val = typeof amountMinor === 'bigint' ? amountMinor : BigInt(amountMinor || '0');
  const sign = val < 0n ? '-' : '';
  const abs = val < 0n ? -val : val;
  const symbol = getCurrencySymbol(currencyCode);
  if (digits === 0) return `${sign}${symbol}${abs.toString()}`;
  const divisor = 10n ** BigInt(digits);
  const whole = abs / divisor;
  const frac = (abs % divisor).toString().padStart(digits, '0');
  return `${sign}${symbol}${whole.toString()}.${frac}`;
}

export function parseMajorToMinor(input: string, digits = 2): bigint {
  const cleaned = input.trim();
  if (!/^\d+(\.\d+)?$/.test(cleaned)) {
    throw new Error('Invalid positive amount format');
  }
  const [whole, frac = ''] = cleaned.split('.');
  if (frac.length > digits) {
    throw new Error(`Maximum ${digits} decimal places allowed`);
  }
  const paddedFrac = frac.padEnd(digits, '0');
  return BigInt(`${whole}${paddedFrac}`);
}

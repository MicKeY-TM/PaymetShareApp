export interface CurrencyOption {
  code: string;
  label: string;
  minorDigits: number;
}

export const SUPPORTED_CURRENCIES: CurrencyOption[] = [
  { code: 'INR', label: 'INR (₹) - Indian Rupee', minorDigits: 2 },
  { code: 'BDT', label: 'BDT (৳) - Bangladeshi Taka', minorDigits: 2 },
  { code: 'USD', label: 'USD ($) - US Dollar', minorDigits: 2 },
  { code: 'EUR', label: 'EUR (€) - Euro', minorDigits: 2 },
  { code: 'GBP', label: 'GBP (£) - British Pound', minorDigits: 2 },
  { code: 'AED', label: 'AED - UAE Dirham', minorDigits: 2 },
  { code: 'SAR', label: 'SAR - Saudi Riyal', minorDigits: 2 },
  { code: 'SGD', label: 'SGD ($) - Singapore Dollar', minorDigits: 2 },
  { code: 'CAD', label: 'CAD ($) - Canadian Dollar', minorDigits: 2 },
  { code: 'AUD', label: 'AUD ($) - Australian Dollar', minorDigits: 2 },
  { code: 'JPY', label: 'JPY (¥) - Japanese Yen', minorDigits: 0 },
];

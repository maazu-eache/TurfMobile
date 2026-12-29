/**
 * Display-only currency helper for ScoreVerse.
 * ALL backend charges stay strictly in INR; international users see converted estimate + INR note.
 */
import api from '../api/axios';

const CURRENCY_SYMBOLS = {
  INR: '₹',
  USD: '$',
  AED: 'AED ',
  GBP: '£',
  EUR: '€',
  AUD: 'A$',
  CAD: 'C$',
  NZD: 'NZ$',
  SGD: 'S$',
  ZAR: 'R',
  LKR: 'LKR ',
  PKR: 'PKR ',
  BDT: '৳',
  MYR: 'RM',
  OMR: 'OMR ',
  QAR: 'QAR ',
  SAR: 'SAR ',
  KWD: 'KWD ',
  BHD: 'BHD ',
  NPR: 'NPR ',
};

const FALLBACK_RATES = {
  INR: 1,
  USD: 0.012,
  AED: 0.044,
  GBP: 0.0094,
  EUR: 0.011,
  AUD: 0.018,
  CAD: 0.0165,
  NZD: 0.02,
  SGD: 0.016,
  ZAR: 0.22,
  LKR: 3.6,
  PKR: 3.35,
  BDT: 1.43,
  MYR: 0.053,
  OMR: 0.0046,
  QAR: 0.044,
  SAR: 0.045,
  KWD: 0.0037,
  BHD: 0.0045,
  NPR: 1.6,
};

let liveRates = { ...FALLBACK_RATES };
let lastFetchMs = 0;

export const refreshCurrencyRates = async () => {
  const now = Date.now();
  if (now - lastFetchMs < 6 * 60 * 60 * 1000) return liveRates;
  try {
    const res = await api.get('/location/currency-rates');
    if (res?.data?.data) {
      liveRates = { ...FALLBACK_RATES, ...res.data.data, INR: 1 };
      lastFetchMs = now;
    }
  } catch {
    // Keep fallback rates silently
  }
  return liveRates;
};

/**
 * Formats an INR base amount in the user's local currency (display only).
 * Example: formatPrice(199, 'AED') -> { display: '~AED 8.76', inrNote: 'Charged as ₹199 INR', converted: 8.76 }
 */
export const formatPrice = (amountInINR, userCurrency = 'INR') => {
  const inr = Number(amountInINR || 0);
  const code = String(userCurrency || 'INR').toUpperCase();
  if (code === 'INR' || !liveRates[code]) {
    return {
      display: `₹${inr.toLocaleString('en-IN')}`,
      inrNote: null,
      currency: 'INR',
      converted: inr,
    };
  }
  const converted = inr * liveRates[code];
  const sym = CURRENCY_SYMBOLS[code] || `${code} `;
  const formatted =
    converted >= 100
      ? Math.round(converted).toLocaleString()
      : converted >= 10
      ? converted.toFixed(0)
      : converted.toFixed(2);
  return {
    display: `~${sym}${formatted}`,
    inrNote: `Charged as ₹${inr.toLocaleString('en-IN')} INR`,
    currency: code,
    converted,
  };
};

const COUNTRY_TO_CURRENCY = {
  IN: 'INR',
  AE: 'AED',
  GB: 'GBP',
  AU: 'AUD',
  US: 'USD',
  CA: 'CAD',
  NZ: 'NZD',
  ZA: 'ZAR',
  LK: 'LKR',
  SG: 'SGD',
  PK: 'PKR',
  BD: 'BDT',
  MY: 'MYR',
  OM: 'OMR',
  QA: 'QAR',
  SA: 'SAR',
  KW: 'KWD',
  BH: 'BHD',
  NP: 'NPR',
};

export const getCurrencyForCountry = (countryCode) => {
  const code = String(countryCode || '').toUpperCase().trim();
  return COUNTRY_TO_CURRENCY[code] || null;
};

/**
 * Formats an amount that is ALREADY denominated in the given currency (no FX conversion).
 * Example: formatAmount(2000, 'PKR') -> 'PKR 2,000'
 *          formatAmount(500, 'INR') -> '₹500'
 */
export const formatAmount = (amount, currency = 'INR') => {
  const num = Number(amount || 0);
  const code = String(currency || 'INR').toUpperCase();
  const sym = CURRENCY_SYMBOLS[code] || `${code} `;
  const formatted = code === 'INR' ? num.toLocaleString('en-IN') : num.toLocaleString();
  return `${sym}${formatted}`;
};

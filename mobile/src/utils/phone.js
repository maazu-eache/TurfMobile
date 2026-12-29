/**
 * Shared international country & phone format helper for ScoreVerse mobile.
 * Zero extra native dependencies — works instantly offline and stays synced with GET /location/countries.
 */

export const DEFAULT_COUNTRIES = [
  { code: 'IN', name: 'India', phoneCode: '+91', currency: 'INR', min: 10, max: 10, example: '9876543210' },
  { code: 'AE', name: 'United Arab Emirates', phoneCode: '+971', currency: 'AED', min: 9, max: 9, example: '501234567' },
  { code: 'GB', name: 'United Kingdom', phoneCode: '+44', currency: 'GBP', min: 10, max: 10, example: '7911123456' },
  { code: 'AU', name: 'Australia', phoneCode: '+61', currency: 'AUD', min: 9, max: 9, example: '412345678' },
  { code: 'US', name: 'United States', phoneCode: '+1', currency: 'USD', min: 10, max: 10, example: '4155550199' },
  { code: 'CA', name: 'Canada', phoneCode: '+1', currency: 'CAD', min: 10, max: 10, example: '4165550199' },
  { code: 'NZ', name: 'New Zealand', phoneCode: '+64', currency: 'NZD', min: 8, max: 10, example: '211234567' },
  { code: 'ZA', name: 'South Africa', phoneCode: '+27', currency: 'ZAR', min: 9, max: 9, example: '711234567' },
  { code: 'LK', name: 'Sri Lanka', phoneCode: '+94', currency: 'LKR', min: 9, max: 9, example: '712345678' },
  { code: 'SG', name: 'Singapore', phoneCode: '+65', currency: 'SGD', min: 8, max: 8, example: '81234567' },
  { code: 'PK', name: 'Pakistan', phoneCode: '+92', currency: 'PKR', min: 10, max: 10, example: '3001234567' },
  { code: 'BD', name: 'Bangladesh', phoneCode: '+880', currency: 'BDT', min: 10, max: 10, example: '1712345678' },
  { code: 'MY', name: 'Malaysia', phoneCode: '+60', currency: 'MYR', min: 9, max: 10, example: '123456789' },
  { code: 'OM', name: 'Oman', phoneCode: '+968', currency: 'OMR', min: 8, max: 8, example: '91234567' },
  { code: 'QA', name: 'Qatar', phoneCode: '+974', currency: 'QAR', min: 8, max: 8, example: '33123456' },
  { code: 'SA', name: 'Saudi Arabia', phoneCode: '+966', currency: 'SAR', min: 9, max: 9, example: '512345678' },
  { code: 'KW', name: 'Kuwait', phoneCode: '+965', currency: 'KWD', min: 8, max: 8, example: '51234567' },
  { code: 'BH', name: 'Bahrain', phoneCode: '+973', currency: 'BHD', min: 8, max: 8, example: '36123456' },
  { code: 'NP', name: 'Nepal', phoneCode: '+977', currency: 'NPR', min: 10, max: 10, example: '9841234567' },
];

const RULES_BY_CODE = DEFAULT_COUNTRIES.reduce((acc, c) => {
  acc[c.code] = c;
  return acc;
}, {});

export const getCountryFlag = (isoCode = 'IN') => {
  const code = String(isoCode || 'IN').toUpperCase();
  if (code.length !== 2) return '🌍';
  return code.replace(/./g, (char) => String.fromCodePoint(127397 + char.charCodeAt(0)));
};

export const getPhoneRule = (isoCode = 'IN') => {
  const code = String(isoCode || 'IN').toUpperCase();
  return RULES_BY_CODE[code] || { code, name: code, phoneCode: '+91', currency: 'INR', min: 6, max: 15, example: 'Phone number' };
};

export const validateCountryPhone = (rawDigits, isoCode = 'IN') => {
  const rule = getPhoneRule(isoCode);
  const digits = String(rawDigits || '').replace(/\D/g, '');
  const valid = digits.length >= rule.min && digits.length <= rule.max;
  return {
    valid,
    digits,
    min: rule.min,
    max: rule.max,
    message: valid
      ? ''
      : `Enter ${rule.min === rule.max ? `${rule.min}` : `${rule.min}-${rule.max}`} digits for ${rule.name}`,
  };
};

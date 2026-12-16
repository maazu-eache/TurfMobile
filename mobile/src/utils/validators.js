const NAME_REGEX = /^[A-Za-z0-9 ]+$/;
const LETTER_REGEX = /[A-Za-z]/;
const GMAIL_REGEX = /^[a-z0-9]+(?:[._+-][a-z0-9]+)*@gmail\.com$/;

export const validateUserName = (raw) => {
  const value = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!value) {
    return { valid: false, value, message: 'Full name is required' };
  }
  if (value.length < 2) {
    return { valid: false, value, message: 'Name must be at least 2 characters' };
  }
  if (value.length > 100) {
    return { valid: false, value, message: 'Name must be 100 characters or less' };
  }
  if (!NAME_REGEX.test(value)) {
    return {
      valid: false,
      value,
      message: 'Name cannot contain symbols or emojis (letters, numbers, and spaces only)',
    };
  }
  if (!LETTER_REGEX.test(value)) {
    return { valid: false, value, message: 'Name must include at least one letter' };
  }
  return { valid: true, value };
};

export const validateManualGmail = (raw) => {
  const value = String(raw || '').trim().toLowerCase();
  if (!value) {
    return { valid: false, value, message: 'Gmail address is required' };
  }
  if (!GMAIL_REGEX.test(value)) {
    return {
      valid: false,
      value,
      message: 'Please enter a valid @gmail.com address (e.g. name@gmail.com)',
    };
  }
  return { valid: true, value };
};

export const isUnchangedOAuthEmail = (rawEmail, user) => {
  const incoming = String(rawEmail || '').trim().toLowerCase();
  const current = String(user?.email || '').trim().toLowerCase();
  if (!incoming || !current || incoming !== current) return false;
  return Boolean(user?.appleId || user?.isOAuthUser || incoming.endsWith('@privaterelay.appleid.com'));
};

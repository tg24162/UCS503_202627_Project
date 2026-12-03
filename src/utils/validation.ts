/** Input validators. Each returns an error message, or null when valid. */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Longest display name accepted, in characters (code points, so emoji/Devanagari count once). */
export const DISPLAY_NAME_MAX = 50;

/**
 * Normalises a display name: trims the ends and collapses runs of whitespace (including
 * accidental double spaces) to one space. Letters from any script are preserved.
 */
export function normalizeDisplayName(v: string): string {
  const s = typeof v.normalize === 'function' ? v.normalize('NFC') : v;
  return s.trim().replace(/\s+/gu, ' ');
}

/**
 * Display names are what people are called in the app ("Kevin Thomas Mathew",
 * "Zoë Fernandes", "अनन्या"). They may contain spaces and need not be unique – the
 * account is identified by its internal id and its unique email.
 */
export function validateUsername(v: string): string | null {
  const s = normalizeDisplayName(v);
  if (!s) return 'Enter your name';
  if ([...s].length > DISPLAY_NAME_MAX) return `Name must be at most ${DISPLAY_NAME_MAX} characters`;
  // Control and invisible formatting characters are refused, except the zero-width
  // (non-)joiners U+200C/U+200D that many Indic scripts need to spell names correctly.
  if (/\p{Cc}|(?![‌‍])\p{Cf}/u.test(s)) return 'Name contains characters that cannot be displayed';
  if (!/[\p{L}\p{N}]/u.test(s)) return 'Name must contain at least one letter or number';
  return null;
}

export function validateEmail(v: string): string | null {
  const s = v.trim();
  if (!s) return 'Enter your email address';
  if (!EMAIL_RE.test(s)) return 'Enter a valid email address';
  return null;
}

export function validateNewPassword(v: string): string | null {
  if (!v) return 'Enter a password';
  if (v.length < 8) return 'Password must be at least 8 characters';
  if (!/[A-Za-z]/.test(v) || !/\d/.test(v)) return 'Password must contain letters and numbers';
  if (v.length > 128) return 'Password is too long';
  return null;
}

export function validateConfirm(password: string, confirm: string): string | null {
  if (!confirm) return 'Confirm your password';
  if (password !== confirm) return 'Passwords do not match';
  return null;
}

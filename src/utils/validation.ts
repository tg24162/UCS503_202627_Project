/** Input validators. Each returns an error message, or null when valid. */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateUsername(v: string): string | null {
  const s = v.trim();
  if (!s) return 'Enter a username';
  if (s.length < 3) return 'Username must be at least 3 characters';
  if (s.length > 24) return 'Username must be at most 24 characters';
  if (!/^[A-Za-z0-9_.]+$/.test(s)) return 'Use only letters, numbers, dots and underscores';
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

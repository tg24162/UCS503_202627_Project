import type { Db } from '../db/types';
import { userRepository } from '../repositories/userRepository';
import type { User } from '../types/models';
import {
  validateConfirm,
  validateEmail,
  validateNewPassword,
  validateUsername,
} from '../utils/validation';
import {
  generateRecoveryCode,
  hashSecret,
  normalizeRecoveryCode,
  verifySecret,
} from './passwordHasher';

/**
 * LOCAL PROTOTYPE AUTHENTICATION.
 * Accounts live only in this device's SQLite database; credentials are verified on
 * the device. Nothing is verified by a remote identity server. The UI states this.
 */

export class AuthError extends Error {
  /** All field errors at once (validation), keyed by field; `field` is the first one. */
  public fields: Record<string, string>;
  constructor(message: string, public field?: string, fields?: Record<string, string>) {
    super(message);
    this.name = 'AuthError';
    this.fields = fields ?? (field ? { [field]: message } : {});
  }
}

/** Throws one AuthError carrying every failing field, so forms can show them together. */
function checkAll(checks: [string, string | null][]) {
  const fields: Record<string, string> = {};
  for (const [field, error] of checks) if (error && !fields[field]) fields[field] = error;
  const keys = Object.keys(fields);
  if (keys.length) throw new AuthError(fields[keys[0]], keys[0], fields);
}

export interface SignUpInput {
  username: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export interface LoginInput {
  username: string;
  email: string;
  password: string;
}

function check(field: string, error: string | null) {
  if (error) throw new AuthError(error, field);
}

export const authService = {
  /** Creates an account and returns the one-time recovery code to show the user. */
  async signUp(db: Db, input: SignUpInput): Promise<{ user: User; recoveryCode: string }> {
    checkAll([
      ['username', validateUsername(input.username)],
      ['email', validateEmail(input.email)],
      ['password', validateNewPassword(input.password)],
      ['confirmPassword', validateConfirm(input.password, input.confirmPassword)],
    ]);

    if (await userRepository.usernameExists(db, input.username)) {
      throw new AuthError('This username is already taken', 'username');
    }
    if (await userRepository.emailExists(db, input.email)) {
      throw new AuthError('An account with this email already exists', 'email');
    }

    const pw = await hashSecret(input.password);
    const recoveryCode = generateRecoveryCode();
    const rc = await hashSecret(normalizeRecoveryCode(recoveryCode), undefined, pw.iterations);

    const user = await userRepository.create(db, {
      username: input.username.trim(),
      email: input.email.trim().toLowerCase(),
      passwordHash: pw.hash,
      passwordSalt: pw.salt,
      passwordIterations: pw.iterations,
      recoveryHash: rc.hash,
      recoverySalt: rc.salt,
    });
    return { user, recoveryCode };
  },

  async logIn(db: Db, input: LoginInput): Promise<User> {
    checkAll([
      ['username', input.username.trim() ? null : 'Enter your username'],
      ['email', validateEmail(input.email)],
      ['password', input.password ? null : 'Enter your password'],
    ]);

    const row = await userRepository.findCredentialsByUsername(db, input.username);
    if (!row) throw new AuthError('No account found with this username', 'username');
    if (row.email.toLowerCase() !== input.email.trim().toLowerCase()) {
      throw new AuthError('This email does not match the username', 'email');
    }
    const ok = await verifySecret(input.password, row.password_hash, row.password_salt, row.password_iterations);
    if (!ok) throw new AuthError('Incorrect password', 'password');
    const user = await userRepository.getById(db, row.id);
    if (!user) throw new AuthError('Account not found');
    return user;
  },

  /**
   * Local recovery: the user proves ownership with the recovery code shown at sign-up.
   * Returns a NEW recovery code (codes are single-use).
   */
  async resetPassword(
    db: Db,
    input: { email: string; recoveryCode: string; newPassword: string; confirmPassword: string },
  ): Promise<{ newRecoveryCode: string }> {
    check('email', validateEmail(input.email));
    if (!normalizeRecoveryCode(input.recoveryCode)) throw new AuthError('Enter your recovery code', 'recoveryCode');
    check('newPassword', validateNewPassword(input.newPassword));
    check('confirmPassword', validateConfirm(input.newPassword, input.confirmPassword));

    const row = await userRepository.findCredentialsByEmail(db, input.email);
    const generic = new AuthError('Email or recovery code is incorrect', 'recoveryCode');
    if (!row) throw generic;
    const ok = await verifySecret(
      normalizeRecoveryCode(input.recoveryCode),
      row.recovery_hash,
      row.recovery_salt,
      row.password_iterations,
    );
    if (!ok) throw generic;

    const pw = await hashSecret(input.newPassword);
    const newRecoveryCode = generateRecoveryCode();
    const rc = await hashSecret(normalizeRecoveryCode(newRecoveryCode), undefined, pw.iterations);
    await db.transaction(async () => {
      await userRepository.updatePassword(db, row.id, pw.hash, pw.salt, pw.iterations);
      await userRepository.updateRecovery(db, row.id, rc.hash, rc.salt);
    });
    return { newRecoveryCode };
  },

  async changePassword(db: Db, userId: number, current: string, next: string, confirm: string): Promise<void> {
    if (!current) throw new AuthError('Enter your current password', 'current');
    check('newPassword', validateNewPassword(next));
    check('confirmPassword', validateConfirm(next, confirm));
    const row = await userRepository.findCredentialsById(db, userId);
    if (!row) throw new AuthError('Account not found');
    const ok = await verifySecret(current, row.password_hash, row.password_salt, row.password_iterations);
    if (!ok) throw new AuthError('Current password is incorrect', 'current');
    // Keep the stored iteration count: the recovery-code hash shares it and is not re-hashed here.
    const pw = await hashSecret(next, undefined, row.password_iterations);
    await userRepository.updatePassword(db, userId, pw.hash, pw.salt, pw.iterations);
  },

  async changeUsername(db: Db, userId: number, username: string): Promise<void> {
    check('username', validateUsername(username));
    if (await userRepository.usernameExists(db, username, userId)) {
      throw new AuthError('This username is already taken', 'username');
    }
    await userRepository.updateUsername(db, userId, username);
  },

  async deleteAccount(db: Db, userId: number, password: string): Promise<void> {
    const row = await userRepository.findCredentialsById(db, userId);
    if (!row) throw new AuthError('Account not found');
    const ok = await verifySecret(password, row.password_hash, row.password_salt, row.password_iterations);
    if (!ok) throw new AuthError('Incorrect password', 'password');
    await userRepository.delete(db, userId);
  },
};

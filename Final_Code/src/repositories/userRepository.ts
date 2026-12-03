import type { Db } from '../db/types';
import type { ThemePreference, User, UserPreferences } from '../types/models';
import { nowIso } from '../utils/dates';

interface UserRow {
  id: number;
  username: string;
  email: string;
  created_at: string;
  onboarding_completed: number;
}

export interface UserCredentialRow extends UserRow {
  password_hash: string;
  password_salt: string;
  password_iterations: number;
  recovery_hash: string;
  recovery_salt: string;
}

const toUser = (r: UserRow): User => ({
  id: r.id,
  username: r.username,
  email: r.email,
  createdAt: r.created_at,
  onboardingCompleted: r.onboarding_completed === 1,
});

export interface NewUserRecord {
  username: string;
  email: string;
  passwordHash: string;
  passwordSalt: string;
  passwordIterations: number;
  recoveryHash: string;
  recoverySalt: string;
}

export const userRepository = {
  async create(db: Db, rec: NewUserRecord): Promise<User> {
    const now = nowIso();
    let id = 0;
    await db.transaction(async () => {
      const r = await db.run(
        `INSERT INTO users (username, email, password_hash, password_salt, password_iterations,
           recovery_hash, recovery_salt, onboarding_completed, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        [rec.username, rec.email, rec.passwordHash, rec.passwordSalt, rec.passwordIterations,
          rec.recoveryHash, rec.recoverySalt, now, now],
      );
      id = r.lastInsertRowId;
      await db.run(`INSERT INTO user_preferences (user_id, updated_at) VALUES (?, ?)`, [id, now]);
      await db.run(
        `INSERT INTO monthly_budgets (user_id, month, amount_paise, updated_at) VALUES (?, 'default', 0, ?)`,
        [id, now],
      );
    });
    const user = await this.getById(db, id);
    if (!user) throw new Error('User could not be created');
    return user;
  },

  async getById(db: Db, id: number): Promise<User | null> {
    const r = await db.first<UserRow>(
      'SELECT id, username, email, created_at, onboarding_completed FROM users WHERE id = ?',
      [id],
    );
    return r ? toUser(r) : null;
  },

  /** Email is the unique login identifier (column is COLLATE NOCASE). */
  async findCredentialsByEmail(db: Db, email: string): Promise<UserCredentialRow | null> {
    return db.first<UserCredentialRow>('SELECT * FROM users WHERE email = ?', [email.trim()]);
  },

  async findCredentialsById(db: Db, id: number): Promise<UserCredentialRow | null> {
    return db.first<UserCredentialRow>('SELECT * FROM users WHERE id = ?', [id]);
  },

  async emailExists(db: Db, email: string): Promise<boolean> {
    const r = await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM users WHERE email = ?', [email.trim()]);
    return (r?.n ?? 0) > 0;
  },

  /** Changes the login email (stored trimmed and lower-case). The UNIQUE NOCASE index rejects duplicates. */
  async updateEmail(db: Db, id: number, email: string): Promise<void> {
    await db.run('UPDATE users SET email = ?, updated_at = ? WHERE id = ?', [email.trim().toLowerCase(), nowIso(), id]);
  },

  async updateUsername(db: Db, id: number, username: string): Promise<void> {
    await db.run('UPDATE users SET username = ?, updated_at = ? WHERE id = ?', [username.trim(), nowIso(), id]);
  },

  async updatePassword(db: Db, id: number, hash: string, salt: string, iterations: number): Promise<void> {
    await db.run(
      'UPDATE users SET password_hash = ?, password_salt = ?, password_iterations = ?, updated_at = ? WHERE id = ?',
      [hash, salt, iterations, nowIso(), id],
    );
  },

  async updateRecovery(db: Db, id: number, hash: string, salt: string): Promise<void> {
    await db.run('UPDATE users SET recovery_hash = ?, recovery_salt = ?, updated_at = ? WHERE id = ?', [
      hash, salt, nowIso(), id,
    ]);
  },

  async setOnboardingCompleted(db: Db, id: number, completed: boolean): Promise<void> {
    await db.run('UPDATE users SET onboarding_completed = ?, updated_at = ? WHERE id = ?', [
      completed ? 1 : 0, nowIso(), id,
    ]);
  },

  /** Deletes the user; ON DELETE CASCADE removes all of their financial records. */
  async delete(db: Db, id: number): Promise<void> {
    await db.run('DELETE FROM users WHERE id = ?', [id]);
  },
};

interface PrefRow {
  theme: ThemePreference;
  language: string;
  notify_budget: number;
  notify_recurring: number;
  has_recurring_commitments: number;
  demo_data_loaded: number;
}

export const preferencesRepository = {
  async get(db: Db, userId: number): Promise<UserPreferences> {
    const r = await db.first<PrefRow>('SELECT * FROM user_preferences WHERE user_id = ?', [userId]);
    return {
      theme: r?.theme ?? 'system',
      language: r?.language ?? 'en',
      notifyBudget: (r?.notify_budget ?? 1) === 1,
      notifyRecurring: (r?.notify_recurring ?? 1) === 1,
      hasRecurringCommitments: (r?.has_recurring_commitments ?? 0) === 1,
      demoDataLoaded: (r?.demo_data_loaded ?? 0) === 1,
    };
  },

  async update(db: Db, userId: number, patch: Partial<UserPreferences>): Promise<void> {
    const cols: string[] = [];
    const vals: (string | number)[] = [];
    const map: Record<keyof UserPreferences, string> = {
      theme: 'theme',
      language: 'language',
      notifyBudget: 'notify_budget',
      notifyRecurring: 'notify_recurring',
      hasRecurringCommitments: 'has_recurring_commitments',
      demoDataLoaded: 'demo_data_loaded',
    };
    for (const [k, v] of Object.entries(patch) as [keyof UserPreferences, unknown][]) {
      if (v === undefined) continue;
      cols.push(`${map[k]} = ?`);
      vals.push(typeof v === 'boolean' ? (v ? 1 : 0) : (v as string));
    }
    if (!cols.length) return;
    cols.push('updated_at = ?');
    vals.push(nowIso());
    await db.run(`UPDATE user_preferences SET ${cols.join(', ')} WHERE user_id = ?`, [...vals, userId]);
  },
};

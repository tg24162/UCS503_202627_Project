import type { CategoryId } from '../constants/categories';
import type { Db } from '../db/types';
import type { CategoryPreference } from '../types/models';
import { nowIso } from '../utils/dates';
import type { Paise } from '../utils/money';

export const budgetRepository = {
  /** Budget for a month: the month-specific row if present, else the standing default. */
  async getForMonth(db: Db, userId: number, monthKey: string): Promise<Paise> {
    const r = await db.first<{ amount_paise: number }>(
      `SELECT amount_paise FROM monthly_budgets WHERE user_id = ? AND month IN (?, 'default')
       ORDER BY CASE month WHEN 'default' THEN 1 ELSE 0 END LIMIT 1`,
      [userId, monthKey],
    );
    return r?.amount_paise ?? 0;
  },

  /**
   * The raw budget rows for a month, without falling back: `monthPaise` is the budget
   * recorded for that month (null if none was ever recorded) and `defaultPaise` the
   * currently configured standing budget. Analytics use this to avoid presenting
   * today's budget as if it had applied to a past month.
   */
  async getMonthSnapshot(db: Db, userId: number, monthKey: string): Promise<{ monthPaise: Paise | null; defaultPaise: Paise | null }> {
    const rows = await db.all<{ month: string; amount_paise: number }>(
      `SELECT month, amount_paise FROM monthly_budgets WHERE user_id = ? AND month IN (?, 'default')`,
      [userId, monthKey],
    );
    return {
      monthPaise: rows.find((r) => r.month === monthKey)?.amount_paise ?? null,
      defaultPaise: rows.find((r) => r.month === 'default')?.amount_paise ?? null,
    };
  },

  /**
   * Records the standing budget as the given month's budget if that month has none yet
   * (called for the current month), so later months keep the budget that applied while
   * they were current even after the standing budget changes. Never overwrites.
   */
  async snapshotMonth(db: Db, userId: number, monthKey: string): Promise<void> {
    await db.run(
      `INSERT OR IGNORE INTO monthly_budgets (user_id, month, amount_paise, updated_at)
       SELECT user_id, ?, amount_paise, ? FROM monthly_budgets WHERE user_id = ? AND month = 'default'`,
      [monthKey, nowIso(), userId],
    );
  },

  /**
   * Sets the standing default and the given month's budget together, so that changing
   * the budget affects the current month immediately and future months by default.
   */
  async setBudget(db: Db, userId: number, monthKey: string, amount: Paise): Promise<void> {
    const now = nowIso();
    await db.transaction(async () => {
      for (const month of ['default', monthKey]) {
        await db.run(
          `INSERT INTO monthly_budgets (user_id, month, amount_paise, updated_at) VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id, month) DO UPDATE SET amount_paise = excluded.amount_paise, updated_at = excluded.updated_at`,
          [userId, month, amount, now],
        );
      }
    });
  },
};

export const categoryPreferenceRepository = {
  async list(db: Db, userId: number): Promise<CategoryPreference[]> {
    const rows = await db.all<{ category_id: CategoryId; monthly_target_paise: number | null }>(
      'SELECT category_id, monthly_target_paise FROM user_category_preferences WHERE user_id = ? ORDER BY category_id',
      [userId],
    );
    return rows.map((r) => ({ categoryId: r.category_id, monthlyTargetPaise: r.monthly_target_paise }));
  },

  /** Replaces the user's full set of "reduce spending" categories. */
  async replaceAll(db: Db, userId: number, prefs: CategoryPreference[]): Promise<void> {
    const now = nowIso();
    await db.transaction(async () => {
      await db.run('DELETE FROM user_category_preferences WHERE user_id = ?', [userId]);
      for (const p of prefs) {
        await db.run(
          'INSERT INTO user_category_preferences (user_id, category_id, monthly_target_paise, created_at) VALUES (?, ?, ?, ?)',
          [userId, p.categoryId, p.monthlyTargetPaise, now],
        );
      }
    });
  },
};

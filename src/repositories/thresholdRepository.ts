import { CATEGORIES, type CategoryId } from '../constants/categories';
import { DEFAULT_CATEGORY_THRESHOLDS_PAISE } from '../constants/categoryThresholds';
import type { Db } from '../db/types';
import { nowIso } from '../utils/dates';
import type { Paise } from '../utils/money';

export interface CategoryThreshold {
  categoryId: CategoryId;
  thresholdPaise: Paise;
  defaultPaise: Paise;
  isCustom: boolean;
}

/** Monthly spending-alert thresholds, one row per (user, main category). */
export const thresholdRepository = {
  /**
   * Creates the default rows that do not exist yet. INSERT OR IGNORE never touches an
   * existing row, so a user's custom value is never overwritten (safe on every launch).
   */
  async ensureDefaults(db: Db, userId: number): Promise<void> {
    const now = nowIso();
    for (const c of CATEGORIES) {
      await db.run(
        `INSERT OR IGNORE INTO category_thresholds (user_id, category_id, threshold_paise, is_custom, updated_at)
         VALUES (?, ?, ?, 0, ?)`,
        [userId, c.id, DEFAULT_CATEGORY_THRESHOLDS_PAISE[c.id], now],
      );
    }
  },

  async list(db: Db, userId: number): Promise<CategoryThreshold[]> {
    await this.ensureDefaults(db, userId);
    const rows = await db.all<{ category_id: CategoryId; threshold_paise: number; is_custom: number }>(
      'SELECT category_id, threshold_paise, is_custom FROM category_thresholds WHERE user_id = ?',
      [userId],
    );
    const byId = new Map(rows.map((r) => [r.category_id, r]));
    return CATEGORIES.map((c) => {
      const r = byId.get(c.id);
      const def = DEFAULT_CATEGORY_THRESHOLDS_PAISE[c.id];
      return { categoryId: c.id, thresholdPaise: r?.threshold_paise ?? def, defaultPaise: def, isCustom: r ? r.is_custom === 1 : false };
    });
  },

  /** Saves a value; a value equal to the default is stored as "default", not custom. */
  async set(db: Db, userId: number, categoryId: CategoryId, thresholdPaise: Paise): Promise<void> {
    if (!Number.isInteger(thresholdPaise) || thresholdPaise <= 0) throw new Error('A threshold must be greater than zero');
    const isCustom = thresholdPaise !== DEFAULT_CATEGORY_THRESHOLDS_PAISE[categoryId] ? 1 : 0;
    await db.run(
      `INSERT INTO category_thresholds (user_id, category_id, threshold_paise, is_custom, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, category_id) DO UPDATE SET threshold_paise = excluded.threshold_paise,
         is_custom = excluded.is_custom, updated_at = excluded.updated_at`,
      [userId, categoryId, thresholdPaise, isCustom, nowIso()],
    );
  },

  async restoreDefaults(db: Db, userId: number): Promise<void> {
    await db.transaction(async () => {
      for (const c of CATEGORIES) await this.set(db, userId, c.id, DEFAULT_CATEGORY_THRESHOLDS_PAISE[c.id]);
    });
  },
};

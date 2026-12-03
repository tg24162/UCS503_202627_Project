import type { Db } from '../db/types';
import type { MerchantMapping } from '../types/models';
import { nowIso } from '../utils/dates';

export const mappingRepository = {
  async listAll(db: Db, userId: number): Promise<MerchantMapping[]> {
    const rows = await db.all<{ keyword: string; category_id: string; subcategory_id: string | null; use_count: number }>(
      'SELECT keyword, category_id, subcategory_id, use_count FROM merchant_category_mappings WHERE user_id = ?',
      [userId],
    );
    return rows.map((r) => ({
      keyword: r.keyword,
      categoryId: r.category_id,
      subcategoryId: r.subcategory_id,
      useCount: r.use_count,
    }));
  },

  /** Upserts a learned mapping; the latest user choice wins. */
  async upsert(db: Db, userId: number, keyword: string, categoryId: string, subcategoryId: string | null): Promise<void> {
    if (!keyword) return;
    await db.run(
      `INSERT INTO merchant_category_mappings (user_id, keyword, category_id, subcategory_id, use_count, updated_at)
       VALUES (?, ?, ?, ?, 1, ?)
       ON CONFLICT(user_id, keyword) DO UPDATE SET category_id = excluded.category_id,
         subcategory_id = excluded.subcategory_id, use_count = use_count + 1, updated_at = excluded.updated_at`,
      [userId, keyword, categoryId, subcategoryId, nowIso()],
    );
  },
};

export const notificationHistoryRepository = {
  /**
   * Records a notification. Returns false if one with the same kind+ref was already
   * recorded (the UNIQUE constraint is what prevents duplicate alerts).
   */
  async tryRecord(db: Db, userId: number, kind: string, refKey: string, title: string, body: string): Promise<boolean> {
    const r = await db.run(
      `INSERT OR IGNORE INTO notification_history (user_id, kind, ref_key, title, body, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [userId, kind, refKey, title, body, nowIso()],
    );
    return r.changes > 0;
  },

  async exists(db: Db, userId: number, kind: string, refKey: string): Promise<boolean> {
    const r = await db.first<{ n: number }>(
      'SELECT COUNT(*) AS n FROM notification_history WHERE user_id = ? AND kind = ? AND ref_key = ?',
      [userId, kind, refKey],
    );
    return (r?.n ?? 0) > 0;
  },

  async remove(db: Db, userId: number, kind: string, refKey: string): Promise<void> {
    await db.run('DELETE FROM notification_history WHERE user_id = ? AND kind = ? AND ref_key = ?', [userId, kind, refKey]);
  },

  async recent(db: Db, userId: number, limit = 20) {
    return db.all<{ kind: string; title: string; body: string; created_at: string }>(
      'SELECT kind, title, body, created_at FROM notification_history WHERE user_id = ? ORDER BY id DESC LIMIT ?',
      [userId, limit],
    );
  },
};

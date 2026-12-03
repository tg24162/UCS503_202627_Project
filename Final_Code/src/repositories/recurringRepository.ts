import type { Frequency, RecurringKind } from '../constants/categories';
import type { Db } from '../db/types';
import type { RecurringPayment, RecurringPaymentInput } from '../types/models';
import { nowIso } from '../utils/dates';

interface Row {
  id: number;
  user_id: number;
  title: string;
  amount_paise: number;
  kind: RecurringKind;
  frequency: Frequency;
  category_id: string;
  subcategory_id: string | null;
  start_date: string;
  next_due_date: string;
  last_paid_date: string | null;
  active: number;
  notification_id: string | null;
  reminder_days_before: number;
  created_at: string;
  updated_at: string;
}

const toModel = (r: Row): RecurringPayment => ({
  id: r.id,
  userId: r.user_id,
  title: r.title,
  amountPaise: r.amount_paise,
  kind: r.kind,
  frequency: r.frequency,
  categoryId: r.category_id,
  subcategoryId: r.subcategory_id,
  startDate: r.start_date,
  nextDueDate: r.next_due_date,
  lastPaidDate: r.last_paid_date,
  active: r.active === 1,
  notificationId: r.notification_id,
  reminderDaysBefore: r.reminder_days_before ?? 1,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const recurringRepository = {
  async create(db: Db, userId: number, input: RecurringPaymentInput): Promise<number> {
    const now = nowIso();
    const r = await db.run(
      `INSERT INTO recurring_payments (user_id, title, amount_paise, kind, frequency, category_id, subcategory_id,
         start_date, next_due_date, active, reminder_days_before, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId, input.title.trim(), input.amountPaise, input.kind, input.frequency, input.categoryId,
        input.subcategoryId, input.startDate, input.nextDueDate, input.active ? 1 : 0, input.reminderDaysBefore ?? 1, now, now],
    );
    return r.lastInsertRowId;
  },

  async update(db: Db, userId: number, id: number, input: RecurringPaymentInput): Promise<void> {
    const r = await db.run(
      `UPDATE recurring_payments SET title = ?, amount_paise = ?, kind = ?, frequency = ?, category_id = ?,
         subcategory_id = ?, start_date = ?, next_due_date = ?, active = ?, reminder_days_before = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [input.title.trim(), input.amountPaise, input.kind, input.frequency, input.categoryId, input.subcategoryId,
        input.startDate, input.nextDueDate, input.active ? 1 : 0, input.reminderDaysBefore ?? 1, nowIso(), id, userId],
    );
    if (r.changes === 0) throw new Error('Recurring payment not found');
  },

  async setActive(db: Db, userId: number, id: number, active: boolean): Promise<void> {
    await db.run('UPDATE recurring_payments SET active = ?, updated_at = ? WHERE id = ? AND user_id = ?', [
      active ? 1 : 0, nowIso(), id, userId,
    ]);
  },

  async markPaid(db: Db, userId: number, id: number, paidDate: string, nextDueDate: string): Promise<void> {
    await db.run(
      'UPDATE recurring_payments SET last_paid_date = ?, next_due_date = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      [paidDate, nextDueDate, nowIso(), id, userId],
    );
  },

  async setNotificationId(db: Db, id: number, notificationId: string | null): Promise<void> {
    await db.run('UPDATE recurring_payments SET notification_id = ? WHERE id = ?', [notificationId, id]);
  },

  async delete(db: Db, userId: number, id: number): Promise<void> {
    await db.run('DELETE FROM recurring_payments WHERE id = ? AND user_id = ?', [id, userId]);
  },

  async getById(db: Db, userId: number, id: number): Promise<RecurringPayment | null> {
    const r = await db.first<Row>('SELECT * FROM recurring_payments WHERE id = ? AND user_id = ?', [id, userId]);
    return r ? toModel(r) : null;
  },

  async list(db: Db, userId: number, opts: { activeOnly?: boolean } = {}): Promise<RecurringPayment[]> {
    const rows = await db.all<Row>(
      `SELECT * FROM recurring_payments WHERE user_id = ? ${opts.activeOnly ? 'AND active = 1' : ''}
       ORDER BY active DESC, next_due_date ASC, id ASC`,
      [userId],
    );
    return rows.map(toModel);
  },
};

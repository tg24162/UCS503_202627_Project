import { isValidCategory, type PaymentMethod } from '../constants/categories';
import type { Db } from '../db/types';
import { recurringRepository } from '../repositories/recurringRepository';
import { transactionRepository } from '../repositories/transactionRepository';
import type { RecurringPaymentInput } from '../types/models';
import { isValidDateKey, nowIso, type DateKey } from '../utils/dates';
import { advanceDueDate, validateReminderDays } from './recurrence';

/**
 * Recurring payments are REMINDERS, not automatic deductions: nothing is recorded
 * when a payment becomes due. The user confirms a payment when it actually happens,
 * which creates a normal expense (source 'recurring') and advances the due date.
 * Notification scheduling is handled separately by notificationService.
 */

export function validateRecurring(input: RecurringPaymentInput): string | null {
  if (!input.title.trim()) return 'Enter a title or recipient';
  if (!(input.amountPaise > 0)) return 'Enter an amount greater than zero';
  if (!isValidDateKey(input.startDate)) return 'Choose a valid start date';
  if (!isValidDateKey(input.nextDueDate)) return 'Choose a valid next due date';
  if (input.nextDueDate < input.startDate) return 'The next due date cannot be before the start date';
  if (!isValidCategory(input.categoryId, input.subcategoryId)) return 'Choose a valid expense category';
  if (input.reminderDaysBefore !== undefined) {
    const e = validateReminderDays(input.reminderDaysBefore);
    if (e) return e;
  }
  return null;
}

export const recurringService = {
  async save(db: Db, userId: number, id: number | null, input: RecurringPaymentInput): Promise<number> {
    const err = validateRecurring(input);
    if (err) throw new Error(err);
    if (id === null) return recurringRepository.create(db, userId, input);
    await recurringRepository.update(db, userId, id, input);
    return id;
  },

  async confirmPayment(
    db: Db,
    userId: number,
    id: number,
    opts: { paidDate: DateKey; paymentMethod: PaymentMethod; amountPaise?: number },
  ): Promise<number> {
    const rec = await recurringRepository.getById(db, userId, id);
    if (!rec) throw new Error('Recurring payment not found');
    if (!isValidDateKey(opts.paidDate)) throw new Error('Choose a valid payment date');
    const amount = opts.amountPaise ?? rec.amountPaise;
    if (!(amount > 0)) throw new Error('Enter an amount greater than zero');
    const nextDue = advanceDueDate(rec.nextDueDate, rec.frequency, rec.startDate);
    const now = nowIso();
    let txnId = 0;
    // The expense and the due-date advance are written atomically.
    await db.transaction(async () => {
      const r = await db.run(
        `INSERT INTO transactions (user_id, title, amount_paise, category_id, subcategory_id, txn_date, payment_method,
           description, source, recurring_payment_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'recurring', ?, ?, ?)`,
        [userId, rec.title, amount, rec.categoryId, rec.subcategoryId, opts.paidDate, opts.paymentMethod,
          `${rec.kind === 'emi' ? 'EMI' : rec.kind[0].toUpperCase() + rec.kind.slice(1)} payment due ${rec.nextDueDate}`, id, now, now],
      );
      txnId = r.lastInsertRowId;
      await db.run(
        'UPDATE recurring_payments SET last_paid_date = ?, next_due_date = ?, updated_at = ? WHERE id = ? AND user_id = ?',
        [opts.paidDate, nextDue, now, id, userId],
      );
    });
    return txnId;
  },

  /** Skips the current occurrence without recording an expense. */
  async skipOccurrence(db: Db, userId: number, id: number): Promise<void> {
    const rec = await recurringRepository.getById(db, userId, id);
    if (!rec) throw new Error('Recurring payment not found');
    await recurringRepository.update(db, userId, id, { ...rec, nextDueDate: advanceDueDate(rec.nextDueDate, rec.frequency, rec.startDate) });
  },

  /** Deleting keeps past expenses (their recurring_payment_id becomes NULL). */
  async remove(db: Db, userId: number, id: number): Promise<void> {
    await recurringRepository.delete(db, userId, id);
  },

  async history(db: Db, userId: number, id: number) {
    const all = await transactionRepository.list(db, userId, { source: 'recurring' });
    return all.filter((t) => t.recurringPaymentId === id);
  },
};

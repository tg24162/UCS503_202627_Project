import type { Frequency } from '../constants/categories';
import { addDays, addMonthsClamped, parseDateKey, type DateKey } from '../utils/dates';

const MONTHS: Record<Exclude<Frequency, 'weekly'>, number> = { monthly: 1, quarterly: 3, yearly: 12 };

/**
 * The due date `steps` periods after `from`. Monthly-style periods keep the day of
 * month of `anchorDate` (the start date), clamped to shorter months, so a payment
 * that starts on the 31st is due on 28/29 Feb and back on 31 Mar (no drift).
 */
export function advanceDueDate(from: DateKey, frequency: Frequency, anchorDate: DateKey, steps = 1): DateKey {
  if (frequency === 'weekly') return addDays(from, 7 * steps);
  const anchorDay = parseDateKey(anchorDate).getDate();
  return addMonthsClamped(from, MONTHS[frequency] * steps, anchorDay);
}

/** First occurrence on/after `today`, counting periods from `startDate`. */
export function firstDueOnOrAfter(startDate: DateKey, frequency: Frequency, today: DateKey): DateKey {
  let due = startDate;
  let guard = 0;
  while (due < today && guard++ < 2000) due = advanceDueDate(due, frequency, startDate);
  return due;
}

/** Lead-time choices offered in the form (days before the due date). */
export const REMINDER_PRESETS: { days: number; label: string }[] = [
  { days: 0, label: 'On the due date' },
  { days: 1, label: '1 day before' },
  { days: 2, label: '2 days before' },
  { days: 3, label: '3 days before' },
  { days: 7, label: '1 week before' },
  { days: 14, label: '2 weeks before' },
];
export const MAX_REMINDER_DAYS = 60;
export const DEFAULT_REMINDER_DAYS = 1;

export function reminderLabel(days: number): string {
  return REMINDER_PRESETS.find((p) => p.days === days)?.label ?? `${days} days before`;
}

/** Validates a lead time: a whole number of days from 0 to 60. */
export function validateReminderDays(days: number): string | null {
  if (!Number.isInteger(days) || days < 0) return 'Enter a whole number of days (0 or more)';
  if (days > MAX_REMINDER_DAYS) return `Reminders can be at most ${MAX_REMINDER_DAYS} days before`;
  return null;
}

/**
 * The reminder fires at 09:00 local time, `daysBefore` days before the due date (0 = on
 * the due date). Uses calendar-day arithmetic on local dates, so month and year
 * boundaries (due 1 Jan, 7 days before = 25 Dec) and DST shifts are handled.
 */
export function reminderDateFor(dueDate: DateKey, daysBefore: number = DEFAULT_REMINDER_DAYS): Date {
  const d = parseDateKey(addDays(dueDate, -daysBefore));
  d.setHours(9, 0, 0, 0);
  return d;
}

/** Notification title for a reminder, worded for its lead time. */
export function reminderTitle(title: string, daysBefore: number): string {
  if (daysBefore === 0) return `${title} is due today`;
  if (daysBefore === 1) return `${title} is due tomorrow`;
  if (daysBefore === 7) return `${title} is due in a week`;
  if (daysBefore === 14) return `${title} is due in 2 weeks`;
  return `${title} is due in ${daysBefore} days`;
}

/**
 * When to remind for a payment, given the current time:
 *  - normally 09:00, `daysBefore` days before the due date;
 *  - if that moment has already passed (e.g. a payment created two days before it is
 *    due with a one-week lead time) but 09:00 on the due date is still ahead, the
 *    reminder moves to 09:00 on the due date ("due today");
 *  - if the due date's 09:00 has passed too (due today after 09:00, or overdue), no
 *    notification is scheduled; the app shows the payment as due/overdue instead.
 */
export function planReminder(dueDate: DateKey, daysBefore: number, now: Date): { date: Date; daysBefore: number } | null {
  const planned = reminderDateFor(dueDate, daysBefore);
  if (planned.getTime() > now.getTime()) return { date: planned, daysBefore };
  const onDay = reminderDateFor(dueDate, 0);
  if (daysBefore > 0 && onDay.getTime() > now.getTime()) return { date: onDay, daysBefore: 0 };
  return null;
}

/** Stable notification identifier per payment: rescheduling replaces, never duplicates. */
export function reminderNotificationId(recurringId: number): string {
  return `recurring-${recurringId}`;
}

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

/** The reminder is sent at 09:00 local time on the day before the due date. */
export function reminderDateFor(dueDate: DateKey): Date {
  const d = parseDateKey(addDays(dueDate, -1));
  d.setHours(9, 0, 0, 0);
  return d;
}

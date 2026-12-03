// AndroidImportance is a TypeScript enum re-exported by expo-notifications; the import
// plugin cannot follow that re-export (tsc resolves it).
/* eslint-disable import/namespace */
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type { Db } from '../db/types';
import { notificationHistoryRepository } from '../repositories/mappingRepository';
import { recurringRepository } from '../repositories/recurringRepository';
import { preferencesRepository } from '../repositories/userRepository';
import { formatINR } from '../utils/money';
import { formatDate, monthKeyOf, todayKey } from '../utils/dates';
import { categoryName } from '../constants/categories';
import { decideBudgetAlerts, decideCategoryThresholdAlerts } from './budgetAlerts';
import { financeService } from './financeService';
import { planReminder, reminderNotificationId, reminderTitle } from './recurrence';

/**
 * Local notifications (no push server). Budget alerts are shown immediately when an
 * expense pushes spending over 90 % / 100 %; recurring-payment reminders are scheduled
 * for 09:00 a chosen number of days before the due date (per payment) and rescheduled whenever a payment is
 * created, edited, confirmed, paused or deleted.
 */

const BUDGET_CHANNEL = 'budget-alerts';
const REMINDER_CHANNEL = 'payment-reminders';

let initialised = false;

export async function initNotifications(): Promise<void> {
  if (initialised) return;
  initialised = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(BUDGET_CHANNEL, {
      name: 'Budget alerts',
      importance: Notifications.AndroidImportance.HIGH,
      description: 'Alerts when monthly spending reaches 90% or exceeds the budget, or a goal category passes its threshold',
    });
    await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL, {
      name: 'Payment reminders',
      importance: Notifications.AndroidImportance.DEFAULT,
      description: 'Reminders before recurring payments are due',
    });
  }
}

export async function notificationPermissionGranted(): Promise<boolean> {
  try {
    const p = await Notifications.getPermissionsAsync();
    return p.granted;
  } catch {
    return false;
  }
}

/** Asks for POST_NOTIFICATIONS (Android 13+). Returns whether notifications are allowed. */
export async function requestNotificationPermission(): Promise<boolean> {
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return true;
    if (!current.canAskAgain) return false;
    const r = await Notifications.requestPermissionsAsync();
    return r.granted;
  } catch (e) {
    console.warn('Notification permission request failed', e);
    return false;
  }
}

/**
 * Checks the budget after a transaction change and posts at most one alert per
 * threshold per month (deduplicated through the notification_history table).
 * Returns the alerts that were raised so the UI can also show them in-app.
 */
export async function checkBudgetAlerts(db: Db, userId: number): Promise<{ title: string; body: string }[]> {
  const prefs = await preferencesRepository.get(db, userId);
  if (!prefs.notifyBudget) return [];
  const status = await financeService.budgetStatus(db, userId, todayKey());
  const sent = new Set<string>();
  const refKey = `${status.month}:${status.budgetPaise}`;
  for (const kind of ['budget_90', 'budget_100']) {
    if (await notificationHistoryRepository.exists(db, userId, kind, refKey)) sent.add(`${kind}:${refKey}`);
  }
  const alerts = decideBudgetAlerts(status, sent);
  const raised: { title: string; body: string }[] = [];
  for (const a of alerts) {
    const fresh = await notificationHistoryRepository.tryRecord(db, userId, a.kind, a.refKey, a.title, a.body);
    if (!fresh) continue;
    raised.push({ title: a.title, body: a.body });
    try {
      await Notifications.scheduleNotificationAsync({
        content: { title: a.title, body: a.body, data: { type: a.kind } },
        trigger: Platform.OS === 'android' ? { channelId: BUDGET_CHANNEL } : null,
      });
    } catch (e) {
      console.warn('Could not post budget notification', e);
    }
  }
  return raised;
}

/**
 * Category-threshold warnings for the user's spending-goal categories (separate from
 * the overall budget alerts). At most one per category per calendar month: the
 * notification_history row (kind 'category_threshold', ref "YYYY-MM:category") makes
 * it idempotent, and a new month has a new ref, which resets it.
 *
 * `silent` records the crossing without posting a notification. It is used after the
 * user edits thresholds or goals: the dashboard shows the warning immediately, and no
 * notification is fired for a change the user just made themselves.
 */
export async function checkCategoryThresholdAlerts(db: Db, userId: number, opts: { silent?: boolean } = {}): Promise<{ title: string; body: string }[]> {
  const prefs = await preferencesRepository.get(db, userId);
  if (!prefs.notifyBudget) return [];
  const today = todayKey();
  const month = monthKeyOf(today);
  const status = await financeService.goalThresholdStatus(db, userId, today);
  const sent = new Set<string>();
  for (const s of status) {
    const ref = `${month}:${s.categoryId}`;
    if (await notificationHistoryRepository.exists(db, userId, 'category_threshold', ref)) sent.add(ref);
  }
  const alerts = decideCategoryThresholdAlerts(
    month,
    status.map((s) => s.categoryId),
    new Map(status.map((s) => [s.categoryId, s.spentPaise])),
    new Map(status.map((s) => [s.categoryId, s.thresholdPaise])),
    sent,
    categoryName,
  );
  const raised: { title: string; body: string }[] = [];
  for (const a of alerts) {
    const fresh = await notificationHistoryRepository.tryRecord(db, userId, a.kind, a.refKey, a.title, a.body);
    if (!fresh || opts.silent) continue;
    raised.push({ title: a.title, body: a.body });
    try {
      await Notifications.scheduleNotificationAsync({
        content: { title: a.title, body: a.body, data: { type: a.kind, categoryId: a.categoryId } },
        trigger: Platform.OS === 'android' ? { channelId: BUDGET_CHANNEL } : null,
      });
    } catch (e) {
      console.warn('Could not post category notification', e);
    }
  }
  return raised;
}

/** Budget alerts followed by category-threshold alerts (call after any expense change). */
export async function checkSpendingAlerts(db: Db, userId: number): Promise<{ title: string; body: string }[]> {
  const budget = await checkBudgetAlerts(db, userId);
  const categories = await checkCategoryThresholdAlerts(db, userId);
  return [...budget, ...categories];
}

/** Cancels and re-creates reminders for all of the user's recurring payments. */
export async function syncRecurringReminders(db: Db, userId: number): Promise<void> {
  const prefs = await preferencesRepository.get(db, userId);
  const list = await recurringRepository.list(db, userId);
  const ids = new Set(list.map((r) => r.id));
  // Cancel every reminder belonging to this user's payments – including ones whose id was
  // never stored (e.g. the app closed between scheduling and saving) – so nothing is left
  // behind for deleted, paused or edited payments.
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    for (const n of scheduled) {
      const data = n.content.data as { type?: string; recurringId?: number; userId?: number } | null;
      if (data?.type === 'recurring' && (data.userId === userId || (data.recurringId !== undefined && ids.has(data.recurringId)))) {
        await Notifications.cancelScheduledNotificationAsync(n.identifier);
      }
    }
  } catch (e) {
    console.warn('Could not list scheduled reminders', e);
  }
  const now = new Date();
  for (const r of list) {
    if (r.notificationId) {
      await cancelReminder(r.notificationId);
      await recurringRepository.setNotificationId(db, r.id, null);
    }
    if (!r.active || !prefs.notifyRecurring) continue;
    const plan = planReminder(r.nextDueDate, r.reminderDaysBefore, now);
    if (!plan) continue; // due/overdue: shown in-app instead
    try {
      const id = await Notifications.scheduleNotificationAsync({
        // A fixed identifier per payment: scheduling again replaces the old one.
        identifier: reminderNotificationId(r.id),
        content: {
          title: reminderTitle(r.title, plan.daysBefore),
          body: `${formatINR(r.amountPaise)} due on ${formatDate(r.nextDueDate)}. Open PrudenceMoney to record it once paid.`,
          data: { type: 'recurring', recurringId: r.id, userId },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: plan.date,
          channelId: REMINDER_CHANNEL,
        },
      });
      await recurringRepository.setNotificationId(db, r.id, id);
    } catch (e) {
      console.warn('Could not schedule reminder', e);
    }
  }
}

export async function cancelReminder(notificationId: string | null): Promise<void> {
  if (!notificationId) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(notificationId);
  } catch (e) {
    console.warn('Could not cancel reminder', e);
  }
}

/** Cancels every scheduled reminder (used on logout / account deletion). */
export async function cancelAllScheduled(): Promise<void> {
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
  } catch (e) {
    console.warn('Could not cancel notifications', e);
  }
}

/** Sends a test notification so the user can verify notifications on their device. */
export async function sendTestNotification(): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: { title: 'PrudenceMoney notifications are on', body: 'Budget alerts and payment reminders will appear like this.' },
    trigger: Platform.OS === 'android' ? { channelId: BUDGET_CHANNEL } : null,
  });
}

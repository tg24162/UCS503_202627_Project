import type { CategoryId } from '../constants/categories';
import { addDays, daysBetween, type DateKey } from '../utils/dates';
import type { Paise } from '../utils/money';
import { changePercent } from '../utils/percent';

/**
 * Historical spending analysis for the user's spending-goal categories (pure functions;
 * data loading lives in financeService.goalAnalysis).
 *
 * Methodology
 *  - Periods are rolling windows ending today: "last 30 days" = today and the 29 days
 *    before it; "previous 30 days" = the 30 days before that (same for 7 days).
 *  - Every rupee is attributed to exactly one main category (receipt items are split by
 *    item category), so category figures never double count.
 *  - The app records every expense the user enters, so a day inside the tracked period
 *    without transactions counts as ₹0 spent. Days BEFORE tracking started (the first
 *    recorded transaction) are unknown, not zero: a comparison is only made when the
 *    whole previous period lies inside the tracked history.
 *  - 30-day comparison when at least 60 days are tracked, otherwise a 7-day comparison
 *    when at least 14 days are tracked, otherwise "insufficient history".
 *  - Estimated reduction = how much more was spent in the latest period than in the
 *    previous one (only when spending increased). It is "what returning to your previous
 *    level would have avoided" for one period - an estimate, never guaranteed savings,
 *    and never extrapolated into the future.
 *  - A day is flagged as unusually high only when there are at least 5 spending days in
 *    the latest 30 and that day is more than mean + 2 standard deviations of them.
 */

export type ComparisonWindow = 30 | 7;

export interface GoalCategoryAnalysis {
  categoryId: CategoryId;
  window: ComparisonWindow | null;
  /** spending in the latest / previous window (null when the previous one is not tracked) */
  currentPaise: Paise;
  previousPaise: Paise | null;
  changePaise: Paise | null;
  changePercent: number | null;
  status: 'insufficient' | 'increased' | 'decreased' | 'unchanged' | 'no_spending';
  /** only when spending increased; for one window (30 or 7 days) */
  estimatedReductionPaise: Paise;
  /** average per tracked day of the latest window */
  averageDailyPaise: Paise;
  last30Paise: Paise;
  last7Paise: Paise;
  peakDay: { date: DateKey; amountPaise: Paise } | null;
  /** days of history still needed before a 7-day comparison is possible */
  daysUntilComparison: number;
}

export interface GoalSummary {
  window: ComparisonWindow | null;
  categories: GoalCategoryAnalysis[];
  /** sum of the estimated reductions (categories are disjoint, so no double counting) */
  totalEstimatedReductionPaise: Paise;
  trackedDays: number;
}

function sumRange(daily: Map<DateKey, Paise>, from: DateKey, to: DateKey): Paise {
  let s = 0;
  for (const [d, v] of daily) if (d >= from && d <= to) s += v;
  return s;
}

/** Window that can be compared fairly given when tracking started. */
export function comparisonWindowFor(trackingStart: DateKey | null, today: DateKey): ComparisonWindow | null {
  if (!trackingStart) return null;
  const tracked = daysBetween(trackingStart, today) + 1;
  if (tracked >= 60) return 30;
  if (tracked >= 14) return 7;
  return null;
}

export function peakSpendingDay(daily: Map<DateKey, Paise>, from: DateKey, to: DateKey): { date: DateKey; amountPaise: Paise } | null {
  const days = [...daily].filter(([d, v]) => d >= from && d <= to && v > 0);
  if (days.length < 5) return null;
  const mean = days.reduce((s, [, v]) => s + v, 0) / days.length;
  const sd = Math.sqrt(days.reduce((s, [, v]) => s + (v - mean) ** 2, 0) / days.length);
  const [date, amountPaise] = days.reduce((a, b) => (b[1] > a[1] ? b : a));
  return amountPaise > mean + 2 * sd ? { date, amountPaise } : null;
}

/**
 * @param dailyByCategory daily spending per category (item-allocated), covering at least
 *                        the last 60 days
 * @param trackingStart   date of the user's first recorded transaction (null if none)
 */
export function analyzeGoals(
  goalCategories: CategoryId[],
  dailyByCategory: Map<CategoryId, Map<DateKey, Paise>>,
  trackingStart: DateKey | null,
  today: DateKey,
): GoalSummary {
  const window = comparisonWindowFor(trackingStart, today);
  const trackedDays = trackingStart ? Math.max(0, daysBetween(trackingStart, today) + 1) : 0;
  const categories = goalCategories.map((categoryId): GoalCategoryAnalysis => {
    const daily = dailyByCategory.get(categoryId) ?? new Map<DateKey, Paise>();
    const last30 = sumRange(daily, addDays(today, -29), today);
    const last7 = sumRange(daily, addDays(today, -6), today);
    const peakDay = peakSpendingDay(daily, addDays(today, -29), today);
    if (!window) {
      const avgDays = Math.max(1, Math.min(30, trackedDays));
      return {
        categoryId, window, currentPaise: last30, previousPaise: null, changePaise: null, changePercent: null,
        status: 'insufficient', estimatedReductionPaise: 0, averageDailyPaise: Math.round(last30 / avgDays),
        last30Paise: last30, last7Paise: last7, peakDay, daysUntilComparison: Math.max(0, 14 - trackedDays),
      };
    }
    const current = sumRange(daily, addDays(today, -(window - 1)), today);
    const previous = sumRange(daily, addDays(today, -(2 * window - 1)), addDays(today, -window));
    const change = current - previous;
    const status = current === 0 && previous === 0 ? 'no_spending' : change > 0 ? 'increased' : change < 0 ? 'decreased' : 'unchanged';
    return {
      categoryId,
      window,
      currentPaise: current,
      previousPaise: previous,
      changePaise: change,
      changePercent: changePercent(current, previous),
      status,
      estimatedReductionPaise: Math.max(0, change),
      averageDailyPaise: Math.round(current / window),
      last30Paise: last30,
      last7Paise: last7,
      peakDay,
      daysUntilComparison: 0,
    };
  });
  return {
    window,
    categories,
    totalEstimatedReductionPaise: categories.reduce((s, c) => s + c.estimatedReductionPaise, 0),
    trackedDays,
  };
}

/** Daily totals for every day in [from, to] (zero-filled, oldest first). */
export function dailySeries(daily: Map<DateKey, Paise>, from: DateKey, to: DateKey): { date: DateKey; amountPaise: Paise }[] {
  const out: { date: DateKey; amountPaise: Paise }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push({ date: d, amountPaise: daily.get(d) ?? 0 });
  return out;
}

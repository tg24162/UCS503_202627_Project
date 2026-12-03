import type { CategoryId } from '../constants/categories';
import { addDays, daysBetween, type DateKey } from '../utils/dates';
import type { Paise } from '../utils/money';
import { addMonthsToKey, monthRange, type MonthKey } from '../utils/periods';

/**
 * Potential-savings analysis for the user's goal categories (pure functions; data
 * loading lives in financeService.savingsAnalysis).
 *
 * Methodology
 *  1. Only the categories the user chose to reduce are analysed. With none chosen the
 *     result is `no_goals` and the screen asks the user to pick some.
 *  2. Two periods are compared – the CURRENT period and an earlier BASELINE:
 *       • Current month selected → rolling windows ending today: the last 30 days vs
 *         the 30 days before them. If the history is too short for that, the last 7
 *         days vs the 7 days before them.
 *       • A past month selected → that calendar month vs the 3 calendar months before it.
 *  3. Days before tracking started (the first recorded transaction) are unknown, not
 *     ₹0, and are excluded. Days inside the tracked history without expenses count as
 *     ₹0 (the app records every expense, so an inactive day really is ₹0 spent).
 *  4. Periods of unequal length (3-month baselines, partly tracked baselines) are made
 *     comparable with a per-day rate: baseline rate = baseline spend ÷ tracked baseline
 *     days, and the expected spend = baseline rate × tracked current days (rounded to
 *     whole rupees).
 *  5. Requirements: the current period must be fully tracked (rolling) or have ≥ 7
 *     tracked days (month), and the baseline needs ≥ 14 tracked days for the 30-day and
 *     monthly comparisons and all 7 days for the 7-day comparison. Otherwise the result
 *     is `insufficient`, with the number of days still needed.
 *  6. difference = expected (baseline) − current.
 *       • difference ≥ threshold  → "saved": an ESTIMATED reduction against the
 *         previous pattern, never guaranteed money in the bank.
 *       • difference ≤ −threshold → "overspent": what keeping the previous pattern
 *         would have avoided ("could have saved").
 *       • otherwise "unchanged": no claim either way.
 *     The materiality threshold is max(₹100, 5 % of the expected baseline spend)
 *     (SAVINGS_MATERIALITY below), so small noise is never reported as savings.
 *  7. Each rupee belongs to exactly one category (receipt items are split by item
 *     category) and only one pair of periods is ever compared, so category figures are
 *     never double counted and amounts from overlapping periods are never added up.
 *     Saved and overspent totals are reported separately and are never netted.
 *  8. Unspent budget is not savings and is not used here.
 *  9. Outliers: when one day makes up 60 % or more of a period's spend in a category
 *     (and at least ₹100), that day is reported alongside the result so the user can
 *     see that a single purchase drives the comparison. Figures are not altered.
 */

export const SAVINGS_MATERIALITY = { minimumPaise: 10_000, fraction: 0.05 } as const;

/** Smallest difference that is reported as saved / overspent: max(₹100, 5 % of baseline). */
export function materialityThreshold(baselinePaise: Paise): Paise {
  return Math.max(SAVINGS_MATERIALITY.minimumPaise, Math.round(Math.abs(baselinePaise) * SAVINGS_MATERIALITY.fraction));
}

export interface SavingsPeriods {
  kind: 'rolling30' | 'rolling7' | 'month';
  current: { from: DateKey; to: DateKey };
  baseline: { from: DateKey; to: DateKey };
  /** tracked (known) days in each period */
  currentDays: number;
  baselineDays: number;
}

export type SavingsPlan = { ok: true; periods: SavingsPeriods } | { ok: false; reason: 'no_history' | 'short_history'; daysNeeded: number };

function trackedDaysIn(from: DateKey, to: DateKey, trackingStart: DateKey, today: DateKey): number {
  const start = from > trackingStart ? from : trackingStart;
  const end = to < today ? to : today;
  return end < start ? 0 : daysBetween(start, end) + 1;
}

/** Chooses the periods to compare for the selected month (see the methodology above). */
export function savingsPlanFor(trackingStart: DateKey | null, today: DateKey, selectedMonth: MonthKey): SavingsPlan {
  if (!trackingStart) return { ok: false, reason: 'no_history', daysNeeded: 14 };
  const tracked = daysBetween(trackingStart, today) + 1;
  if (selectedMonth >= today.slice(0, 7)) {
    for (const w of [30, 7] as const) {
      const current = { from: addDays(today, -(w - 1)), to: today };
      const baseline = { from: addDays(today, -(2 * w - 1)), to: addDays(today, -w) };
      const currentDays = trackedDaysIn(current.from, current.to, trackingStart, today);
      const baselineDays = trackedDaysIn(baseline.from, baseline.to, trackingStart, today);
      const needBaseline = w === 30 ? 14 : 7;
      if (currentDays === w && baselineDays >= needBaseline) {
        return { ok: true, periods: { kind: w === 30 ? 'rolling30' : 'rolling7', current, baseline, currentDays, baselineDays } };
      }
    }
    return { ok: false, reason: 'short_history', daysNeeded: Math.max(1, 14 - tracked) };
  }
  const current = monthRange(selectedMonth);
  const baseline = { from: monthRange(addMonthsToKey(selectedMonth, -3)).from, to: addDays(current.from, -1) };
  const currentDays = trackedDaysIn(current.from, current.to, trackingStart, today);
  const baselineDays = trackedDaysIn(baseline.from, baseline.to, trackingStart, today);
  if (currentDays >= 7 && baselineDays >= 14) {
    return { ok: true, periods: { kind: 'month', current, baseline, currentDays, baselineDays } };
  }
  return { ok: false, reason: 'short_history', daysNeeded: 0 };
}

export interface CategorySavings {
  categoryId: CategoryId;
  status: 'saved' | 'overspent' | 'unchanged' | 'no_spending';
  currentPaise: Paise;
  /** baseline spend as recorded */
  baselineRawPaise: Paise;
  /** baseline scaled to the current period's length (the expected spend) */
  baselinePaise: Paise;
  /** baseline − current: positive = less spent than the previous pattern */
  differencePaise: Paise;
  thresholdPaise: Paise;
  /** a single day that dominates one of the periods (see methodology §9) */
  dominantDay: { period: 'current' | 'baseline'; date: DateKey; amountPaise: Paise } | null;
}

export type SavingsAnalysis =
  | { status: 'no_goals' }
  | { status: 'insufficient'; reason: 'no_history' | 'short_history'; daysNeeded: number; goalCategories: CategoryId[] }
  | {
      status: 'ok';
      periods: SavingsPeriods;
      categories: CategorySavings[];
      /** sums over disjoint categories in the same periods, kept separate (never netted) */
      totalSavedPaise: Paise;
      totalOverspentPaise: Paise;
    };

function sumRange(daily: Map<DateKey, Paise> | undefined, from: DateKey, to: DateKey): Paise {
  let s = 0;
  if (daily) for (const [d, v] of daily) if (d >= from && d <= to) s += v;
  return s;
}

function dominantDayIn(daily: Map<DateKey, Paise> | undefined, from: DateKey, to: DateKey, total: Paise): { date: DateKey; amountPaise: Paise } | null {
  if (!daily || total < SAVINGS_MATERIALITY.minimumPaise) return null;
  let best: { date: DateKey; amountPaise: Paise } | null = null;
  let spendingDays = 0;
  for (const [d, v] of daily) {
    if (d < from || d > to || v <= 0) continue;
    spendingDays++;
    if (!best || v > best.amountPaise) best = { date: d, amountPaise: v };
  }
  return best && spendingDays >= 2 && best.amountPaise * 10 >= total * 6 ? best : null;
}

/**
 * @param dailyByCategory daily spending per category (item-allocated) covering both periods
 */
export function analyzeSavings(
  goalCategories: CategoryId[],
  dailyByCategory: Map<CategoryId, Map<DateKey, Paise>>,
  trackingStart: DateKey | null,
  today: DateKey,
  selectedMonth: MonthKey,
): SavingsAnalysis {
  if (!goalCategories.length) return { status: 'no_goals' };
  const plan = savingsPlanFor(trackingStart, today, selectedMonth);
  if (!plan.ok) return { status: 'insufficient', reason: plan.reason, daysNeeded: plan.daysNeeded, goalCategories };
  const p = plan.periods;
  const categories = goalCategories.map((categoryId): CategorySavings => {
    const daily = dailyByCategory.get(categoryId);
    const current = sumRange(daily, p.current.from, p.current.to);
    const raw = sumRange(daily, p.baseline.from, p.baseline.to);
    // Rounded to whole rupees: it is an estimate, and paise would suggest false precision.
    const expected = Math.round((raw / p.baselineDays) * p.currentDays / 100) * 100;
    const diff = expected - current;
    const threshold = materialityThreshold(expected);
    const status = current === 0 && raw === 0 ? 'no_spending' : diff >= threshold ? 'saved' : -diff >= threshold ? 'overspent' : 'unchanged';
    const cd = dominantDayIn(daily, p.current.from, p.current.to, current);
    const bd = dominantDayIn(daily, p.baseline.from, p.baseline.to, raw);
    const dominantDay = cd ? { period: 'current' as const, ...cd } : bd ? { period: 'baseline' as const, ...bd } : null;
    return { categoryId, status, currentPaise: current, baselineRawPaise: raw, baselinePaise: expected, differencePaise: diff, thresholdPaise: threshold, dominantDay };
  });
  return {
    status: 'ok',
    periods: p,
    categories,
    totalSavedPaise: categories.filter((c) => c.status === 'saved').reduce((s, c) => s + c.differencePaise, 0),
    totalOverspentPaise: categories.filter((c) => c.status === 'overspent').reduce((s, c) => s - c.differencePaise, 0),
  };
}

/** Human description of the comparison, e.g. "your previous 30-day spending pattern". */
export function baselineDescription(p: SavingsPeriods): string {
  if (p.kind === 'rolling30') return 'your previous 30-day spending pattern';
  if (p.kind === 'rolling7') return 'your previous 7-day spending pattern';
  return 'your average for the 3 months before';
}

export function currentDescription(p: SavingsPeriods): string {
  if (p.kind === 'rolling30') return 'Last 30 days';
  if (p.kind === 'rolling7') return 'Last 7 days';
  return 'This month';
}

export function peakSpendingDay(daily: Map<DateKey, Paise>, from: DateKey, to: DateKey): { date: DateKey; amountPaise: Paise } | null {
  const days = [...daily].filter(([d, v]) => d >= from && d <= to && v > 0);
  if (days.length < 5) return null;
  const mean = days.reduce((s, [, v]) => s + v, 0) / days.length;
  const sd = Math.sqrt(days.reduce((s, [, v]) => s + (v - mean) ** 2, 0) / days.length);
  const [date, amountPaise] = days.reduce((a, b) => (b[1] > a[1] ? b : a));
  return amountPaise > mean + 2 * sd ? { date, amountPaise } : null;
}

/** Daily totals for every day in [from, to] (zero-filled, oldest first). */
export function dailySeries(daily: Map<DateKey, Paise>, from: DateKey, to: DateKey): { date: DateKey; amountPaise: Paise }[] {
  const out: { date: DateKey; amountPaise: Paise }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push({ date: d, amountPaise: daily.get(d) ?? 0 });
  return out;
}

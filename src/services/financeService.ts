import { CATEGORIES, type CategoryId } from '../constants/categories';
import type { Db } from '../db/types';
import { budgetRepository, categoryPreferenceRepository } from '../repositories/budgetRepository';
import { thresholdRepository } from '../repositories/thresholdRepository';
import { transactionRepository } from '../repositories/transactionRepository';
import { analyzeGoals, dailySeries, type GoalSummary } from './spendingAnalysis';
import type { Transaction } from '../types/models';
import {
  addDays,
  addMonthsClamped,
  daysBetween,
  daysInMonth,
  endOfMonth,
  monthKeyOf,
  startOfMonth,
  startOfWeek,
  type DateKey,
} from '../utils/dates';
import { allocateProportionally, percentChange, percentOf, type Paise } from '../utils/money';

/**
 * Dashboard, budget and analytics calculations. Everything here is derived from the
 * transactions table at call time – nothing is cached or hard-coded.
 */

export type BudgetState = 'unset' | 'normal' | 'warning' | 'over';

export interface BudgetStatus {
  month: string;
  budgetPaise: Paise;
  spentPaise: Paise;
  remainingPaise: Paise;
  /** null when no budget is configured */
  percentUsed: number | null;
  state: BudgetState;
}

/** < 90 % normal, 90–100 % warning, > 100 % over budget. */
export function budgetStateFor(spent: Paise, budget: Paise): BudgetState {
  if (budget <= 0) return 'unset';
  if (spent > budget) return 'over';
  if (spent * 10 >= budget * 9) return 'warning';
  return 'normal';
}

export type DayChange =
  | { kind: 'none' } // no spending today or yesterday
  | { kind: 'no_baseline' } // nothing spent yesterday, so no % comparison is possible
  | { kind: 'increase' | 'decrease' | 'same'; percent: number };

export function compareDays(today: Paise, yesterday: Paise): DayChange {
  if (today === 0 && yesterday === 0) return { kind: 'none' };
  const pct = percentChange(today, yesterday);
  if (pct === null) return { kind: 'no_baseline' };
  if (pct > 0) return { kind: 'increase', percent: pct };
  if (pct < 0) return { kind: 'decrease', percent: Math.abs(pct) };
  return { kind: 'same', percent: 0 };
}

export interface DashboardData {
  todayPaise: Paise;
  yesterdayPaise: Paise;
  change: DayChange;
  budget: BudgetStatus;
  recent: Transaction[];
  thresholdWarnings: CategoryThresholdStatus[];
}

/**
 * Every transaction in [from, to] broken into (date, main category, amount) parts.
 * Receipts with items are allocated item-by-item (the paid total is spread across the
 * items proportionally, so tax/discount/round-off differences are included); other
 * transactions count fully under their own category. The parts of a transaction always
 * add up to its amount, so category figures never double count.
 */
async function allocatedSpending(db: Db, userId: number, from: DateKey, to: DateKey) {
  const txns = await transactionRepository.list(db, userId, { from, to });
  const items = await transactionRepository.itemsFor(db, txns.filter((t) => t.itemCount > 0).map((t) => t.id));
  const out: { date: DateKey; categoryId: string; amountPaise: Paise }[] = [];
  for (const t of txns) {
    const its = items.get(t.id);
    const itemSum = its?.reduce((s, i) => s + i.amountPaise, 0) ?? 0;
    if (its && its.length && itemSum > 0) {
      const shares = allocateProportionally(t.amountPaise, its.map((i) => i.amountPaise));
      its.forEach((it, idx) => out.push({ date: t.date, categoryId: it.categoryId, amountPaise: shares[idx] }));
    } else {
      out.push({ date: t.date, categoryId: t.categoryId, amountPaise: t.amountPaise });
    }
  }
  return out;
}

export interface CategoryThresholdStatus {
  categoryId: CategoryId;
  spentPaise: Paise;
  thresholdPaise: Paise;
  isCustom: boolean;
  /** strictly above the threshold */
  exceeded: boolean;
}

export const financeService = {
  /**
   * This month's spending against the alert threshold for each spending-goal category
   * (the categories the user chose to reduce). Other categories never warn.
   */
  async goalThresholdStatus(db: Db, userId: number, today: DateKey): Promise<CategoryThresholdStatus[]> {
    const [prefs, thresholds, cats] = await Promise.all([
      categoryPreferenceRepository.list(db, userId),
      thresholdRepository.list(db, userId),
      this.categoryBreakdown(db, userId, startOfMonth(today), endOfMonth(today)),
    ]);
    return prefs.map((p) => {
      const t = thresholds.find((x) => x.categoryId === p.categoryId)!;
      const spent = cats.find((c) => c.categoryId === p.categoryId)?.amountPaise ?? 0;
      return { categoryId: p.categoryId, spentPaise: spent, thresholdPaise: t.thresholdPaise, isCustom: t.isCustom, exceeded: spent > t.thresholdPaise };
    });
  },

  /** Daily spending per main category in [from, to] (item-allocated). */
  async dailyByCategory(db: Db, userId: number, from: DateKey, to: DateKey): Promise<Map<CategoryId, Map<DateKey, Paise>>> {
    const out = new Map<CategoryId, Map<DateKey, Paise>>();
    for (const a of await allocatedSpending(db, userId, from, to)) {
      const cat = a.categoryId as CategoryId;
      if (!out.has(cat)) out.set(cat, new Map());
      const m = out.get(cat)!;
      m.set(a.date, (m.get(a.date) ?? 0) + a.amountPaise);
    }
    return out;
  },

  /** Historical analysis of the spending-goal categories (see spendingAnalysis.ts). */
  async goalAnalysis(db: Db, userId: number, today: DateKey): Promise<GoalSummary & { thresholds: CategoryThresholdStatus[] }> {
    const [prefs, daily, firstDate, thresholds] = await Promise.all([
      categoryPreferenceRepository.list(db, userId),
      this.dailyByCategory(db, userId, addDays(today, -59), today),
      transactionRepository.firstDate(db, userId),
      this.goalThresholdStatus(db, userId, today),
    ]);
    return { ...analyzeGoals(prefs.map((p) => p.categoryId), daily, firstDate, today), thresholds };
  },

  /**
   * Zero-filled daily totals for the last `days` days (oldest first), plus the total of
   * the equally long period before it when that period lies inside the tracked history.
   */
  async dailyTrend(db: Db, userId: number, today: DateKey, days: number) {
    const from = addDays(today, -(days - 1));
    const prevFrom = addDays(from, -days);
    const [daily, firstDate] = await Promise.all([
      transactionRepository.dailyTotals(db, userId, prevFrom, today),
      transactionRepository.firstDate(db, userId),
    ]);
    const series = dailySeries(daily, from, today);
    const total = series.reduce((s, d) => s + d.amountPaise, 0);
    // The previous period is only compared when it lies fully inside the tracked history.
    const previousSeries = firstDate && firstDate <= prevFrom ? dailySeries(daily, prevFrom, addDays(from, -1)) : null;
    const previousTotal: Paise | null = previousSeries ? previousSeries.reduce((s, d) => s + d.amountPaise, 0) : null;
    // Days in the window before tracking started are unknown, not ₹0.
    const firstIndex = firstDate && firstDate > from ? Math.min(days, daysBetween(from, firstDate)) : 0;
    const trackedDays = days - firstIndex;
    return { series, total, previousSeries, previousTotal, trackingStart: firstDate, firstIndex, trackedDays };
  },

  async budgetStatus(db: Db, userId: number, today: DateKey): Promise<BudgetStatus> {
    const month = monthKeyOf(today);
    const [budgetPaise, spentPaise] = await Promise.all([
      budgetRepository.getForMonth(db, userId, month),
      transactionRepository.sumBetween(db, userId, startOfMonth(today), endOfMonth(today)),
    ]);
    return {
      month,
      budgetPaise,
      spentPaise,
      remainingPaise: budgetPaise - spentPaise,
      percentUsed: budgetPaise > 0 ? percentOf(spentPaise, budgetPaise) : null,
      state: budgetStateFor(spentPaise, budgetPaise),
    };
  },

  async dashboard(db: Db, userId: number, today: DateKey): Promise<DashboardData> {
    const yesterday = addDays(today, -1);
    const [daily, budget, recent, goals] = await Promise.all([
      transactionRepository.dailyTotals(db, userId, yesterday, today),
      this.budgetStatus(db, userId, today),
      transactionRepository.list(db, userId, { limit: 6 }),
      this.goalThresholdStatus(db, userId, today),
    ]);
    const todayPaise = daily.get(today) ?? 0;
    const yesterdayPaise = daily.get(yesterday) ?? 0;
    // Warn only for goal categories whose monthly spending is above their threshold.
    const thresholdWarnings = goals.filter((g) => g.exceeded);
    return { todayPaise, yesterdayPaise, change: compareDays(todayPaise, yesterdayPaise), budget, recent, thresholdWarnings };
  },

  /**
   * Spending per main category. Receipts with items are allocated item-by-item, so a
   * supermarket bill with fruit and medicine is split correctly; any difference between
   * the item sum and the paid total (tax, discount, round-off) is spread across the
   * items proportionally so the category totals always add up to actual spending.
   */
  async categoryBreakdown(db: Db, userId: number, from: DateKey, to: DateKey) {
    const totals = new Map<string, Paise>();
    for (const a of await allocatedSpending(db, userId, from, to)) totals.set(a.categoryId, (totals.get(a.categoryId) ?? 0) + a.amountPaise);
    const total = [...totals.values()].reduce((a, b) => a + b, 0);
    return CATEGORIES.map((c) => ({
      categoryId: c.id,
      amountPaise: totals.get(c.id) ?? 0,
      percent: total ? percentOf(totals.get(c.id) ?? 0, total) ?? 0 : 0,
    }))
      .filter((c) => c.amountPaise > 0)
      .sort((a, b) => b.amountPaise - a.amountPaise);
  },

  /** Daily totals for the Monday-based week containing `today`. */
  async weekDaily(db: Db, userId: number, today: DateKey) {
    const start = startOfWeek(today);
    const end = addDays(start, 6);
    const daily = await transactionRepository.dailyTotals(db, userId, start, end);
    return Array.from({ length: 7 }, (_, i) => {
      const d = addDays(start, i);
      return { date: d, amountPaise: daily.get(d) ?? 0, isFuture: d > today };
    });
  },

  /** Totals for the last `weeks` Monday-based weeks (oldest first). */
  async weeklyTrend(db: Db, userId: number, today: DateKey, weeks = 8) {
    const thisWeek = startOfWeek(today);
    const first = addDays(thisWeek, -7 * (weeks - 1));
    const daily = await transactionRepository.dailyTotals(db, userId, first, today);
    return Array.from({ length: weeks }, (_, i) => {
      const ws = addDays(first, i * 7);
      let sum = 0;
      for (let d = 0; d < 7; d++) sum += daily.get(addDays(ws, d)) ?? 0;
      return { weekStart: ws, amountPaise: sum };
    });
  },

  /** Totals for the last `months` calendar months (oldest first). */
  async monthlyTrend(db: Db, userId: number, today: DateKey, months = 6) {
    const out: { month: string; amountPaise: Paise }[] = [];
    for (let i = months - 1; i >= 0; i--) {
      const anchor = addMonthsClamped(startOfMonth(today), -i, 1);
      out.push({
        month: monthKeyOf(anchor),
        amountPaise: await transactionRepository.sumBetween(db, userId, anchor, endOfMonth(anchor)),
      });
    }
    return out;
  },

  /** Descriptive insights; comparisons use equal-length periods so they are fair. */
  async insights(db: Db, userId: number, today: DateKey) {
    const monthStart = startOfMonth(today);
    const dayOfMonth = parseInt(today.slice(8, 10), 10);
    const prevMonthStart = addMonthsClamped(monthStart, -1, 1);
    const prevMonthDays = daysInMonth(parseInt(prevMonthStart.slice(0, 4), 10), parseInt(prevMonthStart.slice(5, 7), 10));
    const prevMonthSameDay = addDays(prevMonthStart, Math.min(dayOfMonth, prevMonthDays) - 1);

    const [thisCats, prevCats, daily, last7, prev7, mtd, prevMtd] = await Promise.all([
      this.categoryBreakdown(db, userId, monthStart, today),
      this.categoryBreakdown(db, userId, prevMonthStart, prevMonthSameDay),
      transactionRepository.dailyTotals(db, userId, monthStart, today),
      transactionRepository.sumBetween(db, userId, addDays(today, -6), today),
      transactionRepository.sumBetween(db, userId, addDays(today, -13), addDays(today, -7)),
      transactionRepository.sumBetween(db, userId, monthStart, today),
      transactionRepository.sumBetween(db, userId, prevMonthStart, prevMonthSameDay),
    ]);

    let topDay: { date: DateKey; amountPaise: Paise } | null = null;
    for (const [date, amountPaise] of daily) {
      if (!topDay || amountPaise > topDay.amountPaise) topDay = { date, amountPaise };
    }

    const increased = thisCats
      .map((c) => {
        const prev = prevCats.find((p) => p.categoryId === c.categoryId)?.amountPaise ?? 0;
        return { categoryId: c.categoryId, nowPaise: c.amountPaise, prevPaise: prev, percent: percentChange(c.amountPaise, prev) };
      })
      .filter((c) => c.nowPaise > c.prevPaise);

    return {
      topCategory: thisCats[0] ?? null,
      topDay,
      week: { last7Paise: last7, prev7Paise: prev7, percent: percentChange(last7, prev7) },
      month: { mtdPaise: mtd, prevMtdPaise: prevMtd, percent: percentChange(mtd, prevMtd) },
      increased,
    };
  },
};

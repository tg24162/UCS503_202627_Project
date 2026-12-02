import { CATEGORIES, type CategoryId } from '../constants/categories';
import type { Db } from '../db/types';
import { budgetRepository, categoryPreferenceRepository } from '../repositories/budgetRepository';
import { transactionRepository } from '../repositories/transactionRepository';
import type { Transaction } from '../types/models';
import {
  addDays,
  addMonthsClamped,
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
  restrictedAlerts: { categoryId: CategoryId; spentPaise: Paise; targetPaise: Paise | null; overTarget: boolean }[];
}

export const financeService = {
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
    const [daily, budget, recent, prefs, cats] = await Promise.all([
      transactionRepository.dailyTotals(db, userId, yesterday, today),
      this.budgetStatus(db, userId, today),
      transactionRepository.list(db, userId, { limit: 6 }),
      categoryPreferenceRepository.list(db, userId),
      this.categoryBreakdown(db, userId, startOfMonth(today), endOfMonth(today)),
    ]);
    const todayPaise = daily.get(today) ?? 0;
    const yesterdayPaise = daily.get(yesterday) ?? 0;
    const restrictedAlerts = prefs
      .map((p) => {
        const spent = cats.find((c) => c.categoryId === p.categoryId)?.amountPaise ?? 0;
        return {
          categoryId: p.categoryId,
          spentPaise: spent,
          targetPaise: p.monthlyTargetPaise,
          overTarget: p.monthlyTargetPaise != null && spent > p.monthlyTargetPaise,
        };
      })
      .filter((a) => a.spentPaise > 0);
    return { todayPaise, yesterdayPaise, change: compareDays(todayPaise, yesterdayPaise), budget, recent, restrictedAlerts };
  },

  /**
   * Spending per main category. Receipts with items are allocated item-by-item, so a
   * supermarket bill with fruit and medicine is split correctly; any difference between
   * the item sum and the paid total (tax, discount, round-off) is spread across the
   * items proportionally so the category totals always add up to actual spending.
   */
  async categoryBreakdown(db: Db, userId: number, from: DateKey, to: DateKey) {
    const txns = await transactionRepository.list(db, userId, { from, to });
    const withItems = txns.filter((t) => t.itemCount > 0).map((t) => t.id);
    const items = await transactionRepository.itemsFor(db, withItems);
    const totals = new Map<string, Paise>();
    const add = (cat: string, amt: Paise) => totals.set(cat, (totals.get(cat) ?? 0) + amt);
    for (const t of txns) {
      const its = items.get(t.id);
      const itemSum = its?.reduce((s, i) => s + i.amountPaise, 0) ?? 0;
      if (its && its.length && itemSum > 0) {
        const shares = allocateProportionally(t.amountPaise, its.map((i) => i.amountPaise));
        its.forEach((it, idx) => add(it.categoryId, shares[idx]));
      } else {
        add(t.categoryId, t.amountPaise);
      }
    }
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

    const [thisCats, prevCats, daily, last7, prev7, mtd, prevMtd, prefs] = await Promise.all([
      this.categoryBreakdown(db, userId, monthStart, today),
      this.categoryBreakdown(db, userId, prevMonthStart, prevMonthSameDay),
      transactionRepository.dailyTotals(db, userId, monthStart, today),
      transactionRepository.sumBetween(db, userId, addDays(today, -6), today),
      transactionRepository.sumBetween(db, userId, addDays(today, -13), addDays(today, -7)),
      transactionRepository.sumBetween(db, userId, monthStart, today),
      transactionRepository.sumBetween(db, userId, prevMonthStart, prevMonthSameDay),
      categoryPreferenceRepository.list(db, userId),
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
      restricted: prefs.map((p) => ({
        categoryId: p.categoryId,
        spentPaise: thisCats.find((c) => c.categoryId === p.categoryId)?.amountPaise ?? 0,
        targetPaise: p.monthlyTargetPaise,
      })),
    };
  },

  /**
   * "Potential savings" for categories the user wants to cut back on. These are
   * HYPOTHETICAL amounts (what spending above a target/baseline amounts to), never
   * money actually saved.
   *  - With a monthly target: potential = spent this month − target (if positive).
   *  - Without a target: baseline = last month's spending in the category; if this
   *    month exceeds it, potential = the excess. Otherwise we show a 10% cut scenario.
   */
  async savingsOpportunities(db: Db, userId: number, today: DateKey) {
    const monthStart = startOfMonth(today);
    const prevStart = addMonthsClamped(monthStart, -1, 1);
    const [prefs, thisCats, prevCats] = await Promise.all([
      categoryPreferenceRepository.list(db, userId),
      this.categoryBreakdown(db, userId, monthStart, endOfMonth(today)),
      this.categoryBreakdown(db, userId, prevStart, endOfMonth(prevStart)),
    ]);
    return prefs.map((p) => {
      const spent = thisCats.find((c) => c.categoryId === p.categoryId)?.amountPaise ?? 0;
      const lastMonth = prevCats.find((c) => c.categoryId === p.categoryId)?.amountPaise ?? 0;
      if (p.monthlyTargetPaise != null) {
        return {
          categoryId: p.categoryId,
          spentPaise: spent,
          basis: 'target' as const,
          referencePaise: p.monthlyTargetPaise,
          potentialPaise: Math.max(0, spent - p.monthlyTargetPaise),
        };
      }
      if (lastMonth > 0 && spent > lastMonth) {
        return { categoryId: p.categoryId, spentPaise: spent, basis: 'last_month' as const, referencePaise: lastMonth, potentialPaise: spent - lastMonth };
      }
      return { categoryId: p.categoryId, spentPaise: spent, basis: 'ten_percent' as const, referencePaise: spent, potentialPaise: Math.round(spent / 10) };
    });
  },
};

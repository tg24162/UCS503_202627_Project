import { formatINR, type Paise } from '../utils/money';
import { monthLabel } from '../utils/dates';

export interface BudgetAlert {
  kind: 'budget_90' | 'budget_100';
  /** month + budget amount, so a changed budget can alert again */
  refKey: string;
  title: string;
  body: string;
}

/**
 * Decides which budget notifications are due. Pure function: `alreadySent` contains
 * "kind:refKey" strings from the notification_history table, which guarantees each
 * alert fires at most once per month (and per budget amount).
 */
export function decideBudgetAlerts(
  s: { month: string; budgetPaise: Paise; spentPaise: Paise },
  alreadySent: Set<string>,
): BudgetAlert[] {
  if (s.budgetPaise <= 0) return [];
  const refKey = `${s.month}:${s.budgetPaise}`;
  const label = monthLabel(s.month, true);
  const out: BudgetAlert[] = [];
  if (s.spentPaise > s.budgetPaise && !alreadySent.has(`budget_100:${refKey}`)) {
    out.push({
      kind: 'budget_100',
      refKey,
      title: 'Monthly budget exceeded',
      body: `You have spent ${formatINR(s.spentPaise)} in ${label}, ${formatINR(s.spentPaise - s.budgetPaise)} over your ${formatINR(s.budgetPaise)} budget.`,
    });
  } else if (s.spentPaise * 10 >= s.budgetPaise * 9 && s.spentPaise <= s.budgetPaise && !alreadySent.has(`budget_90:${refKey}`)) {
    out.push({
      kind: 'budget_90',
      refKey,
      title: '90% of your budget used',
      body: `You have spent ${formatINR(s.spentPaise)} of your ${formatINR(s.budgetPaise)} budget for ${label}. ${formatINR(s.budgetPaise - s.spentPaise)} left.`,
    });
  }
  return out;
}

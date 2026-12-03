import { formatINR, type Paise } from '../utils/money';
import { monthLabel } from '../utils/dates';

export interface CategoryThresholdAlert {
  kind: 'category_threshold';
  /** month + category: at most one alert per category per calendar month */
  refKey: string;
  categoryId: string;
  title: string;
  body: string;
}

/**
 * Category-specific spending warnings, kept separate from the overall budget alerts.
 * Only the user's spending-goal categories are considered, and only when this month's
 * spending is strictly ABOVE the category threshold. `alreadySent` holds refKeys from
 * notification_history, so crossing ₹10,000 alerts once and ₹10,500 later does not
 * alert again; a new month has a new refKey, which resets it.
 */
export function decideCategoryThresholdAlerts(
  month: string,
  goalCategoryIds: string[],
  spentByCategory: Map<string, Paise>,
  thresholds: Map<string, Paise>,
  alreadySent: Set<string>,
  nameOf: (id: string) => string,
): CategoryThresholdAlert[] {
  const label = monthLabel(month, true);
  const out: CategoryThresholdAlert[] = [];
  for (const categoryId of goalCategoryIds) {
    const threshold = thresholds.get(categoryId);
    const spent = spentByCategory.get(categoryId) ?? 0;
    const refKey = `${month}:${categoryId}`;
    if (!threshold || spent <= threshold || alreadySent.has(refKey)) continue;
    out.push({
      kind: 'category_threshold',
      refKey,
      categoryId,
      title: `${nameOf(categoryId)} spending above ${formatINR(threshold)}`,
      body: `You have spent ${formatINR(spent)} on ${nameOf(categoryId)} in ${label}, ${formatINR(spent - threshold)} over the ${formatINR(threshold)} alert threshold for a category you want to reduce.`,
    });
  }
  return out;
}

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

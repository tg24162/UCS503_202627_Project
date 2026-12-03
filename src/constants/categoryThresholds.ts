import type { CategoryId } from './categories';

/**
 * Default monthly spending-alert thresholds per main category, in paise.
 *
 * These are starting values, not limits: users can change each one in
 * Profile → Category alert thresholds. A spending-goal warning is shown only for
 * categories the user chose to reduce, and only once the category's spending in
 * the current calendar month exceeds its threshold.
 *
 * Keep this the single source of the defaults (migration v3 seeds from a frozen copy).
 */
export const DEFAULT_CATEGORY_THRESHOLDS_PAISE: Record<CategoryId, number> = {
  food: 10_000_00,
  clothing: 10_000_00,
  transport: 5_000_00,
  household_bills: 10_000_00,
  groceries: 10_000_00,
  miscellaneous: 5_000_00,
};

/** Upper bound accepted for a threshold (₹10 crore, same as the expense limit). */
export const MAX_THRESHOLD_PAISE = 10_00_00_000_00;

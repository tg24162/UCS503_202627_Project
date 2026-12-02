import { RECURRING_DEFAULT_CATEGORY, type CategoryId, type RecurringKind } from '../constants/categories';
import type { Db } from '../db/types';
import { budgetRepository, categoryPreferenceRepository } from '../repositories/budgetRepository';
import { recurringRepository } from '../repositories/recurringRepository';
import { preferencesRepository, userRepository } from '../repositories/userRepository';
import { isValidDateKey, monthKeyOf, type DateKey } from '../utils/dates';
import type { Paise } from '../utils/money';

export interface OnboardingRecurring {
  title: string;
  kind: RecurringKind;
  amountPaise: Paise;
  nextDueDate: DateKey;
}

export interface OnboardingAnswers {
  budgetPaise: Paise; // 0 = not configured
  hasRecurring: boolean;
  recurring: OnboardingRecurring[];
  restricted: CategoryId[];
  today: DateKey;
}

/** Persists all onboarding answers to SQLite and marks onboarding complete. */
export const onboardingService = {
  async complete(db: Db, userId: number, a: OnboardingAnswers): Promise<void> {
    if (a.budgetPaise < 0) throw new Error('Budget cannot be negative');
    for (const r of a.recurring) {
      if (!r.title.trim()) throw new Error('Each recurring payment needs a name');
      if (!(r.amountPaise > 0)) throw new Error(`Enter an amount for ${r.title}`);
      if (!isValidDateKey(r.nextDueDate)) throw new Error(`Choose a due date for ${r.title}`);
    }
    // Each repository call is atomic on its own; onboarding_completed is set last, so an
    // interrupted onboarding is simply shown again on next login.
    await budgetRepository.setBudget(db, userId, monthKeyOf(a.today), a.budgetPaise);
    await categoryPreferenceRepository.replaceAll(
      db,
      userId,
      a.restricted.map((c) => ({ categoryId: c, monthlyTargetPaise: null })),
    );
    for (const r of a.recurring) {
      const cat = RECURRING_DEFAULT_CATEGORY[r.kind];
      await recurringRepository.create(db, userId, {
        title: r.title,
        amountPaise: r.amountPaise,
        kind: r.kind,
        frequency: 'monthly',
        categoryId: cat.categoryId,
        subcategoryId: cat.subcategoryId,
        startDate: r.nextDueDate < a.today ? r.nextDueDate : a.today,
        nextDueDate: r.nextDueDate,
        active: true,
      });
    }
    await preferencesRepository.update(db, userId, { hasRecurringCommitments: a.hasRecurring || a.recurring.length > 0 });
    await userRepository.setOnboardingCompleted(db, userId, true);
  },
};

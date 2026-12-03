import type { CategoryId, Frequency, PaymentMethod, RecurringKind } from '../constants/categories';
import type { DateKey } from '../utils/dates';
import type { Paise } from '../utils/money';

export type ThemePreference = 'light' | 'dark' | 'system';
export type TransactionSource = 'manual' | 'ocr' | 'recurring' | 'sample';

export interface User {
  id: number;
  username: string;
  email: string;
  createdAt: string;
  onboardingCompleted: boolean;
}

export interface UserPreferences {
  theme: ThemePreference;
  language: string;
  notifyBudget: boolean;
  notifyRecurring: boolean;
  hasRecurringCommitments: boolean;
  demoDataLoaded: boolean;
}

export interface CategoryPreference {
  categoryId: CategoryId;
  /** Optional monthly target used for the "potential savings" indicator. */
  monthlyTargetPaise: Paise | null;
}

export interface TransactionItem {
  id?: number;
  name: string;
  quantity: number | null;
  unitPricePaise: Paise | null;
  amountPaise: Paise;
  categoryId: string;
  subcategoryId: string | null;
  /** true when the value came from OCR, false when the user typed it */
  autoDetected: boolean;
  /** true when the user changed an auto-detected value */
  userCorrected: boolean;
}

export interface TransactionInput {
  title: string;
  amountPaise: Paise;
  categoryId: string;
  subcategoryId: string | null;
  date: DateKey;
  time?: string | null;
  paymentMethod: PaymentMethod;
  description?: string | null;
  source: TransactionSource;
  recurringPaymentId?: number | null;
  subtotalPaise?: Paise | null;
  taxPaise?: Paise | null;
  discountPaise?: Paise | null;
  /** receipt service / delivery / packing charges */
  chargesPaise?: Paise | null;
  receiptImageUri?: string | null;
}

export interface Transaction extends Required<Omit<TransactionInput, 'time' | 'description' | 'recurringPaymentId' | 'subtotalPaise' | 'taxPaise' | 'discountPaise' | 'chargesPaise' | 'receiptImageUri'>> {
  receiptImageUri: string | null;
  id: number;
  userId: number;
  time: string | null;
  description: string | null;
  recurringPaymentId: number | null;
  subtotalPaise: Paise | null;
  taxPaise: Paise | null;
  discountPaise: Paise | null;
  chargesPaise: Paise | null;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TransactionWithItems extends Transaction {
  items: TransactionItem[];
}

export interface RecurringPaymentInput {
  title: string;
  amountPaise: Paise;
  kind: RecurringKind;
  frequency: Frequency;
  categoryId: string;
  subcategoryId: string | null;
  startDate: DateKey;
  nextDueDate: DateKey;
  active: boolean;
}

export interface RecurringPayment extends RecurringPaymentInput {
  id: number;
  userId: number;
  notificationId: string | null;
  lastPaidDate: DateKey | null;
  createdAt: string;
  updatedAt: string;
}

export interface MerchantMapping {
  keyword: string;
  categoryId: string;
  subcategoryId: string | null;
  useCount: number;
}

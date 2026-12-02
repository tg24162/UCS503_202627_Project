/**
 * The single source of truth for the expense category hierarchy. The same IDs are
 * seeded into the SQLite `categories` table and used by manual entry, OCR
 * categorisation, analytics and onboarding preferences.
 */

export type CategoryId =
  | 'food'
  | 'clothing'
  | 'transport'
  | 'household_bills'
  | 'groceries'
  | 'miscellaneous';

export type SubcategoryId =
  | 'hb_electricity'
  | 'hb_water'
  | 'hb_wifi'
  | 'hb_maintenance'
  | 'hb_gas'
  | 'hb_maids'
  | 'hb_extra'
  | 'gr_fruits'
  | 'gr_vegetables'
  | 'gr_medicines'
  | 'gr_extra';

export interface SubcategoryDef {
  id: SubcategoryId;
  name: string;
}

export interface CategoryDef {
  id: CategoryId;
  name: string;
  /** Feather icon name */
  icon: string;
  subcategories: SubcategoryDef[];
}

export const CATEGORIES: CategoryDef[] = [
  { id: 'food', name: 'Food', icon: 'coffee', subcategories: [] },
  { id: 'clothing', name: 'Clothing', icon: 'shopping-bag', subcategories: [] },
  { id: 'transport', name: 'Transport', icon: 'navigation', subcategories: [] },
  {
    id: 'household_bills',
    name: 'Household Bills',
    icon: 'home',
    subcategories: [
      { id: 'hb_electricity', name: 'Electricity' },
      { id: 'hb_water', name: 'Water' },
      { id: 'hb_wifi', name: 'Wi-Fi' },
      { id: 'hb_maintenance', name: 'Maintenance' },
      { id: 'hb_gas', name: 'Gas' },
      { id: 'hb_maids', name: 'Maids' },
      { id: 'hb_extra', name: 'Extra' },
    ],
  },
  {
    id: 'groceries',
    name: 'Groceries',
    icon: 'shopping-cart',
    subcategories: [
      { id: 'gr_fruits', name: 'Fruits' },
      { id: 'gr_vegetables', name: 'Vegetables' },
      { id: 'gr_medicines', name: 'Medicines' },
      { id: 'gr_extra', name: 'Extra' },
    ],
  },
  { id: 'miscellaneous', name: 'Miscellaneous', icon: 'grid', subcategories: [] },
];

export const CATEGORY_IDS = CATEGORIES.map((c) => c.id);

const byId = new Map<string, CategoryDef>(CATEGORIES.map((c) => [c.id, c]));
const subById = new Map<string, { sub: SubcategoryDef; parent: CategoryDef }>();
for (const c of CATEGORIES) for (const s of c.subcategories) subById.set(s.id, { sub: s, parent: c });

export function getCategory(id: string): CategoryDef | undefined {
  return byId.get(id);
}

export function categoryName(id: string): string {
  return byId.get(id)?.name ?? 'Unknown';
}

export function subcategoryName(id: string | null | undefined): string | null {
  if (!id) return null;
  return subById.get(id)?.sub.name ?? null;
}

/** "Groceries · Fruits" or "Food" */
export function categoryLabel(categoryId: string, subcategoryId?: string | null): string {
  const sub = subcategoryName(subcategoryId);
  return sub ? `${categoryName(categoryId)} · ${sub}` : categoryName(categoryId);
}

export function isValidCategory(categoryId: string, subcategoryId?: string | null): boolean {
  const cat = byId.get(categoryId);
  if (!cat) return false;
  if (!subcategoryId) return true;
  return cat.subcategories.some((s) => s.id === subcategoryId);
}

/** Categories with subcategories require one to be chosen. */
export function requiresSubcategory(categoryId: string): boolean {
  return (byId.get(categoryId)?.subcategories.length ?? 0) > 0;
}

export type PaymentMethod = 'upi' | 'cash' | 'card' | 'bank_transfer' | 'other';

export const PAYMENT_METHODS: { id: PaymentMethod; name: string; icon: string }[] = [
  { id: 'upi', name: 'UPI', icon: 'smartphone' },
  { id: 'cash', name: 'Cash', icon: 'dollar-sign' },
  { id: 'card', name: 'Card', icon: 'credit-card' },
  { id: 'bank_transfer', name: 'Bank Transfer', icon: 'briefcase' },
  { id: 'other', name: 'Other', icon: 'more-horizontal' },
];

export function paymentMethodName(id: string): string {
  return PAYMENT_METHODS.find((p) => p.id === id)?.name ?? 'Other';
}

export type RecurringKind = 'rent' | 'emi' | 'subscription';
export const RECURRING_KINDS: { id: RecurringKind; name: string; icon: string }[] = [
  { id: 'rent', name: 'Rent', icon: 'home' },
  { id: 'emi', name: 'EMI', icon: 'percent' },
  { id: 'subscription', name: 'Subscription', icon: 'repeat' },
];

export type Frequency = 'weekly' | 'monthly' | 'quarterly' | 'yearly';
export const FREQUENCIES: { id: Frequency; name: string }[] = [
  { id: 'weekly', name: 'Weekly' },
  { id: 'monthly', name: 'Monthly' },
  { id: 'quarterly', name: 'Quarterly' },
  { id: 'yearly', name: 'Yearly' },
];

/** Default expense category suggested when confirming a recurring payment. */
export const RECURRING_DEFAULT_CATEGORY: Record<RecurringKind, { categoryId: CategoryId; subcategoryId: SubcategoryId | null }> = {
  rent: { categoryId: 'household_bills', subcategoryId: 'hb_extra' },
  emi: { categoryId: 'miscellaneous', subcategoryId: null },
  subscription: { categoryId: 'miscellaneous', subcategoryId: null },
};

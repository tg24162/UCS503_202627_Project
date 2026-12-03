import type { CategoryId } from '../../constants/categories';
import { isValidCategory } from '../../constants/categories';
import type { MerchantMapping } from '../../types/models';
import { ITEM_RULES, MERCHANT_RULES, type Rule } from './rules';

/**
 * Offline categorisation engine (no network needed). Order of evidence:
 *   1. Mappings learned from the user's own corrections (highest priority).
 *   2. A "strong" merchant (restaurant, fuel station, clothing store, utility):
 *      every item on that bill belongs to the merchant's category.
 *   3. Item-name keyword rules.
 *   4. A weak merchant hint (supermarket → Groceries·Extra, pharmacy → Medicines).
 *   5. Default: Miscellaneous with low confidence (flagged for review in the UI).
 * An optional remote LLM (see remoteCategorizer.ts) is only consulted for items
 * that remain low-confidence after these steps.
 */

export type SuggestionSource = 'learned' | 'merchant' | 'keyword' | 'merchant_hint' | 'llm' | 'default';

export interface CategorySuggestion {
  categoryId: string;
  subcategoryId: string | null;
  /** 0..1 heuristic confidence, NOT a measured accuracy */
  confidence: number;
  source: SuggestionSource;
}

/** lowercase, split digits from letters, strip punctuation, collapse spaces */
export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** Key used for learned mappings: words only, no quantities/sizes. */
export function mappingKey(s: string): string {
  return normalizeText(s)
    .split(' ')
    .filter((w) => w.length > 1 && !/^\d+$/.test(w) && !['kg', 'gm', 'g', 'ml', 'ltr', 'pc', 'pcs', 'nos', 'pkt'].includes(w))
    .slice(0, 6)
    .join(' ');
}

interface Match {
  rule: Rule;
  keyword: string;
}

function bestMatch(text: string, rules: Rule[]): Match | null {
  const padded = ` ${normalizeText(text)} `;
  let best: Match | null = null;
  for (const rule of rules) {
    for (const kw of rule.keywords) {
      const k = normalizeText(kw);
      if (!k) continue;
      if (padded.includes(` ${k} `) && (!best || k.length > normalizeText(best.keyword).length)) {
        best = { rule, keyword: k };
      }
    }
  }
  return best;
}

export function classifyMerchant(merchant: string | null | undefined) {
  if (!merchant) return null;
  const m = bestMatch(merchant, MERCHANT_RULES);
  if (!m) return null;
  const rule = MERCHANT_RULES.find((r) => r === m.rule)!;
  return { categoryId: rule.categoryId, subcategoryId: rule.subcategoryId, strong: rule.strong, keyword: m.keyword };
}

function findLearned(text: string, mappings: MerchantMapping[]): MerchantMapping | null {
  const key = mappingKey(text);
  if (!key) return null;
  const exact = mappings.find((m) => m.keyword === key && isValidCategory(m.categoryId, m.subcategoryId));
  if (exact) return exact;
  // Multi-word learned keywords contained in the text (e.g. learned "swiggy" for "Swiggy Order 123").
  const padded = ` ${key} `;
  let best: MerchantMapping | null = null;
  for (const m of mappings) {
    if (m.keyword.length >= 4 && padded.includes(` ${m.keyword} `) && isValidCategory(m.categoryId, m.subcategoryId)) {
      if (!best || m.keyword.length > best.keyword.length) best = m;
    }
  }
  return best;
}

export interface CategorizeContext {
  merchant?: string | null;
  mappings?: MerchantMapping[];
}

export function categorizeItem(name: string, ctx: CategorizeContext = {}): CategorySuggestion {
  const mappings = ctx.mappings ?? [];

  const learned = findLearned(name, mappings);
  if (learned) {
    return { categoryId: learned.categoryId, subcategoryId: learned.subcategoryId, confidence: 0.95, source: 'learned' };
  }

  const merchantLearned = ctx.merchant ? findLearned(ctx.merchant, mappings) : null;
  const merchant = classifyMerchant(ctx.merchant);

  if (merchant?.strong) {
    return { categoryId: merchant.categoryId, subcategoryId: merchant.subcategoryId, confidence: 0.85, source: 'merchant' };
  }

  const item = bestMatch(name, ITEM_RULES);
  if (item) {
    // Longer keywords are more specific, so they earn a little more confidence.
    const confidence = Math.min(0.9, 0.7 + item.keyword.length / 100);
    return { categoryId: item.rule.categoryId, subcategoryId: item.rule.subcategoryId, confidence, source: 'keyword' };
  }

  if (merchantLearned) {
    return { categoryId: merchantLearned.categoryId, subcategoryId: merchantLearned.subcategoryId, confidence: 0.7, source: 'learned' };
  }
  if (merchant) {
    return { categoryId: merchant.categoryId, subcategoryId: merchant.subcategoryId, confidence: 0.55, source: 'merchant_hint' };
  }
  return { categoryId: 'miscellaneous', subcategoryId: null, confidence: 0.2, source: 'default' };
}

/** Category for a whole transaction from its title/merchant (manual entry suggestions). */
export function categorizeTitle(title: string, mappings: MerchantMapping[] = []): CategorySuggestion | null {
  const learned = findLearned(title, mappings);
  if (learned) return { categoryId: learned.categoryId, subcategoryId: learned.subcategoryId, confidence: 0.95, source: 'learned' };
  const merchant = classifyMerchant(title);
  const item = bestMatch(title, ITEM_RULES);
  if (merchant && (!item || merchant.strong)) {
    return { categoryId: merchant.categoryId, subcategoryId: merchant.subcategoryId, confidence: merchant.strong ? 0.8 : 0.6, source: 'merchant' };
  }
  if (item) return { categoryId: item.rule.categoryId, subcategoryId: item.rule.subcategoryId, confidence: 0.7, source: 'keyword' };
  return null;
}

/**
 * The category for a whole receipt transaction: the category holding the largest
 * share of the item amounts (items keep their own categories for analytics).
 */
export function dominantCategory(items: { amountPaise: number; categoryId: string; subcategoryId: string | null }[]):
  { categoryId: string; subcategoryId: string | null } | null {
  const sums = new Map<string, number>();
  for (const it of items) {
    const key = `${it.categoryId}|${it.subcategoryId ?? ''}`;
    sums.set(key, (sums.get(key) ?? 0) + it.amountPaise);
  }
  let best: [string, number] | null = null;
  for (const e of sums) if (!best || e[1] > best[1]) best = e;
  if (!best) return null;
  const [categoryId, sub] = best[0].split('|');
  return { categoryId: categoryId as CategoryId, subcategoryId: sub || null };
}

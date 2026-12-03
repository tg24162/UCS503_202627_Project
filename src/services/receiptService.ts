import type { PaymentMethod } from '../constants/categories';
import type { Db } from '../db/types';
import { mappingRepository } from '../repositories/mappingRepository';
import { transactionRepository } from '../repositories/transactionRepository';
import type { MerchantMapping, TransactionItem } from '../types/models';
import { todayKey, type DateKey } from '../utils/dates';
import type { Paise } from '../utils/money';
import type { Confidence, FieldEvidence, ParsedReceipt, ReceiptField } from '../ocr/types';
import {
  categorizeItem,
  categorizeTitle,
  dominantCategory,
  mappingKey,
  type CategorySuggestion,
} from './categorization/categorizer';

/**
 * Turns a parsed receipt into an editable DRAFT for the review screen, and saves a
 * confirmed draft. Nothing is written to the database until the user confirms.
 *
 * Every field keeps its original auto-detected value next to the edited value so the
 * UI can mark user-corrected fields, and so corrections can be learned as mappings.
 * Values the parser was not confident about (confidence "low") are left empty.
 */

export interface DraftItem {
  key: string;
  name: string;
  amountPaise: Paise;
  quantity: number | null;
  unitPricePaise: Paise | null;
  categoryId: string;
  subcategoryId: string | null;
  suggestion: CategorySuggestion | null; // null for items the user added
  detected: { name: string; amountPaise: Paise; categoryId: string; subcategoryId: string | null } | null;
  /** OCR confidence of the line (null for items the user added) */
  confidence: Confidence | null;
  flags: string[];
}

export interface ReceiptDraft {
  merchant: string;
  date: DateKey;
  time: string | null;
  totalPaise: Paise | null;
  totalSource: ParsedReceipt['totalSource'];
  /** offered to the user when no total could be filled (never applied automatically) */
  suggestedTotalPaise: Paise | null;
  paymentMethod: PaymentMethod;
  /** whether the payment method was read from the receipt */
  paymentDetected: boolean;
  categoryId: string;
  subcategoryId: string | null;
  items: DraftItem[];
  detected: {
    merchant: string | null;
    date: DateKey | null;
    totalPaise: Paise | null;
    categoryId: string;
    subcategoryId: string | null;
  };
  subtotalPaise: Paise | null;
  taxPaise: Paise | null;
  taxInclusive: boolean;
  discountPaise: Paise | null;
  chargesPaise: Paise | null;
  roundOffPaise: Paise | null;
  fields: Record<ReceiptField, FieldEvidence>;
  documentKind: ParsedReceipt['documentKind'];
  notes: string[];
}

let keySeq = 0;
export const newItemKey = () => `item-${Date.now()}-${keySeq++}`;

const simplify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/**
 * Matches an OCR'd store name against stores the user saved before, so a misread such
 * as "Rominus Pizza Arnd Burger" becomes the name the user confirmed earlier. Only
 * small differences (≤ 15% of the characters, at least 6 characters long) qualify.
 */
export function matchKnownMerchant(ocrName: string, known: string[]): string | null {
  const a = simplify(ocrName);
  if (a.length < 6) return null;
  let best: { name: string; d: number } | null = null;
  for (const k of known) {
    const b = simplify(k);
    if (!b) continue;
    if (b === a) return k;
    const d = editDistance(a, b);
    if (d <= Math.max(1, Math.floor(Math.max(a.length, b.length) * 0.15)) && (!best || d < best.d)) best = { name: k, d };
  }
  return best?.name ?? null;
}

export function buildDraft(parsed: ParsedReceipt, mappings: MerchantMapping[], today: DateKey = todayKey(), knownMerchants: string[] = []): ReceiptDraft {
  const fields = { ...parsed.fields };
  let merchant = parsed.merchant;
  if (merchant) {
    const known = matchKnownMerchant(merchant, knownMerchants);
    if (known) {
      fields.merchant = { confidence: 'high', evidence: known === merchant ? 'Matches a store you saved before' : `Read as "${merchant}"; matched to a store you saved before`, validated: true };
      merchant = known;
    }
  }

  const items: DraftItem[] = parsed.items.map((it) => {
    const s = categorizeItem(it.name, { merchant, mappings });
    return {
      key: newItemKey(),
      name: it.name,
      amountPaise: it.amountPaise,
      quantity: it.quantity,
      unitPricePaise: it.unitPricePaise,
      categoryId: s.categoryId,
      subcategoryId: s.subcategoryId,
      suggestion: s,
      detected: { name: it.name, amountPaise: it.amountPaise, categoryId: s.categoryId, subcategoryId: s.subcategoryId },
      confidence: it.confidence,
      flags: it.flags,
    };
  });

  const fromItems = dominantCategory(items);
  const fromMerchant = merchant ? categorizeTitle(merchant, mappings) : null;
  const cat = fromItems ?? (fromMerchant ? { categoryId: fromMerchant.categoryId, subcategoryId: fromMerchant.subcategoryId } : { categoryId: 'miscellaneous', subcategoryId: null });

  return {
    merchant: merchant ?? '',
    date: parsed.date ?? today,
    time: parsed.time,
    totalPaise: parsed.totalPaise,
    totalSource: parsed.totalSource,
    suggestedTotalPaise: parsed.suggestedTotalPaise,
    paymentMethod: parsed.paymentMethod ?? 'upi',
    paymentDetected: parsed.paymentMethod !== null,
    categoryId: cat.categoryId,
    subcategoryId: cat.subcategoryId,
    items,
    detected: {
      merchant,
      date: parsed.date,
      totalPaise: parsed.totalPaise,
      categoryId: cat.categoryId,
      subcategoryId: cat.subcategoryId,
    },
    subtotalPaise: parsed.subtotalPaise,
    taxPaise: parsed.taxPaise,
    taxInclusive: parsed.taxInclusive,
    discountPaise: parsed.discountPaise,
    chargesPaise: parsed.chargesPaise,
    roundOffPaise: parsed.roundOffPaise,
    fields,
    documentKind: parsed.documentKind,
    notes: [...parsed.notes, ...(parsed.date ? [] : ['No date was found on the receipt; today\'s date is used.'])],
  };
}

export function draftItemCorrected(it: DraftItem): boolean {
  if (!it.detected) return false;
  return (
    it.name.trim() !== it.detected.name ||
    it.amountPaise !== it.detected.amountPaise ||
    it.categoryId !== it.detected.categoryId ||
    it.subcategoryId !== it.detected.subcategoryId
  );
}

export function validateDraft(d: ReceiptDraft): string | null {
  if (!d.merchant.trim()) return 'Enter the merchant or store name';
  if (!d.totalPaise || d.totalPaise <= 0) return 'Enter the total amount paid';
  for (const it of d.items) {
    if (!it.name.trim()) return 'Every item needs a name (or remove the empty item)';
    if (!(it.amountPaise > 0)) return `Enter a price for "${it.name || 'item'}"`;
  }
  return null;
}

/**
 * Saves the confirmed receipt as one transaction (source 'ocr') with its items, then
 * learns from the user's category corrections so future receipts improve.
 */
export async function saveDraft(db: Db, userId: number, d: ReceiptDraft, receiptImageUri: string | null = null): Promise<number> {
  const err = validateDraft(d);
  if (err) throw new Error(err);
  const items: TransactionItem[] = d.items.map((it) => ({
    name: it.name.trim(),
    quantity: it.quantity,
    unitPricePaise: it.unitPricePaise,
    amountPaise: it.amountPaise,
    categoryId: it.categoryId,
    subcategoryId: it.subcategoryId,
    autoDetected: it.detected !== null,
    userCorrected: draftItemCorrected(it),
  }));
  const id = await transactionRepository.create(
    db,
    userId,
    {
      title: d.merchant.trim(),
      amountPaise: d.totalPaise!,
      categoryId: d.categoryId,
      subcategoryId: d.subcategoryId,
      date: d.date,
      time: d.time,
      paymentMethod: d.paymentMethod,
      description: d.items.length ? `Scanned receipt · ${d.items.length} item${d.items.length === 1 ? '' : 's'}` : 'Scanned receipt',
      source: 'ocr',
      subtotalPaise: d.subtotalPaise,
      taxPaise: d.taxPaise,
      discountPaise: d.discountPaise,
      chargesPaise: d.chargesPaise,
      receiptImageUri,
    },
    items,
  );

  // Learn item mappings only where the user changed the suggested category.
  for (const it of d.items) {
    if (it.detected && (it.categoryId !== it.detected.categoryId || it.subcategoryId !== it.detected.subcategoryId)) {
      await mappingRepository.upsert(db, userId, mappingKey(it.name), it.categoryId, it.subcategoryId);
    }
  }
  if (d.categoryId !== d.detected.categoryId || d.subcategoryId !== d.detected.subcategoryId || !d.items.length) {
    await mappingRepository.upsert(db, userId, mappingKey(d.merchant), d.categoryId, d.subcategoryId);
  }
  return id;
}

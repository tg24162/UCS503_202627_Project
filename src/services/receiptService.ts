import type { PaymentMethod } from '../constants/categories';
import type { Db } from '../db/types';
import { mappingRepository } from '../repositories/mappingRepository';
import { transactionRepository } from '../repositories/transactionRepository';
import type { MerchantMapping, TransactionItem } from '../types/models';
import { todayKey, type DateKey } from '../utils/dates';
import type { Paise } from '../utils/money';
import type { ParsedReceipt } from '../ocr/types';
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
}

export interface ReceiptDraft {
  merchant: string;
  date: DateKey;
  time: string | null;
  totalPaise: Paise | null;
  totalSource: ParsedReceipt['totalSource'];
  paymentMethod: PaymentMethod;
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
  discountPaise: Paise | null;
  notes: string[];
}

let keySeq = 0;
export const newItemKey = () => `item-${Date.now()}-${keySeq++}`;

export function buildDraft(parsed: ParsedReceipt, mappings: MerchantMapping[], today: DateKey = todayKey()): ReceiptDraft {
  const items: DraftItem[] = parsed.items.map((it) => {
    const s = categorizeItem(it.name, { merchant: parsed.merchant, mappings });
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
    };
  });

  const fromItems = dominantCategory(items);
  const fromMerchant = parsed.merchant ? categorizeTitle(parsed.merchant, mappings) : null;
  const cat = fromItems ?? (fromMerchant ? { categoryId: fromMerchant.categoryId, subcategoryId: fromMerchant.subcategoryId } : { categoryId: 'miscellaneous', subcategoryId: null });

  return {
    merchant: parsed.merchant ?? '',
    date: parsed.date ?? today,
    time: parsed.time,
    totalPaise: parsed.totalPaise,
    totalSource: parsed.totalSource,
    paymentMethod: parsed.paymentMethod ?? 'upi',
    categoryId: cat.categoryId,
    subcategoryId: cat.subcategoryId,
    items,
    detected: {
      merchant: parsed.merchant,
      date: parsed.date,
      totalPaise: parsed.totalPaise,
      categoryId: cat.categoryId,
      subcategoryId: cat.subcategoryId,
    },
    subtotalPaise: parsed.subtotalPaise,
    taxPaise: parsed.taxPaise,
    discountPaise: parsed.discountPaise,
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

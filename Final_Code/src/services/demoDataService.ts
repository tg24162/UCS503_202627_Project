import type { PaymentMethod } from '../constants/categories';
import type { Db } from '../db/types';
import { preferencesRepository } from '../repositories/userRepository';
import { transactionRepository } from '../repositories/transactionRepository';
import type { TransactionItem } from '../types/models';
import { addDays, nowIso, type DateKey } from '../utils/dates';

/**
 * Controlled demo data. Rows are stored with source = 'sample' so they are labelled
 * "Sample" in the UI and can be removed without touching real records. Loading is
 * refused if sample data is already present (no duplicates on repeated taps/launches).
 * Dates are relative to today so the dashboard, weekly and monthly charts all have data.
 */

interface Sample {
  daysAgo: number;
  title: string;
  rupees: number;
  categoryId: string;
  subcategoryId?: string;
  method: PaymentMethod;
  items?: [string, number, string, string | null][]; // name, rupees, category, subcategory
}

const SAMPLES: Sample[] = [
  { daysAgo: 0, title: 'Chai Point', rupees: 140, categoryId: 'food', method: 'upi' },
  { daysAgo: 0, title: 'Uber auto ride', rupees: 96, categoryId: 'transport', method: 'upi' },
  { daysAgo: 1, title: 'DMart', rupees: 1286, categoryId: 'groceries', subcategoryId: 'gr_extra', method: 'card',
    items: [['Amul Taaza Milk 1L', 136, 'groceries', 'gr_extra'], ['Aashirvaad Atta 5kg', 285, 'groceries', 'gr_extra'],
      ['Bananas 1 dozen', 72, 'groceries', 'gr_fruits'], ['Tomato 1kg', 48, 'groceries', 'gr_vegetables'],
      ['Onion 2kg', 90, 'groceries', 'gr_vegetables'], ['Fortune Sunflower Oil 1L', 165, 'groceries', 'gr_extra'],
      ['Surf Excel 1kg', 140, 'groceries', 'gr_extra'], ['Apples 1kg', 220, 'groceries', 'gr_fruits'],
      ['Toor Dal 1kg', 130, 'groceries', 'gr_extra']] },
  { daysAgo: 2, title: 'Swiggy – Biryani', rupees: 389, categoryId: 'food', method: 'upi' },
  { daysAgo: 3, title: 'Indian Oil petrol', rupees: 1500, categoryId: 'transport', method: 'card' },
  { daysAgo: 4, title: 'Apollo Pharmacy', rupees: 412, categoryId: 'groceries', subcategoryId: 'gr_medicines', method: 'upi' },
  { daysAgo: 5, title: 'BESCOM electricity bill', rupees: 1840, categoryId: 'household_bills', subcategoryId: 'hb_electricity', method: 'upi' },
  { daysAgo: 6, title: 'Vegetable vendor', rupees: 230, categoryId: 'groceries', subcategoryId: 'gr_vegetables', method: 'cash' },
  { daysAgo: 8, title: 'Zudio', rupees: 1497, categoryId: 'clothing', method: 'card' },
  { daysAgo: 9, title: 'Airtel Xstream broadband', rupees: 799, categoryId: 'household_bills', subcategoryId: 'hb_wifi', method: 'upi' },
  { daysAgo: 11, title: 'Haldiram\'s', rupees: 620, categoryId: 'food', method: 'card' },
  { daysAgo: 13, title: 'Metro card recharge', rupees: 500, categoryId: 'transport', method: 'upi' },
  { daysAgo: 16, title: 'Maid salary', rupees: 3000, categoryId: 'household_bills', subcategoryId: 'hb_maids', method: 'bank_transfer' },
  { daysAgo: 19, title: 'Fruit stall', rupees: 260, categoryId: 'groceries', subcategoryId: 'gr_fruits', method: 'cash' },
  { daysAgo: 24, title: 'Indane gas refill', rupees: 905, categoryId: 'household_bills', subcategoryId: 'hb_gas', method: 'upi' },
  { daysAgo: 29, title: 'Movie tickets', rupees: 560, categoryId: 'miscellaneous', method: 'card' },
  { daysAgo: 35, title: 'Society maintenance', rupees: 2500, categoryId: 'household_bills', subcategoryId: 'hb_maintenance', method: 'bank_transfer' },
  { daysAgo: 42, title: 'Pantaloons', rupees: 2199, categoryId: 'clothing', method: 'card' },
];

export const demoDataService = {
  async isLoaded(db: Db, userId: number): Promise<boolean> {
    return (await transactionRepository.count(db, userId, 'sample')) > 0;
  },

  /** Inserts the sample transactions in one database transaction. Returns how many. */
  async load(db: Db, userId: number, today: DateKey): Promise<number> {
    if (await this.isLoaded(db, userId)) throw new Error('Sample data is already loaded');
    const now = nowIso();
    await db.transaction(async () => {
      for (const s of SAMPLES) {
        const amount = s.rupees * 100;
        const r = await db.run(
          `INSERT INTO transactions (user_id, title, amount_paise, category_id, subcategory_id, txn_date, payment_method,
             description, source, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'Sample data', 'sample', ?, ?)`,
          [userId, s.title, amount, s.categoryId, s.subcategoryId ?? null, addDays(today, -s.daysAgo), s.method, now, now],
        );
        const items: TransactionItem[] = (s.items ?? []).map(([name, rupees, categoryId, subcategoryId]) => ({
          name, quantity: null, unitPricePaise: null, amountPaise: rupees * 100, categoryId, subcategoryId,
          autoDetected: false, userCorrected: false,
        }));
        let order = 0;
        for (const it of items) {
          await db.run(
            `INSERT INTO transaction_items (transaction_id, name, quantity, unit_price_paise, amount_paise, category_id,
               subcategory_id, auto_detected, user_corrected, sort_order) VALUES (?, ?, NULL, NULL, ?, ?, ?, 0, 0, ?)`,
            [r.lastInsertRowId, it.name, it.amountPaise, it.categoryId, it.subcategoryId, order++],
          );
        }
      }
    });
    await preferencesRepository.update(db, userId, { demoDataLoaded: true });
    return SAMPLES.length;
  },

  /** Removes only sample rows; manual, OCR and recurring records are untouched. */
  async reset(db: Db, userId: number): Promise<number> {
    const n = await transactionRepository.deleteBySource(db, userId, 'sample');
    await preferencesRepository.update(db, userId, { demoDataLoaded: false });
    return n;
  },
};

// Internal consistency check: item amounts of the DMart sample add up to its total.
const dm = SAMPLES.find((s) => s.items);
if (dm && dm.items!.reduce((a, i) => a + i[1], 0) !== dm.rupees) {
  throw new Error('Sample data is inconsistent');
}

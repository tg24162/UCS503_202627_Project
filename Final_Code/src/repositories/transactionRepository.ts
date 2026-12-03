import type { Db, SqlParam } from '../db/types';
import type {
  Transaction,
  TransactionInput,
  TransactionItem,
  TransactionSource,
  TransactionWithItems,
} from '../types/models';
import type { DateKey } from '../utils/dates';
import { nowIso } from '../utils/dates';
import type { Paise } from '../utils/money';
import type { PaymentMethod } from '../constants/categories';

interface TxnRow {
  id: number;
  user_id: number;
  title: string;
  amount_paise: number;
  category_id: string;
  subcategory_id: string | null;
  txn_date: string;
  txn_time: string | null;
  payment_method: PaymentMethod;
  description: string | null;
  source: TransactionSource;
  recurring_payment_id: number | null;
  subtotal_paise: number | null;
  tax_paise: number | null;
  discount_paise: number | null;
  charges_paise: number | null;
  receipt_image_uri: string | null;
  item_count: number;
  created_at: string;
  updated_at: string;
}

interface ItemRow {
  id: number;
  transaction_id: number;
  name: string;
  quantity: number | null;
  unit_price_paise: number | null;
  amount_paise: number;
  category_id: string;
  subcategory_id: string | null;
  auto_detected: number;
  user_corrected: number;
}

const SELECT_TXN = `
  SELECT t.*, (SELECT COUNT(*) FROM transaction_items i WHERE i.transaction_id = t.id) AS item_count
  FROM transactions t`;

const toTxn = (r: TxnRow): Transaction => ({
  id: r.id,
  userId: r.user_id,
  title: r.title,
  amountPaise: r.amount_paise,
  categoryId: r.category_id,
  subcategoryId: r.subcategory_id,
  date: r.txn_date,
  time: r.txn_time,
  paymentMethod: r.payment_method,
  description: r.description,
  source: r.source,
  recurringPaymentId: r.recurring_payment_id,
  subtotalPaise: r.subtotal_paise,
  taxPaise: r.tax_paise,
  discountPaise: r.discount_paise,
  chargesPaise: r.charges_paise ?? null,
  receiptImageUri: r.receipt_image_uri ?? null,
  itemCount: r.item_count ?? 0,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const toItem = (r: ItemRow): TransactionItem & { transactionId: number } => ({
  id: r.id,
  transactionId: r.transaction_id,
  name: r.name,
  quantity: r.quantity,
  unitPricePaise: r.unit_price_paise,
  amountPaise: r.amount_paise,
  categoryId: r.category_id,
  subcategoryId: r.subcategory_id,
  autoDetected: r.auto_detected === 1,
  userCorrected: r.user_corrected === 1,
});

export interface TransactionFilter {
  from?: DateKey;
  to?: DateKey;
  categoryId?: string;
  source?: TransactionSource;
  search?: string;
  limit?: number;
  offset?: number;
}

async function insertItems(db: Db, txnId: number, items: TransactionItem[]) {
  let order = 0;
  for (const it of items) {
    await db.run(
      `INSERT INTO transaction_items (transaction_id, name, quantity, unit_price_paise, amount_paise,
         category_id, subcategory_id, auto_detected, user_corrected, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [txnId, it.name.trim(), it.quantity, it.unitPricePaise, it.amountPaise, it.categoryId,
        it.subcategoryId, it.autoDetected ? 1 : 0, it.userCorrected ? 1 : 0, order++],
    );
  }
}

export const transactionRepository = {
  /** Inserts a transaction and its items atomically. */
  async create(db: Db, userId: number, input: TransactionInput, items: TransactionItem[] = []): Promise<number> {
    const now = nowIso();
    let id = 0;
    await db.transaction(async () => {
      const r = await db.run(
        `INSERT INTO transactions (user_id, title, amount_paise, category_id, subcategory_id, txn_date, txn_time,
           payment_method, description, source, recurring_payment_id, subtotal_paise, tax_paise, discount_paise,
           charges_paise, receipt_image_uri, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [userId, input.title.trim(), input.amountPaise, input.categoryId, input.subcategoryId, input.date,
          input.time ?? null, input.paymentMethod, input.description?.trim() || null, input.source,
          input.recurringPaymentId ?? null, input.subtotalPaise ?? null, input.taxPaise ?? null,
          input.discountPaise ?? null, input.chargesPaise ?? null, input.receiptImageUri ?? null, now, now],
      );
      id = r.lastInsertRowId;
      await insertItems(db, id, items);
    });
    return id;
  },

  /** Updates a transaction. If `items` is given, the stored items are replaced. */
  async update(db: Db, userId: number, id: number, input: TransactionInput, items?: TransactionItem[]): Promise<void> {
    await db.transaction(async () => {
      const r = await db.run(
        `UPDATE transactions SET title = ?, amount_paise = ?, category_id = ?, subcategory_id = ?, txn_date = ?,
           txn_time = ?, payment_method = ?, description = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
        [input.title.trim(), input.amountPaise, input.categoryId, input.subcategoryId, input.date,
          input.time ?? null, input.paymentMethod, input.description?.trim() || null, nowIso(), id, userId],
      );
      if (r.changes === 0) throw new Error('Transaction not found');
      if (items) {
        await db.run('DELETE FROM transaction_items WHERE transaction_id = ?', [id]);
        await insertItems(db, id, items);
      }
    });
  },

  /** Deletes the transaction (items cascade). Returns its kept receipt photo URI, if any, so the caller can remove the file. */
  async delete(db: Db, userId: number, id: number): Promise<string | null> {
    const row = await db.first<{ receipt_image_uri: string | null }>(
      'SELECT receipt_image_uri FROM transactions WHERE id = ? AND user_id = ?',
      [id, userId],
    );
    await db.run('DELETE FROM transactions WHERE id = ? AND user_id = ?', [id, userId]);
    return row?.receipt_image_uri ?? null;
  },

  /** URIs of all receipt photos the user chose to keep (for clean-up on account deletion). */
  async receiptImageUris(db: Db, userId: number): Promise<string[]> {
    const rows = await db.all<{ receipt_image_uri: string }>(
      'SELECT receipt_image_uri FROM transactions WHERE user_id = ? AND receipt_image_uri IS NOT NULL',
      [userId],
    );
    return rows.map((r) => r.receipt_image_uri);
  },

  async deleteBySource(db: Db, userId: number, source: TransactionSource): Promise<number> {
    const r = await db.run('DELETE FROM transactions WHERE user_id = ? AND source = ?', [userId, source]);
    return r.changes;
  },

  async getById(db: Db, userId: number, id: number): Promise<TransactionWithItems | null> {
    const r = await db.first<TxnRow>(`${SELECT_TXN} WHERE t.id = ? AND t.user_id = ?`, [id, userId]);
    if (!r) return null;
    const items = await db.all<ItemRow>(
      'SELECT * FROM transaction_items WHERE transaction_id = ? ORDER BY sort_order, id',
      [id],
    );
    return { ...toTxn(r), items: items.map(toItem) };
  },

  /** Newest first (date, then insertion order). */
  async list(db: Db, userId: number, f: TransactionFilter = {}): Promise<Transaction[]> {
    const where: string[] = ['t.user_id = ?'];
    const params: SqlParam[] = [userId];
    if (f.from) { where.push('t.txn_date >= ?'); params.push(f.from); }
    if (f.to) { where.push('t.txn_date <= ?'); params.push(f.to); }
    if (f.categoryId) {
      // Match the transaction's own category or any of its receipt items, consistent with
      // the item-level split used by analytics.
      where.push('(t.category_id = ? OR EXISTS (SELECT 1 FROM transaction_items i WHERE i.transaction_id = t.id AND i.category_id = ?))');
      params.push(f.categoryId, f.categoryId);
    }
    if (f.source) { where.push('t.source = ?'); params.push(f.source); }
    if (f.search?.trim()) {
      where.push('(t.title LIKE ? OR t.description LIKE ?)');
      const like = `%${f.search.trim().replace(/[%_]/g, '')}%`;
      params.push(like, like);
    }
    let sql = `${SELECT_TXN} WHERE ${where.join(' AND ')} ORDER BY t.txn_date DESC, t.id DESC`;
    if (f.limit) {
      sql += ' LIMIT ? OFFSET ?';
      params.push(f.limit, f.offset ?? 0);
    }
    const rows = await db.all<TxnRow>(sql, params);
    return rows.map(toTxn);
  },

  /** Items for many transactions, grouped by transaction id. */
  async itemsFor(db: Db, txnIds: number[]): Promise<Map<number, TransactionItem[]>> {
    const out = new Map<number, TransactionItem[]>();
    for (let i = 0; i < txnIds.length; i += 500) {
      const chunk = txnIds.slice(i, i + 500);
      if (!chunk.length) continue;
      const rows = await db.all<ItemRow>(
        `SELECT * FROM transaction_items WHERE transaction_id IN (${chunk.map(() => '?').join(',')})
         ORDER BY transaction_id, sort_order, id`,
        chunk,
      );
      for (const r of rows) {
        const list = out.get(r.transaction_id) ?? [];
        list.push(toItem(r));
        out.set(r.transaction_id, list);
      }
    }
    return out;
  },

  async sumBetween(db: Db, userId: number, from: DateKey, to: DateKey): Promise<Paise> {
    const r = await db.first<{ total: number | null }>(
      'SELECT SUM(amount_paise) AS total FROM transactions WHERE user_id = ? AND txn_date BETWEEN ? AND ?',
      [userId, from, to],
    );
    return r?.total ?? 0;
  },

  async dailyTotals(db: Db, userId: number, from: DateKey, to: DateKey): Promise<Map<DateKey, Paise>> {
    const rows = await db.all<{ d: string; total: number }>(
      `SELECT txn_date AS d, SUM(amount_paise) AS total FROM transactions
       WHERE user_id = ? AND txn_date BETWEEN ? AND ? GROUP BY txn_date`,
      [userId, from, to],
    );
    return new Map(rows.map((r) => [r.d, r.total]));
  },

  /** Date of the user's earliest recorded transaction (when their tracked history starts). */
  /** Store names of the user's saved receipts (most used first), for merchant matching. */
  async receiptMerchants(db: Db, userId: number, limit = 200): Promise<string[]> {
    const rows = await db.all<{ title: string }>(
      `SELECT title FROM transactions WHERE user_id = ? AND source = 'ocr'
       GROUP BY lower(title) ORDER BY COUNT(*) DESC, MAX(created_at) DESC LIMIT ?`,
      [userId, limit],
    );
    return rows.map((r) => r.title);
  },

  async firstDate(db: Db, userId: number): Promise<DateKey | null> {
    const r = await db.first<{ d: string | null }>('SELECT MIN(txn_date) AS d FROM transactions WHERE user_id = ?', [userId]);
    return r?.d ?? null;
  },

  async count(db: Db, userId: number, source?: TransactionSource): Promise<number> {
    const r = source
      ? await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM transactions WHERE user_id = ? AND source = ?', [userId, source])
      : await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM transactions WHERE user_id = ?', [userId]);
    return r?.n ?? 0;
  },
};

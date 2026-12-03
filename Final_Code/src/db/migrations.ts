import type { Db } from './types';

/**
 * Versioned schema migrations, tracked with SQLite's `PRAGMA user_version`.
 *
 * Rules:
 *  - Never edit a migration that has shipped; append a new one instead.
 *  - Each migration runs inside a transaction together with the version bump, so a
 *    failure leaves the database at the previous version instead of half-migrated.
 *
 * Money columns are INTEGER paise. Dates are TEXT 'YYYY-MM-DD' (local calendar day);
 * timestamps are TEXT ISO-8601 UTC.
 */

// Frozen copy of the category hierarchy as of migration 1 (do not import the live list:
// later changes to constants must arrive via a new migration).
const V1_CATEGORIES: [string, string, string | null, number][] = [
  ['food', 'Food', null, 1],
  ['clothing', 'Clothing', null, 2],
  ['transport', 'Transport', null, 3],
  ['household_bills', 'Household Bills', null, 4],
  ['groceries', 'Groceries', null, 5],
  ['miscellaneous', 'Miscellaneous', null, 6],
  ['hb_electricity', 'Electricity', 'household_bills', 1],
  ['hb_water', 'Water', 'household_bills', 2],
  ['hb_wifi', 'Wi-Fi', 'household_bills', 3],
  ['hb_maintenance', 'Maintenance', 'household_bills', 4],
  ['hb_gas', 'Gas', 'household_bills', 5],
  ['hb_maids', 'Maids', 'household_bills', 6],
  ['hb_extra', 'Extra', 'household_bills', 7],
  ['gr_fruits', 'Fruits', 'groceries', 1],
  ['gr_vegetables', 'Vegetables', 'groceries', 2],
  ['gr_medicines', 'Medicines', 'groceries', 3],
  ['gr_extra', 'Extra', 'groceries', 4],
];

const q = (v: string | null) => (v === null ? 'NULL' : `'${v.replace(/'/g, "''")}'`);

const MIGRATION_1 = `
CREATE TABLE users (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  username             TEXT NOT NULL COLLATE NOCASE UNIQUE,
  email                TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash        TEXT NOT NULL,          -- PBKDF2-HMAC-SHA256, hex
  password_salt        TEXT NOT NULL,          -- random 16 bytes, hex
  password_iterations  INTEGER NOT NULL,
  recovery_hash        TEXT NOT NULL,          -- PBKDF2 of the local recovery code
  recovery_salt        TEXT NOT NULL,
  onboarding_completed INTEGER NOT NULL DEFAULT 0,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);

CREATE TABLE user_preferences (
  user_id                   INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  theme                     TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('light','dark','system')),
  language                  TEXT NOT NULL DEFAULT 'en',
  notify_budget             INTEGER NOT NULL DEFAULT 1,
  notify_recurring          INTEGER NOT NULL DEFAULT 1,
  has_recurring_commitments INTEGER NOT NULL DEFAULT 0,
  demo_data_loaded          INTEGER NOT NULL DEFAULT 0,
  updated_at                TEXT NOT NULL
);

CREATE TABLE categories (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  parent_id  TEXT REFERENCES categories(id),
  sort_order INTEGER NOT NULL
);

-- Categories the user wants to reduce/avoid (onboarding question 3). Preferences only:
-- expenses in these categories are never rejected.
CREATE TABLE user_category_preferences (
  user_id              INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id          TEXT NOT NULL REFERENCES categories(id),
  monthly_target_paise INTEGER CHECK (monthly_target_paise IS NULL OR monthly_target_paise >= 0),
  created_at           TEXT NOT NULL,
  PRIMARY KEY (user_id, category_id)
);

-- month = 'YYYY-MM' for a month-specific budget, or 'default' for the standing budget.
CREATE TABLE monthly_budgets (
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month        TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
  updated_at   TEXT NOT NULL,
  PRIMARY KEY (user_id, month)
);

CREATE TABLE recurring_payments (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title           TEXT NOT NULL,
  amount_paise    INTEGER NOT NULL CHECK (amount_paise > 0),
  kind            TEXT NOT NULL CHECK (kind IN ('rent','emi','subscription')),
  frequency       TEXT NOT NULL CHECK (frequency IN ('weekly','monthly','quarterly','yearly')),
  category_id     TEXT NOT NULL REFERENCES categories(id),
  subcategory_id  TEXT REFERENCES categories(id),
  start_date      TEXT NOT NULL,
  next_due_date   TEXT NOT NULL,
  last_paid_date  TEXT,
  active          INTEGER NOT NULL DEFAULT 1,
  notification_id TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX idx_recurring_user_due ON recurring_payments(user_id, active, next_due_date);

CREATE TABLE transactions (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id              INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title                TEXT NOT NULL,
  amount_paise         INTEGER NOT NULL CHECK (amount_paise > 0),
  category_id          TEXT NOT NULL REFERENCES categories(id),
  subcategory_id       TEXT REFERENCES categories(id),
  txn_date             TEXT NOT NULL,
  txn_time             TEXT,
  payment_method       TEXT NOT NULL CHECK (payment_method IN ('upi','cash','card','bank_transfer','other')),
  description          TEXT,
  source               TEXT NOT NULL CHECK (source IN ('manual','ocr','recurring','sample')),
  recurring_payment_id INTEGER REFERENCES recurring_payments(id) ON DELETE SET NULL,
  subtotal_paise       INTEGER,
  tax_paise            INTEGER,
  discount_paise       INTEGER,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);
CREATE INDEX idx_txn_user_date ON transactions(user_id, txn_date DESC, id DESC);
CREATE INDEX idx_txn_user_category ON transactions(user_id, category_id, txn_date);
CREATE INDEX idx_txn_source ON transactions(user_id, source);

CREATE TABLE transaction_items (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id   INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  quantity         REAL,
  unit_price_paise INTEGER,
  amount_paise     INTEGER NOT NULL CHECK (amount_paise >= 0),
  category_id      TEXT NOT NULL REFERENCES categories(id),
  subcategory_id   TEXT REFERENCES categories(id),
  auto_detected    INTEGER NOT NULL DEFAULT 0,
  user_corrected   INTEGER NOT NULL DEFAULT 0,
  sort_order       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_items_txn ON transaction_items(transaction_id);

-- Learned keyword -> category mappings (from user corrections and manual entries).
CREATE TABLE merchant_category_mappings (
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  keyword        TEXT NOT NULL,
  category_id    TEXT NOT NULL REFERENCES categories(id),
  subcategory_id TEXT REFERENCES categories(id),
  use_count      INTEGER NOT NULL DEFAULT 1,
  updated_at     TEXT NOT NULL,
  PRIMARY KEY (user_id, keyword)
);

-- Prevents duplicate budget alerts / reminders (UNIQUE kind+ref per user).
CREATE TABLE notification_history (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL,
  ref_key         TEXT NOT NULL,
  title           TEXT NOT NULL,
  body            TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  UNIQUE (user_id, kind, ref_key)
);

${V1_CATEGORIES.map(
  ([id, name, parent, order]) =>
    `INSERT INTO categories (id, name, parent_id, sort_order) VALUES (${q(id)}, ${q(name)}, ${q(parent)}, ${order});`,
).join('\n')}
`;

// v2: optional link to a receipt photo the user chose to keep (stored in app documents).
const MIGRATION_2 = `ALTER TABLE transactions ADD COLUMN receipt_image_uri TEXT;`;

// v3: per-category monthly spending-alert thresholds, and receipt charges (service /
// delivery / packing) stored separately from tax and discount.
// Frozen copy of the defaults at the time of this migration (₹10,000 / ₹5,000).
const V3_DEFAULT_THRESHOLDS: [string, number][] = [
  ['food', 1000000],
  ['clothing', 1000000],
  ['transport', 500000],
  ['household_bills', 1000000],
  ['groceries', 1000000],
  ['miscellaneous', 500000],
];
const MIGRATION_3 = `
CREATE TABLE category_thresholds (
  user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id     TEXT NOT NULL REFERENCES categories(id),
  threshold_paise INTEGER NOT NULL CHECK (threshold_paise > 0),
  is_custom       INTEGER NOT NULL DEFAULT 0 CHECK (is_custom IN (0, 1)),
  updated_at      TEXT NOT NULL,
  PRIMARY KEY (user_id, category_id)
);

-- Existing users who had set a monthly target for a category keep it, as a custom threshold.
INSERT INTO category_thresholds (user_id, category_id, threshold_paise, is_custom, updated_at)
  SELECT p.user_id, p.category_id, p.monthly_target_paise, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  FROM user_category_preferences p
  JOIN categories c ON c.id = p.category_id AND c.parent_id IS NULL
  WHERE p.monthly_target_paise IS NOT NULL AND p.monthly_target_paise > 0;

-- Defaults for everyone else; INSERT OR IGNORE never replaces a row that already exists.
INSERT OR IGNORE INTO category_thresholds (user_id, category_id, threshold_paise, is_custom, updated_at)
  SELECT u.id, d.column1, d.column2, 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  FROM users u, (VALUES ${V3_DEFAULT_THRESHOLDS.map(([id, p]) => `(${q(id)}, ${p})`).join(', ')}) d;

ALTER TABLE transactions ADD COLUMN charges_paise INTEGER;
`;

// v4: display names. `username` becomes a human display name that may contain spaces and
// need NOT be unique; the account identity is the internal `id`, and login uses the
// unique `email`. SQLite cannot drop an inline UNIQUE constraint, so the table is rebuilt
// with SQLite's documented procedure (create → copy → drop → rename). Every column and
// every `id` is copied unchanged, so sessions (which store the id) and all child rows
// (which reference users(id)) stay valid. Runs with foreign keys OFF – see runMigrations –
// otherwise dropping the old table would cascade-delete everyone's data.
const MIGRATION_4 = `
CREATE TABLE users_v4 (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  username             TEXT NOT NULL,          -- display name: spaces allowed, not unique
  email                TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash        TEXT NOT NULL,
  password_salt        TEXT NOT NULL,
  password_iterations  INTEGER NOT NULL,
  recovery_hash        TEXT NOT NULL,
  recovery_salt        TEXT NOT NULL,
  onboarding_completed INTEGER NOT NULL DEFAULT 0,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);
INSERT INTO users_v4 (id, username, email, password_hash, password_salt, password_iterations,
                      recovery_hash, recovery_salt, onboarding_completed, created_at, updated_at)
  SELECT id, username, email, password_hash, password_salt, password_iterations,
         recovery_hash, recovery_salt, onboarding_completed, created_at, updated_at
  FROM users;
DROP TABLE users;
ALTER TABLE users_v4 RENAME TO users;
`;

/**
 * v5: per-payment reminder lead time, in days before the due date (0 = on the due date).
 * Existing payments keep the previous behaviour (1 day before).
 */
const MIGRATION_5 = `
ALTER TABLE recurring_payments ADD COLUMN reminder_days_before INTEGER NOT NULL DEFAULT 1
  CHECK (reminder_days_before BETWEEN 0 AND 60);
`;

export const MIGRATIONS: string[] = [MIGRATION_1, MIGRATION_2, MIGRATION_3, MIGRATION_4, MIGRATION_5];

/** Migrations (0-based index) that rebuild a parent table and must run with foreign keys off. */
const REBUILDS_PARENT_TABLE = new Set([3]);

export const SCHEMA_VERSION = MIGRATIONS.length;

export async function runMigrations(db: Db): Promise<number> {
  const row = await db.first<{ user_version: number }>('PRAGMA user_version');
  const current = row?.user_version ?? 0;
  for (let v = current; v < MIGRATIONS.length; v++) {
    const rebuild = REBUILDS_PARENT_TABLE.has(v);
    // PRAGMA foreign_keys is a no-op inside a transaction, so it is switched outside.
    if (rebuild) await db.exec('PRAGMA foreign_keys = OFF');
    try {
      await db.transaction(async () => {
        await db.exec(MIGRATIONS[v]);
        if (rebuild) {
          // Every child row must still point at an existing parent; otherwise roll back.
          const broken = await db.all('PRAGMA foreign_key_check');
          if (broken.length) throw new Error(`Migration ${v + 1} left ${broken.length} dangling references; rolled back`);
        }
        await db.exec(`PRAGMA user_version = ${v + 1}`);
      });
    } finally {
      if (rebuild) await db.exec('PRAGMA foreign_keys = ON');
    }
  }
  return MIGRATIONS.length;
}

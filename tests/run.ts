import { eq, memoryDb, ok, rejects, run, test } from './harness';
import * as R from './fixtures/receipts';
import { formatINR, parseAmountToPaise, percentChange, allocateProportionally } from '../src/utils/money';
import { addMonthsClamped, startOfWeek } from '../src/utils/dates';
import { advanceDueDate, firstDueOnOrAfter } from '../src/services/recurrence';
import { parseReceipt } from '../src/ocr/receiptParser';
import { buildRows, buildRowsDetailed } from '../src/ocr/rowBuilder';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { OcrLine } from '../src/ocr/types';
import { categorizeItem, categorizeTitle } from '../src/services/categorization/categorizer';
import { AuthError, authService } from '../src/services/authService';
import { defaultIterations, hashSecret, pbkdf2Hex, setNativePbkdf2 } from '../src/services/passwordHasher';
import { validateUsername } from '../src/utils/validation';

const bytesToHexStr = (s: string) => Buffer.from(s, 'utf8').toString('hex');
import { userRepository, preferencesRepository } from '../src/repositories/userRepository';
import { budgetRepository, categoryPreferenceRepository } from '../src/repositories/budgetRepository';
import { transactionRepository } from '../src/repositories/transactionRepository';
import { recurringRepository } from '../src/repositories/recurringRepository';
import { mappingRepository } from '../src/repositories/mappingRepository';
import { financeService, budgetStateFor, compareDays } from '../src/services/financeService';
import { buildDraft, matchKnownMerchant, saveDraft } from '../src/services/receiptService';
import { thresholdRepository } from '../src/repositories/thresholdRepository';
import { analyzeGoals, comparisonWindowFor } from '../src/services/spendingAnalysis';
import { changePercent, formatShare } from '../src/utils/percent';
import { MIGRATIONS, runMigrations } from '../src/db/migrations';
import type { CategoryId } from '../src/constants/categories';
import { recurringService } from '../src/services/recurringService';
import { demoDataService } from '../src/services/demoDataService';
import { decideBudgetAlerts, decideCategoryThresholdAlerts } from '../src/services/budgetAlerts';
import { onboardingService } from '../src/services/onboardingService';

const TODAY = '2026-12-02';

// ---------------- utilities ----------------
test('money: parse and format in paise without floats', () => {
  eq(parseAmountToPaise('1,234.5'), 123450);
  eq(parseAmountToPaise('₹ 99'), 9900);
  eq(parseAmountToPaise('0.1'), 10);
  eq(parseAmountToPaise('12.345'), null);
  eq(parseAmountToPaise('-5'), null);
  eq(parseAmountToPaise('abc'), null);
  eq(formatINR(12345678), '₹1,23,456.78');
  eq(formatINR(100000), '₹1,000');
  eq(formatINR(85000), '₹850');
  eq(percentChange(110, 100), 10);
  eq(percentChange(100, 0), null);
  eq(allocateProportionally(1000, [1, 1, 1]).reduce((a, b) => a + b, 0), 1000);
});

test('dates: month clamping and week start', () => {
  eq(addMonthsClamped('2026-01-31', 1), '2026-02-28');
  eq(addMonthsClamped('2026-02-28', 1, 31), '2026-03-31');
  eq(startOfWeek('2026-12-02'), '2026-11-30'); // Wednesday -> Monday
});

test('recurrence: due dates advance without drift', () => {
  eq(advanceDueDate('2026-01-31', 'monthly', '2026-01-31'), '2026-02-28');
  eq(advanceDueDate('2026-02-28', 'monthly', '2026-01-31'), '2026-03-31');
  eq(advanceDueDate('2026-01-15', 'quarterly', '2026-01-15'), '2026-04-15');
  eq(advanceDueDate('2026-01-15', 'yearly', '2026-01-15'), '2027-01-15');
  eq(advanceDueDate('2026-12-01', 'weekly', '2026-12-01'), '2026-12-08');
  eq(firstDueOnOrAfter('2026-01-05', 'monthly', TODAY), '2026-12-05');
});

// ---------------- OCR parsing ----------------
test('receipt: supermarket – net payable, not subtotal/cash/change', () => {
  const r = parseReceipt(R.SUPERMARKET, TODAY);
  eq(r.totalPaise, 24850, 'total');
  eq(r.totalSource, 'labelled');
  eq(r.subtotalPaise, 24250, 'subtotal');
  eq(r.taxPaise, 606, 'tax');
  eq(r.roundOffPaise, -6, 'round off');
  eq(r.discountPaise, null, 'MRP "you saved" is not a bill discount');
  eq(r.date, '2026-11-14');
  eq(r.time, '18:42');
  eq(r.merchant, 'Avenue Supermarts LTD');
  eq(r.items.length, 5, 'items');
  eq(r.items[0], { name: 'Amul Taaza Milk 500ml', quantity: 2, unitPricePaise: 2700, amountPaise: 5400, sourceText: R.SUPERMARKET[7], confidence: 'high', flags: [] });
  eq([r.fields.total.confidence, r.fields.total.validated], ['high', true], 'subtotal + GST + round-off = net payable');
  eq(r.fields.items.validated, true, 'items add up to the subtotal');
  eq([r.items[1].quantity, r.items[1].unitPricePaise, r.items[1].amountPaise], [1.25, 4800, 6000], 'weighted item');
  eq(r.items[3].name, 'Dolo 650 TAB');
});

test('receipt: restaurant – service charge, CGST/SGST, round-off, last strong total', () => {
  const r = parseReceipt(R.RESTAURANT, TODAY);
  eq(r.totalPaise, 73200);
  eq(r.subtotalPaise, 66500);
  eq(r.taxPaise, 3326);
  eq(r.chargesPaise, 3325);
  eq(r.date, '2026-12-01');
  eq(r.time, '13:25');
  eq(r.merchant, 'Hotel Saravana Bhavan');
  eq(r.items.map((i) => [i.name, i.quantity, i.amountPaise]), [
    ['Masala Dosa', 2, 18000], ['Filter Coffee', 2, 8000], ['Paneer Butter Masala', 1, 24000], ['Butter Naan', 3, 16500],
  ]);
});

test('receipt: pharmacy – two-line items and discount', () => {
  const r = parseReceipt(R.PHARMACY, TODAY);
  eq(r.totalPaise, 22491);
  eq(r.discountPaise, 2499);
  eq(r.subtotalPaise, 24990);
  eq(r.merchant, 'Apollo Pharmacy');
  eq(r.items.map((i) => [i.name, i.amountPaise]), [
    ['Crocin Advance 500mg Tab', 3240], ['Azithral 500 Tab', 11950], ['Vicks Vaporub 25ml', 9800],
  ]);
});

test('receipt: fuel – amount label, no fake items', () => {
  const r = parseReceipt(R.FUEL, TODAY);
  eq(r.totalPaise, 50000);
  eq(r.items.length, 0);
  eq(r.date, '2026-11-30');
  eq(r.time, '08:15');
  eq(r.merchant, 'Bharat Petroleum');
});

test('receipt: missing total is NOT auto-filled from the items; the sum is only suggested', () => {
  const r = parseReceipt(R.KIRANA_NO_TOTAL, TODAY);
  eq(r.items.map((i) => i.amountPaise), [9000, 14500, 4500, 8400]);
  eq(r.items[3].quantity, 12);
  eq(r.totalPaise, null);
  eq(r.totalSource, 'none');
  eq(r.suggestedTotalPaise, 36400);
  eq(r.fields.total.confidence, 'low');
  ok(r.notes.some((n) => /add up to ₹364\.00/.test(n)));
  eq(r.merchant, 'Sharma General Store');
});

test('receipt: GST printed after the total is treated as included', () => {
  const r = parseReceipt(R.TAX_AFTER_TOTAL, TODAY);
  eq(r.totalPaise, 42000);
  eq(r.items.length, 2);
  eq(r.date, '2026-12-02');
});

test('receipt: on-device ML Kit output – dropped qty column, OCR typos, payment method', () => {
  // Rows exactly as ML Kit returned them for the FRESHMART test receipt on the emulator
  // ("3" missing on the milk row, "145.0O", "521.0e", "0ff").
  const rows = [
    'FRESHMART SUPERMARKET', '12 MG Road, Bengaluru 560001', 'GSTIN: 29ABCDE1234F1Z5',
    'Bill No: 4521 Date: 01/12/2026', 'Time: 18:42', 'Item Qty Rate Amount',
    'Banana Robusta 1 60.00 60.00', 'Tomato 1kg 2 40.00 80.00', 'Amul Milk 1L 68.00 204.00',
    'Surf Excel 1kg 1 145.0O 145.00', 'Paracetamol 500 1 32.00 32.00', 'Sub Total 521.0e',
    'CGST 2.5% 6.51', 'SGST 2.5% 6.51', 'Round 0ff -0.02', 'NET PAYABLE 534.00',
    'Cash Tendered 600.00', 'Change 66.00', 'Items : 5', 'Thank you! Visit again',
  ];
  const r = parseReceipt(rows, TODAY);
  eq(r.totalPaise, 53400, 'net payable, not cash tendered or change');
  eq(r.taxPaise, 1302);
  eq(r.date, '2026-12-01');
  eq(r.merchant, 'Freshmart Supermarket');
  eq(r.items.map((i) => [i.quantity, i.amountPaise]), [[1, 6000], [2, 8000], [3, 20400], [1, 14500], [1, 3200]]);
  eq(r.items[2].unitPricePaise, 6800, 'qty implied from amount ÷ rate');
  eq(r.paymentMethod, 'cash');
  eq(buildDraft(r, [], TODAY).paymentMethod, 'cash');
});

test('receipt: payment method only when the receipt is unambiguous', async () => {
  const { extractPaymentMethod } = await import('../src/ocr/receiptParser');
  eq(extractPaymentMethod(['Paid via GPay', 'UPI Ref 1234']), 'upi');
  eq(extractPaymentMethod(['VISA XXXX1234', 'Card payment 500.00']), 'card');
  eq(extractPaymentMethod(['CASH MEMO', 'Total 100.00']), null, '"cash memo" is a title, not a tender');
  eq(extractPaymentMethod(['Cash 200.00', 'Card 300.00']), null, 'split payment is left to the user');
  eq(extractPaymentMethod(['Loyalty card 1234', 'Cash Tendered 500']), 'cash');
});

test('receipt: empty / garbage OCR does not crash', () => {
  const r = parseReceipt([], TODAY);
  eq(r.totalPaise, null);
  eq(r.items.length, 0);
  const g = parseReceipt(['@@@ ###', '|||'], TODAY);
  eq(g.totalPaise, null);
});

test('rowBuilder: joins split columns on skewed photos', () => {
  // name and price columns returned as separate ML Kit lines, page rotated ~3°
  const rows = [
    ['MASALA DOSA', '180.00'],
    ['FILTER COFFEE', '80.00'],
    ['GRAND TOTAL', '260.00'],
  ];
  const lines: OcrLine[] = [];
  const angle = 3;
  const slope = Math.tan((angle * Math.PI) / 180);
  rows.forEach(([name, price], i) => {
    const y = 100 + i * 40;
    lines.push({ text: name, left: 20, right: 220, top: y + 20 * slope, bottom: y + 20 * slope + 24, angle, blockIndex: 0 });
    lines.push({ text: price, left: 500, right: 580, top: y + 500 * slope, bottom: y + 500 * slope + 24, angle, blockIndex: 1 });
  });
  eq(buildRows(lines), ['MASALA DOSA 180.00', 'FILTER COFFEE 80.00', 'GRAND TOTAL 260.00']);
});

// ---------------- real receipts (ML Kit output captured on the emulator) ----------------
// tests/fixtures/real-ocr/*.json hold the exact lines ML Kit returned for the five
// photographed bills (customer name redacted). Expected values were read off the
// photos by hand. Rule under test: a field is either right or left empty – never wrong.
function realReceipt(name: string) {
  const ocr = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'real-ocr', `${name}.json`), 'utf8'));
  const rows = buildRowsDetailed(ocr.lines, ocr.w);
  return parseReceipt(rows.map((r) => r.text), '2026-12-03', { rowHeights: rows.map((r) => r.height) });
}
const itemTuples = (r: ReturnType<typeof parseReceipt>) => r.items.map((i) => [i.name, i.amountPaise]);

test('real receipt: Rominus 10-09-2026 – watermarks, neighbour receipt, "259 00", "21500", Bill Amount vs Payable', () => {
  const r = realReceipt('rominus_2026-09-10');
  eq(r.totalPaise, 29800, 'Payable Amount, not Bill Amount 782 or the post-total discount breakdown');
  eq(r.fields.total.confidence, 'high');
  eq([r.subtotalPaise, r.discountPaise, r.chargesPaise, r.roundOffPaise, r.taxPaise], [78200, 50380, 2000, -20, null]);
  eq(itemTuples(r), [['cheesy garic twisty', 12900], ['italian crown', 25900], ['reg_ht pcm onion capsicum', 21500], ['bm ht paneer corn', 17900]]);
  eq(r.fields.items.validated, true, 'items = Bill Amount');
  eq([r.date, r.time], ['2026-09-10', '20:32']);
  eq(r.merchant, 'Rominus Pizza Arnd Burger', 'OCR misread of "And"; filled as VERIFY, not high');
  eq(r.fields.merchant.confidence, 'medium');
  eq(r.paymentMethod, null, '"ONLINE PAID" does not say which method');
  ok(!r.rows.some((x) => /Snurmog|Vzd Snuo|^0\.00 90\.00/.test(x)), 'rotated watermark and neighbour-receipt text removed');
});

test('real receipt: Rominus 28-11-2026 – amounts printed above wrapped names', () => {
  const r = realReceipt('rominus_2026-11-28');
  eq([r.totalPaise, r.fields.total.confidence], [26800, 'high']);
  eq([r.subtotalPaise, r.discountPaise, r.chargesPaise, r.roundOffPaise], [60100, 35280, 2000, -20]);
  eq(itemTuples(r), [['veg parcel', 15800], ['cheesy garlic twisty', 12900], ['reg ht bm onion', 13500], ['bm ht paneer corn', 17900]]);
  eq(r.items[0].quantity, 2);
  eq([r.merchant, r.date, r.time], ['Rominus Pizza And Burger', '2026-11-28', '12:45']);
});

test('real receipt: Wrapchik – "SUR TOT", "80-00", inclusive GST after payment, no total line', () => {
  const r = realReceipt('wrapchik_2026-10-11');
  eq(r.totalPaise, 37500, 'subtotal already includes GST – not 375 + 9.16');
  eq([r.totalSource, r.fields.total.confidence], ['tax_inclusive_subtotal', 'medium']);
  eq([r.taxPaise, r.taxInclusive], [916, true]);
  eq(itemTuples(r), [['Garlic Panir BR', 8000], ['Veg.nac.crs.slad', 13500], ['Cotag Chese Wrap', 9000], ['Cheese Nugget', 7000]]);
  eq(r.items[1].unitPricePaise, null, 'rate misread as 15.00 → no invented unit price');
  ok(r.items[1].flags.some((f) => /rate/.test(f)));
  eq(r.fields.items.validated, true);
  eq([r.date, r.paymentMethod], ['2026-10-11', 'cash']);
});

test('real receipt: Domino\'s order slip – total from "Tota1", no priceless items, no watermark merchant', () => {
  const r = realReceipt('dominos_2026-08-09');
  eq([r.totalPaise, r.fields.total.confidence], [24780, 'high'], 'matches the Zomato paid line');
  eq(r.items.length, 0, 'items without prices are not invented');
  eq(r.merchant, null, 'store name only in rotated watermark → left empty');
  eq([r.date, r.time], ['2026-08-09', '19:51']);
});

test('real receipt: Burger Singh KOT – no prices, so no total and no items', () => {
  const r = realReceipt('burger_singh_kot_2026-11-02');
  eq(r.documentKind, 'kot');
  eq([r.totalPaise, r.suggestedTotalPaise, r.items.length], [null, null, 0], 'order id / passcode / "0950" are not amounts');
  eq(r.merchant, null, '"(Pukup)", "Swiguy" are not the store');
  eq([r.date, r.time], ['2026-11-02', '16:18']);
});

test('receipt anomalies: item above total flagged; one-digit misread pointed out', () => {
  const big = parseReceipt(['SHOP', 'Item Qty Amount', 'Rice 5kg 1 450.00', 'Soap 1 40.00', 'Total 49.00'], TODAY);
  ok(big.items[0].flags.some((f) => /Larger than the bill total/.test(f)));
  eq(big.fields.total.confidence, 'medium');
  const digit = parseReceipt(['SHOP', 'Item Qty Amount', 'Tea 1 120.00', 'Sugar 1 75.00', 'Sub Total 225.00', 'Grand Total 225.00'], TODAY);
  ok(digit.items[0].flags.some((f) => /₹150\.00/.test(f)), '120 vs 150: one digit differs');
  eq(digit.items[1].flags, []);
  ok(digit.notes.some((n) => /add up to ₹195\.00/.test(n)));
});

// ---------------- categorisation ----------------
test('categoriser: item examples from the specification', () => {
  const c = (name: string, merchant?: string) => {
    const s = categorizeItem(name, { merchant });
    return s.subcategoryId ?? s.categoryId;
  };
  eq(c('Milk'), 'gr_extra');
  eq(c('Apples'), 'gr_fruits');
  eq(c('Vegetables'), 'gr_vegetables');
  eq(c('Paracetamol 500mg'), 'gr_medicines');
  eq(c('Electricity bill'), 'hb_electricity');
  eq(c('Wi-Fi bill'), 'hb_wifi');
  eq(c('Restaurant meal'), 'food');
  eq(c('T-shirt'), 'clothing');
  eq(c('Petrol'), 'transport');
  eq(c('Paneer Butter Masala', 'Hotel Saravana Bhavan'), 'food', 'restaurant overrides grocery keyword');
  eq(c('Unknown thing'), 'miscellaneous');
  eq(categorizeItem('Unknown thing').source, 'default');
  eq(categorizeTitle('Swiggy order')?.categoryId, 'food');
});

test('categoriser: learned mappings take priority', () => {
  const s = categorizeItem('Mystery Snack 200g', {
    mappings: [{ keyword: 'mystery snack', categoryId: 'food', subcategoryId: null, useCount: 1 }],
  });
  eq([s.categoryId, s.source], ['food', 'learned']);
});

// ---------------- database / services ----------------
async function newUser() {
  const db = await memoryDb();
  const { user, recoveryCode } = await authService.signUp(db, {
    username: 'asha', email: 'Asha@Example.com', password: 'secret123', confirmPassword: 'secret123',
  });
  return { db, user, recoveryCode };
}

test('auth: register, duplicate rejection, login, wrong password', async () => {
  const { db, user } = await newUser();
  eq(user.onboardingCompleted, false);
  const stored = await userRepository.findCredentialsById(db, user.id);
  ok(stored && !stored.password_hash.includes('secret123') && stored.password_hash.length === 64, 'hashed');
  await rejects(authService.signUp(db, { username: 'other', email: 'asha@example.com', password: 'secret123', confirmPassword: 'secret123' }), /already exists/);
  await rejects(authService.signUp(db, { username: 'other', email: 'ASHA@example.COM', password: 'secret123', confirmPassword: 'secret123' }), /already exists/);
  await rejects(authService.signUp(db, { username: 'bob', email: 'bob@x.com', password: 'short', confirmPassword: 'short' }), /at least 8/);
  await rejects(authService.signUp(db, { username: 'bob', email: 'bob@x.com', password: 'secret123', confirmPassword: 'secret124' }), /do not match/);
  const u = await authService.logIn(db, { email: 'asha@example.com', password: 'secret123' });
  eq(u.id, user.id);
  eq((await authService.logIn(db, { email: '  ASHA@example.com ', password: 'secret123' })).id, user.id, 'email is case-insensitive');
  await rejects(authService.logIn(db, { email: 'asha@example.com', password: 'wrong123' }), /Incorrect password/);
  await rejects(authService.logIn(db, { email: 'other@example.com', password: 'secret123' }), /No account found/);
});

test('display names: spaces, Unicode and duplicates allowed; accounts stay separate', async () => {
  const db = await memoryDb();
  const mk = (username: string, email: string) => authService.signUp(db, { username, email, password: 'secret123', confirmPassword: 'secret123' });
  const a = (await mk('  Rahul   Sharma ', 'rahul1@example.test')).user;
  const b = (await mk('Rahul Sharma', 'rahul2@example.test')).user;
  eq(a.username, 'Rahul Sharma', 'trimmed, inner whitespace collapsed');
  eq(b.username, 'Rahul Sharma', 'duplicate display name accepted');
  ok(a.id !== b.id, 'separate accounts');
  for (const name of ['Tanmay', 'Kevin Thomas Mathew', 'Zoë Fernandes', 'José Núñez', 'अनन्या शर्मा', 'O’Brien-Iyer', '李 华']) {
    eq(validateUsername(name), null, name);
  }
  eq(validateUsername('   '), 'Enter your name');
  ok(validateUsername('x'.repeat(51)), 'too long refused');
  eq(validateUsername('x'.repeat(50)), null, '50 accepted');
  ok(validateUsername('Bad\u0007Name'), 'control characters refused');
  ok(validateUsername('Bad​Name'), 'zero-width space refused');
  eq(validateUsername('Line\nbreak'), null, 'newlines are whitespace and collapse to a space');
  eq(validateUsername('क्‍ष'), null, 'zero-width joiner kept for Indic scripts');
  ok(validateUsername('---'), 'needs a letter or number');

  // Same name, independent data.
  await transactionRepository.create(db, a.id, { title: 'A lunch', amountPaise: 10000, categoryId: 'food', subcategoryId: null, paymentMethod: 'cash', source: 'manual', date: TODAY });
  await transactionRepository.create(db, b.id, { title: 'B taxi', amountPaise: 20000, categoryId: 'transport', subcategoryId: null, paymentMethod: 'upi', source: 'manual', date: TODAY });
  eq((await transactionRepository.list(db, a.id, {})).map((t) => t.title), ['A lunch']);
  eq((await transactionRepository.list(db, b.id, {})).map((t) => t.title), ['B taxi']);
  eq((await authService.logIn(db, { email: 'rahul2@example.test', password: 'secret123' })).id, b.id, 'login picks the account by email');

  // Renaming to another account's name is allowed and touches only that account.
  await authService.changeUsername(db, a.id, 'Ayush Jain');
  await authService.changeUsername(db, b.id, 'Ayush Jain');
  eq((await userRepository.getById(db, a.id))!.username, 'Ayush Jain');
  eq((await transactionRepository.list(db, b.id, {})).length, 1);
  await rejects(authService.changeUsername(db, a.id, '  '), /Enter your name/);
});

test('migration v4: users table rebuilt without unique names; ids, logins and all records kept', async () => {
  const db = await memoryDb(false);
  for (let v = 0; v < 3; v++) await db.exec(MIGRATIONS[v]);
  await db.exec('PRAGMA user_version = 3');
  const pw = await hashSecret('secret123', undefined, 1000);
  for (const [id, name, email] of [[7, 'priya', 'priya@example.test'], [9, 'dev.k', 'dev@example.test']] as const) {
    await db.run(
      `INSERT INTO users (id, username, email, password_hash, password_salt, password_iterations, recovery_hash, recovery_salt, onboarding_completed, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'rh', 'rs', 1, '2026-01-01', '2026-01-01')`,
      [id, name, email, pw.hash, pw.salt, pw.iterations],
    );
    await db.run(`INSERT INTO user_preferences (user_id, theme, updated_at) VALUES (?, 'dark', '2026-01-01')`, [id]);
    await db.run(
      `INSERT INTO transactions (user_id, title, amount_paise, category_id, txn_date, payment_method, source, created_at, updated_at)
       VALUES (?, 'Old expense', 12345, 'food', '2026-11-30', 'cash', 'manual', '2026-11-30', '2026-11-30')`,
      [id],
    );
  }
  await runMigrations(db);
  eq((await db.first<{ user_version: number }>('PRAGMA user_version'))!.user_version, MIGRATIONS.length);
  eq((await db.all<{ id: number }>('SELECT id FROM users ORDER BY id')).map((r) => r.id), [7, 9], 'ids unchanged');
  eq((await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM transactions'))!.n, 2, 'transactions kept');
  eq((await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM user_preferences'))!.n, 2, 'preferences kept');
  eq((await db.first<{ foreign_keys: number }>('PRAGMA foreign_keys'))!.foreign_keys, 1, 'foreign keys back on');
  eq((await db.all('PRAGMA foreign_key_check')).length, 0);
  // Existing users can still log in, and can now share a name.
  eq((await authService.logIn(db, { email: 'priya@example.test', password: 'secret123' })).id, 7);
  await authService.changeUsername(db, 9, 'Priya');
  await authService.changeUsername(db, 7, 'Priya');
  // Email stays unique; cascades still work on the rebuilt table.
  await rejects(db.run(`UPDATE users SET email = 'priya@example.test' WHERE id = 9`), /UNIQUE/);
  await authService.deleteAccount(db, 9, 'secret123');
  eq((await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM transactions'))!.n, 1, 'cascade removed only account 9');
  await runMigrations(db);
  eq((await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM users'))!.n, 1, 're-running is a no-op');
});

test('auth: PBKDF2 matches RFC vectors; native path is interchangeable with JS', async () => {
  // RFC 7914 §11 / well-known PBKDF2-HMAC-SHA256 vectors
  eq(await pbkdf2Hex('password', bytesToHexStr('salt'), 1), '120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b');
  eq(await pbkdf2Hex('password', bytesToHexStr('salt'), 2), 'ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43');
  const jsResults = await Promise.all(['pässwörd ₹1', '', 'secret123'].map((p) => pbkdf2Hex(p, 'a1b2c3d4', 1000)));

  // Mirror of NativeCryptoModule.kt's loop (HMAC over the exact UTF-8 bytes, hex in/out).
  const { createHmac } = await import('node:crypto');
  const kotlinMirror = async (pwHex: string, saltHex: string, c: number, len: number) => {
    const key = pwHex.length ? Buffer.from(pwHex, 'hex') : Buffer.alloc(1);
    const blocks = Math.ceil(len / 32);
    const out: Buffer[] = [];
    for (let i = 1; i <= blocks; i++) {
      const idx = Buffer.from([i >>> 24, i >>> 16, i >>> 8, i].map((b) => b & 0xff));
      let u = createHmac('sha256', key).update(Buffer.concat([Buffer.from(saltHex, 'hex'), idx])).digest();
      const t = Buffer.from(u);
      for (let j = 2; j <= c; j++) {
        u = createHmac('sha256', key).update(u).digest();
        for (let k = 0; k < t.length; k++) t[k] ^= u[k];
      }
      out.push(t);
    }
    return Buffer.concat(out).subarray(0, len).toString('hex');
  };
  setNativePbkdf2(kotlinMirror);
  try {
    eq(defaultIterations(), 310_000);
    eq(await Promise.all(['pässwörd ₹1', '', 'secret123'].map((p) => pbkdf2Hex(p, 'a1b2c3d4', 1000))), jsResults);
  } finally {
    setNativePbkdf2(null);
  }
  eq(defaultIterations(), 30_000);
});

test('native errors are shown without Expo wrapper text', async () => {
  const { friendlyNativeError } = await import('../modules/receipt-ocr/errors');
  eq(friendlyNativeError(new Error("Call to function 'ReceiptOcr.recognizeAsync' has been rejected.\n→ Caused by: Could not open the image")), 'Could not open the image');
  eq(friendlyNativeError(new Error('Plain failure')), 'Plain failure');
});

test('auth: all field errors reported together; password change keeps iteration count', async () => {
  const { db, user } = await newUser();
  const err = await authService
    .signUp(db, { username: '   ', email: 'bad', password: 'short', confirmPassword: 'other' })
    .then(() => null, (e: AuthError) => e);
  ok(err instanceof AuthError);
  eq(Object.keys(err!.fields).sort(), ['confirmPassword', 'email', 'password', 'username']);

  // Simulate an account created with an older/lower iteration count.
  const old = await hashSecret('secret123', undefined, 1000);
  await userRepository.updatePassword(db, user.id, old.hash, old.salt, old.iterations);
  await authService.changePassword(db, user.id, 'secret123', 'newsecret9', 'newsecret9');
  eq((await userRepository.findCredentialsById(db, user.id))!.password_iterations, 1000);
});

test('auth: recovery code resets password and is single-use', async () => {
  const { db, recoveryCode } = await newUser();
  await rejects(authService.resetPassword(db, { email: 'asha@example.com', recoveryCode: 'AAAA-BBBB-CCCC', newPassword: 'newpass123', confirmPassword: 'newpass123' }), /incorrect/);
  const { newRecoveryCode } = await authService.resetPassword(db, { email: 'asha@example.com', recoveryCode: recoveryCode.toLowerCase(), newPassword: 'newpass123', confirmPassword: 'newpass123' });
  ok(newRecoveryCode !== recoveryCode);
  await authService.logIn(db, { email: 'asha@example.com', password: 'newpass123' });
  await rejects(authService.resetPassword(db, { email: 'asha@example.com', recoveryCode, newPassword: 'again1234', confirmPassword: 'again1234' }), /incorrect/);
});

test('onboarding: persists budget, commitments, restricted categories; returning user skips', async () => {
  const { db, user } = await newUser();
  await onboardingService.complete(db, user.id, {
    budgetPaise: 3000000,
    hasRecurring: true,
    recurring: [{ title: 'House rent', kind: 'rent', amountPaise: 1500000, nextDueDate: '2026-12-05' }],
    restricted: ['food', 'clothing'],
    today: TODAY,
  });
  const again = await authService.logIn(db, { email: 'asha@example.com', password: 'secret123' });
  eq(again.onboardingCompleted, true);
  eq(await budgetRepository.getForMonth(db, user.id, '2026-12'), 3000000);
  eq(await budgetRepository.getForMonth(db, user.id, '2027-03'), 3000000, 'default budget applies to later months');
  eq((await categoryPreferenceRepository.list(db, user.id)).map((p) => p.categoryId), ['clothing', 'food']);
  eq((await preferencesRepository.get(db, user.id)).hasRecurringCommitments, true);
  const rec = await recurringRepository.list(db, user.id);
  eq([rec.length, rec[0].kind, rec[0].nextDueDate, rec[0].frequency], [1, 'rent', '2026-12-05', 'monthly']);
  // editing preferences later
  await categoryPreferenceRepository.replaceAll(db, user.id, [{ categoryId: 'food', monthlyTargetPaise: 400000 }]);
  eq(await categoryPreferenceRepository.list(db, user.id), [{ categoryId: 'food', monthlyTargetPaise: 400000 }]);
});

test('expenses: add, edit, delete drive dashboard and budget', async () => {
  const { db, user } = await newUser();
  await budgetRepository.setBudget(db, user.id, '2026-12', 1000000); // ₹10,000
  const base = { categoryId: 'food', subcategoryId: null, paymentMethod: 'upi' as const, source: 'manual' as const };
  const a = await transactionRepository.create(db, user.id, { ...base, title: 'Lunch', amountPaise: 85000, date: TODAY });
  await transactionRepository.create(db, user.id, { ...base, title: 'Dinner', amountPaise: 50000, date: '2026-12-01' });
  let d = await financeService.dashboard(db, user.id, TODAY);
  eq([d.todayPaise, d.yesterdayPaise], [85000, 50000]);
  eq(d.change, { kind: 'increase', percent: 70 });
  eq(d.budget.spentPaise, 135000);
  eq(d.budget.percentUsed, 13.5);
  eq(d.budget.state, 'normal');
  eq(d.recent[0].title, 'Lunch', 'newest first');

  await transactionRepository.update(db, user.id, a, { ...base, title: 'Lunch', amountPaise: 900000, date: TODAY });
  d = await financeService.dashboard(db, user.id, TODAY);
  eq([d.budget.state, d.budget.percentUsed], ['warning', 95]);
  await transactionRepository.update(db, user.id, a, { ...base, title: 'Lunch', amountPaise: 1000000, date: TODAY });
  d = await financeService.dashboard(db, user.id, TODAY);
  eq([d.budget.state, d.budget.remainingPaise], ['over', -50000]);

  await transactionRepository.delete(db, user.id, a);
  d = await financeService.dashboard(db, user.id, TODAY);
  eq([d.todayPaise, d.budget.spentPaise], [0, 50000]);
  eq(d.change, { kind: 'decrease', percent: 100 });
});

test('dashboard: zero baselines never divide by zero', () => {
  eq(compareDays(0, 0), { kind: 'none' });
  eq(compareDays(5000, 0), { kind: 'no_baseline' });
  eq(budgetStateFor(100, 0), 'unset');
  eq(budgetStateFor(89, 100), 'normal');
  eq(budgetStateFor(90, 100), 'warning');
  eq(budgetStateFor(100, 100), 'warning');
  eq(budgetStateFor(101, 100), 'over');
});

test('validation: invalid amounts and categories rejected by the database', async () => {
  const { db, user } = await newUser();
  const base = { title: 'x', subcategoryId: null, paymentMethod: 'cash' as const, source: 'manual' as const, date: TODAY };
  await rejects(transactionRepository.create(db, user.id, { ...base, categoryId: 'food', amountPaise: 0 }), /CHECK/);
  await rejects(transactionRepository.create(db, user.id, { ...base, categoryId: 'not_a_category', amountPaise: 100 }), /FOREIGN KEY/);
});

test('budget alerts: 90% and 100% fire once per month/budget', () => {
  const sent = new Set<string>();
  const first = decideBudgetAlerts({ month: '2026-12', budgetPaise: 10000, spentPaise: 9200 }, sent);
  eq(first.map((a) => a.kind), ['budget_90']);
  first.forEach((a) => sent.add(`${a.kind}:${a.refKey}`));
  eq(decideBudgetAlerts({ month: '2026-12', budgetPaise: 10000, spentPaise: 9500 }, sent).length, 0, 'no duplicate');
  const over = decideBudgetAlerts({ month: '2026-12', budgetPaise: 10000, spentPaise: 10100 }, sent);
  eq(over.map((a) => a.kind), ['budget_100']);
  eq(decideBudgetAlerts({ month: '2026-12', budgetPaise: 0, spentPaise: 10100 }, new Set()).length, 0, 'no budget, no alert');
});

test('OCR save: items, learning from corrections, analytics split by item category', async () => {
  const { db, user } = await newUser();
  const parsed = parseReceipt(R.SUPERMARKET, TODAY);
  const draft = buildDraft(parsed, await mappingRepository.listAll(db, user.id), TODAY);
  eq(draft.items.map((i) => i.subcategoryId), ['gr_extra', 'gr_fruits', 'gr_extra', 'gr_medicines', 'gr_vegetables']);
  // user corrects one category and one price
  draft.items[2].categoryId = 'miscellaneous';
  draft.items[2].subcategoryId = null;
  draft.items[0].amountPaise = 5600;
  const id = await saveDraft(db, user.id, draft);
  const saved = await transactionRepository.getById(db, user.id, id);
  ok(saved);
  eq([saved!.source, saved!.amountPaise, saved!.items.length], ['ocr', 24850, 5]);
  eq(saved!.items.map((i) => i.userCorrected), [true, false, true, false, false]);
  const maps = await mappingRepository.listAll(db, user.id);
  eq(maps.map((m) => [m.keyword, m.categoryId]), [['tata salt', 'miscellaneous']]);
  const next = buildDraft(parsed, maps, TODAY);
  eq([next.items[2].categoryId, next.items[2].suggestion?.source], ['miscellaneous', 'learned']);

  const cats = await financeService.categoryBreakdown(db, user.id, '2026-11-01', '2026-11-30');
  eq(cats.reduce((s, c) => s + c.amountPaise, 0), 24850, 'category totals equal actual spending');
  ok(cats.some((c) => c.categoryId === 'miscellaneous') && cats.some((c) => c.categoryId === 'groceries'));

  // History filtered by an item's category finds the receipt (matches the donut drill-down).
  const misc = await transactionRepository.list(db, user.id, { categoryId: 'miscellaneous' });
  eq(misc.map((t) => t.id), [id]);
  eq((await transactionRepository.list(db, user.id, { categoryId: 'clothing' })).length, 0);

  // A kept receipt photo is reported back on delete so its file can be removed.
  const withPhoto = await saveDraft(db, user.id, draft, 'file:///receipts/r1.jpg');
  eq(await transactionRepository.receiptImageUris(db, user.id), ['file:///receipts/r1.jpg']);
  eq(await transactionRepository.delete(db, user.id, withPhoto), 'file:///receipts/r1.jpg');
  eq(await transactionRepository.delete(db, user.id, id), null);
});

test('analytics: trends, insights and potential savings come from records', async () => {
  const { db, user } = await newUser();
  const base = { subcategoryId: null, paymentMethod: 'upi' as const, source: 'manual' as const };
  await transactionRepository.create(db, user.id, { ...base, title: 'A', categoryId: 'food', amountPaise: 100000, date: '2026-11-01' });
  await transactionRepository.create(db, user.id, { ...base, title: 'B', categoryId: 'food', amountPaise: 300000, date: '2026-12-01' });
  await transactionRepository.create(db, user.id, { ...base, title: 'C', categoryId: 'transport', amountPaise: 50000, date: '2026-12-02' });
  await categoryPreferenceRepository.replaceAll(db, user.id, [{ categoryId: 'food', monthlyTargetPaise: 200000 }, { categoryId: 'clothing', monthlyTargetPaise: null }]);
  const months = await financeService.monthlyTrend(db, user.id, TODAY, 3);
  eq(months, [{ month: '2026-10', amountPaise: 0 }, { month: '2026-11', amountPaise: 100000 }, { month: '2026-12', amountPaise: 350000 }]);
  const week = await financeService.weekDaily(db, user.id, TODAY);
  eq(week.map((w) => w.amountPaise), [0, 300000, 50000, 0, 0, 0, 0]);
  const ins = await financeService.insights(db, user.id, TODAY);
  eq(ins.topCategory?.categoryId, 'food');
  eq(ins.topDay, { date: '2026-12-01', amountPaise: 300000 });
  eq(ins.month.percent, 250, 'Dec 1-2 vs Nov 1-2');
  // 32 tracked days → 7-day comparison: food 3000 (last 7) vs 0 (previous 7)
  const g = await financeService.goalAnalysis(db, user.id, TODAY);
  eq(g.window, 7);
  eq(g.categories.map((c) => [c.categoryId, c.status, c.currentPaise, c.previousPaise, c.estimatedReductionPaise]), [
    ['clothing', 'no_spending', 0, 0, 0],
    ['food', 'increased', 300000, 0, 300000],
  ]);
  eq(g.totalEstimatedReductionPaise, 300000);
  // the old food target (₹2,000) is now food's custom alert threshold – exceeded by ₹3,000 spend
  const food = g.thresholds.find((t) => t.categoryId === 'food')!;
  eq([food.thresholdPaise, food.exceeded], [1000000, false], 'targets set after migration do not change thresholds');
});

test('percent: small categories never show 0%', () => {
  eq(formatShare(0, 1000), '0%');
  eq(formatShare(1, 1_000_000), '<0.1%');
  eq(formatShare(49, 100_000), '<0.1%', '0.049%');
  eq(formatShare(50, 100_000), '0.1%');
  eq(formatShare(1234, 10_000), '12.3%');
  eq(formatShare(5000, 10_000), '50%');
  eq(formatShare(99_999, 100_000), '>99.9%');
  eq(formatShare(100, 100), '100%');
  eq(changePercent(150, 100), 50);
  eq(changePercent(50, 0), null, 'no baseline, no percentage');
});

test('analytics: category distribution adds up, tiny shares stay visible', async () => {
  const { db, user } = await newUser();
  const base = { subcategoryId: null, paymentMethod: 'upi' as const, source: 'manual' as const, date: '2026-12-01' };
  await transactionRepository.create(db, user.id, { ...base, title: 'Rent-ish', categoryId: 'household_bills', amountPaise: 9_999_900 });
  await transactionRepository.create(db, user.id, { ...base, title: 'Toffee', categoryId: 'food', amountPaise: 100 });
  const cats = await financeService.categoryBreakdown(db, user.id, '2026-12-01', '2026-12-31');
  const total = cats.reduce((s, c) => s + c.amountPaise, 0);
  eq(total, 10_000_000);
  eq(cats.map((c) => formatShare(c.amountPaise, total)), ['>99.9%', '<0.1%']);
});

test('daily trend: zero-filled days, unknown days before tracking, previous period only when tracked', async () => {
  const { db, user } = await newUser();
  const base = { subcategoryId: null, paymentMethod: 'upi' as const, source: 'manual' as const, categoryId: 'food' };
  await transactionRepository.create(db, user.id, { ...base, title: 'a', amountPaise: 1000, date: '2026-11-28' });
  await transactionRepository.create(db, user.id, { ...base, title: 'b', amountPaise: 3000, date: '2026-12-02' });
  const t = await financeService.dailyTrend(db, user.id, TODAY, 7);
  eq(t.series.map((d) => d.amountPaise), [0, 0, 1000, 0, 0, 0, 3000], '11-26 … 12-02');
  eq([t.total, t.firstIndex, t.trackedDays, t.previousTotal], [4000, 2, 5, null]);
  await transactionRepository.create(db, user.id, { ...base, title: 'c', amountPaise: 500, date: '2026-11-10' });
  const t2 = await financeService.dailyTrend(db, user.id, TODAY, 7);
  eq([t2.firstIndex, t2.previousTotal, t2.previousSeries?.length], [0, 0, 7], 'previous 7 days tracked, all ₹0');
});

test('spending analysis: windows, increases, decreases, zero days, multiple categories', () => {
  const m = (entries: [string, number][]) => new Map(entries);
  const daily = new Map([
    ['food', m([['2026-11-24', 5000], ['2026-12-01', 9000], ['2026-12-02', 2000]])],
    ['clothing', m([['2026-11-20', 8000], ['2026-11-30', 3000]])],
  ]) as Map<CategoryId, Map<string, number>>;
  // < 14 tracked days → no comparison
  const early = analyzeGoals(['food'], daily, '2026-11-24', TODAY);
  eq([early.window, early.categories[0].status, early.categories[0].daysUntilComparison, early.totalEstimatedReductionPaise], [null, 'insufficient', 5, 0]);
  // 7-day windows: last = 11-26…12-02, previous = 11-19…11-25
  const s = analyzeGoals(['food', 'clothing', 'transport'], daily, '2026-11-01', TODAY);
  eq(s.window, 7);
  eq(s.categories.map((c) => [c.categoryId, c.status, c.currentPaise, c.previousPaise, c.changePercent, c.estimatedReductionPaise]), [
    ['food', 'increased', 11000, 5000, 120, 6000],
    ['clothing', 'decreased', 3000, 8000, -63, 0],
    ['transport', 'no_spending', 0, 0, null, 0],
  ]);
  eq(s.totalEstimatedReductionPaise, 6000, 'only increases count, each category once');
  eq(s.categories[0].averageDailyPaise, Math.round(11000 / 7), 'zero days included in the average');
  // ≥ 60 tracked days → 30-day windows
  eq(analyzeGoals(['food'], daily, '2026-09-01', TODAY).window, 30);
  eq(comparisonWindowFor(null, TODAY), null);
});

test('thresholds: defaults seeded once, custom values never overwritten, restore', async () => {
  const { db, user } = await newUser();
  const list = await thresholdRepository.list(db, user.id);
  eq(Object.fromEntries(list.map((t) => [t.categoryId, [t.thresholdPaise, t.isCustom]])), {
    food: [1000000, false], clothing: [1000000, false], transport: [500000, false],
    household_bills: [1000000, false], groceries: [1000000, false], miscellaneous: [500000, false],
  } as Record<string, unknown>, 'defaults from the spec');
  await thresholdRepository.set(db, user.id, 'food', 750000);
  await thresholdRepository.ensureDefaults(db, user.id);
  let food = (await thresholdRepository.list(db, user.id)).find((t) => t.categoryId === 'food')!;
  eq([food.thresholdPaise, food.isCustom, food.defaultPaise], [750000, true, 1000000], 'ensureDefaults keeps the custom value');
  await thresholdRepository.set(db, user.id, 'food', 1000000);
  food = (await thresholdRepository.list(db, user.id)).find((t) => t.categoryId === 'food')!;
  eq(food.isCustom, false, 'a value equal to the default is shown as default');
  await rejects(thresholdRepository.set(db, user.id, 'food', 0), /greater than zero/);
  await thresholdRepository.set(db, user.id, 'transport', 100);
  await thresholdRepository.restoreDefaults(db, user.id);
  eq((await thresholdRepository.list(db, user.id)).every((t) => !t.isCustom && t.thresholdPaise === t.defaultPaise), true);
});

test('thresholds: warn only for goal categories, strictly above, once per month', async () => {
  const { db, user } = await newUser();
  await categoryPreferenceRepository.replaceAll(db, user.id, [{ categoryId: 'food', monthlyTargetPaise: null }]);
  const base = { subcategoryId: null, paymentMethod: 'upi' as const, source: 'manual' as const, date: TODAY };
  await transactionRepository.create(db, user.id, { ...base, title: 'Dinner', categoryId: 'food', amountPaise: 1000000 });
  await transactionRepository.create(db, user.id, { ...base, title: 'Cabs', categoryId: 'transport', amountPaise: 900000 });
  let d = await financeService.dashboard(db, user.id, TODAY);
  eq(d.thresholdWarnings.length, 0, 'exactly ₹10,000 is not above the threshold; transport is not a goal');
  await transactionRepository.create(db, user.id, { ...base, title: 'Snack', categoryId: 'food', amountPaise: 1 });
  d = await financeService.dashboard(db, user.id, TODAY);
  eq(d.thresholdWarnings.map((w) => [w.categoryId, w.spentPaise, w.thresholdPaise]), [['food', 1000001, 1000000]]);

  const name = (id: string) => id;
  const status = await financeService.goalThresholdStatus(db, user.id, TODAY);
  const spent = new Map(status.map((s) => [s.categoryId as string, s.spentPaise]));
  const limits = new Map(status.map((s) => [s.categoryId as string, s.thresholdPaise]));
  const first = decideCategoryThresholdAlerts('2026-12', ['food'], spent, limits, new Set(), name);
  eq(first.map((a) => a.refKey), ['2026-12:food']);
  eq(decideCategoryThresholdAlerts('2026-12', ['food'], spent, limits, new Set(['2026-12:food']), name).length, 0, 'second crossing in the month is silent');
  eq(decideCategoryThresholdAlerts('2027-01', ['food'], spent, limits, new Set(['2026-12:food']), name).length, 1, 'new month resets');
  eq(decideCategoryThresholdAlerts('2026-12', ['transport'], new Map([['transport', 900000]]), new Map([['transport', 500000]]), new Set(), name).length, 1, 'any goal category above its threshold');
  eq(decideCategoryThresholdAlerts('2026-12', [], spent, limits, new Set(), name).length, 0, 'no goals, no warnings');

  // A custom threshold above current spending clears the warning (recalculated, no repeat).
  await thresholdRepository.set(db, user.id, 'food', 2000000);
  eq((await financeService.dashboard(db, user.id, TODAY)).thresholdWarnings.length, 0);
});

test('migration v3: existing users and data are preserved; old targets become custom thresholds', async () => {
  const db = await memoryDb(false);
  await db.exec(MIGRATIONS[0]);
  await db.exec(MIGRATIONS[1]);
  await db.exec('PRAGMA user_version = 2');
  await db.run(
    `INSERT INTO users (id, username, email, password_hash, password_salt, password_iterations, recovery_hash, recovery_salt, onboarding_completed, created_at, updated_at)
     VALUES (1, 'old', 'old@example.test', 'h', 's', 1000, 'rh', 'rs', 1, '2026-01-01', '2026-01-01')`,
  );
  await db.run(`INSERT INTO user_category_preferences (user_id, category_id, monthly_target_paise, created_at) VALUES (1, 'food', 300000, '2026-01-01'), (1, 'clothing', NULL, '2026-01-01')`);
  await db.run(
    `INSERT INTO transactions (user_id, title, amount_paise, category_id, txn_date, payment_method, source, created_at, updated_at)
     VALUES (1, 'Old lunch', 25000, 'food', '2026-11-30', 'cash', 'manual', '2026-11-30', '2026-11-30')`,
  );
  await runMigrations(db);
  eq((await db.first<{ user_version: number }>('PRAGMA user_version'))!.user_version, MIGRATIONS.length);
  eq((await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM transactions WHERE charges_paise IS NULL'))!.n, 1, 'old expense kept; new column empty');
  const rows = await db.all<{ category_id: string; threshold_paise: number; is_custom: number }>('SELECT category_id, threshold_paise, is_custom FROM category_thresholds WHERE user_id = 1 ORDER BY category_id');
  eq(rows.length, 6);
  eq(rows.find((r) => r.category_id === 'food'), { category_id: 'food', threshold_paise: 300000, is_custom: 1 });
  eq(rows.find((r) => r.category_id === 'transport'), { category_id: 'transport', threshold_paise: 500000, is_custom: 0 });
  eq((await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM users'))!.n, 1, 'user kept');
  eq((await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM user_category_preferences'))!.n, 2, 'goals kept');
  await runMigrations(db);
  eq((await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM category_thresholds'))!.n, 6, 're-running is a no-op');
});

test('receipt draft: merchant memory fixes small OCR misreads; charges are saved', async () => {
  const { db, user } = await newUser();
  eq(matchKnownMerchant('Rominus Pizza Arnd Burger', ['Rominus Pizza And Burger']), 'Rominus Pizza And Burger');
  eq(matchKnownMerchant('Domino Pizza', ['Rominus Pizza And Burger']), null);
  const parsed = realReceipt('rominus_2026-09-10');
  const draft = buildDraft(parsed, [], TODAY, ['Rominus Pizza And Burger']);
  eq([draft.merchant, draft.fields.merchant.confidence], ['Rominus Pizza And Burger', 'high']);
  eq([draft.totalPaise, draft.chargesPaise, draft.discountPaise], [29800, 2000, 50380]);
  const id = await saveDraft(db, user.id, draft);
  const saved = await transactionRepository.getById(db, user.id, id);
  eq([saved!.amountPaise, saved!.chargesPaise, saved!.discountPaise, saved!.subtotalPaise], [29800, 2000, 50380, 78200]);
  eq(await transactionRepository.receiptMerchants(db, user.id), ['Rominus Pizza And Burger']);
  // KOT: nothing to save until the user enters the amount
  const kot = buildDraft(realReceipt('burger_singh_kot_2026-11-02'), [], TODAY);
  eq([kot.totalPaise, kot.merchant, kot.documentKind], [null, '', 'kot']);
  await rejects(saveDraft(db, user.id, kot), /merchant/);
});

test('recurring: create, edit, confirm payment creates expense and advances due date', async () => {
  const { db, user } = await newUser();
  const id = await recurringService.save(db, user.id, null, {
    title: 'Netflix', amountPaise: 64900, kind: 'subscription', frequency: 'monthly', categoryId: 'miscellaneous',
    subcategoryId: null, startDate: '2026-01-31', nextDueDate: '2026-11-30', active: true,
  });
  await recurringService.save(db, user.id, id, {
    title: 'Netflix Premium', amountPaise: 64900, kind: 'subscription', frequency: 'monthly', categoryId: 'miscellaneous',
    subcategoryId: null, startDate: '2026-01-31', nextDueDate: '2026-11-30', active: true,
  });
  const txnId = await recurringService.confirmPayment(db, user.id, id, { paidDate: TODAY, paymentMethod: 'card' });
  const rec = await recurringRepository.getById(db, user.id, id);
  eq([rec!.title, rec!.nextDueDate, rec!.lastPaidDate], ['Netflix Premium', '2026-12-31', TODAY]);
  const txn = await transactionRepository.getById(db, user.id, txnId);
  eq([txn!.source, txn!.amountPaise, txn!.recurringPaymentId, txn!.date], ['recurring', 64900, id, TODAY]);
  await recurringService.remove(db, user.id, id);
  eq((await recurringRepository.list(db, user.id)).length, 0);
  eq((await transactionRepository.getById(db, user.id, txnId))!.recurringPaymentId, null, 'history kept');
});

test('demo data: loads once, is labelled, and can be reset', async () => {
  const { db, user } = await newUser();
  const n = await demoDataService.load(db, user.id, TODAY);
  ok(n >= 15 && n <= 20, `loaded ${n}`);
  await rejects(demoDataService.load(db, user.id, TODAY), /already loaded/);
  eq(await transactionRepository.count(db, user.id, 'sample'), n);
  await transactionRepository.create(db, user.id, { title: 'Mine', amountPaise: 100, categoryId: 'food', subcategoryId: null, paymentMethod: 'cash', source: 'manual', date: TODAY });
  await demoDataService.reset(db, user.id);
  eq(await transactionRepository.count(db, user.id), 1, 'only sample rows removed');
});

test('account: logout keeps data, delete removes everything', async () => {
  const { db, user } = await newUser();
  await transactionRepository.create(db, user.id, { title: 'Mine', amountPaise: 100, categoryId: 'food', subcategoryId: null, paymentMethod: 'cash', source: 'manual', date: TODAY });
  await authService.changeUsername(db, user.id, 'Asha K');
  await authService.changePassword(db, user.id, 'secret123', 'better456', 'better456');
  await authService.logIn(db, { email: 'asha@example.com', password: 'better456' });
  await rejects(authService.deleteAccount(db, user.id, 'nope'), /Incorrect/);
  await authService.deleteAccount(db, user.id, 'better456');
  eq(await transactionRepository.count(db, user.id), 0);
  eq(await userRepository.getById(db, user.id), null);
});

run();

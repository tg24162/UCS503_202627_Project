import { eq, memoryDb, ok, rejects, run, test } from './harness';
import * as R from './fixtures/receipts';
import { formatINR, parseAmountToPaise, percentChange, allocateProportionally } from '../src/utils/money';
import { addMonthsClamped, startOfWeek } from '../src/utils/dates';
import { advanceDueDate, firstDueOnOrAfter } from '../src/services/recurrence';
import { parseReceipt } from '../src/ocr/receiptParser';
import { buildRows } from '../src/ocr/rowBuilder';
import type { OcrLine } from '../src/ocr/types';
import { categorizeItem, categorizeTitle } from '../src/services/categorization/categorizer';
import { AuthError, authService } from '../src/services/authService';
import { defaultIterations, hashSecret, pbkdf2Hex, setNativePbkdf2 } from '../src/services/passwordHasher';

const bytesToHexStr = (s: string) => Buffer.from(s, 'utf8').toString('hex');
import { userRepository, preferencesRepository } from '../src/repositories/userRepository';
import { budgetRepository, categoryPreferenceRepository } from '../src/repositories/budgetRepository';
import { transactionRepository } from '../src/repositories/transactionRepository';
import { recurringRepository } from '../src/repositories/recurringRepository';
import { mappingRepository } from '../src/repositories/mappingRepository';
import { financeService, budgetStateFor, compareDays } from '../src/services/financeService';
import { buildDraft, saveDraft } from '../src/services/receiptService';
import { recurringService } from '../src/services/recurringService';
import { demoDataService } from '../src/services/demoDataService';
import { decideBudgetAlerts } from '../src/services/budgetAlerts';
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
  eq(r.items[0], { name: 'Amul Taaza Milk 500ml', quantity: 2, unitPricePaise: 2700, amountPaise: 5400, sourceText: R.SUPERMARKET[7] });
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

test('receipt: missing total falls back to item sum with a warning', () => {
  const r = parseReceipt(R.KIRANA_NO_TOTAL, TODAY);
  eq(r.items.map((i) => i.amountPaise), [9000, 14500, 4500, 8400]);
  eq(r.items[3].quantity, 12);
  eq(r.totalPaise, 36400);
  eq(r.totalSource, 'items_sum');
  ok(r.notes.some((n) => /calculated/.test(n)));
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
  await rejects(authService.signUp(db, { username: 'ASHA', email: 'x@y.com', password: 'secret123', confirmPassword: 'secret123' }), /taken/);
  await rejects(authService.signUp(db, { username: 'other', email: 'asha@example.com', password: 'secret123', confirmPassword: 'secret123' }), /already exists/);
  await rejects(authService.signUp(db, { username: 'bob', email: 'bob@x.com', password: 'short', confirmPassword: 'short' }), /at least 8/);
  await rejects(authService.signUp(db, { username: 'bob', email: 'bob@x.com', password: 'secret123', confirmPassword: 'secret124' }), /do not match/);
  const u = await authService.logIn(db, { username: 'asha', email: 'asha@example.com', password: 'secret123' });
  eq(u.id, user.id);
  await rejects(authService.logIn(db, { username: 'asha', email: 'asha@example.com', password: 'wrong123' }), /Incorrect password/);
  await rejects(authService.logIn(db, { username: 'asha', email: 'other@example.com', password: 'secret123' }), /does not match/);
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
    .signUp(db, { username: 'x', email: 'bad', password: 'short', confirmPassword: 'other' })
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
  await authService.logIn(db, { username: 'asha', email: 'asha@example.com', password: 'newpass123' });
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
  const again = await authService.logIn(db, { username: 'asha', email: 'asha@example.com', password: 'secret123' });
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
  const sav = await financeService.savingsOpportunities(db, user.id, TODAY);
  eq(sav.map((s) => [s.categoryId, s.basis, s.potentialPaise]), [['clothing', 'ten_percent', 0], ['food', 'target', 100000]]);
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
  await authService.changeUsername(db, user.id, 'asha_k');
  await authService.changePassword(db, user.id, 'secret123', 'better456', 'better456');
  await authService.logIn(db, { username: 'asha_k', email: 'asha@example.com', password: 'better456' });
  await rejects(authService.deleteAccount(db, user.id, 'nope'), /Incorrect/);
  await authService.deleteAccount(db, user.id, 'better456');
  eq(await transactionRepository.count(db, user.id), 0);
  eq(await userRepository.getById(db, user.id), null);
});

run();

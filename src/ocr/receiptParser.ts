import { isValidDateKey, todayKey, addDays, type DateKey } from '../utils/dates';
import type { ParsedItem, ParsedReceipt, TotalSource } from './types';

/**
 * Rule-based receipt parser working on visual rows (see rowBuilder.ts).
 *
 * The central difficulty is that a receipt contains many numbers: item prices,
 * quantities, rates, HSN codes, GST percentages, subtotal, taxes, discounts, the
 * final payable amount, cash tendered and change. Each row is therefore first
 * CLASSIFIED from its words (grand total / subtotal / tax / discount / tender /
 * noise / item), and amounts are interpreted according to that class:
 *   - "Sub Total", "Taxable Amount"   → subtotal, never the final total
 *   - "CGST 2.5% 4.52"                → tax 4.52 (percentages are ignored)
 *   - "Discount", "Less"              → discount (never counted as spending)
 *   - "You saved ₹50"                 → informational only (MRP savings)
 *   - "Cash 500 / Change 80"          → tender rows, ignored for totals
 *   - "Grand Total", "Net Payable"    → strongest evidence for the final amount
 * Item rows are rows before the first total row with a name and trailing numbers;
 * quantity/rate/amount are disambiguated by checking qty × rate ≈ amount.
 */

// ---------- number tokens ----------

interface Num {
  paise: number; // value × 100 (for 3-decimal weights this is still value×100, rounded)
  value: number; // float value, used only for quantity arithmetic, never for money totals
  decimals: number;
  digits: number;
  isPercent: boolean;
  negative: boolean;
}

function fixOcrDigits(tok: string): string {
  // "1O0.00" → "100.00", "l5" → "15" – only when the token is mostly digits.
  if (!/\d/.test(tok) || !/^[\dOoIl|,.]+$/.test(tok)) return tok;
  const digits = (tok.match(/\d/g) ?? []).length;
  if (digits / tok.replace(/[,.]/g, '').length < 0.6) return tok;
  return tok.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1');
}

export function parseNumberToken(raw: string): Num | null {
  let t = raw.trim();
  let negative = false;
  let isPercent = false;
  if (/^\(.*\)$/.test(t)) { negative = true; t = t.slice(1, -1); }
  t = t.replace(/^(₹|rs\.?|inr|rs:)/i, '');
  t = t.replace(/(\/-|\/=|[:;)\],*]|-)+$/, '');
  if (t.startsWith('-')) { negative = true; t = t.slice(1); }
  t = t.replace(/^[(:@=₹]+/, '');
  if (t.endsWith('%')) { isPercent = true; t = t.slice(0, -1); }
  t = fixOcrDigits(t);
  if (!t) return null;

  let intPart: string;
  let frac = '';
  if (/^\d{1,3}(,\d{2,3})+(\.\d{1,2})?$/.test(t)) {
    const [a, b = ''] = t.split('.');
    intPart = a.replace(/,/g, '');
    frac = b;
  } else if (/^\d+\.\d{1,3}$/.test(t)) {
    [intPart, frac] = t.split('.');
  } else if (/^\d+,\d{2}$/.test(t)) {
    // European-style decimal comma that OCR sometimes produces: "45,00"
    [intPart, frac] = t.split(',');
  } else if (/^\d+$/.test(t)) {
    intPart = t;
  } else {
    return null;
  }
  if (intPart.length > 9) return null;
  const decimals = frac.length;
  const value = parseFloat(`${intPart}.${frac || '0'}`);
  const paise = parseInt(intPart, 10) * 100 + (decimals ? Math.round(parseInt(frac.padEnd(3, '0').slice(0, 3), 10) / 10) : 0);
  return { paise, value, decimals, digits: intPart.length, isPercent, negative };
}

/** A token that plausibly is a rupee amount (not a code, phone number or weight). */
function isMoney(n: Num): boolean {
  if (n.isPercent) return false;
  if (n.decimals === 3) return false;
  if (n.decimals === 0 && n.digits > 6) return false;
  return true;
}

// ---------- row classification ----------

type Kind =
  | 'header' | 'total_strong' | 'total_medium' | 'total_weak' | 'subtotal' | 'tax' | 'tax_total' | 'charge'
  | 'discount' | 'savings_info' | 'roundoff' | 'tender' | 'count' | 'noise' | 'other';

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9%.]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
const has = (n: string, re: RegExp) => re.test(n);

const RE = {
  roundoff: /\b(round(ed|ing)? ?off|roundoff|rnd ?off|rounding|round ?amt)\b/,
  subtotal: /\b(sub ?total|sub tot|gross (amount|amt|total|value)|taxable (amount|amt|value)|item ?total|total mrp|basic (amount|amt)|amount before tax|total before tax|total value of goods)\b/,
  count: /\b(total (qty|quantity|items?|item count|nos?|pcs|units|no of items)|no\.? ?of items|items? count|qty total|total item)\b/,
  savingsInfo: /\b(you (have )?sav(ed|e|ing)|your savings?|total savings?|saved rs|savings on mrp|mrp savings)\b/,
  discountTotal: /\b(total (discount|disc))\b/,
  taxTotal: /\b(total (tax|gst)|tax total|gst total|total tax amount|tax amount|total gst amount)\b/,
  strong: /\b(grand ?total|g\.? ?total|gr\.? ?total|net (payable|amount|amt|total|bill|value|pay|amount payable)|(amount|amt|total) payable|payable( amount| amt)?|bill (amount|amt|total|value)|total (amount|amt|due|value|bill|rs|inr|payable)|amount due|balance due|due amount|to pay|invoice (total|amount|value)|nett? total|final (amount|total|bill))\b/,
  medium: /\b((amount|amt|total) paid|paid amount|net)\b/,
  weak: /\b(total|ttl|tot|amount|amt)\b/,
  taxNoise: /\b(gstin|gst ?(no|number|reg|in|registration)|tax invoice|taxable invoice|gst invoice|uin)\b/,
  tax: /\b((c|s|i|ut) ?gst|gst|vat|tax|cess|service tax)\b/,
  charge: /\b((service|delivery|packing|packaging|convenience|platform|handling|container|carry ?bag) ?(charges?|fees?|chg|chrg)|service charge|tip|carry bag)\b/,
  discount: /\b(discount|disc|coupon|promo|offer|less|deduction|cash ?back|voucher|loyalty)\b/,
  tender: /\b(cash (tendered|received|paid|tender)|tendered|tender|received|change( due)?|balance|refund|card (payment|paid|no)|upi|paytm|gpay|google pay|phonepe|phone pe|bhim|visa|mastercard|master card|rupay|amex|paid (by|via|through)|mode of payment|payment mode|payment|cash)\b/,
  noise: /\b(gstin|fssai|cin|pan (no|:)|tin (no|:)|phone|ph|mob|mobile|tel|contact|email|e ?mail|www|http|https|com|invoice|inv|bill ?no|bill ?#|receipt|rcpt|order ?(no|id)|token|table ?(no|:|#)|tbl|cashier|counter|pos|terminal|till|date|dt|time|thank|thanks|visit|welcome|customer|cust|kot|waiter|steward|captain|pax|cover|guest|hsn|sac|sl ?no|s ?no|sr ?no|state ?code|place of supply|eoe|e o e|terms|conditions|goods once sold|no exchange|no return|powered by|software|operator|shift|cashmemo|cash memo|bill of supply|duplicate|original|copy|trn|txn|transaction id|ref no|approval|batch|auth code|merchant id|mid|tid|vpa|rate|volume|vol|density|nozzle|dispenser|vehicle|veh|preset|fip|dl ?no|d ?l ?no)\b/,
  header: /\b(item|items|particulars|description|desc|product|products|name)\b/,
  headerQty: /\b(qty|quantity|qnty|nos)\b/,
  headerRate: /\b(rate|price|mrp|unit|u ?price|sp)\b/,
  headerAmt: /\b(amount|amt|value|total|net)\b/,
};

function letterCount(s: string) {
  return (s.match(/[A-Za-z]/g) ?? []).length;
}

function classify(row: string, nums: Num[]): Kind {
  const n = norm(row);
  const money = nums.filter(isMoney);
  const headerHits = [RE.header, RE.headerQty, RE.headerRate, RE.headerAmt].filter((r) => has(n, r)).length;
  if (headerHits >= 2 && money.length === 0) return 'header';
  if (has(n, RE.roundoff)) return 'roundoff';
  if (has(n, RE.count)) return 'count';
  if (has(n, RE.savingsInfo)) return 'savings_info';
  if (has(n, RE.discountTotal)) return 'discount';
  if (has(n, RE.subtotal)) return 'subtotal';
  if (has(n, RE.taxTotal)) return 'tax_total';
  if (has(n, RE.strong)) return 'total_strong';
  if (has(n, RE.taxNoise)) return 'noise';
  if (has(n, RE.tax) && !has(n, /\b(incl|inclusive|included)\b/)) return 'tax';
  if (has(n, RE.charge)) return 'charge';
  if (has(n, RE.discount)) return 'discount';
  if (has(n, RE.medium) && money.length) return 'total_medium';
  if (has(n, /\b(total|ttl)\b/)) return 'total_weak';
  if (has(n, RE.tender)) return 'tender';
  if (has(n, RE.noise)) return 'noise';
  // "Amount" / "Amt" alone with a value and few other words is a weak total label.
  if (has(n, /^ (amount|amt|amount rs|amt rs|rs) /) && money.length) return 'total_weak';
  return 'other';
}

// ---------- tokenising rows ----------

const SKIP_BETWEEN_NUMBERS = new Set(['x', '@', 'nos', 'no', 'pcs', 'pc', 'kg', 'kgs', 'qty', 'each', 'ea', 'rs', 'rs.', '₹', 'inr', '*', 'X', 'Nos', 'NOS', 'PCS', 'KG']);

interface RowInfo {
  index: number;
  text: string;
  nums: Num[]; // all numeric tokens, in order
  trailing: Num[]; // numeric tokens at the end of the row (after the name)
  name: string; // the non-numeric leading part
  kind: Kind;
}

function prepareRow(text: string, index: number): RowInfo {
  // Join numbers that OCR split around the decimal point: "45 .00" / "45. 00"
  const cleaned = text.replace(/(\d)\s?([.,])\s(\d{2})(?!\d)/g, '$1$2$3').replace(/(\d)\s([.,]\d{2})(?!\d)/g, '$1$2');
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  const parsed = tokens.map((t) => parseNumberToken(t));
  const nums = parsed.filter((p): p is Num => !!p);

  // Walk from the end collecting numbers (skipping unit words like "x", "nos", "kg").
  let i = tokens.length - 1;
  const trailing: Num[] = [];
  while (i >= 0) {
    const p = parsed[i];
    if (p) { trailing.unshift(p); i--; continue; }
    if (SKIP_BETWEEN_NUMBERS.has(tokens[i]) || SKIP_BETWEEN_NUMBERS.has(tokens[i].toLowerCase())) { i--; continue; }
    // "2x" / "x2" style quantity glued to a letter
    const glued = tokens[i].match(/^(?:x(\d{1,3})|(\d{1,3})x)$/i);
    if (glued) { trailing.unshift(parseNumberToken(glued[1] ?? glued[2])!); i--; continue; }
    break;
  }
  let nameTokens = tokens.slice(0, i + 1);
  // Strip a leading serial number ("1", "01.", "1)") and HSN-like codes inside the name.
  if (nameTokens.length > 1 && /^\d{1,3}[.)]?$/.test(nameTokens[0])) nameTokens = nameTokens.slice(1);
  nameTokens = nameTokens.filter((t) => !/^\d{6,8}$/.test(t));
  const name = nameTokens.join(' ').replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9)%]+$/g, '').trim();

  // HSN codes (4-8 digit integers) at the start of the trailing group are not prices.
  while (trailing.length > 1 && trailing[0].decimals === 0 && trailing[0].digits >= 4 && !trailing[0].isPercent) trailing.shift();

  return { index, text, nums, trailing: trailing.filter((t) => !t.isPercent), name, kind: classify(text, nums) };
}

// ---------- items ----------

const approxEq = (a: number, b: number) => Math.abs(a - b) <= Math.max(100, Math.round(b * 0.01)); // ₹1 or 1%

function interpretItem(name: string, nums: Num[], sourceText: string): ParsedItem | null {
  if (letterCount(name) < 2 || !/[A-Za-z]{2,}/.test(name)) return null;
  if (!nums.length) return null;
  const last = nums[nums.length - 1];
  if (!isMoney(last) || last.negative) return null;
  const amount = last.paise;
  if (amount <= 0 || amount > 50_000_000) return null;
  // Printed item prices almost always carry paise; a bare 5+ digit integer is far more
  // likely to be a pincode, code or phone fragment than a price.
  if (last.decimals === 0 && last.digits >= 5) return null;

  let quantity: number | null = null;
  let unitPrice: number | null = null;
  const prev = nums.slice(0, -1);

  // Look for qty × rate = amount among the preceding numbers.
  outer: for (let i = 0; i < prev.length; i++) {
    for (let j = 0; j < prev.length; j++) {
      if (i === j) continue;
      const q = prev[i];
      const r = prev[j];
      if (q.value <= 0 || q.value > 999 || !isMoney(r) && r.decimals !== 3) continue;
      if (approxEq(Math.round(q.value * r.paise), amount) && (q.decimals === 0 || q.decimals === 3 || q.value < r.value)) {
        quantity = q.value;
        unitPrice = r.paise;
        break outer;
      }
    }
  }
  if (quantity === null && prev.length >= 1) {
    const x = prev[prev.length - 1];
    if (x.paise === amount) {
      quantity = 1;
      unitPrice = amount;
    } else if (x.decimals === 2 && x.paise > 0 && amount % x.paise === 0 && amount / x.paise >= 2 && amount / x.paise <= 99) {
      // "Milk 68.00 204.00" with the quantity column missed by OCR: the amount is an
      // exact multiple of the rate, so the quantity is implied.
      quantity = amount / x.paise;
      unitPrice = x.paise;
    } else if (x.decimals === 3 && x.value > 0 && x.value < 100) {
      quantity = x.value; // weight in kg
      unitPrice = Math.round(amount / x.value);
    } else if (x.decimals === 0 && x.value >= 1 && x.value <= 50 && amount >= x.value * 100) {
      quantity = x.value;
      unitPrice = Math.round(amount / x.value);
    } else if (prev.length >= 2 && prev[0].decimals === 0 && prev[0].value >= 1 && prev[0].value <= 50) {
      quantity = prev[0].value;
    }
  }
  return {
    name: tidyName(name),
    quantity,
    unitPricePaise: unitPrice,
    amountPaise: amount,
    sourceText,
  };
}

function tidyName(name: string): string {
  const s = name.replace(/\s+/g, ' ').replace(/^[-*.:#]+/, '').trim();
  // ALL-CAPS receipts read better in title case; keep short acronyms (KFC, HP, UPI).
  if (s === s.toUpperCase() && /[A-Z]{3,}/.test(s)) {
    return s
      .split(' ')
      .map((w) => (w.length <= 3 && /^[A-Z]+$/.test(w) ? w : w.charAt(0) + w.slice(1).toLowerCase()))
      .join(' ');
  }
  return s;
}

// ---------- merchant / date / time ----------

const ADDRESS_RE = /\b(road|rd|street|st|marg|nagar|colony|sector|sec|phase|floor|flr|shop no|shop|plot|near|opp|opposite|behind|main|cross|layout|block|building|bldg|complex|tower|pin|pincode|district|dist|lane|chowk|bazar|market|highway|nh|village|taluk|tehsil|po|ps|state|india)\b/;
const GENERIC_TITLE_RE = /\b(tax invoice|retail invoice|invoice|cash memo|cashmemo|bill of supply|receipt|estimate|duplicate|original|customer copy|bill|cash bill|sales bill|token|order)\b/;

function merchantFrom(rows: RowInfo[], limit: number): string | null {
  let best: { name: string; score: number } | null = null;
  const end = Math.min(rows.length, Math.max(limit, 1), 8);
  for (let i = 0; i < end; i++) {
    let text = rows[i].text.trim();
    const welcome = text.match(/^welcome\s+to\s+(.+)$/i);
    if (welcome) text = welcome[1];
    const n = norm(text);
    const letters = letterCount(text);
    const digits = (text.match(/\d/g) ?? []).length;
    if (letters < 3 || digits > letters * 0.4) continue;
    if (/\b\d{6}\b/.test(text)) continue; // pincode → address line
    if (rows[i].kind !== 'other' && rows[i].kind !== 'header' && !welcome) continue;
    if (ADDRESS_RE.test(n) || RE.noise.test(n) || RE.taxNoise.test(n)) continue;
    if (GENERIC_TITLE_RE.test(n) && letters < 20) continue;
    if (text.length > 48) continue;
    const upperRatio = (text.match(/[A-Z]/g) ?? []).length / letters;
    const score = 10 - i * 1.5 + (upperRatio > 0.7 ? 2 : 0) + (letters >= 4 ? 1 : 0);
    if (!best || score > best.score) best = { name: text, score };
  }
  return best ? tidyName(best.name.replace(/[*#=_~]+/g, ' ').replace(/\s+/g, ' ').trim()) : null;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function mkDate(y: number, m: number, d: number): DateKey | null {
  if (y < 100) y += 2000;
  const key = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return isValidDateKey(key) ? key : null;
}

/** Finds a plausible transaction date; Indian receipts use day-first order. */
export function extractDate(rows: string[], today: DateKey = todayKey()): DateKey | null {
  const earliest = addDays(today, -366 * 3);
  const latest = addDays(today, 1);
  const candidates: { key: DateKey; labelled: boolean }[] = [];
  for (const row of rows) {
    const labelled = /\b(date|dt|dated|bill dt|inv dt)\b/i.test(row);
    let m: RegExpExecArray | null;
    const dmy = /\b(\d{1,2})\s?[/\-.]\s?(\d{1,2})\s?[/\-.]\s?(\d{4}|\d{2})\b/g;
    while ((m = dmy.exec(row))) {
      const d = +m[1], mo = +m[2], y = +m[3];
      const key = mkDate(y, mo, d) ?? (d <= 12 && mo > 12 ? mkDate(y, d, mo) : null);
      if (key) candidates.push({ key, labelled });
    }
    const ymd = /\b(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})\b/g;
    while ((m = ymd.exec(row))) {
      const key = mkDate(+m[1], +m[2], +m[3]);
      if (key) candidates.push({ key, labelled });
    }
    const dMonY = /\b(\d{1,2})(?:st|nd|rd|th)?[\s\-/.,]*(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*[\s\-/.,']*(\d{4}|\d{2})\b/gi;
    while ((m = dMonY.exec(row))) {
      const key = mkDate(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
      if (key) candidates.push({ key, labelled });
    }
    const monDY = /\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*[\s\-/.]*(\d{1,2})(?:st|nd|rd|th)?[\s,\-/.']*(\d{4})\b/gi;
    while ((m = monDY.exec(row))) {
      const key = mkDate(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
      if (key) candidates.push({ key, labelled });
    }
  }
  const plausible = candidates.filter((c) => c.key >= earliest && c.key <= latest);
  return (plausible.find((c) => c.labelled) ?? plausible[0])?.key ?? null;
}

export function extractTime(rows: string[]): string | null {
  for (const row of rows) {
    const labelled = /\b(time|tm)\b/i.test(row) || /\b(am|pm)\b/i.test(row);
    const re = labelled ? /\b(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*(am|pm)?\b/i : /\b(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?\b/i;
    const m = row.match(re);
    if (!m) continue;
    let h = +m[1];
    const min = +m[2];
    const ap = m[4]?.toLowerCase();
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    if (h > 23 || min > 59) continue;
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  }
  return null;
}

// ---------- main ----------

function lastMoney(nums: Num[]): Num | null {
  const m = nums.filter(isMoney);
  return m.length ? m[m.length - 1] : null;
}

export function parseReceipt(rowTexts: string[], today: DateKey = todayKey()): ParsedReceipt {
  const rows = rowTexts.map((t, i) => prepareRow(t, i));
  const notes: string[] = [];

  // Amounts for label rows; a label with no number may have its value on the next row.
  const amountOf = new Map<number, Num>();
  for (const r of rows) {
    if (['other', 'noise', 'header', 'count', 'tender'].includes(r.kind)) continue;
    const v = lastMoney(r.nums);
    if (v) {
      amountOf.set(r.index, v);
    } else if (r.kind.startsWith('total') || r.kind === 'subtotal') {
      const next = rows[r.index + 1];
      if (next && letterCount(next.text) < 2) {
        const nv = lastMoney(next.nums);
        if (nv) amountOf.set(r.index, nv);
      }
    }
  }

  const totalRows = rows.filter((r) => r.kind.startsWith('total') && amountOf.has(r.index));
  const firstSummaryIdx = rows.find((r) => (r.kind.startsWith('total') || r.kind === 'subtotal') && amountOf.has(r.index))?.index ?? rows.length;

  // ---- items ----
  const headerIdx = rows.findIndex((r) => r.kind === 'header');
  const items: ParsedItem[] = [];
  let pendingName: RowInfo | null = null;
  for (const r of rows) {
    if (r.index >= firstSummaryIdx) break;
    if (headerIdx >= 0 && r.index <= headerIdx) continue;
    if (r.kind !== 'other') {
      pendingName = null;
      continue;
    }
    // Without a column header, skip address lines in the store header block.
    if (headerIdx < 0 && !items.length && (ADDRESS_RE.test(norm(r.text)) || /\b\d{6}\b/.test(r.text))) continue;
    const nameLetters = letterCount(r.name);
    if (nameLetters >= 2 && r.trailing.length) {
      const it = interpretItem(r.name, r.trailing, r.text);
      if (it) items.push(it);
      pendingName = null;
    } else if (nameLetters >= 3 && !r.trailing.length) {
      pendingName = r; // multi-line item: name now, numbers on the next row
    } else if (pendingName && letterCount(r.text.replace(/\b(x|nos|pcs|kg|qty)\b/gi, '')) < 2 && r.trailing.length) {
      const it = interpretItem(pendingName.name, r.trailing, `${pendingName.text} / ${r.text}`);
      if (it) items.push(it);
      pendingName = null;
    }
  }

  // ---- summary values ----
  const sumKind = (kinds: Kind[], range?: (i: number) => boolean) =>
    rows
      .filter((r) => kinds.includes(r.kind) && amountOf.has(r.index) && (!range || range(r.index)))
      .reduce((s, r) => s + amountOf.get(r.index)!.paise, 0);

  // Choose the final total.
  let total: number | null = null;
  let totalSource: TotalSource = 'none';
  let totalIdx = -1;
  const strong = totalRows.filter((r) => r.kind === 'total_strong');
  const medium = totalRows.filter((r) => r.kind === 'total_medium');
  const weak = totalRows.filter((r) => r.kind === 'total_weak');
  let chosen = strong[strong.length - 1] ?? medium[medium.length - 1] ?? weak[weak.length - 1] ?? null;
  if (chosen) {
    // A later, larger total that follows tax/charge rows supersedes a pre-tax "net amount".
    const later = totalRows.filter(
      (r) =>
        r.index > chosen!.index &&
        amountOf.get(r.index)!.paise > amountOf.get(chosen!.index)!.paise &&
        rows.some((x) => (x.kind === 'tax' || x.kind === 'charge' || x.kind === 'tax_total') && x.index > chosen!.index && x.index < r.index),
    );
    if (later.length) chosen = later[later.length - 1];
    total = amountOf.get(chosen.index)!.paise;
    totalIdx = chosen.index;
    totalSource = 'labelled';
  }

  const before = (i: number) => totalIdx < 0 || i < totalIdx;
  const subtotalRow = rows.filter((r) => r.kind === 'subtotal' && amountOf.has(r.index) && before(r.index)).pop();
  const subtotal = subtotalRow ? amountOf.get(subtotalRow.index)!.paise : null;

  // Taxes: prefer rows before the total; if none, use a GST summary printed after it.
  const taxTotalRow = rows.find((r) => r.kind === 'tax_total' && amountOf.has(r.index));
  let tax = sumKind(['tax'], before);
  if (!tax && totalIdx >= 0) tax = sumKind(['tax'], (i) => i > totalIdx);
  if (taxTotalRow && (!tax || Math.abs(amountOf.get(taxTotalRow.index)!.paise - tax) > 100)) {
    tax = amountOf.get(taxTotalRow.index)!.paise;
  }
  const charges = sumKind(['charge'], before);
  const discount = rows
    .filter((r) => r.kind === 'discount' && amountOf.has(r.index) && before(r.index))
    .reduce((s, r) => s + amountOf.get(r.index)!.paise, 0);
  const roundRow = rows.find((r) => r.kind === 'roundoff' && amountOf.has(r.index) && before(r.index));
  const roundOff = roundRow ? amountOf.get(roundRow.index)!.paise * (amountOf.get(roundRow.index)!.negative || /-\s*\d/.test(roundRow.text) ? -1 : 1) : 0;

  const itemsSum = items.reduce((s, i) => s + i.amountPaise, 0);

  if (total === null) {
    const base = subtotal ?? (itemsSum > 0 ? itemsSum : null);
    if (base !== null) {
      total = base + tax + charges - discount + roundOff;
      totalSource = subtotal !== null || tax || charges || discount ? 'computed' : 'items_sum';
      notes.push('No "Total" line was recognised, so the total was calculated from the other values. Please verify it.');
    } else {
      const candidates = rows
        .filter((r) => r.kind === 'other' || r.kind === 'total_weak')
        .flatMap((r) => r.nums.filter((n) => isMoney(n) && n.decimals > 0).map((n) => n.paise));
      if (candidates.length) {
        total = Math.max(...candidates);
        totalSource = 'largest_amount';
        notes.push('The total could not be identified with confidence; the largest amount on the receipt was used. Please verify it.');
      }
    }
  }

  if (total !== null && total <= 0) {
    total = null;
    totalSource = 'none';
  }
  if (total === null) notes.push('No payable total was found. Enter the total manually.');
  if (total !== null && items.length && Math.max(...items.map((i) => i.amountPaise)) > total * 1.05) {
    notes.push('Some item amounts are larger than the total; one of them may be misread.');
  }
  if (total !== null && itemsSum > 0 && totalSource === 'labelled') {
    const expected = (subtotal ?? itemsSum) + tax + charges - discount + roundOff;
    if (!approxEq(expected, total) && !approxEq(itemsSum, total)) {
      notes.push('The item amounts do not add up to the total. Some items may be missing or misread.');
    }
  }
  if (!items.length) notes.push('No individual items were recognised. You can add them manually.');

  return {
    merchant: merchantFrom(rows, headerIdx >= 0 ? headerIdx : firstSummaryIdx),
    date: extractDate(rowTexts, today),
    time: extractTime(rowTexts),
    items,
    subtotalPaise: subtotal,
    taxPaise: tax || null,
    discountPaise: discount || null,
    chargesPaise: charges || null,
    roundOffPaise: roundOff || null,
    totalPaise: total,
    totalSource,
    paymentMethod: extractPaymentMethod(rowTexts),
    notes,
    rows: rowTexts,
  };
}

/**
 * Reads how the bill was paid from tender lines such as "Cash Tendered 600.00",
 * "Paid via UPI" or "Card No XXXX1234". Returns null when nothing (or something
 * contradictory) is printed; "cash memo"/"cash bill" titles and "cashback" are ignored.
 */
export function extractPaymentMethod(rows: string[]): ParsedReceipt['paymentMethod'] {
  const found = new Set<NonNullable<ParsedReceipt['paymentMethod']>>();
  for (const row of rows) {
    const n = row.toLowerCase().replace(/\bcash ?(memo|bill|back)\b/g, ' ');
    if (/\b(upi|gpay|g pay|google pay|phonepe|phone pe|paytm|bhim|vpa)\b/.test(n)) found.add('upi');
    if (/\b(card|visa|mastercard|master card|rupay|amex|maestro|debit|credit)\b/.test(n) && !/\b(loyalty|member(ship)?) card\b/.test(n)) found.add('card');
    if (/\b(neft|imps|rtgs|bank transfer)\b/.test(n)) found.add('bank_transfer');
    if (/\bcash\b/.test(n)) found.add('cash');
  }
  return found.size === 1 ? [...found][0] : null;
}

import { isValidDateKey, todayKey, addDays, type DateKey } from '../utils/dates';
import type { Confidence, FieldEvidence, ParsedItem, ParsedReceipt, ReceiptField, TotalSource } from './types';

/**
 * Deterministic, rule-based receipt parser working on visual rows (see rowBuilder.ts).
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
 *
 * Every important value gets a confidence (see FieldEvidence). Values are only
 * auto-filled when they were read from a label or inferred from labelled values;
 * a total is never guessed from "the largest number" or from the items alone,
 * because an empty field is better than a wrong amount in someone's expenses.
 * Cross-checks (subtotal ± taxes/charges/discount = total, items = subtotal,
 * amount paid = total) raise confidence to "high".
 */

// ---------- number tokens ----------

interface Num {
  paise: number; // value × 100 (for 3-decimal weights this is still value×100, rounded)
  value: number; // float value, used only for quantity arithmetic, never for money totals
  decimals: number;
  digits: number;
  isPercent: boolean;
  negative: boolean;
  /** decimal separator was reconstructed ("80-00", "259 00") */
  repaired: boolean;
  /** integer written with a leading zero ("0950") – an id/code, never money */
  leadingZero: boolean;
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
  let repaired = false;
  if (/^\(.*\)$/.test(t)) { negative = true; t = t.slice(1, -1); }
  t = t.replace(/^(₹|rs\.?|inr|rs:)/i, '');
  // Thermal printers / OCR sometimes turn the decimal point into a hyphen: "80-00".
  if (/^\d{1,6}-\d{2}$/.test(t)) { t = t.replace('-', '.'); repaired = true; }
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
  const leadingZero = decimals === 0 && intPart.length > 1 && intPart.startsWith('0');
  return { paise, value, decimals, digits: intPart.length, isPercent, negative, repaired, leadingZero };
}

/** A token that plausibly is a rupee amount (not a code, phone number or weight). */
function isMoney(n: Num): boolean {
  if (n.isPercent || n.leadingZero) return false;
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

/** Label misreads seen on real thermal receipts ("Tota1", "SUR TOT", "CEST", "R. Off", "Pkg/del"). */
function fixLabelTypos(n: string): string {
  return n
    .replace(/\bt[o0]ta[l1i]\b/g, 'total')
    .replace(/\bsu[br] ?t[o0]t(al)?\b/g, 'subtotal')
    .replace(/\bc[e3]st\b/g, 'cgst')
    .replace(/\bs[b8]st\b/g, 'sgst')
    .replace(/\br\.? ?off\b/g, 'round off')
    .replace(/\b(pkg|pkng|pack)( (del|dlv))?\b/g, 'packing')
    .replace(/\bdisc[o0]unt\b/g, 'discount');
}
const labelNorm = (s: string) => fixLabelTypos(norm(s));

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
  tender: /\b(cash (tendered|received|paid|tender)|tendered|tender|received|change( due)?|balance|refund|card (payment|paid|no)|upi|paytm|gpay|google pay|phonepe|phone pe|bhim|visa|mastercard|master card|rupay|amex|paid (by|via|through)|mode of payment|payment mode|payment|cash|zomato|swiggy|online paid|paid online|wallet)\b/,
  noise: /\b(gstin|fssai|cin|pan (no|:)|tin (no|:)|phone|ph|mob|mobile|tel|contact|email|e ?mail|www|http|https|com|invoice|inv|bill ?no|bill ?#|receipt|rcpt|order ?(no|id)|token|table ?(no|:|#)|tbl|cashier|counter|pos|terminal|till|date|dt|time|thank|thanks|visit|welcome|customer|cust|kot|waiter|steward|captain|pax|cover|guest|hsn|sac|sl ?no|s ?no|sr ?no|state ?code|place of supply|eoe|e o e|terms|conditions|goods once sold|no exchange|no return|powered by|software|operator|shift|cashmemo|cash memo|bill of supply|duplicate|original|copy|trn|txn|transaction id|ref no|approval|batch|auth code|merchant id|mid|tid|vpa|rate|volume|vol|density|nozzle|dispenser|vehicle|veh|preset|fip|dl ?no|d ?l ?no)\b/,
  header: /\b(item|items|particulars|description|desc|product|products|name)\b/,
  headerQty: /\b(qty|quantity|qnty|nos)\b/,
  headerRate: /\b(rate|price|mrp|unit|u ?price|sp)\b/,
  headerAmt: /\b(amount|amt|value|total|net)\b/,
  inclusive: /\b(incl|inclusive|included|inc of|including)\b.*\b(tax|taxes|gst|vat)\b|\b(tax|taxes|gst|vat)\b.*\b(incl|inclusive|included)\b|\babove p\w{1,4}ces\b/,
  kot: /\b(kot|kitchen order|service t ?icket)\b/,
  notTender: /\b(change|balance|refund|return)\b/,
};

function letterCount(s: string) {
  return (s.match(/[A-Za-z]/g) ?? []).length;
}

function classify(row: string, nums: Num[]): Kind {
  const n = labelNorm(row);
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

const SKIP_BETWEEN_NUMBERS = new Set(['x', '@', 'nos', 'no', 'pcs', 'pc', 'kg', 'kgs', 'qty', 'each', 'ea', 'rs', 'rs.', '₹', 'inr', '*']);

interface RowInfo {
  index: number;
  text: string;
  nums: Num[]; // all numeric tokens, in order
  trailing: Num[]; // numeric tokens at the end of the row (after the name)
  name: string; // the non-numeric leading part
  kind: Kind;
}

function prepareRow(text: string, index: number, decimalReceipt: boolean): RowInfo {
  // Join numbers that OCR split around the decimal point: "45 .00" / "45. 00"
  let cleaned = text.replace(/(\d)\s?([.,])\s(\d{2})(?!\d)/g, '$1$2$3').replace(/(\d)\s([.,]\d{2})(?!\d)/g, '$1$2');
  // On a receipt that prints paise, a row ending "259 00" lost its decimal point.
  let spaceRepaired = false;
  if (decimalReceipt) {
    const r = cleaned.replace(/(^|\s)(\d{2,5}) (\d{2})$/, '$1$2.$3');
    if (r !== cleaned) {
      cleaned = r;
      spaceRepaired = true;
    }
  }
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  const parsed = tokens.map((t) => parseNumberToken(t));
  if (spaceRepaired && parsed[parsed.length - 1]) parsed[parsed.length - 1]!.repaired = true;
  const nums = parsed.filter((p): p is Num => !!p);

  // Walk from the end collecting numbers (skipping unit words like "x", "nos", "kg").
  let i = tokens.length - 1;
  const trailing: Num[] = [];
  while (i >= 0) {
    const p = parsed[i];
    if (p) { trailing.unshift(p); i--; continue; }
    if (SKIP_BETWEEN_NUMBERS.has(tokens[i].toLowerCase())) { i--; continue; }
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
/** Reconciliation tolerance: ₹1 (covers unprinted round-off). */
const close = (a: number, b: number) => Math.abs(a - b) <= 100;
const rs = (p: number) => `₹${(p / 100).toFixed(2)}`;

function interpretItem(name: string, nums: Num[], sourceText: string): ParsedItem {
  const last = nums[nums.length - 1];
  const amount = last.paise;
  let quantity: number | null = null;
  let unitPrice: number | null = null;
  const flags: string[] = [];
  const prev = nums.slice(0, -1);

  // Look for qty × rate = amount among the preceding numbers.
  outer: for (let i = 0; i < prev.length; i++) {
    for (let j = 0; j < prev.length; j++) {
      if (i === j) continue;
      const q = prev[i];
      const r = prev[j];
      if (q.value <= 0 || q.value > 999 || (!isMoney(r) && r.decimals !== 3)) continue;
      if (approxEq(Math.round(q.value * r.paise), amount) && (q.decimals === 0 || q.decimals === 3 || q.value < r.value)) {
        quantity = q.value;
        unitPrice = r.paise;
        break outer;
      }
    }
  }
  if (quantity === null && prev.length === 1) {
    const x = prev[0];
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
    }
  } else if (quantity === null && prev.length >= 2) {
    // Explicit qty and rate columns that do not multiply to the amount: one of the
    // numbers was misread. Keep the line amount (it is what was charged) and the
    // printed quantity, but do not invent a unit price.
    const q = prev.find((p) => Number.isInteger(p.value) && p.value >= 1 && p.value <= 50);
    if (q) quantity = q.value;
    flags.push('Quantity × rate does not equal the amount; the rate may be misread');
  }
  if (last.repaired) flags.push('Decimal point reconstructed from the printed amount');
  return { name: tidyName(name), quantity, unitPricePaise: unitPrice, amountPaise: amount, sourceText, confidence: 'medium', flags };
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
/** Words that appear near the top of bills/order slips but are never the store name. */
const NOT_MERCHANT_RE = /\b(order|orders|number|delivery|del ivery|takeaway|take away|dine ?in|pick ?up|pukup|server|source|ticket|kot|slip|siip|copy|cashier|token|table|customer|remarks|powered|printed)\b/;
/** Delivery aggregators (incl. OCR variants "Swiguy", "SAIGGY") are channels, not the merchant. */
const AGGREGATOR_RE = /\b(zomato|swiggy|s[aw]?[il1]?g{1,2}[uy]{1,2}|uber ?eats|dunzo|zepto|blinkit|magicpin|eatsure)\b/;

interface MerchantGuess {
  name: string;
  confidence: Confidence;
  evidence: string;
}

function merchantFrom(rows: RowInfo[], limit: number, heights?: number[]): MerchantGuess | null {
  const end = Math.min(rows.length, Math.max(limit, 1), 10);
  const hs = heights?.length === rows.length ? heights : undefined;
  const medianH = hs ? [...hs].sort((a, b) => a - b)[Math.floor(hs.length / 2)] || 1 : 1;
  let best: { name: string; score: number; index: number; prominent: boolean; first: boolean } | null = null;
  let candidates = 0;
  for (let i = 0; i < end; i++) {
    // Drop leading fragments that are only digits/punctuation ("00 4 Rominus Pizza").
    let text = rows[i].text.trim().replace(/^(?:[\d.,:;'"*#=_~|()\-]+\s+)+/, '');
    const welcome = text.match(/^welcome\s+to\s+(.+)$/i);
    if (welcome) text = welcome[1];
    const n = norm(text);
    const letters = letterCount(text);
    const digits = (text.match(/\d/g) ?? []).length;
    if (letters < 3 || digits > letters * 0.4) continue;
    if (!/[A-Za-z]{3,}/.test(text)) continue;
    if (/\b\d{6}\b/.test(text)) continue; // pincode → address line
    if (rows[i].kind !== 'other' && rows[i].kind !== 'header' && !welcome) continue;
    if (/^\(.*\)$/.test(text) || /^by\s/i.test(text) || / is$/i.test(text)) continue;
    if (ADDRESS_RE.test(n) || RE.noise.test(n) || RE.taxNoise.test(n) || NOT_MERCHANT_RE.test(n) || AGGREGATOR_RE.test(n)) continue;
    if (GENERIC_TITLE_RE.test(n) && letters < 20) continue;
    if (text.length > 48) continue;
    candidates++;
    const upperRatio = (text.match(/[A-Z]/g) ?? []).length / letters;
    const rel = hs ? hs[i] / medianH : 1;
    const score = 10 - i * 1.2 + (upperRatio > 0.7 ? 1 : 0) + (letters >= 4 ? 1 : 0) + (rel - 1) * 6;
    if (!best || score > best.score) best = { name: text, score, index: i, prominent: rel >= 1.2, first: candidates === 1 };
  }
  if (!best) return null;
  const name = tidyName(best.name.replace(/[*#=_~]+/g, ' ').replace(/\s+/g, ' ').trim());
  // Only fill the merchant when the line looks like a heading: larger print, or the
  // first plausible line near the top of the bill. Otherwise leave it empty.
  if (best.prominent) return { name, confidence: 'medium', evidence: 'Largest text near the top of the receipt' };
  if (best.first && best.index <= 3) return { name, confidence: 'medium', evidence: 'First name-like line at the top of the receipt' };
  return { name, confidence: 'low', evidence: 'No clear store name at the top of the receipt' };
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function mkDate(y: number, m: number, d: number): DateKey | null {
  if (y < 100) y += 2000;
  const key = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return isValidDateKey(key) ? key : null;
}

interface DateHit {
  key: DateKey;
  labelled: boolean;
  row: number;
}

function findDate(rows: string[], today: DateKey): DateHit | null {
  const earliest = addDays(today, -366 * 3);
  const latest = addDays(today, 1);
  const candidates: DateHit[] = [];
  rows.forEach((row, idx) => {
    const labelled = /\b(date|dt|dated|bill dt|inv dt)\b/i.test(row);
    const push = (key: DateKey | null) => key && candidates.push({ key, labelled, row: idx });
    let m: RegExpExecArray | null;
    const dmy = /\b(\d{1,2})\s?[/\-.]\s?(\d{1,2})\s?[/\-.]\s?(\d{4}|\d{2})\b/g;
    while ((m = dmy.exec(row))) {
      const d = +m[1], mo = +m[2], y = +m[3];
      push(mkDate(y, mo, d) ?? (d <= 12 && mo > 12 ? mkDate(y, d, mo) : null));
    }
    const ymd = /\b(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})\b/g;
    while ((m = ymd.exec(row))) push(mkDate(+m[1], +m[2], +m[3]));
    const dMonY = /\b(\d{1,2})(?:st|nd|rd|th)?[\s\-/.,]*(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*[\s\-/.,']*(\d{4}|\d{2})\b/gi;
    while ((m = dMonY.exec(row))) push(mkDate(+m[3], MONTHS[m[2].toLowerCase()], +m[1]));
    const monDY = /\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*[\s\-/.]*(\d{1,2})(?:st|nd|rd|th)?[\s,\-/.']*(\d{4})\b/gi;
    while ((m = monDY.exec(row))) push(mkDate(+m[3], MONTHS[m[1].toLowerCase()], +m[2]));
  });
  const plausible = candidates.filter((c) => c.key >= earliest && c.key <= latest);
  return plausible.find((c) => c.labelled) ?? plausible[0] ?? null;
}

/** Finds a plausible transaction date; Indian receipts use day-first order. */
export function extractDate(rows: string[], today: DateKey = todayKey()): DateKey | null {
  return findDate(rows, today)?.key ?? null;
}

function timeIn(row: string): string | null {
  const labelled = /\b(time|tm)\b/i.test(row) || /\b(am|pm)\b/i.test(row);
  const re = labelled ? /\b(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*(am|pm)?\b/i : /\b(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?\b/i;
  const m = row.match(re);
  if (!m) return null;
  let h = +m[1];
  const min = +m[2];
  const ap = m[4]?.toLowerCase();
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** Time of the bill; a time printed on the same row as the date wins. */
export function extractTime(rows: string[], dateRow = -1): string | null {
  if (dateRow >= 0 && rows[dateRow]) {
    const t = timeIn(rows[dateRow]);
    if (t) return t;
  }
  for (const row of rows) {
    const t = timeIn(row);
    if (t) return t;
  }
  return null;
}

// ---------- main ----------

function lastMoney(nums: Num[]): Num | null {
  const m = nums.filter(isMoney);
  return m.length ? m[m.length - 1] : null;
}

function oneDigitApart(a: number, b: number): boolean {
  const s = String(a);
  const t = String(b);
  if (s.length !== t.length) return false;
  let d = 0;
  for (let i = 0; i < s.length; i++) if (s[i] !== t[i]) d++;
  return d === 1;
}

const ev = (confidence: Confidence, evidence: string, validated = false): FieldEvidence => ({ confidence, evidence, validated });

export interface ParseOptions {
  /** text height of each row (from buildRowsDetailed); used to find the store name */
  rowHeights?: number[];
}

interface WorkItem {
  item: ParsedItem;
  /** reconstructed amount used only if the arithmetic confirms it (e.g. "21500" → 215.00) */
  alternative: number | null;
}

export function parseReceipt(rowTexts: string[], today: DateKey = todayKey(), opts: ParseOptions = {}): ParsedReceipt {
  const decimalReceipt = rowTexts.reduce((s, t) => s + (t.match(/\d[.,]\d{2}(?!\d)/g)?.length ?? 0), 0) >= 2;
  const rows = rowTexts.map((t, i) => prepareRow(t, i, decimalReceipt));
  const isKot = RE.kot.test(rows.map((r) => labelNorm(r.text)).join(' '));
  const notes: string[] = [];
  const labelOf = (r: RowInfo) => r.text.replace(/[\s\d.,₹:\-@=()/]+$/, '').replace(/[:@]+$/, '').trim() || r.text;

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
  const amt = (r: RowInfo) => amountOf.get(r.index)!.paise;

  // Amounts actually paid (Cash/UPI/Card/aggregator lines), excluding change/balance.
  const tenderRows = rows.filter((r) => r.kind === 'tender' && !RE.notTender.test(labelNorm(r.text)) && lastMoney(r.nums) && !lastMoney(r.nums)!.negative);
  const tenderPaid = new Set(tenderRows.map((r) => lastMoney(r.nums)!.paise));

  const totalRows = rows.filter((r) => r.kind.startsWith('total') && amountOf.has(r.index));
  const firstSummaryIdx = rows.find((r) => (r.kind.startsWith('total') || r.kind === 'subtotal') && amountOf.has(r.index))?.index ?? rows.length;
  const headerIdx = rows.findIndex((r) => r.kind === 'header');

  // ---- items ----
  // Receipts that print paise ("129.00") never have integer item prices, so a bare
  // integer there is a quantity or code. Integer-priced receipts are accepted only with
  // a column header, a labelled total or several "name  price" rows — never on a KOT.
  const integerRows = rows.filter((r) => {
    const l = r.trailing[r.trailing.length - 1];
    return r.kind === 'other' && letterCount(r.name) >= 2 && l && l.decimals === 0 && l.value >= 10 && isMoney(l);
  }).length;
  const integerPrices = !decimalReceipt && !isKot && (headerIdx >= 0 || totalRows.length > 0 || integerRows >= 2);
  const itemAmount = (n: Num | undefined): boolean => {
    if (!n || !isMoney(n) || n.negative || n.paise <= 0 || n.paise > 50_000_000) return false;
    if (n.decimals > 0) return true;
    return integerPrices && n.value >= 10 && n.digits <= 4;
  };
  // An amount-only row like "21500" on a paise receipt: probably 215.00 with the point lost.
  const ambiguousAmount = (n: Num | undefined): boolean =>
    !!n && decimalReceipt && n.decimals === 0 && !n.negative && !n.leadingZero && n.digits >= 3 && n.digits <= 6;

  const work: WorkItem[] = [];
  let openName: RowInfo | null = null; // name waiting for an amount printed below it
  let pending: { row: RowInfo; nums: Num[]; alternative: number | null } | null = null; // amount waiting for a name below it
  let lastForward: WorkItem | null = null; // item whose name may continue on the next line
  let mode: 'forward' | 'backward' | null = null;
  const smallQty = (nums: Num[]) => {
    const l = nums[nums.length - 1];
    return l && l.decimals === 0 && l.value >= 1 && l.value <= 99 ? l : null;
  };

  for (const r of rows) {
    if (r.index >= firstSummaryIdx) break;
    if (headerIdx >= 0 && r.index <= headerIdx) continue;
    if (r.kind !== 'other') {
      openName = null;
      pending = null;
      lastForward = null;
      continue;
    }
    // Without a column header, skip address lines in the store header block.
    if (headerIdx < 0 && !work.length && (ADDRESS_RE.test(norm(r.text)) || /\b\d{6}\b/.test(r.text))) continue;
    const nameLetters = letterCount(r.name);
    const last = r.trailing[r.trailing.length - 1];
    const otherLetters = letterCount(r.text.replace(/\b(x|nos|pcs|kg|qty|rs)\b/gi, ''));

    if (nameLetters >= 2 && /[A-Za-z]{2,}/.test(r.name) && itemAmount(last)) {
      // "Name  [qty] [rate]  amount" on one row
      work.push({ item: interpretItem(r.name, r.trailing, r.text), alternative: null });
      openName = pending = lastForward = null;
    } else if (otherLetters < 2 && (itemAmount(last) || ambiguousAmount(last))) {
      // An amount-only row: belongs to the name above (two-line items) or below
      // (wrapped names printed under their amount), decided by the receipt's pattern.
      // "21500" read as paise = ₹215.00 (the raw integer is the paise value)
      const alternative = itemAmount(last) ? null : Math.round(last!.value);
      if (openName && mode !== 'forward') {
        const it = alternative === null
          ? interpretItem(openName.name, r.trailing, `${openName.text} / ${r.text}`)
          : { name: tidyName(openName.name), quantity: null, unitPricePaise: null, amountPaise: 0, sourceText: `${openName.text} / ${r.text}`, confidence: 'low' as Confidence, flags: ['Price could not be read reliably'] };
        work.push({ item: it, alternative });
        mode = 'backward';
        openName = null;
      } else {
        pending = { row: r, nums: r.trailing, alternative };
        openName = null;
      }
      lastForward = null;
    } else if (nameLetters >= 3 && /[A-Za-z]{3,}/.test(r.name)) {
      if (pending) {
        const q = smallQty(r.trailing);
        const src = `${pending.row.text} / ${r.text}`;
        const it = pending.alternative === null
          ? interpretItem(r.name, q ? [q, ...pending.nums] : pending.nums, src)
          : { name: tidyName(r.name), quantity: q?.value ?? null, unitPricePaise: null, amountPaise: 0, sourceText: src, confidence: 'low' as Confidence, flags: ['Price could not be read reliably'] };
        const w = { item: it, alternative: pending.alternative };
        work.push(w);
        mode = 'forward';
        lastForward = r.trailing.length ? null : w;
        pending = null;
        openName = null;
      } else if (lastForward && mode === 'forward' && !r.trailing.length && r.name.length <= 24) {
        // continuation of a wrapped item name ("reg_ht pcm onion" / "capsicum")
        lastForward.item.name = tidyName(`${lastForward.item.name} ${r.name}`);
        lastForward.item.sourceText += ` / ${r.text}`;
        lastForward = null;
      } else {
        openName = r;
        lastForward = null;
      }
    }
  }

  // ---- summary values ----
  const sumKind = (kinds: Kind[], range?: (i: number) => boolean) =>
    rows.filter((r) => kinds.includes(r.kind) && amountOf.has(r.index) && (!range || range(r.index))).reduce((s, r) => s + amt(r), 0);

  // Choose the final total label.
  const strong = totalRows.filter((r) => r.kind === 'total_strong');
  const medium = totalRows.filter((r) => r.kind === 'total_medium');
  const weak = totalRows.filter((r) => r.kind === 'total_weak');
  let chosen = strong[strong.length - 1] ?? medium[medium.length - 1] ?? weak[weak.length - 1] ?? null;
  if (chosen) {
    // A later, larger total that follows tax/charge rows supersedes a pre-tax "net amount".
    const c = chosen;
    const later = totalRows.filter(
      (r) => r.index > c.index && amt(r) > amt(c) && rows.some((x) => (x.kind === 'tax' || x.kind === 'charge' || x.kind === 'tax_total') && x.index > c.index && x.index < r.index),
    );
    if (later.length) chosen = later[later.length - 1];
  }
  const totalIdx = chosen ? chosen.index : -1;
  const before = (i: number) => totalIdx < 0 || i < totalIdx;
  const isAdjust = (x: RowInfo) => ['discount', 'charge', 'tax', 'tax_total', 'roundoff'].includes(x.kind) && amountOf.has(x.index);

  let subtotal: number | null = null;
  let subtotalLabel = '';
  const subtotalRow = rows.filter((r) => r.kind === 'subtotal' && amountOf.has(r.index) && before(r.index)).pop();
  if (subtotalRow) {
    subtotal = amt(subtotalRow);
    subtotalLabel = `Read from "${labelOf(subtotalRow)}"`;
  } else if (chosen) {
    // "Bill Amount 782.00 / Discount 503.80 / … / Payable 298.00": an earlier total-like
    // line followed by adjustments is the pre-discount amount, not the final total.
    const c = chosen;
    const earlier = totalRows.filter((r) => r.index < c.index && rows.some((x) => isAdjust(x) && x.index > r.index && x.index < c.index)).pop();
    if (earlier) {
      subtotal = amt(earlier);
      subtotalLabel = `"${labelOf(earlier)}" is the amount before discounts and charges`;
    }
  }

  // Taxes: rows before the total; a GST summary printed after the total (or after the
  // payment line) is already included in the price.
  let tax = sumKind(['tax'], before);
  let taxAfterTotal = false;
  if (!tax && totalIdx >= 0) {
    tax = sumKind(['tax'], (i) => i > totalIdx);
    taxAfterTotal = tax > 0;
  }
  const taxTotalRow = rows.find((r) => r.kind === 'tax_total' && amountOf.has(r.index));
  let taxCrossChecked = false;
  if (taxTotalRow) {
    const t = amt(taxTotalRow);
    if (tax && close(t, tax)) taxCrossChecked = true;
    else if (!tax || Math.abs(t - tax) > 100) {
      tax = t;
      if (taxTotalRow.index > totalIdx && totalIdx >= 0) taxAfterTotal = true;
    }
  }
  const charges = sumKind(['charge'], before);
  const discount = sumKind(['discount'], before);
  const roundRow = rows.find((r) => r.kind === 'roundoff' && amountOf.has(r.index) && before(r.index));
  const roundOff = roundRow ? amt(roundRow) * (amountOf.get(roundRow.index)!.negative || /-\s*\d/.test(roundRow.text) ? -1 : 1) : 0;

  const firstTaxIdx = rows.find((r) => (r.kind === 'tax' || r.kind === 'tax_total') && amountOf.has(r.index))?.index ?? -1;
  const firstTenderIdx = tenderRows[0]?.index ?? -1;
  const inclusiveText = rows.some((r) => RE.inclusive.test(norm(r.text)));
  let taxInclusive =
    tax > 0 && (taxAfterTotal || inclusiveText || (totalIdx < 0 && firstTenderIdx >= 0 && firstTaxIdx > firstTenderIdx));
  if (tax > 0 && !taxInclusive && chosen && subtotal !== null) {
    // Arithmetic tells: subtotal already equals the total without adding the tax.
    const t = amt(chosen);
    if (close(subtotal + charges - discount + roundOff, t) && !close(subtotal + tax + charges - discount + roundOff, t)) taxInclusive = true;
  }
  const adjustments = (taxInclusive ? 0 : tax) + charges - discount + roundOff;

  // ---- resolve amounts that need the arithmetic (decimal point lost, e.g. "21500") ----
  const knownSum = () => work.reduce((s, w) => s + w.item.amountPaise, 0);
  const itemBase = subtotal ?? (chosen && !adjustments ? amt(chosen) : null);
  const unresolved = work.filter((w) => w.alternative !== null && w.item.amountPaise === 0);
  if (unresolved.length && itemBase !== null) {
    const withAlt = knownSum() + unresolved.reduce((s, w) => s + w.alternative!, 0);
    if (close(withAlt, itemBase)) {
      for (const w of unresolved) {
        w.item.amountPaise = w.alternative!;
        w.item.flags = [`Printed as "${w.alternative}" without a decimal point; ${rs(w.alternative!)} makes the items add up to the bill amount`];
        w.item.confidence = 'medium';
        if (w.item.quantity === 1) w.item.unitPricePaise = w.alternative;
      }
    }
  }
  const items = work.map((w) => w.item);
  const allPriced = items.every((i) => i.amountPaise > 0);
  const itemsSum = items.reduce((s, i) => s + i.amountPaise, 0);
  if (items.some((i) => i.amountPaise === 0)) notes.push('A price could not be read reliably. Enter the missing item amounts.');

  // ---- the final total ----
  let total: number | null = null;
  let totalSource: TotalSource = 'none';
  let totalEv = ev('low', isKot ? 'Kitchen order ticket – no payable amount printed' : 'No total line found');
  let suggestedTotal: number | null = null;
  let componentsValidated = false;
  const paidMatches = (t: number) => tenderPaid.has(t);

  if (chosen) {
    total = amt(chosen);
    totalSource = 'labelled';
    const checks: string[] = [];
    if (subtotal !== null && close(subtotal + adjustments, total)) {
      checks.push('equals the subtotal with taxes, charges and discounts applied');
      componentsValidated = true;
    } else if (items.length && allPriced && close(itemsSum + adjustments, total)) {
      checks.push('equals the item amounts' + (adjustments ? ' with taxes, charges and discounts applied' : ''));
      componentsValidated = true;
    }
    if (paidMatches(total)) checks.push('matches the amount paid');
    totalEv = ev(checks.length ? 'high' : 'medium', `Read from "${labelOf(chosen)}"${checks.length ? `; ${checks.join(' and ')}` : ''}`, checks.length > 0);
    if (!checks.length && subtotal !== null) {
      notes.push(`The total (${rs(total)}) does not equal the subtotal (${rs(subtotal)}) after taxes, charges and discounts. Please verify it.`);
    }
  } else if (subtotal !== null) {
    total = subtotal + adjustments;
    totalSource = taxInclusive ? 'tax_inclusive_subtotal' : 'computed';
    const why = taxInclusive
      ? `No total line; the subtotal ${rs(subtotal)} already includes the printed taxes`
      : `No total line; worked out from the subtotal${adjustments ? ', taxes, charges and discounts' : ''}`;
    const paid = paidMatches(total);
    totalEv = ev(paid ? 'high' : 'medium', why + (paid ? ' and matches the amount paid' : ''), paid);
    notes.push(`No "Total" line was recognised; the total ${rs(total)} was worked out from the subtotal. Please verify it.`);
  } else if (items.length && allPriced) {
    const sum = itemsSum + adjustments;
    if (paidMatches(sum)) {
      total = sum;
      totalSource = 'computed';
      totalEv = ev('high', 'Items add up to the amount paid', true);
    } else {
      // Never auto-fill a total from items alone: items are easily missed or misread.
      suggestedTotal = sum;
      notes.push(`No total line was found. The recognised items add up to ${rs(sum)} – check it against the receipt and enter the amount paid.`);
    }
  }

  if (total !== null && total <= 0) {
    total = null;
    totalSource = 'none';
    totalEv = ev('low', 'The amount found was not a valid total');
  }
  if (total === null) {
    notes.push(isKot ? 'This looks like a kitchen order ticket (KOT) without prices. Enter the amount you paid.' : 'No payable total was found. Enter the total manually.');
  }

  // ---- anomalies and item validation ----
  if (total !== null) {
    const big = items.filter((i) => i.amountPaise > total! * 1.05);
    if (big.length && !discount) {
      big.forEach((i) => i.flags.push(`Larger than the bill total (${rs(total!)}) – check this price`));
      notes.push('Some item amounts are larger than the total; one of them, or the total, may be misread.');
      if (totalEv.confidence === 'high') totalEv = ev('medium', `${totalEv.evidence}; but an item is larger than the total`);
    }
  }
  let itemsEv = ev(items.length ? 'medium' : 'low', items.length ? `${items.length} item line${items.length === 1 ? '' : 's'} recognised; not cross-checked` : 'No priced item lines recognised');
  if (items.length && allPriced) {
    const base = itemBase ?? (total !== null && totalSource === 'labelled' && !adjustments ? total : null);
    if (base !== null && close(itemsSum, base)) {
      items.forEach((i) => (i.confidence = 'high'));
      itemsEv = ev('high', `Items add up to ${rs(base)}${subtotal !== null ? ` (${subtotalRow ? labelOf(subtotalRow) : 'bill amount'})` : ''}`, true);
    } else if (base !== null) {
      const gap = base - itemsSum;
      // An OCR digit error usually changes one digit: find the single item that would fix the sum.
      const suspects = items.filter((i) => i.amountPaise + gap > 0 && oneDigitApart(i.amountPaise, i.amountPaise + gap));
      if (suspects.length === 1) {
        suspects[0].flags.push(`Possibly misread: ${rs(suspects[0].amountPaise + gap)} would make the items match ${rs(base)}`);
        suspects[0].confidence = 'low';
      }
      notes.push(`The items add up to ${rs(itemsSum)}, but the bill's ${subtotal !== null ? 'subtotal' : 'total'} is ${rs(base)}. An item may be missing or misread.`);
      itemsEv = ev('medium', `Items add up to ${rs(itemsSum)}, not ${rs(base)}`);
    }
  }
  if (!items.length && !isKot) notes.push('No individual items were recognised. You can add them manually.');

  // ---- other fields ----
  const merchant = merchantFrom(rows, headerIdx >= 0 ? headerIdx : firstSummaryIdx, opts.rowHeights);
  const dateHit = findDate(rowTexts, today);
  const time = extractTime(rowTexts, dateHit?.row ?? -1);
  const subValidated = subtotal !== null && (componentsValidated || itemsEv.validated);
  const fields: Record<ReceiptField, FieldEvidence> = {
    merchant: merchant && merchant.confidence !== 'low' ? ev(merchant.confidence, merchant.evidence) : ev('low', merchant?.evidence ?? 'No store name found'),
    date: dateHit ? ev(dateHit.labelled ? 'high' : 'medium', dateHit.labelled ? 'Read from a "Date" line' : 'Date-like text without a label') : ev('low', 'No date found'),
    time: time ? ev('medium', 'Time printed on the receipt') : ev('low', 'No time found'),
    total: totalEv,
    subtotal: subtotal !== null ? ev(subValidated ? 'high' : 'medium', subtotalLabel + (subValidated ? '; cross-checked' : ''), subValidated) : ev('low', 'No subtotal line'),
    tax: tax
      ? ev(componentsValidated || taxCrossChecked ? 'high' : 'medium', `${taxInclusive ? 'Included in prices' : 'Added to the bill'}${taxCrossChecked ? '; CGST + SGST equal the GST total' : ''}`, componentsValidated || taxCrossChecked)
      : ev('low', 'No tax lines'),
    discount: discount ? ev(componentsValidated ? 'high' : 'medium', componentsValidated ? 'Discount lines; the total confirms them' : 'Discount lines', componentsValidated) : ev('low', 'No discount lines'),
    charges: charges ? ev(componentsValidated ? 'high' : 'medium', componentsValidated ? 'Charge lines; the total confirms them' : 'Charge lines (delivery, packing, service)', componentsValidated) : ev('low', 'No charge lines'),
    items: itemsEv,
  };

  return {
    merchant: fields.merchant.confidence === 'low' ? null : merchant!.name,
    date: dateHit?.key ?? null,
    time,
    items,
    subtotalPaise: subtotal,
    taxPaise: tax || null,
    taxInclusive,
    discountPaise: discount || null,
    chargesPaise: charges || null,
    roundOffPaise: roundOff || null,
    totalPaise: total,
    totalSource,
    suggestedTotalPaise: suggestedTotal,
    paymentMethod: extractPaymentMethod(rowTexts),
    fields,
    documentKind: isKot ? 'kot' : 'bill',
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

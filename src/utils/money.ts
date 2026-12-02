/**
 * Money helpers.
 *
 * All monetary values in PrudenceMoney are stored and calculated as INTEGER PAISE
 * (1 rupee = 100 paise). Floating-point arithmetic is never used for money: user
 * input and OCR strings are parsed digit-by-digit into integers.
 */

export type Paise = number;

const MAX_RUPEES = 100_000_000; // ₹10 crore – a sanity ceiling for a personal expense

/**
 * Parses a user/OCR supplied amount string into paise.
 * Accepts "1234", "1,234.5", "₹ 1,23,456.78", "Rs. 99". Returns null if invalid.
 */
export function parseAmountToPaise(input: string): Paise | null {
  if (typeof input !== 'string') return null;
  let s = input.trim().replace(/^(₹|rs\.?|inr)\s*/i, '').replace(/\/-$/, '');
  s = s.replace(/[,\s]/g, '');
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return null;
  const [rupeePart, fraction = ''] = s.split('.');
  const rupees = parseInt(rupeePart, 10);
  if (!Number.isFinite(rupees) || rupees > MAX_RUPEES) return null;
  const paise = parseInt((fraction + '00').slice(0, 2), 10);
  return rupees * 100 + paise;
}

/** Groups an integer rupee string in the Indian system: 12,34,567 */
function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  let rest = digits.slice(0, -3);
  const groups: string[] = [];
  while (rest.length > 2) {
    groups.unshift(rest.slice(-2));
    rest = rest.slice(0, -2);
  }
  if (rest.length) groups.unshift(rest);
  return `${groups.join(',')},${last3}`;
}

export interface FormatOptions {
  /** 'auto' shows paise only when non-zero. */
  paise?: 'auto' | 'always' | 'never';
  symbol?: boolean;
}

/** Formats paise as Indian Rupees, e.g. 12345678 -> "₹1,23,456.78". */
export function formatINR(paise: Paise, opts: FormatOptions = {}): string {
  const { paise: paiseMode = 'auto', symbol = true } = opts;
  const negative = paise < 0;
  const abs = Math.abs(Math.round(paise));
  const rupees = Math.floor(abs / 100);
  const fraction = abs % 100;
  let out = groupIndian(String(rupees));
  if (paiseMode === 'always' || (paiseMode === 'auto' && fraction !== 0)) {
    out += '.' + String(fraction).padStart(2, '0');
  }
  return `${negative ? '-' : ''}${symbol ? '₹' : ''}${out}`;
}

/** Compact format for chart labels: ₹1.2L, ₹45K, ₹950 */
export function formatINRCompact(paise: Paise): string {
  const rupees = Math.round(paise / 100);
  const abs = Math.abs(rupees);
  const sign = rupees < 0 ? '-' : '';
  if (abs >= 10_000_000) return `${sign}₹${trim1(abs / 10_000_000)}Cr`;
  if (abs >= 100_000) return `${sign}₹${trim1(abs / 100_000)}L`;
  if (abs >= 1_000) return `${sign}₹${trim1(abs / 1_000)}K`;
  return `${sign}₹${abs}`;
}

function trim1(n: number): string {
  const s = n.toFixed(1);
  return s.endsWith('.0') ? s.slice(0, -2) : s;
}

/** Converts paise to an editable input string: 12350 -> "123.50", 12300 -> "123" */
export function paiseToInput(paise: Paise | null | undefined): string {
  if (paise == null) return '';
  const rupees = Math.floor(paise / 100);
  const fraction = paise % 100;
  return fraction ? `${rupees}.${String(fraction).padStart(2, '0')}` : String(rupees);
}

/**
 * Percentage with one decimal using integer math. Returns null when the base is 0
 * (callers must render an explicit "no comparison" state instead of dividing by zero).
 */
export function percentOf(part: Paise, whole: Paise): number | null {
  if (!whole) return null;
  return Math.round((part * 1000) / whole) / 10;
}

/** Percentage change from `previous` to `current`, null if previous is 0. */
export function percentChange(current: Paise, previous: Paise): number | null {
  if (!previous) return null;
  return Math.round(((current - previous) * 1000) / previous) / 10;
}

/**
 * Splits `total` across `weights` proportionally, returning integers that sum exactly
 * to `total` (largest-remainder method). Used to allocate receipt tax/discount to items.
 */
export function allocateProportionally(total: Paise, weights: number[]): Paise[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!weights.length) return [];
  if (sum <= 0) {
    const out = weights.map(() => 0);
    out[0] = total;
    return out;
  }
  const raw = weights.map((w) => (total * w) / sum);
  const floors = raw.map((r) => Math.floor(r));
  let remainder = total - floors.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac);
  for (let k = 0; remainder > 0 && k < order.length; k++, remainder--) floors[order[k].i] += 1;
  return floors;
}

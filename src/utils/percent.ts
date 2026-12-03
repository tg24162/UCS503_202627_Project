/**
 * Share of a total as display text with one decimal place.
 *  - exactly zero              → "0%"
 *  - non-zero but below 0.05%  → "<0.1%"  (never shown as 0% when money was spent)
 *  - otherwise                 → "12.3%", "100%"
 * Computed from integer paise, so it is exact up to the final rounding.
 */
export function formatShare(value: number, total: number): string {
  if (total <= 0 || value <= 0) return '0%';
  const tenths = Math.round((value * 1000) / total); // share in tenths of a percent
  if (tenths < 1) return '<0.1%';
  if (tenths >= 1000) return value >= total ? '100%' : '>99.9%';
  return `${(tenths / 10).toFixed(1).replace(/\.0$/, '')}%`;
}

/**
 * Signed whole-number percent change, or null without a non-zero baseline. Halves are
 * rounded away from zero so an increase and a decrease of the same size read alike.
 */
export function changePercent(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  const p = ((current - previous) * 100) / previous;
  return Math.sign(p) * Math.round(Math.abs(p));
}

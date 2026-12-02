import type { OcrLine } from './types';

/**
 * Rebuilds visual receipt ROWS from ML Kit lines.
 *
 * ML Kit groups text into blocks by layout, so on a receipt the item names (left
 * column) and prices (right column) often end up in different blocks. Parsing needs
 * "name … price" on one row, so we:
 *   1. Estimate the page skew from the median angle of wide lines and de-rotate
 *      each line's centre around the image centre (handles slightly rotated photos).
 *   2. Sort by de-rotated vertical centre and merge lines whose centres are within
 *      ~55% of the typical line height into the same row.
 *   3. Order each row left-to-right and join with spaces.
 */
export function buildRows(lines: OcrLine[]): string[] {
  const valid = lines.filter((l) => l.text.trim() && l.bottom > l.top && l.right > l.left);
  if (!valid.length) return [];

  const angles = valid
    .filter((l) => l.right - l.left > 2 * (l.bottom - l.top))
    .map((l) => l.angle)
    .filter((a) => Number.isFinite(a) && Math.abs(a) < 30)
    .sort((a, b) => a - b);
  const skewDeg = angles.length ? angles[Math.floor(angles.length / 2)] : 0;
  const rad = (-skewDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const heights = valid.map((l) => l.bottom - l.top).sort((a, b) => a - b);
  const medianH = heights[Math.floor(heights.length / 2)] || 10;

  const items = valid.map((l) => {
    const cx = (l.left + l.right) / 2;
    const cy = (l.top + l.bottom) / 2;
    // rotate the centre by -skew so rows become horizontal
    return { line: l, x: cx * cos - cy * sin, y: cx * sin + cy * cos, left: l.left * cos - cy * sin, h: l.bottom - l.top };
  });
  items.sort((a, b) => a.y - b.y);

  const rows: { y: number; members: typeof items }[] = [];
  for (const it of items) {
    const row = rows[rows.length - 1];
    const tol = 0.55 * Math.min(Math.max(it.h, medianH * 0.6), medianH * 1.6);
    if (row && Math.abs(it.y - row.y) <= tol) {
      row.members.push(it);
      row.y = row.members.reduce((s, m) => s + m.y, 0) / row.members.length;
    } else {
      rows.push({ y: it.y, members: [it] });
    }
  }
  return rows.map((r) =>
    r.members
      .sort((a, b) => a.left - b.left)
      .map((m) => m.line.text.trim())
      .join(' ')
      .replace(/\s+/g, ' '),
  );
}

/** Fallback when only plain text is available. */
export function rowsFromText(text: string): string[] {
  return text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

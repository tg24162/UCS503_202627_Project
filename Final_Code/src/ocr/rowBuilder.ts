import type { OcrLine } from './types';

/**
 * Rebuilds visual receipt ROWS from ML Kit lines.
 *
 * ML Kit groups text into blocks by layout, so on a receipt the item names (left
 * column) and prices (right column) often end up in different blocks. Parsing needs
 * "name … price" on one row, so we:
 *   1. Estimate the page skew from the median angle of wide lines.
 *   2. Drop text that is not part of the receipt body: lines rotated far away from the
 *      page skew (vertical watermarks, a neighbouring receipt photographed sideways)
 *      and a narrow strip of fragments cut off at the left image edge (the edge of a
 *      second receipt lying next to this one). Real photos of Indian bills showed both.
 *   3. De-rotate each line's centre around the image centre, sort by vertical centre
 *      and merge lines whose centres are within ~55% of the typical line height.
 *   4. Order each row left-to-right and join with spaces.
 */

export interface RowDetail {
  text: string;
  /** median text height of the row's lines, in image pixels */
  height: number;
}

/** Maximum deviation from the page skew before a line is treated as rotated text. */
const MAX_ANGLE_DEVIATION = 25;

function isRotated(l: OcrLine, skewDeg: number): boolean {
  const text = l.text.trim();
  if (text.length < 2) return false; // single characters have meaningless angles/boxes
  const w = l.right - l.left;
  const h = l.bottom - l.top;
  if (Number.isFinite(l.angle)) {
    let d = Math.abs(l.angle - skewDeg) % 180;
    if (d > 90) d = 180 - d;
    if (d > MAX_ANGLE_DEVIATION) return true;
  }
  // A multi-character line much taller than wide is vertical text even without an angle.
  return text.length >= 3 && h > 1.8 * w;
}

/**
 * Lines forming a separate narrow strip at the left image edge (fragments of an
 * adjacent receipt). Only removed when the strip is clearly separated by an empty
 * vertical gap, is narrow, touches the image edge and holds a minority of the text.
 */
function leftEdgeDebris(lines: OcrLine[], imageWidth: number): Set<OcrLine> {
  const out = new Set<OcrLine>();
  if (lines.length < 8) return out;
  const width = imageWidth > 0 ? imageWidth : Math.max(...lines.map((l) => l.right));
  const sorted = [...lines].sort((a, b) => a.left - b.left);
  let reach = sorted[0].right;
  let i = 1;
  while (i < sorted.length && sorted[i].left <= reach) {
    reach = Math.max(reach, sorted[i].right);
    i++;
  }
  if (i >= sorted.length) return out;
  const gap = sorted[i].left - reach;
  const strip = sorted.slice(0, i);
  const touchesEdge = sorted[0].left <= width * 0.03;
  if (touchesEdge && gap >= width * 0.03 && reach <= width * 0.25 && strip.length <= lines.length * 0.3) {
    strip.forEach((l) => out.add(l));
  }
  return out;
}

export function buildRowsDetailed(lines: OcrLine[], imageWidth = 0): RowDetail[] {
  let valid = lines.filter((l) => l.text.trim() && l.bottom > l.top && l.right > l.left);
  if (!valid.length) return [];

  const angles = valid
    .filter((l) => l.right - l.left > 2 * (l.bottom - l.top))
    .map((l) => l.angle)
    .filter((a) => Number.isFinite(a) && Math.abs(a) < 30)
    .sort((a, b) => a - b);
  const skewDeg = angles.length ? angles[Math.floor(angles.length / 2)] : 0;

  valid = valid.filter((l) => !isRotated(l, skewDeg));
  const debris = leftEdgeDebris(valid, imageWidth);
  if (debris.size) valid = valid.filter((l) => !debris.has(l));
  if (!valid.length) return [];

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
  return rows.map((r) => {
    const members = r.members.sort((a, b) => a.left - b.left);
    const hs = members.map((m) => m.h).sort((a, b) => a - b);
    return {
      text: members.map((m) => m.line.text.trim()).join(' ').replace(/\s+/g, ' '),
      height: hs[Math.floor(hs.length / 2)],
    };
  });
}

export function buildRows(lines: OcrLine[], imageWidth = 0): string[] {
  return buildRowsDetailed(lines, imageWidth).map((r) => r.text);
}

/** Fallback when only plain text is available. */
export function rowsFromText(text: string): string[] {
  return text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

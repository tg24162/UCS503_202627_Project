// Prints raw ML Kit lines (box, size, angle) for a real-OCR fixture (debugging aid).
// Usage: npx tsx scripts/ocr-lines.ts <name-filter>
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(__dirname, '..', 'tests', 'fixtures', 'real-ocr');
for (const f of readdirSync(dir).filter((n) => n.endsWith('.json') && n.includes(process.argv[2] ?? ''))) {
  const ocr = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  console.log(`\n=== ${f}`);
  for (const l of ocr.lines) {
    const w = l.right - l.left;
    const h = l.bottom - l.top;
    console.log(`${String(l.left).padStart(4)},${String(l.top).padStart(4)} w${String(w).padStart(4)} h${String(h).padStart(3)} a${l.angle.toFixed(0).padStart(4)} b${l.blockIndex}  ${l.text}`);
  }
}

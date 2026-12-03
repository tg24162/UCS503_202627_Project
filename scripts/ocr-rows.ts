// Prints the rows the parser sees for each real-OCR fixture (debugging aid).
// Usage: npx tsx scripts/ocr-rows.ts [name-filter]
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildRowsDetailed } from '../src/ocr/rowBuilder';

const dir = join(__dirname, '..', 'tests', 'fixtures', 'real-ocr');
for (const f of readdirSync(dir).filter((n) => n.endsWith('.json') && n.includes(process.argv[2] ?? ''))) {
  const ocr = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  console.log(`\n=== ${f} (${ocr.w}x${ocr.h}, ${ocr.lines.length} lines)`);
  buildRowsDetailed(ocr.lines, ocr.w).forEach((r, i) => console.log(String(i).padStart(3), `h${r.height}`.padEnd(5), r.text));
}

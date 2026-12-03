// Runs the full OCR pipeline (row builder + parser) on each real-OCR fixture and
// prints what the review screen would receive. Usage: npx tsx scripts/ocr-parse.ts [filter]
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildRowsDetailed } from '../src/ocr/rowBuilder';
import { parseReceipt } from '../src/ocr/receiptParser';

const dir = join(__dirname, '..', 'tests', 'fixtures', 'real-ocr');
const rs = (p: number | null) => (p === null ? '—' : (p / 100).toFixed(2));
for (const f of readdirSync(dir).filter((n) => n.endsWith('.json') && n.includes(process.argv[2] ?? ''))) {
  const ocr = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  const rows = buildRowsDetailed(ocr.lines, ocr.w);
  const r = parseReceipt(rows.map((x) => x.text), '2026-12-03', { rowHeights: rows.map((x) => x.height) });
  console.log(`\n=== ${f}  [${r.documentKind}]`);
  for (const [k, v] of Object.entries(r.fields)) console.log(`  ${k.padEnd(9)} ${v.confidence.padEnd(6)} ${v.validated ? '✓' : ' '} ${v.evidence}`);
  console.log(`  merchant=${r.merchant}  date=${r.date} ${r.time}  pay=${r.paymentMethod}`);
  console.log(`  total=${rs(r.totalPaise)} (${r.totalSource}) suggested=${rs(r.suggestedTotalPaise)} subtotal=${rs(r.subtotalPaise)} tax=${rs(r.taxPaise)}${r.taxInclusive ? ' incl' : ''} disc=${rs(r.discountPaise)} chg=${rs(r.chargesPaise)} round=${rs(r.roundOffPaise)}`);
  for (const i of r.items) console.log(`   - ${i.name} | qty ${i.quantity} × ${rs(i.unitPricePaise)} = ${rs(i.amountPaise)} [${i.confidence}] ${i.flags.join('; ')}`);
  for (const n of r.notes) console.log(`  note: ${n}`);
}

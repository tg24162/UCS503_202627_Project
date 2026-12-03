/** Shapes returned by the native ReceiptOcr Kotlin module (ML Kit Text Recognition v2). */

export interface OcrLine {
  text: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** Skew in degrees derived from the line's corner points (0 = horizontal). */
  angle: number;
  blockIndex: number;
}

export interface OcrResult {
  text: string;
  lines: OcrLine[];
  width: number;
  height: number;
  /** Image-quality warnings from native preprocessing (blur, darkness, low resolution). */
  warnings: string[];
  /** Whether the contrast-enhanced pass produced the returned text. */
  enhanced: boolean;
  durationMs: number;
}

/**
 * How sure the deterministic parser is about one extracted value.
 *  - high:   read from a clear label AND cross-checked (arithmetic, tender, repetition)
 *  - medium: read from a label or inferred, but not cross-checked → "verify"
 *  - low:    not reliable → the value is NOT auto-filled (manual entry)
 */
export type Confidence = 'high' | 'medium' | 'low';

export interface FieldEvidence {
  confidence: Confidence;
  /** short human-readable reason, e.g. 'Read from "Payable Amount"; matches 782.00 − 503.80 + 20.00 − 0.20' */
  evidence: string;
  /** true when the value was confirmed by an independent check */
  validated: boolean;
}

export type ReceiptField = 'merchant' | 'date' | 'time' | 'total' | 'subtotal' | 'tax' | 'discount' | 'charges' | 'items';

export interface ParsedItem {
  name: string;
  quantity: number | null;
  unitPricePaise: number | null;
  /** 0 when a price was seen but could not be read reliably (the user must enter it) */
  amountPaise: number;
  /** the OCR row(s) this item came from, for transparency in the review screen */
  sourceText: string;
  confidence: Confidence;
  /** anomalies found for this item ("larger than the total", "qty × rate ≠ amount", …) */
  flags: string[];
}

export type TotalSource = 'labelled' | 'computed' | 'tax_inclusive_subtotal' | 'none';

export interface ParsedReceipt {
  merchant: string | null;
  date: string | null; // YYYY-MM-DD
  time: string | null; // HH:MM
  items: ParsedItem[];
  subtotalPaise: number | null;
  taxPaise: number | null;
  /** true when the printed taxes are already included in the prices/subtotal */
  taxInclusive: boolean;
  discountPaise: number | null;
  chargesPaise: number | null;
  roundOffPaise: number | null;
  totalPaise: number | null;
  totalSource: TotalSource;
  /**
   * A total the user may choose to accept when none could be auto-filled (e.g. the sum
   * of the items when no total line exists). Never applied automatically.
   */
  suggestedTotalPaise: number | null;
  /** Payment method named on the receipt ("Cash Tendered", "UPI", "Card"), if any. */
  paymentMethod: 'upi' | 'cash' | 'card' | 'bank_transfer' | null;
  /** Per-field confidence and evidence. */
  fields: Record<ReceiptField, FieldEvidence>;
  /** 'kot' for kitchen order tickets / order slips that carry no prices */
  documentKind: 'bill' | 'kot';
  /** Human readable notes about uncertain extraction, shown on the review screen. */
  notes: string[];
  rows: string[];
}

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

export interface ParsedItem {
  name: string;
  quantity: number | null;
  unitPricePaise: number | null;
  amountPaise: number;
  /** the OCR row(s) this item came from, for transparency in the review screen */
  sourceText: string;
}

export type TotalSource = 'labelled' | 'computed' | 'items_sum' | 'largest_amount' | 'none';

export interface ParsedReceipt {
  merchant: string | null;
  date: string | null; // YYYY-MM-DD
  time: string | null; // HH:MM
  items: ParsedItem[];
  subtotalPaise: number | null;
  taxPaise: number | null;
  discountPaise: number | null;
  chargesPaise: number | null;
  roundOffPaise: number | null;
  totalPaise: number | null;
  totalSource: TotalSource;
  /** Payment method named on the receipt ("Cash Tendered", "UPI", "Card"), if any. */
  paymentMethod: 'upi' | 'cash' | 'card' | 'bank_transfer' | null;
  /** Human readable notes about uncertain extraction, shown on the review screen. */
  notes: string[];
  rows: string[];
}

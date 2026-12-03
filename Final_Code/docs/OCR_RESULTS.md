# OCR validation on real receipts

## How this was measured

- **Input:** five real receipt photos (the reference images supplied with the improvement brief). Each photo was opened through the app's gallery upload on the Android emulator (Pixel 6 Pro image), and the exact ML Kit output (text lines with bounding boxes and angles) was captured.
- **Fixtures:** those outputs are stored unchanged in `tests/fixtures/real-ocr/*.json`. The only edit is that the customer's name was replaced with "Test Customer".
- **Ground truth:** each field was read by eye from the printed receipt.
- **Pipeline:** the same code the app runs, `buildRowsDetailed` → `parseReceipt` → `buildDraft`. Run it yourself with:

  ```cmd
  npx tsx scripts/ocr-parse.ts
  ```

  The expected values are asserted in `tests/run.ts` (the "real receipt" tests), so any regression fails `npm test`.

Five receipts are far too few to state an accuracy percentage for receipts in general, so none is claimed. The table below says exactly what happened on these five.

**Outcome key**

| Outcome | Meaning |
|---|---|
| ✓ | Filled with the correct value |
| ✓ (Verify) | Correct, but shown at medium confidence so the user checks it |
| ✗ (Verify) | Wrong text filled, but tagged VERIFY with its evidence, not AUTO |
| — | Left empty (the user is asked to enter it) |
| n/a | Not printed on the receipt |

## Per-receipt, per-field results

| Field | Rominus (10 Sep) | Rominus (28 Nov) | Wrapchik (11 Oct) | Domino's (9 Aug) | Burger Singh KOT (2 Nov) |
|---|---|---|---|---|---|
| Merchant | ✗ (Verify) "Rominus Pizza **Arnd** Burger" | ✓ (Verify) | ✗ (Verify) "**Arapchik**" | — | — |
| Date | ✓ | ✓ | ✓ (Verify) | ✓ (Verify) | ✓ (Verify) |
| Time | ✓ (Verify) | ✓ (Verify) | — | ✓ (Verify) | ✓ (Verify) |
| Total | ✓ ₹298.00 AUTO, reconciled | ✓ ₹268.00 AUTO, reconciled | ✓ (Verify) ₹375.00 from the tax-inclusive subtotal | ✓ ₹247.80 AUTO, matches the amount paid | — (a KOT prints no payable amount) |
| Subtotal | ✓ ₹782.00 | ✓ ₹601.00 | ✓ ₹375.00 | — | n/a |
| Tax | n/a | n/a | ✓ ₹9.16, marked inclusive (not added again) | — | n/a |
| Discount | ✓ ₹503.80 | ✓ ₹352.80 | n/a | — | n/a |
| Charges | ✓ ₹20.00 | ✓ ₹20.00 | n/a | — | n/a |
| Round-off | ✓ −₹0.20 | ✓ −₹0.20 | n/a | — | n/a |
| Item amounts | ✓ 4 / 4 | ✓ 4 / 4 | ✓ 4 / 4 | — (none recognised) | n/a (no prices) |
| Payment method | — ("ONLINE PAID" names no method) | — | ✓ Cash | — | — |

### Totals across the five receipts

- **Total amount:** 4 correct and 1 empty, none wrong. The receipt left empty is the KOT, which has no amount to read. Three of the four correct totals were filled AUTO; each of those reconciles with the breakdown or matches the amount paid.
- **Date:** 5 / 5 correct.
- **Time:** 4 correct, 1 empty.
- **Merchant:**
  - 1 correct.
  - 2 filled with an OCR misspelling, both tagged VERIFY.
  - 2 empty.
  - Merchant memory replaces a misspelling with the user's saved name from the second scan of that shop onward. This is covered by a test.
- **Item amounts:** 12 / 12 correct on the three priced bills.
  - Two amounts needed repairs, explained on the item: "259 00" was read as ₹259.00, and "80-00" as ₹80.00.
  - "21500" was resolved to ₹215.00 only because that makes the items add up to the bill amount.
- **Item names:** taken as OCR reads them. Two have OCR errors ("cheesy garic twisty", "Veg.nac.crs.slad") and are editable on the review screen.
- **No field was filled AUTO with a wrong value.**

## Parser changes behind these results

- **Rows:** rotated text is dropped, and so is debris down the left edge of the photo. Row height is kept so that merchant prominence can be scored.
- **Labels:** a normalisation step tolerates typical OCR errors, such as "Tota1", "SUR TOT" and "CEST".
- **Item prices:** follow the receipt's own number style. If the receipt prints decimals, integers are not prices unless the layout proves they are. Leading-zero numbers are never money.
- **Total:** must come from a total-type label. It is only High confidence when it reconciles with the rest of the receipt or matches the amount paid. A sum of the items alone is offered as a suggestion button and never filled in.
- **Anomalies:** an item larger than the total, items that don't add up to the subtotal, or a likely one-digit misread are flagged on screen. They are not silently corrected.

## Known limitations

- **Merchant names in stylised logos** are often misread or missed by ML Kit. Examples are the Wrapchik logo and the Domino's slip.
- **Item categories on unknown restaurants:** categories come from keyword rules. When the shop's type can't be inferred, an item name can steer it wrongly. For example, "Garlic Panir BR" at Wrapchik was suggested as Groceries · Vegetables; it is editable in the review and the correction is learned.
- **On-device check:** all five photos were also run through the installed release APK on the emulator. The review screen showed the same values as the table above.
- **Prices on kitchen order tickets:** a KOT has no prices, so the user enters the amount.
- **Script support:** ML Kit's bundled model reads Latin script only. Hindi or other scripts are not read.
- **Image quality:** faded thermal paper, folds and strong perspective reduce recall. Fields then fall back to empty, by design.
- **Physical camera:** the five photos were tested through gallery upload on the emulator. A physical phone camera has not been tested.

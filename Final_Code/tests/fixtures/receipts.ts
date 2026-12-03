/**
 * Receipt fixtures written the way ML Kit returns text after row reconstruction
 * (one string per visual row). They model common Indian layouts: supermarket with
 * weights and GST, restaurant with service charge and round-off, pharmacy with
 * two-line items and discount, fuel station without items, and a kirana bill
 * without a total line.
 */
export const SUPERMARKET = [
  'AVENUE SUPERMARTS LTD',
  'DMART - KANDIVALI EAST',
  'Shop No 4, Thakur Village Road, Mumbai 400101',
  'GSTIN: 27AACCA8432H1ZQ',
  'TAX INVOICE',
  'Bill No: 1234567 Date: 14/11/2026 18:42',
  'Item Qty Rate Amount',
  '1 AMUL TAAZA MILK 500ML 2 27.00 54.00',
  '2 BANANA ROBUSTA 1.250 48.00 60.00',
  '3 TATA SALT 1KG 1 28.00 28.00',
  '4 DOLO 650 TAB 1 30.50 30.50',
  '5 ONION 2.000 35.00 70.00',
  'Total Qty: 7.25',
  'Sub Total 242.50',
  'CGST @2.5% 3.03',
  'SGST @2.5% 3.03',
  'Round Off -0.06',
  'Net Payable 248.50',
  'Cash 500.00',
  'Change 251.50',
  'You Saved Rs 35.00',
  'Thank you visit again',
];

export const RESTAURANT = [
  'Hotel Saravana Bhavan',
  'No 12, Anna Salai, Chennai 600002',
  'Ph: 044-28461234',
  'GSTIN 33AABCS1234F1Z5',
  'Table No: 7 Covers: 2',
  'Bill No: R-4521 Dt: 01-Dec-2026 13:25',
  'Particulars Qty Amount',
  'Masala Dosa 2 180.00',
  'Filter Coffee 2 80.00',
  'Paneer Butter Masala 1 240.00',
  'Butter Naan 3 165.00',
  'Sub Total 665.00',
  'Service Charge 5% 33.25',
  'CGST 2.5% 16.63',
  'SGST 2.5% 16.63',
  'Grand Total 731.51',
  'Round Off 0.49',
  'Net Amount 732.00',
  'Thank You! Visit Again',
];

export const PHARMACY = [
  'APOLLO PHARMACY',
  'Store: Koramangala, Bangalore',
  'DL No: KA-B12-123456',
  'Bill: AP/23/9876',
  'Date: 28/11/2026',
  'Product',
  'Crocin Advance 500mg Tab',
  '1 x 32.40 32.40',
  'Azithral 500 Tab',
  '1 x 119.50 119.50',
  'Vicks Vaporub 25ml',
  '1 x 98.00 98.00',
  'Gross Amount 249.90',
  'Discount 10% 24.99',
  'Net Amount 224.91',
  'Paid by UPI 224.91',
];

export const FUEL = [
  'BHARAT PETROLEUM',
  'SHREE BALAJI FUEL STATION',
  'Nh 48, Gurugram',
  'Receipt No: 004512',
  'Date: 30/11/26 Time: 08:15',
  'Product: Petrol',
  'Rate (Rs/L): 94.77',
  'Volume (L): 5.28',
  'Amount (Rs): 500.00',
  'Mode: Cash',
  'Thank you',
];

export const KIRANA_NO_TOTAL = [
  'SHARMA GENERAL STORE',
  'Mob 9876543210',
  'Sugar 2kg 90',
  'Toor Dal 1kg 145',
  'Bread 45',
  'Eggs 12 pcs 84',
];

/** Retail bill where GST is printed (inclusive) after the total. */
export const TAX_AFTER_TOTAL = [
  'RELIANCE SMART',
  'Date 02/12/2026',
  'Description Qty Amount',
  'Fortune Sunflower Oil 1L 1 165.00',
  'Aashirvaad Atta 5kg 1 255.00',
  'TOTAL 420.00',
  'GST Summary',
  'CGST 10.00',
  'SGST 10.00',
  'Card 420.00',
];

const fs = require('fs');
const path = require('path');

const { parseReceipt } = require('../src/receipt');

describe('parseReceipt', () => {
  test('parses the supplied receipt into item and adjustment cents', () => {
    const receipt = fs.readFileSync(path.join(__dirname, '..', 'receipt.txt'), 'utf8');

    expect(parseReceipt(receipt)).toEqual({
      items: [
        { name: 'Menú del día', quantity: 3, unitCents: 1350 },
        { name: 'Paella marisco (2 rac.)', quantity: 1, unitCents: 3200 },
        { name: 'Rioja crianza (botella)', quantity: 1, unitCents: 2200 },
        { name: 'Agua mineral', quantity: 2, unitCents: 220 },
        { name: 'Tarta de queso', quantity: 1, unitCents: 650 },
        { name: 'Café solo', quantity: 2, unitCents: 160 },
      ],
      subtotalCents: 10860,
      discountPct: 10,
      discountCents: 1086,
      taxPct: 10,
      taxIncluded: true,
      taxCents: 889,
      totalCents: 9774,
    });
  });

  test('accepts a reusable plain receipt with comma or dot decimals and tax added separately', () => {
    const receipt = [
      '2 Soup 4,00 8,00',
      'SUBTOTAL 8,00',
      'Tax 10% 0,80',
      'TOTAL 8,80',
    ].join('\n');

    expect(parseReceipt(receipt)).toEqual({
      items: [{ name: 'Soup', quantity: 2, unitCents: 400 }],
      subtotalCents: 800,
      discountPct: 0,
      discountCents: 0,
      taxPct: 10,
      taxIncluded: false,
      taxCents: 80,
      totalCents: 880,
    });
  });

  test('defaults missing discount and tax to zero with tax treated as included', () => {
    const receipt = [
      '1 Coffee 2.50 2.50',
      'SUBTOTAL 2.50',
      'TOTAL 2.50',
    ].join('\n');

    expect(parseReceipt(receipt)).toEqual({
      items: [{ name: 'Coffee', quantity: 1, unitCents: 250 }],
      subtotalCents: 250,
      discountPct: 0,
      discountCents: 0,
      taxPct: 0,
      taxIncluded: true,
      taxCents: 0,
      totalCents: 250,
    });
  });

  test('rejects an item whose declared total does not equal quantity times unit price', () => {
    expect(() => parseReceipt([
      '2 Soup 4.00 7.00',
      'SUBTOTAL 7.00',
      'TOTAL 7.00',
    ].join('\n'))).toThrow(/line total|quantity|mismatch/i);
  });

  test('rejects malformed item lines instead of silently dropping a charge', () => {
    expect(() => parseReceipt([
      '1 Soup 4.00 4.00',
      'mystery charge with no amount',
      'SUBTOTAL 4.00',
      'TOTAL 4.00',
    ].join('\n'))).toThrow(/malformed|item|parse/i);
  });

  test('rejects contradictory duplicate totals', () => {
    expect(() => parseReceipt([
      '1 Soup 4.00 4.00',
      'SUBTOTAL 4.00',
      'TOTAL 4.00',
      'TOTAL 5.00',
    ].join('\n'))).toThrow(/duplicate|total|conflict/i);
  });

  test('rejects malformed item text after a summary separator', () => {
    expect(() => parseReceipt([
      '1 Soup 4.00 4.00',
      'SUBTOTAL 4.00',
      '-------',
      'bad item line',
      'TOTAL 4.00',
    ].join('\n'))).toThrow(/malformed|item|parse/i);
  });

  test('rejects unknown monetary charges instead of dropping them', () => {
    expect(() => parseReceipt([
      '1 Soup 4.00 4.00',
      'SUBTOTAL 4.00',
      'Service charge 1.00',
      'TOTAL 5.00',
    ].join('\n'))).toThrow(/unrecognized|charge|malformed/i);
  });

  test('requires a printed total', () => {
    expect(() => parseReceipt([
      '1 Soup 4.00 4.00',
      'SUBTOTAL 4.00',
    ].join('\n'))).toThrow(/total/i);
  });

  test('parses an English discount and included tax amount', () => {
    expect(parseReceipt([
      '1 Soup 4.00 4.00',
      'SUBTOTAL 4.00',
      'Discount 10% -0.40',
      'VAT 10% included 0.36',
      'TOTAL 3.60',
    ].join('\n'))).toEqual({
      items: [{ name: 'Soup', quantity: 1, unitCents: 400 }],
      subtotalCents: 400,
      discountPct: 10,
      discountCents: 40,
      taxPct: 10,
      taxIncluded: true,
      taxCents: 36,
      totalCents: 360,
    });
  });

  test('parses a fixed coupon face value when present', () => {
    expect(parseReceipt([
      '1 Soup 60.00 60.00',
      'SUBTOTAL 60.00',
      'Cupón -50,00',
      'TOTAL 10.00',
    ].join('\n'))).toEqual({
      items: [{ name: 'Soup', quantity: 1, unitCents: 6000 }],
      subtotalCents: 6000,
      discountPct: 0,
      discountCents: 0,
      couponCents: 5000,
      taxPct: 0,
      taxIncluded: true,
      taxCents: 0,
      totalCents: 1000,
    });
  });

  test('rejects uppercase monetary service fees instead of treating them as metadata', () => {
    expect(() => parseReceipt([
      '1 Soup 4.00 4.00',
      'SUBTOTAL 4.00',
      'SERVICE FEE 2.00',
      'TOTAL 6.00',
    ].join('\n'))).toThrow(/unrecognized|charge|malformed/i);
  });

  test('rejects duplicate discount or tax declarations', () => {
    expect(() => parseReceipt([
      '1 Soup 4.00 4.00',
      'SUBTOTAL 4.00',
      'Discount 10% -0.40',
      'Discount 5% -0.20',
      'TOTAL 3.40',
    ].join('\n'))).toThrow(/duplicate|discount|conflict/i);

    expect(() => parseReceipt([
      '1 Soup 4.00 4.00',
      'SUBTOTAL 4.00',
      'VAT 10% included 0.36',
      'VAT 8% included 0.29',
      'TOTAL 4.00',
    ].join('\n'))).toThrow(/duplicate|tax|vat|conflict/i);
  });
});

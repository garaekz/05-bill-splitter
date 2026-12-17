const { splitBill } = require('../src/split');

const dinner = {
  items: [
    { name: 'Menu del dia', quantity: 3, unitCents: 1350, shares: [['Ana'], ['Luis'], ['Marta']] },
    { name: 'Paella', quantity: 1, unitCents: 3200, shares: [['Pablo', 'Sara']] },
    { name: 'Wine', quantity: 1, unitCents: 2200, shares: [['Ana', 'Luis', 'Pablo', 'Sara']] },
    { name: 'Water', quantity: 2, unitCents: 220, shares: [['Marta'], ['Sara']] },
    { name: 'Cheesecake', quantity: 1, unitCents: 650, shares: [['Ana', 'Marta', 'Pablo', 'Sara']] },
    { name: 'Coffee', quantity: 2, unitCents: 160, shares: [['Ana'], ['Pablo']] },
  ], discountPct: 10, taxPct: 10, taxIncluded: true, taxCents: 889, totalCents: 9774,
};

describe('splitBill', () => {
  test('uses the 10% tip default and allocates the full receipt by consumption', () => {
    const result = splitBill(dinner);
    expect(result).toMatchObject({ subtotalCents: 10860, discountCents: 1086, taxCents: 889, totalCents: 9774, tipPct: 10, tipCents: 977, grandTotalCents: 10751 });
    expect(result.people).toEqual([
      { name: 'Ana', amountCents: 2200 }, { name: 'Luis', amountCents: 1881 },
      { name: 'Marta', amountCents: 1716 }, { name: 'Pablo', amountCents: 2447 },
      { name: 'Sara', amountCents: 2507 },
    ]);
  });

  test('accepts an explicit no-tip decision and applies tax after a discount', () => {
    const result = splitBill({ items: [
      { name: 'Ana item', quantity: 1, unitCents: 100, shares: [['Ana']] },
      { name: 'Luis item', quantity: 1, unitCents: 200, shares: [['Luis']] },
    ], discountPct: 10, taxPct: 10, taxIncluded: false, tipPct: 0, totalCents: 297 });
    expect(result).toMatchObject({ subtotalCents: 300, discountCents: 30, taxCents: 27, totalCents: 297, tipPct: 0, tipCents: 0, grandTotalCents: 297 });
    expect(result.people).toEqual([{ name: 'Ana', amountCents: 99 }, { name: 'Luis', amountCents: 198 }]);
  });

  test('applies a personal coupon, pools overflow across remaining positive shares, and reports face value', () => {
    const result = splitBill({ items: [
      { name: 'Ana item', quantity: 1, unitCents: 1000, shares: [['Ana']] },
      { name: 'Luis item', quantity: 1, unitCents: 1000, shares: [['Luis']] },
    ], tipPct: 0, couponsCents: { Ana: 1200 }, couponCents: 1200 });
    expect(result).toMatchObject({ couponCents: 1200, unusedCouponCents: 0, grandTotalCents: 800 });
    expect(result.people).toEqual([{ name: 'Ana', amountCents: 0 }, { name: 'Luis', amountCents: 800 }]);
  });

  test('rounds only fractional shares, giving leftovers to the smallest exact amounts then names', () => {
    const result = splitBill({ items: [{ name: 'Pie', quantity: 1, unitCents: 100, shares: [['Zoe', 'Bea', 'Ari']] }], tipPct: 0 });
    expect(result.people).toEqual([{ name: 'Ari', amountCents: 34 }, { name: 'Bea', amountCents: 33 }, { name: 'Zoe', amountCents: 33 }]);
  });

  const item = { name: 'Item', quantity: 1, unitCents: 100, shares: [['Ana']] };
  test('keeps whole-cent shares intact and rounds up the smallest fractional bill first', () => {
    const result = splitBill({ ...dinner, tipPct: 0 });
    expect(result.people).toEqual([
      { name: 'Ana', amountCents: 2000 }, { name: 'Luis', amountCents: 1710 },
      { name: 'Marta', amountCents: 1560 }, { name: 'Pablo', amountCents: 2225 },
      { name: 'Sara', amountCents: 2279 },
    ]);
  });

  test.each([
    { subtotalCents: 150 }, { taxCents: 20 }, { discountCents: 5 },
    { taxPct: -1 }, { discountPct: 101 }, { taxIncluded: 'false' }, { taxPct: 1e-7 },
    { couponsCents: { Bo: 1 } }, { couponsCents: { Ana: -5 } },
  ])('rejects inconsistent receipt data %j', change => {
    expect(() => splitBill({ items: [item], ...change })).toThrow();
  });

  test('rejects totals too large to report in exact cents', () => {
    expect(() => splitBill({ items: [{ ...item, unitCents: Number.MAX_SAFE_INTEGER }] })).toThrow(/large|safe|range/i);
  });

  test('applies coupons after the percentage discount and before additional tax and tip', () => {
    const result = splitBill({ items: [item, { ...item, shares: [['Bea']] }],
      discountPct: 10, couponsCents: { Ana: 40 }, taxIncluded: false, taxPct: 10, tipPct: 10 });
    expect(result).toMatchObject({ subtotalCents: 200, discountCents: 20, couponCents: 40,
      taxCents: 14, totalCents: 154, tipCents: 15, grandTotalCents: 169 });
    expect(result.people).toEqual([{ name: 'Ana', amountCents: 61 }, { name: 'Bea', amountCents: 108 }]);
  });
  test.each([
    [{ shares: [['Ana', 'Ana']] }, /duplicate/i], [{ quantity: undefined }, /quantity/i],
    [{ quantity: 2 }, /quantity|unit|share/i], [{ shares: [[]] }, /consumer|share|empty/i],
    [{ unitCents: 12.3 }, /cent|integer|price/i],
  ])('rejects incomplete allocations and invalid rates %j', (change, problem) => {
    expect(() => splitBill({ items: [{ ...item, ...change }], tipPct: 0 })).toThrow(problem);
  });

  test.each([31, -1, 1.5, '5%'])('rejects invalid tip %j', (tipPct) => {
    expect(() => splitBill({ items: [item], tipPct })).toThrow(/tip/i);
  });

  test('rejects inconsistent receipt totals and coupon face values', () => {
    expect(() => splitBill({ items: [item], tipPct: 0, totalCents: 999 })).toThrow(/total|reconcil/i);
    expect(() => splitBill({ items: [item], tipPct: 0, couponsCents: { Ana: 20 }, couponCents: 10 })).toThrow(/coupon/i);
  });
});

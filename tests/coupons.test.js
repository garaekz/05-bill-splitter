const { splitBill } = require('../src/split');

const itemFor = (name, cents = 100) => ({ name: `${name} item`, quantity: 1, unitCents: cents, shares: [[name]] });

describe('coupon and cent edge cases', () => {
  test('caps an excess coupon at the whole check and reports the unused face value', () => {
    const result = splitBill({ items: [itemFor('Ana')], tipPct: 0, couponsCents: { Ana: 200 }, couponCents: 200 });
    expect(result).toMatchObject({ grandTotalCents: 0, couponCents: 100, unusedCouponCents: 100 });
    expect(result.people).toEqual([{ name: 'Ana', amountCents: 0 }]);
  });

  test('supports a 100% table discount as a free check', () => {
    const result = splitBill({ items: [itemFor('Ana')], discountPct: 100, tipPct: 0 });
    expect(result).toMatchObject({ subtotalCents: 100, discountCents: 100, totalCents: 0, grandTotalCents: 0 });
    expect(result.people).toEqual([{ name: 'Ana', amountCents: 0 }]);
  });

  test('distributes a one-cent coupon overflow across more than one diner deterministically', () => {
    const result = splitBill({ items: [itemFor('Ana', 1), itemFor('Luis', 1), itemFor('Marta', 1)], tipPct: 0, couponsCents: { Ana: 2 }, couponCents: 2 });
    expect(result).toMatchObject({ grandTotalCents: 1, couponCents: 2, unusedCouponCents: 0 });
    expect(result.people).toEqual([
      { name: 'Ana', amountCents: 0 }, { name: 'Luis', amountCents: 1 }, { name: 'Marta', amountCents: 0 },
    ]);
  });

  test('applies coupons from multiple owners before pooling any overflow', () => {
    const result = splitBill({ items: [itemFor('Ana'), itemFor('Luis'), itemFor('Marta')], tipPct: 0, couponsCents: { Ana: 50, Luis: 25 }, couponCents: 75 });
    expect(result).toMatchObject({ grandTotalCents: 225, couponCents: 75, unusedCouponCents: 0 });
    expect(result.people).toEqual([
      { name: 'Ana', amountCents: 50 }, { name: 'Luis', amountCents: 75 }, { name: 'Marta', amountCents: 100 },
    ]);
  });

  test('lets a coupon cover a fractional personal share without leaving a cent behind', () => {
    const result = splitBill({ items: [{ name: 'Shared', quantity: 1, unitCents: 1, shares: [['Ana', 'Luis']] }], tipPct: 0, couponsCents: { Ana: 1 }, couponCents: 1 });
    expect(result).toMatchObject({ grandTotalCents: 0, couponCents: 1, unusedCouponCents: 0 });
    expect(result.people).toEqual([{ name: 'Ana', amountCents: 0 }, { name: 'Luis', amountCents: 0 }]);
  });

  test('rounds a half-cent percentage discount up to one cent', () => {
    const result = splitBill({ items: [itemFor('Ana', 1)], discountPct: 50, tipPct: 0 });
    expect(result).toMatchObject({ subtotalCents: 1, discountCents: 1, totalCents: 0, grandTotalCents: 0 });
  });
});

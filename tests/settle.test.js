const { settlePayments } = require('../src/settle');

// Amounts owed for food and tip. This isolates payment credits from meal math.
function check(amounts, tipCents = 0) {
  const people = Object.entries(amounts).map(([name, amountCents]) => ({ name, amountCents }));
  const grandTotalCents = Object.values(amounts).reduce((sum, cents) => sum + cents, 0);
  return { people, grandTotalCents, tipCents, totalCents: grandTotalCents - tipCents };
}

test('credits partial payments and splits each remaining debt among net creditors', () => {
  const result = settlePayments(check({ Ana: 1500, Bea: 500, Cy: 1000, Dee: 2000 }),
    { Ana: 2100, Bea: 2300, Cy: 600 });
  expect(result.transfers).toEqual([
    { from: 'Cy', to: 'Ana', amountCents: 100 },
    { from: 'Cy', to: 'Bea', amountCents: 300 },
    { from: 'Dee', to: 'Ana', amountCents: 500 },
    { from: 'Dee', to: 'Bea', amountCents: 1500 },
  ]);
  expect(result.assumedTipCents).toEqual({});
});

test('a provisional tip is distributed proportionally and kept separate from actual payments', () => {
  const bill = check({ Jo: 550, Mo: 550 }, 100);
  const provisional = settlePayments(bill, { Jo: 750, Mo: 250 });
  expect(provisional.assumedTipCents).toEqual({ Jo: 75, Mo: 25 });
  expect(provisional.transfers).toEqual([{ from: 'Mo', to: 'Jo', amountCents: 275 }]);
  const confirmed = settlePayments(bill, { Jo: 750, Mo: 350 });
  expect(confirmed.assumedTipCents).toEqual({});
  expect(confirmed.transfers).toEqual([{ from: 'Mo', to: 'Jo', amountCents: 200 }]);
});

test('cent remainders do not overpay any creditor, including a non-dining payer', () => {
  const result = settlePayments(check({ Cy: 1, Dee: 1, Eve: 1 }), { Al: 1, Bo: 2 });
  expect(result.transfers?.length).toBe(3);
  expect(result.transfers.map(t => t.from).sort()).toEqual(['Cy', 'Dee', 'Eve']);
  expect(result.transfers.map(t => t.to).sort()).toEqual(['Al', 'Bo', 'Bo']);
  expect(result.transfers.every(t => t.amountCents === 1)).toBe(true);
});

test('no transfers are due if everyone covered their own meal or the check is free', () => {
  expect(settlePayments(check({ Ana: 100 }), { Ana: 100 }).transfers).toEqual([]);
  expect(settlePayments(check({ Ana: 0 }), {}).transfers).toEqual([]);
});

test.each([{}, { Ana: 99 }, { Ana: 101 }, { Ana: -1, Mo: 101 }, { Ana: 99.5, Mo: 0.5 },
  { '': 100 }, [100], null])('rejects invalid or unreconciled payments %j', payments => {
  expect(() => settlePayments(check({ Ana: 100 }), payments)).toThrow(/payment|paid|payer/i);
});

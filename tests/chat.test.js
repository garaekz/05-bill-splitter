const fs = require('node:fs');
const path = require('node:path');
const { parseChat } = require('../src/chat');

const receiptItems = [
  { name: 'Menú del día', quantity: 3, unitCents: 1350 },
  { name: 'Paella marisco (2 rac.)', quantity: 1, unitCents: 3200 },
  { name: 'Rioja crianza (botella)', quantity: 1, unitCents: 2200 },
  { name: 'Agua mineral', quantity: 2, unitCents: 220 },
  { name: 'Tarta de queso', quantity: 1, unitCents: 650 },
  { name: 'Café solo', quantity: 2, unitCents: 160 },
];

describe('parseChat', () => {
  test('turns the supplied conversation into one assignment per physical unit', () => {
    // Catches parsers that count mentions instead of respecting quantities and
    // shared-item participants, or that treat the tip question as a charge.
    const chat = fs.readFileSync(path.join(__dirname, '..', 'group-chat.md'), 'utf8');

    const parsed = parseChat(chat, receiptItems);

    expect(parsed.paymentsCents).toEqual({ Ana: 9774 });
    expect(parsed).not.toHaveProperty('payer');
    expect(parsed).not.toHaveProperty('paidCents');
    expect(parsed.items).toEqual([
      {
        name: 'Menú del día',
        quantity: 3,
        unitCents: 1350,
        shares: [['Ana'], ['Luis'], ['Marta']],
      },
      {
        name: 'Paella marisco (2 rac.)',
        quantity: 1,
        unitCents: 3200,
        shares: [['Pablo', 'Sara']],
      },
      {
        name: 'Rioja crianza (botella)',
        quantity: 1,
        unitCents: 2200,
        shares: [['Ana', 'Luis', 'Pablo', 'Sara']],
      },
      {
        name: 'Agua mineral',
        quantity: 2,
        unitCents: 220,
        shares: [['Marta'], ['Sara']],
      },
      {
        name: 'Tarta de queso',
        quantity: 1,
        unitCents: 650,
        shares: [['Ana', 'Marta', 'Pablo', 'Sara']],
      },
      {
        name: 'Café solo',
        quantity: 2,
        unitCents: 160,
        shares: [['Ana'], ['Pablo']],
      },
    ]);
    expect(parsed.issues).toEqual([]);
    expect(parsed).not.toHaveProperty('tipPct');
  });

  test('accepts a compact plain-text conversation and expands quantities', () => {
    // Catches parsers that only understand Markdown speaker formatting or leave
    // a quantity as one shared item instead of producing physical units.
    const items = [
      { name: 'Pizza', quantity: 2, unitCents: 1200 },
      { name: 'Water', quantity: 1, unitCents: 200 },
    ];
    const parsed = parseChat(
      'Ana: I paid €26.00.\nAna: 1 x Pizza.\nLuis: 1 x Pizza and Water.',
      items,
    );

    expect(parsed.paymentsCents).toEqual({ Ana: 2600 });
    expect(parsed.items).toEqual([
      { name: 'Pizza', quantity: 2, unitCents: 1200, shares: [['Ana'], ['Luis']] },
      { name: 'Water', quantity: 1, unitCents: 200, shares: [['Luis']] },
    ]);
    expect(parsed.issues).toEqual([]);
  });

  test('records ambiguity when an item or its consumers cannot be resolved', () => {
    // Catches unsafe guessing that silently assigns an unmentioned item.
    const parsed = parseChat(
      'Ana: We had something tasty.\nLuis: I think someone had the dessert.',
      [{ name: 'Dessert', quantity: 1, unitCents: 500 }],
    );

    expect(parsed.items).toEqual([
      { name: 'Dessert', quantity: 1, unitCents: 500, shares: [[]] },
    ]);
    expect(parsed.issues.length).toBeGreaterThan(0);
    expect(parsed.issues.join(' ')).toMatch(/dessert|consumer|assign/i);
  });

  test('keeps credible payments from multiple people', () => {
    const parsed = parseChat(
      'Ana: I paid €10.00.\nLuis: I paid €10.00 too.\nAna: Pizza.',
      [{ name: 'Pizza', quantity: 1, unitCents: 1000 }],
    );

    expect(parsed.paymentsCents).toEqual({ Ana: 1000, Luis: 1000 });
    expect(parsed.issues).toEqual([]);
  });

  test('flags conflicting amounts from the same person', () => {
    const parsed = parseChat('Ana: I paid €10.00.\nAna: I paid €12.00.', []);
    expect(parsed.paymentsCents).toEqual({});
    expect(parsed.issues.join(' ')).toMatch(/payment|amount|conflict/i);
  });

  test('extracts explicit tip percentages but ignores questions and customary language', () => {
    expect(parseChat('Ana: Tip 15%.', []).tipPct).toBe(15);
    expect(parseChat('Ana: We left a 15% tip.', []).tipPct).toBe(15);
    expect(parseChat('Ana: I tipped 12%.', []).tipPct).toBe(12);
    expect(parseChat('Ana: Do we add the tip?\nLuis: We usually leave 10% in cash.', []).tipPct).toBeUndefined();
    expect(parseChat('Ana: No tip.', []).tipPct).toBe(0);
  });

  test('flags conflicting explicit tip statements', () => {
    const parsed = parseChat('Ana: Tip 10%.\nLuis: We left a 15% tip.', []);
    expect(parsed.tipPct).toBeUndefined();
    expect(parsed.issues.join(' ')).toMatch(/tip|conflict/i);
  });

  test('does not treat questions or third-party payment mentions as payments', () => {
    const parsed = parseChat('Ana: Did Luis pay €10?\nLuis: The restaurant paid €2.', []);
    expect(parsed.paymentsCents).toEqual({});
  });

  test('attributes payments only to a first-person speaker claim', () => {
    expect(parseChat('Bob: Ana paid €10.\nAna: I never paid €10.', []).paymentsCents).toEqual({});
  });

  test('keeps valid item claims when another sentence is a question or denial', () => {
    const result = parseChat('Jo: Soup. Did you have soup? I didn’t have soup.', [
      { name: 'Soup', quantity: 1, unitCents: 400 },
    ]);
    expect(result.items[0].shares).toEqual([['Jo']]);
    expect(result.issues).toEqual([]);
  });

  test('an item question or denial is not an order, even beside a positive claim', () => {
    const result = parseChat('Jo: Soup? No bread.\nMo: I didn’t eat soup. Bread.\nBo: Soup.', [
      { name: 'Soup', quantity: 1, unitCents: 400 }, { name: 'Bread', quantity: 1, unitCents: 100 },
    ]);
    expect(result.items.map(item => item.shares)).toEqual([[['Bo']], [['Mo']]]);
    expect(result.issues).toEqual([]);
  });

  test('a direct tip claim identifies the payer while a rate alone does not', () => {
    expect(parseChat('Jo: Tipped 15%.', [])).toMatchObject({ tipPct: 15, tipPayer: 'Jo' });
    expect(parseChat('Mo: I left a 12% tip.', [])).toMatchObject({ tipPct: 12, tipPayer: 'Mo' });
    const rate = parseChat('Ana: 18% tip.', []);
    expect(rate.tipPct).toBe(18);
    expect(rate.tipPayer).toBeUndefined();
  });

  test('flags two people claiming the full tip for review', () => {
    const result = parseChat('Jo: I tipped 10%.\nBo: I tipped 10%.', []);
    expect(result.issues.join(' ')).toMatch(/tip/i);
  });

  test('accepts timestamped pasted messages without adding dates to payer names', () => {
    const text = '[18/11/2026, 21:42:17] Jo: Soup. I paid €8.00.\n18/11/2026, 21:43 - Mo: Soup.';
    const result = parseChat(text, [{ name: 'Soup', quantity: 2, unitCents: 400 }]);
    expect(result.items[0].shares).toEqual([['Jo'], ['Mo']]);
    expect(result.paymentsCents).toEqual({ Jo: 800 });
  });

  test('asks for review when two different receipt lines have overlapping names', () => {
    const result = parseChat('Jo: I had Green Tea.\nMo: Tea.', [
      { name: 'Tea', quantity: 1, unitCents: 200 },
      { name: 'Green Tea', quantity: 1, unitCents: 300 },
    ]);
    expect(result.issues.join(' ')).toMatch(/tea/i);
  });

  test('extracts an explicit tip from a message that also contains a question', () => {
    expect(parseChat('Ana: Do we add the tip? We left a 15% tip.', []).tipPct).toBe(15);
  });

  test('flags a shared statement that covers multiple units for review', () => {
    const result = parseChat('A: I shared Taco with B.\nB: I shared Taco with A.', [
      { name: 'Taco', quantity: 2, unitCents: 400 },
    ]);
    expect(result.issues.join(' ')).toMatch(/shared|portion|manual|review/i);
  });

  test('a sharing claim without a second identifiable consumer needs review', () => {
    const result = parseChat('Jo: I shared Soup with Mo.', [
      { name: 'Soup', quantity: 1, unitCents: 400 },
    ]);
    expect(result.issues.join(' ')).toMatch(/soup/i);
  });

  test('does not bill a question or guess who got a second unit', () => {
    const result = parseChat('Jo: Soup.\nMo: Did you have soup?', [
      { name: 'Soup', quantity: 2, unitCents: 400 },
    ]);
    expect(result.issues).toEqual(expect.arrayContaining([expect.stringMatching(/soup/i)]));
    expect(result.items[0].shares.flat()).not.toContain('Mo');
  });

  test('a diner can explicitly claim multiple portions', () => {
    const result = parseChat('Jo: 2 x Taco.\nMo: Taco.', [
      { name: 'Taco', quantity: 3, unitCents: 400 },
    ]);
    expect(result).toMatchObject({ items: [{ shares: [['Jo'], ['Jo'], ['Mo']] }] });
    expect(result.issues).toEqual([]);
  });

  test('reports surplus claims instead of silently dropping consumers', () => {
    const result = parseChat('Jo: Taco.\nJo: Taco.', [
      { name: 'Taco', quantity: 1, unitCents: 400 },
    ]);
    expect(result.issues.join(' ')).toMatch(/too many|surplus|more consumers|quantity/i);
  });

  test('matches whole item names, so tea does not match steak', () => {
    const result = parseChat('Jo: Tea.', [
      { name: 'Tea', quantity: 1, unitCents: 200 },
      { name: 'Steak', quantity: 1, unitCents: 1200 },
    ]);
    expect(result.items[0].shares).toEqual([['Jo']]);
    expect(result.items[1].shares).toEqual([[]]);
    expect(result.issues.join(' ')).toMatch(/steak/i);
  });
});

const { spawnSync } = require('node:child_process');
const { readFileSync, mkdtempSync, writeFileSync, unlinkSync, rmdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..');
const chat = readFileSync(path.join(root, 'group-chat.md'), 'utf8');
const run = (args = [], input = '') => spawnSync(process.execPath, ['cli.js', ...args], {
  cwd: root, encoding: 'utf8', input, timeout: 5000,
});

function readJson(result) {
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  expect(result.stdout).toMatch(/^\s*\{/);
  return JSON.parse(result.stdout);
}

test('shows who consumed each item, what each friend owes and the payer’s own share', () => {
  const result = run();
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  expect(result.stdout).toMatch(/Rioja.*Ana.*Luis.*Pablo.*Sara/);
  expect(result.stdout).toMatch(/Ana.*€22\.00/);
  expect(result.stdout).toMatch(/Luis.*Ana.*€18\.81/);
  expect(result.stdout).toMatch(/Marta.*Ana.*€17\.16/);
  expect(result.stdout).toMatch(/Pablo.*Ana.*€24\.47/);
  expect(result.stdout).toMatch(/Sara.*Ana.*€25\.07/);
  expect(result.stdout).toMatch(/Ana.*€85\.51/);
  expect(result.stdout).toMatch(/Ana.*€97\.74/);
  expect(result.stdout).toMatch(/€107\.51/);
  expect(result.stdout).toMatch(/tax.*included.*€8\.89/i);
  expect(result.stdout).toMatch(/tip.*10%.*€9\.77/i);
  expect(result.stdout).toMatch(/assumed/i);
});

test('uses a different receipt and chat from disk with a tip override and explicit tip payer', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'bill test '));
  const receiptPath = path.join(dir, 'dinner.txt');
  const chatPath = path.join(dir, 'chat.md');
  writeFileSync(receiptPath, '2 Soup 4.00 8.00\n1 Bread 2.00 2.00\nSUBTOTAL 10.00\nTax 10% 1.00\nTOTAL 11.00');
  writeFileSync(chatPath, 'Jo: Soup and Bread. Tip 15%.\nMo: Soup and Bread.');
  try {
    const result = readJson(run(['--receipt', receiptPath, '--chat', chatPath, '--payer', 'Jo', '--tip', '12', '--tip-payer', 'Mo', '--json']));
    expect(result).toMatchObject({
      totalCents: 1100, tipCents: 132, grandTotalCents: 1232,
      paymentsCents: { Jo: 1100, Mo: 132 },
      transfers: [{ from: 'Mo', to: 'Jo', amountCents: 484 }],
    });
    expect(result.assumedTipCents).toEqual({});
    const stated = readJson(run(['--receipt', receiptPath, '--chat', chatPath, '--payer', 'Jo', '--json']));
    expect(stated.tipCents).toBe(165);
  } finally {
    unlinkSync(receiptPath);
    unlinkSync(chatPath);
    rmdirSync(dir);
  }
});

test('accepts pasted chat on stdin and exports only the reviewable bill, never the raw conversation', () => {
  const draft = readJson(run(['--chat', '-', '--draft'], chat));
  expect(draft).toMatchObject({ paymentsCents: { Ana: 9774 }, totalCents: 9774, issues: [] });
  expect(JSON.stringify(draft)).not.toContain('loyalty card');
  const settled = readJson(run(['--bill', '-', '--json'], JSON.stringify(draft)));
  expect(settled.grandTotalCents).toBe(10751);
  expect(settled.assumedTipCents).toEqual({ Ana: 977 });
  expect(settled.transfers).toContainEqual({ from: 'Luis', to: 'Ana', amountCents: 1881 });
});

test('blocks missing consumers until the draft is reviewed and corrected', () => {
  const partial = chat.replace('a water,', '');
  const failure = run(['--chat', '-'], partial);
  expect(failure.status).toBe(1);
  expect(failure.stdout).toBe('');
  expect(failure.stderr).toMatch(/agua mineral/i);
  expect(failure.stderr).toContain('--draft');
  const draft = readJson(run(['--chat', '-', '--draft'], partial));
  expect(draft.issues.length).toBeGreaterThan(0);
  expect(run(['--bill', '-'], JSON.stringify(draft)).status).toBe(1);
  draft.items.find(item => item.name === 'Agua mineral').shares = [['Marta'], ['Sara']];
  draft.issues = [];
  const result = readJson(run(['--bill', '-', '--json'], JSON.stringify(draft)));
  expect(result.transfers).toContainEqual({ from: 'Sara', to: 'Ana', amountCents: 2507 });
});

test('actual amounts covering the tip replace the provisional credit; multiple creditors are paid', () => {
  const result = readJson(run(['--paid', 'Ana=57.51', '--paid', 'Sara=50', '--json']));
  expect(result.assumedTipCents).toEqual({});
  expect(result.paymentsCents).toEqual({ Ana: 5751, Sara: 5000 });
  expect(result.transfers).toHaveLength(6);
  expect(result.transfers.filter(t => t.to === 'Sara').reduce((n, t) => n + t.amountCents, 0)).toBe(2493);
});

test('assigns a printed coupon to its owner and shares excess proportionally', () => {
  const files = ['--receipt', 'examples/coupon-receipt.txt', '--chat', 'examples/coupon-chat.txt'];
  const draft = readJson(run([...files, '--draft']));
  expect(draft.couponCents).toBe(5000);
  expect(run(files).stderr).toContain('--coupon');
  const result = readJson(run(['--bill', '-', '--coupon', 'Al=50', '--json'], JSON.stringify(draft)));
  expect(result.people).toEqual([
    { name: 'Al', amountCents: 0 }, { name: 'Bo', amountCents: 3520 }, { name: 'Cy', amountCents: 5280 },
  ]);
  expect(result.tipCents).toBe(800);
  expect(result.transfers).toEqual([
    { from: 'Cy', to: 'Al', amountCents: 4800 },
    { from: 'Cy', to: 'Bo', amountCents: 480 },
  ]);
});

test.each([['1', 98], ['30', 2932]])('accepts boundary rate %s', (rate, amount) => {
  const result = readJson(run(['--tip', rate, '--json']));
  expect(result.tipCents).toBe(amount);
});

test('does not issue settlement instructions for a conflicting payment amount', () => {
  const result = run(['--chat', '-'], chat.replace('97.74', '98.74'));
  expect(result.status).toBe(1);
  expect(result.stdout).toBe('');
  expect(result.stderr).toMatch(/paid|payment/i);
});

test('credits an explicit tip once when the payments already include it', () => {
  const allPaid = chat.replace('€97.74', '€107.51') + '\nAna: I tipped 10%.';
  const result = readJson(run(['--chat', '-', '--json'], allPaid));
  expect(result.paymentsCents).toEqual({ Ana: 10751 });
  expect(result.assumedTipCents).toEqual({});
  expect(result.tipPayer).toBe('Ana');
});

test('a different friend can explicitly cover the tip in the chat', () => {
  const result = readJson(run(['--chat', '-', '--json'], chat + '\nSara: I tipped 10%.'));
  expect(result.paymentsCents).toEqual({ Ana: 9774, Sara: 977 });
  expect(result.assumedTipCents).toEqual({});
  expect(result.transfers).toContainEqual({ from: 'Sara', to: 'Ana', amountCents: 1530 });
});

test('a stated tip payer cannot contradict the recorded payments including tip', () => {
  const paid = chat.replace('€97.74', '€107.51') + '\nSara: I tipped 10%.';
  const result = run(['--chat', '-'], paid);
  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(/tip/i);
});

test.each([
  ['--tip', 'ten'], ['--tip', '-2'], ['--tip', ''],
  ['--bill', '-', '--chat', '-'], ['--paid', 'Ana=nan'],
  ['--paid', 'Ana=97.74', '--payer', 'Ana'], ['--coupon', 'Ana=-5'],
  ['--unknown'], ['--payer', 'SomeoneElse'], ['--bill', '-'],
])('rejects invalid input %# without a stack trace', (...args) => {
  const result = run(args, 'invalid');
  expect(result.status).toBe(1);
  expect(result.stdout).toBe('');
  expect(result.stderr).toMatch(/error/i);
  expect(result.stderr).not.toMatch(/\n\s+at /);
});

test.each(['0', '12.5', '31'])('explains the whole-number tip limit for %s', tip => {
  const result = run(['--tip', tip]);
  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(/tip.*1.*30/i);
});

test('documents both conversation input and editable bills in help', () => {
  const result = run(['--help']);
  expect(result.status).toBe(0);
  expect(result.stdout).toContain('--chat');
  expect(result.stdout).toContain('--bill');
  expect(result.stdout).toContain('--draft');
});

#!/usr/bin/env node
'use strict';

const { readFileSync } = require('node:fs');
const { parseArgs } = require('node:util');
const { parseReceipt } = require('./src/receipt');
const { parseChat } = require('./src/chat');
const { splitBill } = require('./src/split');
const { settlePayments } = require('./src/settle');

const usage = [
  'Split a restaurant bill by consumption (EUR)',
  '',
  '  node cli.js [--receipt FILE] [--chat FILE] [--payer NAME] [--tip PCT]',
  '  node cli.js --chat - --draft > dinner.local.json',
  '  node cli.js --bill dinner.local.json [--tip PCT] [--json]',
  '',
  '  --receipt FILE   Itemized text receipt (default receipt.txt)',
  '  --chat FILE      Name: message or **Name:** message (default group-chat.md)',
  '  --payer NAME     Supply the payer when missing from the conversation',
  '  --paid NAME=EUR  Set actual payments, e.g. --paid Jo=25 --paid Mo=15',
  '  --coupon NAME=EUR  Assign a fixed coupon, e.g. --coupon Jo=50',
  '  --tip PCT        Override the tip with a whole percent, 1 to 30 (default 10)',
  '  --tip-payer NAME Credit a separate tip payment to this person',
  '  --draft          Print editable JSON with any unresolved assignments',
  '  --bill FILE      Read reviewed JSON instead of parsing receipt and chat',
  '  --json           Print the settlement as JSON with amounts in cents',
  '  --help, -h       Show these instructions',
  '',
  'Use - for standard input. To finish pasting, press Ctrl+Z then Enter on',
  'Windows, or Ctrl+D on macOS and Linux.',
].join('\n');

function read(file) {
  const bytes = readFileSync(file === '-' ? 0 : file);
  // Windows PowerShell can redirect output to UTF-16LE files.
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf16le' : 'utf8';
  return bytes.toString(encoding).replace(/^\uFEFF/, '');
}

function amounts(options, flag) {
  const entries = new Map();
  for (const pair of options) {
    const match = pair.match(/^([^=]+)=(\d+)(?:[.,](\d{1,2}))?$/);
    if (!match || !match[1].trim()) throw new Error('Use --' + flag + ' NAME=AMOUNT, e.g. Jo=12.50');
    const name = match[1].trim();
    const cents = Number(match[2]) * 100 + Number((match[3] || '').padEnd(2, '0'));
    entries.set(name, (entries.get(name) || 0) + cents);
  }
  return Object.fromEntries(entries);
}

function loadBill(options) {
  const { receipt = 'receipt.txt', chat = 'group-chat.md' } = options;
  let bill;
  if (options.bill !== undefined) {
    if (options.receipt !== undefined || options.chat !== undefined || options.draft) {
      throw new Error('Use --bill separately from --receipt, --chat and --draft.');
    }
    bill = JSON.parse(read(options.bill));
  } else {
    if (receipt === '-' && chat === '-') throw new Error('Only one file can come from standard input.');
    const check = parseReceipt(read(receipt));
    bill = { ...check, ...parseChat(read(chat), check.items) };
  }

  if (options.paid) bill.paymentsCents = amounts(options.paid, 'paid');
  if (options.coupon) bill.couponsCents = amounts(options.coupon, 'coupon');
  if (options['tip-payer'] !== undefined) bill.tipPayer = options['tip-payer'];
  if (options.payer !== undefined) {
    if (Object.keys(bill.paymentsCents || {}).length) {
      throw new Error('Use --payer only for a missing payment. Use --paid to replace payments.');
    }
    bill.payer = options.payer;
  }
  if (options.tip !== undefined) {
    if (!/^\d+$/.test(options.tip) || Number(options.tip) < 1 || Number(options.tip) > 30) {
      throw new Error('Use --tip with a whole percentage from 1 to 30.');
    }
    bill.tipPct = Number(options.tip);
  }
  return bill;
}

function settle(bill) {
  if (bill.issues?.length) {
    throw new Error('Check the assignments with --draft and correct them before using --bill.\n' +
      bill.issues.join('\n'));
  }
  if (bill.couponCents && !bill.couponsCents) {
    throw new Error('Specify who supplied the coupon with --coupon NAME=AMOUNT.');
  }
  const result = splitBill(bill);
  let payments = bill.paymentsCents ?? {};
  if (bill.payer && !Object.keys(payments).length) payments = { [bill.payer]: result.totalCents };
  if (bill.tipPayer !== undefined) {
    const name = bill.tipPayer;
    if (typeof name !== 'string' || !name.trim()) throw new Error('Enter a tip payer name.');
    const checkPaid = Object.values(payments).reduce((sum, cents) => sum + cents, 0);
    const prior = Object.hasOwn(payments, name) ? payments[name] : 0;
    if (checkPaid === result.totalCents) {
      payments = { ...payments, [name]: prior + result.tipCents };
    } else if (checkPaid !== result.grandTotalCents || prior < result.tipCents) {
      throw new Error('The tip payer disagrees with the supplied payments. Check --paid amounts.');
    }
  }
  const settlement = settlePayments(result, payments);
  return { ...bill, ...result, paymentsCents: payments, tipDefaulted: bill.tipPct === undefined, ...settlement };
}

const euros = cents => (cents < 0 ? '−€' : '€') + (Math.abs(cents) / 100).toFixed(2);

function report(bill) {
  const { items, people, taxIncluded, taxPct = 0, tipPct, discountPct = 0 } = bill;
  const row = (label, cents) => '  ' + label.padEnd(28) + euros(cents).padStart(10);
  const assumed = Object.entries(bill.assumedTipCents);
  const lines = [
    'Who had what   (+ shared, / separate units)',
    ...items.map(item => {
      const groups = item.shares.map(consumers => consumers.join(' + ')).join(' / ');
      return `  ${item.quantity} × ${euros(item.unitCents)}  ${item.name}  →  ${groups}`;
    }),
    '',
    'Receipt',
    row('Subtotal', bill.subtotalCents),
    row(`Discount (${discountPct}%)`, -bill.discountCents),
  ];
  if (bill.couponCents) lines.push(row('Coupons applied', -bill.couponCents));
  if (bill.unusedCouponCents) lines.push(row('Unused coupon value', bill.unusedCouponCents));
  lines.push(
    row(`Tax (${taxPct}%, ${taxIncluded ? 'included' : 'added'})`, bill.taxCents),
    row('Check total', bill.totalCents),
    row(`Tip (${tipPct}%${bill.tipDefaulted ? ', default' : ''})`, bill.tipCents),
    row('Total with tip', bill.grandTotalCents),
    '',
    'Individual shares',
    ...people.map(person => row(person.name, person.amountCents)),
    '',
    'Payments',
    ...Object.entries(bill.paymentsCents).map(([name, cents]) => row(name + ' paid', cents)),
    ...assumed.map(([name, cents]) => row('Tip assumed paid by ' + name, cents)),
  );
  if (assumed.length) lines.push('  Confirm who covered the tip with --tip-payer NAME.');
  lines.push('', assumed.length ? 'Provisional reimbursements' : 'Reimbursements');
  const credits = new Map();
  for (const { from, to, amountCents } of bill.transfers) {
    lines.push(row(from + ' owes ' + to, amountCents));
    credits.set(to, (credits.get(to) || 0) + amountCents);
  }
  if (!credits.size) lines.push('  Everyone is settled.');
  for (const [name, cents] of credits) lines.push(row(name + ' receives', cents));
  return lines.join('\n');
}

function main() {
  const { values } = parseArgs({ options: {
    receipt: { type: 'string' }, chat: { type: 'string' }, payer: { type: 'string' },
    paid: { type: 'string', multiple: true }, coupon: { type: 'string', multiple: true },
    'tip-payer': { type: 'string' },
    tip: { type: 'string' }, bill: { type: 'string' }, draft: { type: 'boolean' },
    json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) return usage;
  const bill = loadBill(values);
  if (values.draft) return JSON.stringify(bill, null, 2);
  const result = settle(bill);
  return values.json ? JSON.stringify(result, null, 2) : report(result);
}

try {
  console.log(main());
} catch (error) {
  console.error('Error: ' + error.message);
  process.exitCode = 1;
}

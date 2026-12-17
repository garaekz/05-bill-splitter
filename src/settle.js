'use strict';

// Round a transfer in cents without changing anyone's already settled share.
// For each debtor the weights are the amounts still due to the creditors.
function distribute(amount, balances) {
  const total = BigInt(balances.reduce((sum, row) => sum + row.cents, 0));
  const parts = balances.map(({ name, cents }) => {
    const product = BigInt(amount) * BigInt(cents);
    return { name, cents: Number(product / total), remainder: product % total };
  });
  const left = amount - parts.reduce((sum, row) => sum + row.cents, 0);
  const ranked = [...parts].sort((a, b) => Number(b.remainder - a.remainder));
  for (let i = 0; i < left; i++) ranked[i].cents++;
  return parts;
}

function settlePayments(bill, paymentsCents) {
  if (!paymentsCents || typeof paymentsCents !== 'object' || Array.isArray(paymentsCents)) {
    throw new Error('Payments must map payer names to amounts in cents.');
  }
  const payments = Object.entries(paymentsCents).map(([name, cents]) => {
    if (!name.trim() || !Number.isSafeInteger(cents) || cents < 0) {
      throw new Error('Invalid payment. Use a name and a non-negative number of cents.');
    }
    return { name, cents };
  }).sort((a, b) => a.name.localeCompare(b.name));
  const paid = payments.reduce((sum, payment) => sum + payment.cents, 0);
  if (paid === 0 && bill.grandTotalCents > 0) {
    throw new Error('Missing payment. Specify --payer NAME or --paid NAME=AMOUNT.');
  }
  if (paid !== bill.totalCents && paid !== bill.grandTotalCents) {
    throw new Error('Payments must cover the check exactly, either before or including the tip.');
  }

  const provisional = paid < bill.grandTotalCents ? distribute(bill.tipCents, payments) : [];
  const balances = new Map(bill.people.map(person => [person.name, -person.amountCents]));
  for (const { name, cents } of [...payments, ...provisional]) {
    balances.set(name, (balances.get(name) || 0) + cents);
  }
  const creditors = [];
  const debtors = [];
  for (const [name, cents] of balances) {
    if (cents > 0) creditors.push({ name, cents });
    if (cents < 0) debtors.push({ name, cents: -cents });
  }
  creditors.sort((a, b) => a.name.localeCompare(b.name));
  debtors.sort((a, b) => a.cents - b.cents || a.name.localeCompare(b.name));

  const transfers = [];
  for (const debtor of debtors) {
    const portions = distribute(debtor.cents, creditors);
    for (const [index, { name, cents }] of portions.entries()) {
      if (cents === 0) continue;
      transfers.push({ from: debtor.name, to: name, amountCents: cents });
      creditors[index].cents -= cents;
    }
  }
  return {
    assumedTipCents: Object.fromEntries(provisional.filter(p => p.cents).map(p => [p.name, p.cents])),
    transfers,
  };
}

module.exports = { settlePayments };

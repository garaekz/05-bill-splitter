'use strict';

const FULL_RATE = 10000n; // basis points
const roundHalfUp = (amount, divisor) => (amount + divisor / 2n) / divisor;

function rate(value, name) {
  if (typeof value !== 'number' || value > 100 || !/^\d+(?:\.\d{1,2})?$/.test(String(value))) {
    throw new Error(`${name} must be from 0 to 100 with at most two decimal places.`);
  }
  return BigInt(Math.round(value * 100));
}

function cents(value, name) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${name} must be non-negative integer cents within the safe range.`);
  }
  return BigInt(value);
}

function reconcile(printed, actual, name) {
  if (printed !== undefined && cents(printed, name) !== actual) {
    throw new Error(`${name} does not reconcile with the receipt.`);
  }
}

function lcm(a, b) {
  let x = a, y = b;
  while (y) [x, y] = [y, x % y];
  return (a / x) * b;
}

function consumption(items) {
  if (!Array.isArray(items) || !items.length) throw new Error('Items are required.');
  let scale = 1n;
  let subtotal = 0n;
  const units = [];
  for (const item of items) {
    if (!Number.isSafeInteger(item?.quantity) || item.quantity <= 0) {
      throw new Error('Quantity must be a positive integer.');
    }
    if (!Array.isArray(item.shares) || item.shares.length !== item.quantity) {
      throw new Error(`Assign each unit of ${item.name} once. Quantity and shares must match.`);
    }
    const price = cents(item.unitCents, 'Unit price');
    subtotal += BigInt(item.quantity) * price;
    for (const share of item.shares) {
      if (!Array.isArray(share) || !share.length) throw new Error(`Missing consumer for ${item.name}.`);
      if (new Set(share).size !== share.length || share.some(name => typeof name !== 'string' || !name.trim())) {
        throw new Error(`Duplicate or invalid consumer for ${item.name}.`);
      }
      scale = lcm(scale, BigInt(share.length));
      units.push({ price, share });
    }
  }
  // A common denominator keeps thirds, quarters, etc. exact until final allocation.
  const weights = new Map();
  for (const { price, share } of units) {
    const portion = price * (scale / BigInt(share.length));
    for (const name of share) weights.set(name, (weights.get(name) || 0n) + portion);
  }
  return { weights, subtotal, scale };
}

function applyCoupons(weights, scale, subtotal, discounted, coupons) {
  if (!coupons || typeof coupons !== 'object' || Array.isArray(coupons)) {
    throw new Error('Coupons must map names to amounts in cents.');
  }
  const balances = new Map();
  for (const [name, weight] of weights) balances.set(name, weight * discounted);
  let face = 0n;
  for (const [name, value] of Object.entries(coupons)) {
    if (!weights.has(name)) throw new Error(`Unknown coupon owner ${name}.`);
    const coupon = cents(value, 'Coupon');
    face += coupon;
    // Discounted share = weight * discounted / (scale * subtotal).
    const balance = balances.get(name) - coupon * scale * subtotal;
    balances.set(name, balance > 0n ? balance : 0n);
  }
  // Allocate the reduced check among only the positive balances. This spreads
  // any overflow at one common rate without rounding intermediate credits.
  const applied = face < discounted ? face : discounted;
  return { balances, face, applied };
}

function allocate(total, balances) {
  const denominator = [...balances.values()].reduce((sum, weight) => sum + weight, 0n);
  const people = [];
  const fractional = [];
  let remaining = total;
  for (const [name, weight] of balances) {
    const product = weight * total;
    const floor = total ? product / denominator : 0n;
    const person = { name, amountCents: Number(floor) };
    people.push(person);
    remaining -= floor;
    if (total && product % denominator) fractional.push({ person, weight });
  }
  fractional.sort((a, b) => a.weight === b.weight
    ? a.person.name.localeCompare(b.person.name)
    : a.weight < b.weight ? -1 : 1);
  for (let i = 0; i < remaining; i++) fractional[i].person.amountCents++;
  return people.sort((a, b) => a.name.localeCompare(b.name));
}

function splitBill(input) {
  const { discountPct = 0, taxPct = 0, taxIncluded = true, tipPct = 10, couponsCents = {} } = input;
  if (typeof taxIncluded !== 'boolean') throw new Error('taxIncluded must be true or false.');
  if (!Number.isInteger(tipPct) || tipPct < 0 || tipPct > 30) {
    throw new Error('Tip must be a whole percent from 1 to 30, or 0 for an explicit no-tip bill.');
  }

  const { weights, scale, subtotal } = consumption(input.items);
  reconcile(input.subtotalCents, subtotal, 'Subtotal');
  const discount = roundHalfUp(subtotal * rate(discountPct, 'Discount'), FULL_RATE);
  reconcile(input.discountCents, discount, 'Discount');
  const discounted = subtotal - discount;
  const { balances, face, applied } = applyCoupons(weights, scale, subtotal, discounted, couponsCents);
  reconcile(input.couponCents, face, 'Coupon face value');

  const taxable = discounted - applied;
  const taxRate = rate(taxPct, 'Tax');
  const tax = roundHalfUp(taxable * taxRate, taxIncluded ? FULL_RATE + taxRate : FULL_RATE);
  reconcile(input.taxCents, tax, 'Tax');
  const total = taxIncluded ? taxable : taxable + tax;
  reconcile(input.totalCents, total, 'Total');
  const tip = roundHalfUp(total * BigInt(tipPct), 100n);
  const grandTotal = total + tip;
  if ([subtotal, face, grandTotal].some(n => n > Number.MAX_SAFE_INTEGER)) {
    throw new Error('Bill exceeds the safe integer range for cents.');
  }
  return {
    subtotalCents: Number(subtotal), discountCents: Number(discount),
    couponCents: Number(applied), unusedCouponCents: Number(face - applied),
    taxCents: Number(tax), taxIncluded, totalCents: Number(total),
    tipPct, tipCents: Number(tip), grandTotalCents: Number(grandTotal),
    people: allocate(grandTotal, balances),
  };
}

module.exports = { splitBill };

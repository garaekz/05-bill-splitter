'use strict';

function cents(value) {
  const raw = String(value).trim();
  const normalized = raw.includes(',')
    ? raw.replace(/\./g, '').replace(',', '.')
    : raw;
  // Receipt amounts have at most two decimal places. Keep parsing strict.
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) {
    throw new Error(`Invalid monetary amount: ${value}`);
  }
  return Math.round(Number(normalized) * 100);
}

function percentage(value) {
  const match = String(value).replace(',', '.').match(/^\d+(?:\.\d{1,2})?$/);
  if (!match) throw new Error(`Invalid percentage: ${value}`);
  return Number(match[0]);
}

function parseReceipt(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Receipt text is required');
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const items = [];
  let subtotalCents = null;
  let discountPct = 0;
  let discountCents = 0;
  let discountSeen = false;
  let couponCents;
  let taxPct = 0;
  let taxCents = 0;
  let taxSeen = false;
  let taxIncluded = true;
  let totalCents = null;
  let itemSection = false;

  for (const line of lines) {
    const item = line.match(/^(\d{1,5})\s+(.+?)\s+(\d+(?:[.,]\d{1,2}))\s+(\d+(?:[.,]\d{1,2}))$/);
    if (item) {
      const quantity = Number(item[1]);
      if (quantity < 1 || quantity > 10000) throw new Error('Invalid item quantity');
      const unitCents = cents(item[3]);
      const lineCents = cents(item[4]);
      if (unitCents * quantity !== lineCents) {
        throw new Error(`Line total mismatch for ${item[2]}`);
      }
      items.push({ name: item[2].trim(), quantity, unitCents });
      itemSection = true;
      continue;
    }

    let match;
    if ((match = line.match(/^SUBTOTAL\s+([\d.,]+)$/i))) {
      if (subtotalCents !== null && subtotalCents !== cents(match[1])) throw new Error('Contradictory duplicate subtotal');
      subtotalCents = cents(match[1]); continue;
    }
    if ((match = line.match(/^(?:TOTAL|GRAND\s+TOTAL)\s+([\d.,]+)$/i))) {
      const parsedTotal = cents(match[1]);
      if (totalCents !== null && totalCents !== parsedTotal) throw new Error('Contradictory duplicate total');
      totalCents = parsedTotal; continue;
    }
    if ((match = line.match(/^(?:Dto\.?|Discount)\b.*?(\d+(?:[.,]\d{1,2})?)%\s+(-?[\d.,]+)$/i))) {
      if (discountSeen) throw new Error('Duplicate discount declaration');
      discountPct = percentage(match[1]);
      discountCents = cents(match[2].replace('-', ''));
      discountSeen = true; continue;
    }
    if ((match = line.match(/^(?:Coupon|Cup[oó]n)\s+(-?[\d.,]+)$/i))) {
      const parsedCoupon = cents(match[1].replace('-', ''));
      if (couponCents !== undefined && couponCents !== parsedCoupon) throw new Error('Contradictory duplicate coupon');
      couponCents = parsedCoupon;
      continue;
    }
    if ((match = line.match(/^(?:IVA|VAT|Tax)\s+(\d+(?:[.,]\d{1,2})?)%\s*(?:incluido|included)?\s*([\d.,]+)?$/i))) {
      if (!match[2]) throw new Error('Tax amount is required');
      if (taxSeen) throw new Error('Duplicate tax declaration');
      taxPct = percentage(match[1]);
      taxIncluded = /incluido|included/i.test(line);
      if (match[2]) taxCents = cents(match[2]);
      taxSeen = true; continue;
    }
    if (/^[-=_.\s]+$/.test(line)) { continue; }

    // Header and payment/footer metadata are intentionally ignored.
    if (!itemSection || /^(?:TABERNA|C\/|Mesa\b|Pagado\b|¡Gracias|Gracias|Comensales\b)/.test(line)) continue;
    throw new Error(`Malformed or unrecognized receipt item line: ${line}`);
  }

  if (!items.length) throw new Error('Receipt contains no items');
  if (subtotalCents === null) subtotalCents = items.reduce((sum, item) => sum + item.quantity * item.unitCents, 0);
  if (totalCents === null) throw new Error('Receipt total is required');
  const result = { items, subtotalCents, discountPct, discountCents, taxPct, taxIncluded, taxCents, totalCents };
  if (couponCents !== undefined) result.couponCents = couponCents;
  return result;
}

module.exports = { parseReceipt };

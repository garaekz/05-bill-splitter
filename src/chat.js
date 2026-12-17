'use strict';

const MAX_QUANTITY = 1000;

function normalize(value) {
  return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/['’]/g, '').replace(/\([^)]*\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

function messagesFrom(text) {
  const messages = [];
  let current;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim().replace(/\*\*/g, '')
      .replace(/^\[?\d{1,4}[./-]\d{1,2}[./-]\d{1,4},?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?(?:\]\s*|\s+-\s+)/i, '');
    const match = line.match(/^([^:\n]+?):\s*(.*)$/);
    if (match && !line.startsWith('#')) {
      current = { name: match[1].trim(), text: match[2].trim() };
      messages.push(current);
    } else if (current && line) current.text += ` ${line}`;
  }
  return messages;
}

function aliasesFor(item) {
  const base = normalize(item.name);
  const aliases = [base];
  for (const [pattern, alias] of [
    [/menu del dia/, 'menu'], [/paella marisco/, 'paella'], [/rioja crianza/, 'wine'],
    [/agua mineral/, 'water'], [/tarta de queso/, 'cake'], [/cafe solo/, 'coffee'],
  ]) if (pattern.test(base)) aliases.push(alias);
  return aliases;
}

function mentionInClause(clause, item) {
  const normalized = normalize(clause);
  return aliasesFor(item).some(alias => new RegExp(`(?:^| )${alias.replace(/ /g, '\\s+')}(?: |$)`).test(normalized));
}

function statements(text) {
  return text.split(/(?<=[.!?])\s+/).filter(sentence => !sentence.includes('?'));
}

function itemClauses(text, item) {
  return statements(text).flatMap(sentence => sentence.split(/[,;]+/))
    .filter(clause => mentionInClause(clause, item));
}

function isNegativeClause(clause, item) {
  const normalized = normalize(clause);
  if (/\b(?:someone|something|anyone)\b/.test(normalized) || /^(?:did|do|does|who|can|should|would|could)\b/.test(normalized)) return true;
  for (const alias of aliasesFor(item)) {
    if (!normalized.includes(alias)) continue;
    if (new RegExp(`\\b(?:no|not|without|didnt|did not|never|avoid)\\s+(?:[a-z0-9]+\\s+){0,2}${alias}\\b`).test(normalized)) return true;
  }
  return false;
}

function explicitCount(clause, item) {
  const aliases = aliasesFor(item).map(alias => alias.replace(/ /g, '[^a-z0-9]+')).join('|');
  const match = normalize(clause).match(new RegExp(`\\b(\\d+)\\s*(?:x|portions?|units?)?\\s*(?:${aliases})\\b`));
  return match ? Number(match[1]) : 1;
}

function sharedConsumers(clause, speaker, people) {
  const others = people.filter(person => new RegExp(`\\b${person.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(clause) && person !== speaker);
  return /\b(?:shared|with|and i)\b/i.test(clause) && others.length ? [speaker, ...others] : [speaker];
}

function extractPayments(messages, issues) {
  const byPerson = new Map();
  for (const message of messages) {
    for (const clause of statements(message.text)) {
      const match = clause.trim().match(/(?:^paid\b|\bi\s+paid\b)[^€]*€\s*(\d+(?:[.,]\d{1,2})?)/i);
      if (!match) continue;
      const cents = Math.round(Number(match[1].replace(',', '.')) * 100);
      if (!byPerson.has(message.name)) byPerson.set(message.name, []);
      byPerson.get(message.name).push(cents);
    }
  }
  const paymentsCents = Object.create(null);
  for (const [name, amounts] of byPerson) {
    if (new Set(amounts).size > 1) issues.push(`Conflicting payment amounts for ${name}`);
    else paymentsCents[name] = amounts[0];
  }
  return paymentsCents;
}

function extractTip(messages, issues) {
  const rates = new Set();
  const payers = new Set();
  for (const message of messages) {
    for (const clause of statements(message.text)) {
      if (/\b(?:usually|normally|maybe|should)\b/i.test(clause)) continue;
      if (/\bno\s+tip\b/i.test(clause)) {
        rates.add(0);
        continue;
      }
      const rate = clause.match(/\btip(?:ped)?\s*:?\s*(\d+(?:[.,]\d+)?)\s*%/i)
        || clause.match(/(\d+(?:[.,]\d+)?)\s*%\s*tip\b/i);
      if (!rate) continue;
      rates.add(Number(rate[1].replace(',', '.')));
      if (/^(?:i\s+)?(?:tipped|left)\b/i.test(clause)) payers.add(message.name);
    }
  }
  if (rates.size > 1 || payers.size > 1) {
    issues.push('Conflicting tip statements. Check the percentage and who paid.');
    return {};
  }
  const result = {};
  if (rates.size) result.tipPct = [...rates][0];
  if (payers.size) result.tipPayer = [...payers][0];
  return result;
}

function parseChat(text, items) {
  if (!Array.isArray(items)) throw new Error('items must be an array');
  const messages = messagesFrom(text);
  const people = [...new Set(messages.map(message => message.name).filter(Boolean))];
  const issues = [];
  const paymentsCents = extractPayments(messages, issues);
  const tip = extractTip(messages, issues);
  const parsedItems = items.map(item => {
    if (items.some(other => other !== item && aliasesFor(other).some(alias => mentionInClause(alias, item)))) {
      issues.push('Overlapping receipt names. Check the assignments for ' + item.name);
    }
    const claims = [];
    let shared = false;
    for (const message of messages) {
      for (const clause of itemClauses(message.text, item)) {
        if (isNegativeClause(clause, item)) continue;
        const count = explicitCount(clause, item);
        if (!Number.isInteger(count) || count < 1 || count > MAX_QUANTITY) {
          issues.push(`Invalid quantity for ${item.name}`); continue;
        }
        const consumers = sharedConsumers(clause, message.name, people);
        if (/\bshared\b/i.test(clause)) shared = true;
        for (let index = 0; index < count; index += 1) claims.push(consumers);
      }
    }
    const singletonNames = claims.filter(claim => claim.length === 1).flat();
    const repeatedSingleton = item.quantity === 1 && new Set(singletonNames).size < singletonNames.length;
    const multiUnitShared = item.quantity > 1 && claims.some(claim => claim.length > 1);
    if (multiUnitShared) issues.push(`Shared multi-unit allocation for ${item.name} needs review`);
    if ((item.quantity > 1 && claims.length > item.quantity) || repeatedSingleton) issues.push(`Too many consumers or portions claimed for ${item.name}`);
    const consumers = new Set(claims.flat());
    if (shared && consumers.size < 2) issues.push('Check who shared ' + item.name);
    let shares;
    if (item.quantity === 1) {
      shares = [people.filter(name => consumers.has(name))];
    } else {
      // Preserve any suggested group for review instead of splitting it across units.
      claims.sort((a, b) => people.indexOf(a[0]) - people.indexOf(b[0]));
      shares = Array.from({ length: item.quantity }, (_, i) => claims[i] || []);
    }
    if (shares.some(share => share.length === 0)) issues.push(`Missing consumers for ${item.name}`);
    return { name: item.name, quantity: item.quantity, unitCents: item.unitCents, shares };
  });
  return { items: parsedItems, issues: [...new Set(issues)], paymentsCents, ...tip };
}

exports.parseChat = parseChat;

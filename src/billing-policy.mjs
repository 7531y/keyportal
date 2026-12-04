// Executable specification only. No persistence or atomic admission is implemented here.
// Precision follows the reviewed Zhongshu NUMERIC(38,12) domain rule.
const SCALE = 10n ** 12n;
const MAX = 10n ** 38n - 1n;
const MONEY = /^(-?)(0|[1-9]\d{0,25})(?:\.(\d{1,12}))?$/;

export function parseMoney(value) {
  if (typeof value !== 'string') throw new Error('INVALID_MONEY');
  const match = MONEY.exec(value);
  if (!match) throw new Error('INVALID_MONEY');
  const result = BigInt(match[2]) * SCALE + BigInt((match[3] ?? '').padEnd(12, '0'));
  return match[1] ? -result : result;
}

export function formatMoney(value) {
  if (typeof value !== 'bigint' || value > MAX || value < -MAX) throw new Error('MONEY_OVERFLOW');
  const magnitude = value < 0n ? -value : value;
  return `${value < 0n ? '-' : ''}${magnitude / SCALE}.${(magnitude % SCALE).toString().padStart(12, '0')}`;
}

function nonnegative(value) {
  const amount = parseMoney(value);
  if (amount < 0n) throw new Error('NEGATIVE_AMOUNT');
  return amount;
}

export function assessSpending(input) {
  if (!input || !['prepaid', 'postpaid'].includes(input.mode)) throw new Error('INVALID_MODE');
  if (!Array.isArray(input.blocks) || input.blocks.some(b => !['manual', 'security', 'overdue', 'reconciliation'].includes(b))) {
    throw new Error('INVALID_BLOCKS');
  }
  const held = nonnegative(input.held);
  const request = nonnegative(input.request);
  if (request === 0n) throw new Error('ZERO_RESERVATION');
  const base = input.mode === 'prepaid'
    ? parseMoney(input.balance)
    : nonnegative(input.creditLimit) - nonnegative(input.unpaid);
  const available = base - held;
  const availableText = formatMoney(available);
  if (input.blocks.length) return { allowed: false, reason: 'ACCOUNT_BLOCKED', available: availableText };
  if (available < request) return { allowed: false, reason: 'INSUFFICIENT_FUNDS', available: availableText };
  return { allowed: true, reason: null, available: availableText };
}

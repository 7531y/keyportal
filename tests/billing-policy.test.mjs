import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMoney, formatMoney, assessSpending } from '../src/billing-policy.mjs';

test('small usage charges accumulate exactly', () => {
  assert.equal(formatMoney(parseMoney('0.1') + parseMoney('0.2')), '0.300000000000');
  assert.equal(formatMoney(parseMoney('0.000000000001') * 1000000n), '0.000001000000');
});
test('reject ambiguous, floating, excess precision and out-of-range money', () => {
  for (const input of [0.1, '1e3', '01', ' 1', 'NaN', '0.0000000000001', '100000000000000000000000000']) {
    assert.throws(() => parseMoney(input));
  }
  assert.throws(() => formatMoney(10n ** 38n), /OVERFLOW/);
});
test('prepaid uses balance less existing reservations', () => {
  const account = { mode: 'prepaid', balance: '760', held: '60', request: '700', blocks: [] };
  assert.deepEqual(assessSpending(account), { allowed: true, reason: null, available: '700.000000000000' });
  assert.equal(assessSpending({ ...account, request: '700.000000000001' }).allowed, false);
});
test('postpaid counts all unpaid charges and pending reservations', () => {
  const account = { mode: 'postpaid', creditLimit: '5000', unpaid: '2000', held: '100', request: '2900', blocks: [] };
  assert.equal(assessSpending(account).available, '2900.000000000000');
  assert.equal(assessSpending({ ...account, request: '2901' }).allowed, false);
});
test('funding cannot override manual, security, overdue or reconciliation block', () => {
  for (const block of ['manual', 'security', 'overdue', 'reconciliation']) {
    assert.equal(assessSpending({ mode: 'prepaid', balance: '100000', held: '0', request: '1', blocks: [block] }).reason, 'ACCOUNT_BLOCKED');
  }
});
test('negative balance refuses admission; invalid inputs fail closed', () => {
  assert.equal(assessSpending({ mode: 'prepaid', balance: '-1', held: '0', request: '1', blocks: [] }).allowed, false);
  const base = { mode: 'prepaid', balance: '100', held: '0', request: '1', blocks: [] };
  for (const change of [{ mode: 'unknown' }, { held: '-1' }, { request: '0' }, { blocks: ['unknown'] }, { blocks: null }]) {
    assert.throws(() => assessSpending({ ...base, ...change }));
  }
});

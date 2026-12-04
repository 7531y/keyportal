// Read-only verification of the completed paid run. Never submits a video.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { LocalApi, baseUrl } from './local-api.mjs';
const root = 'D:/CodexData/KeyPortal-Public';
const report = JSON.parse(readFileSync(`${root}/live-pilot/20261112-prepaid-live/report.json`, 'utf8'));
const secrets = JSON.parse(readFileSync(`${root}/secrets/20261112-prepaid-live.json`, 'utf8'));
assert.equal(report.budget.closed, true);
assert.equal(report.passed, true);
let checks = 0;
for (const credentials of secrets.users) {
  const api = new LocalApi(); const { user } = await api.login(credentials);
  const current = (await api.ok('GET', '/api/keyportal/self')).data;
  const expected = report.finalAccounts.find(item => item.userId === user.id);
  for (const field of ['balance', 'held', 'spent', 'frozen', 'test_only']) { assert.equal(current.wallet[field], expected[field]); checks++; }
  for (const task of report.tasks.filter(item => item.userId === user.id)) {
    const actual = current.tasks.find(item => item.id === task.id);
    assert.equal(actual.status, 'succeeded'); assert.equal(actual.charge, task.billing.charge_cny); checks += 2;
  }
  const native = (await api.ok('GET', '/api/user/self')).data;
  assert.equal(native.quota, 0); assert.equal(native.used_quota, 0); checks += 2;
}
const task = report.tasks[0], key = secrets.keys.find(item => item.id === task.keyId);
const response = await fetch(baseUrl + '/v1/contents/generations/tasks/' + task.id, { headers: { authorization: 'Bearer ' + key.key }, redirect: 'error', signal: AbortSignal.timeout(20000) });
assert.equal(response.status, 200); assert.equal((await response.json()).status, 'succeeded'); checks++;
const result = { passed: true, checks, at: new Date().toISOString(), scope: 'saved wallets, holds, task charges, frozen state, native quota unused, exhausted Key result without bridge' };
writeFileSync(`${root}/test/prepaid-persistence-report.json`, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));

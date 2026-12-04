import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { LocalApi, baseUrl } from '../scripts/local-api.mjs';
import { models, meta } from '../plugins/ctyun-preview.mjs';

const report = { date: new Date().toISOString(), mode: 'local-synthetic-only', checks: [] };
const credentials = JSON.parse(readFileSync('D:/CodexData/KeyPortal-Public/secrets/local-accounts.json', 'utf8'));
const admin = new LocalApi();
const customer = new LocalApi();
const other = new LocalApi();
await admin.login(credentials.admin);
const userA = (await customer.login(credentials.customer)).user;
const anonymous = new LocalApi();
function checked(name, condition) {
  assert.equal(Boolean(condition), true, name);
  report.checks.push({ name, passed: true }); console.log(`PASS ${name}`);
}
function denied(result) { return result.status >= 400 || result.body.success === false || Boolean(result.body.error); }
async function quota(user, amount) {
  await admin.ok('POST', '/api/user/manage', { id: user.id, action: 'add_quota', mode: 'override', value: amount });
}
async function key(api, name, allowed = 'kp-mock-text,' + models.join(',')) {
  await api.ok('POST', '/api/token/', { name, expired_time: -1, remain_quota: 1000000, unlimited_quota: false, model_limits_enabled: true, model_limits: allowed });
  const list = await api.ok('GET', '/api/token/?p=1&page_size=100');
  const token = list.data.items.find(item => item.name === name);
  const secret = await api.ok('POST', `/api/token/${token.id}/key`);
  return { id: token.id, key: secret.data.key };
}
async function relay(token, path, body) {
  const response = await fetch(baseUrl + path, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${token.key}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
  const result = await response.json();
  return { status: response.status, body: result };
}

try {
  const active = await admin.ok('GET', `/api/plugin/task/${meta.key}`);
  checked('installed adapter matches tested version', active.data.meta.version === meta.version);
  checked('public registration rejected', denied(await anonymous.request('POST', '/api/user/register', { username: 'notallowed', password: 'Test-Only-Strong-Password!4' })));
  checked('anonymous customer data rejected', denied(await anonymous.request('GET', '/api/user/self')));
  checked('customer cannot list admin users', denied(await customer.request('GET', '/api/user/')));
  const suffix = randomBytes(3).toString('hex');
  const isolate = { username: `it${suffix}`, password: randomBytes(24).toString('base64url') + '!a1' };
  await admin.ok('POST', '/api/user/', { ...isolate, role: 1, display_name: '隔离验收客户' });
  const userB = (await other.login(isolate)).user;
  checked('admin creates second isolated customer', userB.id !== userA.id);
  await quota(userA, 1000000);
  const tokenA = await key(customer, `acceptance-${suffix}`);
  const tokenB = await key(other, `isolation-${suffix}`);
  checked('customer self-service key creation', Boolean(tokenA.key));
  checked('cross-customer key read rejected', denied(await other.request('GET', `/api/token/${tokenA.id}`)));
  checked('cross-customer key secret rejected', denied(await other.request('POST', `/api/token/${tokenA.id}/key`)));
  checked('cross-customer key deletion rejected', denied(await other.request('DELETE', `/api/token/${tokenA.id}`)));
  checked('zero balance blocks new request', denied(await relay(tokenB, '/v1/chat/completions', { model: 'kp-mock-text', messages: [{ role: 'user', content: 'Local synthetic acceptance' }] })));
  checked('unapproved model blocked', denied(await relay(tokenA, '/v1/chat/completions', { model: 'not-approved', messages: [{ role: 'user', content: 'Local synthetic acceptance' }] })));
  const before = (await customer.ok('GET', '/api/user/self')).data;
  const completion = await relay(tokenA, '/v1/chat/completions', { model: 'kp-mock-text', messages: [{ role: 'user', content: 'Local synthetic acceptance' }] });
  checked('subkey relays through real gateway to mock', completion.status === 200 && completion.body.usage?.total_tokens === 15);
  checked('upstream key absent from customer response', !JSON.stringify(completion.body).includes('kp_mock_only'));
  const stream = await fetch(baseUrl + '/v1/chat/completions', { method: 'POST', headers: { authorization: `Bearer ${tokenA.key}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: 'kp-mock-text', messages: [{ role: 'user', content: 'Local synthetic stream acceptance' }], stream: true }) });
  checked('stream reaches DONE', stream.status === 200 && (await stream.text()).includes('[DONE]'));
  const after = (await customer.ok('GET', '/api/user/self')).data;
  checked('two requests charged once each', before.quota - after.quota === 1000);
  const logs = await customer.ok('GET', '/api/log/self?p=1&page_size=100');
  checked('customer sees own usage records', logs.data.items.some(item => item.model_name === 'kp-mock-text'));
  const logsB = await other.ok('GET', '/api/log/self?p=1&page_size=100');
  checked('other customer cannot see A consumption', !logsB.data.items.some(item => item.type === 2));
  const submitted = [];
  for (const model of models) {
    const response = await relay(tokenA, '/v1/contents/generations/tasks', { model, content: [{ type: 'text', text: 'A red ceramic cup on a plain white table.' }], duration: 5, generate_audio: false });
    checked(`${model} task accepted`, response.status === 200 && typeof response.body.id === 'string');
    submitted.push({ model, id: response.body.id });
  }
  checked('task ID query isolated by customer', denied(await relay(tokenB, '/v1/contents/generations/tasks/' + submitted[0].id)));
  checked('task cancellation unsupported', (await fetch(baseUrl + '/v1/contents/generations/tasks/' + submitted[0].id, { method: 'DELETE', headers: { authorization: `Bearer ${tokenA.key}` } })).status >= 400);
  const deadline = Date.now() + 90000;
  for (const task of submitted) {
    let result;
    do {
      result = await relay(tokenA, '/v1/contents/generations/tasks/' + task.id);
      if (result.body.status === 'succeeded' || result.body.status === 'failed') break;
      await delay(1500);
    } while (Date.now() < deadline);
    checked(`${task.model} task completes with usage`, result.body.status === 'succeeded' && result.body.usage?.total_tokens === 108900);
    checked(`${task.model} keeps public task ID and exact model`, result.body.id === task.id && result.body.model === task.model && !task.id.startsWith('cgt-mock-'));
  }
  const settled = (await customer.ok('GET', '/api/user/self')).data;
  const taskList = (await customer.ok('GET', '/api/task/self?p=1&page_size=100')).data;
  const taskItems = Array.isArray(taskList) ? taskList : taskList.items;
  checked('video tasks expose canonical text-to-video actions', submitted.every(task => taskItems.some(item => item.task_id === task.id && item.action === 'text_to_video')));
  checked('four video tasks each charged once', after.quota - settled.quota === 2000);
  const repeat = await relay(tokenA, '/v1/contents/generations/tasks/' + submitted[0].id);
  const repeated = (await customer.ok('GET', '/api/user/self')).data;
  checked('repeated terminal query does not charge again', repeat.body.status === 'succeeded' && repeated.quota === settled.quota);
  await customer.ok('DELETE', `/api/token/${tokenA.id}`);
  checked('revoked key rejects new requests', denied(await relay(tokenA, '/v1/chat/completions', { model: 'kp-mock-text', messages: [{ role: 'user', content: 'Local revocation check' }] })));
  report.persistence = { userId: userA.id, quota: repeated.quota, taskIds: submitted.map(task => task.id) };
} finally {
  writeFileSync('D:/CodexData/KeyPortal-Public/test/gateway-report.json', JSON.stringify(report, null, 2));
}

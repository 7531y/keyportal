// One explicitly authorized paid acceptance run. Never reset its persistent budget.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { LocalApi, baseUrl } from './local-api.mjs';
import { startPilotBridge } from './live-pilot-bridge.mjs';
import { parseMoney, formatMoney } from '../src/billing-policy.mjs';

// Paid historical runners are intentionally opt-in in the public source snapshot.
if (process.env.KEYPORTAL_ENABLE_PAID_TESTS !== 'I_ACCEPT_PAID_VIDEO_COSTS' || !process.env.KEYPORTAL_PROVIDER_KEY_FILE) {
  throw new Error('PAID_TESTS_DISABLED: inspect HANDOFF.md and obtain a fresh budget before explicitly configuring a private key file');
}

const root = 'D:/CodexData/KeyPortal-Public', run = '20261112-prepaid-live';
const dir = `${root}/live-pilot/${run}`, privateFile = `${root}/secrets/${run}.json`;
if (existsSync(dir) || existsSync(privateFile)) throw new Error('RUN_ALREADY_EXISTS: inspect it; never reset or automatically repeat paid submissions');
const models = ['cdance2.5-0807', 'cdance2.0-0807', 'cdance2.0-fast-0807', 'cdance2.0-mini-0807'];
const rates = ['70', '46', '37', '23'];
const prompt = 'A red ceramic cup stands on a wooden table in daylight.';
assert.doesNotMatch(prompt, /延续|承接|接上|上一段|下一段|前一镜|后续镜头|沿用|继承|同一镜头|同一动作|\b(old|previous|next|continue|carry over|handoff)\b/i);
mkdirSync(`${dir}/responses`, { recursive: true });
const secrets = { users: [], keys: [] };
const saveSecrets = () => writeFileSync(privateFile, JSON.stringify(secrets, null, 2), { mode: 0o600 });
saveSecrets();
const report = { run, startedAt: new Date().toISOString(), capSeconds: 100, plannedSeconds: 30, pricing: 'verified provider cost; all customer credits are TEST funds', rates: Object.fromEntries(models.map((m, i) => [m, rates[i]])), checks: [], tasks: [] };
const saveReport = () => writeFileSync(`${dir}/report.json`, JSON.stringify(report, null, 2));
const check = (name, passed, details = {}) => { report.checks.push({ name, passed: Boolean(passed), ...details }); saveReport(); console.log(`${passed ? 'PASS' : 'FAIL'} ${name}`); assert.ok(passed, name); };
const admin = new LocalApi(), clients = [];
let bridge, seed = 11122000;
const path = '/v1/contents/generations/tasks';
const body = (model = models[3]) => ({ model, content: [{ type: 'text', text: prompt }], duration: 5, resolution: '720p', ratio: '16:9', generate_audio: false, watermark: false, seed: seed++ });
async function relay(key, method, route, request, ref) {
  const response = await fetch(baseUrl + route, { method, headers: { authorization: 'Bearer ' + key.key, 'content-type': 'application/json', connection: 'close', ...(ref ? { 'Idempotency-Key': ref } : {}) }, body: request ? JSON.stringify(request) : undefined, redirect: 'error', signal: AbortSignal.timeout(90000) });
  return { status: response.status, body: await response.json() };
}
async function customer(suffix) {
  const credentials = { username: 'kpprepaid' + suffix, password: 'Kp!' + randomBytes(24).toString('base64url') };
  secrets.users.push(credentials); saveSecrets();
  await admin.ok('POST', '/api/user/', { ...credentials, role: 1, display_name: '金额真实验收 ' + suffix.toUpperCase() });
  const user = (await admin.ok('GET', '/api/user/?p=1&page_size=100')).data.items.find(u => u.username === credentials.username);
  await admin.ok('POST', '/api/user/manage', { id: user.id, action: 'add_quota', mode: 'override', value: 0 });
  await admin.ok('POST', '/api/keyportal/admin/enable', { user_id: user.id });
  const api = new LocalApi(); await api.login(credentials); const c = { id: user.id, api }; clients.push(c); return c;
}
async function key(c, name, limit) {
  await c.api.ok('POST', '/api/token/', { name, expired_time: -1, remain_quota: 0, unlimited_quota: true, model_limits_enabled: true, model_limits: models.join(',') });
  const row = (await c.api.ok('GET', '/api/token/?p=1&page_size=100')).data.items.find(k => k.name === name);
  const result = { id: row.id, owner: c.id, key: (await c.api.ok('POST', `/api/token/${row.id}/key`)).data.key };
  secrets.keys.push(result); saveSecrets(); await c.api.ok('PUT', '/api/keyportal/keys/limit', { token_id: row.id, limit }); return result;
}
async function view(c) { return (await c.api.ok('GET', '/api/keyportal/self')).data; }
async function credit(c, amount, suffix) { return admin.ok('POST', '/api/keyportal/admin/credit', { user_id: c.id, amount, reference: run + '-TEST-' + suffix }); }
async function denial(name, k, req, ref) {
  const before = bridge.guard.state.attempts.length, response = await relay(k, 'POST', path, req, ref);
  check(name, response.status === 409 && bridge.guard.state.attempts.length === before, { httpStatus: response.status, forwarded: bridge.guard.state.attempts.length - before });
}
function record(name, c, k, req, result) {
  assert.equal(result.status, 200); assert.match(result.body.id, /^kpt_/);
  const task = { name, id: result.body.id, model: req.model, seconds: 5, seed: req.seed, userId: c.id, keyId: k.id, status: 'submitted' };
  report.tasks.push(task); saveReport(); console.log('SUBMITTED ' + name); return task;
}
async function submit(name, c, k, req, ref) { return record(name, c, k, req, await relay(k, 'POST', path, req, ref)); }
async function poll(task, k) {
  const deadline = Date.now() + 15 * 60 * 1000;
  while (Date.now() < deadline) {
    const response = await relay(k, 'GET', path + '/' + task.id); assert.equal(response.status, 200);
    const data = response.body;
    if (['succeeded', 'failed', 'needs_reconciliation'].includes(data.status)) {
      Object.assign(task, { status: data.status, usage: data.usage, billing: data.billing, videoAvailable: Boolean(data.content?.video_url) }); saveReport();
      check(task.name + ' succeeded with actual token billing', data.status === 'succeeded' && task.videoAvailable && data.model === task.model && Number.isSafeInteger(data.usage?.total_tokens) && data.usage.total_tokens > 0);
      const expected = parseMoney(rates[models.indexOf(task.model)]) * BigInt(data.usage.total_tokens) / 1000000n;
      check(task.name + ' exact at-cost settlement', parseMoney(data.billing.charge_cny) === expected, { tokens: data.usage.total_tokens, charge: data.billing.charge_cny });
      return data;
    }
    await delay(5000);
  }
  throw new Error('PENDING_TASK_REQUIRES_RECONCILIATION');
}
try {
  await admin.login(JSON.parse(readFileSync(`${root}/secrets/local-accounts.json`, 'utf8')).admin);
  for (let i = 0; i < models.length; i++) await admin.ok('POST', '/api/keyportal/admin/prices', { model: models[i], cost_per_million: rates[i], sale_per_million: rates[i], reserve_tokens: 150000, evidence: '2026-11-12 https://ctxirang.ctyun.cn/maas/inlineService model tooltip, 720p without video input; user approved at-cost internal trial' });
  const a = await customer('a'), b = await customer('b');
  const ka = await key(a, 'prepaid-four-models', '100'), kb1 = await key(b, 'prepaid-shared-first', '20'), kb2 = await key(b, 'prepaid-shared-second', '20');
  await credit(a, '100', 'A'); await credit(a, '100', 'A');
  check('test receipt cannot double credit', (await view(a)).wallet.balance === '100.000000000000');
  bridge = await startPilotBridge({ stateFile: `${dir}/budget.json`, responseDirectory: `${dir}/responses`, keyFile: process.env.KEYPORTAL_PROVIDER_KEY_FILE, bridgeKey: JSON.parse(readFileSync(`${root}/secrets/prepaid-runtime.json`, 'utf8')).bridgeKey });
  await denial('zero balance stops before paid upstream', kb1, body(), 'prepaid-zero-001');
  const matrix = [];
  for (const model of models) {
    const req = body(model), ref = 'prepaid-model-' + model;
    const task = await submit(model, a, ka, req, ref); matrix.push(task);
    const count = bridge.guard.state.attempts.length, repeated = await relay(ka, 'POST', path, req, ref);
    check(model + ' idempotency sends one paid POST', repeated.body.id === task.id && bridge.guard.state.attempts.length === count);
    if (bridge.guard.state.attempts.some(attempt => attempt.state !== 'accepted')) throw new Error('UNCONFIRMED_SUBMISSION_STOP');
  }
  check('other customer cannot query paid task', (await relay(kb1, 'GET', path + '/' + matrix[0].id)).status === 404);
  await Promise.all(matrix.map(task => poll(task, ka)));
  const aState = await view(a), totalA = matrix.reduce((sum, task) => sum + parseMoney(task.billing.charge_cny), 0n);
  check('account and Key settle exact sum with no outstanding holds', parseMoney(aState.wallet.spent) === totalA && parseMoney(aState.wallet.balance) + totalA === parseMoney('100') && parseMoney(aState.wallet.held) === 0n && parseMoney(aState.key_limits.find(k => k.token_id === ka.id).spent) === totalA);
  await a.api.ok('PUT', '/api/keyportal/keys/limit', { token_id: ka.id, limit: formatMoney(totalA) });
  check('exhausted monetary Key still queries paid video', (await relay(ka, 'GET', path + '/' + matrix[0].id)).body.status === 'succeeded');
  await denial('exhausted monetary Key blocks another generation', ka, body(), 'prepaid-exhausted-001');
  check('repeated video query never debits again', (await view(a)).wallet.spent === aState.wallet.spent);
  await credit(b, '3.45', 'B-initial');
  const requests = [body(), body()], before = bridge.guard.state.attempts.length;
  const race = await Promise.all([relay(kb1, 'POST', path, requests[0], 'prepaid-race-001'), relay(kb2, 'POST', path, requests[1], 'prepaid-race-002')]);
  check('two Keys share one account without overspending', race.filter(r => r.status === 200).length === 1 && race.filter(r => r.status === 409).length === 1 && bridge.guard.state.attempts.length === before + 1, { statuses: race.map(r => r.status) });
  const winner = race.findIndex(r => r.status === 200), winningKey = [kb1, kb2][winner];
  const shared = record('shared balance concurrency', b, winningKey, requests[winner], race[winner]); await poll(shared, winningKey);
  await denial('remaining balance below reservation stops paid call', kb2, body(), 'prepaid-low-balance-001');
  // Replenish exactly the observed charge; no assumption about provider Tokens.
  await credit(b, shared.billing.charge_cny, 'B-replenish');
  const replenished = await submit('balance replenishment', b, kb2, body(), 'prepaid-replenished-001'); await poll(replenished, kb2);
  check('replenishment permits one additional video', report.tasks.length === 6 && bridge.guard.state.reservedSeconds === 30 && parseMoney((await view(b)).wallet.held) === 0n);
  report.totalTokens = report.tasks.reduce((sum, task) => sum + task.usage.total_tokens, 0);
  report.exactCostCny = formatMoney(report.tasks.reduce((sum, task) => sum + parseMoney(task.billing.charge_cny), 0n));
  report.passed = true;
} catch (error) { report.passed = false; report.failure = error.message; process.exitCode = 1; console.log('STOPPED ' + error.message); }
finally {
  if (bridge) { bridge.guard.closeSubmissions(); report.budget = { reservedSeconds: bridge.guard.state.reservedSeconds, attempts: bridge.guard.state.attempts.length, closed: bridge.guard.state.closed }; }
  for (const c of clients) { try { await admin.ok('POST', '/api/keyportal/admin/freeze', { user_id: c.id, frozen: true }); } catch { report.freezeIncomplete = true; } }
  report.finalAccounts = await Promise.all(clients.map(async c => { try { return { userId: c.id, ...(await view(c)).wallet }; } catch { return { userId: c.id, unavailable: true }; } }));
  report.finishedAt = new Date().toISOString(); saveReport();
  const unresolved = bridge?.guard.state.attempts.some(a => a.state === 'accepted' && !['succeeded', 'failed', 'expired'].includes(a.resultStatus));
  if (bridge && !unresolved) { bridge.server.closeAllConnections(); bridge.server.close(); report.bridgeClosed = true; saveReport(); }
  else if (bridge) console.log('Query bridge retained for accepted unresolved tasks; all new submissions closed.');
  console.log(JSON.stringify({ report: `${dir}/report.json`, passed: report.passed, budget: report.budget, exactCostCny: report.exactCostCny, checks: report.checks.length }));
}

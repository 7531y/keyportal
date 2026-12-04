import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { LocalApi, baseUrl } from './local-api.mjs';
import { startPilotBridge } from './live-pilot-bridge.mjs';
import { models, meta } from '../plugins/ctyun-pilot.mjs';

// Paid historical runners are intentionally opt-in in the public source snapshot.
if (process.env.KEYPORTAL_ENABLE_PAID_TESTS !== 'I_ACCEPT_PAID_VIDEO_COSTS' || !process.env.KEYPORTAL_PROVIDER_KEY_FILE) {
  throw new Error('PAID_TESTS_DISABLED: inspect HANDOFF.md and obtain a fresh budget before explicitly configuring a private key file');
}

const root = 'D:/CodexData/KeyPortal-Public';
const run = '20261112-first-live';
const dir = `${root}/live-pilot/${run}`;
const privateFile = `${root}/secrets/${run}.json`;
if (existsSync(privateFile) || existsSync(dir)) throw new Error('PILOT_ALREADY_INITIALIZED: inspect existing report; never repeat a paid run automatically');
mkdirSync(`${dir}/responses`, { recursive: true });
const secrets = { bridgeKey: randomBytes(32).toString('base64url'), users: [], keys: [] };
const saveSecrets = () => writeFileSync(privateFile, JSON.stringify(secrets, null, 2), { mode: 0o600 });
saveSecrets();
const report = { run, startedAt: new Date().toISOString(), capSeconds: 100, gatewayQuotaUnitPerTask: 500, quotaIsProviderCost: false, checks: [], tasks: [] };
const saveReport = () => writeFileSync(`${dir}/report.json`, JSON.stringify(report, null, 2));
const admin = new LocalApi();
const group = 'kp-live-pilot';
const clients = [];
let channelId, bridge, nextSeed = 111200;
function check(name, passed, details = {}) { report.checks.push({ name, passed: Boolean(passed), ...details }); saveReport(); console.log(`${passed ? 'PASS' : 'FAIL'} ${name}`); }
function denied(result) { return result.status >= 400 || result.body.success === false || Boolean(result.body.error); }
const body = (model = models[2]) => ({ model, content: [{ type: 'text', text: 'A glossy red ceramic cup stands on a light wooden table. Soft daylight enters from the left. The camera slowly moves toward the cup. No people, no text, no speech.' }], duration: 5, resolution: '720p', ratio: '16:9', generate_audio: false, seed: nextSeed++, watermark: false });
async function relay(key, path, request) {
  const response = await fetch(baseUrl + path, { method: request ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + key.key, 'content-type': 'application/json' }, body: request ? JSON.stringify(request) : undefined, redirect: 'error', signal: AbortSignal.timeout(90000) });
  const result = await response.json();
  return { status: response.status, body: result };
}
const submitPath = '/v1/contents/generations/tasks';
async function quota(client, value) { await admin.ok('POST', '/api/user/manage', { id: client.user.id, action: 'add_quota', mode: 'override', value }); }
async function account(client) { const value = (await client.api.ok('GET', '/api/user/self')).data; return { id: value.id, quota: value.quota, used_quota: value.used_quota, request_count: value.request_count }; }
async function keyState(client, key) { const value = (await client.api.ok('GET', `/api/token/${key.id}`)).data; return { id: value.id, status: value.status, remain_quota: value.remain_quota, used_quota: value.used_quota }; }
async function newKey(client, label, quotaValue = 10000, allowed = models.join(','), expired = -1) {
  const name = `${run}-${label}`;
  await client.api.ok('POST', '/api/token/', { name, remain_quota: quotaValue, unlimited_quota: false, expired_time: expired, model_limits_enabled: true, model_limits: allowed, group: '' });
  const rows = (await client.api.ok('GET', '/api/token/?p=1&page_size=100')).data.items;
  const item = rows.find(item => item.name === name);
  const secret = (await client.api.ok('POST', `/api/token/${item.id}/key`)).data.key;
  const key = { id: item.id, key: secret, owner: client.user.id, name };
  secrets.keys.push(key); saveSecrets(); return key;
}
async function newClient(suffix, initialQuota) {
  const credentials = { username: `kplive${suffix}`, password: 'Kp!' + randomBytes(24).toString('base64url') };
  secrets.users.push(credentials); saveSecrets();
  await admin.ok('POST', '/api/user/', { ...credentials, role: 1, display_name: `真实联调测试${suffix.toUpperCase()}` });
  const row = (await admin.ok('GET', '/api/user/?p=1&page_size=100')).data.items.find(item => item.username === credentials.username);
  await admin.ok('PUT', '/api/user/', { id: row.id, username: row.username, display_name: row.display_name, group, remark: 'Bounded first live pilot; quota units are not provider cost.' });
  const api = new LocalApi(); const user = (await api.login(credentials)).user;
  const client = { api, user, credentials }; clients.push(client); await quota(client, initialQuota); return client;
}
async function denial(name, key, request, expectedCode) {
  const before = bridge.guard.state.attempts.length;
  const result = await relay(key, submitPath, request);
  const passed = denied(result) && bridge.guard.state.attempts.length === before && (!expectedCode || result.status === expectedCode);
  check(name, passed, { httpStatus: result.status, forwarded: bridge.guard.state.attempts.length - before });
  if (!passed) throw new Error('UNEXPECTED_PAID_OR_UNPROTECTED_REQUEST');
}
async function submit(name, client, key, request) {
  const result = await relay(key, submitPath, request);
  if (result.status === 200 && typeof result.body.id === 'string') {
    const task = { name, model: request.model, seconds: 5, seed: request.seed, id: result.body.id, userId: client.user.id, keyId: key.id, status: 'submitted' };
    report.tasks.push(task); saveReport(); console.log('SUBMITTED ' + name); return task;
  }
  check(name + ' submission', false, { httpStatus: result.status, code: result.body.error?.code }); return null;
}
async function poll(task, key) {
  const deadline = Date.now() + 15 * 60 * 1000;
  while (Date.now() < deadline) {
    const result = await relay(key, submitPath + '/' + task.id);
    if (denied(result)) throw new Error('TASK_QUERY_REJECTED_HTTP_' + result.status);
    if (['succeeded','failed','expired'].includes(result.body.status)) {
      task.status = result.body.status; task.usage = result.body.usage; task.duration = result.body.duration;
      task.videoAvailable = typeof result.body.content?.video_url === 'string';
      task.modelMatched = result.body.model === task.model; saveReport();
      check(task.name + ' completed', task.status === 'succeeded' && task.videoAvailable && task.modelMatched && Number.isInteger(task.usage?.total_tokens) && task.usage.total_tokens > 0, { status: task.status, totalTokens: task.usage?.total_tokens });
      return task;
    }
    await delay(5000);
  }
  task.status = 'pending-reconciliation'; saveReport(); throw new Error('TASK_REQUIRES_RECONCILIATION');
}

try {
  await admin.login(JSON.parse(readFileSync(`${root}/secrets/local-accounts.json`, 'utf8')).admin);
  const options = (await admin.ok('GET', '/api/option/')).data;
  const oldGroup = options.find(o => o.key === 'GroupRatio')?.value || '{}';
  const modelPrices = JSON.parse(options.find(o => o.key === 'ModelPrice')?.value || '{}');
  if (!models.every(model => modelPrices[model] === 0.001)) throw new Error('UNEXPECTED_PILOT_QUOTA_PRICE');
  secrets.originalGroupRatio = oldGroup; saveSecrets();
  await admin.ok('PUT', '/api/option/', { key: 'GroupRatio', value: JSON.stringify({ ...JSON.parse(oldGroup), [group]: 1 }) });
  await admin.ok('POST', '/api/plugin/task', { source: readFileSync(new URL('../plugins/ctyun-pilot.mjs', import.meta.url), 'utf8'), enabled: true, remark: 'User-authorized first live pilot, 100-second persistent cap at local bridge' });
  await admin.ok('POST', `/api/plugin/task/${meta.key}/activate`, { version: meta.version });
  bridge = await startPilotBridge({ stateFile: `${dir}/budget.json`, responseDirectory: `${dir}/responses`, keyFile: process.env.KEYPORTAL_PROVIDER_KEY_FILE, bridgeKey: secrets.bridgeKey });
  await admin.ok('POST', '/api/channel/', { mode: 'single', channel: { type: 61, name: 'Ctyun bounded first live pilot', key: secrets.bridgeKey, base_url: 'http://127.0.0.1:5401', models: models.join(','), group, status: 1, auto_ban: 0, setting: JSON.stringify({ task_plugin_key: meta.key }) } });
  channelId = (await admin.ok('GET', '/api/channel/?p=1&page_size=100')).data.items.find(c => c.name === 'Ctyun bounded first live pilot').id;
  secrets.channelId = channelId; saveSecrets();
  const a = await newClient('a', 10000), b = await newClient('b', 0), c = await newClient('c', 500);
  const ka = await newKey(a, 'all'), kb = await newKey(b, 'zero'), kc1 = await newKey(c, 'shared1'), kc2 = await newKey(c, 'shared2');
  report.initialAccounts = await Promise.all(clients.map(account)); saveReport();
  check('real channel isolated to dedicated test group', (await a.api.ok('GET', '/api/user/models?group=kp-live-pilot')).data.every(model => models.includes(model)));
  check('cross-account key secret rejected', denied(await b.api.request('POST', `/api/token/${ka.id}/key`)));
  await denial('zero account quota blocks before upstream', kb, body());
  const restricted = await newKey(a, 'restricted', 10000, models[0]);
  await denial('model-limited key blocks unauthorized model', restricted, body(models[1]));
  const zeroKey = await newKey(a, 'zero-key', 0);
  await denial('zero key quota blocks before upstream', zeroKey, body());
  const expired = await newKey(a, 'expired', 10000, models.join(','), Math.floor(Date.now()/1000)-60);
  await denial('expired key blocks before upstream', expired, body());
  const matrix = [];
  for (const model of models) { const task = await submit(model, a, ka, body(model)); if (task) matrix.push(task); if (bridge.guard.state.attempts.some(x => x.state === 'unknown')) throw new Error('UNKNOWN_SUBMISSION_STOP'); }
  if (!matrix.length) throw new Error('NO_LIVE_TASK_ACCEPTED');
  check('cross-account task query rejected', denied(await relay(kb, submitPath + '/' + matrix[0].id)));
  await Promise.all(matrix.map(task => poll(task, ka)));
  const completed = matrix.filter(t => t.status === 'succeeded');
  if (!completed.length) throw new Error('NO_SUCCESSFUL_LIVE_MODEL');
  const activeModel = completed[0].model;
  const afterMatrix = await account(a), keyAfterMatrix = await keyState(a, ka);
  check('account and subkey charged once per completed video', afterMatrix.quota === 10000-completed.length*500 && keyAfterMatrix.remain_quota === afterMatrix.quota, { account: afterMatrix, key: keyAfterMatrix });
  const repeated = await relay(ka, submitPath + '/' + completed[0].id);
  check('repeated terminal query is free', repeated.body.status === 'succeeded' && (await account(a)).quota === afterMatrix.quota);
  const attemptBefore = bridge.guard.state.attempts.length;
  const race = await Promise.all([relay(kc1, submitPath, body(activeModel)), relay(kc2, submitPath, body(activeModel))]);
  const won = race.findIndex(r => r.status === 200 && r.body.id);
  check('two keys share one account quota under concurrency', won >= 0 && race.filter(r => r.status === 403).length === 1 && bridge.guard.state.attempts.length === attemptBefore+1 && (await account(c)).quota === 0, { statuses: race.map(r=>r.status) });
  if (won < 0 || bridge.guard.state.attempts.length !== attemptBefore+1) throw new Error('ACCOUNT_CONCURRENCY_FAILED');
  const sharedTask = { name:'shared-account concurrency', model:activeModel, seconds:5, id:race[won].body.id, userId:c.user.id, keyId:[kc1,kc2][won].id, status:'submitted' }; report.tasks.push(sharedTask); saveReport();
  await poll(sharedTask,[kc1,kc2][won]);
  check('zero account quota still permits paid task query', (await relay([kc1,kc2][won],submitPath+'/'+sharedTask.id)).body.status === 'succeeded');
  await denial('exhausted account blocks another key', [kc1,kc2][1-won], body(activeModel));
  await quota(c,500);
  const funded = await submit('quota replenishment',c,[kc1,kc2][1-won],body(activeModel));
  if (funded) await poll(funded,[kc1,kc2][1-won]);
  check('quota replenishment permits exactly one additional request', funded?.status === 'succeeded' && (await account(c)).quota === 0);
  const limited = await newKey(a,'single-task',500);
  const keyBefore = await account(a), beforeKeyRace=bridge.guard.state.attempts.length;
  const keyRace = await Promise.all([relay(limited,submitPath,body(activeModel)),relay(limited,submitPath,body(activeModel))]);
  const one = keyRace.find(r=>r.status===200&&r.body.id);
  check('one key quota cannot be overspent by concurrent calls', Boolean(one) && keyRace.filter(r=>[401,403].includes(r.status)).length===1 && bridge.guard.state.attempts.length===beforeKeyRace+1 && (await keyState(a,limited)).remain_quota===0, {statuses:keyRace.map(r=>r.status)});
  if(one){ const task={name:'single-key concurrency',model:activeModel,seconds:5,id:one.body.id,userId:a.user.id,keyId:limited.id,status:'submitted'};report.tasks.push(task);saveReport();await poll(task,ka); check('exhausted key can query its already paid task', (await relay(limited,submitPath+'/'+task.id)).body.status==='succeeded'); }
  check('failed key reservation does not double-charge account', (await account(a)).quota === keyBefore.quota-500);
  await a.api.ok('PUT','/api/token/?status_only=true',{id:ka.id,status:2});
  await denial('disabled key rejected before upstream',ka,body(activeModel));
  const usageA=(await a.api.ok('GET','/api/log/self?p=1&page_size=100')).data.items;
  const usageB=(await b.api.ok('GET','/api/log/self?p=1&page_size=100')).data.items;
  check('usage logs are scoped by customer',usageA.some(row=>row.type===2)&&!usageB.some(row=>row.type===2));
  report.finalAccounts=await Promise.all(clients.map(account));
  report.finalKeys=await Promise.all(secrets.keys.map(key=>keyState(clients.find(c=>c.user.id===key.owner),key)));
} catch(error) {
  report.failure = String(error.message).split(secrets.bridgeKey).join('[REDACTED]');
  console.log('PILOT STOPPED: '+report.failure);
  process.exitCode=1;
} finally {
  if(bridge){bridge.guard.closeSubmissions();report.budget={reservedSeconds:bridge.guard.state.reservedSeconds,attempts:bridge.guard.state.attempts.length,accepted:bridge.guard.state.attempts.filter(a=>a.state==='accepted').length};}
  if(channelId){
    try { await admin.ok('POST',`/api/channel/${channelId}/status`,{status:2}); report.channelDisabled=true; }
    catch { report.channelDisabled=false; }
  }
  report.finishedAt=new Date().toISOString(); saveReport();
  if(bridge && !bridge.guard.state.attempts.some(a=>a.state==='accepted'&&!['succeeded','failed','expired'].includes(a.resultStatus))){bridge.server.closeAllConnections();bridge.server.close();}
  else if(bridge){console.log('Query bridge retained for unresolved accepted tasks; new submissions closed.');}
  console.log(JSON.stringify({reportFile:dir+'/report.json',budget:report.budget,passed:report.checks.filter(c=>c.passed).length,failed:report.checks.filter(c=>!c.passed).length,channelDisabled:report.channelDisabled}));
}

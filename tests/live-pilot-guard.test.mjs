import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { PilotGuard, validatePilotRequest, taskPath, upstreamOrigin } from '../src/live-pilot-guard.mjs';
import { startPilotBridge } from '../scripts/live-pilot-bridge.mjs';

const body = (seed = 1) => ({ model: 'cdance2.0-mini-0807', duration: 5, resolution: '720p', ratio: '16:9', generate_audio: false, seed, content: [{ type: 'text', text: 'A red cup on a white table.' }] });
function fixture(t) { const dir = mkdtempSync('D:/CodexData/KeyPortal-Public/test/pilot-unit-'); t.after(() => { if (!resolve(dir).startsWith(resolve('D:/CodexData/KeyPortal-Public/test') + sep)) throw new Error('Unsafe cleanup path'); rmSync(dir, { recursive: true, force: true }); }); return dir; }
test('persistent 100-second ceiling counts rejected attempts and survives restart', t => {
  const file = join(fixture(t), 'state.json'); let guard = new PilotGuard(file);
  for (let i=0;i<20;i++) { const a = guard.reserve(body(i)); guard.finish(a, { state: 'rejected' }); }
  guard = new PilotGuard(file);
  assert.equal(guard.state.reservedSeconds, 100);
  assert.throws(() => guard.reserve(body(21)), /BUDGET_EXHAUSTED/);
});
test('duplicate, pending, unknown and closed submissions cannot create another paid call', t => {
  const file = join(fixture(t), 'state.json'); const guard = new PilotGuard(file);
  const a = guard.reserve(body());
  assert.throws(() => guard.reserve(body(2)), /CLOSED/);
  guard.finish(a, { state: 'accepted' });
  assert.throws(() => guard.reserve(body()), /DUPLICATE/);
  const b = guard.reserve(body(2)); guard.finish(b, { state: 'unknown' });
  assert.throws(() => new PilotGuard(file).reserve(body(3)), /CLOSED/);
  guard.closeSubmissions(); assert.throws(() => guard.reserve(body(4)), /CLOSED/);
});
test('pilot bounds reject auto duration, references, arbitrary fields and expensive variants', () => {
  for (const change of [{ duration:-1 },{duration:6},{resolution:'1080p'},{generate_audio:true},{model:'other'},{callback_url:'https://example.invalid'}, {content:[{type:'image_url',image_url:{url:'https://example.invalid/a.png'}}]}]) assert.throws(() => validatePilotRequest({...body(),...change}));
});
test('bridge uses only approved origin, isolates tasks, and retains unknown query reservations', async t => {
  const dir=fixture(t); mkdirSync(join(dir,'responses')); writeFileSync(join(dir,'key.txt'),'unit_test_secret_123456789');
  const calls=[];
  const bridge=await startPilotBridge({stateFile:join(dir,'state.json'),responseDirectory:join(dir,'responses'),keyFile:join(dir,'key.txt'),bridgeKey:'bridge_test',port:0,upstreamFetch:async(url,init)=>{calls.push({url,init}); if(init.method==='POST') return Response.json({id:'upstream_test'}); throw new Error('network');}});
  t.after(()=>{bridge.server.closeAllConnections();bridge.server.close();});
  const local='http://127.0.0.1:'+bridge.server.address().port;
  const headers={authorization:'Bearer bridge_test','content-type':'application/json'};
  assert.equal((await fetch(local+taskPath,{method:'POST',body:JSON.stringify(body())})).status,401);
  assert.equal(calls.length,0);
  assert.equal((await fetch(local+taskPath,{method:'POST',headers,body:JSON.stringify(body())})).status,200);
  assert.equal(calls[0].url,upstreamOrigin+taskPath); assert.equal(calls[0].init.redirect,'error');
  assert.equal((await fetch(local+taskPath+'/unowned',{headers})).status,404);
  const query=await (await fetch(local+taskPath+'/upstream_test',{headers})).json();
  assert.equal(query.status,'running'); assert.equal(bridge.guard.state.reservedSeconds,5);
  assert.equal((await fetch(local+taskPath,{method:'POST',headers,body:JSON.stringify(body())})).status,409);
  assert.equal(calls.filter(c=>c.init.method==='POST').length,1);
});

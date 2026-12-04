import test from 'node:test';
import assert from 'node:assert/strict';
import { startMock } from '../src/mock-upstream.mjs';

test('mock rejects public binding', async () => {
  await assert.rejects(startMock({ host: '0.0.0.0' }), /LOOPBACK/);
});
test('synthetic HTTP protocol and input boundaries', async t => {
  const server = await startMock({ port: 0 });
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const headers = { authorization: 'Bearer kp_mock_only', 'content-type': 'application/json' };
  const input = { model: 'kp-mock-text', messages: [{ role: 'user', content: 'hello' }] };
  const post = (body, extraHeaders = {}) => fetch(`${base}/v1/chat/completions`, { method: 'POST', headers: { ...headers, ...extraHeaders }, body: JSON.stringify(body) });
  await t.test('key required and model list isolated to mock', async () => {
    assert.equal((await fetch(`${base}/v1/models`)).status, 401);
    assert.equal((await fetch(`${base}/v1/models`, { headers: { authorization: 'Bearer wrong' } })).status, 401);
    const models = await (await fetch(`${base}/v1/models`, { headers })).json();
    assert.deepEqual(models.data.map(m => m.id), ['kp-mock-text']);
  });
  await t.test('normal response carries synthetic usage', async () => {
    const response = await post(input);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).usage.total_tokens, 15);
  });
  await t.test('stream terminates and carries usage', async () => {
    const response = await post({ ...input, stream: true });
    assert.match(response.headers.get('content-type'), /event-stream/);
    const frames = (await response.text()).split('\n\n').filter(Boolean);
    assert.equal(frames.at(-1), 'data: [DONE]');
    assert.equal(JSON.parse(frames.at(-2).slice(6)).usage.total_tokens, 15);
  });
  await t.test('invalid requests and simulated limit fail explicitly', async () => {
    for (const body of [null, [], { ...input, model: 'unlisted' }, { ...input, messages: [] }, { ...input, stream: 'true' }]) {
      assert.equal((await post(body)).status, 400);
    }
    assert.equal((await post(input, { 'x-mock-outcome': 'rate-limit' })).status, 429);
    assert.equal((await fetch(`${base}/v1/chat/completions`, { method: 'POST', headers, body: '{' })).status, 400);
  });
});

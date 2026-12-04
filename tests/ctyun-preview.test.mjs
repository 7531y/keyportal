import test from 'node:test';
import assert from 'node:assert/strict';
import { models, native, buildSubmitRequest, buildQueryRequest, parseTaskResult } from '../plugins/ctyun-preview.mjs';

test('Ctyun request preserves all four exact model IDs, false, zero and asset references', () => {
  for (const model of models) {
    const body = { model, content: [{ type: 'text', text: 'A red cup on a white table.' }, { type: 'image_url', image_url: { url: 'asset://synthetic-test' }, role: 'reference_image' }], duration: 5, seed: 0, generate_audio: false, watermark: false };
    const intent = native.create({ body: { kind: 'json', value: body } });
    const request = buildSubmitRequest({ ...intent, baseUrl: 'http://127.0.0.1:5399', apiKey: 'kp_mock_only' });
    assert.equal(request.url, 'http://127.0.0.1:5399/v1/contents/generations/tasks');
    assert.deepEqual(request.body, body);
  }
});
test('preview cannot forward to real or redirected credential recipients', () => {
  for (const baseUrl of ['https://ai.ctaigw.cn', 'http://127.0.0.1:5399.evil.test', 'http://localhost:5399', 'http://127.0.0.1:5399/path']) {
    assert.throws(() => buildSubmitRequest({ baseUrl }), /only the local/);
    assert.throws(() => buildQueryRequest({ baseUrl }), /only the local/);
  }
});
test('invalid models, quantities and reference schemes are rejected before forwarding', () => {
  const valid = { model: models[0], content: [{ type: 'text', text: 'A red cup on a white table.' }] };
  for (const change of [{ model: 'CDANCE2.5-0807' }, { duration: -1 }, { duration: 31 }, { duration: 1.5 }, { generate_audio: 'false' }, { content: [] }, { content: [{ type: 'image_url', image_url: { url: 'file:///private.png' } }] }]) {
    assert.throws(() => native.create({ body: { kind: 'json', value: { ...valid, ...change } } }));
  }
});
test('unknown or absent task status is not treated as successful or failed', () => {
  for (const body of [{}, { status: 'unrecognized' }, { error: { message: 'timeout' } }]) assert.equal(parseTaskResult({}, body).status, 'UNKNOWN');
  assert.equal(parseTaskResult({}, { status: 'running' }).status, 'IN_PROGRESS');
  assert.equal(parseTaskResult({}, { status: 'succeeded' }).status, 'SUCCESS');
});
test('native task response excludes private provider fields and upstream ID', () => {
  const result = native.status({}, { task_id: 'task_public', status: 'SUCCESS', data: { id: 'private-id', model: models[0], api_key: 'secret', usage: { total_tokens: 3 }, content: { video_url: 'https://example.invalid/mock.mp4' } } });
  assert.equal(result.id, 'task_public');
  assert.equal(result.api_key, undefined);
  assert.equal(result.usage.total_tokens, 3);
  assert.equal(result.model, models[0]);
});

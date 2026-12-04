// Local synthetic upstream; never a customer-facing gateway or a billing authority.
import http from 'node:http';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const MODELS = ['kp-mock-text'];
const TOKEN = 'Bearer kp_mock_only';
const VIDEO_MODELS = ['cdance2.5-0807', 'cdance2.0-0807', 'cdance2.0-fast-0807', 'cdance2.0-mini-0807'];
function authorized(value) {
  const actual = Buffer.from(value ?? '');
  const expected = Buffer.from(TOKEN);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}
function error(res, status, code) { json(res, status, { error: { message: code, type: 'mock_error', code } }); }

export async function startMock({ host = '127.0.0.1', port = 5399 } = {}) {
  if (host !== '127.0.0.1') throw new Error('MOCK_LOOPBACK_ONLY');
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('INVALID_PORT');
  const tasks = new Map();
  const taskPath = '/v1/contents/generations/tasks';
  const server = http.createServer(async (req, res) => {
    try {
      const path = new URL(req.url, 'http://127.0.0.1').pathname;
      if (req.method === 'GET' && path === '/healthz') return json(res, 200, { mode: 'synthetic-local-only' });
      if (!authorized(req.headers.authorization)) return error(res, 401, 'invalid_api_key');
      if (req.method === 'GET' && path.startsWith(taskPath + '/')) {
        const task = tasks.get(path.slice(taskPath.length + 1));
        if (!task) return error(res, 404, 'task_not_found');
        task.polls++;
        return json(res, 200, { id: task.id, model: task.model, status: task.polls >= 2 ? 'succeeded' : 'running', ...(task.polls >= 2 ? { content: { video_url: 'https://example.invalid/synthetic-video.mp4' }, usage: { completion_tokens: 108900, total_tokens: 108900 } } : {}), created_at: task.created, updated_at: Math.floor(Date.now() / 1000), duration: task.duration, generate_audio: task.generate_audio });
      }
      if (req.method === 'GET' && path === '/v1/models') {
        return json(res, 200, { object: 'list', data: MODELS.map(id => ({ id, object: 'model', owned_by: 'local-mock' })) });
      }
      if (req.method !== 'POST' || !['/v1/chat/completions', taskPath].includes(path)) return error(res, 404, 'not_found');
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 65536) return error(res, 413, 'body_too_large');
        chunks.push(chunk);
      }
      let input;
      try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return error(res, 400, 'invalid_json'); }
      if (!input || typeof input !== 'object' || Array.isArray(input)) return error(res, 400, 'invalid_request');
      if (path === taskPath) {
        if (!VIDEO_MODELS.includes(input.model) || !Array.isArray(input.content) || !input.content.length) return error(res, 400, 'invalid_video_request');
        const id = `cgt-mock-${randomUUID()}`;
        tasks.set(id, { id, model: input.model, polls: 0, created: Math.floor(Date.now() / 1000), duration: input.duration ?? 5, generate_audio: input.generate_audio ?? true });
        return json(res, 200, { id });
      }
      if (!MODELS.includes(input.model)) return error(res, 400, 'model_not_allowed');
      if (!Array.isArray(input.messages) || !input.messages.length || input.messages.some(m => !m || typeof m.content !== 'string' || !['system', 'user', 'assistant'].includes(m.role))) {
        return error(res, 400, 'invalid_messages');
      }
      if (input.stream !== undefined && typeof input.stream !== 'boolean') return error(res, 400, 'invalid_stream');
      if (req.headers['x-mock-outcome'] === 'rate-limit') return error(res, 429, 'mock_rate_limit');
      const id = `chatcmpl-mock-${randomUUID()}`;
      const created = Math.floor(Date.now() / 1000);
      const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
      const content = 'Synthetic response; no upstream call or real billing.';
      if (!input.stream) return json(res, 200, { id, object: 'chat.completion', created, model: input.model, choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }], usage });
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      const frame = extra => res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model: input.model, ...extra })}\n\n`);
      frame({ choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: null }] });
      frame({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
      frame({ choices: [], usage });
      res.end('data: [DONE]\n\n');
    } catch {
      if (!res.headersSent) error(res, 500, 'mock_internal_error');
      else res.destroy();
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await startMock();
  console.log(`Local synthetic upstream: http://127.0.0.1:${server.address().port}/v1`);
  console.log('Development token: kp_mock_only. Fixed usage is synthetic, not tokenizer output.');
  const stop = () => { server.close(); server.closeAllConnections(); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

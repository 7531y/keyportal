// Local protocol acceptance adapter. Real upstream access is intentionally gated
// until token pricing and unknown-result reconciliation have been implemented.
export const models = ['cdance2.5-0807', 'cdance2.0-0807', 'cdance2.0-fast-0807', 'cdance2.0-mini-0807'];
export const meta = {
  apiVersion: 1, key: 'ctyun-preview', name: '天翼云本机验收', version: '0.1.2',
  author: { name: 'KeyPortal' },
  description: { en: 'Local synthetic Ctyun video task acceptance', zh: '天翼云视频任务本机模拟验收' },
  models, auth: 'api_key', fetchMode: 'per_task',
  routes: [
    { method: 'POST', path: '/v1/contents/generations/tasks', type: 'submit', decode: 'create', render: 'created', models },
    { method: 'GET', path: '/v1/contents/generations/tasks/:task_id', type: 'query', render: 'status' },
  ],
  usageSchema: { requests: { type: 'number', unit: 'count', description: { en: 'Synthetic request unit price', zh: '模拟请求单价' } } },
};

export const native = {
  create(ctx) {
    const body = ctx.body?.value;
    if (ctx.body?.kind !== 'json' || !body || Array.isArray(body)) throw new Error('JSON object required');
    if (!models.includes(body.model)) throw new Error('Model is not enabled');
    if (!Array.isArray(body.content) || !body.content.length || body.content.length > 20) throw new Error('content must contain 1 to 20 items');
    for (const item of body.content) {
      if (!item || !['text', 'image_url', 'video_url', 'audio_url'].includes(item.type)) throw new Error('Unsupported content item');
      if (item.type === 'text' && (typeof item.text !== 'string' || !item.text.trim())) throw new Error('Text must be nonempty');
      if (item.type !== 'text' && (typeof item[item.type]?.url !== 'string' || !/^(https:\/\/|asset:\/\/)/.test(item[item.type].url))) throw new Error('Reference must be an HTTPS URL or asset ID');
    }
    // Preview bounds, not asserted vendor capabilities. Auto duration is deferred.
    if (body.duration !== undefined && (!Number.isInteger(body.duration) || body.duration < 1 || body.duration > 30)) throw new Error('Preview duration must be 1 to 30 seconds');
    if (body.generate_audio !== undefined && typeof body.generate_audio !== 'boolean') throw new Error('generate_audio must be boolean');
    const action = body.content.some(item => item.type === 'video_url') ? 'referenceGenerate' : body.content.some(item => item.type === 'image_url') ? 'generate' : 'textGenerate';
    return { kind: 'submit', model: body.model, action, requestBody: body };
  },
  created(ctx, task) { return { id: task.task_id }; },
  status(ctx, task) {
    const statuses = { NOT_START: 'queued', SUBMITTED: 'queued', QUEUED: 'queued', IN_PROGRESS: 'running', SUCCESS: 'succeeded', FAILURE: 'failed' };
    // Explicit response fields prevent provider metadata/credentials from leaking.
    const data = task.data || {};
    const result = { id: task.task_id, model: data.model, status: statuses[task.status] || 'unknown' };
    for (const key of ['content', 'usage', 'created_at', 'updated_at', 'seed', 'resolution', 'ratio', 'duration', 'generate_audio']) {
      if (data[key] !== undefined) result[key] = data[key];
    }
    if (task.status === 'FAILURE') result.error = { code: 'task_failed', message: 'Synthetic task failed' };
    return result;
  },
};

function localBase(ctx) {
  if (ctx.baseUrl !== 'http://127.0.0.1:5399') throw new Error('This preview adapter accepts only the local synthetic upstream');
  return ctx.baseUrl;
}
export function buildSubmitRequest(ctx) {
  return { method: 'POST', url: localBase(ctx) + '/v1/contents/generations/tasks', headers: { Authorization: 'Bearer ' + ctx.apiKey, 'Content-Type': 'application/json' }, body: ctx.requestBody };
}
export function parseSubmitResponse(ctx, response) {
  if (typeof response.body?.id !== 'string' || !response.body.id) throw new Error('Missing upstream task ID');
  return { taskId: response.body.id, taskData: { status: 'queued', model: ctx.model } };
}
export function buildQueryRequest(ctx) {
  return { method: 'GET', url: localBase(ctx) + '/v1/contents/generations/tasks/' + encodeURIComponent(ctx.taskId), headers: { Authorization: 'Bearer ' + ctx.apiKey } };
}
export function parseTaskResult(ctx, body) {
  const states = { queued: 'QUEUED', running: 'IN_PROGRESS', succeeded: 'SUCCESS', failed: 'FAILURE', expired: 'FAILURE' };
  const status = states[body?.status] || 'UNKNOWN';
  return { status, progress: status === 'SUCCESS' || status === 'FAILURE' ? '100%' : '0%', reason: status === 'FAILURE' ? 'Synthetic task failed' : undefined, url: body?.content?.video_url || '' };
}
export function extractUsage() { return { requests: 1 }; }
export function extractUsageOnComplete() { return { requests: 1 }; }

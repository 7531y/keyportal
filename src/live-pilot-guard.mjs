import { createHash } from 'node:crypto';
import { existsSync, readFileSync, openSync, writeFileSync, fsyncSync, closeSync, renameSync } from 'node:fs';
import { models } from '../plugins/ctyun-preview.mjs';

export const upstreamOrigin = 'https://ai.ctaigw.cn';
export const taskPath = '/v1/contents/generations/tasks';
export const maxPilotSeconds = 100;

export function validatePilotRequest(body) {
  const allowed = ['model', 'content', 'duration', 'resolution', 'ratio', 'generate_audio', 'seed', 'watermark'];
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => !allowed.includes(k))) throw new Error('PILOT_FIELDS_REJECTED');
  if (!models.includes(body.model) || body.duration !== 5 || body.resolution !== '720p' || body.ratio !== '16:9' || body.generate_audio !== false) throw new Error('PILOT_PARAMETERS_REJECTED');
  if (!Number.isInteger(body.seed) || body.seed < 0 || body.seed > 2147483647) throw new Error('PILOT_SEED_REQUIRED');
  if (body.watermark !== undefined && typeof body.watermark !== 'boolean') throw new Error('PILOT_WATERMARK_REJECTED');
  if (!Array.isArray(body.content) || body.content.length !== 1 || body.content[0]?.type !== 'text' || typeof body.content[0]?.text !== 'string' || body.content[0].text.length > 1000 || Object.keys(body.content[0]).some(k => !['type','text'].includes(k))) throw new Error('PILOT_TEXT_ONLY');
  return body;
}

// Reserve and fsync before any network request. Rejected/unknown attempts never
// restore this experiment's budget; restarting cannot reset the spent seconds.
export class PilotGuard {
  constructor(file) {
    this.file = file;
    this.state = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { capSeconds: maxPilotSeconds, reservedSeconds: 0, closed: false, attempts: [] };
    if (this.state.capSeconds !== maxPilotSeconds || !Number.isSafeInteger(this.state.reservedSeconds) || this.state.reservedSeconds < 0 || this.state.reservedSeconds > maxPilotSeconds) throw new Error('INVALID_BUDGET_STATE');
    this.persist();
  }
  persist() {
    const temp = this.file + '.tmp';
    const fd = openSync(temp, 'w', 0o600);
    try { writeFileSync(fd, JSON.stringify(this.state, null, 2)); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(temp, this.file);
  }
  reserve(body) {
    validatePilotRequest(body);
    if (this.state.closed || this.state.attempts.some(a => ['reserved','unknown'].includes(a.state))) throw new Error('PILOT_SUBMISSIONS_CLOSED');
    const hash = createHash('sha256').update(JSON.stringify(body)).digest('hex');
    if (this.state.attempts.some(a => a.hash === hash)) throw new Error('PILOT_DUPLICATE_SUBMISSION');
    if (this.state.reservedSeconds + body.duration > maxPilotSeconds) throw new Error('PILOT_BUDGET_EXHAUSTED');
    const attempt = { sequence: this.state.attempts.length + 1, hash, model: body.model, seconds: body.duration, seed: body.seed, at: new Date().toISOString(), state: 'reserved' };
    this.state.reservedSeconds += body.duration;
    this.state.attempts.push(attempt);
    this.persist();
    return attempt;
  }
  finish(attempt, fields) { Object.assign(attempt, fields); this.persist(); }
  closeSubmissions() { this.state.closed = true; this.persist(); }
}

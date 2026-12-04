import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import { PilotGuard, validatePilotRequest, upstreamOrigin, taskPath } from '../src/live-pilot-guard.mjs';

// One fixed destination; the provider credential never enters the gateway DB.
export async function startPilotBridge({ stateFile, responseDirectory, keyFile, bridgeKey, port = 5401, upstreamFetch = fetch }) {
  const motherKey = readFileSync(keyFile, 'utf8').replace(/^\uFEFF/, '').trim();
  if (!/^[A-Za-z0-9_-]{16,256}$/.test(motherKey)) throw new Error('INVALID_PROVIDER_KEY_FILE');
  const guard = new PilotGuard(stateFile);
  const auth = Buffer.from('Bearer ' + bridgeKey);
  const publicFields = body => Object.fromEntries(Object.entries(body).filter(([key]) => ['id','model','status','content','usage','created_at','updated_at','seed','resolution','ratio','duration','generate_audio','error'].includes(key)));
  function saveResponse(attempt, body) {
    const safe = JSON.stringify(body).split(motherKey).join('[REDACTED]');
    writeFileSync(`${responseDirectory}/${attempt.sequence}.json`, safe, { mode: 0o600 });
  }
  const server = createServer(async (req, res) => {
    const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
    const supplied = Buffer.from(req.headers.authorization || '');
    if (supplied.length !== auth.length || !timingSafeEqual(supplied, auth)) return send(401, { error: { code: 'pilot_unauthorized' } });
    let attempt;
    try {
      if (req.method === 'POST' && req.url === taskPath) {
        let raw = '';
        for await (const chunk of req) { raw += chunk; if (raw.length > 8192) throw new Error('REQUEST_TOO_LARGE'); }
        const body = validatePilotRequest(JSON.parse(raw));
        attempt = guard.reserve(body);
        const response = await upstreamFetch(upstreamOrigin + taskPath, { method: 'POST', headers: { authorization: 'Bearer ' + motherKey, 'content-type': 'application/json' }, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(60000) });
        let result; try { result = await response.json(); } catch { throw new Error('UNKNOWN_SUBMISSION_RESPONSE'); }
        saveResponse(attempt, result);
        if (response.ok && typeof result.id === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(result.id)) {
          guard.finish(attempt, { state: 'accepted', upstreamId: result.id, httpStatus: response.status });
          return send(200, { id: result.id });
        }
        guard.finish(attempt, { state: response.status >= 400 && response.status < 500 ? 'rejected' : 'unknown', httpStatus: response.status, errorCode: typeof result.error?.code === 'string' ? result.error.code.slice(0,100) : undefined });
        return send(400, { error: { code: 'pilot_upstream_rejected', message: 'Provider submission did not return an accepted task; no automatic resubmission.' } });
      }
      if (req.method === 'GET' && req.url?.startsWith(taskPath + '/')) {
        const id = req.url.slice(taskPath.length + 1);
        if (!/^[A-Za-z0-9_-]{1,200}$/.test(id)) return send(404, { error: { code: 'pilot_task_not_found' } });
        attempt = guard.state.attempts.find(a => a.upstreamId === id);
        if (!attempt) return send(404, { error: { code: 'pilot_task_not_found' } });
        const cachedFile = `${responseDirectory}/${attempt.sequence}.json`;
        if (['succeeded','failed','expired'].includes(attempt.resultStatus) && existsSync(cachedFile)) return send(200, publicFields(JSON.parse(readFileSync(cachedFile, 'utf8'))));
        try {
          const response = await upstreamFetch(upstreamOrigin + taskPath + '/' + encodeURIComponent(id), { headers: { authorization: 'Bearer ' + motherKey }, redirect: 'error', signal: AbortSignal.timeout(20000) });
          const result = await response.json();
          if (!response.ok || !['queued','running','succeeded','failed','expired'].includes(result.status)) throw new Error('QUERY_UNCONFIRMED');
          saveResponse(attempt, result);
          guard.finish(attempt, { resultStatus: result.status, usage: result.usage, duration: result.duration, lastQuery: new Date().toISOString() });
          // Filter credential/private metadata before returning to New API.
          return send(200, publicFields(result));
        } catch {
          guard.finish(attempt, { queryUnconfirmed: true, lastQuery: new Date().toISOString() });
          // A failed query cannot prove task failure; retain the reservation.
          return send(200, { id, model: attempt.model, status: 'running' });
        }
      }
      return send(404, { error: { code: 'pilot_route_not_found' } });
    } catch (error) {
      if (attempt?.state === 'reserved') guard.finish(attempt, { state: 'unknown' });
      return send(409, { error: { code: /^PILOT_/.test(error.message) ? error.message : 'PILOT_REQUEST_UNCONFIRMED' } });
    }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  return { server, guard };
}

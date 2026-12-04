import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { startMock } from '../src/mock-upstream.mjs';

const root = 'D:/CodexData/KeyPortal-Public';
const runtime = `${root}/runtime`;
const binary = `${runtime}/keyportal-local.exe`;
const manifest = JSON.parse(readFileSync(`${runtime}/build.json`, 'utf8'));
if (createHash('sha256').update(readFileSync(binary)).digest('hex') !== manifest.sha256) throw new Error('LOCAL_BINARY_CHECKSUM_MISMATCH');
const secretsFile = `${root}/secrets/local-runtime.json`;
if (!existsSync(secretsFile)) {
  writeFileSync(secretsFile, JSON.stringify({ sessionSecret: randomBytes(48).toString('base64url'), cryptoSecret: randomBytes(48).toString('base64url') }, null, 2), { flag: 'wx' });
}
const secrets = JSON.parse(readFileSync(secretsFile, 'utf8'));
const mock = await startMock();
const env = { ...process.env };
// Do not inherit unrelated database, Redis, proxy or provider configuration.
for (const key of Object.keys(env)) {
  if (/^(SQL_DSN|LOG_SQL_DSN|REDIS_|HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|AUTO_INIT_ROOT|SYNC_FREQUENCY)/i.test(key)) delete env[key];
}
Object.assign(env, {
  PORT: '5400', SQLITE_PATH: `${root}/database/keyportal-local.db`,
  SESSION_SECRET: secrets.sessionSecret, CRYPTO_SECRET: secrets.cryptoSecret,
  SESSION_COOKIE_SECURE: 'false', SESSION_COOKIE_TRUSTED_URL: '',
  DEFAULT_LANGUAGE: 'zh-CN', GIN_MODE: 'release', NODE_TYPE: 'master', TRUSTED_PROXIES: 'none',
  MEMORY_CACHE_ENABLED: 'false', BATCH_UPDATE_ENABLED: 'false',
  NODE_NAME: 'keyportal-local', UPDATE_TASK: 'true',
});
// Only the local bounded bridge credential is available to the gateway.
// The upstream mother Key remains outside this process and its database.
delete env.KP_PREPAID_BRIDGE_KEY;
const prepaidFile = `${root}/secrets/prepaid-runtime.json`;
if (existsSync(prepaidFile)) {
  const prepaid = JSON.parse(readFileSync(prepaidFile, 'utf8'));
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(prepaid.bridgeKey ?? '')) throw new Error('INVALID_PREPAID_BRIDGE_KEY');
  env.KP_PREPAID_BRIDGE_KEY = prepaid.bridgeKey;
}
mkdirSync(`${root}/runtime/work`, { recursive: true });
const gateway = spawn(binary, ['--log-dir', `${root}/logs`], { cwd: `${root}/runtime/work`, env, stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true });
writeFileSync(`${runtime}/processes.json`, JSON.stringify({ launcher: process.pid, gateway: gateway.pid, binary, baseUrl: 'http://127.0.0.1:5400' }, null, 2));
gateway.on('error', err => { console.error(err.message); mock.close(); process.exitCode = 1; });
gateway.on('exit', code => { mock.closeAllConnections(); mock.close(); process.exitCode = code ?? 1; });
function stop() { gateway.kill(); mock.closeAllConnections(); mock.close(); }
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { LocalApi } from './local-api.mjs';
import { models, meta } from '../plugins/ctyun-preview.mjs';

const file = 'D:/CodexData/KeyPortal-Public/secrets/local-accounts.json';
const admin = new LocalApi();
const setup = await admin.ok('GET', '/api/setup');
if (!existsSync(file)) {
  if (setup.data.status || setup.data.root_init) throw new Error('EXISTING_DATABASE_REQUIRES_EXISTING_CREDENTIALS');
  const password = () => `Kp!${randomBytes(24).toString('base64url')}`;
  writeFileSync(file, JSON.stringify({ mode: 'local-synthetic-only', admin: { username: 'kpadmin', password: password() }, customer: { username: 'kpclient', password: password() } }, null, 2), { flag: 'wx' });
}
const accounts = JSON.parse(readFileSync(file, 'utf8'));
if (!setup.data.status) {
  await admin.ok('POST', '/api/setup', { ...accounts.admin, confirmPassword: accounts.admin.password, SelfUseModeEnabled: false, DemoSiteEnabled: false });
}
await admin.login(accounts.admin);
const options = {
  RegisterEnabled: 'false', PasswordRegisterEnabled: 'false',
  GitHubOAuthEnabled: 'false', LinuxDOOAuthEnabled: 'false',
  TelegramOAuthEnabled: 'false', WeChatAuthEnabled: 'false',
  QuotaForNewUser: '0', QuotaForInviter: '0', QuotaForInvitee: '0',
  DisplayInCurrencyEnabled: 'false',
  'console_setting.announcements': JSON.stringify([{ id: 1, content: 'KeyPortal 本机开发预览：所有调用、视频任务和额度均为模拟数据，不产生真实视频或实际费用。', publishDate: '2026-11-12T00:00:00+08:00', type: 'warning' }]),
  'console_setting.api_info': JSON.stringify([{ url: 'http://127.0.0.1:5400/v1', route: '本机 API 入口', description: '使用本站子 Key；四个 cdance 模型当前仅供模拟验收', color: 'blue' }]),
};
for (const [key, value] of Object.entries(options)) await admin.ok('PUT', '/api/option/', { key, value });
const users = await admin.ok('GET', '/api/user/?p=1&page_size=100');
const userItems = users.data.items;
if (!userItems.some(user => user.username === accounts.customer.username)) {
  await admin.ok('POST', '/api/user/', { ...accounts.customer, display_name: '本机测试客户', role: 1 });
}
const channels = await admin.ok('GET', '/api/channel/?p=1&page_size=100');
if (!channels.data.items.some(channel => channel.name === 'KeyPortal local mock')) {
  await admin.ok('POST', '/api/channel/', { mode: 'single', channel: { type: 1, key: 'kp_mock_only', name: 'KeyPortal local mock', base_url: 'http://127.0.0.1:5399', models: 'kp-mock-text', group: 'default', status: 1, auto_ban: 0 } });
}
await admin.ok('POST', '/api/plugin/task', { source: readFileSync(new URL('../plugins/ctyun-preview.mjs', import.meta.url), 'utf8'), enabled: true, remark: 'Local mock only; live access blocked in plugin' });
await admin.ok('POST', `/api/plugin/task/${meta.key}/activate`, { version: meta.version });
if (!channels.data.items.some(channel => channel.name === 'Ctyun video local mock')) {
  await admin.ok('POST', '/api/channel/', { mode: 'single', channel: { type: 61, key: 'kp_mock_only', name: 'Ctyun video local mock', base_url: 'http://127.0.0.1:5399', models: models.join(','), group: 'default', status: 1, auto_ban: 0, setting: JSON.stringify({ task_plugin_key: 'ctyun-preview' }) } });
}
// Synthetic request prices verify accounting transitions, never real sale prices.
await admin.ok('PUT', '/api/option/', { key: 'ModelPrice', value: JSON.stringify(Object.fromEntries(['kp-mock-text', ...models].map(model => [model, 0.001]))) });
console.log('Local closed-account configuration ready. Credentials remain only in D:/CodexData/KeyPortal-Public/secrets/local-accounts.json');

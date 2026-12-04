"""Update the local feature's translations and reproducible source manifest."""
import json
from pathlib import Path

root = Path(__file__).resolve().parent.parent
web = root / 'vendor/new-api/web'
translations = {
 'Prepaid funds and records': '预充值与账务',
 'Clear balances, traceable spending': '余额清楚，每笔消费都有记录',
 'Internal prepaid trial. All credits are test funds; generation still incurs real provider fees.': '预充值内测：所有入账均为测试资金，实际生成仍会产生上游费用。',
 'Prepaid customers': '预充值客户', 'Customer ID': '客户 ID',
 'Available balance': '可用余额', 'Account balance': '账面余额', 'Reserved funds': '预占金额', 'Settled spending': '累计结算',
 'Unable to load prepaid account': '无法加载预充值账户',
 'This customer has not activated prepaid. Ask the administrator to activate a new empty account.': '该客户尚未启用预充值，请管理员为一个新的空账户启用。',
 'Account frozen. New tasks are blocked; existing records remain available.': '账户已冻结，暂停新任务；已提交任务和账务记录仍可查看。',
 'Prepaid API Keys': '预充值 API Key',
 'Keys share one account balance. Each CNY limit is an additional lifetime cap.': '所有 Key 共用账户余额；每把 Key 的人民币限额是额外的累计消费上限。',
 'Key name': 'Key 名称', 'Lifetime Key limit (CNY)': 'Key 累计限额（元）', 'New lifetime limit (CNY)': '新的累计限额（元）',
 'Create prepaid Key': '创建预充值 Key', 'Update CNY limit': '调整人民币限额', 'Key ID': 'Key ID', 'CNY limit': '人民币限额', 'No Keys yet': '暂无 Key',
 'Settled': '已结算', 'Reserved': '预占', 'Enable Key': '启用 Key', 'Disable Key': '停用 Key',
 'New Key created. Copy it and keep it private.': '新 Key 已生成，请复制后妥善保存。', 'Copy new Key': '复制新 Key',
 'Model prices': '模型价格', 'CNY per million Tokens': '元／百万 Tokens', 'Price version': '价格版本',
 '5 seconds · 720p · 16:9 · text only · no audio. Charges use actual returned Tokens. Unused reservation is released on settlement.': '5 秒 · 720p · 16:9 · 纯文生视频 · 无音频。按上游实际返回的 Tokens 结算，结算时释放多余预占。',
 'Prepaid video tasks': '预充值视频任务', 'No video tasks yet': '暂无视频任务', 'Copy task ID': '复制任务 ID', 'Charge (CNY)': '实扣金额（元）', 'Open video': '打开视频',
 'Needs reconciliation': '待核对', 'Submitting': '提交中', 'Queued': '排队中', 'Running': '生成中',
 'Ledger and monthly detail': '资金流水与月度明细', 'Month in Beijing time': '筛选月份（北京时间）',
 'Period test credits': '期间测试入账', 'Period settled spending': '期间已结算消费',
 'Showing the latest 200 entries; totals include all entries in the selected period.': '展示最近 200 条，汇总包含所选期间全部流水。',
 'No ledger entries': '暂无资金流水', 'Entry': '类型', 'Balance change': '余额变动', 'Reservation change': '预占变动', 'Balance after': '变动后余额', 'Receipt / task reference': '入账／任务关联',
 'Test credit': '测试入账', 'Reservation': '资金预占', 'Settlement': '消费结算', 'Reservation released': '释放预占', 'Account freeze change': '冻结状态变更',
 'Video API connection': '视频接口接入',
 'Every submission requires a unique Idempotency-Key. Retry the same request with the same value; never resubmit an uncertain task with a new value.': '每次提交须提供唯一 Idempotency-Key。同一请求重试使用原值；结果不明时，请查询任务，不要换值重新提交。',
 'Customer activation and test credits': '客户启用与测试入账',
 'Create an empty customer in Users, then activate prepaid. Existing balances are never converted.': '先在用户管理创建空客户，再启用预充值。已有余额不会自动转换。',
 'Open Users': '打开用户管理', 'Activate prepaid trial': '启用预充值内测', 'Freeze account': '冻结账户', 'Unfreeze account': '解除冻结',
 'Credit customer ID': '入账客户 ID', 'Test credit amount (CNY)': '测试入账金额（元）', 'Unique receipt reference': '唯一入账凭据编号',
 'Review test credit': '核对测试入账', 'Confirm test credit': '确认测试入账',
 'Publish a new price version': '发布新价格版本',
 'CNY per million Tokens. Applies to 5-second 720p text-to-video without audio. Existing tasks keep their original price.': '单位：元／百万 Tokens。适用于 5 秒、720p、无音频文生视频；已提交任务保留原价格。',
 'Cost per million Tokens': '成本单价／百万 Tokens', 'Sale price per million Tokens': '销售单价／百万 Tokens', 'Price source and conditions': '价格来源与适用条件', 'Review new price': '核对新价格', 'Cost': '成本', 'Sale price': '售价',
 'Reconcile uncertain tasks': '处理待核对任务',
 'A failed query or failed video does not prove zero cost. Release funds only after checking the provider record.': '查询失败或视频失败不能证明上游未收费。核实上游记录后，才能释放对应预占。',
 'Release verified zero-cost reservation': '释放已核实零费用的预占', 'Verified zero-cost evidence': '已核实零费用的凭据', 'Review release': '核对释放预占',
 'Enter a nonnegative amount with at most 12 decimal places': '请输入非负金额，最多保留 12 位小数',
 'Enter a stable receipt reference of 8 to 120 characters': '请输入 8 至 120 字符的固定入账凭据编号',
}
translations.update({
 'Task reconciliation and corrections': '任务核对与账单更正',
 'Check the provider task and bill first. Enter the final total, not the difference. Internal trials stay at cost; every confirmation records the operator and evidence.': '先核实上游任务与账单，填写核实后的总额，系统会计算差额。内测按成本价结算，每次确认保留操作人与凭据。',
 'Pause for reconciliation': '暂停查询，转入待核对', 'Bind provider task and resume queries': '关联上游任务，恢复查询',
 'Settle verified bill': '结算已核实账单', 'Correct settled bill': '更正已结算账单',
 'Reconciliation task ID': '待核对任务 ID', 'Load task record': '加载任务记录',
 'Unable to load task record': '无法加载任务记录', 'Current charge': '当前实扣',
 'Provider task ID': '上游任务 ID', 'Reconciliation action': '处理方式',
 'Provider task ID (existing link is retained if blank)': '上游任务 ID（留空保留已有对应关系）',
 'Final customer charge (CNY)': '核实后客户总扣款（元）', 'Final provider cost (CNY)': '核实后上游总成本（元）',
 'Verified total Tokens': '核实后总 Tokens', 'Verified outcome': '核实后的结果',
 'Reconciliation reference': '本次处理凭据编号', 'Verified bill source and reason': '已核实的账单来源与处理原因',
 'Preview reconciliation': '预览结算变化', 'Reconciliation history (latest 100)': '处理记录（最近 100 条）',
 'No reconciliation records': '暂无处理记录', 'Customer charge': '客户扣款', 'Operator ID': '操作人 ID',
 'Evidence and reference': '凭据与依据', 'Confirm reconciliation': '确认账务处理',
 'Confirm ledger change': '确认入账', 'The account remains frozen.': '此次处理后，账户仍保持冻结。',
 'Confirmation failed. Retry with this reference, or cancel and preview the current state again.': '确认未成功。可使用此凭据重试；若账户或任务已变化，请取消后重新预览。',
 'Bill correction': '核对结算／账单更正', 'Reconciliation status change': '任务核对状态变更',
})
for lang in ['en', 'zh', 'zh-TW', 'fr', 'ru', 'ja', 'vi']:
 path = web / f'src/i18n/locales/{lang}.json'
 data = json.loads(path.read_text(encoding='utf-8'))
 for key, value in translations.items():
  if key not in data['translation']:
   data['translation'][key] = value if lang in ['zh','zh-TW'] else key
 path.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
header = (web / 'src/features/dashboard/components/overview/workspace-panel.tsx').read_text(encoding='utf-8').split('*/',1)[0]+'*/\n'
new_files = sorted((web / 'src/features/prepaid').rglob('*.ts')) + sorted((web / 'src/features/prepaid').rglob('*.tsx'))
manifest = root / 'frontend-files.json'
paths = json.loads(manifest.read_text(encoding='utf-8'))
static_file = web / 'src/i18n/static-keys.ts'
static_text = static_file.read_text(encoding='utf-8')
missing = [key for key in translations if json.dumps(key,ensure_ascii=False) not in static_text and repr(key) not in static_text]
if missing:
 static_text = static_text.replace('export const STATIC_I18N_KEYS = [', 'export const STATIC_I18N_KEYS = [\n'+'\n'.join('  '+json.dumps(key,ensure_ascii=False)+',' for key in missing), 1)
 static_file.write_text(static_text,encoding='utf-8')
if 'src/i18n/static-keys.ts' not in paths: paths.append('src/i18n/static-keys.ts')
for file in new_files:
 data = file.read_text(encoding='utf-8')
 if not data.startswith('/*'): file.write_text(header+data,encoding='utf-8')
 name = file.relative_to(web).as_posix()
 if name not in paths: paths.append(name)
for name in ['src/routes/_authenticated/wallet/index.tsx', 'src/routes/_authenticated/keys/index.tsx']:
 if name not in paths: paths.append(name)
manifest.write_text(json.dumps(paths,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print('Prepaid translations and frontend manifest updated.')

# KeyPortal 开发交接

交接整理日期：2026-12-04。功能基线：2026-11-13，原开发提交 `008ee50460f0bd7ab6fb4a1fdfbcd76914f8c9ac`。本仓库采用独立公开快照，不包含原私有仓库的历史对象。

## 1. 项目定位和已定范围

为公司客户提供统一模型入口。管理员创建客户，客户自行创建本站子 Key；上游母 Key 由服务端持有。没有公开注册或下级经销商体系。

当前只做预充值内测，所有入账均标注测试资金，内测售价等于核实后的成本。月结授信、真实支付、正式收款核销均未启用。模型名称保留平台实际 ID；适配对象是天翼云边缘 AI 网关，其底层模型为 Seedance，不能直接把这些平台别名当作火山官方模型 ID。

## 2. 当前进度

| 功能 | 状态 | 接手时注意 |
| --- | --- | --- |
| 本机网关、封闭开户、API Key | 已实现 | 保留 New API 身份与权限链 |
| 中枢风格客户门户 | 已实现 | 复用现有组件，不引入第二套 UI 库 |
| 精确人民币账本、原子预占 | 已实现 | 原生 quota 与预充值账本严格分开 |
| 价格版本、实际 Tokens 结算 | 已实现 | 已提交任务不随改价重算 |
| 耗尽 Key 查询已付费任务 | 已修复 | 禁用、过期及跨客户仍拒绝 |
| 未知任务和有费用失败任务核对 | 已实现 | 无证据不能自动退款或重新生成 |
| 预览、人工关联、退款补扣、审计 | 已实现 | 更正追加流水，保留旧证据 |
| 月度流水查询和汇总 | 已实现 | 不是发布后不可覆盖的月度账单 |
| 不可变月度账单、完整导出 | 未实现 | 下一阶段首要开发任务 |
| 月结授信、真实收款核销 | 未实现 | 不得把测试充值当正式收款 |
| 公网生产部署与安全验收 | 未完成 | 当前只绑定 loopback |
| 手机尺寸完整验收 | 未完成 | 桌面验收不能替代手机验证 |

## 3. 代码导航

下列路径均位于 `customizations/new-api/`；导入后对应实际工作文件位于 `vendor/new-api/`。

| 文件 | 职责 |
| --- | --- |
| `model/keyportal.go` | 钱包、Key 限额、价格、任务、资金流水、预占和结算事务 |
| `model/keyportal_reconciliation.go` | 上游任务唯一关联、预览摘要、人工结算与差额审计 |
| `model/keyportal_test.go` | SQLite / MySQL / PostgreSQL 矩阵、金额和并发测试 |
| `model/keyportal_reconciliation_test.go` | 预览变化、防重、退款补扣、恢复和审计回归 |
| `service/keyportal.go` | 受限视频参数、提交、查询、上游身份核验 |
| `controller/keyportal.go` | 客户账户、Key 限额、管理入账与冻结 |
| `controller/keyportal_reconciliation.go` | 管理员核对详情、预览和确认接口 |
| `router/keyportal-router.go` | 路由、权限分组和管理写保护 |
| `middleware/auth.go`、`model/token.go` | 耗尽 Key 只读查询、账户/Key 约束 |
| `web/src/features/prepaid/` | 账务页面、核对表单、API、精确金额显示和前端测试 |
| `web/src/features/dashboard/components/overview/` | 客户概览和共享工作区组件 |

仓库根目录 `src/billing-policy.mjs` 是金额规格与离线测试辅助；线上账本的唯一事实源是 Go 服务中的 SQL 数据，不能同时从这份 JS 规格扣款。

## 4. 数据实体和不变量

- `kp_wallets`：客户余额、预占、已消费、冻结和版本号。
- `kp_key_limits`：每把 Key 的累计限额、预占和已消费。
- `kp_prices`：不可覆盖的价格版本，任务保存提交时价格。
- `kp_tasks`：本地任务、归属、幂等摘要、预占与结算状态。
- `kp_entries`：资金事件和变动后金额；事件 ID 唯一。
- `kp_upstream_bindings`：一个上游任务只对应一个预充值任务。
- `kp_reconciliations`：人工操作的原值、新值、证据、凭据和操作人。

金额以经过校验的十进制字符串保存，逻辑范围 NUMERIC(38,12)；Go 使用 decimal 运算，前端不能转换为 JS Number。账户与 Key 在一个数据库事务中预占和结算，钱包使用锁与 revision 条件更新。

可用余额 = 账面余额 − 有效预占。新任务必须同时满足账户和 Key 限额。冻结不会因充值或核对解除。原生 quota 只服务旧模式账户；启用预充值的账户不能再走原生非视频收费路径。

结果不明保留预占并阻止新提交。失败视频、查询超时、HTTP 错误都不能证明零费用。没有确认上游幂等保障时，禁止自动重提生成。

## 5. 主要接口

所有管理接口仍需既有管理员身份；管理写操作要求 JSON、自定义头 `X-KeyPortal-Request: 1`，并检查明确的异源 Origin。

| 接口 | 用途 |
| --- | --- |
| `GET /api/keyportal/self` | 客户余额、任务、限额和流水 |
| `PUT /api/keyportal/keys/limit` | 客户调整自己的人民币 Key 限额 |
| `POST /api/keyportal/admin/enable` | 对新的空账户启用预充值 |
| `POST /api/keyportal/admin/credit` | 按唯一凭据登记测试入账 |
| `POST /api/keyportal/admin/freeze` | 设置冻结状态 |
| `POST /api/keyportal/admin/prices` | 发布价格版本 |
| `GET /api/keyportal/admin/reconciliation/tasks/:id` | 管理员任务与核对历史 |
| `POST /api/keyportal/admin/reconciliation/preview` | 只读计算具体处理结果 |
| `POST /api/keyportal/admin/reconciliation/apply` | 按预览摘要确认处理 |
| `POST /v1/contents/generations/tasks` | 提交；必须有稳定的 Idempotency-Key |
| `GET /v1/contents/generations/tasks/:id` | 查询当前客户的任务 |

旧的 `/api/keyportal/admin/release` 已返回 410，禁止绕过预览直接释放。

人工操作：`hold` 暂停自动查询；`bind` 核实并关联上游 ID，仅恢复 GET 查询；`settle` 结算待核对任务；`adjust` 更正已结算总额，只记差额。预览绑定完整指令和账户/任务状态，任何变化都须重新预览。同凭据同内容重试只入账一次，不同内容拒绝。

账单更正录入的是核实后的总额，不是差额。费用超过余额或 Key 限额时拒绝并保留占用。应用级审计采用追加记录，尚未实现双人审批或数据库管理员不可篡改的归档。手填上游 ID 必须由操作人核实，系统不会把手填内容视为供应商认证。

## 6. 接手顺序

1. 阅读本文件、`docs/ARCHITECTURE.md` 和 `docs/DEVELOPMENT.md`。
2. 在规定的独立目录准备本机开发环境，先运行离线测试。
3. 导入固定上游并应用四个补丁；运行源码快照校验，避免漏掉 Git 忽略的 vendor 改动。
4. 构建，启动合成服务，初始化空的测试数据库。不要连接原运营数据库。
5. 依次执行模型账务测试、实际三数据库矩阵、HTTP 集成和受影响的前端测试。
6. 更改资金、归属或鉴权时，必须加入对应回归并验证并发/重启；普通展示修改按影响范围检查。
7. 新付费试验须重新明确预算、凭据来源与验收条件。历史两次 100 秒预算均已关闭；发布仓库不代表续期授权，不得复制空状态来重跑。

## 7. 已有验证证据

2026-11-13历史验收：67项本机 HTTP 端到端检查、SQLite/MySQL/PostgreSQL实际数据库矩阵、15项前端测试、21项Node离线测试、1431文件类型检查、构建与补丁复现通过。真实预充值记录的27项持久性检查和备份独立恢复通过。

两轮受限真实视频测试合计13条成功；这只说明当时的参数组合和样本通过，不代表当前平台价格、模型权限或所有媒体场景都已验收。最终供应商账单仍需由有权限的维护者核对，不能把用量试算当正式最终成本。本次公开整理没有查询或重新核对最新账单。

详细的分层验证状态见 [VALIDATION.md](docs/VALIDATION.md)。原始客户记录、结果链接和账单证据仅保留在私有环境。

## 8. 下一步开发任务

### P0：完成账单与可恢复性

- 不可变月度账单快照：北京时间自然月、完整明细、版本号和内容校验；发布后不覆盖，跨月更正追加调整记录。
- 账单导出：金额保持字符串精度，导出总额与账本对平；限制客户只能导出自己的记录。
- 核对供应商逐任务账单；没有明确任务归属的总账保留未匹配状态。
- 为备份提供不依赖历史测试报告的通用恢复流程；目前 `backup-local.py` 兼做开发验收，依赖 `gateway-report.json`。

### P1：生产前能力

- 正式收款凭据核销、退款权限与双人审批，明确与测试入账的转换边界。
- HTTPS、安全配置、密钥轮换、限流、监控告警、对象结果有效期和审计归档。
- 移动端真实尺寸验收；管理员任务检索与分页，避免仅靠手填 ID。
- 上游策略与更高费用任务：参考视频、音频、分辨率变化和超预占风险须重新设计与验收。

### P2：开发体验

- 将目前固定 Windows 路径提取为集中配置，再验证 Linux/容器部署。
- 完善全部语种翻译；当前新增键已覆盖语言文件，非中文部分保留英文回退。
- 建立自动化流水线及稳定的发布版本策略。

## 9. 代码维护与补丁同步

`vendor/new-api/` 是工作副本且被 Git 忽略。修改后必须更新 `backend-files.json` / `frontend-files.json`（新增文件时）、重新生成补丁，并更新 `customizations/new-api/` 的对应源文件。

`save-backend-patch.py` 和 `save-frontend-patch.py` 对比缓存中的固定原始源码。运行前准备 `D:/CodexData/KeyPortal-Public/cache/source/new-api-<commit>`，内容必须是未打业务补丁的上游源码。后端生成器会单独考虑 loopback 修改。

发布前在空目录重新应用四补丁，再执行 `scripts/verify-source-snapshot.py --source <重建目录>`。不得只提交 vendor 内的修改，也不得把 node_modules、运行密钥、数据库或结果文件加进仓库。

公开打包仅修改开发脚本的隔离目录、为历史付费脚本增加显式开关，并增加文档与源码展示。Go/React业务源码与原开发基线逐文件一致，见 `PUBLICATION.json`。

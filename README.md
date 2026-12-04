# KeyPortal 模型 API 中转站

基于 New API 的客户模型服务门户：公司管理员开户，客户管理本站 API Key，所有 Key 共用客户余额，并对异步视频任务进行预占、结算和异常核对。

**当前状态：Windows 本机内测版。** 已完成预充值账务和异常费用更正，尚未启用正式收款、月结授信或公网生产运营。本仓库于 **2026-12-04** 发布，开发基线为 **2026-11-13 / `008ee50460f0bd7ab6fb4a1fdfbcd76914f8c9ac`**；发布整理不代表重新完成了一轮真实收费验收。

## 已完成

- 复用 New API 的账户、管理员权限、API Key 和网关体系，关闭公开注册。
- 中枢风格的深蓝导航、客户概览、Key 管理、人民币余额、任务和流水页面。
- 金额使用 12 位十进制定点规则；账户与 Key 原子预占，按实际 Tokens 和提交时价格结算。
- 入账、请求和结算防重；余额不足、冻结、跨客户查询和 Key 限额检查。
- 结果不明时保留预占；管理员可关联上游任务、核对收费、追加退款或补扣，保留原始证据。
- 本机模拟上游、生成时长预算保护、三数据库测试、备份与恢复检查。

首批适配模型：`cdance2.5-0807`、`cdance2.0-0807`、`cdance2.0-fast-0807`、`cdance2.0-mini-0807`。预充值内测限定为 5 秒、720p、16:9、纯文生视频、无音频。配置中的价格与样本属于开发测试，使用前须重新核实上游计费条件。

## 从哪里接手

1. **[开发交接文档](HANDOFF.md)**：当前状态、代码入口、关键约束、验收结果和下一步。
2. **[本机开发与复现](docs/DEVELOPMENT.md)**：依赖、初始化、构建、启动和测试命令。
3. **[架构和账务流程](docs/ARCHITECTURE.md)**：单一账本、预占、核对与隔离。
4. **[验证记录](docs/VALIDATION.md)**：明确区分历史验收和本次公开打包检查。

## 源码组织

| 路径 | 内容 |
| --- | --- |
| `customizations/new-api/` | 52 个已修改或新增的 Go / React 源文件，可直接审阅 |
| `patches/` | 对固定上游源码应用的完整补丁 |
| `upstream-lock.json` | 固定 New API 提交和源码压缩包校验值 |
| `plugins/` | 模拟上游和受限视频桥接适配器 |
| `src/` | 精确金额规格、合成服务和付费时长保护 |
| `scripts/` | 导入、构建、启停、测试、备份和核对工具 |
| `tests/` | 离线单测与本机 HTTP 集成测试 |

上游完整源码在导入后生成于 `vendor/new-api/`。补丁是构建输入，`customizations/` 是同一版本的可读源码快照；不要只修改其中一份。同步方法见交接文档。

## 快速开始

目前运行脚本固定使用以下 Windows 开发目录；它们与原私有工作区隔离：

- 仓库：`D:/Projects/KeyPortal-Public`
- 数据、日志和密钥：`D:/CodexData/KeyPortal-Public`

```powershell
git clone https://github.com/7531y/keyportal.git D:/Projects/KeyPortal-Public
Set-Location D:/Projects/KeyPortal-Public
pwsh.exe -NoProfile -File scripts/prepare-local-workspace.ps1
npm test
```

上面只准备开发目录并运行离线测试。完整构建还需要 Go、Bun 和固定上游源码，请按 [开发说明](docs/DEVELOPMENT.md) 操作。所有服务仅监听 `127.0.0.1`；公开源码不等于公开部署。

本仓库不包含母 Key、登录凭据、业务数据库、客户记录、真实账单、视频结果或原私有 Git 历史。付费测试脚本默认拒绝执行，普通启动和离线测试不会发起真实视频生成。

## 许可证与来源

基于 [QuantumNous/new-api](https://github.com/QuantumNous/new-api)，固定提交见 `upstream-lock.json`。保留上游署名、界面版权和 AGPL 许可证，详见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)。

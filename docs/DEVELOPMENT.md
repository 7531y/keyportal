# 本机开发与源码复现

## 支持环境

当前脚本为 Windows 开发环境编写，优先使用 PowerShell 7。固定目录：

- 源码：`D:/Projects/KeyPortal-Public`
- 运行数据：`D:/CodexData/KeyPortal-Public`

目前尚未将路径集中参数化，不要只修改一处路径后就启动。存在同端口实例时，启动脚本会拒绝运行；应先确认实例归属，不要直接杀进程。

基线构建使用 Node.js 24、Python 3、Git、PowerShell 7、Go 1.26.10、Bun 1.4.4。三数据库测试另外需要 Docker Desktop。依赖版本来自已有验收环境，并非对最新版本的推荐。上游 Go/Bun 锁文件随固定源码导入，Bun 安装使用 frozen lockfile。

## 1. 克隆和离线测试

```powershell
git clone https://github.com/7531y/keyportal.git D:/Projects/KeyPortal-Public
Set-Location D:/Projects/KeyPortal-Public
pwsh.exe -NoProfile -File scripts/prepare-local-workspace.ps1
npm test
npm run workspace:check
```

准备脚本创建空数据目录和本机桥接验证串，不读取母 Key，也不启动服务。若已存在数据库会拒绝重新初始化。离线测试只使用合成响应，不连接真实视频服务。

## 2. 导入完整上游源码

```powershell
pwsh.exe -NoProfile -File scripts/import-upstream.ps1
python scripts/verify-source-snapshot.py
```

脚本下载 `upstream-lock.json` 中固定提交的源码压缩包，检查 SHA256，依次应用 loopback、任务标签、界面、预充值账务补丁。`vendor/new-api` 已存在时拒绝覆盖；有未保存修改时先保存补丁，不要删除工作副本来绕过检查。

`customizations/new-api` 是可读快照，不是能独立编译的完整上游源码。校验脚本对52个源文件逐一比较，确保快照与实际导入结果一致。

## 3. 工具链和构建

从各工具的官方发行渠道取得对应 Windows x64 工具链，安装至：

```text
D:/CodexData/KeyPortal-Public/runtime/toolchain/go/bin/go.exe
D:/CodexData/KeyPortal-Public/runtime/toolchain/bun-windows-x64/bun.exe
```

工具链不包含在本仓库；构建脚本也不会自动下载或安装它们。

```powershell
pwsh.exe -NoProfile -File scripts/build-local.ps1
```

构建生成 `runtime/keyportal-local.exe` 和带 SHA256 的 `runtime/build.json`，缓存与日志都在数据目录。正常启动会校验二进制摘要。源码许可证与上游界面署名必须保留。

## 4. 首次启动与模拟初始化

```powershell
npm run start:local
npm run setup:local
```

访问 `http://127.0.0.1:5400`。随机测试登录凭据保存在数据目录的 `secrets/local-accounts.json`，不会输出到终端。不要将此文件放到仓库。

`setup:local` 配置空的本机模拟环境、关闭注册并创建模拟客户和渠道；**不要在已有真实渠道、价格配置或运营数据库上执行初始化**。

客户概览使用模拟模型；预充值金额验证使用专门的本机 HTTP 合成测试。普通启动只启动5400/5399，不打开真实5401桥接。

```powershell
npm run stop:local
```

## 5. 测试层次

### 基础离线测试

```powershell
npm test
```

### 网关和人民币账务 HTTP 测试

服务已初始化并启动后，分别执行：

```powershell
npm run test:integration
node tests/prepaid.integration.mjs
node scripts/check-persistence.mjs
python scripts/backup-local.py
```

这些测试会创建合成账户和记录。原生网关测试会重设指定模拟客户额度；预充值测试会重启服务并短暂监听5401假上游，必须在独立测试环境运行，不能和真实试验共用进程。报告写在数据目录的 `test/`。

`backup-local.py` 除备份外还校验网关验收预期，所以需要先生成 `test/gateway-report.json`；它尚不是任意运营数据库的通用备份命令。

### 三种实际数据库

```powershell
pwsh.exe -NoProfile -File scripts/start-db-matrix.ps1
pwsh.exe -NoProfile -File scripts/test-prepaid-backend.ps1
docker stop kp-public-test-mysql kp-public-test-postgres
```

脚本使用 MySQL 8.4、PostgreSQL 17 和 SQLite，数据库文件绑定到数据目录。容器名称和13306/15432端口当前固定；若已存在同名容器，应先确认其属于本项目，避免复用其他工作区的数据库。测试在随机前缀表中执行新建、升级、重复迁移和账务回归。

### 前端

在 `vendor/new-api/web` 中使用已安装的 Bun：

```powershell
bun run typecheck
bun run test src/features/prepaid/__tests__/prepaid.test.tsx src/features/dashboard/components/overview/__tests__/keyportal-workspace.test.tsx
bun run build
```

再对受影响文件运行项目既有 lint/format，进行浏览器交互和实际手机尺寸检查。不要只用编译通过替代账务确认流程测试。

## 6. 更新源文件和补丁

1. 修改导入后的 `vendor/new-api`，遵守其中 AGENTS.md 和专门账务规范。
2. 新增文件时补充 `backend-files.json` 或 `frontend-files.json`。
3. 准备原始源码基线 `D:/CodexData/KeyPortal-Public/cache/source/new-api-<commit>`；可复制导入缓存 `cache/import-<commit>/new-api-<commit>` 的未打补丁版本，不能用已修改的 vendor 当基线。
4. 执行 `python scripts/save-backend-patch.py` 与 `python scripts/save-frontend-patch.py`。
5. 将清单中的实际工作文件同步到 `customizations/new-api/`，保留前端的 `web/` 前缀。
6. 在独立空目录重建并执行 `verify-source-snapshot.py --source <目录>`，提交所有相应变化。

不要将原私有仓库历史推送到公开仓库。运行结果、备份与凭据始终留在数据目录。

## 7. 历史付费与账单工具

以下脚本依赖私有历史报告或明确的付费试验，不属于新克隆的默认验收：

- `run-live-pilot.mjs`、`run-prepaid-live.mjs`：历史单次试验；公开版要求显式费用开关及外部 Key 文件路径，默认在产生任何试验记录前退出。
- `check-prepaid-persistence.mjs`、`reconcile-pilots.py`、`inspect-live-pilot-videos.mjs`：读取已有历史结果，公开仓库未附带这些输入文件。
- `verify-live-pilot-isolation.mjs`：针对已有历史试验分组检查隔离。

重新运行付费测试前必须获得新的预算和验收方案，核实接口、模型权限和价格。现有固定运行编号不是新预算，不要删除其状态或把空公开目录视作历史预算仍可使用。

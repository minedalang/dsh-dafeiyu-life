# 当前开发测试入口（2.8.5）

本节为现行规范；下方 2.8.4 / 2.8.0 保留历史说明。详见 [dev.2 测试治理](architecture/2.8.5-dev2-test-governance.md)。

| 模式 | Node | Python | 使用时机 |
|---|---|---|---|
| 定向 | 指定实际文件 | 指定实际文件 | 日常改动 |
| quick | 现行核心清单及既有专项 | 四项既有关键测试文件 | 快速健康检查 |
| regression | 全部现行根目录 Node（含既有独立专项） | 四项关键文件 + 显式指定文件，去重 | 阶段验收 |
| full | 全部现行根目录 Node | 完整 `test*.py` 原生发现（另有既有前置专项） | 正式发布、跨语言/运行时/迁移恢复及影响不明 |
| legacy | 历史归档 | 既有前置专项（如解释器可用） | 历史审计，不代表正式验收 |

```powershell
.\run-tests.bat regression
# 额外文件请按影响审计选择；以下为真实专项示例
.\run-tests.ps1 -Mode regression -PythonTests @('test_v282_dev18_official_dynamic_stream.py')
.\run-tests.ps1 -Mode full
```

`-PythonTests` 仅限 regression，必须是 `test/` 下真实根目录文件名；拒绝不存在的文件、通配符及路径，不因 `Ran 0 tests` 的文件名错误而误判通过。Node 覆盖不按影响报告自动缩减。四项关键 Python 文件仍使用既有前置及末尾运行次序；重复选择前置文件不会再次运行。回归模式不是正式放行；Windows 普通及管理员 full、PR/main 和 Tag CI 仍为双全量。云端仅执行相关定向测试。

## 2.8.6-dev.13 · 受限账号期间的离线社交验收

在源码根目录执行下列定向测试，不需要启动 DSH、扫码或访问真实 B站，不使用真实账号目录，也不调用收费模型。测试使用独立临时目录、合成来信、虚拟时间、合成回执和受控注入的推送快照；用真实通知调度器、私信引擎、原事务门禁与健康状态投影验证相应行为。评论这里只验证调度派发，不是完整评论执行器；不是产品级模拟模式，也不是实际投递证明。

```powershell
node --test test/dev13-local-websocket.test.mjs test/dev13-social-offline-integration.test.mjs test/rc5-dm-offline-simulation.test.mjs test/message-burst.test.mjs test/v281-rc-notification-sentinel-scheduler.test.mjs test/v281-rc-notification-sentinel-health.test.mjs test/v271-dev3-three-phase-execution.test.mjs test/v271-dev4-life-agent-phase6ijk-send-transactions.test.mjs
python -m unittest discover -s test -p test_v271_three_phase_outbound_gate.py
npm run check:test-governance
```

`test/dev13-local-websocket.test.mjs` 使用 Node 22 自带 WebSocket 客户端和仅绑定 `127.0.0.1` 随机端口的测试服务，传输自定义合成计数 JSON；真实本地握手、文本帧、断线，夹具驱动恢复连接，HTTP 降级仍为合成计数回调。覆盖断线期间新消息补收、恢复后去重、明确拒绝不降级。不复刻 B站私有协议或认证，不测试生产自动重连/心跳；运行机器需允许本地回环监听。

Node 跨语言门禁测试使用自身的 Python 查找路径；若不可用应先配置测试环境，不得跳过门禁冒充通过。Python 使用可用的 Python 3；此专项无需真实 SDK 登录或网络连接。测试临时数据不会导入实际记忆，真实账号仍须遵守平台限制。预计解封日期不是恢复证据；真实平台验收仅在官方确认恢复及相应权限允许时进行，不自动补发积压消息。Windows/DSH 宿主、完整评论引擎及真实管理页面仍须单独验收。

# 2.8.4 发布测试入口（历史）

现行 [功能/用例清单](release/2.8.4-release-checklist.md) 与 [发布命令](release/2.8.4-publish-commands.md) 优先。全量原生发现根目录测试，catalog 仅保留既有保护和历史审计；云端仅运行定向回归，Windows 普通及管理员 full 是发布门禁。真实短时验收按用例执行，不把长期自然联想数量当成强制成功指标；长周期稳定性仍可另行观察。日常开发无需登记、Hook 或专用安装器，参见 [开发与发布流程](development-workflow.md)。以下为 2.8.0 历史治理说明。

## GitHub Actions：查看失败原因

PR / main 与 Tag 发布流水线仍执行完整 Node/Python 回归。Node 使用原生测试事件输出失败文件、用例、位置、简短异常及总数；在 Actions 运行页 **Summary** 查看失败汇总，Annotations 查看定位信息。完整原生 TAP 作为 `node-full-tap-<run_attempt>` 附件保存 14 天，失败时也上传。报告器不改变测试范围、跳过规则或退出码；Python 及发布门禁保持原样。旧运行不会补生成新报告。

# 2.8.0 测试执行与历史测试治理

## 为什么默认测试列表缩短

原来的 `run-tests.bat` 把 2.4 至 2.8 的数百个历史断言、版本号和 UI 字符串快照一股脑运行。单批出现一个失败就标红，而且 Windows 下 PowerShell 5.1 将 Node UTF-8 输出解码为本地代码页，导致报错不可读。

现在分为三种**明确命名、互不冒充**的模式：

| 命令 | 目的 | 覆盖范围 |
|---|---|---|
| `run-tests.bat` | 日常当前版本核心回归 | `test/current-core-tests.txt`，Python 关键交易/回执/额度专项，插件自检 |
| `run-tests.bat full` | 发布前完整回归 | 所有根目录内当前仍维护的 Node 测试、全部 Python 测试、插件自检；历史版本专属快照不再充当发布门禁 |
| `run-tests.bat legacy` | 历史发行快照审计 | 单独测试 `test/legacy`；应在当时版本 Git tag 上解释结果 |

PowerShell 可运行 `powershell -NoProfile -ExecutionPolicy Bypass -File .\run-tests.ps1 -Mode full`；详细逐条输出设置 `DAFEIYU_TEST_VERBOSE=1`，日常默认只在终端展示各步骤概况与失败名称，详细 TAP/traceback 始终以 UTF-8 存到 `%TEMP%\dsh-bili-scroll-plus-details-*`。

**快速通过不等于全量通过，也不是正式版本可发布证据。** 即便快速通过，发布还必须经过 full、Windows / 真实平台 / 72 小时等验收。完整测试目前还有真实或历史失败，不得通过删除断言、跳过安全检查或回填假回执制造绿色报告。

## 历史测试清理准则

只归档明确固定**旧版发行版本号、旧 README 文案、旧 UI 结构**且不承载当前平台安全约束的测试。具有业务安全价值的老测试即使命名 `v24xx` 也应继续保留。归档测试保留在 `legacy` 模式并可在相应旧版 tag 上运行；不再用固定旧版本断言阻断新版的 full 回归。

可在当前代码中逐项将过时断言改写为验证现有行为（优于删除）；确实无法迁移的单独说明为何不适用于 2.8.0。每次移动应在本文件及 changelog 记录清单和理由。

## Windows 平台差异

- Windows 未开启 Developer Mode、缺少符号链接创建特权时，涉及攻击性 symlink 的安全测试会明确 `SKIP` 而非 `PASS`。完整发布验收需使用具备相应权限的独立 Windows 环境复测；不能替换为普通文件以伪造覆盖。
- 测试应先关闭 SQLite 连接/日志句柄，再删除 `%TEMP%` 的临时文件夹。Python 中 `with sqlite3.connect(...)` **不会**自动关闭连接，必须 `contextlib.closing(...)`。
- UTF-8 输出和 `--test-reporter=tap` 用于准确定位 `not ok` 的单项失败，不再只有 36 批 FAIL 的汇总。
- 运行时勿与正在使用同一测试数据目录的其他测试实例互相覆盖；所有测试默认只应使用临时目录和模拟平台。

## 当前尚未解决的事项

原 Windows 完整日志存在旧版本锁定断言、旧管理界面字符串、主 Session 工具契约、跨平台符号链接权限与 Python 回执模拟接口等混合失败。此次修复了可复现的测试夹具、清理顺序与运行入口；**不声称所有旧版业务断言已修复**。完整审计仍应针对各个 `not ok` 分类修复，尤其账号隔离、Life 唤醒、跨进程锁、外发回执和不可重放行为。

## dev.13 第六阶段：设置回读和已知私信限制

在源码根目录使用 Node 22，执行以下离线定向测试（PowerShell 同样适用）：

```powershell
node --test test/v271-dev9-config-host-mirror.test.mjs test/v271-dev41-video-agent-configurable-interval.test.mjs test/v280-management-settings-final-contract.test.mjs test/dm-autoreply.test.mjs test/dev13-local-websocket.test.mjs test/dev13-social-offline-integration.test.mjs test/rc5-dm-offline-simulation.test.mjs
python -m unittest discover -s test -p test_v271_three_phase_outbound_gate.py
```

覆盖真实设置保存/回读/磁盘、宿主镜像故障及版本化 Life 设置入口，已确认限制在模型调用前阻止私信回复、保留来信历史且不重放，以及本地 WebSocket 与模拟 HTTP 切换。使用临时数据和模拟适配器，不要求真实账号解封；不是完整 DSH 产品模拟入口。真实平台禁止的操作不得用于验收。

## dev.13 第七阶段：可手动操作的开发模拟器（源码目录）

在已应用第六阶段累计补丁的源码根目录使用 Node 22：

```powershell
node tools/dev13-social-simulator.mjs --demo
node tools/dev13-social-simulator.mjs
```

第一条自动执行一组离线场景；第二条进入交互命令行，每输入一行按 Enter 查看 JSON 结果。只输入合成内容，不输入真实私信或凭据。该工具不依赖 DSH 宿主、不读取真实配置和账号、不调用模型服务，不进入真实记忆网关。唯一网络连接为本机 `127.0.0.1` 随机端口的合成 WebSocket；HTTP 为内存模拟回调，回复为固定测试夹具，所有回执均为合成。正常退出关闭服务并删除本次独立临时目录。该工具不随普通 npm 安装分发，需从源码根目录运行。

| 命令 | 预期 |
|---|---|
| `dm 模拟来信` | 真实私信引擎处理合成消息，两条合成气泡回执 |
| `duplicate` | 重复通知不新增外发 |
| `drop` | 本地 WebSocket 断开，进入 HTTP 模拟模式 |
| `dm 断线来信` | 虚拟时间推进，HTTP 模拟补收 |
| `connect` | 恢复本地 WebSocket，已有消息不重发 |
| `comment` / `at` | 对应通知类别派发（不执行评论回复） |
| `deny-send` 后 `dm 模拟来信` | 发送限制前置门禁，无回复生成、无发送尝试 |
| `unknown-next` 后 `dm 模拟来信` | 在新的未封禁模拟会话中，首气泡投递未知，剩余停止，重复通知不重发 |
| `block-source` 后 `tick` | 明确阻断不降级 HTTP |
| `status` / `quit` | 查看当前模拟状态 / 关闭并清理 |

每次重开工具均为全新模拟会话；时间步长只是虚拟时钟，不代表生产请求频率或等待时间。`httpCounterReads` 仅计模拟计数回调，`attempts` 与 `confirmed` 均非平台投递记录。不能据此认定真实模型、评论引擎、生产自动重连、DSH 页面、真实记忆隔离或平台授权已验收。真实受限账号不得用于发送测试。

定向复验：

```powershell
node --test test/dev13-social-simulator.test.mjs test/dev13-local-websocket.test.mjs test/dev13-social-offline-integration.test.mjs test/rc5-dm-offline-simulation.test.mjs test/dm-autoreply.test.mjs test/v281-rc-notification-sentinel-scheduler.test.mjs test/v281-rc-notification-sentinel-health.test.mjs
```

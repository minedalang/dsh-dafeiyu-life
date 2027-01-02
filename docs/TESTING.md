# 当前测试入口（2.8.8）

## 2.8.8-dev.95 · 可验证研究、改题后的方法与自然收束

[生产架构](architecture/2.8.8-dev95-learning-evidence.md) · [阶段验收](release/2.8.8-dev95-audit.md)

本轮新增 test/v288-dev95-learning-evidence.test.mjs 与在线 Life 连续四轮回归，覆盖真实 Python、旧样本、重复取材、过期撤权、计划修订、改题和原版本。整套测试目录静态巡检，定向限时分组、实际路由及浏览器前后对照，不将隔离模型输出当作自然运行。结果、测试命令和失败见阶段验收。


## 2.8.8-dev.94 · 自主选题、实练与研究收束

[生产架构](architecture/2.8.8-dev94-autonomous-learning.md) · [阶段验收](release/2.8.8-dev94-audit.md)

新增 test/v288-dev94-learning.test.mjs，并在在线/本地规划器、工作台与导出用例中核对选择、执行、拒绝和撤权。先跑 node scripts/test-governance.mjs check 与 impact，再按验收档案分组限时执行。以原账本、投递记录和真实版本核对，不以轨迹缺项判断主动放弃。

## 2.8.8-dev.93 · 自主分类、研究价值与生活流原题详情

[生产架构](architecture/2.8.8-dev93-research-flow.md) · [阶段验收](release/2.8.8-dev93-audit.md)

专项 node --test test/v288-dev93-research-flow.test.mjs，联动现有 dev13、学习、角色、管理路由及历史用例。覆盖合并分类与尝试、原版本、结题、真实前序尝试、拒绝跨作用域/过期、候选与确认、批量回执；用隔离真实账本和 Chromium 1440×900、390×844 验证详情与窄屏。按审计列出限时分组、实际结果与未验收事项。

## 2.8.8-dev.92 · 自主生活节奏、探索接续与认知池轮换

[生产架构](architecture/2.8.8-dev92-life-rhythm.md) · [阶段验收](release/2.8.8-dev92-audit.md)

专项用 node --test test/v288-dev92-life-rhythm.test.mjs 与 python -m unittest discover -s test -p test_v2499_meme_evidence.py。覆盖重启、暂停、提前、过窗、拒绝过期证据、跨页核验、容量失败及备份恢复。分组上限与剩余实机范围见验收。

## 2.8.8-dev.90 · 日常自主反思

[架构与自主性排查](architecture/2.8.8-dev90-autonomous-reflection.md) · [验收与交付](release/2.8.8-dev90-audit.md)

新增 test/v288-dev90-reflection-choice.test.mjs。用 node --test test/v288-dev90-reflection-choice.test.mjs 复核单条、空选、连续变更数量、超窗轮换、伪造选择、失效、双池分流、续步与 SQLite 落库。跨版本回归另覆盖配置、备份、隐私、衰减、回执与退出。定向测试不等同于全量验收。

## 2.8.8-dev.89 · 认知池、练习接续与锁恢复

[架构与使用](architecture/2.8.8-dev89-reflection-pools.md) · [验收与交付](release/2.8.8-dev89-audit.md)

新增同题两次写入只有一份回执、重启浏览顺序、暂存唤回、身份切换、异步失败与真实子进程退出场景。按本批验收记录分组限时复跑。浏览器分别核对宽屏和 390 像素窄屏。只有合成响应的用例不能替代生产接口和库副本核验。

## 2.8.8-dev.88 · 自主探索、旧题整理与短时恢复

[实施架构与边界](architecture/2.8.8-dev88-study-visibility.md) · [定向验收与交付](release/2.8.8-dev88-audit.md)

短样本按轨迹版本拆分，先查预算阻塞和模型输入，再查选择与回执。用退出子进程、同库竞争、模拟时间与真实管理路由覆盖短日志不易命中的分支。保留首次失败与复测结果。

## 2.8.8-dev.87 · 自主课题续作、跨视频补证与双模式认知练习

[实施架构与边界](architecture/2.8.8-dev87-study-continuity.md) · [定向验收与交付](release/2.8.8-dev87-audit.md)

先运行测试治理 check 和受影响文件 impact，再按验收记录的定向分组执行。普通 Node 测试逐文件串行，单项 45 秒，单组外层 210 秒。耗时敏感的工作区和跨版本原生沙箱按组复核，保留首次失败。鸿蒙无 WebAssembly 用独立 Node 子进程和合成身份，不替代签名实机。新增四轮 Life 用例贯通已见分镜、视觉观察、确认、重启后程序和回读。禁止将受控模型决策计入自然样本。

## 2.8.8-dev.86 · 自主学习触发审计与设置分离

[触发、存储与设计](architecture/2.8.8-dev86-study-flow.md) · [验收记录](release/2.8.8-dev86-audit.md)

定向回归：`node --test --test-concurrency=1 --test-timeout=45000 test/v287-study-recognition.test.mjs test/v287-local-workbench.test.mjs`，外层 155 秒。实际管理路由浏览器覆盖两模式及 390px 窄屏、两页互斥/同入口关闭/返回/保存后重新验证与恢复、首次设置门禁。按实际样本身份与版本统计决策，不运行上传用户的模型或执行上传日志内内容。

## 2.8.8-dev.85 · 双模式程序产物与复核

[架构与操作](architecture/2.8.8-dev85-program-products.md) · [验收记录](release/2.8.8-dev85-audit.md)

- 直接相关回归使用 `node --test --test-concurrency=1 --test-timeout=85000 test/v288-native-management.test.mjs test/v288-native-workspace.test.mjs`，外层限时 240 秒。额外定向检查 Planner 跨日、安装预检和实际管理页面。
- Linux 独立测试环境逐版运行 `bash tools/check-native-linux-lab.sh <prefix> --require-ptc --process --require-python-media --require-managed-python`，每版限时 160 秒。必须使用专用样本目录和预装依赖。
- 原生检查必须看到实际命令新建文本、登记并读回、隔离使用同一副本及结果核验。媒体检查从 ffprobe 提取帧数，交给 Lua 复算时长。单看退出码、工具列表或隔离引擎自检不足以通过。

## 2.8.8-dev.83 · 双模式与受管解释器

定向：`node --test --test-concurrency=1 test/v288-native-management.test.mjs test/v288-native-workspace.test.mjs`，覆盖两种模式、管理授权和目录、受管候选、Windows Application 枚举、父子进程失败与实际调用、撤权。并行重负载可能使旧有时间敏感夹具超时，串行复跑须记录首次失败。
真实四版：`bash tools/check-native-linux-lab.sh /trusted/prefix --require-python-media --require-managed-python`，受管虚拟环境在临时 stateDir 中准备（不安装新依赖），脚本使用生产 DSH 解释器变量，独立验收媒体；另 `--require-no-python` 检验宿主 PATH 缺失。参考 [审计](release/2.8.8-dev83-audit.md)，Windows 真实 PowerShell 不以合约夹具代替。

## 2.8.8-dev.82 · 四版原生 DSH 与 Python 媒体链路

[原生宿主排查与使用](architecture/2.8.8-dev82-native-python.md) · [实测与交付](release/2.8.8-dev82-audit.md)

定向：node --test --test-concurrency=1 --test-timeout=85000 test/v288-native-management.test.mjs test/v288-native-workspace.test.mjs；同组 --jitless。官方组件使用 node tools/check-native-next.mjs <独立 npm 前缀> --require-host-shell --require-python-media；实际 Python 不在可搜索 PATH 的夹具可用 --require-no-python 验收保留其他命令。可在支持用户/挂载/PID 命名空间的 Linux 用 bash tools/check-native-linux-lab.sh <独立前缀> --require-python-media（见操作文档）；不是安装或升级宿主沙箱的工具。验收生成合成 PNG/静音视频，不调用网络、模型或真实用户数据。

## 2.8.8-dev.81 · 自主学习双模式与 DSH 兼容

[开启与权限](architecture/2.8.8-dev81-study-modes.md) · [实测与交付](release/2.8.8-dev81-audit.md)

沿用下方工作区双环境命令，新增原生首选、无选择拒绝、跨协议执行器替换、目录外删除和改名、子进程与撤权检查。官方组件按验收文档用 --host-shell 观察，--require-host-shell 要求原生真实成功。另按名称筛选 dev13-host-home-episode 的 DSH 原生工作用例。

## 2.8.8-dev.80 · 工作区脚本复用与自主编程

[操作和权限](architecture/2.8.8-dev80-workspace.md) · [增量与验收](release/2.8.8-dev80-audit.md)

先执行 node scripts/test-governance.mjs check 和 impact。按目录分组串行运行，保留首次失败及重跑结果。

```bash
node --test --test-concurrency=1 --test-timeout=65000 test/v288-native-management.test.mjs test/v288-native-workspace.test.mjs
node --jitless --test --test-concurrency=1 --test-timeout=65000 test/v288-native-management.test.mjs test/v288-native-workspace.test.mjs
```

覆盖跨题复用、撤权、来源冲突、文件淘汰、改动、重启、程序报错与像素结果。媒体工具实测口径见验收记录。

## 隔离技能与可选原生 DSH · dev.79 增量检查点

[现行方案与验收范围](architecture/study-isolated-shell.md)

运行 node --test test/v288-native-management.test.mjs test/v288-native-workspace.test.mjs，并复跑 --jitless。官方组件夹具用 node tools/check-native-next.mjs <独立安装目录> --host-shell 检查已授权路径和拒绝路径。强制验收正向原生读取用 --require-host-shell，沙箱不可用时应失败，不可用受控夹具结果冒充实机。

## 2.8.8-dev.79 · 选目录开启自主学习

[架构与操作](architecture/2.8.8-dev79-managed-study.md) · [阶段验收](release/2.8.8-dev79-audit.md)

先用锁文件准备依赖。按组设置超时，禁止将单次超时当成通过。保留上版工作台、创作、学习与离线审计回归。本版重点包括无启动变量、同目录续用、切换撤权、服务替换、错误守卫、临时探针不扩权、预算压缩和重开后首次自选直接写入。

```sh
node --test --test-timeout=65000 --test-concurrency=1 test/v288-native-*.test.mjs
node --test --test-timeout=65000 --test-name-pattern="DSH 原生工作|长语境|study|学习|课题|工作区|技能|复盘" test/dev13-host-home-episode.test.mjs
node --jitless --test --test-timeout=40000 test/v288-dshm-runtime.test.mjs test/v287-harmony-json-fallback.test.mjs
python -m unittest discover -s test -p test_life_history_audit.py
npm run check:test-governance
npm run check:context-budget
npm run check:life-architecture
```

兼容工作流保留 Node 22、24.20.0，增加 24.24.0。对隔离安装前缀运行 `node tools/check-native-next.mjs <prefix>`。固定组件为 0.2.2-rc.5、0.3.0-rc.5、0.4.0-rc.2、0.4.1-alpha.1。第二组可传 `--upgrade-from <旧前缀>`。另起进程传 `--process` 记录进程失败原因，不降级到不隔离执行。

## 历史 dev.78 · 工作区进程预检与跨题学习验证

[架构与使用](architecture/2.8.8-dev78-workspace-learning.md) · [验收记录](release/2.8.8-dev78-audit.md)

分批运行以下定向测试，每批另设外层限时。使用固定版本官方组件的步骤见原生工作区兼容工作流。进程正向测试单独传入 --process，不以文件通过代替。

```bash
node --test --test-timeout=42000 --test-concurrency=2 test/v288-native-management.test.mjs test/v288-native-workspace.test.mjs
node --test --test-timeout=40000 --test-name-pattern='DSH 原生工作|长语境|study|business export' test/dev13-host-home-episode.test.mjs test/v281-dev3b3321-scheduler-live-export.test.mjs
python -m unittest discover -s test -p test_life_history_audit.py
node tools/check-native-next.mjs "$NEXT2"
node tools/check-native-next.mjs "$NEXT3" --upgrade-from "$NEXT2"
```

用本机管理页验证缺变量与有限隔离、13 步逐项回执、失败停止、脱敏复制、窄屏布局。技术练习不得改变真实课题版本、最近工具操作或决策计数。

## 历史 dev.77 · 学习链路主动诊断检查点

定向运行 `node --test --test-concurrency=2 --test-timeout=30000 test/v288-native-management.test.mjs test/v288-native-workspace.test.mjs`。检查临时课题六阶段、实际失败回执、宿主与学习结果分离、授权关闭、真实账本不变、样本清理、原权限与互斥。hostDouble 为真实文件效果和受控宿主契约，不是官方沙箱实测；Windows/Chromium 页面需后续独立复验。

## 2.8.8-dev.76 · 文件练习、复测与认知修正

[架构与操作](architecture/2.8.8-dev76-native-practice.md) · [验收记录](release/2.8.8-dev76-audit.md)

在隔离临时目录设置 TMPDIR，按组限时运行。官方组件版本与安装参数见 .github/workflows/native-workspace-matrix.yml。严禁指向真实用户数据。

```bash
node scripts/test-governance.mjs check
node --test --test-concurrency=2 --test-timeout=45000 test/v288-native-*.test.mjs
node --test --test-name-pattern='DSH 原生工作|长语境' test/dev13-host-home-episode.test.mjs
node --test --test-name-pattern='长上下文' test/v288-private-creative-loop.test.mjs
node --test --test-name-pattern='study|business export' test/v281-dev3b3321-scheduler-live-export.test.mjs
python3 -m unittest discover -s test -p test_life_history_audit.py
npm run check:life-architecture
npm run check:context-budget
```

按下方 dev.75的官方夹具命令分别执行两代组件，核对先失败再通过的真实改稿、父调用拒绝和同 ID 恢复。进程专项结果独立记录。复测须检查不同进程互斥、超时排空、撤权和重新授权、路径淘汰、截断工具输出与完整文件不一致、条件伪造、重复样本、规则跨题、旧题入口和轨迹脱敏。

## 2.8.8-dev.75 · 跨版本兼容、资料复用与工作区恢复

[架构与操作](architecture/2.8.8-dev75-native-recovery.md) · [验收记录](release/2.8.8-dev75-audit.md)

矩阵见 `.github/workflows/native-workspace-matrix.yml`：Windows/Linux × Node 22/24；各自隔离、固定两代官方组件、同 ID 升级。每步超时，fail-fast=false；进程专项手动触发，失败不改用宽权限。

```bash
# TMPDIR 指向仓库外可写的临时目录
node --test --test-concurrency=2 --test-timeout=40000 test/v288-native-workspace.test.mjs test/v288-native-management.test.mjs
node tools/check-native-next.mjs "$NEXT_PREFIX"
node tools/check-native-next.mjs "$NEXT3_PREFIX" --upgrade-from "$NEXT_PREFIX"
# 可用完整沙箱时另外执行，两类真实进程证据独立报告
node tools/check-native-next.mjs "$NEXT3_PREFIX" --process
```
失败保留首次证据。覆盖双协议包装、半混合拒绝、断盘或同名替换、恢复历史、旧授权撤回、挂起取消、表外文件复核、只读跨题、过期引用、Shell 创建/覆写探针、PTC-only 根拒绝。定向结果不等于全量或实际客户端通过。

## 2.8.8-dev.74 · 专属会话兼容与学习室引导

[架构与操作](architecture/2.8.8-dev74-skill-setup.md) · [验收记录](release/2.8.8-dev74-audit.md)

按下方历史记录 dev.73 与其引用的 dev.71 说明准备 NEXT_PREFIX。新版使用另一个空目录。依赖只供隔离回归使用，禁止指向真实用户目录。Bash 示例使用独立超时。

```bash
NEXT3_PREFIX=$(mktemp -d)
npm install --prefix "$NEXT3_PREFIX" --ignore-scripts --legacy-peer-deps --no-fund --no-audit --save-exact @deepseek-ai/cordis@4.2.1 @deepseek-ai/cordis-plugin-{loader,include}@1.2.1 @deepseek-ai/cordis-plugin-group@1.1.0 @deepseek-ai/dsh-{agent,agent-preset-registry,attachment,base,bash-local,compaction,credentials,error,fs,fs-local,home-paths,http-proxy,jobs,launch-environment,ptc-runtime,pwsh-local,sandbox,sandbox-policy,scope,session,session-data,session-persistence,session-query,session-telemetry,shell,spill,subprocess,tool-fs,tools,typert-protocol,workflow,working-directory,workspace}@0.3.0-rc.5
timeout 105 node tools/check-native-next.mjs "$NEXT_PREFIX"
timeout 105 node tools/check-native-next.mjs "$NEXT3_PREFIX" --upgrade-from "$NEXT_PREFIX"
timeout 100 node --test --test-timeout=40000 --test-concurrency=2 test/v288-native-*.test.mjs test/v287-local-workbench.test.mjs
```

升级用例由旧版创建并刷盘，销毁旧上下文，再由新版恢复同一会话且执行真实临时文件操作。仅挂载相关官方组件。进程对照另加 --process，需要可用沙箱。浏览器任务见验收记录。

## 2.8.8-dev.73 · NEXT Web 专属预设与多文件复核

[架构与操作](architecture/2.8.8-dev73-web-preset.md) · [验收记录](release/2.8.8-dev73-audit.md)

定向执行原生目录、管理与多文件回归。系统临时目录不可用时在仓库外建立可写 TMPDIR。官方组件在隔离 npm 前缀安装，使用 dev.71 验收记录的固定依赖，并在相同前缀增加下列组件。不要使用用户 DSH 家目录。

```bash
timeout 70 node --test --test-concurrency=2 --test-timeout=35000 test/v288-native-workspace.test.mjs test/v288-native-management.test.mjs
timeout 65 node --test --test-concurrency=2 --test-timeout=35000 test/dm-inbox.test.mjs test/dm-network.test.mjs
npm install --prefix "$NEXT_PREFIX" --ignore-scripts --legacy-peer-deps --save-exact --no-audit --no-fund @deepseek-ai/cordis-plugin-{loader,include,group}@1.1.0 @deepseek-ai/dsh-typert-protocol@0.2.2-rc.5
timeout 70 node tools/check-native-next.mjs "$NEXT_PREFIX"
```

[基础依赖清单](release/2.8.8-dev71-audit.md#隔离复跑)。Web 夹具只加载工具相关预设行。应覆盖禁用全局工具、旧空会话、预设迟到、已选只读、切换禁用、PTC-only、真实文件、取消和重开。带 --process 的额外实验需要可用的本机进程沙箱，禁止降级执行。

## 2.8.8-dev.72 · 自主技能显式开启与 NEXT 工具逐项验收

[架构与使用](architecture/2.8.8-dev72-workspace-opt-in.md) · [验收与边界](release/2.8.8-dev72-audit.md)

- 已完成：新身份自主技能、独立文字与绘画默认关闭；主人明确勾选后原子授权并引导选择目录、初始化、检测专属会话。保留显式旧授权和历史。
- 已完成：NEXT 内部只派发经核验的绝对路径；逐项工具证据区分注册、直接入口、定义、接口、后端、守卫、回执和实际效果。读探针独立于失败的写探针。
- 已完成：官方默认无文件观察策略配置下，同题最近写改的版本摘要阻止已知旧资料覆盖；主动读回稳定新版本后才能按该版本继续。不是跨进程原子 CAS。
- 下一阶段：依据 Windows 实机逐项诊断收口部署差异；独立验证完整 Windows Shell 写隔离；多文件复核与跨题权限按现有账本推进。PTC 继续默认不开放，待审批、取消和子调用隔离全链核验。

## 2.8.8-dev.71 · NEXT 工作目录与资料复核

[架构与操作](architecture/2.8.8-dev71-next-workspace.md) · [测试与边界](release/2.8.8-dev71-audit.md)

定向运行下列命令。先确保系统临时目录存在，限制并发与单文件执行时间。宿主专项使用仓库外安装的官方包，详见验收文档。

```sh
node --test --test-concurrency=2 --test-timeout=35000 test/v288-native-workspace.test.mjs test/v288-native-management.test.mjs test/v288-study-composition.test.mjs test/v288-study-continuation.test.mjs test/v288-study-recall.test.mjs test/v288-skill-loop-stage.test.mjs test/v288-python-project.test.mjs
node --test --test-concurrency=2 --test-timeout=35000 --test-name-pattern='DSH 原生工作 Session|生产视觉适配器三条路线|production watch adapter binds' test/dev13-host-home-episode.test.mjs test/v287-study-studio.test.mjs test/v287-study-recognition.test.mjs
node tools/check-native-next.mjs "$NEXT_PREFIX" --process
```

## 2.8.8-dev.70 · 取消、排空与退出回执

[阶段验收](release/2.8.8-dev70-audit.md) · [架构流程](architecture/2.8.8-dev70-native-cancel-and-receipts.md)

定向回归使用以下命令，先创建容器临时目录以避免受限环境缺少 `/tmp`：

```sh
mkdir -p /tmp
node --test --test-timeout=30000 test/v288-native-workspace.test.mjs test/v288-native-management.test.mjs test/v288-study-composition.test.mjs
node --check lib/study-native-host.mjs
node --check lib/study-native-window.mjs
node --check lib/life-skill-learning.mjs
node --check lib/management-console.js
```

追加现场诊断回归：核对严格服务查找、方法缺失、查找异常、恢复后同一绑定重新连接；只有主人路由返回接口名称，日志仅记录探测的有限分类。

重点核对取消请求必须等待真实 provider 排空、取消后同一 Session 能继续写入、非零前台退出带 `exitCode`、管理接口重复取消保持幂等，以及 PTC 仍然不因本批变更而开放。

## 2.8.8-dev.69 · 工作区免命令行配置

[配置与架构](architecture/2.8.8-dev69-workspace-ui.md) · [验收](release/2.8.8-dev69-audit.md)

主人在当前身份的管理中心直接选择父目录并确认；默认推荐核心目录的独立同级位置，支持指定其他本机磁盘和按需创建末级目录。确认后原绑定记录 schema 3、作用域和代际即可生效，旧配置可在暂停后显式接管。未配置的新用户不开放工具；原生已选后离线不自动回退。Shell 启动许可、宿主核验和原限制保持。下一批继续真实 DSH/Windows 的程序退出、取消恢复及 PTC 核验，然后推进技能资料复用。

## 2.8.8-dev.68 · DSH 工作目录管理

[配置与架构](architecture/2.8.8-dev68-workspace-management.md) · [阶段验收](release/2.8.8-dev68-audit.md)

定向回归运行 `node --test --test-concurrency=2 --test-timeout=30000 test/v288-native-management.test.mjs test/v288-native-workspace.test.mjs test/v288-python-project.test.mjs`。浏览器从学习设置进入目录管理，检验无授权、目录断开、初始选择、宿主缺失、暂停迁移、重绑、权限恢复与刷新。实机需补充 Windows ACL、真实 DSH 版本和外盘重挂，保留同点冷备。

## dev.66 原生 Session、真实目录与接入契约

[架构及配置](architecture/2.8.8-dev66-native-workspace.md) · [验收](release/2.8.8-dev66-audit.md)

```sh
node --test --test-timeout=30000 test/v288-native-workspace.test.mjs
node --test --test-timeout=30000 test/v2475-main-session-bridge.test.mjs test/v288-python-project.test.mjs test/v288-study-composition.test.mjs
npm run check:life-architecture
npm run check:test-governance
```

夹具用真实本机文件、独立模拟 DSH 契约、无模型和网络，不能替代安装版本。以 DSH 普通启动身份检查 native-init/check 后，等待已授权自选题自主选择 dsh.open；程序会自动产生文件探测和可选 Shell canary 结果。观察 native-ready、native-received、native-program-error、native-unverified、native-timeout 和组合进度。实际 Windows ACL partial 不通过任意 Shell，验证 WSL 明确兼容切换。重启确认同一 Session ID 与原文件，撤权、离线、工作目录变化、工具替换不能重新运行旧请求。日志不要采集命令、目录或私人输出。

## dev.65 项目运行与外置资料

[配置与架构图](architecture/2.8.8-dev65-project.md) · [验收](release/2.8.8-dev65-audit.md)

在普通用户 Linux 环境运行，需 /usr/bin/python3、libseccomp.so.2 与可写的测试临时目录。先以实际启动用户执行 runner 探测。仅存储场景可在没有 Python 运行器时独立测试。不能把平台跳过计为运行通过。

```sh
node --test --test-timeout=30000 test/v288-python-project.test.mjs
node --test --test-timeout=30000 --test-name-pattern="自主 Python" test/dev13-host-home-episode.test.mjs
node --test --test-timeout=30000 test/v288-study-composition.test.mjs test/v288-private-creative-loop.test.mjs
```

观察失配不推进、跨题资料不串用、失效引用不可重放、撤权不入账、链接与篡改被拒。用运行中的真实进程分别验证计算、文件、联网、进程、超时和输出上限。

## dev.64 外置作品区与受限复盘

[开发验收](release/2.8.8-dev64-audit.md)。在项目根目录按批运行，跨平台使用匹配的 Python 解释器。

```sh
node --test --test-timeout=30000 test/v288-private-creative-loop.test.mjs
node --test --test-timeout=30000 --test-name-pattern="长语境只交付|匿名画面经|未交付的技能" test/dev13-host-home-episode.test.mjs
python -m unittest discover -s test -p test_v287_study_image_crop.py
python -m unittest discover -s test -p test_life_history_audit.py
```

确认长语境只提供真实可用的引用，暂停、撤权和异域不可写。对比原稿及独立保存回执。Windows 实机在普通用户与管理员下分别使用宿主选中的解释器，核对临时区、目录离线、取消、迁移及校验失败后的保全。

## dev.63 画面联想、程序绘图、目录分离

先跑 `node --test --test-timeout=30000 test/v288-private-creative-loop.test.mjs`，再用 `node --test --test-name-pattern="匿名画面经" test/dev13-host-home-episode.test.mjs` 验证真实规划路径。需项目依赖和带 Pillow 的 Python。检查投影失效、匿名输入不变、成图坐标、并发清理与无效路径拒绝。按 dev.62 的 Python 命令复核历史诊断和渲染。保留 full 和实机发行门禁。

## dev.62 自主编辑、认知更新和程序执行

优先复跑 dev13-host-home-episode、v288-study-recall、v288-workbench-processing、v287-study-studio 和 v281-dev3b3321-scheduler-live-export 对应的 test/*.test.mjs。关注实际模型输入、两个五日场景、继续或休息、情绪越权、公开隔离、失效凭据、算术溢出、旧程序复用和渲染中断。Python 用 unittest discover 在 test 目录分别指定 test_v287_study_image_crop.py 和 test_life_history_audit.py。详见[验收记录](release/2.8.8-dev62-audit.md)。

## dev.61 自主选题、图像方法与跨日复盘

定向入口为 test/dev13-host-home-episode.test.mjs、test/v287-study-studio.test.mjs、test/v288-study-composition.test.mjs。分别检查无情景自选及五天模拟、真实 JPEG 与跨题重组、撤权和路线控制。运行 Python 的 test_v287_study_image_crop.py 与 test_life_history_audit.py。另查 [验收](release/2.8.8-dev61-audit.md) 中的实际测试范围。

## dev.60 组合与隔离试算

执行 `node --test test/v288-study-composition.test.mjs`。真实规划入口执行 `node --test --test-name-pattern="planner receives scoped routes" test/dev13-host-home-episode.test.mjs`。另见[验收记录](release/2.8.8-dev60-audit.md)。

## dev.58 学习续作与停止回执

[定向回归及证据](release/2.8.8-dev58-audit.md)。暂停保护的六项 Python 断言现由原 unittest 入口直接发现。专项可运行 `python -m unittest discover -s test -p test_master_pause.py -v`。注意核对实际用例数。Node 侧同时复核真实 Planner、工作台和运行采样，不以源码匹配代替行为验证。

## dev.54 活动停止与宿主模型生命周期

[本批验收](release/2.8.8-dev54-audit.md)。覆盖取消请求与真实流结束的分层、忽略取消的提供方、连续暂停、实际空闲等待和管理暂停状态详情。直接运行 v288-dev54-host-model-lifecycle、v286-dev10-host-model-pause、v286-dev10-master-pause-status 及 v288-cognition-source-receipts。每项设时限，禁止把超时或取消请求当成实际停止。

## dev.53 主观认识来源、实际模型退出与版本诊断

[本批验收](release/2.8.8-dev53-audit.md)。新增 v288-cognition-source-receipts，验证同文异版、无关项目、撤权再开、角色/场景及关联想法、更正/释放和原作品不变、公开方法独立；模型能力预检和流结束的真实限时。配合 dev13-host-home-episode、v288-study-recall、v287-study-studio、v287-study-recognition、v287-open-study 以及原宿主网关、私域与社交路线。Python 历史审计按轨迹自身版本而不是导出版本统计，未知单独分组。按测试治理筛选，最多三文件并发，每项 50 秒、每组 190 秒并有 5 秒强制退出宽限。不得以本次定向回归代替发行全量验收。

## dev.52 回忆来源与时间

[验收记录](release/2.8.8-dev52-audit.md)。重点用 v288-recall-continuity 覆盖重启、旧附件未知时刻、截止时间与分页、同作品时序、资料更正、权限撤销及真实评论决策与发出前核验。再跑 dev13-host-home-episode、dev13-stranger-next-day-memory、v283-dev2-life-memory-details、v287-owner-video-recall-clusters、v271-dev25-temporal-recall 及相关社交测试。核对模型前的真实内容、没有额外动作、过期凭据和无关更新。多文件使用独立进程时限，首次失败另记。

## dev.51 生活连续性

[验证记录](release/2.8.8-dev51-audit.md)。定向运行 dev13-host-home-episode、v287-thought-flow-recovery、v262-life-voice-unified、v288-study-recall、v287-study-studio 和 test_life_history_audit.py。要核对相同预算下的人设中段、跨进程分支、修订或释放来源、不同对象、错版原稿、锁内并行提交、撤权再开启。使用隔离目录及进程时限。诊断只检查 origin-offered 和 reference-rejected 的事件及轨迹数，保留无关选择和没有行动的样本。

## dev.50 自主思考、学习与兴趣

[本次对照与限制](release/2.8.8-dev50-audit.md)。生产入口见 dev13-host-home-episode，原稿保护与撤权见 v288-study-recall，选片见 life-selection-history，导出见 v281-dev3b3321-scheduler-live-export 和 test_life_history_audit.py。使用独立临时目录，不读取真实凭证。每组最多三个并发文件，单测 50 秒、组 200 秒，另有退出期限。架构检查单次缓存已验证路径下的源码，下一次调用重新读取，漂移和越界测试照常执行。

审计历史导出使用 `python tools/life-history-audit.py tools`。关注 promptCharsByVersion 的样本量、P95、最大值、有效分项数和超额次数。旧版缺失分项由 measured=0 表示。私下输入需逐项检查所有长度相加等于实际发送大小，未发的引用不能落账。无卡与预算不足分开统计。阶段性定向回归不替代发行流水线。

## dev.48 想法账本纠偏

保留模型自愿放下、作用域、版本、冷备恢复、去重回归。新增不同时间和不同作用域的合法记录读取与未提交不写入验收，并在仓库外独立回放原导出，禁止将正文或指纹作为生产规则或测试夹具入库。

## dev.47 私域选择、方法版本与移动端

[验收记录](release/2.8.8-dev47-audit.md)。重点看 dev13-host-home-episode 中的真实调度、v287-open-study 的跨日候选、v288-study-recall 的版本与取消、test_life_history_audit.py 的嵌套归档、check-management-pocket.py 的窄屏与只读筛选。限制并发和单项、批次时间。截图用隔离生产页面，数据只用夹具。冷备恢复要同时核对原始记录与有效投影。

## dev.46 记忆与逐图复核

[定向批次与审计](release/2.8.8-dev46-audit.md)。用 test/v288-study-recall.test.mjs 验证来源隔离、冷恢复、私域换说法、撤权与故障降级。结合 v287-study-studio、v287-cognition-ui、v282-closure-video-attempt-visibility 和 test_life_history_audit 验证逐图复核、分页、续记断档与顺序去重。判读现场前先核对版本。

## dev.45 自主学习与角色资料

[复验清单](release/2.8.8-dev45-audit.md)。重点检查生活主菜单和续章的真实选择、未交草稿、独立立题、缺图回执、身份切换、视觉撤权、测验占位与同名分组。记录数和轨迹数分别比较。私域材料禁止进入日志。

## dev.44 布局、学习与分 P

[分批测试及复现记录](release/2.8.8-dev44-audit.md)。运行 `tools/check-management-pocket.py` 时使用隔离浏览器，验证原版重载、移回窄屏、抽屉同排、移动版重载与只读零写入。分别检查题号顺序文件与工作台索引。媒体验收需提供 FFmpeg，保留错页、过预算、撤权和无解码器失败路径。

## dev.43 手机生活与学习机会

[验收记录及复跑入口](release/2.8.8-dev43-audit.md)。分批验证手账与本机想法、切页取消、缺少原件、多个待决定邀请、旧题轮换与按轨迹去重。用浏览器分开验证管理路由、离线授权场景及原生设置组件。

## dev.42 自主学习、分 P 观察与鸿蒙

[分批命令、首次失败与日志回放](release/2.8.8-dev42-audit.md)。分别验证普通独处、组合收图与撤权、分 P 重排、字幕时间窗、私有通信和诊断统计。必须区分源端摘要与导出副本，也要区分事件计数与自然决策数。

## dev.38 本地语义和学习历程

- 将 `node --jitless --test --test-concurrency=2 test/*dshm*.test.mjs test/v287-harmony-json-fallback.test.mjs`、`node --test test/v288-skill-loop-stage.test.mjs` 与下方 DSHM Python 发现分批执行，各限 120 秒。构建夹具需要带 pip 的 Python 3.12，使用本地合成 wheel 检查发布、架构拒绝和回滚。
- 在临时宿主布局指向受信 Python 与 py-site 的情况下，限时 200 秒执行 `node --jitless tools/check-dshm-embedding.mjs <GGUF绝对路径> <桌面llama-server绝对路径>`。第二参数缺省仅验证同后端重开。预留完整模型副本及索引空间。检查向量、跨端复用、原视频时间窗、账号、遗忘和想法关联。参看[审计](release/2.8.8-dev38-audit.md)。
- 先取无组件的引导截图，再在独立宿主身份下点击准备已有权重，检查模型与索引都就绪。分别验证 390 和 1440 宽度。课题页面用 `tools/check-management-tracks.py` 验证历史行、展开设置与窄屏。

## dev.36 鸿蒙生活回执

- 按[本轮审计](release/2.8.8-dev36-audit.md)分批运行。Node 24 使用 `node --jitless --test --test-concurrency=3 test/*dshm*.test.mjs test/v287-harmony-json-fallback.test.mjs`。Node 22 需确认裸进程本身能在无 WebAssembly 时启动。每批外层限时 120 秒。
- 离线同场景对照使用 `node --jitless tools/check-dshm-life.mjs <桌面解释器绝对路径> <隔离宿主解释器绝对路径>`，外层限时 95 秒。桌面装标准依赖，隔离宿主仅装 requirements-dshm.txt，使用版本化解释器布局时由环境提供 DSHM_SANDBOX_HOME。仅操作临时账号账本。
- 使用 `python -m unittest discover -s test -p 'test_dshm_*.py'`。媒体验收环境需有 Pillow、PyAV、NumPy 与生成测试视频的 FFmpeg。测试会清空解码路径的 PATH。转写质量另以离线音频和真实本地模型验证。

## dev.32 研究课题和技能追踪

- 用现有 Python Playwright 与 Chromium 执行 `python tools/check-management-tracks.py --browser <浏览器路径> --screens <仓库外目录>`。夹具拦截所有外部请求，核对桌面和窄屏的分轨、取消确认、非首项历程、建议表单及目标丢失。
- 定向执行 `node --test test/v288-idea-skill-bridge.test.mjs test/v287-study-studio.test.mjs`。另批复核本地自主立题、决策痕迹、宿主、导出和 UI，按 [审计](release/2.8.8-dev32-audit.md) 记录超时与复跑。使用 `python tools/life-history-audit.py tools` 时分别查看设备计数、归档完整性和版本来源。

## dev.29 移动端与升级回执

- `node --test test/v288-mobile-recovery.test.mjs test/v288-issue38-host-route.test.mjs` 覆盖路线清单、当前档位、重开、来源不明、首次引导与验证独立、当前告警优先和撤权迟到响应。
- 页面导览专项：在仓库根目录运行 Python Playwright 的 tools/check-management-tour.py（参数 --browser 指向本地 Chromium，--screens 指向仓库外已创建目录）。默认巡检桌面、原版窄屏、移动完整/独立记忆、320/820 宽度、首次引导预览及移动切换；--scenario 可分批运行，--origin 仅用于隔离的实际管理路由，禁止连接真实用户宿主。未提供接口的夹具请求失败，不产生真实写入。
- Python Playwright 配合本地 Chromium 运行 `python tools/check-management-pocket.py --browser <浏览器路径>` 和 `python tools/check-management-appearance.py --browser <浏览器路径>`。每批单独限时，截图目录用 `--screens` 指向已创建的空目录。检查内嵌左侧导航、76px 顶部安全区、旧回执、活动排序、历史摘要展开、视图切换、表单草稿及只读无写入。受控数据仅用于渲染。
- `python -m unittest discover -s test -p test_life_history_audit.py` 检查用量分区守恒、零值、缺报、非法字段、脱敏及轮换去重。详见[本轮审计](release/2.8.8-dev29-audit.md)。

**2.8.8-dev.26**　[分批复验](release/2.8.8-dev26-audit.md)。重点验证受限模式真实注册工具、预算、翻页接续、建议撤权、同总异组、重复来源与原始诊断缺件。

**2.8.8-dev.24**　[分批验证与故障复现](release/2.8.8-dev24-audit.md)。工作台单独验六种列序、重启、旧引用和撤权，规划器跑真实处理入口，Python 诊断另验重叠导出、轮换、破损行与缺快照。只有 observedLogWindow 时禁止推断现场版本。

**2.8.8-dev.23**　[分批命令和首次失败](release/2.8.8-dev23-audit.md#定向验证)。入口为 `test/dev23-dshm-basic.test.mjs`。离线验证只在隔离临时目录进行，禁止用真实 Cookie 代替测试数据。

**2.8.8-dev.22**　[定向验证](release/2.8.8-dev22-audit.md#定向验证)。覆盖预览、核对、回退、子进程中断、迟到提交、权限、宿主清单、脱敏诊断和支付入口。

**2.8.8-dev.21**　[增量回归与界面复验](release/2.8.8-dev21-audit.md#定向验证)。走通指定资料、改稿与取消指定，核对缺源、撤权、计量与跨题拒绝。拖回相同范围时统计精确正文请求，验证到期、替换及晚到响应。

**2.8.8-dev.20**　[专项测试及浏览器步骤](release/2.8.8-dev20-audit.md#定向验证)。重点核对跨题引用、并发撤权、异步改号、步骤复试和诊断脱敏。

**2.8.8-dev.19**　[定向验证及首次失败](release/2.8.8-dev19-audit.md#定向验证)。隔离进程中断需核对原件、留念、重启后的真实模型输入和无重放。无平台安静独处、撤权、换号、旧引用、反思缺源及业务导出排除私域分别验。运行 `python3 tools/life-history-audit.py tools` 时，按快照的 versionWindows、pausedPreflight 及分场景用量观察，未归属、截断与缺报单列。

**2.8.8-dev.18**　[定向验证和复现命令](release/2.8.8-dev18-audit.md#定向验证)。原五组复练应同时读回两次尝试和一条想法。必须另测真实第三方写入、复制回执、过期主体、账号变化、无用量与失败有用量、满池补证及事务中断。历史记录查看用 `python3 tools/life-history-audit.py tools`，先确认导出版本。

**2.8.8-dev.17**　[定向验证和故障回放](release/2.8.8-dev17-audit.md#定向验证)。覆盖学习写入使旧回忆快照失效、同轮账号代际与 Session 变更、撤权失败、回执脱敏；历史审计汇总保留原有学习状态和反思重入计数。

**2.8.8-dev.16**　[定向验证和故障回放](release/2.8.8-dev16-audit.md#定向验证)。浏览器夹具新增想法键盘展开与结果检索、材料来源和异常清理。运行证据审计增加原始公开发现与分享计数、累计保留修订与合并数，和当前账号页面窗口分开核对。

**2.8.8-dev.15**　[定向验证与真实运行证据](release/2.8.8-dev15-audit.md#定向验证)。管理主题使用 `python tools/check-management-appearance.py --browser <Chromium路径> --screens <仓库外目录>`，实际滚动、五套主题和窄屏全部页签；认知容量用 `node --test test/v2485-meme-learning.test.mjs` 与 `python -m unittest discover -s test -p 'test_v2499_meme_evidence.py'`，运行审计用 `python -m unittest discover -s test -p 'test_life_history_audit.py'`。不使用全量测试替代本轮证据。

**2.8.8-dev.13**　[定向验证和首次失败](release/2.8.8-dev13-audit.md#定向验证)。用 `node --test test/v287-study-studio.test.mjs test/v288-instance-lease-recovery.test.mjs` 核对参考图原题与实例交接。用 `python tools/check-management-appearance.py --browser <Chromium路径>` 复验分组线、缩进、材料记录与资料切换。

**2.8.8-dev.12**　[锁交接专项与失败记录](release/2.8.8-dev12-audit.md#定向验证)。真实双进程竞争、隔离内核回执、旧格式、遗留回收保护和受限状态接口；日常全量仍由 CI/维护者承担。

**2.8.8-dev.11**　[定向验证和失败记录](release/2.8.8-dev11-audit.md#定向验证)。先用 `python tools/life-history-audit.py tools` 统计现有日志。开发侧负责在临时目录重放标题匹配、主会话原题练习、撤权与表情附件。禁止将真实私人材料放进测试库。

**2.8.8-dev.10**　[角色联想、自主练习、时序回放与生活流的定向验证](release/2.8.8-dev10-audit.md#定向验证)。补测需使用未参与开发的画面，包含无名、换装、近似和撤图。浏览器需验证真实路由的桌面与窄屏，分别检查有、无本地中文声音。

dev.35 见[测试清单与首轮失败](release/2.8.7-dev35-audit.md#验证)。安装 Python Playwright 与 Chromium 后可运行 `python tools/check-management-appearance.py`。使用离线样例，不接触真实账号。

dev.23 参见[定向回归、失败记录与自然度用例](release/2.8.7-dev23-audit.md)。有本机诊断 ZIP 时可运行 `python tools/life-history-audit.py tools` 汇总重叠快照。请用同一安装的数据，勿公开原日志。

dev.20 快速回归可运行 `node --test test/v287-cognition-ui.test.mjs test/v287-study-studio.test.mjs test/v287-study-recognition.test.mjs test/v287-workbench-history-view.test.mjs test/v281-release-onboarding-vision-guidance.test.mjs test/manage-console.test.mjs` 与 `python -m unittest discover -s test -p test_meme_memory.py`。SQLite 使用临时目录，验证超过一页的审核可见性及别名检索。视觉与规划器测试使用确定性输入，不调用付费模型。实际扩大范围、首轮失败与复跑结果见[本批台账](release/2.8.7-development-scope.md#dev20-交付与验证)。

dev.19 定向回归主要入口：`node --test test/v287-cognition-ui.test.mjs test/v287-study-studio.test.mjs test/v2467-interaction-meme-memory.test.mjs test/dev13-host-home-episode.test.mjs test/v2495-main-session-tools.test.mjs test/v271-dev77-plans-realtime-ui.test.mjs`。覆盖一级路由、统一认知视图与旧权限、无题收录、资产去重、撤权和回执、批准文化查找、私域思考入口、提醒不建重复事项。首次扩大回归 1088/1091，通过更新旧 UI 位置/名称断言复跑；两个新夹具中间失败分别为建议需真实接受、撤权后历史记录仍在但不能提供新收录的断言口径，修正后通过。668 项第二轮及 1208 项扩大定向回归通过；不是全量。Python 跨视频证据与裁剪首轮 23/24，旧列表 80 条断言与已批准的 300 条容量读取冲突，更新此断言，不改变模型输入上限，复跑 24/24。导航权限变更补充复跑 11/11。禁止用视觉夹具声称实际模型识别准确或真实宿主已完成。

dev.18 新增首记接续、无变化回执和隔离检验，入口为 `node --test test/dev13-host-home-episode.test.mjs test/v287-open-study.test.mjs test/v287-life-panorama.test.mjs test/v287-main-owner-expression-observation.test.mjs`。角色、对照及三路适配器沿用下方专项。

dev.17 角色再认专项 `node --test test/v287-study-recognition.test.mjs`，实际 Pillow 局部裁剪 `python -m unittest discover -s test -p test_v287_study_image_crop.py`。测试使用生成几何图或隔离回放/模型夹具，覆盖全档案分批、跨域、区域越界、原图不变、冻结作品、撤权与旧结果失效，以及生产页面投影。Python 需原 B站依赖中的 Pillow；不访问外部平台，不调用真实模型。

角色与工作台可定向运行 `node --test test/v287-study-vision.test.mjs test/v287-study-studio.test.mjs test/v287-local-workbench.test.mjs test/v287-workbench-history-view.test.mjs test/v287-open-study.test.mjs`。含模拟模型回执，不能替代[实机与跨日验收](release/2.8.7-release-checklist.md)。

工作台定向回归用 `node --test test/v287-local-workbench.test.mjs test/v286-local-owner-contact-lane.test.mjs test/v287-life-attention-management.test.mjs`。覆盖数据、真实 Planner 入口与控制器。Windows、宿主与发行证据见[验收清单](release/2.8.7-release-checklist.md)。

## 开发 Agent 与真实验收门禁（现行）

- 保留现有 Node/Python 定向回归、现有轻量验收入口与 BAT 诊断证据分析。
- 不开发完整 DSH 实机验收控制器、DSH Desktop 自动操作、完整测试编排平台或专用新用户运行沙盒；不为测试新增大量生产接口。
- 不把运行现有测试包装成“实机自动化”。真实宿主、Windows、B站事件等必要验收仍在阶段交付时集中核对；自然生活行为优先通过日常日志观察，不强制制造事件。
- 每次交付只列本轮受影响且必须实测的项目、可在日常使用中观察的项目，以及已有证据且无需重复测试的项目。

- 修改生产逻辑必须添加或更新有行为意义的定向回归测试；覆盖真实入口、账号隔离、权限、隐私、平台回执、错误恢复和跨渠道回归。不得为了让测试变绿而删除有效安全断言、关闭 CI 或让 mock 绕过真实检查。
- 日常提交执行受影响的定向 Node/Python 用例，可用 `quick` 核心回归辅助；阶段验收用 `regression`（全部现行 Node + 必需及明确选定的 Python 专项）。Python 运行时、跨语言协议、迁移/恢复或影响范围不明时由维护者执行 `full`。正式发布、PR/main 与 Tag CI 保留双全量；regression 不能冒充 full，影响报告不得自动作为排除其他测试的依据。
- 测试夹具优先使用固定时间、唯一临时目录、受控事件与真实退出/关闭回执；对含合法随机盐或摘要的隐私记录逐字段验证真实摘要及其余内容，禁止仅凭短 UID 子串认定泄漏或删掉有效隐私断言。失败复跑用于定位，不自动消除首次失败。
- **禁止云端 Agent 执行全量 Node 测试**。云端只跑与变更直接相关的**增量 Node/Python 测试**、语法检查、`node selfcheck.mjs`、架构检查和 `npm pack --dry-run`；正式全量由维护者在目标 Windows/DSH 环境运行。
- **每次改功能必须先静态扫描全量测试条目，不必实际跑全量**：凡修改生产行为、管理 UI、按钮文案、DOM ID、模型路由、诊断状态、配置接口或架构契约，在交付前均须检查 `test/` 中**全部现行 Node/Python 测试清单及其断言**，不能只看本次新增测试、少数定向测试或 Hook 报出的“可能受影响数量”。具体流程：① 运行 `node scripts/test-governance.mjs check` 核对完整清单；② 运行 `node scripts/test-governance.mjs impact <变更的生产文件...>`（或 `--base` 比较）获取候选测试；③ 对**整个 `test/`** 搜索本次变更涉及的旧/新文字、DOM ID、API 路由、字段、动作、模型名及状态码，逐一核对包括**未被路径关联**的过时快照、字符串/正则断言与真实安全行为断言；④ 在**同一批变更**中修复能直接判断的冲突，并以当前生产行为及可信回执为依据保留、加强有效行为测试。**测试文字过时可改断言，真实行为回归必须修生产代码；禁止为通过测试删除安全断言、放宽门禁或静默跳过。**
- 上述静态巡检应在源码现行开发台账或测试记录中写明**扫描范围/总数、命中的冲突、逐项解决结果、实际执行的定向测试与尚待 Windows full 的项目**；扫描是提早消除显性冲突的开发检查，**不等于执行或通过全量测试**。正式发布门禁仍以维护者目标系统全量与必要实机验收为准。
- 管理员/普通 PowerShell 应分别记录结果，不能将定向通过说成全量通过。任何关键 FAIL、ERROR、未解释的安全 SKIP 或必要 Windows 实机端到端验收缺失均阻断正式发布。
- 修复历史断言须先查明其已过时的证据，优先更新测试而非恢复已退役行为；仍有效的真实权限、平台写入、限流、异常恢复断言一律保留。
- 新增测试直接放在 `test/*.test.mjs` 或 `test/test*.py`，原生发现，不登记中央清单、不安装 Hook。`catalog.json` 只维护既有保护锚点、历史清单和有意退役审计；CI 比较实际 Git 基线保护所有测试（包括新增测试），删除或归档需审查。受保护、安全和 quick 核心测试不得随意删除；替代覆盖与历史断言审计保留。
- 本地 `git apply` / `git commit` 不依赖专用更新器或仓库 Hook。测试入口不更改 Git 配置。影响报告为建议，代码评审与全量 CI 是合并门禁，不用每次提交机械生成复核文件。GitHub 分支保护应要求现有 CI 成功。
- 归档必须有具体理由、替代测试及日期；旧断言改写保留有效行为和历史审计。不得缩减 full、跳过失败或放宽真实安全边界。

- Windows 相关测试遵守运行脚本提供的 Python 可执行路径，处理 UTF-8/CRLF、子进程退出/流关闭次序、权限与符号链接的跨平台差异；不可为消除错误而关闭安全功能。

## 诊断导出与隐私

- 开发者直接运行 `tools/导出B站日志.bat` 默认完整导出原始账本及私人业务诊断，不额外要求匿名化或独立脚本；保留凭据文件过滤、私下分享警告、可选大型二进制证据和管理页面独立隐私配置。
- 日志、诊断包和界面默认脱敏，不写出私人消息内容、认证信息、模型原文、未经授权的个人标识或敏感窗口内容；观测结果需区分事实、推测和未验证。


## 测试模式与运行入口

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

## 2.8.7-dev.5 §7.88 历史视觉测试与现行试用回归

`test_vision_dsh_node_bridge_dev3336.py`、`test_vision_dsh_preflight_dev3b22.py`、`test_vision_dsh_workdir_dev3335.py` 的原断言保留，改用仓库中既有 `test/fixtures/retired-headless/vision_dsh.py` 冻结实现。这三个文件验证历史接口，不代表当前生产通过。现行视觉链路另跑 `test_vision_host_owned_dev33314.py`、`test_v287_video_metadata_stability.py`、`test_v271_life_metadata_diagnostics.py`，保留真实本机回环或合成 SDK 与预算账本，不访问 B站、收费模型或真实用户数据。`test/dev13-host-home-episode.test.mjs` 新增旧经历原启动切换 SQLite → 普通独处 → 保存想法 → 重建网关与规划器 → 回想并放下的跨模块场景。当前原有程序门禁和调用额度不改。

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

PR / main 与 Tag 发布流水线仍执行完整 Node/Python 回归。Node 使用原生测试事件输出失败文件、用例、位置、简短异常及总数；在 Actions 运行页 **Summary** 查看失败汇总，Annotations 查看定位信息。完整原生 TAP 作为 `node-full-tap-<run_attempt>` 附件保存 14 天，失败时也上传。Node 22 原生子进程测试事件与直接 stdout 混用有已知反序列化问题（nodejs/node#64061、#65934，22.x 回移 #65807 尚待合并）。§74 降并发后仍在另一私信文件发生同类异常，因此 PR/main 与 Tag 的完整 Node 回归步骤统一使用已包含上游 #64706、#62704 修复的 Node 24.20.0 LTS（官方发行记录：https://nodejs.org/en/blog/release/v24.20.0），保留并发2、进程隔离、全文件发现和真实退出码。安装、语法/发行守卫、后续自检和打包仍使用 Node 22，用户宿主 engines.node >=22 与 Windows full 不变；这不是把 Node24 CI 冒充 Node22 全量。异常须查完整 TAP，不能自动忽略或重试变绿。报告器不改变测试范围、跳过规则或退出码；Python 及发布门禁保持原样。旧运行不会补生成新报告。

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

## dev.13 第七、八阶段：可手动操作的开发模拟器（源码目录）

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
| `comment` / `at` | 第八阶段：对应通知类别派发，真实评论引擎核对合成来源并返回模拟评论回执 |
| `deny-send` 后 `dm 模拟来信` | 发送限制前置门禁，无回复生成、无发送尝试 |
| `unknown-next` 后 `dm 模拟来信` | 在新的未封禁模拟会话中，首气泡投递未知，剩余停止，重复通知不重发 |
| `unknown-comment-next` 后 `comment` | 第八阶段：评论投递未知，无确认回执；重复通知、重连及一致性核对不重发 |
| `block-source` 后 `tick` | 明确阻断不降级 HTTP；第八阶段 `connect` 也不能解除明确阻断 |
| `status` / `quit` | 查看当前模拟状态 / 关闭并清理 |

每次重开工具均为全新模拟会话；时间步长只是虚拟时钟，不代表生产请求频率或等待时间。`httpCounterReads` 仅计模拟计数回调，`attempts` 与 `confirmed` 均非平台投递记录。第八阶段增加 `commentGenerated`、`replyReads`、`mentionReads`、`commentAttempts`、`commentConfirmed`，计数和回执同为合成。评论引擎仅通过离线真实模块联调，来源核验与模型及外发适配器由夹具提供；不能据此认定真实模型、生产完整外发事务链、生产自动重连、DSH 页面、真实记忆网关隔离或平台授权已验收。真实受限账号不得用于发送测试。

定向复验：

```powershell
node --test test/dev13-social-simulator.test.mjs test/dev13-local-websocket.test.mjs test/dev13-social-offline-integration.test.mjs test/rc5-dm-offline-simulation.test.mjs test/dm-autoreply.test.mjs test/v281-rc-notification-sentinel-scheduler.test.mjs test/v281-rc-notification-sentinel-health.test.mjs test/v281-rc-notification-sentinel-comment-detail.test.mjs test/comment-reply-thread-v2437.test.mjs test/v262-at-comment-recovery.test.mjs
```

## dev.13 第九阶段：官方网页只读通知观测（源码工具）

维护者批准独立只读接收测试能力；本阶段先实现不绑定账号、不访问网络的 HAR 观察工具。使用官方网页正常接收消息，记录自然到达事件时间，导出已清理的 HAR 并在本地执行：

```powershell
node tools/dev13-notification-observer.mjs "G:\Downloads\message.bilibili.com.har"
```

可附加 `--mark dm=120.5` 或 `--mark reply=180` 等人工观察标记（相对 HAR 起点的秒数，支持 dm/reply/at/like/system）。仅用于比较先后时间，不能证明因果或推送协议语义。输出仅包含固定接口标签、状态码、相对时刻、帧方向和操作码类型；不输出原 URL、查询参数、请求头、正文、二进制帧内容或账号标识。工具不加载插件、不读取记忆、不提交请求、不解析认证协议。HAR 原件仍可能敏感，避免直接分享，优先分享工具生成的 JSON。源码工具尚非 DSH 管理中心的只读模式，也不是官方 WebSocket 适配器。

定向验收：`node --test test/dev13-notification-observer.test.mjs test/dev13-social-simulator.test.mjs test/dev13-local-websocket.test.mjs test/dev13-social-offline-integration.test.mjs`。真实平台接入、授权推送、生产连接生命周期及管理中心操作仍待实施/验收。

## dev.13 第十阶段：隔离的只读接收模拟入口

在源码目录执行（只使用本地回环连接和合成计数，不加载真实账号）：

```powershell
node tools/dev13-social-simulator.mjs --receive-only --demo
node tools/dev13-social-simulator.mjs --receive-only
```

交互命令 `dm`、`comment`、`at`、`duplicate`、`drop`、`connect`、`deny-send`、`block-source`、`tick`、`status`、`quit`。只读分支不加载私信/评论回复引擎、不构造发送回调，不保留输入正文，也没有 DSH、真实凭据、真实模型或人生记忆网关。`unknown-next`、`unknown-comment-next` 在此分支明确不可用。`observedDm`、`observedReplies`、`observedMentions` 表示模拟已观察计数，`dmDetailReads` 等仅表示夹具详情读取调用，不是实际 B站 HTTP 请求。检查回复生成、发送尝试、成功回执一直为零；推送正常时不读取模拟 HTTP 计数，普通断线时按既有调度降级，明确拒绝时停止。退出清理独立临时目录。普通模拟器的原有回复测试仍保留。

回归：`node --test test/dev13-social-simulator.test.mjs test/dev13-local-websocket.test.mjs test/dev13-social-offline-integration.test.mjs test/dev13-notification-observer.test.mjs test/v281-rc-notification-sentinel-scheduler.test.mjs test/v281-rc-notification-sentinel-comment-detail.test.mjs`。本工具不提供真实账号绑定、真实消息读取或管理中心入口；未经授权的网页私有协议不接入。正式宿主只读入口、真实授权接收适配器和账号/记忆隔离仍为 P0。

### dev.13 第十一阶段：接收凭据失效与重连隔离（离线）

原模拟器复用 `tools/dev13-notification-lifecycle.mjs` 的连接代际及一次性计数快照。普通断线进入 HTTP；`expire-auth` 模拟认证失效，阻断两种传输，不产生新详情读取；`reverify-auth` 仅表示合成的可信重新认证，随后重新连接并补收模拟来信/评论/@。`block-source` 表示明确平台拒绝，不能用重新认证命令解除。旧连接回执和旧账号绑定代际不会污染当前快照。此入口不读取真实 Cookie、不访问 B 站、不发起真实认证，不是 B 站私有协议适配器。

```powershell
node tools/dev13-social-simulator.mjs --receive-only
# 在交互提示符中依次输入：
# dm 模拟来信
# expire-auth
# dm 凭据失效期间的来信
# comment
# at
# status
# reverify-auth
# block-source
# tick
# quit
```

预期：失效时 `mode=blocked`、`credential=expired`、`reason=credential-expired`，观察计数不增长、HTTP 读取不增长；重新认证后 `mode=push`，补收合成事件；明确拒绝后 `reason=platform-denied`，不能重连或降级。全程无回复生成/真实外发。测试：`node --test test/dev13-notification-lifecycle.test.mjs test/dev13-social-simulator.test.mjs test/dev13-local-websocket.test.mjs test/dev13-social-offline-integration.test.mjs test/dev13-notification-observer.test.mjs test/v281-rc-notification-sentinel-scheduler.test.mjs test/v281-rc-notification-sentinel-comment-detail.test.mjs`。

### dev.13 第十二阶段：独立浏览器实时通知观察（源码工具）

在隔离的 Edge/Chromium 测试配置中通过官方页面正常登录自己的账号，勿绑定 DSH 生产角色或在受限账号进行发送测试。Windows PowerShell 示例（若 Edge 安装位置不同，调整可执行文件路径）：

```powershell
$edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
$profile = Join-Path $env:TEMP ("dafeiyu-observation-" + [guid]::NewGuid().ToString())
& $edge --remote-debugging-address=127.0.0.1 --remote-debugging-port=9222 "--user-data-dir=$profile" "https://message.bilibili.com/"
# 登录并打开唯一一个消息页后，在项目根目录另开 PowerShell：
node tools/dev13-browser-notification-live.mjs --port 9222
```

必须使用独立浏览器数据目录，只允许本机回环调试，不使用默认浏览器配置，不共享端口、配置目录或调试 URL。调试端口本身允许其他本机程序访问该浏览器，避免在该实例打开其他敏感网页；测试结束输入 `quit` 后关闭整个测试浏览器，确认登录退出，按需要自行清理该独立配置目录。工具只连接本地 DevTools，发送 `Network.enable` 观察事件；没有 B站连接创建、Cookie 提取、协议复刻、脚本执行、外发或记忆接口。调试事件可能在本地进程瞬时携带敏感数据，工具只输出固定接口标签、帧类型、方向、状态、连接编号、人工标记与相对时间，不保存或输出原始内容。浏览器原有操作（包括网页自动已读同步）不由工具拦截，不能称为平台绝对无写入。

出现 LIVE 提示后手动刷新官方消息页，等待 `websocket-handshake` 状态 101；已存在且未观察到创建事件的连接不归因，计入 `unattributedFrames`。正常收到私信、普通评论或 @ 时分别输入 `mark dm`、`mark reply`、`mark at`，输入 `status` 查看计数；只分享脱敏输出。时间相关性不证明帧语义，不是大肥鱼独立认证连接或真实消息业务处理。真实 DSH 只读接收入口及获准推送适配器仍待实施。原生产配置、记忆、HTTP 同步与发送策略不变。

定向复验：`node --test test/dev13-browser-notification-live.test.mjs test/dev13-notification-observer.test.mjs test/dev13-notification-lifecycle.test.mjs`。真实本地 WebSocket CLI 联调使用合成 DevTools 服务。Linux Chromium 离线页面装载未成功形成稳定目标，故实际浏览器联调、Windows 和真实平台观察待维护者验证，不宣称通过。

### dev.13 第十三阶段：通知调度去重与传输状态（离线）

`node --test test/v281-rc-notification-sentinel-scheduler.test.mjs`：续办实际消耗读取额度后即使失败，本 tick 不再进入独立定向读取；下 tick 恢复符合原条件的检查。续办使共享预算进入保护时，快速检查立即按最新预算停止。只读 `status()` 不消费适配器快照；`notificationTransport` 为最后观察到的传输模式及时间，切换账号代际或停止后不保留旧适配器观察，非 HTTP 模式下对应哨兵 `nextAt` 为 null。未接入适配器的生产环境仍为 HTTP，未改变网络周期或加入真实平台连接。

本轮联合 14 文件 66/66，包含通知账本/预算/API/调度、评论、历史读取 singleflight、私信收件箱及全部 dev.13 模拟/观察工具。Windows 实际浏览器观察步骤仍见第十二阶段；无需重新应用中间补丁，待集中交付。无全量或实机验收。

### dev.13 第十四阶段：HTTP 接收队列作用域贯穿（离线）

`node --test test/v281-rc-notification-sentinel-api.test.mjs test/v281-rc-dm-fairness-finalize.test.mjs test/v281-rc-dm-read-amplification-and-vision-switches.test.mjs test/dm-network.test.mjs test/v271-dev45-read-budget-owner-defaults.test.mjs test/v262-auxiliary-read-budget.test.mjs test/v281-rc-notification-sentinel-scheduler.test.mjs test/dev13-social-simulator.test.mjs test/v281-rc-dm-cadence-5min-60sec.test.mjs test/v286-net01-http-diagnostics.test.mjs test/v286-net02-recovery-diagnostics.test.mjs test/v2453-polling-schedule.test.mjs test/v270-dm-autonomy.test.mjs test/v2494-main-session-bili-tools.test.mjs`。

四类 HTTP 读（私信未读、互动未读、会话列表、会话详情）在队列失效时零网络请求、零额度消耗；额度获取后失效不发出网络请求；响应中失效不返回成功、不推进成功恢复观察，已发出的真实平台 -509 仍记入原保护；正常授权读取不回归。自动入口原绑定代际及会话作用域接线由源码契约断言补充，实际 HTTP 行为由合成 fetch 夹具验证；未声称 DSH 实机验证。最终 137/137；首次失败与处理、全清单静态扫描范围见发布台账。治理 680 Node +109 Python，impact 351 候选，Host/Client 自检与架构检查通过。无全量或真实平台请求。原第十二阶段浏览器实时观测测试步骤及生产接入限制不变。

### dev.13 第十五阶段：异步基线核验后复读共享预算

在原 `processDmDetails` 内，等待既有本地 `needsBootstrap` 完成后再次核验同一共享读取预算和网络退避；防止其他在途操作消耗列表额度或开启保护后，旧快照仍派发全量会话扫描。已有待处理状态保持，预算恢复后按原周期正常处理，不改变阈值、Cookie 格式或权限。

`node --test test/v281-rc-notification-sentinel-scheduler.test.mjs` 新增两项实际调度回归：异步基线等待期间预算阻断、列表间隔被消耗，均保持待处理并在原允许条件下恢复。联合 22 文件 160/160，治理 680 Node +109 Python，impact 27 候选；静态检索整个 test/ 的 `needsBootstrap`、`dmListNextAt`、`read-budget-blocked`、`processDmDetails` 命中 11 文件，无需变更原断言。Host/Client 自检及四图/228 节点通过。无全量或真实平台访问。生产授权 WS 仍未接入，Windows/DSH 及浏览器观察待验收。

### dev.13 第十六阶段：推送快照确认与 Windows 观察结果

Windows 维护者已完成第十二阶段工具实测（握手 101、连续收帧、三种通知人工标记与后续 HTTP 时序关联），不是独立 Cookie 接入测试。参见发布台账的脱敏统计与证据限制。

`node --test test/dev13-notification-lifecycle.test.mjs test/v281-rc-notification-sentinel-scheduler.test.mjs test/dev13-social-simulator.test.mjs test/dev13-local-websocket.test.mjs test/dev13-social-offline-integration.test.mjs test/v281-rc-notification-sentinel-state.test.mjs test/v281-rc-notification-sentinel-comment-detail.test.mjs`。

实际 40/40，验证原账本被锁占用时快照保留，释放后无新帧、无 HTTP 计数请求即可恢复处理；旧连接或被替换的快照确认不能清空新快照。原 source 接口兼容，原预算与外发保护不变。`node tools/dev13-social-simulator.mjs --receive-only --demo` 通过，模型与外发均为零。治理及全 test/ 静态巡检范围见发布台账，Host/Client 自检与四图/228 节点检查通过。未运行全量、Windows/DSH 生产接收、Python、Chromium UI 或真实平台请求。本模块尚未生产实例化，不具备独立 WS 认证、自动重连或跨进程可靠投递。

### dev.13 第十七阶段：消息感知接收方式 UI

- `node --test test/v281-rc-notification-sentinel-scheduler.test.mjs test/v262-polling-budget-ui.test.mjs test/v2453-polling-schedule.test.mjs test/v280-dev16-1645-fast-lane-status.test.mjs test/v280-dev16-fast-dm-progressive.test.mjs test/dev13-social-simulator.test.mjs`：64/64。
- `node --test test/v271-dev49-neural-3d-health.test.mjs test/v281-dev3b3321-scheduler-live-export.test.mjs test/dev13-notification-lifecycle.test.mjs`：32/32。`node selfcheck.mjs`、`npm run check:life-architecture`、`node scripts/test-governance.mjs check` 通过；静态影响 316 候选、全 test/ 按 transport、dmOwner/dmFast、旧轮询文字及原 DOM ID 检索命中 5 文件，无确认需替换的旧安全断言。
- Chromium 144 离线检查：导航被策略拒绝后使用空白文档载入原 HTML 与实际经典脚本，模拟现有本地 onboarding/status/config；未知接口返回 503。通过原导航选择消息感知，刷新按钮键盘聚焦及 Enter，核对六种状态的三张卡片、非 HTTP 不展示下次计数、卡片无横向溢出；截图包含合成时间和状态。未执行真实 B站请求或真实凭据操作；此夹具未通过宿主同源导航和完整交互验收。Windows：进入管理中心 → 消息感知，核对实际 HTTP 路径与共享读取保护；仅在获准适配器实际安装后核对推送/备用 HTTP/受限及账号状态。原保存按钮只保存已有定向设置；本轮没有更改保存契约。真实宿主视觉、移动权限、完整保存/失败、全量仍待验证。

### dev.13 第十八阶段：主人 HTTP 备用检查设置

Node 22.16 定向 9 文件 123/123（69+54）；实际 Host 启动迁移旧 59/30 至 120/120，旧标记已存在也迁移，保存 60/60 后重启保留。覆盖更高值保留、真实主人发现节奏、发送前原门禁、通知调度、生命周期、模拟器、备份和 UI 原行为。治理扫描 680 Node +109 Python，impact 453 候选；全 test/ 字段、迁移标记、DOM ID 及旧区间检索 23 命中行，旧行为断言仅按已批准的 120/120 与 60–300 修改；备份夹具使用自有 normalizePatch，历史备份不冒充新的合法设置。Chromium 离线生产 HTML/JS 夹具：桌面浅色和窄屏深色输入默认 120/120、60–300 范围、接收模式状态、无横向溢出；桌面 59 不派发保存、60/180 真实界面保存及合成后端回读通过。窄屏长元素截图有原固定导航覆盖，完整宿主滚动/手机权限仍待验收；不宣称视觉全验收。5 分钟计数与 30 分钟一致性核对不变。未向 B站发出请求、未执行 full/Python/Windows DSH 验收。

### dev.13 第十九阶段：可信类别变化提示（生产调度契约）

`node --test test/dev13-notification-lifecycle.test.mjs test/v281-rc-notification-sentinel-scheduler.test.mjs test/v281-rc-notification-sentinel-state.test.mjs test/dev13-social-simulator.test.mjs test/v281-rc-notification-sentinel-budget.test.mjs test/v281-rc-notification-sentinel-health.test.mjs test/v281-rc-notification-sentinel-api.test.mjs test/v281-rc-notification-sentinel-comment-detail.test.mjs test/dev13-local-websocket.test.mjs test/dev13-social-offline-integration.test.mjs`：57/57。新增覆盖同计数的新事件、同轮合并、按评论/@ 分类、DM 列表预算、无计数基线提示及原 30 分钟核对、账本锁恢复、旧租约/旧回执隔离。治理 680 Node +109 Python；impact 28 候选；全 test/ 相关 `notificationSource`、`acceptHint`、待核对类别/基线/核对断言检索 22 行/5 文件，无确认需修改的旧安全断言；Host/Client 自检与四图/228 节点检查通过。未调用真实 B站，不宣称真实授权 WS、Cookie 认证、生产接线、断线补偿完成。未执行 Python/full/Windows DSH，未修改 UI。

### dev.13 第二十阶段：真实浏览器计数接收账本实验（非生产 WS 直连）

沿用第十二阶段独立 Edge 测试窗口。`node tools/dev13-browser-notification-live.mjs --port 9222 --receive-ledger`，手动刷新官方消息页，正常收到私信/评论/@ 后输入 `status`，结束 `quit`。原无参数模式仍只观察元数据；新增参数才允许通过本机 DevTools 读取官方网页已完成的两种未读计数响应，复用生产计数归一化与通知账本，使用随机临时作用域，不绑定真实肥鱼账号、无回复引擎、无模型、不读取正文或凭证、不主动发 B站请求。测试期间不要切换网页账号；切换须退出、重启试验。首个快照是基线，不证明新增事件；pending 只是待核对标记，实验不执行详情同步，也不确认已读。WS 只记录元数据，计数来自网页 HTTP，不能证明同计数的新消息或直接订阅。临时账本正常退出删除，异常退出可能保留脱敏计数文件。生产接收仍 HTTP。

Linux Node 22.16 定向 15 文件 137/137，含旧元数据模式与新模式本机 CDP 服务夹具联调；真实浏览器/Windows 尚未执行。治理 681 Node +109 Python，impact 10 候选全部执行，全 test/ 对相关入口、计数解析和 CDP 调用的检索 23 行/5 文件，未发现旧断言冲突。Host/Client 自检、四图/228 节点检查通过。无 UI、生产网络接线、凭证、频率或外发规则改动；未执行真实平台请求、Python/full。

### dev.13 第二十一阶段：受管 Chromium 后台接收实验

源码工具 `tools/dev13-managed-browser-receive.mjs` 自动查找 Chromium/Edge/Chrome，`--login` 启动专用可见窗口、由维护者自行在官方页面正常扫码，输入 `quit` 后关闭并等待进程退出；随后 `--receive --expected-uid <本次测试账号UID>` 使用同一专用 profile 无窗口运行。可选 `--browser <绝对可执行文件路径>`。不使用现有 DSH 凭据、不复制日常浏览器 Cookie、不监听调试 TCP 端口、不重放 WS 认证、不修改 UA、不开无沙箱/反检测参数。网页登录和 WebSocket 由官方网页负责；正常网页本身仍可能发起已读同步及周期 HTTP，不能称为平台侧绝对零写操作或零请求。仅限未受限、自有且明确授权的账号只读测试，不用作受限账号的替代运行路径。

使用 `status` 核对 `identity:verified`（观察到官方 nav 的登录 UID 与预期一致）、`connection:handshake-confirmed`（仅握手证据）、`received`、`lastReceivedAt`、`receiveLedger`；正常收到私信/回复/@ 后 `mark dm` / `mark reply` / `mark at`。首次快照仍是基线，不证明新消息。计数只来自网页已有响应；同计数事件、正文、逐事件可靠补偿、浏览器进程级自动重启、DSH 实际调度/UI 接线均未完成。官方页面自行维持连接及普通重连；观察到明确平台拒绝、登录失效或 UID 不符则关闭实验，不自动重试或换账号。仅真实收到 nav 才启用账本，跨 iframe/OOPIF 未必可见；不可将未验证视为成功。正常 `quit`/Ctrl+C 等待退出，保留浏览器 profile，临时计数账本清除；异常退出可能留下锁/脱敏临时计数，不能盲删锁或自动导入凭据。

`node tools/dev13-managed-browser-smoke.mjs --pipe-only` 使用临时 profile，两次真实浏览器启动/版本/管道/退出，不连接 B站；不证明会话持久性。去掉 `--pipe-only` 则尝试本地合成网页、WS、HTTP 响应及合成 Cookie 持久性完整联调。Linux Chromium 144 非 root 沙箱保留：pipe-only 通过；完整 loopback 页面导航被环境拒绝（另有初始页面未就绪的失败），未通过，不用关闭安全机制来规避。Windows 实机待验收。

Node 扩展定向回归：`node --test test/dev13-*.test.mjs test/v281-rc-notification-sentinel-*.test.mjs test/dm-network.test.mjs test/v286-net01-http-diagnostics.test.mjs test/v286-net02-recovery-diagnostics.test.mjs`，143 项中 142 通过、1 失败（既有 `dev13-release-readiness.test.mjs`：`dmFollowAutonomyEnabled` schema=true、DEFAULTS=false，阶段18基线即存在，未擅改默认或断言）。新增受管浏览器测试八项全通过；首次新增夹具漏必需私信字段修复后通过。治理 682 Node +109 Python；impact 不收录 tools/，补扫全部 test/ 相关入口五处并执行。Host/Client 自检、四图/228 节点通过；真实 B站、Windows/DSH、Python/full 未执行。不改变生产接线、UI、凭据格式或网络频率。

### dev.13 第二十二阶段：受管浏览器启动页误拒绝修复

Windows 维护者日志：可见登录窗口正常启动和退出；后台接收退出 `unexpected-browser-page`；真实 Edge 158 的两次 pipe-only 均通过，`profilePersistence:null`。启动目标具体 URL 未记录，不能断言实际是恢复官方页。修复仅复用已有官方文档来源校验，允许专用 profile 单一官方页作为启动目标，仍在启用观察后正常导航、核验 UID；多个页面及非官方页面依旧拒绝，不读取内容。新增脱敏 `managed-startup-pages`（count/pageKinds）与启动参数错误分类；不输出 URL 或凭据，不清空 profile。三文件 16/16：`node --test test/dev13-managed-browser-receive.test.mjs test/dev13-browser-receive-ledger.test.mjs test/dev13-browser-notification-live.test.mjs`，含恢复官方页启动的本机管道夹具及非官方/多页面拒绝。待 Windows 复测，未验证实际登录会话复用、真实后台收帧；不改变生产架构接线、网络周期或外发权限。

### dev.13 第二十三阶段：恢复官方页与启动空白页兼容

Windows 实测第22阶段输出 `managed-startup-pages` count=2、pageKinds=[blank,official]，随后 `unexpected-browser-page`。专用浏览器恢复官方页并保留显式启动空白页时，先关闭已明确为 `about:blank` 的多余目标，再重新获取目标列表；仅在仍为同一个官方单页时继续原观察、导航及 UID 核验。不关闭未知 URL、非官方或多个官方页面，不修改 profile 或凭据。新增 `managed-startup-normalized` 脱敏回执。运行 `node --test test/dev13-managed-browser-receive.test.mjs test/dev13-browser-receive-ledger.test.mjs test/dev13-browser-notification-live.test.mjs`，17/17 通过：本机管道夹具复现双页、账号核验及计数写入，覆盖关闭失败、目标仍存在、新页面出现及其他非允许组合。真实 Windows 后台收帧、登录持久性仍待复验。未改生产接线、UI、网络周期或权限，未发起真实 B站请求。

### dev.13 第二十四阶段：后台浏览器启动文档隔离及身份正文诊断

第23阶段 Windows 实测已通过恢复页归一化（official/blank 两页，关闭空白页），后台页面产生两类未读 HTTP 200 后退出 `identity-response-unavailable`。实际失败为 CDP 正文读取拒绝/不可用，未证明 Cookie 失效或身份不符。源码存在恢复页未完成请求与重新导航竞争；是否为本次唯一原因尚待实机。专用恢复页在启用 Network 前先切换至本地 about:blank，等待主文档提交，再按原流程导航一次官方消息页；不清除 profile、不新增平台请求。仅新官方主文档提交后观察，旧主文档 loader 的请求及在途正文结果不进入账本；文档切换清理连接和待处理响应、重新核验 UID。当前身份正文读取失败仍停止，输出粗粒度原因及 CDP 数字错误码，不输出正文、URL、UID、原始错误或凭证。不修改网络周期、平台权限、生产接线或自然语言规则。

Windows 更新后仍使用 `node tools/dev13-managed-browser-receive.mjs --receive --expected-uid <测试账号UID>`，无需重扫。观察 `managed-startup-document-reset`（恢复页）、`managed-document-committed`、`managed-identity-verified`、真实 101 与收帧；若失败提供 `managed-identity-body-unavailable` 或 `browser-document-reset-failed`。定向 19/19，扩展 73/73：`node --test test/dev13-managed-browser-receive.test.mjs test/dev13-browser-receive-ledger.test.mjs test/dev13-browser-notification-live.test.mjs test/dev13-notification-lifecycle.test.mjs test/dev13-social-simulator.test.mjs test/v281-rc-notification-sentinel-*.test.mjs`。治理与四图/228 节点通过。均为离线测试，未执行真实 B站、Windows/DSH、Python 或 full；当前真实后台收帧与跨进程身份仍待验收。


### dev.13 第二十五阶段：实机证据与接收交接

第24阶段 Windows 受管浏览器实测通过 UID、101、真实收帧及计数基线；后续点赞增长而 mentions 置待核对符合原 @/点赞联合处理规则（`v281-rc-notification-sentinel-state.test.mjs`）。不把已有未读基线计为新来信，不宣称三类新消息或长期运行验收。新增进程内交接与原生产调度器契约回归（仅离线夹具）：未核验身份/仅握手/基线不齐不进入 push；新有效快照、旧回执、同帧无重复交付、断线后重建基线、跨账号代际隔离、明确登录失效与平台拒绝分离；原调度器消费交接快照并按已有规则停止 HTTP 计数哨兵，明确拒绝不降级。定向 76/76：`node --test test/dev13-managed-browser-receive.test.mjs test/dev13-browser-receive-ledger.test.mjs test/dev13-browser-notification-live.test.mjs test/dev13-notification-lifecycle.test.mjs test/dev13-social-simulator.test.mjs test/v281-rc-notification-sentinel-*.test.mjs`。治理 682 Node +109 Python，impact 两候选均执行。无真实 B站请求、生产接线或 UI 修改，不执行 full/Python/Windows 新代码验收。既有阶段21默认值冲突继续保留。浏览器请求预算联动、宿主接线、实际 UI 与双会话恢复仍待实现；本轮累计保存，不交付中间补丁。

### dev.13 第26阶段：受管浏览器宿主启停与轻量接收实验

维护者第24阶段补充 Windows 日志：17.436 秒额外收帧，18.593 秒未读查询，关注私信由4增至5，约20秒一次 `ack_sessions`，约60秒一次互动未读；与消息推送时序有关联，不是心跳即新消息。显式 `--lightweight` 仅适用于专用无窗口接收试验：使用 CDP Fetch 的 Image/Media/Font 请求阶段分类减少被识别的展示资源，不拦截 API、登录或 WS，不修改请求头，不伪造成功响应。原 `--login` 与不带参数的 `--receive` 保持不拦截；不增加业务 HTTP 频率。`status` 的 `traffic` 报告已附着页面的分类请求计数、已知接口计数、已确认拦截数、完成/失败及传输字节，不包括浏览器全部子进程网络或真实 CPU/RAM，不能用它宣称已实现浏览器总请求预算。`get_sessions`、`ack_sessions` 以及两个未读接口目前均保留；是否可省略会话接口需证据，不能把全部 HTTP 禁掉。生产生命周期新增宿主调用契约（`input:null` 配合显式 `AbortSignal`），无需交互 stdin 或进程全局信号；实际关闭后释放 profile 锁。仍未注入 DSH，管理中心、网页自身共享读取预算及接入授权待确认。

Windows 对照实验（仅自有未受限账号）：普通 `node tools/dev13-managed-browser-receive.mjs --receive --expected-uid <测试UID>` 与追加 `--lightweight` 分别运行、在可比时段正常接收消息，输入 `status`、`quit`；核对 UID、101、收帧、计数基线和新增未读，比较 `traffic.requests/endpoints/blocked/transferredBytes`。勿并发使用相同 profile，不需要重新扫码，不调整原插件轮询。若轻量模式影响官方页面正常工作，退出后去掉参数即可恢复。Linux Node 七类定向用例合计 79/79，受管单文件17/17；真实 Chromium 144 pipe-only 两次通过，空白页 `Fetch.enable`/`Fetch.disable` 实际命令通过（无平台请求），并非真实资源拦截联调或 B站轻量验收。测试治理 682 Node+109 Python，impact 2 候选均运行，整个 test/ 相关入口/状态字段检索命中2文件，Host/Client 与四图/228节点检查通过。未执行 Windows/DSH、UI、Python/full。阶段21既有默认值冲突仍待确认。

### dev.13 第27阶段：管理中心实时消息网页登录与会话状态

基于第26阶段。首次设置和消息感知共用本机主人显式操作的账号网页登录管理；先完成原账号绑定及必需初始化。点击打开官方扫码窗口、使用当前绑定账号正常扫码、点击完成扫码并核验（关闭可见窗口后启动短时后台身份核验，成功即关闭），也可关闭窗口后检测已有会话。浏览器 profile 由 Chromium 保存，按角色/账号隔离于用户主目录 `.dafeiyu-browser-receive-profiles`，不进入 Life 数据目录、不复制原 Cookie 或 CLI 测试 profile。初次在本入口使用需扫码；重启仅展示已保存待核验，不把旧登录证明视为正在连接。登录无效、UID 不符、平台明确拒绝及一般核验失败分开；显式拒绝在当前管理实例内不自动重试。用原 10 秒身份核验时限及原宿主 4 秒本地状态维护周期，不增加平台轮询。账号/代际或平台/读取准入变化时停止活动任务，原账号更换前停止浏览器，宿主卸载等待真实退出。管理请求通过原主人同源鉴权和本机显式操作；手机端不能启动/核验/停止。浏览器自身短时网页登录请求尚未纳入共享预算；只检查原准入状态，不宣称全量计量。仍未注入生产 notificationSource，不自动启动后台消息服务。

定向 11 文件 114/114（`dev13-browser-login-management`, `dev13-managed-browser-receive`, `dev13-browser-receive-ledger`, `v281-rc-notification-sentinel-scheduler`, `v261-account-identity-decoupling`, `v262-polling-budget-ui`, `dev4-first-start-onboarding`, `v285-hotfix-dev1-instance-shutdown`, `v286-dev10-host-model-pause`, `management-console-polish`, `v284-management-page-performance`），新增宿主路由断言后两文件复跑 19/19；4项新管理行为测试。Chromium 加载实际 HTML/JS，离线接口夹具验证桌面浅色、窄屏深色、键盘触发、登录/核验按钮、拒绝/失效、首次设置同源状态、移动端不写入及无卡片溢出。并非真实宿主登录验收。治理 683 Node +109 Python，impact 430 候选（index.js 全局关联），全 test/ 相关入口/字段/旧调用静态检索，保持既有账号、权限及安全断言；未执行全部候选。Host/Client 自检、四图、npm pack dry-run（917项，浏览器运行依赖均包含）通过。无真实 B站主动请求，未执行 Windows/DSH/Python/full；阶段21默认值冲突仍待确认。

重读维护者官方静态源码 ZIP：未读更新命令为空结构，业务处理通过 HTTP `single_unread` 和 `msgfeed/unread` 更新计数；私信负载支持内容，但不保证每次推送含正文或三类计数。目标：可信变化提示合并进入唯一调度器，按需走原 HTTP/SDK 与预算；健康推送时退役冗余轮询。未实施业务拦截、私有协议直连、长时间接收及遗漏补偿。

### dev.13 第28阶段：内嵌官方扫码与接收来源诊断

维护者提供 20261205-210716 日志：21:06 主 Session `bili_read_dm` 对应 `fetch_session_msgs` 成功，只证明手动 HTTP 读取；第27阶段尚无生产推送接线。日志持久化覆盖中 `lifeAgentMode=off`、`autonomousPlannerEnabled=false` 同在北京时间20:58:40 更新；实时状态采集失败，不能断言最终生效状态或用户按键。20:34–20:37 自主视频轮曾运行（4选3内容证据）。互动回复独立于自主生活；新增运行控制脱敏日志、实际传输状态投影与独立性回归，不强制恢复 Life 或修改外发许可。

默认内嵌扫码：显式操作启动隔离 Chromium 官方登录页，仅观察页面自身已有生成/轮询响应，内存 QR 绘制复用原 Python qrcode 依赖，不增加平台轮询、不提取/复制 Cookie、二维码和挑战不入日志或 Life 数据。复用原二维码有效期与核验时限，当前挑战、文档与账号代际隔离；扫码确认自动关闭并核验同账号，过期、取消、错误、明确拒绝分别处理。若重定向早于正文读取，使用检测已有会话，不冒充登录成功。桌面保留原可见窗口备用；移动端仅允许尝试扫码、核验、停止，仍须通过原宿主主人、显式同源、本机鉴权；真实 DSH Go 代理可用性待测，其他移动写操作不变。旧会话无需重新扫码，可先检测。生产通知调度仍走 HTTP，不切断 `ack_sessions`/计数接口，不增加生产推送或外发权限。

Node 联合 154/154（含 20 项受管浏览器测试，完整 QR 调试管道为合成夹具）；本地 Python QR PNG 绘制通过，真实 Chromium 离线生产 HTML/JS 桌面、窄屏、Android 允许/拒绝操作、首次设置与扫码状态通过。截图为合成二维码，不是真实登录数据。未执行真实 B站登录、Windows/DSH Go、全量/Python 测试套件。生产接收、共享预算、业务轮询退役及遗漏补偿仍待实现；保留原 P0 与既有默认值冲突。

### dev.13 第29阶段：重新扫码、HTTP 备用设置与关闭互动的调度取消

显式重新扫码只清理当前角色/账号专用 Chromium profile 的 Cookie，不删除原 HTTP 凭据或 Life 数据，不注销平台其他设备。收到挑战后官方页面跳转仅触发同账号独立核验，不视为登录成功。取消按钮只用于活动登录/核验任务。生产通知仍为 HTTP；全部自动互动关闭时停止新的自动通知读取，异步基线、共享排队派发前复核最新许可，不能撤回已发送请求；手动工具、独立生活及登录核验不属于该开关。消息感知区明确区分已保存登录与实际接收通道，隐藏过期下次检查时间，将定向检查并入默认展开的 HTTP 接收。主人活跃默认及下限改为30秒，已有显式值保留；日常120秒默认及原哨兵不变。定向107/107，实际 Chromium 离线页面桌面、窄屏、移动允许及拒绝夹具通过；Host/Client、四图及治理通过。未运行真实平台或 Windows/DSH Go、全量/Python。浏览器业务请求及恢复页附着前请求仍未统一计量，不启用生产长期浏览器、不宣称已接通。

### dev.13 第30阶段：短时网页登录核验共享读取准入

生产管理中心短时 `verify` 已注入原 `biliReadBudget`；不改变可见登录/二维码、原生产通知调度或外发权限。CDP Fetch 请求阶段已识别的官方 GET 消息读取进入原资源调度和持久化预算，复核任务/账号，原未读/列表/详情/互动端点共用额度；`ack_sessions` 使用独立统计键计入原共享总额，无新固定频率。预算或资源延期真实取消未发请求，不伪造响应；已观察的 HTTP/业务限流进入原冷却并停止当前接收器；与接收器共用一次本地正文读取。受预算的短时核验尝试无启动页面、创建空白目标，再启用准入后导航。普通独立 CLI 无预算注入仍保持原行为，未启用长期生产浏览器。未覆盖附着前恢复页面、其他目标、未识别 API、登录窗口及浏览器自身全部流量；原五分钟未读/列表保护与实时计数快照方案存在冲突，须完成可信变化提示及生产接线，不能放宽额度或把原始帧当作新消息。

Linux Node 定向 127/127（`dev13-browser-read-admission`, `dev13-managed-browser-receive`, `dev13-browser-login-management`, `dev13-browser-notification-live`, `dev13-browser-receive-ledger`, `dev13-notification-observer`, `dev13-notification-lifecycle`, `dev13-social-simulator`, `v281-rc-notification-sentinel-*`, `dev4-first-start-onboarding`, `v285-hotfix-dev1-instance-shutdown`），三文件专项38/38。原资源延期不计网络尝试、原 HTTP 与网页同额度、队列账号变化、限制回执、共享正文读取、原生管道夹具启动顺序/真实退出均通过。真实 Chrome 144 以普通用户两次 pipe-only 及两次无启动页、空白目标、Fetch.enable 命令通过；最初 root 环境管道关闭，未绕过沙盒，改用普通用户。真实页面流量拦截、Windows Edge 恢复旧页、DSH 宿主及全量/Python 尚未验证，未向真实 B站发起请求。治理684 Node+109 Python、四图/228节点、Host/Client 自检通过。原生产 WebSocket 接线、完整流量治理和剩余 P0 未完成。无 UI 修改、无新独立额度或自然语言规则、不解除发布阻断。

### dev.13 第31阶段：消息接收信息层级与重新扫码恢复

基于第29阶段累计交付第30阶段短时核验共享预算。实时消息登录在 HTTP 备用接收之前，区分登录准备、生产实际通道和共享读取保护；HTTP 接收默认展开，保持原轮询参数。重新扫码在原独占专用浏览器内尝试无启动页，导航前清理旧 Cookie、三个既有官方来源的站点存储与浏览器缓存；任一步失败则报告清理未完成，不递归删除 profile、不导入原插件 Cookie、不解除平台拒绝。二维码观察器新增脱敏生成请求/正文诊断，保持原文档、挑战及同账号核验边界。等待生成30秒（原10秒），非增加平台请求；真实二维码页未验收，未观察到请求时保留正常电脑端窗口备用，不能宣称修复所有二维码失败原因。

联合定向81/81；真实 Chromium 离线 DOM 桌面、深色窄屏、移动允许及拒绝测试通过。治理684 Node+109 Python；未运行真实 B站请求、Windows/DSH Go、全量/Python。生产通知仍 HTTP，架构接线相对第30阶段未变，不启用长期后台浏览器。


### dev.13 第32阶段：扫码兼容、私信语境及连接补偿

新版官方扫码链接夹具、错误域名/路径/挑战、同账号核验原测试；主 Session 实际失败意愿调用后下一可信轮获得原文语境，同轮关闭仍生效、账号/主人切换和注入来源不得继承。连接补偿使用原生命周期可选接收凭据；首次连接双哨兵错峰、断线期间合成新增、五分钟门限内重复重连合并、正常推送不再周期读、分类提醒按需详情、明确拒绝不降级。仍是离线回归，宿主长期生产接线、浏览器实际请求预算与纯通知事件、真实 Windows/Go/模型待验；不改变生产 HTTP 配置。


### dev.13 第33阶段：外发未核验告警投影

原发送事务按通道统计未核验记录，健康投影此前错误读取顶层计数。修正为当前账号私信/评论计数，兼容原顶层投影；原已保存 POST 证据和新发送适配器的脱敏诊断（复用日志分类）进入现有健康告警，区分 SDK 异常、已观察 POST 错误及明确平台限制。无正文、凭证、接收者或原始错误文本；无新增判禁、解冻、重试、网络请求或权限。架构接线未变，生产 WebSocket 尚未注入。定向 110/110；测试治理 684 Node + 109 Python，架构四图检查通过；未运行真实 Windows/DSH、浏览器视觉、全量。

### dev.13 第34阶段：模拟暂停与分通道接收

`npm run dev:simulate-social` 启动完全离线模拟器；`npm run dev:simulate-social -- --receive-only` 不加载回复引擎。输入 `pause-replies`、`dm 模拟来信`、`resume-replies`、`duplicate`、`status`、`quit` 可核对暂停期间没有生成/外发，恢复后执行一次模拟处理，重复提示不重复发送。`deny-send` 模拟私信发送限制，不解除任何真实平台限制；`drop`/`connect` 模拟传输切换。所有确认回执都是合成的；不使用真实凭据、模型、记忆或 B站接口。

Chromium 安装器离线回归 `node --test test/dev13-browser-runtime-install.test.mjs` 验证三阶段安装、失败不就绪、越界可执行路径及不支持宿主；真实下载、启动、扫码需要在目标 DSH 宿主验收。


### 即时想法正文诊断（dev.27）

完整私人诊断中的 `_diagnostics/instant-thought-text-evidence.json` 是原恢复数据的限时只读投影，含真实正文、形成时间、阶段、匿名引用及匹配/缺失覆盖；普通和可移植运行诊断不含此文件，原恢复目录始终不复制。Python 不可用时只报告缺失。正文可能含个人兴趣或经历，不能公开分享；无正文或中间缺口不证明鱼鱼没有想法。局部记录不能代替自然跨日观察。`tools/life-history-audit.py` 只输出覆盖计数，不打印正文。

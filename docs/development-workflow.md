# 开发与发布：普通提交不等于发行版本

## 日常开发

从 dev 分支（或以 main 为基线的短期分支）开始；确认工作区与暂存区干净。应用标准补丁：

```powershell
git apply --check --index "D:\Downloads\change.patch"
if ($LASTEXITCODE -eq 0) { git apply --index "D:\Downloads\change.patch" }
git diff --cached --stat
git diff --cached --check
```

执行相关测试后正常提交。日常优先专项，`run-tests.bat quick` 为核心回归；阶段性验收可用 `run-tests.bat regression`（全部现行 Node、Python 必需专项），按实际影响通过 `./run-tests.ps1 -Mode regression -PythonTests @("test_v282_dev18_official_dynamic_stream.py")` 指定额外真实文件名（示例需替换）。跨语言协议、Python 运行时、迁移恢复或不明影响范围仍跑 `full`。CI 与正式发布均保留双全量；详见 [测试入口](TESTING.md)。新增测试按文件名自动发现；不编辑中央测试清单；同一编号开发批次的普通提交不升版本，不改 README 或 CHANGELOG，不需要补丁更新器或专用安装器。旧 UPDATE_DSH.cmd/.ps1 已退役；维护者自行应用 Git Patch。本地实机可使用独立 UPDATE_LOCAL_DSH 工具打包并安装，退出宿主后执行；不要求 Push 或 npm publish。原仓库 Hook 已删除；如果本地仍配置项目旧路径，可一次性清理（保留其他 Hook）：

```powershell
if ((git config --local --get core.hooksPath) -eq '.githooks') { git config --local --unset core.hooksPath }
```

提交文案采用 `<type>(<scope>): <version> 中文概要`，如 `feat(memory): 2.8.6-dev.9 接通独立记忆整理`；版本从当前 `package.json` 读取。同一批次内不为文案单独升号，标题后空一行并保留 3～6 条实际变更的中文 `- ` 要点。聊天文案与 `COMMIT_MESSAGE.txt` 保持一致，详见 AGENTS.md。

PR 的原生全量 Node/Python、治理、架构、打包、自检和失败摘要保持；在 GitHub main 分支规则要求 CI 成功后才能合并。影响分析仅用于辅助评审，不代替测试。新增测试的删除/归档由 CI 基线对比审查。

## 新开发周期（只做一次）

例如开启 2.8.4 开发：`npm version 2.8.4-dev.1 --no-git-tag-version --ignore-scripts`。manifest 和 lock 自动同步。正式进入路线图下一个编号 dev 批次的首个生产交付时同步更新 manifest/lock（例如进入 dev.9 即升为 `2.8.6-dev.9`），版本只标记当前实施批次，不代表已完成或验收。批次内日常提交由 Git SHA 区分；对外候选包仍须使用唯一的 npm 版本，不覆盖已发布版本。README 继续展示最近正式版。

## 正式发布（独立 PR）

汇总实际变更、用户向 README 与 Release Notes、CHANGELOG、升级指南和验收清单，如实记录实机结果和未验事项。取消手工 releaseReady 状态开关，验收清单只作记录，无须修改状态行即可启动发行流水线。执行 `npm version <目标正式版本> --no-git-tag-version --ignore-scripts`（当前版本已正确则跳过），检查 `node scripts/check-release.mjs v<目标正式版本>`，核对 Windows full、CI 和打包预检。正式 Tag 仅指向已合并 main 的提交，工作流自动检查版本、发行材料、主线来源、原全量及打包。npm 发布前执行相同检查并核对 Registry 不存在同版本。不得覆盖已发行版本或其 Tag。

### 尚未发行的失败 Tag 恢复

若 Tag 流水线在发行前失败，重跑旧任务仍使用旧提交。修复先通过 PR 合入 main 并通过 CI。检查 GitHub Release、npm 和 DSHMarket 等渠道，确认此版本未实际对外发行，且远端失败 Tag 仍指向预期旧提交。保留该失败提交的归档引用（例如 `archive/failed-v2.8.7`），经维护者明确执行可删除未发行的失败 Tag，再在新的 main 提交上创建并推送同名 Tag。若已有任何渠道正式发行、公开可用产物或无法确认，保留原 Tag，另启新版。不得强推或自动删除 Tag。

版本号是发行标识，不是补丁编号。已发布的历史版本不重发；本流程重构归入后续开发。

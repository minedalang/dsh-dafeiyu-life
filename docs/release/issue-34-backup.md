# #34 主会话情绪与业务备份

## 结论和影响

[反馈 #34](https://github.com/minedalang/dsh-dafeiyu-life/issues/34) 属实。[PR #35](https://github.com/minedalang/dsh-dafeiyu-life/pull/35) 的提交 178eccbc9f74cf13b01450db48cdd2e63e006729 给情绪历史校验补入 main-session，适合稳定线最小修复。npm 实测 latest 为 2.8.6，发布前重新查询。index.js 的 onOwnerEmotion 可合法产生该来源，lib/data-backup.mjs 漏列，导致记录仍在历史窗口时整份业务备份校验失败。

原始 2.8.6 由情绪模块写入后创建备份，复现“情绪状态备份无效：情绪历史不合法”。补齐一行后，手动构建、自动保存、文件回读及 SHA-256 校验通过。人为构造未知来源仍被拒绝，上一份正常文件仍可读。此处验证的是业务备份链路，未模拟一整天的宿主调度。

建议优先发稳定热修。持续失败会拉长可恢复时间间隔，尚无证据证明现存资料已经损坏或全体用户中招。不要清空情绪、关闭完整性校验或删除旧档。修复无法补出过去漏掉的快照。先发定向风险提示，安装渠道实测可用再引导升级。

## 两条线

开发 dev.34 已接受该来源，dev.35 统一读写定义并做回归。稳定线从 v2.8.6 隔离，使用 ISSUE-34.patch 吸收修法，不重复合入 PR。不要将开发树直接发布。保留 CONTRIBUTORS.md 与提交模板中的 Co-authored-by，合并压缩时也保留尾注。GitHub 是否计入贡献取决于平台的邮箱关联和合并结果。

独立热修补丁使用 npm 官方 dsh-dafeiyu-life-2.8.6.tgz，SHA-256 为 `5132e93bba4efdc605bbb432c966f51a61ced549cdd0cd68b80bf4694c21ef08`。解包归一化 Tree 为 `59a42f3728f09654fb911c7dba2e9cf053b7b294`。本环境访问 Git 标签遇到证书验证失败，未验证远端标签树。npm 分发包缺少仓库锁文件，补丁只改 package.json 的分发清单。必须在实际标签工作树同步版本和锁文件，勿用 npm 解包目录发布。

解压热修 ZIP 到 D:\fish34。在 Git 仓库执行 PowerShell，逐条核对返回值，任一步失败即停。若标签文件冲突，基于该标签重做受影响差异，不强套、不覆盖已有工作。

```powershell
git fetch origin tag v2.8.6
git worktree add -b fix/backup-34 ../fish-hotfix v2.8.6
cd ../fish-hotfix
git status --short
git apply --check --index D:\fish34\ISSUE-34.patch
git apply --index D:\fish34\ISSUE-34.patch
npm version 2.8.7 --no-git-tag-version --ignore-scripts
git add -- package.json package-lock.json
git diff --cached --check
git diff --cached --stat
npm ci --ignore-scripts
node --test test/v287-emotion-backup-source.test.mjs test/v283-dev4-auto-backup-rotation.test.mjs test/v2468-data-backup.test.mjs
node selfcheck.mjs
npm pack --dry-run --ignore-scripts
git commit -F D:\fish34\COMMIT_ISSUE_34.txt
```

按热修树中的 docs/release/2.8.7-release-checklist.md 和 2.8.7-publish-commands.md 分阶段核验和发布。验收清单只记录结果，无需设置手工状态开关。检查最终提交只含稳定线修复。若主线已经含开发功能，使用隔离发行提交并安排相应 CI，不把混合后的开发树打成热修标签。若 2.8.7 已占用，先统一更换目标版本、公告、文件名和链接。

## 设置页公告

仅限 eq 2.8.6。主分支内的示例不会送达用户。发布源是 announcements 分支根目录 emergency.json，客户端读取受联网、缓存和用户打开设置的时间影响。以下命令在含示例和校验器的仓库根目录执行，先确认远端分支、工作区和原始 JSON 正常。不要用示例覆盖整个文件。

```powershell
git fetch origin announcements
git worktree add --detach ../fish-ann origin/announcements
$sample = "docs/announcements/examples/backup-286-warning.json"
node scripts/validate-announcements.mjs $sample
node scripts/validate-announcements.mjs ../fish-ann/emergency.json
node -e "const f=require('node:fs'),p='../fish-ann/emergency.json',read=x=>JSON.parse(f.readFileSync(x,'utf8')),a=read(p),n=read(process.argv[1]).notices[0];a.notices=a.notices.filter(x=>x.id!==n.id).concat(n);f.writeFileSync(p,JSON.stringify(a,null,2)+'\n')" $sample
node scripts/validate-announcements.mjs ../fish-ann/emergency.json
git -C ../fish-ann diff -- emergency.json
```

审核仅新增或替换 backup-main-session-286 后，执行以下命令对外发布。

```powershell
git -C ../fish-ann add -- emergency.json
git -C ../fish-ann commit -m "docs(ops): 2.8.6 提醒检查业务备份"
git -C ../fish-ann push origin HEAD:announcements
```

正式包可安装且升级指南链接可访问后，将上面的 warning 换成 update。复用干净工作树时先 fetch 再执行 `git -C ../fish-ann merge --ff-only origin/announcements`，跳过 worktree add。重新合并、校验并审查，提交标题改成升级提示。推送遇到并发更新时重新读取合并，不强推。用 2.8.6 与已修复版分别检查显示与隐藏，撤回仅删除本 ID 后再次校验发布。

## 建议回复

> 感谢 @zynowhere 提供复现过程和 PR #35！我们在 npm 2.8.6 复现了主会话情绪导致业务备份校验失败的问题。已采纳补齐来源的修法，并加入自动备份、回读和未知来源拒绝的回归测试，提交保留共同作者署名。发布前请保留现有备份，停机另存完整资料，无需清空情绪历史。修复版可安装后我们会在这里补充版本号和升级说明。

提交落地后再回复，附实际提交链接。发行后补上真实版本与校验步骤，标记修复并说明 PR 的采纳方式。

## 2.8.7 热修 PR 文档与 CI 补正

维护者报告合并 CI 共 5692 项，5690 通过、2 项失败。首版热修只升了 README 首部正式版号，漏更版本章节导航，且稳定线设置页测试仍固定要求 2.8.6 首页。两项均使用远程 fix/backup-34 可见测试和 npm 稳定线内容复现，未发现备份行为回归。

本增量只补正文档和测试，版本仍为 2.8.7。首页加入实际热修说明，2.8.6 原章节（含全部三幅 SVG）原文迁往近期版本新功能，修正相对链接和导航。首页未来版本标为 2.8.8 规划，实际开发线按后续验收确定。正式源码首页版本与 manifest 核对，历史内容及 SVG 原有安全和真实状态检查保留。情绪曲线明确标注非实测曲线。本补正不更改 client.js、备份生产逻辑、署名、锁文件或发行门禁。

增量核对记录：对上传开发源码中的 README/历史页关联测试及旧版本文字进行静态搜索，并核对远程稳定线两个失败文件。Git 标签完整仓库仍未能通过本环境证书验证取得，因此未执行稳定线全量或完整治理检查；其它稳定线测试最终以实际 PR CI 为准。临时复验目录保留远程 README 的失败用例正文及完整 welcome 测试，复现两项失败；补正后连同 #34 共 6 项通过。初次扩展 SVG 断言采用了不适用于情绪曲线的说明文字，改为检查该图原有非实测曲线标注；临时目录路径不存在导致备份测试首次失败，修正路径后通过。历史迁移文本和本地链接另行核对通过。未运行全量，不改变项目验收签认状态。

在已应用热修并升版的 fix/backup-34 分支（不要重新应用原热修补丁）应用此次 CI 补正补丁后运行：

```powershell
node scripts/test-governance.mjs check
node --test test/v281-readme-user-facing-contract.test.mjs test/v281-release-welcome-features.test.mjs test/v287-emotion-backup-source.test.mjs
git diff --cached --check
```

定向通过后提交并推送同一分支，等待现有 PR CI 全部成功，再按发行验收清单合并、打 Tag、发布 npm 和公告。若 PR 已合并，先核对 main 是否包含以上修复；缺失时在 main 上创建独立补正 PR，禁止强推或移动已经发行的 Tag。

## 2.8.7 发行失败后的流程补正

维护者报告 Tag 流水线在 check-release.mjs 报 Stable release requires maintainer acceptance。失败 Tag v2.8.7 指向 `f51b0e4be73e8995395e95dfa8e7a5ee6da63a4a`。本轮从 GitHub 该 Tag 源码 ZIP（SHA-256 `84960e00dd2d3704bc582ecfd47f33a450e089229eef00fd4c3c21c4aaafc385`）核对并复现。查询时 GitHub 最新正式 Release 与 npm latest 均为 2.8.6，Registry 查询 2.8.7 返回 E404。尚未核验 DSHMarket，操作前须复查各渠道。

按维护者明确要求，永久移除验收清单的人工 releaseReady 开关。保留发行材料非空及打包清单、manifest/lock、Tag、README/版本说明与 CHANGELOG 校验，原主线来源、Node/Python 全量 CI 和平台打包工作流不改。历史签认与实际待验项目继续保留，不补写虚假通过。

静态巡检：治理清单 713 Node + 110 Python，影响分析命中 v262、v280 两个文件，另遍历全 test 的 releaseReady/maintainer acceptance 等断言。历史 2.8.4–2.8.6 记录及独立运行时 readiness 指标保留。更新两项正式发行契约，证明历史 true、false 或无开关均可通过，缺失/空材料、错误 Tag、版本不一致、预览标记及缺失变更记录仍被拒绝。Node 24.24.0 上两项发行契约、两项首页/设置契约及 #34 备份专项共 21 项通过；治理检查及实际 v2.8.7 发布脚本通过，npm pack dry-run 包含四项发行材料。未执行全量测试、Windows/DSH/NEXT 实机或真实 npm 发布。

后续：本补正先合入 main，待 CI 成功后按[未发行失败 Tag 恢复](../development-workflow.md#尚未发行的失败-tag-恢复)处理。确认没有公开发行后保留失败提交的归档引用，重新创建正确 Tag 并等待全量发行检查；任何渠道已发行则保留版本和 Tag，另开新版本。新包实际可安装且备份可回读后再发定向升级公告。将相同无开关规则同步至开发线，后续开发正式版本目标避开已发稳定热修版本。

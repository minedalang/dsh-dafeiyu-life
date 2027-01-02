# 发布说明与升级资料

## 2.8.8-dev.95 · 可验证研究、改题后的方法与自然收束

[生产架构](../architecture/2.8.8-dev95-learning-evidence.md) · [阶段验收](2.8.8-dev95-audit.md)

dev.94 → dev.95 增量正式开发交付，两个真实基线共同以 dev.94 已核实树起算。选一份补丁，只用于对应基线。报告登记 SHA-256、全树及双环境回放；不是正式发行。


## 2.8.8-dev.94 · 自主选题、实练与研究收束

[生产架构](../architecture/2.8.8-dev94-autonomous-learning.md) · [阶段验收](../release/2.8.8-dev94-audit.md)

本次为 dev.93 至 dev.94 的增量开发交付。按同一源码树选用一份补丁，勿叠加检查点。真实基线、历史诊断、失败与复测、未验范围见验收档案。

## 2.8.8-dev.93 · 自主分类、研究价值与生活流原题详情

[生产架构](../architecture/2.8.8-dev93-research-flow.md) · [阶段验收](2.8.8-dev93-audit.md)

dev.92 → dev.93 正式开发增量；正式与检查点均起自同一已核实树，只应用对应的一份。独立报告记录完整树、SHA-256、LF/CRLF 正逆回放和真实页面受控截图。未提交、推送、打标或正式发行。

## 2.8.8-dev.92 · 自主生活节奏、探索接续与认知池轮换

[生产架构](../architecture/2.8.8-dev92-life-rhythm.md) · [阶段验收](2.8.8-dev92-audit.md)

dev.91 到 dev.92 正式开发增量。两份补丁同源，检查点仅供保存或恢复，选择一份应用。最终完整树、SHA-256、双行尾正逆回放及截图见独立交付报告。没有执行提交、发布或正式打标。

## 2.8.8-dev.91 · 自主记忆整理与表达意愿

[实施架构](../architecture/2.8.8-dev91-autonomous-memory.md) · [定向验收](2.8.8-dev91-audit.md)

从已核验 dev.90 正式树增量开发交付，非正式发行。正式包与检查点共享同一真实基线，只应用一份补丁，校验值及回放见随包独立报告。新版候选账本可能超过旧条数，回退须保留匹配数据快照。


## 2.8.8-dev.90 · 日常自主反思

[架构与自主性排查](../architecture/2.8.8-dev90-autonomous-reflection.md) · [验收与交付](2.8.8-dev90-audit.md)

本次为 dev.89 之后的正式增量开发交付。正式包与检查点只需选用其一。版本、基线与定向范围见审计，最终目标树、补丁与 ZIP 哈希及双行尾回放收录在随附离线报告。

## 2.8.8-dev.89 · 认知池、练习接续与锁恢复

[架构与使用](../architecture/2.8.8-dev89-reflection-pools.md) · [验收与交付](2.8.8-dev89-audit.md)

本批基于上传的 dev.88 代码，正式开发包和检查点都只含补丁及提交文案。实际基线、目标树、字节散列、双换行工作树回放及脱敏截图见随包独立验收报告。

## 2.8.8-dev.88 · 自主探索、旧题整理与短时恢复

[实施架构与边界](../architecture/2.8.8-dev88-study-visibility.md) · [定向验收与交付](2.8.8-dev88-audit.md)

基于 dev.87 的正式开发增量与检查点，两个入口依赖相同，任选一路应用。保留原预算，新增跨重启时钟。升级前先冷备，未进入正式发行。

## 2.8.8-dev.87 · 自主课题续作、跨视频补证与双模式认知练习

[实施架构与边界](../architecture/2.8.8-dev87-study-continuity.md) · [定向验收与交付](2.8.8-dev87-audit.md)

正式开发增量以 dev.86 为基线。交付与恢复补丁均从同一已验证源码树生成，二选一，不叠加。真实 Linux 验证、受控模型及鸿蒙兼容验证分别记录，未发行市场版。

## 2.8.8-dev.86 · 自主学习触发审计与设置分离

[触发、存储与设计](../architecture/2.8.8-dev86-study-flow.md) · [验收记录](2.8.8-dev86-audit.md)

开发阶段正式增量，不是市场发行。dev.85 与 dev.82 分别使用交付和检查点补丁，二选一。

## 2.8.8-dev.85 · 双模式程序产物与复核

[验收与升级](2.8.8-dev85-audit.md) · [使用方式](../architecture/2.8.8-dev85-program-products.md)

本批为开发阶段正式增量。dev.84 与 dev.82 分别使用交付和检查点补丁，二选一。

## 2.8.8-dev.84 · DSH 原生 PTC 委托兼容

[本阶段审计](2.8.8-dev84-audit.md) · [架构及使用](../architecture/2.8.8-dev84-ptc-workspace.md)

开发阶段正式增量，非公开发行；保留 Windows 真机与完整 CI 门禁。

## 2.8.8-dev.83 · 双模式工作目录与受管 Python

[本阶段审计、安装与待验](2.8.8-dev83-audit.md) · [架构及使用](../architecture/2.8.8-dev83-managed-python.md)。开发阶段增量，非正式发行；Windows 真实设备复验及全量 CI 尚待完成。

## 2.8.8-dev.82 · 四版原生 DSH 与 Python 媒体链路

[原生宿主排查与使用](../architecture/2.8.8-dev82-native-python.md) · [实测与交付](2.8.8-dev82-audit.md)

开发交付，非发行。上一已认可 dev.81 完整树使用 FROM-LAST-DELIVERY.patch；仍在上一独立检查点 0ed133e6 使用 FROM-LAST-CHECKPOINT.patch；仅选匹配的一份。

## 2.8.8-dev.81 · 自主学习双模式与 DSH 兼容

[开启与权限](../architecture/2.8.8-dev81-study-modes.md) · [实测与交付](2.8.8-dev81-audit.md)

开发增量。当前上传版使用 FROM-LAST-DELIVERY.patch，上一检查点使用 FROM-LAST-CHECKPOINT.patch，按完整树二选一。未发布 Tag。

## 2.8.8-dev.80 · 工作区脚本复用与自主编程

[操作和权限](../architecture/2.8.8-dev80-workspace.md) · [增量与验收](2.8.8-dev80-audit.md)

两种已核准的 dev.79 基线各对应一份补丁。上传源码已含原生 DSH 时仅使用 FROM-LAST-DELIVERY.patch。另一份包含上一阶段增量，不要叠加。

## 隔离技能与可选原生 DSH · dev.79 增量检查点

[现行方案与验收范围](../architecture/study-isolated-shell.md)

本次为同批次增量检查点。使用已带隔离执行器的上传源码，不能直接套用在最初 dev.79 或未经核验的其他版本。未执行正式发布。

## 2.8.8-dev.79 · 选目录开启自主学习

[架构与操作](../architecture/2.8.8-dev79-managed-study.md) · [阶段验收](2.8.8-dev79-audit.md)

正式开发增量，基线为已交付 dev.78。无更新的独立检查点，两份补丁内容相同，只应用一份。未签发正式发行版。

**前次开发交付 2.8.8-dev.78** · [工作区进程预检与跨题学习验证](../architecture/2.8.8-dev78-workspace-learning.md) · [验收记录](2.8.8-dev78-audit.md)。权限、宿主声明、技术练习和自然决策分别呈现。临时账本落盘重开，当前版本不再采用六步内存演练。

**此前开发交付 2.8.8-dev.77** · [架构与操作](../architecture/2.8.8-dev77-workspace-diagnostic.md) · [验收记录](2.8.8-dev77-audit.md)

**此前开发交付 2.8.8-dev.76** · [架构与操作](../architecture/2.8.8-dev76-native-practice.md) · [验收记录](../release/2.8.8-dev76-audit.md)

**此前开发交付 2.8.8-dev.75** · [架构与操作](../architecture/2.8.8-dev75-native-recovery.md) · [验收记录](../release/2.8.8-dev75-audit.md)

**此前开发交付 2.8.8-dev.74** · [架构与操作](../architecture/2.8.8-dev74-skill-setup.md) · [验收记录](../release/2.8.8-dev74-audit.md)

**此前开发交付 2.8.8-dev.73** · [架构与操作](../architecture/2.8.8-dev73-web-preset.md) · [验收记录](../release/2.8.8-dev73-audit.md)

**此前开发交付 2.8.8-dev.72** · [架构](../architecture/2.8.8-dev72-workspace-opt-in.md) · [验收](../release/2.8.8-dev72-audit.md)

**此前开发交付 2.8.8-dev.71** · [架构与操作](../architecture/2.8.8-dev71-next-workspace.md) · [测试与边界](../release/2.8.8-dev71-audit.md)

**此前开发交付 2.8.8-dev.70** · [使用与架构](../architecture/2.8.8-dev70-native-cancel-and-receipts.md) · [验收与基线](2.8.8-dev70-audit.md)



**此前开发交付 2.8.8-dev.69** · [使用说明](../architecture/2.8.8-dev69-workspace-ui.md) · [验收与基线](2.8.8-dev69-audit.md)

**此前开发交付 2.8.8-dev.68** · [工作目录配置](../architecture/2.8.8-dev68-workspace-management.md) · [验收与基线](2.8.8-dev68-audit.md)

**此前开发交付 2.8.8-dev.66** · [配置与架构图](../architecture/2.8.8-dev66-native-workspace.md) · [验收](2.8.8-dev66-audit.md)

**此前 dev.65** · [项目与运行](../architecture/2.8.8-dev65-project.md) · [验收](2.8.8-dev65-audit.md)

**此前开发交付 2.8.8-dev.64** · [自主复盘与工作目录](../architecture/2.8.8-dev64-workspace.md) · [验收](2.8.8-dev64-audit.md)

**此前开发交付 2.8.8-dev.63** · [认知联想与程序绘图](../architecture/2.8.8-dev63-creation.md) · [验收](2.8.8-dev63-audit.md)

**此前开发交付 2.8.8-dev.62** · [架构图与实现](../architecture/2.8.8-dev62-programs.md) · [验收](2.8.8-dev62-audit.md)

**此前开发交付 2.8.8-dev.61** · [架构图与实现](../architecture/2.8.8-dev61-practice.md) · [验收](2.8.8-dev61-audit.md)

**此前开发交付 2.8.8-dev.60** · [按课题发现能力、组合工具与隔离试算](../architecture/2.8.8-dev60-composition.md) · [验收](2.8.8-dev60-audit.md)

**此前开发交付 2.8.8-dev.59** · [自主权与记忆来源](../architecture/life-autonomy-memory-stage1.md) · [验收](2.8.8-dev59-audit.md)

**此前开发交付 2.8.8-dev.58** · [学习续作与实际停止](../architecture/2.8.8-dev58-study.md) · [验证记录](2.8.8-dev58-audit.md) · [升级与回退](2.8.8-user-upgrade-guide.md)

**此前开发交付 2.8.8-dev.57** · [活动生命周期完整闭环](../architecture/2.8.8-dev57-activity-lifecycle.md) · [验证记录](2.8.8-dev57-audit.md) · [升级与回退](2.8.8-user-upgrade-guide.md)

**此前开发交付 2.8.8-dev.52** · [回忆时间与纠正](../architecture/2.8.8-dev52-recall.md) · [验证记录](../release/2.8.8-dev52-audit.md) · [升级与回退](../release/2.8.8-user-upgrade-guide.md)

**此前开发交付 2.8.8-dev.51** · [生活连续性审计与设计](../architecture/2.8.8-dev51-continuity.md) · [验证记录](../release/2.8.8-dev51-audit.md) · [升级与回退](../release/2.8.8-user-upgrade-guide.md)

**此前开发交付 2.8.8-dev.50** · [自主思考的输入和权限](../architecture/2.8.8-dev50-context.md) · [验证记录](../release/2.8.8-dev50-audit.md) · [升级回退](../release/2.8.8-user-upgrade-guide.md)

**此前开发交付 2.8.8-dev.49** · [生活中的技能练习](../architecture/2.8.8-dev49-study.md) · [证据与测试](../release/2.8.8-dev49-audit.md) · [升级方法](../release/2.8.8-user-upgrade-guide.md)

**此前开发交付 2.8.8-dev.48** · [撤销特定记录排除](../architecture/2.8.8-dev48-thought-authority.md) · [纠偏审计](../release/2.8.8-dev48-audit.md) · [后续计划](../development-plan.md)

**此前开发交付 2.8.8-dev.47** · [自主想法与跨日学习](../architecture/2.8.8-dev47-thoughts.md) · [现场审计](../release/2.8.8-dev47-audit.md) · [后续计划](../development-plan.md)

**此前开发交付 2.8.8-dev.46** · [学习经历与角色联想](../architecture/2.8.8-dev46-recall.md) · [验证与限制](../release/2.8.8-dev46-audit.md) · [后续计划](../development-plan.md)

**此前开发交付 2.8.8-dev.45** · [学习与角色资料](../architecture/2.8.8-dev45-study.md) · [运行证据](../release/2.8.8-dev45-audit.md) · [后续计划](../development-plan.md)

**此前开发交付 2.8.8-dev.44** · [设置与分 P 补看](../architecture/2.8.8-dev44-layout-replay.md) · [验证记录](../release/2.8.8-dev44-audit.md) · [后续计划](../development-plan.md)

**此前开发交付 2.8.8-dev.43** · [手机生活页与自主学习](../architecture/2.8.8-dev43-life.md) · [验证记录](../release/2.8.8-dev43-audit.md) · [下一批](../development-plan.md)

**此前开发交付 2.8.8-dev.42** · [自主学习与分 P 视觉取材](../architecture/2.8.8-dev42-study-preview.md) · [验证记录](../release/2.8.8-dev42-audit.md) · [后续计划](../development-plan.md)

**此前开发交付 2.8.8-dev.41** · [分 P 与复练追踪](../architecture/2.8.8-dev41-study-source.md) · [验证记录](../release/2.8.8-dev41-audit.md)

**此前开发交付 2.8.8-dev.40** · [自主学习与手机管理](../architecture/2.8.8-dev40-study.md) · [本次验证](2.8.8-dev40-audit.md) · [后续计划](../development-plan.md)

**此前开发交付 2.8.8-dev.39** · [移动管理体验专项验收](2.8.8-dev39-audit.md)

**此前开发交付 2.8.8-dev.38** · [鸿蒙本地语义与学习历程](../architecture/2.8.8-dev38-dshm.md) · [验收和计划](../release/2.8.8-dev38-audit.md)

**此前开发交付 2.8.8-dev.37** · [鸿蒙影音与模型入口](../architecture/2.8.8-dev37-dshm.md) · [本轮验收](../release/2.8.8-dev37-audit.md)

**此前开发交付 2.8.8-dev.36** · [鸿蒙与桌面生活回执](../architecture/2.8.8-dev36-dshm.md) · [运行证据与未验项](../release/2.8.8-dev36-audit.md)

**此前开发交付 2.8.8-dev.35** · [鸿蒙和桌面共用 Life](../architecture/2.8.8-dev35-dshm.md) · [验收与未完成项](../release/2.8.8-dev35-audit.md)

**此前开发交付 2.8.8-dev.34** · [自主整理和选图](../architecture/2.8.8-dev34-autonomous-study.md) · [审计](../release/2.8.8-dev34-audit.md)

**此前开发交付 2.8.8-dev.33** · [课题分类与想法页](2.8.8-dev33-audit.md) · [架构说明](../architecture/2.8.8-dev33-study-classification.md)

**此前开发交付 2.8.8-dev.32** · [课题来源和资料归属](2.8.8-dev32-audit.md) · [架构说明](../architecture/2.8.8-dev32-study-provenance.md)

**此前开发交付 2.8.8-dev.31** · [想法与技能课题分轨](2.8.8-dev31-audit.md) · [架构说明](../architecture/2.8.8-dev31-thought-idea-skill-bridge.md)

**此前开发交付 2.8.8-dev.30** · [移动记忆、技能证据、认识与鸿蒙读取](2.8.8-dev30-audit.md) · [应用与撤销](2.8.8-user-upgrade-guide.md)

**此前开发交付 2.8.8-dev.29** · [移动恢复与用量证据](2.8.8-dev29-audit.md) · [应用和撤销](2.8.8-user-upgrade-guide.md)

**此前开发交付 2.8.8-dev.28** · [宿主模型验证与移动生活首页](2.8.8-dev28-audit.md)

**此前开发交付 2.8.8-dev.27** · [管理中心手动日夜与移动导航](2.8.8-dev27-audit.md) · [界面规范](../architecture/ui-development-contract.md)

**此前开发交付 2.8.8-dev.26** · [鸿蒙读取、学习接续与认知回执](2.8.8-dev26-audit.md) · [升级与恢复](2.8.8-user-upgrade-guide.md)

**此前开发交付 2.8.8-dev.25** · [自主选题接续及处理设置](2.8.8-dev25-audit.md) · [升级与恢复](2.8.8-user-upgrade-guide.md)

**此前开发交付 2.8.8-dev.24** · [跨题换列、终表核验和离线证据](2.8.8-dev24-audit.md) · [升级与恢复](2.8.8-user-upgrade-guide.md)

**此前开发交付 2.8.8-dev.23** · [鸿蒙基础模式与验证记录](2.8.8-dev23-audit.md) · [升级与恢复](2.8.8-user-upgrade-guide.md)

**此前开发交付 2.8.8-dev.22** · [处理预览、逐步核验与取消](2.8.8-dev22-audit.md) · [安装与回退](2.8.8-user-upgrade-guide.md)。尚未发行。

**此前开发交付 2.8.8-dev.21** · [只读资料、用量诊断与生活流](2.8.8-dev21-audit.md) · [安装与回退](2.8.8-user-upgrade-guide.md)。尚未正式发行。

**此前开发交付 2.8.8-dev.20** · [受限学习、处理步骤与回执](2.8.8-dev20-audit.md) · [安装与回退](2.8.8-user-upgrade-guide.md)。尚未正式发行。

**此前开发交付 2.8.8-dev.19** · [独处立题、跨日留念与反思核验](2.8.8-dev19-audit.md) · [升级与回退](2.8.8-user-upgrade-guide.md)。尚未发行。

**此前开发交付 2.8.8-dev.18（文档接续）** · [文档重整与交付记录](2.8.8-dev18-docs-audit.md) · [短期开发实施方案](../development-plan.md) · [版本台账](../version-ledger.md) · [版本概要](../ROADMAP.md)。本索引是交付、基线与历史证据档案；后续任务以上述现行方案与台账为准。版本号未变，尚未正式发行。

**此前生产开发交付 2.8.8-dev.18** · [同轮学习、通用能力与用量复审](2.8.8-dev18-audit.md)。已接通新好奇立题、主体引用与宿主部分用量读回；该审计中的下一步是历史建议，现行任务已重新整理。

以下批次的状态与建议均保留在各自交付时点，不能代替现行版本台账。

**此前开发交付 2.8.8-dev.17** · [学习回执完整性和审计诊断](2.8.8-dev17-audit.md) · [下一批任务](2.8.8-dev17-audit.md#后续计划)。基于已核对的 dev.16 正式交付树。优先处理同轮学习与长期想法结算冲突，再推进自主选题、连续想法及统一认知。尚未正式发行。

**2.8.8-dev.16** · [想法后续、认知自维护和跨题实作](2.8.8-dev16-audit.md) · [后续计划](2.8.8-dev16-audit.md#后续计划)。下一步优先核对日常实作、修订质量和长期反思。鸿蒙真机并行，尚未正式发行。

**2.8.8-dev.15** · [管理主题、认知容量与运行证据](2.8.8-dev15-audit.md) · [后续计划](2.8.8-dev15-audit.md#后续计划)。基于已核对的 dev.14 正式交付树，鸿蒙实机仍待验收，尚未正式发行。

**2.8.8-dev.14** · [鸿蒙启动、学习决定与反思证据](2.8.8-dev14-audit.md) · [后续计划](2.8.8-dev14-audit.md#后续计划)。基于上传的 dev.13，尚未正式发行。

**2.8.8-dev.13** · [参考图课题试练、鸿蒙锁交接与左栏分组](2.8.8-dev13-audit.md) · [后续计划](2.8.8-dev13-audit.md#后续计划)。基于 dev.12 的增量，尚未正式发行。

**2.8.8-dev.12** · [共享资料运行权与鸿蒙锁交接](2.8.8-dev12-audit.md) · [后续计划](2.8.8-dev12-audit.md#后续计划)。基于 dev.11 增量交付，尚未正式发行。

**2.8.8-dev.11** · [视频归题、当轮练习和表情素材](2.8.8-dev11-audit.md) · [后续计划](2.8.8-dev11-audit.md#后续建议计划)。基于 dev.10 增量交付，尚未正式发行。

**2.8.8-dev.10** · [无名画面联想、自主练习和生活流](2.8.8-dev10-audit.md) · [后续建议计划](2.8.8-dev10-audit.md#后续建议计划)。基于上传的 dev.9 源码，鸿蒙独立验收，尚未发行。

**2.8.8-dev.9** · [生活节奏、生活流与常用导航](2.8.8-dev9-audit.md) · [后续建议计划](2.8.8-dev9-audit.md#后续建议计划)。基于上一正式 dev.8 交付树，鸿蒙继续独立测试，尚未发行。

**2.8.8-dev.8** · [自主练习、认知纠错与长期记忆回执](2.8.8-dev8-audit.md) · [后续建议计划](2.8.8-dev8-audit.md#后续建议计划)。基于上传的 dev.7 源码，鸿蒙继续独立测试，尚未发行。

**此前开发交付 2.8.8-dev.7** · [鸿蒙体验包和开发版转正式版验收](2.8.8-dev7-audit.md) · [安装与升级指南](2.8.8-user-upgrade-guide.md#鸿蒙-dshm-测试版安装及转正式版)。尚未正式发行。

**此前开发交付 2.8.8-dev.6** · [自主选题、参考图观察、认知与鸿蒙通信](2.8.8-dev6-audit.md) · [后续建议计划](2.8.8-dev6-audit.md#后续建议计划)。基于维护者上传的 dev.5 接续源码，增量交付，尚未发行。

> 现行发行规则：取消手工 releaseReady 状态开关。以下历史记录中的状态仅供追溯，验收按实际结果记录，Tag 与 CI 自动检查照常执行。

**此前开发交付 2.8.8-dev.5** · [鸿蒙运行链路、学习观察与日志验证](2.8.8-dev5-audit.md) · [后续建议计划](2.8.8-dev5-audit.md#后续建议计划)。基于维护者上传的 dev.4 源码，尚未发行。

**此前正式增量交付（2.8.8-dev.5 接续）** · [鸿蒙、镜像、UI 与技能闭环阶段审计](2.8.8-dev5-followup-audit.md)。基于维护者上传的 dev.5 源码，补丁交付，不升版。

**此前工作区接续记录（已并入本次交付）** · [鸿蒙、镜像与简单 UI 接续审计](2.8.8-dev5-followup-audit.md)。

**此前开发交付 2.8.8-dev.4** · [学习设置与鸿蒙原生 B站接入](2.8.8-dev4-audit.md) · [后续建议计划](2.8.8-dev4-audit.md#后续建议计划)。尚未发行。

**此前开发交付 2.8.8-dev.2** · [专心学习、跨帧纠错、管理中心外观持久化](2.8.8-dev2-audit.md) · [后续建议计划](2.8.8-dev2-audit.md#后续建议计划)。基于 dev.1 的增量开发交付，尚未发行。

**此前开发交付 2.8.8-dev.1** · [交付及后续计划](2.8.8-dev1-audit.md) · [版本说明](RELEASE_NOTES_v2.8.8.md) · [安装与升级](2.8.8-user-upgrade-guide.md)。2.8.7 正式版为 #34 热修；旧 2.8.7 开发候选资料仅用于追溯已转入 2.8.8 的功能。

**此前开发交付 2.8.7-dev.35** · [管理中心、单主体纠错和方法分渠道授权](2.8.7-dev35-audit.md) · [后续建议计划](2.8.7-dev35-audit.md#后续建议计划)。基于上传的 dev.34，未发行。稳定线优先处理 [#34](issue-34-backup.md)。

**此前开发交付 2.8.7-dev.34** · [无名形象、技能调用和课题页](2.8.7-dev34-audit.md)，基于 dev.33，尚未发行。[设计及后续建议计划](../architecture/2.8.7-skill-expression.md#后续建议计划)。

**此前开发交付 2.8.7-dev.33** · [自主学习、形象与文化线索、表情收集和选用](2.8.7-dev33-audit.md)。基于 dev.32，尚未发行。详见[重构设计和后续建议计划](../architecture/2.8.7-natural-life.md)。

**此前开发交付 2.8.7-dev.32** · [主会话原图回读、课题清理恢复与诊断](2.8.7-dev32-audit.md)。基于 dev.31，[后续建议计划](2.8.7-dev32-audit.md#后续建议计划)随补丁存档，尚未发行。

**此前开发交付 2.8.7-dev.31** · [主会话附图、学习设置与课题清理](2.8.7-dev31-audit.md)。基于 dev.30，尚未发行。

**此前开发交付 2.8.7-dev.30** · [自主组合工具、课题补图与验收计划](2.8.7-dev30-audit.md)。基于 dev.29，尚未发行。

**此前开发交付 2.8.7-dev.29** · [轻量导览与版本亮点](2.8.7-dev29-audit.md)。基于 dev.28，尚未发行。

**此前开发交付 2.8.7-dev.28** · [想法接续、学习、认知与交流记忆](2.8.7-dev28-audit.md)。基于 dev.27，尚未发行。

**此前开发交付 2.8.7-dev.27** · [自主技能学习命名、首次教程与诊断导出](2.8.7-dev27-audit.md)。基于 dev.26，尚未发行。

**此前开发交付 2.8.7-dev.26** · [意愿、想法接续与管理中心兼容](2.8.7-dev26-audit.md)。基于 dev.25，尚未发行。

**此前开发交付 2.8.7-dev.25** · [首页与生活节奏升级引导](2.8.7-dev25-audit.md)。基于 dev.24，尚未发行。

**此前开发交付 2.8.7-dev.24** · [自主创作、远程视觉与日志追踪](2.8.7-dev24-audit.md)。基于 dev.23，待实机与完整回归，未发行。

**此前开发交付 2.8.7-dev.23** · [主会话参考、想法归并与自主生活审计](2.8.7-dev23-audit.md)。基于 dev.22，待实机与完整回归，未发行。

**此前开发交付 2.8.7-dev.22** · [认知页、跨视频证据和飞书反馈](2.8.7-dev22-audit.md)。基于上传的 dev.21，未发行。

**此前开发交付 2.8.7-dev.21** · [认知与学习闭环、生活流及移动兼容审计](2.8.7-dev21-audit.md)。基于维护者上传的 dev.20 源码，未发行。

**此前开发交付 2.8.7-dev.19** · [统一认知、表达素材与自主想法](../architecture/2.8.7-workbench.md#统一认知表达素材与自主想法)。基于 dev.18，未发行。

**此前正式开发交付 2.8.7-dev.18** · [自主立题、多角色档案与复盘](../architecture/2.8.7-workbench.md#自主立题与多角色档案)。基于本次上传的 dev.17，未发行。

**此前正式开发交付 2.8.7-dev.17** · [角色再认、主体局部与新视频复练](../architecture/2.8.7-workbench.md#角色再认与新视频验证)。未发行，待实机验收。

**此前正式开发交付 2.8.7-dev.16** · [主会话动态、角色多视角与看图复练](../architecture/2.8.7-workbench.md#即时取材与角色复练)。待真实模型、跨日与宿主验收，未发行。

**此前正式开发交付 2.8.7-dev.15** · [主会话建议、角色档案和作品续作](../architecture/2.8.7-workbench.md#主会话长期素材和角色认知)。下一步验证跨日学习、单格取图与跨作品识别。未发行，releaseReady:false。

**此前正式开发交付 2.8.7-dev.14** · [兴趣、取材与复练](../architecture/2.8.7-workbench.md#兴趣与练习证据) · [首次使用](2.8.7-user-upgrade-guide.md#给鱼鱼一个能反复验证的问题)，releaseReady:false。

**此前正式开发交付 2.8.7-dev.13** · [管理中心与鱼鱼的技能](2.8.7-development-scope.md#管理中心与自由工作台) · [操作说明](2.8.7-user-upgrade-guide.md#从管理中心进入工作台)。未发行，releaseReady:false。

**此前正式开发交付 2.8.7-dev.12** · [多课题自主学习与只读取材](../architecture/2.8.7-workbench.md) · [使用与升级](../release/2.8.7-user-upgrade-guide.md)。开发交付，真实长期表现和正式发行待验收，releaseReady:false。

**此前正式开发交付 2.8.7-dev.11** · [非社交生活感受入账修复](2.8.7-development-scope.md#非社交生活感受入账修复) · [升级与验收](2.8.7-user-upgrade-guide.md)。开发交付，非发行，releaseReady:false。

**前次正式开发交付 2.8.7-dev.10** · [工作台历史检索与逐项对照](2.8.7-development-scope.md#工作台历史检索与逐项对照) · [用户指南](2.8.7-user-upgrade-guide.md) · [发布验收](2.8.7-release-checklist.md)。尚未发行，releaseReady:false。

**此前正式开发交付 2.8.7-dev.9** · [生活节奏与作品对照](2.8.7-development-scope.md#生活节奏与作品对照正式开发交付) · [升级说明](2.8.7-user-upgrade-guide.md) · [待验收](2.8.7-release-checklist.md)。已包含上次记忆容量降负检查点。尚未签认发行，releaseReady:false。

### 之前的交付与检查点

**此前正式开发交付 2.8.7-dev.8** · [本地工作台与跨题练习](../architecture/2.8.7-workbench.md) · [版本亮点](RELEASE_NOTES_v2.8.7.md) · [使用与升级](2.8.7-user-upgrade-guide.md) · [开发总账](2.8.7-development-scope.md#恢复文档与本地生活可靠性正式开发交付) · [验收清单](2.8.7-release-checklist.md)

本次交付恢复面向普通用户的战略转向、体验入口、容量变化和待完成清单；在原工作台权限及模型路线上修复私稿撤权与故障识别，跨日续作、想法与感受关联、大容量合成验证通过。下一阶段优先实机跨日自然度、真实送达、低内存及长时运行，再扩展独立作品管理与外部反馈。独立 DSH 桌宠插件与新平台仍在规划。正式发行仍待签认，releaseReady:false。

**前序检查点（已并入 dev.9）：** [记忆容量与派生向量降负](2.8.7-development-scope.md#记忆容量与派生向量降负检查点)。保持 dev.8 和正式基线不变；核验原生产容量、同一逻辑快照体积、备份恢复及 32000 派生向量。真实低内存、跨日自然度、宿主和发行验收仍开放。

## 历史记录

以下“当前”“下一步”等表述保留各自交付时的语境。新进展以顶部链接和总账末节为准。

**当前开发交付（2.8.7-dev.6，非发行）：** [本地安静生活与新发展方向](2.8.7-development-scope.md#本地安静生活与新发展方向正式开发交付) · 本地独处与主动联系分别准入，原独立模型路径、回执与资源复用；全部前序实机及发布门禁保留。

**当前正式开发交付（2.8.7-dev.5，非发行）** [自主生活真实经历闭环与今日预约管理](2.8.7-development-scope.md#自主生活真实经历闭环与今日预约管理正式开发交付)。累计前两检查点及原分支已核验经历的自愿重选，双基线可选择；实际自然度、宿主图片展示、Chromium 及整版发行门禁仍待验收。

**当前批量开发检查点（2.8.7-dev.5，非发行）** [阶段四续批：真实经历深化与今日预约重置](2.8.7-development-scope.md#阶段四续批真实经历深化与今日预约重置检查点)。原真实经历进入自主深入独处；两项重置独立、保留实际调用及冷却。当前实机、真实 Chromium 与自然度仍待验收。

**当前批量开发检查点（2.8.7-dev.5，非发行）** [阶段四首批：历史回忆与主 Session 图片交付](2.8.7-development-scope.md#阶段四首批历史回忆与主-session-图片交付检查点)。阶段三自然度验收与第四阶段工程并行、独立验收；主 Session 图片使用 DSH 已有显示与交付能力，实机仍待确认。

**当前正式开发修复（2.8.7-dev.5，非发行）** [独立生活真实经历感受与印记](2.8.7-development-scope.md#独立生活真实经历感受与印记正式开发交付)：原新观察及已核验行动凭据接入同轮已有经历自由意愿与终点思考，独立于下一动作菜单，自愿情绪/长期想法及原权限保持；真实自然度未签认，releaseReady:false。

**当前正式开发交付（2.8.7-dev.5，非发行）** [内在生活与真实经历接续](2.8.7-development-scope.md#内在生活与真实经历接续正式开发交付)：累计前序已验证检查点的全部功能；真实自然度仍待自然使用观察，不要求专门运行，不必逐个应用检查点，releaseReady:false。

**当前增量修复（2.8.7-dev.5，非发行）** [生活流长期想法事件化](2.8.7-development-scope.md#生活流长期想法事件化增量修复)。维护者已确认应用前序正式交付；本次取消常驻轨道，原关系和账本保留，真实视觉待复核。releaseReady:false。

**当前现场界面修复（2.8.7-dev.5，非发行）** [生活流当前时段聚焦与关联减负](2.8.7-development-scope.md#生活流当前时段聚焦与关联减负开发修复)。默认关系收敛、历史按需查看；真实视觉及整版实机门禁仍待。releaseReady:false。

**当前正式开发交付（2.8.7-dev.5，待实机，非发行）**  [自主关注、选片与回忆](../architecture/2.8.7-life-free-thinking.md#14-自主关注选片与回忆)。累计生活流交互和长期关注接续。选片统计退出固定席位和新契机，保留原始证据、主人建议及已有探索。普通 Life 与续章共用活体想法和低敏回忆。兴趣页面完整重构、跨日观察和发行验证仍待完成。releaseReady:false。

> **当前正式开发交付（非发行，待实机）：** [全局相关性与既有联想关系](2.8.7-development-scope.md#全局相关性与真实联想记忆回忆正式开发交付) · 真实记忆簇共享顶层预算、显式回忆不按类别占位；首次普通主人浅层请求可自愿使用至多一次新增规划调用。
**上一检查点（已累计进入本次 Delivery）：** [关联式视频经历回忆检查点](2.8.7-development-scope.md#关联式视频经历回忆检查点)。该检查点未前移当时正式基线，现已累计进入本次交付；主人普通、精确及结构化视频经历在原上下文预算内同源关联，原模型自然理解。

**当前正式开发交付 · 自主生活连续性与分镜布局阶段性修正（待实机，非发行）：** [设计](../architecture/2.8.7-life-free-thinking.md#11-阶段性修正菜单前的真实生活连续性与分镜布局) · [回归与交付基线](2.8.7-development-scope.md#自主生活连续性与分镜布局阶段性修正正式开发交付)。不增强制行为、模型轮次、额度、权限或核验宽松度；原阶段二接续保持。releaseReady:false。

**前序正式开发交付 · 阶段二（待实机，非发行）：** [Life 自主连续自由思考](../architecture/2.8.7-life-free-thinking.md)。同一 Life Planner 内显式 next 接续，原资源和权限内自主继续、深入、生活选择或结束；无新增调度、工具或额度。明确 think 可在原正常唤醒跨进程接续，原已核验行为反馈与休息/技术暂停分别结算。见 [本轮交付与日志审计](2.8.7-development-scope.md#跨正常唤醒自主接续与真实经历反馈阶段二正式开发交付待实机)。

**当前正式开发交付（待安装验收，非发行）：** [自由意愿长期想法、生活流关系分层及真实日志审计](2.8.7-development-scope.md#自由意愿长期想法生活流关系分层及真实日志审计正式开发交付)。累计两次已核验检查点；真实历史关联、SQLite 快照和读取子项验收，最新语义协议、实际页面、私信分页、模型恢复与其他发行门禁待。releaseReady:false。

**已纳入本轮正式交付的认知检查点：** [自由意愿下的长期想法与双向形成](2.8.7-development-scope.md#自由意愿下的长期想法与双向形成检查点)，不推进正式交付基线，releaseReady:false。

**前一正式开发交付（待安装验收）：** [自然想法分支、长期动机与主动放下](2.8.7-development-scope.md#自然想法分支长期动机与主动放下正式开发交付)。两种想法去留独立，按真实新上传 Tree 继续，不宣布正式发行。

**前一正式开发交付（待安装验收）** [真实主人表达与宿主实例收口](2.8.7-development-scope.md#真实主人表达与宿主实例收口正式开发交付)。累计想法脉络 P0 和主 Session 精确表达回执；维护者确认上传源码树与前序检查点分别为两条真实补丁基线。有限实例阻塞修正获批准；releaseReady:false，非正式发行。

**前序收口检查点（已纳入本轮累计交付）** [版本收口审计与真实想法脉络](2.8.7-development-scope.md#版本收口审计与真实想法脉络检查点)。维护者批准两项 P0 修复及容量冻结；638 项直接回归通过，实机和 CI 未验收。releaseReady:false。下列为历史真实记录。

**前序正式开发交付（历史）** [生活流关联原行为记录](2.8.7-development-scope.md#生活流关联原行为记录正式开发交付)。累计方向键、具体行为内容和原生入选与观察直连。releaseReady:false。

**前一次正式开发交付（维护者确认已应用）** [生活流连续滑动](2.8.7-development-scope.md#生活流连续滑动正式开发交付基线)。它是当时的正式累计补丁应用起点；本轮以维护者新确认的完整源码树为准。

**前次正式开发交付（历史）** [生活流想法脉络](2.8.7-development-scope.md#生活流想法脉络正式开发交付)。

**前次正式开发交付（历史）：** [意愿优先与生活流重构](2.8.7-development-scope.md#意愿优先与生活流重构正式开发交付)。releaseReady:false；包含两次检查点累计成果。

**已纳入本次交付的最新检查点：** [生活流即时想法与候选无关意愿](2.8.7-development-scope.md#生活流即时想法与候选无关意愿检查点)。

**已纳入本次交付的前一检查点：** [意愿优先与即时想法可见](2.8.7-development-scope.md#意愿优先与即时想法可见检查点)。继承前次正式交付树；真实安装验收和 UI 浏览器截图仍待完成。

**前次正式开发交付（历史）：** [自主生活审计缺陷与行动连续性](2.8.7-development-scope.md#自主生活审计缺陷与行动连续性正式开发交付)。本轮以维护者明确指定的上传源码为准，不推定未提供的历史实际 HEAD；releaseReady:false。

**本次累计纳入的前一开发检查点（历史）：** [自主生活意愿出口与即时念头回执](2.8.7-development-scope.md#自主生活意愿出口与即时念头回执检查点)。

**上次已记录的累计开发交付（历史）：** [自主生活语境与真实回忆正式累计开发交付](2.8.7-development-scope.md#自主生活语境与真实回忆正式累计开发交付) · [实机验证清单](2.8.7-development-scope.md#实机验证清单可从本次交付开始)。

**最近已累计纳入的开发检查点：** [主人交流材料与真实回忆投递核对](2.8.7-development-scope.md#主人交流材料与真实回忆投递核对)。

**已累计纳入的前一开发检查点：** [续章及本地独处实际材料覆盖诊断](2.8.7-development-scope.md#续章及本地独处实际材料覆盖诊断)。

**已累计纳入的较早开发检查点：** [最新源码恢复审计与开放式内心语境](2.8.7-development-scope.md#最新源码恢复审计与开放式内心语境)。

**已纳入本次正式交付的检查点：** [主动深层回忆与补看的准确活体连续性](2.8.7-development-scope.md#主动深层回忆与补看的准确活体连续性)。

**已纳入本次正式交付的前一检查点：** [活体感受的准确读写连续性](2.8.7-development-scope.md#活体感受的准确读写连续性)。

**历史开发检查点：** [自主生活中的活体反思与认识接续](2.8.7-development-scope.md#自主生活中的活体反思与认识接续)。

[上次已认可正式开发交付](2.8.7-development-scope.md#统一生活状态投影正式开发交付) 累计包含自主认识、历史感受及深层回忆准确连续性、结构化当前状态与 Voice 同源去重。尚未正式发行；[上一正式开发交付](2.8.7-development-scope.md#自主想法与自然行动正式开发交付)。

**历史检查点：** [恢复源码审计与主人经历统一活体凭据](2.8.7-development-scope.md#恢复源码审计与主人经历统一活体凭据)。

**恢复开发当前进展：** [正式开发累计交付：私信接收与经历连续性、自愿思考恢复](2.8.7-development-scope.md#正式开发累计交付私信接收与经历连续性自愿思考恢复)；[完整会话列表持久续页与接收并行核对](2.8.7-development-scope.md#恢复开发完整会话列表持久续页与接收并行核对)；[私信历史缺口持久续页与覆盖核对](2.8.7-development-scope.md#恢复开发私信历史缺口持久续页与覆盖核对)；[自愿深入思考与模型健康独立结算](2.8.7-development-scope.md#恢复开发自愿深入思考与模型健康独立结算)；[上次私信恢复](2.8.7-development-scope.md#恢复开发私信列表完整性待扫结算与历史页适配)已由维护者明确认可为正式交付基线。

**Issue #32 专项检查点：** [§7.157 独立记忆 YAML 重复解析收口](2.8.7-development-scope.md#7157-issue-32-独立记忆-yaml-重复解析收口) · [§7.156 宿主 Cordis YAML 标签兼容](2.8.7-development-scope.md#7156-issue-32-宿主-cordis-yaml-标签兼容) · [§7.155 观察热路径降负与实机验收边界](2.8.7-development-scope.md#7155-issue-32-主-session-事件观察热路径降负)。

> **现行开发周期：2.8.7-dev.5（releaseReady:false）** · [安装基线复核与自我想法架构总览](2.8.7-development-scope.md#安装基线复核与自我想法架构总览) · [普通生活话题回忆与续章隔离收口](2.8.7-development-scope.md#普通生活话题回忆与续章隔离收口) · [主人跨渠道上下文活体校验与开发规范归位](2.8.7-development-scope.md#主人跨渠道上下文活体校验与开发规范归位) · [自主公开探索的模型故障恢复与后续任务](2.8.7-development-scope.md#自主公开探索的模型故障恢复与后续任务) · [自主想法与模型故障诊断](2.8.7-development-scope.md#自主保留想法参与公开主题选择与模型故障证据补齐) · [§7.184 主人私信当前话题相关的低敏经历回忆](2.8.7-development-scope.md#7184-主人私信当前话题相关的低敏经历回忆) · [§7.183 普通 Life 续章与主人私信首轮的低敏经历接续](2.8.7-development-scope.md#7183-普通-life-续章与主人私信首轮的低敏经历接续) · [§7.182 公开评论经历接续与自愿留存边界](2.8.7-development-scope.md#7182-公开评论经历接续与自愿留存边界) · [§7.181 自主想法统一输出契约与主人社交考虑凭据](2.8.7-development-scope.md#7181-自主想法统一输出契约与主人社交考虑凭据) · [§7.180 主人自然话题回忆与活体经历凭据](2.8.7-development-scope.md#7180-主人自然话题回忆与活体经历凭据) · [§7.179 普通 Life 上下文隔离与想法非消费式接续](2.8.7-development-scope.md#7179-普通-life-上下文隔离与想法非消费式接续) · [§7.178 普通 Life 主人记忆连续性与即时想法跨轮接续](2.8.7-development-scope.md#7178-普通-life-主人记忆连续性与即时想法跨轮接续) · [§7.177 CP8 生活连续性与 AI 上下文治理第一轮盘点](2.8.7-development-scope.md#7177-cp8-生活连续性与-ai-上下文治理第一轮盘点) · [§7.176 自主想法可选侧车与主决策字段契约消歧](2.8.7-development-scope.md#7176-自主想法可选侧车与主决策字段契约消歧) · [§7.175 首页探索失败的运行版本核对与分阶段诊断](2.8.7-development-scope.md#7175-首页探索失败的运行版本核对与分阶段诊断) · [§7.174 自然生活连续性与精确读取结算](2.8.7-development-scope.md#7174-自然生活连续性与精确读取结算) · [§7.173 自主独处与进一步私域思考解耦](2.8.7-development-scope.md#7173-自主独处与进一步私域思考解耦) · [§7.172 自主想法接续评论区及独处格式恢复](2.8.7-development-scope.md#7172-自主想法接续评论区及独处格式恢复) · [§7.171 即时自主想法与生活选择的私域连续性](2.8.7-development-scope.md#7171-即时自主想法与生活选择的私域连续性) · [§7.170 已读公开讨论复访与可信增量发现](2.8.7-development-scope.md#7170-已读公开讨论自主复访与私信全量缺口下可信增量发现) · [§7.167 自主想法生成与真实诊断](2.8.7-development-scope.md#7167-自主想法生成与真实诊断检查点) · [§7.166 主人自然交流与自主感受](2.8.7-development-scope.md#7166-主人自然交流与自主感受连续性) · [§7.164 主人自主联系渠道选择与重新考虑](2.8.7-development-scope.md#7164-主人自主选择联系渠道与目标会话重新考虑维护者批准) · [范围、继承审计和开发台账](2.8.7-development-scope.md) · [§7.151 主观认识与生活连续性](2.8.7-development-scope.md#7151-自主想法真实经历长期认识与未来生活的连续性) · [§7.150 当前模拟状态与跨日想法](2.8.7-development-scope.md#7150-已选独处的当前模拟状态与跨日自主想法接续) · [§7.149 普通生活自愿想法留存](2.8.7-development-scope.md#7149-原自主生活决策内自愿保留想法重建) · [§7.146 自主选择证据连续性](2.8.7-development-scope.md#7146-自主选择证据连续性与自然节奏复核) · [§7.145 自主生活根因审计与平等生活方向](2.8.7-development-scope.md#7145-自主生活根因审计与选择结构恢复) · [专项架构与验收路线](../architecture/2.8.7-life-autonomy-root-audit.md) · [§7.144 已选独处的自主表达回想](2.8.7-development-scope.md#7144-已选独处中的自主表达回想与自愿想法接续) · [§7.143 主 Session 自主表达的精确引用](2.8.7-development-scope.md#7143-主-session-自主表达的精确引用与私域回读阶段性检查点) · [§7.142 社交考虑预算纳入活跃程度方案](2.8.7-development-scope.md#7142-社交考虑预算纳入活跃程度方案重基检查点) · [§7.140 独处、主人交流证据与独立社交考虑预算](2.8.7-development-scope.md#7140-独处主人交流证据与独立社交考虑预算专项检查点)。以下 2.8.6 资料保留本次上传源码中的历史状态（未补写签认）；维护者已报告 npm 正常及官方 DSH 更新成功，不将该报告推定为全部发行渠道或 NEXT 验收。

> **§72 当前实机操作入口（源码仓库开发资料）：** 累计实机验收操作手册（源码仓库 `docs/release/2.8.6-dev22-real-machine-acceptance.md`，不随 npm 分发）。先看 §72 最终验收入口、A–F 历史详细步骤及 §58 社区复验细项；保留 §59 贡献来源审计及已通过证据；现有代码回归不等于实机通过，历史证据保留。

> 正式版源码：2.8.6；实际发行以渠道为准，发布门禁以验收清单为准。

**2.8.6 正式版（发布门禁 releaseReady:false）：** 现行总台账（功能、PR、Issue、继承债务与验收）（源码仓库 `docs/release/2.8.6-current-status.md`，不随 npm 分发） · [无 B站自主交流解耦方案](../architecture/2.8.6-no-platform-autonomous-contact-plan.md) · [已批准收口范围与继承台账](2.8.6-release-scope.md) · [原 20 dev 实施计划](../architecture/2.8.5-life-memory-execution-plan.md) · [开发台账](2.8.5-development-debt.md) · [正式版验收清单](2.8.6-release-checklist.md) · [历史 RC Windows 实机验收操作手册（暂停）](2.8.6-rc-acceptance.md) · [用户升级及救援指南](2.8.6-user-upgrade-guide.md) · [版本说明](RELEASE_NOTES_v2.8.6.md) · [发布命令](2.8.6-publish-commands.md)。

**历史 2.8.5 Hotfix：** [版本说明](RELEASE_NOTES_v2.8.5.md) · [升级指南](2.8.5-user-upgrade-guide.md) · [发布命令](2.8.5-publish-commands.md) · [实施及边界](../architecture/2.8.5-hotfix-instance-lifecycle.md) · [发布清单](2.8.5-release-checklist.md)。[Market 实机验收](2.8.5-market-acceptance.md)。发行状态以实际渠道为准。

**2.8.4 正式版范围：** [版本说明](RELEASE_NOTES_v2.8.4.md) · [升级指南](2.8.4-user-upgrade-guide.md) · [发布清单](2.8.4-release-checklist.md) · [发布命令](2.8.4-publish-commands.md)。

**2.8.3 正式版范围：** [版本功能说明](RELEASE_NOTES_v2.8.3.md) · [使用与升级指南](2.8.3-user-upgrade-guide.md) · [现行架构](../architecture/2.8.3-current-architecture.md)。实际源码版本以 package.json 为准。

**2.8.4 历史发布资料：** [功能/用例验收清单](2.8.4-release-checklist.md) · [维护者发布命令](2.8.4-publish-commands.md)。GitHub、npm 与 DSHMarket 是独立渠道，不以源码版本推定发布完成。

**用户向近期版本亮点与原配图：** [近期版本新功能](../近期版本新功能.md)。

**历史正式版：** [2.8.2 说明](RELEASE_NOTES_v2.8.2.md) · [2.8.2 指南](2.8.2-user-upgrade-guide.md) · [2.8.1 说明](RELEASE_NOTES_v2.8.1.md) · [2.8.1 指南](2.8.1-user-upgrade-guide.md) · [历史发布资料](archive/)。

**历史开发快照：** 本目录的 dev 文档（包括 dev.24）仅记录当时的设计、实现及测试状况，不表示现行范围或发布状态。

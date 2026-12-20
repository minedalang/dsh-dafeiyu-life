# 2.8.3 现行入口

> **现行 §7.160：** 已核验上传树包含 §7.159 双库创建与历史分享修复。本轮使同作用域有界保留想法参与普通 Life、续章及本地联系的私域选择；仅传已选结构化动作，外部自由文字独立准备、扣原额度，保留自主不保存的权利。独处完成与想法是否保存分别显示。真实宿主、长期自然度及全渠道专用入口尚待验收，releaseReady:false。

> **2.8.7-dev.5 恢复后现行审计：** [源码事实、覆盖缺口与实施前设计](2.8.7-dev5-recovery-source-audit.md)。§7.158 恢复检查点调整可选想法提示和心情 UI；§7.159 重建双库创建回执与历史分享精确核验（非正式检查点）；直接措辞隔离仍在，自主想法覆盖与真实宿主验收待推进，releaseReady:false。

现行功能边界见 [2.8.3 当前架构](2.8.3-current-architecture.md) 和 [发布验收](../release/2.8.3-release-checklist.md)。当前采用独立能力配置、V2 大模型迁移与业务备份；互斥模式和整盘冷备份已退出产品范围。下面保留原开发记录/规划，不作为当前实现或发布状态依据。

---

# 当前 2.8.1 开发架构补充 · dev.3b.33.17（2026-11-17）

> 当前源码版本以 `package.json` 为准。最新消息读取架构见 [B站私信与互动通知双哨兵](2.8.1-notification-sentinel-20261117.md)。下方原 `2.7.1-dev.71` 内容是历史快照，不代表当前调度实现。

## 消息发现：两个未读计数哨兵

| 入口 | 发现机制 | 详情读取条件 |
|---|---|---|
| 私信 | `single_unread` 私信未读计数，正常 5 分钟 | 首次安全基线、计数类别增加、30 分钟一致性核对；Life 技术续办与活跃联系人使用定向消息详情，不强制完整列表 |
| 评论回复 / @ / 点赞 | `msgfeed/unread` 互动未读计数，正常 5 分钟 | 对应类别计数增加、首次安全基线、30 分钟一致性核对 |

两个哨兵由 `lib/interaction-scheduler.mjs` 统一调度并错开；计数快照由 `lib/notification-sentinel-state.mjs` 按账号持久化，仅包含计数和时间戳。`lib/bili-read-budget.mjs` 对 `dm-unread`、`social-unread`、私信列表/详情和通知详情统一执行跨进程预算、最小间隔及 `-509` 保护。计数失败不等于零，状态损坏时 fail closed。

dev.13 第十八阶段：主人日常与活跃 HTTP 定向检查均默认 120 秒，旧有效低值仅升级时一次性提升至 120 秒，更慢值保留，之后允许分别设置 60–300 秒。生产尚未接入获准 WebSocket，故本次升级已会使现有 HTTP 主人定向检查降频；推送可用时独立定向检查不派发。普通已确认活跃私信仍按 60 秒基础间隔定向读取，并在无新消息时逐步放缓至 120/180 秒。dev.34 在同一调度器及私信事务内增加已授权主人定向发现（默认开启，初版日常 60 秒、活跃 30 秒；dev.151 新默认 120/30 秒，旧明确配置保留），首次普通基线完成后才调度；不扩大外发权限，不重放旧消息，复用共享读预算及退避。活跃窗口使用原配置；本地 Life 技术续办可以 `continuationOnly` 定向读取联系人快照。主人/Life 主动 `check_notifications` 复用同一哨兵，不绕过预算去读完整通知列表。管理页不再提供评论回复、@ 与普通私信列表的独立轮询间隔；历史配置字段只作兼容。

**实机待验：** Windows 真实账号两个计数接口字段、通知变化到详情读取的闭环、其他设备已读导致计数抵消时的 30 分钟核对，以及持续运行中 `-509` 是否下降。离线测试不能证明平台限流已根治。

---

> **最新视觉运行环境增量（dev.3b.33.11）：** [无需手工 Python 路径的一键修复](2.8.1-dev3b3311-vision-one-click-repair.md)。运行时须先通过普通权限读写与 MCP 依赖验证，仍需 Windows 图片回执实机验收。

> **Windows DSH 图片诊断增量（dev.3b.33.10）：** [独立视觉 Python 与错误分类修复](2.8.1-dev3b3310-vision-python-runtime-hotfix.md)。保留 33.9 Life 资源调度与全部安全围栏；尚无 Windows 真实识图成功证据。

> **最新实施增量（dev.3b.33.9）：** [Life 统一资源调度与自然契机收敛](2.8.1-dev3b339-resource-scheduler-and-natural-life.md)。仅单宿主资源仲裁，原社交发送凭据仍由持久安全层负责。

> **历史快照提醒（2026-11-16）：** 本页题为“当前”的内容只对 `2.7.1-dev.71` 当时有效。当前 `2.8.1-dev.3b.33.11` 的跨渠道 Life、视觉、私信和未验收风险请先读 [现行全系统审计](2.8.1-dev3b338-system-integration-audit.md)；保留原文供追溯，勿以本页直接核实现行配置。

# 历史快照：2.7.1-dev.71（开发预览，未发布）

**dev.71 现行差异：** 修复 Life 持久授权过期后遗留账号级准入锁的问题。新授权在最终发送校验前持久记录 `used`；过期且未消费的批准可安全释放，已消费或旧版缺少消费状态的记录仍要求离线复核。私信、评论、待办回访和视频分享的提前退出/异常路径统一结算证明；不确定平台写入仍由原事件级事务冻结。评论诊断区分模型生成失败与 Life 授权复核，显示准入账本状态；`life-choice-review-required` 不再被模糊归类为自主沉默。旧 dev.70 账本需在关闭所有 DSH、核对平台事务后运行 `tools/life-willingness-offline-recovery.mjs` 一次性复核。详见 [dev.71 授权恢复契约](2.7.1-dev71-life-admission-recovery.md)。

**dev.70 继承行为：** 动态评论读取在平台暂不可用时仅进入有界技术重试，不把第三次核验失败写成发送完成；旧版作废的近期通知有明确恢复逻辑，来源真实不符则禁止发送。主 Life 去掉隐蔽的跨渠道 30 秒、纯好奇探索 6 小时、两份公开额度合计 288 次和主评论审阅 20 次闸门。视频旧轮次主评论仍不能跨轮自动重提，详见 [dev.70 现行契约](2.7.1-dev70-dynamic-verification-and-visible-life-quotas.md)。

**dev.69 现行差异：** 普通评论字符串先标准化到与原 `comment-interact` 发送器一致的正文，再由 `life-willingness` 绑定唯一可发送文本；这修复了非 P6 回复被误判为 `life-social-expression-invalid` 的关键入口。社交只读和视频评论区的不可见次数硬限额已退役；后台社交考虑次数、B站读取分钟/小时预算现在通过管理页设置，原平台风控和写入安全门禁不变。已发送单人 24 小时次数上限属于公开可调的实际发送额度，达到后仅暂缓而不永久消耗通知。视频主评论审阅区分主动延期和技术失败，真实主评论发送仍受本轮入选/证据/权限约束。详情见 [dev.69 统一边界](2.7.1-dev69-social-expression-and-free-quotas.md)。

> **唯一当前入口。** 其他 dev.1–dev.70 文档仅表示各版本当时的设计/变更；不能把当时的“当前”当成 dev.60 的现行事实。2.7.1 RC/Windows/B站 72h 尚未验收。

## 目标、权限与唯一事实源

| 入口 | 现有统一层和职权 | 事实/授权源 | 限制 |
|---|---|---|---|
| 真实私信／评论通知 | `interaction-scheduler` 经可信源过滤，现有 `interaction-batch` 的**一次**模型判断由 Life Voice 直接作 `reply/skip/defer` 和最终表达；DM、Comment 子 Agent 提供上下文/候选能力 | `lib/life-willingness.mjs` 的 `adoptSocialDecision` 仅本地登记模型已给出的结果；`social-send-transaction` 持有每条发送事务 | `adoptSocialDecision` 本身**零 AI 调用**；UID、线程、正文、账号与一次性消息消费不匹配拒发；不改变原技术授权、平台未知回执不盲重试。主 Session／主人专属独立授权仍保留 |
| 视频入选 | Video Agent 搜索、视频详情、字幕等专业感知；真正正向记录仅 `挑中` | `vendor/bilibili-mcp/mcp_server.py` 中 `selected_videos` 和 `seen_observations` 使用真实登录账号 UID 的 SQLite 事务；`seen.md`/日报为旧历史投影 | 旧无 UID 的 Markdown 不授予相遇、点赞、关注或本账号判重。被拒绝的别名不能假冒挑中。每日 50 条限制已退役；每轮目标仍是柔性的 |
| 视频原创主评论 | Video Agent 真正 `挑中` 后，原 MCP 使用同轮实际读取的字幕/详情/评论工具结果，自动向 Life 提交评论机会；Life 在唯一 `life-comment-review` 决定意愿并亲自生成最终正文 | `lib/life-video-action-bridge.mjs` 绑定账号、BV、轮次、正文的一次性授权，Python MCP 原发送技术门禁 | 发送时无第二次 Life 模型判断；平台状态未知必须独立复核；附加 @、附图或同步动态不继承评论授权 |
| 点赞、收藏、关注/取关、文件夹整理 | Video Agent 提交能力和理由；Life 意愿层选择是否愿意 | `life-video-action-bridge` + 原 Python MCP 账号/额度/判重/平台回执 | 理由仍可能是专业 Agent 的未核实概括：需要继续完善同轮已核验的证据包；入选或喜欢不自动授予权限 |
| Life Planner／Episode | 自主考虑何时探索/休息/继续；可信事件才形成 Episode | `autonomous-planner`, `life-opportunities`, `life-action-attribution` 及原 `LifeMemoryGateway` | 不凭日期相同编造因果，不把模型声称的动作算作平台成功；没有新增陌生人无授权私信能力 |
| 主人私信／主 Session／公开动态 | 各自专业入口；复用 Life Voice/统一意愿/技术门禁 | 既有 owner/host/dynamic 事务和主人显式授权 | 本轮没有把这些路径重写成万能调度器；账号身份/私密域不能交叉继承，续聊回执仍需实机验证 |
| 模型调用 | 各原调用入口：Planner、interaction、Video Headless、记忆、反思、Owner 等 | `lib/model-invocation-journal.mjs` 只对**宿主直接模型请求**记录安全元数据、调用场景/耗时/错误类别 | 不新增 AI 请求；**Headless 视频内部模型逐次请求及 Token/价格未覆盖**，不得用宿主日志统计代表全部模型消耗 |

## dev.60 社交错误恢复边界（非另一个 AI 决策器）

- `lib/autonomous-planner.mjs` 的社交快速考虑只有匿名 `consider_social` / `skip`，选择 `consider_social` 仅更新 Life 关注账本，不构成 DM/评论回复收据，也不保证该事件再次触发 Life。真正的收件箱仍由 `lib/interaction-scheduler.mjs` 驱动 `lib/dm-autoreply.mjs`、`lib/comment-interact.mjs`，其独立开关、B站读取预算及网络退避仍有效。
- **dev.68 已移除旧版“每位陌生人 24 小时只考虑两次”的隐藏模型调用限制**；收件仍由独立评论轮询器核验，Life 模型自由选择 `reply/skip/defer`。用户设置中的全局公开发送额度、单人已发送条数上限、授权、平台冷却、未知结果冻结和防重复校验均不变。旧版 `strangerAttempts` 仅供识别旧延期，不再新增计数；只有时间戳能精确证明属于旧限制、且原通知仍在 24 小时窗口内的**未结算**延期才解除。既有历史 `seen=stranger-budget` 不自动补发，无法证明来源的旧延期不被清理。
- `social-continuity/intentions.json` 按账号记录续聊：私信已读但延期的事件需通过此账本恢复，模型 429 不能 `settle('skipped')`。模型异常以原有 `retryPreflight` 最多允许两次有界延期，再以 `failed` 显示需要诊断；Life 明确沉默仍记 `skipped`，平台发送结果未知仍记 `uncertain` 并禁止重发。
- 技术故障退避不被重新读取的 `received` 状态覆盖，诊断显示实际本地延期时间；不增加额外模型审核次数、不更改用户配置或已有写权限。现场 archive 只用于离线分析；没有将账号 ZIP 或私信原文带入发布文件。

## 真实一条社交回复的边界

```mermaid
flowchart TD
  A[已去重且权限允许的真实入站事件] --> B[专业只读感知与上下文]
  B --> C[原有一次模型调用: Life Voice 亲自决定 reply/skip/defer 和完整原文]
  C -->|skip 或 defer| D[原调度器记录沉默/延期, 不调用第二个模型]
  C -->|reply| E[零模型调用: 短时封存账号+UID+线程+各条完整原文]
  E --> F[技术发送权限、额度、跨渠道冷却与逐消息事务]
  F -->|拒绝| G[不发送; 记录拒绝理由]
  F -->|通过| H[逐条消费授权, 向 B站发送]
  H --> I[只读核验回执: 已证实/不确定]
  I --> J[保留去重状态和受控 Life 经历; 不确定绝不自动重发]
```

**不新增模型调用证明**：旧路径合法事件先通过一次 DM/Comment 专业生成；有草稿后再运行一次 Life `decide`。新路径复用原有的一次专业生成，将 prompt 归属改为 Life 本人的联合意愿及表达；`adoptSocialDecision` 只做同步授权数据检验，完全不调用模型。`skip` 仍一次，`reply` 从两次减少到一次。后续模型历史用量可能因其他调度器独立调用而增加，不能简单等同此通道。

## 不可混淆的数据或安全边界

- `seen.md` 和已有日报保留给人类查看；切账号不读取他人的“已看过/已挑中”作为现账号可行动证明。历史无 UID 记录不迁移为可信选片；升级后同账号如需关联旧片，须重新在已认证会话产生当前账号的 `挑中`。
- `duty.md` 原本是用户可改章程。dev.61 生效工具契约永远取插件版，旧家目录文件原样保留；仅显式非权限“自定义偏好”可被安全导入。额度、身份、状态与公开动作的唯一权威是代码和配置。
- 旧 `social-shadow` 额外模型比较在 active 下已退役；历史诊断只读保留。`shadow` 系统干跑仍属独立安全模式，不等同已发送。
- `pick-quota.mjs` 无正式运行依赖，已移除。`cold-state-snapshot.mjs` 已退出运行包；仅源码中保留旧快照兼容维护，未结旧事务的启动保护仍在。
- 失败、未核验、已接受但平台不可读、真实公开可见是**不同状态**，不得互相升格。

## 仍阻止正式 2.7.1 发布

1. 全仓 Node 与 Python 测试需全部逐例归因；这次新的安全契约会有意拒绝旧不封存的社交授权。
2. 像 `index.js` 与管理 UI 这样的大文件仅开始渐进梳理，没有一次性拆完；切勿在同一开发分支中无测试地全面重写。
3. 视频 Agent 用于点赞/收藏/关注的 Life 输入当前仍以专业理由为主，尚未完成逐视频独立核验的多来源证据封装；不能将主观摘要当观看证明。
4. DSH Windows、两账号实机、B站真实只读与获授权低频写入、崩溃重启、平台未知回执、72 小时至 7 天连续生活未验收。参见 `CURRENT-RC-ACCEPTANCE.md`。

## 工程门禁

- `npm run check:video-tool-contract`：校验正式章程、MCP/宿主对唯一“挑中”状态及旧每日选片配额的约束一致。
- `npm run check:life-architecture`：四张可编辑 Mermaid 图和源码锚点存在性检查。
- `npm test`、`npm run test:python`、`node selfcheck.mjs`：回归；本次新增 `.github/workflows/ci.yml` 在 PR 与 main push 上运行完整检查，**在未解决既有失败前 CI 仍将红灯**，不通过跳过来伪造绿色。

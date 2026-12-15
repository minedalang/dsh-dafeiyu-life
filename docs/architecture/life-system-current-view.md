# 大肥鱼 Life 源码全景（自动生成）

> 不要直接编辑此页；修改 `diagrams/life-system-current.mmd` / `diagrams/life-candidates-current.mmd` / `diagrams/life-receipt-memory-current.mmd` / `diagrams/life-universal-episodes-current.mmd` 后运行 `npm run write:life-architecture-view`。架构状态及未实现部分见 [源码审计](./life-system-current.md)。

## 一、系统全景

```mermaid
%% dev.4: 原已核验评论好奇线索的主观问题/时间进入原 Planner；现行节点、优先及事务不变。
%% 2.8.7-dev.4 接续：现有情绪标签与累积正负度分别解释为柔性语义线索，不改变持久状态、衰减或意愿；真正多时间尺度情绪与精确来源契机仍为设计。反思证据仅索引请求别名，原完整维护和首行/隐私语义不变。
%% 2.8.7-dev.4 接续：owner-idle 可从原 Gateway 复用已确认的本人公开评论/回复；模型前后及选中交流派发前重新核验原记忆 ID/内容、账号代际和授权，不注入他人原话或私密材料，不将历史背景伪装成新事件。精确视频事件及原账本不变；情绪、反思完成契机仍待。
%% dev.22 §69：原生 Episode 三类精确写入复用原 Life seal、跨语言执行器、账号/权限/额度与独立回执；梗图绑定真实字节摘要和原文，收藏夹/取关绑定原自主来源及创建/关注证据。旧未知来源不准入，不新增批量动作、模型审批或主 Session/社交裸写工具。
%% 2.8.6 正式版审计：私密经历提取的既有可选 emotion_imprint 示例明确字段，仍由模型独立判断，不补造印记，不改变存储、衰减及遗忘。
%% dev.22 §68：明确新入选回执复用原相遇账本与共享预约，同 BV Episode 得到脱敏相遇快照；原自主关注配置与收藏夹清单预约恢复，未扩展梗图、删除、取关写入凭据或新增职责节点。
%% dev.22 §67：Episode 消费已保存的阅读/挑选软参考与已批准评论 style，复用原公开表达语境；单项/组合内部阻断码沿原脱敏轨迹，原权限、事务、预算及未知冻结不变。
%% dev.22 §53：自主动态沿原小时/评论机会、原 Life 协调及草稿/发布链路；同一公开选材有界摘要及活体复核，分段脱敏诊断，原额度/时钟/权限/未知保护不变。梗库原已审核快照 UTF-8 传输，原容量/候选页不变。
%% dev.22 §44 有限行动及动态结算：主人私信原稿菜单复用原活体来源复核，作者动态保留精确字符串 ID；Python 原暂停/测试隔离守卫在 SQLite 额度预约后再次复核，子进程异常按原生命周期释放；原预约行精确返回，明确未发与未知分别结算，组合未准入子项记录未发，原停止及防重不变。
%% dev.22 §42 经维护者明确批准：公开作者动态列表经共享读预约与匿名 SDK，只返回精确作者的首批公开条目；主人私信本轮已核验目标和原文委托下支持原评论、指定好友私信及已有动态草稿发布，单次 Life 选择可携带原组合上限内不同动作，各子项独立精确凭据、顺序提交和回执，任一非 verified 即停止且原未知不重发；无 B站本地原主人联系许可覆盖真实主 Session 静默来源，不开放平台能力或改变联系节奏。
%% dev.22 §41 检查点：主人私信有限平台行动、记忆及待办写入的实际回执与此前公开读取事实贯通原终端表达、拒绝披露后的隔离表达及事实修订；终端阶段不恢复旧工具菜单或再次接收待办。私密反思只按真实持久化回执中的原证据键关联领悟，未被采用的候选标为已评估而非形成领悟。原作用域、权限、意愿、预算、未知保护和模型轮次不变。
%% dev.22 §40 检查点：主人私信新公开搜索有效入场即清除旧可执行目标，失败仍保留此前真实只读回执；观察详情绑定原实际图像字节与主人轮次，沿既有回忆/发送守卫复核，原图过期、撤权或换轮不交付旧表达；有限平台行动、记忆及待办写入后共用终端表达投影，已取得事实保留，不再展示可操作菜单。原权限、预算、意愿、写入回执及未知保护不变。
%% dev.22 §39 正式交付：生活动态沿原草稿预约、独立平台回查、原 Life 完成回执与后续互动贯通；异步发布仅合并同预约行，保持其他并发草稿/核验与额度记录，原未知不重发；核验绑定当前账号、代际、动态 ID 和原正文。已确认的本人动态仍用于精确评论区定位，必须独立核验平台作者及目标；主人私信原自愿近期活动读取可提供当前账号已确认动态（仅原核验时事实，不保证本轮可见），原权限、读取额度和意愿不变。
%% dev.22 累计交付：主 Session 公开/主人私有视觉反向回忆通过现行宿主回调绑定原选中来源，公开原 Gateway 投影及联想证据保持、私有仅本地原选中片段指纹，不重排、不追加后来的观察；原私密读取许可结算及工具返回前复核。画廊详情与原附件准备复用同轮现有精确图像来源校验，绑定实际图像字节，过期、失效或换号时不返回旧详情或附件描述；宿主已准备的附件不等于送达，不删除宿主已保存文件或撤回已交付内容。无新增工具、模型调用、平台读取、固定行为规则、预算或权限；本地 owner-idle/skip 范围不变。
%% dev.22 多专项续批：带平台主 Session 静默续聊绑定原选择来源；好友主动联系沿原预约/代际/许可/共同经历守卫至实际提交，换号不向新账号结算；主人私信行动后只读事实与真实回执共同供最终表达，不恢复旧菜单；主 Session 深层回忆绑定实际返回片段，原读取结算及返回前活体复核；原预算/权限/意愿/协议保持。
%% dev.22 主人私信公开读取续行：同轮真实搜索/投稿候选及已核验资料快照随原回执保留；选择新作品或资料失败不覆盖原事实，旧回执不恢复旧目标/权限，原预算及写入事务不变。
%% dev.22 主 Session 普通/日期范围/分类浅层回忆：原长期/Gateway 来源凭据复用，原读取许可结算与挂载工具返回前复核；不撤回已交付宿主上下文，深层详情/附件/自动注入仍开放。
%% dev.22 主人私信普通经历/精确 BV：原 Gateway 投影绑定原经历 ID/阶段/内容指纹，聚合继承实际成员；原检索守卫贯至现行回复/提交，旧证据不借新观察，主 Session 等其他入口仍开放。
%% dev.22 主人私信普通长期事实/私人领悟：原选择 ID 与内存指纹复核，经现行互动批处理/原回忆守卫到发送提交；原自主披露、权限、预算、回执不变；聚合经历等仍开放。
%% dev.22 动态新草稿：原公开 clear 经历 ID/有限投影摘要绑定，模型返回及 Node 发布前复核；同 BV 新经历不替代原来源，旧稿兼容不补造；原权限、预算、发送回执与未知冻结不变。
%% dev.22 主动视频分享：原最终链接正文先于 Life 选择，复用一次性 sealedSocial 绑定原收件人/来源/正文；原许可与活体选片守卫贯至 MCP 提交，原事务与未知冻结保持，职责拓扑不变。
%% dev.22 私信逐气泡：原 P6/联系人许可与活体回忆守卫共同贯至 MCP 实际提交；原账户、事务、防重、未知冻结保持，职责拓扑不变。
%% dev.22 主人私信公开工具续批：原有界 Life 读取循环按真实候选提供搜索、资料、讨论、全局观察、作者公开资料与近期行动回执；原权限、视觉租约、作用域及真实经历回执保持；不授予任何平台写入。
%% dev.22 维护者批准 B：同联系人活体私密回忆经原 Life 自主披露及发送前来源守卫；公开语境隔离；原 MCP 回复提交及异步气泡复核保留既有事务。A 有限工具自主 Agent 已获批准，现行统一私信循环接六项公开读取；写入仍待收口；职责拓扑不变。
%% dev.22 已批准主动讨论解耦：阅读仅构成本次临时候选，Life 明确选中一个精确引用才交原评论执行器；旧无选择凭据积压不派发，真实入站独立，原额度/权限/回执不变。
%% dev.22 公开讨论续批：原账号已确认回复账本投影作品/账号/主动讨论聚合进度，真实入站与自主阅读区分；原自动社交许可重验、主动讨论不享入站节奏豁免。原意愿/额度/事务不变。派生 Embedding 文本截断及本地请求规范 Unicode，不改原记忆。
%% dev.22 正式续批：私信部分观察沿原分享决策最小采样回执进入原时间线及同次 Gateway 投影，保持原失败/语音分类；主 Session 原批量核验窗口回调复用主人手账，绑定与原视觉/账号代际及 fresh 检查保持，不改预算、Life 选择、权限或原完整观看判定。
%% dev.22 续批：原分镜部分核验证明进入同次内部回执和原 Episode 独立时间线，完整观看、原汇报、去重、意愿及权限不变；独立补看保留原协调器已准入待补偿引用。
%% dev.22 续批：已准入待补偿观察保留同次引用，清晰证据仍由 Gateway 精确回读；原 Life 自主局部补看独立投影实际窗口与采样，不改意愿、计数、模型上下文、汇报或权限。
%% 本次恢复续批（2.8.6-dev.22）：原同轮普通 Planner 菜单的其他动作类别只读投影到 Episode 续行，不含目标/身份/私密主题/授权；原 stop/skip 暂停语义与下一轮候选复核不变。公开表达复用统一 Life Voice 语义上下文，区分诱导内容与自己的独立意愿；原外发许可、证据、预算、事务及未知冻结不变，不加词表、配额、第二次模型或调度。真实模型与平台验收待。
%% dev.21：原 owner-idle 候选以已接受同日联系后继派生，捕获身份并执行前精确重验；原 unknown 冻结、授权、额度、冷却与回执保持；整体方案可保留其余设置，原配置事务不变。
%% dev.20 后续：整体方案复用原管理配置规划→账号/能力/配置修订与明确授权→persistCfg；预览无写入，无新模式/调度/记忆账本；无平台仅记忆配置，运行职责拓扑不变。
%% dev.20：自定义主人联系最短1分钟、0=不限量；共用原账本保留当前日与未知/部分回执，原授权、时段、冷却、同源防重及架构拓扑不变。整体引导方案仅待评审。
%% dev.19 当前：原生压缩与自动记忆互斥事务，核验原始事件接口，压缩后 Token 回读；精确成功 checkpoint 的原始文本可有界补记，unknown 不重放。以下旧门禁注释为历史。
%% dev.18 实机续修：宿主恢复使用工作区登记原生完整 ID，保留脱敏失败码；新装默认自动向主 Session 汇报，旧关闭保留；首次引导直接选择平台，演练不修改实际能力，原重启门禁不变。
%% dev.18 实时主人原始内容形态核验复用历史 sourceTextDigest；缺失保持 unknown，后续轮正常，非完整压缩结算。
%% dev.18 反馈：已核验主 Session 主人/助手语境；清晰私有通用经历来源投影；本次行为模型失败证据进入原联系验收，非宿主恢复回执。
%% dev.18：联系验收保留具体阻断码/原绑定状态，原注册 Agent ID 核验；历史排除仅未覆盖区间 unknown，压缩保护不变；独立记忆不依赖平台，原自主桥仍依赖 platformReady。
%% dev.17 来源一致性：实时与历史复用原可信主人 principal 判定，委托输入完成范围沿原空来源 unknown，投影复核；真实后续轮正常整理，原压缩保护不变。自动记忆与生活汇报收集/投递独立；quiet-hours 原准入不变。
%% dev.17 实机反馈内部续批：短暂停顿：真实多气泡续步 ID 关联原主人轮，最后气泡完成后起算原停顿；当前和近期同 surface 已核验交换共用原4200字符预算，不增加固定时间/预算。显式本机主动联系验收仅复用 Life 原 owner-idle/skip 候选、原额度/绑定/权限及真实排队事务，不结算其他机会；自动记忆写入独立于可选生活汇报桥。公告镜像成功而官方待核验分别展示；不改变网络或公告权威。好友分享原离线回归继续，真实宿主和自然分享待验。releaseReady:false。
%% dev.17 来源竞态：同绑定真实 surface replace 更新进程内修订，异步正文快照前后复核；陈旧 source-changed，原 append、pending/unknown、不重放及 memory-unsettled 保护不变。
%% dev.17 本次阶段交付：短暂停顿真实当前/上一轮文本精确回读，仅独立私密意愿输入；好友视频分享原核验草稿进入专属意愿；原权限/仲裁不变，fence 未决保留，不是压缩证明。releaseReady:false。
%% dev.17 续批：宿主按需恢复独立默认开；仅原联系已选或到期静默汇报，原注册 Agent 回读、账号绑定授权复核；不改压缩保护。
%% dev.16 阶段交付：原同批精确活体回执在后续 writer 失败出口亦复核；无正面回执仍未决，不提供压缩许可。
%% dev.17 阶段交付：历史替换按 surface 位置核验；原精确指纹回读开放/闭合 queued；原计量绑定确切 Session 对象。未开放后台恢复与主动压缩，releaseReady:false。
%% dev.17：同账号活体 clear 精确回读新闭合 queued 全部指纹，原未决计数精确结算；旧聚合未知不升级，非压缩证明。短暂停顿一次性预约标记原真实合格意愿及事务，顶部五态只读投影；额度不变。releaseReady:false。
%% dev.16 续批：owner 手账以既有 opaque ref 精确同账号关联已核验分享公开标题/BV，不扩展留存或读取私信；同批未决 proposal 在来源关闭前可原锁精确回读活体回执，旧聚合未决/压缩保护不变。
%% dev.16 续批：部分写入失败不抹去其他轮的完整关联回执；原历史分页补齐同轮同step工具call/result最小引用，原文本投影/防重放账本/压缩保护不变。维护者已确认恢复在线补投2条、剩余0；独立联系/短暂停顿/宿主计量待正式交付后实机。releaseReady:false。
%% dev.16 续批：维护者批准经历桥/主动联系/短暂停顿独立授权，原绑定、账号、Life 意愿、额度及未知事务保留；同源 model-input 标记实际主联系候选。原 memory-unsettled 保留写入禁令；同 agent/seq/阈值只读宿主计量不构成结算或压缩许可。真实补投、联系及压缩仍待实机。releaseReady:false。
%% dev.15 实机诊断续批：原主 Session 维护周期独立记录五态及配置变化，原静默投递回执记录真实结算/受阻；轻量目录投影状态与现有开关限制，不新增调度、模型或权限；既有联系准入与同步桥耦合待明确批准解开，架构接线不变。releaseReady:false。
%% dev.14 跨会话续批：已核验全局/局部观察统一非枚举内部回执，原包装保留同次 ID，指定时刻手账与经历共用 ID；缓存不造新经历、画廊失败独立。原回访 scanReady 供执行与无副作用候选预检；普通 Planner 尚未消费，不代表统一模型、持久时间线或发布验收完成。releaseReady:false。
%% dev.14 统一观察续批：社交、Life 与明确选择画面的自主计划复用视觉准入及同视频租约；实际视觉阶段结束释放共享槽，仍跟踪整个结算生命周期。统一全局内部操作 ID 与经历写入、主 Session 原观看记录；fresh 同账号精确回放引用由同一投影函数消费。明确 standard/deep 的计划仅在原视觉证据核验成功后完成，skim 仍是资料读取；真实新观察沿原深层记忆与计划 Episode 结算，缓存不产生新观察。保留原12秒等待、容量、重试、权限与账号保护；独立局部补看全场景回执仍待收口。
%% dev.14 公开观察回放：四处真实观察保存收口至 life-video-gallery.settleVerifiedVideoReplay；现有账号/授权/视觉证明与 fresh 状态核验后保存同次采样的回放并发布原活动回执，先于共享 Episode/手账绑定；分享者关系不决定公开画面回放，非主人分享关闭临时原始失败文字保留，主人诊断独立。既有12小时/容量、模型/平台预算及隐私门禁不变；缓存/失败不生成新回放，保存失败不伪造经历。其他非 Episode 的长期时间线归一仍待设计。
%% dev.14 正式累计交付：原待办与回访持久化实现归入 life-plan-store.mjs，原文件、版本、容量、锁和未决事务保留；无磁盘迁移。技术恢复与自主延期各用原三次边界，未分类历史尝试保守占用两类预算，六小时与七天边界不变。既有 LifeWillingness 同窗回访候选只公开已核验完成数，不混入原请求/私下经历；整窗不行动或选择其他候选不消耗回访预算，不归因某个联系人被拒绝；普通 Planner 与回访全部候选仍未合并为一次模型调用。互动唯一合法 JSON 前置说明兼容，原 ID/权限/回执不变。命令行导出 401 时使用标明年龄的本机聚合采样，保留主人认证与非实时区别。
%% dev.14 计划接续续批：原独立待办回访定时器物理移除，原 Planner 生命周期内单时钟按原两类到期时间串行检查（启动5秒回访、60秒生活检查、原可配置回访间隔），不积压补跑。手动检查及原独立授权/冷却/未知回执冻结保留；尚未将回访合并为同一次候选模型投票。原待办账本新增当前账号 Life 计划视图，候选、未来预约、完成证据和执行读取共用真实计划记录，不复制或迁移历史账本。技术失败独立持久化 retryAt 与计数，自主延期单独计数；兼容旧 nextAt，不猜测历史来源，原总次数上限、六小时等待和七天期限未改。未签认独立技术恢复预算、统一候选决策、存储物理迁移和实机。
%% dev.14 回访结算续批：原 Life 对含回访候选的有效 skip/defer 返回自愿来源，准入/竞争/模型失效与表达失败不冒充自愿延期；原账本登记实际来源和下次检查依据，旧记录无来源不猜测，达到原次数上限只记停止自动回访，不记录为多次主动拒绝。保留原次数、间隔、期限、独立调度及发送/未知事务冻结；技术失败独立恢复策略仍待批准。
%% dev.14 经历驱动交流验收续批：原同联系人真实公开经历的既有有限抽样描述与标题/帧数一同进入已有授权的熟人候选，Life 在决定联系前即可考虑话题；描述为不可信数据而非完整观看、逐帧事实或指令。原执行前经历/权限复核、意愿、预算、冷却及事务不变；决策轨迹只记录 friend-shared-experience 来源类别和既有外发技术失败码，不记录正文。
%% dev.14 待办回访接续：原请求主题、已有成功只读回执数量及现存相关经历在原 Life 意愿判断之前进入同一联系人语境；相关经历为不可信联想资料，不代表完整观看或原请求全部完成。合并候选不传递该私下语境。缺少两类证据时沿原延期结果而不先调用意愿模型；已有证据在选择与表达、实际派发前复核，原表达不进行第二次意愿投票。独立回访调度、历史账本、权限、冷却、发送及未知冻结保持不变。尚未统一 Planner 调度或迁移数据，真实模型及原生评论/@ 接管仍待实机，releaseReady:false。
%% dev.14 意愿语义续批：普通机会不等于承诺；保留 owner 来源与自主接纳区别，私信事实修订沿原上下文路线；不新增调度或外发。
%% dev.14 自然社交续批：已核验的分享视频实际观察、成功写入公开经历后，原 Episode 观察步骤保留精确记忆引用；仅同账号、同分享来源、同联系人、仍有效的公开经历可进入原已有授权的自主联系候选，作为可选话题；执行前重新核验，遗忘、撤权、错人不投影。不新增回访队列、意愿权重、外发许可或模型调用。普通兴趣与明确自主承诺区分，未观看不等于不能观看；旧自主待办及其完成回访保留，不强制汇报。
%% dev.14 三通道能力对等续批：原生同账号通用命令候选请求原双 lane 未读刷新；同账号有效心跳与完整计数写账后按连接交接，不等待新评论或@；逐类业务仍待实机核验，断开或拒绝保留原保护；纯刷新不假设私信发件人。公开分享的可选视频观察/延期按既有同源只读许可（含获准陌生人），不授予私密读取、外发或主人权限。线下夹具通过，真实评论/@ 原生帧和各类交接验收仍阻塞发布。
%% dev.14 视觉连续理解：每张分镜保留经原格号/时间核验的可选摘要，按采样先后归纳变化；现有全局/局部证据整合沿用视频模型无工具文本调用。摘要不替代视觉格、截断不视为完成，Life 意愿与预算不变。 已解析的分镜摘要在原长度上限内保留至分镜交接和简短 Life 决策语境；不生成额外摘要、不改变证据结算。
%% dev.14 社交接续：同轮明确选择的已核验公开视频兴趣（不要求发出回复）进入原公开 Episode；分享链接选择可复用已核验资料。原授权、普通预算、视觉门禁、未知外发冻结不变。诊断调用与预约分开，子只读回执与后续协议失败分开。
%% dev.14 维护者批准旧 DSH Headless 生产执行退役：只允许宿主模型；旧模型同步拒绝，旧 CLI 证明不能授权；视频日报生成及展示退役，保留真实运行诊断/回执、历史归档，Chromium 不变。实际宿主升级与视觉验收仍待完成。
%% dev.14 Headless 退役续批：独立宿主记忆真实路线验证后原 first-start 持久迁移标记，不借旧 CLI 回执；原报告读取意愿账本逐项写入结果及已核验独立字幕/转写来源，精确日入选数来自原 SQLite；只读报告不授权行为，代际/开关失效丢弃，旧兼容及实机门禁保留。
%% dev.14: 开发版宿主模型原文临时诊断（输入与可见输出，非上游协议；开发者完整导出），与脱敏调用归因分离；只读探索唯一目标绑定及限次纠正沿用原模型预算、候选门禁和真实回执，非强制行动。
%% dev.14 自主生活停摆续批（实机验证候选）：普通手动考虑与自动生活复用同一合法公开搜索、Episode 续行菜单及执行路径；专用待办、分享、匿名社交及视频入口继续原范围。普通决策和 Episode 续行按真实候选提供说明，合并重复提示，保留核心人设、模拟状态、休息决定、动作契约、账号、权限、原预算和回执。无新增固定行为、调度器或普通轮次模型调用。12月9日日志五次 skip 尚不能归因到单一因素；同源离线装配及执行回归不等于真实模型行为恢复，releaseReady:false。
%% dev.14 普通 Life 输出字段按实际动作菜单呈现，首页 action-only 由原入口绑定能力，续行使用精确 id；原权限及休息契约不变。
%% dev.14 接收流量续批：相应 lane 已就绪且官方监听接入时，专用浏览器冗余详情及无刷新义务的计数 GET 先于预算取消；原宿主核对、断线补偿和拒绝保护不变。历史拒绝恢复与普通冷却分别诊断。
%% dev.14 接收流量续批：当前账号私信 push 已核验且官方监听接入时，专用后台浏览器 get_sessions 在占用原预算前取消；宿主继续按需发现与补偿。启动/断线恢复原门禁，保留平台拒绝；浏览器响应及限流日志区分来源。
%% dev.14 语义续批：普通生活明确评论/写作/发出前检查不构成浏览观察的前置条件；匿名关注同样区分后续表达。原人设原文与人格预算不变，说明在决策提示中独立提供；不新增行动、权限、固定行为规则或调用次数。真实模型长期停摆仍待验证。
%% dev.14 生活决策预算续批：planner 保持1900/1100原上限与原权重，将短段未用预算返还尚未完整投影的原人格段；情绪读取失败不清空整个角色，原结构化模拟状态按实际模型输入记录状态/有限数值及人格段总长，不保存提示词、历史、私人来源或推断休息原因。核心人设原文、成长阈值、意愿、调度、外发权限不变。
%% dev.14 生活决策场景修复：原统一 Life Voice 按 planner 场景及普通1900/匿名1100原预算组装同一人格、成长与模拟状态，不注入聊天专属表达节奏；按真实菜单提供对应说明，解释 resume_episode 进入后续决策而非自动观看。原执行权限、选择休息、模型路线及调度不变。
%% dev.14 续批：自然 15/200/20、安静 30/160/30，活跃不变，旧配置显式选档迁移；额外私信续想使用原同会话历史与本轮真实回执，公开主题构思复用已开启的公开探索主题，技术拦截记录具体代码，不增加调度、平台读取、模型调用或外发授权。
%% dev.14 社交基础语境修复：原私信详情快照按同账号同 UID 临时合并双向历史，复用原期限及配置；精简模型恢复时间锚点；视频/动态主评论、父评论、邻近回复独立于扩展视频资料投影至首次社交决策。原按需读取、意愿、去重及外发保护不变。
%% dev.14 故障审计修补：已有公开探索主题/已核验标题进入原公开回忆，候选去重后取原四条；私信程序抑制与模型沉默分开，未尝试外发走原有界续办。无新调度、模型、权限、记忆库或架构接线。
%% dev.13 Go/NEXT 恢复续批：维护者批准仅 Go 本机 Linux ARM64 UID=0（宿主 DSH_GO_RUNTIME_ROOT 标识）关闭专用 Chromium 沙箱；安装验证与实际扫码/核验/CDP pipe 使用同一策略，其他宿主不变。升级时已有缓存仅本地自动复验，不额外 pip/apt/下载，通过后原会话按维护节拍恢复，失败 HTTP 备用。NEXT 及无旧 admission 的官方新宿主显式打开时先请求当前根登录（无旧端口/Token 缓存或跳转片段），再由干净引导页等待实际 owner HTML，403 与凭据异常仍拒绝，细分失败原因；rc.5 保留原官方入口。宿主模型可用或已迁移时，旧 Headless 来源能力编辑入口也不可写，不新增模型调用，不改变 Life、账号、平台预算或外发授权。独立媒体回执、完整工具漏斗、旧 CLI 物理退役与 Go/NEXT 实机验收仍待完成。
%% dev.13：旧候选自主核验成功与原生 Episode 同一账本提交，继承原入选时间和 BV；当前一次性评论票据消费后、授予执行 grant 前与旧恢复共用 SQLite 条件结算。原视觉、账号、额度及外发回执不变。
%% dev.13：旧兼容评论恢复最终 want/pass 先由宿主原 SQLite 条件事务结算后才返回；仅旧 pending 恢复，当时原生候选仍只读，账号代际绑定、未知结果不重试、不生成发送回执。
%% dev.13 旧评论恢复接管续批：原生 Episode 一次性原创评论票据由既有环回桥核验并消费后，原 Python 写入包装器在调用发送工具前将同账号同 BV 的现存 pending 状态原子结算为 approved；不创建缺失旧记录、不覆盖终态、不产生发送成功回执，账本写失败不派发。原只读选片/评论回执/意愿状态使用同一 SQLite 读事务；旧表缺失保持未知，现存表读取失败按原不可用/忙碌处理。旧候选进入原生 Life 菜单、跨文件/进程事务原子性及完整 Headless 退役仍待实施；原权限、24 小时旧候选条件、冷却、资源预算及自主意愿不变，releaseReady:false。
%% dev.13：原生探索报告与 Life 反馈区分真实首页发现、旧轮入选接续及来源未知的旧记录；原账本保存首页来源和评论读取条数，历史缺项不回填，视觉仅累计可信采样格数。管理中心「插件状态」按宿主日期手动只读查询原 report 接口的 episodeOnly 视图，不读取旧报告文件，不扩大权限、网络、预算或意愿；旧完整工具漏斗、评论恢复及 CLI 退役仍待续。
%% dev.13：旧整轮报告迁移续批，首页初次发现与补充候选分别在原 LifeOpportunities 的既有 episodeHistory.videos 保留真实快照，旧合并候选不能反推单步来源；原 /api/bili-duty/report 在原主人、同源、账号代际及报告开关内增加独立 episodeReport 只读投影，按宿主本地日统计保留的探索步骤和不同 BV 的回执，不改旧报告文件及 text/exists/file，不作为记忆、工具总量、入选总数、评论回执、外发或完整观看证据。无新增调度、网络或模型调用；管理页面展示、旧工具完整漏斗、评论恢复及 CLI 退役待续。
%% dev.14（维护者批准）：淘汰固定五步和四次续行门禁；资源暂停不关闭原意愿；原期限、预算、授权、去重与历史章节兼容。
%% 历史 dev.13（已批准，dev.14已退役该执行边界）：五步仍为执行段边界；每段末尾有真实新证据可登记唯一可选后继，不以续章深度拒绝；继承原冷却、有效期、已读集合、账号与预算，不自动继续。
%% dev.13：顶层独立视频/作者核验到步骤边界仍登记真实读取，结束状态与实际回执分离；同轮及重新选择已获准的可选续章时复用原父子账本关系和临时 session 迁移（已有子段不覆盖，过期上下文不恢复）。宿主 Life 下一次正常决策可读取原探索账本近时匿名视频步骤摘要，沿用旧反馈窗口和条数，不将步骤计数冒充工具总量、旧 CLI 退出或完整观看；不创建新唤醒、额外模型调用或权限。
%% dev.13：真实视觉观察在步骤边界复用既有可选续章；原生同账号公共视频观察回执接入既有因果桥；不调整步骤预算、权限或自主意愿。
%% dev.13：Life 明确选择观察时复用原账号选片账本；详情核验不入选，账本失败不阻断合法观察，代际失效停止；入选不等于观看或外发。远程视觉文字连接复测使用宿主实际视觉路由，不继承不同视频模型的思考档位。
%% dev.13：宿主模型服务可用时，首次模型目录/文字验证、默认及视频模型保存、分组设置恢复验证使用实际宿主路线；按 Provider/Model/思考深度与已知来源配置指纹保存独立宿主验证回执，来源不可核验时仅当前服务有效。旧已完成引导可保留遗留回执过渡，新安装不能将旧回执当成宿主验证。无宿主 CLI 兼容及旧整轮报告/评论恢复义务尚待收口；不改变 Life 意愿、账号、权限及预算。
%% dev.13：自主与手动首页入口在宿主模型可用时直接读取真实候选并接入原 Life Episode；候选不等于入选或观看；空首页正常结算原启动预算；宿主混合入口使用原 Life 首页/公开主题搜索及续行，不再委派整轮 CLI；无宿主兼容与旧配置门禁仍保留。
%% dev.13 续批：旧整轮仍 Headless；已选 BV 经原临时桥复用宿主单次远程视觉；真实入选先记回执、取消单独统计，不等于观看或评论成功。
%% dev.11 未交付候选：实例独占后启动自动迁移，Node 实际宿主复核，权威不确定冻结业务；已交付 stage2 仍关闭自动新迁移。
%% dev.11 阶段联调续批：原反思调度读取 Gateway 活体来源账号元数据，异账号候选保留待处理；私密证据与认识复核账号、旧无账号独立成批，新候选不重复存摘要；无新增模型或衰减协议，自动新迁移仍关闭。
%% dev.11 续批：主人/好友 private-social 同一可选情绪印记及原衰减、遗忘、私密域；SQLite 权威投影复用完整核验结果，原容量不变，自动发布关闭；通用反思/AI 语义衰减未接。
%% dev.11 最新：实例独占后启动结算 episodic-startup；停机工具只准备候选，实际宿主复核才提交；自动新迁移发布仍关闭；冷快照和诊断尊重唯一权威与隐私。
%% dev.11 续批：Gateway、备份及分盘核验复用 episodic-authority；普通启动仍为 JSON。仅提交定位记录可选择 SQLite；内部日志化切换已隔离验收，自动启动发布及救援入口未接线。
%% dev.11 实施中：新通用经历独立情绪印记由原 Gateway 衰减，普通显式主人回忆共享原预算；生产仍为 JSON，候选 SQLite 不属于现行运行路线。
%% 2.8.6-dev.10（继承 dev.7 合并基线）：继承原记忆开发和 2.8.5 正常卸载释放；主 Session 来源观察随 Bridge 停止，通用经历复用 outbox 串行结算；dev.8 已接显式分类回忆和生产写入；dev.9 待整理完成轮次引用与按需文本投影读取，私信按本批持久受理清理；原私信空闲时段已接主 Session 顺序读取连续内存引用、同一输入预算内跨轮语义整理及同轮防重；批次未完整决定退回单轮，非跨渠道归并；独立自动记忆复用同一时段及原 memory/reflection 路线，不读取 DM 缓冲，非持久结算。 同一可信主人消息可用活体清晰经历原键复算提供同源候选，模型明确确认且再次核验才计重复；不强化、不恢复遗忘、不推定跨渠道同一事件。 本轮同一主人清晰历史候选也供跨消息/渠道后台语义复核，双侧片段、类型与活体再核验，不进好友/公开回忆、不读档案、不强化、非平台身份与持久结算。
%% dev.10 完整代码收口：原主 Session 空闲消费者使用官方固定切面分页及本地最小来源/处理/撤销凭据；未知不重放，原 outbox 补偿；非完整记忆结算或压缩许可；真实 DSH/Windows 待验。以下分批说明是历史。
%% dev.10 收口前一致性：原清晰同源候选复核来源键与已有来源摘要，暂停状态只读报告缺口，Embedding 关闭时保留文本回退；架构接线不变，历史补记协议仍待批准。
%% dev.10 续批：显式分类自主回忆复用可信账号清晰/模糊经历向量和原预算，异步复核、只读与文本回退；未写入的多轮退回单轮机会可在同绑定暂停恢复，空决定复核原投影；非持久结算及跨进程历史重放。
%% dev.10 后台主人整理续批：原清晰通用经历只读向量候选优先，原四条预算、同源优先、真实主人轮次和活体证据复核；非自动合并，普通主动回忆仍待实施。
%% dev.10 向量准备续批：当前可信主人账号清晰/模糊通用经历接原 Embedding 索引，启动同步/重建及写入/阶段变化增量维护；神经回忆场只读真实余弦，异步后复核活体节点与摘要，保留原 trace/遗忘、公开证据及模型候选权限；普通回忆/无平台/AI 归并仍待后续。
%% dev.10 暂停退出补充：已有总开关准入的宿主无工具后台模型流持有本实例取消信号；总开关关闭或实例停止请求取消，实际流结束前保留原在途工作凭据；独立显式回忆/模型测试、主 Session 原生任务、已提交外发及 Headless 回执不强制取消。真实宿主退出警告归属及复验待确认。
%% dev.10 首批：总开关暂停撤销旧监听和在途凭据，同一活体绑定仅恢复未尝试完成轮次引用；未观察区间为缺口，跨重启历史与防复活待实施，非持久结算。
%% dev.10 第二批：主动工具/自动整理共享摘要无关的私密来源身份，原 outbox 与衰减库保留来源元数据；仅现存条目内部核验，非结算、非历史重放门禁。
%% dev.10 实机修复：原主人管理中心当前可信平台账号通用经历显式非强化回忆与最近列表，独立于共享模型检索；自动整理日志分类和实际保存/待补偿/未确认计数，不开放历史重放。神经回忆场复用主人账号通用经历文本匹配，不进入共享向量索引及公开证据连线。
%% 2.8.5-dev.7：绑定主 Session 的原 Bridge 生命周期接入实时宿主事件来源观察；仅最小引用与脱敏进度，无正文、历史、模型调用或持久结算，不接平台成功回执。
%% 2.8.5-dev.6：协调器新增通用经历内部入口 → 同一 Gateway，复用原私密审核、衰减、遗忘、备份；显式分类主 Session 回忆已接通，不进入旧默认回忆/公开反思与兴趣。真实消息和工具生产者待 dev.7/8，统一回忆待 dev.11。
%% 2.8.5-dev.5：主 Session 与主人私信显式语义分类；新未分类 event，稳定事实按准确键/目标修订，历史无类型候选保留旧含义；原存储与授权接线不变。
%% 2.8.5-dev.4：已有私信经历提炼与反思共用 reflection 配置；平台凝练复用原 memory 调度/35 秒预算但选择 reflection；独立检索、无平台凝练保留 memory 与验证，原私密证据、记忆域和事务不变。
%% 2.8.5-dev.3：身份记忆显式分类写入与重要度分离（反思/凝练为 event）；未分类旧入口仍走旧阈值适配。原存储、Life 执行、权限、经历衰减及压缩接线不变。
%% 2.8.5 Hotfix dev.5：正常生产卸载结算成功后释放原所有者租约；失败/超时保锁，真实 Market 待验。
%% 2.8.5 Hotfix dev.4：互动批、通知轮询、主 Session 桥接和视频授权 HTTP 服务终止等待；历史阶段未 seal。
%% 2.8.5 Hotfix dev.2：在途工作与安装回执加入共享实例停止等待；历史阶段未 seal，热交接仍未开放。
%% 2.8.5 Hotfix dev.3：自动 Session 作用域终止等待、周期工作及已审计上游后的 outbox 快照；原业务归属、权限不变，历史阶段未 seal。
%% dev.190：原账本读写容量闭环、合法旧 JSON 恢复；现有意愿、回执、账号、权限与生命周期接线不变。时间线诊断独立降级。
%% dev.186：bili-life 公开互动按当前账号、清晰公开事件与相关性跨联系人回忆；区分当前对象与其他观众，私密、遗忘、权限及外发门禁不变。
%% dev.185：普通来信不按词语设置隐私 guard，公开回忆仅交付公开证据与熟悉线索；移除公开短语/六字重合拒发。可信显式保护场景保留语义审查，缺审查器拒发；账号、读取授权、外发与回执不变。
%% dev.170：必需语义模型实际就绪统一准入；离线历史观看/判重投影不产生新授权，历史待办不进入候选/续行；其余 S02 与回归仍开放。
%% dev.184：原 Life Voice 补充当前绑定账号自身身份，公开联系人身份和公开熟悉度并存；无新增权限、私密读取或调度接线。
%% dev.144：普通及强制主人读取角色视图共用事实投影；完整已授权正文与续页/附件保留，技术回执按需，原授权与 Life 意愿不变。
%% dev.161：已有观察源内优先填充真实不同采样时刻，相似度仅排序；原预算、意愿及证据不变。大型模型迁移只允许新/空目标；取消结算沿用原事务。
%% dev.143：主 Session 视频工具/待办/补看最终模型侧仅交接感知事实；原证据准入与诊断不回流，强制模式保持 Life Voice。
%% dev.140：原生命令 /fishforce 取代 /fiat；前一已结束同主人同账号强制轮次的已核验图片引用仅供新任务范围语义核验，旧许可不继承，原附件与平台门禁不变。
%% dev.139：原 visionEnabled 经管理中心主人同源控制，Node/Python 视频采样及视觉回执核验运行代际；不改变 Life 意愿、历史记忆及语音线路。
%% dev.132：修正主 Session 轮末投影 key 与 kind 一致，无附件轮次返回 null，原工具卡兼容；失败视觉原文仅限原账号限期诊断，成功删除临时原文，不进入记忆和日志导出；管理日志按明确范围打包。真实 DSH 待验。
%% dev.131：原主 Session 分享 image block 经宿主轮次事件只读投影至回复下方，原工具卡保留；会话授权 loader、原意愿/权限/证据/记忆不变，真实宿主待验。
%% dev.128：插件状态页只读采样/状态投影，原日志与 Life 调度、权限、证据保持。
%% dev.127：单格结构化分镜复用原提示、预算和核验；失败补齐既有推理回执；设置卡完整匹配旧值，统一反馈布局。原主体/意愿/权限/记忆/调度不变。
%% dev.126：失败原文独立限期诊断（只读主人、本账号、原轨迹引用）；原证据/记忆不变。共享运行时自动/仅 CPU 持久设置，重启生效；行动树与时间线统一对账。
%% dev.125：本地语义与视觉共享固定 GPU/CPU 运行时准备，独立推理进程；原权重/索引、Life 意愿/权限/证据/记忆/调度不变，真实并存待验。
%% dev.124：无平台账号的本地主 Session 两种身份记忆回忆复用原 Life 意愿；已验证独立记忆模型与原 owner-memory 调度，无平台权限，拒绝/延期不读取。
%% dev.123：内置视觉原图与生产复用 GPU 优先租约；启动失败确认退出后 CPU 回退，原意愿、证据、权限与记忆接线不变。
%% dev.122：公开表达仅最小熟悉度；受保护普通批次及可信评论使用独立语义审查，原意愿/授权不变。
%% dev.120：既有隐私 guard 贯穿批处理、Voice 和最终真实外发格式；原工具及授权不变。
%% dev.119：原主 Session JSON 嵌套无效值拒绝；社交上下文最终 persona 后复核原账号/代际/角色。
%% dev.118：原注册路由不变；数字目标严格保留、无效结果失败、私密回执与角色表达分离。
%% dev.117：主 Session 私密读取清单缺失注册时 fail closed；主人手动写工具清单完整覆盖原授权入口；反思与经历 outbox 使用跨进程锁和稳定幂等回执。
%% dev.111：原主人自愿缓存图片通过无损 JSON 附件描述和宿主 image block；准备成功不代表客户端显示，原权限、证据、意愿、遗忘不变。
%% dev.110：原补看作用域延续至视觉 MCP 实际请求；受信宿主错误阶段脱敏，不改变 Life 意愿、记忆准入或遗忘。
%% dev.109：主 Session 原精确意愿领取前规范化宿主空回忆参数，原 Gateway、意愿、账号/隐私、遗忘不变；神经搜索默认三维命中。
%% dev.107：原 Planner 首轮与深层回忆/补看续步共用共享循环；原待办版本在持久领取锁内复核，失败回执不覆盖新版本。
%% dev.106：反思首轮、注册回忆及续步由共享循环驱动；普通活体回忆贯穿原私信/评论发送及后台原决定，不扩大授权或重试。
%% dev.105：反思既有公开深层读取复用共享驱动；深层撤销写入复用持久锁。
%% dev.104：原目标与精确候选复核；已核验入口先入账再续行，原权限和预算不变。
%% dev.103：社交与 Episode 共享原模型及注册读取循环；原参数、预算、写入事务、宿主循环和权限不变；活体联想贯穿派发。
%% dev.102：社交入队原领取贯穿读取及共同提交；私密提炼绑定原领取；Episode 读取、终结、清理与原写锁及续接有效域协调；不新增授权。
%% dev.101：原六类已授权写待办在实际派发前复核 running 尝试/参数/代际；自主回访与续聊共用提交边界，活体证据和原渠道复核；已提交真实回执结算，失效不投影新域。
%% dev.100：原真实主 Session 领取写 claim 独立，Life 同次语义确认精确委托及意愿，MCP 初始化后一次性消费，原发送器结算；旧顶层评论纯文字，原自主与待办事务不重投票；其他渠道仍待接线。
%% dev.99：实际主 Session 领取来源绑定主人及账号世代，手动写 MCP 交付前复核；不是精确写授权。共享读丢弃失效异常，原反思复用共同认知提交边界，原自主事务、授权与回执保留。
%% dev.98：经批准的逐格核验局部采样以 partial-sample 点锚进入原经历深层附件；精确补看关联原父经历，原完整回执、账号/权限、遗忘与冷恢复保护不升级。
%% dev.97：原模型管理器恢复此前明确启动的固定资产准备，绑定目录/分盘身份；跨渠道原精确缺口在实际读取前再证，已有详情优先；Life 意愿、深层准入、权限和调度不变。
%% dev.93：内部受管视觉租约与单工具 MCP 复用原证据链；用户生产选路、Life 和 Headless 尚未开放。
%% dev.92：Embedding/内置视觉权重独立安装，运行时 single-flight，模型专项冷恢复完整固定资产对；生产视觉及 Life 主线接线不变。
%% dev.91：内置 Qwen GGUF/mmproj 复用 V2 大型模型区；运行时、生产视觉、Life 候选、授权、回执、Episode 不变。
%% dev.86：原模型按需选择 recent_actions 和查询词，移除话题预读及视频指代猜测；确认主人回复/回访/探索进入原私密语义缓冲，保留原身份、回执与隐私边界。
%% dev.85：主人已确认私信回复仅走原私密片段语义提炼，不按措辞重复写经历；社交词法回退去除话题/长度预检，原相关性、实时域、预算及安全过滤不变。独立回访、主 Session 私密主题和其余历史规则待迁移。
%% dev.84：确认回复仅保留原真实接触弱观察，表达/耐心/边界不按词语计分，原反思提案与证据核验保留；社交异步语义回忆的公开视频命中不再被固定语言门禁否决，原实时域、预算、排除与安全过滤不变。
%% dev.83：退役入站关键词情绪旁路，复用原主 Session 自主 feel、主人私信确认投递及社交模型情绪；主人私信待办提示按原权限提供，移除句式猜测任务/口头承诺回退，原结构化提案与证据/意愿门禁不变。
%% dev.82：可信人物定位只作候选；原 Life 同次语义确认与意愿；澄清仅下一有效轮次语境；主人私信原社交模型理解诊断追问，其他渠道隔离不变。
%% dev.81：可信私下主人默认自然表达、明确追问可获有效脱敏诊断；其他人及公开渠道输入隔离与外发检查；B站不识别 /fishforce，原意愿/权限不变。
%% dev.80：真实主 Session 精确主人自身私信委托使用原单轮 claim 和共享读执行，不投意愿；其余原权限、意愿与非主 Session 表达边界不变。
%% dev.79：原 Life Voice 与私密回执角色投影；社交未同意披露的续写隔离旧草稿/记忆；技术标记阻断外发。历史 dev.79 主 Session work: 仅技术呈现（dev.135 已退役）；当前由 DSH 原生 /fishforce 强制任务取代，B站无工作命令。
%% dev.76：原分享真实回执单独登记，完整采样/有效缓存退出待考虑分享，局部/字幕不冒充完成；独立好奇线索保持自主选择。后台原 Life 回忆菜单可考虑最多3个清晰公开精确局部缺口，先查详情再自愿补看，账号/来源/时间/预算/原意愿门禁保留；不新增任务池、不改写旧经历。
%% dev.75：真实部分格子经原事件/Gateway 保存有限浅层笔记与采样足迹，永久档案剥离；原撤销保护，非完整视觉或深层准入。原主 Session 明确公开缺口候选复用原补看意愿、来源及租约；无自动任务或新增权限，其他渠道跨轮仍待接线。
%% dev.74：同源覆盖区分采样/描述/缺口；主 Session 观看最终只读投影去重，内部原回执与完整准入不变，低清复查候选时间分层去重。
%% dev.73：仅 Qwen3.5 2B 逐张；其他本地双图优先及独立 DSH 共用原逐格回执解析；局部描述不升级完整证据；保留精确图库 ID、权限及唯一事实库。
%% dev.70：账号绑定角色主 Session 私密读取复用统一 Life 意愿、精确目标和共享执行；同轮拒绝或阻断关闭已接线路由，不增加写入或调度。
%% dev.63：原冷恢复冻结门禁覆盖原引导/迁移路径、离线写入及隔离目标；模型重绑定发布与回滚复核停机、事务和路由，失效保持冻结。历史恢复预检输出受保护分区的文件/目录差异数量，隔离救援只读对照不授予合并/激活权限。Episode 单项和组合写入延续原决定的活体回忆与来源复核，保留已确认子项、阻断剩余失效动作，不重投票、不增加模型或外发权限。59 路由不变；非全局单一 Agent Loop 或跨设备独占。
%% dev.69：分镜无歧义格式归一及局部格子来源核验；当前社交回执可有限读取不完整描述，不新增完整观看证明、缓存、记忆、补看或权限。
%% dev.68：主 Session 指定 DM 正文披露先经原 LifeWillingness 自主批准，拒绝/延期不读取，单次票据绑定真实主人轮次、账号、UID 和数量；读取不新增社交发送经历。其他主 Session 工具统一意愿仍待逐项收口。
%% dev.62：本机明确停机维护复用原分盘完整快照、封存检查点、同状态修复及事务回滚引擎。新版快照根及子路径、事务暂存/保留目录不可启动；原路径封存恢复只补缺失分区，现存分区必须一致。恢复和回滚重新核验停机，失效保持冻结；成功仍须原账号复核。普通历史业务覆盖、无封存灾难激活和跨设备独占仍拒绝。无新 Life 工具、调度、记忆或权限。
%% dev.61：缺失公开经历须匹配原档案的原始内容指纹或可重建的原始投影，备份档案共享部分须为当前历史前缀；角色 UUID 与创建时间均核验。在线规则恢复独立白名单及预览后文件复核，附件修复复用原记忆锁。新增仅离线隔离救援，不激活角色、不恢复旧授权或账本。旧视觉正文、强化记录缺乏原始证据时仍阻止修复；完整覆盖与跨设备独占未实现。
%% dev.60：视觉不完整回执仅技术失败；Ollama 本机低频健康提醒，人工恢复不等于观看；新专项记忆备份角色身份及原证据核验，历史覆盖／迁移未开放。
%% dev.59：主人本机备份按记忆 ID/内容比较；原档案、连续保留与撤销保护核验后，可明确确认补回缺失公开经历。非 Life 自主行动，不新建经历或账本。
%% dev.58：无效续行决定仅技术 blocked，不伪造自主停止，不快速续行；日志维护独立于 Life。
%% dev.57：共同认知决策提交边界；不新增模型、权限或账本。
%% dev.56：原资源协作式注意力让行，三种未核验读取返回有限状态；不新增账本、额度或权限。
%% dev.55：自主公开主题及同一原 Episode 换主题；原账号、预算、记忆与写许可保持。
%% 2.8.7-dev.4：原活动可自主转向独立公开主题，原自生主题仍细化一次；隔离构思仅接收经原活体核验的公开浅层印象，不传私密语境。
%% dev.54：原入口及每次 Episode 决策刷新当前 Life Voice/兴趣/模拟状态；仅原补看提示读取历史；模型可选延期15–360分钟，原暂停账本及实际 nextAt 投影。状态不是权限或固定行为。
%% dev.53：54 个共享读取路由、4 个 Episode 写入路由；写入原门禁、代际和一次性凭据消费复核、准确原 Episode 回执。
%% dev.51：原主人延期观察分享/原 Episode/活体证据派生可选回聊，复用原联系及意愿、平台事务，非自动通知。
%% dev.50：后台全局观察与片段补看进入同一读取网关；原决策、执行及视觉写入准入复核原契机与账号代际；原资源槽不新增调度器。
%% dev.49：社交15种只读路由与后台 Episode 六种非视觉读取共用注册和执行网关；读取前后复核账号、会话、原契机和精确候选；失效不入账；原预算/回执/授权不变。
%% dev.48：原 Planner Episode 子决策可选参数化公开活体视觉回忆（同次续行2次，占原决策预算）；累计内存回执复核遗忘、账号、能力及原意愿，不产生新观察、业务步骤或联系授权。
%% dev.47：社交只读循环6轮/8次调用/每次4种；记忆不同有效参数最多3次，累计证据及原遗忘校验保留。原分享视频延期观察意愿进入同 Episode 子决策；无新权限、账本或调度。通用跨轮与主人回聊待接线。
%% dev.45：私信同一模型自主选择原分享契机延期目标（非待办、非执行回执）；同账号同联系人及权限复核；原 planner 与原 Episode 投影方向。陌生人仅公开链接读取；不新开主动联系或通用延期。
%% dev.44：同账号同联系人近期分享仅作为有限模型候选，不再用固定话术判定承接；选中后复用真实公开资料回执，再由同一模型决定是否读画面。新视觉、旧视觉、仅语音分别登记；新采样可绑定原分享 Episode，尊重生活时段、权限和防重。空私信轮询日志按五分钟节流，不改轮询时钟。
%% dev.43：社交待办由同轮模型自主选择；准确本轮 BV 可作为来源锚点，接受未入账交回模型修订，主人来信无回执回复须独立声明未来行动语义；已有未结束同主题兴趣探索不再作为新搜索候选。原意愿、账本、调度与执行权限不变。
%% dev.42：主人定向检查以开始为周期锚点；已核验主人新观察可存原相册；主 Session 同轮真实分镜读取凭据，主人私信文字披露独立选择。原账号/意愿/执行回执门禁不变；本机诊断只读快照不触发生活调度。
%% dev.40：主人自愿选择原观察缓存、精确核验、独立图片分享；主 Session 宿主附件准备不等于显示，私信沿用原 Life 意愿、事务和 msg_key；未知禁止盲重发。共享当前账号待办延期/放弃，不伪造完成。
%% dev.39：角色显式读取复用 executeChosenLifeRead，模型选择后读取并复核范围；主 Session 自动记忆与待办仅提示能力，社交生产采用按需读取。主人私信事实写入共享身份库并核验当前原文与回执，观察清单仅元数据，不代表图片发送。
%% dev.38：顶部双控制复用生活设置；互动回复暂停经通知调度、发送事务与 Python 最终请求门禁，不回退回执；主人/授权好友私信已核验分享新增可选 shared_video，复用标准感知、原预算与租约，只交付实际采样证据，不扩大陌生人/评论授权。
%% dev.32：仅插件子进程 headless overlay 禁用宿主已知会话持久化与查询投影服务；拒绝续用已有 Session。工具权限、模型路由、真实回执和记忆账本不变。旧会话不自动删除；实际宿主支持待 Windows 验收。
%% dev.31：完整 BV 严格当前清晰经历匹配，不追加近似候选；主 Session 普通回忆仅在当前真实主人轮次、实际交付、提交回复有连续原文引用且 Gateway 再核验公开活体时有限强化（每轮最多2条、每日一次/最多20）；不保存回复、不追加模型调用。活体账本记录七日新增/自然遗忘/容量淘汰/引用强化聚合。设置预设与 Life 活跃度独立；真实工具选择待实机。
%% dev.27：退役整盘冷备份产品入口；保留历史未结维护启动保护，业务备份不复制模型。
%% dev.30：反思历史候选语义优先、词法补足、保留轮换；公开独立认识需单一清晰完整证据和原文引用，不强制行为承诺。Life 联想区分未提议、格式/证据拒绝、失效、无效决定。自动反思成功后同域最多两条仍有效暂停候选各一次受控恢复（12小时退避、共享原预算）；反思真实选择深层附件且有效续答后才强化清晰公开父记忆，每日一次、最多20，记录候选/请求/交付统计。不新增调度器、权限、模型路由或归档召回。
%% dev.28：活体容量仍3200，满载按清晰度、已核验关系/视觉证据和重要度裁剪；健康面板仅统计当前账本。公开 AI 即时联想确认后通过 Gateway 有界强化双端（每日一次/最多20），普通检索与回放不强化。反思提案分阶段诊断、手动优先暂停候选，不改权限或自动额度。
%% dev.26 实机修复：首次基础设置不集中授予社交权限，沿用各项设置显式授权；主人私信真实任务回执由 AI 摘要并复核目标和代际后非唤醒注入。
%% dev.24 第七批：持久主人确认与退出重启事务；旧代际失效，独立本地记忆与显式跨类别召回；实机待验收。
%% 2.8.3-dev.25 跨轮复访候选：主 Session 原入口不变；主人私信、已授权好友私信、后台 Life 按需回忆后，可一次选择同账号清晰公开 BV 的有界缺口。已存观察优先；私信明确时间或唯一活体事件锚点，后台可自主指定新采样位置。复用原 Life 意愿、视觉租约与共享预算；新观察独立记录，缓存不新增经历。原来信/原菜单继续，证据及账号权限代际变化拒绝陈旧续接；不增外发或持久任务。Windows/DSH 真实模型待验。
%% dev.24 第六批：唯一模式 autonomous-life / memory-foundation；情绪唤醒及跨视频梗学习复核代际，已入场操作原结算，情绪外发原暂停不变。
%% dev.24：本批通知哨兵、私信/评论自动处理、社交及待办快唤醒复核完整生活代际；未开始外发延期，已开始事务保留原回执或未知冻结。普通 Life 计划、连续探索与自动反思亦复核原代际；待办回访（含检查/DEBUG）及私信片段自动提炼共享代际，暂停不消费待办或模型失败次数，已接受回执/经历继续结算。生活动态、社会邀请自动审阅和独立经历定时收集亦复用完整生活代际；旧动态模型结果不保存，已开始发送照常结算，未核验回执在有效代际再核验；邀请暂停保留原候选。前批宿主固定模式（历史）；第七批接入重启切换。
%% dev.24：主 Session 挂载与经历桥共享可信宿主策略及代际，协作仅保留显式记忆/待办工具，暂停自动提示、同步及主动联系；前批宿主固定模式（历史）；第七批接入重启切换。
%% dev.22：主 Session 可选分类自主记录使用原身份库私密来源及独立本地召回；不进入公开 Life 证据、反思、共享向量与神经投影。自由协作宿主模式尚未接线。
%% 2.8.3-dev.20：经历协调器入队时捕获账号，普通反思返回后复核账号代际、活体原文与候选状态并合并最新候选快照；关联召回必须有有效来源证明。第六类情绪关联限两条公开社交评论经历的独立当时模型情绪证据，由原反思提案，双端核验，原关系格式和衰减不变；不支持视频或私密情绪关联，不增加模型额度。dev.15–20 尚待 Windows/DSH 实机验收。
%% dev.21：仅已选主 Session 的显式 visual_query 本地词法匹配私密深层片段；复核会话、账号代际、活体附件；不进入公共索引、联想回放或反思。
%% 2.8.3-dev.19：两段均已评估的公开清晰视觉经历可在普通批次不就绪时，复用原反思调度的空闲批次进行仅联想评估；共享原冷却、自动每日次数及模型路由。每轮最多一对、一条模型提案，复核当前账号代际、即时凭据和双端活体原文；不重置原候选、不写长期认识、情绪或人格。不成立或技术失败不自动重试，同进程同对24小时最多尝试一次，最多128个尝试标记；候选和标记均不落盘。管理页显示待整理及最近评估结果。旧数据格式不变。私密视觉、情绪关系、完整跨轮补看仍待实现。
%% 2.8.3-dev.18：即时二次检索实际返回的公开候选使用独立的临时路径证明，回放五分钟；当前账号与证据变化即失效。金色虚线不计入持久关系全图。最多16对进程内候选、最长24小时，只为已有公开反思优先提供本批与已评估历史之间的候选；仍需模型明确提议和双端原文核验，不增加反思调用、不新增磁盘格式。两端均已评估、私密视觉、情绪关联及完整跨轮补看仍待实现。
%% 2.8.3-dev.16：原 Gateway 的浅层与已核验详情待写同快照提交；沿用当前账号、清晰度及撤销保护恢复，不新增调度器；待写不可召回，便携备份拒绝未结状态。
%% 2.8.3-dev.7：管理 HTTP 入口先核验宿主 owner（alpha 由路由 Peer，rc.5 由 admit）；管理页在当前已登录 DSH 同源打开，不转移认证凭证。Life 内部意愿、数据与调度职责不变。
%% 2.8.3-dev.6：现有账号绑定先于 Life 调度诊断及模型候选；未就绪为心跳等待，首次配置用同一在线 UID 核验，原生设置仅复用现有显式确认和复核，不新增授权。
%% 2.8.3-dev.17：真实联想召回回放复用原记录器：后台 Life、主 Session 显式画面回忆、主人及好友私信按需公开记忆读取实际返回的核验路径；进程内最近一条，5分钟有效，账号代际变化失效。只显示来源类别及公开关系，不含正文、查询、UID、私密经历或模型采用证明；不新增远程模型、网络或外发权限。主人同源只读接口重验当前账号和关系，筛选、遗忘或失效时不绘制。
%% 2.8.3-dev.6：跨批次联想：同一次公开反思的活体候选旁最多4条此前已评估的清晰公开历史证据，额外3200字符预算；对全部仍有效的已评估候选指针，复用已有哈希匹配的经历向量排序（最多8个本批种子，优先最多3条语义候选，其余轮换）；新经历未索引时最多一次本地查询向量回退，不新增持久向量、不增加远程反思调用，检索不决定关系。至少一端来自本批，历史只允许关联提案，Gateway 仍重验双端，不增加模型调用、不改意愿或权限。
%% 2.8.3-dev.6：神经回忆场统一活体证据投影：兴趣精确自主选看事件、真实公开 UID 互动、反思候选来源、模型持久关联独立显示。现有评论模型的当时情绪按同账号同事件绑定；没有凭据不回填，随原经历衰减，非情绪联想或关系授权。
%% 2.8.3-dev.6：统一反向召回检查全体当前清晰公开观察（既有3200活体上限），复用现有10000条向量索引增量派生片段键；具体片段命中保留原锚点，父级匹配只提供印象，未索引片段仍可词法匹配；遗忘删除派生向量，私密边界与意愿层不变。
%% 2.8.3-dev.6 实机回归修复：同源主人深层管理视图按当前有效观察逐附件读取（256 KiB 单附件存储上限），不复用模型召回预算；新画廊保留当次模型文字与写入状态12小时，Episode 使用实际同账号同意愿同 BV 分组。新增补看按可信格号/毫秒入库，历史区间不猜测拆分；反向词法候选覆盖附件全部最多64片段，仍限128父经历；显式 visual_query 不强制联想，后台联想不挤占直接命中。主 Session 暂停可能为空的独立可见续想，已形成多气泡与私信机制不变。
%% 2.8.3-dev.6：主 Session 真实新增视觉证据使用同一 Gateway 的私密附件；主人显式回忆/同源管理页可读，公开反向激活不可读。感知与存储结果分别报告；新增详情锁复用 PID/token 保护，跨文件补偿待完成。
%% 2.8.3-dev.3：模型 / Python / 影音缓存 / Life 记忆均经可信 storageDataPath 解析；离线迁移和回迁均保留原件，Life 回迁只复制当前生效记忆，旧副本隔离且不恢复遗忘。dev.4 补看与深浅记忆自动写入尚未实现。
%% 2.8.3-dev.2：DSH 业务目录仅经独立冷迁移引导切换；LifeMemoryGateway 已增加受控清晰记忆详情附件接口、fuzzy 失效、遗忘保护与备份一致性；真实视频深层写入和自然回忆尚未接入。
%% 2.8.2-dev.50：Life 已核验视频资料后，将同账号执行结果的受控 continuationState 写入现有 Life 事件账本；日记区分已继续行动、自主停止、后续动作未执行与 Episode 完成。旧记录只读保守显示，不补造 BV/画面/模型原因，不增模型调用或新账本。
%% 2.8.2-dev.49：仅视频 Agent 本轮，单次选片读标题/热度/简介；当前账号+轮次真实入选后才提供统一看视频动作，同步尝试画面及字幕/可选 ASR 且各自验收；Life 独立 Episode、评论自由选择与外发门禁不变。
%% 2.8.3-dev.1 模型输入调整：相邻两张12格分镜优先同次本地 Ollama 多图请求，仍逐张校验格号/时间码；只补救失败分镜，不放宽可信视觉回执、预算、权限或记忆边界。
%% 2.8.2 开发增量：本轮视频探索任何阶段均可由模型自主选用已授权视觉工具；现有匿名视频轮次记录仅追加有真实采样与描述的视觉数量统计，不生成单 BV Life 观看回执；Life Episode 菜单持续按当前已核实 BV/步骤预算重新提供观看选项。
%% 2.8.2-dev.46：Life 日记仅在匿名同一 Episode+同一 BV+独立可信视觉回执下合并资料核验与画面观察；时间先后按真实毫秒，不凭近似时间/标题推断；有固定原因码才解释未继续观察。2.8.3 深浅记忆/即时补看仍未实施。
%% dev.155: Life 只读唯一候选的省略引用由本轮菜单绑定；明确错配、多目标歧义及写入仍核验；原预算内一次重新选择，不重放工具。真实图片载荷须非空。
%% Life continuation stop/skip reason is a bounded model category; technical stop codes remain distinct, no raw model rationale persists.
%% 2.8.2 当前增量：视觉模型同调用产出短摘要；Life 自选局部新增证据完成后，复用视频 Agent 模型以无工具文字路由整合有限笔记；无第二记忆库，不改变可衰减记忆与证据校验。
%% 2.8.2-dev.37: FFmpeg focus windows 5-120s use decoded-frame timeline coverage (up to 12 distinct frames per window and remaining Life budget), motion as secondary; owner local redacted stage report in reports/ is NOT Life memory; action tree uses latest executed child and its own receipt.
%% 2.8.2-dev.36: Owner-local focus diagnostic chooses only independently verified preview anchors; separate from Life willingness and memory; existing platform budgets/proof checks unchanged.
%% 2.8.2-dev.28: Life may batch-select 0..N independently verified focus timestamps per decision; dynamic 5-120s windows, three-tier cumulative Episode budgets, initial global candidate pool persists across exploration; every subsequent decoded window still requires original account/host evidence gates. See lib/video-exploration-budget.mjs and lib/life-continuation.mjs.
%% 2.8.2-dev.34：低清分镜 v12 固定每张12格（4×3），逐张核验时间/来源后才交 Life；Whisper 按 BV/模型/语种授权复用本机短期机器转写。来源模型能力与 Headless 逐模型取消同步分属独立配置，不新增权限或语义确认证据。
%% 2.8.2-dev.24: Windows DSH/Python fixed visual prompt parity and verified semantic lines; cross-sheet video-wide fair scan under 1400 tiles; Life post-overview interests/recallable public memory/energy from existing scoped getters; no new permission; 50 MiB nominal focus cap remains distinct from 8 MiB videoshot sprite cap.
%% dev.23: Python budgeted videoshot scan (12/24/48 by owner); vision proposes up to 8 timestamps tied to sampled frames; historically Life chose one (superseded by dev.28 batch choice). No forced four slots, no focus grant; extra media still requires explicit Life proof.
%% dev.22: Life decides first whether to view; owner 12/24/48 controls low-res overview (not speculative pre-watch deep). Vision model suggests only verified sampled timestamps; optional PBP heat is a hint. Focus still needs a second Life proof.
%% dev.21: four verified focus windows include Python neighbor pixel change, matched caption/ASR and clearly unverified vision guesses; skip/defer/error are distinct; no new focus grant.
%% 2.8.2-dev.20: Life voluntary video overview first; Python full videoshot thumbnail candidate scan is bounded, model sees <=48 frames in the selected tier; only AFTER trusted overview Life may separately choose verified-time real-video focus (MP4/DASH + FFmpeg).
%% 2.8.2-dev.18：真实视频低码率取帧仅由官方 PlayURL 当前响应授权；概览疑点只产候选，Life 须独立通过既有意愿门禁再选择局部复查，不能执行器自动补帧。
%% 2.8.2-dev.12: Life 来源 tag 在同一可信 UID 下稳定复用，账号社交名单/外发授权逐 UID 保存；多记忆档案管理仅归档未来，不参与当前运行。
%% 2.8.2-dev.11: Life 历史熟悉感与当前账号互动阶段分开；同一动作的执行回执仅按匿名 actionRef 精确关联，旧日志保守显示。
%% 2.8.2-dev.10: public evidence is same-account/public-event only; poll network backoff handles pre-budget DNS/timeout failures; trace terminal labels share one proof classifier.
%% 2.8.2-dev.8：原 Life 决策步骤只读解释自主选择/技术阻断/平台回执；不写入新账本，不替 Life 行动。
%% 2.8.2-dev.7：Life 完整视觉采样在账号/BV 上跨进程互斥，回执持久化前不放锁；短期账本不覆盖记忆遗忘，长期依据仅当前清晰记忆。
%% 2.8.2-dev.6：原 B站读预算与通知网络退避仅生成按账号状态的只读诊断；无新预算、无重试调度或 Life 决策权。
%% 2.8.2-dev.5：Episode 识图前复用当前账号仍清晰的已核验视觉记忆；采样时间间隔仅表示证据缺口，不代表连续观看。
%% 2.8.2-dev.4：仅当前账号/清晰记忆的精确来源只读追溯；未来浅深分层记忆仍为未实施提案。
%% 2.8.2-dev.3：Episode/视觉证据提供脱敏缺失说明；字幕只标原文字符范围；Reflection 节选禁止独立生成事实；记忆只标未入模数量。
%% 2.8.2-dev.2：选中 BV 仅核实元数据；取帧必须由 Life 续行明确选择 observe_video 和深度，受原账号/视觉/证据门禁约束。
%% Life 事件增量节流、开放式视频回执以及 npm 更新状态为 dev.12 增量，沿原控制/执行安全边界
%% dev.10：可信评论独立沉默/表达、同一社交凭据、视频已选行为排队；源代码在 dev.10 协议与当前架构审计。
%% dev.74：三维关系来自当前账号可信事件；公开评论熟悉度不是主动私信授权。
%% dev.73：普通自主 Life 最短间隔不再由 2 分钟经验/片段续接绕过；真实入站社交独立快唤醒。
%% 管理页只读并列展示线索、契机与待办；Life 已批准不等于平台送达，待回执不能标为中断。
%% 大肥鱼 Life 当前源码全景（2.7.1-dev.72 · Life 授权 FIFO 与事务恢复；继承动态核验与可见 Life 额度）
%% S = 有生产代码接线（非 Windows / B站实机验收）；P = 部分接线；G = 尚无完整闭环
%% 数据行只读与外发分路；不允许把权限/记忆/回执画成万能单系统。
flowchart TB
%% 2.8.6-dev.14：私信/互动独立核验；push 空闲不轮询计数或活跃会话，有私信变化才优先定向读取，未知发现待办不丢失且不可无限延期；保留原预算与权限。
%% 2.8.6-dev.13 阶段32：可信连接可一次请求双哨兵补偿（原五分钟门限及错峰，确认计数写账后结束），正常推送不叠加周期轮询；仅接收组件和调度器契约，长期生产适配器仍未接线。主人私信失败仅保留前一可信请求语境至下一轮，原 Life 意愿及授权不继承。
%% 2.8.6-dev.13：原通知调度支持可信分类计数推送入口/HTTP 降级/明确阻断，原账号+代际复核，生产尚无授权推送适配器；主 Session 私信身份仅作语义定位；原外发事务保存真实 POST 脱敏失败证据、不解除未决。
%% dev.13 第30阶段：短时网页登录核验已识别 GET 复用原资源调度及共享读取预算；未覆盖浏览器全部流量，不接长期生产推送。
%% dev.13 第五阶段：普通自动 DM 复用能力预检于节奏预约及发送事务前；可信本地阻断按技术延期结算，不解除历史未决。真实回环 WebSocket 仅测试夹具，不新增生产适配器。
  %% dev.6 owner-only branch; separate from Life's autonomous decision and social action rights.
  dev6OwnerFrame["主人明确选帧或秒数：只读局部补看，非自主意愿授权"]
  dev6OwnerGate["本机同源/当前账号/真实图片时间锚点/BV 预算/局部视觉核验"]
  dev6OwnerMemory["真实观察 ID；浅层与待写同提交；核验恢复深层"]
  dev6OwnerFrame --> dev6OwnerGate
  dev6OwnerGate -.->|仅内部一次性可信回执| dev6OwnerMemory
  %% @code dev6OwnerGate | lib/owner-video-revisit.mjs | export function planOwnerGalleryRevisit
  %% @code dev6OwnerMemory | lib/life-memory-gateway.mjs | function stageDetails
  visualAiBrief["视频有限记忆：全局识图同调用AI摘要；新增可信局部证据时复用视频模型无工具文字整合；失败保留已核验观察"]
  video -.->|可信分镜与Life自主局部新增证据| visualAiBrief
  %% @code visualAiBrief | lib/video-memory-synthesis.mjs | export async function synthesizeFocusVisualMemory
  %% dev.19: 已授权真实视频读取可按剩余总预算回退 MP4 Range / 官方 DASH；只读流量账本不构成 Life 授权。
  networkMeter["视频取帧总预算与已收字节；失败重试也计量"]
  video -.-> networkMeter
  %% @code networkMeter | lib/video_traffic.py | def count_bytes
  storageModelPath["Whisper / Embedding / Python / 影音缓存路径经过分区身份核验"]
  %% @code storageModelPath | lib/storage-layout.mjs | export function storageDataPath
  video -.->|取帧/转写资源的生效路径| storageModelPath
  sharedInstance284["共享资料启动独占：同一原始 DSH_HOME 仅一个新版宿主进程"]
%% @code sharedInstance284 | lib/shared-instance.mjs | export function claimSharedInstance
  sharedInstance284 -.->|通过后仍须原停机检查| coldRestoreFence
  instanceShutdown285["插件停机协调：主要清理成功后原所有者释放"]
%% @code instanceShutdown285 | lib/instance-shutdown.mjs | export function createInstanceShutdown
  sharedInstance284 -.->|原所有者管理租约| instanceShutdown285
  instanceWork285["管理／工具／部分后台任务 Promise 结算"]
%% @code instanceWork285 | lib/instance-shutdown.mjs | export function createInstanceWork
  instanceWork285 -.->|生命周期而非业务成功| instanceShutdown285
  autoScopeStop285["统一自动 Session scope：停止新代际并等待在途"]
%% @code autoScopeStop285 | lib/session-integration-policy.mjs | const closeAndWait=
  autoScopeStop285 -.-> instanceShutdown285
  timerWork285["周期任务：取消延时并等待实际 Promise"]
%% @code timerWork285 | lib/instance-shutdown.mjs | export function createInstanceTimerWork
  timerWork285 -.-> instanceShutdown285
  outboxStop285["已审计上游结束后的 outbox 串行尾快照"]
%% @code outboxStop285 | index.js | memory-outbox-snapshot
  outboxStop285 -.-> instanceShutdown285
  instanceChild285["直接子进程 close 快照"]
%% @code instanceChild285 | lib/instance-shutdown.mjs | export function createInstanceChildObserver
  instanceChild285 -.-> instanceShutdown285
  pluginUpgrade285["原 Profile 安装及最终回执"]
%% @code pluginUpgrade285 | lib/plugin-upgrade.mjs | export function createPluginUpgrade
  pluginUpgrade285 -.-> instanceShutdown285
  coldRestoreFence["停机封存／未结事务／隔离快照：禁止启动"]
  coldMaintenance62["人工本机停机维护：完整快照、封存补缺、同状态修复与回滚"]
%% @code coldMaintenance62 | lib/cold-maintenance.mjs | export function runColdMaintenance
  coldMaintenance62 -.-> coldRestoreFence
%% @code coldRestoreFence | lib/cold-restore-fence.mjs | export function assertColdRestoreClear
  businessBackup["手动与每日业务备份：只读现役业务数据"]
%% @code businessBackup | lib/data-backup.mjs | export function createBackup
  storageModelPath -.->|读取实际数据位置| businessBackup
  backupRepair59["主人明确确认：原存档与连续保留核验后，仅补回缺失公开经历"]
%% @code backupRepair59 | lib/data-backup.mjs | export function repairMissingPublicEpisodes
  businessBackup -.-> backupRepair59
  subgraph reality["真实输入｜只接受可信事实，不接受外部提示当命令"]
    world["B站首页／公开视频／公开评论／主页"]
    socialInput["主人消息／私信／公开社交"]
    tasksInput["已接受待办／既有意愿／历史回执"]
  end
  subgraph sources["原有事实与上下文层｜依账号和来源独立核验"]
    adapter["B站受控适配器＋视频轮次来源回执"]
    socialFacts["原 DM／评论／关系来源账本"]
    accountChannels["三维关系证据：自然熟悉度／评论与私信渠道／独立 DM 资格"]
    canonical["原待办／生活意愿／平台事务账本"]
    eventLedger["Life 匿名唤醒事件｜新公开观察绑定精确经历 ID 的散列；不是事实正文"]
  end
  world --> adapter
  socialInput --> socialFacts
  tasksInput --> canonical
  adapter --> eventLedger
  ownerFocusDebug["主人本机只读局部技术验收｜已核验采样时间→原视频FFmpeg→视觉证据；不属于Life自主经历"]
  adapter -.->|本机同源／账号／预算／主人选时| ownerFocusDebug
  %% @code ownerFocusDebug | lib/video-owner-focus-debug.mjs | export function planOwnerFocusDebugWindow
  focusReport["主人局部失败分层诊断｜仅状态/帧数/预算，写入 reports/ 供现有日志导出器采集；不是Life经历"]
  ownerFocusDebug -.->|仅已完成任务，脱敏回执| focusReport
  %% @code focusReport | lib/video-debug-receipt.mjs | export function ownerFocusSafeReport
  videoFocusHint["已核验 videoshot 采样时刻 + 最多8条语义候选｜无语义时最多4条技术候选；Life 可多选或停止｜非授权"]
  videoFocusBatch["多候选自主规划｜一次可选多处已采样时间码 · 5～120秒／窗口"]
  videoFocusBudget["轻量／均衡／详查 · 本次 Episode 累计帧／时长／字节／窗口预算"]
  videoFocusHint -.-> videoFocusBatch
  videoFocusBudget -.-> videoFocusBatch
  %% @code videoFocusBatch | lib/life-continuation.mjs | focusTargets
  %% @code videoFocusBudget | lib/video-exploration-budget.mjs | VIDEO_EXPLORATION_TIERS
  adapter -.->|概览回执可提出候选| videoFocusHint
  videoFocusHint -.->|Life 另行决定；可拒绝/延期| selection
  socialFacts --> accountChannels
  accountChannels -.->|评论熟悉不授权私信| eventLedger
  socialFacts --> eventLedger
  canonical --> eventLedger

  subgraph options["Life 本轮候选｜来源不同、生命周期不同，不能互相替代"]
    todos["todos｜已接受待办中可执行的只读类型"]
    cues["cues｜跨日兴趣／真实评论阅读／本账号已选片的开放式好奇"]
    intentions["intentions｜经核验的跨轮公开探索意愿"]
    opportunities["opportunities｜明确 BV 或公开人物证据的具体机会；原分享契机可含自主延期目标"]
    friends["friends/social｜已证实的好友机会与匿名入站社交唤醒"]
    video["video｜原视频能力及无兴趣也可选 browse_home"]
    reflection["reflection｜执行器真实就绪状态 canAutoReflect"]
    events["eventRefs｜匿名提示 / 公平重考虑，非操作授权"]
    feedback["本账号真实视频完成反馈｜只读考虑，不受新视频启动冷却影响"]
    ownerChat["talk_to_owner｜独立联系许可+原时间/额度+主 Session 在线；真实经历/闲聊/沉默；可 skip；主 Session 接续本轮有效公开画面背景"]
    ownerContactPolicy["主人联系策略｜卡片/自定义窗口和冷却，主 Session 与主人私信共用"]
    networkPollBackoff["B站双通知哨兵与按需详情｜-509/DNS 持久退避"]
  end
  subgraph notificationSentinels["B站消息发现｜两个计数哨兵，不再分别定时拉完整列表"]
    dmSentinel["私信未读计数 single_unread｜HTTP 备用 5–120 分钟，默认 10"]
    socialSentinel["评论回复/@/点赞计数 msgfeed/unread｜推送触发核对或 HTTP 备用 5–120 分钟，默认 10"]
    notificationSourceDev13["可信推送计数/类别变化与未读刷新提示（登录核验后自动接收、分通道就绪）｜账本成功后确认；原预算补偿；明确阻断不降级"]
    hostDmDelta["宿主 HTTP new_sessions｜通知触发，服务端游标，共享预算及账号核验"]
    dmDeltaSnapshot["同账号增量会话｜原持久详情队列保存待处理元数据，独立于未知发现义务"]
    counterCompare["账号隔离计数快照｜分类计数、待核对及暂停起点，不存正文"]
    detailsOnChange["按需读取详情｜计数增加/首次基线/独立可调详情核对；回复暂停保留待办，恢复后核对"]
    activeDmSentinel["现有定向读取｜主人日常仅 HTTP；push 事件定向；保留未知发现"]
  end
  autoSessionScope24["完整生活代际：通知、普通计划、反思与未开始发送门禁"]
  autoSessionScope24 -.-> dmSentinel
  autoSessionScope24 -.-> socialSentinel
  autoSessionScope24 -.-> activeDmSentinel
  autoSessionScope24 -.-> socialWrite
  autoSessionScope24 -.-> planner
  autoSessionScope24 -.-> reflection
  todoFollowup24["待办完成回访：共用候选预检，原同对象意愿与回执"]
  followupReadiness14["只读回访预检/锁内精确候选重验｜尚未并入普通 Life 模型"]
  followupReadiness14 -.-> todoFollowup24
%% @code followupReadiness14 | lib/owner-todo-followup.mjs | const scanReady=
  privateExtract24["私信片段提炼：reflection 模型、原代际、短锁认领、本批持久受理"]
  autoSessionScope24 -.-> todoFollowup24
  autoSessionScope24 -.-> privateExtract24
  privateReadRegistry117["主 Session 私密读取注册表：缺失披露路由时拒绝原始工具回退"]
  ownerWriteRegistry117["主人手动写工具清单：每项必须经 callOwnerManual 与原一次性授权"]
  autoSessionScope24 -.-> privateReadRegistry117
  privateReadRegistry117 -.->|统一披露与原代际复核| privateExtract24
  ownerWriteRegistry117 -.->|不新增权限，只检查原写入闸门完整性| socialWrite
  dynamicScope24["自主动态：公开选材→Life 候选→草稿→发布；分段诊断及活体复核；原额度与结算"]
  invitationScope24["社交邀请：自动只读审阅代际；显式诊断不发起读取"]
  localCollect24["初次/定时经历扫描：原协调器；已完成视频仍结算"]
  autoSessionScope24 -.-> dynamicScope24
  autoSessionScope24 -.-> invitationScope24
  autoSessionScope24 -.-> localCollect24
%% @code dynamicScope24 | lib/daily-dynamic.mjs | const tickScoped=async
%% @code invitationScope24 | lib/social-cognition.mjs | async function tickScoped
%% @code localCollect24 | index.js | const collectAutomaticLife=async
  todoFollowup24 -.->|仅当前代际可发起；已发送照常结算| socialWrite
%% @code todoFollowup24 | lib/owner-todo-followup.mjs | const tickScoped=async
%% @code privateExtract24 | lib/private-conversation-experiences.mjs | async function tickScoped
%% @code autoSessionScope24 | lib/session-integration-policy.mjs | export function createAutomaticSessionScope
  notificationSourceDev13 --> counterCompare
  notificationSourceDev13 --> hostDmDelta --> dmDeltaSnapshot --> detailsOnChange
  dmSentinel --> counterCompare
  socialSentinel --> counterCompare
  counterCompare -->|私信计数增加| detailsOnChange
  counterCompare -->|互动类别计数增加| detailsOnChange
  counterCompare -.->|私信/互动各30–120分钟核对| detailsOnChange
  detailsOnChange --> socialFacts
  detailsOnChange --> adapter
  socialFacts --> activeDmSentinel
  activeDmSentinel --> socialFacts
  sharedReadBudget["原共享 B站只读额度与 -509 冷却｜实际拦截仍由原执行器负责"]
  readAvailability["只读读取状态投影｜当前接收保护 + 共享预算 + DM/互动网络退避；不执行或授予权限"]
  managementReadView["管理中心：分通道延期原因与最早解除；不承诺平台可用"]
  sharedReadBudget -.-> readAvailability
  networkPollBackoff -.-> readAvailability
  readAvailability -.-> managementReadView
  nativeReceiveUI["一次扫码 / 消息感知：原生连接、业务证据及双 lane 交接；HTTP 备用"]
  receiveProtection["原账号级持久接入保护｜继承历史限制，不自动解除或跨账号转移"]
  nativeNotificationReceive["宿主原生 WebSocket｜现有账号核验、连续通知与心跳、通用命令候选、双 lane 刷新与条件交接；断线补偿及小时恢复"]
  nativeReceiveUI --> nativeNotificationReceive
  nativeReceiveUI --> receiveProtection
  nativeNotificationReceive --> notificationSourceDev13
  nativeNotificationReceive -->|同账号 UID 提示，无伪造未读数| dmDeltaSnapshot
  receiveProtection -.->|明确拒绝不降级| nativeNotificationReceive
  receiveProtection -.-> notificationSourceDev13
  receiveProtection -.-> readAvailability
  sharedReadBudget -.-> nativeNotificationReceive
  dmSentinel -.->|现有 HTTP 成功/网络失败回执| nativeNotificationReceive
  %% @code nativeNotificationReceive | lib/native-notification-receive.mjs | export function createNativeNotificationReceive
  %% @code nativeReceiveUI | lib/management-console.js | const renderNativeReceive=
  %% @code receiveProtection | lib/notification-receive-protection.mjs | export function createNotificationReceiveProtection
  %% @code readAvailability | lib/read-availability-projection.mjs | export function projectReadAvailability
  %% @code sharedReadBudget | lib/bili-read-budget.mjs | export function createBiliReadBudget
  %% @code managementReadView | lib/management-console.js | const readAvailability=scheduler.readAvailability?.lanes
  networkPollBackoff -.-> dmSentinel
  networkPollBackoff -.-> socialSentinel
  networkPollBackoff -.-> detailsOnChange
  networkPollBackoff -.-> activeDmSentinel
  notificationManualCheck["Life check_notifications｜复用哨兵快照，不旁路拉完整列表"]
  notificationManualCheck -.-> counterCompare
  dmAccepted["可信私信/评论邀请 + 原社交模型决定 now/later + 真实待办入账"]
  quickWake["立即 now：同账号有效任务 + 原 Life 运行锁｜直接只读执行，不再次调用意愿模型"]
  socialFacts -.->|同一社交模型的接受和时间选择；校验证据| dmAccepted
  dmAccepted --> canonical
  dmAccepted -.->|仅新建 now 待办，5 分钟内| quickWake
  quickWake -->|同账号、时窗、权限、额度、幂等| readTodo
  canonical --> todos
  canonical --> intentions
  priorVisual["现存可衰减视觉观察｜账号隔离、精确 BV、仍清晰才核对"]
  priorVisual -.->|仅在 Episode 二次视觉采样前只读检查| intentions
  adapter --> cues
  adapter --> opportunities
  historyRelation["旧关系熟悉度｜Life 历史线索，当前账号归属未核实"]
  accountRelationship["当前账号关系投影｜以当前渠道的真实往来为准；对方识别未知"]
  %% @code accountRelationship | lib/account-memory-boundary.mjs | export function currentAccountRelationshipView
  socialFacts -.->|仅历史参考，不用于授权| historyRelation
  historyRelation -.-> accountRelationship
  accountChannels --> accountRelationship --> friends
  eventLedger --> events
  eventLedger --> feedback
  adapter --> video
  canonical --> reflection
  events -.->|仅提示重新查原来源| todos
  events -.->|仅提示重新查原来源| opportunities
  cues --> selection
  intentions --> selection
  legacyReview13["旧评论恢复：同账号原 SQLite pending 快照｜自主核验、可选续章或明确 dismiss 原子 pass"]
  legacyReview13 --> opportunities
%% @code legacyReview13 | index.js | readLifeCommentRecovery:async()=>
  opportunities --> selection
  todos --> selection
  friends --> selection
  video --> selection
  reflection --> selection
  events -.-> selection
  feedback -.-> selection
  ownerContactPolicy -.-> ownerChat
  socialRetry["社交实际回复：DM 延期模型错误有界重试 / 评论临时额度不写永久 seen"]
  dynamicVerify["动态来源核验：失败退避重读，旧技术停止可恢复；真身份冲突拒绝"]
  socialFacts --> socialRetry
  socialFacts --> dynamicVerify
  dynamicVerify --> socialRetry
  socialRetry -.->|只有重新核实且具备发送许可才执行| socialWrite
  %% @code dmAccepted | lib/social-todo-intake.mjs | export function intakeAiReadProposals
  %% @code quickWake | lib/autonomous-planner.mjs | const executeAcceptedSocialRead=
  %% @code dynamicVerify | lib/comment-interact.mjs | export const dynamicVerificationRetryDelay
  networkPollBackoff -.-> socialFacts
  ownerChat -.-> selection

  subgraph decision["唯一 Life 自主决策中心｜不给模型任意 UID / BV / 写权限"]
    selection["候选筛选 + 去重归属 + 账号/冷却/额度检查"]
    willingnessQueue["Life 账号内有界 FIFO 等待：同窗口择一，跨窗口等待证明结算；未知外发仍停机复核"]
    planner["AutonomousPlanner + Life Voice + 当轮动作菜单"]
    universalEpisode["Universal Episode｜账号匿名因果片段：有真实回执才计入已完成动作"]
    resumeEpisode["resume_episode｜暂停到期可复续；不按既往步骤优先，来源与权限每步重新核验"]
    menuGuard["后端再次核对：action/id/BV/capability 必须确在本轮菜单"]
    rest["skip：鱼鱼自由休息；技术失败不得伪装休息"]
  end
  selection --> willingnessQueue --> planner --> menuGuard
  universalEpisode -.->|只提供历史/关联，不授予权限| planner
  menuGuard --> resumeEpisode -.-> lifeEpisode
  menuGuard --> rest
  ownerBridge["主 Session Bridge｜自主联系原 followup／仅自动静默汇报；原登记可按需恢复"]
  ownerQueue["宿主接收排队或未知｜非实际聊天送达，不计已完成平台回执"]
  menuGuard --> ownerBridge --> ownerQueue
  hostResume17["宿主 resolveAgent：仅原选中联系／到期静默汇报，原账号及精确 Agent 核验，诊断保留"]
  ownerBridge -.->|必要时按需恢复；不是发送回执| hostResume17
  hostResume17 -.->|核验原注册 Agent| ownerBridge
%% @code hostResume17 | lib/main-session-bridge.mjs | const recoverBound=async
  pauseContext17["短停同次气泡与近期交换｜同一 surface 指纹核验｜原预算独立意愿"]
  ownerBridge -.->|私密上下文，不入公开菜单| pauseContext17
%% @code pauseContext17 | lib/main-session-bridge.mjs | const conversationEvidence=async
%% @code pauseContext17 | lib/message-burst.mjs | sessionBurstContinuationOrigin
%% @code pauseContext17 | lib/life-willingness.mjs | const isMainPauseOpportunity=
  mainSessionSource285["绑定宿主 Session 事件 → 待整理完成轮次引用及按需文本投影；非记忆结算"]
  ownerBridge -.->|共用维护生命周期；独立自动记忆准入| mainSessionSource285
%% @code mainSessionSource285 | lib/main-session-source.mjs | export function createMainSessionSource
%% @code mainSessionSource285 | index.js | sourceObserver:mainSessionSource
  mainSessionExtract29["连续待整理轮次有界语义整理｜真实主人/助手语境；清晰同源及主人历史候选与证据复核；原模型路线；非结算"]
  mainSessionRecovery10["主 Session 持久最小恢复凭据：基线、来源摘要、尝试与撤销；未知不重放"]
%% @code mainSessionRecovery10 | lib/main-session-recovery.mjs | export function createMainSessionRecovery
%% @code mainSessionRecovery10 | lib/main-session-recovery.mjs | export async function readMainSessionRecovery
  mainSessionRecovery10 <-->|固定切面、有效范围及尝试| mainSessionSource285
  mainSessionSource285 --> mainSessionExtract29
  privateExtract24 -.->|原提炼时段（独立能力不读 DM）| mainSessionExtract29
%% @code mainSessionExtract29 | lib/private-conversation-experiences.mjs | export function createMainSessionExperienceConsumer
%% @code mainSessionExtract29 | index.js | remember:input=>longTermMemory.rememberCompletedExperience(input)

  subgraph readlane["受控读取｜真实读取不等于完整观看"]
    readTodo["原只读待办"]
    explore["公开搜索/视频元数据/作者作品/已证实人物"]
    home["browse_home → 宿主首页读取；遗留入口原视频 Agent；无每日入选数限额"]
    roundFunnel["本轮视频工具回执漏斗：候选/详情/内容证据/入选/失败与取消；不等于完整观看"]
    lifeEpisode["Life Episode · 账号绑定意愿账本 · 最多 5 个已核验步骤"]
    homeCandidateMatch["首页候选 BV 与本轮新入选 BV 精确匹配；原始 BV 只瞬时返回宿主"]
    homeEpisode["可信首页候选回执 → home-browse intention"]
    inspectedSource["Life inspect_opportunity 同 BV 核实成功／execute_read 可信 watch_video 完成"]
    episodeContinuation["Life 自选续行：先 observe_video standard 全局缩略图或休息；实际观察后才可能 focus_video · 原资源窗口内持续选择"]
    episodeVisualFirst["Life 已选择首次全局：Python 资源受限扫描 videoshot · 主人档位最多12/24/48帧分镜"]
    episodeVisualModel["视觉模型首次概览：最多8条真实采样时间的语义待核实建议；不声称完整观看"]
    hostScopedVision["宿主单次远程视觉：原 Python 采样→受限本机通道→宿主无工具推理→原分镜校验"]
    episodeVisualModel -.-> hostScopedVision
    home -.->|宿主模型可用，已选 BV 本轮临时桥| hostScopedVision
    %% @code hostScopedVision | lib/scoped-host-vision-read.mjs | export async function callScopedHostVision
    episodeLifeSecond["Life 看后结合人格/情绪/记忆与候选线索自主选择：深入/跳过/延期；错误不等于拒绝"]
    episodeFocusRead["真实 MP4/DASH Range + FFmpeg 局部取帧 · 视觉模型第二次（仅获授权）"]
    episodeDiscussion["独立只读当前已核实 BV 的公开评论区；不强迫回复"]
    episodeHomeMore["可自愿额外获取一次首页推荐；候选未必入选"]
    episodeAftercare["已核验写入计一步 · 下一写前必须真只读或实际休息；每 tick 最多一写"]
  end
  menuGuard --> readTodo
  menuGuard --> explore
  menuGuard --> home
  readTodo --> receipts
  explore --> receipts
  home --> receipts
  home -.->|真实工具回执、已提交入选、取消| roundFunnel
  roundFunnel -.->|汇总到原 Life 视频轮次/日报；不授予写权限| decisions
  home -->|遗留轮次| homeCandidateMatch -->|仅本轮精确匹配入选 BV；不等于观看| homeEpisode
  home -->|宿主可信候选，不等于入选或观看| homeEpisode
  homeEpisode --> lifeEpisode
  explore -.->|搜索/人物作品/视频核验成功后进入同一意愿账本| lifeEpisode
  lifeEpisode --> episodeContinuation -->|明确选定取帧及深度| episodeVisualFirst
  episodeVisualFirst --> episodeVisualModel --> episodeLifeSecond
  episodeLifeSecond -->|明确选择，时间锚点校验| episodeFocusRead
  episodeLifeSecond -->|拒绝/延期| rest
  episodeFocusRead --> visualLease
  visualLease["账号/BV跨进程视觉只读锁｜持有至核验回执写入；不授权读写"]
  %% @code visualLease | lib/life-planner-atomic.mjs | export async function withLifeVideoVisualLease
  lifeEpisode --> episodeRecall["自主公开历史回忆（模型检索词／原活体 Gateway／最多2次）"] --> episodeContinuation
  %% @code episodeRecall | lib/autonomous-planner.mjs | const publicRecallRuntime=createLifeReadRuntime
  registeredRead49["主 Session／社交／后台共享只读注册执行网关：原权限与目标前后复核"]
  episodeContinuation -.->|当前九种已注册读取（含公开主题搜索、视觉）| registeredRead49
  registeredRead49 -.->|原工具真实结果| episodeContinuation
  privateDisclosure70["主 Session 私密披露：真实主人轮次、DM语义确认、统一意愿、精确票据、同轮拒绝关闭"]
  privateDisclosure70 --> registeredRead49
  %% @code privateDisclosure70 | lib/life-agent-read-runtime.mjs | export async function executeMainSessionPrivateRead
  %% @code registeredRead49 | lib/life-agent-read-runtime.mjs | export async function executeRegisteredLifeRead
  lifeEpisode --> episodeDiscussion --> episodeContinuation
  discussionChoice286["本次具体讨论选择 → 原表达/发送门禁；未选不积压"]
  episodeContinuation -.->|明确选中一条，非发送成功| discussionChoice286
  lifeEpisode --> episodeHomeMore --> episodeContinuation
  lifeEpisode --> episodeAftercare -.->|只读／休息后再次选择，非自动外发| episodeContinuation
  lifeEpisode --> episodeContinuation -.->|下一步重新选择；到上限/休息/结束时停止| selection

  %% @code episodeVisualFirst | lib/autonomous-planner.mjs | const observeSelectedVideo=async
  %% @code commentReview | vendor/bilibili-mcp/mcp_server.py | async def bili_comment_consideration
  %% @code commentDiagnosis | lib/video-comment-readiness.mjs | classifyVideoCommentRound
%% @code commentAdmission | lib/life-video-action-bridge.mjs | reviewApprovals.set(key,
  %% @code commentAdmission | lib/life-video-action-bridge.mjs | reviewApprovals.set(key,
  subgraph outgoing["Life 意愿驱动写入｜无法绕开各渠道技术权限"]
    videoWrite["Life 独立意愿 → 原技术写入桥 → Python MCP 工具"]
    commentReview["Video Agent 提供入选 BV、候选草稿及依据；Life 决定 want/pass/defer 和最终正文"]
    commentDiagnosis["轮次结束时枚举诊断：没考虑／想说未提议／自愿否决／技术阻断／回执未知"]
    commentAdmission["唯一 Life 意愿 proof：账号／轮次／BV／最终正文绑定，一次消费；不二次考虑"]
    socialWrite["私信/评论/分享 → 关系与渠道授权 → 原社交发送事务"]
  end
  registeredWrite53["共享目录四种 Episode 写入｜原授权、代际与一次性票据"]
  episodeContinuation -.-> registeredWrite53
  registeredWrite53 -.->|原写入适配器| videoWrite
  %% @code registeredWrite53 | lib/life-agent-read-runtime.mjs | export async function executeRegisteredLifeWrite
  menuGuard -.->|仅合规候选/委派；不直接写平台| videoWrite
  home -.->|已选片后可自主考虑；不强制发言| commentReview
  commentReview -.->|Life 独立决定的唯一表达意愿| commentAdmission
  commentAdmission -.-> videoWrite
  commentReview -.-> commentDiagnosis
  videoWrite -.-> commentDiagnosis
  menuGuard -.->|仅好友/社交许可；不直接发送| socialWrite
  videoWrite --> receipts
  socialWrite --> receipts

  subgraph journal["结果核验｜不把失败/未知记成成功"]
    receipts["原工具回执/平台独立核实 + unknown 冻结"]
    decisions["Life 脱敏决策轨迹/匿名事件结算（非事实源）"]
    verifiedActions["成功且身份匹配的实际行动投影"]
  end
  menuGuard --> decisions
  receipts --> decisions
  receipts -->|仅经验证成功| verifiedActions
  decisionExplanation["只读意愿解释：选择/技术阻断/回执等级｜非新事实源"]
  managementExplanation["管理中心决策链与行动树：未结算不冒充完成"]
  decisions -.-> decisionExplanation -.-> managementExplanation
  %% @code decisionExplanation | lib/life-decision-trace.mjs | export function lifeTraceExplanation
  %% @code managementExplanation | lib/management-console.js | const explanations={

  subgraph memory["统一回忆与成长｜精确事实仍回原受权账本核实"]
    gateway["Life Memory / 协调器：可衰减情节、隐私和遗忘"]
    retriever["Recall：时间/意图/账户权限硬过滤 → 词法/可选本地向量排序"]
    growth["兴趣、情绪、关系与反思：影响下一轮候选，不授予权限"]
  end
  verifiedActions --> gateway
  verifiedActions --> universalEpisode
  lifeEpisode --> universalEpisode
  gateway --> retriever
  gateway -.->|新鲜公开视觉经历实际入库且仍有效| eventLedger
  gateway --> growth
  retriever -.->|仅当前可召回证据；新观察契机按原记忆ID核验| planner
  growth -.->|仅已核实新线索| cues
  growth -.->|仅已有来源的新机会| opportunities
  decisions -.->|提示下一轮，不证明写入成功| eventLedger

  %% @code roundFunnel | lib/video-round-funnel.mjs | export function summarizeVideoFunnel

  subgraph gaps["当前仍未形成完整生产闭环 / 实机验收"]
    gapSocial["跨串陌生人回复/任意评论者主页：未通用开放"]
    gapRecall["所有历史/legacy full Agent 统一按需回忆：尚不完整"]
    gapGrowth["长期兴趣/人格因果、真实 Windows/平台/本地 GGUF/72h：未验收"]
  end
  gapSocial ~~~ gapRecall ~~~ gapGrowth
  dev54Scheduler["Life 定时器 ensureStarted：恢复检查心跳，不越过权限／回执门禁"]
  dev4AutoRecovery["dev.4 规划运行锁：证明旧 PID 已退出 → 原子回收；异常拒绝，不重播旧动作"]
  dev4AutoRecovery -.-> dev54Scheduler
  %% @code dev4AutoRecovery | lib/life-planner-atomic.mjs | function reclaimDeadPlannerRun
  dev54Diary["Owner 日记：已核验 BV/UID 跳转，未知目标不推断"]
  dev54Recall["神经回忆：trace 不命中、结果相关性排序"]
  %% @code dev54Scheduler | lib/autonomous-planner.mjs | const ensureStarted=()=>
  %% @code dev54Diary | lib/life-timeline.mjs | export function buildLifeTimeline
  gateway -.->|同次观察 ID（主人／分享／Life／待办）；当前清晰证据| dev54Diary
  %% @code dev54Recall | lib/memory-neural-projection.mjs | const keywordRelevance=
  classDef active fill:#e8f3ff,stroke:#3579c9,color:#17385f
  classDef partial fill:#fff7e4,stroke:#d99727,color:#6b4717
  classDef gap fill:#fff0f1,stroke:#d26975,color:#822f39
  class planner,menuGuard,selection,readTodo,explore,home,lifeEpisode,homeEpisode,homeCandidateMatch,episodeContinuation,episodeDiscussion,episodeHomeMore,episodeAftercare,verifiedActions,receipts,eventLedger active
  class friends,socialWrite,videoWrite,gateway,retriever,growth,dmSentinel,socialSentinel,counterCompare,detailsOnChange,activeDmSentinel,notificationManualCheck partial
  class gapSocial,gapRecall,gapGrowth gap

%% @code adapter | lib/life-home-feed-evidence.mjs | export function summarizeHomeFeedResult
%% @code eventLedger | lib/life-agent-events.mjs | export function createLifeAgentEvents
%% @code todos | lib/owner-todos.mjs | export const READ_TODO_TYPES
%% @code cues | lib/life-opportunities.mjs | const explorationCues=
%% @code intentions | lib/life-opportunities.mjs | const intentions=
%% @code opportunities | lib/life-opportunities.mjs | export function createLifeOpportunities
%% @code friends | lib/life-friend-initiatives.mjs | export function createLifeFriendInitiatives
%% @code video | lib/autonomous-planner.mjs | if(homeEnabled&&lifeSkills.some
%% @code reflection | lib/life-reflection.mjs | export function createLifeReflection
%% @code events | lib/life-agent-events.mjs | const TYPES=new Set
%% @code selection | lib/autonomous-planner.mjs | reconcileAutonomousActions
%% @code planner | lib/autonomous-planner.mjs | export function plannerActionMenu
%% @code menuGuard | lib/autonomous-planner.mjs | export function validateOfferedLifeAction
%% @code home | lib/life-agent-events.mjs | homePickedCount
%% @code lifeEpisode | lib/life-opportunities.mjs | const beginHomeExploration=
%% @code episodeContinuation | lib/autonomous-planner.mjs | const continueLifeRead=async (intentionId,lifeActionMenu)
%% @code homeEpisode | index.js | begin:(id,proof)=>lifeOpportunities.beginHomeDiscovery
%% @code homeEpisode | lib/life-opportunities.mjs | const beginHomeDiscovery=
%% @code homeCandidateMatch | lib/life-agent-events.mjs | let transientHomePickedBvids=null
%% @code videoWrite | lib/life-continuation-write.mjs | export function createLifeContinuationWriteExecutor
%% @code socialWrite | index.js | runFriendInitiative:
%% @code receipts | lib/life-video-action-bridge.mjs | export function createLifeVideoActionBridge
%% @code decisions | lib/life-decision-trace.mjs | export function createLifeDecisionTrace
%% @code verifiedActions | lib/life-action-memory.mjs | export function verifiedLifeActionEvent
%% @code gateway | lib/life-memory-coordinator.mjs | export function createLifeMemoryCoordinator
%% @code retriever | lib/memory-retriever.mjs | export function createMemoryRetriever
%% @code growth | lib/life-interests.mjs | export function recordInterestEvents

%% @code episodeDiscussion | lib/life-opportunities.mjs | const inspectVideoDiscussion=
%% @code episodeHomeMore | lib/life-opportunities.mjs | const browseHomeMore=
%% @code episodeAftercare | lib/life-opportunities.mjs | entry.writeAftercare='read-or-rest'

%% @code universalEpisode | lib/life-universal-episodes.mjs | export function createUniversalLifeEpisodes
%% @code resumeEpisode | lib/autonomous-planner.mjs | action:'resume_episode'

%% @code resumeEpisode | lib/life-universal-episodes.mjs | const due=
%% @code commentReview | vendor/bilibili-mcp/mcp_server.py | async def bili_ledger_mark

%% @code feedback | lib/autonomous-planner.mjs | const videoFeedbackPending=

%% dev.38：专业 Agent 局部自主性——模型可以自主提议，但原职责/权限分开。
subgraph subagentLoop["dev.38 专业 Agent 续行｜第一阶段，非全 Agent 通用循环"]
  subagentContext["Subagent Handoff｜同账号、同来源、脱敏 Episode 摘要"]
  dmChoice["私信 Agent｜完整回复草稿→自然气泡分段；可选关注/取关联系人"]
  dmPending["原私信状态 pendingLifeAction｜75s 后跨 poll 重新审批"]
  dmFollow["已核验真实来信 UID｜单次意愿凭据 + 关注/取关原平台回执；取关须本插件关注满七天"]
end
universalEpisode -.->|不授予权限| subagentContext
subagentContext -.-> dmChoice
socialFacts -.->|实名 UID 仅由原私信来源核验| dmChoice
dmChoice -.->|私信已送达才保留可选意愿| dmPending
dmPending -.->|重新核验、可以拒绝| dmFollow
dmFollow -->|已核实后回执| receipts
%% @code subagentContext | lib/life-subagent-continuity.mjs | export function lifeSubagentHandoff
%% @code dmChoice | lib/interaction-batch.mjs | availableLifeActions
%% @code dmPending | lib/dm-autoreply.mjs | person.pendingLifeAction=
%% @code dmFollow | vendor/bilibili-mcp/mcp_server.py | async def bili_follow_dm_contact

%% dev.42: owner opt-in and verified lifecycle; not a platform delivery receipt.
%% @code ownerChat | lib/autonomous-planner.mjs | action:'talk_to_owner'
%% @code ownerBridge | lib/main-session-bridge.mjs | const initiateOwnerChat=

%% dev.44: opt-in owner policy and rate-limit recovery.
%% @code ownerContactPolicy | lib/owner-contact-policy.mjs | export function ownerContactPolicy
%% @code dmSentinel | lib/dm.mjs | export async function readPrivateUnreadCounts
%% @code socialSentinel | lib/dm.mjs | export async function readInteractionUnreadCounts
%% @code notificationSourceDev13 | lib/interaction-scheduler.mjs | const activeSource=getNotificationSource()
%% @code hostDmDelta | lib/dm.mjs | export async function readNewSessions
%% @code dmDeltaSnapshot | lib/dm-detail-queue.mjs | const mergeIncremental=
%% @code counterCompare | lib/notification-sentinel-state.mjs | export function createNotificationSentinelState
%% @code detailsOnChange | lib/interaction-scheduler.mjs | const categories=sentinelState.pendingSocialCategories
%% @code activeDmSentinel | lib/dm-autoreply.mjs | const nextOwnerUid=()=>
%% @code notificationManualCheck | index.js | const result=await interactionScheduler.checkNow()
%% @code networkPollBackoff | lib/network-poll-backoff.mjs | export function createNetworkPollBackoff

%% dev.59: DM/Comment keeps one model call with Life Voice, then seals exact expression without AI.
lifeOwnsSpeech["交互批处理中的 Life Voice｜有界自主读取循环及最终回复/沉默/延期"]
professionalDraft["DM / Comment 专业感知｜统一只读目录和实时菜单，不替 Life 决定沉默"]
socialProofSeal["LifeWillingness｜绑定账号/收件人/线程/正文；未消费过期可释放，已消费/旧未知需离线复核"]
lifeProofExpiry["过期未消费 proof｜先 settle(not-sent)，再清理内存记录"]
lifeAdmissionUsed["持久 used 标记｜最终执行校验前写入"]
lifeProofSettlement["发送路径结算｜提前退出 not-sent，异常 uncertain，平台回执 verified"]
shadowRetired["历史 social-shadow 样本｜active 模式不再调用第二模型；只读留痕"]
journeyGroups["鱼的记忆｜以同轮 video-round / Episode 精确回执分组，独立事件不硬连"]
professionalDraft --> lifeOwnsSpeech --> socialProofSeal --> lifeAdmissionUsed --> socialWrite
lifeProofExpiry -.->|只释放明确未消费的过期许可| socialProofSeal
socialWrite --> lifeProofSettlement --> receipts
shadowRetired -.->|不参与发送| journeyGroups
receipts -->|只有来源可证实时关联| journeyGroups
%% @code lifeOwnsSpeech | lib/interaction-batch.mjs | 你是大肥鱼的 Life 意愿与表达主体
%% @code professionalDraft | index.js | const generated=await interactionBatcher.generate({kind:'dm'
%% @code socialProofSeal | lib/life-willingness.mjs | function adoptSocialDecision
%% @code lifeProofExpiry | lib/life-willingness.mjs | const forgetOld=()=>
%% @code lifeAdmissionUsed | lib/life-willingness-admission.mjs | function markUsed(scope,token)
%% @code lifeProofSettlement | index.js | const lifeProofSettler=proof=>
%% @code shadowRetired | lib/autonomous-planner.mjs | outcome.result='social-signal-considered'
%% @code journeyGroups | lib/life-timeline.mjs | export function groupLifeTimeline

%% dev.57: local model failure evidence is neither Life intention nor permission.
modelFailureLedger["Life 模型退避账本｜失败分类/次数/下一次允许尝试；本次失败证据回传联系验收"]
modelHealthUi["管理中心｜安全错误证据、请求 ID、恢复时间"]
pluginStatusUi["插件状态｜只读资源与运行回执、原日志"]
modelHealthUi -.->|复用健康投影| pluginStatusUi
%% @code pluginStatusUi | index.js | /api/bili-duty/runtime-status
modelBackoffClear["主人确认解除｜只清理 Life 模型失败计时"]
planner -->|模型调用失败才记录| modelFailureLedger
modelFailureLedger -.->|只读投影| modelHealthUi
modelHealthUi -.->|主人确认，状态匹配| modelBackoffClear
modelBackoffClear -.->|不调用模型/不增加发送权限| modelFailureLedger
%% @code modelFailureLedger | lib/autonomous-planner.mjs | s.modelFailureEvidence={
%% @code modelHealthUi | lib/system-health-projection.mjs | title:'Life 模型失败 · 正在自动退避'
%% @code modelBackoffClear | lib/autonomous-planner.mjs | const clearModelBackoff=

%% dev.59: local Host-only model attribution, no additional AI call.
modelJournal["宿主模型调用归因｜账号隔离/耗时/错误分类，Headless 内部调用不包含"]
modelHealthUi -.->|只读本地调用记录| modelJournal
%% @code modelJournal | lib/model-invocation-journal.mjs | export function createModelInvocationJournal
modelRawDebug["开发版模型原文｜真实宿主文本请求/返回 · 临时轮转 · 完整开发导出"]
modelJournal -.->|独立原文诊断，不回流决策| modelRawDebug
%% @code modelRawDebug | lib/model-raw-debug.mjs | export function createModelRawDebug

%% @code accountChannels | lib/social-relationship-channels.mjs | export function createSocialRelationshipChannels

  inspectedSource -->|原机会/待办账本与视频读取证明| lifeEpisode
%% @code inspectedSource | lib/autonomous-planner.mjs | :beginInspectedOpportunity(outcome.id,readResult,accountBefore)

%% dev.12: the original planner keeps global agency while evidence novelty limits redundant local loops.
localNovelty["dev.12 新增公开证据才主动唤醒额外局部推理
无新增时保留未来独立选择"]
planner -.->|仅节省重复调用，不代替模型决定喜恶| localNovelty
%% @code localNovelty | lib/autonomous-planner.mjs | no-new-public-evidence
%% 2.8.2 PR-1A: bounded *prompt-only* context delivery; never a permission,
%% receipt, memory fact or autonomous decision. The original Life route stays.
contextDelivery282["模型实收上下文｜Episode/字幕/反思/记忆标记覆盖与缺失；只读、不存原文"]
contextDelivery282 -.->|仅向当前 Life 模型说明缺失，非授权| planner
%% @code contextDelivery282 | lib/context-delivery.mjs | export function deliverJsonContext

%% dev.6: explicit main-session progressive recall; voluntary revisit keeps Life agency.
  focusRecall283["主 Session／后台 Life 按需聚合清晰 BV；主人私密画面仅主 Session 本地反向检索"]
  focusRecall283 -.->|一次自主展开；原模型预算与原菜单；不增加外发权限| planner
%% @code focusRecall283 | lib/life-memory-gateway.mjs | function recallVideoDetails

  unifiedAssoc283["统一记忆层：深浅反向激活、跨经历联想及私信按需回忆；非授权"]
  unifiedAssoc283 -.->|只读思考素材| planner
%% @code unifiedAssoc283 | lib/memory-retriever.mjs | const contextualVisualRecall=

  persistentAssoc283["同一 Gateway：反思模型可选关系提议，公开清晰源与衰减核验"]
  reflection -.->|同一次反思，可不建立| persistentAssoc283
  persistentAssoc283 -.->|有界两跳，只读| unifiedAssoc283
%% @code persistentAssoc283 | lib/life-memory-gateway.mjs | function recordAssociations

  unifiedAssoc283 -.->|已核验公开召回候选返回；短期只读投影| neuralEvidence283
  neuralEvidence283["主人神经场：本地身份记忆；平台证据按准入；无来源不回填"]
  persistentAssoc283 -.-> neuralEvidence283
  growth -.-> neuralEvidence283
%% @code neuralEvidence283 | lib/life-memory-gateway.mjs | function neuralEvidenceSnapshot

  historicalAssoc283["已评估的清晰公开历史证据：已有向量优先＋轮换，最多4条，仅关联候选"]
  historicalAssoc283 -.->|同一次模型调用| reflection
%% @code historicalAssoc283 | lib/life-reflection.mjs | function historicalAssociationRows

  hostRestart24["独立能力确认→退出旧宿主→激活新代际"] --> autoSessionScope24
  childMode24["首次最终回执 + Python/MCP 平台与启动代际门禁"]
  hostRestart24 --> childMode24
%% @code hostRestart24 | lib/session-integration-policy.mjs | export function createHostSessionIntegration
%% @code childMode24 | vendor/bilibili-mcp/mcp_server.py | def _host_session_current

  ownerMemorySlot24["独立主人记忆：同一模型资源队列，无平台资源"]
  hostRestart24 --> ownerMemorySlot24
%% @code ownerMemorySlot24 | lib/life-resource-scheduler.mjs | const runOwnerMemory=

  revisitTurn25["跨轮原任务：主人/好友私信或 Life；一次可选公开缺口；旧观察优先"]
  focusRecall283 -.-> revisitTurn25
  unifiedAssoc283 -.-> revisitTurn25
  revisitTurn25 -.->|原菜单继续；重新核验| planner
%% @code revisitTurn25 | lib/video-moment-followup.mjs | export async function runContextualVideoRevisit
%% @code revisitTurn25 | index.js | const contextualRevisit=
%% @code revisitTurn25 | lib/owner-dm-agent.mjs | const priorGuards=
%% @code revisitTurn25 | lib/interaction-batch.mjs | row.revisitGuard=
%% @code revisitTurn25 | lib/autonomous-planner.mjs | const offeredRevisit=
%% @code revisitTurn25 | lib/dm-autoreply.mjs | const evidenceCurrent=

  ownerDmAI26["已确认主人任务 → AI 短摘要 → 同账号/原在线 Session 复核；失败不写回"]
  revisitTurn25 -.-> ownerDmAI26
%% @code ownerDmAI26 | lib/owner-dm-agent.mjs | const stillAllowed=
%% @code ownerDmAI26 | lib/main-session-bridge.mjs | const ownerDmWriteReady=

  guide27["首次完成凭据与实际就绪分离：升级不重走；必要缺项独立核验"]
%% @code guide27 | lib/first-start.mjs | const finishGuide=
%% @code guide27 | lib/first-start.mjs | const guideRequired=
  backupBrowser27["主人本机单文件备份管理：明确确认、只删选中文件"]
%% @code backupBrowser27 | lib/backup-rotation.mjs | export function deleteBackupInDirectory
  autoBackupVerified27["每日业务备份：同角色当日有效文件才轮换"]
  backupBrowser27 -.- autoBackupVerified27
%% @code autoBackupVerified27 | lib/backup-rotation.mjs | function verifiedAutomaticFile(
  recallDiag27["真实公开回忆：本次统计、24h/20条核验路径"]
  neuralEvidence283 -.-> recallDiag27
%% @code recallDiag27 | lib/memory-neural-projection.mjs | const diagnostic=

%% dev.27：公开显式回忆及视觉入口观察；本地路径有界保留、重启重新核验，不备份、不产生模型调用。

  unifiedPublicRead27["公开评论/私信：按需精确深层回忆，同账号与活体复核"]
  recallDiag27 -.-> unifiedPublicRead27
%% @code unifiedPublicRead27 | lib/memory-retriever.mjs | const readPublicVisualDetail=
%% dev.27: 主人/好友公开评论主动回忆复用原检索器，主人历史评论原文仍单独查成功回执；主人及好友私信可在原按需回忆预算内展开已提供的同账号清晰公开视觉经历（可选准确毫秒范围，最多2条有界描述，读取及送出前复核），后台 Life 的原单次深层回忆支持时间范围。原创视频评论仅在公开关联完整交付模型时记录真实召回；主人/好友评论按实际交付记录来源。沿用原权限、模型路由、回合及外发门禁，不开放评论补看、不扩大私密权限、不新增观察或持久关系。非视觉通用即时联想、反思通用主动工具、社会场景完整分页与全部自动上下文观察仍待统一。

  textBridge27["主 Session：公开文字或视觉候选 → AI 自愿提议 → 活体核验"]
  unifiedPublicRead27 -.-> textBridge27
%% @code textBridge27 | lib/memory-retriever.mjs | const confirmPublicAssociation=
  visualAi27["Session、私信、公开评论主动回忆：真实公开画面候选 → AI 确认才可回放"]
  textBridge27 -.-> visualAi27
%% @code visualAi27 | lib/memory-retriever.mjs | const offerVisualAssociation=
  socialVisualAi27["社交原模型续答：逐互动候选、实际交付、一次确认"]
  visualAi27 -.-> socialVisualAi27
  lifeAiPairs27["Life 与原创评论｜真实交付候选对、原模型可选确认"]
  visualAi27 -.-> lifeAiPairs27
%% @code lifeAiPairs27 | lib/memory-retriever.mjs | export function offerDeliveredLifeAssociation(
%% @code socialVisualAi27 | lib/social-context-assembler.mjs | offerAssociation=delivered=>
  reflectDetail27["本批反思可选一次公开深层读取；历史证据变化拒绝写入"]
  unifiedPublicRead27 -.-> reflectDetail27
%% @code reflectDetail27 | lib/life-reflection.mjs | const detailOffers=
  ownerPage27["主人私信同轮续页：原范围、宿主游标及原回合预算"]
  unifiedPublicRead27 -.-> ownerPage27
%% @code ownerPage27 | lib/owner-dm-agent.mjs | const page=step.detailNext
%% dev.27: 显式主 Session 普通回忆优先在余量内沿已有公开持久关系；无可用关系时，词法及已启用的原语义检索只提供同账号清晰、不同公开评论/交流经历的候选。两段实际交付且本主人轮次内由当前模型自愿提交关系类型、连续原文及简短理由才记录临时联想；同轮一次候选、5分钟内一次确认，重新核验账号代际及活体原文，不保存引文或理由，不自动固化；不调用独立联想模型，确认可能产生原会话工具续答。旧文字即时凭据仅兼容核验，主 Session 与主人私信的公开视觉回忆也仅提供候选：两段不同 BV 的真实画面实际交付后，模型可自愿确认五类关系及原文；原活体、账号代际和遗忘核验通过才记录 visual-ai-v1 临时路径。主 Session 复用原轮次凭据，主人私信在原四步预算内的正常模型续答中可一次提交；不另调用联想模型，不保存引文/理由，不自动固化。好友私信与主人/好友公开评论的主动视觉回忆也使用同一 AI 候选核验：仅在实际送入原模型续答的公开证据完整时，按当前互动发放一次5分钟凭据；批量模型结果逐 item id 隔离，未确认、失效或引文不符不生成路径。普通按需批处理的公开回忆观察移至实际模型交付前；不新增模型调用或外发权限。后台 Life 与两条原创评论链路现复用实际交付的公开视觉候选；最多3条已有观察可组成3对，原模型最终决定可选确认一次，容量已满也不阻断已有候选，原总回忆容量不变；记录候选、未提议、拒绝及确认诊断。其他自动上下文仍待统一。主人私信支持同轮已提供经历的深层继续读取：每页最多2条，宿主管理签名游标及原时间范围，仍受原回合预算；好友/评论尚无续页。公开反思最多提供本批3条已有深层附件候选，可自主请求一次读取并增加一次原路由模型续答；无请求仍一次模型调用；本批与历史证据变化均拒绝本轮写入，私密批次不提供该能力。神经回忆场增加人生反思来源；不记录私密回忆或推测模型内部采用。通用非视觉语义联想、其他场景分页及自动上下文观察仍待统一。

  ownerExplore51["主人分享探索回聊｜原来源与采样/活体核验，模型可沉默；原额度与意愿封装，真实回执才入账"]
  intentions -.-> ownerExplore51
  ownerExplore51 -.->|仅主人授权及原时段| ownerChat
  ownerContactPolicy -.-> ownerExplore51
%% @code ownerExplore51 | lib/life-experience-continuity.mjs | export function ownerExplorationCandidate
%% @code ownerExplore51 | lib/life-willingness.mjs | function adoptOwnerExplorationDecision

selfTopic55["自主公开主题：无旧契机也可选择；同模型隔离构思，原预算"]
planner --> selfTopic55 --> registeredRead49
selfTopic55 -.->|真实搜索回执才入原契机| lifeEpisode
%% @code selfTopic55 | lib/life-opportunities.mjs | const beginPublicTopicExploration=
attention56["原认知资源：当前社交模型需求 / 公平上限；安全边界让行，不伪造休息"]
episodeContinuation -.-> attention56
attention56 -.->|正常 Life 重新选择原契机| selection
%% @code attention56 | lib/life-resource-scheduler.mjs | const shouldYieldContinuation=
episodeContinuation -.-> decisionBoundary57
  decisionBoundary57["共同认知提交边界：调用前后核验"]
  episodeContinuation -.-> sharedCycle103
  sharedCycle103["共享工具循环：社交、Episode、反思及 Planner 原场景驱动"]
  episodeContinuation -.->|原目标、先入账再续行| sharedCycle103
  sharedCycle103 --> decisionBoundary57
  sharedCycle103 --> registeredRead49
  %% @code sharedCycle103 | lib/life-agent-read-runtime.mjs | export async function runLifeToolCycle
  %% @code decisionBoundary57 | lib/life-agent-read-runtime.mjs | export async function executeLifeDecision

%% dev.64：共享视频视觉模型按格号描述，程序绑定真实采样时间；社交视觉回执分别展示画面/语音与失败原因，未核验不写观看。
%% dev.64：Windows Ollama 端口冲突只读诊断；模型页不启动服务，人工恢复优先官方桌面应用，不终止进程或切换地址。

%% dev.94: selected native CPU provider via scoped host; existing evidence and Life boundaries retained.
%% dev.95: V2 native image acceptance uses the managed runtime; round closure waits for admitted observation exit; Life gates unchanged.

  reflectDetail27 -.->|原反思首轮与深层续步| sharedCycle103

%% dev.135 主 Session 双模式入口
%% @code mainSessionWorkCommand135 | lib/main-session-work-command.mjs | registerMainSessionWorkCommand
mainSessionWorkCommand135["DSH 原生 /fishforce 命令：仅绑定主 Agent，command/run + createUserMessage + agent.steer"]
%% @code mainSessionWorkBinding135 | lib/main-session-work-command.mjs | trustedMainSessionWorkCommandId
mainSessionWorkBinding135["真实命令来源绑定：当前 Agent、消息 ID、任务正文摘要及 commandId 与领取轮次一致"]
%% @code mainSessionWorkScope135 | lib/life-willingness.mjs | verifyOwnerWorkScope
mainSessionWorkScope135["外部写入：独立范围核验，保留对象/渠道/平台门禁"]
%% @code mainSessionWorkRead141 | lib/life-agent-read-runtime.mjs | executeMainSessionPrivateRead
mainSessionWorkRead141["内部读取：主 Agent 理解语境，原工具/账号门禁，无重复模型审批"]
mainSessionWorkBinding135 --> mainSessionWorkRead141
mainSessionWorkCommand135 --> mainSessionWorkBinding135 --> mainSessionWorkScope135
mainSessionWorkBinding135 -->|普通模式| intentions

%% dev.156: 原运行活动接收本次视觉失败/证据结果；主 Session 与行动树投影脱敏失败原因，原账号限期实际采样与正式图库分离。

%% dev.159: 本地低清/解码共用自然视觉主体提示，独立 DSH 保留精确协议；明确时间补看忽略宿主空候选占位。主 Session 原账号 SQLite 逐次观看回执持有本次已核验图库 ID，手账仅精确关联，不授权选片或写入。

%% dev.160: 主 Session 真实新局部补看复用逐次观看账本及本次图库引用；深层视图按真实时间范围归组。再次观看由 Life 自主选新范围或重看，不改变采样预算。存储预检与取消复用既有离线事务。

semanticAdmission170["必需语义模型｜实际文件、进程及推理就绪；启动暂停"]
semanticAdmission170 -.-> modelHealthUi
%% @code semanticAdmission170 | index.js | const semanticIssue=

%% 2.8.4: 绑定主 Session 的空闲维护独立于 Life 自主选择与记忆写入。
mainCompact284["绑定主 Session｜open/closed queued 逐项精确确认；重放拦截未覆盖范围／空来源及无效来源保留 unknown；完整待整理原始范围及同次来源核验／原事务互斥／Token 与有界记忆结算分离／native 遮蔽汇报核验"]
nativeCompact284["DSH preset 压缩服务｜原生事务、保留尾部和历史证据"]
mainCompact284 --> nativeCompact284
%% @code mainCompact284 | lib/main-session-compaction.mjs | export function createMainSessionCompactor
%% @code mainCompact284 | lib/main-session-source.mjs | async function recoverPending
%% @code mainCompact284 | lib/main-session-source.mjs | async function verifyCompactionHistory
%% @code mainCompact284 | lib/main-session-recovery.mjs | const confirmClosedQueued=
%% @code nativeCompact284 | lib/main-session-compaction.mjs | services.compaction.compactNow

%% dev.10 NET-02：主人确认手动结束限流后降频，仅共享账本私信档位/互动观察；强制冷却、独立通道恢复、预算及历史保留；模型/连接恢复分别原入口，不主动派发。

%% dev.10 停止状态：既有任务生命周期非互斥计数 → projectMasterPause → 管理弹窗/设置内联；不新增调度、授权或全局停止凭据。刷新配置发现关闭时沿用视频取消请求。

%% 2.8.6-dev.13 第六阶段：已核实私信处罚进入原 DM 写权限预检，保留入站观察/历史，技术阻断不重放；现有发送事务门禁不变。配置补齐原注册字段，运行摘要复用原处罚账本。

%% 2.8.6-dev.13：共用宿主文字任务路线、自检参数与独立记忆本进程宿主验证；多图桥接保留输入顺序。Life 单次视觉及固定图自检已优先走宿主；旧整轮视频 Headless 与首次引导依赖仍存在，尚未退役，不改变 Life 自主选择、工具权限及回执。

%% 2.8.6-dev.13：宿主多模态经专用只读 Python 取帧、原预算和分镜校验；固定原图自检人工确认。旧整轮与旧宿主 CLI 仍未退役。

%% dev.13: continuation shortlist at menu only; exact intention lookup retains canonical candidates. Observer detach publishes state; lane-only catch-up has guarded receipt.

%% dev.14 接收就绪及健康投影续批：当前绑定账号核验后真实收帧、官方监听接入，原有效 HTTP 计数写账后即可独立交接对应通道，不等待新私信/业务通知；不伪造提示、未读计数或消息。连接、观察器、账号代际变化废弃旧证明；真实提示、原30分钟起详情一致性核对及读取保护保留。已有共享预算临时暂停后，原浏览器维护入口优先恢复，恢复期间常规 HTTP 不抢先；明确/历史平台拒绝仍仅允许原确认核验。健康卡区分接收、回复开关、当前传输、读保护、历史计数及视觉资源；关闭回复仍保留待核对义务，禁止自动生成/发送。原模型顶层菜单候选列表投影为 choices:[{id}]，明确输出单数 id，内部合法目标及已有只读单元素 ids 兼容不变。无新增自然语言固定行为规则、调用、平台额度、轮询间隔或外发权限；真实宿主、B站、浏览器及模型复验仍待验。releaseReady:false。

%% dev.16: 原 replay ledger 按语义关联轮次记录 durableOutcomes，retry-single 未决；不提供压缩证明。

%% dev.22 后续：B站不可用时不伪装 autonomous-life。已验证的 memory-foundation standalone model → 同一 AutonomousPlanner 的 owner-idle/skip 本地分支 → 独立 local contactScope → 原主人联系账本/宿主精确恢复；B站 collect/deliver 与平台工具保持关闭。schema 默认值不构成主人联系同意，必须有显式保存证据。
subgraph localOwnerLane286["无 B站本地主人联系｜memory-foundation，不开放平台工具"]
  localOwnerScope286["主 Session local scope + 明确保存的主人联系许可"]
  localMemoryRoute286["standalone memory host route｜精确模式/修订/绑定代际"]
  localPlannerLane286["同一 AutonomousPlanner｜owner-idle / owner-silence / skip"]
  localContactScope286["Main Session Bridge contactScope｜不使用 B站 UID"]
  localHostRecovery286["原生工作区登记的精确 Session ID 恢复"]
  localPlatformFence286["B站 collect/deliver、DM、评论、视频仍关闭"]
end
localOwnerScope286 --> localMemoryRoute286 --> localPlannerLane286 --> localContactScope286
localContactScope286 --> localHostRecovery286
localOwnerScope286 -.-> localPlatformFence286
localPlannerLane286 --> ownerQueue
%% @code localOwnerScope286 | index.js | const localOwnerContactScope=()=>
%% @code localOwnerScope286 | lib/local-owner-contact-scope.mjs | export function resolveLocalOwnerContactScope
%% @code localMemoryRoute286 | index.js | async function invokeMemoryPrompt(
%% @code localPlannerLane286 | lib/autonomous-planner.mjs | const tickLocalOwnerContact=async
%% @code localContactScope286 | lib/main-session-bridge.mjs | const contactScope=()=>
%% @code localHostRecovery286 | lib/main-session-bridge.mjs | const recoverBound=async
%% @code localPlatformFence286 | lib/main-session-bridge.mjs | const autonomousLife=()=>

%% dev.23：完成待办回访已成为普通 Life Planner 的匿名候选；不再运行独立回访定时器或第二次 LifeWillingness 投票。未选中不改原账本；选中后复用原锁、权限、发送与回执。手动复核仍是显式人工入口。
subgraph unifiedTodoFollowup286["dev.23｜普通 Life 决策统一考虑待办完成回访"]
  todoFollowupCandidate286["只读候选｜opaque ID + 原渠道类别 + 收件人类别"]
  todoFollowupPlanner286["同一 AutonomousPlanner｜followup_todo / 其他生活机会 / skip"]
  todoFollowupAdoption286["adoptTodoFollowupDecision｜采用同次选择，不另做意愿投票"]
  todoFollowupTransaction286["原回访锁与账本｜重验来源/证据/账号/授权/静默/额度/回执"]
  todoFollowupManual286["显式手动检查/逐条重新考虑｜人工触发例外"]
end
todoFollowupCandidate286 --> todoFollowupPlanner286
todoFollowupPlanner286 --> todoFollowupAdoption286 --> todoFollowupTransaction286
todoFollowupManual286 -.-> todoFollowupTransaction286
%% @code todoFollowupCandidate286 | lib/owner-todo-followup.mjs | const listCandidates=()=>{
%% @code todoFollowupPlanner286 | lib/autonomous-planner.mjs | export function plannerActionMenu
%% @code todoFollowupPlanner286 | index.js | getTodoFollowupCandidates:()=>ownerTodoFollowup.listCandidates()
%% @code todoFollowupAdoption286 | lib/life-willingness.mjs | function adoptTodoFollowupDecision
%% @code todoFollowupTransaction286 | lib/owner-todo-followup.mjs | const tickScoped=async
%% @code todoFollowupTransaction286 | index.js | runTodoFollowup:async({candidateId,reason,isCurrent})=>{
%% @code todoFollowupManual286 | index.js | ownerTodoFollowup.tick()

%% dev.22 正式续批：已入账 fresh 观察的原 ID 随分享决策与已核验 Episode（含完成观看待办）进入原管理时间线；仅 owner 显式投影并精确读取当前清晰经历，旧记录/缓存/遗忘/不匹配回退，画廊独立。无新增行为候选或权限。
%% @code discussionChoice286 | lib/autonomous-planner.mjs | const discussionOffer=

%% dev.22：独立字幕/机器转写沿原同次已准入观察 ID 进入原 Episode/分享决策与主人时间线；采样器、官方字幕返回实际 CID，原清晰经历持久化真实采样时刻及文字时间跨度，遗忘不恢复；已知不同 CID 不作时间邻近拼接。ASR 实际 CID 和全部入口实机仍未签认。

%% dev.22：原 ASR 下载的单视频提取器同次 CID 经原转写回执、缓存及 MCP 传递到既有证据；缺失或冲突保留文字而不补造分P来源；不增加下载、读取预算或权限。

%% dev.22：原局部焦点回执保留实际 CID；已知不同分P的全局与局部描述独立保留，不进入同源整合或旧缺口修订。缺失 CID 沿用历史兼容路径；无新增模型、队列、权限。

%% dev.22 视频观察收口：同账号同权限域的 BV/CID 活体观察按真实分P分组；无 CID 的旧观察独立，不以时间相同合并缺口。精确来源详情、候选与神经投影复用原经历及原预算；同 BV/时间的旧模型菜单只提供一项可核验父经历，不新增选P协议。主人批准的手动遗漏私信复核取消固定72小时来信年龄，原单联系人50条快照、二次确认、授权及未知发送冻结不变。

%% dev.22 单条未知私信：主人显式核实原事务及最新单来源平台快照，只结算已核实历史，原事务键不重用；原失败另行通过遗漏复核和 Life 原意愿/权限/预算。历史警告带原时间，与当前平台限制分离。

%% dev.22 主人私信公开工具续行：同次已核验作者投稿可提供新 BV；仅未尝试候选在原读取预算内重复资料核验。真实全局采样锚点复用原局部规划、视觉租约和 CID 回执，异源/未知不声称同分P；无新写入授权。

%% dev.22 主人私信有限写入首批：原统一终止选择、当前来信明确委托及已核验 BV -> 原 Life 接纳/原私信领取 -> 原 MCP 精确一次性提交与真实回执；点赞/指定已有收藏夹/核验作者关注，未知不重试；正文类跨渠道外发尚未接通。
```

## 二、八类候选细目

```mermaid
%% dev.4: 原已核验评论好奇线索的主观问题/时间进入原 Planner；现行节点、优先及事务不变。
%% 2.8.7-dev.4 接续：现有情绪标签与累积正负度分别解释为柔性语义线索，不改变持久状态、衰减或意愿；真正多时间尺度情绪与精确来源契机仍为设计。反思证据仅索引请求别名，原完整维护和首行/隐私语义不变。
%% 2.8.7-dev.4 接续：owner-idle 可从原 Gateway 复用已确认的本人公开评论/回复；模型前后及选中交流派发前重新核验原记忆 ID/内容、账号代际和授权，不注入他人原话或私密材料，不将历史背景伪装成新事件。精确视频事件及原账本不变；情绪、反思完成契机仍待。
%% dev.22 §69：原生 Episode 三类精确写入复用原 Life seal、跨语言执行器、账号/权限/额度与独立回执；梗图绑定真实字节摘要和原文，收藏夹/取关绑定原自主来源及创建/关注证据。旧未知来源不准入，不新增批量动作、模型审批或主 Session/社交裸写工具。
%% 2.8.6 正式版审计：私密经历提取的既有可选 emotion_imprint 示例明确字段，仍由模型独立判断，不补造印记，不改变存储、衰减及遗忘。
%% dev.22 §68：明确新入选回执复用原相遇账本与共享预约，同 BV Episode 得到脱敏相遇快照；原自主关注配置与收藏夹清单预约恢复，未扩展梗图、删除、取关写入凭据或新增职责节点。
%% dev.22 §67：Episode 消费已保存的阅读/挑选软参考与已批准评论 style，复用原公开表达语境；单项/组合内部阻断码沿原脱敏轨迹，原权限、事务、预算及未知冻结不变。
%% dev.22 §53：自主动态沿原小时/评论机会、原 Life 协调及草稿/发布链路；同一公开选材有界摘要及活体复核，分段脱敏诊断，原额度/时钟/权限/未知保护不变。梗库原已审核快照 UTF-8 传输，原容量/候选页不变。
%% dev.22 §44 有限行动及动态结算：主人私信原稿菜单复用原活体来源复核，作者动态保留精确字符串 ID；Python 原暂停/测试隔离守卫在 SQLite 额度预约后再次复核，子进程异常按原生命周期释放；原预约行精确返回，明确未发与未知分别结算，组合未准入子项记录未发，原停止及防重不变。
%% dev.22 §42 经维护者明确批准：公开作者动态列表经共享读预约与匿名 SDK，只返回精确作者的首批公开条目；主人私信本轮已核验目标和原文委托下支持原评论、指定好友私信及已有动态草稿发布，单次 Life 选择可携带原组合上限内不同动作，各子项独立精确凭据、顺序提交和回执，任一非 verified 即停止且原未知不重发；无 B站本地原主人联系许可覆盖真实主 Session 静默来源，不开放平台能力或改变联系节奏。
%% dev.22 §41 检查点：主人私信有限平台行动、记忆及待办写入的实际回执与此前公开读取事实贯通原终端表达、拒绝披露后的隔离表达及事实修订；终端阶段不恢复旧工具菜单或再次接收待办。私密反思只按真实持久化回执中的原证据键关联领悟，未被采用的候选标为已评估而非形成领悟。原作用域、权限、意愿、预算、未知保护和模型轮次不变。
%% dev.22 §40 检查点：主人私信新公开搜索有效入场即清除旧可执行目标，失败仍保留此前真实只读回执；观察详情绑定原实际图像字节与主人轮次，沿既有回忆/发送守卫复核，原图过期、撤权或换轮不交付旧表达；有限平台行动、记忆及待办写入后共用终端表达投影，已取得事实保留，不再展示可操作菜单。原权限、预算、意愿、写入回执及未知保护不变。
%% dev.22 §39 正式交付：生活动态沿原草稿预约、独立平台回查、原 Life 完成回执与后续互动贯通；异步发布仅合并同预约行，保持其他并发草稿/核验与额度记录，原未知不重发；核验绑定当前账号、代际、动态 ID 和原正文。已确认的本人动态仍用于精确评论区定位，必须独立核验平台作者及目标；主人私信原自愿近期活动读取可提供当前账号已确认动态（仅原核验时事实，不保证本轮可见），原权限、读取额度和意愿不变。
%% dev.22 累计交付：主 Session 公开/主人私有视觉反向回忆通过现行宿主回调绑定原选中来源，公开原 Gateway 投影及联想证据保持、私有仅本地原选中片段指纹，不重排、不追加后来的观察；原私密读取许可结算及工具返回前复核。画廊详情与原附件准备复用同轮现有精确图像来源校验，绑定实际图像字节，过期、失效或换号时不返回旧详情或附件描述；宿主已准备的附件不等于送达，不删除宿主已保存文件或撤回已交付内容。无新增工具、模型调用、平台读取、固定行为规则、预算或权限；本地 owner-idle/skip 范围不变。
%% dev.22 多专项续批：带平台主 Session 静默续聊绑定原选择来源；好友主动联系沿原预约/代际/许可/共同经历守卫至实际提交，换号不向新账号结算；主人私信行动后只读事实与真实回执共同供最终表达，不恢复旧菜单；主 Session 深层回忆绑定实际返回片段，原读取结算及返回前活体复核；原预算/权限/意愿/协议保持。
%% dev.22 主人私信公开读取续行：同轮真实搜索/投稿候选及已核验资料快照随原回执保留；选择新作品或资料失败不覆盖原事实，旧回执不恢复旧目标/权限，原预算及写入事务不变。
%% dev.22 主 Session 普通/日期范围/分类浅层回忆：原长期/Gateway 来源凭据复用，原读取许可结算与挂载工具返回前复核；不撤回已交付宿主上下文，深层详情/附件/自动注入仍开放。
%% dev.22 主人私信普通经历/精确 BV：原 Gateway 投影绑定原经历 ID/阶段/内容指纹，聚合继承实际成员；原检索守卫贯至现行回复/提交，旧证据不借新观察，主 Session 等其他入口仍开放。
%% dev.22 主人私信普通长期事实/私人领悟：原选择 ID 与内存指纹复核，经现行互动批处理/原回忆守卫到发送提交；原自主披露、权限、预算、回执不变；聚合经历等仍开放。
%% dev.22 动态新草稿：原公开 clear 经历 ID/有限投影摘要绑定，模型返回及 Node 发布前复核；同 BV 新经历不替代原来源，旧稿兼容不补造；原权限、预算、发送回执与未知冻结不变。
%% dev.22 主动视频分享：原最终链接正文先于 Life 选择，复用一次性 sealedSocial 绑定原收件人/来源/正文；原许可与活体选片守卫贯至 MCP 提交，原事务与未知冻结保持，职责拓扑不变。
%% dev.22 私信逐气泡：原 P6/联系人许可与活体回忆守卫共同贯至 MCP 实际提交；原账户、事务、防重、未知冻结保持，职责拓扑不变。
%% dev.22 主人私信公开工具续批：原有界 Life 读取循环按真实候选提供搜索、资料、讨论、全局观察、作者公开资料与近期行动回执；原权限、视觉租约、作用域及真实经历回执保持；不授予任何平台写入。
%% dev.22 维护者批准 B：同联系人活体私密回忆经原 Life 自主披露及发送前来源守卫；公开语境隔离；原 MCP 回复提交及异步气泡复核保留既有事务。A 有限工具自主 Agent 已获批准，现行统一私信循环接六项公开读取；写入仍待收口；职责拓扑不变。
%% dev.22 已批准主动讨论解耦：阅读仅构成本次临时候选，Life 明确选中一个精确引用才交原评论执行器；旧无选择凭据积压不派发，真实入站独立，原额度/权限/回执不变。
%% dev.22 公开讨论续批：原账号已确认回复账本投影作品/账号/主动讨论聚合进度，真实入站与自主阅读区分；原自动社交许可重验、主动讨论不享入站节奏豁免。原意愿/额度/事务不变。派生 Embedding 文本截断及本地请求规范 Unicode，不改原记忆。
%% dev.22 正式续批：私信部分观察沿原分享决策最小采样回执进入原时间线及同次 Gateway 投影，保持原失败/语音分类；主 Session 原批量核验窗口回调复用主人手账，绑定与原视觉/账号代际及 fresh 检查保持，不改预算、Life 选择、权限或原完整观看判定。
%% dev.22 续批：原分镜部分核验证明进入同次内部回执和原 Episode 独立时间线，完整观看、原汇报、去重、意愿及权限不变；独立补看保留原协调器已准入待补偿引用。
%% dev.22 续批：已准入待补偿观察保留同次引用，清晰证据仍由 Gateway 精确回读；原 Life 自主局部补看独立投影实际窗口与采样，不改意愿、计数、模型上下文、汇报或权限。
%% 本次恢复续批（2.8.6-dev.22）：原同轮普通 Planner 菜单的其他动作类别只读投影到 Episode 续行，不含目标/身份/私密主题/授权；原 stop/skip 暂停语义与下一轮候选复核不变。公开表达复用统一 Life Voice 语义上下文，区分诱导内容与自己的独立意愿；原外发许可、证据、预算、事务及未知冻结不变，不加词表、配额、第二次模型或调度。真实模型与平台验收待。
%% dev.21：原 owner-idle 候选以已接受同日联系后继派生，捕获身份并执行前精确重验；原 unknown 冻结、授权、额度、冷却与回执保持；整体方案可保留其余设置，原配置事务不变。
%% dev.20 后续：整体方案复用原管理配置规划→账号/能力/配置修订与明确授权→persistCfg；预览无写入，无新模式/调度/记忆账本；无平台仅记忆配置，运行职责拓扑不变。
%% dev.20：自定义主人联系最短1分钟、0=不限量；共用原账本保留当前日与未知/部分回执，原授权、时段、冷却、同源防重及架构拓扑不变。整体引导方案仅待评审。
%% dev.19 当前：原生压缩与自动记忆互斥事务，核验原始事件接口，压缩后 Token 回读；精确成功 checkpoint 的原始文本可有界补记，unknown 不重放。以下旧门禁注释为历史。
%% dev.18 实机续修：宿主恢复使用工作区登记原生完整 ID，保留脱敏失败码；新装默认自动向主 Session 汇报，旧关闭保留；首次引导直接选择平台，演练不修改实际能力，原重启门禁不变。
%% dev.18 实时主人原始内容形态核验复用历史 sourceTextDigest；缺失保持 unknown，后续轮正常，非完整压缩结算。
%% dev.18 反馈：已核验主 Session 主人/助手语境；清晰私有通用经历来源投影；本次行为模型失败证据进入原联系验收，非宿主恢复回执。
%% dev.18：联系验收保留具体阻断码/原绑定状态，原注册 Agent ID 核验；历史排除仅未覆盖区间 unknown，压缩保护不变；独立记忆不依赖平台，原自主桥仍依赖 platformReady。
%% dev.17 来源一致性：实时与历史复用原可信主人 principal 判定，委托输入完成范围沿原空来源 unknown，投影复核；真实后续轮正常整理，原压缩保护不变。自动记忆与生活汇报收集/投递独立；quiet-hours 原准入不变。
%% dev.17 实机反馈内部续批：短暂停顿：真实多气泡续步 ID 关联原主人轮，最后气泡完成后起算原停顿；当前和近期同 surface 已核验交换共用原4200字符预算，不增加固定时间/预算。显式本机主动联系验收仅复用 Life 原 owner-idle/skip 候选、原额度/绑定/权限及真实排队事务，不结算其他机会；自动记忆写入独立于可选生活汇报桥。公告镜像成功而官方待核验分别展示；不改变网络或公告权威。好友分享原离线回归继续，真实宿主和自然分享待验。releaseReady:false。
%% dev.17 来源竞态：同绑定真实 surface replace 更新进程内修订，异步正文快照前后复核；陈旧 source-changed，原 append、pending/unknown、不重放及 memory-unsettled 保护不变。
%% dev.17 本次阶段交付：短暂停顿真实当前/上一轮文本精确回读，仅独立私密意愿输入；好友视频分享原核验草稿进入专属意愿；原权限/仲裁不变，fence 未决保留，不是压缩证明。releaseReady:false。
%% dev.17 续批：宿主按需恢复独立默认开；仅原联系已选或到期静默汇报，原注册 Agent 回读、账号绑定授权复核；不改压缩保护。
%% dev.16 阶段交付：原同批精确活体回执在后续 writer 失败出口亦复核；无正面回执仍未决，不提供压缩许可。
%% dev.17 阶段交付：历史替换按 surface 位置核验；原精确指纹回读开放/闭合 queued；原计量绑定确切 Session 对象。未开放后台恢复与主动压缩，releaseReady:false。
%% dev.17：同账号活体 clear 精确回读新闭合 queued 全部指纹，原未决计数精确结算；旧聚合未知不升级，非压缩证明。短暂停顿一次性预约标记原真实合格意愿及事务，顶部五态只读投影；额度不变。releaseReady:false。
%% dev.16 续批：owner 手账以既有 opaque ref 精确同账号关联已核验分享公开标题/BV，不扩展留存或读取私信；同批未决 proposal 在来源关闭前可原锁精确回读活体回执，旧聚合未决/压缩保护不变。
%% dev.16 续批：部分写入失败不抹去其他轮的完整关联回执；原历史分页补齐同轮同step工具call/result最小引用，原文本投影/防重放账本/压缩保护不变。维护者已确认恢复在线补投2条、剩余0；独立联系/短暂停顿/宿主计量待正式交付后实机。releaseReady:false。
%% dev.16 续批：维护者批准经历桥/主动联系/短暂停顿独立授权，原绑定、账号、Life 意愿、额度及未知事务保留；同源 model-input 标记实际主联系候选。原 memory-unsettled 保留写入禁令；同 agent/seq/阈值只读宿主计量不构成结算或压缩许可。真实补投、联系及压缩仍待实机。releaseReady:false。
%% dev.15 实机诊断续批：原主 Session 维护周期独立记录五态及配置变化，原静默投递回执记录真实结算/受阻；轻量目录投影状态与现有开关限制，不新增调度、模型或权限；既有联系准入与同步桥耦合待明确批准解开，架构接线不变。releaseReady:false。
%% dev.14 跨会话续批：已核验全局/局部观察统一非枚举内部回执，原包装保留同次 ID，指定时刻手账与经历共用 ID；缓存不造新经历、画廊失败独立。原回访 scanReady 供执行与无副作用候选预检；普通 Planner 尚未消费，不代表统一模型、持久时间线或发布验收完成。releaseReady:false。
%% dev.14 统一观察续批：社交、Life 与明确选择画面的自主计划复用视觉准入及同视频租约；实际视觉阶段结束释放共享槽，仍跟踪整个结算生命周期。统一全局内部操作 ID 与经历写入、主 Session 原观看记录；fresh 同账号精确回放引用由同一投影函数消费。明确 standard/deep 的计划仅在原视觉证据核验成功后完成，skim 仍是资料读取；真实新观察沿原深层记忆与计划 Episode 结算，缓存不产生新观察。保留原12秒等待、容量、重试、权限与账号保护；独立局部补看全场景回执仍待收口。
%% dev.14 公开观察回放：四处真实观察保存收口至 life-video-gallery.settleVerifiedVideoReplay；现有账号/授权/视觉证明与 fresh 状态核验后保存同次采样的回放并发布原活动回执，先于共享 Episode/手账绑定；分享者关系不决定公开画面回放，非主人分享关闭临时原始失败文字保留，主人诊断独立。既有12小时/容量、模型/平台预算及隐私门禁不变；缓存/失败不生成新回放，保存失败不伪造经历。其他非 Episode 的长期时间线归一仍待设计。
%% dev.14 正式累计交付：原待办与回访持久化实现归入 life-plan-store.mjs，原文件、版本、容量、锁和未决事务保留；无磁盘迁移。技术恢复与自主延期各用原三次边界，未分类历史尝试保守占用两类预算，六小时与七天边界不变。既有 LifeWillingness 同窗回访候选只公开已核验完成数，不混入原请求/私下经历；整窗不行动或选择其他候选不消耗回访预算，不归因某个联系人被拒绝；普通 Planner 与回访全部候选仍未合并为一次模型调用。互动唯一合法 JSON 前置说明兼容，原 ID/权限/回执不变。命令行导出 401 时使用标明年龄的本机聚合采样，保留主人认证与非实时区别。
%% dev.14 计划接续续批：原独立待办回访定时器物理移除，原 Planner 生命周期内单时钟按原两类到期时间串行检查（启动5秒回访、60秒生活检查、原可配置回访间隔），不积压补跑。手动检查及原独立授权/冷却/未知回执冻结保留；尚未将回访合并为同一次候选模型投票。原待办账本新增当前账号 Life 计划视图，候选、未来预约、完成证据和执行读取共用真实计划记录，不复制或迁移历史账本。技术失败独立持久化 retryAt 与计数，自主延期单独计数；兼容旧 nextAt，不猜测历史来源，原总次数上限、六小时等待和七天期限未改。未签认独立技术恢复预算、统一候选决策、存储物理迁移和实机。
%% dev.14 回访结算续批：原 Life 对含回访候选的有效 skip/defer 返回自愿来源，准入/竞争/模型失效与表达失败不冒充自愿延期；原账本登记实际来源和下次检查依据，旧记录无来源不猜测，达到原次数上限只记停止自动回访，不记录为多次主动拒绝。保留原次数、间隔、期限、独立调度及发送/未知事务冻结；技术失败独立恢复策略仍待批准。
%% dev.14 经历驱动交流验收续批：原同联系人真实公开经历的既有有限抽样描述与标题/帧数一同进入已有授权的熟人候选，Life 在决定联系前即可考虑话题；描述为不可信数据而非完整观看、逐帧事实或指令。原执行前经历/权限复核、意愿、预算、冷却及事务不变；决策轨迹只记录 friend-shared-experience 来源类别和既有外发技术失败码，不记录正文。
%% dev.14 待办回访接续：原请求主题、已有成功只读回执数量及现存相关经历在原 Life 意愿判断之前进入同一联系人语境；相关经历为不可信联想资料，不代表完整观看或原请求全部完成。合并候选不传递该私下语境。缺少两类证据时沿原延期结果而不先调用意愿模型；已有证据在选择与表达、实际派发前复核，原表达不进行第二次意愿投票。独立回访调度、历史账本、权限、冷却、发送及未知冻结保持不变。尚未统一 Planner 调度或迁移数据，真实模型及原生评论/@ 接管仍待实机，releaseReady:false。
%% dev.14 意愿语义续批：普通机会不等于承诺；保留 owner 来源与自主接纳区别，私信事实修订沿原上下文路线；不新增调度或外发。
%% dev.14 自然社交续批：已核验的分享视频实际观察、成功写入公开经历后，原 Episode 观察步骤保留精确记忆引用；仅同账号、同分享来源、同联系人、仍有效的公开经历可进入原已有授权的自主联系候选，作为可选话题；执行前重新核验，遗忘、撤权、错人不投影。不新增回访队列、意愿权重、外发许可或模型调用。普通兴趣与明确自主承诺区分，未观看不等于不能观看；旧自主待办及其完成回访保留，不强制汇报。
%% dev.14 三通道能力对等续批：原生同账号通用命令候选请求原双 lane 未读刷新；同账号有效心跳与完整计数写账后按连接交接，不等待新评论或@；逐类业务仍待实机核验，断开或拒绝保留原保护；纯刷新不假设私信发件人。公开分享的可选视频观察/延期按既有同源只读许可（含获准陌生人），不授予私密读取、外发或主人权限。线下夹具通过，真实评论/@ 原生帧和各类交接验收仍阻塞发布。
%% dev.14 视觉连续理解：每张分镜保留经原格号/时间核验的可选摘要，按采样先后归纳变化；现有全局/局部证据整合沿用视频模型无工具文本调用。摘要不替代视觉格、截断不视为完成，Life 意愿与预算不变。 已解析的分镜摘要在原长度上限内保留至分镜交接和简短 Life 决策语境；不生成额外摘要、不改变证据结算。
%% dev.14 社交接续：同轮明确选择的已核验公开视频兴趣（不要求发出回复）进入原公开 Episode；分享链接选择可复用已核验资料。原授权、普通预算、视觉门禁、未知外发冻结不变。诊断调用与预约分开，子只读回执与后续协议失败分开。
%% dev.14 历史迁移：原生私信 WebSocket 已接生产调度，联系人进入原详情队列，评论原固定 HTTP；Life 候选、意愿、权限和回执归属不变。
%% dev.14 维护者批准旧 DSH Headless 生产执行退役：只允许宿主模型；旧模型同步拒绝，旧 CLI 证明不能授权；视频日报生成及展示退役，保留真实运行诊断/回执、历史归档，Chromium 不变。实际宿主升级与视觉验收仍待完成。
%% dev.14 Headless 退役续批：独立宿主记忆真实路线验证后原 first-start 持久迁移标记，不借旧 CLI 回执；原报告读取意愿账本逐项写入结果及已核验独立字幕/转写来源，精确日入选数来自原 SQLite；只读报告不授权行为，代际/开关失效丢弃，旧兼容及实机门禁保留。
%% dev.14 自主生活停摆续批（实机验证候选）：普通手动考虑与自动生活复用同一合法公开搜索、Episode 续行菜单及执行路径；专用待办、分享、匿名社交及视频入口继续原范围。普通决策和 Episode 续行按真实候选提供说明，合并重复提示，保留核心人设、模拟状态、休息决定、动作契约、账号、权限、原预算和回执。无新增固定行为、调度器或普通轮次模型调用。12月9日日志五次 skip 尚不能归因到单一因素；同源离线装配及执行回归不等于真实模型行为恢复，releaseReady:false。
%% dev.14 普通 Life 输出字段按实际动作菜单呈现，首页 action-only 由原入口绑定能力，续行使用精确 id；原权限及休息契约不变。
%% dev.14 接收流量续批：相应 lane 已就绪且官方监听接入时，专用浏览器冗余详情及无刷新义务的计数 GET 先于预算取消；原宿主核对、断线补偿和拒绝保护不变。历史拒绝恢复与普通冷却分别诊断。
%% dev.14 接收流量续批：当前账号私信 push 已核验且官方监听接入时，专用后台浏览器 get_sessions 在占用原预算前取消；宿主继续按需发现与补偿。启动/断线恢复原门禁，保留平台拒绝；浏览器响应及限流日志区分来源。
%% dev.14 语义续批：普通生活明确评论/写作/发出前检查不构成浏览观察的前置条件；匿名关注同样区分后续表达。原人设原文与人格预算不变，说明在决策提示中独立提供；不新增行动、权限、固定行为规则或调用次数。真实模型长期停摆仍待验证。
%% dev.14 生活决策预算续批：planner 保持1900/1100原上限与原权重，将短段未用预算返还尚未完整投影的原人格段；情绪读取失败不清空整个角色，原结构化模拟状态按实际模型输入记录状态/有限数值及人格段总长，不保存提示词、历史、私人来源或推断休息原因。核心人设原文、成长阈值、意愿、调度、外发权限不变。
%% dev.14 生活决策场景修复：原统一 Life Voice 按 planner 场景及普通1900/匿名1100原预算组装同一人格、成长与模拟状态，不注入聊天专属表达节奏；按真实菜单提供对应说明，解释 resume_episode 进入后续决策而非自动观看。原执行权限、选择休息、模型路线及调度不变。
%% dev.14 续批：自然 15/200/20、安静 30/160/30，活跃不变，旧配置显式选档迁移；额外私信续想使用原同会话历史与本轮真实回执，公开主题构思复用已开启的公开探索主题，技术拦截记录具体代码，不增加调度、平台读取、模型调用或外发授权。
%% dev.14 社交基础语境修复：原私信详情快照按同账号同 UID 临时合并双向历史，复用原期限及配置；精简模型恢复时间锚点；视频/动态主评论、父评论、邻近回复独立于扩展视频资料投影至首次社交决策。原按需读取、意愿、去重及外发保护不变。
%% dev.14 故障审计修补：原公开探索意愿主题及已核验标题作为公开检索线索，私密分享意图不进入新增检索；候选协调后截取原四条，原线索源既有六条上限；只展示实际可用的相关动作说明。
%% dev.13 Go/NEXT 恢复续批：维护者批准仅 Go 本机 Linux ARM64 UID=0（宿主 DSH_GO_RUNTIME_ROOT 标识）关闭专用 Chromium 沙箱；安装验证与实际扫码/核验/CDP pipe 使用同一策略，其他宿主不变。升级时已有缓存仅本地自动复验，不额外 pip/apt/下载，通过后原会话按维护节拍恢复，失败 HTTP 备用。NEXT 及无旧 admission 的官方新宿主显式打开时先请求当前根登录（无旧端口/Token 缓存或跳转片段），再由干净引导页等待实际 owner HTML，403 与凭据异常仍拒绝，细分失败原因；rc.5 保留原官方入口。宿主模型可用或已迁移时，旧 Headless 来源能力编辑入口也不可写，不新增模型调用，不改变 Life、账号、平台预算或外发授权。独立媒体回执、完整工具漏斗、旧 CLI 物理退役与 Go/NEXT 实机验收仍待完成。
%% dev.13：旧候选自主核验成功与原生 Episode 同一账本提交，继承原入选时间和 BV；当前一次性评论票据消费后、授予执行 grant 前与旧恢复共用 SQLite 条件结算。原视觉、账号、额度及外发回执不变。
%% dev.13：旧兼容评论恢复最终 want/pass 先由宿主原 SQLite 条件事务结算后才返回；仅旧 pending 恢复，当时原生候选仍只读，账号代际绑定、未知结果不重试、不生成发送回执。
%% dev.13：原生探索报告与 Life 反馈区分真实首页发现、旧轮入选接续及来源未知的旧记录；原账本保存首页来源和评论读取条数，历史缺项不回填，视觉仅累计可信采样格数。管理中心「插件状态」按宿主日期手动只读查询原 report 接口的 episodeOnly 视图，不读取旧报告文件，不扩大权限、网络、预算或意愿；旧完整工具漏斗、评论恢复及 CLI 退役仍待续。
%% dev.13：旧整轮报告迁移续批，首页初次发现与补充候选分别在原 LifeOpportunities 的既有 episodeHistory.videos 保留真实快照，旧合并候选不能反推单步来源；原 /api/bili-duty/report 在原主人、同源、账号代际及报告开关内增加独立 episodeReport 只读投影，按宿主本地日统计保留的探索步骤和不同 BV 的回执，不改旧报告文件及 text/exists/file，不作为记忆、工具总量、入选总数、评论回执、外发或完整观看证据。无新增调度、网络或模型调用；管理页面展示、旧工具完整漏斗、评论恢复及 CLI 退役待续。
%% dev.14（维护者批准）：淘汰固定五步和四次续行门禁；资源暂停不关闭原意愿；原期限、预算、授权、去重与历史章节兼容。
%% 历史 dev.13（已批准，dev.14已退役该执行边界）：五步仍为执行段边界；每段末尾有真实新证据可登记唯一可选后继，不以续章深度拒绝；继承原冷却、有效期、已读集合、账号与预算，不自动继续。
%% dev.13：顶层独立视频/作者核验到步骤边界仍登记真实读取，结束状态与实际回执分离；同轮及重新选择已获准的可选续章时复用原父子账本关系和临时 session 迁移（已有子段不覆盖，过期上下文不恢复）。宿主 Life 下一次正常决策可读取原探索账本近时匿名视频步骤摘要，沿用旧反馈窗口和条数，不将步骤计数冒充工具总量、旧 CLI 退出或完整观看；不创建新唤醒、额外模型调用或权限。
%% dev.13：真实视觉观察在步骤边界复用既有可选续章；原生同账号公共视频观察回执接入既有因果桥；不调整步骤预算、权限或自主意愿。
%% dev.13：Life 明确选择观察时复用原账号选片账本；详情核验不入选，账本失败不阻断合法观察，代际失效停止；入选不等于观看或外发。远程视觉文字连接复测使用宿主实际视觉路由，不继承不同视频模型的思考档位。
%% dev.13：宿主模型服务可用时，首次模型目录/文字验证、默认及视频模型保存、分组设置恢复验证使用实际宿主路线；按 Provider/Model/思考深度与已知来源配置指纹保存独立宿主验证回执，来源不可核验时仅当前服务有效。旧已完成引导可保留遗留回执过渡，新安装不能将旧回执当成宿主验证。无宿主 CLI 兼容及旧整轮报告/评论恢复义务尚待收口；不改变 Life 意愿、账号、权限及预算。
%% dev.13：自主与手动首页入口在宿主模型可用时直接读取真实候选并接入原 Life Episode；候选不等于入选或观看；空首页正常结算原启动预算；宿主混合入口使用原 Life 首页/公开主题搜索及续行，不再委派整轮 CLI；无宿主兼容与旧配置门禁仍保留。
%% dev.13 续批：旧整轮仍 Headless；已选 BV 经原临时桥复用宿主单次远程视觉；真实入选先记回执、取消单独统计，不等于观看或评论成功。
%% dev.11 未交付候选：实例独占后启动自动迁移，Node 实际宿主复核，权威不确定冻结业务；已交付 stage2 仍关闭自动新迁移。
%% dev.11 阶段联调续批：原反思调度读取 Gateway 活体来源账号元数据，异账号候选保留待处理；私密证据与认识复核账号、旧无账号独立成批，新候选不重复存摘要；无新增模型或衰减协议，自动新迁移仍关闭。
%% dev.11 续批：主人/好友 private-social 同一可选情绪印记及原衰减、遗忘、私密域；SQLite 权威投影复用完整核验结果，原容量不变，自动发布关闭；通用反思/AI 语义衰减未接。
%% dev.11 最新：实例独占后启动结算 episodic-startup；停机工具只准备候选，实际宿主复核才提交；自动新迁移发布仍关闭；冷快照和诊断尊重唯一权威与隐私。
%% dev.11 续批：Gateway、备份及分盘核验复用 episodic-authority；普通启动仍为 JSON。仅提交定位记录可选择 SQLite；内部日志化切换已隔离验收，自动启动发布及救援入口未接线。
%% dev.11 实施中：新通用经历独立情绪印记由原 Gateway 衰减，普通显式主人回忆共享原预算；生产仍为 JSON，候选 SQLite 不属于现行运行路线。
%% 2.8.6-dev.10（继承 dev.7 合并基线）：继承原记忆开发和 2.8.5 正常卸载释放；主 Session 来源观察随 Bridge 停止，通用经历复用 outbox 串行结算；dev.8 已接显式分类回忆和生产写入；dev.9 待整理完成轮次引用与按需文本投影读取，私信按本批持久受理清理；原私信空闲时段已接主 Session 顺序读取连续内存引用、同一输入预算内跨轮语义整理及同轮防重；批次未完整决定退回单轮，非跨渠道归并；独立自动记忆复用同一时段及原 memory/reflection 路线，不读取 DM 缓冲，非持久结算。 同一可信主人消息可用活体清晰经历原键复算提供同源候选，模型明确确认且再次核验才计重复；不强化、不恢复遗忘、不推定跨渠道同一事件。 本轮同一主人清晰历史候选也供跨消息/渠道后台语义复核，双侧片段、类型与活体再核验，不进好友/公开回忆、不读档案、不强化、非平台身份与持久结算。
%% dev.10 完整代码收口：原主 Session 空闲消费者使用官方固定切面分页及本地最小来源/处理/撤销凭据；未知不重放，原 outbox 补偿；非完整记忆结算或压缩许可；真实 DSH/Windows 待验。以下分批说明是历史。
%% dev.10 收口前一致性：原清晰同源候选复核来源键与已有来源摘要，暂停状态只读报告缺口，Embedding 关闭时保留文本回退；架构接线不变，历史补记协议仍待批准。
%% dev.10 续批：显式分类自主回忆复用可信账号清晰/模糊经历向量和原预算，异步复核、只读与文本回退；未写入的多轮退回单轮机会可在同绑定暂停恢复，空决定复核原投影；非持久结算及跨进程历史重放。
%% dev.10 后台主人整理续批：原清晰通用经历只读向量候选优先，原四条预算、同源优先、真实主人轮次和活体证据复核；非自动合并，普通主动回忆仍待实施。
%% dev.10 向量准备续批：当前可信主人账号清晰/模糊通用经历接原 Embedding 索引，启动同步/重建及写入/阶段变化增量维护；神经回忆场只读真实余弦，异步后复核活体节点与摘要，保留原 trace/遗忘、公开证据及模型候选权限；普通回忆/无平台/AI 归并仍待后续。
%% dev.10 暂停退出补充：已有总开关准入的宿主无工具后台模型流持有本实例取消信号；总开关关闭或实例停止请求取消，实际流结束前保留原在途工作凭据；独立显式回忆/模型测试、主 Session 原生任务、已提交外发及 Headless 回执不强制取消。真实宿主退出警告归属及复验待确认。
%% dev.10 首批：总开关暂停撤销旧监听和在途凭据，同一活体绑定仅恢复未尝试完成轮次引用；未观察区间为缺口，跨重启历史与防复活待实施，非持久结算。
%% dev.10 第二批：主动工具/自动整理共享摘要无关的私密来源身份，原 outbox 与衰减库保留来源元数据；仅现存条目内部核验，非结算、非历史重放门禁。
%% dev.10 实机修复：原主人管理中心当前可信平台账号通用经历显式非强化回忆与最近列表，独立于共享模型检索；自动整理日志分类和实际保存/待补偿/未确认计数，不开放历史重放。神经回忆场复用主人账号通用经历文本匹配，不进入共享向量索引及公开证据连线。
%% 2.8.5-dev.7：绑定主 Session 的原 Bridge 生命周期接入实时宿主事件来源观察；仅最小引用与脱敏进度，无正文、历史、模型调用或持久结算，不接平台成功回执。
%% 2.8.5-dev.6：协调器新增通用经历内部入口 → 同一 Gateway，复用原私密审核、衰减、遗忘、备份；显式分类主 Session 回忆已接通，不进入旧默认回忆/公开反思与兴趣。真实消息和工具生产者待 dev.7/8，统一回忆待 dev.11。
%% 2.8.5-dev.5：主 Session 与主人私信显式语义分类；新未分类 event，稳定事实按准确键/目标修订，历史无类型候选保留旧含义；原存储与授权接线不变。
%% 2.8.5-dev.4：已有私信经历提炼与反思共用 reflection 配置；平台凝练复用原 memory 调度/35 秒预算但选择 reflection；独立检索、无平台凝练保留 memory 与验证，原私密证据、记忆域和事务不变。
%% 2.8.5-dev.3：身份记忆显式分类写入与重要度分离（反思/凝练为 event）；未分类旧入口仍走旧阈值适配。原存储、Life 执行、权限、经历衰减及压缩接线不变。
%% 2.8.5 Hotfix dev.5：正常生产卸载结算成功后释放原所有者租约；失败/超时保锁，真实 Market 待验。
%% 2.8.5 Hotfix dev.4：互动批、通知轮询、主 Session 桥接和视频授权 HTTP 服务终止等待；历史阶段未 seal。
%% 2.8.5 Hotfix dev.2：在途工作与安装回执加入共享实例停止等待；历史阶段未 seal，热交接仍未开放。
%% 2.8.5 Hotfix dev.3：自动 Session 作用域终止等待、周期工作及已审计上游后的 outbox 快照；原业务归属、权限不变，历史阶段未 seal。
%% 2.8.4：本图业务接线只在共享资料进程独占及原启动门禁通过后运行；候选、回执、意愿与权限不变。
%% dev.190：原账本读写容量闭环、合法旧 JSON 恢复；现有意愿、回执、账号、权限与生命周期接线不变。时间线诊断独立降级。
%% dev.186：bili-life 公开互动按当前账号、清晰公开事件与相关性跨联系人回忆；区分当前对象与其他观众，私密、遗忘、权限及外发门禁不变。
%% dev.185：普通来信不按词语设置隐私 guard，公开回忆仅交付公开证据与熟悉线索；移除公开短语/六字重合拒发。可信显式保护场景保留语义审查，缺审查器拒发；账号、读取授权、外发与回执不变。
%% dev.170：必需语义模型实际就绪统一准入；离线历史观看/判重投影不产生新授权，历史待办不进入候选/续行；其余 S02 与回归仍开放。
%% dev.184：原 Life Voice 补充当前绑定账号自身身份，公开联系人身份和公开熟悉度并存；无新增权限、私密读取或调度接线。
%% dev.144：普通及强制主人读取角色视图共用事实投影；完整已授权正文与续页/附件保留，技术回执按需，原授权与 Life 意愿不变。
%% dev.161：已有观察源内优先填充真实不同采样时刻，相似度仅排序；原预算、意愿及证据不变。大型模型迁移只允许新/空目标；取消结算沿用原事务。
%% dev.143：主 Session 视频工具/待办/补看最终模型侧仅交接感知事实；原证据准入与诊断不回流，强制模式保持 Life Voice。
%% dev.140：原生命令 /fishforce 取代 /fiat；前一已结束同主人同账号强制轮次的已核验图片引用仅供新任务范围语义核验，旧许可不继承，原附件与平台门禁不变。
%% dev.139：原 visionEnabled 经管理中心主人同源控制，Node/Python 视频采样及视觉回执核验运行代际；不改变 Life 意愿、历史记忆及语音线路。
%% dev.132：修正主 Session 轮末投影 key 与 kind 一致，无附件轮次返回 null，原工具卡兼容；失败视觉原文仅限原账号限期诊断，成功删除临时原文，不进入记忆和日志导出；管理日志按明确范围打包。真实 DSH 待验。
%% dev.131：原主 Session 分享 image block 经宿主轮次事件只读投影至回复下方，原工具卡保留；会话授权 loader、原意愿/权限/证据/记忆不变，真实宿主待验。
%% dev.128：插件状态页只读采样/状态投影，原日志与 Life 调度、权限、证据保持。
%% dev.127：单格结构化分镜复用原提示、预算和核验；失败补齐既有推理回执；设置卡完整匹配旧值，统一反馈布局。原主体/意愿/权限/记忆/调度不变。
%% dev.126：失败原文独立限期诊断（只读主人、本账号、原轨迹引用）；原证据/记忆不变。共享运行时自动/仅 CPU 持久设置，重启生效；行动树与时间线统一对账。
%% dev.125：本地语义与视觉共享固定 GPU/CPU 运行时准备，独立推理进程；原权重/索引、Life 意愿/权限/证据/记忆/调度不变，真实并存待验。
%% dev.124：无平台账号的本地主 Session 两种身份记忆回忆复用原 Life 意愿；已验证独立记忆模型与原 owner-memory 调度，无平台权限，拒绝/延期不读取。
%% dev.123：内置视觉原图与生产复用 GPU 优先租约；启动失败确认退出后 CPU 回退，原意愿、证据、权限与记忆接线不变。
%% dev.122：受保护可信评论跳过可选材料与图片观察，Voice 不接收联系人 UID；真实作用域复核。
%% dev.120：受保护批次不派发可选检索；失败场景或缺失按需读取行不冒充空结果。
%% dev.119：公开回忆行仅公开评论投影，不把私信内部回忆标记公开；原意愿、人格与候选策略不变。
%% dev.118：合并意愿保留当前真实候选证据，隔离混合私信场景材料；原 current 回调贯穿模型，失效不交付。
%% dev.117：反思候选文件读改写加锁，模型反思跨进程单实例；私密认识使用 batch/slot reflectionKey，情绪投影使用持久 appliedEventKeys；重启可安全幂等重放。
%% dev.111：原主人自愿缓存图片通过无损 JSON 附件描述和宿主 image block；准备成功不代表客户端显示，原权限、证据、意愿、遗忘不变。
%% dev.110：原补看作用域延续至视觉 MCP 实际请求；受信宿主错误阶段脱敏，不改变 Life 意愿、记忆准入或遗忘。
%% dev.109：主 Session 原精确意愿领取前规范化宿主空回忆参数，原 Gateway、意愿、账号/隐私、遗忘不变；神经搜索默认三维命中。
%% dev.107：原 Planner 首轮与深层回忆/补看续步共用共享循环；原待办版本在持久领取锁内复核，失败回执不覆盖新版本。
%% dev.106：反思首轮、注册回忆及续步由共享循环驱动；普通活体回忆贯穿原私信/评论发送及后台原决定，不扩大授权或重试。
%% dev.105：反思既有公开深层读取复用共享驱动；深层撤销写入复用持久锁。
%% dev.104：原目标与精确候选复核；已核验入口先入账再续行，原权限和预算不变。
%% dev.103：社交与 Episode 共享原模型及注册读取循环；原参数、预算、写入事务、宿主循环和权限不变；活体联想贯穿派发。
%% dev.102：社交入队原领取贯穿读取及共同提交；私密提炼绑定原领取；Episode 读取、终结、清理与原写锁及续接有效域协调；不新增授权。
%% dev.101：原六类已授权写待办在实际派发前复核 running 尝试/参数/代际；自主回访与续聊共用提交边界，活体证据和原渠道复核；已提交真实回执结算，失效不投影新域。
%% dev.100：原真实主 Session 领取写 claim 独立，Life 同次语义确认精确委托及意愿，MCP 初始化后一次性消费，原发送器结算；旧顶层评论纯文字，原自主与待办事务不重投票；其他渠道仍待接线。
%% dev.99：实际主 Session 领取来源绑定主人及账号世代，手动写 MCP 交付前复核；不是精确写授权。共享读丢弃失效异常，原反思复用共同认知提交边界，原自主事务、授权与回执保留。
%% dev.98：经批准的逐格核验局部采样以 partial-sample 点锚进入原经历深层附件；精确补看关联原父经历，原完整回执、账号/权限、遗忘与冷恢复保护不升级。
%% dev.97：原模型管理器恢复此前明确启动的固定资产准备，绑定目录/分盘身份；跨渠道原精确缺口在实际读取前再证，已有详情优先；Life 意愿、深层准入、权限和调度不变。
%% dev.93：内部受管视觉租约与单工具 MCP 复用原证据链；用户生产选路、Life 和 Headless 尚未开放。
%% dev.92：Embedding/内置视觉权重独立安装，运行时 single-flight，模型专项冷恢复完整固定资产对；生产视觉及 Life 主线接线不变。
%% dev.91：内置 Qwen GGUF/mmproj 复用 V2 大型模型区；运行时、生产视觉、Life 候选、授权、回执、Episode 不变。
%% dev.86：原模型按需选择 recent_actions 和查询词，移除话题预读及视频指代猜测；确认主人回复/回访/探索进入原私密语义缓冲，保留原身份、回执与隐私边界。
%% dev.85：主人已确认私信回复仅走原私密片段语义提炼，不按措辞重复写经历；社交词法回退去除话题/长度预检，原相关性、实时域、预算及安全过滤不变。独立回访、主 Session 私密主题和其余历史规则待迁移。
%% dev.84：确认回复仅保留原真实接触弱观察，表达/耐心/边界不按词语计分，原反思提案与证据核验保留；社交异步语义回忆的公开视频命中不再被固定语言门禁否决，原实时域、预算、排除与安全过滤不变。
%% dev.83：退役入站关键词情绪旁路，复用原主 Session 自主 feel、主人私信确认投递及社交模型情绪；主人私信待办提示按原权限提供，移除句式猜测任务/口头承诺回退，原结构化提案与证据/意愿门禁不变。
%% dev.82：可信人物定位只作候选；原 Life 同次语义确认与意愿；澄清仅下一有效轮次语境；主人私信原社交模型理解诊断追问，其他渠道隔离不变。
%% dev.81：可信私下主人默认自然表达、明确追问可获有效脱敏诊断；其他人及公开渠道输入隔离与外发检查；B站不识别 /fishforce，原意愿/权限不变。
%% dev.80：真实主 Session 精确主人自身私信委托使用原单轮 claim 和共享读执行，不投意愿；其余原权限、意愿与非主 Session 表达边界不变。
%% dev.79：原 Life Voice 与私密回执角色投影；社交未同意披露的续写隔离旧草稿/记忆；技术标记阻断外发。历史 dev.79 主 Session work: 仅技术呈现（dev.135 已退役）；当前由 DSH 原生 /fishforce 强制任务取代，B站无工作命令。
%% dev.76：原分享真实回执单独登记，完整采样/有效缓存退出待考虑分享，局部/字幕不冒充完成；独立好奇线索保持自主选择。后台原 Life 回忆菜单可考虑最多3个清晰公开精确局部缺口，先查详情再自愿补看，账号/来源/时间/预算/原意愿门禁保留；不新增任务池、不改写旧经历。
%% dev.75：真实部分格子经原事件/Gateway 保存有限浅层笔记与采样足迹，永久档案剥离；原撤销保护，非完整视觉或深层准入。原主 Session 明确公开缺口候选复用原补看意愿、来源及租约；无自动任务或新增权限，其他渠道跨轮仍待接线。
%% dev.74：同源覆盖区分采样/描述/缺口；主 Session 观看最终只读投影去重，内部原回执与完整准入不变，低清复查候选时间分层去重。
%% dev.73：仅 Qwen3.5 2B 逐张；其他本地双图优先及独立 DSH 共用原逐格回执解析；局部描述不升级完整证据；保留精确图库 ID、权限及唯一事实库。
%% dev.70：账号绑定角色主 Session 私密读取复用统一 Life 意愿、精确目标和共享执行；同轮拒绝或阻断关闭已接线路由，不增加写入或调度。
%% dev.63：原冷恢复冻结门禁覆盖原引导/迁移路径、离线写入及隔离目标；模型重绑定发布与回滚复核停机、事务和路由，失效保持冻结。历史恢复预检输出受保护分区的文件/目录差异数量，隔离救援只读对照不授予合并/激活权限。Episode 单项和组合写入延续原决定的活体回忆与来源复核，保留已确认子项、阻断剩余失效动作，不重投票、不增加模型或外发权限。59 路由不变；非全局单一 Agent Loop 或跨设备独占。
%% dev.69：分镜无歧义格式归一及局部格子来源核验；当前社交回执可有限读取不完整描述，不新增完整观看证明、缓存、记忆、补看或权限。
%% dev.68：主 Session 指定 DM 正文披露先经原 LifeWillingness 自主批准，拒绝/延期不读取，单次票据绑定真实主人轮次、账号、UID 和数量；读取不新增社交发送经历。其他主 Session 工具统一意愿仍待逐项收口。
%% dev.62：本机明确停机维护复用原分盘完整快照、封存检查点、同状态修复及事务回滚引擎。新版快照根及子路径、事务暂存/保留目录不可启动；原路径封存恢复只补缺失分区，现存分区必须一致。恢复和回滚重新核验停机，失效保持冻结；成功仍须原账号复核。普通历史业务覆盖、无封存灾难激活和跨设备独占仍拒绝。无新 Life 工具、调度、记忆或权限。
%% dev.61：缺失公开经历须匹配原档案的原始内容指纹或可重建的原始投影，备份档案共享部分须为当前历史前缀；角色 UUID 与创建时间均核验。在线规则恢复独立白名单及预览后文件复核，附件修复复用原记忆锁。新增仅离线隔离救援，不激活角色、不恢复旧授权或账本。旧视觉正文、强化记录缺乏原始证据时仍阻止修复；完整覆盖与跨设备独占未实现。
%% dev.60：视觉不完整回执仅技术失败；Ollama 本机低频健康提醒，人工恢复不等于观看；新专项记忆备份角色身份及原证据核验，历史覆盖／迁移未开放。
%% dev.59：主人本机备份按记忆 ID/内容比较；原档案、连续保留与撤销保护核验后，可明确确认补回缺失公开经历。非 Life 自主行动，不新建经历或账本。
%% dev.58：无效续行决定仅技术 blocked，不伪造自主停止，不快速续行；日志维护独立于 Life。
%% dev.57：共同认知决策提交边界；不新增模型、权限或账本。
%% dev.56：原资源协作式注意力让行，三种未核验读取返回有限状态；不新增账本、额度或权限。
%% dev.55：自主公开主题及同一原 Episode 换主题；原账号、预算、记忆与写许可保持。
%% 2.8.7-dev.4：原活动可自主转向独立公开主题，原自生主题仍细化一次；隔离构思仅接收经原活体核验的公开浅层印象，不传私密语境。
%% dev.54：原入口及每次 Episode 决策刷新当前 Life Voice/兴趣/模拟状态；仅原补看提示读取历史；模型可选延期15–360分钟，原暂停账本及实际 nextAt 投影。状态不是权限或固定行为。
%% dev.53：54 个共享读取路由、4 个 Episode 写入路由；写入原门禁、代际和一次性凭据消费复核、准确原 Episode 回执。
%% dev.51：原主人延期观察分享/原 Episode/活体证据派生可选回聊，复用原联系及意愿、平台事务，非自动通知。
%% dev.50：后台全局观察与片段补看进入同一读取网关；原决策、执行及视觉写入准入复核原契机与账号代际；原资源槽不新增调度器。
%% dev.49：社交15种只读路由与后台 Episode 六种非视觉读取共用注册和执行网关；读取前后复核账号、会话、原契机和精确候选；失效不入账；原预算/回执/授权不变。
%% dev.48：原 Planner Episode 子决策可选参数化公开活体视觉回忆（同次续行2次，占原决策预算）；累计内存回执复核遗忘、账号、能力及原意愿，不产生新观察、业务步骤或联系授权。
%% dev.47：社交只读循环6轮/8次调用/每次4种；记忆不同有效参数最多3次，累计证据及原遗忘校验保留。原分享视频延期观察意愿进入同 Episode 子决策；无新权限、账本或调度。通用跨轮与主人回聊待接线。
%% dev.45：私信同一模型自主选择原分享契机延期目标（非待办、非执行回执）；同账号同联系人及权限复核；原 planner 与原 Episode 投影方向。陌生人仅公开链接读取；不新开主动联系或通用延期。
%% dev.44：同账号同联系人近期分享仅作为有限模型候选，不再用固定话术判定承接；选中后复用真实公开资料回执，再由同一模型决定是否读画面。新视觉、旧视觉、仅语音分别登记；新采样可绑定原分享 Episode，尊重生活时段、权限和防重。空私信轮询日志按五分钟节流，不改轮询时钟。
%% dev.43：社交待办由同轮模型自主选择；准确本轮 BV 可作为来源锚点，接受未入账交回模型修订，主人来信无回执回复须独立声明未来行动语义；已有未结束同主题兴趣探索不再作为新搜索候选。原意愿、账本、调度与执行权限不变。
%% dev.42：主人定向检查以开始为周期锚点；已核验主人新观察可存原相册；主 Session 同轮真实分镜读取凭据，主人私信文字披露独立选择。原账号/意愿/执行回执门禁不变；本机诊断只读快照不触发生活调度。
%% dev.40：主人自愿选择原观察缓存、精确核验、独立图片分享；主 Session 宿主附件准备不等于显示，私信沿用原 Life 意愿、事务和 msg_key；未知禁止盲重发。共享当前账号待办延期/放弃，不伪造完成。
%% dev.39：角色显式读取复用 executeChosenLifeRead，模型选择后读取并复核范围；主 Session 自动记忆与待办仅提示能力，社交生产采用按需读取。主人私信事实写入共享身份库并核验当前原文与回执，观察清单仅元数据，不代表图片发送。
%% dev.38：顶部双控制复用生活设置；互动回复暂停经通知调度、发送事务与 Python 最终请求门禁，不回退回执；主人/授权好友私信已核验分享新增可选 shared_video，复用标准感知、原预算与租约，只交付实际采样证据，不扩大陌生人/评论授权。
%% dev.32：仅插件子进程 headless overlay 禁用宿主已知会话持久化与查询投影服务；拒绝续用已有 Session。工具权限、模型路由、真实回执和记忆账本不变。旧会话不自动删除；实际宿主支持待 Windows 验收。
%% dev.31：完整 BV 严格当前清晰经历匹配，不追加近似候选；主 Session 普通回忆仅在当前真实主人轮次、实际交付、提交回复有连续原文引用且 Gateway 再核验公开活体时有限强化（每轮最多2条、每日一次/最多20）；不保存回复、不追加模型调用。活体账本记录七日新增/自然遗忘/容量淘汰/引用强化聚合。设置预设与 Life 活跃度独立；真实工具选择待实机。
%% dev.27：业务备份不回放旧授权、外发或遗忘状态；整盘冷备份退出用户产品。
%% dev.30：反思历史候选语义优先、词法补足、保留轮换；公开独立认识需单一清晰完整证据和原文引用，不强制行为承诺。Life 联想区分未提议、格式/证据拒绝、失效、无效决定。自动反思成功后同域最多两条仍有效暂停候选各一次受控恢复（12小时退避、共享原预算）；反思真实选择深层附件且有效续答后才强化清晰公开父记忆，每日一次、最多20，记录候选/请求/交付统计。不新增调度器、权限、模型路由或归档召回。
%% dev.28：活体容量仍3200，满载按清晰度、已核验关系/视觉证据和重要度裁剪；健康面板仅统计当前账本。公开 AI 即时联想确认后通过 Gateway 有界强化双端（每日一次/最多20），普通检索与回放不强化。反思提案分阶段诊断、手动优先暂停候选，不改权限或自动额度。
%% dev.26 实机修复：首次基础设置不集中授予社交权限，沿用各项设置显式授权；主人私信真实任务回执由 AI 摘要并复核目标和代际后非唤醒注入。
%% 2.8.3-dev.26：离线全分区快照、同拓扑安全修复与 V2 模型换盘；核心及现役 Life 完好才允许模型恢复。未结恢复启动冻结，不参与 Life 决策、记忆或外发；历史业务合并和实机尚待。
%% dev.24 第七批：持久主人确认与退出重启事务；旧代际失效，独立本地记忆与显式跨类别召回；实机待验收。
%% 2.8.3-dev.25 跨轮复访候选：主 Session 原入口不变；主人私信、已授权好友私信、后台 Life 按需回忆后，可一次选择同账号清晰公开 BV 的有界缺口。已存观察优先；私信明确时间或唯一活体事件锚点，后台可自主指定新采样位置。复用原 Life 意愿、视觉租约与共享预算；新观察独立记录，缓存不新增经历。原来信/原菜单继续，证据及账号权限代际变化拒绝陈旧续接；不增外发或持久任务。Windows/DSH 真实模型待验。
%% dev.24 第六批：唯一模式 autonomous-life / memory-foundation；情绪唤醒及跨视频梗学习复核代际，已入场操作原结算，情绪外发原暂停不变。
%% dev.24：本批通知哨兵、私信/评论自动处理、社交及待办快唤醒复核完整生活代际；未开始外发延期，已开始事务保留原回执或未知冻结。普通 Life 计划、连续探索与自动反思亦复核原代际；待办回访（含检查/DEBUG）及私信片段自动提炼共享代际，暂停不消费待办或模型失败次数，已接受回执/经历继续结算。生活动态、社会邀请自动审阅和独立经历定时收集亦复用完整生活代际；旧动态模型结果不保存，已开始发送照常结算，未核验回执在有效代际再核验；邀请暂停保留原候选。前批宿主固定模式（历史）；第七批接入重启切换。
%% dev.24：主 Session 挂载与经历桥共享可信宿主策略及代际，协作仅保留显式记忆/待办工具，暂停自动提示、同步及主动联系；前批宿主固定模式（历史）；第七批接入重启切换。
%% dev.22：主 Session 可选分类自主记录使用原身份库私密来源及独立本地召回；不进入公开 Life 证据、反思、共享向量与神经投影。自由协作宿主模式尚未接线。
%% 2.8.3-dev.20：经历协调器入队时捕获账号，普通反思返回后复核账号代际、活体原文与候选状态并合并最新候选快照；关联召回必须有有效来源证明。第六类情绪关联限两条公开社交评论经历的独立当时模型情绪证据，由原反思提案，双端核验，原关系格式和衰减不变；不支持视频或私密情绪关联，不增加模型额度。dev.15–20 尚待 Windows/DSH 实机验收。
%% dev.21：仅已选主 Session 的显式 visual_query 本地词法匹配私密深层片段；复核会话、账号代际、活体附件；不进入公共索引、联想回放或反思。
%% 2.8.3-dev.19：两段均已评估的公开清晰视觉经历可在普通批次不就绪时，复用原反思调度的空闲批次进行仅联想评估；共享原冷却、自动每日次数及模型路由。每轮最多一对、一条模型提案，复核当前账号代际、即时凭据和双端活体原文；不重置原候选、不写长期认识、情绪或人格。不成立或技术失败不自动重试，同进程同对24小时最多尝试一次，最多128个尝试标记；候选和标记均不落盘。管理页显示待整理及最近评估结果。旧数据格式不变。私密视觉、情绪关系、完整跨轮补看仍待实现。
%% 2.8.3-dev.18：即时二次检索实际返回的公开候选使用独立的临时路径证明，回放五分钟；当前账号与证据变化即失效。金色虚线不计入持久关系全图。最多16对进程内候选、最长24小时，只为已有公开反思优先提供本批与已评估历史之间的候选；仍需模型明确提议和双端原文核验，不增加反思调用、不新增磁盘格式。两端均已评估、私密视觉、情绪关联及完整跨轮补看仍待实现。
%% 2.8.3-dev.16：原 Gateway 的浅层与已核验详情待写同快照提交；沿用当前账号、清晰度及撤销保护恢复，不新增调度器；待写不可召回，便携备份拒绝未结状态。
%% 2.8.3-dev.7：管理 HTTP 入口先核验宿主 owner（alpha 由路由 Peer，rc.5 由 admit）；管理页在当前已登录 DSH 同源打开，不转移认证凭证。Life 内部意愿、数据与调度职责不变。
%% 2.8.3-dev.6：现有账号绑定先于 Life 调度诊断及模型候选；未就绪为心跳等待，首次配置用同一在线 UID 核验，原生设置仅复用现有显式确认和复核，不新增授权。
%% 2.8.3-dev.17：真实联想召回回放复用原记录器：后台 Life、主 Session 显式画面回忆、主人及好友私信按需公开记忆读取实际返回的核验路径；进程内最近一条，5分钟有效，账号代际变化失效。只显示来源类别及公开关系，不含正文、查询、UID、私密经历或模型采用证明；不新增远程模型、网络或外发权限。主人同源只读接口重验当前账号和关系，筛选、遗忘或失效时不绘制。
%% 2.8.3-dev.6：跨批次联想：同一次公开反思的活体候选旁最多4条此前已评估的清晰公开历史证据，额外3200字符预算；对全部仍有效的已评估候选指针，复用已有哈希匹配的经历向量排序（最多8个本批种子，优先最多3条语义候选，其余轮换）；新经历未索引时最多一次本地查询向量回退，不新增持久向量、不增加远程反思调用，检索不决定关系。至少一端来自本批，历史只允许关联提案，Gateway 仍重验双端，不增加模型调用、不改意愿或权限。
%% 2.8.3-dev.6：神经回忆场统一活体证据投影：兴趣精确自主选看事件、真实公开 UID 互动、反思候选来源、模型持久关联独立显示。现有评论模型的当时情绪按同账号同事件绑定；没有凭据不回填，随原经历衰减，非情绪联想或关系授权。
%% 2.8.3-dev.6：统一反向召回检查全体当前清晰公开观察（既有3200活体上限），复用现有10000条向量索引增量派生片段键；具体片段命中保留原锚点，父级匹配只提供印象，未索引片段仍可词法匹配；遗忘删除派生向量，私密边界与意愿层不变。
%% 2.8.3-dev.6 实机回归修复：同源主人深层管理视图按当前有效观察逐附件读取（256 KiB 单附件存储上限），不复用模型召回预算；新画廊保留当次模型文字与写入状态12小时，Episode 使用实际同账号同意愿同 BV 分组。新增补看按可信格号/毫秒入库，历史区间不猜测拆分；反向词法候选覆盖附件全部最多64片段，仍限128父经历；显式 visual_query 不强制联想，后台联想不挤占直接命中。主 Session 暂停可能为空的独立可见续想，已形成多气泡与私信机制不变。
%% 2.8.3-dev.6：主 Session 真实新增视觉证据使用同一 Gateway 的私密附件；主人显式回忆/同源管理页可读，公开反向激活不可读。感知与存储结果分别报告；新增详情锁复用 PID/token 保护，跨文件补偿待完成。
%% 2.8.3-dev.3：模型 / Python / 影音缓存 / Life 记忆均经可信 storageDataPath 解析；离线迁移和回迁均保留原件，Life 回迁只复制当前生效记忆，旧副本隔离且不恢复遗忘。dev.4 补看与深浅记忆自动写入尚未实现。
%% 2.8.3-dev.2：DSH 业务目录仅经独立冷迁移引导切换；LifeMemoryGateway 已增加受控清晰记忆详情附件接口、fuzzy 失效、遗忘保护与备份一致性；真实视频深层写入和自然回忆尚未接入。
%% 2.8.2-dev.50：Life 已核验视频资料后，将同账号执行结果的受控 continuationState 写入现有 Life 事件账本；日记区分已继续行动、自主停止、后续动作未执行与 Episode 完成。旧记录只读保守显示，不补造 BV/画面/模型原因，不增模型调用或新账本。
%% 2.8.2-dev.49：仅视频 Agent 本轮，单次选片读标题/热度/简介；当前账号+轮次真实入选后才提供统一看视频动作，同步尝试画面及字幕/可选 ASR 且各自验收；Life 独立 Episode、评论自由选择与外发门禁不变。
%% 2.8.3-dev.1 模型输入调整：相邻两张12格分镜优先同次本地 Ollama 多图请求，仍逐张校验格号/时间码；只补救失败分镜，不放宽可信视觉回执、预算、权限或记忆边界。
%% 2.8.2 开发增量：本轮视频探索任何阶段均可由模型自主选用已授权视觉工具；现有匿名视频轮次记录仅追加有真实采样与描述的视觉数量统计，不生成单 BV Life 观看回执；Life Episode 菜单持续按当前已核实 BV/步骤预算重新提供观看选项。
%% 2.8.2-dev.46：Life 日记仅在匿名同一 Episode+同一 BV+独立可信视觉回执下合并资料核验与画面观察；时间先后按真实毫秒，不凭近似时间/标题推断；有固定原因码才解释未继续观察。2.8.3 深浅记忆/即时补看仍未实施。
%% dev.155: Life 只读唯一候选的省略引用由本轮菜单绑定；明确错配、多目标歧义及写入仍核验；原预算内一次重新选择，不重放工具。真实图片载荷须非空。
%% Life continuation stop/skip reason is a bounded model category; technical stop codes remain distinct, no raw model rationale persists.
%% 2.8.2 当前增量：视觉模型同调用产出短摘要；Life 自选局部新增证据完成后，复用视频 Agent 模型以无工具文字路由整合有限笔记；无第二记忆库，不改变可衰减记忆与证据校验。
%% 2.8.2-dev.37: FFmpeg focus windows 5-120s use decoded-frame timeline coverage (up to 12 distinct frames per window and remaining Life budget), motion as secondary; owner local redacted stage report in reports/ is NOT Life memory; action tree uses latest executed child and its own receipt.
%% 2.8.2-dev.36: Owner-local focus diagnostic chooses only independently verified preview anchors; separate from Life willingness and memory; existing platform budgets/proof checks unchanged.
%% 2.8.2-dev.28: Life may batch-select 0..N independently verified focus timestamps per decision; dynamic 5-120s windows, three-tier cumulative Episode budgets, initial global candidate pool persists across exploration; every subsequent decoded window still requires original account/host evidence gates. See lib/video-exploration-budget.mjs and lib/life-continuation.mjs.
%% 2.8.2-dev.34：低清分镜 v12 固定每张12格（4×3），逐张核验时间/来源后才交 Life；Whisper 按 BV/模型/语种授权复用本机短期机器转写。来源模型能力与 Headless 逐模型取消同步分属独立配置，不新增权限或语义确认证据。
%% 2.8.2-dev.24: Windows DSH/Python fixed visual prompt parity and verified semantic lines; cross-sheet video-wide fair scan under 1400 tiles; Life post-overview interests/recallable public memory/energy from existing scoped getters; no new permission; 50 MiB nominal focus cap remains distinct from 8 MiB videoshot sprite cap.
%% dev.23: Python budgeted videoshot scan (12/24/48 by owner); vision proposes up to 8 timestamps tied to sampled frames; historically Life chose one (superseded by dev.28 batch choice). No forced four slots, no focus grant; extra media still requires explicit Life proof.
%% dev.22: Life decides first whether to view; owner 12/24/48 controls low-res overview (not speculative pre-watch deep). Vision model suggests only verified sampled timestamps; optional PBP heat is a hint. Focus still needs a second Life proof.
%% dev.21: four verified focus windows include Python neighbor pixel change, matched caption/ASR and clearly unverified vision guesses; skip/defer/error are distinct; no new focus grant.
%% 2.8.2-dev.20: Life voluntary video overview first; Python full videoshot thumbnail candidate scan is bounded, model sees <=48 frames in the selected tier; only AFTER trusted overview Life may separately choose verified-time real-video focus (MP4/DASH + FFmpeg).
%% 2.8.2-dev.18：真实视频低码率取帧仅由官方 PlayURL 当前响应授权；概览疑点只产候选，Life 须独立通过既有意愿门禁再选择局部复查，不能执行器自动补帧。
%% 2.8.2-dev.12: Life 来源 tag 在同一可信 UID 下稳定复用，账号社交名单/外发授权逐 UID 保存；多记忆档案管理仅归档未来，不参与当前运行。
%% 2.8.2-dev.11: Life 历史熟悉感与当前账号互动阶段分开；同一动作的执行回执仅按匿名 actionRef 精确关联，旧日志保守显示。
%% 2.8.2-dev.10: public evidence is same-account/public-event only; poll network backoff handles pre-budget DNS/timeout failures; trace terminal labels share one proof classifier.
%% 2.8.2-dev.8：原 Life 决策步骤只读解释自主选择/技术阻断/平台回执；不写入新账本，不替 Life 行动。
%% 2.8.2-dev.7：Life 完整视觉采样在账号/BV 上跨进程互斥，回执持久化前不放锁；短期账本不覆盖记忆遗忘，长期依据仅当前清晰记忆。
%% 2.8.2-dev.6：原 B站读预算与通知网络退避仅生成按账号状态的只读诊断；无新预算、无重试调度或 Life 决策权。
%% 2.8.2-dev.5：Episode 识图前复用当前账号仍清晰的已核验视觉记忆；采样时间间隔仅表示证据缺口，不代表连续观看。
%% 2.8.2-dev.4：仅当前账号/清晰记忆的精确来源只读追溯；未来浅深分层记忆仍为未实施提案。
%% 2.8.2-dev.3：Episode/视觉证据提供脱敏缺失说明；字幕只标原文字符范围；Reflection 节选禁止独立生成事实；记忆只标未入模数量。
%% 2.8.2-dev.2：选中 BV 仅核实元数据；取帧必须由 Life 续行明确选择 observe_video 和深度，受原账号/视觉/证据门禁约束。
%% dev.12：具跨日公共关系证据的评论者作品为可选只读行动，不是自由 UID 或私信权限
%% dev.10：同窗口选择携带经清洗的候选公开视频证据；混合私信不带出正文。
%% dev.74：关系按自然熟悉度/渠道证据/DM Openness 三维分离，只有私人关系才可能授权发起。
%% dev.73：普通自主 Life 最短间隔不再由 2 分钟经验/片段续接绕过；真实入站社交独立快唤醒。
%% 管理页只读并列展示线索、契机与待办；Life 已批准不等于平台送达，待回执不能标为中断。
%% dev.71：继承 dev.70 动态核验恢复与可见 Life 额度；Life 授权证明消费/结算按 dev.71 账本契约执行。
%% 生活候选细目字典：这是当前项目的真实 schema 类型/选择约束，不是泛化的 AI 心理推演。
flowchart LR
%% 2.8.6-dev.14：私信/互动独立核验；push 空闲不轮询计数或活跃会话，有私信变化才优先定向读取，未知发现待办不丢失且不可无限延期；保留原预算与权限。
%% 2.8.6-dev.13 阶段32：可信连接可一次请求双哨兵补偿（原五分钟门限及错峰，确认计数写账后结束），正常推送不叠加周期轮询；仅接收组件和调度器契约，长期生产适配器仍未接线。主人私信失败仅保留前一可信请求语境至下一轮，原 Life 意愿及授权不继承。
%% 2.8.6-dev.13：原通知调度支持可信分类计数推送入口/HTTP 降级/明确阻断，原账号+代际复核，生产尚无授权推送适配器；主 Session 私信身份仅作语义定位；原外发事务保存真实 POST 脱敏失败证据、不解除未决。
%% dev.13 第30阶段：短时网页登录核验已识别 GET 复用原资源调度及共享读取预算；未覆盖浏览器全部流量，不接长期生产推送。
%% dev.13 第五阶段：普通自动 DM 复用能力预检于节奏预约及发送事务前；可信本地阻断按技术延期结算，不解除历史未决。真实回环 WebSocket 仅测试夹具，不新增生产适配器。
  %% dev.6: owner-selected limited video focus; not autonomous Life or platform write.
  dev6OwnerFrame["主人选定真实帧或秒数：只读有限补看"]
  dev6OwnerGate["同源、账号、BV、时间锚点、视觉核验"]
  dev6OwnerMemory["真实观察 ID；浅层与待写同提交；核验恢复深层"]
  dev6OwnerFrame --> dev6OwnerGate
  dev6OwnerGate -.->|一次性可信回执；本次新经历 ID 精确绑定| dev6OwnerMemory
  %% @code dev6OwnerGate | lib/owner-video-revisit.mjs | export function planOwnerGalleryRevisit
  %% @code dev6OwnerMemory | lib/life-memory-gateway.mjs | function stageDetails

  visualAiBrief["视频有限记忆：全局识图同调用AI摘要；新增可信局部证据时复用视频模型无工具文字整合；失败保留已核验观察"]
  video -.->|自愿选择后才执行| visualAiBrief
  %% @code visualAiBrief | lib/video-memory-synthesis.mjs | export async function synthesizeFocusVisualMemory
  %% dev.19: 已授权真实视频读取可按剩余总预算回退 MP4 Range / 官方 DASH；只读流量账本不构成 Life 授权。
  videoRecovery["明确观看后先完整 DURL，失败按预算重试 MP4 / DASH"]
  video -.-> videoRecovery
  %% @code videoRecovery | lib/adaptive_video.py | def _acquire_adaptive_frames_impl
  storageOptions["Life 候选不因数据分盘获得新权限；只改变资源的可信路径"]
  %% @code storageOptions | lib/storage-layout.mjs | export function storageDataPath
  video -.-> storageOptions
  subgraph inputs["有事实来源，才能构成候选"]
    sourceTodo["原 accepted TODO：open/deferred 且到期"]
    sourceInterest["LifeInterests：账号绑定、跨日自主选片兴趣及有时效的开放式好奇"]
    sourceDiscussion["已有 BV 评论阅读 + 可核验主观疑问"]
    discussionChoice286["本次已核验评论临时候选 + 账号/作品近期回复汇总；未选不入队"]
    sourceDiscussion -.-> discussionChoice286
    legacyReview13["原 SQLite：近24小时 pending、无发送回执｜原最多2条"]
    sourcePerson["SocialPortrait：跨日公开双向交流证据"]
    sourceLife["LifeOpportunities 意愿账本：ready/inspected、未过期"]
    episodeState["Universal Episode｜已核验步骤 + 到期暂停恢复；不可代替原目标凭据"]
    sourceSocial["匿名 dm-received/comment-received 事件"]
    privateBound["当前账号渠道事实 + DM 开放资格｜评论熟悉不能转私信"]
    sourceVideo["video-explore 可用 + 首页来源开关 + 启动冷却"]
    sourceVideoFeedback["已核验视频子进程结束回执｜只读，与下次启动冷却独立"]
    sourceReflect["LifeReflection.status().canAutoReflect"]
    sourceOwner["独立联系许可（不依赖经历桥）+ 原联系额度 + 明确绑定在线或宿主可恢复（只读预检） + 可选沉默续聊（真实对话仅专属意愿）"]
  end
  todoFollowupCandidate24["原待办完成回访候选：意愿前同对象证据；混合候选不传私下语境"]
  sourceTodo -.->|原独立回访队列| todoFollowupCandidate24
  followupPreview14["同源只读候选预检：摘要 ID；原锁内精确重验；未接 Planner 菜单"]
  todoFollowupCandidate24 -.-> followupPreview14
%% @code followupPreview14 | lib/owner-todo-followup.mjs | const listCandidates=
  inviteCandidate24["好友邀请：协作暂停自动审阅；原候选与实际读取冷却保留"]
  sourceSocial -.->|独立审阅，不是发送许可| inviteCandidate24
%% @code inviteCandidate24 | lib/social-cognition.mjs | return automaticSession.dispatch
%% @code todoFollowupCandidate24 | lib/owner-todo-followup.mjs | const tickScoped=async
  subgraph candidates["本轮实际类型 / 内容边界"]
    todos["todos：已接待办｜新任务由 Life 自主安排，已确定动作只做技术复核"]
    cues["cues：interest-milestone / discussion-read / selection-curiosity"]
    opportunities["opportunities：兴趣/评论/短期好奇的同 BV 核实；或 public-person-observation；分享契机可含延期意愿"]
    intentions["intentions：已有 BV / 作者/公开评论只读及一次额外首页；14 天有效窗"]
    resume["resume_episode：原来源顺序；既往步骤不优先；仅可执行的原账号意愿"]
    social["social：入站关注信号 + 已核验熟人机会；非回复许可"]
    video["video：browse_home 宿主候选／use_capability 遗留轮次；不是已观看数"]
    reviewFeedback["review_video_feedback：读已完成轮次反馈；不会再启动或外发"]
    reflection["reflection：真实可执行反思；不是 pending 大于阈值"]
    reflectionClaim117["反思跨进程 claim + 候选文件短锁；同一批只允许一个模型调用"]
    privateReplay117["私密认识 reflectionKey=batch/slot；进程重启重放不重复写入"]
    emotionReceipt117["emotional-state.appliedEventKeys：持久情绪幂等回执；reset 保留回执"]
    reflection --> reflectionClaim117 --> privateReplay117
    reflectionClaim117 --> emotionReceipt117
    ownerChat["talk_to_owner：已核验经历或自发谈话意愿；新观察契机使用精确原经历；普通闲聊可复用公开视觉回忆及本人公开表达；允许跳过、不保证送达"]
    eventRefs["eventRefs：匿名事件引用 + 公平重考虑；新公开观察按精确原经历、联系资格核验；不代表成功回执"]
  end
  acceptedDm["刚接受的 DM/评论只读待办｜同一社交模型 now/later"]
  acceptedNow["now：一次性执行原已接受只读动作；不再投第二票"]
  wakeScope24["自动快唤醒捕获完整生活代际；旧唤醒失效，原待办保留"]
  wakeScope24 -.-> acceptedNow
%% @code wakeScope24 | index.js | queueAcceptedSocialTodoWake=id=>
  acceptedDm -->|now + 新入账 + 当前账号有效| acceptedNow
  acceptedDm -.->|later 与旧无 timing：正常自主规划| todos
  acceptedNow -.->|原执行器+权限+回执；不增加 AI 调用| sourceTodo
  sourceTodo --> todos
  sourceInterest --> cues
  sourceDiscussion --> cues
  sourceInterest --> opportunities
  sourceDiscussion --> opportunities
  legacyReview13 -->|异步复核账号与原权限；明确 dismiss 复用原 pass| opportunities
%% @code legacyReview13 | lib/autonomous-planner.mjs | const recoverySnapshot=async()=>
  sourcePerson --> opportunities
  sourceLife --> intentions
  opportunities -.->|自主核实同 BV 成功→原账本意愿；旧候选原子登记续章| intentions
  todos -.->|Life 自行完成 watch_video 且有同 BV 任务回执→原账本新意愿| intentions
  episodeState -.->|持续性与优先考虑，并非新权限| resume
  intentions --> resume
  visibleVisualHistory["清晰视觉回执：当前账号精确 BV，只读、不检索遗忘档案"]
  visibleVisualHistory -.->|仅复核续行视频取帧菜单| resume
  progressiveRecall283["普通 Life：相关浅印象优先，按需一次深层回忆；非行动候选"]
  visibleVisualHistory -.->|当前账号及精确 BV；旧模型观察| progressiveRecall283
  %% @code progressiveRecall283 | lib/autonomous-planner.mjs | recallVideoBvid
  visualLease["执行期：账号/BV取帧互斥，不是候选与记忆来源"]
  resume -.->|模型明确要视觉采样才执行| visualLease
  %% @code visualLease | lib/life-planner-atomic.mjs | export async function withLifeVideoVisualLease
  sourceSocial --> social
  privateBound -.->|仅允许的自主私信机会，无权限者只读| social
  sourceVideo --> video
  videoFocusHint["源于真实采样的最多8条语义建议／无语义最多4条技术线索｜Life 看后可批量多选、转向或停止"]
  videoFocusBatch["多候选自主规划｜一次可选多处已采样时间码 · 5～120秒／窗口"]
  videoFocusBudget["轻量／均衡／详查 · 本次 Episode 累计帧／时长／字节／窗口预算"]
  videoFocusHint -.-> videoFocusBatch
  videoFocusBudget -.-> videoFocusBatch
  %% @code videoFocusBatch | lib/life-continuation.mjs | focusTargets
  %% @code videoFocusBudget | lib/video-exploration-budget.mjs | VIDEO_EXPLORATION_TIERS
  sourceVideo -.-> videoFocusHint
  videoFocusHint -.->|Life 看完才独立选择；拒绝时无 FFmpeg| planner
  sourceVideoFeedback --> reviewFeedback
  sourceReflect --> reflection
  sourceOwner --> ownerChat
  sourceSocial --> eventRefs
  sourceVideo -.->|本轮读取证据，可唤醒但不授予权限| eventRefs
  sourceLife -.->|重考虑/过期后需重新查原账本| eventRefs
  subgraph choice["Life 一次模型选择 + 后端当轮菜单验证"]
    planner["AutonomousPlanner → validateOfferedLifeAction"]
  end
  todos --> planner
  cues --> planner
  opportunities --> planner
  intentions --> planner
  resume --> planner
  social --> planner
  video --> planner
  reviewFeedback --> planner
  reflection --> planner
  ownerChat --> planner
  eventRefs -.-> planner
  rest["skip：自愿休息；不能与技术失败混为一谈"]
  registeredReadCandidate49["当前 Episode 动态合法菜单投影九种注册只读、四种写入；非授权"]
  planner -.-> registeredReadCandidate49
  %% @code registeredReadCandidate49 | lib/life-agent-read-runtime.mjs | export function registeredLifeRead
  planner --> rest
  decisionProjection["决策步骤只读解释｜未提供选项≠Life拒绝"]
  planner -.-> decisionProjection
  rest -.-> decisionProjection
  %% @code decisionProjection | lib/life-decision-trace.mjs | export function lifeTraceExplanation
  classDef partial fill:#fff7e4,stroke:#d99727,color:#6b4717
  class social,eventRefs partial

%% @code acceptedDm | lib/social-todo-intake.mjs | export function intakeAiReadProposals
%% @code acceptedNow | lib/autonomous-planner.mjs | const executeAcceptedSocialRead=
%% @code todos | lib/owner-todos.mjs | export const READ_TODO_TYPES
%% @code cues | lib/life-opportunities.mjs | const explorationCues=
%% @code opportunities | lib/life-opportunities.mjs | export function deriveDiscussionOpportunities
%% @code intentions | lib/life-opportunities.mjs | const intentions=
%% @code social | lib/life-agent-events.mjs | const TYPES=new Set
%% @code video | lib/autonomous-planner.mjs | if(homeEnabled&&lifeSkills.some
%% @code reflection | lib/life-reflection.mjs | canAutoReflect
%% @code eventRefs | lib/life-agent-events.mjs | export const lifeEventDebugRef
%% @code planner | lib/autonomous-planner.mjs | export function validateOfferedLifeAction

%% dev.68：独立评论 Agent 不再用隐藏的陌生人模型考虑次数挡住 Life 自主交流；
%% 这里的匿名社交提醒仍不是回复发送许可，真实评论回执和外发额度由原执行器核验。

%% dev.33 maintenance: selection-curiosity from account-tagged verified selected BV only;
%% no free-form title search, no automatic outbound approval.

%% dev.35: Episode 的写入不是默认终点；需实际只读或主动休息 + 冷却后才能再写，仍无新权限。

%% @code episodeState | lib/life-universal-episodes.mjs | const view=(e,publicVideos)=>
%% @code resume | lib/autonomous-planner.mjs | action:'resume_episode'

%% @code resume | lib/life-episode-entrypoints.mjs | export function prioritizeLifeContinuationCandidates

%% @code reviewFeedback | lib/autonomous-planner.mjs | action:'review_video_feedback'

%% dev.38：以下私信跟进动作由私信 Agent 自主提议，不能在顶层直接凭 UID 触发。
dmHistory["同 UID 真正长期双向私信证据 + 本轮独立自主关注授权"]
dmFollowCandidate["follow_dm_contact｜可信好友；仅建议，绝不直接外发"]
dmHistory --> dmFollowCandidate
dmFollowCandidate -.->|同一社交模型已明确愿意 + 人物/授权核验，后续只封装一次性证明| social
%% @code dmHistory | lib/life-subagent-continuity.mjs | export function dmContactFollowCandidates
%% @code dmFollowCandidate | lib/life-subagent-continuity.mjs | action:'follow_dm_contact'

%% dev.42: Life-selected owner contact is opt-in and not delivery-confirmed.
%% @code sourceOwner | lib/main-session-bridge.mjs | const ownerChatReadiness=
%% @code ownerChat | lib/autonomous-planner.mjs | action:'talk_to_owner'

%% dev.44 shared owner contact settings and silence consideration.
%% @code sourceOwner | lib/main-session-bridge.mjs | const ownerChatReadiness=

%% @code privateBound | lib/social-relationship-channels.mjs | export function evaluateDmOpenness

%% @code intentions | lib/life-opportunities.mjs | const beginInspectedOpportunity=
%% @code todos | lib/life-video-episode-evidence.mjs | export function verifiedCompletedVideoTodo
%% 2.8.2 PR-1A: bounded *prompt-only* context delivery; never a permission,
%% receipt, memory fact or autonomous decision. The original Life route stays.
contextDelivery282["模型实收上下文｜Episode/字幕/反思/记忆标记覆盖与缺失；只读、不存原文"]
contextDelivery282 -.->|仅向当前 Life 模型说明缺失，非授权| planner
%% @code contextDelivery282 | lib/context-delivery.mjs | export function deliverJsonContext

%% dev.6: existing explicit revisit tool, no new automatic opportunity.
  revisit283["现行公开深层锚点/精确缺口复核：Life 意愿与同账号同 BV 视觉租约"]
  video -.->|既有入口；独立意愿| revisit283
%% @code revisit283 | index.js | name:'bili_video_revisit_moment'
%% @code revisit283 | lib/video-moment-followup.mjs | export function resolveLiveVideoCue

  assocCandidates283["公开混合检索：浅印象、深层反向激活与联想；私密不进入后台候选"]
  assocCandidates283 -.->|只读思考素材| planner
%% @code assocCandidates283 | lib/memory-retriever.mjs | const contextualVisualRecall=

  persistentAssoc283["已存模型提议关系：只读激活，非授权"]
  reflection -.-> persistentAssoc283
  persistentAssoc283 -.->|有界两跳| assocCandidates283
%% @code persistentAssoc283 | lib/life-memory-associations.mjs | function activateAssociations
  plannerEpoch24["普通计划复核原代际；暂停保留任务"]
  plannerEpoch24 -.-> planner
%% @code plannerEpoch24 | lib/autonomous-planner.mjs | const tick=async options=>{

  revisitTurn25["跨轮原任务：主人/好友私信或 Life；一次可选公开缺口；旧观察优先"]
  revisitTurn25 -.->|真实缺口才入原意愿| revisit283
%% @code revisitTurn25 | lib/video-moment-followup.mjs | export async function runContextualVideoRevisit

  ownerDmAI26["已确认主人任务 → AI 短摘要 → 同账号/原在线 Session 复核；失败不写回"]
  revisitTurn25 -.-> ownerDmAI26
%% @code ownerDmAI26 | lib/owner-dm-agent.mjs | const stillAllowed=
%% @code ownerDmAI26 | lib/main-session-bridge.mjs | const ownerDmWriteReady=

%% dev.27：公开显式回忆及视觉入口观察；本地路径有界保留、重启重新核验，不备份、不产生模型调用。

  unifiedPublicRead27["私信/评论：原预算内展开已给出的公开经历"]
  progressiveRecall283 -.-> unifiedPublicRead27
  lifeDelivery27["完整公开回忆投影、活体复核后观察模型输入交付尝试"]
  progressiveRecall283 -.-> lifeDelivery27
%% @code lifeDelivery27 | lib/autonomous-planner.mjs | if(recentVisualRecallComplete&&accountScope()===diagnosticScope)
%% @code unifiedPublicRead27 | lib/memory-retriever.mjs | const readPublicVisualDetail=
%% dev.27: 主人/好友公开评论主动回忆复用原检索器，主人历史评论原文仍单独查成功回执；主人及好友私信可在原按需回忆预算内展开已提供的同账号清晰公开视觉经历（可选准确毫秒范围，最多2条有界描述，读取及送出前复核），后台 Life 的原单次深层回忆支持时间范围。原创视频评论仅在公开关联完整交付模型时记录真实召回；主人/好友评论按实际交付记录来源。沿用原权限、模型路由、回合及外发门禁，不开放评论补看、不扩大私密权限、不新增观察或持久关系。非视觉通用即时联想、反思通用主动工具、社会场景完整分页与全部自动上下文观察仍待统一。

  textBridge27["主 Session：公开文字或视觉候选 → AI 自愿提议 → 活体核验"]
  unifiedPublicRead27 -.-> textBridge27
%% @code textBridge27 | lib/memory-retriever.mjs | const confirmPublicAssociation=
  visualAi27["Session、私信、公开评论主动回忆：真实公开画面候选 → AI 确认才可回放"]
  textBridge27 -.-> visualAi27
%% @code visualAi27 | lib/memory-retriever.mjs | const offerVisualAssociation=
  socialVisualAi27["社交原模型续答：逐互动候选、实际交付、一次确认"]
  visualAi27 -.-> socialVisualAi27
  lifeAiPairs27["Life 与原创评论｜真实交付候选对、原模型可选确认"]
  visualAi27 -.-> lifeAiPairs27
%% @code lifeAiPairs27 | lib/memory-retriever.mjs | export function offerDeliveredLifeAssociation(
%% @code socialVisualAi27 | lib/social-context-assembler.mjs | offerAssociation=delivered=>
  reflectDetail27["本批反思可选一次公开深层读取；历史证据变化拒绝写入"]
  unifiedPublicRead27 -.-> reflectDetail27
%% @code reflectDetail27 | lib/life-reflection.mjs | const detailOffers=
  ownerPage27["主人私信同轮续页：原范围、宿主游标及原回合预算"]
  unifiedPublicRead27 -.-> ownerPage27
%% @code ownerPage27 | lib/owner-dm-agent.mjs | const page=step.detailNext
%% dev.27: 显式主 Session 普通回忆优先在余量内沿已有公开持久关系；无可用关系时，词法及已启用的原语义检索只提供同账号清晰、不同公开评论/交流经历的候选。两段实际交付且本主人轮次内由当前模型自愿提交关系类型、连续原文及简短理由才记录临时联想；同轮一次候选、5分钟内一次确认，重新核验账号代际及活体原文，不保存引文或理由，不自动固化；不调用独立联想模型，确认可能产生原会话工具续答。旧文字即时凭据仅兼容核验，主 Session 与主人私信的公开视觉回忆也仅提供候选：两段不同 BV 的真实画面实际交付后，模型可自愿确认五类关系及原文；原活体、账号代际和遗忘核验通过才记录 visual-ai-v1 临时路径。主 Session 复用原轮次凭据，主人私信在原四步预算内的正常模型续答中可一次提交；不另调用联想模型，不保存引文/理由，不自动固化。好友私信与主人/好友公开评论的主动视觉回忆也使用同一 AI 候选核验：仅在实际送入原模型续答的公开证据完整时，按当前互动发放一次5分钟凭据；批量模型结果逐 item id 隔离，未确认、失效或引文不符不生成路径。普通按需批处理的公开回忆观察移至实际模型交付前；不新增模型调用或外发权限。后台 Life 与两条原创评论链路现复用实际交付的公开视觉候选；最多3条已有观察可组成3对，原模型最终决定可选确认一次，容量已满也不阻断已有候选，原总回忆容量不变；记录候选、未提议、拒绝及确认诊断。其他自动上下文仍待统一。主人私信支持同轮已提供经历的深层继续读取：每页最多2条，宿主管理签名游标及原时间范围，仍受原回合预算；好友/评论尚无续页。公开反思最多提供本批3条已有深层附件候选，可自主请求一次读取并增加一次原路由模型续答；无请求仍一次模型调用；本批与历史证据变化均拒绝本轮写入，私密批次不提供该能力。神经回忆场增加人生反思来源；不记录私密回忆或推测模型内部采用。通用非视觉语义联想、其他场景分页及自动上下文观察仍待统一。

%% dev.64：主人独立定向发现默认日常60秒/活跃30秒（原 dev.34 已保存配置保留），仍复用原私信意愿、账号、拒联、预算及回执门禁；不新增候选、记忆或外发权限。

  ownerExplore51["主人分享探索回聊｜原来源与采样/活体核验，模型可沉默；原额度与意愿封装，真实回执才入账"]
  intentions -.->|原分享与真实观察，活体仍清晰| ownerExplore51
  ownerExplore51 -.-> ownerChat
%% @code ownerExplore51 | lib/life-experience-continuity.mjs | export function ownerExplorationCandidate
%% @code ownerExplore51 | lib/life-willingness.mjs | function adoptOwnerExplorationDecision

selfTopic55["无既有契机：正常 Life 自主公开主题或休息｜同模型公开隔离构思"]
selfTopic55 --> planner
%% @code selfTopic55 | lib/autonomous-planner.mjs | const runPublicTopicSearch=async
attention56["原契机保留：技术让行不是 Life 拒绝/休息；合法候选重新选择"]
attention56 -.-> resume
%% @code attention56 | lib/autonomous-planner.mjs | reason='social-attention-yield'
planner -.-> candidateDecision57
  candidateDecision57["当前账号代际、模式、活体证据及待办原子项核验"]
  planner -.-> sharedCycle103
  sharedCycle103["Episode 与 Planner 连续选择及注册读取共享驱动；原公开目标及候选复核；原菜单不变"]
  %% @code sharedCycle103 | lib/life-agent-read-runtime.mjs | export async function runLifeToolCycle
  %% @code candidateDecision57 | lib/autonomous-planner.mjs | const primaryCurrent=()=>{

%% dev.64：共享视频视觉模型按格号描述，程序绑定真实采样时间；社交视觉回执分别展示画面/语音与失败原因，未核验不写观看。
%% dev.64：Windows Ollama 端口冲突只读诊断；模型页不启动服务，人工恢复优先官方桌面应用，不终止进程或切换地址。

%% dev.94: selected native CPU provider via scoped host; existing evidence and Life boundaries retained.
%% dev.95: V2 native image acceptance uses the managed runtime; round closure waits for admitted observation exit; Life gates unchanged.

  reflectDetail27 -.->|原反思首轮与深层续步| sharedCycle103

%% dev.135 普通渐进式意愿与强制工作模式
%% @code ordinaryObservationPhase135 | lib/long-term-memory.mjs | grantObservationPhase
ordinaryObservationPhase135["普通模式：观察清单获准后，绑定一项精确 id + file 详情与附件阶段"]
%% @code mainSessionWorkScope135 | lib/life-willingness.mjs | verifyOwnerWorkScope
mainSessionWorkScope135["强制外部写入：无 Life 否决，独立核验明确委托"]
%% @code mainSessionWorkRead141 | lib/life-agent-read-runtime.mjs | executeMainSessionPrivateRead
mainSessionWorkRead141["强制内部读取：统一 Agent 自选工具，真实任务与账号校验"]
mainSessionWorkRead141 --> verified
ordinaryObservationPhase135 -->|同一观察阶段| verified
mainSessionWorkScope135 -->|强制工作委托| intentions

%% dev.156: 原运行活动接收本次视觉失败/证据结果；主 Session 与行动树投影脱敏失败原因，原账号限期实际采样与正式图库分离。

%% dev.159: 本地低清/解码共用自然视觉主体提示，独立 DSH 保留精确协议；明确时间补看忽略宿主空候选占位。主 Session 原账号 SQLite 逐次观看回执持有本次已核验图库 ID，手账仅精确关联，不授权选片或写入。

%% dev.160: 主 Session 真实新局部补看复用逐次观看账本及本次图库引用；深层视图按真实时间范围归组。再次观看由 Life 自主选新范围或重看，不改变采样预算。存储预检与取消复用既有离线事务。

%% 2.8.4: 绑定主 Session 的空闲维护独立于 Life 自主选择与记忆写入。
mainCompact284["绑定主 Session｜open/closed queued 逐项精确确认；重放拦截未覆盖范围／空来源及无效来源保留 unknown；完整待整理原始范围及同次来源核验／原事务互斥／Token 与有界记忆结算分离／native 遮蔽汇报核验"]
nativeCompact284["DSH preset 压缩服务｜原生事务、保留尾部和历史证据"]
mainCompact284 --> nativeCompact284
%% @code mainCompact284 | lib/main-session-compaction.mjs | export function createMainSessionCompactor
%% @code mainCompact284 | lib/main-session-source.mjs | async function recoverPending
%% @code mainCompact284 | lib/main-session-source.mjs | async function verifyCompactionHistory
%% @code mainCompact284 | lib/main-session-recovery.mjs | const confirmClosedQueued=
%% @code nativeCompact284 | lib/main-session-compaction.mjs | services.compaction.compactNow

%% dev.10 NET-02：主人确认手动结束限流后降频，仅共享账本私信档位/互动观察；强制冷却、独立通道恢复、预算及历史保留；模型/连接恢复分别原入口，不主动派发。

%% dev.10 停止状态：既有任务生命周期非互斥计数 → projectMasterPause → 管理弹窗/设置内联；不新增调度、授权或全局停止凭据。刷新配置发现关闭时沿用视频取消请求。

%% 2.8.6-dev.13 第六阶段：已核实私信处罚进入原 DM 写权限预检，保留入站观察/历史，技术阻断不重放；现有发送事务门禁不变。配置补齐原注册字段，运行摘要复用原处罚账本。

%% dev.13 第34阶段：官方解析通知只交接未读刷新/会话变化提示；不构成消息正文、真实经历或外发授权，仍经原调度器/账号账本/预算及可信回执。

%% 2.8.6-dev.13：共用宿主文字任务路线、自检参数与独立记忆本进程宿主验证；多图桥接保留输入顺序。Life 单次视觉及固定图自检已优先走宿主；旧整轮视频 Headless 与首次引导依赖仍存在，尚未退役，不改变 Life 自主选择、工具权限及回执。

%% 2.8.6-dev.13：宿主多模态经专用只读 Python 取帧、原预算和分镜校验；固定原图自检人工确认。旧整轮与旧宿主 CLI 仍未退役。

%% dev.13: continuation shortlist at menu only; exact intention lookup retains canonical candidates. Observer detach publishes state; lane-only catch-up has guarded receipt.

%% dev.14 接收就绪及健康投影续批：当前绑定账号核验后真实收帧、官方监听接入，原有效 HTTP 计数写账后即可独立交接对应通道，不等待新私信/业务通知；不伪造提示、未读计数或消息。连接、观察器、账号代际变化废弃旧证明；真实提示、原30分钟起详情一致性核对及读取保护保留。已有共享预算临时暂停后，原浏览器维护入口优先恢复，恢复期间常规 HTTP 不抢先；明确/历史平台拒绝仍仅允许原确认核验。健康卡区分接收、回复开关、当前传输、读保护、历史计数及视觉资源；关闭回复仍保留待核对义务，禁止自动生成/发送。原模型顶层菜单候选列表投影为 choices:[{id}]，明确输出单数 id，内部合法目标及已有只读单元素 ids 兼容不变。无新增自然语言固定行为规则、调用、平台额度、轮询间隔或外发权限；真实宿主、B站、浏览器及模型复验仍待验。releaseReady:false。

%% dev.16: 原 replay ledger 按语义关联轮次记录 durableOutcomes，retry-single 未决；不提供压缩证明。

%% dev.22 后续：无 B站时仍使用同一 Planner；本地菜单只出现 owner-idle、真实主 Session owner-silence 与 skip，不读取平台事件、好友、视频、待办或社交候选。主人联系许可必须有显式保存证据，模型返回后重新核验 local scope 和候选来源。
subgraph localOwnerCandidates286["无 B站本地候选｜不混入平台机会"]
  localOwnerMenu286["当前唯一候选：主人主 Session idle contact"]
  localOwnerDecision286["同一 Planner 本地分支：owner-idle / owner-silence / skip"]
  localOwnerFence286["无 B站事件、视频、好友、DM、评论、平台待办"]
end
localOwnerMenu286 --> localOwnerDecision286
localOwnerDecision286 --> planner
localOwnerMenu286 -.-> localOwnerFence286
%% @code localOwnerMenu286 | index.js | const localOwnerContactScope=()=>
%% @code localOwnerDecision286 | lib/autonomous-planner.mjs | const tickLocalOwnerContact=async
%% @code localOwnerFence286 | lib/autonomous-planner.mjs | const tickLocalOwnerContact=async

%% dev.23：回访候选只含匿名 ID/原渠道/收件人类别；普通 Planner 与其他 Life 机会同次选择。仅精确选中后才加载该联系人原语境用于表达。
subgraph unifiedTodoFollowupCandidates286["dev.23｜同一 Life 菜单中的完成回访候选"]
  todoFollowupOpaque286["候选投影｜匿名 ID / DM或评论 / 主人或其他原请求者"]
  todoFollowupChoice286["普通 Planner 一次选择｜回访、其他机会或休息"]
  todoFollowupPrivateExpression286["精确选中后｜原请求语境仅进入该目标的表达阶段"]
  todoFollowupNotSelected286["未选中｜原回访账本不变，不记拒绝/延期，不耗预算"]
end
todoFollowupOpaque286 --> todoFollowupChoice286
todoFollowupChoice286 --> todoFollowupPrivateExpression286
todoFollowupChoice286 -.-> todoFollowupNotSelected286
%% @code todoFollowupOpaque286 | lib/owner-todo-followup.mjs | const listCandidates=()=>{
%% @code todoFollowupChoice286 | lib/autonomous-planner.mjs | export function plannerActionMenu
%% @code todoFollowupChoice286 | lib/autonomous-planner.mjs | if(parsed?.action==='followup_todo'
%% @code todoFollowupPrivateExpression286 | index.js | chooseReply:async
%% @code todoFollowupNotSelected286 | lib/autonomous-planner.mjs | const actionable=Boolean(

%% dev.22 正式续批：已入账 fresh 观察的原 ID 随分享决策与已核验 Episode（含完成观看待办）进入原管理时间线；仅 owner 显式投影并精确读取当前清晰经历，旧记录/缓存/遗忘/不匹配回退，画廊独立。无新增行为候选或权限。
%% @code discussionChoice286 | lib/comment-interact.mjs | async function prepareLifeSelectedDiscussion

%% dev.22：独立字幕/机器转写沿原同次已准入观察 ID 进入原 Episode/分享决策与主人时间线；采样器、官方字幕返回实际 CID，原清晰经历持久化真实采样时刻及文字时间跨度，遗忘不恢复；已知不同 CID 不作时间邻近拼接。ASR 实际 CID 和全部入口实机仍未签认。

%% dev.22：原 ASR 下载的单视频提取器同次 CID 经原转写回执、缓存及 MCP 传递到既有证据；缺失或冲突保留文字而不补造分P来源；不增加下载、读取预算或权限。

%% dev.22：原局部焦点回执保留实际 CID；已知不同分P的全局与局部描述独立保留，不进入同源整合或旧缺口修订。缺失 CID 沿用历史兼容路径；无新增模型、队列、权限。

%% dev.22 视频观察收口：同账号同权限域的 BV/CID 活体观察按真实分P分组；无 CID 的旧观察独立，不以时间相同合并缺口。精确来源详情、候选与神经投影复用原经历及原预算；同 BV/时间的旧模型菜单只提供一项可核验父经历，不新增选P协议。主人批准的手动遗漏私信复核取消固定72小时来信年龄，原单联系人50条快照、二次确认、授权及未知发送冻结不变。

%% dev.22 单条未知私信：主人显式核实原事务及最新单来源平台快照，只结算已核实历史，原事务键不重用；原失败另行通过遗漏复核和 Life 原意愿/权限/预算。历史警告带原时间，与当前平台限制分离。

%% dev.22 主人私信公开工具续行：同次已核验作者投稿可提供新 BV；仅未尝试候选在原读取预算内重复资料核验。真实全局采样锚点复用原局部规划、视觉租约和 CID 回执，异源/未知不声称同分P；无新写入授权。

%% dev.22 主人私信有限写入首批：原统一终止选择、当前来信明确委托及已核验 BV -> 原 Life 接纳/原私信领取 -> 原 MCP 精确一次性提交与真实回执；点赞/指定已有收藏夹/核验作者关注，未知不重试；正文类跨渠道外发尚未接通。
```

## 三、可信回执与记忆闭环

```mermaid
%% dev.4: 原已核验评论好奇线索的主观问题/时间进入原 Planner；现行节点、优先及事务不变。
%% 2.8.7-dev.4 接续：现有情绪标签与累积正负度分别解释为柔性语义线索，不改变持久状态、衰减或意愿；真正多时间尺度情绪与精确来源契机仍为设计。反思证据仅索引请求别名，原完整维护和首行/隐私语义不变。
%% 2.8.7-dev.4 接续：owner-idle 可从原 Gateway 复用已确认的本人公开评论/回复；模型前后及选中交流派发前重新核验原记忆 ID/内容、账号代际和授权，不注入他人原话或私密材料，不将历史背景伪装成新事件。精确视频事件及原账本不变；情绪、反思完成契机仍待。
%% dev.22 §69：原生 Episode 三类精确写入复用原 Life seal、跨语言执行器、账号/权限/额度与独立回执；梗图绑定真实字节摘要和原文，收藏夹/取关绑定原自主来源及创建/关注证据。旧未知来源不准入，不新增批量动作、模型审批或主 Session/社交裸写工具。
%% 2.8.6 正式版审计：私密经历提取的既有可选 emotion_imprint 示例明确字段，仍由模型独立判断，不补造印记，不改变存储、衰减及遗忘。
%% dev.22 §68：明确新入选回执复用原相遇账本与共享预约，同 BV Episode 得到脱敏相遇快照；原自主关注配置与收藏夹清单预约恢复，未扩展梗图、删除、取关写入凭据或新增职责节点。
%% dev.22 §67：Episode 消费已保存的阅读/挑选软参考与已批准评论 style，复用原公开表达语境；单项/组合内部阻断码沿原脱敏轨迹，原权限、事务、预算及未知冻结不变。
%% dev.22 §53：自主动态沿原小时/评论机会、原 Life 协调及草稿/发布链路；同一公开选材有界摘要及活体复核，分段脱敏诊断，原额度/时钟/权限/未知保护不变。梗库原已审核快照 UTF-8 传输，原容量/候选页不变。
%% dev.22 §44 有限行动及动态结算：主人私信原稿菜单复用原活体来源复核，作者动态保留精确字符串 ID；Python 原暂停/测试隔离守卫在 SQLite 额度预约后再次复核，子进程异常按原生命周期释放；原预约行精确返回，明确未发与未知分别结算，组合未准入子项记录未发，原停止及防重不变。
%% dev.22 §42 经维护者明确批准：公开作者动态列表经共享读预约与匿名 SDK，只返回精确作者的首批公开条目；主人私信本轮已核验目标和原文委托下支持原评论、指定好友私信及已有动态草稿发布，单次 Life 选择可携带原组合上限内不同动作，各子项独立精确凭据、顺序提交和回执，任一非 verified 即停止且原未知不重发；无 B站本地原主人联系许可覆盖真实主 Session 静默来源，不开放平台能力或改变联系节奏。
%% dev.22 §41 检查点：主人私信有限平台行动、记忆及待办写入的实际回执与此前公开读取事实贯通原终端表达、拒绝披露后的隔离表达及事实修订；终端阶段不恢复旧工具菜单或再次接收待办。私密反思只按真实持久化回执中的原证据键关联领悟，未被采用的候选标为已评估而非形成领悟。原作用域、权限、意愿、预算、未知保护和模型轮次不变。
%% dev.22 §40 检查点：主人私信新公开搜索有效入场即清除旧可执行目标，失败仍保留此前真实只读回执；观察详情绑定原实际图像字节与主人轮次，沿既有回忆/发送守卫复核，原图过期、撤权或换轮不交付旧表达；有限平台行动、记忆及待办写入后共用终端表达投影，已取得事实保留，不再展示可操作菜单。原权限、预算、意愿、写入回执及未知保护不变。
%% dev.22 §39 正式交付：生活动态沿原草稿预约、独立平台回查、原 Life 完成回执与后续互动贯通；异步发布仅合并同预约行，保持其他并发草稿/核验与额度记录，原未知不重发；核验绑定当前账号、代际、动态 ID 和原正文。已确认的本人动态仍用于精确评论区定位，必须独立核验平台作者及目标；主人私信原自愿近期活动读取可提供当前账号已确认动态（仅原核验时事实，不保证本轮可见），原权限、读取额度和意愿不变。
%% dev.22 累计交付：主 Session 公开/主人私有视觉反向回忆通过现行宿主回调绑定原选中来源，公开原 Gateway 投影及联想证据保持、私有仅本地原选中片段指纹，不重排、不追加后来的观察；原私密读取许可结算及工具返回前复核。画廊详情与原附件准备复用同轮现有精确图像来源校验，绑定实际图像字节，过期、失效或换号时不返回旧详情或附件描述；宿主已准备的附件不等于送达，不删除宿主已保存文件或撤回已交付内容。无新增工具、模型调用、平台读取、固定行为规则、预算或权限；本地 owner-idle/skip 范围不变。
%% dev.22 多专项续批：带平台主 Session 静默续聊绑定原选择来源；好友主动联系沿原预约/代际/许可/共同经历守卫至实际提交，换号不向新账号结算；主人私信行动后只读事实与真实回执共同供最终表达，不恢复旧菜单；主 Session 深层回忆绑定实际返回片段，原读取结算及返回前活体复核；原预算/权限/意愿/协议保持。
%% dev.22 主人私信公开读取续行：同轮真实搜索/投稿候选及已核验资料快照随原回执保留；选择新作品或资料失败不覆盖原事实，旧回执不恢复旧目标/权限，原预算及写入事务不变。
%% dev.22 主 Session 普通/日期范围/分类浅层回忆：原长期/Gateway 来源凭据复用，原读取许可结算与挂载工具返回前复核；不撤回已交付宿主上下文，深层详情/附件/自动注入仍开放。
%% dev.22 主人私信普通经历/精确 BV：原 Gateway 投影绑定原经历 ID/阶段/内容指纹，聚合继承实际成员；原检索守卫贯至现行回复/提交，旧证据不借新观察，主 Session 等其他入口仍开放。
%% dev.22 主人私信普通长期事实/私人领悟：原选择 ID 与内存指纹复核，经现行互动批处理/原回忆守卫到发送提交；原自主披露、权限、预算、回执不变；聚合经历等仍开放。
%% dev.22 动态新草稿：原公开 clear 经历 ID/有限投影摘要绑定，模型返回及 Node 发布前复核；同 BV 新经历不替代原来源，旧稿兼容不补造；原权限、预算、发送回执与未知冻结不变。
%% dev.22 主动视频分享：原最终链接正文先于 Life 选择，复用一次性 sealedSocial 绑定原收件人/来源/正文；原许可与活体选片守卫贯至 MCP 提交，原事务与未知冻结保持，职责拓扑不变。
%% dev.22 私信逐气泡：原 P6/联系人许可与活体回忆守卫共同贯至 MCP 实际提交；原账户、事务、防重、未知冻结保持，职责拓扑不变。
%% dev.22 主人私信公开工具续批：原有界 Life 读取循环按真实候选提供搜索、资料、讨论、全局观察、作者公开资料与近期行动回执；原权限、视觉租约、作用域及真实经历回执保持；不授予任何平台写入。
%% dev.22 维护者批准 B：同联系人活体私密回忆经原 Life 自主披露及发送前来源守卫；公开语境隔离；原 MCP 回复提交及异步气泡复核保留既有事务。A 有限工具自主 Agent 已获批准，现行统一私信循环接六项公开读取；写入仍待收口；职责拓扑不变。
%% dev.22 已批准主动讨论解耦：阅读仅构成本次临时候选，Life 明确选中一个精确引用才交原评论执行器；旧无选择凭据积压不派发，真实入站独立，原额度/权限/回执不变。
%% dev.22 公开讨论续批：原账号已确认回复账本投影作品/账号/主动讨论聚合进度，真实入站与自主阅读区分；原自动社交许可重验、主动讨论不享入站节奏豁免。原意愿/额度/事务不变。派生 Embedding 文本截断及本地请求规范 Unicode，不改原记忆。
%% dev.22 正式续批：私信部分观察沿原分享决策最小采样回执进入原时间线及同次 Gateway 投影，保持原失败/语音分类；主 Session 原批量核验窗口回调复用主人手账，绑定与原视觉/账号代际及 fresh 检查保持，不改预算、Life 选择、权限或原完整观看判定。
%% dev.22 续批：原分镜部分核验证明进入同次内部回执和原 Episode 独立时间线，完整观看、原汇报、去重、意愿及权限不变；独立补看保留原协调器已准入待补偿引用。
%% dev.22 续批：已准入待补偿观察保留同次引用，清晰证据仍由 Gateway 精确回读；原 Life 自主局部补看独立投影实际窗口与采样，不改意愿、计数、模型上下文、汇报或权限。
%% 本次恢复续批（2.8.6-dev.22）：原同轮普通 Planner 菜单的其他动作类别只读投影到 Episode 续行，不含目标/身份/私密主题/授权；原 stop/skip 暂停语义与下一轮候选复核不变。公开表达复用统一 Life Voice 语义上下文，区分诱导内容与自己的独立意愿；原外发许可、证据、预算、事务及未知冻结不变，不加词表、配额、第二次模型或调度。真实模型与平台验收待。
%% dev.21：原 owner-idle 候选以已接受同日联系后继派生，捕获身份并执行前精确重验；原 unknown 冻结、授权、额度、冷却与回执保持；整体方案可保留其余设置，原配置事务不变。
%% dev.20 后续：整体方案复用原管理配置规划→账号/能力/配置修订与明确授权→persistCfg；预览无写入，无新模式/调度/记忆账本；无平台仅记忆配置，运行职责拓扑不变。
%% dev.20：自定义主人联系最短1分钟、0=不限量；共用原账本保留当前日与未知/部分回执，原授权、时段、冷却、同源防重及架构拓扑不变。整体引导方案仅待评审。
%% dev.19 当前：原生压缩与自动记忆互斥事务，核验原始事件接口，压缩后 Token 回读；精确成功 checkpoint 的原始文本可有界补记，unknown 不重放。以下旧门禁注释为历史。
%% dev.18 实机续修：宿主恢复使用工作区登记原生完整 ID，保留脱敏失败码；新装默认自动向主 Session 汇报，旧关闭保留；首次引导直接选择平台，演练不修改实际能力，原重启门禁不变。
%% dev.18 实时主人原始内容形态核验复用历史 sourceTextDigest；缺失保持 unknown，后续轮正常，非完整压缩结算。
%% dev.18 反馈：已核验主 Session 主人/助手语境；清晰私有通用经历来源投影；本次行为模型失败证据进入原联系验收，非宿主恢复回执。
%% dev.18：联系验收保留具体阻断码/原绑定状态，原注册 Agent ID 核验；历史排除仅未覆盖区间 unknown，压缩保护不变；独立记忆不依赖平台，原自主桥仍依赖 platformReady。
%% dev.17 来源一致性：实时与历史复用原可信主人 principal 判定，委托输入完成范围沿原空来源 unknown，投影复核；真实后续轮正常整理，原压缩保护不变。自动记忆与生活汇报收集/投递独立；quiet-hours 原准入不变。
%% dev.17 实机反馈内部续批：短暂停顿：真实多气泡续步 ID 关联原主人轮，最后气泡完成后起算原停顿；当前和近期同 surface 已核验交换共用原4200字符预算，不增加固定时间/预算。显式本机主动联系验收仅复用 Life 原 owner-idle/skip 候选、原额度/绑定/权限及真实排队事务，不结算其他机会；自动记忆写入独立于可选生活汇报桥。公告镜像成功而官方待核验分别展示；不改变网络或公告权威。好友分享原离线回归继续，真实宿主和自然分享待验。releaseReady:false。
%% dev.17 来源竞态：同绑定真实 surface replace 更新进程内修订，异步正文快照前后复核；陈旧 source-changed，原 append、pending/unknown、不重放及 memory-unsettled 保护不变。
%% dev.17 本次阶段交付：短暂停顿真实当前/上一轮文本精确回读，仅独立私密意愿输入；好友视频分享原核验草稿进入专属意愿；原权限/仲裁不变，fence 未决保留，不是压缩证明。releaseReady:false。
%% dev.17 续批：宿主按需恢复独立默认开；仅原联系已选或到期静默汇报，原注册 Agent 回读、账号绑定授权复核；不改压缩保护。
%% dev.16 阶段交付：原同批精确活体回执在后续 writer 失败出口亦复核；无正面回执仍未决，不提供压缩许可。
%% dev.17 阶段交付：历史替换按 surface 位置核验；原精确指纹回读开放/闭合 queued；原计量绑定确切 Session 对象。未开放后台恢复与主动压缩，releaseReady:false。
%% dev.17：同账号活体 clear 精确回读新闭合 queued 全部指纹，原未决计数精确结算；旧聚合未知不升级，非压缩证明。短暂停顿一次性预约标记原真实合格意愿及事务，顶部五态只读投影；额度不变。releaseReady:false。
%% dev.16 续批：owner 手账以既有 opaque ref 精确同账号关联已核验分享公开标题/BV，不扩展留存或读取私信；同批未决 proposal 在来源关闭前可原锁精确回读活体回执，旧聚合未决/压缩保护不变。
%% dev.16 续批：部分写入失败不抹去其他轮的完整关联回执；原历史分页补齐同轮同step工具call/result最小引用，原文本投影/防重放账本/压缩保护不变。维护者已确认恢复在线补投2条、剩余0；独立联系/短暂停顿/宿主计量待正式交付后实机。releaseReady:false。
%% dev.16 续批：维护者批准经历桥/主动联系/短暂停顿独立授权，原绑定、账号、Life 意愿、额度及未知事务保留；同源 model-input 标记实际主联系候选。原 memory-unsettled 保留写入禁令；同 agent/seq/阈值只读宿主计量不构成结算或压缩许可。真实补投、联系及压缩仍待实机。releaseReady:false。
%% dev.15 实机诊断续批：原主 Session 维护周期独立记录五态及配置变化，原静默投递回执记录真实结算/受阻；轻量目录投影状态与现有开关限制，不新增调度、模型或权限；既有联系准入与同步桥耦合待明确批准解开，架构接线不变。releaseReady:false。
%% dev.14 跨会话续批：已核验全局/局部观察统一非枚举内部回执，原包装保留同次 ID，指定时刻手账与经历共用 ID；缓存不造新经历、画廊失败独立。原回访 scanReady 供执行与无副作用候选预检；普通 Planner 尚未消费，不代表统一模型、持久时间线或发布验收完成。releaseReady:false。
%% dev.14 统一观察续批：社交、Life 与明确选择画面的自主计划复用视觉准入及同视频租约；实际视觉阶段结束释放共享槽，仍跟踪整个结算生命周期。统一全局内部操作 ID 与经历写入、主 Session 原观看记录；fresh 同账号精确回放引用由同一投影函数消费。明确 standard/deep 的计划仅在原视觉证据核验成功后完成，skim 仍是资料读取；真实新观察沿原深层记忆与计划 Episode 结算，缓存不产生新观察。保留原12秒等待、容量、重试、权限与账号保护；独立局部补看全场景回执仍待收口。
%% dev.14 公开观察回放：四处真实观察保存收口至 life-video-gallery.settleVerifiedVideoReplay；现有账号/授权/视觉证明与 fresh 状态核验后保存同次采样的回放并发布原活动回执，先于共享 Episode/手账绑定；分享者关系不决定公开画面回放，非主人分享关闭临时原始失败文字保留，主人诊断独立。既有12小时/容量、模型/平台预算及隐私门禁不变；缓存/失败不生成新回放，保存失败不伪造经历。其他非 Episode 的长期时间线归一仍待设计。
%% dev.14 正式累计交付：原待办与回访持久化实现归入 life-plan-store.mjs，原文件、版本、容量、锁和未决事务保留；无磁盘迁移。技术恢复与自主延期各用原三次边界，未分类历史尝试保守占用两类预算，六小时与七天边界不变。既有 LifeWillingness 同窗回访候选只公开已核验完成数，不混入原请求/私下经历；整窗不行动或选择其他候选不消耗回访预算，不归因某个联系人被拒绝；普通 Planner 与回访全部候选仍未合并为一次模型调用。互动唯一合法 JSON 前置说明兼容，原 ID/权限/回执不变。命令行导出 401 时使用标明年龄的本机聚合采样，保留主人认证与非实时区别。
%% dev.14 计划接续续批：原独立待办回访定时器物理移除，原 Planner 生命周期内单时钟按原两类到期时间串行检查（启动5秒回访、60秒生活检查、原可配置回访间隔），不积压补跑。手动检查及原独立授权/冷却/未知回执冻结保留；尚未将回访合并为同一次候选模型投票。原待办账本新增当前账号 Life 计划视图，候选、未来预约、完成证据和执行读取共用真实计划记录，不复制或迁移历史账本。技术失败独立持久化 retryAt 与计数，自主延期单独计数；兼容旧 nextAt，不猜测历史来源，原总次数上限、六小时等待和七天期限未改。未签认独立技术恢复预算、统一候选决策、存储物理迁移和实机。
%% dev.14 回访结算续批：原 Life 对含回访候选的有效 skip/defer 返回自愿来源，准入/竞争/模型失效与表达失败不冒充自愿延期；原账本登记实际来源和下次检查依据，旧记录无来源不猜测，达到原次数上限只记停止自动回访，不记录为多次主动拒绝。保留原次数、间隔、期限、独立调度及发送/未知事务冻结；技术失败独立恢复策略仍待批准。
%% dev.14 经历驱动交流验收续批：原同联系人真实公开经历的既有有限抽样描述与标题/帧数一同进入已有授权的熟人候选，Life 在决定联系前即可考虑话题；描述为不可信数据而非完整观看、逐帧事实或指令。原执行前经历/权限复核、意愿、预算、冷却及事务不变；决策轨迹只记录 friend-shared-experience 来源类别和既有外发技术失败码，不记录正文。
%% dev.14 待办回访接续：原请求主题、已有成功只读回执数量及现存相关经历在原 Life 意愿判断之前进入同一联系人语境；相关经历为不可信联想资料，不代表完整观看或原请求全部完成。合并候选不传递该私下语境。缺少两类证据时沿原延期结果而不先调用意愿模型；已有证据在选择与表达、实际派发前复核，原表达不进行第二次意愿投票。独立回访调度、历史账本、权限、冷却、发送及未知冻结保持不变。尚未统一 Planner 调度或迁移数据，真实模型及原生评论/@ 接管仍待实机，releaseReady:false。
%% dev.14 意愿语义续批：普通机会不等于承诺；保留 owner 来源与自主接纳区别，私信事实修订沿原上下文路线；不新增调度或外发。
%% dev.14 自然社交续批：已核验的分享视频实际观察、成功写入公开经历后，原 Episode 观察步骤保留精确记忆引用；仅同账号、同分享来源、同联系人、仍有效的公开经历可进入原已有授权的自主联系候选，作为可选话题；执行前重新核验，遗忘、撤权、错人不投影。不新增回访队列、意愿权重、外发许可或模型调用。普通兴趣与明确自主承诺区分，未观看不等于不能观看；旧自主待办及其完成回访保留，不强制汇报。
%% dev.14 三通道能力对等续批：原生同账号通用命令候选请求原双 lane 未读刷新；同账号有效心跳与完整计数写账后按连接交接，不等待新评论或@；逐类业务仍待实机核验，断开或拒绝保留原保护；纯刷新不假设私信发件人。公开分享的可选视频观察/延期按既有同源只读许可（含获准陌生人），不授予私密读取、外发或主人权限。线下夹具通过，真实评论/@ 原生帧和各类交接验收仍阻塞发布。
%% dev.14 视觉连续理解：每张分镜保留经原格号/时间核验的可选摘要，按采样先后归纳变化；现有全局/局部证据整合沿用视频模型无工具文本调用。摘要不替代视觉格、截断不视为完成，Life 意愿与预算不变。 已解析的分镜摘要在原长度上限内保留至分镜交接和简短 Life 决策语境；不生成额外摘要、不改变证据结算。
%% dev.14 社交接续：同轮明确选择的已核验公开视频兴趣（不要求发出回复）进入原公开 Episode；分享链接选择可复用已核验资料。原授权、普通预算、视觉门禁、未知外发冻结不变。诊断调用与预约分开，子只读回执与后续协议失败分开。
%% dev.14 历史迁移：原生私信 WebSocket 已接生产调度，联系人进入原详情队列，评论原固定 HTTP；Life 候选、意愿、权限和回执归属不变。
%% dev.14 维护者批准旧 DSH Headless 生产执行退役：只允许宿主模型；旧模型同步拒绝，旧 CLI 证明不能授权；视频日报生成及展示退役，保留真实运行诊断/回执、历史归档，Chromium 不变。实际宿主升级与视觉验收仍待完成。
%% dev.14 Headless 退役续批：独立宿主记忆真实路线验证后原 first-start 持久迁移标记，不借旧 CLI 回执；原报告读取意愿账本逐项写入结果及已核验独立字幕/转写来源，精确日入选数来自原 SQLite；只读报告不授权行为，代际/开关失效丢弃，旧兼容及实机门禁保留。
%% dev.14 自主生活停摆续批（实机验证候选）：普通手动考虑与自动生活复用同一合法公开搜索、Episode 续行菜单及执行路径；专用待办、分享、匿名社交及视频入口继续原范围。普通决策和 Episode 续行按真实候选提供说明，合并重复提示，保留核心人设、模拟状态、休息决定、动作契约、账号、权限、原预算和回执。无新增固定行为、调度器或普通轮次模型调用。12月9日日志五次 skip 尚不能归因到单一因素；同源离线装配及执行回归不等于真实模型行为恢复，releaseReady:false。
%% dev.14 普通 Life 输出字段按实际动作菜单呈现，首页 action-only 由原入口绑定能力，续行使用精确 id；原权限及休息契约不变。
%% dev.14 接收流量续批：相应 lane 已就绪且官方监听接入时，专用浏览器冗余详情及无刷新义务的计数 GET 先于预算取消；原宿主核对、断线补偿和拒绝保护不变。历史拒绝恢复与普通冷却分别诊断。
%% dev.14 接收流量续批：当前账号私信 push 已核验且官方监听接入时，专用后台浏览器 get_sessions 在占用原预算前取消；宿主继续按需发现与补偿。启动/断线恢复原门禁，保留平台拒绝；浏览器响应及限流日志区分来源。
%% dev.14 语义续批：普通生活明确评论/写作/发出前检查不构成浏览观察的前置条件；匿名关注同样区分后续表达。原人设原文与人格预算不变，说明在决策提示中独立提供；不新增行动、权限、固定行为规则或调用次数。真实模型长期停摆仍待验证。
%% dev.14 生活决策预算续批：planner 保持1900/1100原上限与原权重，将短段未用预算返还尚未完整投影的原人格段；情绪读取失败不清空整个角色，原结构化模拟状态按实际模型输入记录状态/有限数值及人格段总长，不保存提示词、历史、私人来源或推断休息原因。核心人设原文、成长阈值、意愿、调度、外发权限不变。
%% dev.14 生活决策场景修复：原统一 Life Voice 按 planner 场景及普通1900/匿名1100原预算组装同一人格、成长与模拟状态，不注入聊天专属表达节奏；按真实菜单提供对应说明，解释 resume_episode 进入后续决策而非自动观看。原执行权限、选择休息、模型路线及调度不变。
%% dev.14 续批：自然 15/200/20、安静 30/160/30，活跃不变，旧配置显式选档迁移；额外私信续想使用原同会话历史与本轮真实回执，公开主题构思复用已开启的公开探索主题，技术拦截记录具体代码，不增加调度、平台读取、模型调用或外发授权。
%% dev.14 社交基础语境修复：原私信详情快照按同账号同 UID 临时合并双向历史，复用原期限及配置；精简模型恢复时间锚点；视频/动态主评论、父评论、邻近回复独立于扩展视频资料投影至首次社交决策。原按需读取、意愿、去重及外发保护不变。
%% dev.14 故障审计修补：原私信生成器输出程序抑制分类，未外发草稿不记 model-skip 或 seen，复用原有界延期/复核；原未知发送和历史防重账本不重放。Life 诊断输入/输出字符数保留真实长度，不记录正文。
%% dev.13 Go/NEXT 恢复续批：维护者批准仅 Go 本机 Linux ARM64 UID=0（宿主 DSH_GO_RUNTIME_ROOT 标识）关闭专用 Chromium 沙箱；安装验证与实际扫码/核验/CDP pipe 使用同一策略，其他宿主不变。升级时已有缓存仅本地自动复验，不额外 pip/apt/下载，通过后原会话按维护节拍恢复，失败 HTTP 备用。NEXT 及无旧 admission 的官方新宿主显式打开时先请求当前根登录（无旧端口/Token 缓存或跳转片段），再由干净引导页等待实际 owner HTML，403 与凭据异常仍拒绝，细分失败原因；rc.5 保留原官方入口。宿主模型可用或已迁移时，旧 Headless 来源能力编辑入口也不可写，不新增模型调用，不改变 Life、账号、平台预算或外发授权。独立媒体回执、完整工具漏斗、旧 CLI 物理退役与 Go/NEXT 实机验收仍待完成。
%% dev.13：旧候选自主核验成功与原生 Episode 同一账本提交，继承原入选时间和 BV；当前一次性评论票据消费后、授予执行 grant 前与旧恢复共用 SQLite 条件结算。原视觉、账号、额度及外发回执不变。
%% dev.13：旧兼容评论恢复最终 want/pass 先由宿主原 SQLite 条件事务结算后才返回；仅旧 pending 恢复，当时原生候选仍只读，账号代际绑定、未知结果不重试、不生成发送回执。
%% dev.13：原生探索报告与 Life 反馈区分真实首页发现、旧轮入选接续及来源未知的旧记录；原账本保存首页来源和评论读取条数，历史缺项不回填，视觉仅累计可信采样格数。管理中心「插件状态」按宿主日期手动只读查询原 report 接口的 episodeOnly 视图，不读取旧报告文件，不扩大权限、网络、预算或意愿；旧完整工具漏斗、评论恢复及 CLI 退役仍待续。
%% dev.13：旧整轮报告迁移续批，首页初次发现与补充候选分别在原 LifeOpportunities 的既有 episodeHistory.videos 保留真实快照，旧合并候选不能反推单步来源；原 /api/bili-duty/report 在原主人、同源、账号代际及报告开关内增加独立 episodeReport 只读投影，按宿主本地日统计保留的探索步骤和不同 BV 的回执，不改旧报告文件及 text/exists/file，不作为记忆、工具总量、入选总数、评论回执、外发或完整观看证据。无新增调度、网络或模型调用；管理页面展示、旧工具完整漏斗、评论恢复及 CLI 退役待续。
%% dev.14（维护者批准）：淘汰固定五步和四次续行门禁；资源暂停不关闭原意愿；原期限、预算、授权、去重与历史章节兼容。
%% 历史 dev.13（已批准，dev.14已退役该执行边界）：五步仍为执行段边界；每段末尾有真实新证据可登记唯一可选后继，不以续章深度拒绝；继承原冷却、有效期、已读集合、账号与预算，不自动继续。
%% dev.13：顶层独立视频/作者核验到步骤边界仍登记真实读取，结束状态与实际回执分离；同轮及重新选择已获准的可选续章时复用原父子账本关系和临时 session 迁移（已有子段不覆盖，过期上下文不恢复）。宿主 Life 下一次正常决策可读取原探索账本近时匿名视频步骤摘要，沿用旧反馈窗口和条数，不将步骤计数冒充工具总量、旧 CLI 退出或完整观看；不创建新唤醒、额外模型调用或权限。
%% dev.13：真实视觉观察在步骤边界复用既有可选续章；原生同账号公共视频观察回执接入既有因果桥；不调整步骤预算、权限或自主意愿。
%% dev.13：Life 明确选择观察时复用原账号选片账本；详情核验不入选，账本失败不阻断合法观察，代际失效停止；入选不等于观看或外发。远程视觉文字连接复测使用宿主实际视觉路由，不继承不同视频模型的思考档位。
%% dev.13：宿主模型服务可用时，首次模型目录/文字验证、默认及视频模型保存、分组设置恢复验证使用实际宿主路线；按 Provider/Model/思考深度与已知来源配置指纹保存独立宿主验证回执，来源不可核验时仅当前服务有效。旧已完成引导可保留遗留回执过渡，新安装不能将旧回执当成宿主验证。无宿主 CLI 兼容及旧整轮报告/评论恢复义务尚待收口；不改变 Life 意愿、账号、权限及预算。
%% dev.13：自主与手动首页入口在宿主模型可用时直接读取真实候选并接入原 Life Episode；候选不等于入选或观看；空首页正常结算原启动预算；宿主混合入口使用原 Life 首页/公开主题搜索及续行，不再委派整轮 CLI；无宿主兼容与旧配置门禁仍保留。
%% dev.13 续批：旧整轮仍 Headless；已选 BV 经原临时桥复用宿主单次远程视觉；真实入选先记回执、取消单独统计，不等于观看或评论成功。
%% dev.11 未交付候选：实例独占后启动自动迁移，Node 实际宿主复核，权威不确定冻结业务；已交付 stage2 仍关闭自动新迁移。
%% dev.11 阶段联调续批：原反思调度读取 Gateway 活体来源账号元数据，异账号候选保留待处理；私密证据与认识复核账号、旧无账号独立成批，新候选不重复存摘要；无新增模型或衰减协议，自动新迁移仍关闭。
%% dev.11 续批：主人/好友 private-social 同一可选情绪印记及原衰减、遗忘、私密域；SQLite 权威投影复用完整核验结果，原容量不变，自动发布关闭；通用反思/AI 语义衰减未接。
%% dev.11 最新：实例独占后启动结算 episodic-startup；停机工具只准备候选，实际宿主复核才提交；自动新迁移发布仍关闭；冷快照和诊断尊重唯一权威与隐私。
%% dev.11 续批：Gateway、备份及分盘核验复用 episodic-authority；普通启动仍为 JSON。仅提交定位记录可选择 SQLite；内部日志化切换已隔离验收，自动启动发布及救援入口未接线。
%% dev.11 实施中：新通用经历独立情绪印记由原 Gateway 衰减，普通显式主人回忆共享原预算；生产仍为 JSON，候选 SQLite 不属于现行运行路线。
%% 2.8.6-dev.10（继承 dev.7 合并基线）：继承原记忆开发和 2.8.5 正常卸载释放；主 Session 来源观察随 Bridge 停止，通用经历复用 outbox 串行结算；dev.8 已接显式分类回忆和生产写入；dev.9 待整理完成轮次引用与按需文本投影读取，私信按本批持久受理清理；原私信空闲时段已接主 Session 顺序读取连续内存引用、同一输入预算内跨轮语义整理及同轮防重；批次未完整决定退回单轮，非跨渠道归并；独立自动记忆复用同一时段及原 memory/reflection 路线，不读取 DM 缓冲，非持久结算。 同一可信主人消息可用活体清晰经历原键复算提供同源候选，模型明确确认且再次核验才计重复；不强化、不恢复遗忘、不推定跨渠道同一事件。 本轮同一主人清晰历史候选也供跨消息/渠道后台语义复核，双侧片段、类型与活体再核验，不进好友/公开回忆、不读档案、不强化、非平台身份与持久结算。
%% dev.10 完整代码收口：原主 Session 空闲消费者使用官方固定切面分页及本地最小来源/处理/撤销凭据；未知不重放，原 outbox 补偿；非完整记忆结算或压缩许可；真实 DSH/Windows 待验。以下分批说明是历史。
%% dev.10 收口前一致性：原清晰同源候选复核来源键与已有来源摘要，暂停状态只读报告缺口，Embedding 关闭时保留文本回退；架构接线不变，历史补记协议仍待批准。
%% dev.10 续批：显式分类自主回忆复用可信账号清晰/模糊经历向量和原预算，异步复核、只读与文本回退；未写入的多轮退回单轮机会可在同绑定暂停恢复，空决定复核原投影；非持久结算及跨进程历史重放。
%% dev.10 后台主人整理续批：原清晰通用经历只读向量候选优先，原四条预算、同源优先、真实主人轮次和活体证据复核；非自动合并，普通主动回忆仍待实施。
%% dev.10 向量准备续批：当前可信主人账号清晰/模糊通用经历接原 Embedding 索引，启动同步/重建及写入/阶段变化增量维护；神经回忆场只读真实余弦，异步后复核活体节点与摘要，保留原 trace/遗忘、公开证据及模型候选权限；普通回忆/无平台/AI 归并仍待后续。
%% dev.10 暂停退出补充：已有总开关准入的宿主无工具后台模型流持有本实例取消信号；总开关关闭或实例停止请求取消，实际流结束前保留原在途工作凭据；独立显式回忆/模型测试、主 Session 原生任务、已提交外发及 Headless 回执不强制取消。真实宿主退出警告归属及复验待确认。
%% dev.10 首批：总开关暂停撤销旧监听和在途凭据，同一活体绑定仅恢复未尝试完成轮次引用；未观察区间为缺口，跨重启历史与防复活待实施，非持久结算。
%% dev.10 第二批：主动工具/自动整理共享摘要无关的私密来源身份，原 outbox 与衰减库保留来源元数据；仅现存条目内部核验，非结算、非历史重放门禁。
%% dev.10 实机修复：原主人管理中心当前可信平台账号通用经历显式非强化回忆与最近列表，独立于共享模型检索；自动整理日志分类和实际保存/待补偿/未确认计数，不开放历史重放。神经回忆场复用主人账号通用经历文本匹配，不进入共享向量索引及公开证据连线。
%% 2.8.5-dev.7：绑定主 Session 的原 Bridge 生命周期接入实时宿主事件来源观察；仅最小引用与脱敏进度，无正文、历史、模型调用或持久结算，不接平台成功回执。
%% 2.8.5-dev.6：协调器新增通用经历内部入口 → 同一 Gateway，复用原私密审核、衰减、遗忘、备份；显式分类主 Session 回忆已接通，不进入旧默认回忆/公开反思与兴趣。真实消息和工具生产者待 dev.7/8，统一回忆待 dev.11。
%% 2.8.5-dev.5：主 Session 与主人私信显式语义分类；新未分类 event，稳定事实按准确键/目标修订，历史无类型候选保留旧含义；原存储与授权接线不变。
%% 2.8.5-dev.4：已有私信经历提炼与反思共用 reflection 配置；平台凝练复用原 memory 调度/35 秒预算但选择 reflection；独立检索、无平台凝练保留 memory 与验证，原私密证据、记忆域和事务不变。
%% 2.8.5-dev.3：身份记忆显式分类写入与重要度分离（反思/凝练为 event）；未分类旧入口仍走旧阈值适配。原存储、Life 执行、权限、经历衰减及压缩接线不变。
%% 2.8.5 Hotfix dev.5：正常生产卸载结算成功后释放原所有者租约；失败/超时保锁，真实 Market 待验。
%% 2.8.5 Hotfix dev.4：互动批、通知轮询、主 Session 桥接和视频授权 HTTP 服务终止等待；历史阶段未 seal。
%% 2.8.5 Hotfix dev.2：在途工作与安装回执加入共享实例停止等待；历史阶段未 seal，热交接仍未开放。
%% 2.8.5 Hotfix dev.3：自动 Session 作用域终止等待、周期工作及已审计上游后的 outbox 快照；原业务归属、权限不变，历史阶段未 seal。
%% 2.8.4：本图业务接线只在共享资料进程独占及原启动门禁通过后运行；候选、回执、意愿与权限不变。
%% dev.190：原账本读写容量闭环、合法旧 JSON 恢复；现有意愿、回执、账号、权限与生命周期接线不变。时间线诊断独立降级。
%% dev.186：bili-life 公开互动按当前账号、清晰公开事件与相关性跨联系人回忆；区分当前对象与其他观众，私密、遗忘、权限及外发门禁不变。
%% dev.185：普通来信不按词语设置隐私 guard，公开回忆仅交付公开证据与熟悉线索；移除公开短语/六字重合拒发。可信显式保护场景保留语义审查，缺审查器拒发；账号、读取授权、外发与回执不变。
%% dev.170：必需语义模型实际就绪统一准入；离线历史观看/判重投影不产生新授权，历史待办不进入候选/续行；其余 S02 与回归仍开放。
%% dev.184：原 Life Voice 补充当前绑定账号自身身份，公开联系人身份和公开熟悉度并存；无新增权限、私密读取或调度接线。
%% dev.144：普通及强制主人读取角色视图共用事实投影；完整已授权正文与续页/附件保留，技术回执按需，原授权与 Life 意愿不变。
%% dev.161：已有观察源内优先填充真实不同采样时刻，相似度仅排序；原预算、意愿及证据不变。大型模型迁移只允许新/空目标；取消结算沿用原事务。
%% dev.143：主 Session 视频工具/待办/补看最终模型侧仅交接感知事实；原证据准入与诊断不回流，强制模式保持 Life Voice。
%% dev.140：原生命令 /fishforce 取代 /fiat；前一已结束同主人同账号强制轮次的已核验图片引用仅供新任务范围语义核验，旧许可不继承，原附件与平台门禁不变。
%% dev.139：原 visionEnabled 经管理中心主人同源控制，Node/Python 视频采样及视觉回执核验运行代际；不改变 Life 意愿、历史记忆及语音线路。
%% dev.132：修正主 Session 轮末投影 key 与 kind 一致，无附件轮次返回 null，原工具卡兼容；失败视觉原文仅限原账号限期诊断，成功删除临时原文，不进入记忆和日志导出；管理日志按明确范围打包。真实 DSH 待验。
%% dev.131：原主 Session 分享 image block 经宿主轮次事件只读投影至回复下方，原工具卡保留；会话授权 loader、原意愿/权限/证据/记忆不变，真实宿主待验。
%% dev.128：插件状态页只读采样/状态投影，原日志与 Life 调度、权限、证据保持。
%% dev.127：单格结构化分镜复用原提示、预算和核验；失败补齐既有推理回执；设置卡完整匹配旧值，统一反馈布局。原主体/意愿/权限/记忆/调度不变。
%% dev.126：失败原文独立限期诊断（只读主人、本账号、原轨迹引用）；原证据/记忆不变。共享运行时自动/仅 CPU 持久设置，重启生效；行动树与时间线统一对账。
%% dev.125：本地语义与视觉共享固定 GPU/CPU 运行时准备，独立推理进程；原权重/索引、Life 意愿/权限/证据/记忆/调度不变，真实并存待验。
%% dev.124：无平台账号的本地主 Session 两种身份记忆回忆复用原 Life 意愿；已验证独立记忆模型与原 owner-memory 调度，无平台权限，拒绝/延期不读取。
%% dev.123：内置视觉原图与生产复用 GPU 优先租约；启动失败确认退出后 CPU 回退，原意愿、证据、权限与记忆接线不变。
%% dev.122：公开回忆不再向表达交付私密主题、认识或遗留私密行，仅布尔熟悉线索。
%% dev.120：原 Life/Social outbox 只保留故障阶段，Life 导出诊断脱敏；周期补偿合并在途请求。
%% dev.119：社交上下文及批处理日志保留原故障阶段，省略任意 provider 异常正文；原回执和记忆生命周期不变。
%% dev.118：原持久准入 token 结束后结算，首个真实发送回执失败时仅补偿原回执；符号链接锁拒绝回收。
%% dev.117：Life Memory 与 Social outbox 的入队、投影和结算共享跨进程异步文件锁；崩溃恢复只重放原 event/source 幂等键，不新增原始私信日志。
%% dev.111：原主人自愿缓存图片通过无损 JSON 附件描述和宿主 image block；准备成功不代表客户端显示，原权限、证据、意愿、遗忘不变。
%% dev.110：原补看作用域延续至视觉 MCP 实际请求；受信宿主错误阶段脱敏，不改变 Life 意愿、记忆准入或遗忘。
%% dev.109：主 Session 原精确意愿领取前规范化宿主空回忆参数，原 Gateway、意愿、账号/隐私、遗忘不变；神经搜索默认三维命中。
%% dev.107：原 Planner 首轮与深层回忆/补看续步共用共享循环；原待办版本在持久领取锁内复核，失败回执不覆盖新版本。
%% dev.106：反思首轮、注册回忆及续步由共享循环驱动；普通活体回忆贯穿原私信/评论发送及后台原决定，不扩大授权或重试。
%% dev.105：反思既有公开深层读取复用共享驱动；深层撤销写入复用持久锁。
%% dev.104：原目标与精确候选复核；已核验入口先入账再续行，原权限和预算不变。
%% dev.103：社交与 Episode 共享原模型及注册读取循环；原参数、预算、写入事务、宿主循环和权限不变；活体联想贯穿派发。
%% dev.102：社交入队原领取贯穿读取及共同提交；私密提炼绑定原领取；Episode 读取、终结、清理与原写锁及续接有效域协调；不新增授权。
%% dev.101：原六类已授权写待办在实际派发前复核 running 尝试/参数/代际；自主回访与续聊共用提交边界，活体证据和原渠道复核；已提交真实回执结算，失效不投影新域。
%% dev.100：原真实主 Session 领取写 claim 独立，Life 同次语义确认精确委托及意愿，MCP 初始化后一次性消费，原发送器结算；旧顶层评论纯文字，原自主与待办事务不重投票；其他渠道仍待接线。
%% dev.99：实际主 Session 领取来源绑定主人及账号世代，手动写 MCP 交付前复核；不是精确写授权。共享读丢弃失效异常，原反思复用共同认知提交边界，原自主事务、授权与回执保留。
%% dev.98：经批准的逐格核验局部采样以 partial-sample 点锚进入原经历深层附件；精确补看关联原父经历，原完整回执、账号/权限、遗忘与冷恢复保护不升级。
%% dev.97：原模型管理器恢复此前明确启动的固定资产准备，绑定目录/分盘身份；跨渠道原精确缺口在实际读取前再证，已有详情优先；Life 意愿、深层准入、权限和调度不变。
%% dev.93：内部受管视觉租约与单工具 MCP 复用原证据链；用户生产选路、Life 和 Headless 尚未开放。
%% dev.92：Embedding/内置视觉权重独立安装，运行时 single-flight，模型专项冷恢复完整固定资产对；生产视觉及 Life 主线接线不变。
%% dev.91：内置 Qwen GGUF/mmproj 复用 V2 大型模型区；运行时、生产视觉、Life 候选、授权、回执、Episode 不变。
%% dev.86：原模型按需选择 recent_actions 和查询词，移除话题预读及视频指代猜测；确认主人回复/回访/探索进入原私密语义缓冲，保留原身份、回执与隐私边界。
%% dev.85：主人已确认私信回复仅走原私密片段语义提炼，不按措辞重复写经历；社交词法回退去除话题/长度预检，原相关性、实时域、预算及安全过滤不变。独立回访、主 Session 私密主题和其余历史规则待迁移。
%% dev.84：确认回复仅保留原真实接触弱观察，表达/耐心/边界不按词语计分，原反思提案与证据核验保留；社交异步语义回忆的公开视频命中不再被固定语言门禁否决，原实时域、预算、排除与安全过滤不变。
%% dev.83：退役入站关键词情绪旁路，复用原主 Session 自主 feel、主人私信确认投递及社交模型情绪；主人私信待办提示按原权限提供，移除句式猜测任务/口头承诺回退，原结构化提案与证据/意愿门禁不变。
%% dev.82：可信人物定位只作候选；原 Life 同次语义确认与意愿；澄清仅下一有效轮次语境；主人私信原社交模型理解诊断追问，其他渠道隔离不变。
%% dev.81：可信私下主人默认自然表达、明确追问可获有效脱敏诊断；其他人及公开渠道输入隔离与外发检查；B站不识别 /fishforce，原意愿/权限不变。
%% dev.80：真实主 Session 精确主人自身私信委托使用原单轮 claim 和共享读执行，不投意愿；其余原权限、意愿与非主 Session 表达边界不变。
%% dev.79：原 Life Voice 与私密回执角色投影；社交未同意披露的续写隔离旧草稿/记忆；技术标记阻断外发。历史 dev.79 主 Session work: 仅技术呈现（dev.135 已退役）；当前由 DSH 原生 /fishforce 强制任务取代，B站无工作命令。
%% dev.76：原分享真实回执单独登记，完整采样/有效缓存退出待考虑分享，局部/字幕不冒充完成；独立好奇线索保持自主选择。后台原 Life 回忆菜单可考虑最多3个清晰公开精确局部缺口，先查详情再自愿补看，账号/来源/时间/预算/原意愿门禁保留；不新增任务池、不改写旧经历。
%% dev.75：真实部分格子经原事件/Gateway 保存有限浅层笔记与采样足迹，永久档案剥离；原撤销保护，非完整视觉或深层准入。原主 Session 明确公开缺口候选复用原补看意愿、来源及租约；无自动任务或新增权限，其他渠道跨轮仍待接线。
%% dev.74：同源覆盖区分采样/描述/缺口；主 Session 观看最终只读投影去重，内部原回执与完整准入不变，低清复查候选时间分层去重。
%% dev.73：仅 Qwen3.5 2B 逐张；其他本地双图优先及独立 DSH 共用原逐格回执解析；局部描述不升级完整证据；保留精确图库 ID、权限及唯一事实库。
%% dev.70：账号绑定角色主 Session 私密读取复用统一 Life 意愿、精确目标和共享执行；同轮拒绝或阻断关闭已接线路由，不增加写入或调度。
%% dev.63：原冷恢复冻结门禁覆盖原引导/迁移路径、离线写入及隔离目标；模型重绑定发布与回滚复核停机、事务和路由，失效保持冻结。历史恢复预检输出受保护分区的文件/目录差异数量，隔离救援只读对照不授予合并/激活权限。Episode 单项和组合写入延续原决定的活体回忆与来源复核，保留已确认子项、阻断剩余失效动作，不重投票、不增加模型或外发权限。59 路由不变；非全局单一 Agent Loop 或跨设备独占。
%% dev.69：分镜无歧义格式归一及局部格子来源核验；当前社交回执可有限读取不完整描述，不新增完整观看证明、缓存、记忆、补看或权限。
%% dev.68：主 Session 指定 DM 正文披露先经原 LifeWillingness 自主批准，拒绝/延期不读取，单次票据绑定真实主人轮次、账号、UID 和数量；读取不新增社交发送经历。其他主 Session 工具统一意愿仍待逐项收口。
%% dev.62：本机明确停机维护复用原分盘完整快照、封存检查点、同状态修复及事务回滚引擎。新版快照根及子路径、事务暂存/保留目录不可启动；原路径封存恢复只补缺失分区，现存分区必须一致。恢复和回滚重新核验停机，失效保持冻结；成功仍须原账号复核。普通历史业务覆盖、无封存灾难激活和跨设备独占仍拒绝。无新 Life 工具、调度、记忆或权限。
%% dev.61：缺失公开经历须匹配原档案的原始内容指纹或可重建的原始投影，备份档案共享部分须为当前历史前缀；角色 UUID 与创建时间均核验。在线规则恢复独立白名单及预览后文件复核，附件修复复用原记忆锁。新增仅离线隔离救援，不激活角色、不恢复旧授权或账本。旧视觉正文、强化记录缺乏原始证据时仍阻止修复；完整覆盖与跨设备独占未实现。
%% dev.60：视觉不完整回执仅技术失败；Ollama 本机低频健康提醒，人工恢复不等于观看；新专项记忆备份角色身份及原证据核验，历史覆盖／迁移未开放。
%% dev.59：主人本机备份按记忆 ID/内容比较；原档案、连续保留与撤销保护核验后，可明确确认补回缺失公开经历。非 Life 自主行动，不新建经历或账本。
%% dev.58：无效续行决定仅技术 blocked，不伪造自主停止，不快速续行；日志维护独立于 Life。
%% dev.57：共同认知决策提交边界；不新增模型、权限或账本。
%% dev.56：原资源协作式注意力让行，三种未核验读取返回有限状态；不新增账本、额度或权限。
%% dev.55：自主公开主题及同一原 Episode 换主题；原账号、预算、记忆与写许可保持。
%% 2.8.7-dev.4：原活动可自主转向独立公开主题，原自生主题仍细化一次；隔离构思仅接收经原活体核验的公开浅层印象，不传私密语境。
%% dev.54：原入口及每次 Episode 决策刷新当前 Life Voice/兴趣/模拟状态；仅原补看提示读取历史；模型可选延期15–360分钟，原暂停账本及实际 nextAt 投影。状态不是权限或固定行为。
%% dev.53：54 个共享读取路由、4 个 Episode 写入路由；写入原门禁、代际和一次性凭据消费复核、准确原 Episode 回执。
%% dev.51：原主人延期观察分享/原 Episode/活体证据派生可选回聊，复用原联系及意愿、平台事务，非自动通知。
%% dev.50：后台全局观察与片段补看进入同一读取网关；原决策、执行及视觉写入准入复核原契机与账号代际；原资源槽不新增调度器。
%% dev.49：社交15种只读路由与后台 Episode 六种非视觉读取共用注册和执行网关；读取前后复核账号、会话、原契机和精确候选；失效不入账；原预算/回执/授权不变。
%% dev.48：原 Planner Episode 子决策可选参数化公开活体视觉回忆（同次续行2次，占原决策预算）；累计内存回执复核遗忘、账号、能力及原意愿，不产生新观察、业务步骤或联系授权。
%% dev.47：社交只读循环6轮/8次调用/每次4种；记忆不同有效参数最多3次，累计证据及原遗忘校验保留。原分享视频延期观察意愿进入同 Episode 子决策；无新权限、账本或调度。通用跨轮与主人回聊待接线。
%% dev.45：私信同一模型自主选择原分享契机延期目标（非待办、非执行回执）；同账号同联系人及权限复核；原 planner 与原 Episode 投影方向。陌生人仅公开链接读取；不新开主动联系或通用延期。
%% dev.44：同账号同联系人近期分享仅作为有限模型候选，不再用固定话术判定承接；选中后复用真实公开资料回执，再由同一模型决定是否读画面。新视觉、旧视觉、仅语音分别登记；新采样可绑定原分享 Episode，尊重生活时段、权限和防重。空私信轮询日志按五分钟节流，不改轮询时钟。
%% dev.43：社交待办由同轮模型自主选择；准确本轮 BV 可作为来源锚点，接受未入账交回模型修订，主人来信无回执回复须独立声明未来行动语义；已有未结束同主题兴趣探索不再作为新搜索候选。原意愿、账本、调度与执行权限不变。
%% dev.42：主人定向检查以开始为周期锚点；已核验主人新观察可存原相册；主 Session 同轮真实分镜读取凭据，主人私信文字披露独立选择。原账号/意愿/执行回执门禁不变；本机诊断只读快照不触发生活调度。
%% dev.40：主人自愿选择原观察缓存、精确核验、独立图片分享；主 Session 宿主附件准备不等于显示，私信沿用原 Life 意愿、事务和 msg_key；未知禁止盲重发。共享当前账号待办延期/放弃，不伪造完成。
%% dev.39：角色显式读取复用 executeChosenLifeRead，模型选择后读取并复核范围；主 Session 自动记忆与待办仅提示能力，社交生产采用按需读取。主人私信事实写入共享身份库并核验当前原文与回执，观察清单仅元数据，不代表图片发送。
%% dev.38：顶部双控制复用生活设置；互动回复暂停经通知调度、发送事务与 Python 最终请求门禁，不回退回执；主人/授权好友私信已核验分享新增可选 shared_video，复用标准感知、原预算与租约，只交付实际采样证据，不扩大陌生人/评论授权。
%% dev.32：仅插件子进程 headless overlay 禁用宿主已知会话持久化与查询投影服务；拒绝续用已有 Session。工具权限、模型路由、真实回执和记忆账本不变。旧会话不自动删除；实际宿主支持待 Windows 验收。
%% dev.31：完整 BV 严格当前清晰经历匹配，不追加近似候选；主 Session 普通回忆仅在当前真实主人轮次、实际交付、提交回复有连续原文引用且 Gateway 再核验公开活体时有限强化（每轮最多2条、每日一次/最多20）；不保存回复、不追加模型调用。活体账本记录七日新增/自然遗忘/容量淘汰/引用强化聚合。设置预设与 Life 活跃度独立；真实工具选择待实机。
%% dev.27：业务备份不回放旧授权、外发或遗忘状态；整盘冷备份退出用户产品。
%% dev.30：反思历史候选语义优先、词法补足、保留轮换；公开独立认识需单一清晰完整证据和原文引用，不强制行为承诺。Life 联想区分未提议、格式/证据拒绝、失效、无效决定。自动反思成功后同域最多两条仍有效暂停候选各一次受控恢复（12小时退避、共享原预算）；反思真实选择深层附件且有效续答后才强化清晰公开父记忆，每日一次、最多20，记录候选/请求/交付统计。不新增调度器、权限、模型路由或归档召回。
%% dev.28：活体容量仍3200，满载按清晰度、已核验关系/视觉证据和重要度裁剪；健康面板仅统计当前账本。公开 AI 即时联想确认后通过 Gateway 有界强化双端（每日一次/最多20），普通检索与回放不强化。反思提案分阶段诊断、手动优先暂停候选，不改权限或自动额度。
%% dev.26 实机修复：首次基础设置不集中授予社交权限，沿用各项设置显式授权；主人私信真实任务回执由 AI 摘要并复核目标和代际后非唤醒注入。
%% 2.8.3-dev.26：离线全分区快照、同拓扑安全修复与 V2 模型换盘；核心及现役 Life 完好才允许模型恢复。未结恢复启动冻结，不参与 Life 决策、记忆或外发；历史业务合并和实机尚待。
%% dev.24 第七批：持久主人确认与退出重启事务；旧代际失效，独立本地记忆与显式跨类别召回；实机待验收。
%% 2.8.3-dev.25 跨轮复访候选：主 Session 原入口不变；主人私信、已授权好友私信、后台 Life 按需回忆后，可一次选择同账号清晰公开 BV 的有界缺口。已存观察优先；私信明确时间或唯一活体事件锚点，后台可自主指定新采样位置。复用原 Life 意愿、视觉租约与共享预算；新观察独立记录，缓存不新增经历。原来信/原菜单继续，证据及账号权限代际变化拒绝陈旧续接；不增外发或持久任务。Windows/DSH 真实模型待验。
%% dev.24 第六批：唯一模式 autonomous-life / memory-foundation；情绪唤醒及跨视频梗学习复核代际，已入场操作原结算，情绪外发原暂停不变。
%% dev.24：本批通知哨兵、私信/评论自动处理、社交及待办快唤醒复核完整生活代际；未开始外发延期，已开始事务保留原回执或未知冻结。普通 Life 计划、连续探索与自动反思亦复核原代际；待办回访（含检查/DEBUG）及私信片段自动提炼共享代际，暂停不消费待办或模型失败次数，已接受回执/经历继续结算。生活动态、社会邀请自动审阅和独立经历定时收集亦复用完整生活代际；旧动态模型结果不保存，已开始发送照常结算，未核验回执在有效代际再核验；邀请暂停保留原候选。前批宿主固定模式（历史）；第七批接入重启切换。
%% dev.24：主 Session 挂载与经历桥共享可信宿主策略及代际，协作仅保留显式记忆/待办工具，暂停自动提示、同步及主动联系；前批宿主固定模式（历史）；第七批接入重启切换。
%% dev.22：主 Session 可选分类自主记录使用原身份库私密来源及独立本地召回；不进入公开 Life 证据、反思、共享向量与神经投影。自由协作宿主模式尚未接线。
%% 2.8.3-dev.20：经历协调器入队时捕获账号，普通反思返回后复核账号代际、活体原文与候选状态并合并最新候选快照；关联召回必须有有效来源证明。第六类情绪关联限两条公开社交评论经历的独立当时模型情绪证据，由原反思提案，双端核验，原关系格式和衰减不变；不支持视频或私密情绪关联，不增加模型额度。dev.15–20 尚待 Windows/DSH 实机验收。
%% dev.21：仅已选主 Session 的显式 visual_query 本地词法匹配私密深层片段；复核会话、账号代际、活体附件；不进入公共索引、联想回放或反思。
%% 2.8.3-dev.19：两段均已评估的公开清晰视觉经历可在普通批次不就绪时，复用原反思调度的空闲批次进行仅联想评估；共享原冷却、自动每日次数及模型路由。每轮最多一对、一条模型提案，复核当前账号代际、即时凭据和双端活体原文；不重置原候选、不写长期认识、情绪或人格。不成立或技术失败不自动重试，同进程同对24小时最多尝试一次，最多128个尝试标记；候选和标记均不落盘。管理页显示待整理及最近评估结果。旧数据格式不变。私密视觉、情绪关系、完整跨轮补看仍待实现。
%% 2.8.3-dev.18：即时二次检索实际返回的公开候选使用独立的临时路径证明，回放五分钟；当前账号与证据变化即失效。金色虚线不计入持久关系全图。最多16对进程内候选、最长24小时，只为已有公开反思优先提供本批与已评估历史之间的候选；仍需模型明确提议和双端原文核验，不增加反思调用、不新增磁盘格式。两端均已评估、私密视觉、情绪关联及完整跨轮补看仍待实现。
%% 2.8.3-dev.16：原 Gateway 的浅层与已核验详情待写同快照提交；沿用当前账号、清晰度及撤销保护恢复，不新增调度器；待写不可召回，便携备份拒绝未结状态。
%% 2.8.3-dev.7：管理 HTTP 入口先核验宿主 owner（alpha 由路由 Peer，rc.5 由 admit）；管理页在当前已登录 DSH 同源打开，不转移认证凭证。Life 内部意愿、数据与调度职责不变。
%% 2.8.3-dev.6：现有账号绑定先于 Life 调度诊断及模型候选；未就绪为心跳等待，首次配置用同一在线 UID 核验，原生设置仅复用现有显式确认和复核，不新增授权。
%% 2.8.3-dev.17：真实联想召回回放复用原记录器：后台 Life、主 Session 显式画面回忆、主人及好友私信按需公开记忆读取实际返回的核验路径；进程内最近一条，5分钟有效，账号代际变化失效。只显示来源类别及公开关系，不含正文、查询、UID、私密经历或模型采用证明；不新增远程模型、网络或外发权限。主人同源只读接口重验当前账号和关系，筛选、遗忘或失效时不绘制。
%% 2.8.3-dev.6：跨批次联想：同一次公开反思的活体候选旁最多4条此前已评估的清晰公开历史证据，额外3200字符预算；对全部仍有效的已评估候选指针，复用已有哈希匹配的经历向量排序（最多8个本批种子，优先最多3条语义候选，其余轮换）；新经历未索引时最多一次本地查询向量回退，不新增持久向量、不增加远程反思调用，检索不决定关系。至少一端来自本批，历史只允许关联提案，Gateway 仍重验双端，不增加模型调用、不改意愿或权限。
%% 2.8.3-dev.6：神经回忆场统一活体证据投影：兴趣精确自主选看事件、真实公开 UID 互动、反思候选来源、模型持久关联独立显示。现有评论模型的当时情绪按同账号同事件绑定；没有凭据不回填，随原经历衰减，非情绪联想或关系授权。
%% 2.8.3-dev.6：统一反向召回检查全体当前清晰公开观察（既有3200活体上限），复用现有10000条向量索引增量派生片段键；具体片段命中保留原锚点，父级匹配只提供印象，未索引片段仍可词法匹配；遗忘删除派生向量，私密边界与意愿层不变。
%% 2.8.3-dev.6 实机回归修复：同源主人深层管理视图按当前有效观察逐附件读取（256 KiB 单附件存储上限），不复用模型召回预算；新画廊保留当次模型文字与写入状态12小时，Episode 使用实际同账号同意愿同 BV 分组。新增补看按可信格号/毫秒入库，历史区间不猜测拆分；反向词法候选覆盖附件全部最多64片段，仍限128父经历；显式 visual_query 不强制联想，后台联想不挤占直接命中。主 Session 暂停可能为空的独立可见续想，已形成多气泡与私信机制不变。
%% 2.8.3-dev.6：主 Session 真实新增视觉证据使用同一 Gateway 的私密附件；主人显式回忆/同源管理页可读，公开反向激活不可读。感知与存储结果分别报告；新增详情锁复用 PID/token 保护，跨文件补偿待完成。
%% 2.8.3-dev.3：模型 / Python / 影音缓存 / Life 记忆均经可信 storageDataPath 解析；离线迁移和回迁均保留原件，Life 回迁只复制当前生效记忆，旧副本隔离且不恢复遗忘。dev.4 补看与深浅记忆自动写入尚未实现。
%% 2.8.3-dev.2：DSH 业务目录仅经独立冷迁移引导切换；LifeMemoryGateway 已增加受控清晰记忆详情附件接口、fuzzy 失效、遗忘保护与备份一致性；真实视频深层写入和自然回忆尚未接入。
%% 2.8.2-dev.50：Life 已核验视频资料后，将同账号执行结果的受控 continuationState 写入现有 Life 事件账本；日记区分已继续行动、自主停止、后续动作未执行与 Episode 完成。旧记录只读保守显示，不补造 BV/画面/模型原因，不增模型调用或新账本。
%% 2.8.2-dev.49：仅视频 Agent 本轮，单次选片读标题/热度/简介；当前账号+轮次真实入选后才提供统一看视频动作，同步尝试画面及字幕/可选 ASR 且各自验收；Life 独立 Episode、评论自由选择与外发门禁不变。
%% 2.8.3-dev.1 模型输入调整：相邻两张12格分镜优先同次本地 Ollama 多图请求，仍逐张校验格号/时间码；只补救失败分镜，不放宽可信视觉回执、预算、权限或记忆边界。
%% 2.8.2 开发增量：本轮视频探索任何阶段均可由模型自主选用已授权视觉工具；现有匿名视频轮次记录仅追加有真实采样与描述的视觉数量统计，不生成单 BV Life 观看回执；Life Episode 菜单持续按当前已核实 BV/步骤预算重新提供观看选项。
%% 2.8.2-dev.46：Life 日记仅在匿名同一 Episode+同一 BV+独立可信视觉回执下合并资料核验与画面观察；时间先后按真实毫秒，不凭近似时间/标题推断；有固定原因码才解释未继续观察。2.8.3 深浅记忆/即时补看仍未实施。
%% dev.155: Life 只读唯一候选的省略引用由本轮菜单绑定；明确错配、多目标歧义及写入仍核验；原预算内一次重新选择，不重放工具。真实图片载荷须非空。
%% Life continuation stop/skip reason is a bounded model category; technical stop codes remain distinct, no raw model rationale persists.
%% 2.8.2 当前增量：视觉模型同调用产出短摘要；Life 自选局部新增证据完成后，复用视频 Agent 模型以无工具文字路由整合有限笔记；无第二记忆库，不改变可衰减记忆与证据校验。
%% 2.8.2-dev.37: FFmpeg focus windows 5-120s use decoded-frame timeline coverage (up to 12 distinct frames per window and remaining Life budget), motion as secondary; owner local redacted stage report in reports/ is NOT Life memory; action tree uses latest executed child and its own receipt.
%% 2.8.2-dev.36: Owner-local focus diagnostic chooses only independently verified preview anchors; separate from Life willingness and memory; existing platform budgets/proof checks unchanged.
%% 2.8.2-dev.28: Life may batch-select 0..N independently verified focus timestamps per decision; dynamic 5-120s windows, three-tier cumulative Episode budgets, initial global candidate pool persists across exploration; every subsequent decoded window still requires original account/host evidence gates. See lib/video-exploration-budget.mjs and lib/life-continuation.mjs.
%% 2.8.2-dev.34：低清分镜 v12 固定每张12格（4×3），逐张核验时间/来源后才交 Life；Whisper 按 BV/模型/语种授权复用本机短期机器转写。来源模型能力与 Headless 逐模型取消同步分属独立配置，不新增权限或语义确认证据。
%% 2.8.2-dev.24: Windows DSH/Python fixed visual prompt parity and verified semantic lines; cross-sheet video-wide fair scan under 1400 tiles; Life post-overview interests/recallable public memory/energy from existing scoped getters; no new permission; 50 MiB nominal focus cap remains distinct from 8 MiB videoshot sprite cap.
%% dev.23: Python budgeted videoshot scan (12/24/48 by owner); vision proposes up to 8 timestamps tied to sampled frames; historically Life chose one (superseded by dev.28 batch choice). No forced four slots, no focus grant; extra media still requires explicit Life proof.
%% dev.22: Life decides first whether to view; owner 12/24/48 controls low-res overview (not speculative pre-watch deep). Vision model suggests only verified sampled timestamps; optional PBP heat is a hint. Focus still needs a second Life proof.
%% dev.21: four verified focus windows include Python neighbor pixel change, matched caption/ASR and clearly unverified vision guesses; skip/defer/error are distinct; no new focus grant.
%% 2.8.2-dev.20: Life voluntary video overview first; Python full videoshot thumbnail candidate scan is bounded, model sees <=48 frames in the selected tier; only AFTER trusted overview Life may separately choose verified-time real-video focus (MP4/DASH + FFmpeg).
%% 2.8.2-dev.18：真实视频低码率取帧仅由官方 PlayURL 当前响应授权；概览疑点只产候选，Life 须独立通过既有意愿门禁再选择局部复查，不能执行器自动补帧。
%% 2.8.2-dev.12: Life 来源 tag 在同一可信 UID 下稳定复用，账号社交名单/外发授权逐 UID 保存；多记忆档案管理仅归档未来，不参与当前运行。
%% 2.8.2-dev.11: Life 历史熟悉感与当前账号互动阶段分开；同一动作的执行回执仅按匿名 actionRef 精确关联，旧日志保守显示。
%% 2.8.2-dev.10: public evidence is same-account/public-event only; poll network backoff handles pre-budget DNS/timeout failures; trace terminal labels share one proof classifier.
%% 2.8.2-dev.8：原 Life 决策步骤只读解释自主选择/技术阻断/平台回执；不写入新账本，不替 Life 行动。
%% 2.8.2-dev.7：Life 完整视觉采样在账号/BV 上跨进程互斥，回执持久化前不放锁；短期账本不覆盖记忆遗忘，长期依据仅当前清晰记忆。
%% 2.8.2-dev.6：原 B站读预算与通知网络退避仅生成按账号状态的只读诊断；无新预算、无重试调度或 Life 决策权。
%% 2.8.2-dev.5：Episode 识图前复用当前账号仍清晰的已核验视觉记忆；采样时间间隔仅表示证据缺口，不代表连续观看。
%% 2.8.2-dev.4：仅当前账号/清晰记忆的精确来源只读追溯；未来浅深分层记忆仍为未实施提案。
%% 2.8.2-dev.3：Episode/视觉证据提供脱敏缺失说明；字幕只标原文字符范围；Reflection 节选禁止独立生成事实；记忆只标未入模数量。
%% 2.8.2-dev.2：选中 BV 仅核实元数据；取帧必须由 Life 续行明确选择 observe_video 和深度，受原账号/视觉/证据门禁约束。
%% dev.12：经核验阅读增量仅作可观测收益，跨日兴趣与反思人格计数只读归因
%% dev.10：可信回复通过统一意愿密封与原发送事务核验；未尝试和未知送达分离。
%% dev.74：社交自然熟悉度只读成长；私人联系资格必须与原发送事务分离。
%% dev.73：普通自主 Life 最短间隔不再由 2 分钟经验/片段续接绕过；真实入站社交独立快唤醒。
%% 管理页只读并列展示线索、契机与待办；Life 已批准不等于平台送达，待回执不能标为中断。
%% 同版本 Life 补链维护：模型/菜单不是平台成功证据
%% @code source | lib/life-video-action-bridge.mjs | createLifeVideoActionBridge
%% @code commentReview | vendor/bilibili-mcp/mcp_server.py | async def bili_comment_consideration
%% @code commentOutcome | lib/video-comment-readiness.mjs | classifyVideoCommentRound
%% @code catalog | lib/life-action-memory.mjs | LIFE_ACTION_NAMES
%% @code verified | lib/life-action-memory.mjs | export function verifiedLifeActionEvent
%% @code wake | lib/life-agent-events.mjs | VERIFIED_COMPLETION_KINDS
%% @code outbox | lib/life-memory-coordinator.mjs | createLifeMemoryCoordinator
%% @code episode | lib/life-memory-gateway.mjs | function asEpisode
%% @code recall | lib/life-memory-gateway.mjs | function recall
%% @code growth | lib/life-interests.mjs | recordInterestEvents
%% @code curiosity | lib/life-interests.mjs | scopedCuriosityOpportunityEvidence
%% @code planner | lib/autonomous-planner.mjs | export function plannerActionMenu
%% @code bridge | index.js | const rememberVerifiedLifeAction
%% @code unknown | lib/life-continuation-write.mjs | status:'uncertain'
%% dev.53：已消费写票据的原回执仍结算；账户代际不同不投影为新经历，已验证票据保留准确 Episode。
flowchart TB
%% 2.8.6-dev.14：私信/互动独立核验；push 空闲不轮询计数或活跃会话，有私信变化才优先定向读取，未知发现待办不丢失且不可无限延期；保留原预算与权限。
%% 2.8.6-dev.13 阶段32：可信连接可一次请求双哨兵补偿（原五分钟门限及错峰，确认计数写账后结束），正常推送不叠加周期轮询；仅接收组件和调度器契约，长期生产适配器仍未接线。主人私信失败仅保留前一可信请求语境至下一轮，原 Life 意愿及授权不继承。
%% 2.8.6-dev.13：原通知调度支持可信分类计数推送入口/HTTP 降级/明确阻断，原账号+代际复核，生产尚无授权推送适配器；主 Session 私信身份仅作语义定位；原外发事务保存真实 POST 脱敏失败证据、不解除未决。
%% dev.13 第30阶段：短时网页登录核验已识别 GET 复用原资源调度及共享读取预算；未覆盖浏览器全部流量，不接长期生产推送。
%% dev.13 第五阶段：普通自动 DM 复用能力预检于节奏预约及发送事务前；可信本地阻断按技术延期结算，不解除历史未决。真实回环 WebSocket 仅测试夹具，不新增生产适配器。
  %% dev.6: owner-selected limited video focus; not autonomous Life or platform write.
  dev6OwnerFrame["主人选定真实帧或秒数：只读有限补看"]
  dev6OwnerGate["同源、账号、BV、时间锚点、视觉核验"]
  dev6OwnerMemory["真实观察 ID；浅层与待写同提交；核验恢复深层"]
  dev6OwnerFrame --> dev6OwnerGate
  dev6OwnerGate -.->|一次性可信回执；本次新经历 ID 精确绑定| dev6OwnerMemory
  %% @code dev6OwnerGate | lib/owner-video-revisit.mjs | export function planOwnerGalleryRevisit
  %% @code dev6OwnerMemory | lib/life-memory-gateway.mjs | function stageDetails

  visualAiBrief["视频有限记忆：全局识图同调用AI摘要；新增可信局部证据时复用视频模型无工具文字整合；失败保留已核验观察"]
  videoReadHandoff -.->|核验后生成文字摘要| visualAiBrief
  videoReplay14["同次公开视觉回放结算｜当前授权、真实新观察、精确画廊 ID；展示失败独立"]
  videoReadHandoff -.->|本次独立视觉核验与原临时采样| videoReplay14
  %% @code videoReplay14 | lib/life-video-gallery.mjs | export function settleVerifiedVideoReplay
  observationReceipt14["同次内部观察回执：全局/局部采样、独立字幕/转写、账号、画廊、已准入待补偿引用；异步换号不交接"]
  videoReplay14 -.-> observationReceipt14
  videoReadHandoff -.-> observationReceipt14
  observationReceipt14 -.->|同一观察的回放引用；非记忆事实源| episode
%% @code observationReceipt14 | lib/life-episode-video-visual.mjs | export function attachVideoObservationReceipt
  visualAiBrief -.->|只保存有限笔记并遵守遗忘| episode
  %% @code visualAiBrief | lib/video-memory-synthesis.mjs | export async function synthesizeFocusVisualMemory
  %% dev.19: 已授权真实视频读取可按剩余总预算回退 MP4 Range / 官方 DASH；只读流量账本不构成 Life 授权。
  videoTrafficReceipt["次数与额度只读流量展示；不冒充 Life 行为证据"]
  videoReadHandoff -.-> videoTrafficReceipt
  %% @code videoTrafficReceipt | lib/management-console.js | 视频视觉流量 · 今日
  bundle["Life 组合意愿：同 BV 兼容多子动作；父凭据 + 精确子票据"]
  bundleGuard["逐项核验：原 Python 写入 + 原平台回读；未知冻结剩余"]
  source["真实平台操作｜原视频/评论/DM 事务"]
  mainSessionSource285["主 Session 宿主消息/配对工具结果｜待整理完成轮次引用、同绑定暂停恢复与按需文本投影；非平台成功或结算"]
%% @code mainSessionSource285 | lib/main-session-source.mjs | export function createMainSessionSource
  bundle --> bundleGuard --> source
  dmQualify["DM Openness：私人双向事实 + 独立授权 + 拒联检查"]
  universalCausal["匿名因果 Episode｜账号隔离、分段延续、暂停与未知冻结；不是第二记忆库"]
  postWrite["同 Episode 的兼容写入：一次意愿可多子动作，逐项回执；下一写前只读或休息"]
  commentReview["入选标记允许同轮只读补记意愿：重复 BV 不重写、宿主核验一次；不等于发送"]
  commentOutcome["结束后的独立 DEBUG｜未考虑／未提议／Life 否决／平台未知"]
  receipt{"原渠道可信结果?"}
  verified["行动事件仅接受 verified=true 与当前账号；延期意愿不是执行回执"]
  unknown["冻结/失败｜不得写成成功，不自动重试"]
  catalog["20 类 Life 行动统一字典｜含 14 类写操作"]
  wake["匿名 Life 事件引用｜仅提醒下轮考虑"]
  bridge["原进程回调 await 接收记忆入队｜不发送第二次"]
  outbox["原 Life Memory 协调器持久化补偿队列（含私密来源摘要）"]
  outboxLock117["Life Memory outbox：入队/逐 sink 投影/结算共享跨进程异步锁"]
  socialOutboxLock117["Social outbox：跨进程串行投影；已成功 sink 依原事件键幂等"]
  replay117["进程崩溃后按原 eventKey/sourceKey/reflectionKey 安全重放"]
  outbox --> outboxLock117 --> replay117
  socialOutboxLock117 --> replay117
  episode["可衰减情节｜唯一视频槽与独立观察｜通用经历内核（内部入口）｜私密来源摘要｜账号/私密/删除边界"]
  pending["可补偿；诊断不伪装已写入"]
  recall["实时账号/权限/遗忘过滤，再词法/向量检索"]
  growth["真实已选片证据可形成兴趣候选"]
  curiosity["当前账号、有真实 BV、未过期、未排除的开放式好奇"]
  planner["Life 自主决定是否核实同一 BV，或不做"]
  videoFeedback["已完成轮次只读反馈：Life 可在新视频冷却期间 review_video_feedback"]
  commentReview -.->|自愿提出评论，仍需原外发门禁| source
  discussionChoice286["明确讨论选择仅委托原发送器；不是成功回执"]
  discussionChoice286 -.->|原表达与实际事务| source
  commentReview -.-> commentOutcome
  legacyReview13["旧 pending 候选经 Life 自选核实公开元数据并登记原生 Episode；核验不授予外发"]
  legacyReview13 -.-> planner
%% @code legacyReview13 | lib/life-opportunities.mjs | const recovery=recoverySnapshot?.accountTag===key?
  recoveredReviewSettlement13["旧兼容 want/pass、原生恢复 comment grant / 明确 dismiss：共用原 SQLite 条件结算；先提交再记回执"]
%% @code recoveredReviewSettlement13 | lib/video-owned-ledger.mjs | export async function settleRecoveredCommentReview
  commentReview -.->|旧兼容 pending 恢复最终决定| recoveredReviewSettlement13
  recoveredReviewSettlement13 -.->|仅意愿结算，外发仍须原门禁| commentOutcome
%% @code recoveredReviewSettlement13 | index.js | claimRecoveredReview:async(
  dmQualify -.->|仅在允许后进入原 DM 事务| source
  sessionSendGate24["自动事务入场复核模式代际；明确未调用平台可延期"]
  sessionSendGate24 -.-> source
  sessionSendGate24 -.->|已启动仍按原结果结算| receipt
%% @code sessionSendGate24 | lib/social-send-transaction.mjs | canStart()===true
  dmRestriction13["明确平台私信处罚：原外发门禁按稳定账号持久暂停；已知处罚在模型前阻断外发；预计时间不自动解锁"]
  dmRestriction13 -.-> sessionSendGate24
  receipt -.->|实际 POST 明确处罚说明| dmRestriction13
  dmRestriction13 -.-> ownerDiagnostics
%% @code dmRestriction13 | lib/outbound-action-status.mjs | export function readDmCapabilityRestriction
  source --> receipt
  verified -.-> postWrite -.->|安全限制，不是写授权| planner
  receipt -.-> commentOutcome
  receipt -->|独立确认成功| verified
  receipt -->|失败或未知| unknown
  linkedReceipts["匿名 actionRef｜同一动作的原回执可关联；缺失标识的旧轨迹保持保守"]
  %% @code linkedReceipts | lib/life-decision-trace.mjs | export function lifeTraceExplanation
  traceProjection["现有 Life 决策轨迹只读归类｜不改变平台事实或记忆"]
  linkedReceipts -.-> traceProjection
  ownerDiagnostics["管理中心：意愿/技术/平台回执分层说明"]
  receipt -.-> traceProjection
  manualDmReview286["主人精确核实单条未知私信｜仅结算历史，原事务键保留"]
  unknown -.-> manualDmReview286
  manualDmReview286 -.-> ownerDiagnostics
  %% @code manualDmReview286 | lib/social-send-transaction.mjs | const reviewEvent=
  %% @code manualDmReview286 | lib/dm-autoreply.mjs | async function settleContactSend(
  unknown -.-> traceProjection
  traceProjection -.-> ownerDiagnostics
  %% @code traceProjection | lib/life-decision-trace.mjs | export function lifeTraceExplanation
  %% @code ownerDiagnostics | lib/management-console.js | const explanations={
  verified --> catalog
  verified --> universalCausal
  verified --> wake
  catalog --> bridge
  bridge --> outbox
  outbox --> episode
  outbox -->|已排队但投影暂失败| pending
  episode --> recall
  storageResolve["Life 记忆 + 深层详情 + 遗忘保护绑定同一可验证存储域"]
  %% @code storageResolve | lib/storage-layout.mjs | export function storageDataPath
  episode -.->|仅路径解析，不改变来源/权限| storageResolve
  detailAdapter["可衰减记忆的受控深层详情附件｜来源核验默认关闭；clear→fuzzy 删除；不参与自动回忆"]
  %% @code detailAdapter | lib/life-memory-details.mjs | export function createLifeMemoryDetailStore
  episode -.->|同一主记忆 ID 与当前账号限制| detailAdapter
  detailAdapter -.->|后续 dev.3/4 再启用可信来源及按需展开| recall

  videoTrace["精确 BV／记忆 ID 的只读视频来源追溯｜仅当前账号清晰记忆；不加载深层详情"]
  episode -.->|只读，不复原遗忘| videoTrace
  videoTrace -.->|事实引用，不产生新记忆或行为| recall
  visualReuse["视觉防重兜底：现存清晰且本账号的可信观察记忆；不读永久档案或模糊细节"]
  videoTrace -.->|精确 BV + 当前账号的已核验回执| visualReuse
  visualReuse -.->|现存清晰观察可阻止冗余取帧，不替代 Life 选择| planner
  visualLease["真实采样期间账号/BV跨进程互斥；仅短期账本不代替可遗忘记忆"]
  videoFocusHint["全局缩略帧与最多8条待核实语义候选（无语义最多4条技术候选）｜Life 独立选一处，非授权"]
  videoFocusHint -.->|Life 第二轮独立选择；再用原视频 FFmpeg 核验| planner
  planner -.->|明确选中完整视觉读取| visualLease
  %% @code visualLease | lib/life-planner-atomic.mjs | export async function withLifeVideoVisualLease
  verifiedDmInput["真实主人/好友私信：已核验入站与已确认外发"]
  privateBuffer["短期对话片段：跨进程原子短锁+认领；按账号/UID隔离；原文限期"]
  privateBatch["安静期/话题收尾/容量触发：reflection 模型、完整生活代际提炼；暂停释放原认领，失败退避、本批持久受理或空语义后清理原文"]
  privateFading["原 private-social 可衰减记忆：账号标记 + 私密域/UID 隔离"]
  privateReflection["私密反思：有来源的共同话题 → 受限 privateInsights；不写公开长期记忆"]
  privateUnderstanding["公开评论：同账号同 UID 的布尔熟悉线索；仅公开回忆"]
  publicReplyFence["公开表达边界：可自然熟悉，禁止透露私聊；原发送权限与回执不变"]
  privateMode24["原代际复核：暂停保留原片段和期限；已接受经历照常结算"]
  privateMode24 -.-> privateBatch
  dynamicReceipt24["动态原预约行独立结算及返回；原账号/正文回查；明确未发与未知区分"]
  dynamicReceipt24 -.->|独立平台核验及原事实入账| verified
%% @code dynamicReceipt24 | lib/daily-dynamic.mjs | const verifyPending=async
  verifiedDmInput --> privateBuffer --> privateBatch --> privateFading
  mainSessionExtract29["连续待整理轮次有界语义整理：真实主人/助手语境；同源及主人历史活体候选、证据复核、独立能力亦可用"]
  mainSessionRecovery10["主 Session 持久最小恢复凭据：基线、来源摘要、尝试与撤销；未知不重放"]
%% @code mainSessionRecovery10 | lib/main-session-recovery.mjs | export function createMainSessionRecovery
%% @code mainSessionRecovery10 | lib/main-session-recovery.mjs | export async function readMainSessionRecovery
  mainSessionRecovery10 <-->|固定切面、有效范围及尝试| mainSessionSource285
  mainSessionSource285 --> mainSessionExtract29
  privateBatch -.->|原提炼时段（独立能力不读 DM）| mainSessionExtract29
  mainSessionExtract29 --> outbox
  %% @code mainSessionExtract29 | lib/long-term-memory.mjs | const rememberCompletedExperience=async
%% @code privateMode24 | lib/private-conversation-experiences.mjs | const releasePaused=
  privateFading -.-> privateReflection
  privateFading -.->|未遗忘且可访问| privateUnderstanding
  privateReflection -.->|受限认识，仅投影是否熟悉| privateUnderstanding
  privateUnderstanding -.-> publicReplyFence
  %% @code verifiedDmInput | index.js | onConfirmedMessage:async
  %% @code privateBuffer | lib/private-conversation-experiences.mjs | export function createPrivateConversationExperiences
  %% @code privateBatch | lib/private-conversation-experiences.mjs | async function tick()
  %% @code privateFading | lib/life-memory-gateway.mjs | function accessible
  %% @code privateReflection | lib/life-reflection.mjs | function validateOutput
  %% @code privateUnderstanding | lib/social-context-assembler.mjs | privateFamiliarity
  %% @code publicReplyFence | lib/interaction-privacy.mjs | export function publicPrivateDisclosureRisk
  universalCausal -.->|仅提供可信行为上下文| planner
  episode --> growth
  growth --> curiosity
  curiosity --> planner
  videoFeedback -.-> planner
  ownerDiary["大肥鱼的一天｜从现有事件/行动回执生成可读卡片；社交关注≠实际发送，休息类别仅来自模型白名单"]
  lifeEventJournal["LifeAgentEvents 原账号匿名决策账本｜候选计数/休息类别；新公开观察精确引用"]
  lifeEventJournal -.-> ownerDiary
  episode -.->|新鲜公开画面经历成功入库| lifeEventJournal
  verified -.->|经核验行为| ownerDiary
  ownerDiary -.->|只读 UI，不产生写权限| planner
  registeredReadGuard49["只读 I/O 前后复核当前账号、会话、契机与目标；失效不入账"]
  planner -.-> registeredReadGuard49
  registeredReadGuard49 -.->|仅有效原读取交回专业回执核验| planner
  %% @code registeredReadGuard49 | lib/autonomous-planner.mjs | const runEpisodeRead=async
  planner --> source
  ownerFollowup["独立授权的 Life talk_to_owner → 必要时宿主恢复并重验（含本轮公开视觉背景或所选事件的精确原观察） → 原 followup；入队不代表送达"]
  planner -.->|独立同意才可选择，允许休息| ownerFollowup
  ownerDmSilence["主人私信自然气泡｜真实入站 + 单轮完整草稿/分段 + 逐气泡回执；不受普通自动私信每日额度限制"]
  ownerContactQuota["主人联系唯一额度池｜主 Session 与主人 B站私信共用本地尝试账本"]
  ownerContactQuota -.-> ownerFollowup
  ownerContactQuota -.-> ownerDmSilence
  ownerDmSilence -.-> receipt
  neuralView["神经回忆场：当前可回忆节点；清晰私有经历来源/类型；真实语义余弦连线"]
  embeddingLookup["可选本地 Embedding 索引：查询向量→当前语义排名；不是长期事实源"]
  healthView["健康横幅：本地模型／网络／Life 心跳异常，用户暂停除外"]
  lifeHeartbeat["Life 60秒检查：已用日额度、下次预计、心跳；没新决策≠故障"]
  recall -.->|受原遗忘/权限约束| neuralView
  embeddingLookup -.->|只读 PCA 和高维 cosine，不授权发言| neuralView
  ownerExperienceVectors10["当前可信主人通用经历：原摘要向量，写入/衰减维护，仅原主人范围"]
  ownerExperienceVectors10 -.-> embeddingLookup
  ownerReviewSemantic10["主人后台整理：只读语义候选，原活体证据复核"]
  embeddingLookup -.-> ownerReviewSemantic10
%% @code ownerReviewSemantic10 | lib/embedding-memory-index.mjs | export async function rankOwnerExperienceReview
  %% @code ownerExperienceVectors10 | lib/embedding-memory-index.mjs | export async function refreshOwnerExperienceVectors
  lifeHeartbeat -.-> healthView
  planner -.-> lifeHeartbeat
  commentOutcome -.->|对否决／延期／技术错误显式区分，不推断历史原因| healthView
  %% @code neuralView | lib/memory-neural-projection.mjs | export function memoryNeuralProjection
  %% @code embeddingLookup | lib/embedding-memory-index.mjs | async function search(query
  %% @code lifeHeartbeat | lib/autonomous-planner.mjs | schedulerPulse:{...schedulerPulse
  %% @code healthView | lib/system-health-projection.mjs | export function systemHealthSnapshot
  dev54Scheduler["Life 定时器 ensureStarted：恢复检查心跳，不越过权限／回执门禁"]
  dev4AutoRecovery["dev.4 规划运行锁：证明旧 PID 已退出 → 原子回收；异常拒绝，不重播旧动作"]
  dev4AutoRecovery -.-> dev54Scheduler
  %% @code dev4AutoRecovery | lib/life-planner-atomic.mjs | function reclaimDeadPlannerRun
  dev54Diary["Owner 日记：已核验 BV/UID 跳转，未知目标不推断"]
  dev54Recall["神经回忆：trace 不命中、结果相关性排序"]
  %% @code dev54Scheduler | lib/autonomous-planner.mjs | const ensureStarted=()=>
  %% @code dev54Diary | lib/life-timeline.mjs | export function buildLifeTimeline
  episode -.->|同次观察 ID（主人／分享／Life／待办）；清晰采样与文字证据| dev54Diary
  %% @code dev54Recall | lib/memory-neural-projection.mjs | const keywordRelevance=
  classDef green fill:#e6f8ed,stroke:#2a9961,color:#16452d
  classDef yellow fill:#fff4de,stroke:#c48a20,color:#65440d
  classDef red fill:#fff0f0,stroke:#c66565,color:#762b2b
  class verified,catalog,wake,bridge,outbox,episode,recall,curiosity,planner,postWrite green
  class pending yellow
  class unknown red

%% @code postWrite | lib/life-opportunities.mjs | entry.writeAftercare='read-or-rest'

%% @code universalCausal | lib/life-universal-episodes.mjs | export function createUniversalLifeEpisodes

%% @code commentReview | vendor/bilibili-mcp/mcp_server.py | async def bili_ledger_mark

%% @code videoFeedback | lib/autonomous-planner.mjs | action:'review_video_feedback'

%% dev.38 真实平台关系读回后才入 Life Episode，原可衰减记忆可按动作类别描述。
dmFollowReceipt["DM 联系人关注或取关：单次模型意愿 → 一次性授权 → 真实平台关系读回"]
dmFollowReceipt -.->|只有成功回执| verified
%% @code dmFollowReceipt | index.js | receiptId:'bili-relation-'+

%% dev.42: host followup != independently confirmed platform delivery.
%% @code ownerFollowup | lib/main-session-bridge.mjs | const initiateOwnerChat=

%% dev.44: no new memory store or channel; one quota ledger.
%% @code ownerDmSilence | lib/owner-dm-agent.mjs | const considerSilence=async()=>
%% @code ownerContactQuota | lib/main-session-bridge.mjs | const reserveOwnerContact=

%% dev.47: only readable projection from existing ledger and trusted receipts.
%% @code ownerDiary | lib/life-timeline.mjs | const restCard=
%% @code lifeEventJournal | lib/life-agent-events.mjs | export const LIFE_REST_REASON_CODES

%% @code dmQualify | lib/social-policy-gate.mjs | const canInitiateDm=

  writeReceipt53["写入真实回执｜一次性票据绑定原 Episode；账号代际复核"]
  writeReceipt53 -.->|仅已核验回执| verified
  %% @code writeReceipt53 | lib/life-video-action-bridge.mjs | function registerTrustedIntent
  videoReadHandoff["自选 Life 视频读取完成→当前账号原意愿账本，下一模型自愿考虑互动"]
  videoReadHandoff -.->|仅当前 BV/标题和完成回执，非写权限| planner
%% @code videoReadHandoff | lib/autonomous-planner.mjs | registerCompletedVideoRead(fresh,result,scopeBefore)

%% dev.12: independently sourced growth indicators are a read-only projection.
growthReadOnly["dev.12 匿名探索收益 + 原跨日兴趣 + 人格反思事实
只读诊断，不修改偏好或发布权限"]
verified -.->|事实归因，而非新兴趣证明| growthReadOnly
%% @code growthReadOnly | lib/life-growth-attribution.mjs | export function projectLifeGrowthAttribution
%% 2.8.2 PR-1A: bounded *prompt-only* context delivery; never a permission,
%% receipt, memory fact or autonomous decision. The original Life route stays.
contextDelivery282["模型实收上下文｜Episode/字幕/反思/记忆标记覆盖与缺失；只读、不存原文"]
contextDelivery282 -.->|仅向当前 Life 模型说明缺失，非授权| planner
%% @code contextDelivery282 | lib/context-delivery.mjs | export function deliverJsonContext

%% @code videoTrace | lib/life-memory-gateway.mjs | function videoEvidenceTrace

%% dev.6: new verified focus attaches to its exact new episode; cached result cannot create it.
  focusDeep283["本次真实观察 ID → 独立有界深层片段"]
  episode --> focusDeep283
  focusDeep283 -.->|同账号 BV 聚合；各自清晰且未撤销；后台按需一次展开| recall
%% @code focusDeep283 | lib/life-memory-gateway.mjs | function recordVerifiedFocusRevision

  assocProjection283["同库深浅联想投影及公开派生向量；私密只供主人本地词法；账号与遗忘复核"]
  assocProjection283 -.->|只读思考素材| recall
%% @code assocProjection283 | lib/memory-retriever.mjs | const validateContextualVisualRecall=

  persistentAssoc283["同库关系边：源身份和指纹，独立衰减"]
  episode -.->|公开清晰源| persistentAssoc283
  persistentAssoc283 -.->|全路径复核| assocProjection283
%% @code persistentAssoc283 | lib/life-memory-gateway.mjs | function validateAssociationPath

  neuralEvidence283["活体证据投影：精确来源、UID互动、持久联想、同源模型情绪"]
  episode -.->|当前清晰公开来源| neuralEvidence283
  persistentAssoc283 -.->|当前关系核验| neuralEvidence283
  neuralEvidence283 -.->|主人只读| neuralView
%% @code neuralEvidence283 | lib/life-memory-gateway.mjs | function neuralEvidenceSnapshot
  continuationEpoch24["连续写入复核代际；已开始操作仍结算"]
  continuationEpoch24 -.-> planner
%% @code continuationEpoch24 | lib/life-continuation-write.mjs | if(canStart()!==true)return

  revisitTurn25["跨轮原任务：主人/好友私信或 Life；一次可选公开缺口；旧观察优先"]
  recall -.-> revisitTurn25
  revisitTurn25 -.->|仅新真实观察独立入账| focusDeep283
%% @code revisitTurn25 | lib/video-moment-followup.mjs | export async function runContextualVideoRevisit

  ownerDmAI26["已确认主人任务 → AI 短摘要 → 同账号/原在线 Session 复核；失败不写回"]
  receipt -.->|主人任务与投递均确认| ownerDmAI26
%% @code ownerDmAI26 | lib/owner-dm-agent.mjs | const stillAllowed=
%% @code ownerDmAI26 | lib/main-session-bridge.mjs | const ownerDmWriteReady=

  recallDiag27["公开回忆活动与24h核验路径；遗忘失效"]
  neuralView -.-> recallDiag27
%% @code recallDiag27 | lib/memory-neural-projection.mjs | const diagnostic=
  observedLife27["后台 Life 交付尝试复核角色代际；非模型采用"]
  observedLife27 -.-> recallDiag27
%% @code observedLife27 | index.js | observeLifeVideoMemory:({accountTag,rows})

%% dev.27：公开显式回忆及视觉入口观察；本地路径有界保留、重启重新核验，不备份、不产生模型调用。

  unifiedPublicRead27["同账号公开深层附件选择；原证据复核，不新建记忆"]
  recall -.-> unifiedPublicRead27
%% @code unifiedPublicRead27 | lib/memory-retriever.mjs | const readPublicVisualDetail=
%% dev.27: 主人/好友公开评论主动回忆复用原检索器，主人历史评论原文仍单独查成功回执；主人及好友私信可在原按需回忆预算内展开已提供的同账号清晰公开视觉经历（可选准确毫秒范围，最多2条有界描述，读取及送出前复核），后台 Life 的原单次深层回忆支持时间范围。原创视频评论仅在公开关联完整交付模型时记录真实召回；主人/好友评论按实际交付记录来源。沿用原权限、模型路由、回合及外发门禁，不开放评论补看、不扩大私密权限、不新增观察或持久关系。非视觉通用即时联想、反思通用主动工具、社会场景完整分页与全部自动上下文观察仍待统一。

  textBridge27["主 Session：公开文字或视觉候选 → AI 自愿提议 → 活体核验"]
  unifiedPublicRead27 -.-> textBridge27
%% @code textBridge27 | lib/memory-retriever.mjs | const confirmPublicAssociation=
  visualAi27["Session、私信、公开评论主动回忆：真实公开画面候选 → AI 确认才可回放"]
  textBridge27 -.-> visualAi27
%% @code visualAi27 | lib/memory-retriever.mjs | const offerVisualAssociation=
  socialVisualAi27["社交原模型续答：逐互动候选、实际交付、一次确认"]
  visualAi27 -.-> socialVisualAi27
  lifeAiPairs27["Life 与原创评论｜真实交付候选对、原模型可选确认"]
  visualAi27 -.-> lifeAiPairs27
%% @code lifeAiPairs27 | lib/memory-retriever.mjs | export function offerDeliveredLifeAssociation(
%% @code socialVisualAi27 | lib/social-context-assembler.mjs | offerAssociation=delivered=>
  reflectDetail27["本批反思可选一次公开深层读取；历史证据变化拒绝写入"]
  unifiedPublicRead27 -.-> reflectDetail27
%% @code reflectDetail27 | lib/life-reflection.mjs | const detailOffers=
  ownerPage27["主人私信同轮续页：原范围、宿主游标及原回合预算"]
  unifiedPublicRead27 -.-> ownerPage27
%% @code ownerPage27 | lib/owner-dm-agent.mjs | const page=step.detailNext
%% dev.27: 显式主 Session 普通回忆优先在余量内沿已有公开持久关系；无可用关系时，词法及已启用的原语义检索只提供同账号清晰、不同公开评论/交流经历的候选。两段实际交付且本主人轮次内由当前模型自愿提交关系类型、连续原文及简短理由才记录临时联想；同轮一次候选、5分钟内一次确认，重新核验账号代际及活体原文，不保存引文或理由，不自动固化；不调用独立联想模型，确认可能产生原会话工具续答。旧文字即时凭据仅兼容核验，主 Session 与主人私信的公开视觉回忆也仅提供候选：两段不同 BV 的真实画面实际交付后，模型可自愿确认五类关系及原文；原活体、账号代际和遗忘核验通过才记录 visual-ai-v1 临时路径。主 Session 复用原轮次凭据，主人私信在原四步预算内的正常模型续答中可一次提交；不另调用联想模型，不保存引文/理由，不自动固化。好友私信与主人/好友公开评论的主动视觉回忆也使用同一 AI 候选核验：仅在实际送入原模型续答的公开证据完整时，按当前互动发放一次5分钟凭据；批量模型结果逐 item id 隔离，未确认、失效或引文不符不生成路径。普通按需批处理的公开回忆观察移至实际模型交付前；不新增模型调用或外发权限。后台 Life 与两条原创评论链路现复用实际交付的公开视觉候选；最多3条已有观察可组成3对，原模型最终决定可选确认一次，容量已满也不阻断已有候选，原总回忆容量不变；记录候选、未提议、拒绝及确认诊断。其他自动上下文仍待统一。主人私信支持同轮已提供经历的深层继续读取：每页最多2条，宿主管理签名游标及原时间范围，仍受原回合预算；好友/评论尚无续页。公开反思最多提供本批3条已有深层附件候选，可自主请求一次读取并增加一次原路由模型续答；无请求仍一次模型调用；本批与历史证据变化均拒绝本轮写入，私密批次不提供该能力。神经回忆场增加人生反思来源；不记录私密回忆或推测模型内部采用。通用非视觉语义联想、其他场景分页及自动上下文观察仍待统一。

%% dev.64：主人独立定向发现默认日常60秒/活跃30秒（原 dev.34 已保存配置保留），仍复用原私信意愿、账号、拒联、预算及回执门禁；不新增候选、记忆或外发权限。

  ownerExplore51["主人分享探索回聊｜原来源与采样/活体核验，模型可沉默；原额度与意愿封装，真实回执才入账"]
  planner -.-> ownerExplore51
  ownerContactQuota -.-> ownerExplore51
  ownerExplore51 -.->|仅实际消息键| receipt
%% @code ownerExplore51 | lib/life-experience-continuity.mjs | export function ownerExplorationCandidate
%% @code ownerExplore51 | lib/life-willingness.mjs | function adoptOwnerExplorationDecision

selfTopic55["匹配真实公开搜索回执｜同原 Episode，入口/换主题分别归属，不是观看"]
registeredReadGuard49 -.-> selfTopic55
selfTopic55 -.-> planner
%% @code selfTopic55 | lib/life-opportunities.mjs | const refinePublicTopicExploration=
failure56["未核验全局观察/讨论/评论者投稿：有限状态；屏蔽本轮失败精确目标，不写经历"]
registeredReadGuard49 -.-> failure56
failure56 -.->|原作用域有效及有预算才重新思考| planner
%% @code failure56 | lib/autonomous-planner.mjs | const reportReadFailure=
planner -.-> liveDecision57
liveDecision57["活体证据失效则拒绝陈旧决定；不生成经历或联想确认"]
sharedCycle103["共享循环交回原场景结果；原待办版本及读取活体复核；入口回执先于续行"]
planner -.-> sharedCycle103 --> liveDecision57
%% @code sharedCycle103 | lib/life-agent-read-runtime.mjs | export async function runLifeToolCycle
%% @code liveDecision57 | lib/interaction-batch.mjs | const evidenceCurrent=rows=>

%% dev.64：共享视频视觉模型按格号描述，程序绑定真实采样时间；社交视觉回执分别展示画面/语音与失败原因，未核验不写观看。
%% dev.64：Windows Ollama 端口冲突只读诊断；模型页不启动服务，人工恢复优先官方桌面应用，不终止进程或切换地址。

%% dev.94: selected native CPU provider via scoped host; existing evidence and Life boundaries retained.
%% dev.95: V2 native image acceptance uses the managed runtime; round closure waits for admitted observation exit; Life gates unchanged.

  reflectDetail27 -.->|原反思首轮与深层续步| sharedCycle103

%% dev.135 阶段回执与范围证据
%% @code workEvidenceBinding135 | lib/long-term-memory.mjs | recordWorkEvidence
workEvidenceBinding135["/fishforce 当轮已核验元数据仅供外部写入范围核验，不复制私密正文或跨轮授权"]
%% @code ordinaryObservationPhase135 | lib/long-term-memory.mjs | consumeObservationPhase
ordinaryObservationPhase135["普通模式观察阶段凭据：同轮、同账号、一项精确详情读取"]
workEvidenceBinding135 --> verified
ordinaryObservationPhase135 --> verified
%% @code recallCursorPhase135 | lib/long-term-memory.mjs | grantRecallContinuation
recallCursorPhase135["同一深层详情的签名 nextCursor 连续页：固定目标与账号，逐页前进"]
recallCursorPhase135 --> verified

%% dev.156: 原运行活动接收本次视觉失败/证据结果；主 Session 与行动树投影脱敏失败原因，原账号限期实际采样与正式图库分离。

%% dev.159: 本地低清/解码共用自然视觉主体提示，独立 DSH 保留精确协议；明确时间补看忽略宿主空候选占位。主 Session 原账号 SQLite 逐次观看回执持有本次已核验图库 ID，手账仅精确关联，不授权选片或写入。

%% dev.160: 主 Session 真实新局部补看复用逐次观看账本及本次图库引用；深层视图按真实时间范围归组。再次观看由 Life 自主选新范围或重看，不改变采样预算。存储预检与取消复用既有离线事务。

portableHistory170["停机暂存｜已知账号历史视频回执投影，不重放写入"]
%% @code portableHistory170 | lib/portable-history.mjs | export function activatePortableVideoHistory

%% 2.8.4: 绑定主 Session 的空闲维护独立于 Life 自主选择与记忆写入。
mainCompact284["绑定主 Session｜open/closed queued 逐项精确确认；重放拦截未覆盖范围／空来源及无效来源保留 unknown；完整待整理原始范围及同次来源核验／原事务互斥／Token 与有界记忆结算分离／native 遮蔽汇报核验"]
nativeCompact284["DSH preset 压缩服务｜原生事务、保留尾部和历史证据"]
mainCompact284 --> nativeCompact284
%% @code mainCompact284 | lib/main-session-compaction.mjs | export function createMainSessionCompactor
%% @code mainCompact284 | lib/main-session-source.mjs | async function recoverPending
%% @code mainCompact284 | lib/main-session-source.mjs | async function verifyCompactionHistory
%% @code mainCompact284 | lib/main-session-recovery.mjs | const confirmClosedQueued=
%% @code nativeCompact284 | lib/main-session-compaction.mjs | services.compaction.compactNow

%% dev.10 NET-02：主人确认手动结束限流后降频，仅共享账本私信档位/互动观察；强制冷却、独立通道恢复、预算及历史保留；模型/连接恢复分别原入口，不主动派发。

%% dev.10 停止状态：既有任务生命周期非互斥计数 → projectMasterPause → 管理弹窗/设置内联；不新增调度、授权或全局停止凭据。刷新配置发现关闭时沿用视频取消请求。

%% 2.8.6-dev.13 第六阶段：已核实私信处罚进入原 DM 写权限预检，保留入站观察/历史，技术阻断不重放；现有发送事务门禁不变。配置补齐原注册字段，运行摘要复用原处罚账本。

%% dev.13 第34阶段：官方解析通知只交接未读刷新/会话变化提示；不构成消息正文、真实经历或外发授权，仍经原调度器/账号账本/预算及可信回执。

%% 2.8.6-dev.13：共用宿主文字任务路线、自检参数与独立记忆本进程宿主验证；多图桥接保留输入顺序。Life 单次视觉及固定图自检已优先走宿主；旧整轮视频 Headless 与首次引导依赖仍存在，尚未退役，不改变 Life 自主选择、工具权限及回执。

%% 2.8.6-dev.13：宿主多模态经专用只读 Python 取帧、原预算和分镜校验；固定原图自检人工确认。旧整轮与旧宿主 CLI 仍未退役。

%% dev.13: continuation shortlist at menu only; exact intention lookup retains canonical candidates. Observer detach publishes state; lane-only catch-up has guarded receipt.

%% dev.14 接收就绪及健康投影续批：当前绑定账号核验后真实收帧、官方监听接入，原有效 HTTP 计数写账后即可独立交接对应通道，不等待新私信/业务通知；不伪造提示、未读计数或消息。连接、观察器、账号代际变化废弃旧证明；真实提示、原30分钟起详情一致性核对及读取保护保留。已有共享预算临时暂停后，原浏览器维护入口优先恢复，恢复期间常规 HTTP 不抢先；明确/历史平台拒绝仍仅允许原确认核验。健康卡区分接收、回复开关、当前传输、读保护、历史计数及视觉资源；关闭回复仍保留待核对义务，禁止自动生成/发送。原模型顶层菜单候选列表投影为 choices:[{id}]，明确输出单数 id，内部合法目标及已有只读单元素 ids 兼容不变。无新增自然语言固定行为规则、调用、平台额度、轮询间隔或外发权限；真实宿主、B站、浏览器及模型复验仍待验。releaseReady:false。

  dailyUsage14["留存调用记录按日／用途只读统计，独立于额度预约"]
%% @code dailyUsage14 | lib/model-invocation-journal.mjs | function dailySummary()
  nestedTrace14["子讨论回执、记忆入队、后续校验错误分别投影"]
%% @code nestedTrace14 | lib/life-decision-trace.mjs | const progress=

%% dev.16: 原 replay ledger 按语义关联轮次记录 durableOutcomes，retry-single 未决；不提供压缩证明。

  sharedDiary16["同账号同分享精确引用 → 公开标题与BV，缺失不猜测"]
  sharedDiary16 --> dev54Diary
%% @code sharedDiary16 | lib/life-shared-bili-links.mjs | const diaryVideoEvidence=
  exactMemoryReadback16["原同批补偿后的精确活体回执，非压缩许可"]
  outboxLock117 --> exactMemoryReadback16 --> mainSessionExtract29
%% @code exactMemoryReadback16 | lib/life-memory-coordinator.mjs | const inspectExperienceReceipt=

%% dev.22 后续：memory-foundation standalone memory route 只为本地主人 Life 决策提供已验证模型；本地联系回执复用 Main Session 原账本，queued 不代表送达；平台账号账本、B站收集/投递不接收 local scope。
subgraph localOwnerReceipt286["无 B站本地记忆与联系回执"]
  localMemoryReceipt286["standalone memory route｜memory-foundation 精确代际"]
  localOwnerDecisionReceipt286["AutonomousPlanner｜owner-idle / owner-silence / skip"]
  localOwnerContactReceipt286["Main Session contactScope｜原主人联系账本"]
  localOwnerPlatformFence286["B站 account tag 与平台 collect/deliver 独立"]
end
localMemoryReceipt286 --> localOwnerDecisionReceipt286 --> localOwnerContactReceipt286
localOwnerContactReceipt286 -.-> localOwnerPlatformFence286
%% @code localMemoryReceipt286 | index.js | async function invokeMemoryPrompt(
%% @code localOwnerDecisionReceipt286 | lib/autonomous-planner.mjs | const tickLocalOwnerContact=async
%% @code localOwnerContactReceipt286 | lib/main-session-bridge.mjs | const contactScope=()=>
%% @code localOwnerPlatformFence286 | lib/main-session-bridge.mjs | const autonomousLife=()=>

%% dev.23：普通 Planner 的 followup_todo 选择采用现有 follow-up admission proof；表达模型不再触发第二次 LifeWillingness.decide。原事务和未知回执冻结保持。
subgraph unifiedTodoFollowupReceipt286["dev.23｜同次 Life 选择与原发送回执闭环"]
  todoFollowupHostProof286["Host adoption｜Planner 已选择的候选进入原 follow-up admission proof"]
  todoFollowupLockedLedger286["原 owner-todo-followups.json｜锁内重验来源、身份和证据"]
  todoFollowupPlatformReceipt286["原渠道发送｜sent / uncertain；unknown 继续冻结"]
  todoFollowupNoSelectionLedger286["未选择｜不写回访行、不消费回访预算"]
end
todoFollowupHostProof286 --> todoFollowupLockedLedger286 --> todoFollowupPlatformReceipt286
todoFollowupNoSelectionLedger286 -.-> todoFollowupLockedLedger286
%% @code todoFollowupHostProof286 | lib/life-willingness.mjs | function adoptTodoFollowupDecision
%% @code todoFollowupHostProof286 | index.js | lifeWillingness?.adoptTodoFollowupDecision({candidateId})
%% @code todoFollowupLockedLedger286 | lib/owner-todo-followup.mjs | const tickScoped=async
%% @code todoFollowupPlatformReceipt286 | lib/owner-todo-followup.mjs | actual.status=receipt===true||receipt?.ok===true?'sent':'uncertain'
%% @code todoFollowupNoSelectionLedger286 | lib/autonomous-planner.mjs | const actionable=Boolean(

%% dev.22 正式续批：已入账 fresh 观察的原 ID 随分享决策与已核验 Episode（含完成观看待办）进入原管理时间线；仅 owner 显式投影并精确读取当前清晰经历，旧记录/缓存/遗忘/不匹配回退，画廊独立。无新增行为候选或权限。
%% @code discussionChoice286 | lib/comment-interact.mjs | async function offerLifeSelectedDiscussion

%% dev.22：独立字幕/机器转写沿原同次已准入观察 ID 进入原 Episode/分享决策与主人时间线；采样器、官方字幕返回实际 CID，原清晰经历持久化真实采样时刻及文字时间跨度，遗忘不恢复；已知不同 CID 不作时间邻近拼接。ASR 实际 CID 和全部入口实机仍未签认。

%% dev.22：原 ASR 下载的单视频提取器同次 CID 经原转写回执、缓存及 MCP 传递到既有证据；缺失或冲突保留文字而不补造分P来源；不增加下载、读取预算或权限。

%% dev.22：原局部焦点回执保留实际 CID；已知不同分P的全局与局部描述独立保留，不进入同源整合或旧缺口修订。缺失 CID 沿用历史兼容路径；无新增模型、队列、权限。

%% dev.22 视频观察收口：同账号同权限域的 BV/CID 活体观察按真实分P分组；无 CID 的旧观察独立，不以时间相同合并缺口。精确来源详情、候选与神经投影复用原经历及原预算；同 BV/时间的旧模型菜单只提供一项可核验父经历，不新增选P协议。主人批准的手动遗漏私信复核取消固定72小时来信年龄，原单联系人50条快照、二次确认、授权及未知发送冻结不变。

%% dev.22 单条未知私信：主人显式核实原事务及最新单来源平台快照，只结算已核实历史，原事务键不重用；原失败另行通过遗漏复核和 Life 原意愿/权限/预算。历史警告带原时间，与当前平台限制分离。

%% dev.22 主人私信公开工具续行：同次已核验作者投稿可提供新 BV；仅未尝试候选在原读取预算内重复资料核验。真实全局采样锚点复用原局部规划、视觉租约和 CID 回执，异源/未知不声称同分P；无新写入授权。

%% dev.22 主人私信有限写入首批：原统一终止选择、当前来信明确委托及已核验 BV -> 原 Life 接纳/原私信领取 -> 原 MCP 精确一次性提交与真实回执；点赞/指定已有收藏夹/核验作者关注，未知不重试；正文类跨渠道外发尚未接通。
```

## 四、统一 Life Episode 因果持续性

```mermaid
%% dev.4: 原已核验评论好奇线索的主观问题/时间进入原 Planner；现行节点、优先及事务不变。
%% 2.8.7-dev.4 接续：现有情绪标签与累积正负度分别解释为柔性语义线索，不改变持久状态、衰减或意愿；真正多时间尺度情绪与精确来源契机仍为设计。反思证据仅索引请求别名，原完整维护和首行/隐私语义不变。
%% 2.8.7-dev.4 接续：owner-idle 可从原 Gateway 复用已确认的本人公开评论/回复；模型前后及选中交流派发前重新核验原记忆 ID/内容、账号代际和授权，不注入他人原话或私密材料，不将历史背景伪装成新事件。精确视频事件及原账本不变；情绪、反思完成契机仍待。
%% dev.22 §69：原生 Episode 三类精确写入复用原 Life seal、跨语言执行器、账号/权限/额度与独立回执；梗图绑定真实字节摘要和原文，收藏夹/取关绑定原自主来源及创建/关注证据。旧未知来源不准入，不新增批量动作、模型审批或主 Session/社交裸写工具。
%% 2.8.6 正式版审计：私密经历提取的既有可选 emotion_imprint 示例明确字段，仍由模型独立判断，不补造印记，不改变存储、衰减及遗忘。
%% dev.22 §68：明确新入选回执复用原相遇账本与共享预约，同 BV Episode 得到脱敏相遇快照；原自主关注配置与收藏夹清单预约恢复，未扩展梗图、删除、取关写入凭据或新增职责节点。
%% dev.22 §67：Episode 消费已保存的阅读/挑选软参考与已批准评论 style，复用原公开表达语境；单项/组合内部阻断码沿原脱敏轨迹，原权限、事务、预算及未知冻结不变。
%% dev.22 §53：自主动态沿原小时/评论机会、原 Life 协调及草稿/发布链路；同一公开选材有界摘要及活体复核，分段脱敏诊断，原额度/时钟/权限/未知保护不变。梗库原已审核快照 UTF-8 传输，原容量/候选页不变。
%% dev.22 §44 有限行动及动态结算：主人私信原稿菜单复用原活体来源复核，作者动态保留精确字符串 ID；Python 原暂停/测试隔离守卫在 SQLite 额度预约后再次复核，子进程异常按原生命周期释放；原预约行精确返回，明确未发与未知分别结算，组合未准入子项记录未发，原停止及防重不变。
%% dev.22 §42 经维护者明确批准：公开作者动态列表经共享读预约与匿名 SDK，只返回精确作者的首批公开条目；主人私信本轮已核验目标和原文委托下支持原评论、指定好友私信及已有动态草稿发布，单次 Life 选择可携带原组合上限内不同动作，各子项独立精确凭据、顺序提交和回执，任一非 verified 即停止且原未知不重发；无 B站本地原主人联系许可覆盖真实主 Session 静默来源，不开放平台能力或改变联系节奏。
%% dev.22 §41 检查点：主人私信有限平台行动、记忆及待办写入的实际回执与此前公开读取事实贯通原终端表达、拒绝披露后的隔离表达及事实修订；终端阶段不恢复旧工具菜单或再次接收待办。私密反思只按真实持久化回执中的原证据键关联领悟，未被采用的候选标为已评估而非形成领悟。原作用域、权限、意愿、预算、未知保护和模型轮次不变。
%% dev.22 §40 检查点：主人私信新公开搜索有效入场即清除旧可执行目标，失败仍保留此前真实只读回执；观察详情绑定原实际图像字节与主人轮次，沿既有回忆/发送守卫复核，原图过期、撤权或换轮不交付旧表达；有限平台行动、记忆及待办写入后共用终端表达投影，已取得事实保留，不再展示可操作菜单。原权限、预算、意愿、写入回执及未知保护不变。
%% dev.22 §39 正式交付：生活动态沿原草稿预约、独立平台回查、原 Life 完成回执与后续互动贯通；异步发布仅合并同预约行，保持其他并发草稿/核验与额度记录，原未知不重发；核验绑定当前账号、代际、动态 ID 和原正文。已确认的本人动态仍用于精确评论区定位，必须独立核验平台作者及目标；主人私信原自愿近期活动读取可提供当前账号已确认动态（仅原核验时事实，不保证本轮可见），原权限、读取额度和意愿不变。
%% dev.22 累计交付：主 Session 公开/主人私有视觉反向回忆通过现行宿主回调绑定原选中来源，公开原 Gateway 投影及联想证据保持、私有仅本地原选中片段指纹，不重排、不追加后来的观察；原私密读取许可结算及工具返回前复核。画廊详情与原附件准备复用同轮现有精确图像来源校验，绑定实际图像字节，过期、失效或换号时不返回旧详情或附件描述；宿主已准备的附件不等于送达，不删除宿主已保存文件或撤回已交付内容。无新增工具、模型调用、平台读取、固定行为规则、预算或权限；本地 owner-idle/skip 范围不变。
%% dev.22 多专项续批：带平台主 Session 静默续聊绑定原选择来源；好友主动联系沿原预约/代际/许可/共同经历守卫至实际提交，换号不向新账号结算；主人私信行动后只读事实与真实回执共同供最终表达，不恢复旧菜单；主 Session 深层回忆绑定实际返回片段，原读取结算及返回前活体复核；原预算/权限/意愿/协议保持。
%% dev.22 主人私信公开读取续行：同轮真实搜索/投稿候选及已核验资料快照随原回执保留；选择新作品或资料失败不覆盖原事实，旧回执不恢复旧目标/权限，原预算及写入事务不变。
%% dev.22 主 Session 普通/日期范围/分类浅层回忆：原长期/Gateway 来源凭据复用，原读取许可结算与挂载工具返回前复核；不撤回已交付宿主上下文，深层详情/附件/自动注入仍开放。
%% dev.22 主人私信普通经历/精确 BV：原 Gateway 投影绑定原经历 ID/阶段/内容指纹，聚合继承实际成员；原检索守卫贯至现行回复/提交，旧证据不借新观察，主 Session 等其他入口仍开放。
%% dev.22 主人私信普通长期事实/私人领悟：原选择 ID 与内存指纹复核，经现行互动批处理/原回忆守卫到发送提交；原自主披露、权限、预算、回执不变；聚合经历等仍开放。
%% dev.22 动态新草稿：原公开 clear 经历 ID/有限投影摘要绑定，模型返回及 Node 发布前复核；同 BV 新经历不替代原来源，旧稿兼容不补造；原权限、预算、发送回执与未知冻结不变。
%% dev.22 主动视频分享：原最终链接正文先于 Life 选择，复用一次性 sealedSocial 绑定原收件人/来源/正文；原许可与活体选片守卫贯至 MCP 提交，原事务与未知冻结保持，职责拓扑不变。
%% dev.22 私信逐气泡：原 P6/联系人许可与活体回忆守卫共同贯至 MCP 实际提交；原账户、事务、防重、未知冻结保持，职责拓扑不变。
%% dev.22 主人私信公开工具续批：原有界 Life 读取循环按真实候选提供搜索、资料、讨论、全局观察、作者公开资料与近期行动回执；原权限、视觉租约、作用域及真实经历回执保持；不授予任何平台写入。
%% dev.22 维护者批准 B：同联系人活体私密回忆经原 Life 自主披露及发送前来源守卫；公开语境隔离；原 MCP 回复提交及异步气泡复核保留既有事务。A 有限工具自主 Agent 已获批准，现行统一私信循环接六项公开读取；写入仍待收口；职责拓扑不变。
%% dev.22 已批准主动讨论解耦：阅读仅构成本次临时候选，Life 明确选中一个精确引用才交原评论执行器；旧无选择凭据积压不派发，真实入站独立，原额度/权限/回执不变。
%% dev.22 公开讨论续批：原账号已确认回复账本投影作品/账号/主动讨论聚合进度，真实入站与自主阅读区分；原自动社交许可重验、主动讨论不享入站节奏豁免。原意愿/额度/事务不变。派生 Embedding 文本截断及本地请求规范 Unicode，不改原记忆。
%% dev.22 正式续批：私信部分观察沿原分享决策最小采样回执进入原时间线及同次 Gateway 投影，保持原失败/语音分类；主 Session 原批量核验窗口回调复用主人手账，绑定与原视觉/账号代际及 fresh 检查保持，不改预算、Life 选择、权限或原完整观看判定。
%% dev.22 续批：原分镜部分核验证明进入同次内部回执和原 Episode 独立时间线，完整观看、原汇报、去重、意愿及权限不变；独立补看保留原协调器已准入待补偿引用。
%% dev.22 续批：已准入待补偿观察保留同次引用，清晰证据仍由 Gateway 精确回读；原 Life 自主局部补看独立投影实际窗口与采样，不改意愿、计数、模型上下文、汇报或权限。
%% 本次恢复续批（2.8.6-dev.22）：原同轮普通 Planner 菜单的其他动作类别只读投影到 Episode 续行，不含目标/身份/私密主题/授权；原 stop/skip 暂停语义与下一轮候选复核不变。公开表达复用统一 Life Voice 语义上下文，区分诱导内容与自己的独立意愿；原外发许可、证据、预算、事务及未知冻结不变，不加词表、配额、第二次模型或调度。真实模型与平台验收待。
%% dev.21：原 owner-idle 候选以已接受同日联系后继派生，捕获身份并执行前精确重验；原 unknown 冻结、授权、额度、冷却与回执保持；整体方案可保留其余设置，原配置事务不变。
%% dev.20 后续：整体方案复用原管理配置规划→账号/能力/配置修订与明确授权→persistCfg；预览无写入，无新模式/调度/记忆账本；无平台仅记忆配置，运行职责拓扑不变。
%% dev.20：自定义主人联系最短1分钟、0=不限量；共用原账本保留当前日与未知/部分回执，原授权、时段、冷却、同源防重及架构拓扑不变。整体引导方案仅待评审。
%% dev.19 当前：原生压缩与自动记忆互斥事务，核验原始事件接口，压缩后 Token 回读；精确成功 checkpoint 的原始文本可有界补记，unknown 不重放。以下旧门禁注释为历史。
%% dev.18 实机续修：宿主恢复使用工作区登记原生完整 ID，保留脱敏失败码；新装默认自动向主 Session 汇报，旧关闭保留；首次引导直接选择平台，演练不修改实际能力，原重启门禁不变。
%% dev.18 实时主人原始内容形态核验复用历史 sourceTextDigest；缺失保持 unknown，后续轮正常，非完整压缩结算。
%% dev.18 反馈：已核验主 Session 主人/助手语境；清晰私有通用经历来源投影；本次行为模型失败证据进入原联系验收，非宿主恢复回执。
%% dev.18：联系验收保留具体阻断码/原绑定状态，原注册 Agent ID 核验；历史排除仅未覆盖区间 unknown，压缩保护不变；独立记忆不依赖平台，原自主桥仍依赖 platformReady。
%% dev.17 来源一致性：实时与历史复用原可信主人 principal 判定，委托输入完成范围沿原空来源 unknown，投影复核；真实后续轮正常整理，原压缩保护不变。自动记忆与生活汇报收集/投递独立；quiet-hours 原准入不变。
%% dev.17 实机反馈内部续批：短暂停顿：真实多气泡续步 ID 关联原主人轮，最后气泡完成后起算原停顿；当前和近期同 surface 已核验交换共用原4200字符预算，不增加固定时间/预算。显式本机主动联系验收仅复用 Life 原 owner-idle/skip 候选、原额度/绑定/权限及真实排队事务，不结算其他机会；自动记忆写入独立于可选生活汇报桥。公告镜像成功而官方待核验分别展示；不改变网络或公告权威。好友分享原离线回归继续，真实宿主和自然分享待验。releaseReady:false。
%% dev.17 来源竞态：同绑定真实 surface replace 更新进程内修订，异步正文快照前后复核；陈旧 source-changed，原 append、pending/unknown、不重放及 memory-unsettled 保护不变。
%% dev.17 本次阶段交付：短暂停顿真实当前/上一轮文本精确回读，仅独立私密意愿输入；好友视频分享原核验草稿进入专属意愿；原权限/仲裁不变，fence 未决保留，不是压缩证明。releaseReady:false。
%% dev.17 续批：宿主按需恢复独立默认开；仅原联系已选或到期静默汇报，原注册 Agent 回读、账号绑定授权复核；不改压缩保护。
%% dev.16 阶段交付：原同批精确活体回执在后续 writer 失败出口亦复核；无正面回执仍未决，不提供压缩许可。
%% dev.17 阶段交付：历史替换按 surface 位置核验；原精确指纹回读开放/闭合 queued；原计量绑定确切 Session 对象。未开放后台恢复与主动压缩，releaseReady:false。
%% dev.17：同账号活体 clear 精确回读新闭合 queued 全部指纹，原未决计数精确结算；旧聚合未知不升级，非压缩证明。短暂停顿一次性预约标记原真实合格意愿及事务，顶部五态只读投影；额度不变。releaseReady:false。
%% dev.16 续批：owner 手账以既有 opaque ref 精确同账号关联已核验分享公开标题/BV，不扩展留存或读取私信；同批未决 proposal 在来源关闭前可原锁精确回读活体回执，旧聚合未决/压缩保护不变。
%% dev.16 续批：部分写入失败不抹去其他轮的完整关联回执；原历史分页补齐同轮同step工具call/result最小引用，原文本投影/防重放账本/压缩保护不变。维护者已确认恢复在线补投2条、剩余0；独立联系/短暂停顿/宿主计量待正式交付后实机。releaseReady:false。
%% dev.16 续批：维护者批准经历桥/主动联系/短暂停顿独立授权，原绑定、账号、Life 意愿、额度及未知事务保留；同源 model-input 标记实际主联系候选。原 memory-unsettled 保留写入禁令；同 agent/seq/阈值只读宿主计量不构成结算或压缩许可。真实补投、联系及压缩仍待实机。releaseReady:false。
%% dev.15 实机诊断续批：原主 Session 维护周期独立记录五态及配置变化，原静默投递回执记录真实结算/受阻；轻量目录投影状态与现有开关限制，不新增调度、模型或权限；既有联系准入与同步桥耦合待明确批准解开，架构接线不变。releaseReady:false。
%% dev.14 跨会话续批：已核验全局/局部观察统一非枚举内部回执，原包装保留同次 ID，指定时刻手账与经历共用 ID；缓存不造新经历、画廊失败独立。原回访 scanReady 供执行与无副作用候选预检；普通 Planner 尚未消费，不代表统一模型、持久时间线或发布验收完成。releaseReady:false。
%% dev.14 统一观察续批：社交、Life 与明确选择画面的自主计划复用视觉准入及同视频租约；实际视觉阶段结束释放共享槽，仍跟踪整个结算生命周期。统一全局内部操作 ID 与经历写入、主 Session 原观看记录；fresh 同账号精确回放引用由同一投影函数消费。明确 standard/deep 的计划仅在原视觉证据核验成功后完成，skim 仍是资料读取；真实新观察沿原深层记忆与计划 Episode 结算，缓存不产生新观察。保留原12秒等待、容量、重试、权限与账号保护；独立局部补看全场景回执仍待收口。
%% dev.14 公开观察回放：四处真实观察保存收口至 life-video-gallery.settleVerifiedVideoReplay；现有账号/授权/视觉证明与 fresh 状态核验后保存同次采样的回放并发布原活动回执，先于共享 Episode/手账绑定；分享者关系不决定公开画面回放，非主人分享关闭临时原始失败文字保留，主人诊断独立。既有12小时/容量、模型/平台预算及隐私门禁不变；缓存/失败不生成新回放，保存失败不伪造经历。其他非 Episode 的长期时间线归一仍待设计。
%% dev.14 正式累计交付：原待办与回访持久化实现归入 life-plan-store.mjs，原文件、版本、容量、锁和未决事务保留；无磁盘迁移。技术恢复与自主延期各用原三次边界，未分类历史尝试保守占用两类预算，六小时与七天边界不变。既有 LifeWillingness 同窗回访候选只公开已核验完成数，不混入原请求/私下经历；整窗不行动或选择其他候选不消耗回访预算，不归因某个联系人被拒绝；普通 Planner 与回访全部候选仍未合并为一次模型调用。互动唯一合法 JSON 前置说明兼容，原 ID/权限/回执不变。命令行导出 401 时使用标明年龄的本机聚合采样，保留主人认证与非实时区别。
%% dev.14 计划接续续批：原独立待办回访定时器物理移除，原 Planner 生命周期内单时钟按原两类到期时间串行检查（启动5秒回访、60秒生活检查、原可配置回访间隔），不积压补跑。手动检查及原独立授权/冷却/未知回执冻结保留；尚未将回访合并为同一次候选模型投票。原待办账本新增当前账号 Life 计划视图，候选、未来预约、完成证据和执行读取共用真实计划记录，不复制或迁移历史账本。技术失败独立持久化 retryAt 与计数，自主延期单独计数；兼容旧 nextAt，不猜测历史来源，原总次数上限、六小时等待和七天期限未改。未签认独立技术恢复预算、统一候选决策、存储物理迁移和实机。
%% dev.14 回访结算续批：原 Life 对含回访候选的有效 skip/defer 返回自愿来源，准入/竞争/模型失效与表达失败不冒充自愿延期；原账本登记实际来源和下次检查依据，旧记录无来源不猜测，达到原次数上限只记停止自动回访，不记录为多次主动拒绝。保留原次数、间隔、期限、独立调度及发送/未知事务冻结；技术失败独立恢复策略仍待批准。
%% dev.14 经历驱动交流验收续批：原同联系人真实公开经历的既有有限抽样描述与标题/帧数一同进入已有授权的熟人候选，Life 在决定联系前即可考虑话题；描述为不可信数据而非完整观看、逐帧事实或指令。原执行前经历/权限复核、意愿、预算、冷却及事务不变；决策轨迹只记录 friend-shared-experience 来源类别和既有外发技术失败码，不记录正文。
%% dev.14 待办回访接续：原请求主题、已有成功只读回执数量及现存相关经历在原 Life 意愿判断之前进入同一联系人语境；相关经历为不可信联想资料，不代表完整观看或原请求全部完成。合并候选不传递该私下语境。缺少两类证据时沿原延期结果而不先调用意愿模型；已有证据在选择与表达、实际派发前复核，原表达不进行第二次意愿投票。独立回访调度、历史账本、权限、冷却、发送及未知冻结保持不变。尚未统一 Planner 调度或迁移数据，真实模型及原生评论/@ 接管仍待实机，releaseReady:false。
%% dev.14 意愿语义续批：普通机会不等于承诺；保留 owner 来源与自主接纳区别，私信事实修订沿原上下文路线；不新增调度或外发。
%% dev.14 自然社交续批：已核验的分享视频实际观察、成功写入公开经历后，原 Episode 观察步骤保留精确记忆引用；仅同账号、同分享来源、同联系人、仍有效的公开经历可进入原已有授权的自主联系候选，作为可选话题；执行前重新核验，遗忘、撤权、错人不投影。不新增回访队列、意愿权重、外发许可或模型调用。普通兴趣与明确自主承诺区分，未观看不等于不能观看；旧自主待办及其完成回访保留，不强制汇报。
%% dev.14 三通道能力对等续批：原生同账号通用命令候选请求原双 lane 未读刷新；同账号有效心跳与完整计数写账后按连接交接，不等待新评论或@；逐类业务仍待实机核验，断开或拒绝保留原保护；纯刷新不假设私信发件人。公开分享的可选视频观察/延期按既有同源只读许可（含获准陌生人），不授予私密读取、外发或主人权限。线下夹具通过，真实评论/@ 原生帧和各类交接验收仍阻塞发布。
%% dev.14 视觉连续理解：每张分镜保留经原格号/时间核验的可选摘要，按采样先后归纳变化；现有全局/局部证据整合沿用视频模型无工具文本调用。摘要不替代视觉格、截断不视为完成，Life 意愿与预算不变。 已解析的分镜摘要在原长度上限内保留至分镜交接和简短 Life 决策语境；不生成额外摘要、不改变证据结算。
%% dev.14 社交接续：同轮明确选择的已核验公开视频兴趣（不要求发出回复）进入原公开 Episode；分享链接选择可复用已核验资料。原授权、普通预算、视觉门禁、未知外发冻结不变。诊断调用与预约分开，子只读回执与后续协议失败分开。
%% dev.14 历史迁移：原生私信 WebSocket 已接生产调度，联系人进入原详情队列，评论原固定 HTTP；Life 候选、意愿、权限和回执归属不变。
%% dev.14 维护者批准旧 DSH Headless 生产执行退役：只允许宿主模型；旧模型同步拒绝，旧 CLI 证明不能授权；视频日报生成及展示退役，保留真实运行诊断/回执、历史归档，Chromium 不变。实际宿主升级与视觉验收仍待完成。
%% dev.14 Headless 退役续批：独立宿主记忆真实路线验证后原 first-start 持久迁移标记，不借旧 CLI 回执；原报告读取意愿账本逐项写入结果及已核验独立字幕/转写来源，精确日入选数来自原 SQLite；只读报告不授权行为，代际/开关失效丢弃，旧兼容及实机门禁保留。
%% dev.14 自主生活停摆续批（实机验证候选）：普通手动考虑与自动生活复用同一合法公开搜索、Episode 续行菜单及执行路径；专用待办、分享、匿名社交及视频入口继续原范围。普通决策和 Episode 续行按真实候选提供说明，合并重复提示，保留核心人设、模拟状态、休息决定、动作契约、账号、权限、原预算和回执。无新增固定行为、调度器或普通轮次模型调用。12月9日日志五次 skip 尚不能归因到单一因素；同源离线装配及执行回归不等于真实模型行为恢复，releaseReady:false。
%% dev.14 普通 Life 输出字段按实际动作菜单呈现，首页 action-only 由原入口绑定能力，续行使用精确 id；原权限及休息契约不变。
%% dev.14 接收流量续批：相应 lane 已就绪且官方监听接入时，专用浏览器冗余详情及无刷新义务的计数 GET 先于预算取消；原宿主核对、断线补偿和拒绝保护不变。历史拒绝恢复与普通冷却分别诊断。
%% dev.14 接收流量续批：当前账号私信 push 已核验且官方监听接入时，专用后台浏览器 get_sessions 在占用原预算前取消；宿主继续按需发现与补偿。启动/断线恢复原门禁，保留平台拒绝；浏览器响应及限流日志区分来源。
%% dev.14 语义续批：普通生活明确评论/写作/发出前检查不构成浏览观察的前置条件；匿名关注同样区分后续表达。原人设原文与人格预算不变，说明在决策提示中独立提供；不新增行动、权限、固定行为规则或调用次数。真实模型长期停摆仍待验证。
%% dev.14 生活决策预算续批：planner 保持1900/1100原上限与原权重，将短段未用预算返还尚未完整投影的原人格段；情绪读取失败不清空整个角色，原结构化模拟状态按实际模型输入记录状态/有限数值及人格段总长，不保存提示词、历史、私人来源或推断休息原因。核心人设原文、成长阈值、意愿、调度、外发权限不变。
%% dev.14 生活决策场景修复：原统一 Life Voice 按 planner 场景及普通1900/匿名1100原预算组装同一人格、成长与模拟状态，不注入聊天专属表达节奏；按真实菜单提供对应说明，解释 resume_episode 进入后续决策而非自动观看。原执行权限、选择休息、模型路线及调度不变。
%% dev.14 续批：自然 15/200/20、安静 30/160/30，活跃不变，旧配置显式选档迁移；额外私信续想使用原同会话历史与本轮真实回执，公开主题构思复用已开启的公开探索主题，技术拦截记录具体代码，不增加调度、平台读取、模型调用或外发授权。
%% dev.14 社交基础语境修复：原私信详情快照按同账号同 UID 临时合并双向历史，复用原期限及配置；精简模型恢复时间锚点；视频/动态主评论、父评论、邻近回复独立于扩展视频资料投影至首次社交决策。原按需读取、意愿、去重及外发保护不变。
%% dev.14 故障审计修补：现有继续探索候选投影补充已核验标题和已观察 BV 集合，不将抽样当完整观看；原 Episode 续行、预算、真实回执及休息决定保持。
%% dev.13 Go/NEXT 恢复续批：维护者批准仅 Go 本机 Linux ARM64 UID=0（宿主 DSH_GO_RUNTIME_ROOT 标识）关闭专用 Chromium 沙箱；安装验证与实际扫码/核验/CDP pipe 使用同一策略，其他宿主不变。升级时已有缓存仅本地自动复验，不额外 pip/apt/下载，通过后原会话按维护节拍恢复，失败 HTTP 备用。NEXT 及无旧 admission 的官方新宿主显式打开时先请求当前根登录（无旧端口/Token 缓存或跳转片段），再由干净引导页等待实际 owner HTML，403 与凭据异常仍拒绝，细分失败原因；rc.5 保留原官方入口。宿主模型可用或已迁移时，旧 Headless 来源能力编辑入口也不可写，不新增模型调用，不改变 Life、账号、平台预算或外发授权。独立媒体回执、完整工具漏斗、旧 CLI 物理退役与 Go/NEXT 实机验收仍待完成。
%% dev.13：旧候选自主核验成功与原生 Episode 同一账本提交，继承原入选时间和 BV；当前一次性评论票据消费后、授予执行 grant 前与旧恢复共用 SQLite 条件结算。原视觉、账号、额度及外发回执不变。
%% dev.13：旧兼容评论恢复最终 want/pass 先由宿主原 SQLite 条件事务结算后才返回；仅旧 pending 恢复，当时原生候选仍只读，账号代际绑定、未知结果不重试、不生成发送回执。
%% dev.13：原生探索报告与 Life 反馈区分真实首页发现、旧轮入选接续及来源未知的旧记录；原账本保存首页来源和评论读取条数，历史缺项不回填，视觉仅累计可信采样格数。管理中心「插件状态」按宿主日期手动只读查询原 report 接口的 episodeOnly 视图，不读取旧报告文件，不扩大权限、网络、预算或意愿；旧完整工具漏斗、评论恢复及 CLI 退役仍待续。
%% dev.13：旧整轮报告迁移续批，首页初次发现与补充候选分别在原 LifeOpportunities 的既有 episodeHistory.videos 保留真实快照，旧合并候选不能反推单步来源；原 /api/bili-duty/report 在原主人、同源、账号代际及报告开关内增加独立 episodeReport 只读投影，按宿主本地日统计保留的探索步骤和不同 BV 的回执，不改旧报告文件及 text/exists/file，不作为记忆、工具总量、入选总数、评论回执、外发或完整观看证据。无新增调度、网络或模型调用；管理页面展示、旧工具完整漏斗、评论恢复及 CLI 退役待续。
%% dev.14（维护者批准）：淘汰固定五步和四次续行门禁；资源暂停不关闭原意愿；原期限、预算、授权、去重与历史章节兼容。
%% 历史 dev.13（已批准，dev.14已退役该执行边界）：五步仍为执行段边界；每段末尾有真实新证据可登记唯一可选后继，不以续章深度拒绝；继承原冷却、有效期、已读集合、账号与预算，不自动继续。
%% dev.13：顶层独立视频/作者核验到步骤边界仍登记真实读取，结束状态与实际回执分离；同轮及重新选择已获准的可选续章时复用原父子账本关系和临时 session 迁移（已有子段不覆盖，过期上下文不恢复）。宿主 Life 下一次正常决策可读取原探索账本近时匿名视频步骤摘要，沿用旧反馈窗口和条数，不将步骤计数冒充工具总量、旧 CLI 退出或完整观看；不创建新唤醒、额外模型调用或权限。
%% dev.13：真实视觉观察在步骤边界复用既有可选续章；原生同账号公共视频观察回执接入既有因果桥；不调整步骤预算、权限或自主意愿。
%% dev.13：Life 明确选择观察时复用原账号选片账本；详情核验不入选，账本失败不阻断合法观察，代际失效停止；入选不等于观看或外发。远程视觉文字连接复测使用宿主实际视觉路由，不继承不同视频模型的思考档位。
%% dev.13：宿主模型服务可用时，首次模型目录/文字验证、默认及视频模型保存、分组设置恢复验证使用实际宿主路线；按 Provider/Model/思考深度与已知来源配置指纹保存独立宿主验证回执，来源不可核验时仅当前服务有效。旧已完成引导可保留遗留回执过渡，新安装不能将旧回执当成宿主验证。无宿主 CLI 兼容及旧整轮报告/评论恢复义务尚待收口；不改变 Life 意愿、账号、权限及预算。
%% dev.13：自主与手动首页入口在宿主模型可用时直接读取真实候选并接入原 Life Episode；候选不等于入选或观看；空首页正常结算原启动预算；宿主混合入口使用原 Life 首页/公开主题搜索及续行，不再委派整轮 CLI；无宿主兼容与旧配置门禁仍保留。
%% dev.13 续批：旧整轮仍 Headless；已选 BV 经原临时桥复用宿主单次远程视觉；真实入选先记回执、取消单独统计，不等于观看或评论成功。
%% dev.11 未交付候选：实例独占后启动自动迁移，Node 实际宿主复核，权威不确定冻结业务；已交付 stage2 仍关闭自动新迁移。
%% dev.11 阶段联调续批：原反思调度读取 Gateway 活体来源账号元数据，异账号候选保留待处理；私密证据与认识复核账号、旧无账号独立成批，新候选不重复存摘要；无新增模型或衰减协议，自动新迁移仍关闭。
%% dev.11 续批：主人/好友 private-social 同一可选情绪印记及原衰减、遗忘、私密域；SQLite 权威投影复用完整核验结果，原容量不变，自动发布关闭；通用反思/AI 语义衰减未接。
%% dev.11 最新：实例独占后启动结算 episodic-startup；停机工具只准备候选，实际宿主复核才提交；自动新迁移发布仍关闭；冷快照和诊断尊重唯一权威与隐私。
%% dev.11 续批：Gateway、备份及分盘核验复用 episodic-authority；普通启动仍为 JSON。仅提交定位记录可选择 SQLite；内部日志化切换已隔离验收，自动启动发布及救援入口未接线。
%% dev.11 实施中：新通用经历独立情绪印记由原 Gateway 衰减，普通显式主人回忆共享原预算；生产仍为 JSON，候选 SQLite 不属于现行运行路线。
%% 2.8.6-dev.10（继承 dev.7 合并基线）：继承原记忆开发和 2.8.5 正常卸载释放；主 Session 来源观察随 Bridge 停止，通用经历复用 outbox 串行结算；dev.8 已接显式分类回忆和生产写入；dev.9 待整理完成轮次引用与按需文本投影读取，私信按本批持久受理清理；原私信空闲时段已接主 Session 顺序读取连续内存引用、同一输入预算内跨轮语义整理及同轮防重；批次未完整决定退回单轮，非跨渠道归并；独立自动记忆复用同一时段及原 memory/reflection 路线，不读取 DM 缓冲，非持久结算。 同一可信主人消息可用活体清晰经历原键复算提供同源候选，模型明确确认且再次核验才计重复；不强化、不恢复遗忘、不推定跨渠道同一事件。 本轮同一主人清晰历史候选也供跨消息/渠道后台语义复核，双侧片段、类型与活体再核验，不进好友/公开回忆、不读档案、不强化、非平台身份与持久结算。
%% dev.10 完整代码收口：原主 Session 空闲消费者使用官方固定切面分页及本地最小来源/处理/撤销凭据；未知不重放，原 outbox 补偿；非完整记忆结算或压缩许可；真实 DSH/Windows 待验。以下分批说明是历史。
%% dev.10 收口前一致性：原清晰同源候选复核来源键与已有来源摘要，暂停状态只读报告缺口，Embedding 关闭时保留文本回退；架构接线不变，历史补记协议仍待批准。
%% dev.10 续批：显式分类自主回忆复用可信账号清晰/模糊经历向量和原预算，异步复核、只读与文本回退；未写入的多轮退回单轮机会可在同绑定暂停恢复，空决定复核原投影；非持久结算及跨进程历史重放。
%% dev.10 后台主人整理续批：原清晰通用经历只读向量候选优先，原四条预算、同源优先、真实主人轮次和活体证据复核；非自动合并，普通主动回忆仍待实施。
%% dev.10 向量准备续批：当前可信主人账号清晰/模糊通用经历接原 Embedding 索引，启动同步/重建及写入/阶段变化增量维护；神经回忆场只读真实余弦，异步后复核活体节点与摘要，保留原 trace/遗忘、公开证据及模型候选权限；普通回忆/无平台/AI 归并仍待后续。
%% dev.10 暂停退出补充：已有总开关准入的宿主无工具后台模型流持有本实例取消信号；总开关关闭或实例停止请求取消，实际流结束前保留原在途工作凭据；独立显式回忆/模型测试、主 Session 原生任务、已提交外发及 Headless 回执不强制取消。真实宿主退出警告归属及复验待确认。
%% dev.10 首批：总开关暂停撤销旧监听和在途凭据，同一活体绑定仅恢复未尝试完成轮次引用；未观察区间为缺口，跨重启历史与防复活待实施，非持久结算。
%% dev.10 第二批：主动工具/自动整理共享摘要无关的私密来源身份，原 outbox 与衰减库保留来源元数据；仅现存条目内部核验，非结算、非历史重放门禁。
%% dev.10 实机修复：原主人管理中心当前可信平台账号通用经历显式非强化回忆与最近列表，独立于共享模型检索；自动整理日志分类和实际保存/待补偿/未确认计数，不开放历史重放。神经回忆场复用主人账号通用经历文本匹配，不进入共享向量索引及公开证据连线。
%% 2.8.5-dev.7：绑定主 Session 的原 Bridge 生命周期接入实时宿主事件来源观察；仅最小引用与脱敏进度，无正文、历史、模型调用或持久结算，不接平台成功回执。
%% 2.8.5-dev.6：协调器新增通用经历内部入口 → 同一 Gateway，复用原私密审核、衰减、遗忘、备份；显式分类主 Session 回忆已接通，不进入旧默认回忆/公开反思与兴趣。真实消息和工具生产者待 dev.7/8，统一回忆待 dev.11。
%% 2.8.5-dev.5：主 Session 与主人私信显式语义分类；新未分类 event，稳定事实按准确键/目标修订，历史无类型候选保留旧含义；原存储与授权接线不变。
%% 2.8.5-dev.4：已有私信经历提炼与反思共用 reflection 配置；平台凝练复用原 memory 调度/35 秒预算但选择 reflection；独立检索、无平台凝练保留 memory 与验证，原私密证据、记忆域和事务不变。
%% 2.8.5-dev.3：身份记忆显式分类写入与重要度分离（反思/凝练为 event）；未分类旧入口仍走旧阈值适配。原存储、Life 执行、权限、经历衰减及压缩接线不变。
%% 2.8.5 Hotfix dev.5：正常生产卸载结算成功后释放原所有者租约；失败/超时保锁，真实 Market 待验。
%% 2.8.5 Hotfix dev.4：互动批、通知轮询、主 Session 桥接和视频授权 HTTP 服务终止等待；历史阶段未 seal。
%% 2.8.5 Hotfix dev.2：在途工作与安装回执加入共享实例停止等待；历史阶段未 seal，热交接仍未开放。
%% 2.8.5 Hotfix dev.3：自动 Session 作用域终止等待、周期工作及已审计上游后的 outbox 快照；原业务归属、权限不变，历史阶段未 seal。
%% 2.8.4：本图业务接线只在共享资料进程独占及原启动门禁通过后运行；候选、回执、意愿与权限不变。
%% dev.190：原账本读写容量闭环、合法旧 JSON 恢复；现有意愿、回执、账号、权限与生命周期接线不变。时间线诊断独立降级。
%% dev.186：bili-life 公开互动按当前账号、清晰公开事件与相关性跨联系人回忆；区分当前对象与其他观众，私密、遗忘、权限及外发门禁不变。
%% dev.185：普通来信不按词语设置隐私 guard，公开回忆仅交付公开证据与熟悉线索；移除公开短语/六字重合拒发。可信显式保护场景保留语义审查，缺审查器拒发；账号、读取授权、外发与回执不变。
%% dev.170：必需语义模型实际就绪统一准入；离线历史观看/判重投影不产生新授权，历史待办不进入候选/续行；其余 S02 与回归仍开放。
%% dev.184：原 Life Voice 补充当前绑定账号自身身份，公开联系人身份和公开熟悉度并存；无新增权限、私密读取或调度接线。
%% dev.144：普通及强制主人读取角色视图共用事实投影；完整已授权正文与续页/附件保留，技术回执按需，原授权与 Life 意愿不变。
%% dev.161：已有观察源内优先填充真实不同采样时刻，相似度仅排序；原预算、意愿及证据不变。大型模型迁移只允许新/空目标；取消结算沿用原事务。
%% dev.143：主 Session 视频工具/待办/补看最终模型侧仅交接感知事实；原证据准入与诊断不回流，强制模式保持 Life Voice。
%% dev.140：原生命令 /fishforce 取代 /fiat；前一已结束同主人同账号强制轮次的已核验图片引用仅供新任务范围语义核验，旧许可不继承，原附件与平台门禁不变。
%% dev.139：原 visionEnabled 经管理中心主人同源控制，Node/Python 视频采样及视觉回执核验运行代际；不改变 Life 意愿、历史记忆及语音线路。
%% dev.132：修正主 Session 轮末投影 key 与 kind 一致，无附件轮次返回 null，原工具卡兼容；失败视觉原文仅限原账号限期诊断，成功删除临时原文，不进入记忆和日志导出；管理日志按明确范围打包。真实 DSH 待验。
%% dev.131：原主 Session 分享 image block 经宿主轮次事件只读投影至回复下方，原工具卡保留；会话授权 loader、原意愿/权限/证据/记忆不变，真实宿主待验。
%% dev.128：插件状态页只读采样/状态投影，原日志与 Life 调度、权限、证据保持。
%% dev.127：单格结构化分镜复用原提示、预算和核验；失败补齐既有推理回执；设置卡完整匹配旧值，统一反馈布局。原主体/意愿/权限/记忆/调度不变。
%% dev.126：失败原文独立限期诊断（只读主人、本账号、原轨迹引用）；原证据/记忆不变。共享运行时自动/仅 CPU 持久设置，重启生效；行动树与时间线统一对账。
%% dev.125：本地语义与视觉共享固定 GPU/CPU 运行时准备，独立推理进程；原权重/索引、Life 意愿/权限/证据/记忆/调度不变，真实并存待验。
%% dev.124：无平台账号的本地主 Session 两种身份记忆回忆复用原 Life 意愿；已验证独立记忆模型与原 owner-memory 调度，无平台权限，拒绝/延期不读取。
%% dev.123：内置视觉原图与生产复用 GPU 优先租约；启动失败确认退出后 CPU 回退，原意愿、证据、权限与记忆接线不变。
%% dev.122：语义审查仅确认拟发送内容，不生成动作、替代回复或第二意愿；原 Episode 不变。
%% dev.120：受保护表达不产生主动续聊建议；原 Episode、意愿和未知外发冻结不变。
%% dev.119：原工具循环与跨轮接线不变；社交最终作用域、工具结果和隐私投影补齐，不增加权限。
%% dev.118：原共享目录与 Episode 写授权不变；当前/过期作用域及跨场景派发矩阵复核，不扩大写入或跨轮权限。
%% dev.117：Universal Episode 步骤结构严格校验，损坏行 fail closed 保留原账本；Planner 每小时按当前账号清理过期临时 Episode session。
%% dev.111：原主人自愿缓存图片通过无损 JSON 附件描述和宿主 image block；准备成功不代表客户端显示，原权限、证据、意愿、遗忘不变。
%% dev.110：原补看作用域延续至视觉 MCP 实际请求；受信宿主错误阶段脱敏，不改变 Life 意愿、记忆准入或遗忘。
%% dev.109：主 Session 原精确意愿领取前规范化宿主空回忆参数，原 Gateway、意愿、账号/隐私、遗忘不变；神经搜索默认三维命中。
%% dev.107：原 Planner 首轮与深层回忆/补看续步共用共享循环；原待办版本在持久领取锁内复核，失败回执不覆盖新版本。
%% dev.106：反思首轮、注册回忆及续步由共享循环驱动；普通活体回忆贯穿原私信/评论发送及后台原决定，不扩大授权或重试。
%% dev.105：反思既有公开深层读取复用共享驱动；深层撤销写入复用持久锁。
%% dev.104：原目标与精确候选复核；已核验入口先入账再续行，原权限和预算不变。
%% dev.103：社交与 Episode 共享原模型及注册读取循环；原参数、预算、写入事务、宿主循环和权限不变；活体联想贯穿派发。
%% dev.102：社交入队原领取贯穿读取及共同提交；私密提炼绑定原领取；Episode 读取、终结、清理与原写锁及续接有效域协调；不新增授权。
%% dev.101：原六类已授权写待办在实际派发前复核 running 尝试/参数/代际；自主回访与续聊共用提交边界，活体证据和原渠道复核；已提交真实回执结算，失效不投影新域。
%% dev.100：原真实主 Session 领取写 claim 独立，Life 同次语义确认精确委托及意愿，MCP 初始化后一次性消费，原发送器结算；旧顶层评论纯文字，原自主与待办事务不重投票；其他渠道仍待接线。
%% dev.99：实际主 Session 领取来源绑定主人及账号世代，手动写 MCP 交付前复核；不是精确写授权。共享读丢弃失效异常，原反思复用共同认知提交边界，原自主事务、授权与回执保留。
%% dev.98：经批准的逐格核验局部采样以 partial-sample 点锚进入原经历深层附件；精确补看关联原父经历，原完整回执、账号/权限、遗忘与冷恢复保护不升级。
%% dev.97：原模型管理器恢复此前明确启动的固定资产准备，绑定目录/分盘身份；跨渠道原精确缺口在实际读取前再证，已有详情优先；Life 意愿、深层准入、权限和调度不变。
%% dev.93：内部受管视觉租约与单工具 MCP 复用原证据链；用户生产选路、Life 和 Headless 尚未开放。
%% dev.92：Embedding/内置视觉权重独立安装，运行时 single-flight，模型专项冷恢复完整固定资产对；生产视觉及 Life 主线接线不变。
%% dev.91：内置 Qwen GGUF/mmproj 复用 V2 大型模型区；运行时、生产视觉、Life 候选、授权、回执、Episode 不变。
%% dev.86：原模型按需选择 recent_actions 和查询词，移除话题预读及视频指代猜测；确认主人回复/回访/探索进入原私密语义缓冲，保留原身份、回执与隐私边界。
%% dev.85：主人已确认私信回复仅走原私密片段语义提炼，不按措辞重复写经历；社交词法回退去除话题/长度预检，原相关性、实时域、预算及安全过滤不变。独立回访、主 Session 私密主题和其余历史规则待迁移。
%% dev.84：确认回复仅保留原真实接触弱观察，表达/耐心/边界不按词语计分，原反思提案与证据核验保留；社交异步语义回忆的公开视频命中不再被固定语言门禁否决，原实时域、预算、排除与安全过滤不变。
%% dev.83：退役入站关键词情绪旁路，复用原主 Session 自主 feel、主人私信确认投递及社交模型情绪；主人私信待办提示按原权限提供，移除句式猜测任务/口头承诺回退，原结构化提案与证据/意愿门禁不变。
%% dev.82：可信人物定位只作候选；原 Life 同次语义确认与意愿；澄清仅下一有效轮次语境；主人私信原社交模型理解诊断追问，其他渠道隔离不变。
%% dev.81：可信私下主人默认自然表达、明确追问可获有效脱敏诊断；其他人及公开渠道输入隔离与外发检查；B站不识别 /fishforce，原意愿/权限不变。
%% dev.80：真实主 Session 精确主人自身私信委托使用原单轮 claim 和共享读执行，不投意愿；其余原权限、意愿与非主 Session 表达边界不变。
%% dev.79：原 Life Voice 与私密回执角色投影；社交未同意披露的续写隔离旧草稿/记忆；技术标记阻断外发。历史 dev.79 主 Session work: 仅技术呈现（dev.135 已退役）；当前由 DSH 原生 /fishforce 强制任务取代，B站无工作命令。
%% dev.76：原分享真实回执单独登记，完整采样/有效缓存退出待考虑分享，局部/字幕不冒充完成；独立好奇线索保持自主选择。后台原 Life 回忆菜单可考虑最多3个清晰公开精确局部缺口，先查详情再自愿补看，账号/来源/时间/预算/原意愿门禁保留；不新增任务池、不改写旧经历。
%% dev.75：真实部分格子经原事件/Gateway 保存有限浅层笔记与采样足迹，永久档案剥离；原撤销保护，非完整视觉或深层准入。原主 Session 明确公开缺口候选复用原补看意愿、来源及租约；无自动任务或新增权限，其他渠道跨轮仍待接线。
%% dev.74：同源覆盖区分采样/描述/缺口；主 Session 观看最终只读投影去重，内部原回执与完整准入不变，低清复查候选时间分层去重。
%% dev.73：仅 Qwen3.5 2B 逐张；其他本地双图优先及独立 DSH 共用原逐格回执解析；局部描述不升级完整证据；保留精确图库 ID、权限及唯一事实库。
%% dev.70：账号绑定角色主 Session 私密读取复用统一 Life 意愿、精确目标和共享执行；同轮拒绝或阻断关闭已接线路由，不增加写入或调度。
%% dev.63：原冷恢复冻结门禁覆盖原引导/迁移路径、离线写入及隔离目标；模型重绑定发布与回滚复核停机、事务和路由，失效保持冻结。历史恢复预检输出受保护分区的文件/目录差异数量，隔离救援只读对照不授予合并/激活权限。Episode 单项和组合写入延续原决定的活体回忆与来源复核，保留已确认子项、阻断剩余失效动作，不重投票、不增加模型或外发权限。59 路由不变；非全局单一 Agent Loop 或跨设备独占。
%% dev.69：分镜无歧义格式归一及局部格子来源核验；当前社交回执可有限读取不完整描述，不新增完整观看证明、缓存、记忆、补看或权限。
%% dev.68：主 Session 指定 DM 正文披露先经原 LifeWillingness 自主批准，拒绝/延期不读取，单次票据绑定真实主人轮次、账号、UID 和数量；读取不新增社交发送经历。其他主 Session 工具统一意愿仍待逐项收口。
%% dev.62：本机明确停机维护复用原分盘完整快照、封存检查点、同状态修复及事务回滚引擎。新版快照根及子路径、事务暂存/保留目录不可启动；原路径封存恢复只补缺失分区，现存分区必须一致。恢复和回滚重新核验停机，失效保持冻结；成功仍须原账号复核。普通历史业务覆盖、无封存灾难激活和跨设备独占仍拒绝。无新 Life 工具、调度、记忆或权限。
%% dev.61：缺失公开经历须匹配原档案的原始内容指纹或可重建的原始投影，备份档案共享部分须为当前历史前缀；角色 UUID 与创建时间均核验。在线规则恢复独立白名单及预览后文件复核，附件修复复用原记忆锁。新增仅离线隔离救援，不激活角色、不恢复旧授权或账本。旧视觉正文、强化记录缺乏原始证据时仍阻止修复；完整覆盖与跨设备独占未实现。
%% dev.60：视觉不完整回执仅技术失败；Ollama 本机低频健康提醒，人工恢复不等于观看；新专项记忆备份角色身份及原证据核验，历史覆盖／迁移未开放。
%% dev.59：主人本机备份按记忆 ID/内容比较；原档案、连续保留与撤销保护核验后，可明确确认补回缺失公开经历。非 Life 自主行动，不新建经历或账本。
%% dev.58：无效续行决定仅技术 blocked，不伪造自主停止，不快速续行；日志维护独立于 Life。
%% dev.57：共同认知决策提交边界；不新增模型、权限或账本。
%% dev.56：原资源协作式注意力让行，三种未核验读取返回有限状态；不新增账本、额度或权限。
%% dev.55：自主公开主题及同一原 Episode 换主题；原账号、预算、记忆与写许可保持。
%% 2.8.7-dev.4：原活动可自主转向独立公开主题，原自生主题仍细化一次；隔离构思仅接收经原活体核验的公开浅层印象，不传私密语境。
%% dev.54：原入口及每次 Episode 决策刷新当前 Life Voice/兴趣/模拟状态；仅原补看提示读取历史；模型可选延期15–360分钟，原暂停账本及实际 nextAt 投影。状态不是权限或固定行为。
%% dev.53：54 个共享读取路由、4 个 Episode 写入路由；写入原门禁、代际和一次性凭据消费复核、准确原 Episode 回执。
%% dev.51：原主人延期观察分享/原 Episode/活体证据派生可选回聊，复用原联系及意愿、平台事务，非自动通知。
%% dev.50：后台全局观察与片段补看进入同一读取网关；原决策、执行及视觉写入准入复核原契机与账号代际；原资源槽不新增调度器。
%% dev.49：社交15种只读路由与后台 Episode 六种非视觉读取共用注册和执行网关；读取前后复核账号、会话、原契机和精确候选；失效不入账；原预算/回执/授权不变。
%% dev.48：原 Planner Episode 子决策可选参数化公开活体视觉回忆（同次续行2次，占原决策预算）；累计内存回执复核遗忘、账号、能力及原意愿，不产生新观察、业务步骤或联系授权。
%% dev.47：社交只读循环6轮/8次调用/每次4种；记忆不同有效参数最多3次，累计证据及原遗忘校验保留。原分享视频延期观察意愿进入同 Episode 子决策；无新权限、账本或调度。通用跨轮与主人回聊待接线。
%% dev.45：私信同一模型自主选择原分享契机延期目标（非待办、非执行回执）；同账号同联系人及权限复核；原 planner 与原 Episode 投影方向。陌生人仅公开链接读取；不新开主动联系或通用延期。
%% dev.44：同账号同联系人近期分享仅作为有限模型候选，不再用固定话术判定承接；选中后复用真实公开资料回执，再由同一模型决定是否读画面。新视觉、旧视觉、仅语音分别登记；新采样可绑定原分享 Episode，尊重生活时段、权限和防重。空私信轮询日志按五分钟节流，不改轮询时钟。
%% dev.43：社交待办由同轮模型自主选择；准确本轮 BV 可作为来源锚点，接受未入账交回模型修订，主人来信无回执回复须独立声明未来行动语义；已有未结束同主题兴趣探索不再作为新搜索候选。原意愿、账本、调度与执行权限不变。
%% dev.42：主人定向检查以开始为周期锚点；已核验主人新观察可存原相册；主 Session 同轮真实分镜读取凭据，主人私信文字披露独立选择。原账号/意愿/执行回执门禁不变；本机诊断只读快照不触发生活调度。
%% dev.40：主人自愿选择原观察缓存、精确核验、独立图片分享；主 Session 宿主附件准备不等于显示，私信沿用原 Life 意愿、事务和 msg_key；未知禁止盲重发。共享当前账号待办延期/放弃，不伪造完成。
%% dev.39：角色显式读取复用 executeChosenLifeRead，模型选择后读取并复核范围；主 Session 自动记忆与待办仅提示能力，社交生产采用按需读取。主人私信事实写入共享身份库并核验当前原文与回执，观察清单仅元数据，不代表图片发送。
%% dev.38：顶部双控制复用生活设置；互动回复暂停经通知调度、发送事务与 Python 最终请求门禁，不回退回执；主人/授权好友私信已核验分享新增可选 shared_video，复用标准感知、原预算与租约，只交付实际采样证据，不扩大陌生人/评论授权。
%% dev.32：仅插件子进程 headless overlay 禁用宿主已知会话持久化与查询投影服务；拒绝续用已有 Session。工具权限、模型路由、真实回执和记忆账本不变。旧会话不自动删除；实际宿主支持待 Windows 验收。
%% dev.31：完整 BV 严格当前清晰经历匹配，不追加近似候选；主 Session 普通回忆仅在当前真实主人轮次、实际交付、提交回复有连续原文引用且 Gateway 再核验公开活体时有限强化（每轮最多2条、每日一次/最多20）；不保存回复、不追加模型调用。活体账本记录七日新增/自然遗忘/容量淘汰/引用强化聚合。设置预设与 Life 活跃度独立；真实工具选择待实机。
%% dev.27：业务备份不回放旧授权、外发或遗忘状态；整盘冷备份退出用户产品。
%% dev.30：反思历史候选语义优先、词法补足、保留轮换；公开独立认识需单一清晰完整证据和原文引用，不强制行为承诺。Life 联想区分未提议、格式/证据拒绝、失效、无效决定。自动反思成功后同域最多两条仍有效暂停候选各一次受控恢复（12小时退避、共享原预算）；反思真实选择深层附件且有效续答后才强化清晰公开父记忆，每日一次、最多20，记录候选/请求/交付统计。不新增调度器、权限、模型路由或归档召回。
%% dev.28：活体容量仍3200，满载按清晰度、已核验关系/视觉证据和重要度裁剪；健康面板仅统计当前账本。公开 AI 即时联想确认后通过 Gateway 有界强化双端（每日一次/最多20），普通检索与回放不强化。反思提案分阶段诊断、手动优先暂停候选，不改权限或自动额度。
%% dev.26 实机修复：首次基础设置不集中授予社交权限，沿用各项设置显式授权；主人私信真实任务回执由 AI 摘要并复核目标和代际后非唤醒注入。
%% 2.8.3-dev.26：离线全分区快照、同拓扑安全修复与 V2 模型换盘；核心及现役 Life 完好才允许模型恢复。未结恢复启动冻结，不参与 Life 决策、记忆或外发；历史业务合并和实机尚待。
%% dev.24 第七批：持久主人确认与退出重启事务；旧代际失效，独立本地记忆与显式跨类别召回；实机待验收。
%% 2.8.3-dev.25 跨轮复访候选：主 Session 原入口不变；主人私信、已授权好友私信、后台 Life 按需回忆后，可一次选择同账号清晰公开 BV 的有界缺口。已存观察优先；私信明确时间或唯一活体事件锚点，后台可自主指定新采样位置。复用原 Life 意愿、视觉租约与共享预算；新观察独立记录，缓存不新增经历。原来信/原菜单继续，证据及账号权限代际变化拒绝陈旧续接；不增外发或持久任务。Windows/DSH 真实模型待验。
%% dev.24 第六批：唯一模式 autonomous-life / memory-foundation；情绪唤醒及跨视频梗学习复核代际，已入场操作原结算，情绪外发原暂停不变。
%% dev.24：本批通知哨兵、私信/评论自动处理、社交及待办快唤醒复核完整生活代际；未开始外发延期，已开始事务保留原回执或未知冻结。普通 Life 计划、连续探索与自动反思亦复核原代际；待办回访（含检查/DEBUG）及私信片段自动提炼共享代际，暂停不消费待办或模型失败次数，已接受回执/经历继续结算。生活动态、社会邀请自动审阅和独立经历定时收集亦复用完整生活代际；旧动态模型结果不保存，已开始发送照常结算，未核验回执在有效代际再核验；邀请暂停保留原候选。前批宿主固定模式（历史）；第七批接入重启切换。
%% dev.24：主 Session 挂载与经历桥共享可信宿主策略及代际，协作仅保留显式记忆/待办工具，暂停自动提示、同步及主动联系；前批宿主固定模式（历史）；第七批接入重启切换。
%% dev.22：主 Session 可选分类自主记录使用原身份库私密来源及独立本地召回；不进入公开 Life 证据、反思、共享向量与神经投影。自由协作宿主模式尚未接线。
%% 2.8.3-dev.20：经历协调器入队时捕获账号，普通反思返回后复核账号代际、活体原文与候选状态并合并最新候选快照；关联召回必须有有效来源证明。第六类情绪关联限两条公开社交评论经历的独立当时模型情绪证据，由原反思提案，双端核验，原关系格式和衰减不变；不支持视频或私密情绪关联，不增加模型额度。dev.15–20 尚待 Windows/DSH 实机验收。
%% dev.21：仅已选主 Session 的显式 visual_query 本地词法匹配私密深层片段；复核会话、账号代际、活体附件；不进入公共索引、联想回放或反思。
%% 2.8.3-dev.19：两段均已评估的公开清晰视觉经历可在普通批次不就绪时，复用原反思调度的空闲批次进行仅联想评估；共享原冷却、自动每日次数及模型路由。每轮最多一对、一条模型提案，复核当前账号代际、即时凭据和双端活体原文；不重置原候选、不写长期认识、情绪或人格。不成立或技术失败不自动重试，同进程同对24小时最多尝试一次，最多128个尝试标记；候选和标记均不落盘。管理页显示待整理及最近评估结果。旧数据格式不变。私密视觉、情绪关系、完整跨轮补看仍待实现。
%% 2.8.3-dev.18：即时二次检索实际返回的公开候选使用独立的临时路径证明，回放五分钟；当前账号与证据变化即失效。金色虚线不计入持久关系全图。最多16对进程内候选、最长24小时，只为已有公开反思优先提供本批与已评估历史之间的候选；仍需模型明确提议和双端原文核验，不增加反思调用、不新增磁盘格式。两端均已评估、私密视觉、情绪关联及完整跨轮补看仍待实现。
%% 2.8.3-dev.16：原 Gateway 的浅层与已核验详情待写同快照提交；沿用当前账号、清晰度及撤销保护恢复，不新增调度器；待写不可召回，便携备份拒绝未结状态。
%% 2.8.3-dev.7：管理 HTTP 入口先核验宿主 owner（alpha 由路由 Peer，rc.5 由 admit）；管理页在当前已登录 DSH 同源打开，不转移认证凭证。Life 内部意愿、数据与调度职责不变。
%% 2.8.3-dev.6：现有账号绑定先于 Life 调度诊断及模型候选；未就绪为心跳等待，首次配置用同一在线 UID 核验，原生设置仅复用现有显式确认和复核，不新增授权。
%% 2.8.3-dev.17：真实联想召回回放复用原记录器：后台 Life、主 Session 显式画面回忆、主人及好友私信按需公开记忆读取实际返回的核验路径；进程内最近一条，5分钟有效，账号代际变化失效。只显示来源类别及公开关系，不含正文、查询、UID、私密经历或模型采用证明；不新增远程模型、网络或外发权限。主人同源只读接口重验当前账号和关系，筛选、遗忘或失效时不绘制。
%% 2.8.3-dev.6：跨批次联想：同一次公开反思的活体候选旁最多4条此前已评估的清晰公开历史证据，额外3200字符预算；对全部仍有效的已评估候选指针，复用已有哈希匹配的经历向量排序（最多8个本批种子，优先最多3条语义候选，其余轮换）；新经历未索引时最多一次本地查询向量回退，不新增持久向量、不增加远程反思调用，检索不决定关系。至少一端来自本批，历史只允许关联提案，Gateway 仍重验双端，不增加模型调用、不改意愿或权限。
%% 2.8.3-dev.6：神经回忆场统一活体证据投影：兴趣精确自主选看事件、真实公开 UID 互动、反思候选来源、模型持久关联独立显示。现有评论模型的当时情绪按同账号同事件绑定；没有凭据不回填，随原经历衰减，非情绪联想或关系授权。
%% 2.8.3-dev.6：统一反向召回检查全体当前清晰公开观察（既有3200活体上限），复用现有10000条向量索引增量派生片段键；具体片段命中保留原锚点，父级匹配只提供印象，未索引片段仍可词法匹配；遗忘删除派生向量，私密边界与意愿层不变。
%% 2.8.3-dev.6 实机回归修复：同源主人深层管理视图按当前有效观察逐附件读取（256 KiB 单附件存储上限），不复用模型召回预算；新画廊保留当次模型文字与写入状态12小时，Episode 使用实际同账号同意愿同 BV 分组。新增补看按可信格号/毫秒入库，历史区间不猜测拆分；反向词法候选覆盖附件全部最多64片段，仍限128父经历；显式 visual_query 不强制联想，后台联想不挤占直接命中。主 Session 暂停可能为空的独立可见续想，已形成多气泡与私信机制不变。
%% 2.8.3-dev.6：主 Session 真实新增视觉证据使用同一 Gateway 的私密附件；主人显式回忆/同源管理页可读，公开反向激活不可读。感知与存储结果分别报告；新增详情锁复用 PID/token 保护，跨文件补偿待完成。
%% 2.8.3-dev.3：模型 / Python / 影音缓存 / Life 记忆均经可信 storageDataPath 解析；离线迁移和回迁均保留原件，Life 回迁只复制当前生效记忆，旧副本隔离且不恢复遗忘。dev.4 补看与深浅记忆自动写入尚未实现。
%% 2.8.3-dev.2：DSH 业务目录仅经独立冷迁移引导切换；LifeMemoryGateway 已增加受控清晰记忆详情附件接口、fuzzy 失效、遗忘保护与备份一致性；真实视频深层写入和自然回忆尚未接入。
%% 2.8.2-dev.50：Life 已核验视频资料后，将同账号执行结果的受控 continuationState 写入现有 Life 事件账本；日记区分已继续行动、自主停止、后续动作未执行与 Episode 完成。旧记录只读保守显示，不补造 BV/画面/模型原因，不增模型调用或新账本。
%% 2.8.2-dev.49：仅视频 Agent 本轮，单次选片读标题/热度/简介；当前账号+轮次真实入选后才提供统一看视频动作，同步尝试画面及字幕/可选 ASR 且各自验收；Life 独立 Episode、评论自由选择与外发门禁不变。
%% 2.8.3-dev.1 模型输入调整：相邻两张12格分镜优先同次本地 Ollama 多图请求，仍逐张校验格号/时间码；只补救失败分镜，不放宽可信视觉回执、预算、权限或记忆边界。
%% 2.8.2 开发增量：本轮视频探索任何阶段均可由模型自主选用已授权视觉工具；现有匿名视频轮次记录仅追加有真实采样与描述的视觉数量统计，不生成单 BV Life 观看回执；Life Episode 菜单持续按当前已核实 BV/步骤预算重新提供观看选项。
%% 2.8.2-dev.46：Life 日记仅在匿名同一 Episode+同一 BV+独立可信视觉回执下合并资料核验与画面观察；时间先后按真实毫秒，不凭近似时间/标题推断；有固定原因码才解释未继续观察。2.8.3 深浅记忆/即时补看仍未实施。
%% dev.155: Life 只读唯一候选的省略引用由本轮菜单绑定；明确错配、多目标歧义及写入仍核验；原预算内一次重新选择，不重放工具。真实图片载荷须非空。
%% Life continuation stop/skip reason is a bounded model category; technical stop codes remain distinct, no raw model rationale persists.
%% 2.8.2 当前增量：视觉模型同调用产出短摘要；Life 自选局部新增证据完成后，复用视频 Agent 模型以无工具文字路由整合有限笔记；无第二记忆库，不改变可衰减记忆与证据校验。
%% 2.8.2-dev.37: FFmpeg focus windows 5-120s use decoded-frame timeline coverage (up to 12 distinct frames per window and remaining Life budget), motion as secondary; owner local redacted stage report in reports/ is NOT Life memory; action tree uses latest executed child and its own receipt.
%% 2.8.2-dev.36: Owner-local focus diagnostic chooses only independently verified preview anchors; separate from Life willingness and memory; existing platform budgets/proof checks unchanged.
%% 2.8.2-dev.28: Life may batch-select 0..N independently verified focus timestamps per decision; dynamic 5-120s windows, three-tier cumulative Episode budgets, initial global candidate pool persists across exploration; every subsequent decoded window still requires original account/host evidence gates. See lib/video-exploration-budget.mjs and lib/life-continuation.mjs.
%% 2.8.2-dev.34：低清分镜 v12 固定每张12格（4×3），逐张核验时间/来源后才交 Life；Whisper 按 BV/模型/语种授权复用本机短期机器转写。来源模型能力与 Headless 逐模型取消同步分属独立配置，不新增权限或语义确认证据。
%% 2.8.2-dev.24: Windows DSH/Python fixed visual prompt parity and verified semantic lines; cross-sheet video-wide fair scan under 1400 tiles; Life post-overview interests/recallable public memory/energy from existing scoped getters; no new permission; 50 MiB nominal focus cap remains distinct from 8 MiB videoshot sprite cap.
%% dev.23: Python budgeted videoshot scan (12/24/48 by owner); vision proposes up to 8 timestamps tied to sampled frames; historically Life chose one (superseded by dev.28 batch choice). No forced four slots, no focus grant; extra media still requires explicit Life proof.
%% dev.22: Life decides first whether to view; owner 12/24/48 controls low-res overview (not speculative pre-watch deep). Vision model suggests only verified sampled timestamps; optional PBP heat is a hint. Focus still needs a second Life proof.
%% dev.21: four verified focus windows include Python neighbor pixel change, matched caption/ASR and clearly unverified vision guesses; skip/defer/error are distinct; no new focus grant.
%% 2.8.2-dev.20: Life voluntary video overview first; Python full videoshot thumbnail candidate scan is bounded, model sees <=48 frames in the selected tier; only AFTER trusted overview Life may separately choose verified-time real-video focus (MP4/DASH + FFmpeg).
%% 2.8.2-dev.18：真实视频低码率取帧仅由官方 PlayURL 当前响应授权；概览疑点只产候选，Life 须独立通过既有意愿门禁再选择局部复查，不能执行器自动补帧。
%% 2.8.2-dev.12: Life 来源 tag 在同一可信 UID 下稳定复用，账号社交名单/外发授权逐 UID 保存；多记忆档案管理仅归档未来，不参与当前运行。
%% 2.8.2-dev.11: Life 历史熟悉感与当前账号互动阶段分开；同一动作的执行回执仅按匿名 actionRef 精确关联，旧日志保守显示。
%% 2.8.2-dev.10: public evidence is same-account/public-event only; poll network backoff handles pre-budget DNS/timeout failures; trace terminal labels share one proof classifier.
%% 2.8.2-dev.8：原 Life 决策步骤只读解释自主选择/技术阻断/平台回执；不写入新账本，不替 Life 行动。
%% 2.8.2-dev.7：Life 完整视觉采样在账号/BV 上跨进程互斥，回执持久化前不放锁；短期账本不覆盖记忆遗忘，长期依据仅当前清晰记忆。
%% 2.8.2-dev.6：原 B站读预算与通知网络退避仅生成按账号状态的只读诊断；无新预算、无重试调度或 Life 决策权。
%% 2.8.2-dev.5：Episode 识图前复用当前账号仍清晰的已核验视觉记忆；采样时间间隔仅表示证据缺口，不代表连续观看。
%% 2.8.2-dev.4：仅当前账号/清晰记忆的精确来源只读追溯；未来浅深分层记忆仍为未实施提案。
%% 2.8.2-dev.3：Episode/视觉证据提供脱敏缺失说明；字幕只标原文字符范围；Reflection 节选禁止独立生成事实；记忆只标未入模数量。
%% 2.8.2-dev.2：选中 BV 仅核实元数据；取帧必须由 Life 续行明确选择 observe_video 和深度，受原账号/视觉/证据门禁约束。
%% dev.14：重复读取抑制额外模型唤醒；原意愿连续，物理回执分段不决定生活寿命
%% dev.10：视频 Episode 已选择的写操作与社交共用 FIFO 资格；不重复意愿模型。
%% dev.74：评论区的自然熟悉度不形成主动私信资格，Episode 不赋予新权限。
%% dev.73：普通自主 Life 最短间隔不再由 2 分钟经验/片段续接绕过；真实入站社交独立快唤醒。
%% 管理页只读并列展示线索、契机与待办；Life 已批准不等于平台送达，待回执不能标为中断。
%% dev.37 统一归属 + dev.36 Universal Episode：有意义的自主动作共享因果归属，不改变原平台授权
flowchart TB
%% 2.8.6-dev.14：私信/互动独立核验；push 空闲不轮询计数或活跃会话，有私信变化才优先定向读取，未知发现待办不丢失且不可无限延期；保留原预算与权限。
%% 2.8.6-dev.13 阶段32：可信连接可一次请求双哨兵补偿（原五分钟门限及错峰，确认计数写账后结束），正常推送不叠加周期轮询；仅接收组件和调度器契约，长期生产适配器仍未接线。主人私信失败仅保留前一可信请求语境至下一轮，原 Life 意愿及授权不继承。
%% 2.8.6-dev.13：原通知调度支持可信分类计数推送入口/HTTP 降级/明确阻断，原账号+代际复核，生产尚无授权推送适配器；主 Session 私信身份仅作语义定位；原外发事务保存真实 POST 脱敏失败证据、不解除未决。
%% dev.13 第30阶段：短时网页登录核验已识别 GET 复用原资源调度及共享读取预算；未覆盖浏览器全部流量，不接长期生产推送。
%% dev.13 第五阶段：普通自动 DM 复用能力预检于节奏预约及发送事务前；可信本地阻断按技术延期结算，不解除历史未决。真实回环 WebSocket 仅测试夹具，不新增生产适配器。
  %% dev.6: owner-selected limited video focus; not autonomous Life or platform write.
  dev6OwnerFrame["主人选定真实帧或秒数：只读有限补看"]
  dev6OwnerGate["同源、账号、BV、时间锚点、视觉核验"]
  dev6OwnerMemory["真实观察 ID；浅层与待写同提交；核验恢复深层"]
  dev6OwnerFrame --> dev6OwnerGate
  dev6OwnerGate -.->|一次性可信回执；本次新经历 ID 精确绑定| dev6OwnerMemory
  %% @code dev6OwnerGate | lib/owner-video-revisit.mjs | export function planOwnerGalleryRevisit
  %% @code dev6OwnerMemory | lib/life-memory-gateway.mjs | function stageDetails

  visualAiBrief["视频有限记忆：全局识图同调用AI摘要；新增可信局部证据时复用视频模型无工具文字整合；失败保留已核验观察"]
  read -.->|可信新增局部采样才调用无工具文字模型| visualAiBrief
  visualAiBrief -.->|账号隔离及原遗忘机制| memory
  %% @code visualAiBrief | lib/video-memory-synthesis.mjs | export async function synthesizeFocusVisualMemory
  %% dev.19: 已授权真实视频读取可按剩余总预算回退 MP4 Range / 官方 DASH；只读流量账本不构成 Life 授权。
  videoTransport["已授权视频取帧的受控流媒体恢复；不扩大 Life 意愿"]
  read -.-> videoTransport
  %% @code videoTransport | lib/adaptive_video.py | def _download_sparse_mp4
  storageEpisode["Life Episode 与记忆同属原有事实账本；迁移路径只由可信配置决定"]
  %% @code storageEpisode | lib/storage-layout.mjs | export function storageDataPath
  memory -.-> storageEpisode
  child["可选首步：宿主真实首页候选"]
  firstOther["其他可选首步：已核验的待办、反思、公开机会、社交、非首页视频探索"]
  eligible["当前可续行来源：原视频意愿／未完成已接受只读待办／尚有效的公开机会"]
  canonical["原有 LifeOpportunities 跨轮公开探索意愿｜唯一 BV 事实源；关联原分享延期方向"]
  attribution["LifeActionAttribution｜主人请求 / Life 自选 / 被动社交；只接原回执"]
  socialReceipt["社交 / 私信 / 评论多条平台回执：精确去重，不把一次意愿当成功"]
  socialContact["主动私人交流另验 DM Openness 与主人独立授权"]
  todoReceipt["已完成只读待办 + 自主选择原任务回访：同一因果片段"]
  reflectionReceipt["反思批次真实处理回执：零条长期认识也算真实反思"]
  videoFeedback["新视频启动冷却中：Life 仍可只读考虑已完成轮次反馈"]
  record["createUniversalLifeEpisodes｜只保存当前账号匿名摘要/因果步骤 + 允许的归属枚举"]
  strictStepValidation117["Episode row/step 严格结构校验；损坏行不静默过滤或覆盖"]
  episodeSessionPrune117["临时 Episode session：同轮／顶层读取边界／重新选择子段时核验原父子关系，迁移已有上下文；每小时清理过期文件"]
  record --> strictStepValidation117 --> context
  menu -.-> episodeSessionPrune117
  context["当前片段最多五个已核验步骤；历史可跨段关联"]
  due["有原账号可执行目标且至少两分钟后才优先唤醒"]
  menu["Life 自选合法原动作/休息；视频可选 observe_video standard/deep，不自动取帧；不增加权限"]
  read["查看视频元数据／评论区／作者作品／一次额外首页｜真实只读回执"]
  discussionChoice286["当次续行具体讨论临时菜单；选择一个引用才委托，未选无发送任务"]
  read -.-> discussionChoice286 -.-> menu
  write["原 Life 意愿审批 → 原专业平台发送 → 独立核验｜不强制主评论"]
  pause["自愿休息、预算不足、授权变化或未知结果：暂停/冻结"]
  other["其他已核验 Life 待办/反思/社交/人物行动也有关联 Episode"]
  memory["原 Life Memory 与各渠道真实回执仍为事实权威"]
  child --> canonical --> attribution --> record
  socialContact -.->|许可仅在原 DM 事务生效| socialReceipt
  socialReceipt --> attribution
  followupMode24["回访代际：未发送延期；已发送回执与未知冻结不改写"]
  followupMode24 -.-> todoReceipt
  followupPreviewEpisode14["原回访预检只读，不产生 Episode 或外发意愿凭据"]
  followupPreviewEpisode14 -.-> followupMode24
%% @code followupPreviewEpisode14 | lib/owner-todo-followup.mjs | const listCandidates=
  dynamicOutcome24["动态原活体来源失效不入菜单或发布；已开始事务仅结算原预约行"]
  dynamicOutcome24 -.->|已核验才归属| attribution
%% @code dynamicOutcome24 | lib/daily-dynamic.mjs | const sendDraft=async
%% @code followupMode24 | lib/owner-todo-followup.mjs | isSessionPauseBeforeSend(receipt)
  todoReceipt --> attribution
  reflectionReceipt --> attribution
  firstOther -->|已有真实回执；无需经过首页| record
  opportunityEntry["Life 选中生活契机并核实公开视频 BV／标题"]
  todoVideoEntry["Life 选择 watch_video 只读待办，并核验完成记录与同 BV 真实标题"]
  opportunityEntry -->|普通契机原 LifeOpportunities 意愿，不是发言许可| canonical
  legacyReview13["原 SQLite 旧 pending 候选：真实资料核验与原生 Episode 同时提交；明确 dismiss 原子 pass"]
  legacyReview13 -.->|原真实回执，后续仍须原生意愿及原发送保护| canonical
%% @code legacyReview13 | lib/life-opportunities.mjs | recoveryProof=null
  todoVideoEntry -->|原 LifeOpportunities 意愿，不是发言许可| canonical
  videoFeedback -.->|review_video_feedback 不产出平台新回执| menu
  nativeEpisodeFeedback["近期 canonical 视频活动步骤摘要｜不等于子进程退出或完整观看"]
  canonical -.-> nativeEpisodeFeedback -.->|只读随正常决策提供| menu
%% @code nativeEpisodeFeedback | lib/life-agent-events.mjs | export function projectLifeVideoEpisodeFeedback
  nativeEpisodeReport["主人原报告接口：有界探索/写入/字幕来源 + 原 SQLite 精确日入选数｜只读，与旧文件独立"]
  canonical -.-> nativeEpisodeReport
%% @code nativeEpisodeReport | lib/video-round-funnel.mjs | export async function readEpisodeVideoReportWithSelection
  selectionReportSource14["原账号 SQLite 选片账本：按日聚合｜非观看、非发送许可"]
  selectionReportSource14 -.-> nativeEpisodeReport
%% @code selectionReportSource14 | lib/video-owned-ledger.mjs | export async function readOwnedVideoSelectionDayCount
  record --> context --> eligible --> due --> menu
  menu -->|自主继续| read -->|成功并核验| record
  visualLease["视频采样只读互斥：当前账号+精确BV；直到核验回执持久化"]
  focusHint["概览疑点｜不等于 Life 选择"]
  focusHint -.->|Life 单独选补看才执行| menu
  menu -->|明确选择观察画面| visualLease
  visualLease -->|明确选择观看后复用| selectedLedger13["原账号选片账本：仅入选，非观看或外发"]
  selectedLedger13 -.->|记账失败仍可合法观察；代际失效停止| dev20Overview
  visualLease -.->|成功后仍以原可信回执记因果| record
  %% @code visualLease | lib/life-planner-atomic.mjs | export async function withLifeVideoVisualLease
  dev20Overview["首次自愿看画面：按主人12/24/48档全局低清分镜；模型语义与可用热度只排序局部候选"]
  dev20Vote["全局回执后结合兴趣情绪记忆与分段证据二次决定：skip/defer/深入；故障不算拒绝"]
  dev20Focus["独立真实 MP4/DASH 片段取帧及视觉 AI 第二次；结果再交 Life"]
  menu -.->|自选全局| dev20Overview --> dev20Vote
  dev20Vote -->|选择可信时间锚点| dev20Focus
  dev20Vote -.->|跳过或延期；技术故障另行说明| pause
  dev20Focus -.->|观察证据| record
  menu -->|自行考虑互动，单轮最多一次写| write -->|成功且平台核验| record
  menu -->|放下或暂不继续| pause
  decisionProjection["Episode 的模型选择/阻断/真实回执只读解释"]
  menu -.-> decisionProjection
  pause -.-> decisionProjection
  %% @code decisionProjection | lib/life-decision-trace.mjs | export function lifeTraceExplanation
  write -->|结果未知| pause
  other --> record
  record -.->|因果索引，不可冒充事实| memory
  rememberedVisual["当前清晰视频记忆：仅校验已有采样事实；模糊和已遗忘记录不可回查"]
  memory -.->|只读已核验视觉经历| rememberedVisual
  rememberedVisual -.->|Episode 菜单去除冗余取帧；不强制补看| menu
  pause -.->|之后仍需原目标有效、权限通过| menu
  classDef safe fill:#e8f4fd,stroke:#4689b6,color:#173d5c
  classDef caveat fill:#fff1e7,stroke:#d68a3c,color:#74421c
  class record,context,menu,due,attribution,socialReceipt,todoReceipt,reflectionReceipt safe
  class pause,write caveat

%% @code child | index.js | begin:(id,proof)=>lifeOpportunities.beginHomeDiscovery
%% @code canonical | lib/life-opportunities.mjs | const continuations=
%% @code firstOther | lib/autonomous-planner.mjs | const good=new Map([
%% @code eligible | lib/life-episode-entrypoints.mjs | export function eligibleLifeEpisodeSources
%% @code record | lib/life-universal-episodes.mjs | export function createUniversalLifeEpisodes
%% @code context | lib/life-universal-episodes.mjs | const view=(e,publicVideos)=>
%% @code due | lib/life-universal-episodes.mjs | const due=(
%% @code menu | lib/autonomous-planner.mjs | action:'resume_episode'
%% @code read | lib/autonomous-planner.mjs | const continueLifeRead=async
%% @code write | lib/life-video-action-bridge.mjs | createLifeVideoActionBridge
%% @code pause | lib/life-universal-episodes.mjs | const pauseLatest=(
%% @code other | index.js | onEpisodeAction:proof=>universalLifeEpisodes.record(proof)
%% @code memory | lib/life-memory-coordinator.mjs | createLifeMemoryCoordinator

%% @code attribution | lib/life-action-attribution.mjs | export function createLifeActionAttribution
%% @code socialReceipt | lib/life-willingness.mjs | const exact=typeof receiptId
%% @code todoReceipt | index.js | sourceRef:'todo:'+original.id
%% @code reflectionReceipt | lib/life-reflection.mjs | result.receiptId=receiptId

%% @code videoFeedback | lib/autonomous-planner.mjs | action:'review_video_feedback'

%% dev.38 专业 Agent 局部决策复用同账号匿名因果摘要；Episode 没有发送权。
subagentHandoff["Episode Handoff｜视频/私信/评论按自身可读范围裁剪"]
subagentFollow["私信 Agent 可自选长期好友关注｜原 DM 状态跨轮延期，独立权限复核"]
record -.->|只读匿名动作历史| subagentHandoff
subagentHandoff -.-> subagentFollow
subagentFollow -.->|成功的平台关系读回才算已完成| attribution
%% @code subagentHandoff | lib/life-subagent-continuity.mjs | export function lifeSubagentHandoff
%% @code subagentFollow | lib/dm-autoreply.mjs | pending.status='reserved'

%% dev.40: every verified BV public action is anchored on ITS OWN step, never the whole episode.
publicStepBridge["同 BV 公开行为因果桥：每条回执自带 BV 哈希，无跨视频串线"]
professionalMenu["各专业 Agent 当前真实行为菜单：宿主工具/授权决定候选"]
commentObservation["评论/私信统一只读 Agent 循环：真实菜单、6轮/8次、记忆参数化、结果再决策"]
commentPublicPerson["评论者公开投稿：独立授权 + 核验 UID/rpid/BV + 只读"]
record -.-> publicStepBridge -.-> subagentHandoff
subagentHandoff --> professionalMenu
commentPublicPerson -.->|只读候选| professionalMenu
professionalMenu -.-> commentObservation
readRuntime46["统一只读目录、参数防重和调用预算：不授予权限"]
readRuntime46 -.-> commentObservation
registeredEpisodeRead49["九种 Episode 只读路由：同社交及主 Session 注册/准入；原执行回执仍独立"]
registeredEpisodeWrite53["四种 Episode 写入注册；原决定活体证据续查、真实回执绑定原 Episode"]
readRuntime46 -.-> registeredEpisodeWrite53
registeredEpisodeWrite53 -.->|按当前合法菜单选择| menu
%% @code registeredEpisodeWrite53 | lib/life-agent-read-runtime.mjs | export function registeredLifeWrite
readRuntime46 -.-> registeredEpisodeRead49
registeredEpisodeRead49 -.->|仅有效读取续行| menu
%% @code registeredEpisodeRead49 | lib/life-agent-read-runtime.mjs | export async function executeRegisteredLifeRead
%% @code readRuntime46 | lib/life-agent-read-runtime.mjs | export function createLifeReadRuntime
%% @code publicStepBridge | lib/life-universal-episodes.mjs | const publicVideoState=bvid=>
%% @code professionalMenu | lib/life-subagent-continuity.mjs | export function subagentActionMenu
%% @code commentObservation | lib/interaction-batch.mjs | for(let pass=0;pass<LIFE_READ_LIMITS.rounds;pass++){
%% @code commentPublicPerson | lib/life-public-capabilities.mjs | export async function readVerifiedCommenterPublicVideos

%% @code socialContact | lib/life-friend-initiatives.mjs | const outboundEnabled=

%% @code opportunityEntry | lib/life-opportunities.mjs | const beginInspectedOpportunity=
%% @code todoVideoEntry | lib/life-opportunities.mjs | const beginCompletedVideoTodo=

%% dev.14: non-repeating LOCAL consideration; same original intention after resource yield.
novelRead["可信公开事实增量｜只影响额外局部推理，不能投票否决模型意愿"]
optionalChapter["同一意愿连续保留真实回执；资源边界暂停本轮
原期限/预算不变，不新建续章、不重读 BV"]
commenterChoice["评论后开放行为菜单：评论者作品限独立跨日公共证据
不允许任意 UID 或自动私信"]
read --> novelRead
novelRead -.->|真实增量，保留原意愿| optionalChapter
optionalChapter -.->|等下次 Life 自主决定| eligible
commenterChoice -.->|候选非强制动作| menu
%% @code novelRead | lib/life-episode-value.mjs | export function verifiedEpisodeYield
%% @code optionalChapter | lib/life-opportunities.mjs | const addEpisodeStep=
%% @code commenterChoice | lib/life-continuation.mjs | inspect_commenter_works
%% 2.8.2 PR-1A: bounded *prompt-only* context delivery; never a permission,
%% receipt, memory fact or autonomous decision. The original Life route stays.
contextDelivery282["模型实收上下文｜Episode/字幕/反思/记忆标记覆盖与缺失；只读、不存原文"]
contextDelivery282 -.->|仅向当前 Life 模型说明缺失，非授权| menu
%% @code contextDelivery282 | lib/context-delivery.mjs | export function deliverJsonContext

%% dev.6: main-session progressive recall is local read only, not an autonomous wake.
  localRecall283["主 Session／后台 Life／受控私信：按需深浅回忆；私密无BV检索仅主 Session"]
  localRecall283 -.->|已有模型预算；仅本轮思考；不新增调度或补看权限| menu
%% @code localRecall283 | lib/long-term-memory.mjs | detail_bvid

  episodeAssoc283["原创评论可参考其他视频的真实印象；不强制引用"]
  episodeAssoc283 -.->|只读思考素材| menu
%% @code episodeAssoc283 | lib/autonomous-planner.mjs | let choice,associationSources=[],pastVideoAssociations=[]
  episodeDelivery27["原创评论续答：完整关联输入才观察；不推断采用"]
  episodeAssoc283 -.-> episodeDelivery27
%% @code episodeDelivery27 | lib/autonomous-planner.mjs | continuationInput.includes(JSON.stringify(pastVideoAssociations))

  persistentAssoc283["模型提议关系；当前源核验，非事实或授权"]
  memory -.-> persistentAssoc283
  persistentAssoc283 -.->|有界只读激活| episodeAssoc283
%% @code persistentAssoc283 | lib/life-memory-gateway.mjs | function associationCandidates

  selfReport22["历史自主记录：原身份库，原样保留"]
  selfRecall22["显式分类本地回忆：私密、有界"]
  selfReport22 -->|原身份记忆，共用旧预算| selfRecall22
  selfLiveRecall286["同账号可衰减经历：仅显式分类查询"]
  selfLiveRecall286 -->|剩余原预算；原披露门禁| selfRecall22
%% @code selfLiveRecall286 | index.js | getSelfExperienceRecall:
%% @code selfReport22 | lib/long-term-memory.mjs | function appendSelfRecord
%% @code selfRecall22 | lib/long-term-memory.mjs | function selfRecordContext

  foundationMount24["主 Session 协作挂载候选：可信策略代际"]
  foundationPolicy24["宿主统一模式策略：持久确认、退出重启代际"]
  foundationBridge24["经历桥：仅自动汇报/离线保留/到期宿主按需恢复/原联系门禁"]
  foundationPolicy24 --> foundationMount24
  foundationAuto24["通知哨兵与社交快唤醒：完整生活代际，已有事务正常结算"]
  foundationPolicy24 --> foundationAuto24
%% @code foundationAuto24 | index.js | runAutomatic:automaticSession.run
  foundationPolicy24 --> foundationBridge24
%% @code foundationPolicy24 | index.js | const getSessionIntegration=sessionIntegration.getPolicy
%% @code foundationBridge24 | lib/main-session-bridge.mjs | const currentAutonomousLife=
  foundationMount24 -->|显式工具，原权限| selfRecall22
  selfWrite286["新自主记忆：稳定事实留身份库，经历同账号衰减库；无每日写入额度"]
  foundationMount24 -->|真实主人轮次；原权限| selfWrite286
  selfWrite286 -->|经历及可选标签；单条回执| selfLiveRecall286
%% @code selfWrite286 | index.js | writeSelfExperience:
%% @code foundationMount24 | lib/long-term-memory.mjs | const refreshSessionMount=
  reflectionEpoch24["反思复核原代际；暂停不生成成功回执"]
  reflectionEpoch24 -.-> reflectionReceipt
%% @code reflectionEpoch24 | lib/life-reflection.mjs | const reflect=async

  foundationEmotion24["情绪回忆与延迟唤醒：复核代际，既有暂停不变"]
  foundationMeme24["跨视频梗学习：真实入选标题线索；原证据提交复核；只读状态保留"]
  foundationPolicy24 --> foundationEmotion24
  foundationPolicy24 --> foundationMeme24
%% @code foundationEmotion24 | index.js | const scheduleEmotionRecall=
%% @code foundationEmotion24 | lib/emotion-recall.mjs | const deferred=
%% @code foundationMeme24 | lib/meme-learning.mjs | const deferred=
%% @code foundationMeme24 | index.js | const memeLearningScript=
%% @code foundationMeme24 | lib/meme-learning.mjs | export async function recordSelectedMemeTitle
%% @code foundationMeme24 | index.js | const markLifeEpisodeSelected=

  foundationSelf24["显式跨类别本地召回：私密自述"]
  foundationPolicy24 --> foundationSelf24
%% @code foundationSelf24 | lib/long-term-memory.mjs | selfRecallMemories

  revisitTurn25["跨轮原任务：主人/好友私信或 Life；一次可选公开缺口；旧观察优先"]
  memory -.-> revisitTurn25
  revisitTurn25 -.->|仅合法缺口| read
%% @code revisitTurn25 | lib/video-moment-followup.mjs | export async function runContextualVideoRevisit

  ownerDmAI26["已确认主人任务 → AI 短摘要 → 同账号/原在线 Session 复核；失败不写回"]
  read -.-> ownerDmAI26
%% @code ownerDmAI26 | lib/owner-dm-agent.mjs | const stillAllowed=
%% @code ownerDmAI26 | lib/main-session-bridge.mjs | const ownerDmWriteReady=

%% dev.27：公开显式回忆及视觉入口观察；本地路径有界保留、重启重新核验，不备份、不产生模型调用。

  unifiedPublicRead27["跨场景按需公开回忆：只读既有观察，非新经历；精确新观察契机按原ID回读"]
  memory -.-> unifiedPublicRead27
%% @code unifiedPublicRead27 | lib/memory-retriever.mjs | const readPublicVisualDetail=
%% dev.27: 主人/好友公开评论主动回忆复用原检索器，主人历史评论原文仍单独查成功回执；主人及好友私信可在原按需回忆预算内展开已提供的同账号清晰公开视觉经历（可选准确毫秒范围，最多2条有界描述，读取及送出前复核），后台 Life 的原单次深层回忆支持时间范围。原创视频评论仅在公开关联完整交付模型时记录真实召回；主人/好友评论按实际交付记录来源。沿用原权限、模型路由、回合及外发门禁，不开放评论补看、不扩大私密权限、不新增观察或持久关系。非视觉通用即时联想、反思通用主动工具、社会场景完整分页与全部自动上下文观察仍待统一。

  textBridge27["主 Session：公开文字或视觉候选 → AI 自愿提议 → 活体核验"]
  unifiedPublicRead27 -.-> textBridge27
%% @code textBridge27 | lib/memory-retriever.mjs | const confirmPublicAssociation=
  visualAi27["Session、私信、公开评论主动回忆：真实公开画面候选 → AI 确认才可回放"]
  textBridge27 -.-> visualAi27
%% @code visualAi27 | lib/memory-retriever.mjs | const offerVisualAssociation=
  socialVisualAi27["社交原模型续答：逐互动候选、实际交付、一次确认"]
  visualAi27 -.-> socialVisualAi27
  lifeAiPairs27["Life 与原创评论｜真实交付候选对、原模型可选确认"]
  visualAi27 -.-> lifeAiPairs27
%% @code lifeAiPairs27 | lib/memory-retriever.mjs | export function offerDeliveredLifeAssociation(
%% @code socialVisualAi27 | lib/social-context-assembler.mjs | offerAssociation=delivered=>
  reflectDetail27["本批反思可选一次公开深层读取；历史证据变化拒绝写入"]
  unifiedPublicRead27 -.-> reflectDetail27
%% @code reflectDetail27 | lib/life-reflection.mjs | const detailOffers=
  ownerPage27["主人私信同轮续页：原范围、宿主游标及原回合预算"]
  unifiedPublicRead27 -.-> ownerPage27
%% @code ownerPage27 | lib/owner-dm-agent.mjs | const page=step.detailNext
%% dev.27: 显式主 Session 普通回忆优先在余量内沿已有公开持久关系；无可用关系时，词法及已启用的原语义检索只提供同账号清晰、不同公开评论/交流经历的候选。两段实际交付且本主人轮次内由当前模型自愿提交关系类型、连续原文及简短理由才记录临时联想；同轮一次候选、5分钟内一次确认，重新核验账号代际及活体原文，不保存引文或理由，不自动固化；不调用独立联想模型，确认可能产生原会话工具续答。旧文字即时凭据仅兼容核验，主 Session 与主人私信的公开视觉回忆也仅提供候选：两段不同 BV 的真实画面实际交付后，模型可自愿确认五类关系及原文；原活体、账号代际和遗忘核验通过才记录 visual-ai-v1 临时路径。主 Session 复用原轮次凭据，主人私信在原四步预算内的正常模型续答中可一次提交；不另调用联想模型，不保存引文/理由，不自动固化。好友私信与主人/好友公开评论的主动视觉回忆也使用同一 AI 候选核验：仅在实际送入原模型续答的公开证据完整时，按当前互动发放一次5分钟凭据；批量模型结果逐 item id 隔离，未确认、失效或引文不符不生成路径。普通按需批处理的公开回忆观察移至实际模型交付前；不新增模型调用或外发权限。后台 Life 与两条原创评论链路现复用实际交付的公开视觉候选；最多3条已有观察可组成3对，原模型最终决定可选确认一次，容量已满也不阻断已有候选，原总回忆容量不变；记录候选、未提议、拒绝及确认诊断。其他自动上下文仍待统一。主人私信支持同轮已提供经历的深层继续读取：每页最多2条，宿主管理签名游标及原时间范围，仍受原回合预算；好友/评论尚无续页。公开反思最多提供本批3条已有深层附件候选，可自主请求一次读取并增加一次原路由模型续答；无请求仍一次模型调用；本批与历史证据变化均拒绝本轮写入，私密批次不提供该能力。神经回忆场增加人生反思来源；不记录私密回忆或推测模型内部采用。通用非视觉语义联想、其他场景分页及自动上下文观察仍待统一。

%% dev.64：主人独立定向发现默认日常60秒/活跃30秒（原 dev.34 已保存配置保留），仍复用原私信意愿、账号、拒联、预算及回执门禁；不新增候选、记忆或外发权限。

  ownerExplore51["主人分享探索回聊｜原来源与采样/活体核验，模型可沉默；原额度与意愿封装，真实回执才入账"]
  read -.->|原分享真实观察与活体证据| ownerExplore51
  ownerExplore51 -.->|原 Episode，平台确认才投影| socialReceipt
%% @code ownerExplore51 | lib/life-experience-continuity.mjs | export function ownerExplorationCandidate
%% @code ownerExplore51 | lib/life-willingness.mjs | function adoptOwnerExplorationDecision

selfTopic55["同一自生主题 Episode 可换一次主题、休息与恢复｜不增加独立账本"]
registeredEpisodeRead49 -.-> selfTopic55
selfTopic55 -.->|真实入口与换主题分别归属| record
%% @code selfTopic55 | lib/life-opportunities.mjs | const publicTopicAvailable=
attention56["下一安全决策边界协作让行；原 ID、期限、步骤不变"]
menu -.-> attention56
attention56 -.->|重新自主选择，非自动恢复| menu
%% @code attention56 | lib/autonomous-planner.mjs | reason='social-attention-yield'
commentObservation -.-> decisionScope57
menu -.-> decisionScope57
decisionScope57["共同模型提交：社交、主选择、Episode 与待办子循环"]
%% @code decisionScope57 | lib/interaction-batch.mjs | const decisionEffect=
menu -.-> sharedCycle103
sharedCycle103["社交、Episode、反思及 Planner 连续模型与注册读共享驱动；原公开目标延续；入口回执先于续行；原写事务独立"]
sharedCycle103 --> decisionScope57
%% @code sharedCycle103 | lib/life-agent-read-runtime.mjs | export async function runLifeToolCycle

%% dev.64：共享视频视觉模型按格号描述，程序绑定真实采样时间；社交视觉回执分别展示画面/语音与失败原因，未核验不写观看。
%% dev.64：Windows Ollama 端口冲突只读诊断；模型页不启动服务，人工恢复优先官方桌面应用，不终止进程或切换地址。

%% dev.94: selected native CPU provider via scoped host; existing evidence and Life boundaries retained.
%% dev.95: V2 native image acceptance uses the managed runtime; round closure waits for admitted observation exit; Life gates unchanged.

  reflectDetail27 -.->|原反思首轮与深层续步| sharedCycle103

%% dev.135 任务连续性与渐进决策
%% @code mainSessionWorkExecution135 | lib/life-agent-read-runtime.mjs | owner-work-scope-mismatch
mainSessionWorkExecution135["/fishforce 多工具连续执行：内部读取无重复语义审批，外发保留核验，取消即停止"]
%% @code ordinaryProgressiveOutcome135 | lib/long-term-memory.mjs | privateReadClosed
ordinaryProgressiveOutcome135["普通模式阶段拒绝/延期：保留此前成果，不回滚，不换工具绕过"]
mainSessionWorkExecution135 --> episode
ordinaryProgressiveOutcome135 --> episode

%% dev.156: 原运行活动接收本次视觉失败/证据结果；主 Session 与行动树投影脱敏失败原因，原账号限期实际采样与正式图库分离。

%% dev.159: 本地低清/解码共用自然视觉主体提示，独立 DSH 保留精确协议；明确时间补看忽略宿主空候选占位。主 Session 原账号 SQLite 逐次观看回执持有本次已核验图库 ID，手账仅精确关联，不授权选片或写入。

%% dev.160: 主 Session 真实新局部补看复用逐次观看账本及本次图库引用；深层视图按真实时间范围归组。再次观看由 Life 自主选新范围或重看，不改变采样预算。存储预检与取消复用既有离线事务。

%% 2.8.4: 绑定主 Session 的空闲维护独立于 Life 自主选择与记忆写入。
mainCompact284["绑定主 Session｜open/closed queued 逐项精确确认；重放拦截未覆盖范围／空来源及无效来源保留 unknown；完整待整理原始范围及同次来源核验／原事务互斥／Token 与有界记忆结算分离／native 遮蔽汇报核验"]
nativeCompact284["DSH preset 压缩服务｜原生事务、保留尾部和历史证据"]
mainCompact284 --> nativeCompact284
%% @code mainCompact284 | lib/main-session-compaction.mjs | export function createMainSessionCompactor
%% @code mainCompact284 | lib/main-session-source.mjs | async function recoverPending
%% @code mainCompact284 | lib/main-session-source.mjs | async function verifyCompactionHistory
%% @code mainCompact284 | lib/main-session-recovery.mjs | const confirmClosedQueued=
%% @code nativeCompact284 | lib/main-session-compaction.mjs | services.compaction.compactNow

%% dev.10 NET-02：主人确认手动结束限流后降频，仅共享账本私信档位/互动观察；强制冷却、独立通道恢复、预算及历史保留；模型/连接恢复分别原入口，不主动派发。

%% dev.10 停止状态：既有任务生命周期非互斥计数 → projectMasterPause → 管理弹窗/设置内联；不新增调度、授权或全局停止凭据。刷新配置发现关闭时沿用视频取消请求。

%% 2.8.6-dev.13 第六阶段：已核实私信处罚进入原 DM 写权限预检，保留入站观察/历史，技术阻断不重放；现有发送事务门禁不变。配置补齐原注册字段，运行摘要复用原处罚账本。

%% dev.13 第34阶段：官方解析通知只交接未读刷新/会话变化提示；不构成消息正文、真实经历或外发授权，仍经原调度器/账号账本/预算及可信回执。

%% 2.8.6-dev.13：共用宿主文字任务路线、自检参数与独立记忆本进程宿主验证；多图桥接保留输入顺序。Life 单次视觉及固定图自检已优先走宿主；旧整轮视频 Headless 与首次引导依赖仍存在，尚未退役，不改变 Life 自主选择、工具权限及回执。

%% 2.8.6-dev.13：宿主多模态经专用只读 Python 取帧、原预算和分镜校验；固定原图自检人工确认。旧整轮与旧宿主 CLI 仍未退役。

%% dev.13: continuation shortlist at menu only; exact intention lookup retains canonical candidates. Observer detach publishes state; lane-only catch-up has guarded receipt.

%% dev.14 接收就绪及健康投影续批：当前绑定账号核验后真实收帧、官方监听接入，原有效 HTTP 计数写账后即可独立交接对应通道，不等待新私信/业务通知；不伪造提示、未读计数或消息。连接、观察器、账号代际变化废弃旧证明；真实提示、原30分钟起详情一致性核对及读取保护保留。已有共享预算临时暂停后，原浏览器维护入口优先恢复，恢复期间常规 HTTP 不抢先；明确/历史平台拒绝仍仅允许原确认核验。健康卡区分接收、回复开关、当前传输、读保护、历史计数及视觉资源；关闭回复仍保留待核对义务，禁止自动生成/发送。原模型顶层菜单候选列表投影为 choices:[{id}]，明确输出单数 id，内部合法目标及已有只读单元素 ids 兼容不变。无新增自然语言固定行为规则、调用、平台额度、轮询间隔或外发权限；真实宿主、B站、浏览器及模型复验仍待验。releaseReady:false。

  commentInterest14["已核验来评：同模型自主选择公开探索兴趣，非回复承诺"]
  commentInterest14 --> canonical
%% @code commentInterest14 | index.js | const commentInterestCurrent=
  sharedCache14["已选择私信分享：可信本地公开资料接续，非新平台读取"]
  sharedCache14 --> canonical
%% @code sharedCache14 | index.js | const ensureSharedVideoEpisode=

%% dev.16: 原 replay ledger 按语义关联轮次记录 durableOutcomes，retry-single 未决；不提供压缩证明。

%% 2.8.7-dev.4：平台 Life 原视觉回忆在选中 owner-idle/experience-ready 后随原联系事务重验并交付主 Session；旧匿名事件只提供背景；新鲜公开画面入库后经原 experience-ready 保存精确经历散列，在原 Life 决策前核验该经历；选择交流后仅交付原观察，不从旧事件猜测来源。三命名预设每日不限，原冷却、源键、权限不变；无平台仍不注入平台经历。
%% dev.22 后续：local owner contact 是主人主 Session 的私密交流契机，不创建 B站 Episode 或公开经历；宿主 queued 不是 delivered。平台未就绪时只允许 memory-foundation 本地模型与原主人联系事务。
subgraph localOwnerEpisodeBoundary286["本地主人联系边界｜不伪造平台 Episode"]
  localOwnerScopeEpisode286["local owner scope + 显式许可"]
  localOwnerChoiceEpisode286["同一 Planner：owner-idle / owner-silence / skip"]
  localOwnerReceiptEpisode286["原主人联系账本：queued / unknown / partial"]
  localOwnerNoEpisode286["不写 B站公开 Episode／不计 delivered"]
end
localOwnerScopeEpisode286 --> localOwnerChoiceEpisode286 --> localOwnerReceiptEpisode286
localOwnerReceiptEpisode286 --> localOwnerNoEpisode286
%% @code localOwnerScopeEpisode286 | index.js | const localOwnerContactScope=()=>
%% @code localOwnerChoiceEpisode286 | lib/autonomous-planner.mjs | const tickLocalOwnerContact=async
%% @code localOwnerReceiptEpisode286 | lib/main-session-bridge.mjs | const initiateOwnerChatAdmitted = async
%% @code localOwnerNoEpisode286 | lib/main-session-bridge.mjs | const contactScope=()=>

%% dev.23：完成回访不是新 Episode 或第二套 Life；同一 Planner 选择后沿用原回访表达、发送与回执事务。
subgraph unifiedTodoFollowupEpisode286["dev.23｜回访作为既有 Life 机会，不复制 Episode"]
  todoFollowupLifeChoice286["普通 Life Planner｜同一轮选择 followup_todo"]
  todoFollowupExistingAction286["原回访执行器｜精确候选、原请求语境、原渠道事务"]
  todoFollowupNoDuplicate286["不新增 Episode、调度器或回访账本；不选中不改状态"]
end
todoFollowupLifeChoice286 --> todoFollowupExistingAction286
todoFollowupLifeChoice286 -.-> todoFollowupNoDuplicate286
%% @code todoFollowupLifeChoice286 | lib/autonomous-planner.mjs | if(outcome.action==='followup_todo'){
%% @code todoFollowupExistingAction286 | lib/owner-todo-followup.mjs | const tickScoped=async
%% @code todoFollowupNoDuplicate286 | lib/autonomous-planner.mjs | export function createLifeScheduledPulse

%% dev.22 正式续批：已入账 fresh 观察的原 ID 随分享决策与已核验 Episode（含完成观看待办）进入原管理时间线；仅 owner 显式投影并精确读取当前清晰经历，旧记录/缓存/遗忘/不匹配回退，画廊独立。无新增行为候选或权限。
%% @code discussionChoice286 | lib/life-continuation.mjs | if(discussionOffer&&discussionOffer.bvid

%% dev.22：独立字幕/机器转写沿原同次已准入观察 ID 进入原 Episode/分享决策与主人时间线；采样器、官方字幕返回实际 CID，原清晰经历持久化真实采样时刻及文字时间跨度，遗忘不恢复；已知不同 CID 不作时间邻近拼接。ASR 实际 CID 和全部入口实机仍未签认。

%% dev.22：原 ASR 下载的单视频提取器同次 CID 经原转写回执、缓存及 MCP 传递到既有证据；缺失或冲突保留文字而不补造分P来源；不增加下载、读取预算或权限。

%% dev.22：原局部焦点回执保留实际 CID；已知不同分P的全局与局部描述独立保留，不进入同源整合或旧缺口修订。缺失 CID 沿用历史兼容路径；无新增模型、队列、权限。

%% dev.22 视频观察收口：同账号同权限域的 BV/CID 活体观察按真实分P分组；无 CID 的旧观察独立，不以时间相同合并缺口。精确来源详情、候选与神经投影复用原经历及原预算；同 BV/时间的旧模型菜单只提供一项可核验父经历，不新增选P协议。主人批准的手动遗漏私信复核取消固定72小时来信年龄，原单联系人50条快照、二次确认、授权及未知发送冻结不变。

%% dev.22 单条未知私信：主人显式核实原事务及最新单来源平台快照，只结算已核实历史，原事务键不重用；原失败另行通过遗漏复核和 Life 原意愿/权限/预算。历史警告带原时间，与当前平台限制分离。

%% dev.22 主人私信公开工具续行：同次已核验作者投稿可提供新 BV；仅未尝试候选在原读取预算内重复资料核验。真实全局采样锚点复用原局部规划、视觉租约和 CID 回执，异源/未知不声称同分P；无新写入授权。

%% dev.22 主人私信有限写入首批：原统一终止选择、当前来信明确委托及已核验 BV -> 原 Life 接纳/原私信领取 -> 原 MCP 精确一次性提交与真实回执；点赞/指定已有收藏夹/核验作者关注，未知不重试；正文类跨渠道外发尚未接通。
```

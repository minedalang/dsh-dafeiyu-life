# dev.63 · 同一现役角色的本机停机维护

**2.8.8-dev.21**　原工作台新增 processingSource 事件、同题原稿地址和处理回执计量。保留工作台完整索引及所有项目版本，不可只备份当前稿。撤销指定不删除历史。旧记录无需迁移，缺少原件时不代用同名文件。旧版可能拒绝新事件，回退要恢复相同时点的源码与数据快照。页面复用的正文不进入备份。

**2.8.8-dev.20**　索引可有 study.processSelf，课题事件可有 processingPermission、处理步骤、检查条件和作品派生历史。默认无需重写旧资料。沿用同一时点的 local-workbench 整体备份，临时引用和主会话工具观察均不备份。新字段或新工具名可能使 dev.19 拒绝索引或历史。回退先停机保留新版完整副本，使用与目标程序匹配、经核对的升级前一致快照，逐项复核撤权、删除及未决留念。期间有新数据或授权冲突时应保留新版、先停用处理再协调迁移，禁止删字段、手改摘要或直接覆盖新账本。

**2.8.8-dev.19**　同轮中断的未决留念属于 life-opportunities 私域账本，校验摘要随 local-workbench 原索引保存。停机快照必须同一时点保留两者、原账号及代际资料。存在短写锁时沿原停机核查流程处理，不按锁龄删除。独立人生记忆只备份已结算想法，不迁移提议；旧版忽略新字段，可能丢失未结算操作。回退前停机另存当前资料，确认无未决操作、撤权或删除冲突，禁止拼接两个时期的账本或用陈旧快照恢复授权。[恢复协议](2.8.7-workbench.md)。

**2.8.8-dev.18**　原 `meme-memory.sqlite3` 的 `meme_observations.status` 增加 `parked-title`。原编号、来源、时间、正文不变。仅新版会在新来源补证或整理腾位时恢复。降级前停机保留当前完整副本，旧版只见活跃项，不把暂存行改成已处理或强行并回满池。恢复时用同版一致快照，复核最近的授权、撤销和删除，不合并新旧索引。工作台未变更格式，回执与主体引用不跨重启。

**2.8.8-dev.13**　原实例锁及回收保护的观察记录继续用同一文件指纹。只有系统时长时，后来可读的内核启动标识从当次开始记录，不追认先前重启。主锁已有且与当前一致的启动标识优先于相反的旁证。启动标识临时不可读时不降级覆盖。短事务锁、停机和业务恢复顺序不变。

**课题清理恢复（dev.32）**　停机快照须一并保留 local-workbench 中的索引、旧版历程与项目目录。恢复后按索引显示待清理数，重试仅由本机管理操作触发。不要跨版本合并目录。历史备份不随清理改变，降级使用同版停机快照。

**长期分镜与作品**　核心运行区下的 local-workbench 包含明文 JPEG、版本、授权及历史参考，完整停机快照须整目录保留。降级前请备份新版并恢复对应旧版快照。不可单独替换索引或合并身份目录。删除当前分镜不会清除已经制作的备份。

**2.8.7 现行补充**　[自主技能学习的归属、授权与恢复](2.8.7-workbench.md)。自主学习独立于旧稿。主 Session 和各 B站账号单独授权，普通本地独处或主动深入的私人思考可自选课题。主人可在本机建议、引导、暂停。学习、中文百科、B站取材分别默认关闭。独立拟词复用原 Life 额度，下一次独处只选确切词或视频序号。课题和资料不进入对外菜单。索引与私稿不在业务或记忆导出内，完整停机快照含全部历史和授权，切勿公开。

**2.8.8-dev.12 租约交接**　启动阶段的同路径进程互斥保留。启动锁及回收保护旁的 .observed 只保存文件指纹与内核证据，不是恢复权限或业务资料。旧锁无法辨认时，记录后仅在同一文件跨可验证系统重启才接管。短事务锁、停机全域快照、未结迁移及恢复冻结一律不使用此证据绕过。详见[专项审计](../release/2.8.8-dev12-audit.md)。

本入口是显式人工维护，不是 Life 工具、日常业务备份或 HTTP 恢复接口。复用 dev.26 的分盘引擎和原启动、账号复核保护；旧宽泛 CLI 仍不随包分发。日常恢复继续使用现有便携业务/记忆增量修复。

**完整停机快照包含私信、凭据、账号及事务账本、记忆、情绪、模型文件及其他现役数据，未加密。只存受本机 ACL/BitLocker 保护的独立位置，不上传、不分享、不提交 Git。** 包含实际生效核心与外置 V1/V2 分区，不包含整个 DSH 宿主、Ollama 独立模型目录、操作系统或外部平台状态。哈希证明文件一致，不证明数据库无逻辑损坏、不提供签名。原 ACL/所有者、文件时间、硬链接关系和物理断电持久性不在保证范围。

## 使用前

在管理中心核对实际生效核心运行区路径。完全退出 DSH Desktop、Headless 和相关 Node/Python/ffmpeg/模型进程。进程检查保守，其他同名程序也可能阻断；不要绕过。以下在安装插件的目录（含 tools/cold-maintenance.mjs）或对应源码根使用 Node 22+ 和 PowerShell；路径仅示例。备份目标必须尚不存在，与任何现役分区或原核心引导不重叠，并有足够空间。角色已建立且身份 UUID、创建时间有效才允许使用新入口。

```powershell
$root = 'D:\DSH\bili-duty'
$snapshot = 'E:\fish-backups\offline-2026-11-28'
node tools/cold-maintenance.mjs plan-full --root "$root"
node tools/cold-maintenance.mjs backup-full --root "$root" --to "$snapshot" --stopped --confirm CREATE_LOCAL_DSH_SNAPSHOT
node tools/cold-maintenance.mjs verify-full --snapshot "$snapshot"
```

`plan-full` 不写入；`backup-full` 停机核验、按真实布局读取全部分区、逐文件 SHA256、暂存及来源复核成功才发布。`verify-full` 独立验证快照。输出 `activationAllowed:false`：快照本身不能启动，包含禁止启动标记，根和子目录均被启动门禁拒绝。不要删除标记、拷贝/重命名原始分区来绕过；保护不能对抗人为剥离标记、改源码或其他设备独立运行。普通快照完成后可以恢复正常启动，不证明后续历史没有变化。

## Windows 便携记忆回退 / 灾难恢复助手的独立运行器

从管理中心预约的离线恢复助手保持原 `wait-exit`、真实进程检查、维护租约、事务锁、原件保留及安全回滚；不将 DSH 退出按钮当作真实停机证明。Windows 上优先使用标准系统安装目录中实际通过 Node SQLite 内存库、Worker 与脚本可读探针的 `node.exe`，以脱离可能再启动 GUI/守护进程的宿主可执行程序；使用独立 Node 时移除宿主 Electron/Node 预加载环境，原安全回滚启动器一致。若探针未通过则保留原宿主运行路线，其他平台不变。预约/脱敏事件记录 `workerRuntime`，不记录运行器绝对路径及命令行。

这不增加任何进程豁免：原父进程、真实 DSH/Node/Python 等候选仍必须通过原停机门禁，维护租约及切换前复核仍有效。若退出 Go 后有实际 NEXT 等进程，不可直接忽略或结束所有同名程序；只读核对冲突 PID 与父 PID，按真实来源退出相应宿主。§62 本地真实独立 Node 子进程和 Windows 进程夹具通过，实际目标 Windows/Go 待复验。

## 计划维护：在完全停机期间建立一次性封存

仅当打算在保持停机的维护窗口内更换或修理磁盘，且原路径可重建时使用。封存期间 DSH 启动被拒绝，不是日常备份或睡眠。选择 **尚不存在** 的快照路径，或对已创建、与现役逐文件一致的新版快照单独封存。

```powershell
# 二选一；不要对同一目标重复创建
node tools/cold-maintenance.mjs backup-sealed --root "$root" --to "$snapshot" --stopped --confirm CREATE_AND_SEAL_DSH_STATE
node tools/cold-maintenance.mjs seal-full --root "$root" --snapshot "$snapshot" --stopped --confirm SEAL_DSH_COLD_CHECKPOINT
node tools/cold-maintenance.mjs plan-sealed-recovery --root "$root" --snapshot "$snapshot"
```

封存必须与现役完整数据及拓扑一致，原宿主引导旁持久检查点不随核心目录丢失。普通旧快照不能事后追认。若封存失败，先用预检确认是未封存或 preparing，禁止手工删检查点。若所有原分区仍完整且没有开始恢复，解除封存后再启动：

```powershell
node tools/cold-maintenance.mjs release-seal --root "$root" --snapshot "$snapshot" --stopped --confirm RELEASE_DSH_COLD_CHECKPOINT
```

若封存期间原核心/外置记忆/模型分区丢失，保持原宿主引导和检查点及快照，原路径父目录可访问。先预检；仅 `recoverAllowed:true` 时可以恢复缺失分区，所有幸存数据必须逐文件一致：

```powershell
node tools/cold-maintenance.mjs plan-recovery --root "$root" --snapshot "$snapshot"
node tools/cold-maintenance.mjs recover-sealed --root "$root" --snapshot "$snapshot" --stopped --confirm RECOVER_SEALED_DSH_STATE
```

外置分区先发布、核心最后发布；中途失败保持冻结，按原快照重试，已恢复且一致的分区不再覆盖。完成全体复核及原账号复核标记后才解除检查点。封存被消费，不可再用其恢复后续历史。没有检查点、路径改变、幸存数据不同、检查点和快照同时丢失时拒绝激活。不得手工删除检查点或恢复标记。`restore-freeze.json` 由原账号确认流程处理，不是重新授权。

## 同状态修复及回滚

普通快照只允许在当前全部非可重建业务文件和目录与快照一致、身份和拓扑一致时进行 `restore-full`。这是缓存修复，不是任意时间回退。先用 `plan-recovery` 验证其 `nextAction`；没有 `restore-full` 不要执行。准备全量暂存及持久冻结，保留恢复前原目录（`*.pre-restore-<id>`）后按分区替换，全部复核才解除冻结。原件、暂存均不得当作另一角色启动。故障时保持停机；若自动回退不成功或停机证明丢失，重确认停机后执行：

```powershell
node tools/cold-maintenance.mjs restore-full --root "$root" --snapshot "$snapshot" --stopped --confirm RESTORE_FULL_DSH_STATE
node tools/cold-maintenance.mjs rollback-full --root "$root" --stopped --confirm ROLLBACK_FULL_DSH_STATE
```

第二条只适用于仍有未结恢复事务且原件可核验时；不是已完成恢复后的历史撤销按钮。恢复前原件不会自动清理。空间估计不是预留，全部暂存和原件可能占较大空间。恢复/回滚过程再次核验停机，失效时保持冻结，不强行重试。

如仅 V2 模型区丢失，当前业务仍完整，可按 `plan-model-recovery --root ... --snapshot ... --to ...` 和 `recover-models ... --stopped --confirm RECOVER_DSH_MODELS_ONLY` 恢复已知模型文件到全新位置，不导入历史业务或执行程序。无封存且核心/记忆损坏时只能使用 `plan-disaster-rescue --snapshot ... --to ...`、`rescue-disaster ... --stopped --confirm RESCUE_DSH_OFFLINE_ONLY`、`verify-rescue --to ...` 进行隔离救援；不激活。便携包仍使用 portable-backup-rescue.mjs。以上只接受新版有隔离标记的冷快照，旧宽泛 CLI 留在源码供历史维护。

## 历史差异与未结事务（dev.63）

`plan-recovery` 在角色与拓扑可核验时返回 `protectedComparisons`：逐分区分别列出受保护文件、目录的 identical/currentOnly/snapshotOnly/changed 数量。已知可重建缓存按原策略排除。数量不等于可恢复记忆条数，不含正文、文件路径或哈希；读不到或拓扑异常时不保证有报告。`protected-business-different` 时不能 restore-full。

已隔离救援目录可继续只读对照：

```powershell
node tools/cold-maintenance.mjs plan-rescue-merge --to "$rescue"
```

输出仅供核对，已知撤销并集统计不证明全部不可回退事实齐全（complete:false）；不修改现役或救援数据，不激活或生成合并授权。未结事务与封存均阻断原引导及迁移路径的离线写操作；隔离救援及其子路径不作迁移目标。模型重绑定在发布和回退前后复核停机与事务/路由，失去证明时不得自动解除冻结。重新停机后使用原 rollback-full 入口核验并回退。现有门禁不是 OS 全局互斥锁，不能替代实际停机与独占维护。

## 尚未完成

普通历史快照的任意业务覆盖、无法核验遗忘/撤权/真实外发/未知事务后的灾难激活、跨设备迁移与跨设备唯一主体锁未开放。现有保护是同一宿主原路径上的维护协议，不是跨设备排他机制，也不是跨文件系统的物理原子事务。Windows/DSH 真实停机、磁盘异常、权限、PowerShell 安装及 full 验收仍待维护者。先用独立测试副本演练，不对唯一真实数据进行故障注入。

## 派生向量自动迁移（§7.75）

正常升级只需原方式更新并重启。支持 node:sqlite 时，旧有效向量自动无损导入 schema2，不重算 embedding、不改变权威经历。迁移时需要同时容纳旧向量及临时 SQLite 文件和事务额外空间；迁移失败保留原有效旧索引。成功后不再回读旧索引。无 SQLite 且仍为旧格式时维持旧上限10000。普通用户无需执行维护命令。

仅在正常重启仍未完成迁移且需要排查时，先保存可信停机备份、完全退出 DSH，再由维护者在原插件目录执行（`$root` 是原核心数据根目录，不是分盘向量子目录）：

```powershell
node tools/cold-maintenance.mjs migrate-vector-index --root "$root" --stopped --confirm MIGRATE_DERIVED_VECTOR_INDEX
```

此入口复用原停机/角色/恢复事务检查、离线锁和同一生产自动迁移；不调用模型，按实际存储布局选择目录。不支持 SQLite、原文件不安全、未完成迁移或未结恢复任务时报错，不强制切换。旧程序不兼容已切换 schema2，降级不能只换旧代码或手动恢复陈旧向量；须可信备份或按当前权威数据重建派生索引。Windows 实机、物理断电恢复仍待验。

## 现行恢复与数据兼容契约（从开发协作规范迁入）

以下为跨版本已批准的维护/恢复边界，具体流程及真实完成状态以现行代码和开发台账为准。

- 存储兼容仅支持当前已识别协议及安全单向升级，不承诺历史版本降级或逆向转换；不支持/无法识别的数据协议须在业务初始化、写入、调度及外发前拒绝运行，不静默截断、清空或恢复陈旧权威。已支持协议的原可信恢复、停机备份和派生索引从当前权威重建仍保留；不能声称已发布旧代码具有后来新增的检测能力。

- 持久化写入应使用可恢复的原子替换和有界跨进程竞争保护。锁的错误、文件损坏、符号链接或身份不明时应安全拒绝，不为提升测试通过率放宽生产门禁。
- 旧用户数据格式或存储引擎升级应优先提供自动无损迁移、可核验的备用方案及复用同一协议的停机手动修复入口；切换前保留原件及其可用性，切换后不得自动回退至已陈旧的数据副本。验收包含失败、重试、重启、分盘、备份恢复、隐私及遗忘保护，不把手动排查当作普通用户的必需升级步骤。

- 普通业务在线恢复只修改明确选择的安全配置，不更改身份、记忆与授权；同角色人生记忆恢复为明确确认的停机快照回退，替换备份范围并重建派生索引，保留原数据以回滚，不重放历史外发。增量修复仅作为底层专用工具。恢复与数据迁移预约全局互斥，恢复待执行及执行中锁定总开关关闭，待执行可取消，取消后手动开启。经维护者明确批准，显式覆盖式灾难恢复可替换不同 UUID 或已有数据的角色，不要求空白目录；主人核验备份并确认覆盖后，在完全停机及独立事务中恢复备份身份和所选备份范围，不混合两条人生。原目录留作回退，恢复后重新登录及授权复核；保留真实账号归属，未知归属不得猜测或重绑，不自动重放旧外发事务。不得把历史保留的数据库、待办或原始设置宣称为已恢复正常可用。
- 恢复预览应在安全原子依赖内提供字段级选择与具体禁用原因；日志按事件归并，保留安全诊断意义，不以行号冒充正文或伪造时间。

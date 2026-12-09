# 开发者公告维护指南

唯一维护入口：[emergency.json（announcements）](https://github.com/minedalang/dsh-dafeiyu-life/blob/announcements/emergency.json)。仅支持已安装 OPS-01 代码、且插件设置页能加载的用户。公告只在 DSH → 设置 → 大肥鱼展示，默认折叠，不在管理中心、独立恢复/迁移等待页、聊天或系统通知中展示。正常设置、总开关关闭、首次使用、共享占用及恢复/迁移期间的原生设置页共用 Host 只读投影；无有效公告不显示区域。

## 首次建立独立公告分支（维护者操作一次）

先在源码 checkout 应用本轮补丁并提交，再准备独立工作树。不在当前 dev/main checkout 执行 `git switch --orphan`，避免误删工作区中的源码。先 `git fetch origin`，如果远端已有 `announcements` 分支，直接维护原分支，不要重建或强推。以下示例目录应尚不存在：

```powershell
.\scripts\init-announcements-branch.ps1 -Path ..\dsh-announcements
node scripts/validate-announcements.mjs ..\dsh-announcements\emergency.json
git -C ..\dsh-announcements add -- emergency.json README.md examples
git -C ..\dsh-announcements commit -m "docs: initialize developer announcements"
git -C ..\dsh-announcements push -u origin announcements
```

脚本仅准备孤立工作树和文件，不提交或推送；默认种子为源码中的 `docs/announcements/emergency.json`，初始为空。推送前复核其内容；若旧源已有有效公告，请人工迁入需要延续的记录。分支根目录为 `emergency.json`、`README.md`、`examples/lifecycle.json`。示例文件不会被客户端读取。后续只修改公告分支，无需将它合并入源码。先确认远端 Raw 地址可读，再部署新版插件。孤立分支不包含源码发布工作流。

**兼容边界**：已部署上一轮 OPS-01 的客户端仍读取 `main:docs/announcements/emergency.json`，新版只读 `announcements:emergency.json`，不回退旧源。过渡期若需照顾旧客户端，须另行维护/撤销旧源的相应记录，避免旧公告持续出现。源码目录中的 JSON 是初始化种子/旧源兼容文件，不是新版线上事实源。

## 发布、更新、撤销

在 GitHub 切换到 `announcements` 分支编辑根目录 `emergency.json`，提交 UTF-8 JSON。以下是**测试示例，不是现行公告**；默认文件为空。真实公告须使用已核验的故障信息、适用版本及升级指南。

```json
{
  "schema": 1,
  "notices": [
    {
      "id": "upgrade-example",
      "severity": "urgent",
      "title": "部分用户无法自动更新的说明",
      "body": "请保存工作并完全退出 DSH（包括托盘）。\n选择与实际 Profile 对应的升级命令，完成后重启。",
      "affectedVersions": { "eq": "2.8.6-dev.7" },
      "detailUrl": "https://github.com/minedalang/dsh-dafeiyu-life/blob/main/docs/release/2.8.5-user-upgrade-guide.md"
    }
  ]
}
```

- `schema` 必须为 `1`；`notices` 是数组。每条 `id` 唯一，`title`、`body` 非空，`severity` 为 `info` / `warning` / `urgent`，仅用于标题标识，不产生主动通知。
- `affectedVersions` 可省略（所有支持本功能的版本）。`eq` 精确，`lt` 小于，`lte` 小于等于，`gt` 大于，`gte` 大于等于；同时存在的条件均须满足。支持本项目三段数字及点分隔预发布版本（例如 `2.8.6-dev.7`），正式版高于同版本预发布。比较 Host 启动时载入的版本，不比较磁盘上刚安装的新包。
- **永久公告**：不填写 `expiresAt`，只要记录仍在公告文件且匹配当前版本，就持续有效，删除记录即可撤销。
- **临时公告**：填写 `expiresAt` 为统一绝对截止时间。例如 `publishedAt: "2026-12-03T18:00:00+08:00"`、`expiresAt: "2026-12-10T18:00:00+08:00"` 表示北京时间 12 月 10 日 18 时截止（示例七天）；不是从每个用户首次打开起计时。`publishedAt` 仅记录发布时间，不作为预约发布门禁；建议两者都使用明确时区的 ISO 8601。到期条件为当前时间大于或等于截止，Host 在读取时过滤，客户端在设置页可见时安排最近一次到期的本地计时器，无需等待网络刷新；隐藏/卸载清理，重新可见时立即重算。系统时钟及浏览器定时器节流可能影响精度。
- 永久、临时公告可并存，每条独立匹配版本，参见 `examples/lifecycle.json`（示例勿直接发布）。`detailUrl` 可省略，仅允许本项目 GitHub HTTPS 仓库内链接，点击才打开。
- 正文支持 `\n` 换行、选中文本手动复制（不提供独立复制按钮）。紧急、提醒、普通通知按级别采用独立卡片，紧急公告默认展开。不解析 HTML/Markdown，不提供自动执行命令、下载安装、修改配置或模型调用的能力。升级命令须在现有升级指南核验；用户自己复制所需命令后在终端执行。
- 更新公告可修改现有记录，撤销一条可移除对应对象；撤销全部提交 `{"schema":1,"notices":[]}`。无需重新发布 npm 包。GitHub 缓存和客户端刷新意味着不是即时推送；旧版未实现读取或整个插件无法加载时仍依赖 README、Release、Issues 与现有升级指南。

## 网络与验收

Host 只在设置页请求时获取固定公告源，拒绝重定向，不发送 Cookie、Token、账号、记忆、版本或设备标识；服务端仍能看到普通连接元数据（如来源 IP）。GitHub Raw 为主源，明确手动刷新增加无身份信息的时间查询参数以避开 URL 缓存；收到当前版本全部已到期时（包括自动检查），再通过同仓库同分支的 GitHub Contents API 校验。官方 API 成功取得快照后，本次进程后续检查继续使用该官方路径，暂不可用则保留原快照，避免旧 Raw 覆盖已经纠正的截止时间。主源网络、超时或 HTTP 失败时尝试该 API；两者均不可达且本次进程没有官方有效快照时，才尝试固定 jsDelivr CDN 的同一分支文件。每个请求最多 6 秒，最多三个顺序尝试；每个响应最多 64 KiB，共用在途请求、内存缓存和 10 分钟自动请求间隔。页面打开、再次可见时检查（Host 缓存期内可复用），可见时每 10 分钟检查；有公告时可手动立即刷新；无适用公告时保留轻量「检查公告」入口，点击绕过 Host 10 分钟缓存（仍合并在途请求），按需显示实际检查结果，关闭/隐藏页面停止客户端刷新。Host 停止时取消远程请求。仅有临时公告时额外安排可见页到期计时，不增加后台常驻任务。

网络或文档异常保留本进程最近有效记录，显示缓存说明和最后更新时间；若无可显示的有效记录则隐藏公告卡片（接口 `state: unknown` 或 `stale`，不是宣称无公告）。仅主动检查后显示脱敏状态：本地接口不可用、网络/超时、HTTP 状态、读取或格式错误、运行版本不匹配、公告均到期或确实为空。Host GET 接口附带本地诊断 `diagnostics`（加载版本、最近尝试时间、最近有效文档记录数、匹配版本数、过期数、失败类别），不返回原始异常、远端响应正文或凭据，也不向公告源提交这些字段。仍只在原生设置页展示。重启没有跨进程缓存。维护期不写资料目录。

实机验收：在具备本功能的 DSH 打开设置 → 大肥鱼，验证测试公告显示、键盘展开/折叠、正文复制/手选、链接、浅深色及窄屏；关闭总开关仍可查看，切走设置页停止刷新；发布空数组后刷新或重新等待缓存到期，卡片消失但仍可主动检查。测试先缓存空数组再发布适用公告，点击检查应立即尝试从固定源获取；如未显示，依据检查结果区分网络、版本、过期及旧客户端/Host 不一致。独立管理中心、独立恢复等待页和聊天不得展示。网络不可达时不影响原功能；旧版本和无法加载的插件仍使用已有备用渠道。测试后撤销示例。Windows/DSH 和真实 GitHub announcements 源待维护者验收。临时公告可设置未来一两分钟截止，断网后保持设置页打开，确认到期自动隐藏而永久公告仍存在；重新打开页面亦不得展示已过期记录。

## 提交前离线校验（在源码工作树执行）

```powershell
node scripts/validate-announcements.mjs ..\dsh-announcements\emergency.json
```

该工具复用 Host 实际 UTF-8/JSON/schema、版本范围、日期、链接、重复 ID 和 64 KiB 检查；非零退出表示不应发布。校验成功不代表公告内容真实、版本选对或时钟正确，仍需人工预览。

## 历史多源分发调查（国内专用镜像未部署）

维护者要求进一步调查免费且中国大陆普通网络稳定的公告渠道，不要求用户配置代理。优先评估 AtomGit 公开公告专用仓库：其官方 [Raw API](https://atomgit-api-doc.atomgit.com/1.repositories/35.get_raw_file.html) 明确支持匿名读取和 ref 参数；Gitee [API 文档](https://gitee.com/api/v5/swagger) 为另一国内候选；两者实际匿名请求、限频、国内各运营商连通性及同步延迟尚未实测通过。jsDelivr [分支缓存说明](https://www.jsdelivr.com/documentation) 有 12 小时缓存及清理 API，只适合作补充，不保证大陆连通性或即时撤销。腾讯云 [EdgeOne Pages](https://edgeone.cloud.tencent.com/pages/document/162936949996421120) 有免费用量套餐，但国内可用区自定义域名需备案；不作为零成本无条件承诺。当前环境无法验证国内网络，试读候选 API 未取得有效响应；不将其添加为已部署生产地址。

拟保留 GitHub 唯一维护入口，自动同步仅公开公告，镜像写入密钥仅置维护端，不进入客户端；多源文档真实性、版本/撤销防回退、最近有效本地缓存及失败状态需设计并验收。不得向分发源发送用户标识、凭据、版本或记忆；不改变公告纯文本/手动操作边界。镜像仓库尚未创建或授权，签名及发布协议尚待确认。保持现有生产读取不变。

## 历史正式版收口决定（下述多路径续批已更新客户端）

此前复查 GitHub Raw 的实际公告文档可由外部查询环境读取，jsDelivr 候选 `https://cdn.jsdelivr.net/gh/minedalang/dsh-dafeiyu-life@announcements/emergency.json` 未取得可验证文档。无法由此证明中国大陆网络可达性，AtomGit/Gitee 仍未部署验证。维护者批准无可靠免费备用源时不拖延本版；因此不增加未核验镜像、跨进程旧缓存、代理要求或信任协议。网络失败提示明确公告不影响插件/迁移/独立更新，用户可稍后重试，或使用 DSHMarket、项目社区及发行说明获取停机升级指引。公告不是更新的必要条件。


## 当前多路径读取续批

维护者截图中同一测试公告的截止时间为 2026-12-10T17:22:18.161+08:00，外部查询取得的旧 Raw 副本仍为 2026-12-04T17:22:18.161+08:00。当前加载版本 dev.13 匹配该版本范围。外部查询本身也可能缓存，不能据此断定真实用户命中的 CDN 节点或当前 GitHub 版本。手动检查绕过 URL 缓存并复验已过期文档，成功的官方 API 快照（包括空数组撤回）取代 Raw，而不合并多源记录；复验失败显示源记录截止和核对时间，保留原绝对到期规则。

国内网络降级：固定 jsDelivr URL 与唯一维护分支相同，缓存分支可能滞后（上游说明为 12 小时），只显示仍未到期的临时记录，明确标为备用缓存，不能证明最新公告或撤回；本次运行已经取得官方快照时，不用 CDN 覆盖它。不改公告源信任协议、不发凭据，不恢复旧 main 源。当前环境未取得 CDN 的真实公告响应，也未完成中国大陆多运营商验证；此项为已接线的尽力备用路径，不承诺大陆必达或即时撤回。维护者无需另发一份公告；真正稳定的大陆发布镜像仍待部署和实测。

## dev.14 AtomGit 专用镜像部署检查点（尚待线上验收）

已创建公开镜像 `qq_43337593/dsh-dafeiyu-announcements`，`announcements` 分支仅有 README。唯一编辑入口仍为 GitHub `announcements:emergency.json`；不得使用源码中的空种子覆盖线上有效公告。镜像只同步根目录 `emergency.json`，保留镜像其他文件，不强推、不复制整个 GitHub 仓库。

1. 在 AtomGit 个人设置 → 安全设置 → 个人访问令牌创建仅供镜像写入使用的凭据，选择能推送该仓库的最小权限；不要将令牌写入代码或发到聊天。
2. 在 GitHub 主仓库 Settings → Secrets and variables → Actions → New repository secret 添加 `ATOMGIT_ANNOUNCEMENTS_TOKEN`。
3. 将 `.github/workflows/sync-announcements-atomgit.yml` 和 `scripts/sync-announcements-mirror.sh` 连同现有校验器、Host 模块提交到 GitHub 默认分支（不是公告分支）。在 Actions → Sync developer announcements to AtomGit → Run workflow 选择默认分支执行。工作流以当前 GitHub 公告分支为事实源，校验后提交镜像，只允许普通快进推送；匿名 Raw API 字节一致才报告成功。定时每 10 分钟尝试，GitHub 调度可能延迟，不保证即时同步；紧急撤回可手动触发。工作流不发布插件。
4. 检查 [国内 Raw](https://api.atomgit.com/api/v5/repos/qq_43337593/dsh-dafeiyu-announcements/raw/emergency.json?ref=announcements) 与 [官方 Raw](https://raw.githubusercontent.com/minedalang/dsh-dafeiyu-life/announcements/emergency.json) 内容一致；再用国内普通网络验证。

历史候选接线顺序：GitHub Raw → GitHub API → AtomGit → jsDelivr（已由下述 dev.14 并行读取续批取代）。沿用现有临时公告备用信任边界，AtomGit 仅显示仍有效且设绝对截止的临时公告，官方成功快照（含空撤回）不被备用覆盖；本进程已读取 AtomGit 后不再降级到可能更旧的 CDN。手动刷新可检查各渠道状态，未尝试并不表示失败；所有源仍匿名、固定地址、64 KiB/6 秒单次限制、10 分钟缓存。最坏四次顺序尝试约 24 秒，公告不阻塞其他插件功能。现阶段未承诺国内首选、永久公告镜像、跨进程防回退及及时撤回；待真实同步与读取验证、发布版本/真实性协议确认后再改变官方优先规则。架构接线未变，releaseReady:false。


## dev.14 国内源并行读取续批

维护者已配置同步 Token，暂不能 push，明确要求先将国内源写入开发版。Host 在未取得本进程官方快照时，先发起 AtomGit 匿名 Raw 请求，再立即并行发起 GitHub Raw；官方读取成功（包括空数组）仍优先，取消未完成的国内请求。官方 Raw 网络/HTTP/超时失败时按原逻辑检查 GitHub API，两条官方路径均发生允许降级的失败时，采用已完成或仍在途的 AtomGit 结果；仅在无官方快照、无已采用的 AtomGit 快照且国内请求失败时再尝试 CDN。AtomGit 与 CDN 仍只提供未到期的临时公告，不将镜像宣称为已核验的最新源。保持官方 API 粘性、到期复验、10 分钟缓存、单请求 6 秒/64 KiB、固定匿名 URL 及设置页生命周期；冷启动全渠道失败的网络超时预算约由 24 秒降至 18 秒，国内镜像有效而官方网络不可达时约 12 秒。无后台任务；停止时取消所有在途请求。
国内源尚未首次同步，404/无效文档不阻断 GitHub；正式国内唯一首选、永久公告镜像、跨进程防回退与真实同步/国内网络验收仍未完成。同步部署包与插件补丁分离，待维护者可 push 后再上线。


## dev.14 公告变更事件同步（维护者已确认方向）

维护者已报告 main 手动同步成功，但定时同步及独立 schedule-test 未触发。事件驱动方案将 `main:.github/workflows/sync-announcements-atomgit.yml` 改为可复用 workflow，保留定时与手动触发；`announcements:.github/workflows/sync-on-announcement-change.yml` 仅监听该分支 `emergency.json` 的 push，并调用 main 的工作流。先部署 main，再部署 announcements，使用同一个已有 Actions Secret；不复制校验器或业务脚本到公告分支。main 固定 checkout，统一并发组，运行时重新读取当前公告分支，而不是复用旧触发提交内容。仅同步合法 JSON，撤回用空 notices 数组，不删除文件，不强推、不改镜像 README。GitHub 网页提交或普通 git push 会触发；纯本地 commit 不会触发，由默认 GITHUB_TOKEN 发起的 push 通常不会触发新工作流。

本轮提供两份独立部署 YAML 和离线验证，未向远端部署；真实 Push 触发、定时恢复、撤回同步及国内匿名读取待验收。原客户端官方快照优先、备用仅临时公告的规则不变，跨进程防回退/永久公告镜像仍待协议评审。


## dev.14 自适应限流与顺序读取（替代并行读取）

维护者实测 AtomGit 匿名 Raw 返回 429（p_repoRobot 共享服务账号），GitHub Push 同步触发成功、匿名验证尚未通过。本批只改客户端读源，不改两分支同步工作流。GitHub 健康时优先原官方 Raw（已经使用 API 校正时保持 API 粘性），成功即停止，不常态请求 AtomGit。一般网络/HTTP 失败按官方备用、AtomGit、CDN 降级；GitHub 首路明确限流时，在可接受临时镜像的条件下优先尝试 AtomGit，再考虑另一官方路。429、带限流头的 403、成功响应剩余额度为零触发按渠道冷却；无服务端期限至少 10/20/40/60 分钟退避，有 Retry-After（秒或日期）及 x-ratelimit-reset 时不早于其期限，手动刷新也不绕过。GitHub 限流/剩余额度≤5 或≤10% 时进入压力观察窗口，压力结束或冷却结束后再观察一小时（按最后信号计算）；两路可用时随机首路，官方复核不得连续被镜像推迟；AtomGit 独立限流不改变健康 GitHub 优先。镜像只能提供尚无官方快照时未到期的临时记录；已获官方快照（包括空撤回）不能被镜像覆盖。镜像与官方快照完整一致时可延后一次官方核验，但仍显示旧缓存及原核验时间；不一致仍须官方核验，若官方两路冷却则保留原快照。限流、冷却跳过及尝试顺序仅向本地管理者展示，不泄露响应原文。保留原 10 分钟缓存、每源 6 秒/64 KiB、页面可见性及单飞。顺序最坏四次 24 秒，无额外后台任务。冷却及撤回保护仅限当前进程，不宣称跨重启防回退、全球共享限额或真实国内 Raw 可用性已解决。


## dev.14 定时同步实际调度观察（2026-12-09）

维护者截图显示同步 workflow 与独立 Schedule Test 都有成功 Scheduled 记录，均在 03:43 左右触发，下一次分别为 12:24、12:20；已执行的 job 仅约17秒、8秒。维护者报告实际 cron 为 `3,13,23,33,43,53 * * * *`，表达式有效，每小时这六个分钟计划运行（UTC），但不是保证六次实际派发。GitHub 官方 [schedule 文档](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) 明确允许高负载时延迟，负载足够高时可能丢弃部分排队任务。两个独立工作流同时出现数小时空档，不能由 AtomGit 同步脚本的17秒运行时间解释；尚无 GitHub 内部派发证据，不能确定每个缺失任务的具体原因。

本轮不覆盖维护者线上已调整的 cron 或两分支配置，不新增自动触发器或凭据。正常公告变更优先确认已部署的公告分支 push 事件链实际成功；紧急发布、撤回应在 GitHub Actions 手动 Run workflow，并核对匿名镜像实际字节。已认证的维护者也可在本机执行 `gh workflow run sync-announcements-atomgit.yml --repo minedalang/dsh-dafeiyu-life --ref main`；不要将凭据交给插件。仅当有明确的严格周期需求时再评估独立外部调度器调用 workflow_dispatch（仍依赖 GitHub runner，不保证准点），需另行确认权限、预算、监控和运行环境。原 scheduled workflow 作为尽力补偿，不作为及时撤回的唯一依据。未部署任何远端变更。

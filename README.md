# 🐟 大肥鱼 · DSH 生活系统

> **坚持鱼的自由发展。** 鱼鱼陪你聊天、做事，也会在获准的 B站生活中探索、交友、形成兴趣。她可以接受建议、拒绝、延期或休息。

> **最近正式版：2.8.5（本源码发行目标，渠道实际上线以发布结果为准）。** [版本说明](docs/release/RELEASE_NOTES_v2.8.5.md) · [升级指南](docs/release/2.8.5-user-upgrade-guide.md)。

> **⚠️ 2.8.4 Market 更新失败？** 完全退出 DSH（含托盘、Web 服务和其他共享实例），按实际 Profile 执行一条命令：
> - Desktop：`dsh plugin --profile desktop add dsh-dafeiyu-life@latest`
> - Web：`dsh plugin --profile web add dsh-dafeiyu-life@latest`
> 重启核对版本，无需删资料或锁。[升级指南](docs/release/2.8.5-user-upgrade-guide.md)

🎉 **已收录 [DSHMarket 插件市场](https://dshmarket.com/zh/)**。在 `dshmarket` 搜索 **`dsh-dafeiyu-life`**（大肥鱼 · DSH 生活系统）即可找到本项目。市场版本以实际索引为准。

[![npm 版本](https://img.shields.io/npm/v/dsh-dafeiyu-life?label=npm)](https://www.npmjs.com/package/dsh-dafeiyu-life) [![npm 月下载](https://img.shields.io/npm/dm/dsh-dafeiyu-life)](https://www.npmjs.com/package/dsh-dafeiyu-life) [![npm 年下载](https://img.shields.io/npm/dy/dsh-dafeiyu-life)](https://www.npmjs.com/package/dsh-dafeiyu-life)

[✨ 特色功能](#-鱼鱼能做什么) · [🆕 2.8.5 Hotfix](#-285-hotfix插件更新与共享锁修复) · [📚 近期版本新功能](docs/近期版本新功能.md) · [🚀 开始使用](#-开始使用) · [🌊 自主成长体系](#-一条鱼慢慢长成自己的样子) · [🧩 桌宠开放平台](#-桌宠开放平台开发中) · [🌱 未来规划](#-未来规划让生活更有故事) · [完整更新记录（开发者）](CHANGELOG.md) · [反馈建议](https://github.com/minedalang/dsh-dafeiyu-life/issues)

大肥鱼是 **DeepSeek Harness（DSH）** 的开源 AI 角色生活插件。意愿、情绪和成长是 AI 角色机制，不宣称真实意识；示例为可能体验，不是固定回复模板。

## ✨ 鱼鱼能做什么

鱼鱼陪你聊天，也在获准范围内探索 B站、认识作品和朋友，形成自己的兴趣、记忆与生活节奏。

| 特色功能 | 日常体验 |
|---|---|
| 🐟 **一个 Life，自主生活** | 自己挑选感兴趣的作品，搜索、探索、继续或休息；可以接受你的建议，也可以拒绝、延期或只做一部分。 |
| 🎬 **看视频、分享作品** | 可以看评论、字幕和画面，发现喜欢的视频并在获准时与你或朋友分享。 |
| 💬 **聊天与交友** | 与主人、白名单朋友和其他获准交流的用户私信、评论；认识不同的人，知道什么时候接话、等待或结束话题。 |
| 🧠 **会记忆，也会遗忘** | 记住重要的事，也会慢慢遗忘。聊天时可以想起过去的经历，不需要你记住每个视频编号。 |
| 🌱 **兴趣、情绪和性格成长** | 真实经历可能改变鱼鱼的喜好、人物关系和表达方式。 |
| 🌳 **看得见的生活** | 在管理中心看鱼鱼正在做和想做的事、情绪舞台、生活时间线、生活手账、行为树与三维神经回忆场。 |
| 🗣️ **主 Session 陪伴与协作** | 在 DSH 会话里继续和同一条鱼聊天、回忆、做事。 |
| 🔒 **生活节奏、权限和备份** | 自主生活、交流范围和可选能力都可以调整；授权可撤销，重要资料可备份。 |

## 🆕 2.8.5 Hotfix：插件更新与共享锁修复

- **正常卸载后可以重新启用**：旧实例完成主要停机清理后释放自己的共享锁，不再因同一宿主中的正常重载持续占锁。
- **原有资料保护继续有效**：不同运行实例仍不能同时使用同一份资料；停止失败时请完全退出 DSH 再重启，不手动删锁。
- **2.8.4 用户优先停机升级**：旧版无法使用新释放机制；遇到 Market 更新失败按顶部 npm 命令操作。
- **原来的鱼鱼仍是她自己**：统一 Life Agent、自然交流、深浅记忆、分盘资料、原授权及主 Session 自动长度管理等保持不变。

真实 Desktop 同进程禁用、重新启用已验证；跨版本 Market 热更新及旧版升级的实机结果见 [发布清单](docs/release/2.8.5-release-checklist.md)。本次不提前实施记忆重构。

[2.8.5 版本说明](docs/release/RELEASE_NOTES_v2.8.5.md) · [升级指南](docs/release/2.8.5-user-upgrade-guide.md) · [此前版本亮点和原配图](docs/近期版本新功能.md)。

## 💬 主 Session：直接聊天，也能一起做事

在 DSH 主 Session（主会话）直接和鱼鱼聊天，**不需要任何命令前缀**；已有自动提示时无需手工粘贴额外说明。支持原生扩展的会话列表可显示已绑定角色的原有缩略图。她可以说「我想先休息，暂时不重发这张图」「今天暂时不继续补看」，也可以选择不把私下聊天带到公开评论里。

复杂任务可以先查公开资料，再决定是否读取私人素材或对外发布；如果之后不想继续，已经真实完成的成果仍保留。

必须执行明确任务时，可在真实绑定的主 Session 使用 `/fishforce 再发一下刚刚那张图片`。此时不再单独决定是否接受、拒绝或延期，但不是万能授权：仍受当前任务、账号、隐私和平台权限限制，主人可取消。B站私信、评论、动态里的 `/fishforce` 只是普通文字。主人也可私下询问已授权资料及不含敏感信息的运行情况。

目前适合先尝试小任务；长期学习和创作留待规划中的 2.9.x 自由工作台。[交互与工具能力](docs/interaction-tools.md) · [Life 架构可视化图](docs/architecture/life-system-current-view.md)。在「鱼鱼正在做」查看观察回放，在「鱼的记忆」查看深浅记忆。

### 暂停自主生活后还能聊天吗？

可以。「自主生活」暂停后台探索、计划和主动联系，不关闭主 Session 或已授权的主人私信回复。总开关、互动回复和账号权限仍分别生效；依赖后台的补看和待办可能暂停。只想暂时不看画面，可单独关闭「视频感知」。

## 🎥 视频感知与模型选择

**先看全貌，再看细节**。鱼鱼自主挑选视频，一次决定看不看，也可以自己决定看几段。看过哪些画面，有时间和记录可查。可以按设备和需要选轻量、均衡或详查；视频视觉与转写均为可选能力，不自动授予社交权限。

设置位置：快速设置 → 配置视频感知与语音。关闭「视频感知」暂停新画面观察，不影响字幕、语音、已有记忆和社交图片；已开始的推理可能收尾。

**补看提示网络地址校验未通过？** 使用 Clash 等代理的 TUN/Fake-IP 模式时可能遇到此问题。可暂时关闭虚拟网卡后重试，或检查视频 CDN 的真实 IP 解析；不要关闭安全校验。[视频补看网络排查](docs/release/2.8.3-user-upgrade-guide.md#视频补看网络排查)。

## 🚀 开始使用

### 1. 已经用过大肥鱼？这样升级

**2.8.4 及更早版本用户注意：** 首次升级到 2.8.5 请按 [专项升级指南](docs/release/2.8.5-user-upgrade-guide.md) 完全停机升级，正式包可用后再安装，不依赖旧版热更新结果。

2.8.0、2.8.1、2.8.2 等老用户无需重新养一条鱼。升级不会自动重置原有角色、记忆、设置或授权。**先备份，再升级，完全退出并重启 DSH Desktop**。不要删除旧目录；从设置 → 大肥鱼 → 管理中心打开，检查原有模型、登录、权限和新增的本地语义回忆是否就绪。已有登录无需重扫；首次绑定或更换账号仍须按提示重启。同账号续登通常无需重启，但仍需确认登录状态。

[2.8.3 使用与升级指南](docs/release/2.8.3-user-upgrade-guide.md) · [安装网络排查](docs/release/2.8.3-user-upgrade-guide.md#安装网络排查)。不同渠道可能同步时间不同，请以 GitHub Release、npm 和 DSHMarket 的实际版本为准。

### 2. 第一次安装

在 **DSH Desktop → 插件管理 / 插件市场** 搜索 `dsh-dafeiyu-life` 并安装。Web 用户可在已关闭 Web 宿主时使用 `dsh plugin --profile web add dsh-dafeiyu-life`；Desktop 优先使用宿主自身的插件管理。

安装后完全退出并重启 DSH，进入设置 → 大肥鱼 → 管理中心。已有浏览器访问权限可直接打开；首次自动尝试 DSH 官方授权，失败再使用「浏览器授权与故障恢复」备用配对。

### 3. 跟着快速设置完成配置

1. 打开 **管理中心 → 🚀 快速设置**，安装主运行依赖，按需登录 B站并按提示重启确认；不使用 B站也可以使用本地角色和记忆。
2. 按引导选择一次默认模型，准备并验证后台文字连接，保存后继续绑定主 Session（新装默认启用 AI 检索）。安装必需的本地语义回忆，插件自动准备运行环境，不需要另装 Ollama 或 Python 来运行这个回忆模型。
3. 设置生活节奏并保存，按需要逐项授权私信、评论、关注等能力。浏览预设不等于保存或授权。
4. **按需开启视频视觉**：推荐增强 → 配置视频感知与语音，选择内置视觉（推荐）或已有 Ollama 本地视觉，远程视觉可在 AI 模型页配置；图片测试通过后再启用。采样不等于看完整段视频，模型识图也可能出错；云端模型可能产生费用。不想配置视频视觉也可以使用文字探索、聊天和记忆。
5. 去「鱼鱼正在做」「鱼鱼想做」「鱼的记忆」看看她的生活。

### 4. 日常从哪里看、在哪里调整

| 想做的事 | 打开的位置（管理中心） |
|---|---|
| 看鱼鱼正在做什么，为什么停下来 | 鱼鱼正在做 |
| 看她想做的事和待办 | 鱼鱼想做 |
| 回忆、查看兴趣和人物关系 | 鱼的记忆 / 人生记忆 |
| 调整生活时间与活跃程度 | 鱼鱼的生活 |
| 改变社交范围 | B站互动相关设置 |
| 查看模型状态、配置专用模型 | AI 模型 → 模型就绪总览 / 专用模型配置 |
| 配置视频感知和语音 | AI 模型 / 视频视觉感知 |
| 备份或排查问题 | 备份与运行诊断 |

## 🔒 让自由有边界

鱼鱼可以自然聊起当前账号真实公开的经历，私下交流和不同账号记忆仍隔离。认识你不等于获得更多操作权限；平台操作需要授权，未知发送结果不会自动重试。模型和视频可能产生费用及资源消耗，遇限流请等待。

### 恢复遇到问题，也有离线救援

预约恢复后，即使 DSH 或管理中心打不开，也能通过核心资料目录旁的离线状态页查看进度；支持在完全停机后使用随预约生成的回滚工具核验并回退。不要删除冻结文件或临时目录，无法确认状态时保留现场并联系支持。[离线救援操作步骤](docs/release/2.8.3-user-upgrade-guide.md#离线救援操作步骤)。

遇到问题可从 **运行诊断** 查明原因，到 [GitHub Issues](https://github.com/minedalang/dsh-dafeiyu-life/issues) 反馈。不要公开上传 Cookie、密钥、未脱敏私信、完整生活数据或原始日志包。

## 🌊 一条鱼，慢慢长成自己的样子

![同一条鱼的四个协作核心：生活、记忆、自由工作台与成长](docs/architecture/assets/dafeiyu-four-cores.svg)

鱼鱼的成长不是每天必须完成多少任务，也不只是累积记忆数量。她在一次次真实的生活中，可能对某些作品越来越感兴趣，对熟悉的人形成不同的相处方式，也可能改变原来的喜好。

**现在已有的成长：** 自主探索带来真实经历，经历可以留下记忆，记忆又能参与联想、反思和之后的生活选择；兴趣、情绪、人格与人物关系可以随之变化。你可以在「鱼的记忆」、情绪舞台、生活手账和三维神经回忆场查看其中实际留下的记录。成长没有固定方向，不保证每次经历都产生长期变化。

**以后希望做到的事：** 让鱼鱼更深入地理解自身角色，把学习、练习和创作也逐渐变成可以持续积累的能力。自由工作台仍处于规划阶段，持续学习和更深入的角色认知尚未实现。[自主成长体系与 2.9.x 未实现规划图](docs/architecture/assets/dafeiyu-growth-blueprint.svg)。

## 🧩 桌宠开放平台（开发中）

未来希望鱼鱼能走进桌面、3D 房间和社区桌宠，换一种陪伴方式也还是同一条鱼。管理中心已有预告页，尚不能连接实际桌宠或第三方客户端。

[生态示意图](docs/architecture/assets/life-open-platform-ecosystem.svg) · [未来的 3D 小房间](docs/architecture/assets/life-open-platform-future-world.svg) · [开放平台未来路线](docs/architecture/assets/life-open-platform-roadmap.svg) · [桌宠开放平台预告](docs/open-platform/README.md)。2.9.0 之后计划探索开放接入，时间未定。

## 🌱 未来规划：让生活更有故事

- 后续推进 Life 执行统一、远程视觉与独立记忆的宿主迁移，经完整验收后再退役 Headless；计划在 2.8.8 或后续版本实施；2.8.6 优先完成记忆存储迁移，2.8.7 优先完善记忆容量与自然衰减。
- 让好奇心、兴趣和人物关系随真实交流慢慢成长，不为了完成固定数量的任务而强迫鱼鱼行动。
- 让更多种类的经历、角色认知和记忆联系起来；让鱼鱼能够学习、练习、整理技能，未来探索[自由工作台](docs/architecture/free-workbench-plan.md)。
- 让同一条鱼在其他平台和陪伴形态延续自己的生活，保留各平台授权和隐私边界。
- 优化登录体验：首次扫码免重启、不同账号安全热切换留待后续版本。

![未来记忆设计：认知重要度、情绪印记与渐进遗忘（规划）](docs/architecture/assets/memory-retention-plan.svg)

这些是未来方向，尚未全部实现，不承诺发布日期。详见 [📖 大肥鱼未来计划](docs/ROADMAP.md)。

## ❤️ 致谢

感谢 [c1overzz/dsh-bili-scroll](https://github.com/c1overzz/dsh-bili-scroll)、[adoresever/bilibili-mcp](https://github.com/adoresever/bilibili-mcp)、[Yuuyuko-uu/dsh-fish-memory](https://github.com/Yuuyuko-uu/dsh-fish-memory)、[Yuuyuko-uu/dsh-bili-subagent](https://github.com/Yuuyuko-uu/dsh-bili-subagent) 及所有帮助测试、反馈问题和分享想法的社区朋友。第三方软件的许可证及来源见 [第三方声明](THIRD_PARTY_NOTICES.md) 与 [NOTICE](NOTICE.md)。

欢迎通过 [GitHub Issues](https://github.com/minedalang/dsh-dafeiyu-life/issues) 分享鱼鱼的故事和建议。

**License：MIT。** 大肥鱼是独立社区插件，不属于 DSH 或哔哩哔哩官方产品。

[工具、使用场景及权限说明](docs/architecture/life-tool-inventory.md)

### 💜 支持项目

如果你喜欢大肥鱼，欢迎通过爱发电自愿支持项目的后续开发与维护。

<p align="center">
  <a href="https://ifdian.net/a/minedalang">
    <img src="assets/sponsor/afdian.jpg" width="300" alt="爱发电官方分享图：不是动物朋友">
  </a>
</p>

<p align="center"><a href="https://ifdian.net/a/minedalang">前往爱发电</a> · <a href="assets/sponsor/afdian.jpg">查看原图（扫码）</a></p>

# 开发者公告维护指南

唯一线上公告源：[emergency.json（main）](https://github.com/minedalang/dsh-dafeiyu-life/blob/main/docs/announcements/emergency.json)。仅支持已安装 OPS-01 代码、且插件设置页能加载的用户。公告只在 DSH → 设置 → 大肥鱼展示，默认折叠，不在管理中心、独立恢复/迁移等待页、聊天或系统通知中展示。正常设置、总开关关闭、首次使用、共享占用及恢复/迁移期间的原生设置页共用 Host 只读投影；无有效公告不显示区域。

## 发布、更新、撤销

在 GitHub 的 `main` 分支编辑 `docs/announcements/emergency.json`，提交 UTF-8 JSON。以下是**测试示例，不是现行公告**；默认文件为空。真实公告须使用已核验的故障信息、适用版本及升级指南。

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
- `publishedAt`（信息字段）和 `expiresAt` 可省略；建议使用带时区的 ISO 8601（如 `2026-12-04T08:00:00Z`）；过期公告不展示。`detailUrl` 可省略，仅允许本项目 GitHub HTTPS 仓库内链接，点击才打开。
- 正文支持 `\n` 换行、选中文本与复制正文。不解析 HTML/Markdown，不提供自动执行命令、下载安装、修改配置或模型调用的能力。升级命令须在现有升级指南核验；用户自己复制所需命令后在终端执行。
- 更新公告可修改现有记录，撤销一条可移除对应对象；撤销全部提交 `{"schema":1,"notices":[]}`。无需重新发布 npm 包。GitHub 缓存和客户端刷新意味着不是即时推送；旧版未实现读取或整个插件无法加载时仍依赖 README、Release、Issues 与现有升级指南。

## 网络与验收

Host 只在设置页请求时获取固定 Raw GitHub HTTPS URL，拒绝重定向，不发送 Cookie、Token、账号、记忆、版本或设备标识；GitHub 仍能看到普通连接元数据（如来源 IP）。单次 6 秒、响应最多 64 KiB，共用在途请求、内存缓存和 10 分钟自动请求间隔。页面打开、再次可见时检查（Host 缓存期内可复用），可见时每 10 分钟检查；有公告时可手动立即刷新，关闭/隐藏页面停止客户端刷新。Host 停止时取消远程请求。

网络或文档异常保留本进程最近有效记录，显示缓存说明和最后更新时间；若无可显示的有效记录则静默隐藏（接口 `state: unknown` 或 `stale`，不是宣称无公告）。重启没有跨进程缓存。维护期不写资料目录。

实机验收：在具备本功能的 DSH 打开设置 → 大肥鱼，验证测试公告显示、键盘展开/折叠、正文复制/手选、链接、浅深色及窄屏；关闭总开关仍可查看，切走设置页停止刷新；发布空数组后刷新或重新等待缓存到期，卡片消失。独立管理中心、独立恢复等待页和聊天不得展示。网络不可达时不影响原功能；旧版本和无法加载的插件仍使用已有备用渠道。测试后撤销示例。Windows/DSH 和真实 GitHub main 源待维护者验收。

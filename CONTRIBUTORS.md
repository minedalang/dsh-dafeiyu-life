# 外部贡献与致谢

这个插件的一些修复，最初的判断或实现来自社区。**这里只列代码/修法被采纳、并写进提交 `Co-authored-by` 的人**
（只有这几位会计入 GitHub 的贡献者名单）；其余只提了问题或线索的朋友，我在各条 PR / issue 下另行道谢，不列在这里。

| 人 | 采纳了什么 |
|---|---|
| [@wotorrrrr](https://github.com/wotorrrrr) | `uv venv` 钉 Python 3.10–3.13（3.14+ 没有 `av` / `ctranslate2` 的 wheel）；私信模式必须把 `bili_send_message` 放进 MCP 白名单；数组类设置不能用 `!==` 比默认值 |
| [@Rookiexg](https://github.com/Rookiexg) | headless overlay 要补 `agent-default-model`，否则账号登录的机器会 `MISSING_CREDENTIAL`（PR #50） |
| [@383891598](https://github.com/383891598) | yt-dlp 的进度条会污染 stdout，导致"输出非空 = 成功"恒真（PR #23，部分采纳） |
| [@lzr-pkusky](https://github.com/lzr-pkusky) | PR #26：定位私信自主关注缺失默认配置导致视频设置保存失败；采纳配置归一化、保存回读与显式开关回归思路，按本项目原授权体系适配；最终缺键默认开启，旧显式关闭保留（后续维护者决议） |
| [@zynowhere](https://github.com/zynowhere) | [#34](https://github.com/minedalang/dsh-dafeiyu-life/issues/34) / [PR #35](https://github.com/minedalang/dsh-dafeiyu-life/pull/35) · 定位 2.8.6 主会话情绪导致业务备份失败，提出补齐 `main-session` 的修法。开发版已包含该来源，本次据此统一来源校验并补自动备份回归。 |

## 关于"为什么不整包合 PR"

本仓库的做法是**一条一条读、把修法自己在 main 上实现**，而不是整包合并 —— 这样发布节奏在自己手上、出问题好定位回滚。
但**采纳的思路照样算贡献**，所以上面这几位写进了提交的 `Co-authored-by`。如果你提的东西被用上了却没在这张表里，开个 issue 说一声，我补上。

---
*本文件只做署名，不构成任何额外许可条款。*
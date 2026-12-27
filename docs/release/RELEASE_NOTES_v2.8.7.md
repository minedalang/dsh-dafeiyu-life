# 2.8.7 · 恢复主会话用户的业务备份

在 2.8.6 中，主会话产生情绪变化后，自动或手动创建业务备份可能提示“情绪历史不合法”。本版接受主会话这一已有来源，保留其他来源、结构和完整性检查。无需清空记录。补丁不会补回错过的历史快照，请按[升级指南](2.8.7-user-upgrade-guide.md)立即创建并核对一份新备份。

感谢 [@zynowhere](https://github.com/zynowhere) 提供[复现方法](https://github.com/minedalang/dsh-dafeiyu-life/issues/34)和[修复方案](https://github.com/minedalang/dsh-dafeiyu-life/pull/35)。本版在 2.8.6 基础上仅修复此问题。

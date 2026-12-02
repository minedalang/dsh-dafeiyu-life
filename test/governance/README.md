# 测试生命周期治理（维护者）

全量测试原生发现 `test/*.test.mjs` 与 `test/test*.py`。新增文件直接随功能提交，无需登记或 Hook。`catalog.json` 保留已有清单、保护锚点、归档与退役断言审计，不是新测试的注册表。

- `npm run check:test-governance` 核验当前保护及历史覆盖；PR CI 比较实际 Git 基线，新增后再删除的测试也受保护。不得删除安全断言、用 skip 制造通过率或缩减全量。
- `npm run review:impacted-tests` 是可选影响报告；评审检查真实行为测试及测试缺失原因，不机械要求每个提交都有复核文件。
- 替换旧断言仍保留有效行为；历史审计的 `oldCheck` / `newCheck` 链必须指向当前真实断言，不改写已记录历史。
- 只有已失效的低风险历史快照可用 `node scripts/test-governance.mjs archive <file> --reason="..." --replacement="..."` 归档，受保护、核心及高风险测试不可直接归档；Python 测试不能静默删除。
- 本地测试不安装 Git Hook、不改变 Git 配置；可主动执行 `node scripts/auto-test-governance.mjs check-index` 核验暂存区。必要的 Windows full、真实宿主验收及 CI 全量照旧。

详见 [开发与发布流程](../../docs/development-workflow.md)。

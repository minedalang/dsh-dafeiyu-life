# 维护者离线执行组件构建

复制本目录到空目录，使用 Node 24，先核对依赖的锁定摘要。此步骤仅用于重建和审计，不在用户机器安装时运行。

```sh
npm init -y
npm install --ignore-scripts --no-audit --no-fund --save-exact esbuild@0.28.2 just-bash@3.6.5 fengari@0.1.5 sprintf-js@1.1.3 diff@8.0.4 turndown@7.2.5 quickjs-emscripten-core@0.32.0 @jitl/quickjs-singlefile-mjs-release-sync@0.32.0 @jitl/quickjs-ffi-types@0.32.0
node rebuild.mjs .
```

生成的三个模块放入 vendor/study-runtime。换版本时核对浏览器构建无主机目录适配器，复查依赖和许可证，执行原生工作区与无 WebAssembly 回归。Lua 打包仅保留所需的库入口，并在每个 Worker 中限制解释器显式申请的字节数组总量。上游变更时需复核替换是否仍生效。

本次模块 SHA-256

- js.mjs 80922bce87451f525c9b30aa2b6161ade7ea220979e0579a198390203485723d
- lua.mjs 342fd6405aac7642fd894fc0c736435c2c6e23d8872666a9f94ca0ac14179398
- shell.mjs 0d8ad18b44d8a5733b88073fbfc6c6f78732880e8d47d456630dc00f102f0a6a

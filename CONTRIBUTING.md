# 贡献指南

感谢你对 MCP Toolbox 的兴趣！

## 开发环境

- Node.js >= 18
- `npm install` 安装所有 workspace 依赖

## 常用命令

```bash
npm run build        # 构建全部 servers（tsc）
npm run dev:social   # tsx 跑 social-media-mcp 源码（不构建）
npm run dev:wechat
npm run dev:rag
node scripts/smoke-test.mjs   # 冒烟测试三个 server 的 MCP 握手
```

## 新增一个 MCP Server

1. 在 `servers/` 下复制任一现有 server 作为模板（结构：`src/index.ts` + `package.json` + `tsconfig.json`）。
2. `package.json` 的 `tsconfig.json` 继承根 `tsconfig.base.json`，`outDir`/`rootDir` 指向本包。
3. 根 `package.json` 的 `workspaces` 已是 `servers/*`，自动纳入。
4. 命名建议 `@dtou/<name>-mcp`，加 `bin` 入口即可 `npx` 运行。

## 新增一个发布平台 adapter（social-media-mcp）

在 `servers/social-media-mcp/src/adapters.ts` 实现 `Adapter` 接口（`configured` / `missingEnv` / `publish`），注册进 `ADAPTERS` 表。未配置凭证的平台会自动回退 dry-run，无需额外处理。

## 提交规范

- 一个 PR 只做一件事。
- 改动 server 行为请同步更新对应 README 的工具表。
- 提交前跑 `npm run build` 和 `node scripts/smoke-test.mjs` 确保通过。

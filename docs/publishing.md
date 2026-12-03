# npm 发布指南

三个包已发布到 npm：

| 包 | 版本 | 链接 |
|---|---|---|
| `@datouy/social-media-mcp` | 0.1.2 | https://www.npmjs.com/package/@datouy/social-media-mcp |
| `@datouy/wechat-mcp` | 0.1.1 | https://www.npmjs.com/package/@datouy/wechat-mcp |
| `@datouy/rag-mcp` | 0.1.1 | https://www.npmjs.com/package/@datouy/rag-mcp |

---

## 后续发版流程

### 1. 改版本号

```powershell
cd E:\project\Dtou\mcp-toolbox
# 手动改 servers/*/package.json 的 version，或用：
npm version patch --workspace=@datouy/social-media-mcp --no-git-tag-version
```

### 2. 构建并发布

```powershell
npm run publish:all
```

`prepublishOnly` 会自动 `tsc` 构建 + 注入 shebang，不会漏步骤。

### 3. 验证

```powershell
npx -y @datouy/rag-mcp     # 应启动并挂起（Ctrl+C 退出）
npm view @datouy/rag-mcp version
```

---

## 账号与认证（重要）

本账号 `datouy` 开启了 2FA，发布必须用 **Granular Access Token**：

1. 打开 https://www.npmjs.com/settings/datouy/tokens
2. **Generate New Token** → **Granular Access Token**
3. 关键配置：
   - Permissions → **Read and write (publish and stage)**
   - Packages → **All packages**
   - ✅ **Bypass two-factor authentication (2FA)**
4. 生成后写入 `.npmrc`：

```powershell
npm config set //registry.npmjs.org/:_authToken=npm_xxxxx
```

### 为什么不用 `npm login`

| 方式 | 结果 |
|---|---|
| `npm login --auth-type=legacy` | ❌ 403，legacy token 被禁止用于发布 |
| `npm login --auth-type=web` | ❌ 403，web session token 同样不带发布 2FA 能力 |
| `--otp=123456` | ❌ 403，账号 2FA 模式是 auth-only |
| **Granular Token + Bypass 2FA** | ✅ 唯一可行 |

---

## 两个容易踩的坑

### 坑 1：bin 脚本缺少 shebang → npx 静默失败

`tsc` 编译出来的 `dist/index.js` **没有 shebang**，npm 生成的 bin shim 会直接执行该文件而不是 `node 该文件`，导致 `npx` 无任何输出、直接退出。

已修复：`scripts/add-shebang.mjs` 在 build 后自动注入 `#!/usr/bin/env node`：

```json
"build": "tsc -p tsconfig.json && node ../../scripts/add-shebang.mjs dist/index.js"
```

**新增 server 时务必沿用这个 build 脚本。**

### 坑 2：首次发布会生成 `0.0.0-stage` 占位

首次发布新包时，registry 会先建一个 `0.0.0-stage` 的 stub（用于 staged publishing），随后真实版本才写入。期间 `npm view` 可能因本地缓存返回 stage 版本。

排查方法（绕过缓存，直接查 registry）：

```powershell
npm cache clean --force
curl.exe -sS "https://registry.npmjs.org/@datouy%2frag-mcp" | ConvertFrom-Json | Select-Object -ExpandProperty versions
```

若提示 `Cannot publish over previously staged version`，直接升 patch 版本再发即可。

---

## 常见错误对照

| 报错 | 原因 | 处理 |
|---|---|---|
| `403 ... 2FA ... required` | token 无发布权限 | 换 Granular Token + Bypass 2FA |
| `409 ... previously staged version` | 版本号卡在暂存区 | 升版本号重发 |
| `403 ... cannot publish over previously published versions` | 该版本已发 | 升版本号 |
| `403 Forbidden` 打不开 npmjs.com | Cloudflare 人机验证 | 用浏览器打开并通过验证 |
| `npx` 无输出直接退出 | dist 缺 shebang | 跑 `node ../../scripts/add-shebang.mjs dist/index.js` |

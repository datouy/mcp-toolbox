# 发布到 npm（准备好账号后一键执行）

当前所有发布就绪工作已完成，只差 npm 账号。本文件说明拿到账号后怎么发。

## 前置

1. 注册 npm 账号：https://www.npmjs.com/signup
2. 确认用户名（`npm whoami` 会显示）。
   - 如果用户名 **不是 `dtou`**，需要把三个包的 scope 从 `@datouy/` 改成你的：
     ```powershell
     # 在仓库根目录，把 @dtou 批量替换成 @你的用户名（3 个 servers/*/package.json + README）
     ```
3. 切官方源并登录：
   ```powershell
   npm config set registry https://registry.npmjs.org
   npm login        # 浏览器完成认证
   npm whoami       # 验证
   ```

## 发布

```powershell
cd E:\project\Dtou\mcp-toolbox
npm run publish:all
```

等价于 `npm run build && npm publish --workspaces --access public`。

`prepublishOnly` 钩子会在每个包发布前自动 `tsc` 构建，不会漏 build。

## 发布后验证

```powershell
npx -y @datouy/social-media-mcp   # 应启动 server 并挂起（Ctrl+C 退出）
npm view @datouy/rag-mcp          # 查看已发布信息
```

## 版本升级

改各 `servers/*/package.json` 的 `version`（遵循 semver），再 `npm run publish:all`。

## 常见问题

- **403 / need auth**：没登录或 2FA 需要 OTP，`npm login` 重来。
- **包名被占**：scope 已被别人注册，换 `@你的用户名/` 或改包名。
- **registry 是 npmmirror**：`npm config set registry https://registry.npmjs.org`（镜像源不支持 publish）。

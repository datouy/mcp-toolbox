# 安装与排错

## 前置要求

- Node.js >= 18（推荐 20+），`node -v` 验证
- Windows / macOS / Linux 均可

## 最快方式：npx（无需克隆）

包已发布到 npm，客户端配置直接用 npx，无需本仓库：

```json
{
  "mcpServers": {
    "social-media": { "command": "npx", "args": ["-y", "@datouy/social-media-mcp"] },
    "wechat":       { "command": "npx", "args": ["-y", "@datouy/wechat-mcp"] },
    "rag":          { "command": "npx", "args": ["-y", "@datouy/rag-mcp"] }
  }
}
```

> **Windows 提示**：若客户端报 `spawn npx ENOENT`，改用
> `"command": "cmd", "args": ["/c", "npx", "-y", "@datouy/rag-mcp"]`。

## 本地构建

```bash
cd mcp-toolbox
npm install
npm run build
```

每个 server 是独立的 npm workspace，产物在 `servers/<name>/dist/index.js`，顶部带 shebang，可直接 `node` 运行。

## 客户端配置

### Claude Desktop

配置文件位置：
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`
- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`

最小可用配置（全部走本地降级，零密钥）：

```json
{
  "mcpServers": {
    "social-media": {
      "command": "node",
      "args": ["E:\\project\\Dtou\\mcp-toolbox\\servers\\social-media-mcp\\dist\\index.js"]
    },
    "wechat": {
      "command": "node",
      "args": ["E:\\project\\Dtou\\mcp-toolbox\\servers\\wechat-mcp\\dist\\index.js"]
    },
    "rag": {
      "command": "node",
      "args": ["E:\\project\\Dtou\\mcp-toolbox\\servers\\rag-mcp\\dist\\index.js"]
    }
  }
}
```

> Windows 路径在 JSON 里用双反斜杠 `\\`。

### Cursor

编辑 `%USERPROFILE%\.cursor\mcp.json`（或 Settings → MCP），结构同上。

### 其他 MCP 客户端（Cline / Windsurf / Continue）

均为 stdio 传输，`command + args + env` 三件套，格式一致。

## 环境变量

| 变量 | Server | 说明 |
|---|---|---|
| `SOCIAL_DATA_DIR` | social-media | 数据目录，默认 `./data` |
| `WECHAT_APPID` / `WECHAT_APPSECRET` | wechat | 公众号凭证；缺省进入 mock 模式 |
| `WECHAT_DATA_DIR` | wechat | token 缓存目录 |
| `RAG_DATA_DIR` | rag | 索引目录 |
| `RAG_EMBED_BASE_URL` / `RAG_EMBED_API_KEY` / `RAG_EMBED_MODEL` | rag | OpenAI 兼容 embedding；缺省降级 BM25 |
| `RAG_CHAT_BASE_URL` / `RAG_CHAT_API_KEY` / `RAG_CHAT_MODEL` | rag | 问答生成模型；缺省时 `rag_ask` 返回拼接上下文 |

## 常见问题

**客户端里看不到工具**
1. `node servers/<name>/dist/index.js` 手动启动，应输出 `[<name>] server started on stdio` 后挂起（Ctrl+C 退出）。
2. 检查 JSON 配置语法（多余逗号最常见）。
3. 重启客户端（Claude Desktop 需要完全退出再开）。

**`node` 找不到**
把 `command` 换成 node 的绝对路径，如 `C:\\Program Files\\nodejs\\node.exe`。

**rag_ask 一直返回拼接上下文**
说明未配置 `RAG_CHAT_*`，属预期降级行为。

**wechat 工具报 40001/40013**
AppSecret 错误或 IP 不在公众号白名单（微信公众平台 → 开发 → 基本配置 → IP 白名单）。

**数据存在哪**
默认各 server 工作目录下的 `data/`，用 `*_DATA_DIR` 环境变量统一改到仓库 `data/` 下。

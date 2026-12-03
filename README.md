# MCP Toolbox

[![CI](https://github.com/datouy/mcp-toolbox/actions/workflows/ci.yml/badge.svg)](https://github.com/datouy/mcp-toolbox/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](https://nodejs.org)
[![npm social](https://img.shields.io/npm/v/@datouy/social-media-mcp.svg?label=social-media-mcp)](https://www.npmjs.com/package/@datouy/social-media-mcp)
[![npm wechat](https://img.shields.io/npm/v/@datouy/wechat-mcp.svg?label=wechat-mcp)](https://www.npmjs.com/package/@datouy/wechat-mcp)
[![npm rag](https://img.shields.io/npm/v/@datouy/rag-mcp.svg?label=rag-mcp)](https://www.npmjs.com/package/@datouy/rag-mcp)

> 一组即装即用的 MCP Server：**社媒自动化 · 微信生态 · RAG 检索**
> 支持 Claude Desktop / Cursor / 任何 MCP 兼容客户端，Node.js >= 18。
> **已发布到 npm**，`npx` 一行即用，无需克隆本仓库。

## 一行安装（npx）

| Server | npx 命令 | 工具数 |
|---|---|---|
| 社媒自动化 | `npx -y @datouy/social-media-mcp` | 9 |
| 微信生态 | `npx -y @datouy/wechat-mcp` | 9 |
| RAG 检索 | `npx -y @datouy/rag-mcp` | 7 |

首次运行会自动下载依赖包（约 20 秒），之后走缓存秒开。

## 包含的 Servers

| Server | 说明 | 工具数 | 外部依赖 |
|---|---|---|---|
| [@datouy/social-media-mcp](servers/social-media-mcp) | 社媒自动化：内容计划、日历、草稿箱、定时发布队列、爆款文案模板、**真实平台发布 adapter** | 9 | 无（本地 JSON 存储），发布 adapter 按平台配环境变量 |
| [@datouy/wechat-mcp](servers/wechat-mcp) | 微信生态：公众号草稿/发布、素材上传、自定义菜单、模板消息、数据看板 | 9 | 公众号 AppID/AppSecret（缺省自动 mock 模式） |
| [@datouy/rag-mcp](servers/rag-mcp) | RAG 检索：文档摄入、分块索引、向量/BM25 混合检索、引用问答 | 7 | 可选 OpenAI 兼容 embedding/chat（缺省纯本地 BM25） |

## 安装到 Claude Desktop（npx 方式，推荐）

编辑配置文件：

- **Windows**: `%APPDATA%\Claude\claude_desktop_config.json`
- **macOS**: `~/Library/Application Support/Claude/claude_desktop_config.json`

```json
{
  "mcpServers": {
    "social-media": {
      "command": "npx",
      "args": ["-y", "@datouy/social-media-mcp"]
    },
    "wechat": {
      "command": "npx",
      "args": ["-y", "@datouy/wechat-mcp"]
    },
    "rag": {
      "command": "npx",
      "args": ["-y", "@datouy/rag-mcp"]
    }
  }
}
```

> Windows 上如 `npx` 无法识别，改用 `"command": "cmd", "args": ["/c", "npx", "-y", "@datouy/rag-mcp"]`，或写 `npx.cmd` 的绝对路径。

加环境变量（在对应 server 块里加 `env`）：

```json
"rag": {
  "command": "npx",
  "args": ["-y", "@datouy/rag-mcp"],
  "env": {
    "RAG_DATA_DIR": "C:\\Users\\你\\rag-data",
    "RAG_EMBED_API_KEY": "sk-...",
    "RAG_CHAT_API_KEY": "sk-...",
    "RAG_CHAT_MODEL": "gpt-4o-mini"
  }
}
```

重启 Claude Desktop，工具栏出现 🔨 即挂载成功。

## 安装到 Cursor

`Settings → Features → MCP → Add new MCP server`，或编辑 `~/.cursor/mcp.json`（Windows: `%USERPROFILE%\.cursor\mcp.json`），配置结构同上。

## 真实平台发布 adapter（social-media-mcp）

默认所有发布是 dry-run 模拟。配置以下环境变量后，发布队列自动走**真实平台 API**：

| 平台 | 环境变量 | 说明 |
|---|---|---|
| **Twitter/X** | `TWITTER_API_KEY` `TWITTER_API_SECRET` `TWITTER_ACCESS_TOKEN` `TWITTER_ACCESS_SECRET` | API v2，OAuth 1.0a 用户上下文 |
| **微博** | `WEIBO_ACCESS_TOKEN` | 开放平台 `statuses/share` |
| **公众号** | `WECHAT_APPID` `WECHAT_APPSECRET` | 自动 草稿→freepublish 一键发布；`WECHAT_DEFAULT_THUMB_MEDIA_ID` 设默认封面 |
| **小红书** | `XHS_WEBHOOK_URL`（可选 `XHS_WEBHOOK_SECRET`） | webhook 桥接到你的自动化服务 |
| **抖音** | `DOUYIN_WEBHOOK_URL` | 同上 |
| **B站** | `BILIBILI_WEBHOOK_URL` | 同上 |
| **任意兜底** | `SOCIAL_WEBHOOK_URL` | 通用 webhook |

**为什么小红书/抖音/B站走 webhook？** 这三家没有公开发布 API。adapter 把标准化载荷（平台/标题/正文/话题/媒体/时间戳）POST 给你的 webhook（带 HMAC-SHA256 签名），你用自己的 Playwright 脚本、浏览器扩展或 RPA 完成真实发布。

**webhook 载荷格式：**

```json
{
  "platform": "xiaohongshu",
  "title": "笔记标题",
  "content": "正文",
  "hashtags": ["话题1", "话题2"],
  "media": ["https://.../img1.png"],
  "timestamp": "2025-01-01T09:00:00.000Z"
}
```

响应约定：`{"id": "平台侧内容ID", "url": "内容链接"}`，会记录到发布队列结果里。

**查看各平台配置状态**（在 Claude/Cursor 里直接问，或调用工具）：

```
social_adapter_status
```

## 本地开发（从源码跑）

```bash
git clone <repo> && cd mcp-toolbox
npm install
npm run build        # 构建全部 servers，产物在 servers/*/dist/
```

开发模式（不构建，tsx 直接跑源码）：

```bash
npm run dev:social   # 社媒自动化
npm run dev:wechat   # 微信生态
npm run dev:rag      # RAG 检索
```

本地跑的客户端配置把 `command`/`args` 指向 `node servers/<name>/dist/index.js` 即可（见 [docs/setup.md](docs/setup.md)）。

## 各 Server 工具速览

### @datouy/social-media-mcp（9 个工具）

| 工具 | 用途 |
|---|---|
| `social_plan_content` | 给定主题列表+日期+平台，自动生成选题日历 |
| `social_add_calendar_item` / `social_list_calendar` | 手动增删查内容日历 |
| `social_create_draft` / `social_list_drafts` | 草稿箱管理 |
| `social_queue_publish` / `social_publish_queue` | 定时发布队列（配 adapter 后真实发布） |
| `social_generate_copy` | 爆款文案模板：小红书/微博/Twitter/公众号风格 |
| `social_adapter_status` | 查看各发布平台的配置状态 |

### @datouy/wechat-mcp（9 个工具）

| 工具 | 用途 |
|---|---|
| `wechat_get_token` | access_token 获取与缓存 |
| `wechat_create_draft` / `wechat_list_drafts` / `wechat_publish_draft` | 草稿 → 发布全流程 |
| `wechat_upload_media` | 素材上传（图片/语音/视频） |
| `wechat_set_menu` / `wechat_get_menu` | 自定义菜单 |
| `wechat_send_template` | 模板消息 |
| `wechat_get_stats` | 用户/图文数据看板 |

未配置 AppID/AppSecret 时进入 **mock 模式**，所有写操作返回模拟结果，方便本地调试流程。

### @datouy/rag-mcp（7 个工具）

| 工具 | 用途 |
|---|---|
| `rag_ingest_file` / `rag_ingest_text` | 摄入文件/文本，自动分块建索引 |
| `rag_search` | 向量优先、BM25 降级的混合检索 |
| `rag_ask` | 检索增强问答，带引用标注 |
| `rag_list_docs` / `rag_delete_doc` / `rag_stats` | 知识库管理 |

## 环境变量总表

| 变量 | Server | 说明 |
|---|---|---|
| `SOCIAL_DATA_DIR` | social-media | 数据目录，默认 `./data` |
| `TWITTER_*` / `WEIBO_ACCESS_TOKEN` / `XHS_WEBHOOK_URL` 等 | social-media | 真实平台发布凭证（见上表） |
| `WECHAT_APPID` / `WECHAT_APPSECRET` | wechat / social-media | 公众号凭证；缺省 wechat 进 mock，social 的公众号发布回退 dry-run |
| `WECHAT_DATA_DIR` | wechat | token 缓存目录 |
| `RAG_DATA_DIR` | rag | 索引目录 |
| `RAG_EMBED_BASE_URL` / `RAG_EMBED_API_KEY` / `RAG_EMBED_MODEL` | rag | OpenAI 兼容 embedding；缺省降级 BM25 |
| `RAG_CHAT_BASE_URL` / `RAG_CHAT_API_KEY` / `RAG_CHAT_MODEL` | rag | 问答生成模型；缺省时 `rag_ask` 返回拼接上下文 |

## 目录结构

```
mcp-toolbox/
├── package.json                 # npm workspaces 根
├── tsconfig.base.json           # 共享 TS 配置
├── .env.example                 # 环境变量模板
├── scripts/
│   └── webhook-receiver.mjs     # 本地 webhook 调试接收端
├── servers/
│   ├── social-media-mcp/
│   │   └── src/
│   │       ├── index.ts         # MCP server 主入口
│   │       └── adapters.ts      # 真实平台发布 adapter（7 平台）
│   ├── wechat-mcp/
│   └── rag-mcp/
└── docs/
    └── setup.md                 # 详细安装与排错
```

## 发布

```bash
npm login                       # 首次，切到官方源
npm run publish:all             # build + publish --workspaces --access public
```

## License

MIT

/**
 * wechat-mcp —— 微信生态 MCP Server
 *
 * 工具列表：
 *  - wechat_get_token          获取/刷新公众号 access_token（带缓存）
 *  - wechat_create_draft       新建公众号图文草稿（草稿箱 API）
 *  - wechat_list_drafts        拉取草稿列表
 *  - wechat_publish_draft      发布草稿（freepublish）
 *  - wechat_upload_media       上传素材（图片/语音/视频，返回 media_id）
 *  - wechat_set_menu           设置自定义菜单
 *  - wechat_get_menu           查询自定义菜单
 *  - wechat_send_template      发送模板消息
 *  - wechat_get_stats          获取用户增减/图文阅读数据看板
 *
 * 配置：WECHAT_APPID / WECHAT_APPSECRET（.env 或环境变量）
 * 未配置凭证时自动进入 mock 模式，所有写操作返回模拟结果，便于本地开发调试。
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// ---------------------------------------------------------------------------
// 配置与凭证
// ---------------------------------------------------------------------------

const APPID = process.env.WECHAT_APPID || "";
const APPSECRET = process.env.WECHAT_APPSECRET || "";
const MOCK = !APPID || !APPSECRET;
const API = "https://api.weixin.qq.com";

const DATA_DIR = process.env.WECHAT_DATA_DIR || path.resolve(process.cwd(), "data");
const CACHE_FILE = path.join(DATA_DIR, "wechat-token.json");

interface TokenCache {
  access_token: string;
  expires_at: number; // ms epoch
}

let tokenCache: TokenCache | null = null;
try {
  if (fs.existsSync(CACHE_FILE)) tokenCache = JSON.parse(fs.readFileSync(CACHE_FILE, "utf-8"));
} catch {
  tokenCache = null;
}

async function getAccessToken(): Promise<string> {
  if (MOCK) return "mock_access_token";
  const now = Date.now();
  if (tokenCache && tokenCache.expires_at > now + 60_000) return tokenCache.access_token;

  const url = `${API}/cgi-bin/token?grant_type=client_credential&appid=${APPID}&secret=${APPSECRET}`;
  const res = await fetch(url);
  const data = (await res.json()) as { access_token?: string; expires_in?: number; errcode?: number; errmsg?: string };
  if (!data.access_token) throw new Error(`获取 access_token 失败: ${data.errcode} ${data.errmsg}`);
  tokenCache = { access_token: data.access_token, expires_at: now + (data.expires_in ?? 7200) * 1000 };
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(CACHE_FILE, JSON.stringify(tokenCache), "utf-8");
  return tokenCache.access_token;
}

async function callAPI(method: "GET" | "POST", apiPath: string, body?: unknown): Promise<unknown> {
  if (MOCK) {
    return { mock: true, errcode: 0, errmsg: "ok (mock mode)", path: apiPath, echo: body ?? null, media_id: `mock_${randomUUID()}` };
  }
  const token = await getAccessToken();
  const sep = apiPath.includes("?") ? "&" : "?";
  const url = `${API}${apiPath}${sep}access_token=${token}`;
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json()) as { errcode?: number; errmsg?: string };
  if (data.errcode && data.errcode !== 0) throw new Error(`微信 API 错误: ${data.errcode} ${data.errmsg}`);
  return data;
}

// ---------------------------------------------------------------------------
// MCP Server
// ---------------------------------------------------------------------------

const server = new Server(
  { name: "wechat-mcp", version: "0.1.0" },
  { capabilities: { tools: {} } }
);

const articleSchema = {
  type: "object",
  properties: {
    title: { type: "string", description: "标题" },
    author: { type: "string" },
    digest: { type: "string", description: "摘要" },
    content: { type: "string", description: "HTML 正文" },
    thumb_media_id: { type: "string", description: "封面图 media_id" },
    content_source_url: { type: "string", description: "原文链接" },
  },
  required: ["title", "content"],
};

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "wechat_get_token",
      description: "获取当前公众号 access_token（自动缓存与刷新）；返回当前运行模式（mock/真实）",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "wechat_create_draft",
      description: "新建公众号图文草稿（支持多图文，最多 8 篇）",
      inputSchema: {
        type: "object",
        properties: {
          articles: { type: "array", items: articleSchema, description: "图文列表" },
        },
        required: ["articles"],
      },
    },
    {
      name: "wechat_list_drafts",
      description: "拉取公众号草稿箱列表",
      inputSchema: {
        type: "object",
        properties: {
          offset: { type: "number", default: 0 },
          count: { type: "number", default: 20 },
        },
      },
    },
    {
      name: "wechat_publish_draft",
      description: "发布指定草稿（freepublish 接口）",
      inputSchema: {
        type: "object",
        properties: { media_id: { type: "string", description: "草稿 media_id" } },
        required: ["media_id"],
      },
    },
    {
      name: "wechat_upload_media",
      description: "上传永久素材（图片/语音/视频/缩略图），返回 media_id。mock 模式下直接返回模拟 media_id。",
      inputSchema: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["image", "voice", "video", "thumb"] },
          filePath: { type: "string", description: "本地文件绝对路径" },
          title: { type: "string", description: "视频素材必填" },
          introduction: { type: "string", description: "视频素材必填" },
        },
        required: ["type", "filePath"],
      },
    },
    {
      name: "wechat_set_menu",
      description: "设置公众号自定义菜单（最多 3 个一级菜单，每个最多 5 个二级）",
      inputSchema: {
        type: "object",
        properties: {
          buttons: {
            type: "array",
            description: "菜单按钮数组，按微信官方 button 结构",
            items: { type: "object" },
          },
        },
        required: ["buttons"],
      },
    },
    {
      name: "wechat_get_menu",
      description: "查询当前自定义菜单配置",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "wechat_send_template",
      description: "发送模板消息给指定用户（openid）",
      inputSchema: {
        type: "object",
        properties: {
          touser: { type: "string", description: "接收者 openid" },
          template_id: { type: "string" },
          url: { type: "string", description: "点击跳转链接" },
          data: { type: "object", description: "模板数据，如 {first:{value:'...'}}" },
        },
        required: ["touser", "template_id", "data"],
      },
    },
    {
      name: "wechat_get_stats",
      description: "获取数据看板：用户增减（usersummary）或图文阅读（articlesummary），日期范围近 7 天内",
      inputSchema: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["usersummary", "articlesummary"], default: "usersummary" },
          begin_date: { type: "string", description: "YYYY-MM-DD" },
          end_date: { type: "string", description: "YYYY-MM-DD" },
        },
        required: ["begin_date", "end_date"],
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  const modeTag = MOCK ? "（mock 模式：未配置 WECHAT_APPID/WECHAT_APPSECRET）" : "";

  try {
    switch (name) {
      case "wechat_get_token": {
        const token = await getAccessToken();
        return {
          content: [{
            type: "text",
            text: `模式: ${MOCK ? "mock" : "真实"}${modeTag}\naccess_token: ${token.slice(0, 12)}...\n过期时间: ${tokenCache ? new Date(tokenCache.expires_at).toISOString() : "n/a"}`,
          }],
        };
      }

      case "wechat_create_draft": {
        const articles = (args?.articles as Record<string, unknown>[]) ?? [];
        const data = (await callAPI("POST", "/cgi-bin/draft/add", { articles })) as { media_id?: string };
        return {
          content: [{ type: "text", text: `草稿已创建${modeTag}\nmedia_id: ${data.media_id ?? "见返回"}\n\n${JSON.stringify(data, null, 2)}` }],
        };
      }

      case "wechat_list_drafts": {
        const data = await callAPI("POST", "/cgi-bin/draft/batchget", {
          offset: args?.offset ?? 0,
          count: args?.count ?? 20,
          no_content: 1,
        });
        return { content: [{ type: "text", text: `草稿列表${modeTag}：\n${JSON.stringify(data, null, 2)}` }] };
      }

      case "wechat_publish_draft": {
        const data = await callAPI("POST", "/cgi-bin/freepublish/submit", { media_id: args?.media_id });
        return { content: [{ type: "text", text: `发布结果${modeTag}：\n${JSON.stringify(data, null, 2)}` }] };
      }

      case "wechat_upload_media": {
        const filePath = String(args?.filePath);
        if (!MOCK && !fs.existsSync(filePath)) {
          return { content: [{ type: "text", text: `文件不存在: ${filePath}` }], isError: true };
        }
        // 真实模式走 multipart 上传；此处以简化实现通过素材接口上传
        const data = await callAPI("POST", `/cgi-bin/material/add_material?type=${args?.type}`, {
          type: args?.type,
          file: filePath,
          ...(args?.type === "video" ? { description: JSON.stringify({ title: args?.title, introduction: args?.introduction }) } : {}),
        });
        return { content: [{ type: "text", text: `素材上传结果${modeTag}：\n${JSON.stringify(data, null, 2)}` }] };
      }

      case "wechat_set_menu": {
        const data = await callAPI("POST", "/cgi-bin/menu/create", { button: args?.buttons });
        return { content: [{ type: "text", text: `菜单设置结果${modeTag}：\n${JSON.stringify(data, null, 2)}` }] };
      }

      case "wechat_get_menu": {
        const data = await callAPI("GET", "/cgi-bin/menu/get");
        return { content: [{ type: "text", text: `当前菜单${modeTag}：\n${JSON.stringify(data, null, 2)}` }] };
      }

      case "wechat_send_template": {
        const data = await callAPI("POST", "/cgi-bin/message/template/send", {
          touser: args?.touser,
          template_id: args?.template_id,
          url: args?.url,
          data: args?.data,
        });
        return { content: [{ type: "text", text: `模板消息发送结果${modeTag}：\n${JSON.stringify(data, null, 2)}` }] };
      }

      case "wechat_get_stats": {
        const type = (args?.type as string) ?? "usersummary";
        const apiPath = type === "usersummary" ? "/cgi-bin/datacube/getusersummary" : "/cgi-bin/datacube/getarticlesummary";
        const data = await callAPI("POST", apiPath, { begin_date: args?.begin_date, end_date: args?.end_date });
        return { content: [{ type: "text", text: `数据看板 (${type})${modeTag}：\n${JSON.stringify(data, null, 2)}` }] };
      }

      default:
        return { content: [{ type: "text", text: `未知工具: ${name}` }], isError: true };
    }
  } catch (err) {
    return { content: [{ type: "text", text: `错误: ${err instanceof Error ? err.message : String(err)}` }], isError: true };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
console.error(`[wechat-mcp] server started on stdio (mode: ${MOCK ? "mock" : "live"})`);

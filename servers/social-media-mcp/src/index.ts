/**
 * social-media-mcp —— 社媒自动化 MCP Server
 *
 * 工具列表：
 *  - social_plan_content      制定内容计划（多平台选题日历）
 *  - social_add_calendar_item 向内容日历添加条目
 *  - social_list_calendar     查看内容日历
 *  - social_create_draft      创建/更新发布草稿
 *  - social_list_drafts       列出草稿箱
 *  - social_queue_publish     将草稿加入定时发布队列
 *  - social_publish_queue     查看/触发发布队列
 *  - social_generate_copy     生成爆款文案（小红书/公众号/微博/Twitter 风格模板）
 *  - social_adapter_status    查看各发布平台 adapter 的配置状态
 *
 * 数据持久化：本地 JSON 文件（SOCIAL_DATA_DIR，默认 ./data）
 * 真实发布：通过 adapters.ts 注册的平台 adapter（Twitter/微博/公众号/小红书 webhook 等），
 *           未配置的平台自动回退 dry-run 模拟。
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
import { getAdapter, adapterStatus } from "./adapters.js";

// ---------------------------------------------------------------------------
// 数据层
// ---------------------------------------------------------------------------

const DATA_DIR = process.env.SOCIAL_DATA_DIR || path.resolve(process.cwd(), "data");
const DB_FILE = path.join(DATA_DIR, "social-media.json");

interface CalendarItem {
  id: string;
  date: string; // YYYY-MM-DD
  platform: string;
  topic: string;
  angle?: string;
  status: "planned" | "drafting" | "ready" | "published";
  notes?: string;
  createdAt: string;
}

interface Draft {
  id: string;
  title: string;
  platform: string;
  content: string;
  hashtags: string[];
  media: string[];
  updatedAt: string;
}

interface QueueItem {
  id: string;
  draftId: string;
  platform: string;
  scheduledAt: string; // ISO
  status: "queued" | "published" | "failed";
  result?: string;
}

interface DB {
  calendar: CalendarItem[];
  drafts: Draft[];
  queue: QueueItem[];
}

function loadDB(): DB {
  try {
    if (fs.existsSync(DB_FILE)) {
      return JSON.parse(fs.readFileSync(DB_FILE, "utf-8"));
    }
  } catch {
    // 损坏时重建
  }
  return { calendar: [], drafts: [], queue: [] };
}

function saveDB(db: DB) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), "utf-8");
}

const db = loadDB();

// ---------------------------------------------------------------------------
// 发布：优先走真实 adapter，未配置的平台回退 dry-run
// ---------------------------------------------------------------------------

async function publishToPlatform(
  platform: string,
  draft: Draft
): Promise<{ ok: boolean; result: string }> {
  const adapter = getAdapter(platform);
  if (adapter && adapter.configured()) {
    const r = await adapter.publish({
      title: draft.title,
      content: draft.content,
      hashtags: draft.hashtags,
      media: draft.media,
    });
    return {
      ok: r.ok,
      result: r.result + (r.url ? ` | ${r.url}` : "") + (r.platformId ? ` (id: ${r.platformId})` : ""),
    };
  }
  // dry-run 回退
  const hint = adapter && !adapter.configured() ? `（缺少 ${adapter.missingEnv().join(", ")}，已回退模拟）` : "（该平台无 adapter，已模拟）";
  return {
    ok: true,
    result: `[dry-run] 已模拟发布到 ${platform}：《${draft.title}》（${draft.content.length} 字，${draft.hashtags.length} 个话题标签）${hint}`,
  };
}

// ---------------------------------------------------------------------------
// 爆款文案模板
// ---------------------------------------------------------------------------

const COPY_TEMPLATES: Record<string, (topic: string, points: string[]) => string> = {
  xiaohongshu: (topic, points) => {
    const list = points.map((p, i) => `${["1️⃣","2️⃣","3️⃣","4️⃣","5️⃣"][i] || "•"} ${p}`).join("\n");
    return `姐妹们‼️关于【${topic}】我憋了很久的大招来了🔥\n\n${list}\n\n真的建议收藏⭐反复看，早看早受益！\n评论区扣「${topic}」我发你完整版～`;
  },
  weibo: (topic, points) =>
    `#${topic}# ${points[0] ?? ""} ${points.slice(1).map((p) => `▫️${p}`).join(" ")} 你怎么看？👇`,
  twitter: (topic, points) => {
    const thread = points.map((p, i) => `${i + 1}/ ${p}`).join("\n\n");
    return `🧵 ${topic} — a thread:\n\n${thread}\n\nRT if this helped 🔁`;
  },
  gongzhonghao: (topic, points) => {
    const sections = points.map((p, i) => `## ${i + 1}. ${p}\n\n（展开论述……）`).join("\n\n");
    return `# ${topic}：一篇讲透\n\n**导语**：为什么这个话题值得你花 5 分钟？\n\n${sections}\n\n---\n\n*觉得有用，点个「在看」并转发给需要的人。*`;
  },
};

// ---------------------------------------------------------------------------
// MCP Server
// ---------------------------------------------------------------------------

const server = new Server(
  { name: "social-media-mcp", version: "0.1.0" },
  { capabilities: { tools: {} } }
);

const PLATFORMS = ["xiaohongshu", "weibo", "twitter", "gongzhonghao", "douyin", "bilibili", "other"];
const PLATFORM_ENUM = { type: "string", enum: PLATFORMS, description: "目标平台" };
const COPY_PLATFORM_ENUM = { type: "string", enum: ["xiaohongshu", "weibo", "twitter", "gongzhonghao"] };

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "social_plan_content",
      description: "制定多平台内容计划：给定主题列表、时间范围与平台，自动生成选题日历并入库",
      inputSchema: {
        type: "object",
        properties: {
          topics: { type: "array", items: { type: "string" }, description: "主题列表" },
          startDate: { type: "string", description: "开始日期 YYYY-MM-DD" },
          platforms: { type: "array", items: { type: "string" }, description: "平台列表，默认全部轮换" },
          frequency: { type: "string", enum: ["daily", "weekday", "weekly"], description: "发布频率，默认 daily" },
        },
        required: ["topics", "startDate"],
      },
    },
    {
      name: "social_add_calendar_item",
      description: "向内容日历手动添加一个条目",
      inputSchema: {
        type: "object",
        properties: {
          date: { type: "string" },
          platform: PLATFORM_ENUM,
          topic: { type: "string" },
          angle: { type: "string", description: "切入角度" },
          notes: { type: "string" },
        },
        required: ["date", "platform", "topic"],
      },
    },
    {
      name: "social_list_calendar",
      description: "查看内容日历，可按日期范围/平台/状态过滤",
      inputSchema: {
        type: "object",
        properties: {
          from: { type: "string" },
          to: { type: "string" },
          platform: { type: "string" },
          status: { type: "string" },
        },
      },
    },
    {
      name: "social_create_draft",
      description: "创建或更新一篇发布草稿",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "传入已有 id 则更新，否则新建" },
          title: { type: "string" },
          platform: PLATFORM_ENUM,
          content: { type: "string" },
          hashtags: { type: "array", items: { type: "string" } },
          media: { type: "array", items: { type: "string" }, description: "图片/视频路径或 URL" },
        },
        required: ["title", "platform", "content"],
      },
    },
    {
      name: "social_list_drafts",
      description: "列出草稿箱，可按平台过滤",
      inputSchema: {
        type: "object",
        properties: { platform: { type: "string" } },
      },
    },
    {
      name: "social_queue_publish",
      description: "把草稿加入定时发布队列",
      inputSchema: {
        type: "object",
        properties: {
          draftId: { type: "string" },
          scheduledAt: { type: "string", description: "ISO 时间，如 2025-01-01T09:00:00+08:00" },
        },
        required: ["draftId", "scheduledAt"],
      },
    },
    {
      name: "social_publish_queue",
      description: "查看发布队列；传 action=run 触发所有到期任务（dry-run 模拟发布）",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["list", "run"], description: "默认 list" },
        },
      },
    },
    {
      name: "social_generate_copy",
      description: "按平台风格生成爆款文案模板（小红书/微博/Twitter/公众号）",
      inputSchema: {
        type: "object",
        properties: {
          platform: COPY_PLATFORM_ENUM,
          topic: { type: "string" },
          points: { type: "array", items: { type: "string" }, description: "核心要点（1-5 条）" },
        },
        required: ["platform", "topic", "points"],
      },
    },
    {
      name: "social_adapter_status",
      description: "查看各发布平台 adapter 的配置状态（已配置/缺少哪些环境变量）。发布队列会优先走已配置的真实平台，未配置自动回退 dry-run。",
      inputSchema: { type: "object", properties: {} },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  switch (name) {
    case "social_plan_content": {
      const topics = (args?.topics as string[]) ?? [];
      const startDate = new Date((args?.startDate as string) ?? Date.now());
      const platforms = (args?.platforms as string[]) ?? ["xiaohongshu", "weibo", "gongzhonghao"];
      const frequency = (args?.frequency as string) ?? "daily";

      const created: CalendarItem[] = [];
      const stepDays = frequency === "weekly" ? 7 : 1;
      let dayOffset = 0;
      for (let i = 0; i < topics.length; i++) {
        const d = new Date(startDate);
        d.setDate(d.getDate() + dayOffset);
        if (frequency === "weekday") {
          while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
        }
        const item: CalendarItem = {
          id: randomUUID(),
          date: d.toISOString().slice(0, 10),
          platform: platforms[i % platforms.length],
          topic: topics[i],
          status: "planned",
          createdAt: new Date().toISOString(),
        };
        db.calendar.push(item);
        created.push(item);
        dayOffset += stepDays;
      }
      saveDB(db);
      return {
        content: [{ type: "text", text: `已生成 ${created.length} 条内容计划：\n` + created.map((c) => `- ${c.date} [${c.platform}] ${c.topic}`).join("\n") }],
      };
    }

    case "social_add_calendar_item": {
      const item: CalendarItem = {
        id: randomUUID(),
        date: String(args?.date),
        platform: String(args?.platform),
        topic: String(args?.topic),
        angle: args?.angle as string | undefined,
        notes: args?.notes as string | undefined,
        status: "planned",
        createdAt: new Date().toISOString(),
      };
      db.calendar.push(item);
      saveDB(db);
      return { content: [{ type: "text", text: `已添加日历条目 ${item.id}：${item.date} [${item.platform}] ${item.topic}` }] };
    }

    case "social_list_calendar": {
      let items = [...db.calendar].sort((a, b) => a.date.localeCompare(b.date));
      if (args?.from) items = items.filter((i) => i.date >= String(args.from));
      if (args?.to) items = items.filter((i) => i.date <= String(args.to));
      if (args?.platform) items = items.filter((i) => i.platform === args.platform);
      if (args?.status) items = items.filter((i) => i.status === args.status);
      const text = items.length
        ? items.map((i) => `- ${i.date} [${i.platform}] (${i.status}) ${i.topic}${i.angle ? ` — ${i.angle}` : ""}`).join("\n")
        : "（日历为空）";
      return { content: [{ type: "text", text: `内容日历（${items.length} 条）：\n${text}` }] };
    }

    case "social_create_draft": {
      const id = (args?.id as string) || randomUUID();
      const existing = db.drafts.find((d) => d.id === id);
      const draft: Draft = {
        id,
        title: String(args?.title),
        platform: String(args?.platform),
        content: String(args?.content),
        hashtags: (args?.hashtags as string[]) ?? [],
        media: (args?.media as string[]) ?? [],
        updatedAt: new Date().toISOString(),
      };
      if (existing) Object.assign(existing, draft);
      else db.drafts.push(draft);
      saveDB(db);
      return { content: [{ type: "text", text: `${existing ? "已更新" : "已创建"}草稿 ${id}：《${draft.title}》[${draft.platform}]` }] };
    }

    case "social_list_drafts": {
      let drafts = [...db.drafts];
      if (args?.platform) drafts = drafts.filter((d) => d.platform === args.platform);
      const text = drafts.length
        ? drafts.map((d) => `- ${d.id} [${d.platform}] 《${d.title}》 (${d.content.length}字, 更新于 ${d.updatedAt})`).join("\n")
        : "（草稿箱为空）";
      return { content: [{ type: "text", text: `草稿箱（${drafts.length} 篇）：\n${text}` }] };
    }

    case "social_queue_publish": {
      const draft = db.drafts.find((d) => d.id === args?.draftId);
      if (!draft) {
        return { content: [{ type: "text", text: `草稿 ${args?.draftId} 不存在` }], isError: true };
      }
      const item: QueueItem = {
        id: randomUUID(),
        draftId: draft.id,
        platform: draft.platform,
        scheduledAt: String(args?.scheduledAt),
        status: "queued",
      };
      db.queue.push(item);
      saveDB(db);
      return { content: [{ type: "text", text: `已入队 ${item.id}：《${draft.title}》将于 ${item.scheduledAt} 发布到 ${item.platform}` }] };
    }

    case "social_publish_queue": {
      const action = (args?.action as string) ?? "list";
      if (action === "run") {
        const now = new Date();
        const due = db.queue.filter((q) => q.status === "queued" && new Date(q.scheduledAt) <= now);
        const results: string[] = [];
        for (const q of due) {
          const draft = db.drafts.find((d) => d.id === q.draftId);
          if (!draft) {
            q.status = "failed";
            q.result = "草稿不存在";
            continue;
          }
          const r = await publishToPlatform(q.platform, draft);
          q.status = r.ok ? "published" : "failed";
          q.result = r.result;
          results.push(r.result);
          const cal = db.calendar.find((c) => c.topic === draft.title);
          if (cal) cal.status = "published";
        }
        saveDB(db);
        return {
          content: [{ type: "text", text: due.length ? `已执行 ${due.length} 个发布任务：\n${results.join("\n")}` : "没有到期的发布任务" }],
        };
      }
      const text = db.queue.length
        ? db.queue.map((q) => `- ${q.id} [${q.platform}] ${q.scheduledAt} (${q.status})${q.result ? ` — ${q.result}` : ""}`).join("\n")
        : "（队列为空）";
      return { content: [{ type: "text", text: `发布队列（${db.queue.length} 条）：\n${text}` }] };
    }

    case "social_generate_copy": {
      const platform = String(args?.platform);
      const topic = String(args?.topic);
      const points = ((args?.points as string[]) ?? []).slice(0, 5);
      const tpl = COPY_TEMPLATES[platform];
      if (!tpl) {
        return { content: [{ type: "text", text: `平台 ${platform} 暂无模板，可选：${Object.keys(COPY_TEMPLATES).join(", ")}` }], isError: true };
      }
      return { content: [{ type: "text", text: tpl(topic, points) }] };
    }

    case "social_adapter_status": {
      const rows = adapterStatus();
      const text = rows
        .map((r) => {
          if (r.configured) return `✅ ${r.platform} — 已配置（真实发布）`;
          return `⚪ ${r.platform} — 未配置（dry-run），缺少: ${r.missingEnv.join(", ")}`;
        })
        .join("\n");
      return { content: [{ type: "text", text: `发布平台 adapter 状态：\n${text}\n\n提示：配置环境变量后重启 server 生效，发布队列会自动走真实平台。` }] };
    }

    default:
      return { content: [{ type: "text", text: `未知工具: ${name}` }], isError: true };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
console.error("[social-media-mcp] server started on stdio");

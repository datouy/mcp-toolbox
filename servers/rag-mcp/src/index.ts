/**
 * rag-mcp —— RAG 检索 MCP Server
 *
 * 工具列表：
 *  - rag_ingest_file    摄入本地文件（.md/.txt），分块并建立索引
 *  - rag_ingest_text    直接摄入文本
 *  - rag_search         检索知识库（向量相似度优先，未配置 embedding 时自动降级 BM25）
 *  - rag_ask            基于检索结果生成带引用的回答（需配置 chat 模型，否则返回拼接上下文）
 *  - rag_list_docs      列出已摄入文档
 *  - rag_delete_doc     删除文档及其分块
 *  - rag_stats          知识库统计
 *
 * 存储：本地 JSON 索引（RAG_DATA_DIR，默认 ./data）
 * Embedding：OpenAI 兼容接口（RAG_EMBED_*），未配置时用纯本地 BM25，零依赖可用。
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { randomUUID, createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// ---------------------------------------------------------------------------
// 配置
// ---------------------------------------------------------------------------

const DATA_DIR = process.env.RAG_DATA_DIR || path.resolve(process.cwd(), "data");
const INDEX_FILE = path.join(DATA_DIR, "rag-index.json");

const EMBED_BASE_URL = process.env.RAG_EMBED_BASE_URL || "";
const EMBED_API_KEY = process.env.RAG_EMBED_API_KEY || "";
const EMBED_MODEL = process.env.RAG_EMBED_MODEL || "text-embedding-3-small";
const USE_EMBED = !!(EMBED_BASE_URL && EMBED_API_KEY);

const CHAT_BASE_URL = process.env.RAG_CHAT_BASE_URL || "";
const CHAT_API_KEY = process.env.RAG_CHAT_API_KEY || "";
const CHAT_MODEL = process.env.RAG_CHAT_MODEL || "";
const USE_CHAT = !!(CHAT_BASE_URL && CHAT_API_KEY && CHAT_MODEL);

// ---------------------------------------------------------------------------
// 数据层
// ---------------------------------------------------------------------------

interface Chunk {
  id: string;
  docId: string;
  index: number;
  text: string;
  embedding?: number[];
}

interface Doc {
  id: string;
  title: string;
  source: string; // 文件路径或 "inline"
  chunkCount: number;
  createdAt: string;
}

interface Index {
  docs: Doc[];
  chunks: Chunk[];
}

function loadIndex(): Index {
  try {
    if (fs.existsSync(INDEX_FILE)) return JSON.parse(fs.readFileSync(INDEX_FILE, "utf-8"));
  } catch {
    // 重建
  }
  return { docs: [], chunks: [] };
}

function saveIndex(idx: Index) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(INDEX_FILE, JSON.stringify(idx), "utf-8");
}

let index = loadIndex();

// ---------------------------------------------------------------------------
// 分块
// ---------------------------------------------------------------------------

function splitChunks(text: string, size = 500, overlap = 80): string[] {
  const chunks: string[] = [];
  const clean = text.replace(/\r\n/g, "\n");
  let i = 0;
  while (i < clean.length) {
    chunks.push(clean.slice(i, i + size));
    i += size - overlap;
  }
  return chunks.filter((c) => c.trim().length > 0);
}

// ---------------------------------------------------------------------------
// Embedding（OpenAI 兼容）与 BM25 降级
// ---------------------------------------------------------------------------

async function embed(texts: string[]): Promise<number[][] | null> {
  if (!USE_EMBED) return null;
  try {
    const res = await fetch(`${EMBED_BASE_URL}/embeddings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${EMBED_API_KEY}` },
      body: JSON.stringify({ model: EMBED_MODEL, input: texts }),
    });
    const data = (await res.json()) as { data?: { embedding: number[] }[] };
    return data.data?.map((d) => d.embedding) ?? null;
  } catch {
    return null; // 失败自动降级 BM25
  }
}

function cosineSim(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}

// 轻量 BM25：中英文混合按 2-gram + 英文单词切词
function tokenize(text: string): string[] {
  const tokens: string[] = [];
  const lower = text.toLowerCase();
  const enWords = lower.match(/[a-z0-9_]+/g) ?? [];
  tokens.push(...enWords);
  const zhChars = lower.replace(/[a-z0-9_\s]/g, "").split("");
  for (let i = 0; i < zhChars.length - 1; i++) tokens.push(zhChars[i] + zhChars[i + 1]);
  tokens.push(...zhChars);
  return tokens;
}

function bm25Search(query: string, chunks: Chunk[], topK: number): { chunk: Chunk; score: number }[] {
  const qTokens = tokenize(query);
  const k1 = 1.5, b = 0.75;
  const avgLen = chunks.reduce((s, c) => s + tokenize(c.text).length, 0) / (chunks.length || 1);
  const df = new Map<string, number>();
  const chunkTokens = chunks.map((c) => tokenize(c.text));
  for (const toks of chunkTokens) {
    const uniq = new Set(toks);
    for (const t of uniq) df.set(t, (df.get(t) ?? 0) + 1);
  }
  const N = chunks.length || 1;
  const scored = chunks.map((chunk, ci) => {
    const toks = chunkTokens[ci];
    const tf = new Map<string, number>();
    for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
    let score = 0;
    for (const qt of qTokens) {
      const f = tf.get(qt) ?? 0;
      if (f === 0) continue;
      const idf = Math.log((N - (df.get(qt) ?? 0) + 0.5) / ((df.get(qt) ?? 0) + 0.5) + 1);
      score += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + (b * toks.length) / (avgLen || 1)));
    }
    return { chunk, score };
  });
  return scored.sort((a, b2) => b2.score - a.score).slice(0, topK).filter((s) => s.score > 0);
}

async function search(query: string, topK: number): Promise<{ chunk: Chunk; score: number; mode: string }[]> {
  if (index.chunks.length === 0) return [];
  if (USE_EMBED) {
    const qEmb = await embed([query]);
    if (qEmb && qEmb[0] && index.chunks.some((c) => c.embedding)) {
      return index.chunks
        .filter((c) => c.embedding)
        .map((c) => ({ chunk: c, score: cosineSim(qEmb[0], c.embedding!), mode: "vector" }))
        .sort((a, b2) => b2.score - a.score)
        .slice(0, topK);
    }
  }
  return bm25Search(query, index.chunks, topK).map((s) => ({ ...s, mode: "bm25" }));
}

// ---------------------------------------------------------------------------
// 摄入
// ---------------------------------------------------------------------------

async function ingest(title: string, text: string, source: string): Promise<Doc> {
  const docId = randomUUID();
  const parts = splitChunks(text);
  const embeddings = await embed(parts);
  const chunks: Chunk[] = parts.map((t, i) => ({
    id: randomUUID(),
    docId,
    index: i,
    text: t,
    embedding: embeddings?.[i],
  }));
  const doc: Doc = {
    id: docId,
    title,
    source,
    chunkCount: chunks.length,
    createdAt: new Date().toISOString(),
  };
  index.docs.push(doc);
  index.chunks.push(...chunks);
  saveIndex(index);
  return doc;
}

// ---------------------------------------------------------------------------
// MCP Server
// ---------------------------------------------------------------------------

const server = new Server(
  { name: "rag-mcp", version: "0.1.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "rag_ingest_file",
      description: "摄入本地文件（.md/.txt）到知识库，自动分块并建索引",
      inputSchema: {
        type: "object",
        properties: {
          filePath: { type: "string", description: "文件绝对路径" },
          title: { type: "string", description: "文档标题，默认取文件名" },
        },
        required: ["filePath"],
      },
    },
    {
      name: "rag_ingest_text",
      description: "直接摄入一段文本到知识库",
      inputSchema: {
        type: "object",
        properties: {
          title: { type: "string" },
          text: { type: "string" },
        },
        required: ["title", "text"],
      },
    },
    {
      name: "rag_search",
      description: "检索知识库，返回 topK 个相关分块（含来源与分数）",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string" },
          topK: { type: "number", default: 5 },
        },
        required: ["query"],
      },
    },
    {
      name: "rag_ask",
      description: "检索 + 生成：基于知识库内容回答问题并附引用。配置 chat 模型时由 LLM 生成，否则返回拼接的引用上下文。",
      inputSchema: {
        type: "object",
        properties: {
          question: { type: "string" },
          topK: { type: "number", default: 5 },
        },
        required: ["question"],
      },
    },
    {
      name: "rag_list_docs",
      description: "列出知识库中所有文档",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "rag_delete_doc",
      description: "按文档 id 删除文档及其全部分块",
      inputSchema: {
        type: "object",
        properties: { docId: { type: "string" } },
        required: ["docId"],
      },
    },
    {
      name: "rag_stats",
      description: "知识库统计：文档数、分块数、检索模式（vector/bm25）、索引文件大小",
      inputSchema: { type: "object", properties: {} },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case "rag_ingest_file": {
        const filePath = String(args?.filePath);
        if (!fs.existsSync(filePath)) {
          return { content: [{ type: "text", text: `文件不存在: ${filePath}` }], isError: true };
        }
        const text = fs.readFileSync(filePath, "utf-8");
        const title = (args?.title as string) || path.basename(filePath);
        const doc = await ingest(title, text, filePath);
        return { content: [{ type: "text", text: `已摄入文档「${doc.title}」：${doc.chunkCount} 个分块（id: ${doc.id}）` }] };
      }

      case "rag_ingest_text": {
        const doc = await ingest(String(args?.title), String(args?.text), "inline");
        return { content: [{ type: "text", text: `已摄入文本「${doc.title}」：${doc.chunkCount} 个分块（id: ${doc.id}）` }] };
      }

      case "rag_search": {
        const results = await search(String(args?.query), (args?.topK as number) ?? 5);
        if (results.length === 0) return { content: [{ type: "text", text: "没有命中结果（知识库可能为空，先用 rag_ingest_file / rag_ingest_text 摄入文档）" }] };
        const text = results
          .map((r, i) => {
            const doc = index.docs.find((d) => d.id === r.chunk.docId);
            return `--- [${i + 1}] 分数 ${r.score.toFixed(4)} (${r.mode}) | 来源: ${doc?.title ?? "?"} 分块#${r.chunk.index} ---\n${r.chunk.text}`;
          })
          .join("\n\n");
        return { content: [{ type: "text", text }] };
      }

      case "rag_ask": {
        const question = String(args?.question);
        const results = await search(question, (args?.topK as number) ?? 5);
        if (results.length === 0) {
          return { content: [{ type: "text", text: "知识库中没有相关内容，请先摄入文档。" }] };
        }
        const context = results
          .map((r, i) => {
            const doc = index.docs.find((d) => d.id === r.chunk.docId);
            return `[引用${i + 1}｜${doc?.title ?? "?"}] ${r.chunk.text}`;
          })
          .join("\n\n");

        if (!USE_CHAT) {
          return {
            content: [{
              type: "text",
              text: `（未配置 chat 模型，返回检索上下文供直接阅读）\n\n问题：${question}\n\n${context}`,
            }],
          };
        }

        const res = await fetch(`${CHAT_BASE_URL}/chat/completions`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${CHAT_API_KEY}` },
          body: JSON.stringify({
            model: CHAT_MODEL,
            messages: [
              { role: "system", content: "你是知识库问答助手。仅基于给定上下文回答，标注引用编号（如 [引用1]）。上下文不足时明确说明。" },
              { role: "user", content: `上下文：\n${context}\n\n问题：${question}` },
            ],
          }),
        });
        const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
        const answer = data.choices?.[0]?.message?.content ?? "（chat 模型无响应）";
        return { content: [{ type: "text", text: `${answer}\n\n---\n引用来源：\n${results.map((r, i) => `[引用${i + 1}] ${index.docs.find((d) => d.id === r.chunk.docId)?.title ?? "?"}`).join("\n")}` }] };
      }

      case "rag_list_docs": {
        const text = index.docs.length
          ? index.docs.map((d) => `- ${d.id} 《${d.title}》(${d.chunkCount} 块, ${d.source}, ${d.createdAt})`).join("\n")
          : "（知识库为空）";
        return { content: [{ type: "text", text: `文档列表（${index.docs.length}）：\n${text}` }] };
      }

      case "rag_delete_doc": {
        const docId = String(args?.docId);
        const before = index.chunks.length;
        const doc = index.docs.find((d) => d.id === docId);
        index.docs = index.docs.filter((d) => d.id !== docId);
        index.chunks = index.chunks.filter((c) => c.docId !== docId);
        saveIndex(index);
        return {
          content: [{ type: "text", text: doc ? `已删除「${doc.title}」及 ${before - index.chunks.length} 个分块` : `文档 ${docId} 不存在` }],
          isError: !doc,
        };
      }

      case "rag_stats": {
        const fileSize = fs.existsSync(INDEX_FILE) ? fs.statSync(INDEX_FILE).size : 0;
        const vectorized = index.chunks.filter((c) => c.embedding).length;
        return {
          content: [{
            type: "text",
            text: [
              `文档数: ${index.docs.length}`,
              `分块数: ${index.chunks.length}（已向量化 ${vectorized}）`,
              `检索模式: ${USE_EMBED ? `vector (${EMBED_MODEL})，失败时降级 bm25` : "bm25（未配置 embedding）"}`,
              `问答生成: ${USE_CHAT ? `启用 (${CHAT_MODEL})` : "未配置，rag_ask 返回拼接上下文"}`,
              `索引文件: ${INDEX_FILE} (${(fileSize / 1024).toFixed(1)} KB)`,
              `索引校验: ${createHash("md5").update(JSON.stringify(index.docs)).digest("hex").slice(0, 8)}`,
            ].join("\n"),
          }],
        };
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
console.error(`[rag-mcp] server started on stdio (mode: ${USE_EMBED ? "vector" : "bm25"})`);

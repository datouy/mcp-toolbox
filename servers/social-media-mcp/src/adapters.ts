/**
 * adapters.ts —— 真实平台发布 adapter
 *
 * 把 social-media-mcp 的 dry-run 发布升级为真实发布。
 * 每个平台一个 adapter，注册到 ADAPTERS 表即可被发布队列调用。
 *
 * 支持平台与所需环境变量：
 *
 * | platform    | 实现方式                     | 环境变量 |
 * |-------------|------------------------------|----------|
 * | twitter     | Twitter/X API v2 (OAuth1.0a) | TWITTER_API_KEY / TWITTER_API_SECRET / TWITTER_ACCESS_TOKEN / TWITTER_ACCESS_SECRET |
 * | weibo       | 微博开放平台                  | WEIBO_ACCESS_TOKEN |
 * | gongzhonghao| 公众号草稿+发布               | WECHAT_APPID / WECHAT_APPSECRET |
 * | xiaohongshu | 自定义 webhook 桥接           | XHS_WEBHOOK_URL / XHS_WEBHOOK_SECRET |
 * | douyin      | 自定义 webhook 桥接           | DOUYIN_WEBHOOK_URL |
 * | bilibili    | 自定义 webhook 桥接           | BILIBILI_WEBHOOK_URL |
 * | webhook     | 通用 webhook（任意平台兜底）   | SOCIAL_WEBHOOK_URL |
 *
 * 小红书/抖音/B站没有公开发布 API，走 webhook 桥接到你自己的自动化服务
 * （如浏览器扩展、Playwright 脚本、或第三方 RPA），webhook 收到标准载荷后执行真实发布。
 *
 * 未配置某平台凭证时，该平台发布返回明确的 missing-config 错误，不影响其他平台。
 */

import crypto from "node:crypto";

// ---------------------------------------------------------------------------
// 类型
// ---------------------------------------------------------------------------

export interface PublishPayload {
  title: string;
  content: string;
  hashtags: string[];
  media: string[]; // 本地路径或 URL
}

export interface PublishResult {
  ok: boolean;
  result: string;
  platformId?: string; // 平台侧的内容 ID（tweet id / 微博 id / msgid ...）
  url?: string;        // 可访问的内容链接
}

export interface Adapter {
  platform: string;
  configured(): boolean;
  missingEnv(): string[];
  publish(payload: PublishPayload): Promise<PublishResult>;
}

// ---------------------------------------------------------------------------
// 工具
// ---------------------------------------------------------------------------

function env(name: string): string {
  return process.env[name] ?? "";
}

function missingEnvError(platform: string, vars: string[]): PublishResult {
  return {
    ok: false,
    result: `[${platform}] 未配置环境变量：${vars.join(", ")}。请在该平台的 adapter 配置后重试。`,
  };
}

function fmtHashtags(tags: string[], prefix = "#", suffix = "#"): string {
  return tags.map((t) => `${prefix}${t}${suffix}`).join(" ");
}

// ---------------------------------------------------------------------------
// Twitter / X（API v2，OAuth 1.0a 用户上下文）
// ---------------------------------------------------------------------------

function oauth1Header(
  method: string,
  url: string,
  consumerKey: string,
  consumerSecret: string,
  token: string,
  tokenSecret: string,
  extraParams: Record<string, string> = {}
): string {
  const oauthParams: Record<string, string> = {
    oauth_consumer_key: consumerKey,
    oauth_nonce: crypto.randomBytes(16).toString("hex"),
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: Math.floor(Date.now() / 1000).toString(),
    oauth_token: token,
    oauth_version: "1.0",
  };
  const all = { ...oauthParams, ...extraParams };
  const paramString = Object.keys(all)
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(all[k])}`)
    .join("&");
  const baseString = [method.toUpperCase(), encodeURIComponent(url), encodeURIComponent(paramString)].join("&");
  const signingKey = `${encodeURIComponent(consumerSecret)}&${encodeURIComponent(tokenSecret)}`;
  const signature = crypto.createHmac("sha1", signingKey).update(baseString).digest("base64");
  oauthParams["oauth_signature"] = signature;
  return (
    "OAuth " +
    Object.keys(oauthParams)
      .sort()
      .map((k) => `${encodeURIComponent(k)}="${encodeURIComponent(oauthParams[k])}"`)
      .join(", ")
  );
}

const twitterAdapter: Adapter = {
  platform: "twitter",
  missingEnv: () =>
    ["TWITTER_API_KEY", "TWITTER_API_SECRET", "TWITTER_ACCESS_TOKEN", "TWITTER_ACCESS_SECRET"].filter((v) => !env(v)),
  configured() {
    return this.missingEnv().length === 0;
  },
  async publish(payload) {
    if (!this.configured()) return missingEnvError("twitter", this.missingEnv());

    // 截断到 280 字符（含标签）
    const tags = payload.hashtags.map((t) => `#${t}`).join(" ");
    let text = payload.title ? `${payload.title}\n\n${payload.content}` : payload.content;
    if (tags) text += `\n\n${tags}`;
    if (text.length > 280) text = text.slice(0, 277) + "...";

    const url = "https://api.twitter.com/2/tweets";
    const auth = oauth1Header(
      "POST",
      url,
      env("TWITTER_API_KEY"),
      env("TWITTER_API_SECRET"),
      env("TWITTER_ACCESS_TOKEN"),
      env("TWITTER_ACCESS_SECRET")
    );
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    const data = (await res.json()) as { data?: { id: string }; detail?: string; title?: string };
    if (!res.ok || !data.data?.id) {
      return { ok: false, result: `[twitter] 发布失败: ${data.detail ?? data.title ?? res.status}` };
    }
    const id = data.data.id;
    return { ok: true, result: `[twitter] 已发布 tweet ${id}`, platformId: id, url: `https://twitter.com/i/web/status/${id}` };
  },
};

// ---------------------------------------------------------------------------
// 微博（开放平台 statuses/share 接口，带图片时走 upload_url_text）
// ---------------------------------------------------------------------------

const weiboAdapter: Adapter = {
  platform: "weibo",
  missingEnv: () => ["WEIBO_ACCESS_TOKEN"].filter((v) => !env(v)),
  configured() {
    return this.missingEnv().length === 0;
  },
  async publish(payload) {
    if (!this.configured()) return missingEnvError("weibo", this.missingEnv());
    const token = env("WEIBO_ACCESS_TOKEN");

    const tags = fmtHashtags(payload.hashtags);
    let status = `${payload.title} ${payload.content} ${tags}`.trim();
    if (status.length > 140 * 2) status = status.slice(0, 279) + "…"; // 微博长文本阈值

    // statuses/share 支持 urlencoded + 图片 url 参数
    const body = new URLSearchParams({ access_token: token, status });
    const res = await fetch("https://api.weibo.com/2/statuses/share.json", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    const data = (await res.json()) as { id?: number; error?: string; error_code?: number };
    if (data.error) {
      return { ok: false, result: `[weibo] 发布失败: ${data.error_code} ${data.error}` };
    }
    const id = String(data.id ?? "");
    return { ok: true, result: `[weibo] 已发布微博 id=${id}`, platformId: id, url: `https://weibo.com/detail/${id}` };
  },
};

// ---------------------------------------------------------------------------
// 微信公众号（草稿箱 → freepublish）
// 注意：公众号发布是「草稿→发布」两段式，这里自动合并为一键发布。
// 图文正文用 content 包一层简单 HTML，封面 thumb_media_id 可选。
// ---------------------------------------------------------------------------

const WECHAT_API = "https://api.weixin.qq.com";
let wechatTokenCache: { token: string; expiresAt: number } | null = null;

async function wechatToken(): Promise<string> {
  const now = Date.now();
  if (wechatTokenCache && wechatTokenCache.expiresAt > now + 60_000) return wechatTokenCache.token;
  const url = `${WECHAT_API}/cgi-bin/token?grant_type=client_credential&appid=${env("WECHAT_APPID")}&secret=${env("WECHAT_APPSECRET")}`;
  const data = (await (await fetch(url)).json()) as { access_token?: string; expires_in?: number; errmsg?: string };
  if (!data.access_token) throw new Error(data.errmsg ?? "获取公众号 token 失败");
  wechatTokenCache = { token: data.access_token, expiresAt: now + (data.expires_in ?? 7200) * 1000 };
  return wechatTokenCache.token;
}

const gongzhonghaoAdapter: Adapter = {
  platform: "gongzhonghao",
  missingEnv: () => ["WECHAT_APPID", "WECHAT_APPSECRET"].filter((v) => !env(v)),
  configured() {
    return this.missingEnv().length === 0;
  },
  async publish(payload) {
    if (!this.configured()) return missingEnvError("gongzhonghao", this.missingEnv());
    const token = await wechatToken();

    // 1. 建草稿
    const html = `<h1>${payload.title}</h1>${payload.content
      .split("\n")
      .filter(Boolean)
      .map((p) => `<p>${p}</p>`)
      .join("")}<p>${payload.hashtags.map((t) => `#${t}`).join(" ")}</p>`;
    const draftRes = (await (
      await fetch(`${WECHAT_API}/cgi-bin/draft/add?access_token=${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          articles: [
            {
              title: payload.title,
              content: html,
              digest: payload.content.slice(0, 120),
              thumb_media_id: env("WECHAT_DEFAULT_THUMB_MEDIA_ID") || undefined,
            },
          ],
        }),
      })
    ).json()) as { media_id?: string; errmsg?: string };
    if (!draftRes.media_id) {
      return { ok: false, result: `[gongzhonghao] 建草稿失败: ${draftRes.errmsg ?? "unknown"}` };
    }

    // 2. 发布
    const pubRes = (await (
      await fetch(`${WECHAT_API}/cgi-bin/freepublish/submit?access_token=${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ media_id: draftRes.media_id }),
      })
    ).json()) as { publish_id?: number; errmsg?: string; errcode?: number };
    if (pubRes.errcode && pubRes.errcode !== 0) {
      return { ok: false, result: `[gongzhonghao] 发布失败: ${pubRes.errcode} ${pubRes.errmsg}` };
    }
    return {
      ok: true,
      result: `[gongzhonghao] 已提交发布 publish_id=${pubRes.publish_id}（草稿 ${draftRes.media_id}）`,
      platformId: String(pubRes.publish_id ?? draftRes.media_id),
    };
  },
};

// ---------------------------------------------------------------------------
// Webhook 桥接（小红书 / 抖音 / B站 / 任意平台兜底）
// 载荷标准化，你自己的自动化端收到后执行真实发布。
// ---------------------------------------------------------------------------

function makeWebhookAdapter(platform: string, urlEnv: string, secretEnv?: string): Adapter {
  return {
    platform,
    missingEnv: () => [urlEnv].filter((v) => !env(v)),
    configured() {
      return this.missingEnv().length === 0;
    },
    async publish(payload) {
      if (!this.configured()) return missingEnvError(platform, this.missingEnv());
      const url = env(urlEnv);
      const body = JSON.stringify({
        platform,
        title: payload.title,
        content: payload.content,
        hashtags: payload.hashtags,
        media: payload.media,
        timestamp: new Date().toISOString(),
      });
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (secretEnv && env(secretEnv)) {
        headers["X-Signature"] = crypto.createHmac("sha256", env(secretEnv)).update(body).digest("hex");
      }
      const res = await fetch(url, { method: "POST", headers, body });
      if (!res.ok) return { ok: false, result: `[${platform}] webhook 失败: HTTP ${res.status}` };
      const data = (await res.json().catch(() => ({}))) as { id?: string; url?: string };
      return {
        ok: true,
        result: `[${platform}] 已通过 webhook 提交发布`,
        platformId: data.id,
        url: data.url,
      };
    },
  };
}

// ---------------------------------------------------------------------------
// 注册表
// ---------------------------------------------------------------------------

export const ADAPTERS: Record<string, Adapter> = {
  twitter: twitterAdapter,
  weibo: weiboAdapter,
  gongzhonghao: gongzhonghaoAdapter,
  xiaohongshu: makeWebhookAdapter("xiaohongshu", "XHS_WEBHOOK_URL", "XHS_WEBHOOK_SECRET"),
  douyin: makeWebhookAdapter("douyin", "DOUYIN_WEBHOOK_URL"),
  bilibili: makeWebhookAdapter("bilibili", "BILIBILI_WEBHOOK_URL"),
  webhook: makeWebhookAdapter("webhook", "SOCIAL_WEBHOOK_URL", "SOCIAL_WEBHOOK_SECRET"),
};

/** 获取某平台的 adapter；未注册返回 undefined */
export function getAdapter(platform: string): Adapter | undefined {
  return ADAPTERS[platform];
}

/** 列出所有平台及其配置状态（供工具/诊断用） */
export function adapterStatus(): { platform: string; configured: boolean; missingEnv: string[] }[] {
  return Object.values(ADAPTERS).map((a) => ({
    platform: a.platform,
    configured: a.configured(),
    missingEnv: a.missingEnv(),
  }));
}

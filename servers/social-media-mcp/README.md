# @datouy/social-media-mcp

社媒自动化 MCP Server：内容计划、选题日历、草稿箱、定时发布队列、爆款文案模板，以及**真实平台发布 adapter**（Twitter / 微博 / 公众号 / 小红书 / 抖音 / B站 webhook）。

## 安装

```json
{
  "mcpServers": {
    "social-media": { "command": "npx", "args": ["-y", "@datouy/social-media-mcp"] }
  }
}
```

## 工具（9）

`social_plan_content` · `social_add_calendar_item` · `social_list_calendar` · `social_create_draft` · `social_list_drafts` · `social_queue_publish` · `social_publish_queue` · `social_generate_copy` · `social_adapter_status`

## 真实平台发布

默认 dry-run。配置环境变量后自动真实发布：

- Twitter: `TWITTER_API_KEY` / `TWITTER_API_SECRET` / `TWITTER_ACCESS_TOKEN` / `TWITTER_ACCESS_SECRET`
- 微博: `WEIBO_ACCESS_TOKEN`
- 公众号: `WECHAT_APPID` / `WECHAT_APPSECRET`
- 小红书/抖音/B站: `XHS_WEBHOOK_URL` / `DOUYIN_WEBHOOK_URL` / `BILIBILI_WEBHOOK_URL`（webhook 桥接，带 HMAC 签名）

用 `social_adapter_status` 查看各平台配置状态。

完整文档见仓库 README。

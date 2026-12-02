# @datouy/wechat-mcp

微信生态 MCP Server：公众号草稿/发布、素材上传、自定义菜单、模板消息、数据看板。未配置凭证自动进入 mock 模式，便于本地调试。

## 安装

```json
{
  "mcpServers": {
    "wechat": {
      "command": "npx",
      "args": ["-y", "@datouy/wechat-mcp"],
      "env": { "WECHAT_APPID": "你的AppID", "WECHAT_APPSECRET": "你的AppSecret" }
    }
  }
}
```

不配 `WECHAT_APPID`/`WECHAT_APPSECRET` 也能跑（mock 模式）。

## 工具（9）

`wechat_get_token` · `wechat_create_draft` · `wechat_list_drafts` · `wechat_publish_draft` · `wechat_upload_media` · `wechat_set_menu` · `wechat_get_menu` · `wechat_send_template` · `wechat_get_stats`

完整文档见仓库 README。

# @datouy/rag-mcp

RAG 检索 MCP Server：文档摄入、分块索引、向量/BM25 混合检索、带引用的问答。**零依赖开箱即用**（本地 BM25），可选 OpenAI 兼容 embedding/chat 增强为向量检索 + LLM 生成。

## 安装

```json
{
  "mcpServers": {
    "rag": { "command": "npx", "args": ["-y", "@datouy/rag-mcp"] }
  }
}
```

增强配置（可选）：

```json
"env": {
  "RAG_EMBED_API_KEY": "sk-...",
  "RAG_CHAT_API_KEY": "sk-...",
  "RAG_CHAT_MODEL": "gpt-4o-mini"
}
```

## 工具（7）

`rag_ingest_file` · `rag_ingest_text` · `rag_search` · `rag_ask` · `rag_list_docs` · `rag_delete_doc` · `rag_stats`

完整文档见仓库 README。

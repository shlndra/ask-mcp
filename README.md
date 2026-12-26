# ask-mcp

Stateless **Model Context Protocol (MCP)** server where AI clients ask natural-language questions and receive grounded, cited answers over curated knowledge corpora or any public GitHub repository. Supports both **Streamable HTTP** (`POST /api/mcp`) and local **stdio** (`scripts/stdio.ts`) over identical JSON-RPC 2.0 handlers.

**Live server & inspector:** https://ask-mcp.vercel.app  
**MCP HTTP endpoint:** `https://ask-mcp.vercel.app/api/mcp`

## Exposed Capabilities

### Tools (`tools/list`, `tools/call`)

| Tool | Purpose | Key arguments |
|---|---|---|
| `ask_question` | Returns a grounded, cited answer with confidence score and abstention check | `question`, `corpus?`, `topK?` |
| `search_knowledge` | Raw hybrid (BM25 + TF-IDF cosine via RRF), BM25, or cosine search | `query`, `corpus?`, `mode?`, `topK?` |
| `ask_github_repo` | Fetches docs/source from a public GitHub repo (SSRF-guarded) and answers with cited excerpts | `repo`, `question`, `branch?`, `filePath?` |
| `list_corpora` | Lists built-in corpora, chunk counts, documents, and example prompts | — |
| `get_document` | Reads full Markdown text of a specific document | `corpus`, `docId` |

### Resources & Prompts
- `resources/list` / `resources/read`: exposes every corpus document as `knowledge://<corpus>/<docId>`.
- `prompts/list` / `prompts/get`: provides `grounded_qa` and `repo_onboarding` workflow templates.

## Client Configuration

### Antigravity (`~/.gemini/config/mcp_config.json`)
```json
{
  "mcpServers": {
    "ask-mcp": { "url": "https://ask-mcp.vercel.app/api/mcp" }
  }
}
```

### Cursor (`~/.cursor/mcp.json`)
```json
{
  "mcpServers": {
    "ask-mcp": { "url": "https://ask-mcp.vercel.app/api/mcp" }
  }
}
```

### VS Code (`.vscode/mcp.json`)
```json
{
  "servers": {
    "ask-mcp": { "type": "http", "url": "https://ask-mcp.vercel.app/api/mcp" }
  }
}
```

### Claude Desktop (local `stdio`)
```json
{
  "mcpServers": {
    "ask-mcp": {
      "command": "npx",
      "args": ["tsx", "/path/to/ask-mcp/scripts/stdio.ts"]
    }
  }
}
```

### Direct JSON-RPC (`curl`)
```bash
curl -sS -X POST https://ask-mcp.vercel.app/api/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"ask_question","arguments":{"question":"How does tiny-gpt serialize checkpoints?","corpus":"shlndra_projects"}}}'
```

## Protocol & Safety Notes

- Negotiates `2025-03-26` and `2024-11-05` protocol versions on `initialize`.
- Notifications (no `id`) return HTTP `202 Accepted` with an empty body.
- Supports single objects and JSON-RPC 2.0 batch arrays.
- Standard error codes (`-32700` parse, `-32600` invalid request, `-32601` method not found, `-32602` invalid params); tool failures return `isError: true` so calling models can recover.
- `ask_github_repo` allows only validated `github.com/<owner>/<repo>` targets (`api.github.com` / `raw.githubusercontent.com`), 8s timeouts, and ≤100 KB files.

## Local Development

```bash
npm ci
npm run typecheck
npm test        # JSON-RPC lifecycle, tools, resources, prompts, abstention & SSRF guards
npm run stdio   # Run newline-delimited JSON-RPC over stdin/stdout
npm run dev     # http://localhost:3000
```

## License

MIT

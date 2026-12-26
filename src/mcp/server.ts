import { CORPORA } from "./corpora";
import { answerGitHubRepoQuestion } from "./github-qa";
import { QAIndex } from "./qa-engine";
import type {
  Corpus,
  JsonRpcError,
  JsonRpcRequest,
  JsonRpcResponse,
  MCPPromptDefinition,
  MCPResourceDefinition,
  MCPToolDefinition,
} from "./types";

const SUPPORTED_VERSIONS = ["2025-03-26", "2024-11-05"];
export const SERVER_INFO = {
  name: "ask-mcp",
  version: "1.0.0",
};

const corpusMap = new Map<string, Corpus>(CORPORA.map((c) => [c.id, c]));
const indexMap = new Map<string, QAIndex>(
  CORPORA.map((c) => [c.id, new QAIndex(c.id, c.documents)])
);

export const MCP_TOOLS: MCPToolDefinition[] = [
  {
    name: "ask_question",
    description:
      "Ask a natural-language question against a grounded knowledge corpus (defaults to searching all built-in corpora when corpus is omitted) and receive a cited answer with confidence and abstention status.",
    inputSchema: {
      type: "object",
      properties: {
        question: {
          type: "string",
          description: "The question to answer from grounded documents.",
        },
        corpus: {
          type: "string",
          enum: ["all", "mcp_spec", "shlndra_projects", "ai_engineering"],
          description: "Target corpus ID, or 'all' to search across every built-in corpus.",
        },
        topK: {
          type: "integer",
          minimum: 1,
          maximum: 8,
          description: "Maximum passages to retrieve (default 4).",
        },
      },
      required: ["question"],
      additionalProperties: false,
    },
  },
  {
    name: "search_knowledge",
    description:
      "Run hybrid (BM25 + TF-IDF cosine via RRF), sparse BM25, or dense cosine search over built-in corpora and return ranked source passages with exact scores and matched terms.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Search query text.",
        },
        corpus: {
          type: "string",
          enum: ["all", "mcp_spec", "shlndra_projects", "ai_engineering"],
          description: "Corpus to search (default 'all').",
        },
        mode: {
          type: "string",
          enum: ["hybrid", "bm25", "dense"],
          description: "Ranking mode (default 'hybrid').",
        },
        topK: {
          type: "integer",
          minimum: 1,
          maximum: 12,
          description: "Maximum results to return (default 5).",
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "ask_github_repo",
    description:
      "Fetch key docs and source files from any public GitHub repository (SSRF-restricted to github.com) and answer a natural-language question with cited excerpts.",
    inputSchema: {
      type: "object",
      properties: {
        repo: {
          type: "string",
          description: "Public GitHub repository slug (e.g. 'shlndra/tiny-gpt') or github.com URL.",
        },
        question: {
          type: "string",
          description: "Question to answer about the repository.",
        },
        branch: {
          type: "string",
          description: "Optional branch name (defaults to repository default branch).",
        },
        filePath: {
          type: "string",
          description: "Optional specific file path to read and answer from (e.g. 'README.md').",
        },
      },
      required: ["repo", "question"],
      additionalProperties: false,
    },
  },
  {
    name: "list_corpora",
    description: "List all available built-in knowledge corpora, chunk counts, documents, and example questions.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "get_document",
    description: "Read the full Markdown text of a specific document inside a built-in corpus.",
    inputSchema: {
      type: "object",
      properties: {
        corpus: {
          type: "string",
          enum: ["mcp_spec", "shlndra_projects", "ai_engineering"],
          description: "Corpus ID containing the document.",
        },
        docId: {
          type: "string",
          description: "Document identifier (from list_corpora or citations).",
        },
      },
      required: ["corpus", "docId"],
      additionalProperties: false,
    },
  },
];

export const MCP_RESOURCES: MCPResourceDefinition[] = CORPORA.flatMap((c) =>
  c.documents.map((d) => ({
    uri: `knowledge://${c.id}/${d.id}`,
    name: d.title,
    description: `[${c.id}] ${d.title}`,
    mimeType: "text/markdown",
  }))
);

export const MCP_PROMPTS: MCPPromptDefinition[] = [
  {
    name: "grounded_qa",
    description: "Instruct an AI client to answer a question strictly via ask_question and cite sources verbatim.",
    arguments: [{ name: "question", description: "User question to answer", required: true }],
  },
  {
    name: "repo_onboarding",
    description: "Summarize a public GitHub repository's architecture and setup using ask_github_repo.",
    arguments: [{ name: "repo", description: "GitHub owner/repo slug", required: true }],
  },
];

// Combined index for corpus="all"
const allIndex = new QAIndex(
  "all",
  CORPORA.flatMap((c) =>
    c.documents.map((d) => ({ ...d, id: `${c.id}/${d.id}`, title: `${d.title} (${c.id})` }))
  )
);

function makeError(id: string | number | null, code: number, message: string, data?: unknown): JsonRpcError {
  return { jsonrpc: "2.0", id, error: data !== undefined ? { code, message, data } : { code, message } };
}

function getIndex(corpusId?: string): { index: QAIndex; samples: string[] } {
  if (!corpusId || corpusId === "all") {
    return { index: allIndex, samples: CORPORA.flatMap((c) => c.sampleQuestions.slice(0, 1)) };
  }
  const idx = indexMap.get(corpusId);
  const corp = corpusMap.get(corpusId);
  if (!idx || !corp) {
    throw new Error(`Unknown corpus "${corpusId}". Valid corpora: all, ${CORPORA.map((c) => c.id).join(", ")}.`);
  }
  return { index: idx, samples: corp.sampleQuestions };
}

async function executeTool(
  name: string,
  args: Record<string, unknown>
): Promise<{ content: Array<{ type: "text"; text: string }>; structuredContent?: unknown; isError?: boolean }> {
  try {
    if (name === "ask_question") {
      const question = typeof args.question === "string" ? args.question.trim() : "";
      if (!question) throw new Error('Parameter "question" must be a non-empty string.');
      const corpus = typeof args.corpus === "string" ? args.corpus : "all";
      const topK = typeof args.topK === "number" ? Math.max(1, Math.min(8, Math.round(args.topK))) : 4;
      const { index, samples } = getIndex(corpus);
      const result = index.answer(question, topK, samples);
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        structuredContent: result,
      };
    }

    if (name === "search_knowledge") {
      const query = typeof args.query === "string" ? args.query.trim() : "";
      if (!query) throw new Error('Parameter "query" must be a non-empty string.');
      const corpus = typeof args.corpus === "string" ? args.corpus : "all";
      const mode =
        args.mode === "bm25" || args.mode === "dense" || args.mode === "hybrid" ? args.mode : "hybrid";
      const topK = typeof args.topK === "number" ? Math.max(1, Math.min(12, Math.round(args.topK))) : 5;
      const { index } = getIndex(corpus);
      const hits = index.search(query, { mode, topK });
      const payload = { corpus, mode, query, count: hits.length, hits };
      return {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
        structuredContent: payload,
      };
    }

    if (name === "ask_github_repo") {
      const repo = typeof args.repo === "string" ? args.repo.trim() : "";
      const question = typeof args.question === "string" ? args.question.trim() : "";
      if (!repo || !question) {
        throw new Error('Parameters "repo" and "question" are both required non-empty strings.');
      }
      const branch = typeof args.branch === "string" ? args.branch.trim() || undefined : undefined;
      const filePath = typeof args.filePath === "string" ? args.filePath.trim() || undefined : undefined;
      const result = await answerGitHubRepoQuestion(repo, question, branch, filePath);
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        structuredContent: result,
      };
    }

    if (name === "list_corpora") {
      const payload = {
        corpora: CORPORA.map((c) => ({
          id: c.id,
          label: c.label,
          description: c.description,
          chunkCount: indexMap.get(c.id)?.chunks.length ?? 0,
          documents: c.documents.map((d) => ({ id: d.id, title: d.title })),
          sampleQuestions: c.sampleQuestions,
        })),
      };
      return {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
        structuredContent: payload,
      };
    }

    if (name === "get_document") {
      const corpusId = typeof args.corpus === "string" ? args.corpus : "";
      const docId = typeof args.docId === "string" ? args.docId : "";
      const corp = corpusMap.get(corpusId);
      if (!corp) throw new Error(`Unknown corpus "${corpusId}".`);
      const doc = corp.documents.find((d) => d.id === docId);
      if (!doc) throw new Error(`Document "${docId}" not found in corpus "${corpusId}".`);
      const payload = { uri: `knowledge://${corp.id}/${doc.id}`, corpus: corp.id, docId: doc.id, title: doc.title, content: doc.content };
      return {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
        structuredContent: payload,
      };
    }

    throw new Error(`Unknown tool "${name}".`);
  } catch (err) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: err instanceof Error ? err.message : "Tool execution failed.",
        },
      ],
    };
  }
}

/**
 * Transport-agnostic JSON-RPC 2.0 MCP handler shared by Streamable HTTP (/api/mcp)
 * and stdio (scripts/stdio.ts). Returns `null` for notifications (requests without `id`).
 */
export async function handleMCPMessage(raw: unknown): Promise<JsonRpcResponse | null> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return makeError(null, -32600, "Invalid Request: expected a JSON-RPC 2.0 object.");
  }

  const req = raw as Partial<JsonRpcRequest>;
  const hasId = Object.prototype.hasOwnProperty.call(req, "id") && req.id !== undefined;
  const id = hasId ? (req.id as string | number | null) : null;

  if (req.jsonrpc !== "2.0" || typeof req.method !== "string") {
    return makeError(id, -32600, 'Invalid Request: expected jsonrpc="2.0" and string method.');
  }

  // Notifications carry no `id` and expect no JSON-RPC response body (HTTP 202)
  if (!hasId || req.method.startsWith("notifications/")) {
    return null;
  }

  const params = (req.params && typeof req.params === "object" ? req.params : {}) as Record<string, unknown>;

  if (req.method === "initialize") {
    const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
    const protocolVersion = SUPPORTED_VERSIONS.includes(requested)
      ? requested
      : SUPPORTED_VERSIONS[0];
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion,
        capabilities: {
          tools: {},
          resources: {},
          prompts: {},
        },
        serverInfo: SERVER_INFO,
        instructions:
          "Use ask_question to answer grounded questions from built-in corpora, search_knowledge for raw ranked chunks, or ask_github_repo to query any public GitHub repository.",
      },
    };
  }

  if (req.method === "ping") {
    return { jsonrpc: "2.0", id, result: {} };
  }

  if (req.method === "tools/list") {
    return { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } };
  }

  if (req.method === "tools/call") {
    const name = typeof params.name === "string" ? params.name : "";
    if (!name) {
      return makeError(id, -32602, 'Invalid params: "name" string is required.');
    }
    const args =
      params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
        ? (params.arguments as Record<string, unknown>)
        : {};
    const toolExists = MCP_TOOLS.some((t) => t.name === name);
    if (!toolExists) {
      return makeError(id, -32602, `Unknown tool "${name}".`);
    }
    const result = await executeTool(name, args);
    return { jsonrpc: "2.0", id, result };
  }

  if (req.method === "resources/list") {
    return { jsonrpc: "2.0", id, result: { resources: MCP_RESOURCES } };
  }

  if (req.method === "resources/read") {
    const uri = typeof params.uri === "string" ? params.uri : "";
    const match = uri.match(/^knowledge:\/\/([^/]+)\/([^/]+)$/);
    if (!match) {
      return makeError(id, -32602, 'Invalid params: expected uri "knowledge://<corpus>/<docId>".');
    }
    const corp = corpusMap.get(match[1]);
    const doc = corp?.documents.find((d) => d.id === match[2]);
    if (!corp || !doc) {
      return makeError(id, -32002, `Resource not found: ${uri}`);
    }
    return {
      jsonrpc: "2.0",
      id,
      result: {
        contents: [
          {
            uri,
            mimeType: "text/markdown",
            text: doc.content,
          },
        ],
      },
    };
  }

  if (req.method === "prompts/list") {
    return { jsonrpc: "2.0", id, result: { prompts: MCP_PROMPTS } };
  }

  if (req.method === "prompts/get") {
    const name = typeof params.name === "string" ? params.name : "";
    const args =
      params.arguments && typeof params.arguments === "object"
        ? (params.arguments as Record<string, string>)
        : {};

    if (name === "grounded_qa") {
      const q = args.question || "Explain how MCP Streamable HTTP works.";
      return {
        jsonrpc: "2.0",
        id,
        result: {
          description: "Grounded Q&A prompt template",
          messages: [
            {
              role: "user",
              content: {
                type: "text",
                text: `Call the ask_question tool with question="${q}" and answer strictly using its cited excerpts. If abstained is true, state that you lack grounded context.`,
              },
            },
          ],
        },
      };
    }

    if (name === "repo_onboarding") {
      const repo = args.repo || "shlndra/tiny-gpt";
      return {
        jsonrpc: "2.0",
        id,
        result: {
          description: "Repository onboarding prompt template",
          messages: [
            {
              role: "user",
              content: {
                type: "text",
                text: `Call ask_github_repo for repo="${repo}" asking about its architecture, entry points, and how to run tests locally.`,
              },
            },
          ],
        },
      };
    }

    return makeError(id, -32602, `Unknown prompt "${name}".`);
  }

  return makeError(id, -32601, `Method not found: ${req.method}`);
}

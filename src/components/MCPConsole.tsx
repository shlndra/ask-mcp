"use client";

import React, { useCallback, useEffect, useState } from "react";
import type {
  GroundedAnswerResult,
  MCPPromptDefinition,
  MCPResourceDefinition,
  MCPToolDefinition,
} from "@/mcp/types";
import { JsonHighlight } from "./JsonHighlight";

type ToolName =
  | "ask_question"
  | "search_knowledge"
  | "ask_github_repo"
  | "list_corpora"
  | "get_document";

type SidebarSelection =
  | { kind: "tool"; name: ToolName }
  | { kind: "resource"; uri: string }
  | { kind: "prompt"; name: string }
  | { kind: "connect" };

const LIVE_ENDPOINT = "https://ask-mcp.vercel.app/api/mcp";

const QUICK_EXAMPLES: Record<ToolName, Array<{ label: string; args: Record<string, unknown> }>> = {
  ask_question: [
    {
      label: "Streamable HTTP vs stdio",
      args: {
        question: "What is the difference between Streamable HTTP and stdio transport in MCP?",
        corpus: "mcp_spec",
        topK: 4,
      },
    },
    {
      label: "tiny-gpt checkpoint format",
      args: {
        question: "How does tiny-gpt serialize checkpoints and verify backpropagation?",
        corpus: "shlndra_projects",
        topK: 4,
      },
    },
    {
      label: "Off-topic abstention check",
      args: {
        question: "What is the best lasagna baking temperature in Fahrenheit?",
        corpus: "mcp_spec",
        topK: 4,
      },
    },
  ],
  search_knowledge: [
    {
      label: "Hybrid RRF k=60",
      args: { query: "Reciprocal Rank Fusion k=60", corpus: "all", mode: "hybrid", topK: 4 },
    },
    {
      label: "SSRF protections",
      args: { query: "SSRF allowlist hostnames timeouts", corpus: "ai_engineering", mode: "bm25", topK: 3 },
    },
  ],
  ask_github_repo: [
    {
      label: "Query shlndra/tiny-rag",
      args: {
        repo: "shlndra/tiny-rag",
        question: "What benchmark metrics and limitations does tiny-rag report?",
      },
    },
    {
      label: "Query shlndra/patchscope",
      args: {
        repo: "shlndra/patchscope",
        question: "How does patchscope prevent SSRF and inspect TypeScript files?",
      },
    },
  ],
  list_corpora: [{ label: "List all corpora", args: {} }],
  get_document: [
    { label: "Read mcp_spec/transports", args: { corpus: "mcp_spec", docId: "transports" } },
    { label: "Read shlndra_projects/patchscope", args: { corpus: "shlndra_projects", docId: "patchscope" } },
  ],
};

export function MCPConsole() {
  const [selection, setSelection] = useState<SidebarSelection>({ kind: "tool", name: "ask_question" });
  const [navOpen, setNavOpen] = useState(false);

  // Server discovery state
  const [tools, setTools] = useState<MCPToolDefinition[]>([]);
  const [resources, setResources] = useState<MCPResourceDefinition[]>([]);
  const [prompts, setPrompts] = useState<MCPPromptDefinition[]>([]);
  const [handshakeOk, setHandshakeOk] = useState(false);

  // Tool form inputs
  const [question, setQuestion] = useState(
    "What is the difference between Streamable HTTP and stdio transport in MCP?"
  );
  const [corpus, setCorpus] = useState("mcp_spec");
  const [query, setQuery] = useState("Reciprocal Rank Fusion k=60");
  const [mode, setMode] = useState<"hybrid" | "bm25" | "dense">("hybrid");
  const [repo, setRepo] = useState("shlndra/tiny-rag");
  const [repoQuestion, setRepoQuestion] = useState(
    "What benchmark metrics and limitations does tiny-rag report?"
  );
  const [docId, setDocId] = useState("transports");
  const [topK, setTopK] = useState(4);

  // Wire transcript pane state
  const [wireMode, setWireMode] = useState<"split" | "response" | "request">("split");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<number | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [requestJson, setRequestJson] = useState("");
  const [responseJson, setResponseJson] = useState("");
  const [parsedAnswer, setParsedAnswer] = useState<GroundedAnswerResult | null>(null);
  const [callError, setCallError] = useState<string | null>(null);
  const [resourceBody, setResourceBody] = useState<{ uri: string; text: string } | null>(null);
  const [promptPreview, setPromptPreview] = useState<{ name: string; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // Clipboard may be unavailable
    }
  };

  const rpc = useCallback(async (method: string, params?: Record<string, unknown>) => {
    const reqBody = {
      jsonrpc: "2.0" as const,
      id: Math.floor(Math.random() * 10000),
      method,
      ...(params ? { params } : {}),
    };
    const t0 = performance.now();
    const res = await fetch("/api/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(reqBody),
    });
    const text = await res.text();
    const ms = performance.now() - t0;
    return { reqBody, status: res.status, ms, json: JSON.parse(text) as Record<string, unknown> };
  }, []);

  const callTool = useCallback(
    async (toolName: ToolName, overrideArgs?: Record<string, unknown>) => {
      let args: Record<string, unknown> = overrideArgs ?? {};
      if (!overrideArgs) {
        if (toolName === "ask_question") args = { question, corpus, topK };
        else if (toolName === "search_knowledge") args = { query, corpus, mode, topK };
        else if (toolName === "ask_github_repo") args = { repo, question: repoQuestion };
        else if (toolName === "get_document")
          args = { corpus: corpus === "all" ? "mcp_spec" : corpus, docId };
      }

      setLoading(true);
      setCallError(null);
      setParsedAnswer(null);
      try {
        const res = await rpc("tools/call", { name: toolName, arguments: args });
        setStatus(res.status);
        setLatencyMs(res.ms);
        setRequestJson(JSON.stringify(res.reqBody, null, 2));
        setResponseJson(JSON.stringify(res.json, null, 2));

        const rpcResult = res.json.result as
          | { isError?: boolean; content?: Array<{ text: string }>; structuredContent?: unknown }
          | undefined;
        const rpcErr = res.json.error as { message?: string } | undefined;

        if (rpcErr) setCallError(rpcErr.message ?? "JSON-RPC error");
        else if (rpcResult?.isError) setCallError(rpcResult.content?.[0]?.text ?? "Tool error");
        else if (
          (toolName === "ask_question" || toolName === "ask_github_repo") &&
          rpcResult?.structuredContent
        ) {
          setParsedAnswer(rpcResult.structuredContent as GroundedAnswerResult);
        }
      } catch (err) {
        setCallError(err instanceof Error ? err.message : "Request failed");
      } finally {
        setLoading(false);
      }
    },
    [question, corpus, topK, query, mode, repo, repoQuestion, docId, rpc]
  );

  const openResource = useCallback(
    async (uri: string) => {
      setSelection({ kind: "resource", uri });
      setLoading(true);
      setCallError(null);
      setParsedAnswer(null);
      try {
        const res = await rpc("resources/read", { uri });
        setStatus(res.status);
        setLatencyMs(res.ms);
        setRequestJson(JSON.stringify(res.reqBody, null, 2));
        setResponseJson(JSON.stringify(res.json, null, 2));
        const contents = (res.json.result as { contents?: Array<{ text: string }> })?.contents;
        setResourceBody({ uri, text: contents?.[0]?.text ?? "" });
      } finally {
        setLoading(false);
      }
    },
    [rpc]
  );

  const openPrompt = useCallback(
    async (name: string) => {
      setSelection({ kind: "prompt", name });
      setLoading(true);
      setCallError(null);
      setParsedAnswer(null);
      try {
        const res = await rpc("prompts/get", {
          name,
          arguments:
            name === "grounded_qa"
              ? { question: "How does Streamable HTTP handle notifications?" }
              : { repo: "shlndra/tiny-gpt" },
        });
        setStatus(res.status);
        setLatencyMs(res.ms);
        setRequestJson(JSON.stringify(res.reqBody, null, 2));
        setResponseJson(JSON.stringify(res.json, null, 2));
        const messages = (
          res.json.result as { messages?: Array<{ content?: { text?: string } }> }
        )?.messages;
        setPromptPreview({ name, text: messages?.[0]?.content?.text ?? "" });
      } finally {
        setLoading(false);
      }
    },
    [rpc]
  );

  // Initial MCP handshake + discovery + initial sample tool call
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [initRes, tRes, rRes, pRes] = await Promise.all([
          rpc("initialize", {
            protocolVersion: "2025-03-26",
            clientInfo: { name: "ask-mcp-console", version: "1.0.0" },
          }),
          rpc("tools/list"),
          rpc("resources/list"),
          rpc("prompts/list"),
        ]);
        if (!active) return;
        if (initRes.status === 200) setHandshakeOk(true);
        setTools((tRes.json.result as { tools?: MCPToolDefinition[] })?.tools ?? []);
        setResources((rRes.json.result as { resources?: MCPResourceDefinition[] })?.resources ?? []);
        setPrompts((pRes.json.result as { prompts?: MCPPromptDefinition[] })?.prompts ?? []);
      } catch {
        // Ignore transient init error
      }
    })();
    void callTool("ask_question", QUICK_EXAMPLES.ask_question[0].args);
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeToolDef =
    selection.kind === "tool" ? tools.find((t) => t.name === selection.name) ?? null : null;

  const clientConfigs = [
    {
      key: "antigravity",
      label: "Antigravity (~/.gemini/config/mcp_config.json)",
      code: JSON.stringify({ mcpServers: { "ask-mcp": { url: LIVE_ENDPOINT } } }, null, 2),
    },
    {
      key: "cursor",
      label: "Cursor (~/.cursor/mcp.json)",
      code: JSON.stringify({ mcpServers: { "ask-mcp": { url: LIVE_ENDPOINT } } }, null, 2),
    },
    {
      key: "vscode",
      label: "VS Code (.vscode/mcp.json)",
      code: JSON.stringify(
        { servers: { "ask-mcp": { type: "http", url: LIVE_ENDPOINT } } },
        null,
        2
      ),
    },
    {
      key: "stdio",
      label: "Claude Desktop (local stdio)",
      code: JSON.stringify(
        {
          mcpServers: {
            "ask-mcp": { command: "npx", args: ["tsx", "/path/to/ask-mcp/scripts/stdio.ts"] },
          },
        },
        null,
        2
      ),
    },
    {
      key: "curl",
      label: "Direct HTTP (curl)",
      code: `curl -sS -X POST ${LIVE_ENDPOINT} \\
  -H "Content-Type: application/json" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"ask_question","arguments":{"question":"How does tiny-gpt serialize checkpoints?","corpus":"shlndra_projects"}}}'`,
    },
  ];

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-[232px_minmax(0,1fr)] xl:grid-cols-[248px_minmax(0,1fr)_400px] bg-[#f4f6f9]">
      {/* COLUMN 1: Fixed Dark Navigation Rail (collapsible drawer on phones/tablets) */}
      <aside className="flex flex-col bg-[#13171f] text-[#d6dce6] border-b lg:border-b-0 lg:border-r border-[#232936] sticky top-0 z-20 lg:h-screen lg:row-span-2 xl:row-span-1 lg:overflow-y-auto">
        <div className="border-b border-[#232936] px-4 py-3 lg:py-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[14px] font-semibold text-white tracking-tight">
                ask-mcp
              </span>
              <span className="rounded bg-[#1e293b] px-1.5 py-0.5 font-mono text-[10px] text-[#93c5fd]">
                v1.0
              </span>
            </div>
            <div className="mt-1 flex items-center gap-2 font-mono text-[10.5px] text-[#7f8a9f]">
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  handshakeOk ? "bg-[#22c55e]" : "bg-[#64748b]"
                }`}
              />
              <span className="truncate">
                {handshakeOk ? "MCP 2025-03-26 ready" : "connecting…"}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setNavOpen((v) => !v)}
            aria-expanded={navOpen}
            aria-label="Toggle MCP Explorer"
            className="lg:hidden shrink-0 rounded-md border border-[#334155] bg-[#1c222e] px-3 py-1.5 font-mono text-[11px] font-medium text-[#e2e8f0] hover:bg-[#252d3d]"
          >
            {navOpen ? "Close" : "Explorer"}
          </button>
        </div>

        <nav
          className={`${
            navOpen ? "block max-h-[65vh] overflow-y-auto" : "hidden"
          } lg:block flex-1 space-y-5 px-2.5 py-4 text-[13px]`}
          aria-label="MCP Server Explorer"
        >
          {/* Tools */}
          <div>
            <div className="mb-1.5 px-2 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64748b]">
              Tools ({tools.length || 5})
            </div>
            <div className="space-y-0.5">
              {(
                [
                  "ask_question",
                  "search_knowledge",
                  "ask_github_repo",
                  "list_corpora",
                  "get_document",
                ] as ToolName[]
              ).map((name) => {
                const active = selection.kind === "tool" && selection.name === name;
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => {
                      setSelection({ kind: "tool", name });
                      setCallError(null);
                      setParsedAnswer(null);
                      setNavOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 lg:py-1.5 text-left font-mono text-[12px] transition ${
                      active
                        ? "bg-[#1d4ed8] text-white"
                        : "text-[#cbd5e1] hover:bg-[#1c222e] hover:text-white"
                    }`}
                  >
                    <span className="truncate">{name}</span>
                    <span
                      className={`ml-2 text-[9px] uppercase ${
                        active ? "text-[#dbeafe]" : "text-[#64748b]"
                      }`}
                    >
                      fn
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Resources */}
          <div>
            <div className="mb-1.5 px-2 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64748b]">
              Resources ({resources.length})
            </div>
            <div className="space-y-0.5">
              {resources.map((r) => {
                const active = selection.kind === "resource" && selection.uri === r.uri;
                return (
                  <button
                    key={r.uri}
                    type="button"
                    onClick={() => {
                      void openResource(r.uri);
                      setNavOpen(false);
                    }}
                    className={`block w-full truncate rounded-md px-2.5 py-1.5 lg:py-1 text-left font-mono text-[11px] transition ${
                      active
                        ? "bg-[#1c222e] text-[#93c5fd]"
                        : "text-[#94a3b8] hover:bg-[#1c222e] hover:text-white"
                    }`}
                    title={r.uri}
                  >
                    {r.uri.replace("knowledge://", "")}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Prompts */}
          <div>
            <div className="mb-1.5 px-2 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64748b]">
              Prompts ({prompts.length || 2})
            </div>
            <div className="space-y-0.5">
              {(prompts.length > 0
                ? prompts.map((p) => p.name)
                : ["grounded_qa", "repo_onboarding"]
              ).map((name) => {
                const active = selection.kind === "prompt" && selection.name === name;
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => {
                      void openPrompt(name);
                      setNavOpen(false);
                    }}
                    className={`block w-full truncate rounded-md px-2.5 py-1.5 lg:py-1 text-left font-mono text-[11.5px] transition ${
                      active
                        ? "bg-[#1c222e] text-[#93c5fd]"
                        : "text-[#94a3b8] hover:bg-[#1c222e] hover:text-white"
                    }`}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Connect */}
          <div className="border-t border-[#232936] pt-3">
            <button
              type="button"
              onClick={() => {
                setSelection({ kind: "connect" });
                setNavOpen(false);
              }}
              className={`block w-full rounded-md px-2.5 py-2 lg:py-1.5 text-left text-[12.5px] font-medium transition ${
                selection.kind === "connect"
                  ? "bg-[#1d4ed8] text-white"
                  : "text-[#cbd5e1] hover:bg-[#1c222e] hover:text-white"
              }`}
            >
              Connect MCP Clients
            </button>
          </div>
        </nav>

        <div
          className={`${
            navOpen ? "flex" : "hidden"
          } lg:flex border-t border-[#232936] px-4 py-3 items-center justify-between font-mono text-[10.5px] text-[#7f8a9f]`}
        >
          <a href="/api/mcp" target="_blank" rel="noreferrer" className="hover:text-white">
            /api/mcp
          </a>
          <a
            href="https://github.com/shlndra/ask-mcp"
            target="_blank"
            rel="noreferrer"
            className="hover:text-white"
          >
            GitHub ↗
          </a>
        </div>
      </aside>

      {/* COLUMN 2: Daylight Reference & Interactive Runner */}
      <main className="min-w-0 px-3.5 py-5 sm:px-8 sm:py-6 space-y-5">
        {/* Endpoint bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#d9e0e8] bg-white px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5 font-mono text-[12px]">
            <span className="shrink-0 rounded bg-[#eff6ff] px-2 py-0.5 text-[10.5px] font-semibold text-[#1d4ed8] border border-[#bfdbfe]">
              POST
            </span>
            <span className="truncate font-medium text-[#111827]">{LIVE_ENDPOINT}</span>
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
            {status !== null && (
              <span
                className={`rounded px-2 py-0.5 border ${
                  status < 300
                    ? "bg-[#f0fdf4] text-[#15803d] border-[#bbf7d0]"
                    : "bg-[#fef2f2] text-[#b91c1c] border-[#fecaca]"
                }`}
              >
                {status} OK
              </span>
            )}
            {latencyMs !== null && <span className="text-[#526071]">{latencyMs.toFixed(0)}ms</span>}
          </div>
        </div>

        {/* TOOL VIEW */}
        {selection.kind === "tool" && (
          <div className="space-y-5">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-mono text-[22px] font-semibold tracking-tight text-[#111827]">
                  {selection.name}
                </h1>
                <span className="rounded-md bg-[#e2e8f0] px-2 py-0.5 font-mono text-[10.5px] font-medium text-[#334155]">
                  tools/call
                </span>
              </div>
              <p className="mt-1.5 text-[14.5px] leading-relaxed text-[#526071]">
                {activeToolDef?.description ??
                  "Invoke this MCP tool over Streamable HTTP JSON-RPC 2.0 and inspect the live grounded response."}
              </p>
            </div>

            {/* Quick Example Chips */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11.5px] font-medium text-[#64748b]">Try:</span>
              {QUICK_EXAMPLES[selection.name].map((ex) => (
                <button
                  key={ex.label}
                  type="button"
                  onClick={() => {
                    if (selection.name === "ask_question") {
                      setQuestion(String(ex.args.question ?? ""));
                      setCorpus(String(ex.args.corpus ?? "all"));
                    } else if (selection.name === "search_knowledge") {
                      setQuery(String(ex.args.query ?? ""));
                      setCorpus(String(ex.args.corpus ?? "all"));
                      setMode((ex.args.mode as "hybrid" | "bm25" | "dense") ?? "hybrid");
                    } else if (selection.name === "ask_github_repo") {
                      setRepo(String(ex.args.repo ?? ""));
                      setRepoQuestion(String(ex.args.question ?? ""));
                    } else if (selection.name === "get_document") {
                      setCorpus(String(ex.args.corpus ?? "mcp_spec"));
                      setDocId(String(ex.args.docId ?? "transports"));
                    }
                    void callTool(selection.name, ex.args);
                  }}
                  className="rounded-md border border-[#d9e0e8] bg-white px-2.5 py-1 text-[12px] font-medium text-[#334155] transition hover:border-[#1d4ed8] hover:text-[#1d4ed8]"
                >
                  {ex.label}
                </button>
              ))}
            </div>

            {/* Parameter Form Card */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void callTool(selection.name);
              }}
              className="rounded-lg border border-[#d9e0e8] bg-white p-5 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-[#edf0f4] pb-2.5">
                <h2 className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#526071]">
                  Arguments
                </h2>
                <button
                  type="submit"
                  disabled={loading}
                  className="rounded-md bg-[#1d4ed8] px-4 py-1.5 text-[13px] font-semibold text-white transition hover:bg-[#1e40af] disabled:opacity-50"
                >
                  {loading ? "Calling…" : "Send Request"}
                </button>
              </div>

              {selection.name === "ask_question" && (
                <div className="space-y-3.5">
                  <label className="block space-y-1">
                    <span className="font-mono text-[12px] font-medium text-[#111827]">
                      question <span className="text-[#b91c1c]">*</span>
                    </span>
                    <textarea
                      rows={3}
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      className="w-full rounded-md border border-[#cbd5e1] bg-[#f8fafc] px-3 py-2 text-[13.5px] text-[#111827] focus:border-[#1d4ed8] focus:bg-white focus:outline-none"
                    />
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="space-y-1">
                      <span className="block font-mono text-[12px] font-medium text-[#111827]">
                        corpus
                      </span>
                      <select
                        value={corpus}
                        onChange={(e) => setCorpus(e.target.value)}
                        className="w-full rounded-md border border-[#cbd5e1] bg-[#f8fafc] px-2.5 py-2 font-mono text-[12px]"
                      >
                        <option value="all">all</option>
                        <option value="mcp_spec">mcp_spec</option>
                        <option value="shlndra_projects">shlndra_projects</option>
                        <option value="ai_engineering">ai_engineering</option>
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="block font-mono text-[12px] font-medium text-[#111827]">
                        topK
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={8}
                        value={topK}
                        onChange={(e) => setTopK(Number(e.target.value) || 4)}
                        className="w-full rounded-md border border-[#cbd5e1] bg-[#f8fafc] px-3 py-2 font-mono text-[12px] tabular-nums"
                      />
                    </label>
                  </div>
                </div>
              )}

              {selection.name === "search_knowledge" && (
                <div className="space-y-3.5">
                  <label className="block space-y-1">
                    <span className="font-mono text-[12px] font-medium text-[#111827]">
                      query <span className="text-[#b91c1c]">*</span>
                    </span>
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      className="w-full rounded-md border border-[#cbd5e1] bg-[#f8fafc] px-3 py-2 text-[13.5px] focus:border-[#1d4ed8] focus:bg-white focus:outline-none"
                    />
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <label className="space-y-1">
                      <span className="block font-mono text-[12px] font-medium text-[#111827]">
                        corpus
                      </span>
                      <select
                        value={corpus}
                        onChange={(e) => setCorpus(e.target.value)}
                        className="w-full rounded-md border border-[#cbd5e1] bg-[#f8fafc] px-2.5 py-2 font-mono text-[12px]"
                      >
                        <option value="all">all</option>
                        <option value="mcp_spec">mcp_spec</option>
                        <option value="shlndra_projects">shlndra_projects</option>
                        <option value="ai_engineering">ai_engineering</option>
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="block font-mono text-[12px] font-medium text-[#111827]">
                        mode
                      </span>
                      <select
                        value={mode}
                        onChange={(e) => setMode(e.target.value as "hybrid" | "bm25" | "dense")}
                        className="w-full rounded-md border border-[#cbd5e1] bg-[#f8fafc] px-2.5 py-2 font-mono text-[12px]"
                      >
                        <option value="hybrid">hybrid</option>
                        <option value="bm25">bm25</option>
                        <option value="dense">dense</option>
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="block font-mono text-[12px] font-medium text-[#111827]">
                        topK
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={12}
                        value={topK}
                        onChange={(e) => setTopK(Number(e.target.value) || 4)}
                        className="w-full rounded-md border border-[#cbd5e1] bg-[#f8fafc] px-3 py-2 font-mono text-[12px] tabular-nums"
                      />
                    </label>
                  </div>
                </div>
              )}

              {selection.name === "ask_github_repo" && (
                <div className="space-y-3.5">
                  <label className="block space-y-1">
                    <span className="font-mono text-[12px] font-medium text-[#111827]">
                      repo <span className="text-[#b91c1c]">*</span>
                    </span>
                    <input
                      type="text"
                      value={repo}
                      onChange={(e) => setRepo(e.target.value)}
                      placeholder="owner/repo or https://github.com/owner/repo"
                      className="w-full rounded-md border border-[#cbd5e1] bg-[#f8fafc] px-3 py-2 font-mono text-[12.5px] focus:border-[#1d4ed8] focus:bg-white focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-mono text-[12px] font-medium text-[#111827]">
                      question <span className="text-[#b91c1c]">*</span>
                    </span>
                    <textarea
                      rows={2}
                      value={repoQuestion}
                      onChange={(e) => setRepoQuestion(e.target.value)}
                      className="w-full rounded-md border border-[#cbd5e1] bg-[#f8fafc] px-3 py-2 text-[13.5px] focus:border-[#1d4ed8] focus:bg-white focus:outline-none"
                    />
                  </label>
                </div>
              )}

              {selection.name === "get_document" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="block font-mono text-[12px] font-medium text-[#111827]">
                      corpus <span className="text-[#b91c1c]">*</span>
                    </span>
                    <select
                      value={corpus === "all" ? "mcp_spec" : corpus}
                      onChange={(e) => setCorpus(e.target.value)}
                      className="w-full rounded-md border border-[#cbd5e1] bg-[#f8fafc] px-2.5 py-2 font-mono text-[12px]"
                    >
                      <option value="mcp_spec">mcp_spec</option>
                      <option value="shlndra_projects">shlndra_projects</option>
                      <option value="ai_engineering">ai_engineering</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="block font-mono text-[12px] font-medium text-[#111827]">
                      docId <span className="text-[#b91c1c]">*</span>
                    </span>
                    <input
                      type="text"
                      value={docId}
                      onChange={(e) => setDocId(e.target.value)}
                      className="w-full rounded-md border border-[#cbd5e1] bg-[#f8fafc] px-3 py-2 font-mono text-[12px]"
                    />
                  </label>
                </div>
              )}

              {selection.name === "list_corpora" && (
                <p className="text-[13px] text-[#526071]">
                  No parameters required. Click <strong>Send Request</strong> to retrieve all corpora and document identifiers.
                </p>
              )}
            </form>

            {/* Error box */}
            {callError && (
              <div className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-4 py-3 font-mono text-[12px] text-[#b91c1c]">
                {callError}
              </div>
            )}

            {/* Parsed Grounded Answer View */}
            {parsedAnswer && (
              <div
                className={`rounded-lg border p-5 space-y-3.5 ${
                  parsedAnswer.abstained
                    ? "border-[#fecaca] bg-[#fef2f2]"
                    : "border-[#bfdbfe] bg-white"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e8f0] pb-2.5">
                  <span
                    className={`text-[12px] font-semibold uppercase tracking-[0.05em] ${
                      parsedAnswer.abstained ? "text-[#b91c1c]" : "text-[#1d4ed8]"
                    }`}
                  >
                    {parsedAnswer.abstained ? "Abstained — Insufficient Context" : "Answer"}
                  </span>
                  <div className="flex items-center gap-3 font-mono text-[11px] text-[#526071] tabular-nums">
                    <span>corpus={parsedAnswer.corpus}</span>
                    <span
                      className={
                        parsedAnswer.abstained ? "text-[#b91c1c]" : "font-semibold text-[#15803d]"
                      }
                    >
                      groundedness {(parsedAnswer.groundedness * 100).toFixed(0)}%
                    </span>
                  </div>
                </div>

                <p className="text-[15px] leading-[1.7] text-[#111827]">{parsedAnswer.answer}</p>

                {parsedAnswer.abstainReason && (
                  <p className="font-mono text-[11.5px] text-[#b91c1c]">
                    {parsedAnswer.abstainReason}
                  </p>
                )}

                {parsedAnswer.sources.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#64748b]">
                      Citations
                    </div>
                    {parsedAnswer.sources.map((s) => (
                      <div
                        key={s.citation}
                        className="rounded-md border border-[#e2e8f0] bg-[#f8fafc] px-3.5 py-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                          <span className="font-semibold text-[#1d4ed8]">
                            [{s.citation}] {s.docTitle} — {s.section}
                          </span>
                          <span className="text-[#64748b]">
                            bm25 {s.bm25Score.toFixed(2)} · cos {s.cosineScore.toFixed(2)}
                          </span>
                        </div>
                        <p className="mt-1 text-[12.5px] leading-relaxed text-[#475569]">
                          {s.excerpt}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Schema reference */}
            {activeToolDef && (
              <div className="rounded-lg border border-[#d9e0e8] bg-white p-4 space-y-2">
                <h3 className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[#64748b]">
                  Input JSON Schema
                </h3>
                <pre className="overflow-x-auto rounded-md bg-[#f8fafc] p-3 font-mono text-[11px] text-[#334155]">
                  {JSON.stringify(activeToolDef.inputSchema, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* RESOURCE VIEW */}
        {selection.kind === "resource" && (
          <div className="space-y-4">
            <div>
              <span className="rounded-md bg-[#e2e8f0] px-2 py-0.5 font-mono text-[10.5px] font-medium text-[#334155]">
                resources/read
              </span>
              <h1 className="mt-2 font-mono text-[20px] font-semibold text-[#111827] break-all">
                {selection.uri}
              </h1>
            </div>
            <div className="rounded-lg border border-[#d9e0e8] bg-white p-5">
              <pre className="whitespace-pre-wrap break-words font-mono text-[12.5px] leading-relaxed text-[#1e293b]">
                {resourceBody?.text ?? "Loading resource…"}
              </pre>
            </div>
          </div>
        )}

        {/* PROMPT VIEW */}
        {selection.kind === "prompt" && (
          <div className="space-y-4">
            <div>
              <span className="rounded-md bg-[#e2e8f0] px-2 py-0.5 font-mono text-[10.5px] font-medium text-[#334155]">
                prompts/get
              </span>
              <h1 className="mt-2 font-mono text-[20px] font-semibold text-[#111827]">
                {selection.name}
              </h1>
            </div>
            <div className="rounded-lg border border-[#d9e0e8] bg-white p-5 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#64748b]">
                Rendered User Message
              </div>
              <p className="text-[14.5px] leading-relaxed text-[#111827]">
                {promptPreview?.text ?? "Loading prompt…"}
              </p>
            </div>
          </div>
        )}

        {/* CONNECT CLIENTS VIEW */}
        {selection.kind === "connect" && (
          <div className="space-y-4">
            <div>
              <h1 className="text-[22px] font-semibold tracking-tight text-[#111827]">
                Connect an AI Client
              </h1>
              <p className="mt-1 text-[14.5px] text-[#526071]">
                Point any MCP-compatible host to the stateless Streamable HTTP endpoint or run locally over stdio.
              </p>
            </div>

            <div className="space-y-3">
              {clientConfigs.map((cfg) => (
                <div
                  key={cfg.key}
                  className="rounded-lg border border-[#d9e0e8] bg-white overflow-hidden"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#edf0f4] bg-[#f8fafc] px-4 py-2">
                    <span className="min-w-0 break-all sm:break-normal font-mono text-[12px] font-medium text-[#334155]">
                      {cfg.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => void copy(cfg.key, cfg.code)}
                      className="shrink-0 rounded border border-[#cbd5e1] bg-white px-2.5 py-0.5 font-mono text-[11px] text-[#1e293b] hover:border-[#1d4ed8] hover:text-[#1d4ed8]"
                    >
                      {copiedKey === cfg.key ? "copied" : "copy"}
                    </button>
                  </div>
                  <pre className="overflow-x-auto p-4 font-mono text-[11.5px] leading-relaxed text-[#111827]">
                    {cfg.code}
                  </pre>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* COLUMN 3: Docked Dark JSON-RPC Wire Transcript */}
      <section className="flex flex-col bg-[#0f131a] text-[#d6dce6] border-t xl:border-t-0 xl:border-l border-[#202633] lg:col-start-2 xl:col-start-3 h-[440px] xl:h-screen xl:sticky xl:top-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#202633] px-4 py-3">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#94a3b8]">
            JSON-RPC 2.0 Wire
          </span>
          <div className="flex rounded bg-[#181e29] p-0.5 font-mono text-[10px]">
            {(["split", "request", "response"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setWireMode(m)}
                className={`rounded px-2 py-0.5 uppercase transition ${
                  wireMode === m ? "bg-[#1d4ed8] text-white" : "text-[#7f8a9f] hover:text-white"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          {(wireMode === "split" || wireMode === "request") && (
            <div
              className={`flex flex-col min-h-0 ${
                wireMode === "split" ? "h-[36%] border-b border-[#202633]" : "flex-1"
              }`}
            >
              <div className="flex items-center justify-between px-4 py-2 bg-[#131822] font-mono text-[10.5px] text-[#7f8a9f]">
                <span>REQUEST</span>
                <button
                  type="button"
                  disabled={!requestJson}
                  onClick={() => void copy("req", requestJson)}
                  className="hover:text-white disabled:opacity-30"
                >
                  {copiedKey === "req" ? "copied" : "copy"}
                </button>
              </div>
              <div className="flex-1 overflow-auto p-3 font-mono text-[11px]">
                <JsonHighlight value={requestJson} />
              </div>
            </div>
          )}

          {(wireMode === "split" || wireMode === "response") && (
            <div className="flex flex-1 flex-col min-h-0">
              <div className="flex items-center justify-between px-4 py-2 bg-[#131822] font-mono text-[10.5px] text-[#7f8a9f]">
                <span>RESPONSE</span>
                <button
                  type="button"
                  disabled={!responseJson}
                  onClick={() => void copy("res", responseJson)}
                  className="hover:text-white disabled:opacity-30"
                >
                  {copiedKey === "res" ? "copied" : "copy"}
                </button>
              </div>
              <div className="flex-1 overflow-auto p-3 font-mono text-[11px]">
                <JsonHighlight value={responseJson} />
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

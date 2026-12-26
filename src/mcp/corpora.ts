import type { Corpus } from "./types";

export const CORPORA: Corpus[] = [
  {
    id: "mcp_spec",
    label: "MCP Protocol & Integration",
    description: "Model Context Protocol transports, JSON-RPC 2.0 lifecycle, tools, resources, prompts, and client configs.",
    sampleQuestions: [
      "What is the difference between Streamable HTTP and stdio transport in MCP?",
      "How does the MCP initialize handshake negotiate protocol versions?",
      "When should a server expose a Tool versus a Resource or Prompt?",
      "How do I connect Claude Desktop or Cursor to this remote MCP endpoint?",
    ],
    documents: [
      {
        id: "overview",
        title: "MCP Architecture Overview",
        content: `# What MCP Solves
The Model Context Protocol (MCP) is an open JSON-RPC 2.0 specification that standardizes how AI hosts (such as Claude Desktop, Cursor, VS Code, or custom agents) discover and invoke external tools, read structured resources, and load reusable prompts.

## Core Primitives
Tools are model-controlled executable functions with JSON Schema input validation (` + "`tools/list`" + `, ` + "`tools/call`" + `) used for querying APIs, running code analysis, or answering grounded questions. Resources are application-controlled read-only context documents identified by URIs (` + "`resources/list`" + `, ` + "`resources/read`" + `) such as ` + "`knowledge://mcp_spec/overview`" + `. Prompts are user-controlled templates (` + "`prompts/list`" + `, ` + "`prompts/get`" + `) that standardize recurring workflows like grounded Q&A or repository onboarding.`,
      },
      {
        id: "transports",
        title: "Streamable HTTP vs stdio Transports",
        content: `# Transport Modes
MCP supports two primary transports sharing identical JSON-RPC 2.0 payloads. The stdio transport runs the server as a local child process communicating over newline-delimited stdin and stdout messages, keeping stderr strictly for diagnostic logs so JSON framing stays clean.

## Streamable HTTP (2025-03-26)
Streamable HTTP replaces legacy dual-endpoint HTTP+SSE with a single MCP endpoint (for example ` + "`POST /api/mcp`" + `). Serverless deployments like Vercel run statelessly: every POST carries a complete JSON-RPC 2.0 request and returns ` + "`application/json`" + ` immediately without requiring in-memory session affinity across cold starts. Notifications without an ` + "`id`" + ` field return HTTP ` + "`202 Accepted`" + ` with an empty body.`,
      },
      {
        id: "lifecycle",
        title: "Initialization Handshake & Error Codes",
        content: `# Handshake Lifecycle
Every MCP session begins with the client sending ` + "`initialize`" + ` including its requested ` + "`protocolVersion`" + ` (such as ` + "`2025-03-26`" + ` or ` + "`2024-11-05`" + `), ` + "`capabilities`" + `, and ` + "`clientInfo`" + `. The server negotiates a mutually supported protocol version and replies with its supported ` + "`capabilities`" + ` (` + "`tools`" + `, ` + "`resources`" + `, ` + "`prompts`" + `) and ` + "`serverInfo`" + `. The client then sends the ` + "`notifications/initialized`" + ` notification before calling tools.

## Standard JSON-RPC 2.0 Errors
Protocol errors use standard integer codes: ` + "`-32700`" + ` for parse errors on invalid JSON, ` + "`-32600`" + ` for invalid requests missing ` + "`jsonrpc: \"2.0\"`" + ` or ` + "`method`" + `, ` + "`-32601`" + ` for unknown methods, ` + "`-32602`" + ` for invalid or missing parameters, and ` + "`-32603`" + ` for internal errors. Tool execution failures return a normal JSON-RPC result containing ` + "`isError: true`" + ` so the LLM can read and recover from the message.`,
      },
      {
        id: "clients",
        title: "Connecting MCP Clients",
        content: `# Remote HTTP Configuration
Any client supporting Streamable HTTP connects directly to ` + "`https://ask-mcp.vercel.app/api/mcp`" + `. In Cursor or VS Code MCP settings, configure the server entry with ` + "`\"url\": \"https://ask-mcp.vercel.app/api/mcp\"`" + `.

## Local stdio Configuration
For Claude Desktop or local CLI agents, run ` + "`npm run stdio`" + ` pointing to ` + "`scripts/stdio.ts`" + `. Keep stdout exclusively for JSON-RPC messages and route any errors to stderr.`,
      },
    ],
  },
  {
    id: "shlndra_projects",
    label: "Shailender's AI Portfolio",
    description: "Architecture, verified benchmarks, and live URLs for tiny-gpt, tiny-rag, patchscope, and ask-mcp.",
    sampleQuestions: [
      "How does tiny-gpt serialize checkpoints and verify backpropagation?",
      "What retrieval algorithms and evaluation metrics does tiny-rag implement?",
      "What bugs did patchscope detect when auditing tiny-gpt?",
      "Which live Vercel URLs and GitHub repos are included in the portfolio?",
    ],
    documents: [
      {
        id: "tiny_gpt",
        title: "tiny-gpt (Pre-LN Transformer Workbench)",
        content: `# Architecture & Implementation
tiny-gpt (https://github.com/shlndra/tiny-gpt, live at https://tiny-gpt-swart.vercel.app) is a Pre-LayerNorm decoder-only GPT implemented in pure TypeScript over flat Float32Array buffers with zero external ML libraries. It supports character-level and trainable Byte-Pair Encoding (BPE) tokenizers, fused QKV causal multi-head self-attention, 4x tanh-GELU MLP blocks, weight-tied output embeddings, decoupled AdamW optimization with bias correction, L2 gradient clipping, and non-blocking Web Worker browser training.

## Checkpoints & Verification
Bundled presets include shakespeare (61,488 params, val loss 2.153, 240.7 KB), proverbs (60,864 params, val loss 2.245, 238.3 KB), and typescript (62,016 params, val loss 1.961, 242.8 KB). Checkpoints use the bit-exact TGPT v1 aligned binary format: 4-byte ASCII magic header "TGPT", uint32 LE metadata length, UTF-8 JSON metadata header, and 4-byte-aligned contiguous Float32 weights. Analytical gradients are verified against central finite differences across every parameter tensor in src/gpt/__tests__/gpt.test.ts.`,
      },
      {
        id: "tiny_rag",
        title: "tiny-rag (Hybrid Retrieval Workbench)",
        content: `# Retrieval Pipeline
tiny-rag (https://github.com/shlndra/tiny-rag, live at https://tiny-rag.vercel.app) implements Retrieval-Augmented Generation end-to-end in client-side TypeScript. It includes fixed-window, sentence-aware, and recursive Markdown-aware chunkers; Okapi BM25 inverted indexing with non-negative Lucene IDF; hybrid word-stem plus 4-gram subword TF-IDF compressed via randomized truncated SVD (LSA) into L2-normalized dense vectors; a multi-layer HNSW approximate nearest-neighbor graph benchmarked against exact brute-force cosine search; Reciprocal Rank Fusion (RRF, k=60); Maximal Marginal Relevance (MMR) diversity re-ranking; extractive grounded synthesis with inline citations; and out-of-domain abstention guardrails.

## Benchmarks
Evaluated on the bundled AI & RAG Handbook corpus (6 documents, 8 labeled queries, fixed 64w/12w, K=4), all four strategies (BM25 Only, Dense SVD, Hybrid RRF, Hybrid + MMR) achieve Hit@4 1.000, MRR 0.917, Recall@4 1.000, and NDCG@4 0.938 with 0.76ms to 1.03ms average latency. All 12 in-domain sample queries rank #1 and all 3 off-topic queries abstain.`,
      },
      {
        id: "patchscope",
        title: "patchscope (GitHub Bug-Finding Agent)",
        content: `# Multi-Step Auditing Agent
patchscope (https://github.com/shlndra/patchscope, live at https://patchscope.vercel.app) is a streaming NDJSON multi-step repository auditing agent. It strictly validates github.com URLs against SSRF, ranks files by attack surface, runs real TypeScript compiler API AST parsing (ts.createSourceFile), checks Python static bugs and CI/Dockerfile configurations, performs cross-file unawaited async caller detection, supports optional BYOK OpenAI or Gemini semantic passes, and exports unified diff patches, GitHub Issue Markdown, and SARIF 2.1.0 JSON.

## Live Dogfood Result on tiny-gpt
Running patchscope against shlndra/tiny-gpt scanned 23/30 files (5,649 LOC) in 1,190ms (risk score 20/100) and reported 4 medium findings: missing least-privilege permissions block in .github/workflows/ci.yml:1 (CI-PERM-001) and unguarded JSON.parse() calls in scripts/pretrain.ts:77, scripts/pretrain.ts:188, and src/gpt/checkpoint.ts:70 (TS-ERR-002).`,
      },
    ],
  },
  {
    id: "ai_engineering",
    label: "AI Systems Reference",
    description: "Concise reference notes on Transformers, RAG ranking, evaluation metrics, and production safety.",
    sampleQuestions: [
      "Why do modern Transformers prefer Pre-LN over Post-LN?",
      "How does Reciprocal Rank Fusion handle score scale mismatch?",
      "What is the difference between MRR and NDCG@K?",
      "How do you prevent SSRF when building AI tool servers?",
    ],
    documents: [
      {
        id: "transformers",
        title: "Pre-LN Transformers & Sampling",
        content: `# Pre-LN Residual Flow
Pre-LayerNorm applies LayerNorm inside each residual branch before attention and MLP blocks rather than after the residual addition. This preserves an unimpeded identity gradient path back to the embedding layer, stabilizing training without sensitive learning-rate schedules.

## Decoding Parameters
Temperature scales raw logits z / T before softmax (T -> 0 approaches greedy argmax). Top-K truncates to the K highest-probability tokens. Nucleus sampling (Top-P) selects the smallest token prefix whose cumulative probability mass reaches P.`,
      },
      {
        id: "rag_ir",
        title: "Hybrid Retrieval & IR Metrics",
        content: `# Reciprocal Rank Fusion
BM25 scores are unbounded while cosine similarities range from -1 to +1. Reciprocal Rank Fusion converts ranked lists into scale-invariant reciprocals: score(d) = sum w_i / (k + rank_i(d)), commonly using k = 60 to promote dual-list consensus.

## Retrieval Evaluation
Hit@K reports whether at least one expected document appears in the top K results. Mean Reciprocal Rank (MRR) averages 1 / rank of the first relevant result. Recall@K tracks the fraction of all relevant documents recovered. NDCG@K grades full ranking order using logarithmic position discounting 1 / log2(rank + 1).`,
      },
      {
        id: "tool_security",
        title: "Tool-Calling Security & SSRF",
        content: `# Safe External Fetching
Any MCP tool or agent accepting user- or model-supplied URLs must guard against Server-Side Request Forgery (SSRF). Strictly allowlist hostnames (for example github.com, api.github.com, raw.githubusercontent.com), validate path segments against traversal (..), reject private IP ranges, enforce fetch timeouts, cap maximum response bytes, and never persist user-supplied tokens or API keys.`,
      },
    ],
  },
];

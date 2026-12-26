import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseGitHubRepo } from "../github-qa";
import { handleMCPMessage } from "../server";
import type { GroundedAnswerResult, JsonRpcError, JsonRpcSuccess } from "../types";

describe("MCP JSON-RPC 2.0 Protocol", () => {
  it("negotiates protocol version and advertises capabilities on initialize", async () => {
    const res = (await handleMCPMessage({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26", clientInfo: { name: "test", version: "0.1" } },
    })) as JsonRpcSuccess;
    const result = res.result as { protocolVersion: string; serverInfo: { name: string }; capabilities: Record<string, unknown> };
    assert.equal(result.protocolVersion, "2025-03-26");
    assert.equal(result.serverInfo.name, "ask-mcp");
    assert.ok("tools" in result.capabilities && "resources" in result.capabilities && "prompts" in result.capabilities);
  });

  it("returns null for notifications (no response body)", async () => {
    const res = await handleMCPMessage({
      jsonrpc: "2.0",
      method: "notifications/initialized",
    });
    assert.equal(res, null);
  });

  it("lists all 5 tools, readable resources, and prompts", async () => {
    const tools = (await handleMCPMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" })) as JsonRpcSuccess;
    const toolNames = ((tools.result as { tools: Array<{ name: string }> }).tools).map((t) => t.name);
    assert.deepEqual(toolNames, [
      "ask_question",
      "search_knowledge",
      "ask_github_repo",
      "list_corpora",
      "get_document",
    ]);

    const resList = (await handleMCPMessage({ jsonrpc: "2.0", id: 3, method: "resources/list" })) as JsonRpcSuccess;
    assert.ok(((resList.result as { resources: unknown[] }).resources).length >= 9);

    const read = (await handleMCPMessage({
      jsonrpc: "2.0",
      id: 4,
      method: "resources/read",
      params: { uri: "knowledge://mcp_spec/transports" },
    })) as JsonRpcSuccess;
    assert.ok(((read.result as { contents: Array<{ text: string }> }).contents[0].text).includes("Streamable HTTP"));

    const prompts = (await handleMCPMessage({ jsonrpc: "2.0", id: 5, method: "prompts/list" })) as JsonRpcSuccess;
    assert.equal(((prompts.result as { prompts: unknown[] }).prompts).length, 2);
  });

  it("returns proper JSON-RPC error codes for invalid methods and params", async () => {
    const unknown = (await handleMCPMessage({ jsonrpc: "2.0", id: 6, method: "does/not/exist" })) as JsonRpcError;
    assert.equal(unknown.error.code, -32601);

    const badTool = (await handleMCPMessage({
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "nonexistent_tool", arguments: {} },
    })) as JsonRpcError;
    assert.equal(badTool.error.code, -32602);
  });
});

describe("Grounded QA & Retrieval Tools", () => {
  it("answers in-domain questions via ask_question with citations and abstains off-topic", async () => {
    const ok = (await handleMCPMessage({
      jsonrpc: "2.0",
      id: 10,
      method: "tools/call",
      params: {
        name: "ask_question",
        arguments: {
          question: "How does tiny-gpt serialize checkpoints?",
          corpus: "shlndra_projects",
        },
      },
    })) as JsonRpcSuccess;

    const payload = (ok.result as { structuredContent: GroundedAnswerResult }).structuredContent;
    assert.equal(payload.abstained, false);
    assert.ok(payload.answer.includes("TGPT"));
    assert.ok(payload.sources.length >= 1);
    assert.ok(payload.groundedness > 0.7);

    const off = (await handleMCPMessage({
      jsonrpc: "2.0",
      id: 11,
      method: "tools/call",
      params: {
        name: "ask_question",
        arguments: {
          question: "What is the best lasagna baking temperature in Fahrenheit?",
          corpus: "mcp_spec",
        },
      },
    })) as JsonRpcSuccess;
    const offPayload = (off.result as { structuredContent: GroundedAnswerResult }).structuredContent;
    assert.equal(offPayload.abstained, true);
    assert.equal(offPayload.sources.length, 0);
  });

  it("retrieves ranked chunks via search_knowledge and blocks SSRF hosts on ask_github_repo", async () => {
    const search = (await handleMCPMessage({
      jsonrpc: "2.0",
      id: 12,
      method: "tools/call",
      params: {
        name: "search_knowledge",
        arguments: { query: "Reciprocal Rank Fusion k=60", mode: "hybrid", topK: 3 },
      },
    })) as JsonRpcSuccess;
    const data = (search.result as { structuredContent: { hits: Array<{ docId: string; bm25Score: number }> } }).structuredContent;
    assert.ok(data.hits.length >= 1);
    assert.ok(data.hits[0].bm25Score > 0);

    assert.throws(() => parseGitHubRepo("http://169.254.169.254/latest/meta-data"));
    assert.throws(() => parseGitHubRepo("https://evil.example/foo/bar"));

    const ssrf = (await handleMCPMessage({
      jsonrpc: "2.0",
      id: 13,
      method: "tools/call",
      params: {
        name: "ask_github_repo",
        arguments: { repo: "https://evil.example/foo/bar", question: "test" },
      },
    })) as JsonRpcSuccess;
    assert.equal((ssrf.result as { isError?: boolean }).isError, true);
  });
});

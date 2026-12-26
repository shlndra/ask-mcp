import readline from "node:readline";
import { handleMCPMessage } from "../src/mcp/server";

/**
 * Local stdio MCP transport (newline-delimited JSON-RPC 2.0 on stdin/stdout).
 * Diagnostic output goes strictly to stderr so framing on stdout stays valid.
 */
const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

process.stderr.write("[ask-mcp] stdio server ready\n");

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const response = await handleMCPMessage(parsed);
    if (response !== null) {
      process.stdout.write(`${JSON.stringify(response)}\n`);
    }
  } catch {
    process.stdout.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error: invalid JSON." },
      })}\n`
    );
  }
});

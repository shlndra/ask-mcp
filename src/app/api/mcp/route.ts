import { MCP_PROMPTS, MCP_RESOURCES, MCP_TOOLS, SERVER_INFO, handleMCPMessage } from "@/mcp/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Mcp-Session-Id, Authorization",
};

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET() {
  return new Response(
    JSON.stringify(
      {
        server: SERVER_INFO,
        protocol: "Model Context Protocol (Streamable HTTP, stateless)",
        supportedVersions: ["2025-03-26", "2024-11-05"],
        endpoint: "/api/mcp",
        methods: [
          "initialize",
          "ping",
          "tools/list",
          "tools/call",
          "resources/list",
          "resources/read",
          "prompts/list",
          "prompts/get",
        ],
        counts: {
          tools: MCP_TOOLS.length,
          resources: MCP_RESOURCES.length,
          prompts: MCP_PROMPTS.length,
        },
        usage:
          'Send JSON-RPC 2.0 POST requests with Content-Type: application/json to this endpoint.',
      },
      null,
      2
    ),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        ...CORS_HEADERS,
      },
    }
  );
}

export async function DELETE() {
  // Stateless Streamable HTTP servers hold no session state to tear down
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: Request) {
  let payload: unknown;
  try {
    const raw = await req.text();
    payload = JSON.parse(raw);
  } catch {
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error: invalid JSON payload." },
      }),
      {
        status: 400,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          ...CORS_HEADERS,
        },
      }
    );
  }

  // Batch JSON-RPC support
  if (Array.isArray(payload)) {
    if (payload.length === 0) {
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32600, message: "Invalid Request: empty batch array." },
        }),
        {
          status: 400,
          headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS },
        }
      );
    }
    const results = (await Promise.all(payload.map((msg) => handleMCPMessage(msg)))).filter(
      (r) => r !== null
    );
    if (results.length === 0) {
      return new Response(null, { status: 202, headers: CORS_HEADERS });
    }
    return new Response(JSON.stringify(results), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        ...CORS_HEADERS,
      },
    });
  }

  const response = await handleMCPMessage(payload);
  if (response === null) {
    // Notification (no `id`) -> HTTP 202 Accepted with empty body
    return new Response(null, { status: 202, headers: CORS_HEADERS });
  }

  return new Response(JSON.stringify(response), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
    },
  });
}

import { QAIndex } from "./qa-engine";
import type { CorpusDocument } from "./types";

const SEGMENT_RE = /^[A-Za-z0-9_.-]+$/;
const FETCH_TIMEOUT_MS = 8000;
const MAX_FILE_BYTES = 100_000;

export function parseGitHubRepo(input: string): { owner: string; repo: string } {
  const raw = input.trim().replace(/\.git$/, "").replace(/\/+$/, "");
  let owner = "";
  let repo = "";

  if (/^https?:\/\//i.test(raw)) {
    const url = new URL(raw);
    if (url.hostname !== "github.com" && url.hostname !== "www.github.com") {
      throw new Error("Only github.com repositories are allowed.");
    }
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length < 2) throw new Error("Expected github.com/owner/repo URL.");
    owner = parts[0];
    repo = parts[1];
  } else {
    const parts = raw.split("/").filter(Boolean);
    if (parts.length !== 2) throw new Error('Provide "owner/repo" or a github.com URL.');
    owner = parts[0];
    repo = parts[1];
  }

  if (!SEGMENT_RE.test(owner) || !SEGMENT_RE.test(repo) || owner === ".." || repo === "..") {
    throw new Error("Invalid GitHub repository identifier.");
  }
  return { owner, repo };
}

function headers(): HeadersInit {
  const h: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "ask-mcp-server/1.0",
  };
  if (process.env.GITHUB_TOKEN?.trim()) {
    h.Authorization = `Bearer ${process.env.GITHUB_TOKEN.trim()}`;
  }
  return h;
}

/**
 * Dynamically fetch key docs & source files from a public GitHub repository,
 * index them with QAIndex, and answer a natural-language question with citations.
 */
export async function answerGitHubRepoQuestion(
  repoInput: string,
  question: string,
  explicitBranch?: string,
  explicitFilePath?: string
) {
  const { owner, repo } = parseGitHubRepo(repoInput);

  const metaRes = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
    headers: headers(),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    cache: "no-store",
  });
  if (metaRes.status === 404) throw new Error(`Repository ${owner}/${repo} not found or private.`);
  if (metaRes.status === 403 || metaRes.status === 429) {
    throw new Error("GitHub API rate limit reached. Try again later or configure GITHUB_TOKEN.");
  }
  if (!metaRes.ok) throw new Error(`GitHub API error (${metaRes.status}).`);
  const meta = (await metaRes.json()) as { default_branch?: string };
  const branch = explicitBranch?.trim() || meta.default_branch || "main";

  const candidatePaths: string[] = [];
  if (explicitFilePath?.trim()) {
    const clean = explicitFilePath.trim().replace(/^\/+/, "");
    if (clean.includes("..")) throw new Error("Invalid filePath.");
    candidatePaths.push(clean);
  } else {
    const treeRes = await fetch(
      `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
      { headers: headers(), signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), cache: "no-store" }
    );
    if (!treeRes.ok) throw new Error(`GitHub tree API error (${treeRes.status}).`);
    const treeData = (await treeRes.json()) as {
      tree?: Array<{ path: string; type: string; size?: number }>;
    };
    const blobs = (treeData.tree ?? []).filter(
      (b) => b.type === "blob" && (b.size ?? 0) <= MAX_FILE_BYTES
    );

    const priority = blobs
      .map((b) => {
        const lower = b.path.toLowerCase();
        let score = 0;
        if (lower === "readme.md") score = 100;
        else if (lower.endsWith(".md") && !lower.includes("node_modules")) score = 60;
        else if (lower === "package.json" || lower === "pyproject.toml") score = 55;
        else if (/\.(ts|tsx|js|py)$/.test(lower) && !/(test|spec|lock|node_modules)/.test(lower)) score = 35;
        return { path: b.path, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
      .slice(0, 10);

    candidatePaths.push(...priority.map((p) => p.path));
  }

  const fetchedDocs: CorpusDocument[] = [];
  await Promise.all(
    candidatePaths.map(async (p) => {
      const safePath = p.split("/").map(encodeURIComponent).join("/");
      const r = await fetch(
        `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${safePath}`,
        { headers: { "User-Agent": "ask-mcp-server/1.0" }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), cache: "no-store" }
      );
      if (!r.ok) return;
      const text = await r.text();
      if (text.length > MAX_FILE_BYTES || text.includes("\0")) return;
      // Convert package.json into clean prose metadata rather than raw JSON lines
      if (p.toLowerCase() === "package.json") {
        try {
          const pkg = JSON.parse(text) as {
            name?: string;
            description?: string;
            scripts?: Record<string, string>;
            dependencies?: Record<string, string>;
          };
          const deps = Object.keys(pkg.dependencies ?? {});
          const scripts = Object.keys(pkg.scripts ?? {});
          const summary = [
            `# ${pkg.name ?? repo} package metadata`,
            pkg.description ? `${pkg.description}.` : "",
            scripts.length > 0 ? `Available scripts: ${scripts.join(", ")}.` : "",
            deps.length > 0 ? `Runtime dependencies: ${deps.join(", ")}.` : "",
          ]
            .filter(Boolean)
            .join("\n\n");
          fetchedDocs.push({ id: p, title: p, path: p, content: summary });
          return;
        } catch {
          return;
        }
      }
      fetchedDocs.push({ id: p, title: p, path: p, content: text });
    })
  );

  if (fetchedDocs.length === 0) {
    throw new Error(`No readable text files found in ${owner}/${repo}@${branch}.`);
  }

  const index = new QAIndex(`${owner}/${repo}@${branch}`, fetchedDocs);
  const answer = index.answer(question, 4, []);
  return {
    repo: `${owner}/${repo}`,
    branch,
    filesIndexed: fetchedDocs.map((d) => d.path),
    ...answer,
  };
}

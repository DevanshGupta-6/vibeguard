import { AuditError, type SourceFile } from "@/types/audit";

const MAX_FILES = 12;
const MAX_TOTAL = 40_000;
const MAX_FILE = 15_000;

const IGNORE = /(^|\/)(node_modules|\.next|\.git|dist|build|coverage|public|assets|__tests__|tests?|e2e)\//;
const SKIP = /(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$|\.(test|spec)\.[cm]?[jt]sx?$|\.(png|jpe?g|gif|svg|ico|webp|woff2?|ttf|mp4|pdf|map)$/i;

// Lower rank = higher signal. null = excluded.
const RULES: [RegExp, number][] = [
  [/(^|\/)(\.cursorrules|CLAUDE\.md|AGENTS\.md|\.github\/copilot-instructions\.md|\.cursor\/rules\/[^/]+|(\.cursor\/|\.vscode\/)?mcp\.json)$/i, -2],
  [/^package\.json$/, -1],
  [/(^|\/)\.env(\..+)?$/, 0],
  [/(^|\/)supabase\/migrations\/[^/]+\.sql$/, 1],
  [/(^|\/)(next\.config|middleware)\.[cm]?[jt]s$/, 2],
  [/(^|\/)(src\/)?app\/api\/.+\.[cm]?[jt]sx?$/, 3],
  [/(^|\/)prisma\/schema\.prisma$/, 4],
  [/(^|\/)(lib|utils|server)\/.*(auth|db|supabase|session)[^/]*\.[cm]?[jt]sx?$/, 5],
];

function rank(path: string): number | null {
  if (IGNORE.test(path) || SKIP.test(path)) return null;
  const hit = RULES.find(([re]) => re.test(path));
  return hit ? hit[1] : null;
}

export function parseRepo(input: string): { owner: string; repo: string } | null {
  const m = input
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, "")
    .replace(/\.git$/, "")
    .replace(/\/+$/, "")
    .match(/^([\w.-]+)\/([\w.-]+)/);
  return m ? { owner: m[1], repo: m[2] } : null;
}

async function gh(path: string, raw = false): Promise<Response> {
  const headers: Record<string, string> = {
    Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
    "User-Agent": "vibeguard",
  };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(`https://api.github.com${path}`, { headers, cache: "no-store" });
  if (res.status === 404) throw new AuditError("Repo not found, or it is not public.", 404);
  if (res.status === 403 || res.status === 429)
    throw new AuditError("GitHub rate limit hit. Set GITHUB_TOKEN or load the sample app.", 429);
  if (!res.ok) throw new AuditError(`GitHub returned ${res.status}.`, 502);
  return res;
}

export async function fetchRepoFiles(owner: string, repo: string): Promise<SourceFile[]> {
  const meta = (await (await gh(`/repos/${owner}/${repo}`)).json()) as { default_branch: string };
  const tree = (await (
    await gh(`/repos/${owner}/${repo}/git/trees/${encodeURIComponent(meta.default_branch)}?recursive=1`)
  ).json()) as { tree: { path: string; type: string; size?: number }[] };

  const picked = tree.tree
    .filter((t) => t.type === "blob" && (t.size ?? 0) <= MAX_FILE && rank(t.path) !== null)
    .sort((a, b) => (rank(a.path) ?? 9) - (rank(b.path) ?? 9))
    .slice(0, MAX_FILES);

  const fetched = await Promise.all(
    picked.map(async (t) => {
      const p = t.path.split("/").map(encodeURIComponent).join("/");
      const res = await gh(`/repos/${owner}/${repo}/contents/${p}?ref=${encodeURIComponent(meta.default_branch)}`, true);
      return { path: t.path, content: await res.text() };
    })
  );

  const out: SourceFile[] = [];
  let total = 0;
  for (const f of fetched) {
    const room = MAX_TOTAL - total;
    if (room < 500) break;
    const content = f.content.length > room ? f.content.slice(0, room) : f.content;
    out.push({ path: f.path, content });
    total += content.length;
  }
  return out;
}
export function applyFindingPatch(
  fileContent: string,
  originalCode: string,
  fixedCode: string
): { patched: string; applied: boolean } {
  const miss = { patched: fileContent, applied: false };
  if (!originalCode.trim()) return miss;

  // 1) exact substring
  if (fileContent.includes(originalCode)) {
    return { patched: fileContent.replace(originalCode, () => fixedCode), applied: true };
  }

  // 2) line-by-line match ignoring leading/trailing whitespace
  const eol = fileContent.includes("\r\n") ? "\r\n" : "\n";
  const lines = fileContent.split(/\r?\n/);
  const origLines = originalCode.split(/\r?\n/);
  while (origLines.length && !origLines[0].trim()) origLines.shift();
  while (origLines.length && !origLines[origLines.length - 1].trim()) origLines.pop();
  const want = origLines.map((l) => l.trim());
  if (want.length === 0) return miss;
  const oi = origLines[0].match(/^\s*/)?.[0] ?? "";

  for (let i = 0; i + want.length <= lines.length; i++) {
    if (!want.every((w, j) => lines[i + j].trim() === w)) continue;
    const fi = lines[i].match(/^\s*/)?.[0] ?? "";
    const repl =
      fixedCode.trim() === ""
        ? []
        : fixedCode.split(/\r?\n/).map((l) => (l.startsWith(oi) ? fi + l.slice(oi.length) : l));
    return { patched: [...lines.slice(0, i), ...repl, ...lines.slice(i + want.length)].join(eol), applied: true };
  }
  return miss;
}
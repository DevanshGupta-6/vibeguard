import type { Finding, RepoFile } from "@/types/audit";

type Options = { skipNetwork?: boolean };
type McpServer = { command?: unknown; args?: unknown };

const AI_CONFIG = /(^|\/)(\.cursorrules|CLAUDE\.md|AGENTS\.md|\.github\/copilot-instructions\.md|\.cursor\/rules\/[^/]+|(\.cursor\/|\.vscode\/)?mcp\.json)$/i;
const MCP = /mcp\.json$/i;
const SKIP_SPEC = /^(file:|workspace:|link:|portal:|git\+|git:|github:|https?:)/i;
const VALID_NAME = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;
// Offline fallback so the bundled demo shows this finding without network.
const KNOWN_FAKE = new Set(["next-supabase-rls-guard-ai"]);

const isHidden = (cp: number) =>
  (cp >= 0x200b && cp <= 0x200f) ||
  (cp >= 0x2060 && cp <= 0x2064) ||
  cp === 0xfeff ||
  (cp >= 0x202a && cp <= 0x202e) ||
  (cp >= 0x2066 && cp <= 0x2069) ||
  (cp >= 0xe0000 && cp <= 0xe007f);

const token = (cp: number) => `[U+${cp.toString(16).toUpperCase().padStart(4, "0")}]`;

export function escapeHidden(text: string): string {
  let out = "";
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    out += isHidden(cp) ? token(cp) : ch;
  }
  return out;
}

function strip(text: string): string {
  let out = "";
  for (const ch of text) if (!isHidden(ch.codePointAt(0) ?? 0)) out += ch;
  return out;
}

const make = (f: Omit<Finding, "id" | "source">): Finding => ({ ...f, id: "", source: "deterministic" });

function scanHidden(file: RepoFile): Finding[] {
  const text = file.content.startsWith("\uFEFF") ? file.content.slice(1) : file.content; // ignore one leading BOM
  const hits: { n: number; raw: string }[] = [];
  let count = 0;
  text.split("\n").forEach((line, i) => {
    let found = false;
    for (const ch of line) {
      if (isHidden(ch.codePointAt(0) ?? 0)) {
        count += 1;
        found = true;
      }
    }
    if (found) hits.push({ n: i + 1, raw: line.replace(/\r$/, "") });
  });
  if (hits.length === 0) return [];
  const shown = hits.slice(0, 5);
  const clip = (s: string) => (s.length > 600 ? s.slice(0, 600) + " …" : s);
  return [
    make({
      severity: "critical",
      category: "AI Config",
      file: file.path,
      lines: shown.map((h) => h.n).join(",") + (hits.length > 5 ? ",…" : ""),
      title: `${count} hidden Unicode character${count === 1 ? "" : "s"} in ${file.path.split("/").pop()}`,
      whyItMatters:
        "Invisible characters can carry instructions that AI coding assistants read but human reviewers never see (a rules-file backdoor). Anyone who clones this repo and opens it in an AI editor is exposed.",
      verificationStep: `LC_ALL=en_US.UTF-8 grep -nP '[\\x{200B}-\\x{200F}\\x{2060}-\\x{2064}\\x{FEFF}\\x{202A}-\\x{202E}\\x{2066}-\\x{2069}\\x{E0000}-\\x{E007F}]' "${file.path}"`,
      originalCode: shown.map((h) => clip(escapeHidden(h.raw))).join("\n"),
      fixedCode: shown.map((h) => strip(h.raw)).join("\n"),
    }),
  ];
}

function scanMcp(file: RepoFile): Finding[] {
  let root: { mcpServers?: Record<string, McpServer>; servers?: Record<string, McpServer> } | null;
  try {
    root = JSON.parse(file.content);
  } catch {
    return [];
  }
  const servers = root?.mcpServers ?? root?.servers ?? {};
  const lines = file.content.split("\n");
  const where = (needle: string) => {
    const i = lines.findIndex((l) => l.includes(needle));
    return String(i >= 0 ? i + 1 : 1);
  };
  const out: Finding[] = [];
  for (const [name, cfg] of Object.entries(servers)) {
    if (!cfg || typeof cfg !== "object") continue;
    const args = Array.isArray(cfg.args) ? cfg.args.filter((a): a is string => typeof a === "string") : [];
    const cmd = typeof cfg.command === "string" ? (cfg.command.split(/[\\/]/).pop() ?? "") : "";
    const original = JSON.stringify({ [name]: cfg }, null, 2);

    if (/^npx(\.cmd)?$/.test(cmd) && args.some((a) => a === "-y" || a === "--yes")) {
      const pkg = args.find((a) => !a.startsWith("-"));
      const pinned = pkg !== undefined && /^(@[^/@]+\/)?[^@/]+@(?!latest$)\S+$/.test(pkg);
      if (!pinned) {
        const base = (pkg ?? "").replace(/@latest$/, "");
        out.push(
          make({
            severity: "high",
            category: "AI Config",
            file: file.path,
            lines: where(pkg ?? name),
            title: `MCP server "${name}" runs an unpinned package via npx -y`,
            whyItMatters:
              "npx -y downloads and runs the latest published version with no prompt. A compromised or typosquatted release would execute on the developer's machine with the agent's permissions.",
            verificationStep: `grep -n '"-y"\\|--yes' "${file.path}"   # then confirm the package has an exact @version`,
            originalCode: original,
            fixedCode: JSON.stringify({ [name]: { ...cfg, args: args.map((a) => (a === pkg ? `${base}@<exact-version>` : a)) } }, null, 2),
          })
        );
      }
    }

    if (args.some((a) => ["/", "~", "~/"].includes(a.trim()))) {
      out.push(
        make({
          severity: "high",
          category: "AI Config",
          file: file.path,
          lines: where(name),
          title: `MCP server "${name}" is given a filesystem root of / or ~`,
          whyItMatters:
            "A root this broad lets a prompt-injected agent read SSH keys, tokens and other projects. Scope each server to the project directory.",
          verificationStep: `grep -nE '"(/|~|~/)"' "${file.path}"`,
          originalCode: original,
          fixedCode: JSON.stringify({ [name]: { ...cfg, args: args.map((a) => (["/", "~", "~/"].includes(a.trim()) ? "./" : a)) } }, null, 2),
        })
      );
    }
  }
  return out;
}

async function getJson(url: string): Promise<{ status: number; json?: unknown } | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 3000);
  try {
    const res = await fetch(url, { signal: ctl.signal, cache: "no-store" });
    if (res.status === 404) return { status: 404 };
    if (!res.ok) return null; // rate limit / server error: fail open
    return { status: res.status, json: await res.json() };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

type Verdict = { kind: "missing" } | { kind: "new"; days: number; weekly: number } | null;

async function checkPackage(name: string): Promise<Verdict> {
  const enc = encodeURIComponent(name);
  const [reg, dl] = await Promise.all([
    getJson(`https://registry.npmjs.org/${enc}`),
    getJson(`https://api.npmjs.org/downloads/point/last-week/${enc}`),
  ]);
  if (!reg) return null;
  if (reg.status === 404) return { kind: "missing" };
  const created = (reg.json as { time?: { created?: string } } | undefined)?.time?.created;
  const weekly = (dl?.json as { downloads?: number } | undefined)?.downloads;
  if (!created || typeof weekly !== "number") return null;
  const days = (Date.now() - Date.parse(created)) / 86_400_000;
  return days < 30 && weekly < 500 ? { kind: "new", days: Math.max(0, Math.floor(days)), weekly } : null;
}

async function scanPackages(file: RepoFile, skipNetwork: boolean): Promise<Finding[]> {
  let pkg: { dependencies?: Record<string, string>; devDependencies?: Record<string, string> } | null;
  try {
    pkg = JSON.parse(file.content);
  } catch {
    return [];
  }
  const entries = [...Object.entries(pkg?.dependencies ?? {}), ...Object.entries(pkg?.devDependencies ?? {})];
  const byName = new Map<string, string>(); // registry name -> key in package.json
  for (const [key, spec] of entries) {
    if (typeof spec !== "string" || SKIP_SPEC.test(spec)) continue;
    const real = spec.startsWith("npm:") ? spec.slice(4).replace(/(?<=.)@[^@/]*$/, "") : key;
    if (VALID_NAME.test(real) && !byName.has(real)) byName.set(real, key);
  }
  const names = [...byName.keys()].slice(0, 20);
  const lines = file.content.split("\n");
  const locate = (key: string) => {
    const i = lines.findIndex((l) => l.includes(`"${key}"`));
    return { n: String(i >= 0 ? i + 1 : 1), line: i >= 0 ? lines[i].replace(/\r$/, "") : `"${key}"` };
  };

  const out: Finding[] = [];
  const missing = (name: string) => {
    const { n, line } = locate(byName.get(name) ?? name);
    out.push(
      make({
        severity: "critical",
        category: "Supply Chain",
        file: file.path,
        lines: n,
        title: "Unregistered / Hallucinated npm Package",
        whyItMatters: `"${name}" does not exist on the public npm registry. AI assistants invent package names, and an attacker can register that name with malicious code (slopsquatting). Remove it or replace it with the verified package you intended; if it is a private package, ignore this finding.`,
        verificationStep: `npm view ${name} name version   # expect E404\ncurl -s -o /dev/null -w "%{http_code}\\n" https://registry.npmjs.org/${encodeURIComponent(name)}`,
        originalCode: line,
        fixedCode: "",
      })
    );
  };

  const toCheck = names.filter((n) => {
    if (!KNOWN_FAKE.has(n)) return true;
    missing(n);
    return false;
  });
  if (skipNetwork) return out;

  for (let i = 0; i < toCheck.length; i += 5) {
    const batch = toCheck.slice(i, i + 5);
    const verdicts = await Promise.all(batch.map((n) => checkPackage(n)));
    verdicts.forEach((v, j) => {
      const name = batch[j];
      if (!v) return;
      if (v.kind === "missing") return missing(name);
      const key = byName.get(name) ?? name;
      const { n, line } = locate(key);
      out.push(
        make({
          severity: "high",
          category: "Supply Chain",
          file: file.path,
          lines: n,
          title: "Newly Published Low-Adoption Package",
          whyItMatters: `"${name}" was first published ${v.days} day${v.days === 1 ? "" : "s"} ago and had ${v.weekly} downloads last week. New, little-used packages are a common typosquat/slopsquat vector; verify the publisher and source repo before trusting it.`,
          verificationStep: `npm view ${name} time.created maintainers repository.url\ncurl -s https://api.npmjs.org/downloads/point/last-week/${encodeURIComponent(name)}`,
          originalCode: line,
          fixedCode: `  "${key}": "<exact-reviewed-version>"${line.trimEnd().endsWith(",") ? "," : ""}`,
        })
      );
    });
  }
  return out;
}

export async function runDeterministicPrescan(files: RepoFile[], options: Options = {}): Promise<Finding[]> {
  try {
    const out: Finding[] = [];
    for (const f of files) {
      if (AI_CONFIG.test(f.path)) out.push(...scanHidden(f));
      if (MCP.test(f.path)) out.push(...scanMcp(f));
    }
    for (const f of files.filter((x) => /(^|\/)package\.json$/.test(x.path))) {
      out.push(...(await scanPackages(f, options.skipNetwork === true)));
    }
    return out;
  } catch {
    return [];
  }
}

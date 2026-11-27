import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { AuditError, type BlastRadius, type Finding } from "@/types/audit";
import { DEMO_URL } from "@/lib/sample-repo";

const UA = "VibeGuard-PassiveCheck/1.0 (read-only)";
const MAX_BYTES = 300_000;
const BLOCKED_HOST = /(^|\.)(localhost|local|internal)$/;

// ---------- SSRF guard ----------
function isPrivateIp(ip: string): boolean {
  const v = ip.toLowerCase();
  if (isIP(v) === 6) {
    if (v === "::1" || v === "::") return true;
    if (v.startsWith("::ffff:")) {
      const dotted = v.slice(7);
      return isIP(dotted) === 4 ? isPrivateIp(dotted) : true; // hex-mapped form: reject conservatively
    }
    return /^(f[cd]|fe[89ab])/.test(v); // unique-local, link-local
  }
  const [a, b] = v.split(".").map(Number);
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

async function validate(raw: string): Promise<URL> {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new AuditError("Enter a valid URL, e.g. https://staging.example.com.", 400);
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new AuditError("Only http:// and https:// URLs can be checked.", 400);
  if (u.username || u.password) throw new AuditError("URLs containing credentials are not allowed.", 400);
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const blocked = new AuditError("That address is private or internal and cannot be checked. Use a publicly reachable staging URL.", 400);
  if (BLOCKED_HOST.test(host) || host === "::1") throw blocked;
  let ips: string[];
  try {
    ips = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  } catch {
    throw new AuditError("Could not resolve that hostname.", 400);
  }
  if (ips.length === 0 || ips.some(isPrivateIp)) throw blocked;
  return u;
}

// ---------- read-only HTTP (4s timeout, manual redirects re-validated, capped body) ----------
type Resp = { status: number; headers: Headers; text: string };

async function request(start: URL, method: "GET" | "HEAD", max = 0): Promise<Resp | null> {
  let current = start;
  for (let hop = 0; hop < 3; hop++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 4000);
    try {
      await validate(current.toString());
      const res = await fetch(current, { method, redirect: "manual", signal: ctl.signal, cache: "no-store", headers: { "User-Agent": UA } });
      const loc = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && loc) {
        current = new URL(loc, current);
        await res.body?.cancel().catch(() => {});
        continue;
      }
      let text = "";
      if (method === "GET" && max > 0 && res.body) {
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let n = 0;
        while (n < max) {
          const { done, value } = await reader.read();
          if (done) break;
          n += value.byteLength;
          text += dec.decode(value, { stream: true });
        }
        await reader.cancel().catch(() => {});
      } else {
        await res.body?.cancel().catch(() => {});
      }
      return { status: res.status, headers: res.headers, text: text.slice(0, max) };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

// ---------- finding builders ----------
const live = (f: Omit<Finding, "id" | "source" | "blastRadius">, br: BlastRadius): Finding => ({
  ...f,
  id: "",
  source: "live-url",
  blastRadius: br,
});

function headersFinding(origin: string, missing: string[]): Finding {
  const value: Record<string, string> = {
    "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
    "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
    "X-Content-Type-Options": "nosniff",
  };
  const rows = missing.map((k) => `        { key: "${k}", value: "${value[k]}" },`).join("\n");
  return live(
    {
      severity: "medium",
      category: "Live Config",
      file: "next.config.ts",
      lines: "headers()",
      title: `Missing security headers: ${missing.join(", ")}`,
      whyItMatters: "Without these headers browsers apply no CSP, no HTTPS pinning and no MIME-sniffing protection, which makes XSS and downgrade attacks easier. Start with this CSP and tighten it (nonces) over time.",
      verificationStep: `curl -sI ${origin} | grep -iE 'content-security-policy|strict-transport-security|x-content-type-options'   # expect all present`,
      originalCode: `// next.config.ts: no headers() entry for: ${missing.join(", ")}`,
      fixedCode: `const nextConfig = {\n  async headers() {\n    return [\n      {\n        source: "/(.*)",\n        headers: [\n${rows}\n        ],\n      },\n    ];\n  },\n};\nexport default nextConfig;`,
    },
    { entry: "Browser Request", controlGap: missing.length > 1 ? "Security Headers Missing" : `${missing[0]} Missing`, asset: "User Sessions", mitigatedControl: "Headers Enforced" }
  );
}

function sourceMapFinding(origin: string, paths: string[]): Finding {
  return live(
    {
      severity: "high",
      category: "Live Config",
      file: paths[0],
      lines: "HTTP 200",
      title: "Publicly Accessible JS Source Map",
      whyItMatters: `${paths.length} source map${paths.length > 1 ? "s are" : " is"} served publicly, so anyone can read your original source, comments and API routes. Disable browser source maps in production and block *.map at the CDN.`,
      verificationStep: `curl -sI ${origin}${paths[0]} | head -1   # a 200 means the map is public`,
      originalCode: paths.map((p) => `// publicly served: ${p}`).join("\n"),
      fixedCode: `// next.config.ts\nconst nextConfig = {\n  productionBrowserSourceMaps: false,\n};\nexport default nextConfig;`,
    },
    { entry: "Public JS Chunk", controlGap: "Source Maps Enabled", asset: "Readable App Source", mitigatedControl: "Source Maps Disabled" }
  );
}

function demoFindings(): Finding[] {
  return [
    sourceMapFinding("https://demo-app.vibeguard.local", ["/_next/static/chunks/app.js.map"]),
    headersFinding("https://demo-app.vibeguard.local", ["Content-Security-Policy", "Strict-Transport-Security"]),
  ];
}

// ---------- checks ----------
function extractScripts(html: string, base: URL): URL[] {
  const urls: URL[] = [];
  for (const m of html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)) {
    try {
      const u = new URL(m[1], base);
      if (u.origin === base.origin && !urls.some((x) => x.pathname === u.pathname)) urls.push(u);
    } catch {
      /* ignore malformed src */
    }
    if (urls.length >= 5) break;
  }
  return urls;
}

async function isPublicMap(script: URL): Promise<boolean> {
  const mapUrl = new URL(script.pathname + ".map", script.origin);
  const head = await request(mapUrl, "HEAD");
  if (head && head.status === 200 && /json/i.test(head.headers.get("content-type") ?? "")) return true;
  if (head && head.status !== 200 && head.status !== 405 && head.status !== 501) return false;
  const get = await request(mapUrl, "GET", 2048);
  return !!get && get.status === 200 && /"version"\s*:\s*3|"sources"\s*:/.test(get.text);
}

const PATTERNS: { type: string; re: RegExp; grep: string }[] = [
  { type: "Google API key", re: /AIza[0-9A-Za-z_-]{35}/g, grep: "AIza[0-9A-Za-z_-]{35}" },
  { type: "OpenAI-style secret key", re: /sk-[A-Za-z0-9]{20,}/g, grep: "sk-[A-Za-z0-9]{20,}" },
  { type: "GitHub token", re: /ghp_[A-Za-z0-9]{36}/g, grep: "ghp_[A-Za-z0-9]{36}" },
];
const JWT = /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;

type Hit = { type: string; redacted: string; grep: string };

// Only redacted prefixes ever leave this function; raw matches are never stored or returned.
function scanSecrets(text: string): Hit[] {
  const hits: Hit[] = [];
  const add = (type: string, raw: string, grep: string) => {
    const redacted = `${raw.slice(0, 6)}...****`;
    if (!hits.some((h) => h.type === type && h.redacted === redacted)) hits.push({ type, redacted, grep });
  };
  for (const p of PATTERNS) for (const m of text.matchAll(p.re)) add(p.type, m[0], p.grep);
  for (const m of text.matchAll(JWT)) {
    try {
      const payload = Buffer.from(m[0].split(".")[1], "base64url").toString("utf-8");
      if (payload.includes("service_role")) add("Supabase service_role JWT", m[0], "eyJ[A-Za-z0-9_-]+\\.eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+");
    } catch {
      /* not a decodable JWT */
    }
  }
  return hits.slice(0, 3);
}

export async function runPassiveLiveCheck(rawUrl: string): Promise<Finding[]> {
  if (rawUrl.trim() === DEMO_URL) return demoFindings();
  const target = await validate(rawUrl); // throws a user-facing AuditError when blocked/invalid

  const out: Finding[] = [];
  try {
    const home = await request(target, "GET", MAX_BYTES);
    if (!home) return [];

    const scripts = extractScripts(home.text, target);
    const scanned = await Promise.all(
      scripts.map(async (u) => {
        const [mapped, js] = await Promise.all([isPublicMap(u), request(u, "GET", MAX_BYTES)]);
        return { u, mapped, hits: js && js.status === 200 ? scanSecrets(js.text) : [] };
      })
    );

    for (const s of scanned) {
      for (const h of s.hits) {
        if (out.length >= 3) break;
        out.push(
          live(
            {
              severity: "critical",
              category: "Live Config",
              file: s.u.pathname,
              lines: "bundle",
              title: `${h.type} exposed in public JS bundle`,
              whyItMatters: "Anyone can read this credential from your public JavaScript. Rotate it now, then keep it in a server-only environment variable. (Some browser-restricted keys are meant to be public; confirm this one is restricted.)",
              verificationStep: `curl -s ${s.u.href} | grep -oE '${h.grep}' | head -1 | cut -c1-8   # prints only an 8-character prefix`,
              originalCode: `${s.u.pathname}: ${h.redacted}`,
              fixedCode: "// Rotate the exposed credential, remove it from client code, and read it only on the server\n// (process.env.NAME with no NEXT_PUBLIC_ prefix, called from an API route).",
            },
            { entry: "Public JS Bundle", controlGap: "Secret Shipped to Client", asset: "Backend Credentials", mitigatedControl: "Server-Only Secret" }
          )
        );
      }
    }

    const maps = scanned.filter((s) => s.mapped).map((s) => s.u.pathname + ".map");
    if (maps.length) out.push(sourceMapFinding(target.origin, maps));

    const missing: string[] = [];
    if (!home.headers.get("content-security-policy")) missing.push("Content-Security-Policy");
    if (target.protocol === "https:" && !home.headers.get("strict-transport-security")) missing.push("Strict-Transport-Security");
    if (!home.headers.get("x-content-type-options")) missing.push("X-Content-Type-Options");
    if (missing.length) out.push(headersFinding(target.origin, missing));
  } catch {
    /* fail gracefully: never crash the repo scan */
  }
  return out;
}
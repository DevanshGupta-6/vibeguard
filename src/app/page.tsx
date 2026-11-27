"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, History } from "lucide-react";
import type { AuditReport, Severity, StoredAudit, Triage } from "@/types/audit";
import { listAudits, saveAudit } from "@/lib/storage";
import TopBar from "@/components/TopBar";
import FindingsList, { SEV_RANK } from "@/components/FindingsList";
import FindingDetail from "@/components/FindingDetail";
import GuardrailsPanel from "@/components/GuardrailsPanel";
import FixPrModel from "@/components/FixPrModel";

function toMarkdown(r: AuditReport): string {
  const head = `# VibeGuard audit: ${r.repo}\n\n**Security health score:** ${Math.round(r.score)}/100\n\n${r.summary}\n`;
  const body = r.findings
    .map(
      (f) =>
        `\n## [${f.severity}] ${f.title}\n\n- Category: ${f.category}\n- Location: \`${f.file}\` (lines ${f.lines})\n\n${f.whyItMatters}\n\n**Verify locally**\n\n\`\`\`\n${f.verificationStep}\n\`\`\`\n\n**Original**\n\n\`\`\`\n${f.originalCode}\n\`\`\`\n\n**Fixed**\n\n\`\`\`\n${f.fixedCode}\n\`\`\`\n`
    )
    .join("");
  return head + body;
}

export default function Page() {
  const [input, setInput] = useState("");
  const [report, setReport] = useState<AuditReport | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<StoredAudit[]>([]);
  const [tab, setTab] = useState<"finding" | "guardrails">("finding");
  const [prOpen, setPrOpen] = useState(false);
  const [liveUrl, setLiveUrl] = useState("");
  const [owned, setOwned] = useState(false);
  const [previewed, setPreviewed] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    listAudits().then(setRecent).catch(() => setRecent([]));
  }, []);

  const findings = useMemo(
    () => [...(report?.findings ?? [])].sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity]),
    [report]
  );
  const visible = filter ? findings.filter((f) => f.category === filter) : findings;
  const selected = visible.find((f) => f.id === selectedId) ?? visible[0] ?? null;
  const counts = useMemo(() => {
    const c: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0 };
    findings.forEach((f) => (c[f.severity] += 1));
    return c;
  }, [findings]);

  function open(r: AuditReport) {
    setReport(r);
    setFilter(null);
    setSelectedId(null);
    setPreviewed(new Set());
  }

  async function run(body: { repo?: string; sample?: boolean; liveUrl?: string; confirmedOwnership?: boolean }) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error((data as { error?: string } | null)?.error ?? `Request failed (${res.status}).`);
      }
      open(data as AuditReport);
      await saveAudit(data as AuditReport);
      setRecent(await listAudits());
    } catch (e) {
      setError(
        e instanceof TypeError
          ? "The request to the server was interrupted. Keep this tab in the foreground, wait for the dev server to finish reloading, then run the audit again."
          : e instanceof Error
            ? e.message
            : "Audit failed."
      );
    } finally {
      setLoading(false);
    }
  }

  function exportMd() {
    if (!report) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([toMarkdown({ ...report, findings })], { type: "text/markdown" }));
    a.download = `vibeguard-${report.repo.replace(/[^\w.-]+/g, "-")}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
    const GAIN: Record<Severity, number> = { critical: 15, high: 8, medium: 4, low: 2 };
  const live = liveUrl.trim() ? { liveUrl: liveUrl.trim(), confirmedOwnership: owned } : {};

  const projected = useMemo(() => {
    if (!report) return null;
    const base = Math.round(report.score);
    const delta = report.findings
      .filter((f) => previewed.has(f.id) || f.triage?.status === "intentional")
      .reduce((n, f) => n + GAIN[f.severity], 0);
    const score = Math.min(100, base + delta);
    return score > base ? { score, delta: score - base } : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report, previewed]);

  function setPreview(id: string, on: boolean) {
    setPreviewed((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  }

  function setTriage(id: string, triage: Triage | undefined) {
    setReport((r) => (r ? { ...r, findings: r.findings.map((f) => (f.id === id ? { ...f, triage } : f)) } : r));
  }
  return (
    <div className="flex h-screen flex-col">
      <TopBar
        input={input}
        onInput={setInput}
        onScan={() => run({ repo: input, ...live })}
        onSample={() => run({ sample: true, ...live })}
        onExport={exportMd}
        onOpenPr={() => setPrOpen(true)}
        liveUrl={liveUrl}
        onLiveUrl={setLiveUrl}
        owned={owned}
        onOwned={setOwned}
        projected={projected}
        loading={loading}
        report={report}
        counts={counts}
      />

      {error && (
        <div role="alert" className="flex items-center gap-2 border-b border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-300">
          <AlertTriangle size={14} /> {error}
        </div>
      )}

      <main className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[380px_1fr]">
        <aside className="flex flex-col gap-6 overflow-y-auto border-r border-zinc-800 p-4">
          {report && (
            <>
              <p className="text-sm leading-6 text-zinc-400">{report.summary}</p>
              <FindingsList
                all={findings}
                visible={visible}
                selectedId={selected?.id ?? null}
                onSelect={setSelectedId}
                filter={filter}
                onFilter={setFilter}
              />
            </>
          )}
          <section>
            <h3 className="mb-2 flex items-center gap-1.5 text-sm font-medium text-zinc-300">
              <History size={14} /> Recent scans
            </h3>
            {recent.length === 0 ? (
              <p className="text-sm text-zinc-500">Scans you run will appear here.</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {recent.map((a) => (
                  <li key={a.id}>
                    <button
                      onClick={() => open(a.report)}
                      className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm hover:bg-zinc-900"
                    >
                      <span className="truncate font-mono text-xs text-zinc-300">{a.report.repo}</span>
                      <span className="ml-2 font-mono text-xs text-zinc-500">{Math.round(a.report.score)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>

        <section className="overflow-y-auto p-6">
          {report && !loading && (
            <div className="mb-4 flex gap-1.5">
              {(["finding", "guardrails"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={`rounded-full border px-3 py-1 text-xs ${
                    tab === t
                      ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300"
                      : "border-zinc-800 text-zinc-400 hover:border-zinc-600"
                  }`}
                >
                  {t === "finding" ? "Finding" : "Guardrails"}
                </button>
              ))}
            </div>
          )}
          {tab === "guardrails" && report && !loading ? (
            <GuardrailsPanel report={report} />
          ) : loading ? (
            <p className="font-mono text-sm text-zinc-400">Fetching files and auditing…</p>
          ) : selected ? (
            <FindingDetail
              key={selected.id}
              finding={selected}
              repo={report?.repo ?? ""}
              summary={report?.summary ?? ""}
              previewed={previewed.has(selected.id)}
              onPreview={(on) => setPreview(selected.id, on)}
              onTriage={(t) => setTriage(selected.id, t)}
            />
          ) : report ? (
            <p className="text-sm text-zinc-400">No issues found in the audited files.</p>
          ) : (
            <p className="max-w-md text-sm leading-6 text-zinc-500">
              Enter a public GitHub repo, or load the sample app, to audit secrets, RLS policies, API auth, input
              handling and CORS.
            </p>
          )}
        </section>
            </main>

      {prOpen && report && <FixPrModel report={report} onClose={() => setPrOpen(false)} />}
    </div>
  );
}

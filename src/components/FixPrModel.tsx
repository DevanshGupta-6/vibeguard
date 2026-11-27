import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ExternalLink, Loader2, X } from "lucide-react";
import type { AuditReport, CreatePrResponse } from "@/types/audit";
import { generateGuardrailFile } from "@/lib/guardrails";
import { SAMPLE_REPO_NAME } from "@/lib/sample-repo";
import { SEV_RANK, SEV_STYLE } from "./FindingsList";

const STEPS = ["Creating branch", "Committing patches", "Opening PR"];

export default function FixPrModal({ report, onClose }: { report: AuditReport; onClose: () => void }) {
  const isSample = report.repo === SAMPLE_REPO_NAME;
  const list = useMemo(
    () => [...report.findings].sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity]),
    [report]
  );
  const [picked, setPicked] = useState<Set<string>>(() => new Set(report.findings.map((f) => f.id)));
  const [withGuard, setWithGuard] = useState(true);
  const [dry, setDry] = useState(isSample);
  const [token, setToken] = useState(""); // component state only: never persisted
  const [step, setStep] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CreatePrResponse | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  function toggle(id: string) {
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  async function submit() {
    setBusy(true);
    setError(null);
    setResult(null);
    setStep(0);
    // The server does all three steps in one request; the stepper is a progress indicator.
    timers.current = [
      setTimeout(() => setStep((s) => Math.max(s, 1)), 1200),
      setTimeout(() => setStep((s) => Math.max(s, 2)), 3000),
    ];
    try {
      const res = await fetch("/api/create-pr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repo: report.repo,
          score: report.score,
          token: token.trim() || undefined,
          dryRun: dry,
          findings: report.findings.filter((f) => picked.has(f.id)),
          includeGuardrails: withGuard
            ? { format: "claude", content: generateGuardrailFile(report, "claude").content }
            : undefined,
        }),
      });
      const data: unknown = await res.json().catch(() => null);
      if (!res.ok) throw new Error((data as { error?: string } | null)?.error ?? `Request failed (${res.status}).`);
      setResult(data as CreatePrResponse);
      setStep(3);
      setToken("");
    } catch (e) {
      setStep(-1);
      setError(
        e instanceof TypeError
          ? "The request to the server was interrupted. Keep this tab open and try again."
          : e instanceof Error
            ? e.message
            : "Could not create the PR."
      );
    } finally {
      timers.current.forEach(clearTimeout);
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Open fix pull request">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-950 p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">
            Open fix PR <span className="ml-2 font-mono text-xs font-normal text-zinc-500">{report.repo}</span>
          </h2>
          <button onClick={onClose} disabled={busy} aria-label="Close" className="text-zinc-500 hover:text-zinc-200 disabled:opacity-40">
            <X size={16} />
          </button>
        </div>

        {result ? (
          <div className="flex flex-col gap-3 text-sm">
            <div className="flex items-center gap-2 text-emerald-300">
              <Check size={16} />
              {result.isDryRun ? "Dry run complete. Nothing was written to GitHub." : `Pull request #${result.prNumber} opened.`}
            </div>
            <p className="font-mono text-xs text-zinc-400">branch: {result.branch}</p>
            <p className="font-mono text-xs text-zinc-400">files: {result.modifiedFiles.join(", ")}</p>
            {result.skippedFindings.length > 0 && (
              <p className="text-xs text-amber-300">
                {result.skippedFindings.length} finding(s) could not be patched automatically and are listed in the PR body.
              </p>
            )}
            {result.prUrl && !result.isDryRun ? (
              <a
                href={result.prUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex w-fit items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-2 text-sm font-medium text-zinc-950 hover:bg-emerald-400"
              >
                View Pull Request on GitHub <ExternalLink size={14} />
              </a>
            ) : (
              <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-md border border-zinc-800 bg-zinc-900/60 p-3 font-mono text-xs leading-5 text-zinc-300">
                {result.prBody}
              </pre>
            )}
            <button onClick={onClose} className="w-fit rounded-md border border-zinc-700 px-3 py-1.5 text-sm hover:bg-zinc-900">
              Close
            </button>
          </div>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy && picked.size > 0) void submit();
            }}
          >
            <fieldset className="max-h-52 overflow-y-auto rounded-md border border-zinc-800 p-2">
              <legend className="px-1 text-xs text-zinc-500">
                Findings ({picked.size}/{list.length})
              </legend>
              {list.map((f) => (
                <label key={f.id} className="flex cursor-pointer items-start gap-2 rounded px-1 py-1 text-sm hover:bg-zinc-900">
                  <input type="checkbox" checked={picked.has(f.id)} onChange={() => toggle(f.id)} className="mt-1 accent-emerald-500" />
                  <span className={`mt-0.5 rounded border px-1.5 text-xs ${SEV_STYLE[f.severity]}`}>{f.severity}</span>
                  <span className="flex-1">
                    {f.title}
                    <span className="block font-mono text-xs text-zinc-500">{f.file}</span>
                  </span>
                </label>
              ))}
            </fieldset>

            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={withGuard} onChange={(e) => setWithGuard(e.target.checked)} className="accent-emerald-500" />
              Include generated guardrail file (<code className="font-mono text-xs">CLAUDE.md</code>)
            </label>

            <label className="flex flex-col gap-1 text-sm">
              GitHub token
              <input
                type="password"
                name="gh-token"
                autoComplete="off"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                disabled={dry && isSample}
                placeholder={dry ? "Optional for dry-run" : "github_pat_…"}
                className="rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-sm placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none disabled:opacity-40"
              />
              <span className="text-xs text-zinc-500">
                Fine-grained PAT with Contents: Read &amp; Write and Pull requests: Read &amp; Write. Sent only to this server for this request; never stored.
              </span>
            </label>

            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={dry} disabled={isSample} onChange={(e) => setDry(e.target.checked)} className="accent-emerald-500" />
              Preview / Dry-Run (no GitHub writes){isSample && <span className="text-xs text-zinc-500"> · always on for the sample repo</span>}
            </label>

            {busy && (
              <ol className="flex flex-col gap-1 text-sm">
                {STEPS.map((s, i) => (
                  <li key={s} className={`flex items-center gap-2 ${i <= step ? "text-zinc-200" : "text-zinc-600"}`}>
                    {i < step ? <Check size={14} className="text-emerald-400" /> : i === step ? <Loader2 size={14} className="animate-spin" /> : <span className="w-3.5" />}
                    {s}
                  </li>
                ))}
              </ol>
            )}
            {error && (
              <p role="alert" className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
                {error}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} disabled={busy} className="rounded-md border border-zinc-700 px-3 py-2 text-sm hover:bg-zinc-900 disabled:opacity-40">
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || picked.size === 0}
                className="rounded-md bg-emerald-500 px-3 py-2 text-sm font-medium text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
              >
                {dry ? "Run dry-run" : "Open pull request"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
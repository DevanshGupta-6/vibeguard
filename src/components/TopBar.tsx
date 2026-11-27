import { Download, FlaskConical, GitPullRequest, Loader2, ScanSearch, ShieldCheck } from "lucide-react";
import type { AuditReport, Severity } from "@/types/audit";
import { SEV_STYLE } from "./FindingsList";
import { DEMO_URL } from "@/lib/sample-repo";

function Ring({ score }: { score: number }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  const color = score >= 80 ? "stroke-emerald-400" : score >= 50 ? "stroke-amber-400" : "stroke-red-500";
  return (
    <div className="relative h-14 w-14 shrink-0" title="Security health score">
      <svg viewBox="0 0 56 56" className="-rotate-90">
        <circle cx="28" cy="28" r={r} className="fill-none stroke-zinc-800" strokeWidth="5" />
        <circle
          cx="28"
          cy="28"
          r={r}
          className={`fill-none ${color}`}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - score / 100)}
        />
      </svg>
      <span className="absolute inset-0 grid place-items-center font-mono text-sm font-semibold">{Math.round(score)}</span>
    </div>
  );
}

type Props = {
  input: string;
  onInput: (v: string) => void;
  onScan: () => void;
  onSample: () => void;
  onExport: () => void;
  onOpenPr: () => void;
  loading: boolean;
  report: AuditReport | null;
  counts: Record<Severity, number>;
  liveUrl: string;
  onLiveUrl: (v: string) => void;
  owned: boolean;
  onOwned: (v: boolean) => void;
  projected: { score: number; delta: number } | null;
};

export default function TopBar({ input, onInput, onScan, onSample, onExport, onOpenPr, liveUrl, onLiveUrl, owned, onOwned, projected, loading, report, counts }: Props) {
  const blocked = liveUrl.trim() !== "" && !owned;
  return (
    <header className="flex flex-wrap items-center gap-3 border-b border-zinc-800 px-4 py-3">
      <div className="flex items-center gap-2 pr-2">
        <ShieldCheck className="text-emerald-400" size={20} />
        <span className="font-semibold tracking-tight">VibeGuard</span>
      </div>

      <form
        className="flex min-w-[260px] flex-1 items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (input.trim() && !loading) onScan();
        }}
      >
        <input
          suppressHydrationWarning
          value={input}
          onChange={(e) => onInput(e.target.value)}
          placeholder="owner/repo or https://github.com/owner/repo"
          spellCheck={false}
          className="w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-sm placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
        />
        <button
          suppressHydrationWarning
          type="submit"
          disabled={loading || !input.trim() || blocked}
          className="flex items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-2 text-sm font-medium text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
        >
          {loading ? <Loader2 size={14} className="animate-spin" /> : <ScanSearch size={14} />}
          Audit
        </button>
        <button
          suppressHydrationWarning
          type="button"
          onClick={onSample}
          disabled={loading || blocked}
          className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-700 px-3 py-2 text-sm text-zinc-200 hover:bg-zinc-900 disabled:opacity-40"
        >
          <FlaskConical size={14} /> Load sample vulnerable app
        </button>
      </form>

      {report && (
        <div className="flex items-center gap-3">
          <div className="flex gap-1.5">
            {(Object.keys(counts) as Severity[]).map((s) => (
              <span key={s} className={`rounded-full border px-2 py-0.5 font-mono text-xs ${SEV_STYLE[s]}`}>
                {counts[s]} {s}
              </span>
            ))}
          </div>
          {projected && (
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-mono text-xs text-emerald-300">
              Projected Score: {projected.score} (+{projected.delta})
            </span>
          )}
          <Ring score={report.score} />
          <button
            onClick={onOpenPr}
            className="flex items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-2 text-sm font-medium text-zinc-950 hover:bg-emerald-400"
          >
            <GitPullRequest size={14} /> Open Fix PR
          </button>
          <button
            onClick={onExport}
            className="flex items-center gap-1.5 rounded-md border border-zinc-700 px-3 py-2 text-sm hover:bg-zinc-900"
          >
            <Download size={14} /> Export report
          </button>
        </div>
      )}
            <div className="order-last flex w-full flex-wrap items-center gap-3 border-t border-zinc-900 pt-3">
        <input
          suppressHydrationWarning
          value={liveUrl}
          onChange={(e) => onLiveUrl(e.target.value)}
          placeholder="Preview / Staging URL (Passive Check), optional"
          aria-label="Preview or staging URL for passive check"
          spellCheck={false}
          className="min-w-[260px] flex-1 rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-sm placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
        />
        <label className="flex items-center gap-2 text-xs text-zinc-400">
          <input type="checkbox" checked={owned} onChange={(e) => onOwned(e.target.checked)} className="accent-emerald-500" />
          I own or have authorization to inspect this URL
        </label>
        <button
          type="button"
          onClick={() => {
            onLiveUrl(DEMO_URL);
            onOwned(true);
          }}
          className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-900"
        >
          Use Demo URL
        </button>
        {blocked && <span className="text-xs text-amber-300">Confirm ownership to run the passive check.</span>}
      </div>
    </header>
  );
}

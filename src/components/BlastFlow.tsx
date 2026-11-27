import type { BlastRadius } from "@/types/audit";

type Tone = "neutral" | "warn" | "bad" | "good";
const TONE: Record<Tone, string> = {
  neutral: "border-zinc-700 bg-zinc-900 text-zinc-200",
  warn: "border-amber-500/40 bg-amber-500/10 text-amber-200",
  bad: "border-red-500/40 bg-red-500/10 text-red-200",
  good: "border-emerald-500/40 bg-emerald-500/10 text-emerald-200",
};

function Node({ caption, label, tone }: { caption: string; label: string; tone: Tone }) {
  return (
    <div className={`min-w-[120px] flex-1 rounded-md border px-3 py-2 transition-colors duration-500 ${TONE[tone]}`}>
      <div className="text-[11px] text-zinc-500">{caption}</div>
      <div className="text-sm font-medium" title={label}>{label}</div>
    </div>
  );
}

function Arrow({ good }: { good: boolean }) {
  return (
    <svg width="28" height="12" viewBox="0 0 28 12" aria-hidden className={`shrink-0 self-center transition-colors duration-500 ${good ? "text-emerald-400" : "text-red-400"}`}>
      <path d="M0 6h24M19 1l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function BlastFlow({ br, previewed, onToggle }: { br: BlastRadius; previewed: boolean; onToggle: (on: boolean) => void }) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-medium text-zinc-200">Blast radius</h3>
        <div className="flex items-center gap-2 text-xs text-zinc-400">
          <span>Preview patch</span>
          <button
            type="button"
            role="switch"
            aria-checked={previewed}
            aria-label="Preview patch"
            onClick={() => onToggle(!previewed)}
            className={`relative h-5 w-9 rounded-full transition-colors ${previewed ? "bg-emerald-500" : "bg-zinc-700"}`}
          >
            <span className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${previewed ? "translate-x-4" : ""}`} />
          </button>
        </div>
      </div>
      <div className="flex items-stretch gap-1.5 overflow-x-auto">
        <Node caption="Entry point" label={br.entry} tone="neutral" />
        <Arrow good={previewed} />
        <Node caption={previewed ? "Mitigated control" : "Control gap"} label={previewed ? br.mitigatedControl : br.controlGap} tone={previewed ? "good" : "bad"} />
        <Arrow good={previewed} />
        <Node caption="Impacted asset" label={br.asset} tone={previewed ? "good" : "warn"} />
      </div>
    </section>
  );
}
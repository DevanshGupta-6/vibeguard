import type { Finding, Severity } from "@/types/audit";

export const SEV_RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
export const SEV_STYLE: Record<Severity, string> = {
  critical: "bg-red-500/15 text-red-300 border-red-500/30",
  high: "bg-orange-500/15 text-orange-300 border-orange-500/30",
  medium: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  low: "bg-sky-500/15 text-sky-300 border-sky-500/30",
};

const SOURCE_STYLE = {
  deterministic: ["Deterministic", "border-violet-500/30 bg-violet-500/10 text-violet-300"],
  ai: ["AI", "border-zinc-700 bg-zinc-800/60 text-zinc-400"],
  "live-url": ["Live URL", "border-cyan-500/30 bg-cyan-500/10 text-cyan-300"],
} as const;

export function SourceBadge({ source }: { source?: Finding["source"] }) {
  if (!source) return null;
  const [label, cls] = SOURCE_STYLE[source];
  return <span className={`rounded border px-1.5 py-0.5 text-[10px] ${cls}`}>{label}</span>;
}

const BASE = ["Secrets & Env", "Supabase RLS", "Unprotected API", "Input Handling", "CORS & Headers", "AI Config", "Supply Chain", "Live Config"];

type Props = {
  all: Finding[];
  visible: Finding[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  filter: string | null;
  onFilter: (c: string | null) => void;
};

export default function FindingsList({ all, visible, selectedId, onSelect, filter, onFilter }: Props) {
  const count = (c: string) => all.filter((f) => f.category === c).length;
  const categories = [...BASE, ...Array.from(new Set(all.map((f) => f.category))).filter((c) => !BASE.includes(c))];
  const pill = (active: boolean) =>
    `rounded-full border px-2.5 py-1 text-xs transition-colors disabled:cursor-default disabled:opacity-40 ${
      active ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300" : "border-zinc-800 text-zinc-400 hover:border-zinc-600"
    }`;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5">
        <button className={pill(filter === null)} onClick={() => onFilter(null)}>
          All ({all.length})
        </button>
        {categories.map((c) => (
          <button
            key={c}
            disabled={count(c) === 0}
            className={pill(filter === c)}
            onClick={() => onFilter(filter === c ? null : c)}
          >
            {c} ({count(c)})
          </button>
        ))}
      </div>
      {visible.length === 0 && <p className="text-sm text-zinc-500">No findings in this category.</p>}
      <ul className="flex flex-col gap-1.5">
        {visible.map((f) => (
          <li key={f.id}>
            <button
              onClick={() => onSelect(f.id)}
              className={`w-full rounded-md border p-3 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                f.id === selectedId ? "border-zinc-600 bg-zinc-900" : "border-zinc-800 hover:bg-zinc-900/60"
              }`}
            >
              <div className="mb-1.5 flex items-center gap-2">
                <span className={`rounded border px-1.5 py-0.5 text-xs ${SEV_STYLE[f.severity]}`}>{f.severity}</span>
                <SourceBadge source={f.source} />
                <span className="truncate text-xs text-zinc-500">{f.category}</span>
              </div>
              <div className="text-sm font-medium text-zinc-100">{f.title}</div>
              <div className="mt-1 truncate font-mono text-xs text-zinc-500">
                {f.file}:{f.lines}
              </div>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

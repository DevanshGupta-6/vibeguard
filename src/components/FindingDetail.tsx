import { useState } from "react";
import { Check, Copy, FlaskConical, ShieldQuestion } from "lucide-react";
import type { Finding, Triage } from "@/types/audit";
import { SEV_STYLE, SourceBadge } from "./FindingsList";
import BlastFlow from "./BlastFlow";
import TriagePanel from "./TriagePanel";

function highlight(line: string) {
  return line.split(/(\[U\+[0-9A-F]{4,6}\])/g).map((part, i) =>
    i % 2 ? (
      <span key={i} className="rounded bg-amber-400/20 px-0.5 font-semibold text-amber-300 ring-1 ring-red-500/40">
        {part}
      </span>
    ) : (
      part
    )
  );
}

function Code({ code, sign }: { code: string; sign: "-" | "+" }) {
  const tone = sign === "-" ? "bg-red-500/10 text-red-200" : "bg-emerald-500/10 text-emerald-200";
  return (
    <pre className="overflow-x-auto rounded-md border border-zinc-800 bg-zinc-900/60 py-2 font-mono text-xs leading-5">
      {code.split("\n").map((l, i) => (
        <div key={i} className={`whitespace-pre px-3 ${tone}`}>
          <span className="select-none opacity-50">{sign} </span>
          {sign === "-" ? highlight(l) : l}
        </div>
      ))}
    </pre>
  );
}

function toPatch(f: Finding): string {
  const minus = f.originalCode.split("\n").map((l) => "-" + l).join("\n");
  const plus = f.fixedCode.split("\n").map((l) => "+" + l).join("\n");
  return `--- a/${f.file}\n+++ b/${f.file}\n@@ lines ${f.lines} @@\n${minus}\n${plus}\n`;
}

type Props = {
  finding: Finding;
  repo: string;
  summary: string;
  previewed: boolean;
  onPreview: (on: boolean) => void;
  onTriage: (t: Triage | undefined) => void;
};

export default function FindingDetail({ finding: f, repo, summary, previewed, onPreview, onTriage }: Props) {
  const [asking, setAsking] = useState(false);
  const [split, setSplit] = useState(false);
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(toPatch(f));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <article className="flex max-w-4xl flex-col gap-5">
      <header>
        <div className="mb-2 flex items-center gap-2">
          <span className={`rounded border px-1.5 py-0.5 text-xs ${SEV_STYLE[f.severity]}`}>{f.severity}</span>
          <SourceBadge source={f.source} />
          <span className="text-xs text-zinc-500">{f.category}</span>
        </div>
        <h2 className="text-lg font-semibold">{f.title}</h2>
        <p className="mt-1 font-mono text-xs text-zinc-500">
          {f.file}:{f.lines}
        </p>
      </header>

      <p className="text-sm leading-6 text-zinc-300">{f.whyItMatters}</p>
      {f.blastRadius && <BlastFlow br={f.blastRadius} previewed={previewed} onToggle={onPreview} />}

      <section>
        <h3 className="mb-2 flex items-center gap-1.5 text-sm font-medium text-zinc-200">
          <FlaskConical size={14} /> Verify locally
        </h3>
        <pre className="overflow-x-auto whitespace-pre-wrap rounded-md border border-zinc-800 bg-zinc-900/60 p-3 font-mono text-xs leading-5 text-zinc-300">
          {f.verificationStep}
        </pre>
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-medium text-zinc-200">Original vs. fixed</h3>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setSplit((s) => !s)}
              className="rounded-md border border-zinc-800 px-2.5 py-1 text-xs text-zinc-400 hover:border-zinc-600"
            >
              {split ? "Unified view" : "Side-by-side view"}
            </button>
            <button
              onClick={copy}
              className="flex items-center gap-1.5 rounded-md bg-emerald-500 px-2.5 py-1 text-xs font-medium text-zinc-950 hover:bg-emerald-400"
            >
              {copied ? <Check size={12} /> : <Copy size={12} />}
              {copied ? "Copied" : "Copy patch"}
            </button>
            <button
              onClick={() => setAsking((a) => !a)}
              className="flex items-center gap-1.5 rounded-md border border-zinc-700 px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-900"
            >
              <ShieldQuestion size={12} /> Mark Intentional
            </button>
          </div>
        </div>
        <div className={split ? "grid grid-cols-1 gap-2 lg:grid-cols-2" : "grid gap-2"}>
          <Code code={f.originalCode} sign="-" />
          <Code code={f.fixedCode} sign="+" />
        </div>
      </section>

      <TriagePanel finding={f} repo={repo} summary={summary} open={asking} onClose={() => setAsking(false)} onTriage={onTriage} />
    </article>
  );
}

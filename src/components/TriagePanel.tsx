import { useState } from "react";
import { Loader2, RotateCcw } from "lucide-react";
import type { Finding, Triage } from "@/types/audit";

type Props = {
  finding: Finding;
  repo: string;
  summary: string;
  open: boolean;
  onClose: () => void;
  onTriage: (t: Triage | undefined) => void;
};

const CARD = {
  intentional: { label: "Accepted Intentional", cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" },
  partial_risk: { label: "Partial Risk Remaining", cls: "border-amber-500/30 bg-amber-500/10 text-amber-200" },
  open: { label: "Risk Still Active", cls: "border-red-500/30 bg-red-500/10 text-red-200" },
} as const;

export default function TriagePanel({ finding: f, repo, summary, open, onClose, onTriage }: Props) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = f.triage;

  async function evaluate() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/triage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ finding: { ...f, triage: undefined }, justification: text.trim(), repoSummary: summary, repo }),
      });
      const data: unknown = await res.json().catch(() => null);
      if (!res.ok) throw new Error((data as { error?: string } | null)?.error ?? `Request failed (${res.status}).`);
      onTriage(data as Triage);
      setText("");
      onClose();
    } catch (e) {
      setError(e instanceof TypeError ? "The request was interrupted. Try again." : e instanceof Error ? e.message : "Evaluation failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {open && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim().length >= 5 && !busy) void evaluate();
          }}
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={1000}
            placeholder="Why is this behavior intentional?"
            className="rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
          />
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={busy || text.trim().length < 5}
              className="flex items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-medium text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
            >
              {busy && <Loader2 size={12} className="animate-spin" />} Evaluate with AI
            </button>
            <button type="button" onClick={onClose} className="text-xs text-zinc-500 hover:text-zinc-300">Cancel</button>
            {error && <span role="alert" className="text-xs text-red-300">{error}</span>}
          </div>
        </form>
      )}
      {t && (
        <div className={`rounded-md border p-3 text-sm ${CARD[t.status].cls}`}>
          <div className="flex items-center justify-between">
            <span className="font-medium">{CARD[t.status].label}</span>
            <button onClick={() => onTriage(undefined)} className="flex items-center gap-1 text-xs opacity-80 hover:opacity-100">
              <RotateCcw size={12} /> Reset triage
            </button>
          </div>
          {t.justification && <p className="mt-2 text-xs opacity-80">Your reason: {t.justification}</p>}
          {t.aiVerdict && <p className="mt-1">{t.aiVerdict}</p>}
          {t.remainingRisk && t.status !== "intentional" && <p className="mt-1 text-xs">Remaining risk: {t.remainingRisk}</p>}
        </div>
      )}
    </div>
  );
}
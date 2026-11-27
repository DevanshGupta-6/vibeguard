import { useMemo, useState } from "react";
import { Check, Copy, Download } from "lucide-react";
import type { AuditReport } from "@/types/audit";
import { generateGuardrailFile, type GuardrailFormat } from "@/lib/guardrails";

const OPTIONS: { id: GuardrailFormat; label: string }[] = [
  { id: "claude", label: "CLAUDE.md" },
  { id: "cursor", label: ".cursorrules" },
  { id: "copilot", label: "Copilot" },
];

export default function GuardrailsPanel({ report }: { report: AuditReport }) {
  const [format, setFormat] = useState<GuardrailFormat>("claude");
  const [copied, setCopied] = useState(false);
  const file = useMemo(() => generateGuardrailFile(report, format), [report, format]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(file.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  function download() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([file.content], { type: "text/markdown" }));
    a.download = file.filename.split("/").pop() ?? "guardrails.md";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5">
          {OPTIONS.map((o) => (
            <button
              key={o.id}
              onClick={() => setFormat(o.id)}
              className={`rounded-full border px-3 py-1 font-mono text-xs ${
                format === o.id
                  ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300"
                  : "border-zinc-800 text-zinc-400 hover:border-zinc-600"
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <button onClick={copy} className="flex items-center gap-1.5 rounded-md bg-emerald-500 px-2.5 py-1 text-xs font-medium text-zinc-950 hover:bg-emerald-400">
            {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? "Copied" : "Copy"}
          </button>
          <button onClick={download} className="flex items-center gap-1.5 rounded-md border border-zinc-700 px-2.5 py-1 text-xs hover:bg-zinc-900">
            <Download size={12} /> Download
          </button>
        </div>
      </div>
      <p className="font-mono text-xs text-zinc-500">{file.filename}</p>
      <pre className="overflow-x-auto whitespace-pre-wrap rounded-md border border-zinc-800 bg-zinc-900/60 p-4 font-mono text-xs leading-5 text-zinc-300">
        {file.content}
      </pre>
    </div>
  );
}
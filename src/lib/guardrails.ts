import type { AuditReport } from "@/types/audit";

export type GuardrailFormat = "claude" | "cursor" | "copilot";
export const GUARDRAIL_HEADING = "# VibeGuard Security Guardrails";
export const GUARDRAIL_FILES: Record<GuardrailFormat, string> = {
  claude: "CLAUDE.md",
  cursor: ".cursorrules",
  copilot: ".github/copilot-instructions.md",
};

export function generateGuardrailFile(
  report: AuditReport,
  format: GuardrailFormat
): { filename: string; content: string } {
  const cats = new Set(report.findings.map((f) => f.category));
  const rules = [...(report.recommendedRules ?? [])];

  if (cats.has("AI Config"))
    rules.push(
      "DO NOT put invisible Unicode, zero-width or bidi control characters in agent config or rules files. DO pin every MCP server to an exact version and never run unpinned packages with npx -y."
    );
  if (cats.has("Supply Chain"))
    rules.push(
      "DO verify that every npm package exists on the registry, with a real maintainer and meaningful adoption, before installing it. DO NOT add AI-suggested dependencies you have not verified."
    );
  if (report.findings.some((f) => f.category === "Supabase RLS" || /\brls\b|row.level/i.test(f.title)))
    rules.push(
      "DO add ENABLE ROW LEVEL SECURITY and explicit auth.uid() policies on every new table in every migration. DO NOT use USING (true) policies."
    );

  const seen = new Set<string>();
  const unique = rules
    .map((r) => r.trim())
    .filter((r) => {
      const key = r.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });

  const content = [
    GUARDRAIL_HEADING,
    "",
    `> Audited repo: \`${report.repo}\` · Security score: ${Math.round(report.score)}/100`,
    "> Follow these rules when generating or editing code in this repository.",
    "",
    ...unique.map((r) => `- ${r}`),
    "",
  ].join("\n");

  return { filename: GUARDRAIL_FILES[format], content };
}
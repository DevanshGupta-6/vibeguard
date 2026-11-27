import { z } from "zod";

export const SEVERITIES = ["critical", "high", "medium", "low"] as const;

export const BlastRadiusSchema = z.object({
  entry: z.string(),
  controlGap: z.string(),
  asset: z.string(),
  mitigatedControl: z.string(),
});

export const TriageSchema = z.object({
  status: z.enum(["open", "intentional", "partial_risk"]),
  justification: z.string().optional(),
  aiVerdict: z.string().optional(),
  remainingRisk: z.string().optional(),
});

export const FindingSchema = z.object({
  id: z.string(),
  severity: z.enum(SEVERITIES),
  category: z.string(),
  file: z.string(),
  lines: z.coerce.string(),
  title: z.string(),
  whyItMatters: z.string(),
  verificationStep: z.string(),
  originalCode: z.string(),
  fixedCode: z.string(),
    source: z.enum(["deterministic", "ai", "live-url"]).optional(),
  blastRadius: BlastRadiusSchema.optional(),
  triage: TriageSchema.optional(),
});

export const AuditReportSchema = z.object({
  recommendedRules: z.array(z.string()).optional(),
  repo: z.string(),
  score: z.coerce.number().min(0).max(100),
  summary: z.string(),
  findings: z.array(FindingSchema),
});

export type Severity = (typeof SEVERITIES)[number];
export type Finding = z.infer<typeof FindingSchema>;
export type AuditReport = z.infer<typeof AuditReportSchema>;
export type SourceFile = { path: string; content: string };
export type RepoFile = SourceFile;
export type StoredAudit = { id: string; createdAt: string; report: AuditReport };
export type BlastRadius = z.infer<typeof BlastRadiusSchema>;
export type Triage = z.infer<typeof TriageSchema>;

export class AuditError extends Error {
  constructor(message: string, public status = 500) {
    super(message);
  }
}
export type CreatePrRequest = {
  repo: string;
  token?: string;
  score?: number;
  findings: Finding[];
  includeGuardrails?: { format: "claude" | "cursor" | "copilot"; content: string };
  dryRun?: boolean;
};

export type CreatePrResponse = {
  prUrl?: string;
  prNumber?: number;
  branch: string;
  modifiedFiles: string[];
  skippedFindings: Pick<Finding, "id" | "title" | "file" | "severity">[];
  prBody: string;
  isDryRun: boolean;
};
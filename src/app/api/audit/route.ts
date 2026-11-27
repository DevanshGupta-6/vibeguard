import { NextResponse } from "next/server";
import { z } from "zod";
import { AuditError, type Finding, type SourceFile } from "@/types/audit";
import { fetchRepoFiles, parseRepo } from "@/lib/github";
import { mergeAudit, runAudit } from "@/lib/auditor";
import { runDeterministicPrescan } from "@/lib/prescan";
import { SAMPLE_FILES, SAMPLE_REPO_NAME, SAMPLE_RULES } from "@/lib/sample-repo";
import { runPassiveLiveCheck } from "@/lib/live-check";
import { SAMPLE_BLAST } from "@/lib/sample-repo";

export const runtime = "nodejs";
export const maxDuration = 90;

const Body = z.object({
  repo: z.string().max(200).optional(),
  sample: z.boolean().optional(),
  liveUrl: z.string().max(500).optional(),
  confirmedOwnership: z.boolean().optional(),
});
export async function POST(req: Request) {
  try {
    const body = Body.safeParse(await req.json().catch(() => null));
    if (!body.success) throw new AuditError("Invalid request body.", 400);

    let name: string;
    let files: SourceFile[];
    if (body.data.sample) {
      name = SAMPLE_REPO_NAME;
      files = SAMPLE_FILES;
    } else {
      const parsed = parseRepo(body.data.repo ?? "");
      if (!parsed) throw new AuditError("Invalid repo. Use owner/repo or a github.com URL.", 400);
      name = `${parsed.owner}/${parsed.repo}`;
      files = await fetchRepoFiles(parsed.owner, parsed.repo);
    }
    // Sample runs offline-only prescan (fast, deterministic); real repos also hit the npm registry.
        const liveUrl = body.data.liveUrl?.trim() ?? "";
    if (liveUrl && body.data.confirmedOwnership !== true)
      throw new AuditError("Confirm that you own or are authorized to inspect the live URL.", 400);

    const [pre, live, report] = await Promise.all([
      runDeterministicPrescan(files, { skipNetwork: body.data.sample === true }),
      liveUrl ? runPassiveLiveCheck(liveUrl) : Promise.resolve<Finding[]>([]),
      runAudit(name, files),
    ]);
    const merged = mergeAudit(report, [...pre, ...live]);
    if (!body.data.sample) return NextResponse.json(merged);
    return NextResponse.json({
      ...merged,
      recommendedRules: SAMPLE_RULES,
      findings: merged.findings.map((f) => ({ ...f, blastRadius: SAMPLE_BLAST[f.category] ?? f.blastRadius })),
    });
  } catch (e) {
    const err = e instanceof AuditError ? e : new AuditError("Unexpected server error.", 500);
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
}

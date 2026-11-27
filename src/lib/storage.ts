import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AuditReport, StoredAudit } from "@/types/audit";

const KEY = "vibeguard:audits";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
let client: SupabaseClient | null = null;
let unavailable = false; // set after a failed anonymous sign-in so we stop retrying

// Returns a signed-in (anonymous) Supabase client, or null to use localStorage.
async function sb(): Promise<SupabaseClient | null> {
  if (!url || !anon || unavailable) return null;
  try {
    client ??= createClient(url, anon);
    const { data } = await client.auth.getSession();
    if (!data.session) {
      const { error } = await client.auth.signInAnonymously();
      if (error) {
        unavailable = true;
        return null;
      }
    }
    return client;
  } catch {
    return null;
  }
}

function readLocal(): StoredAudit[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as StoredAudit[];
  } catch {
    return [];
  }
}

export async function listAudits(): Promise<StoredAudit[]> {
  const c = await sb();
  if (c) {
    const { data, error } = await c
      .from("audits")
      .select("id, created_at, report")
      .order("created_at", { ascending: false })
      .limit(10);
    if (!error && data) {
      return data.map((r) => ({ id: r.id as string, createdAt: r.created_at as string, report: r.report as AuditReport }));
    }
  }
  return readLocal().slice(0, 10);
}

export async function saveAudit(report: AuditReport): Promise<void> {
  const c = await sb();
  if (c) {
    const { error } = await c.from("audits").insert({ repo: report.repo, score: Math.round(report.score), report });
    if (!error) return;
  }
  const entry: StoredAudit = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), report };
  try {
    localStorage.setItem(KEY, JSON.stringify([entry, ...readLocal()].slice(0, 10)));
  } catch {
    /* storage full or unavailable */
  }
}

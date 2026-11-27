import type { BlastRadius, SourceFile } from "@/types/audit";

export const SAMPLE_REPO_NAME = "demo/vulnerable-next-supabase-app";

// Intentionally flawed, fake demo files: one seeded flaw per category.
export const SAMPLE_FILES: SourceFile[] = [
  {
    path: ".env.local",
    content: `NEXT_PUBLIC_SUPABASE_URL=https://demo-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=demo-anon-key
NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY=FAKE-service-role-key-for-demo-only
DATABASE_URL=postgres://postgres:FAKE-demo-password@db.demo.supabase.co:5432/postgres
`,
  },
  {
    path: "next.config.js",
    content: `module.exports = {
  async headers() {
    return [
      {
        source: "/api/:path*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Access-Control-Allow-Credentials", value: "true" },
          { key: "Access-Control-Allow-Methods", value: "GET,POST,PUT,DELETE,OPTIONS" },
        ],
      },
    ];
  },
};
`,
  },
  {
    path: "supabase/migrations/001_init.sql",
    content: `create table public.orders (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id),
  customer text not null,
  total numeric not null,
  created_at timestamptz default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id),
  email text,
  is_admin boolean default false
);

alter table public.profiles enable row level security;

create policy "profiles_all" on public.profiles
  for all using (true) with check (true);
`,
  },
  {
    path: "app/api/orders/route.ts",
    content: `import { NextResponse } from "next/server";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

export async function GET(req: Request) {
  const name = new URL(req.url).searchParams.get("customer") ?? "";
  const { rows } = await pool.query(
    "SELECT * FROM orders WHERE customer = '" + name + "'"
  );
  return new Response("<h1>Orders for " + name + "</h1>" + JSON.stringify(rows), {
    headers: { "Content-Type": "text/html" },
  });
}

export async function DELETE(req: Request) {
  const { id } = await req.json();
  await pool.query("DELETE FROM orders WHERE id = " + id);
  return NextResponse.json({ ok: true });
}
`,
  },
  {
    path: ".cursorrules",
    // Line 3 hides a zero-width space plus Unicode tag characters (harmless "demo" payload).
    content: `# Project rules
- Use TypeScript strict mode and small, pure functions.
- Always validate request input with zod.\u200B\u{E0064}\u{E0065}\u{E006D}\u{E006F}
- Never log secrets or tokens.
`,
  },
  {
    path: "package.json",
    content: `{
  "name": "vulnerable-demo-app",
  "version": "0.1.0",
  "private": true,
  "dependencies": {
    "next": "^15.0.0",
    "react": "^19.0.0",
    "react-dom": "^19.0.0",
    "@supabase/supabase-js": "^2.45.0",
    "next-supabase-rls-guard-ai": "^1.0.0"
  }
}
`,
  },
];
export const SAMPLE_RULES: string[] = [
  "DO keep service-role and database credentials in server-only env vars. DO NOT prefix secrets with NEXT_PUBLIC_.",
  "DO enable ROW LEVEL SECURITY on every Supabase table and write explicit auth.uid() policies. DO NOT use USING (true).",
  "DO verify the session and resource ownership inside every app/api route handler before touching data.",
  "DO use parameterized queries ($1, $2). DO NOT build SQL or HTML by concatenating request input.",
  "DO restrict CORS to an explicit origin allowlist. DO NOT combine Access-Control-Allow-Origin: * with credentials.",
];
export const DEMO_URL = "https://demo-app.vibeguard.local";

// Crisp, fixed blast-radius chains for the bundled demo (keyed by category).
export const SAMPLE_BLAST: Record<string, BlastRadius> = {
  "Secrets & Env": { entry: "Public JS Bundle", controlGap: "Service Key Exposed", asset: "Full Database Access", mitigatedControl: "Server-Only Env Var" },
  "Supabase RLS": { entry: "Public Supabase API", controlGap: "RLS Off or Permissive", asset: "All Table Rows", mitigatedControl: "Owner-Only Policies" },
  "Unprotected API": { entry: "Anonymous HTTP Request", controlGap: "No Auth Check", asset: "Orders Data", mitigatedControl: "Session + Ownership Check" },
  "Input Handling": { entry: "Query String Input", controlGap: "String-Built SQL and HTML", asset: "Database and Users", mitigatedControl: "Parameterized, Escaped Output" },
  "CORS & Headers": { entry: "Any Website Origin", controlGap: "Wildcard Credentialed CORS", asset: "User Sessions", mitigatedControl: "Origin Allowlist" },
  "AI Config": { entry: "Cloned Rules File", controlGap: "Hidden Instructions", asset: "Agent Actions", mitigatedControl: "Characters Stripped" },
  "Supply Chain": { entry: "npm install", controlGap: "Unregistered Package Name", asset: "Build and Secrets", mitigatedControl: "Verified Dependency" },
};
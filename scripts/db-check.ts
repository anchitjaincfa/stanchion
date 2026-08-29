/**
 * Probes every candidate connection string and reports which one works.
 *
 * We cannot test a database connection from a laptop with no client installed,
 * so the runner does it and tells us. Supabase's pooler hostname differs between
 * project vintages (aws-0 vs aws-1) and the direct host is IPv6-only, which
 * serverless cannot always reach, so we find out empirically rather than guess.
 */
import postgres from "postgres";

type Candidate = { name: string; url: string | undefined };

const candidates: Candidate[] = [
  { name: "DATABASE_URL (pooler aws-1)", url: process.env.DATABASE_URL },
  { name: "DATABASE_URL_ALT (pooler aws-0)", url: process.env.DATABASE_URL_ALT },
  { name: "DATABASE_URL_DIRECT (direct 5432)", url: process.env.DATABASE_URL_DIRECT },
];

function redact(url: string): string {
  return url.replace(/:\/\/([^:]+):[^@]+@/, "://$1:****@");
}

async function probe(c: Candidate): Promise<boolean> {
  if (!c.url) {
    console.log("SKIP  " + c.name + " (not set)");
    return false;
  }
  const sql = postgres(c.url, {
    max: 1,
    connect_timeout: 10,
    idle_timeout: 5,
    prepare: false,
    ssl: "require",
  });
  try {
    const rows = await sql<{ usr: string; sp: string }[]>`
      select current_user as usr, current_setting('search_path') as sp
    `;
    console.log("OK    " + c.name);
    console.log("      " + redact(c.url));
    console.log("      current_user=" + rows[0].usr + " search_path=" + rows[0].sp);
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.log("FAIL  " + c.name + " (" + msg + ")");
    return false;
  } finally {
    await sql.end({ timeout: 5 }).catch(() => {});
  }
}

const reachable: string[] = [];
for (const c of candidates) {
  if (await probe(c)) reachable.push(c.name);
}

console.log("");
if (reachable.length === 0) {
  console.error("::error::No candidate connection string reached the database.");
  process.exit(1);
}
console.log("Reachable: " + reachable.join(", "));
console.log("::notice::Use " + reachable[0] + " as the runtime DATABASE_URL.");

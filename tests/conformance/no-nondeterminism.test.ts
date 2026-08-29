/**
 * The hard rule, enforced by something that actually runs.
 *
 * `scripts/check-ownership.mjs` already carries these patterns, but there is no
 * runner for it on this account, so the rule is checked here instead. A wall
 * clock read or a random id anywhere in the demo fixture or the platform
 * surface makes replay impossible, and a demo that cannot replay is a demo that
 * quietly stops matching its own report.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOTS = ["src/demo", "src/features/platform"];

/**
 * Comments are stripped first. These files talk about the rule constantly, and
 * a sentence explaining why a wall clock is forbidden is not a wall clock read.
 */
function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...sourceFiles(full));
      continue;
    }
    if (full.endsWith(".ts") || full.endsWith(".tsx")) out.push(full);
  }
  return out;
}

describe("no non-determinism in the fixture or the demo surface", () => {
  const files = ROOTS.flatMap((root) => sourceFiles(join(process.cwd(), root)));

  it("finds the files it is supposed to be checking", () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it("never reads a wall clock", () => {
    const offenders = files.filter((file) => /Date\s*\.\s*now\s*\(/.test(code(file)));
    expect(offenders).toEqual([]);
  });

  it("never uses a random source", () => {
    const offenders = files.filter((file) => {
      const text = code(file);
      return /Math\s*\.\s*random\s*\(/.test(text) || /crypto\s*\.\s*randomUUID\s*\(/.test(text);
    });
    expect(offenders).toEqual([]);
  });

  it("never constructs a date from the ambient present", () => {
    const offenders = files.filter((file) => /new\s+Date\s*\(\s*\)/.test(code(file)));
    expect(offenders).toEqual([]);
  });
});

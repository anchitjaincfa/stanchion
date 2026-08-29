/**
 * A blunt guard over the workstream's own source.
 *
 * The rule is that the word "delivered" never appears as a claim about a send.
 * Rather than trusting review, this walks every file this workstream owns and
 * fails the build if the word turns up in code or in a rendered string.
 *
 * Comments are stripped before the scan, because the rule is about what reaches
 * a screen and several files explain the rule in prose. `status.ts` is excluded
 * outright: it is the module that defines the pattern being searched for, and
 * its vocabulary is asserted directly in dispatch-honesty.test.ts.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOTS = [
  "src/features/comms-evidence",
  "src/app/demo/[launchId]/comms",
  "src/app/demo/[launchId]/client",
  "src/app/demo/[launchId]/media",
  "src/app/pass",
];

const EXCLUDED = new Set(["status.ts"]);

function walk(dir: string, out: string[]): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      walk(full, out);
    } else if (/\.(ts|tsx|css)$/.test(entry) && !EXCLUDED.has(entry)) {
      out.push(full);
    }
  }
  return out;
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|\s)\/\/[^\n]*/g, " ");
}

describe("the workstream source", () => {
  const files = ROOTS.flatMap((root) => walk(join(process.cwd(), root), []));

  it("finds the files it is meant to be guarding", () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it("never uses the word delivered", () => {
    const offenders: string[] = [];
    for (const file of files) {
      if (/delivered/i.test(stripComments(readFileSync(file, "utf8")))) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });

  it("never asserts a successful send in any other wording", () => {
    const offenders: string[] = [];
    const banned = /(delivery confirmed|confirmed delivery|successfully sent|sent successfully|message received|receipt confirmed|reached everyone)/i;
    for (const file of files) {
      if (banned.test(stripComments(readFileSync(file, "utf8")))) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });
});

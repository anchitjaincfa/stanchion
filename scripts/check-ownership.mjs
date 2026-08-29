/**
 * Enforces OWNERSHIP.yml.
 *
 * Branch protection and merge queues are unavailable on a free private repo,
 * so this script IS the enforcement: it runs in CI, and the integrator refuses
 * any candidate branch it rejects.
 *
 * Rules:
 *   1. A candidate branch touches exactly one workstream root.
 *   2. A candidate branch never touches shared_frozen.
 *   3. No feature or server file uses a forbidden pattern.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";

const CONTRACT_BASE = process.env.CONTRACT_SHA || "origin/main";
const NL = String.fromCharCode(10);

// Deliberately small YAML reader. OWNERSHIP.yml is ours and its shape is fixed.
function parseOwnership(text) {
  const owners = {};
  const sharedFrozen = [];
  const forbidden = [];
  let section = null;
  let currentOwner = null;
  let pending = null;

  for (const raw of text.split(NL)) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim() || line.trim().startsWith("#")) continue;

    if (/^owners:/.test(line)) { section = "owners"; currentOwner = null; continue; }
    if (/^shared_frozen:/.test(line)) { section = "shared"; continue; }
    if (/^forbidden_patterns:/.test(line)) { section = "forbidden"; continue; }

    if (section === "owners") {
      const owner = line.match(/^ {2}([a-z-]+):\s*$/);
      if (owner) { currentOwner = owner[1]; owners[currentOwner] = []; continue; }
      const glob = line.match(/^ {4}- "(.+)"$/);
      if (glob && currentOwner) owners[currentOwner].push(glob[1]);
      continue;
    }
    if (section === "shared") {
      const glob = line.match(/^ {2}- "(.+)"$/);
      if (glob) sharedFrozen.push(glob[1]);
      continue;
    }
    if (section === "forbidden") {
      const p = line.match(/^ {2}- pattern: "(.+)"$/);
      if (p) { pending = { pattern: p[1], appliesTo: [] }; forbidden.push(pending); continue; }
      const a = line.match(/^ {4}appliesTo: \[(.+)\]$/);
      if (a && pending) {
        pending.appliesTo = a[1].split(",").map((s) => s.trim().replace(/^"|"$/g, ""));
      }
    }
  }
  return { owners, sharedFrozen, forbidden };
}

const REGEX_SPECIALS = ".+^${}()|[]";

function globToRe(glob) {
  let out = "";
  for (let i = 0; i < glob.length; i += 1) {
    const ch = glob[i];
    if (ch === "*") {
      if (glob[i + 1] === "*") { out += ".*"; i += 1; }
      else { out += "[^/]*"; }
      continue;
    }
    if (ch === "\\" || REGEX_SPECIALS.includes(ch)) { out += "\\" + ch; continue; }
    out += ch;
  }
  return new RegExp("^" + out + "$");
}

const { owners, sharedFrozen, forbidden } = parseOwnership(readFileSync("OWNERSHIP.yml", "utf8"));
const problems = [];

let changed = [];
try {
  changed = execFileSync("git", ["diff", "--name-only", CONTRACT_BASE + "...HEAD"], { encoding: "utf8" })
    .split(NL)
    .filter(Boolean);
} catch {
  console.log("ownership: no diff base available; checking forbidden patterns only.");
}

if (changed.length) {
  const frozenRes = sharedFrozen.map(globToRe);
  const hitFrozen = changed.filter((f) => frozenRes.some((re) => re.test(f)));

  const touched = new Set();
  for (const [owner, globs] of Object.entries(owners)) {
    const res = globs.map(globToRe);
    if (changed.some((f) => res.some((re) => re.test(f)))) touched.add(owner);
  }

  // A contract revision may touch shared_frozen, but then it must touch
  // nothing else. Any mixture of the two is a mistake.
  if (hitFrozen.length && touched.size > 0) {
    problems.push(
      "A candidate changed shared_frozen AND workstream files. frozen=" +
        hitFrozen.join(", ") + " workstreams=" + [...touched].join(", ")
    );
  }
  if (touched.size > 1) {
    problems.push(
      "A candidate touched " + touched.size + " workstreams (" +
        [...touched].join(", ") + "). Exactly one is allowed."
    );
  }

  const unowned = changed.filter((f) => {
    if (frozenRes.some((re) => re.test(f))) return false;
    return !Object.values(owners).some((globs) => globs.map(globToRe).some((re) => re.test(f)));
  });
  if (unowned.length) {
    problems.push("Unowned paths (add them to OWNERSHIP.yml): " + unowned.join(", "));
  }

  console.log(
    "ownership: " + changed.length + " changed file(s); workstreams touched: " +
      ([...touched].join(", ") || "none")
  );
}

// Forbidden patterns are checked against the tree rather than the diff, so a
// bad pattern cannot survive by having been introduced on the base commit.
for (const rule of forbidden) {
  const re = new RegExp(rule.pattern);
  for (const scope of rule.appliesTo) {
    let files = [];
    try {
      files = execFileSync("git", ["ls-files", scope], { encoding: "utf8" }).split(NL).filter(Boolean);
    } catch {
      continue;
    }
    for (const f of files) {
      if (!/\.(ts|tsx|mjs|js)$/.test(f)) continue;
      if (!existsSync(f)) continue;
      readFileSync(f, "utf8").split(NL).forEach((line, i) => {
        if (re.test(line) && !line.includes("ownership-allow")) {
          problems.push(f + ":" + (i + 1) + " matches forbidden pattern " + rule.pattern);
        }
      });
    }
  }
}

if (problems.length) {
  console.error("");
  console.error("OWNERSHIP CHECK FAILED");
  console.error("");
  for (const p of problems) console.error("  - " + p);
  process.exit(1);
}
console.log("ownership: OK");

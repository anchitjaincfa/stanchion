/**
 * Contract conformance.
 *
 * Every reference document must parse, carry a verifiedAsOf date, and use only
 * vocabulary provenance tags. Research returned nine figures we could not
 * verify; an untagged number is exactly how one of them silently becomes "law".
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const VALID_PROVENANCE = new Set([
  "STATUTE",
  "STANDARD",
  "INDUSTRY-PRACTICE",
  "PROPOSED",
  "UNVERIFIED",
  "ESTIMATE",
  "OBSERVED",
  "DERIVED",
]);

const problems = [];
const refDir = "contracts/reference";

if (!existsSync(refDir)) {
  console.error("::error::" + refDir + " is missing");
  process.exit(1);
}

const files = readdirSync(refDir).filter((f) => f.endsWith(".json"));
if (files.length === 0) problems.push("contracts/reference contains no JSON");

for (const f of files) {
  const path = join(refDir, f);
  let doc;
  try {
    doc = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    problems.push(path + ": invalid JSON, " + e.message);
    continue;
  }
  if (!doc.verifiedAsOf) problems.push(path + ": missing verifiedAsOf");

  const walk = (node, trail) => {
    if (Array.isArray(node)) {
      node.forEach((v, i) => walk(v, trail + "[" + i + "]"));
      return;
    }
    if (node && typeof node === "object") {
      for (const [k, v] of Object.entries(node)) {
        if (k === "provenance" && typeof v === "string" && !VALID_PROVENANCE.has(v)) {
          problems.push(path + ": " + trail + ".provenance = " + v + " is not a valid tag");
        }
        walk(v, trail ? trail + "." + k : k);
      }
    }
  };
  walk(doc, "");
  console.log("contracts: " + path + " OK");
}

const ledgerDoc = "docs/PROMISE-LEDGER.md";
if (existsSync(ledgerDoc)) {
  const text = readFileSync(ledgerDoc, "utf8");
  const required = [
    "forecast_through",
    "contiguous_firm_through",
    "firm_exceptions",
    "at_risk_promises",
    "inventory_uncertain",
    "must never promise",
  ];
  for (const concept of required) {
    if (!text.includes(concept)) {
      problems.push(ledgerDoc + ": missing required concept " + concept);
    }
  }
  console.log("contracts: " + ledgerDoc + " OK");
} else {
  problems.push(ledgerDoc + " is missing");
}

if (problems.length) {
  console.error("");
  console.error("CONTRACT CHECK FAILED");
  console.error("");
  for (const p of problems) console.error("  - " + p);
  process.exit(1);
}
console.log("contracts: OK");

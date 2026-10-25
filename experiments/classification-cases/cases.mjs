// Tooling for the frozen literature-classification case set (#164). It holds no labels: a person
// writes the cases (with a second person for a subset), then freezes the file by hash.
// Usage: node cases.mjs validate|coverage|split|freeze|verify <file.cases.json> [heldOutPercent]
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

/** Families and the abstention routes each must offer (epic #162). */
export const ABSTENTIONS = Object.freeze({
  relevance: ["unclear"],
  theme: ["none", "other", "unclear"],
  keyword: ["cannot_tell"],
});
const FAMILIES = Object.keys(ABSTENTIONS);
const PACKETS = ["title", "title+abstract"];
const isText = (v) => typeof v === "string" && v.trim() !== "";
const sha256 = (bytes) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

/** Collects every problem; never throws. */
export function validateCaseFile(file) {
  const problems = [];
  const at = (path, message) => problems.push({ path, message });
  if (file === null || typeof file !== "object") return [{ path: "$", message: "must be an object" }];
  if (file.schemaVersion !== 1) at("schemaVersion", "must be 1");
  if (!isText(file.name)) at("name", "must be a non-empty string");
  if (!Number.isInteger(file.version) || file.version < 1) at("version", "must be a positive integer");
  const families = file.families ?? {};
  for (const name of Object.keys(families)) {
    if (!FAMILIES.includes(name)) at(`families.${name}`, "unknown family");
    const candidates = families[name]?.candidates;
    if (!Array.isArray(candidates) || candidates.length < 2) at(`families.${name}.candidates`, "needs at least two candidates");
    else for (const route of ABSTENTIONS[name] ?? [])
      if (!candidates.includes(route)) at(`families.${name}.candidates`, `must include the abstention route ${route}`);
  }
  if (!Array.isArray(file.cases) || file.cases.length === 0) at("cases", "must be a non-empty array");
  const ids = new Set();
  (Array.isArray(file.cases) ? file.cases : []).forEach((c, i) => {
    const p = `cases[${i}]`;
    if (!isText(c?.id)) at(`${p}.id`, "must be a non-empty string");
    else if (ids.has(c.id)) at(`${p}.id`, "duplicate case id");
    else ids.add(c.id);
    if (!FAMILIES.includes(c?.family) || !families[c?.family]) at(`${p}.family`, "must be a declared family");
    if (!isText(c?.sourceId)) at(`${p}.sourceId`, "must be the resolved library source id");
    if (!PACKETS.includes(c?.packet?.kind)) at(`${p}.packet.kind`, `must be one of ${PACKETS.join(", ")}`);
    if (!isText(c?.packet?.title)) at(`${p}.packet.title`, "must be the title exactly as the classifier sees it");
    if (c?.packet?.kind === "title+abstract" && !isText(c?.packet?.abstract)) at(`${p}.packet.abstract`, "is required for title+abstract");
    const candidates = families[c?.family]?.candidates ?? [];
    for (const [key, ref] of [["reference", c?.reference], ["secondReference", c?.secondReference]]) {
      if (key === "secondReference" && ref === undefined) continue;
      if (!candidates.includes(ref?.answer)) at(`${p}.${key}.answer`, "must be one of the family's candidates");
      if (!isText(ref?.author)) at(`${p}.${key}.author`, "must name who wrote the reference");
      if (key === "reference" && !isText(ref?.date)) at(`${p}.${key}.date`, "must be the date the reference was written");
    }
    if (!isText(c?.disagreement)) at(`${p}.disagreement`, "must note where a reviewer could reasonably disagree");
  });
  return problems;
}

const bucket = (sourceId) => Number.parseInt(createHash("sha256").update(String(sourceId)).digest("hex").slice(0, 8), 16) % 100;

/** Deterministic split by resolved source id, so one work never lands on both sides. */
export function splitCases(file, { heldOutPercent = 30 } = {}) {
  const heldOut = [];
  const development = [];
  for (const c of file.cases) (bucket(c.sourceId) < heldOutPercent ? heldOut : development).push(c.id);
  return { heldOut, development };
}

/** What the set covers and what it lacks, per family. */
export function coverage(file) {
  const families = {};
  for (const [name, family] of Object.entries(file.families ?? {})) {
    const cases = file.cases.filter((c) => c.family === name);
    const seen = new Set(cases.map((c) => c.reference?.answer));
    families[name] = {
      cases: cases.length,
      missingOutcomes: family.candidates.filter((o) => !seen.has(o)),
      byPacket: Object.fromEntries(PACKETS.map((k) => [k, cases.filter((c) => c.packet?.kind === k).length])),
    };
  }
  const pairs = new Map();
  for (const c of file.cases) if (c.pairId) pairs.set(c.pairId, [...(pairs.get(c.pairId) ?? []), c.packet?.kind]);
  return {
    families,
    absentThemeCases: file.cases.filter((c) => c.family === "theme" && ["none", "other"].includes(c.reference?.answer)).length,
    titleAbstractPairs: [...pairs.values()].filter((kinds) => kinds.includes("title") && kinds.includes("title+abstract")).length,
    secondReferenceCount: file.cases.filter((c) => c.secondReference !== undefined).length,
  };
}

/** Write `<file>.sha256`. A frozen version is never refrozen: a change means a new version. */
export function freeze(path) {
  const hashFile = `${path}.sha256`;
  if (existsSync(hashFile)) throw new Error(`${path} is already frozen; bump "version" and save as a new file`);
  const problems = validateCaseFile(JSON.parse(readFileSync(path, "utf8")));
  if (problems.length) throw new Error(`cannot freeze an invalid case file: ${JSON.stringify(problems)}`);
  const hash = sha256(readFileSync(path));
  writeFileSync(hashFile, `${hash}\n`, { flag: "wx" });
  return hash;
}

export function verifyFrozen(path) {
  const hashFile = `${path}.sha256`;
  return existsSync(hashFile) && readFileSync(hashFile, "utf8").trim() === sha256(readFileSync(path));
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const [command, path, percent] = process.argv.slice(2);
  const file = path ? JSON.parse(readFileSync(path, "utf8")) : undefined;
  const out = {
    validate: () => validateCaseFile(file),
    coverage: () => coverage(file),
    split: () => splitCases(file, { heldOutPercent: Number(percent ?? 30) }),
    freeze: () => freeze(path),
    verify: () => verifyFrozen(path),
  }[command];
  if (!out || !path) { console.error("usage: node cases.mjs validate|coverage|split|freeze|verify <file> [heldOutPercent]"); process.exit(2); }
  console.log(JSON.stringify(out(), null, 2));
}

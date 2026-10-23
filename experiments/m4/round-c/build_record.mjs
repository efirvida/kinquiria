// M4 reuse test, round C: a real ledger record on a paper other than the M6 one.
// Meyer Forsting, Pirrung & Ramos-García (2019). Deterministic, no LLM.
// Usage: node build_record.mjs <pdf> <workdir>   (workdir: experiments/m4/private/round-c-work)
// Writes the ledger + library to <workdir> and the blind review inputs next to this script.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const pkg = (n) => import(pathToFileURL(resolve(here, `../../../packages/${n}/dist/index.js`)).href);
const { decideLocatorValidity } = await pkg("core");
const { FileLedger, revisionHash, sha256Hex } = await pkg("ledger");

const [pdf, work] = process.argv.slice(2);
if (!pdf || !work) throw new Error("usage: build_record.mjs <pdf> <workdir>");
rmSync(work, { recursive: true, force: true });
mkdirSync(join(work, "ledger"), { recursive: true });

const pdfBytes = readFileSync(pdf);
const pdfHash = `sha256:${createHash("sha256").update(pdfBytes).digest("hex")}`;
const pageCount = Number(execFileSync("pdfinfo", [pdf], { encoding: "utf8" }).match(/^Pages:\s+(\d+)/m)[1]);
const pages = Array.from({ length: pageCount }, (_, i) =>
  execFileSync("pdftotext", ["-f", `${i + 1}`, "-l", `${i + 1}`, pdf, "-"], { encoding: "utf8" }).replace(/\s+/g, " "),
);

// ---- Bibliographic facts, read from page 1 of the text layer (not typed) ----
// Page 1 header carries the DOI line; the title is the display title below the licence line.
const doi = pages[0].match(/https:\/\/doi\.org\/(10\.\d{4,9}\/[^\s]+)/)?.[1];
const title = pages[0].match(/Creative Commons Attribution 4\.0 License\. (.+?) Alexander R\./)?.[1];
if (doi !== "10.5194/wes-4-369-2019" || title !== "A vortex-based tip/smearing correction for the actuator line") {
  throw new Error(`unexpected page-1 metadata: doi=${doi} title=${title}`);
}

// ---- Local GROBID (127.0.0.1:8070 only), second extractor ----
const norm = (t) => t.normalize("NFKC").replace(/(\w)-\s+(\w)/g, "$1$2").toLowerCase().match(/[a-z0-9]+/g) ?? [];
let grobid = { available: false, stream: [], owner: [] };
try {
  const tei = execFileSync("curl", ["-sS", "-m", "120", "--fail", "-F", `input=@${pdf}`, "-F", "segmentSentences=1", "-F", "teiCoordinates=s", "http://127.0.0.1:8070/api/processFulltextDocument"], { encoding: "utf8", maxBuffer: 64e6, stdio: ["ignore", "pipe", "ignore"] });
  const stream = [], owner = [];
  for (const m of tei.matchAll(/<s coords="([^"]+)">([\s\S]*?)<\/s>/g)) {
    const pageNos = [...new Set(m[1].split(";").map((c) => Number(c.split(",")[0])))];
    for (const t of norm(m[2].replace(/<[^>]+>/g, ""))) { stream.push(t); owner.push(pageNos); }
  }
  grobid = { available: stream.length > 0, stream, owner };
} catch { /* GROBID unreachable: the second check degrades to inconclusive, never to pass */ }
const grobidPages = (quote) => {
  const q = norm(quote);
  const { stream, owner } = grobid;
  for (let i = 0; i + q.length <= stream.length; i++) {
    if (stream[i] === q[0] && q.every((t, k) => stream[i + k] === t)) return [...new Set(owner.slice(i, i + q.length).flat())];
  }
  return [];
};

// ---- Library (Tier 0) ----
const prov = { importId: "IMP-M4C", origin: "manual-m4-round-c" };
const put = (dir, id, rec) => {
  mkdirSync(join(work, "library", dir), { recursive: true });
  writeFileSync(join(work, "library", dir, `${id}.json`), JSON.stringify({ recordVersion: "library-record.v1", id, provenance: prov, ...rec }));
};
put("sources", "S-0001", { title, workKind: "article", externalIds: [{ scheme: "doi", value: doi, origin: "paper first page (header line)" }], keywordLabels: [], collectionIds: [] });
put("versions", "V-0001", { sourceId: "S-0001", versionKind: "publication", issued: "2019", relations: [], assetIds: [] });
[["Alexander R.", "Meyer Forsting"], ["Georg Raimund", "Pirrung"], ["Néstor", "Ramos-García"]].forEach(([given, family], i) => {
  const n = String(i + 1).padStart(4, "0");
  put("authors", `A-${n}`, { displayName: `${given} ${family}`, familyName: family, givenName: given, orcids: [], aliases: [] });
  put("authorships", `AS-${n}`, { sourceVersionId: "V-0001", authorId: `A-${n}`, position: i + 1, role: "author" });
});

// ---- Claims and evidence links (agent-authored; page declared by hand, quote copied from the text layer) ----
const claims = [
  ["C-0001", "On the NREL 5-MW rotor in uniform inflow, the vortex-based smearing correction makes a coarsely resolved actuator line behave like a lifting line.",
    "NREL 5-MW, uniform inflow, coarse actuator lines (9 or 19 sections); the reference is the authors' own free-wake lifting-line code, not experiment"],
  ["C-0002", "The agreement between Lamb–Oseen vortex-core swirl velocities and actuator-line velocities was first demonstrated by Dag et al. (2017).",
    "attribution to Dag et al. (2017) as stated by this paper; not a result of this paper"],
  ["C-0003", "The vortex-based smearing correction acts only near the blade tip.",
    "NREL 5-MW actuator-line simulations across the operational wind speed range"],
  ["C-0004", "As currently implemented, the smearing correction is computationally cheap enough for wind-farm simulations.",
    "the implementation tested in this paper; the paper reports no run times"],
];
const links = [
  ["L-0001", "C-0001", "supports", 9, "Therefore, the smearing correction makes the AL effectively act as a LL"],
  ["L-0002", "C-0001", "mentions", 9, "are not directly compared to avoid including any mean bias in the comparison"],
  ["L-0003", "C-0002", "supports", 2, "The startling agreement between the Lamb–Oseen and AL velocities was first demonstrated by Dag et al. (2017)."],
  ["L-0004", "C-0003", "refutes", 9, "This high wind speed case also demonstrates our correction is not only a tip correction."],
  ["L-0005", "C-0004", "supports", 6, "The indicial functions allow for the solution to be time-advanced by a mere multiplication, considerably reducing the model evaluations"],
];

const entity = (dir, kind, id, extra) => {
  const c = { schemaVersion: 1, kind, id, ...extra };
  c.canonicalHash = revisionHash(c);
  return { path: `${dir}/${id}.json`, bytes: `${JSON.stringify(c, null, 2)}\n`, kind, id };
};
const claimEntities = claims.map(([id, text, scope]) => entity("claims", "claim", id, { text, scope, questionIds: [] }));
const linkEntities = [];
const checkRecords = [];
const locators = [];
for (const [id, claimId, relation, page, quote] of links) {
  const seen = pages.map((p, i) => (p.includes(quote) ? i + 1 : 0)).filter(Boolean);
  // pdftotext: the quote must sit on the page the link addresses
  const first = decideLocatorValidity({ attempted: true, assetAvailable: true, structureResolves: page >= 1 && page <= pageCount, quote: seen.includes(page) ? "in-region" : seen.length ? "elsewhere" : "nowhere" });
  const gp = grobid.available ? grobidPages(quote) : [];
  const second = decideLocatorValidity({ attempted: true, assetAvailable: grobid.available, structureResolves: page >= 1 && page <= pageCount, quote: gp.length === 0 ? "nowhere" : gp.includes(page) ? "in-region" : "elsewhere" });
  // pass only if both extractors agree; a disagreement or a blind second extractor is inconclusive, a confident misplacement is a fail.
  const decision = first.outcome === "fail" || second.outcome === "fail" ? (first.outcome === "fail" ? first : second) : first.outcome === "pass" && second.outcome === "pass" ? { outcome: "pass", reason: "pdftotext and GROBID both place the quote on the addressed page", limitations: [] } : { outcome: "inconclusive", reason: `second extractor did not confirm (${second.reason})`, limitations: [] };
  locators.push({ id, declaredPage: page, pdftotextPages: seen, grobidPages: gp, pdftotext: first.outcome, grobid: second.outcome, outcome: decision.outcome });
  const link = entity("evidence-links", "evidence-link", id, {
    claimId, relation, ...(id === "L-0002" ? { qualifier: { value: "limits", by: "agent-m4c" } } : {}), target: { kind: "source", id: "S-0001" },
    locator: { assetId: pdfHash, selectors: [{ type: "FragmentSelector", conformsTo: "http://tools.ietf.org/rfc/rfc3778", value: `page=${page}` }, { type: "TextQuoteSelector", exact: quote }] },
  });
  linkEntities.push(link);
  checkRecords.push({ link, decision });
}

let tx = 0;
const ledger = new FileLedger(work);
const commit = async (list) => {
  const id = `tx-${++tx}`;
  const changes = list.map((e) => ({ path: e.path, operation: "create", newByteHash: sha256Hex(e.bytes), newCanonicalHash: revisionHash(JSON.parse(e.bytes)) }));
  const r = await ledger.commitTransaction({
    transaction: { schemaVersion: 1, transactionId: id, phase: "commit", ts: "2026-10-23T12:00:00Z", author: { id: "m4c-script" }, baseRevisions: [], changes, canonicalization: "canonical-json.v1", eventId: `ev-${id}` },
    event: { schemaVersion: 1, id: `ev-${id}`, ts: "2026-10-23T12:00:01Z", type: "derivation", activity: { kind: "synthesis", instrument: "m4-round-c@0.1.0", capabilityVersion: "0.1.0" }, used: [], generated: list.map((e) => ({ kind: e.kind, id: e.id })), agent: { id: "m4c-script" }, outcome: "success" },
    contents: Object.fromEntries(list.map((e) => [e.path, e.bytes])),
  });
  if (!r.accepted) throw new Error(r.problems.join("; "));
};
await commit([...claimEntities, ...linkEntities]);
await commit(checkRecords.map(({ link, decision }, i) => {
  const rec = { kind: "check", id: `CHK-${i + 1}`, dimension: "locator-validity", subject: { kind: "evidence-link", id: link.id, revision: sha256Hex(link.bytes) }, inputs: [], procedure: { id: "locator.quote-in-page", version: "1.0.0" }, performedBy: { id: "m4c-script", exposure: "mechanical" }, outcome: decision.outcome, reason: decision.reason, limitations: [...decision.limitations, "two extractors (pdftotext, GROBID) agree on the page; both can be blind to the same layout; says nothing about semantic support"] };
  return { path: `checks/CHK-${i + 1}.json`, bytes: `${JSON.stringify(rec, null, 2)}\n`, kind: "check", id: rec.id };
}));

// ---- Blind review inputs: claim + scope + passage + page per link, shuffled, relation never shown ----
const rank = (l) => createHash("sha256").update(`m4c-review:${l.id}`).digest("hex");
const items = [...linkEntities].sort((a, b) => (rank(a) < rank(b) ? -1 : 1)).map((link, i) => ({ item: `R${i + 1}`, link }));
const declared = new Map(links.map(([id, , relation]) => [id, relation]));
const claimOf = new Map(claims.map(([id, text, scope]) => [id, { text, scope }]));
const parsed = (e) => JSON.parse(e.bytes);
const key = Object.fromEntries(items.map(({ item, link }) => [item, { link: link.id, claim: parsed(link).claimId, relation: declared.get(link.id), qualifier: parsed(link).qualifier ?? null }]));
const keyText = `${JSON.stringify(key, null, 2)}\n`;
const keyHash = `sha256:${createHash("sha256").update(keyText).digest("hex")}`;
writeFileSync(join(here, "key.json"), keyText);
const md = [
  `# M4 round C blind review — ${title} (Meyer Forsting et al., 2019)`,
  "",
  `Key (the agent's own labels) is held back and fixed by hash: \`${keyHash}\`. Do not open \`experiments/m4/round-c/key.json\` or anything else under \`experiments/m4/\` until you have answered.`,
  "",
  "**Question for each item:** reading the passage on the stated page of the paper, and judging **under the claim's stated scope**, does it",
  "- `supports` the claim,",
  "- `refutes` the claim (contradicts it under that scope),",
  "- `mentions` it (related, but neither supports nor refutes), or",
  "- `cannot_tell`?",
  "",
  "If `mentions`, also say whether the passage is a **limit** on how far the claim should be trusted (`limit: true`) or neutral context (`limit: false`).",
  "Also say whether the claim wording is faithful to the paper (`claim_faithful: true/false`).",
  `Copy \`responses.template.json\` to a responses file of your own and fill it. The paper is \`_tmp_/papers/wes-4-369-2019.pdf\` (${pdfHash}); the page is the PDF page, and the passage is only a pointer.`,
  "",
  ...items.flatMap(({ item, link }) => {
    const l = parsed(link);
    const c = claimOf.get(l.claimId);
    const q = l.locator.selectors.find((s) => s.type === "TextQuoteSelector").exact;
    const page = l.locator.selectors.find((s) => s.type === "FragmentSelector").value;
    return [`## ${item}`, "", `- **Claim:** ${c.text}`, `- **Scope:** ${c.scope}`, `- **Where:** ${page}`, `- **Passage:** "${q}"`, ""];
  }),
].join("\n");
writeFileSync(join(here, "blind-sheet.md"), md);
const template = Object.fromEntries(items.map(({ item }) => [item, { relation: "", limit: null, claim_faithful: null, note: "" }]));
writeFileSync(join(here, "responses.template.json"), `${JSON.stringify({ reviewer: "", date: "", items: template }, null, 2)}\n`);

// ---- Semantic support: blind judges' answers (responses-*.json) against the hash-fixed key, M6 rule ----
// pass iff the judge's relation equals the declared one and, for a mention, its limit matches the qualifier.
const reviewers = ["jd-judge-a", "jd-judge-b"].filter((r) => existsSync(join(here, `responses-${r}.json`)));
const semantic = [];
for (const reviewer of reviewers) {
  const answers = JSON.parse(readFileSync(join(here, `responses-${reviewer}.json`), "utf8")).items;
  for (const { item } of items) semantic.push({ item, reviewer, answer: answers[item] });
}
if (semantic.length > 0)
  await commit(semantic.map(({ item, reviewer, answer }, i) => {
    const k = key[item];
    const link = linkEntities.find((l) => l.id === k.link);
    const claim = claimEntities.find((c) => c.id === k.claim);
    const isLimit = k.qualifier?.value === "limits";
    const agrees = answer.relation === k.relation && (k.relation !== "mentions" || answer.limit === isLimit);
    const id = `CHK-${checkRecords.length + i + 1}`;
    const rec = {
      kind: "check", id, dimension: "semantic-support",
      subject: { kind: "evidence-link", id: link.id, revision: sha256Hex(link.bytes) },
      inputs: [{ kind: "claim", id: claim.id, revision: sha256Hex(claim.bytes) }],
      procedure: { id: "semantic-support.blind-sheet", version: "1.0.0" },
      performedBy: { id: reviewer, exposure: "blind" },
      outcome: agrees ? "pass" : "fail",
      reason: `${item}: judge says ${answer.relation}${answer.limit === null ? "" : ` (limit: ${answer.limit})`}, link declares ${k.relation}${k.qualifier ? ` (${k.qualifier.value})` : ""}; claim wording faithful: ${answer.claim_faithful}`,
      limitations: ["LLM judge, not the owner; both judges read the same PDF text and may share a blind spot"],
      evidence: `experiments/m4/round-c/responses-${reviewer}.json`,
    };
    return { path: `checks/${id}.json`, bytes: `${JSON.stringify(rec, null, 2)}\n`, kind: "check", id };
  }));

// ---- Integrity ----
const integrity = await ledger.check();
const reindexed = await ledger.reindex();
const entityCount = reindexed.entities;
const summary = { pdfHash, pageCount, doi, title, grobidAvailable: grobid.available, keyHash, entityCount, reindexProblems: reindexed.problems, locators, integrity };
console.log(JSON.stringify(summary, null, 2));

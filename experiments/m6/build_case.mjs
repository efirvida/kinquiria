// M6 case: Dağ & Sørensen (2019). Builds a real ledger + library from the PDF,
// then checks, builds and renders a manuscript. Usage: node build_case.mjs <pdf> <workdir>
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const pkg = (n) => import(pathToFileURL(resolve(here, `../../packages/${n}/dist/index.js`)).href);
const { decideLocatorValidity } = await pkg("core");
const { FileLedger, revisionHash, sha256Hex } = await pkg("ledger");
const W = await pkg("writing");

const [pdf, work] = process.argv.slice(2);
if (!pdf || !work) throw new Error("usage: build_case.mjs <pdf> <workdir>");
rmSync(work, { recursive: true, force: true });
mkdirSync(join(work, "ledger"), { recursive: true });
mkdirSync(join(work, "files"), { recursive: true });

const pdfBytes = readFileSync(pdf);
const pdfHash = `sha256:${createHash("sha256").update(pdfBytes).digest("hex")}`;
const pages = Array.from({ length: 13 }, (_, i) =>
  execFileSync("pdftotext", ["-f", `${i + 1}`, "-l", `${i + 1}`, pdf, "-"], { encoding: "utf8" })
    .replace(/\s+/g, " "),
);
const layoutPages = Array.from({ length: 13 }, (_, i) =>
  execFileSync("pdftotext", ["-layout", "-f", `${i + 1}`, "-l", `${i + 1}`, pdf, "-"], { encoding: "utf8" }),
);
// Second, independent extractor: the local GROBID container (127.0.0.1:8070 only).
const norm = (t) => t.normalize("NFKC").replace(/(\w)-\s+(\w)/g, "$1$2").toLowerCase().match(/[a-z0-9]+/g) ?? [];
let grobid = { available: false, stream: [], owner: [] };
try {
  const tei = execFileSync("curl", ["-sS", "-m", "120", "--fail", "-F", `input=@${pdf}`, "-F", "segmentSentences=1", "-F", "teiCoordinates=s", "http://127.0.0.1:8070/api/processFulltextDocument"], { encoding: "utf8", maxBuffer: 64e6 });
  const stream = [], owner = [];
  for (const m of tei.matchAll(/<s coords="([^"]+)">([\s\S]*?)<\/s>/g)) {
    const pageNos = [...new Set(m[1].split(";").map((c) => Number(c.split(",")[0])))];
    const toks = norm(m[2].replace(/<[^>]+>/g, ""));
    for (const t of toks) { stream.push(t); owner.push(pageNos); }
  }
  grobid = { available: stream.length > 0, stream, owner };
} catch { /* GROBID unreachable: the check degrades to inconclusive, never to pass */ }
const grobidPages = (quote) => {
  const q = norm(quote);
  const { stream, owner } = grobid;
  for (let i = 0; i + q.length <= stream.length; i++) {
    if (stream[i] === q[0] && q.every((t, k) => stream[i + k] === t)) {
      return [...new Set(owner.slice(i, i + q.length).flat())];
    }
  }
  return [];
};
const where = (quote) => pages.findIndex((p) => p.includes(quote)) + 1;

// ---- Library (Tier 0) ----
const prov = { importId: "IMP-M6", origin: "manual-m6" };
const put = (dir, id, rec) => {
  mkdirSync(join(work, "library", dir), { recursive: true });
  writeFileSync(join(work, "library", dir, `${id}.json`), JSON.stringify({ recordVersion: "library-record.v1", id, provenance: prov, ...rec }));
};
put("sources", "S-0001", { title: "A new tip correction for actuator line computations", workKind: "article", externalIds: [{ scheme: "doi", value: "10.1002/we.2419", origin: "paper first page" }], keywordLabels: [], collectionIds: [] });
put("versions", "V-0001", { sourceId: "S-0001", versionKind: "publication", issued: "2019", relations: [], assetIds: [] });
put("authors", "A-0001", { displayName: "Kaya Onur Dağ", familyName: "Dağ", givenName: "Kaya Onur", orcids: [], aliases: [] });
put("authors", "A-0002", { displayName: "Jens Nørkær Sørensen", familyName: "Sørensen", givenName: "Jens Nørkær", orcids: [], aliases: [] });
put("authorships", "AS-0001", { sourceVersionId: "V-0001", authorId: "A-0001", position: 1, role: "author" });
put("authorships", "AS-0002", { sourceVersionId: "V-0001", authorId: "A-0002", position: 2, role: "author" });

// ---- Extraction: Table 1 -> run R-0001 (parsed, not typed) ----
const tablePage = layoutPages.findIndex((p) => p.includes("TABLE 1")) + 1;
const row = (label) => {
  const m = layoutPages[tablePage - 1].match(new RegExp(`${label}\\s+([\\d.]+)\\s*(?:m|rad/s)?\\s+([\\d.]+)`));
  if (!m) throw new Error(`Table 1 row not found: ${label}`);
  return [Number(m[1]), Number(m[2])];
};
const [tsr6, tsr5] = row("Tip speed ratio");
const [ar6, ar5] = row("Blade aspect ratio");
const [d6, d5] = row("Rotor diameter");
const run = {
  activity: { kind: "extraction", tool: "pdftotext -layout", toolVersion: execFileSync("pdftotext", ["-v"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim?.() ?? "", asset: pdfHash, page: tablePage },
  result: { phase6: { tipSpeedRatio: tsr6, aspectRatio: ar6, diameterM: d6 }, mw5: { tipSpeedRatio: tsr5, aspectRatio: ar5, diameterM: d5 } },
};

const csv = `rotor,tip_speed_ratio,blade_aspect_ratio,diameter_m\nNREL Phase VI,${tsr6},${ar6},${d6}\nNREL 5-MW,${tsr5},${ar5},${d5}\n`;
writeFileSync(join(work, "files/operating-conditions.csv"), csv);

const figPage = layoutPages.findIndex((p) => p.includes("FIGURE 11")) + 1;
execFileSync("pdftoppm", ["-f", `${figPage}`, "-l", `${figPage}`, "-r", "90", "-png", "-singlefile", pdf, join(work, "files/figure-page")]);
const figBytes = readFileSync(join(work, "files/figure-page.png"));
const h = (b) => `sha256:${createHash("sha256").update(b).digest("hex")}`;

// ---- Claims and evidence links ----
const claims = [
  ["C-0001", "The new tip correction greatly improves normal and tangential loads, including on very coarse blade resolutions.", "scope: validated against lifting-line and BEM, per the paper"],
  ["C-0002", "The Prandtl tip correction is a physically justified remedy for ALM tip loading.", "scope: physical justification, not empirical usefulness"],
  ["C-0003", "Fixing the projection width to twice the grid resolution is a good trade-off between accuracy and flow oscillations (Troldborg, as cited).", "scope: attribution to Troldborg, not an independent result"],
];
const links = [
  ["L-0001", "C-0001", "supports", "greatly improves the results for both normal and tangential loads and that it is possible to obtain accurate results even when using a very coarse blade resolution"],
  ["L-0002", "C-0001", "mentions", "Although experimental data are available for the Phase VI rotor, it was decided not to use them in the present"],
  ["L-0003", "C-0002", "refutes", "this merely corresponds to a curve fit, as it physically does not represent the aerodynamics of a finite rotor"],
  ["L-0004", "C-0003", "supports", "is a good trade-off between having high accuracy and avoiding oscillations in the flow field"],
];

const entity = (dir, kind, id, extra) => {
  const c = { schemaVersion: 1, kind, id, ...extra };
  c.canonicalHash = revisionHash(c);
  return { path: `${dir}/${id}.json`, bytes: `${JSON.stringify(c, null, 2)}\n`, kind, id };
};
const items = [
  entity("runs", "run", "R-0001", run),
  entity("artifacts", "artifact", "A-0001", { file: "files/figure-page.png", byteHash: h(figBytes), caption: `Page ${figPage} of Dağ & Sørensen (2019) as rendered, containing their Figure 11` }),
  entity("artifacts", "artifact", "A-0002", { file: "files/operating-conditions.csv", byteHash: h(csv), caption: "Operating conditions (extracted from Table 1 of the cited paper)" }),
  ...claims.map(([id, text, scope]) => entity("claims", "claim", id, { text, scope, questionIds: [] })),
];
const linkEntities = [];
const checkRecords = [];
const report = { locators: [] };
for (const [id, claimId, relation, quote] of links) {
  const page = where(quote);
  const first = decideLocatorValidity({ attempted: true, assetAvailable: true, structureResolves: page > 0, quote: page > 0 ? "in-region" : "nowhere" });
  const gp = grobid.available ? grobidPages(quote) : [];
  const second = decideLocatorValidity({ attempted: true, assetAvailable: grobid.available, structureResolves: page > 0, quote: gp.length === 0 ? "nowhere" : gp.includes(page) ? "in-region" : "elsewhere" });
  // pass only if both extractors agree; a disagreement or a blind second extractor is inconclusive, a confident misplacement is a fail.
  const decision = first.outcome === "fail" || second.outcome === "fail" ? (first.outcome === "fail" ? first : second) : first.outcome === "pass" && second.outcome === "pass" ? { outcome: "pass", reason: "pdftotext and GROBID both place the quote on the addressed page", limitations: [] } : { outcome: "inconclusive", reason: `second extractor did not confirm (${second.reason})`, limitations: [] };
  report.locators.push({ id, page, grobidPages: gp, pdftotext: first.outcome, grobid: second.outcome, outcome: decision.outcome });
  const link = entity("evidence-links", "evidence-link", id, {
    claimId, relation, ...(id === "L-0002" ? { qualifier: { value: "limits", by: "agent-m6; confirmed blind by jd-judge-a, jd-judge-b" } } : {}), target: { kind: "source", id: "S-0001" },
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
    transaction: { schemaVersion: 1, transactionId: id, phase: "commit", ts: "2026-10-18T12:00:00Z", author: { id: "m6-script" }, baseRevisions: [], changes, canonicalization: "canonical-json.v1", eventId: `ev-${id}` },
    event: { schemaVersion: 1, id: `ev-${id}`, ts: "2026-10-18T12:00:01Z", type: "derivation", activity: { kind: "synthesis", instrument: "m6-case@0.1.0", capabilityVersion: "0.1.0" }, used: [], generated: list.map((e) => ({ kind: e.kind, id: e.id })), agent: { id: "m6-script" }, outcome: "success" },
    contents: Object.fromEntries(list.map((e) => [e.path, e.bytes])),
  });
  if (!r.accepted) throw new Error(r.problems.join("; "));
};
await commit([...items, ...linkEntities]);
await commit(checkRecords.map(({ link, decision }, i) => {
  const rec = { kind: "check", id: `CHK-${i + 1}`, dimension: "locator-validity", subject: { kind: "evidence-link", id: link.id, revision: sha256Hex(link.bytes) }, inputs: [], procedure: { id: "locator.quote-in-page", version: "1.0.0" }, performedBy: { id: "m6-script", exposure: "mechanical" }, outcome: decision.outcome, reason: decision.reason, limitations: [...decision.limitations, "two extractors (pdftotext, GROBID) agree on the page; both can be blind to the same layout; says nothing about semantic support"] };
  return { path: `checks/CHK-${i + 1}.json`, bytes: `${JSON.stringify(rec, null, 2)}\n`, kind: "check", id: rec.id };
}));

// ---- Semantic support: blind judges' answers (review/responses-*.json) against the hash-fixed key ----
const comparison = JSON.parse(readFileSync(join(here, "review/comparison.json"), "utf8"));
const semantic = comparison.items.flatMap((it) => it.verdicts.map((v) => ({ it, v })));
await commit(semantic.map(({ it, v }, i) => {
  const link = linkEntities.find((l) => l.id === it.link);
  const claim = items.find((e) => e.id === it.claim);
  const id = `CHK-${checkRecords.length + i + 1}`;
  const rec = {
    kind: "check", id, dimension: "semantic-support",
    subject: { kind: "evidence-link", id: link.id, revision: sha256Hex(link.bytes) },
    inputs: [{ kind: "claim", id: claim.id, revision: sha256Hex(claim.bytes) }],
    procedure: { id: "semantic-support.blind-sheet", version: "1.0.0" },
    performedBy: { id: v.reviewer, exposure: "blind" },
    outcome: v.agrees ? "pass" : "fail",
    reason: `${it.item}: judge says ${v.relation}${v.limit === null ? "" : ` (limit: ${v.limit})`}, link declares ${it.keyRelation}${it.keyQualifier ? ` (${it.keyQualifier})` : ""}; claim wording faithful: ${v.claimFaithful}`,
    limitations: ["LLM judge, not the owner; both judges read the same PDF text and may share a blind spot", "judged before the L-0002 qualifier recorded their confirmation; relation and locator unchanged"],
    evidence: `experiments/m6/review/responses-${v.reviewer}.json`,
  };
  return { path: `checks/${id}.json`, bytes: `${JSON.stringify(rec, null, 2)}\n`, kind: "check", id };
}));

// ---- Check, build, render ----
const template = readFileSync(join(here, "manuscript.md"), "utf8");
const schema = { kind: "note", sections: ["abstract", "results", "discussion"], rules: { results: { valuesTraceTo: ["run", "artifact"] }, discussion: { claimsRequireSupport: true, claimsRequireChecks: true } } };
const check = await W.checkManuscript(ledger, template, schema, { libraryRoot: work });
// C-0002 was dropped from the note after review (refuted by its own source, wording unfaithful). Attributing it must fail closed.
const refutedTemplate = `${template.trimEnd()}\n\n{{claim:C-0002@S-0001}}\n`;
const refutedRender = await W.renderManuscript(ledger, refutedTemplate, { libraryRoot: work });
const refutedCheck = await W.checkManuscript(ledger, refutedTemplate, schema, { libraryRoot: work });
const out = join(work, "build");
const build = await W.buildManuscript(ledger, template, { outDir: out, libraryRoot: work });
const pandoc = {};
for (const ext of ["html", "docx", "pdf"]) {
  pandoc[ext] = await W.renderWithPandoc({ input: join(out, "manuscript.md"), output: join(out, `manuscript.${ext}`), bib: join(out, "refs.bib"), ...(ext === "pdf" ? { pdfEngine: "xelatex" } : {}) });
}

// ---- Tamper demo: edit the run behind the manuscript on disk ----
const runFile = join(work, "runs/R-0001.json");
const original = readFileSync(runFile, "utf8");
writeFileSync(runFile, original.replace(String(tsr6), "9.99"));
const tampered = await W.buildManuscript(ledger, template, { outDir: join(work, "build-tampered"), libraryRoot: work });
writeFileSync(runFile, original);
// The tamper build lives inside the ledger root; the result is recorded in results.json, so do not leave it to be exported as live state.
rmSync(join(work, "build-tampered"), { recursive: true, force: true });

const summary = {
  pdfHash, tablePage, figPage, extracted: run.result,
  locators: report.locators,
  schemaCheck: { ok: check.ok, findings: check.findings.map((f) => `${f.section ?? ""}:${f.code}:${f.subject ?? ""}`), advisories: check.advisories.length },
  semanticSupport: { agreementWithKey: comparison.agreementWithKey, judges: comparison.reviewers, unfaithfulClaims: comparison.unfaithfulClaims },
  refutedClaimDemo: { ok: refutedRender.ok, problems: refutedRender.problems.map((p) => `${p.code}:${p.placeholder}`), leaked: refutedRender.output.includes("physically justified"), schemaFindings: refutedCheck.findings.map((f) => `${f.section ?? ""}:${f.code}:${f.subject ?? ""}`) },
  build: { ok: build.ok, problems: build.problems.map((p) => p.code), claims: build.render.claims, citations: build.render.citations },
  pandoc,
  tamper: { ok: tampered.ok, problems: tampered.problems.map((p) => `${p.code}:${p.placeholder}`), leaked: tampered.output.includes("9.99") },
};
writeFileSync(join(here, "results.json"), `${JSON.stringify(summary, null, 2)}\n`);
console.log(JSON.stringify(summary, null, 2));

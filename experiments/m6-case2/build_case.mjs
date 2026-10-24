// M6 second case: Jost et al. (2018), Wind Energy 21:807-822. Builds a real ledger + library from the PDF,
// then checks, builds and renders a manuscript. Usage: node build_case.mjs <pdf> <workdir>
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
const nPages = Number(execFileSync("pdfinfo", [pdf], { encoding: "utf8" }).match(/^Pages:\s+(\d+)/m)[1]);
const pages = Array.from({ length: nPages }, (_, i) =>
  execFileSync("pdftotext", ["-f", `${i + 1}`, "-l", `${i + 1}`, pdf, "-"], { encoding: "utf8" })
    .replace(/\s+/g, " "),
);
const layoutPages = Array.from({ length: nPages }, (_, i) =>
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
const prov = { importId: "IMP-M6C2", origin: "manual-m6-case2" };
const put = (dir, id, rec) => {
  mkdirSync(join(work, "library", dir), { recursive: true });
  writeFileSync(join(work, "library", dir, `${id}.json`), JSON.stringify({ recordVersion: "library-record.v1", id, provenance: prov, ...rec }));
};
put("sources", "S-0001", { title: "Extracting the angle of attack on rotor blades from CFD simulations", workKind: "article", externalIds: [{ scheme: "doi", value: "10.1002/we.2196", origin: "paper first page" }], keywordLabels: [], collectionIds: [] });
put("versions", "V-0001", { sourceId: "S-0001", versionKind: "publication", issued: "2018", relations: [], assetIds: [] });
const authors = [["Eva", "Jost"], ["Levin", "Klein"], ["Hagen", "Leipprand"], ["Thorsten", "Lutz"], ["Ewald", "Krämer"]];
authors.forEach(([given, family], i) => {
  const n = String(i + 1).padStart(4, "0");
  put("authors", `A-${n}`, { displayName: `${given} ${family}`, familyName: family, givenName: given, orcids: [], aliases: [] });
  put("authorships", `AS-${n}`, { sourceVersionId: "V-0001", authorId: `A-${n}`, position: i + 1, role: "author" });
});

// ---- Extraction: Table 1(A) of the paper (mean AoA error, 2D steady) -> run R-0001 (parsed, not typed) ----
const tablePage = layoutPages.findIndex((p) => p.includes("TABLE 1")) + 1;
const deg = (line, label) => {
  const nums = [...line.matchAll(/([\d.]+)°/g)].map((m) => Number(m[1]));
  if (nums.length !== label.length) throw new Error(`Table 1(A) row has ${nums.length} values, expected ${label.length}`);
  return Object.fromEntries(label.map((k, i) => [k, nums[i]]));
};
const tableLines = layoutPages[tablePage - 1].split("\n");
const hdr = tableLines.findIndex((l) => /^\s*dAE, dMP/.test(l));
const rowA = tableLines.slice(hdr).find((l) => /\|Δα\|ave/.test(l));
if (hdr < 0 || !rowA) throw new Error("Table 1(A) rows not found");
const labels = ["ravAa_0_25c", "ravAa_1c", "shs1_2c", "shs1_3c", "shs1_4c", "shs2_0_5c", "shs2_1c", "shs2_2c"];
const errs = deg(rowA, labels);
const run = {
  activity: { kind: "extraction", tool: "pdftotext -layout", toolVersion: execFileSync("pdftotext", ["-v"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim?.() ?? "", asset: pdfHash, page: tablePage },
  result: { meanAoaErrorDeg: errs },
};

const csv = `method_and_distance,mean_abs_aoa_error_deg\n${labels.map((k) => `${k},${errs[k]}`).join("\n")}\n`;
writeFileSync(join(work, "files/operating-conditions.csv"), csv);

const figPage = layoutPages.findIndex((p) => p.includes("FIGURE 11")) + 1;
execFileSync("pdftoppm", ["-f", `${figPage}`, "-l", `${figPage}`, "-r", "90", "-png", "-singlefile", pdf, join(work, "files/figure-page")]);
const figBytes = readFileSync(join(work, "files/figure-page.png"));
const h = (b) => `sha256:${createHash("sha256").update(b).digest("hex")}`;

// ---- Claims and evidence links ----
const claims = [
  ["C-0001", "On the DTU 10-MW turbine at r = 80 m, the LineAve method gives the smallest 2D-3D drag-coefficient discrepancy of the methods compared.", "scope: DTU 10-MW, steady 11 m/s, r = 80 m, cd compared with a 2D simulation, as reported by the paper"],
  ["C-0002", "The LineAve method is the most accurate and most reasonable way to extract the angle of attack along the whole blade, root included.", "scope: whole blade including the root, DTU 10-MW and AVATAR cases"],
  ["C-0003", "The RAV-AA method can only be applied to steady-state conditions with uniform axial flow.", "scope: as stated by the paper in Section 2.1"],
  ["C-0004", "In the 2D steady case, the RAV-AA mean angle-of-attack error stays within the 0.032 degree tolerance the paper derives.", "scope: FFA-w3-241 airfoil, 2D steady, AE distances 0.25c and 1c"],
];
const links = [
  ["L-0001", "C-0001", "supports", "At this location, the smallest differences between 2D and 3D are observed with the LineAve method"],
  ["L-0002", "C-0001", "mentions", "The line\u2010averaged capture might be too inaccurate. However, one has to keep in mind that in these blade sections, the flow is also 3D."],
  ["L-0003", "C-0002", "refutes", "the SHS2 method seems to be the most reasonable approach in these areas considering the issues regarding large\u2010scale flow separation described for the LineAve and RAV\u2010AA technique"],
  ["L-0004", "C-0003", "supports", "can only be applied to steady\u2010state conditions with uniform axial flow due to the annular averaging"],
  ["L-0005", "C-0004", "supports", "are in all cases within the bounds of"],
];

const entity = (dir, kind, id, extra) => {
  const c = { schemaVersion: 1, kind, id, ...extra };
  c.canonicalHash = revisionHash(c);
  return { path: `${dir}/${id}.json`, bytes: `${JSON.stringify(c, null, 2)}\n`, kind, id };
};
const items = [
  entity("runs", "run", "R-0001", run),
  entity("artifacts", "artifact", "A-0001", { file: "files/figure-page.png", byteHash: h(figBytes), caption: `Page ${figPage} of Jost et al. (2018) as rendered, containing their Figure 11` }),
  entity("artifacts", "artifact", "A-0002", { file: "files/operating-conditions.csv", byteHash: h(csv), caption: "Mean absolute AoA error, 2D steady case, existing methods (extracted from Table 1(A) of the cited paper)" }),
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
    claimId, relation, ...(id === "L-0002" ? { qualifier: { value: "limits", by: "agent-m6-case2 (unreviewed)" } } : {}), target: { kind: "source", id: "S-0001" },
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
    transaction: { schemaVersion: 1, transactionId: id, phase: "commit", ts: "2026-10-18T12:00:00Z", author: { id: "m6-case2-script" }, baseRevisions: [], changes, canonicalization: "canonical-json.v1", eventId: `ev-${id}` },
    event: { schemaVersion: 1, id: `ev-${id}`, ts: "2026-10-18T12:00:01Z", type: "derivation", activity: { kind: "synthesis", instrument: "m6-case2@0.1.0", capabilityVersion: "0.1.0" }, used: [], generated: list.map((e) => ({ kind: e.kind, id: e.id })), agent: { id: "m6-case2-script" }, outcome: "success" },
    contents: Object.fromEntries(list.map((e) => [e.path, e.bytes])),
  });
  if (!r.accepted) throw new Error(r.problems.join("; "));
};
await commit([...items, ...linkEntities]);
await commit(checkRecords.map(({ link, decision }, i) => {
  const rec = { kind: "check", id: `CHK-${i + 1}`, dimension: "locator-validity", subject: { kind: "evidence-link", id: link.id, revision: sha256Hex(link.bytes) }, inputs: [], procedure: { id: "locator.quote-in-page", version: "1.0.0" }, performedBy: { id: "m6-case2-script", exposure: "mechanical" }, outcome: decision.outcome, reason: decision.reason, limitations: [...decision.limitations, "two extractors (pdftotext, GROBID) agree on the page; both can be blind to the same layout; says nothing about semantic support"] };
  return { path: `checks/CHK-${i + 1}.json`, bytes: `${JSON.stringify(rec, null, 2)}\n`, kind: "check", id: rec.id };
}));

// ---- Semantic support: blind judges' answers (review/responses-*.json) against the hash-fixed key ----
// First pass (phase 1) runs without review/comparison.json: no semantic-support check exists yet.
const comparisonPath = join(here, "review/comparison.json");
const comparison = existsSync(comparisonPath) ? JSON.parse(readFileSync(comparisonPath, "utf8")) : null;
const semantic = (comparison?.items ?? []).flatMap((it) => it.verdicts.map((v) => ({ it, v })));
if (semantic.length) await commit(semantic.map(({ it, v }, i) => {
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
    limitations: ["LLM judge, not the owner; both judges read the same PDF text and may share a blind spot", "the link qualifier stays the agent's unreviewed proposal"],
    evidence: `experiments/m6-case2/review/responses-${v.reviewer}.json`,
  };
  return { path: `checks/${id}.json`, bytes: `${JSON.stringify(rec, null, 2)}\n`, kind: "check", id };
}));

// ---- Check, build, render ----
const template = readFileSync(join(here, "manuscript.md"), "utf8");
const schema = { kind: "note", sections: ["abstract", "results", "discussion"], rules: { results: { valuesTraceTo: ["run", "artifact"] }, discussion: { claimsRequireSupport: true, claimsRequireChecks: true } } };
const check = await W.checkManuscript(ledger, template, schema, { libraryRoot: work });
// C-0002 is not in the note (refuted by its own source, wording planted as unfaithful). Attributing it must fail closed.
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
writeFileSync(runFile, original.replace(String(errs.ravAa_0_25c), "9.99"));
const tampered = await W.buildManuscript(ledger, template, { outDir: join(work, "build-tampered"), libraryRoot: work });
writeFileSync(runFile, original);
// The tamper build lives inside the ledger root; the result is recorded in results.json, so do not leave it to be exported as live state.
rmSync(join(work, "build-tampered"), { recursive: true, force: true });

const summary = {
  pdfHash, nPages, tablePage, figPage, extracted: run.result,
  locators: report.locators,
  schemaCheck: { ok: check.ok, findings: check.findings.map((f) => `${f.section ?? ""}:${f.code}:${f.subject ?? ""}`), advisories: check.advisories.length },
  semanticSupport: comparison ? { agreementWithKey: comparison.agreementWithKey, judges: comparison.reviewers, unfaithfulClaims: comparison.unfaithfulClaims } : "none (first pass, no comparison.json)",
  refutedClaimDemo: { ok: refutedRender.ok, problems: refutedRender.problems.map((p) => `${p.code}:${p.placeholder}`), leaked: refutedRender.output.includes("most accurate and most reasonable"), schemaFindings: refutedCheck.findings.map((f) => `${f.section ?? ""}:${f.code}:${f.subject ?? ""}`) },
  build: { ok: build.ok, problems: build.problems.map((p) => p.code), claims: build.render.claims, citations: build.render.citations },
  pandoc,
  tamper: { ok: tampered.ok, problems: tampered.problems.map((p) => `${p.code}:${p.placeholder}`), leaked: tampered.output.includes("9.99") },
};
writeFileSync(join(here, "results.json"), `${JSON.stringify(summary, null, 2)}\n`);
console.log(JSON.stringify(summary, null, 2));

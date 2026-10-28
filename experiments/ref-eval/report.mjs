// Turns report.json into report.md. The final section is derived from the numbers by the rules printed there.
//   node report.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const R = JSON.parse(readFileSync(join(here, "report.json"), "utf8"));
const PRIMARY = R.primaryEngine;

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const mean = (xs) => (xs.length ? sum(xs) / xs.length : null);
const p = (x, d = 0) => (x === null || x === undefined || Number.isNaN(x) ? "–" : `${(x * 100).toFixed(d)}%`);
const f = (x, d = 1) => (x === null || x === undefined ? "–" : Number(x).toFixed(d));
const ratio = (a, b) => (b === 0 ? null : a / b);
const row = (...c) => `| ${c.join(" | ")} |`;
const table = (head, rows) => [row(...head), row(...head.map(() => "---")), ...rows.map((r) => row(...r))].join("\n");

const pdfPapers = R.papers.filter((x) => x.hasPdf);
const styleOf = (x) => (x.style ? x.style.style : "no TEI (not classified by GROBID)");
const eng = (x, e = PRIMARY) => x.engines[e];

// ---------- aggregates ----------
const withTei = pdfPapers.filter((x) => x.hasTei);
const A = {};
for (const e of R.engines) {
  const within10 = withTei.filter((x) => Math.abs(eng(x, e).entries - x.grobid.refs) <= Math.max(1, 0.1 * x.grobid.refs)).length;
  const exact = withTei.filter((x) => eng(x, e).entries === x.grobid.refs).length;
  const shareDT = withTei.map((x) => eng(x, e).vsGrobid.shareDoiTitle);
  const shareAny = withTei.map((x) => eng(x, e).vsGrobid.shareAny);
  A[e] = {
    within10,
    exact,
    macroDoiTitle: mean(shareDT),
    macroAny: mean(shareAny),
    microDoiTitle: ratio(sum(withTei.map((x) => eng(x, e).vsGrobid.matchedDoiTitle)), sum(withTei.map((x) => x.grobid.refs))),
    microAny: ratio(sum(withTei.map((x) => eng(x, e).vsGrobid.matched)), sum(withTei.map((x) => x.grobid.refs))),
    noSection: pdfPapers.filter((x) => eng(x, e).section === "none").length,
    byHeading: pdfPapers.filter((x) => eng(x, e).section === "heading").length,
    byTail: pdfPapers.filter((x) => eng(x, e).section === "numbered-tail").length,
  };
}
const cr = pdfPapers.map((x) => x.crossref);
const C = {
  looked: sum(cr.map((c) => c.looked)),
  resolved: sum(cr.map((c) => c.resolved)),
  resolvedWhole: sum(cr.map((c) => c.resolvedWhole)),
  doiInText: sum(cr.map((c) => c.doiInText)),
  notLookedUp: sum(cr.map((c) => c.notLookedUp)),
  fromCache: sum(cr.map((c) => c.fromCache)),
  goldDoiRefs: sum(cr.map((c) => c.goldDoiRefs)),
  only: Object.fromEntries(["agree", "differ", "unresolved", "entry-not-found"].map((k) => [k, sum(cr.map((c) => c.crossrefOnly[k]))])),
  plus: Object.fromEntries(["agree", "differ", "unresolved", "entry-not-found"].map((k) => [k, sum(cr.map((c) => c.crossrefPlusText[k]))])),
  audited: sum(cr.map((c) => c.auditedRefs)),
  ownDoi: sum(cr.map((c) => c.goldOwnDoi)),
  auditedOnly: sum(cr.map((c) => c.crossrefOnlyAudited.agree)),
  auditedPlus: sum(cr.map((c) => c.crossrefPlusTextAudited.agree)),
  classes: cr.flatMap((c) => c.differClasses).reduce((m, k) => ({ ...m, [k]: (m[k] ?? 0) + 1 }), {}),
  pairs: sum(cr.map((c) => c.pairs)),
  pairsAgree: sum(cr.map((c) => c.pairsAgree)),
};

// contexts by style
const styles = [...new Set(pdfPapers.map(styleOf))];
const ctxBy = (list, key = "vsGrobid") => {
  const used = list.filter((x) => eng(x).contexts[key]);
  const v = used.map((x) => eng(x).contexts[key]);
  return {
    papers: list.length,
    gold: sum(v.map((c) => c.gold)),
    recovered: sum(v.map((c) => c.recovered)),
    refUnmatched: sum(v.map((c) => c.refUnmatched)),
    refMatchedMissed: sum(v.map((c) => c.refMatchedMissed)),
    node: sum(v.map((c) => c.node)),
    correct: sum(v.map((c) => c.correct)),
    mislinked: sum(v.map((c) => c.mislinked)),
    unverified: sum(v.map((c) => c.unverified)),
  };
};
const ctxAll = ctxBy(withTei);
const ctxStyle = Object.fromEntries(styles.map((s) => [s, ctxBy(pdfPapers.filter((x) => styleOf(x) === s))]));
const ctxLite = (() => {
  const v = withTei.map((x) => eng(x, "liteparse").contexts.vsGrobid);
  return { gold: sum(v.map((c) => c.gold)), recovered: sum(v.map((c) => c.recovered)), mislinked: sum(v.map((c) => c.mislinked)), correct: sum(v.map((c) => c.correct)) };
})();

const xmlPapers = R.papers.filter((x) => x.xmlGold);
const ov = R.overlap;
const G = ov.routes.G;

// ---------- rules ----------
const rules = [];
const rule = (id, text, value, threshold, ok, ifYes, ifNo) =>
  rules.push({ id, text, value, threshold, ok, verdict: ok ? ifYes : ifNo });
const e2eOnly = ratio(C.only.agree, C.goldDoiRefs);
const e2ePlus = ratio(C.plus.agree, C.goldDoiRefs);
rule(
  "R1",
  `Node-only resolution (Crossref on the first ${R.cap} entries) agrees with GROBID's DOI on >= 80% of the GROBID references (first ${R.cap}) that have one`,
  e2eOnly, 0.8, e2eOnly >= 0.8,
  "adequate for A-cites-B",
  "NOT adequate for A-cites-B on its own",
);
rule(
  "R2",
  "Same, when a DOI printed in the entry text is used before asking Crossref",
  e2ePlus, 0.8, e2ePlus >= 0.8,
  "adequate for A-cites-B",
  "NOT adequate for A-cites-B",
);
const auditedPlus = ratio(C.auditedPlus, C.audited);
const auditedOnly = ratio(C.auditedOnly, C.audited);
rule(
  "R1b",
  `As R1, after removing the ${C.ownDoi} references whose GROBID DOI is the citing paper's own DOI (a GROBID error, see 2.1)`,
  auditedOnly, 0.8, auditedOnly >= 0.8,
  "adequate for A-cites-B",
  "NOT adequate for A-cites-B on its own",
);
rule(
  "R2b",
  "As R2, after the same removal",
  auditedPlus, 0.8, auditedPlus >= 0.8,
  "adequate for A-cites-B",
  "NOT adequate for A-cites-B",
);
for (const e of R.engines) {
  const within10 = ratio(A[e].within10, withTei.length);
  rule(
    `R3 [${e}]`,
    `The Node reference list has the same length as GROBID's (within 10%, at least 1) on >= 80% of the ${withTei.length} papers with a TEI`,
    within10, 0.8, within10 >= 0.8,
    "reference-list splitting is adequate",
    "reference-list splitting is NOT adequate",
  );
}
const resolvedShare = ratio(C.resolved, C.looked);
rule(
  "R9",
  "Crossref resolves (primary acceptance rule) >= 80% of ALL looked-up entries, not only those that carry a DOI",
  resolvedShare, 0.8, resolvedShare >= 0.8,
  "Crossref lookup alone is adequate for the whole list",
  "Crossref lookup alone is NOT adequate for the whole list (only entries that print a DOI or a title resolve)",
);
const edgeRecall = ratio(ov.GandNlocal, G.edges);
rule(
  "R4",
  `Matching Node entries against the library's own DOIs/titles (no network) recovers >= 80% of the library edges GROBID finds (n = ${G.edges} edges: one edge is 20 points)`,
  edgeRecall, 0.8, edgeRecall >= 0.8,
  "local matching is adequate for library edges",
  "local matching is NOT adequate for library edges",
);
for (const s of styles) {
  const c = ctxStyle[s];
  if (c.gold === 0) continue;
  const v = ratio(c.recovered, c.gold);
  rule(
    `R5 [${s}]`,
    `Node recovers >= 80% of GROBID's contexts with the same target and sentence (${c.papers} papers)`,
    v, 0.8, v >= 0.8,
    "contexts adequate for this style",
    "contexts NOT adequate for this style",
  );
}
const mis = ratio(ctxAll.mislinked, ctxAll.correct + ctxAll.mislinked);
rule(
  "R6",
  "Of the Node contexts that can be checked against GROBID, no more than 5% are linked to the wrong reference",
  mis, 0.05, mis <= 0.05,
  "linking error is acceptable",
  "linking error is too high",
);
const xmlDoi = ratio(sum(xmlPapers.map((x) => x.xmlGold.withDoi)), sum(xmlPapers.map((x) => x.xmlGold.refs)));
rule(
  "R7",
  `Structured publisher XML (${xmlPapers.length} sources) carries a DOI on >= 80% of its references`,
  xmlDoi, 0.8, xmlDoi >= 0.8,
  "use the XML reference list wherever the library has it",
  "XML references still need resolution",
);
const superscript = styles.filter((s) => s.startsWith("numeric-bare"));
for (const s of superscript) {
  const c = ctxStyle[s];
  rule(
    `R8 [${s}]`,
    "Papers whose GROBID markers are bare numerals: Node markers found for any of them",
    ratio(c.recovered, c.gold), 0.01, c.recovered / Math.max(1, c.gold) >= 0.01,
    "partly recoverable",
    "not recoverable from plain text",
  );
}

// ---------- document ----------
const out = [];
const add = (...s) => out.push(...s);

add(`# Reference and citation recovery without GROBID — measurement spike`, "");
add(`Generated ${R.generatedAt} from \`${R.library}\` (${R.sources} sources; ${pdfPapers.length} with a PDF, ${withTei.length} with GROBID TEI, ${xmlPapers.length} with JATS/Elsevier XML). Disposable; nothing here is product code.`, "");

add("## LIMITS (read first)", "");
add(
  `- **GROBID is the yardstick and is itself imperfect.** Everything reported as "agreement with GROBID" is agreement, not accuracy: where Node and GROBID disagree, either may be right. ${withTei.length} of ${pdfPapers.length} PDFs have a TEI; S-0002 (Greek thesis, 179 pages) has none, so it is scored on Node-only numbers.`,
  `- **The Node path starts from the text blocks cached by \`experiments/pdf-eval\`** (pdfjs, liteparse). I did not rerun the engines; their seconds are the cached ones. \`${PRIMARY}\` was fixed as the primary engine before looking at any number (its entries are the ones sent to Crossref); liteparse is reported for steps 1 and 4 only.`,
  `- **Crossref covers the first ${R.cap} entries of each list** (hard cap), so for papers with longer lists (S-0035 has ${R.papers.find((x) => x.id === "S-0035")?.grobid?.refs} references) the resolution and library-edge numbers of the Node-Crossref route see only a prefix. The like-for-like GROBID comparison (\`G25\`) uses the same prefix.`,
  `- **The title-similarity rule had to be interpreted.** "Token Jaccard >= 0.6 between returned title and entry" cannot pass literally: an entry is mostly authors and venue. Primary rule = Jaccard of the returned title against the best same-length window of entry words (>= 0.6, >= 3 title words), and year within one year when both exist (online-first vs print). The literal whole-entry Jaccard is also computed (${C.resolvedWhole} accepted vs ${C.resolved} for the window rule) and every raw Crossref answer is cached, so the rule can be changed and the report regenerated offline (\`node run.mjs --offline\`).`,
  `- **Reference styles without titles cannot be resolved by a title-similarity rule.** Several IOP papers print "Author Year Journal vol pages" with no title; Crossref may still find the work but the acceptance rule has nothing to compare against, so those entries are rejected by construction.`,
  `- **Matching Node entries to GROBID references** is by DOI in the entry, else GROBID title words (>= 4, >= 80% contained) in the entry, else first-author surname + year (weak; reported separately). A GROBID reference with no title and no DOI can only be matched weakly.`,
  `- **Contexts.** Gold = GROBID \`<ref type="bibr">\` with its \`<s>\` sentence, the XML equivalent where present. Node = the containing sentence plus the previous one found in a single text block; context never crosses a block, and a sentence split across blocks (page break) is cut. "Same sentence" = word Jaccard >= 0.5 or containment >= 0.8. Numeric markers are \`[3]\`, \`[3,5]\`, \`[3-7]\`; parenthesised numerals \`(3)\` and **superscript numerals are not recoverable from plain text** and are not attempted. Author-year linking is by first-author surname + year (+ a/b suffix); ambiguous or unknown pairs are counted and left unlinked.`,
  `- **The author-year splitter and the author-year linker were each adjusted once after a first run** (manuscript line numbers glued to entries, organisation entries "DHI:" / "Principle Power, 2024a.", initials followed by "and"), looking at S-0007, S-0012 and S-0014. The reference-list numbers are therefore optimistic for those styles on these same papers; the linker adjustment (multi-word surnames such as Le Pivert, organisations such as The Crown Estate; taking the entry year from the end of the entry instead of the first year, which was a page number in Copernicus style) was made after reading S-0012 and S-0026's unlinked markers. No other tuning was done. The splitter adjustment moved S-0007 from 24 to 34 entries (GROBID 33) and S-0012 from 26 to 33 (36).`,
  `- **"Mislinked" can be the yardstick's fault.** Entry↔GROBID-reference matching fails when GROBID's own list is mangled; for example S-0018 has GROBID references merged and split around the Allen et al. entry, so Node's correct link to [9] is scored as a mislink. Read the mislink count as an upper bound.`,
  `- **GROBID attaches the citing paper's own DOI to some references** (see 2.1). The agreement figures are printed with and without those references.`,
  `- **Library edges are few** because the 40-source test library is a loose collection (not a citation-closed set); the counts are small and a single edge moves a percentage a lot.`,
  `- Crossref answered with HTTP 429 at one request per second during this run; the resolver backed off and retried (see Cost). No PDF or text beyond reference strings left the machine.`,
  "",
);

add("## Headline numbers", "");
add(
  table(
    ["Question", "Number"],
    [
      [`Reference lists: Node (${PRIMARY}) length within 10% of GROBID's`, `${A[PRIMARY].within10}/${withTei.length} papers (exactly equal: ${A[PRIMARY].exact})`],
      [`GROBID references matched by DOI or title (${PRIMARY}), macro / pooled`, `${p(A[PRIMARY].macroDoiTitle)} / ${p(A[PRIMARY].microDoiTitle)}`],
      [`… including weak author+year matches, macro / pooled`, `${p(A[PRIMARY].macroAny)} / ${p(A[PRIMARY].microAny)}`],
      [`Crossref-resolved entries (accepted), primary rule`, `${C.resolved}/${C.looked} = ${p(ratio(C.resolved, C.looked))}`],
      [`GROBID references (first ${R.cap} of each list) that carry a DOI at all — the population of the DOI rules`, `${C.goldDoiRefs}/${sum(withTei.map((x) => Math.min(R.cap, x.grobid.refs)))} = ${p(ratio(C.goldDoiRefs, sum(withTei.map((x) => Math.min(R.cap, x.grobid.refs)))))}`],
      [`DOI agreement with GROBID, end to end, Crossref only`, `${C.only.agree}/${C.goldDoiRefs} = ${p(e2eOnly)} (differ ${C.only.differ}, unresolved ${C.only.unresolved}, entry not found ${C.only["entry-not-found"]})`],
      [`… same, DOI printed in the entry used first`, `${C.plus.agree}/${C.goldDoiRefs} = ${p(e2ePlus)}`],
      [`… conditional: accepted Crossref hit on an entry whose GROBID ref has a DOI`, `${C.pairsAgree}/${C.pairs} = ${p(ratio(C.pairsAgree, C.pairs))}`],
      [`Library sources cited by another library source — GROBID (all refs)`, `${G.citedSources} sources, ${G.edges} edges`],
      [`… Node entries matched to library locally (no network)`, `${ov.routes.Nlocal.citedSources} sources, ${ov.routes.Nlocal.edges} edges (${ov.GandNlocal} also found by GROBID)`],
      [`… Node + Crossref (first ${R.cap} entries)`, `${ov.routes.N.citedSources} sources, ${ov.routes.N.edges} edges (${ov.G25andN} of ${ov.routes.G25.edges} GROBID edges within the same prefix)`],
      [`… publisher XML (${xmlPapers.length} sources)`, `${ov.routes.X.citedSources} sources, ${ov.routes.X.edges} edges`],
      [`… union of all routes`, `${ov.allRoutesUnionCited} cited sources, ${ov.allRoutesUnion} edges`],
      [`Contexts: GROBID contexts recovered by Node with the same target + sentence`, `${ctxAll.recovered}/${ctxAll.gold} = ${p(ratio(ctxAll.recovered, ctxAll.gold))}`],
      [`Contexts: Node contexts checked against GROBID that are mislinked`, `${ctxAll.mislinked}/${ctxAll.correct + ctxAll.mislinked} = ${p(mis, 1)} (${ctxAll.unverified} not checkable)`],
    ],
  ),
  "",
);

// ---- step 1
add("## 1. Reference lists", "");
add("Columns: entries found by Node vs GROBID's reference count; share of GROBID references matched by DOI/title (any = also weak author+year). `sec` = how the section was found (heading, or numbered chain at the tail).", "");
add(
  table(
    ["paper", "style (GROBID)", "GROBID refs", `${PRIMARY} entries`, "sec", "split as", "DOI/title", "any", "liteparse entries", "DOI/title", "XML refs"],
    pdfPapers.map((x) => {
      const a = eng(x);
      const l = eng(x, "liteparse");
      return [
        x.id,
        styleOf(x),
        x.grobid ? x.grobid.refs : "–",
        a.entries,
        a.section,
        a.style,
        a.vsGrobid ? p(a.vsGrobid.shareDoiTitle) : "–",
        a.vsGrobid ? p(a.vsGrobid.shareAny) : "–",
        l.entries,
        l.vsGrobid ? p(l.vsGrobid.shareDoiTitle) : "–",
        x.xmlGold ? x.xmlGold.refs : "",
      ];
    }),
  ),
  "",
);
add(
  table(
    ["engine", "length within 10%", "exactly equal", "DOI/title macro", "DOI/title pooled", "any macro", "section by heading / tail / none"],
    R.engines.map((e) => [e, `${A[e].within10}/${withTei.length}`, A[e].exact, p(A[e].macroDoiTitle), p(A[e].microDoiTitle), p(A[e].macroAny), `${A[e].byHeading} / ${A[e].byTail} / ${A[e].noSection}`]),
  ),
  "",
);
add("### Structured XML against GROBID (the two sources that have both)", "");
add(
  table(
    ["paper", "XML kind", "XML refs", "with DOI", "GROBID refs", "GROBID refs matched by an XML ref", "XML DOI = GROBID DOI (of those both have)"],
    R.papers
      .filter((x) => x.xmlVsGrobid)
      .map((x) => [x.id, x.xmlGold.kind, x.xmlGold.refs, x.xmlGold.withDoi, x.xmlVsGrobid.grobidRefs, x.xmlVsGrobid.grobidMatchedByXml, `${x.xmlVsGrobid.doiSame}/${x.xmlVsGrobid.doiBoth}`]),
  ),
  "",
);
add("All sources with publisher XML (S-0015, S-0016 and S-0039 have no PDF and no GROBID):", "");
add(
  table(
    ["paper", "XML kind", "refs", "with DOI", "with title", "contexts", "refs cited in text"],
    xmlPapers.map((x) => [x.id, x.xmlGold.kind, x.xmlGold.refs, `${x.xmlGold.withDoi} (${p(ratio(x.xmlGold.withDoi, x.xmlGold.refs))})`, x.xmlGold.withTitle, x.xmlGold.contexts, x.xmlGold.refsCited]),
  ),
  "",
);

// ---- step 2
add("## 2. Resolution to identifiers (Crossref, first entries of the primary engine)", "");
add(
  table(
    ["paper", "looked up", "accepted", "whole-entry rule", "DOI printed in entry", "GROBID refs with DOI (pos < cap)", "agree", "differ", "unresolved", "entry not found", "agree incl. printed DOI"],
    pdfPapers.map((x) => {
      const c = x.crossref;
      return [x.id, c.looked, `${c.resolved} (${p(ratio(c.resolved, c.looked))})`, c.resolvedWhole, c.doiInText, c.goldDoiRefs, c.crossrefOnly.agree, c.crossrefOnly.differ, c.crossrefOnly.unresolved, c.crossrefOnly["entry-not-found"], c.crossrefPlusText.agree];
    }),
  ),
  "",
);
add(
  `Pooled: ${C.resolved}/${C.looked} accepted (${p(ratio(C.resolved, C.looked))}); ${C.doiInText} entries print a DOI themselves; of GROBID's DOI-bearing references in the prefix, Crossref-only agrees on ${C.only.agree}/${C.goldDoiRefs}, with printed DOIs used first on ${C.plus.agree}/${C.goldDoiRefs}.`,
  "",
);
const falses = pdfPapers.flatMap((x) => x.crossref.falseExamples.map((e) => ({ id: x.id, ...e })));
add(`### False-match examples (accepted by the rule, DOI differs from GROBID's; ${falses.length} in total)`, "");
for (const e of falses.slice(0, 12)) add(`- ${e.id}: entry "${e.entry}" → Crossref ${e.crossrefDoi} "${e.crossrefTitle}" (score ${e.score}); GROBID DOI ${e.grobidDoi}`);
if (falses.length === 0) add("- none");
add("", "### Rejected examples (Crossref returned something, the rule refused)", "");
for (const x of pdfPapers) for (const e of x.crossref.rejectedExamples.slice(0, 1)) add(`- ${x.id}: entry "${e.entry}" → "${e.crossrefTitle}" (window score ${e.score}, year ok: ${e.yearOk})`);
add("");

// ---- step 3
add("## 3. 'A cites B' inside the library", "");
add(
  "Routes: **G** = every GROBID reference; **G25** = GROBID's first references up to the same cap as Crossref; **N** = Node entries resolved by Crossref (cap); **Nplus** = N plus DOIs printed in the entry; **Nlocal** = every Node entry matched against the library's own DOIs and titles, no network; **X** = publisher XML. Match = DOI, or normalised title equal / whole library title contained in the reference text.",
  "",
);
add(
  table(
    ["route", "edges", "cited sources", "citing sources"],
    Object.entries(ov.routes).map(([k, v]) => [k, v.edges, v.citedSources, v.citing]),
  ),
  "",
);
add(`Overlap: G∩N = ${ov.GandN}; G25∩N = ${ov.G25andN}; G25∩Nplus = ${ov.G25andNplus}; G∩Nlocal = ${ov.GandNlocal}; G only (missed by N and Nlocal) = ${ov.onlyG}; Nlocal only = ${ov.onlyNlocal}; G∪Nlocal = ${ov.GorNlocal}; G∪Nlocal∪X = ${ov.GorNlocalOrX}; union of all routes = ${ov.allRoutesUnion} edges / ${ov.allRoutesUnionCited} cited sources.`, "");
add("### Edges per route", "");
for (const [k, list] of Object.entries(R.edges)) {
  add(`**${k}** (${list.length}): ${list.length ? list.map((e) => `${e.from}→${e.to} (${e.by})`).join(", ") : "none"}`, "");
}
add("### References pointing outside the library, per paper", "");
add(
  table(
    ["paper", "GROBID refs", "→ library (G)", "outside (G)", "Node entries", "→ library (Nlocal)", "outside (Nlocal)", "XML refs", "→ library (X)"],
    R.papers.map((x) => [
      x.id,
      x.grobid ? x.grobid.refs : "–",
      x.libraryEdges.G ?? "–",
      x.outsideLibrary.grobid ?? "–",
      x.hasPdf ? eng(x).entries : "–",
      x.libraryEdges.Nlocal ?? "–",
      x.outsideLibrary.node ?? "–",
      x.xmlGold ? x.xmlGold.refs : "–",
      x.libraryEdges.X ?? "–",
    ]),
  ),
  "",
);
const outG = sum(R.papers.filter((x) => x.grobid).map((x) => x.outsideLibrary.grobid));
const totG = sum(R.papers.filter((x) => x.grobid).map((x) => x.grobid.refs));
add(`GROBID references outside the library: ${outG}/${totG} = ${p(ratio(outG, totG), 1)}.`, "");

// ---- step 4
add("## 4. Citation contexts", "");
add("Gold contexts = one per (cited reference, sentence). `recovered` = Node produced a context whose entry was matched to the same GROBID reference and whose sentence is the same. `ref not matched` = the GROBID reference has no Node entry, so no context can be recovered. `missed (ref matched)` = entry found, but the marker/sentence was not.", "");
add(
  table(
    ["paper", "style", "GROBID contexts", "recovered", "ref not matched", "missed (ref matched)", "Node markers", "Node contexts", "correct", "mislinked", "not checkable", "unlinked", "ambiguous", "XML contexts", "recovered vs XML"],
    pdfPapers.map((x) => {
      const c = eng(x).contexts;
      const g = c.vsGrobid;
      return [
        x.id, styleOf(x), g ? g.gold : "–", g ? `${g.recovered} (${p(ratio(g.recovered, g.gold))})` : "–", g ? g.refUnmatched : "–", g ? g.refMatchedMissed : "–",
        c.markers, c.contexts, g ? g.correct : "–", g ? g.mislinked : "–", g ? g.unverified : "–", c.unlinked, c.ambiguous,
        x.xmlGold ? x.xmlGold.contexts : "", c.vsXml ? `${c.vsXml.recovered}/${c.vsXml.gold}` : "",
      ];
    }),
  ),
  "",
);
add("### By citation style", "");
add(
  table(
    ["style", "papers", "GROBID contexts", "recovered", "share", "ref not matched", "missed (ref matched)", "Node contexts checked: correct", "mislinked", "not checkable"],
    styles.map((s) => {
      const c = ctxStyle[s];
      return [s, c.papers, c.gold, c.recovered, p(ratio(c.recovered, c.gold)), c.refUnmatched, c.refMatchedMissed, c.correct, c.mislinked, c.unverified];
    }),
  ),
  "",
);
add(
  `Papers per style: ${styles.map((s) => `${s}: ${pdfPapers.filter((x) => styleOf(x) === s).map((x) => x.id).join(", ")}`).join("; ")}.`,
  "",
  `Style is read from the text of GROBID's bibr \`<ref>\` elements (bracketed numerals, bare numerals = superscript or plain-number markers, author-year). S-0019 has a numbered list but GROBID found no in-text citation markers in it ("none"): the Node path also finds 0 markers.`,
  "",
  `liteparse, same comparison (pooled over the TEI papers): recovered ${ctxLite.recovered}/${ctxLite.gold} = ${p(ratio(ctxLite.recovered, ctxLite.gold))}; mislinked ${ctxLite.mislinked}/${ctxLite.correct + ctxLite.mislinked}.`,
  "",
);
const mislinks = pdfPapers.flatMap((x) => (eng(x).contexts.vsGrobid?.mislinkExamples ?? []).map((e) => ({ id: x.id, ...e })));
add("### Mislink examples", "");
for (const e of mislinks.slice(0, 8)) add(`- ${e.id}: "${e.sentence}" — marker ${e.marker} linked to "${e.nodeEntry}"; GROBID targets for that sentence: ${e.goldTargets.join(", ")}`);
if (!mislinks.length) add("- none");
add("", "### Missed examples (entry found, context not)", "");
for (const x of pdfPapers) for (const e of (eng(x).contexts.vsGrobid?.missedExamples ?? []).slice(0, 1)) add(`- ${x.id}: ${e.key}: "${e.sentence}"`);
add("");

// ---- step 5
add("## 5. Cost and limits", "");
const secRows = pdfPapers.map((x) => {
  const a = eng(x);
  return [x.id, f(a.engineSeconds, 2), f(a.sectionSeconds * 1000, 1), f(a.matchSeconds * 1000, 0), f(a.contextSeconds * 1000, 1), f(x.crossref.seconds, 1), x.crossref.looked - x.crossref.fromCache, x.grobid ? f(x.grobid.parseSeconds * 1000, 1) : "–"];
});
add(
  table(["paper", `${PRIMARY} engine s (cached)`, "locate+split ms", "match to GROBID ms (measurement only)", "contexts ms", "Crossref s", "Crossref requests (new)", "TEI parse ms (gold)"], secRows),
  "",
);
add(
  `Locate+split and contexts are millisecond-scale next to the engine (mean ${f(mean(pdfPapers.map((x) => eng(x).engineSeconds)), 2)} s per paper) and Crossref (mean ${f(mean(pdfPapers.map((x) => x.crossref.seconds)), 1)} s per paper at one request per second plus back-off).`,
  "",
  R.offline
    ? `Crossref (live run, recorded in cache/live-stats.json; this report replays the cached answers): ${R.crossref.requests} requests; failures: ${R.crossref.failures.length}. Per-paper Crossref seconds come from the timestamps of the cached answers (they include the back-off after 429). ${R.crossref.note ?? ""}`
    : `Crossref requests this run: ${R.crossref.requests} (cache hits ${R.crossref.cacheHits}); total Crossref seconds ${R.crossref.seconds}; failures: ${R.crossref.failures.length}.`,
  "",
);
if (!R.offline && R.crossref.failures.length) {
  add("Failures:");
  for (const x of R.crossref.failures.slice(0, 20)) add(`- ${x.status}: ${x.entry}`);
  add("");
}
add(`Entries not looked up (failure or no result): ${C.notLookedUp} of ${C.looked}.`, "");

// ---- rules
add("## What this says for the bundled reader", "");
add("Each line is a rule with a fixed threshold, the measured value and the verdict that follows from it. No judgement is added.", "");
add(
  table(
    ["rule", "statement", "value", "threshold", "verdict"],
    rules.map((r) => [r.id, r.text, p(r.value, 1), r.id === "R6" ? `<= ${p(r.threshold)}` : `>= ${p(r.threshold)}`, `**${r.verdict}**`]),
  ),
  "",
);

// ---- looked wrong
add("## Anything that looked wrong", "");
const flags = [];
for (const x of withTei) {
  const a = eng(x);
  if (Math.abs(a.entries - x.grobid.refs) > Math.max(1, 0.1 * x.grobid.refs)) flags.push(`${x.id}: ${PRIMARY} found ${a.entries} entries vs ${x.grobid.refs} from GROBID (split as ${a.style}).`);
  const v = a.contexts.vsGrobid;
  if (v && v.gold >= 10 && v.recovered / v.gold < 0.5) flags.push(`${x.id}: only ${v.recovered}/${v.gold} GROBID contexts recovered (${styleOf(x)}).`);
  if (v && v.mislinked >= 5) flags.push(`${x.id}: ${v.mislinked} mislinked contexts.`);
}
for (const x of pdfPapers) if (x.crossref.notLookedUp > 0) flags.push(`${x.id}: ${x.crossref.notLookedUp} entries got no Crossref answer.`);
if (flags.length === 0) flags.push("nothing beyond the limits listed above");
for (const fl of flags) add(`- ${fl}`);
add("", "## Files and commands", "");
add(
  "- `refs.mjs` (normal forms, library reader, GROBID/JATS/Elsevier readers, entry↔reference matching), `split.mjs` (section + entries), `contexts.mjs` (markers, linking, comparison), `crossref.mjs` (polite cached resolver and acceptance rule), `run.mjs` (the whole run → `report.json`), `report.mjs` (→ `report.md`), `*.test.mjs` (pure functions).",
  "- `cd experiments/ref-eval && node --test` — unit tests. `node run.mjs` — full run (about 600 Crossref requests at 1/s; resume-safe via `cache/crossref/`; `--offline` replays the cache). `node report.mjs` — regenerate this file.",
  "- Raw Crossref answers: `cache/crossref/<sha1 of the query>.json` (git-ignored).",
  "",
);

writeFileSync(join(here, "report.md"), `${out.join("\n")}\n`);
process.stderr.write(`wrote report.md (${out.length} lines)\n`);

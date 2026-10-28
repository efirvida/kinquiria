import assert from "node:assert/strict";
import { test } from "node:test";
import { findDois, jaccard, matchEntries, normDoi, normText, parseElsevierContexts, parseJatsContexts, parseJatsRefs, parseTeiContexts, parseTeiRefs, splitSentences, windowJaccard, words } from "./refs.mjs";

test("normText strips accents, case and punctuation", () => {
  assert.equal(normText("Brüls, O.: Convergence—of α"), "bruls o convergence of α");
});

test("DOIs are found and cleaned", () => {
  assert.equal(normDoi("https://doi.org/10.1016/J.AEJ.2020.03.004."), "10.1016/j.aej.2020.03.004");
  assert.deepEqual(findDois("see doi:10.1000/abc(1)2, and 10.5281/zenodo.1;"), ["10.1000/abc(1)2", "10.5281/zenodo.1"]);
  assert.equal(normDoi("no doi here"), undefined);
});

test("windowJaccard finds the title inside a long entry; whole-entry Jaccard does not", () => {
  const title = words("Identification of nonlinear normal modes for a highly flexible beam");
  const entry = words("Abdeljawad T, Mahariq I. Identification of nonlinear normal modes for a highly flexible beam. Alexandria Engineering Journal 59 2419 2020");
  assert.ok(windowJaccard(title, entry) >= 0.9);
  assert.ok(jaccard(title, entry) < 0.6);
});

const TEI = `<TEI><teiHeader><biblStruct><analytic><title>Own</title></analytic></biblStruct></teiHeader>
<text><body><div><p><s>First sentence here is long enough. </s><s>Wind grows <ref type="bibr" target="#b0">[1]</ref> and <ref type="bibr" target="#b1">[2,</ref><ref type="bibr" target="#b2">3]</ref>.</s></p></div></body>
<back><listBibl>
<biblStruct xml:id="b0"><analytic><title level="a" type="main">Wind energy outlook</title><author><persName><forename>A</forename><surname>Smith</surname></persName></author></analytic><monogr><imprint><date type="published" when="2019-01-01"/></imprint></monogr><idno type="DOI">10.1234/ABC</idno><note type="raw_reference">Smith A. Wind energy outlook. 2019.</note></biblStruct>
<biblStruct xml:id="b1"><monogr><title level="m">A book</title></monogr></biblStruct>
</listBibl></back></TEI>`;

test("TEI references skip the header biblStruct and keep DOI, year, surname", () => {
  const refs = parseTeiRefs(TEI);
  assert.equal(refs.length, 2);
  assert.deepEqual([refs[0].key, refs[0].doi, refs[0].year, refs[0].surnames], ["b0", "10.1234/abc", 2019, ["Smith"]]);
  assert.equal(refs[1].title, "A book");
});

test("TEI contexts: sentence, previous sentence, one per target", () => {
  const ctx = parseTeiContexts(TEI);
  assert.deepEqual(ctx.map((c) => c.key), ["b0", "b1", "b2"]);
  assert.match(ctx[0].sentence, /^Wind grows/);
  assert.match(ctx[0].previous, /^First sentence/);
});

test("sentences do not break after et al. / Fig.", () => {
  assert.deepEqual(splitSentences("Smith et al. showed it in Fig. 3. Then more."), ["Smith et al. showed it in Fig. 3.", "Then more."]);
});

test("JATS references (label, DOI link) and self-closing bibr xrefs", () => {
  const xml = `<article><body><p>Wind <xref ref-type="bibr" rid="bib1.bibx1 bib1.bibx2" id="p.1"/>. Next sentence.</p></body><back><ref-list><ref id="bib1.bibx1"><label>Abdeljawad et al.(2020)</label><mixed-citation>Abdeljawad, T.: Title, <ext-link xlink:href="https://doi.org/10.1016/j.aej.2020.03.004">10.1016/j.aej.2020.03.004</ext-link>, 2020.</mixed-citation></ref><ref id="bib1.bibx2"><label>X (2001)</label><mixed-citation>X: y.</mixed-citation></ref></ref-list></back></article>`;
  const refs = parseJatsRefs(xml);
  assert.equal(refs[0].doi, "10.1016/j.aej.2020.03.004");
  assert.equal(refs[0].year, 2020);
  const ctx = parseJatsContexts(xml);
  assert.deepEqual(ctx.map((c) => c.key), ["bib1.bibx1", "bib1.bibx2"]);
  assert.equal(ctx[0].sentence, "Wind .");
});

test("Elsevier cross-refs to bib ids give contexts and keep the marker text", () => {
  const xml = `<ce:bibliography><ce:bib-reference id="b28"><ce:label>x</ce:label></ce:bib-reference></ce:bibliography><ce:para>Adapted from <ce:cross-ref refid="b28">Ransley et al. (2022)</ce:cross-ref> and <ce:cross-ref refid="fig3">Fig. 3</ce:cross-ref>. Another one.</ce:para>`;
  const ctx = parseElsevierContexts(xml);
  assert.equal(ctx.length, 1);
  assert.equal(ctx[0].key, "b28");
  assert.match(ctx[0].sentence, /Ransley et al. \(2022\)/);
});

test("matchEntries: DOI beats title beats author-year, one-to-one", () => {
  const gold = [
    { key: "b0", position: 0, doi: "10.1234/abc", surnames: ["Smith"], year: 2019, raw: "" },
    { key: "b1", position: 1, title: "Identification of nonlinear normal modes", surnames: ["Lee"], year: 2020, raw: "" },
    { key: "b2", position: 2, surnames: ["Garcia"], year: 2015, raw: "" },
  ];
  const entries = ["Smith A. Something. doi:10.1234/abc", "Lee K. Identification of nonlinear normal modes. J 2020", "Garcia M. (2015) A thing", "Unrelated 1999"];
  const m = matchEntries(entries, gold);
  assert.deepEqual([...m].map(([i, v]) => [i, v.key, v.how]), [[0, "b0", "doi"], [1, "b1", "title"], [2, "b2", "author-year"]]);
});

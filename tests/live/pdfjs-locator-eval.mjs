// Read-only measurement: does the pdfjs page-text reader (pdfjs-page-text-nfkc-whitespace@1) judge a locator
// like Poppler (poppler-page-text-nfkc-whitespace@1)? Not part of `pnpm test`, not product code.
//   pnpm -r build && node tests/live/pdfjs-locator-eval.mjs [--pdfs /tmp/oxide-pdfs] [--quotes 20] [--seed 1] [--out /tmp/pdfjs-locator-eval]
// Per page: the word agreement of the two normalised texts. Per paper: 20 quotes of 8-20 words sampled (seeded)
// from one reader's page text, away from the first and last 3 lines of the page, and looked for on the same page in
// the other reader's text; both directions. Then checkPdfLocator through readPdf / readPdfWithPdfjs (the real path).
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const repo = join(new URL(".", import.meta.url).pathname, "../..");
const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
const pdfDir = arg("--pdfs", "/tmp/oxide-pdfs");
const perPaper = Number(arg("--quotes", "20"));
const seed = Number(arg("--seed", "1"));
const outDir = arg("--out", "/tmp/pdfjs-locator-eval");
mkdirSync(outDir, { recursive: true });
const harness = await import(pathToFileURL(join(repo, "packages/harness/dist/index.js")).href);
const { readPdf, readPdfPages, readPdfWithPdfjs, checkPdfLocator, LOCATOR_PROCEDURES } = harness;
const { pdfPagesText } = await import(pathToFileURL(join(repo, "packages/harness/dist/pdf.js")).href);
const { readFileSync } = await import("node:fs");

const norm = (t) => t.normalize("NFKC").replace(/\s+/gu, " ").trim();
const words = (t) => (norm(t).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length >= 4);
const pct = (a, b) => (b === 0 ? "n/a" : `${((100 * a) / b).toFixed(2)}%`);

function rng(s) {
  let a = s >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Quotes of 8-20 words from the page texts, in lines 3..n-3 of the page, spread across the pages. */
const proseWord = /^["“(]?\p{L}[\p{L}'’-]*[.,;:)"”]?$/u;
/** A window of running prose: at least 90% of its words are plain words, as a claim quotes, not axis ticks or table cells. */
const prose = (w) => w.filter((x) => proseWord.test(x)).length >= 0.9 * w.length;
function sample(pages, count, random, onlyProse, oneLine = false) {
  const candidates = [];
  for (const p of pages) {
    const lines = p.text.split("\n").map((l) => l.trim()).filter(Boolean);
    const body = lines.slice(3, Math.max(3, lines.length - 3));
    // One line: a quote that never crosses a line break, so line order and column interleaving cannot matter.
    const texts = oneLine ? body.map(norm) : [norm(body.join(" "))];
    for (const t of texts) {
      const w = t.split(" ").filter(Boolean);
      if (w.length >= 8) candidates.push({ page: p.page, w });
    }
  }
  const quotes = [];
  for (let i = 0; i < count && candidates.length; i++) {
    const c = candidates[Math.floor(random() * candidates.length)];
    const len = Math.min(c.w.length, 8 + Math.floor(random() * 13));
    let window;
    for (let attempt = 0; attempt < (onlyProse ? 60 : 1); attempt++) {
      const at = Math.floor(random() * Math.max(1, c.w.length - len + 1));
      window = c.w.slice(at, at + len);
      if (!onlyProse || prose(window)) break;
      window = undefined;
    }
    if (window) quotes.push({ page: c.page, text: window.join(" ") });
  }
  return quotes;
}

const dashes = /[‐-―−­]/gu;
/** Why `quote` is not in `page`: the first normalisation that makes it match, else where its words are. */
function reason(quote, pageText, pages) {
  const q = norm(quote.text);
  const t = norm(pageText);
  if (norm(q.replace(dashes, "-")) && t.replace(dashes, "-").includes(q.replace(dashes, "-"))) return "hyphen/dash variants";
  const dehyph = (s) => s.replace(dashes, "-").replace(/(\p{L})- (\p{L})/gu, "$1$2").replace(/(\p{L})-(\p{L})/gu, "$1$2");
  if (dehyph(t).includes(dehyph(q))) return "hyphenation";
  const nospace = (s) => s.replace(/\s+/gu, "");
  if (nospace(t).includes(nospace(q))) return "spacing";
  const alnum = (s) => s.replace(/[^\p{L}\p{N}]+/gu, "");
  if (alnum(t).includes(alnum(q))) return "math symbols / punctuation";
  if (pages.some((p) => p.page !== quote.page && norm(p.text).includes(q))) return "other page";
  const set = new Set(norm(pageText).split(" "));
  const qw = q.split(" ");
  const share = qw.filter((w) => set.has(w)).length / qw.length;
  return share >= 0.8 ? `word order / column order (${Math.round(share * 100)}% of the words are on the page)` : `text differs (${Math.round(share * 100)}% of the words are on the page)`;
}

const files = readdirSync(pdfDir).filter((f) => f.endsWith(".pdf")).sort();
const tally = () => ({ n: 0, pass: 0 });
const directions = ["poppler -layout → pdfjs", "pdfjs → poppler -layout", "poppler reading order → pdfjs", "pdfjs → poppler reading order"];
const direction = Object.fromEntries(directions.flatMap((d) => [[`${d} (any text)`, tally()], [`${d} (prose)`, tally()], [`${d} (one line)`, tally()]]));
const kinds = {};
const failures = [];
const rows = [];
const words_ = { p2j: [0, 0], j2p: [0, 0] };
const pages_ = { total: 0, pagesAgreeing: 0, countDiff: [], emptyJsOnly: [], emptyPopplerOnly: [], bothEmpty: 0 };
const decisions = [];
const time = { poppler: 0, pdfjs: 0 };

for (const [index, file] of files.entries()) {
  const bytes = readFileSync(join(pdfDir, file));
  const t0 = Date.now();
  const pop = await readPdf({ workspace: pdfDir, pdfPath: file, pages: [1] }).catch((e) => ({ error: e.message }));
  time.poppler += Date.now() - t0;
  const t1 = Date.now();
  const js = await readPdfPages(bytes).catch((e) => ({ error: e.message }));
  time.pdfjs += Date.now() - t1;
  if (pop.error || js.error) {
    rows.push({ file, error: `poppler: ${pop.error ?? "ok"}; pdfjs: ${js.error ?? "ok"}` });
    continue;
  }
  const reading = (await pdfPagesText(bytes)).pages;
  if (pop.pageCount !== js.pageCount) pages_.countDiff.push(`${file}: poppler ${pop.pageCount}, pdfjs ${js.pageCount}`);
  const shared = Math.min(pop.pageCount, js.pageCount);
  const w = { p2j: [0, 0], j2p: [0, 0] };
  for (let i = 0; i < shared; i++) {
    const a = pop.pages[i].text;
    const b = js.pages[i].text;
    pages_.total++;
    const [ea, eb] = [norm(a) === "", norm(b) === ""];
    if (ea && eb) pages_.bothEmpty++;
    else if (eb) pages_.emptyJsOnly.push(`${file} p${i + 1}`);
    else if (ea) pages_.emptyPopplerOnly.push(`${file} p${i + 1}`);
    const sa = new Set(words(a));
    const sb = new Set(words(b));
    for (const x of sa) { w.p2j[1]++; if (sb.has(x)) w.p2j[0]++; }
    for (const x of sb) { w.j2p[1]++; if (sa.has(x)) w.j2p[0]++; }
  }
  for (const k of ["p2j", "j2p"]) { words_[k][0] += w[k][0]; words_[k][1] += w[k][1]; }

  const tests = [
    ["poppler -layout → pdfjs", pop.pages, js.pages],
    ["pdfjs → poppler -layout", js.pages, pop.pages],
    ["poppler reading order → pdfjs", reading, js.pages],
    ["pdfjs → poppler reading order", js.pages, reading],
  ];
  const row = { file, pages: `${pop.pageCount}/${js.pageCount}`, words: `${pct(...w.p2j)} / ${pct(...w.j2p)}` };
  for (const [direct, from, to] of tests)
   for (const stratum of ["any text", "prose", "one line"]) {
    const label = `${direct} (${stratum})`;
    const quotes = sample(from, perPaper, rng(seed * 100003 + index * 31 + label.length), stratum !== "any text", stratum === "one line");
    let pass = 0;
    for (const q of quotes) {
      const target = to.find((p) => p.page === q.page);
      if (target && norm(target.text).includes(norm(q.text))) pass++;
      else {
        const why = target ? reason(q, target.text, to) : "page missing";
        const key = `${label}: ${why.replace(/ \(.*\)/, "")}`;
        kinds[key] = (kinds[key] ?? 0) + 1;
        failures.push(`${file} p${q.page} [${label}] ${why}\n    "${q.text}"`);
      }
    }
    direction[label].n += quotes.length;
    direction[label].pass += pass;
    row[label] = `${pass}/${quotes.length}`;
  }
  rows.push(row);

  // The real path: the same locator judged with each reader.
  const lines = pop.pages.map((p) => ({ page: p.page, line: p.text.split("\n").map((l) => norm(l)).filter((l) => l.split(" ").length >= 8)[3] })).filter((x) => x.line);
  const found = lines.find((x) => norm(js.pages[x.page - 1]?.text ?? "").includes(x.line));
  if (found) {
    const other = (found.page % shared) + 1;
    const cases = [["on its page", found.page, found.line], ["on another page", other, found.line], ["fabricated", found.page, "The quick brown fox jumped over the lazy dog twice"]];
    for (const [label, page, exact] of cases) {
      const locator = (assetId) => ({ assetId, selectors: [{ type: "FragmentSelector", conformsTo: "http://tools.ietf.org/rfc/rfc3778", value: `page=${page}` }, { type: "TextQuoteSelector", exact }] });
      const viaPoppler = checkPdfLocator(locator(pop.assetId), await readPdf({ workspace: pdfDir, pdfPath: file, pages: [page] }));
      const viaPdfjs = checkPdfLocator(locator(js.assetId), await readPdfWithPdfjs({ workspace: pdfDir, pdfPath: file, pages: [page] }));
      decisions.push({ file, label, poppler: viaPoppler.outcome, pdfjs: viaPdfjs.outcome, agree: viaPoppler.outcome === viaPdfjs.outcome && viaPoppler.reason === viaPdfjs.reason });
    }
  }
  console.error(`${file} done`);
}

const out = [];
out.push(`procedures: ${JSON.stringify(LOCATOR_PROCEDURES)}`);
out.push(`papers: ${files.length}  seed: ${seed}  quotes per paper per direction: ${perPaper}`);
out.push(`read time (all papers): poppler ${time.poppler} ms (pdfinfo + pdftotext per page, -layout), pdfjs ${time.pdfjs} ms`);
out.push("\nPER PAPER  (pages poppler/pdfjs; word agreement poppler→pdfjs / pdfjs→poppler; quotes found)");
for (const r of rows) out.push(r.error ? `${r.file}  ERROR ${r.error}` : `${r.file}  pages ${r.pages}  words ${r.words}  ` + Object.keys(direction).map((k) => `${k} ${r[k]}`).join("  "));
out.push("\nWORDS (distinct words of length >= 4 per page, NFKC, lower case, letters and digits only; pages compared up to the shared count)");
out.push(`  share of poppler words found in pdfjs: ${pct(...words_.p2j)} (${words_.p2j[0]}/${words_.p2j[1]})`);
out.push(`  share of pdfjs words found in poppler: ${pct(...words_.j2p)} (${words_.j2p[0]}/${words_.j2p[1]})`);
out.push(`PAGES  compared ${pages_.total}; both empty ${pages_.bothEmpty}; empty in pdfjs only ${pages_.emptyJsOnly.length}; empty in poppler only ${pages_.emptyPopplerOnly.length}`);
for (const l of [...pages_.emptyJsOnly.map((x) => `  empty in pdfjs only: ${x}`), ...pages_.emptyPopplerOnly.map((x) => `  empty in poppler only: ${x}`), ...pages_.countDiff.map((x) => `  page count differs: ${x}`)]) out.push(l);
out.push(`  papers with different page counts: ${pages_.countDiff.length}`);
out.push("\nQUOTES (found on the same page, NFKC + whitespace collapsed)");
for (const [k, v] of Object.entries(direction)) out.push(`  ${k}: ${v.pass}/${v.n} = ${pct(v.pass, v.n)}`);
out.push("\nFAILURE KINDS");
for (const [k, v] of Object.entries(kinds).sort()) out.push(`  ${v}  ${k}`);
out.push("\nCHECK DECISIONS through checkPdfLocator (both readers; outcome and reason must be equal)");
for (const d of decisions) out.push(`  ${d.file} ${d.label}: poppler ${d.poppler}, pdfjs ${d.pdfjs} ${d.agree ? "" : "  <-- DISAGREE"}`);
out.push(`  agreeing ${decisions.filter((d) => d.agree).length}/${decisions.length}`);
const summary = out.join("\n");
writeFileSync(join(outDir, "summary.txt"), summary);
writeFileSync(join(outDir, "failures.txt"), failures.join("\n"));
console.log(summary);
console.log(`\nEVERY FAILING QUOTE (${failures.length})\n${failures.join("\n")}`);

// Measures the search of a library with public questions (LitQA2, of LAB-Bench: CC BY-SA 4.0). Each question can only be answered
// with one paper, and says which sentence of it. The papers that PubMed Central gives away go in one library, and the search the
// agent uses is asked the question as it is written, with no model that writes. What was found is in docs/measurements/.
//
//   node scripts/measure-search.mjs fetch <folder>              the questions and the papers, about 600 MB
//   node scripts/measure-search.mjs library <folder>            the library and its index by words
//   node scripts/measure-search.mjs vectors <folder>            the index by meaning, with the model of KINQUIRIA_EMBEDDINGS_DIR
//   node scripts/measure-search.mjs score <folder> [details]    the numbers; `details` writes what happened to each question
//
// The authors ask that the questions are not published in plain text, so that no model learns them: they stay in the folder.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  configuredEmbedder,
  embedLibraryIndex,
  retrieveFromLibraryIndexed,
  syncProject,
} from "@kinquiria/harness";
import { createWorkbenchServer } from "../dist/index.js";

const [mode, given, details] = process.argv.slice(2);
if (given === undefined) throw new Error("say what to do and in which folder");
const folder = resolve(given);
const at = (...names) => join(folder, ...names);
const read = (name) => JSON.parse(readFileSync(at(name), "utf8"));
const project = at("project");
const libraryRoot = ".kinquiria/library";
const library = { workspace: project, libraryRoot: join(project, libraryRoot) };
const index = { indexPath: at("index.sqlite") };

const models = process.env.KINQUIRIA_EMBEDDINGS_DIR;
const embedder = models ? configuredEmbedder({ dir: models, looked: [] }) : undefined;

const get = async (url) => {
  for (let turn = 1; ; turn++) {
    const answer = await fetch(url, { signal: AbortSignal.timeout(120_000) }).catch(() => undefined);
    if (answer?.ok) return answer;
    if (turn === 3) throw new Error(`${url}: ${answer?.status ?? "no answer"}`);
    await new Promise((done) => setTimeout(done, 2000 * turn));
  }
};

async function fetchAll() {
  mkdirSync(at("pdf"), { recursive: true });
  const questions = [];
  for (const offset of [0, 100]) {
    const { rows } = await (
      await get(
        `https://datasets-server.huggingface.co/rows?dataset=futurehouse%2Flab-bench&config=LitQA2&split=train&offset=${offset}&length=100`,
      )
    ).json();
    for (const { row } of rows)
      questions.push({
        id: row.id,
        question: row.question,
        passage: row["key-passage"] ?? "",
        papers: row.sources.map((url) => url.split("doi.org/").at(-1).trim()),
      });
  }
  writeFileSync(at("questions.json"), JSON.stringify(questions, null, 1));
  const found = new Map();
  const store = "https://pmc-oa-opendata.s3.amazonaws.com";
  const one = async (doi) => {
    const search = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&query=${encodeURIComponent(`DOI:"${doi}"`)}`;
    const paper = (await (await get(search)).json()).resultList.result.find(
      (one) => one.pmcid !== undefined && one.isOpenAccess === "Y",
    );
    if (paper === undefined) return;
    const list = await (await get(`${store}/?list-type=2&prefix=${paper.pmcid}.`)).text();
    const versions = [...list.matchAll(/<Key>(PMC\d+\.(\d+))\/\1\.pdf<\/Key>.*?<Size>(\d+)</g)];
    const last = versions.sort((a, b) => Number(a[2]) - Number(b[2])).at(-1);
    if (last === undefined || Number(last[3]) > 40e6) return;
    const file = at("pdf", `${paper.pmcid}.pdf`);
    if (!existsSync(file))
      writeFileSync(
        file,
        Buffer.from(await (await get(`${store}/${last[1]}/${last[1]}.pdf`)).arrayBuffer()),
      );
    found.set(doi, { pmc: paper.pmcid, title: paper.title, year: paper.pubYear });
  };
  const wanted = [...new Set(questions.flatMap(({ papers }) => papers))].sort();
  const waiting = [...wanted];
  // Four at a time: it is fast enough, and little for who gives them away.
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let doi = waiting.shift(); doi !== undefined; doi = waiting.shift()) await one(doi);
    }),
  );
  const papers = Object.fromEntries(
    wanted.flatMap((doi) => (found.has(doi) ? [[doi, found.get(doi)]] : [])),
  );
  writeFileSync(at("papers.json"), JSON.stringify(papers, null, 1));
  console.log(`${questions.length} questions, ${Object.keys(papers).length} papers`);
}

async function makeLibrary() {
  mkdirSync(project, { recursive: true });
  syncProject({ workspace: project, registry: at("libraries.json") });
  const server = createWorkbenchServer({
    projectDir: project,
    registry: at("libraries.json"),
    credentialsPath: at("credentials.json"),
    env: {},
  });
  let id = 0;
  const call = async (method, params) => {
    const answer = await server.handle({ id: `r${++id}`, method, params });
    if (!answer.ok) throw new Error(`${method}: ${JSON.stringify(answer.error)}`);
    return answer.result;
  };
  const libraryId = "litqa2";
  try {
    await call("library.create", { name: "LitQA2", id: libraryId, root: libraryRoot });
    await call("library.register", { root: libraryRoot });
    await call("library.path.save", { resolution: [libraryId] });
    const papers = Object.entries(read("papers.json"));
    const bib = papers.map(
      ([doi, { pmc, title, year }]) =>
        `@article{${pmc},\n  title = {${title.replace(/<[^>]*>|[{}\\]/g, "")}},\n  doi = {${doi}},\n  year = {${year ?? ""}}\n}\n`,
    );
    writeFileSync(at("papers.bib"), bib.join(""));
    const { documentIds } = await call("library.importFile", { path: at("papers.bib"), libraryId });
    const sources = {};
    const began = Date.now();
    for (const [n, document] of documentIds.entries()) {
      const [doi, { pmc }] = papers[n];
      const { sourceId } = await call("imports.promote", { id: document, libraryId });
      const { textStatus } = await call("library.attachFile", {
        libraryId,
        sourceId,
        path: at("pdf", `${pmc}.pdf`),
      });
      if (textStatus !== "extracted") console.log(pmc, textStatus);
      sources[doi] = sourceId;
    }
    writeFileSync(at("sources.json"), JSON.stringify(sources, null, 1));
    console.log(`${documentIds.length} papers read in ${Math.round((Date.now() - began) / 1000)} s`);
  } finally {
    await server.close?.();
  }
  await retrieveFromLibraryIndexed({ ...library, query: "index" }, { ...index, provider: null });
}

const wordsOf = (text) =>
  text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/(\p{L})- (?=\p{Ll})/gu, "$1")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
const threes = (text) => {
  const words = wordsOf(text);
  return new Set(words.slice(2).map((_, n) => words.slice(n, n + 3).join(" ")));
};
/** How much of a sentence some passages say, by threes of words. */
const said = (sentence, passages) => {
  let count = 0;
  for (const three of sentence) if (passages.some((one) => one.has(three))) count++;
  return count / sentence.size;
};
const SAID = 0.6;

async function score() {
  const sources = read("sources.json");
  const asked = read("questions.json").flatMap((one) => {
    const papers = one.papers.map((doi) => sources[doi]).filter(Boolean);
    return papers.length === one.papers.length ? [{ ...one, papers }] : [];
  });
  const db = new DatabaseSync(index.indexPath, { readOnly: true });
  const chunks = new Map(
    db
      .prepare(
        "SELECT chunk_id, source_id, text FROM chunks JOIN chunk_text ON chunk_text.rowid = chunks.id",
      )
      .all()
      .map((row) => [row.chunk_id, { source: row.source_id, threes: threes(row.text) }]),
  );
  db.close();
  for (const one of asked) {
    one.sentence = threes(one.passage);
    const own = [...chunks.values()].filter(({ source }) => one.papers.includes(source));
    // A sentence somebody wrote again in other words, or that is in a figure, is in no passage.
    one.there =
      one.sentence.size >= 3 && said(one.sentence, own.map((chunk) => chunk.threes)) >= SAID;
  }
  const quoted = asked.filter(({ there }) => there);
  console.log(
    `${Object.keys(sources).length} papers, ${chunks.size} passages, ${asked.length} questions, ${quoted.length} with their sentence in the text`,
  );
  const out = [];
  for (const [name, provider] of [["words", null], ...(embedder ? [["meaning", embedder]] : [])]) {
    const times = [];
    for (const one of asked) {
      const began = performance.now();
      const { hits } = await retrieveFromLibraryIndexed(
        { ...library, query: one.question },
        { ...index, provider },
      );
      times.push(performance.now() - began);
      const paper = hits.findIndex(({ sourceId }) => one.papers.includes(sourceId)) + 1;
      let passage = 0;
      for (let n = 1; one.there && passage === 0 && n <= hits.length; n++) {
        const seen = hits.slice(0, n).filter(({ sourceId }) => one.papers.includes(sourceId));
        if (said(one.sentence, seen.map(({ chunkId }) => chunks.get(chunkId).threes)) >= SAID)
          passage = n;
      }
      one[name] = { paper, passage };
    }
    const share = (list, kind, first) =>
      `${list.filter((one) => one[name][kind] > 0 && one[name][kind] <= first).length}/${list.length}`;
    for (const [kind, list] of [
      ["paper", asked],
      ["passage", quoted],
    ])
      console.log(
        `${name}: the ${kind} is the first ${share(list, kind, 1)}, in the first 5 ${share(list, kind, 5)}, in the answer ${share(list, kind, 15)}`,
      );
    console.log(`${name}: ${Math.round(times.sort((a, b) => a - b)[times.length >> 1])} ms a question`);
  }
  for (const { sentence: _, ...one } of asked) out.push(one);
  if (details !== undefined) writeFileSync(at("details.json"), JSON.stringify(out, null, 1));
}

if (mode === "fetch") await fetchAll();
else if (mode === "library") await makeLibrary();
else if (mode === "vectors") {
  if (embedder === undefined) throw new Error("there is no model in KINQUIRIA_EMBEDDINGS_DIR");
  const began = Date.now();
  const report = await embedLibraryIndex(library, embedder, index);
  console.log(JSON.stringify(report), `${Math.round((Date.now() - began) / 1000)} s`);
} else if (mode === "score") await score();
else throw new Error(`there is no "${mode}"`);
process.exit(0);

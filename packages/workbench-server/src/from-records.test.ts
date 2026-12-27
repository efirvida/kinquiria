/** The methods of a manuscript from the records: what is said, what is left out, and where it goes in. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { joinDocument } from "@kinquiria/formats";
import { listProposals, type RunRecord, recordRun } from "@kinquiria/harness";
import type { EnvironmentSummary } from "./environments.js";
import { MANUSCRIPT } from "./fixture.js";
import { analysisBlocks, methodsSection, programBlocks, searchBlocks } from "./from-records.js";
import { recordsWords } from "./records-words.js";
import { errorOf, withHarness } from "./test-support.js";

const words = recordsWords("en-US");
const day = (at: string) => at.slice(0, 10);
const run = (
  ts: string,
  query: string,
  more: Partial<RunRecord> = {},
  coverage: RunRecord["queries"][number]["coverage"] = [
    { provider: "openalex", status: "ok", returned: 200, total: 1214 },
    { provider: "crossref", status: "error" },
  ],
): RunRecord => ({
  id: `R-${ts}`,
  ts,
  origin: "person",
  queries: [{ query, providers: ["openalex", "crossref"], coverage, keys: ["a", "b"] }],
  keys: ["a", "b"],
  hits: 2,
  ...more,
});
const said = (runs: readonly RunRecord[], inReviews: readonly string[] = []) =>
  searchBlocks(runs, {
    words,
    day,
    inReviews: new Set(inReviews),
    followed: 0,
    added: (key) => key === "a",
  });

test("a search is told with the sources that answered; one made again is told once, as it was the last time", () => {
  assert.deepEqual(
    said(
      [
        run("2026-12-09", "spectrum loading", { origin: "agent", model: "claude-x" }),
        run("2026-12-01", '"bonded joints"'),
        run("2026-12-03", '"bonded joints"'),
        run("2026-12-04", "of a review"),
        run("2026-12-05", "nobody answered", {}, [{ provider: "openalex", status: "error" }]),
      ],
      ["R-2026-12-04"],
    ),
    [
      { text: words.searched("2026-12-03", "2026-12-09") },
      {
        items: [
          "“bonded joints”: OpenAlex (200 of 1214), 2026-12-03",
          "spectrum loading: OpenAlex (200 of 1214), 2026-12-09",
        ],
      },
      { text: "A language model wrote the words of 1 of the 2 searches (claude-x)." },
      { text: "1 of the works found was added to the library." },
    ],
  );
  assert.deepEqual(said([]), []);
  const many = said(Array.from({ length: 15 }, (_, i) => run(`2026-12-${10 + i}`, `q${i}`)));
  assert.equal(many[1]?.items?.length, 13);
  assert.equal(many[1]?.items?.at(-1), "and 3 more searches");
  // One that gave a work to the library is told, also when it is not among the first.
  const last = said([
    ...Array.from({ length: 13 }, (_, i) => {
      const one = run(`2026-12-${10 + i}`, `q${i}`);
      return { ...one, queries: one.queries.map((query) => ({ ...query, keys: ["b"] })) };
    }),
    run("2026-12-30", "the one that gave"),
  ]);
  assert.match(last[1]?.items?.at(-2) ?? "", /^the one that gave/);
});

test("an analysis is told with the data it read and what it gave, and a check only when it reached its end", async () => {
  const result = { id: "R-1", title: "Life", path: "x", type: "table", keptAt: "k" } as const;
  const analyses = [{ path: "fit.py", state: "waiting", results: [result] }] as const;
  const left = { older: 0, others: 0 };
  const options = {
    words,
    day,
    files: async () =>
      [
        { path: "fit.py", role: "read" },
        { path: "data/b.csv", role: "read" },
        { path: "data/a.csv", role: "read" },
        { path: "out.csv", role: "written" },
      ] as const,
    isOriginal: (path: string) => path === "data/a.csv",
  };
  const lines = async (state: "done" | "stopped") =>
    analysisBlocks(
      {
        analyses: [...analyses],
        left,
        last: {
          at: "2026-12-20",
          state,
          analyses: [
            {
              path: "fit.py",
              state: "ok",
              results: [
                { ...result, outcome: "same" },
                { ...result, outcome: "different" },
              ],
            },
          ],
        },
      } as never,
      options,
    );
  const first = [
    { text: "The results come from these analyses:" },
    { items: ["fit.py, which reads data/b.csv and data/a.csv: “Life”"] },
    { text: "data/a.csv is kept as it came." },
  ];
  assert.deepEqual(await lines("stopped"), first);
  assert.deepEqual(await lines("done"), [
    ...first,
    {
      text: "The analyses were run again from the beginning on 2026-12-20, and 1 of 2 results came out the same. 1 came out different.",
    },
  ]);
  assert.deepEqual(await analysisBlocks({ analyses: [], left }, options), []);
});

test("the programs are those that were asked for, with the version there is", () => {
  const environment = {
    name: "default",
    ready: true,
    isDefault: true,
    requested: ["ipykernel", "numpy>=2", "SciPy"],
    kernels: [],
    jupyterLab: false,
    pythonVersion: "3.12.11",
  } as EnvironmentSummary;
  const packages = [
    { name: "ipykernel", version: "7" },
    { name: "libblas", version: "3" },
    { name: "numpy", version: "2.3.5" },
    { name: "scipy", version: "1.16.3" },
  ];
  assert.match(
    programBlocks(environment, packages, words)[0]?.text ?? "",
    /^The analyses run with Python 3\.12\.11, numpy 2\.3\.5 and scipy 1\.16\.3\./,
  );
});

test("the section of the methods is found by its name in both languages, and it ends before the references", () => {
  const of = (text: string) => {
    const document = joinDocument("a.tex", new Map([["a.tex", text]]));
    const found = methodsSection(document);
    return found && document.text.slice(found.at, found.to).trim();
  };
  const paper = (title: string) =>
    `\\begin{document}\n\\section{Intro}\nx\n\\section{${title}}\ny\n\\bibliography{refs}\n\\end{document}\n`;
  for (const title of [
    "Methods",
    "Materials and methods",
    "Methodology",
    "Materiales y métodos",
    "Metodología",
  ])
    assert.equal(of(paper(title)), `\\section{${title}}\ny`);
  for (const title of ["Results", "Why methods fail"]) assert.equal(of(paper(title)), undefined);
});

test("the parts a person chose go in as one suggestion, in the file that has the methods", () =>
  withHarness(async (h) => {
    const { projectDir } = h.fixture;
    const at = (path: string) => join(projectDir, path);
    assert.deepEqual((await h.call("manuscript.records", { path: MANUSCRIPT })).parts, []);
    recordRun(projectDir, {
      ts: "2026-12-03T12:00:00Z",
      origin: "person",
      queries: [
        {
          query: "bonded_joints & fatigue",
          providers: ["openalex"],
          coverage: [{ provider: "openalex", status: "ok", returned: 86, total: 86 }],
          works: [],
        },
      ],
    });
    const folder = MANUSCRIPT.replace(/[^/]*$/, "");
    writeFileSync(at(`${folder}how.tex`), "\\section{Métodos}\nLo que se midió.\n");
    writeFileSync(
      at(MANUSCRIPT),
      "\\documentclass{article}\n\\usepackage[spanish]{babel}\n\\begin{document}\n\\input{how}\n\\bibliography{refs}\n\\end{document}\n",
    );
    const { parts, section } = await h.call("manuscript.records", { path: MANUSCRIPT });
    assert.equal(section, "Métodos");
    assert.deepEqual(
      parts.map(({ id, title }) => [id, title]),
      [["search", "Búsqueda bibliográfica"]],
    );
    const put = () => h.call("manuscript.records.put", { path: MANUSCRIPT, parts: ["search"] });
    const suggested = ({ proposalId }: { proposalId: string }) =>
      listProposals({
        workspace: projectDir,
        proposalsRoot: h.fixture.proposalsRoot,
      }).proposals.find(({ proposal }) => proposal.id === proposalId)?.proposal.change;
    const path = `${folder}how.tex`;
    const first = await put();
    assert.equal(first.path, path);
    const change = suggested(first);
    assert.ok(change?.type === "replace");
    assert.equal(change.quote, "Lo que se midió.");
    assert.match(
      change.replacement,
      /^Lo que se midió\.\n\n\\subsection\{Búsqueda bibliográfica\}\n\nLa bibliografía se buscó el 3 de diciembre de 2026\.[\s\S]*bonded\\_joints \\& fatigue: OpenAlex \(86 de 86\)/,
    );
    assert.equal(readFileSync(at(path), "utf8"), "\\section{Métodos}\nLo que se midió.\n");
    const none = await h.raw("manuscript.records.put", { path: MANUSCRIPT, parts: ["programs"] });
    assert.equal(errorOf(none).message, "nothing of this is in the records now");
    // Without a section of methods, one is made before the references.
    writeFileSync(
      at(MANUSCRIPT),
      "\\documentclass{article}\n\\begin{document}\nText.\n\\bibliography{refs}\n\\end{document}\n",
    );
    const after = suggested(await put());
    assert.ok(after?.type === "replace");
    assert.match(
      after.replacement,
      /^\\section\{Methods\}\n\n\\subsection\{Literature search\}[\s\S]*\\bibliography\{refs\}$/,
    );
  }));

test("slides are begun with a free name beside the manuscript, from all its files, and nothing is written", () =>
  withHarness(async (h) => {
    const { projectDir } = h.fixture;
    const folder = MANUSCRIPT.replace(/[^/]*$/, "");
    const at = (name: string) => join(projectDir, `${folder}${name}`);
    mkdirSync(at("kq-generated"), { recursive: true });
    writeFileSync(at("kq-generated/references.tex"), "\\providecommand\\kqvalue[1]{generated}\n");
    writeFileSync(at("found.tex"), "\\section{Results}\nThe mean was \\kqvalue{C-1/mean}.\n");
    writeFileSync(
      join(projectDir, MANUSCRIPT),
      "\\documentclass{article}\n\\input{kq-generated/references}\n\\begin{document}\n\\input{found}\n\\end{document}\n",
    );
    const talk = (kind: "slides" | "poster") =>
      h.call("manuscript.talk", { path: MANUSCRIPT, kind });
    const { path, text, ...counts } = await talk("slides");
    const stem = MANUSCRIPT.replace(/\.tex$/, "");
    assert.equal(path, `${stem}-slides.tex`);
    assert.deepEqual(counts, { sections: 1, figures: 0, tables: 0, results: 1 });
    assert.match(text, /\\input\{kq-generated\/references\}/);
    assert.doesNotMatch(text, /generated\}/);
    assert.match(text, /\\item The mean was \\kqvalue\{C-1\/mean\}\./);
    assert.equal(existsSync(join(projectDir, path)), false);
    writeFileSync(join(projectDir, path), text);
    assert.equal((await talk("slides")).path, `${stem}-slides-2.tex`);
    assert.equal((await talk("poster")).path, `${stem}-poster.tex`);
    writeFileSync(
      join(projectDir, MANUSCRIPT),
      "\\documentclass{article}\n\\begin{document}\nHi.\n\\end{document}\n",
    );
    assert.equal(
      errorOf(await h.raw("manuscript.talk", { path: MANUSCRIPT, kind: "slides" })).message,
      "this manuscript has no section with text, a figure or a table",
    );
  }));

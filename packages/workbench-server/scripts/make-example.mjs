// Builds `workbench-app/example/`, the project a person can open to look around (ADR-0102), from the files a person would bring: data, code,
// a manuscript and four open articles. Everything the application keeps is written by the application itself, as "example" and
// not as whoever runs this. Run it again when a format changes:
//
//   node scripts/make-example.mjs [<folder with the files>]     (default: the example there is now)
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { layoutPath } from "@kinquiria/core";
import { asPerson } from "@kinquiria/core/person";
import { syncProject } from "@kinquiria/harness";
import { createWorkbenchServer } from "../dist/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const target = join(here, "..", "..", "workbench-app", "example");
const from = resolve(process.argv[2] ?? target);
const passages = JSON.parse(readFileSync(join(here, "example-passages.json"), "utf8"));
const NAME = "Metabolic scaling";
const HOME = mkdtempSync(join(tmpdir(), "example-"));
const project = join(HOME, NAME);

/** The articles, by what is in them: in the library of the example a file has no name. */
const ARTICLES = {
  gavrilov2022: passages.slopes.asset,
  hulbert2014: passages.none.asset,
  munn2013: passages.half.asset,
  savage2008: passages.small.asset,
};
const byHash = new Map();
for (const name of readdirSync(from, { recursive: true, encoding: "utf8" })) {
  const path = join(from, name);
  if (!/\.pdf$|blobs[\\/]..[\\/]/.test(name)) continue;
  byHash.set(`sha256:${createHash("sha256").update(readFileSync(path)).digest("hex")}`, path);
}

for (const name of ["data", "analysis", "notebooks", "manuscript"])
  cpSync(join(from, name), join(project, name), { recursive: true });
// Git keeps no dates, and a file newer than the run that read it counts as changed since: each gets the one that run saw.
const NOTEBOOK = "notebooks/metabolic-scaling.ipynb";
for (const cell of JSON.parse(readFileSync(join(project, NOTEBOOK), "utf8")).cells)
  for (const { path, mtime } of cell.metadata.kinquiria?.run?.files?.entries ?? [])
    utimesSync(join(project, path), new Date(mtime), new Date(mtime));
rmSync(join(project, "manuscript", "kq-generated"), { recursive: true, force: true });
syncProject({ workspace: project, registry: join(HOME, "libraries.json") });

// A clock that goes on by itself, so nothing that is kept here happened at the same moment as another.
let clock = Date.parse("2026-12-28T09:00:00Z");
const server = createWorkbenchServer({
  projectDir: project,
  registry: join(HOME, "libraries.json"),
  credentialsPath: join(HOME, "credentials.json"),
  env: {},
  now: () => new Date((clock += 1000)),
});
let id = 0;
const call = (method, params) =>
  asPerson("human:example", async () => {
    const answer = await server.handle({ id: `r${++id}`, method, params });
    if (!answer.ok) throw new Error(`${method}: ${JSON.stringify(answer.error ?? answer)}`);
    return answer.result;
  });

try {
  const { id: libraryId } = await call("library.create", {
    name: NAME,
    id: "metabolic-scaling",
    root: ".kinquiria/library",
  });
  await call("library.register", { root: ".kinquiria/library" });
  await call("library.path.save", { resolution: [libraryId] });
  // The four references, and their articles.
  const { documentIds } = await call("library.importFile", {
    path: join(project, "manuscript", "refs.bib"),
    libraryId,
  });
  const papers = join(HOME, "papers");
  mkdirSync(papers);
  const sources = {};
  const keys = [...readFileSync(join(project, "manuscript", "refs.bib"), "utf8").matchAll(/^@\w+\{(\w+),/gm)];
  for (const [n, document] of documentIds.entries()) {
    const { sourceId } = await call("imports.promote", { id: document, libraryId });
    const key = keys[n][1];
    sources[key] = sourceId;
    const file = join(papers, `${key}.pdf`);
    cpSync(byHash.get(ARTICLES[key]), file);
    const { accepted, textStatus } = await call("library.attachFile", { libraryId, sourceId, path: file });
    if (!accepted) throw new Error(`${key}: ${textStatus}`);
  }
  const mark = async (name, key, color) =>
    (
      await call("references.create", {
        from: "pdf",
        kind: "highlight",
        color,
        anchor: passages[name],
        qualifiedRef: `${libraryId}:${sources[key]}`,
      })
    );
  const none = await mark("none", "hulbert2014", "yellow");
  const half = await mark("half", "munn2013", "yellow");
  const small = await mark("small", "savage2008", "yellow");
  const slopes = await mark("slopes", "gavrilov2022", "green");
  const common = await mark("common", "gavrilov2022", "pink");

  // Two results of the notebook, kept with their file and with what the notebook had read.
  const notebook = NOTEBOOK;
  const keep = async (cellIndex, title) => {
    const { artifact } = await call("notebook.keepOutput", { path: notebook, cellIndex, output: 0 });
    const note = await call("references.create", {
      from: "notebook",
      title,
      text: "",
      tags: [],
      anchor: { notebook, cellIndex, output: 0, artifact: artifact.name },
    });
    return { ...note, file: `.kinquiria/kept-outputs/files/${artifact.file}` };
  };
  const table = await keep(2, "Scaling exponents of mammals and birds, with 95 % intervals");
  const figure = await keep(3, "Metabolic rate against body mass, mammals and birds");

  // Two accepted claims, one with a passage against it, and a draft that waits.
  const claim = async (text, scope, evidence) =>
    (await call("ledger.claim.save", { text, scope, evidence })).id;
  const first = await claim(
    "There is no single scaling exponent of basal metabolic rate that holds for all mammals and birds.",
    "Adult mammals and birds at rest, across species",
    [
      { relation: "supports", note: none.id },
      { relation: "supports", note: half.id },
      { relation: "refutes", note: common.id },
      { relation: "supports", result: figure.id },
    ],
  );
  await call("ledger.claim.accept", { id: first });
  const second = await claim(
    "Resting metabolic rate rises less steeply with body mass in birds than in mammals.",
    "Adult birds and mammals at rest, across species",
    [
      { relation: "supports", note: slopes.id },
      { relation: "supports", result: table.id },
    ],
  );
  await call("ledger.claim.accept", { id: second });
  await claim(
    "Among mammals, the smallest species scale less steeply than the largest.",
    "Adult mammals at rest, across species",
    [{ relation: "supports", note: small.id }],
  );
  const { claims } = await call("ledger.claims", {});
  const accepted = claims.filter(({ status }) => status !== "draft").map(({ id: one }) => one);
  console.log("claims", claims.map(({ id: one, status }) => `${one} ${status}`).join(", "));

  const card = (one, type, what, x, y, width, height) => ({ id: one, type, ...what, x, y, width, height });
  const link = (one, a, b, fromSide, toSide, label) => ({ id: one, fromNode: a, toNode: b, fromSide, toSide, label });
  await call("map.create", {
    path: "maps/One exponent or several.canvas",
    canvas: {
      nodes: [
        card("claim", "text", { text: `[[${accepted[0]}]]` }, 400, 190, 300, 150),
        card("none", "file", { file: none.path }, 0, 0, 290, 120),
        card("half", "file", { file: half.path }, 0, 150, 290, 160),
        card("common", "file", { file: common.path }, 810, 60, 290, 150),
        card("figure", "file", { file: figure.file }, 0, 340, 290, 230),
        card(
          "open",
          "text",
          { text: "Is it the slope that differs, or only the level of each group?" },
          810, 280, 290, 100,
        ),
      ],
      edges: [
        link("e1", "none", "claim", "right", "left", "supports"),
        link("e2", "half", "claim", "right", "left", "supports"),
        link("e3", "common", "claim", "left", "right", "speaks against"),
        link("e4", "figure", "claim", "right", "bottom", "our own data"),
        link("e5", "claim", "open", "right", "left", "still open"),
      ],
    },
  });
  // The manuscript names the figure by what it is called in this project.
  const tex = join(project, "manuscript", "paper.tex");
  writeFileSync(tex, readFileSync(tex, "utf8").replaceAll(/R-[0-9a-f]{8}/g, figure.id));
} finally {
  await server.close();
}
writeFileSync(
  join(project, "README.md"),
  `# Metabolic scaling: an example

Does metabolic rate rise with body mass to the same power in mammals and in birds? This small project answers it with open data, so that you can see how the parts of an investigation hold together. It is yours: change what you like, or delete the folder.

- **Files**: the data, a script, a notebook with its results, and the manuscript.
- **Library**: four open articles, with the sentences that matter marked in them.
- **Ledger**: two accepted claims and a draft. Each rests on a passage or on a result, and one has a passage against it.
- **Maps**: how the first claim stands.

Nothing here needs a model or the network. To run the notebook or the script again, choose an environment with pandas, scipy and matplotlib. To build the PDF again, LaTeX.

## Whose work this is

The data are a selection of AnAge, of the Human Ageing Genomic Resources (https://genomics.senescence.info), under the Creative Commons Attribution 3.0 licence. Body mass and metabolic rate were taken as they were.

The articles are open access under Creative Commons Attribution licences, and are whole and unchanged:

- Gavrilov VM, Golubeva TB, Warrack G, Bushuev AV (2022). Metabolic Scaling in Birds and Mammals. *Biology* 11, 1067. https://doi.org/10.3390/biology11071067
- Hulbert AJ (2014). A Sceptics View: “Kleiber’s Law” or the “3/4 Rule” is neither a Law nor a Rule but Rather an Empirical Approximation. *Systems* 2, 186–202. https://doi.org/10.3390/systems2020186
- Munn AJ, Dunne C, Müller DWH, Clauss M (2013). Energy In-Equivalence in Australian Marsupials. *PLoS ONE* 8, e57449. https://doi.org/10.1371/journal.pone.0057449
- Savage VM, Deeds EJ, Fontana W (2008). Sizing Up Allometric Scaling Theory. *PLoS Computational Biology* 4, e1000171. https://doi.org/10.1371/journal.pcbi.1000171

The manuscript was written to show how the application works. It has not been reviewed: do not cite it.
`,
);
// What is made again by itself does not travel.
for (const name of ["project-index.sqlite", "build", "retrieval", "history", "sessions"])
  rmSync(join(layoutPath(project, "applicationFolder"), name), { recursive: true, force: true });

// Nothing of this computer goes in it.
const personal = [];
for (const name of readdirSync(project, { recursive: true, encoding: "utf8" })) {
  const path = join(project, name);
  if (/\.pdf$|blobs/.test(name) || !existsSync(path)) continue;
  try {
    const text = readFileSync(path, "utf8");
    if (text.includes(homedir()) || text.includes(userInfo().username)) personal.push(name);
  } catch {
    // A folder.
  }
}
if (personal.length > 0) throw new Error(`these name whoever runs this: ${personal.join(", ")}`);
const old = `${target}.old`;
if (existsSync(target)) renameSync(target, old);
cpSync(project, target, { recursive: true });
rmSync(old, { recursive: true, force: true });
rmSync(HOME, { recursive: true, force: true });

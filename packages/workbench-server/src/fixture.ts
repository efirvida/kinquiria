/**
 * A deterministic project for the server tests and, later, the Library view tests. Built with
 * library and harness APIs only: no network, no GROBID, no model. Layout under `dir`:
 *
 *   user-data/libraries.json        the registry (outside the project, like the app's userData)
 *   project/project.yaml            the resolution path: thesis, then lab-shared (read-only)
 *   project/libs/thesis             12 sources; 1-4 hold a PDF with full text, 5-8 only an abstract
 *   project/libs/lab-shared         6 sources; S-0001 and S-0002 share a DOI with thesis, with a differing field
 *   project/papers                  6 PDFs and one text file for the folder import
 *   project/manuscript/main.tex     a title, three sections, one \cite (the key the thesis library gives S-0001) and \bibliography{refs}
 *   project/proposals               two agent proposals against main.tex: one stale, one fresh
 *   project/maps/fatigue.canvas     a JSON Canvas: text with wikilinks, two file nodes (one missing), a group, three edges
 *   project/.kinquiria/notes/reading-okonkwo.md  the note one file node embeds: front matter with an anchor, and a heading
 *   project/data/coupons.csv        eight coupons: id, stress, cycles
 *   project/analysis/coupons.ipynb  a Python notebook: a Markdown cell, a code cell with a stored table result, a code cell with a stored error
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { layoutPath, layoutRelative } from "@kinquiria/core";
import { proposeChange, registerPdfExtractor, writeProjectLibraryPath } from "@kinquiria/harness";
import {
  ASSET_MEDIA_TYPE,
  admitImport,
  attachFullText,
  createLibrary,
  ingestBibtex,
  loadLibraryState,
  registerLibrary,
  storeAsset,
} from "@kinquiria/library";
import { serializeNotebook } from "./ipynb.js";
import { serializeCanvas } from "./json-canvas.js";

export interface FixtureProject {
  readonly dir: string;
  readonly projectDir: string;
  readonly registry: string;
  readonly papers: string;
  readonly thesisRoot: string;
  readonly labRoot: string;
  /** Workspace-relative directory of the proposals, and of the manuscript they target. */
  readonly proposalsRoot: string;
  readonly manuscript: string;
  /** Pending proposal made against the current `main.tex`. */
  readonly freshProposalId: string;
  /** Pending proposal made before a later edit to `main.tex`: accepting it goes stale. */
  readonly staleProposalId: string;
  /** Workspace-relative JSON Canvas the Map view opens. */
  readonly map: string;
  /** Workspace-relative notebook the Notebook view opens. */
  readonly notebook: string;
}

export const MANUSCRIPT = "manuscript/main.tex";
export const PROPOSALS_ROOT = layoutRelative("proposals");
export const MAP = "maps/fatigue.canvas";
export const NOTEBOOK = "analysis/coupons.ipynb";
const COUPONS_CSV = "data/coupons.csv";
const COUPONS = `coupon,stress_max_mpa,cycles
C01,420,18500
C02,420,21200
C03,380,64300
C04,380,59800
C05,340,212000
C06,340,198000
C07,300,1000000
C08,300,0
`;
const TABLE = `  coupon  stress_max_mpa   cycles
0    C01             420    18500
1    C02             420    21200
2    C03             380    64300
3    C04             380    59800
4    C05             340   212000
5    C06             340   198000
6    C07             300  1000000
7    C08             300        0`;
const lines = (text: string) =>
  text.split("\n").map((line, i, all) => (i < all.length - 1 ? `${line}\n` : line));
const NOTEBOOK_JSON = {
  cells: [
    {
      cell_type: "markdown",
      id: "intro",
      metadata: {},
      source: lines("# Coupon fatigue\n\nLoad the eight coupons and fit the S-N line."),
    },
    {
      cell_type: "code",
      id: "load",
      metadata: {},
      execution_count: 1,
      source: lines('import pandas as pd\ncoupons = pd.read_csv("../data/coupons.csv")\ncoupons'),
      outputs: [
        {
          output_type: "execute_result",
          execution_count: 1,
          metadata: {},
          data: { "text/plain": lines(TABLE) },
        },
      ],
    },
    {
      cell_type: "code",
      id: "fit",
      metadata: {},
      execution_count: 2,
      source: lines(
        'import numpy as np\nnp.polyfit(np.log10(coupons["cycles"]), np.log10(coupons["stress_max_mpa"]), 1)',
      ),
      outputs: [
        {
          output_type: "error",
          ename: "ValueError",
          evalue: "cycles must be positive",
          traceback: ["Traceback (most recent call last):", "ValueError: cycles must be positive"],
        },
      ],
    },
  ],
  metadata: {
    kernelspec: { display_name: "Python 3", language: "python", name: "python3" },
    language_info: { name: "python" },
  },
  nbformat: 4,
  nbformat_minor: 5,
};
const READING_NOTE = layoutRelative("notes", "reading-okonkwo.md");
const READING_NOTE_MD = `---
tags: [reading]
anchor: thesis:S-0001#p3
---

# Reading notes: Okonkwo 2019

Stiffness loss accelerated once the load ratio drifted between blocks.
`;
const MAP_CANVAS = {
  nodes: [
    { id: "area", type: "group", label: "Block loading", x: -40, y: -40, width: 760, height: 460 },
    {
      id: "claimText",
      type: "text",
      text: "Mean life drops under block spectra. See [[ref:thesis:S-0001]] and [[C-004]].",
      x: 0,
      y: 0,
      width: 300,
      height: 120,
      color: "4",
    },
    { id: "note1", type: "file", file: READING_NOTE, x: 400, y: 0, width: 280, height: 160 },
    {
      id: "gone",
      type: "file",
      file: layoutRelative("notes", "test-plan-b3.md"),
      x: 400,
      y: 240,
      width: 280,
      height: 120,
    },
  ],
  edges: [
    { id: "e1", fromNode: "claimText", fromSide: "right", toNode: "note1", toSide: "left" },
    { id: "e2", fromNode: "claimText", toNode: "gone", label: "needs a test" },
    {
      id: "e3",
      fromNode: "note1",
      fromSide: "bottom",
      toNode: "gone",
      toSide: "top",
      toEnd: "none",
    },
  ],
};
const MAIN_TEX = `\\documentclass{article}
\\title{Fatigue life of bonded joints}
\\author{A. Researcher}
\\begin{document}
\\maketitle

\\section{Introduction}
Joints fail by cumulative damage \\cite{adaptive}.

\\section{Methods}
We tested 48 coupons.

\\section{Results}
The mean life was long.

\\bibliographystyle{plain}
\\bibliography{refs}
\\end{document}
`;

/** A one-page PDF with real text, built the way pdf-text.test.ts builds its own, under a large heading when it has one. */
export function fixturePdf(text: string, heading?: string): Buffer {
  const safe = (words: string) => words.replace(/[\\()]/g, " ");
  const title = heading === undefined ? "" : `BT /F1 20 Tf 50 780 Td (${safe(heading)}) Tj ET\n`;
  const content = `${title}BT /F1 12 Tf 50 720 Td (${safe(text)}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out);
}

const THESIS = [
  [
    "adaptive",
    "Adaptive mesh refinement for wave propagation",
    "Ada Lovelace",
    2019,
    "Journal of Meshes",
    "10.5555/thesis.1",
  ],
  [
    "galerkin",
    "A discontinuous Galerkin scheme for conservation laws",
    "Grace Hopper",
    2020,
    "Numerical Methods",
    "10.5555/thesis.2",
  ],
  [
    "spectral",
    "Spectral element methods on unstructured grids",
    "Alan Turing",
    2018,
    "Computational Physics",
    "10.5555/thesis.3",
  ],
  [
    "multigrid",
    "Multigrid preconditioning of stiff systems",
    "Emmy Noether",
    2021,
    "SIAM Review",
    "10.5555/thesis.4",
  ],
  [
    "errors",
    "A posteriori error estimates for elliptic problems",
    "Katherine Johnson",
    2017,
    "Numerical Analysis",
    "10.5555/thesis.5",
  ],
  [
    "krylov",
    "Krylov subspace methods in practice",
    "John von Neumann",
    2016,
    "Linear Algebra Letters",
    "10.5555/thesis.6",
  ],
  [
    "isogeometric",
    "Isogeometric analysis of thin shells",
    "Sofia Kovalevskaya",
    2022,
    "Shell Mechanics",
    "10.5555/thesis.7",
  ],
  [
    "uncertainty",
    "Uncertainty quantification with polynomial chaos",
    "Carl Gauss",
    2015,
    "Stochastic Computing",
    "10.5555/thesis.8",
  ],
  [
    "reduced",
    "Reduced order models for parametric flows",
    "Maryam Mirzakhani",
    2023,
    "Fluid Dynamics Research",
    undefined,
  ],
  [
    "fluid",
    "Immersed boundary methods for fluid structure interaction",
    "Hypatia of Alexandria",
    2014,
    "Fluid Dynamics Research",
    undefined,
  ],
  [
    "adjoint",
    "Adjoint based optimisation of turbine blades",
    "Ada Lovelace",
    2021,
    "Journal of Meshes",
    undefined,
  ],
  ["notes", "Lecture notes on finite volumes", "Grace Hopper", undefined, undefined, undefined],
] as const;

const LAB = [
  [
    "Adaptive mesh refinement for wave propagation",
    "Ada Lovelace",
    2020,
    "Journal of Meshes",
    "10.5555/thesis.1",
  ],
  [
    "A discontinuous Galerkin scheme for conservation laws",
    "Grace Hopper",
    2020,
    "Numerics Quarterly",
    "10.5555/thesis.2",
  ],
  ["Benchmarks for shared solvers", "Lab Member", 2022, "Lab Reports", undefined],
  ["Mesh generation recipes", "Lab Member", 2021, "Lab Reports", undefined],
  ["Cluster scheduling notes", "Lab Member", 2023, "Lab Reports", undefined],
  ["Reproducible runs", "Lab Member", 2024, "Lab Reports", undefined],
] as const;

const abstractOf = (title: string) =>
  `We study ${title.toLowerCase()} and report the main findings.`;

export function thesisPdf(index: number): Buffer {
  const entry = THESIS[index];
  return fixturePdf(
    `${entry?.[1] ?? "Untitled"}. Fixture full text number ${index + 1} about wave propagation and solvers.`,
  );
}

function bibtex(entries: readonly { key: string; fields: Record<string, string | undefined> }[]) {
  return entries
    .map(
      ({ key, fields }) =>
        `@article{${key},\n${Object.entries(fields)
          .filter(([, value]) => value !== undefined)
          .map(([name, value]) => `  ${name} = {${value}}`)
          .join(",\n")}\n}`,
    )
    .join("\n");
}

async function admit(root: string, source: string, ts: string) {
  const imported = ingestBibtex(source);
  const out = await admitImport({
    root,
    importId: "I-0001",
    format: "bibtex",
    adapterVersion: imported.adapterVersion,
    payloadHash: imported.payloadHash,
    inputName: "fixture.bib",
    entries: imported.entries,
    state: loadLibraryState(root),
    policy: { admitWithoutIdentifier: true },
    actor: { id: "fixture" },
    ts,
  });
  if (!out.accepted) throw new Error(`fixture import refused: ${out.problems.join("; ")}`);
}

export async function createFixtureProject(
  dir: string,
  options: { now: () => Date },
): Promise<FixtureProject> {
  const ts = options.now().toISOString();
  const projectDir = join(dir, "project");
  const registry = join(dir, "user-data", "libraries.json");
  const thesisRoot = join(projectDir, "libs", "thesis");
  const labRoot = join(projectDir, "libs", "lab-shared");
  const papers = join(projectDir, "papers");
  mkdirSync(papers, { recursive: true });

  createLibrary({ root: thesisRoot, id: "thesis", name: "Thesis", ts });
  createLibrary({ root: labRoot, id: "lab-shared", name: "Lab shared", ts });

  await admit(
    thesisRoot,
    bibtex(
      THESIS.map(([key, title, author, year, venue, doi], index) => ({
        key,
        fields: {
          title,
          author,
          year: year === undefined ? undefined : String(year),
          journal: venue,
          doi,
          // Sources 5-8 are abstract-only; 1-4 get full text below.
          abstract: index >= 4 && index < 8 ? abstractOf(title) : undefined,
          keywords: index < 4 ? "meshes, solvers" : undefined,
        },
      })),
    ),
    ts,
  );
  await admit(
    labRoot,
    bibtex(
      LAB.map(([title, author, year, venue, doi], index) => ({
        key: `lab${index + 1}`,
        fields: { title, author, year: String(year), journal: venue, doi },
      })),
    ),
    ts,
  );

  const restore = registerPdfExtractor();
  try {
    for (let index = 0; index < 4; index++) {
      const stored = storeAsset(thesisRoot, thesisPdf(index));
      const attached = await attachFullText({
        root: thesisRoot,
        sourceId: `S-${String(index + 1).padStart(4, "0")}`,
        versionKind: "publication",
        acquired: {
          byteHash: stored.byteHash,
          bytes: stored.bytes,
          mediaType: ASSET_MEDIA_TYPE.pdf,
          retrievedFrom: `papers/thesis-${index + 1}.pdf`,
          retrievedAt: ts,
        },
        actor: { id: "fixture" },
        ts,
      });
      if (!attached.accepted)
        throw new Error(`fixture attach refused: ${attached.problems.join("; ")}`);
    }
  } finally {
    restore();
  }

  registerLibrary({ registry, root: thesisRoot });
  registerLibrary({ registry, root: labRoot });
  writeProjectLibraryPath({
    projectDir,
    registry,
    resolution: ["thesis", "lab-shared"],
    policies: { "lab-shared": { read_only: true } },
  });

  // Folder to import. The first PDF is byte-identical to one the thesis already holds.
  const files: readonly [string, Buffer | string][] = [
    ["broken.pdf", "this is not a pdf"],
    ["known.pdf", thesisPdf(0)],
    ["new-a.pdf", fixturePdf("Fresh paper about sparse solvers without any identifier.")],
    [
      "new-b.pdf",
      fixturePdf("Another paper citing doi:10.5555/unresolved.1 that no lookup can resolve."),
    ],
    ["other/notes.pdf", fixturePdf("Notes from the first group.")],
    ["twin/notes.pdf", fixturePdf("Notes from the second group.")],
    ["README.txt", "not a pdf by extension"],
  ];
  for (const [path, content] of files) {
    mkdirSync(join(papers, path, ".."), { recursive: true });
    writeFileSync(join(papers, path), content);
  }

  // The manuscript, an agent proposal, a person's edit of its words that outdates it, then a second proposal.
  const main = join(projectDir, MANUSCRIPT);
  mkdirSync(join(main, ".."), { recursive: true });
  writeFileSync(main, MAIN_TEX);
  const where = { workspace: projectDir, proposalsRoot: PROPOSALS_ROOT, target: MANUSCRIPT };
  const stale = await proposeChange(
    {
      ...where,
      change: {
        type: "replace",
        quote: "was long",
        prefix: "The mean life ",
        suffix: ".",
        replacement: "rose markedly",
      },
      rationale: "The result sentence says nothing measurable.",
    },
    { now: options.now },
  );
  writeFileSync(
    main,
    MAIN_TEX.replace("48 coupons", "50 coupons").replace("was long", "was short"),
  );
  const fresh = await proposeChange(
    {
      ...where,
      change: {
        type: "replace",
        quote: "Joints fail",
        prefix: "",
        suffix: " by cumulative",
        replacement: "Bonded joints fail",
      },
      rationale: "Say which joints.",
    },
    { now: options.now },
  );

  // A map, and the note one of its file nodes embeds; the other file node points at nothing.
  mkdirSync(join(projectDir, "maps"), { recursive: true });
  mkdirSync(layoutPath(projectDir, "notes"), { recursive: true });
  writeFileSync(join(projectDir, READING_NOTE), READING_NOTE_MD);
  writeFileSync(join(projectDir, MAP), serializeCanvas(MAP_CANVAS));

  // A notebook with a stored result and a stored error, and the data it reads.
  mkdirSync(join(projectDir, "data"), { recursive: true });
  mkdirSync(join(projectDir, "analysis"), { recursive: true });
  writeFileSync(join(projectDir, COUPONS_CSV), COUPONS);
  writeFileSync(join(projectDir, NOTEBOOK), serializeNotebook(NOTEBOOK_JSON));

  return {
    dir,
    projectDir,
    registry,
    papers,
    thesisRoot,
    labRoot,
    proposalsRoot: PROPOSALS_ROOT,
    manuscript: MANUSCRIPT,
    freshProposalId: fresh.proposal.id,
    staleProposalId: stale.proposal.id,
    map: MAP,
    notebook: NOTEBOOK,
  };
}

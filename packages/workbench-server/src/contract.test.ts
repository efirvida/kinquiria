import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { formatNote, layoutRelative, type Reference } from "@kinquiria/core";
import type { AgentScript } from "@kinquiria/driver";
import {
  attachRun,
  decide as decideForReview,
  proposeInferredKeywords,
  proposeProblemInLibrary,
  publicNoteFile,
  publicNotesDir,
  readSessionConstraints,
  recordExpansion,
  recordRun,
  saveProposedWorks,
  setCell,
  suggestNoteTags,
} from "@kinquiria/harness";
import {
  hashText,
  importPdfFolder,
  ingestProviderJson,
  recordDoiMatch,
  recordRetractionCheck,
} from "@kinquiria/library";
import { installFakeLtex } from "../test-fixtures/install-fake-ltex.mjs";
import { scriptAgent } from "./agent-setup.js";
import { makeEndnote } from "./endnote-fixture.js";
import { fakeEngram } from "./fake-engram.js";
import { createFixtureProject } from "./fixture.js";
import { seedLedger } from "./ledger-test-fixture.js";
import {
  serveFakeEngramRelease,
  serveFakeLeanRelease,
  serveFakeLtexRelease,
  serveFakePixiRelease,
} from "./managed-tool-fake.js";
import { EVENTS, METHODS } from "./methods.js";
import type { Kernel } from "./notebook.js";
import { keepFile } from "./notebook-notes.js";
import { servePandoc } from "./pandoc-fake.js";
import {
  type MethodName,
  type Methods,
  PROTOCOL_VERSION,
  validateEvent,
  validateParams,
  validateResult,
} from "./protocol.js";
import { standInModels } from "./review-test-models.js";
import { scanEngine, serveScanData } from "./scan-fixture.js";
import { createWorkbenchServer } from "./server.js";
import { serveFakeRelease } from "./tectonic-fake.js";
import { errorOf, fakeEmbedding, importFolderPdfs, NOW, withHarness } from "./test-support.js";
import { serveZotero } from "./zotero-fixture.js";

// The servers read provider keys from the environment and this file; never the person's own.
process.env.KINQUIRIA_CREDENTIALS = join(tmpdir(), "wb-contract-no-credentials.json");

test("session run summaries accept only complete integer counts, and remain optional", () => {
  const session = {
    id: "s1",
    kind: "literature",
    title: "Question",
    state: "idle",
    createdAt: "2026-10-25",
  };
  const result = (run?: unknown) => ({
    sessions: [{ ...session, ...(run === undefined ? {} : { run }) }],
  });
  assert.deepEqual(validateResult("agent.sessions", result()), []);
  assert.deepEqual(
    validateResult("agent.sessions", result({ queries: 3, found: 64, screened: 31 })),
    [],
  );
  for (const run of [
    { queries: 3, found: 64 },
    { queries: "3", found: 64, screened: 31 },
    { queries: 1.5, found: 64, screened: 31 },
    { queries: 3, found: 64, screened: 31, extra: 1 },
  ])
    assert.notDeepEqual(validateResult("agent.sessions", result(run)), []);
});

/** The protocol of a systematic review, and a review taken through everything a person and the agent do to it. */
/** A mesh of one box, with a number on each of its points. */
const BOX = `# vtk DataFile Version 3.0
box
ASCII
DATASET STRUCTURED_POINTS
DIMENSIONS 2 2 2
ORIGIN 0 0 0
SPACING 1 1 1
POINT_DATA 8
SCALARS height float
LOOKUP_TABLE default
0 0 0 0 1 1 1 1
`;

const REVIEW: Methods["systematic.create"]["params"]["protocol"] = {
  question: "Does refinement help?",
  criteria: [
    { id: "I1", kind: "include", text: "About waves" },
    { id: "E1", kind: "exclude", text: "Not about waves" },
  ],
  fields: [{ id: "F1", name: "Method", kind: "choice", choices: ["adaptive", "uniform"] }],
  readers: "agent",
  search: { query: "waves", providers: ["openalex"], yearFrom: 2010 },
};
type Asked = (method: MethodName, params: unknown) => Promise<unknown>;
/** A review whose search found three works: a test has no network, so the run is recorded here. */
async function reviewWithWorks(
  exercise: Asked,
  workspace: string,
): Promise<{ id: string; keys: readonly string[] }> {
  const { id } = (await exercise("systematic.create", { name: "Waves", protocol: REVIEW })) as {
    id: string;
  };
  const works = [
    { title: "Adaptive mesh refinement", abstract: "Waves are refined.", doi: "10.5555/thesis.1" },
    { title: "Soil chemistry", abstract: "Soils were sampled." },
    { title: "Waves in plates", abstract: "Plates carry waves." },
  ].map((fields) => {
    const raw = JSON.stringify(fields);
    return {
      ...fields,
      authors: ["Ada Lovelace", "Li Wang"],
      year: "2021",
      provider: "openalex",
      entry: {
        position: 0,
        raw,
        rawHash: hashText(raw),
        fields: { title: fields.title },
        problems: [],
      },
      format: "provider-json" as const,
      adapterVersion: "test",
      payloadHash: hashText(raw),
    };
  });
  const run = recordRun(workspace, {
    ts: NOW.toISOString(),
    origin: "person",
    queries: [
      {
        query: "waves",
        providers: ["openalex"],
        coverage: [{ provider: "openalex", status: "ok", returned: 3, total: 9 }],
        works,
      },
    ],
  });
  attachRun(workspace, id, run.id);
  return { id, keys: run.keys };
}
async function systematicReview(exercise: Asked, workspace: string): Promise<void> {
  const quote = "Fixture full text number 1 about wave propagation";
  const {
    id,
    keys: [first = "", second = "", third = ""],
  } = await reviewWithWorks(exercise, workspace);
  const agent = { by: "agent", model: "test", promptVersion: "test" } as const;
  const on = (key: string, stage: "abstract" | "full" = "abstract") => ({ id, stage, key });
  await exercise("systematic.search", { id });
  await exercise("systematic.add", { id, refs: ["thesis:S-0001"], from: "references" });
  await exercise("systematic.protocol.save", { id, protocol: { ...REVIEW, question: "Does it?" } });
  for (const key of [first, second])
    decideForReview(workspace, id, "abstract", key, { outcome: "include" }, agent, NOW);
  decideForReview(
    workspace,
    id,
    "abstract",
    third,
    { outcome: "exclude", criterion: "E1", quote: "Plates carry waves.", found: true },
    agent,
    NOW,
  );
  await exercise("systematic.works", { id, stage: "abstract", show: "todo" });
  await exercise("systematic.accept", on(first));
  await exercise("systematic.reject", on(second));
  await exercise("systematic.decide", {
    ...on(second),
    outcome: "exclude",
    criterion: "E1",
    quote: "Soils were sampled.",
  });
  await exercise("systematic.decide", { ...on(third), outcome: "include" });
  // As second reader the agent reads after the person, and says otherwise.
  decideForReview(
    workspace,
    id,
    "abstract",
    third,
    { outcome: "exclude", criterion: "E1", quote: "Plates carry waves.", found: true },
    agent,
    new Date(NOW.getTime() + 1000),
  );
  await exercise("systematic.works", { id, stage: "abstract", show: "conflict" });
  await exercise("systematic.settle", { ...on(third), outcome: "exclude", reason: "Plates only." });
  await exercise("systematic.works", { id, stage: "abstract", show: "exclude" });
  setCell(
    workspace,
    id,
    first,
    "F1",
    { state: "proposed", value: "adaptive", quote, page: 1, found: true },
    agent,
    NOW,
  );
  await exercise("systematic.decide", { ...on(first, "full"), outcome: "include", quote });
  await exercise("systematic.works", { id, stage: "full", show: "include" });
  await exercise("systematic.values", { id });
  await exercise("systematic.value.set", { id, key: first, field: "F1", act: "confirm" });
  await exercise("systematic.value.set", {
    id,
    key: first,
    field: "F1",
    act: "change",
    value: "uniform",
    quote,
  });
  await exercise("systematic.value.set", { id, key: first, field: "F1", act: "none" });
  await exercise("systematic.values", { id });
  await exercise("systematic.list", {});
  await exercise("systematic.get", { id });
  await exercise("systematic.flow", { id });
  await exercise("systematic.flow.works", { id, part: "excluded", criterion: "E1" });
  await exercise("systematic.flow.works", { id, part: "included" });
  await exercise("systematic.export", { id });
  await exercise("systematic.flow.picture", { id, language: "en" });
  await exercise("systematic.report", { id, as: "latex", language: "en" });
}

const isAgent = (name: string) =>
  name.startsWith("agent.") ||
  // A note made from an answer needs a session with an answer (ADR-0029 U5).
  name === "references.create" ||
  name === "discover.ask" ||
  name === "discover.reassess" ||
  name === "discover.screenExpansion" ||
  name === "keywords.variants.ask" ||
  name === "problems.look" ||
  name === "systematic.read" ||
  name === "keywords.infer.ask" ||
  name === "keywords.groupings.ask" ||
  name === "taxonomy.themes.ask";
// What only a kernel can produce: the first test has none, the notebook test below has one.
const needsKernel = (name: string) =>
  name.startsWith("scripts.") ||
  name.startsWith("console.") ||
  name.startsWith("jobs.") ||
  name.startsWith("computers.") ||
  // connectors.test.ts calls them over programs that stand in for the real ones.
  name.startsWith("connectors.") ||
  // The files of another computer: far-folders.test.ts reads them from one that answers here.
  name.startsWith("folders.") ||
  [
    "notebook.cancel",
    "notebook.input",
    "notebook.input.request",
    "notebook.output",
    "notebook.output.clear",
    "notebook.run.done",
    // Creating an environment needs pixi and the network: environments.test.ts runs these with a fake pixi.
    "environments.create",
    "environments.restore",
    "environments.search",
    "environments.add",
    "environments.setDefault",
    "environments.packages",
    "environments.cancel",
    "environments.manifest",
    // package-suggestions.test.ts runs these with a pixi that needs no network.
    "environments.suggestion.preview",
    "environments.suggestion.accept",
    "environments.suggestion.reject",
    "notebook.kernel",
    "notebook.shutdown",
    "notebook.openLab",
    "notebook.help",
  ].includes(name);
// What only a refresh that reaches a provider writes: the contract run is offline, so citations.test.ts emits it
// with a faked provider and checks it against validateEvent.
const needsProvider = (name: string) => name === "discover.citations.changed";

type Calls = readonly (readonly [MethodName, unknown])[];

const readCalls: Calls = [
  ["app.info", {}],
  ["app.ping", {}],
  ["library.libraries", {}],
  ["project.bibliometrics", {}],
  ["project.bibliometrics.works", { limit: 5 }],
  ["project.network", { kind: "cocitation" }],
  ["project.network.vosviewer", { kind: "cocitation" }],
  ["library.bibliometrics", { libraryId: "thesis" }],
  ["library.bibliometrics.works", { libraryId: "thesis", limit: 5 }],
  ["library.network", { libraryId: "thesis", kind: "cocitation" }],
  ["library.sources", { libraryId: "thesis", filter: "mesh", offset: 0, limit: 5 }],
  ["library.source", { qualifiedRef: "thesis:S-0001" }],
  ["library.source.history", { qualifiedRef: "thesis:S-0001" }],
  ["library.source.uses", { qualifiedRef: "thesis:S-0001" }],
  ["reading.set", { qualifiedRef: "thesis:S-0001", state: "read", takeaway: "It converges" }],
  ["reading.list", {}],
  [
    "columns.save",
    { path: "data/x.csv", columns: [{ name: "cycles", what: "Cycles to failure", unit: "" }] },
  ],
  ["columns.read", { path: "data/x.csv" }],
  ["library.source.citing", { qualifiedRef: "thesis:S-0001" }],
  ["library.source.citing.read", { qualifiedRef: "thesis:S-0001" }],
  ["library.source.citation", { qualifiedRef: "thesis:S-0001" }],
  ["library.export", { refs: ["thesis:S-0001"], format: "ris" }],
  ["library.reference.find", { text: "10.5555/thesis.1" }],
  ["library.retrieve", { query: "wave" }],
  ["import.folder.preview", { folder: "papers", libraryId: "thesis" }],
  ["files.tree", { dir: "papers", includeHidden: true }],
  ["files.read", { path: "manuscript/main.tex", maxBytes: 4096 }],
  ["manuscript.list", {}],
  ["manuscript.read", { path: "manuscript/main.tex" }],
  ["manuscript.proposals", { path: "manuscript/main.tex" }],
  ["manuscript.build", { path: "manuscript/main.tex" }],
  ["manuscript.references", { type: "figure" }],
  ["manuscript.references", { type: "table" }],
  ["manuscript.references", { type: "value" }],
  ["manuscript.references", { type: "passage" }],
  ["manuscript.references", { type: "note" }],
  ["manuscript.definitions", { path: "manuscript/main.tex" }],
  ["manuscript.lacks", { path: "manuscript/main.tex" }],
  ["manuscript.outdated", { path: "manuscript/main.tex" }],
  ["manuscript.sync.forward", { path: "manuscript/main.tex", line: 1 }],
  ["manuscript.sync.inverse", { path: "manuscript/main.tex", page: 1, x: 100, y: 100 }],
  ["manuscript.structure", { path: "manuscript/main.tex" }],
  ["manuscript.toolchain", {}],
  ["map.list", {}],
  ["map.read", { path: "maps/fatigue.canvas" }],
  ["map.suggestions", { path: "maps/fatigue.canvas" }],
  ["notebook.list", {}],
  ["notebook.read", { path: "analysis/coupons.ipynb" }],
  ["notebook.complete", { path: "analysis/coupons.ipynb", source: "pri", cursor: 3 }],
  ["notebook.keepOutput", { path: "analysis/coupons.ipynb", cellIndex: 1, output: 0 }],
  ["notebook.artifacts", { path: "analysis/coupons.ipynb" }],
  [
    "references.create",
    {
      from: "notebook",
      title: "From the notebook",
      text: "words",
      tags: [],
      anchor: { notebook: "analysis/coupons.ipynb", cellIndex: 1, output: 0 },
    },
  ],
  [
    "references.create",
    {
      from: "manuscript",
      path: "manuscript/main.tex",
      anchor: { exact: "coupons", prefix: "", suffix: "", start: 0 },
      text: "Which ones?",
    },
  ],
  ["notebook.variables", { path: "analysis/coupons.ipynb" }],
  ["notebook.variable", { path: "analysis/coupons.ipynb", name: "x" }],
  ["environments.status", {}],
  ["environments.check", {}],
  ["notebook.permissions.list", {}],
  ["notebook.permissions.forget", { kind: "run", scope: "project" }],
  ["notebook.permissions.grant", { kind: "restart" }],
  ["notebook.run", { path: "analysis/coupons.ipynb", cellId: "load" }],
  ["tasks.list", {}],
  ["discover.providers", {}],
];

const embedding = fakeEmbedding(false);

test("every method's real response and every emitted event pass the protocol validators", {
  skip: process.platform === "win32" && "the stand-in programs it fetches are scripts of the shell",
}, async () => {
  // The managed Tectonic is fetched from a stand-in release on 127.0.0.1: nothing here reaches a network.
  const zotero = await serveZotero({
    open: true,
    allowed: true,
    items: [{ key: "AAAA1111", version: 1, csl: { type: "book", title: "Read from Zotero" } }],
    collections: [],
  });
  const scanData = await serveScanData();
  const fakeRelease = await serveFakeRelease("good");
  const fakeLtex = await serveFakeLtexRelease("good");
  const fakePixi = await serveFakePixiRelease("good");
  const pandoc = await servePandoc();
  const lean = await serveFakeLeanRelease("good");
  const engram = await serveFakeEngramRelease("good");
  try {
    await withHarness(
      async ({ raw, call, finished, events, fixture }) => {
        const secret = "contract-secrecy-sentinel-0123456789";
        const seeded = await raw("sources.credentials.set", {
          name: "CORE_API_KEY",
          credential: { kind: "value", value: secret },
        });
        assert.ok(seeded.ok);
        const seen = new Set<string>();
        const exercise = async (method: MethodName, params: unknown) => {
          seen.add(method);
          assert.deepEqual(validateParams(method, params), [], method);
          const response = await raw(method, params);
          assert.equal(
            JSON.stringify({ response, events }).includes(secret),
            false,
            `${method} leaked a stored key`,
          );
          const internal =
            /.{0,60}(?:gentle-pi|posture|\b(?:scout|worker|verifier|critic|judge|writer(?!\.lock))\b).{0,40}/i;
          assert.equal(internal.exec(JSON.stringify({ response, events }))?.[0], undefined, method);
          assert.ok(response.ok, `${method}: ${JSON.stringify(response)}`);
          assert.deepEqual(
            validateResult(method, response.ok ? response.result : undefined),
            [],
            method,
          );
          return response.ok ? response.result : undefined;
        };
        for (const [method, params] of readCalls) await exercise(method, params);
        await exercise("project.prepare", {});
        await exercise("keywords.project.list", {});
        await exercise("keywords.project.add", {
          labels: [{ label: "Fatigue", libraryId: "thesis", sourceId: "S-0001" }],
        });
        await exercise("keywords.recognise", { labels: ["fatigue", "unknown"] });
        await exercise("keywords.provenance", {});
        await exercise("keywords.selection.add", {
          items: [{ libraryId: "thesis", kind: "keyword", id: "meshe" }],
        });
        await exercise("keywords.selection.list", {});
        await exercise("keywords.selection.remove", {
          items: [{ libraryId: "thesis", kind: "keyword", id: "meshe" }],
        });
        await exercise("keywords.documents", { normalForms: ["contract keyword"] });
        await exercise("keywords.manual.check", { label: "Contract keyword" });
        await exercise("keywords.manual.create", {
          label: "Contract keyword",
          refs: ["thesis:S-0001"],
        });
        await exercise("keywords.manual.create", { label: "Contract a" });
        await exercise("keywords.manual.create", { label: "Contract b" });
        await proposeInferredKeywords(
          fixture.thesisRoot,
          {
            model: "claude-haiku-5-5",
            items: [
              {
                ref: "thesis:S-0001",
                keywords: [{ label: "Contract inferred", field: "title", quote: "a" }],
              },
            ],
          },
          [{ qualifiedRef: "thesis:S-0001", title: "a", subjects: [], keywords: [] }],
          () => NOW,
        );
        await exercise("keywords.infer.list", { state: "pending" });
        await exercise("keywords.infer.decide", {
          normalForm: "contract inferred",
          decision: "reject",
        });
        await exercise("keywords.infer.reopen", { normalForm: "contract inferred" });
        await exercise("keywords.infer.decide", {
          normalForm: "contract inferred",
          decision: "reject",
        });
        await exercise("vocabulary.concepts.list", {});
        const bound = (await exercise("vocabulary.concept.bind", {
          preferredLabel: "Contract concept",
          forms: ["contract a", "contract b"],
        })) as { conceptId: string };
        await exercise("vocabulary.concept.rename", {
          conceptId: bound.conceptId,
          preferredLabel: "Renamed",
        });
        await exercise("vocabulary.concept.unbind", {
          conceptId: bound.conceptId,
          form: "contract b",
        });
        await exercise("vocabulary.proposals.list", {});
        await exercise("vocabulary.proposals.generate", {});
        await exercise("vocabulary.proposals.list", { state: "pending" });
        const { proposeSameConcept } = await import("@kinquiria/harness");
        const proposed = await proposeSameConcept(fixture.thesisRoot, {
          forms: ["contract p", "contract q"],
          preferredLabel: "Contract proposal",
          origin: "note-tag",
          evidence: "Written by the contract test.",
          proposedBy: "procedure:contract-test",
          ts: new Date().toISOString(),
        });
        await exercise("vocabulary.proposal.split", {
          proposalId: proposed.proposalId,
          reason: "Contract",
        });
        const second = await proposeSameConcept(fixture.thesisRoot, {
          forms: ["contract r", "contract s"],
          preferredLabel: "R",
          origin: "note-tag",
          evidence: "Contract test.",
          proposedBy: "procedure:contract-test",
          ts: new Date().toISOString(),
        });
        await exercise("vocabulary.proposal.reject", { proposalId: second.proposalId });
        for (const label of ["Contract t", "Contract u"])
          await exercise("keywords.manual.create", { label });
        const third = await proposeSameConcept(fixture.thesisRoot, {
          forms: ["contract t", "contract u"],
          preferredLabel: "T",
          origin: "note-tag",
          evidence: "Contract test.",
          proposedBy: "procedure:contract-test",
          ts: new Date().toISOString(),
        });
        await exercise("vocabulary.proposal.accept", {
          proposalId: third.proposalId,
          preferredLabel: "T concept",
        });
        await exercise("vocabulary.proposal.reopen", { proposalId: third.proposalId });
        writeFileSync(
          join(fixture.projectDir, "subjects.csv"),
          "code,name,synonyms\nX1,A subject,\n",
        );
        await exercise("vocabulary.importFile", { path: join(fixture.projectDir, "subjects.csv") });
        await exercise("vocabulary.migration.plan", {});
        await exercise("vocabulary.migration.run", {});
        await exercise("vocabulary.migration.cleanup", {});
        await exercise("taxonomy.get", {});
        await exercise("taxonomy.themes.list", { state: "pending" });
        const { proposeThemes } = await import("@kinquiria/harness");
        const themeSources = [
          {
            qualifiedRef: "thesis:S-0001",
            title: "Contract theme source",
            subjects: [],
            keywords: ["contract a"],
          },
        ];
        const themeOf = (name: string) => ({
          name,
          definition: "Proposed by the contract test.",
          includes: ["contract a"],
          rationale: "The contract test says so.",
          evidence: [{ ref: "thesis:S-0001", field: "title", quote: "contract theme" }],
        });
        await proposeThemes(
          fixture.thesisRoot,
          {
            model: "claude-haiku-5-5",
            proposals: [themeOf("Contract rejected"), themeOf("Contract proposed")],
          },
          themeSources,
          () => NOW,
        );
        await exercise("taxonomy.themes.reject", { id: "TP-0001" });
        await exercise("taxonomy.themes.reopen", { id: "TP-0001" });
        await exercise("taxonomy.themes.reject", { id: "TP-0001" });
        await exercise("taxonomy.themes.list", {});
        await exercise("taxonomy.assign.run", {});
        const savedTheme = (await exercise("taxonomy.theme.save", {
          theme: {
            label: "Contract theme",
            definition: "Written by the contract test.",
            includes: ["contract a"],
            excludes: [],
          },
          note: "Contract",
          proposalId: "TP-0002",
        })) as { themeId: string };
        await exercise("taxonomy.get", { themeId: savedTheme.themeId });
        await exercise("taxonomy.assign.run", {});
        await exercise("taxonomy.theme.assignments", { themeId: savedTheme.themeId });
        await exercise("taxonomy.reference", { ref: "thesis:S-0001" });
        await exercise("taxonomy.theme.save", {
          theme: {
            label: "Contract second",
            definition: "Second theme.",
            includes: [],
            excludes: [],
          },
        });
        await exercise("taxonomy.theme.move", { themeId: savedTheme.themeId, direction: "down" });
        await exercise("taxonomy.theme.delete.preview", { themeId: "contract-second" });
        await exercise("taxonomy.theme.delete", { themeId: "contract-second" });
        await exercise("taxonomy.undo", { changes: 1 });
        await exercise("taxonomy.assign.confirm", {
          sourceRef: "thesis#S-0001",
          themeId: savedTheme.themeId,
        });
        const thesisSources = (await exercise("library.sources", { libraryId: "thesis" })) as {
          rows: { qualifiedRef: string }[];
        };
        await exercise("taxonomy.assign.add", {
          ref: thesisSources.rows[0]?.qualifiedRef ?? "",
          themeId: savedTheme.themeId,
        });
        await exercise("taxonomy.assign.override", {
          sourceRef: "thesis#S-0001",
          themeId: "unclear",
        });
        // Settings methods are declared once with all other protocol methods. Credentials have
        // no scope field: both their values and environment names are user-global only.
        await exercise("settings.get", {});
        await exercise("settings.set", {
          scope: "project",
          key: "manuscript.autoBuild",
          value: false,
        });
        await exercise("settings.set", {
          scope: "project",
          key: "notebook.idleSeconds",
          value: 3600,
        });
        await exercise("usage.month", {});
        await exercise("app.versions.look", { have: "0.1.0" });
        await exercise("app.versions.newest", { have: "0.1.0" });
        await exercise("disk.status", {});
        await exercise("disk.clean", { consent: true });
        // Port 9 answers nobody: the test of a mirror says so.
        await exercise("environments.mirror.test", { address: "http://127.0.0.1:9/conda" });
        await exercise("routing.get", {});
        await exercise("routing.set", { scope: "project", kind: "writing", thinking: "low" });
        await exercise("providers.list", {});
        await exercise("providers.connect", {
          id: "ollama",
          authMethod: "local",
          baseUrl: "http://127.0.0.1:11434/v1",
        });
        await exercise("providers.edit", {
          id: "ollama",
          authMethod: "local",
          baseUrl: "http://127.0.0.1:1234/v1",
        });
        await exercise("providers.test", { id: "ollama" });
        await exercise("providers.refreshModels", { id: "ollama" });
        await exercise("providers.signIn", { id: "anthropic" });
        await exercise("plugins.add", { path: fixture.projectDir });
        await exercise("plugins.list", {});
        await exercise("plugins.detect", {});
        await exercise("plugins.search", { query: "acme" });
        await exercise("plugins.install", { name: "pi-acme-provider" });
        await exercise("plugins.retry", {});
        await exercise("plugins.remove", { id: "npm:pi-acme-provider" });
        await exercise("plugins.remove", { id: fixture.projectDir });
        await exercise("providers.disconnect", { id: "ollama" });
        await exercise("sources.credentials.list", {});
        await exercise("sources.credentials.set", {
          name: "SCOPUS_API_KEY",
          credential: { kind: "environment", name: "CONTRACT_SCOPUS_KEY" },
        });
        await exercise("sources.credentials.clear", { name: "SCOPUS_API_KEY" });
        // The managed Tectonic: fetched with consent from the stand-in release, its cache cleared, and removed.
        const fetched = (await exercise("manuscript.tectonic.download", { consent: true })) as {
          taskId: string;
        };
        const tectonicTask = await finished(fetched.taskId, "managed_tool");
        assert.equal(tectonicTask.state, "done", JSON.stringify(tectonicTask));
        const report = await call("manuscript.toolchain", {});
        assert.equal(report.managed?.installed, true);
        assert.equal(report.route?.tool, "tectonic");
        await exercise("manuscript.tectonic.cancel", { taskId: fetched.taskId });
        await exercise("manuscript.tectonic.clearCache", {});
        await exercise("manuscript.tectonic.remove", {});
        assert.equal((await call("manuscript.toolchain", {})).managed?.installed, false);
        // The managed pixi: fetched with consent from the stand-in release, then removed.
        const pixiFetch = (await exercise("environments.pixi.download", { consent: true })) as {
          taskId: string;
        };
        const pixiTask = await finished(pixiFetch.taskId, "managed_tool");
        assert.equal(pixiTask.state, "done", JSON.stringify(pixiTask));
        assert.equal(pixiTask.tool, "pixi");
        await exercise("environments.pixi.cancel", { taskId: pixiFetch.taskId });
        await exercise("environments.pixi.remove", {});
        // The managed Lean, the same way.
        const leanFetch = (await exercise("proofs.lean.download", { consent: true })) as {
          taskId: string;
        };
        const leanTask = await finished(leanFetch.taskId, "managed_tool");
        assert.equal(leanTask.state, "done", JSON.stringify(leanTask));
        assert.equal((await call("startup.readiness", {})).lean.installed, true);
        // The stand-in is no program: every question answers why, and a check ends with nothing found.
        const proof = { path: "proofs.lean", text: "theorem a : 1 = 1 := rfl" };
        writeFileSync(join(fixture.projectDir, proof.path), proof.text);
        assert.equal(((await exercise("proofs.read", proof)) as { state: string }).state, "ask");
        await exercise("proofs.allow", {});
        for (const method of [
          "proofs.goals",
          "proofs.complete",
          "proofs.hover",
          "proofs.definition",
        ] as const)
          await exercise(method, { ...proof, line: 1, column: 1 });
        await exercise("proofs.check", { path: proof.path });
        await exercise("proofs.check.stop", { path: proof.path });
        await exercise("proofs.list", {});
        const main = { path: "manuscript/main.tex", label: "eq:one" };
        await exercise("proofs.ties", { path: main.path });
        await exercise("proofs.untie", main);
        // The stand-in proves nothing, and only what is proved can be tied (equation-ties.test.ts ties one).
        seen.add("proofs.tie");
        const theorem = { path: proof.path, name: "a" };
        assert.equal(
          errorOf(await raw("proofs.tie", { ...main, equation: "a = a", theorem })).code,
          "rejected",
        );
        await exercise("proofs.lean.cancel", { taskId: leanFetch.taskId });
        await exercise("proofs.lean.remove", {});
        assert.equal((await call("startup.readiness", {})).lean.installed, false);
        // The managed LTeX+: not installed, fetched with consent from the stand-in release, then removed.
        assert.equal(
          ((await exercise("manuscript.ltex.status", {})) as { installed: boolean }).installed,
          false,
        );
        const grammar = (await exercise("manuscript.ltex.download", { consent: true })) as {
          taskId: string;
        };
        const ltexTask = await finished(grammar.taskId, "managed_tool");
        assert.equal(ltexTask.state, "done", JSON.stringify(ltexTask));
        assert.equal(ltexTask.tool, "ltex-plus");
        const installed = (await exercise("manuscript.ltex.status", {})) as {
          installed: boolean;
          version?: string;
        };
        assert.equal(installed.installed, true);
        assert.equal(installed.version, "19.0.0");
        await exercise("manuscript.ltex.cancel", { taskId: grammar.taskId });
        await exercise("manuscript.ltex.remove", {});
        assert.equal(
          ((await exercise("manuscript.ltex.status", {})) as { installed: boolean }).installed,
          false,
        );
        // Grammar and spelling: with no LTeX+ nothing starts. With a stand-in that speaks its protocol, a check answers and
        // its findings pass the schema; a word and a rule go to the project.
        const sample = {
          path: "manuscript/main.tex",
          text: "A tset. The results shows it.",
          revision: "r1",
        };
        assert.deepEqual(await exercise("manuscript.grammar.check", sample), {
          state: "not_installed",
          revision: "r1",
        });
        const { keptIn } = (await exercise("manuscript.ltex.status", {})) as { keptIn: string };
        installFakeLtex(keptIn);
        const grammarStatus = (await exercise("manuscript.ltex.status", {})) as {
          languages?: { code: string }[];
        };
        assert.deepEqual(
          grammarStatus.languages?.map((l) => l.code),
          [
            "en-US",
            "en-GB",
            "en-AU",
            "en-CA",
            "en-NZ",
            "en-ZA",
            "es",
            "es-AR",
            "fr",
            "de-DE",
            "de-AT",
            "de-CH",
            "pt-PT",
            "pt-BR",
            "pt-AO",
            "pt-MZ",
          ],
        );
        const answered = (await exercise("manuscript.grammar.check", sample)) as {
          state: string;
          findings: { rule: string }[];
        };
        assert.equal(answered.state, "checked");
        assert.deepEqual(
          answered.findings.map((f) => f.rule),
          ["MORFOLOGIK_RULE_EN_US", "SUBJECT_VERB_AGREEMENT"],
        );
        await exercise("manuscript.grammar.addWord", { word: "tset" });
        await exercise("manuscript.grammar.words", {});
        await exercise("manuscript.grammar.removeWord", { word: "absent" });
        await exercise("manuscript.grammar.ignoreRule", { rule: "SUBJECT_VERB_AGREEMENT" });
        const here = JSON.stringify({ rule: "THIS_NNS", sentence: "^\\QThis are one.\\E$" });
        await exercise("manuscript.grammar.ignoreHere", { here });
        await exercise("manuscript.grammar.ignored", {});
        await exercise("manuscript.grammar.markAgain", { ignored: here });
        assert.deepEqual(
          (
            (await exercise("manuscript.grammar.check", { ...sample, revision: "r2" })) as {
              findings: unknown[];
            }
          ).findings,
          [],
        );
        await exercise("settings.set", {
          scope: "project",
          key: "manuscript.language",
          value: "es",
        });
        assert.equal(
          (
            (await exercise("manuscript.grammar.check", { ...sample, revision: "r3" })) as {
              language: string;
            }
          ).language,
          "es",
        );
        await exercise("manuscript.ltex.remove", {});
        await exercise("settings.tools", {});
        await exercise("settings.index", {});
        await exercise("settings.index.rebuild", {});
        // The model is absent: nothing starts, nothing downloads. Then it is fetched with consent and embedding runs.
        assert.equal(
          ((await exercise("settings.index.embed", {})) as { status: string }).status,
          "model_missing",
        );
        const download = (await exercise("settings.index.model.download", { consent: true })) as {
          taskId: string;
        };
        await finished(download.taskId, "embedding");
        const embed = (await exercise("settings.index.embed", { libraryId: "thesis" })) as {
          status: string;
          taskId: string;
        };
        assert.equal(embed.status, "started");
        await exercise("settings.index.embed.cancel", { taskId: embed.taskId });
        await finished(embed.taskId, "embedding");
        await exercise("startup.readiness", {});
        await exercise("settings.index.model.remove", {});
        // Every kind of file.read result, and a write the watcher turns into files.changed.
        const root = fixture.projectDir;
        await writeFile(join(root, "table.csv"), "a,b\n1,x\n2,\n");
        await writeFile(join(root, "plot.png"), Buffer.from("89504e470d0a1a0a", "hex"));
        await writeFile(join(root, "blob.bin"), Buffer.from([0, 255]));
        await exercise("files.tree", {});
        await exercise("files.find", { query: "table" });
        await exercise("files.exists", { paths: ["table.csv", "gone.csv"] });
        await exercise("files.search", { query: "x" });
        await exercise("files.read", { path: "table.csv" });
        await exercise("files.read", { path: "plot.png" });
        await exercise("files.read", { path: "blob.bin" });
        // A file of tables, written with the library that reads it.
        const h5 = await import("h5wasm/node");
        await h5.ready;
        const tables = new h5.File(join(root, "run.h5"), "w");
        tables.create_group("run").create_dataset({
          name: "strain",
          data: new Float64Array([1, 2, 3, 4, 5, 6]),
          shape: [3, 2],
        });
        tables.close();
        await exercise("hdf5.tree", { path: "run.h5" });
        await exercise("hdf5.window", { path: "run.h5", dataset: "run/strain", rows: 2 });
        await exercise("hdf5.attributes", { path: "run.h5", of: "run/strain" });
        await exercise("files.read2", { path: "run.h5" });
        await copyFile(
          new URL("../src/fixtures/fits/field.fits", import.meta.url),
          join(root, "field.fits"),
        );
        await exercise("files.read2", { path: "field.fits" });
        await exercise("fits.open", { path: "field.fits" });
        await exercise("fits.window", { path: "field.fits", part: 1, rows: 2 });
        await exercise("fits.picture", { path: "field.fits", part: 0, most: 64 });
        await writeFile(join(root, "box.vtk"), BOX);
        await exercise("files.read2", { path: "box.vtk" });
        await exercise("mesh.open", { path: "box.vtk" });
        const height = { name: "height", on: "points" };
        await exercise("mesh.values", { path: "box.vtk", field: height });
        await exercise("mesh.cut", { path: "box.vtk", axis: "z", at: 0.5, field: height });
        const png = "iVBORw0KGgo=";
        await exercise("files.picture", { path: "box.vtk", picture: png });
        const crate = {
          "@graph": [
            { "@id": "ro-crate-metadata.json", about: { "@id": "./" } },
            { "@id": "./", hasPart: [{ "@id": "table.csv" }] },
          ],
        };
        await writeFile(join(root, "ro-crate-metadata.json"), JSON.stringify(crate));
        await exercise("crate.check", { path: "ro-crate-metadata.json" });
        await exercise("files.read2", { path: "ro-crate-metadata.json" });
        // The document service: read in every format, then write, create, rename and delete.
        const csvDoc = (await exercise("files.read2", { path: "table.csv" })) as {
          format: string;
          revision: string;
        };
        assert.equal(csvDoc.format, "csv");
        await exercise("files.rows", { path: "table.csv", from: 0, count: 10 });
        await exercise("files.copy", { path: "table.csv" });
        await exercise("files.copy", { path: "table.csv", to: "" });
        await exercise("files.snapshot", { path: "table.csv" });
        await exercise("files.read2", { path: "plot.png" });
        await exercise("files.read2", { path: "blob.bin" });
        await exercise("files.create", { path: "scratch/new.md", text: "# new\n" });
        const scratch = (await exercise("files.read2", { path: "scratch/new.md" })) as {
          revision: string;
        };
        await exercise("files.write", {
          path: "scratch/new.md",
          baseRevision: scratch.revision,
          text: "# changed\n",
        });
        await exercise("files.rename", { from: "scratch/new.md", to: "scratch/moved.md" });
        const moved = (await exercise("files.read2", { path: "scratch/moved.md" })) as {
          revision: string;
        };
        await exercise("files.original", { path: "scratch/moved.md", keep: true });
        await exercise("files.original", { path: "scratch/moved.md", keep: false });
        await exercise("files.delete", { path: "scratch/moved.md", revision: moved.revision });
        await exercise("files.delete", { path: "scratch" });
        // The data behind a chart: its file, and the table that is written from it.
        const known = (at: number) => [
          { at: [at, at], value: "1" },
          { at: [at + 9, at + 9], value: "2" },
        ];
        const chart = (await exercise("charts.create", {
          name: "Figure 5",
          chart: {
            version: 1,
            kind: "points",
            source: { name: "Figure 5", work: "" },
            picture: { path: "figure.png", width: 20, height: 20 },
            x: { label: "", scale: "linear", known: known(1) },
            y: { label: "", scale: "linear", known: known(1) },
            series: [{ name: "a", axis: "y", points: [{ at: [5, 5], made: "hand" }] }],
          },
        })) as { path: string };
        await exercise("charts.table", { path: chart.path });
        await exercise("charts.parts", { picture: "data/charts/none.png" });
        await exercise("charts.picture", {
          path: chart.path,
          picture:
            "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
        });
        const kept = (await exercise("charts.keep", {
          path: chart.path,
          title: "Stress against Cycles",
        })) as { reference: string };
        await exercise("results.card", { id: kept.reference });
        await exercise("results.check.read", {});
        await exercise("results.check.start", {});
        await exercise("results.check.stop", {});
        await exercise("results.check.other", {
          path: `${layoutRelative("keptOutputs")}/none.csv`,
        });
        const alone = await keepFile(fixture.projectDir, {
          kept: { extension: "csv", mime: "text/csv", kind: "table", bytes: Buffer.from("a\n1\n") },
          source: { script: "fit.py", output: 0 },
          now: new Date(),
        });
        const alonePath = layoutRelative("keptOutputs", alone.file);
        assert.deepEqual(await exercise("results.uses", { path: alonePath }), { uses: [] });
        assert.deepEqual(await exercise("files.uses", { path: alonePath }), { uses: [] });
        await exercise("results.delete", { path: alonePath, revision: alone.hash });
        const number = { result: kept.reference, row: 0, column: 2, decimals: 0 };
        await exercise("manuscript.value.look", number);
        await exercise("manuscript.value.keep", number);
        await exercise("manuscript.references", { type: "value" });
        // A figure of several panels: its file, and the pictures that are written from it.
        const drawing = "figures/panel.svg";
        mkdirSync(join(fixture.projectDir, "figures"), { recursive: true });
        await writeFile(
          join(fixture.projectDir, drawing),
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 2"><path d="M0 0h4"/></svg>',
        );
        await exercise("figures.panel", { path: drawing });
        await exercise("manuscript.file.keep", { path: drawing });
        await exercise("manuscript.references", { type: "figure" });
        await exercise("notes.list", {});
        const composed = (await exercise("figures.create", {
          name: "Life",
          pictures: [drawing],
        })) as { path: string };
        await exercise("figures.make", { path: composed.path });
        await exercise("figures.keep", { path: composed.path });
        await exercise("tables.create", {
          name: "Table 2",
          table: {
            version: 1,
            source: { name: "Table 2", work: "" },
            headRows: 1,
            printed: [
              ["a", "b"],
              ["1", "2"],
            ],
            changed: [],
          },
        });
        await exercise("pictures.looker", {});
        await exercise("files.mkdir", { path: "scratch/deeper" });
        await exercise("files.delete", { path: "scratch/deeper" });
        await exercise("files.delete", { path: "scratch" });
        // The project's viewer associations: one is set, shows in the next read, and is removed.
        await exercise("project.viewers.set", { glob: "*.dat", viewer: "csv" });
        await exercise("project.viewers.set", { glob: "*.dat", remove: true });
        // What the person writes about the project.
        const written = (await exercise("project.descriptor.get", {})) as { description: string };
        await exercise("project.descriptor.set", {
          field: "description",
          was: written.description,
          text: "Fatigue of blades.",
        });
        const { projectName } = (await exercise("app.info", {})) as { projectName: string };
        const { title } = written as unknown as { title: string };
        assert.equal(
          projectName,
          title || basename(fixture.projectDir),
          "a project is called by its title",
        );
        await exercise("project.descriptor.set", { field: "title", was: title, text: "Blades" });
        assert.equal(
          ((await exercise("app.info", {})) as { projectName: string }).projectName,
          "Blades",
        );
        const pdf = (await exercise("files.tree", { dir: "papers" })) as {
          entries: { path: string }[];
        };
        const firstPdf = pdf.entries.find((entry) => entry.path.endsWith(".pdf"));
        assert.ok(firstPdf, "the fixture has a pdf");
        await exercise("files.read", { path: firstPdf.path });
        // The PDF reader: the bytes in chunks, and an annotation through its whole life.
        const opened = (await exercise("reader.open", { path: "papers/known.pdf" })) as {
          handle: string;
          byteHash: string;
        };
        await exercise("reader.read", { handle: opened.handle, offset: 0, length: 1024 });
        await exercise("reader.objects", { handle: opened.handle });
        for (const as of ["table", "equation"])
          await exercise("reader.extract", {
            ...{ handle: opened.handle, page: 1, x: 0, y: 0, width: 600, height: 800 },
            as,
          });
        const scan = { handle: opened.handle };
        await exercise("reader.scan.read", { ...scan, language: "eng", download: true });
        while ((await call("reader.scan", scan)).reading !== undefined)
          await new Promise((resolve) => setTimeout(resolve, 5));
        await exercise("reader.scan", scan);
        await exercise("reader.scan.page", { ...scan, page: 1 });
        await exercise("reader.scan.stop", scan);
        await exercise("reader.open", { qualifiedRef: "thesis:S-0001" });
        const made = (await exercise("references.create", {
          from: "pdf",
          kind: "note",
          path: "papers/known.pdf",
          text: "Contract note",
          tags: ["S–N curve", "fatigue"],
          anchor: {
            asset: opened.byteHash,
            page: 1,
            selectors: [
              {
                type: "FragmentSelector",
                conformsTo: "http://tools.ietf.org/rfc/rfc3778",
                value: "page=1",
              },
              { type: "TextQuoteSelector", exact: "wave", prefix: "", suffix: " solvers" },
            ],
            rects: [[1, 2, 3, 4]],
          },
        })) as { annotation: { id: string } };
        await exercise("annotations.list", { path: "papers/known.pdf", byteHash: opened.byteHash });
        await exercise("annotations.update", {
          id: made.annotation.id,
          text: "Changed",
          tags: ["fatigue"],
        });
        const notesListed = (await exercise("notes.list", {})) as { notes: { path: string }[] };
        const note = notesListed.notes[0];
        assert.ok(note !== undefined);
        const read = (await exercise("notes.read", { path: note.path })) as {
          text: string;
          revision: string;
        };
        assert.equal(typeof read.text, "string");
        await exercise("notes.write", {
          path: note.path,
          text: `${read.text}\nEdited.\n`,
          baseRevision: read.revision,
        });
        const madeNote = (await exercise("notes.create", { title: "Contract free note" })) as {
          path: string;
        };
        assert.match(madeNote.path, /contract-free-note\.md$/);
        await exercise("notes.rename", { path: madeNote.path, title: "Contract note" });
        await exercise("notes.tag", { path: madeNote.path, tags: ["contract"] });
        await exercise("notes.tags.offer", { label: "contract" });
        const [offered] = (
          (await exercise("notes.tags.list", {})) as Methods["notes.tags.list"]["result"]
        ).proposals;
        const about = { id: offered?.id as string, libraryId: offered?.libraryId as string };
        await exercise("notes.tags.decide", { ...about, decision: "accept" });
        await exercise("notes.tags.reopen", about);
        const { suggested: tags } = suggestNoteTags(fixture.projectDir, {
          note: basename(madeNote.path),
          tags: [{ label: "from the agent" }],
          model: "m",
          ts: "2026-12-24T10:00:00.000Z",
        });
        await exercise("notes.share", { path: madeNote.path, public: false });
        // Another project of the thesis library shared one.
        const publicId = "R-00c0a57e";
        mkdirSync(publicNotesDir(fixture.thesisRoot), { recursive: true });
        writeFileSync(
          publicNoteFile(fixture.thesisRoot, publicId, "theirs.md"),
          formatNote({
            reference: {
              id: publicId,
              type: "source-passage",
              created: "2026-12-24T10:00:00.000Z",
              origin: {
                by: "person",
                actor: { id: "human:x" },
                project: "p-other",
                from: "reader",
              },
              anchor: {
                target: { source: "thesis:S-0001" },
                locator: {
                  assetId: `sha256:${"a".repeat(64)}`,
                  selectors: [
                    {
                      type: "FragmentSelector",
                      conformsTo: "http://tools.ietf.org/rfc/rfc3778",
                      value: "page=1",
                    },
                    { type: "TextQuoteSelector", exact: "wave" },
                  ],
                },
              },
            } as Reference,
            body: "Theirs.",
          }),
        );
        await exercise("notes.shared", { qualifiedRef: "thesis:S-0001" });
        await exercise("notes.copy", { libraryId: "thesis", id: publicId });
        await exercise("notes.suggestion.decide", {
          path: madeNote.path,
          id: tags[0]?.id as string,
          decision: "accept",
        });
        await exercise("notes.delete", { path: madeNote.path });
        const suggested = (await exercise("notes.tagSuggestions", {})) as {
          used: { label: string; count: number }[];
        };
        assert.ok(suggested.used.some((t) => t.label === "fatigue" && t.count === 1));
        await exercise("annotations.delete", { id: made.annotation.id });
        for (let attempt = 0; attempt < 60; attempt++) {
          if (events.some((event) => event.event === "files.changed")) break;
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        // Both shapes of a parse, and a search that finds every provider offline.
        await exercise("discover.parse", { text: "mesh AND wave" });
        await exercise("discover.parse", { text: '"open' });
        await exercise("discover.search", {
          query: "mesh AND wave",
          providers: ["openalex", "scopus"],
          limit: 5,
          searchId: "contract-search",
        });
        const ingested = ingestProviderJson(
          JSON.stringify({
            results: [
              {
                id: "https://openalex.org/W123",
                title: "Contract discovery",
                doi: "https://doi.org/10.5555/contract-discovery",
                publication_year: 2024,
                authorships: [],
              },
            ],
          }),
          { provider: "openalex" },
        );
        const run = recordRun(fixture.projectDir, {
          ts: NOW.toISOString(),
          origin: "person",
          rejected: [
            {
              title: "Missing DOI",
              doi: "10.5555/missing",
              provider: "openalex",
              reason: "doi_not_found",
            },
          ],
          queries: [
            {
              query: "contract",
              providers: ["openalex"],
              coverage: [{ provider: "openalex", status: "ok", returned: 1 }],
              works: ingested.entries.map((entry) => ({
                title: entry.fields.title as string,
                doi: entry.fields.doi as string,
                doiStatus: "unverified" as const,
                provider: "openalex",
                entry,
                format: ingested.format,
                payloadHash: ingested.payloadHash,
                adapterVersion: ingested.adapterVersion,
              })),
            },
          ],
        });
        await exercise("manuscript.records", { path: fixture.manuscript });
        await exercise("manuscript.talk", { path: fixture.manuscript, kind: "slides" });
        const key = run.keys[0] as string;
        await systematicReview(exercise, fixture.projectDir);
        await exercise("discover.cancel", { searchId: "nothing-running" });
        await exercise("discover.runs", {});
        await exercise("discover.session", { sessionId: "s1" });
        await exercise("discover.run", { runId: run.id });
        await exercise("discover.judge", { keys: [key], verdict: "relevant" });
        const { id: proposalId } = saveProposedWorks(fixture.projectDir, {
          ts: NOW.toISOString(),
          gap: "a value",
          works: [{ key, reason: "Gives it.", packet: "titles_only" }],
        });
        await exercise("discover.proposed", { proposalId });
        await exercise("discover.proposed.decide", { proposalId, decision: "reject" });
        await exercise("discover.import", { keys: [key], libraryId: "thesis" });
        await exercise("discover.expand", {
          libraryId: "thesis",
          direction: "both",
          depth: 1,
          budget: 5,
        });
        const expansion = recordExpansion(fixture.projectDir, {
          ts: NOW.toISOString(),
          direction: "references",
          depth: 1,
          budget: 5,
          used: 1,
          seeds: 1,
          stoppedBy: "done",
          candidates: [{ key, citedBy: 1, cites: 0, depth: 1 }],
        });
        await exercise("discover.citedOutside", { libraryId: "thesis", refs: [], atLeast: 3 });
        await exercise("discover.expansions", {});
        await exercise("discover.expansion", { expansionId: expansion.id });
        await exercise("discover.accept", { expansionId: expansion.id, key, libraryId: "thesis" });
        const saved = (await exercise("discover.saved.save", {
          name: "Contract",
          query: "mesh",
          providers: ["openalex"],
        })) as { id: string };
        await exercise("discover.saved.list", {});
        await exercise("discover.saved.run", { ...saved, searchId: "contract-saved" });
        await exercise("discover.saved.seen", saved);
        await exercise("discover.saved.remove", saved);
        // Citing works: the stored snapshot, then a refresh (offline here, so it answers blocked with its reason).
        await exercise("discover.citations", { libraryId: "thesis" });
        await exercise("discover.citations.refresh", { libraryId: "thesis" });
        await exercise("discover.concepts", {});
        // A person's save, then both decisions on the fixture's proposals; each save and accept
        // announces the file.
        const doc = (await exercise("manuscript.read", { path: fixture.manuscript })) as {
          text: string;
          revision: string;
        };
        await exercise("manuscript.save", {
          path: fixture.manuscript,
          text: doc.text,
          baseRevision: doc.revision,
        });
        // A label of a file of its own gets another name.
        writeFileSync(
          join(fixture.projectDir, "manuscript", "labelled.tex"),
          "\\section{One}\\label{sec:one}\nSee \\ref{sec:one}.\n",
        );
        await exercise("manuscript.label.rename", {
          path: "manuscript/labelled.tex",
          from: "sec:one",
          to: "sec:first",
        });
        await exercise("manuscript.decide", {
          proposalId: fixture.staleProposalId,
          decision: "reject",
          reason: "outdated",
          confirmed: true,
        });
        await exercise("manuscript.decide", {
          proposalId: fixture.freshProposalId,
          decision: "accept",
          confirmed: true,
        });
        const listed = (await exercise("manuscript.proposals", {})) as {
          proposals: { status: string }[];
        };
        assert.deepEqual(listed.proposals.map((p) => p.status).sort(), ["accepted", "rejected"]);
        recordRun(fixture.projectDir, {
          ts: "2026-12-03T12:00:00Z",
          origin: "person",
          queries: [
            {
              query: "joints",
              providers: ["openalex"],
              coverage: [{ provider: "openalex", status: "ok", returned: 1, total: 1 }],
              works: [],
            },
          ],
        });
        await exercise("manuscript.records.put", { path: fixture.manuscript, parts: ["search"] });
        await exercise("manuscript.undoDecision", {
          proposalId: fixture.freshProposalId,
          confirmed: true,
        });
        // A person's comment and suggestion on the same words.
        const anchor = { exact: "We tested", prefix: "", suffix: "", start: 0 };
        const path = fixture.manuscript;
        const { id: commentId } = (await exercise("manuscript.comment", {
          path,
          anchor,
          kind: "comment",
          text: "Say how.",
        })) as { id: string };
        await exercise("manuscript.comment.reply", { commentId, text: "In air." });
        await exercise("manuscript.comment.resolve", { commentId, resolved: true });
        await exercise("manuscript.comment.place", { commentId, anchor });
        await exercise("manuscript.comments", { path });
        const named = (await exercise("history.name", { path, name: "Contract" })) as {
          id: string;
        };
        await exercise("history.covers", { path });
        await exercise("history.list", { path });
        await exercise("history.read", { path, id: named.id });
        const { revision: asKept } = (await exercise("manuscript.read", { path })) as {
          revision: string;
        };
        await exercise("history.restore", { path, id: named.id, baseRevision: asKept });
        await exercise("history.unname", { id: named.id });
        await exercise("history.space", {});
        await exercise("history.clear", {});
        await exercise("review.prepare", { path });
        await exercise("manuscript.flatten", { path, comments: false, pdf: false });
        // The Word document: refused until its program is here, which is fetched with consent.
        await assert.rejects(call("manuscript.word", { path }), /download it first/);
        const word = (await exercise("manuscript.pandoc.download", { consent: true })) as {
          taskId: string;
        };
        assert.equal((await finished(word.taskId, "managed_tool")).state, "done");
        assert.equal((await call("startup.readiness", {})).word.installed, true);
        await exercise("manuscript.word", { path });
        await exercise("manuscript.pandoc.cancel", { taskId: word.taskId });
        await exercise("manuscript.pandoc.remove", {});
        const brought = (await exercise("memory.engram.download", { consent: true })) as {
          taskId: string;
        };
        assert.equal((await finished(brought.taskId, "managed_tool")).state, "done");
        await exercise("memory.engram.cancel", { taskId: brought.taskId });
        await exercise("memory.engram.remove", {});
        await exercise("review.received", {});
        await exercise("settings.set", { scope: "user", key: "person.name", value: "M. Alvarez" });
        const copy = (await exercise("review.make", { path, comments: true })) as { id: string };
        await exercise("review.sent", { id: copy.id });
        await exercise("manuscript.comment.delete", { commentId });
        await exercise("manuscript.suggest", {
          path,
          suggestions: [
            {
              anchor,
              change: { quote: "We tested", prefix: "", suffix: "", replacement: "We broke" },
            },
          ],
          withdrawn: [],
        });
        // A person's edit of a map, and a new one: each announces the file.
        const map = (await exercise("map.read", { path: "maps/fatigue.canvas" })) as {
          canvas: object;
          revision: string;
        };
        await exercise("map.save", {
          path: "maps/fatigue.canvas",
          canvas: { ...map.canvas, app: { zoom: 1 } },
          baseRevision: map.revision,
        });
        await exercise("map.create", { path: "maps/blank.canvas" });
        await exercise("map.rename", { path: "maps/blank.canvas", name: "Empty" });
        await exercise("map.delete", { path: "maps/Empty.canvas" });
        // A person's edit of a notebook announces the file.
        const notebook = (await exercise("notebook.read", { path: fixture.notebook })) as {
          notebook: object;
          revision: string;
        };
        await exercise("notebook.save", {
          path: fixture.notebook,
          notebook: { ...notebook.notebook, "x-app": { zoom: 1 } },
          baseRevision: notebook.revision,
        });
        await exercise("notebook.create", {});
        // No kernel here: a restart answers restarted:false, not an error.
        await exercise("notebook.restart", { path: fixture.notebook });
        // Writes, in an order that leaves the fixture usable.
        await copyFile(
          fileURLToPath(new URL("../src/fixtures/refs.bib", import.meta.url)),
          join(root, "refs.bib"),
        );
        await exercise("library.reference.add", {
          libraryId: "thesis",
          fields: { title: "Added by hand", authors: [], keywords: [] },
        });
        await exercise("library.zotero.places", {});
        await exercise("library.zotero.read", {
          libraryId: "thesis",
          place: "users/0",
          what: "all",
          pdfs: false,
          notes: true,
          collections: true,
        });
        const endnote = await makeEndnote(fixture.projectDir, "Contract", [
          { fields: { title: "Read from EndNote", year: "2011" } },
        ]);
        await exercise("library.bringing.stop", {});
        await exercise("library.endnote.look", { path: endnote });
        await exercise("library.endnote.read", {
          path: endnote,
          libraryId: "thesis",
          pdfs: false,
          notes: true,
        });
        const inbox = (await exercise("library.importFile", {
          path: "refs.bib",
          libraryId: "thesis",
          format: "bibtex",
        })) as { documentIds: string[] };
        // A bibliography file waits in the documents to review (S14): a person lists, edits and promotes.
        const [waiting] = inbox.documentIds;
        assert.ok(waiting);
        await exercise("imports.list", {});
        await exercise("imports.update", {
          id: waiting,
          fields: { abstract: "Typed in the contract test." },
        });
        await exercise("imports.keepApart", { id: waiting, qualifiedRef: "thesis:S-0001" });
        await exercise("imports.promote", { id: waiting, libraryId: "thesis" });
        // A reference leaves the reading view and waits again; a waiting document is removed; deleting is both (ADR-0058).
        const excluded = (await exercise("library.source.exclude", {
          qualifiedRef: "thesis:S-0007",
          reason: "contract",
        })) as { id: string };
        await exercise("imports.discard", { id: excluded.id });
        // Several at once: what one of them refuses is said beside it, and the others go on.
        const many = (await exercise("imports.promoteMany", {
          ids: [waiting, "D-9999"],
          libraryId: "thesis",
        })) as { results: { refused?: { code: string } }[] };
        assert.deepEqual(
          many.results.map(({ refused }) => refused?.code),
          ["rejected", "not_found"],
        );
        await exercise("imports.discardMany", { ids: ["D-9999"] });
        await exercise("imports.joinMany", { ids: ["D-9999"] });
        await exercise("library.source.delete", { qualifiedRef: "thesis:S-0008", confirm: true });
        // A DOI lookup needs a metadata provider and this build has no network grant: the refusal carries the
        // code and wording a person sees, and nothing else happens. The answered path (found, nothing found,
        // OpenAlex fallback) is covered through the same RPC in library-import.test.ts, with a fake client.
        for (const [method, params] of [
          ["imports.findWorks", { id: "IN-0001", title: "A title of a work" }],
          ["imports.settle", { id: "IN-0001", answer: "none" }],
        ] as const) {
          assert.equal(typeof errorOf(await raw(method, params)).code, "string", method);
          seen.add(method);
        }
        const lookup = await raw("imports.lookupDoi", { doi: "10.5555/contract.1" });
        seen.add("imports.lookupDoi");
        assert.equal(errorOf(lookup).code, "network_not_granted");
        assert.equal(
          errorOf(lookup).message,
          "this build has no network grant; online lookup is unavailable",
        );
        await exercise("ledger.claims", {});
        await seedLedger(fixture.thesisRoot);
        // The watcher says so a moment after the last write.
        for (let i = 0; i < 100 && !events.some((e) => e.event === "ledger.changed"); i++)
          await new Promise((resolve) => setTimeout(resolve, 50));
        await exercise("ledger.claim", { id: "C-004" });
        const full = (await exercise("reader.open", { qualifiedRef: "thesis:S-0001" })) as {
          byteHash: string;
        };
        const mine = (await exercise("ledger.claim.save", { text: "A sentence" })) as {
          id: string;
        };
        const marked = (await exercise("references.create", {
          from: "pdf",
          kind: "highlight",
          qualifiedRef: "thesis:S-0001",
          anchor: {
            asset: full.byteHash,
            page: 1,
            selectors: [
              {
                type: "FragmentSelector",
                conformsTo: "http://tools.ietf.org/rfc/rfc3778",
                value: "page=1",
              },
              { type: "TextQuoteSelector", exact: "Adaptive mesh refinement" },
            ],
            rects: [[1, 2, 3, 4]],
          },
        })) as { id: string };
        await exercise("ledger.passages", {});
        await exercise("ledger.claim.evidence", {
          ...mine,
          evidence: { note: marked.id, relation: "supports" },
        });
        const [link] = ((await exercise("ledger.claim", mine)) as { evidence: { id: string }[] })
          .evidence;
        await exercise("ledger.claim.compare", { ...mine, evidence: link?.id ?? "", same: true });
        await exercise("ledger.claim.comment", { ...mine, text: "Which grid?" });
        const { comments } = (await exercise("ledger.claim", mine)) as {
          comments: { id: string }[];
        };
        await exercise("ledger.claim.comment.mark", {
          ...mine,
          comment: comments[0]?.id ?? "",
          status: "answered",
        });
        await exercise("ledger.claim.searched", {
          ...mine,
          where: "Two libraries, no result against it.",
        });
        const plan = {
          question: "Does the method converge?",
          expects: ["It converges on coarse grids"],
          measures: "",
          analysis: "",
          excludes: "",
          wrong: "",
        };
        await exercise("plan.save", { plan });
        await exercise("plan.fix", { plan });
        await exercise("ledger.claim.save", { ...mine, text: "It converges", plan: "E-1" });
        await exercise("plan.read", {});
        await exercise("deposit.save", {
          place: "https://doi.org/10.1/x",
          people: [{ name: "Ana", orcid: "", roles: ["software"] }],
        });
        await exercise("deposit.read", {});
        await exercise("deposit.make", {});
        await exercise("deposit.stop", {});
        await exercise("deposit.read", {});
        await exercise("deposit.statement.put", {
          path: ((await exercise("deposit.read", {})) as { manuscripts: string[] }).manuscripts[0],
          which: "contributions",
        });
        await exercise("ledger.claims", {});
        await exercise("ledger.claim", mine);
        await exercise("ledger.claim.discard", mine);
        const problem = (await exercise("problems.save", {
          text: "What is not known",
          scope: "Coarse grids",
          works: [{ note: marked.id, relation: "poses" }],
        })) as { id: string };
        await exercise("problems.list", {});
        // The agent proposes through its own tool, as in the task that problems.look starts.
        for (const page of [1, 2]) {
          const id = `P-00${page + 1}`;
          await proposeProblemInLibrary(
            {
              workspace: fixture.projectDir,
              libraryRoot: fixture.thesisRoot,
              text: `Something not known, ${page}`,
              works: [
                {
                  sourceId: "S-0002",
                  relation: "poses",
                  page: 1,
                  quote: "Fixture full text number 2 about wave propagation",
                },
              ],
            },
            { model: "test" },
          );
          await exercise(page === 1 ? "problems.keep" : "problems.discard", { id });
        }
        await exercise("problems.merge", { ...problem, other: "P-002" });
        await exercise("problems.split", { id: "P-002" });
        await exercise("problems.remove", problem);
        await exercise("ledger.claim.accept", { id: "C-019" });
        await exercise("ledger.claim.check", {
          id: "C-004",
          dimension: "methodological-assessment",
          outcome: "inconclusive",
          reason: "One laminate.",
        });
        await exercise("ledger.claim.look", { id: "C-004" });
        await exercise("ledger.waiting", {});
        await exercise("ledger.claim.uses", { id: "C-004" });
        const damaged = join(fixture.thesisRoot, "claims", "C-012.json");
        writeFileSync(damaged, readFileSync(damaged, "utf8").replace("significant", "real"));
        await exercise("ledger.claims", {});
        await exercise("ledger.claim.settle", { id: "C-012", keep: true });
        const { sources } = (await exercise("ledger.records", {})) as {
          sources: { ref: string }[];
        };
        await exercise("ledger.source.retract", {
          ref: sources[0]?.ref ?? "",
          reason: "Withdrawn.",
        });
        await exercise("library.fullText", { libraryId: "thesis", sourceId: "S-0002" });
        await exercise("library.fullTexts.rules", {});
        await exercise("library.fullTexts.preview", { libraryId: "thesis" });
        const pass = (await exercise("library.fullTexts.start", { libraryId: "thesis" })) as {
          taskId: string;
        };
        await exercise("library.fullTexts.skipSite", { taskId: pass.taskId, host: "doi.org" });
        await exercise("library.fullTexts.cancel", { taskId: pass.taskId });
        // Like the DOI lookup, enriching one reference needs a provider: without a grant it refuses and records nothing.
        const enrich = await raw("library.enrich", { libraryId: "thesis", sourceId: "S-0001" });
        seen.add("library.enrich");
        assert.equal(errorOf(enrich).code, "network_not_granted");
        await exercise("library.enrichments.preview", { libraryId: "thesis" });
        const enrichment = (await exercise("library.enrichments.start", {
          libraryId: "thesis",
        })) as { taskId: string };
        await exercise("library.enrichments.cancel", { taskId: enrichment.taskId });
        // The network is off: the DOI and the count passes end offline, and a title is not looked up. What a
        // source answers is covered in doi-matching.test.ts, through the same validators.
        for (const pass of ["library.dois", "library.citationCounts"] as const) {
          await exercise(`${pass}.preview`, { libraryId: "thesis" });
          const { taskId } = (await exercise(`${pass}.start`, { libraryId: "thesis" })) as {
            taskId: string;
          };
          await exercise(`${pass}.cancel`, { taskId });
        }
        const two = { qualifiedRef: "thesis:S-0005", otherRef: "thesis:S-0006" };
        await exercise("library.merge.preview", two);
        await exercise("library.merge.list", {});
        await exercise("library.merge", { ...two, keep: ["title"] });
        await exercise("library.source", { qualifiedRef: "thesis:S-0006" });
        await exercise("library.source.history", { qualifiedRef: "thesis:S-0005" });
        await exercise("library.split.preview", { qualifiedRef: "thesis:S-0005" });
        await exercise("library.split", { qualifiedRef: "thesis:S-0005" });
        await exercise("library.dois.list", {});
        await recordDoiMatch(fixture.thesisRoot, {
          sourceId: "S-0010",
          doi: "10.5555/found.1",
          provider: "crossref",
          state: "proposed",
          work: { title: "A work with this title" },
          actor: { id: "app:test" },
          ts: "2026-12-20T00:00:00.000Z",
        });
        await exercise("library.dois.decide", {
          qualifiedRef: "thesis:S-0010",
          decision: "rejected",
        });
        await exercise("library.retractions.preview", { libraryId: "thesis" });
        const check = (await exercise("library.retractions.start", { libraryId: "thesis" })) as {
          taskId: string;
        };
        await exercise("library.retractions.cancel", { taskId: check.taskId });
        await recordRetractionCheck(fixture.thesisRoot, {
          answers: [{ sourceId: "S-0002", provider: "crossref", reported: true }],
          actor: { id: "app:test" },
          ts: "2026-12-20T00:00:00.000Z",
        });
        await exercise("library.retractions.list", {});
        await exercise("library.retractions.decide", {
          qualifiedRef: "thesis:S-0002",
          decision: "accepted",
        });
        await finished(pass.taskId, "full_texts");
        await exercise("library.attachFile", {
          libraryId: "thesis",
          sourceId: "S-0002",
          path: join(
            root,
            "papers",
            readdirSync(join(root, "papers")).find((f) => f.endsWith(".pdf")) ?? "x.pdf",
          ),
        });
        await exercise("library.path.save", {
          resolution: ["thesis", "lab-shared"],
          policies: { "lab-shared": { read_only: true } },
        });
        await exercise("library.create", { id: "scratch", name: "Scratch", root: "libs/scratch" });
        await exercise("library.register", { root: "libs/scratch" });
        await exercise("library.inspect", { root: "libs/scratch" });
        await exercise("library.uses", { libraryId: "thesis" });
        await exercise("library.file.read", { libraryId: "thesis" });
        await exercise("library.file.make", {
          libraryId: "thesis",
          folder: root,
          articles: "none",
        });
        const libraryFile = join(root, "thesis.kqlibrary");
        await exercise("library.file.look", { file: libraryFile });
        await exercise("library.file.open", { file: libraryFile });
        await exercise("library.file.stop", {});
        await exercise("library.copy", {
          qualifiedRef: "thesis:S-0001",
          targetLibraryId: "scratch",
        });
        await exercise("library.source.edit", {
          qualifiedRef: "scratch:S-0001",
          fields: { volume: "12", keywords: ["a keyword nobody printed"] },
          clear: ["abstract"],
        });
        await exercise("library.people.list", {});
        const [author, other] = readdirSync(join(fixture.thesisRoot, "library/authors"))
          .sort()
          .map((name) => name.replace(/\.json$/, ""));
        await exercise("library.people.decide", {
          libraryId: "thesis",
          authorIds: [author ?? "", other ?? ""],
          decision: "different-people",
        });
        await exercise("library.rename", { id: "scratch", name: "Scratch 2", confirmed: true });
        await exercise("library.unregister", { id: "scratch" });
        const started = (await exercise("import.folder.start", {
          folder: "papers",
          libraryId: "thesis",
          lookupOnline: false,
        })) as { taskId: string };
        await exercise("import.folder.files", { taskId: started.taskId, from: 0 });
        await exercise("import.folder.cancel", { taskId: started.taskId });
        await finished(started.taskId);
        // The cancelled run may have read nothing: a second, whole run gives the files to decide on. S14: a run
        // only fills the documents to review; promoting them (by hand) makes the sources a typed identification
        // acts on. The ambiguous file, which the offline reader cannot make, is read here with a header reader.
        const task = await importFolderPdfs({ call, finished, raw }, "papers", "thesis");
        const typed = task.result?.files.find((f) => f.status === "unidentified" && f.sourceId);
        const heads = join(fixture.projectDir, "heads");
        mkdirSync(heads, { recursive: true });
        for (const name of ["a.pdf", "b.pdf"]) writeFileSync(join(heads, name), `%PDF-${name}`);
        const headed = await importPdfFolder({
          root: fixture.thesisRoot,
          folder: heads,
          actor: { id: "test" },
          ts: "2026-10-31T00:00:00Z",
          deps: {
            listFiles: async () => ["a.pdf", "b.pdf"],
            readFile: async (path) => readFileSync(path),
            pdfText: async () => ({
              firstPagesText: "",
              header: { title: "Same header", authors: ["Ada Lovelace"] },
            }),
            resolveDoi: async () => undefined,
          },
        });
        const twin = headed.files.find((f) => f.status === "ambiguous");
        const pendingId = twin?.pendingId ?? "";
        await exercise("import.folder.candidates", { libraryId: "thesis", pendingId });
        await exercise("import.folder.pick", {
          libraryId: "thesis",
          folder: "heads",
          path: twin?.path ?? "",
          pendingId,
          sourceId: "S-0001",
        });
        await exercise("import.folder.keepAsNew", {
          libraryId: "thesis",
          folder: "heads",
          path: twin?.path ?? "",
          pendingId,
        });
        await exercise("import.folder.identify", {
          libraryId: "thesis",
          path: typed?.path ?? "",
          sourceId: typed?.sourceId ?? "",
          doi: "10.1234/contract.1",
          title: "Typed in the contract test",
        });
        // The voice of the project (ADR-0080): counted from its texts, written by the person, and what a text repeats.
        await exercise("voice.get", {});
        await exercise("voice.learn", { own: [fixture.manuscript], leaveOut: [] });
        await exercise("voice.draft", {});
        await exercise("voice.words", { path: fixture.manuscript });
        await exercise("voice.save", {
          text: "Short sentences.",
          sections: { methods: "Past tense." },
          base: 0,
        });
        await exercise("voice.save", {
          text: "First person.",
          manuscript: fixture.manuscript,
          base: 1,
        });
        await exercise("voice.get", { manuscript: fixture.manuscript });
        await exercise("voice.restore", { version: 1 });
        await exercise("voice.copied", { path: fixture.manuscript });
        await exercise("tasks.list", {});
        await exercise("work.ended", {});
        await exercise("environments.suggestions", {});
        await call("tasks.list", {});

        assert.deepEqual(
          [...seen].sort(),
          Object.keys(METHODS)
            .filter(
              (name) =>
                (!isAgent(name) || name === "references.create") &&
                !needsKernel(name) &&
                !name.startsWith("reviews.") &&
                // charts.test.ts asks a model that stands in for the person's.
                name !== "charts.look" &&
                // figures.test.ts does the same.
                name !== "figures.words" &&
                name !== "reader.transcribe" &&
                // submission.test.ts calls each of them through the same validators.
                !name.startsWith("submission.") &&
                // review-copies.test.ts, on the computer of who gets the copy, and here with what they give back.
                name !== "review.give" &&
                name !== "review.take",
            )
            .sort(),
          "every method but the agent's, the kernel's, the reviews' and the check's is exercised",
        );
        const names = new Set(events.map((e) => e.event));
        for (const name of [
          "project.preparing",
          "app.pinged",
          "task.updated",
          "library.changed",
          "discover.changed",
          "files.changed",
          "annotations.changed",
          "manuscript.changed",
          "map.changed",
          "notebook.changed",
        ])
          assert.ok(names.has(name), `event ${name} emitted`);
        assert.deepEqual(
          Object.keys(EVENTS)
            .filter(
              (name) =>
                !isAgent(name) &&
                !needsKernel(name) &&
                !needsProvider(name) &&
                name !== "review.changed" &&
                name !== "submission.changed",
            )
            .sort(),
          // The memory of the agent changes when its program arrives; its events are looked at with the agent's.
          [...names].filter((name) => !isAgent(name)).sort(),
        );
        for (const event of events) assert.deepEqual(validateEvent(event), [], event.event);
      },
      {
        embedding: { support: embedding.support, autoDelayMs: 60_000 },
        scanEngine: scanEngine(),
        env: {
          ...scanData.env,
          ...fakeRelease.env,
          ...fakeLtex.env,
          ...fakePixi.env,
          ...pandoc.env,
          ...lean.env,
          ...engram.env,
          KINQUIRIA_ZOTERO: zotero.origin,
        },
      },
    );
  } finally {
    await zotero.close();
    await scanData.close();
    await fakeRelease.close();
    await fakeLtex.close();
    await fakePixi.close();
    await pandoc.close();
    await engram.close();
    await lean.close();
  }
});

test("every agent method's real response and every agent event pass the protocol validators", async () => {
  const demo = JSON.parse(
    readFileSync(
      fileURLToPath(new URL("../src/fixtures/agent-demo.json", import.meta.url)),
      "utf8",
    ),
  ) as AgentScript;
  const dir = await mkdtemp(join(tmpdir(), "wb-agent-contract-"));
  const fixture = await createFixtureProject(dir, { now: () => NOW });
  const server = createWorkbenchServer({
    projectDir: fixture.projectDir,
    registry: fixture.registry,
    now: () => NOW,
    watch: false,
    agent: scriptAgent(demo),
    memory: fakeEngram([{ title: "Units" }]),
    proposalsRoot: fixture.proposalsRoot,
  });
  const events: { event: string; data: unknown }[] = [];
  server.subscribe((event) => events.push(event));
  const seen = new Set<string>();
  let counter = 0;
  const exercise = async (method: MethodName, params: unknown) => {
    seen.add(method);
    assert.deepEqual(validateParams(method, params), [], method);
    const response = await server.handle({ id: `c${++counter}`, method, params });
    assert.ok(response.ok, `${method}: ${JSON.stringify(response)}`);
    const result = response.ok ? response.result : undefined;
    assert.deepEqual(validateResult(method, result), [], method);
    return result as Record<string, unknown>;
  };
  const until = async (predicate: () => boolean) => {
    for (let attempt = 0; attempt < 200 && !predicate(); attempt++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(predicate(), "condition not reached");
  };
  try {
    const ask = (await exercise("discover.ask", {
      question: "Which papers?",
      yearFrom: 2015,
      providers: ["openalex"],
      screenLimit: 12,
      include: "bonded joints",
      exclude: "wind turbines",
    })) as { sessionId: string };
    // The constraints are stored for the session before the agent is prompted.
    assert.deepEqual(readSessionConstraints(fixture.projectDir, ask.sessionId), {
      yearFrom: 2015,
      providers: ["openalex"],
      screenLimit: 12,
      include: "bonded joints",
      exclude: "wind turbines",
    });
    await exercise("discover.reassess", { key: "doi:10.1/x", question: "Which papers?" });
    await exercise("discover.screenExpansion", {
      expansionId: "E-0001",
      question: "Which papers?",
    });
    await exercise("keywords.variants.ask", { normalForm: "solver" });
    await exercise("problems.look", {});
    const review = await reviewWithWorks(exercise, fixture.projectDir);
    // Making the review is no agent method: the other test answers for it.
    seen.delete("systematic.create");
    await exercise("systematic.read", { id: review.id, stage: "abstract" });
    await exercise("keywords.infer.ask", {});
    await exercise("keywords.groupings.ask", {});
    await exercise("taxonomy.themes.ask", {});
    await exercise("agent.outside.set", { does: "reads", hidden: ["lab-shared"] });
    await exercise("agent.outside.get", {});
    await exercise("agent.memory.list", {});
    await exercise("agent.memory.add", { title: "Units", text: "" });
    await exercise("agent.memory.versions", { id: 1 });
    await exercise("agent.memory.note", { id: 1 });
    await exercise("agent.memory.edit", { id: 1, title: "Units", text: "MPa" });
    await exercise("agent.memory.delete", { ids: [1] });
    const waiting = await server.handle({
      id: "w",
      method: "manuscript.proposals",
      params: { path: "manuscript/main.tex" },
    });
    const offered = (
      (waiting.ok ? waiting.result : {}) as { proposals: { id: string; status: string }[] }
    ).proposals.find(({ status }) => status === "pending");
    assert.ok(offered);
    await exercise("agent.suggestions", { ids: [offered.id] });
    await exercise("agent.suggestion.decide", {
      proposalId: offered.id,
      decision: "reject",
      confirmed: true,
    });
    await exercise("agent.status", {});
    await exercise("agent.looking", { view: "files", file: { path: "missing.tex" }, ids: [] });
    const { sessionId } = (await exercise("agent.session.create", { kind: "research" })) as {
      sessionId: string;
    };
    await exercise("agent.sessions", {});
    await exercise("agent.prompt", {
      sessionId,
      text: "What does the thesis library say about mesh refinement?",
    });
    await until(() => events.some((event) => event.event === "agent.dialog"));
    await exercise("agent.transcript", { sessionId });
    const asked = events.find((event) => event.event === "agent.dialog")?.data as {
      dialogId: string;
    };
    await exercise("agent.dialog.answer", { sessionId, dialogId: asked.dialogId, answer: true });
    await until(() =>
      events.some(
        (event) =>
          event.event === "agent.state" && (event.data as { state: string }).state === "idle",
      ),
    );
    // A note made from the answer the session wrote.
    const answered = (await exercise("agent.transcript", { sessionId })) as {
      items: { kind: string; id: string }[];
    };
    const answer = answered.items.find((item) => item.kind === "agent_text");
    assert.ok(answer, "the session answered");
    await exercise("references.create", {
      from: "answer",
      sessionId,
      messageId: answer.id,
      type: "note",
      title: "A note from the contract test",
      text: "Words.",
      tags: [],
    });
    // A grounded session: its header data in the list, and a scope change announced.
    const grounded = (await exercise("agent.session.create", {
      kind: "research",
      grounded: {},
    })) as { sessionId: string };
    await exercise("agent.session.setScope", {
      sessionId: grounded.sessionId,
      libraries: ["thesis"],
      notes: false,
    });
    await exercise("agent.sessions", {});
    await exercise("agent.abort", { sessionId });
    await exercise("agent.transcript", { sessionId });
    const { items } = (await exercise("agent.transcript", { sessionId })) as {
      items: { id: string; kind: string }[];
    };
    await exercise("agent.session.branch", {
      sessionId,
      itemId: items.find(({ kind }) => kind === "user_text")?.id ?? "",
      text: "In other words",
    });
    await exercise("agent.session.rename", { sessionId, title: "Mesh" });
    await exercise("agent.session.setModel", {
      sessionId,
      model: { provider: "local", id: "small", family: "small" },
      thinking: "low",
    });
    await exercise("agent.session.about", { sessionId });
    await exercise("agent.session.delete", { sessionId });
    assert.deepEqual(
      [...seen].sort(),
      Object.keys(METHODS).filter(isAgent).sort(),
      "every agent method is exercised",
    );
    assert.deepEqual(
      [...new Set(events.map((event) => event.event))].sort(),
      [
        ...Object.keys(EVENTS).filter(isAgent),
        // The keyword-variants task announces the proposals it recorded when it stops; a decided suggestion and a note
        // made of a memory announce their files.
        "vocabulary.proposals.changed",
        "files.changed",
        "ledger.changed",
        "systematic.changed",
        "manuscript.review.changed",
        "suggestions.changed",
        "work.ended.changed",
      ].sort(),
      "every agent event is emitted",
    );
    for (const event of events) assert.deepEqual(validateEvent(event), [], event.event);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

type Exercise = (method: MethodName, params: unknown) => Promise<Record<string, unknown>>;

/** A server with this kernel, its events, and a call that checks what goes in and what comes out. */
async function withKernelServer(
  kernel: Kernel,
  use: (at: {
    fixture: Awaited<ReturnType<typeof createFixtureProject>>;
    exercise: Exercise;
    events: { event: string; data: unknown }[];
    seen: ReadonlySet<string>;
    until: (event: string) => Promise<void>;
  }) => Promise<void>,
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "wb-kernel-contract-"));
  const fixture = await createFixtureProject(dir, { now: () => NOW });
  const server = createWorkbenchServer({
    projectDir: fixture.projectDir,
    registry: fixture.registry,
    now: () => NOW,
    watch: false,
    kernel,
  });
  const events: { event: string; data: unknown }[] = [];
  server.subscribe((event) => events.push(event));
  const seen = new Set<string>();
  let counter = 0;
  const exercise: Exercise = async (method, params) => {
    seen.add(method);
    assert.deepEqual(validateParams(method, params), [], method);
    const response = await server.handle({ id: `n${++counter}`, method, params });
    assert.ok(response.ok, `${method}: ${JSON.stringify(response)}`);
    const result = response.ok ? response.result : undefined;
    assert.deepEqual(validateResult(method, result), [], method);
    return result as Record<string, unknown>;
  };
  const until = async (event: string) => {
    for (let attempt = 0; attempt < 200 && !events.some((e) => e.event === event); attempt++)
      await new Promise((resolve) => setTimeout(resolve, 10));
  };
  try {
    await use({ fixture, exercise, events, seen, until });
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
}

test("every notebook method's real response and every notebook event pass the protocol validators", () =>
  withKernelServer(
    {
      language: "python",
      async *run(_source, signal, hooks) {
        yield { output_type: "stream", name: "stdout", text: "start\n" };
        hooks?.clear?.(false);
        await hooks?.input?.("name? ", false);
        await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
      },
    },
    async ({ fixture, exercise, events, seen, until }) => {
      const read = await exercise("notebook.read", { path: fixture.notebook });
      assert.deepEqual(read.kernel, { available: true, language: "python" });
      await exercise("notebook.list", {});
      const { runId } = (await exercise("notebook.run", {
        path: fixture.notebook,
        cellId: "load",
      })) as { runId: string };
      await until("notebook.output");
      await until("notebook.input.request");
      await exercise("notebook.input", { runId, value: "Ada" });
      await exercise("notebook.cancel", { runId });
      await exercise("notebook.restart", { path: fixture.notebook });
      await exercise("notebook.shutdown", { path: fixture.notebook });
      await exercise("notebook.help", { path: fixture.notebook, source: "print", cursor: 5 });
      await exercise("notebook.complete", { path: fixture.notebook, source: "pri", cursor: 3 });
      await exercise("notebook.variables", { path: fixture.notebook });
      await exercise("notebook.variable", { path: fixture.notebook, name: "x" });
      await exercise("notebook.keepOutput", { path: fixture.notebook, cellIndex: 1, output: 0 });
      await exercise("notebook.artifacts", { path: fixture.notebook });
      await exercise("notebook.create", {});
      await exercise("notebook.permissions.list", {});
      await exercise("notebook.permissions.forget", { kind: "run", scope: "project" });
      await exercise("notebook.permissions.grant", { kind: "restart" });
      await until("notebook.run.done");
      await exercise("notebook.save", {
        path: fixture.notebook,
        notebook: read.notebook,
        baseRevision: read.revision,
      });
      assert.deepEqual(
        [...seen].sort(),
        Object.keys(METHODS)
          // JupyterLab needs an environment that has it: environments.test.ts checks its answer.
          .filter((name) => name.startsWith("notebook.") && name !== "notebook.openLab")
          .sort(),
        "every notebook method is exercised",
      );
      assert.deepEqual(
        [...new Set(events.map((event) => event.event))].sort(),
        // A save is also a `files.changed` with the new revision (ADR-0060: one place announces a change).
        Object.keys(EVENTS)
          .filter(
            (name) =>
              // An injected kernel has no process to announce: environments.test.ts hears `notebook.kernel` from a real one.
              (name.startsWith("notebook.") && name !== "notebook.kernel") ||
              name === "files.changed" ||
              // Keeping an output is one more result to compare.
              name === "results.check.changed",
          )
          .sort(),
        "every notebook event is emitted",
      );
      for (const event of events) assert.deepEqual(validateEvent(event), [], event.event);
    },
  ));

test("every review method's real response and its event pass the protocol validators", async () => {
  const models = standInModels("exceeds the baseline");
  await withHarness(
    async ({ call, fixture, events }) => {
      await seedLedger(fixture.thesisRoot);
      const seen = new Set<string>();
      const exercise = <M extends MethodName>(method: M, params: Methods[M]["params"]) => {
        seen.add(method);
        return call(method, params);
      };
      const settled = async (id: string) => {
        let review = await call("reviews.get", { id });
        for (let i = 0; i < 400 && review.running; i++) {
          await new Promise((resolve) => setTimeout(resolve, 10));
          review = await call("reviews.get", { id });
        }
        return review;
      };
      const model = { provider: "p", id: "m", family: "f" };
      await call("routing.set", { scope: "user", kind: "conversation", model });
      const subject = { kind: "manuscript", id: "manuscript/main.tex" } as const;
      const unused = await exercise("reviews.create", { subject, level: "second_look" });
      await exercise("reviews.discard", { id: unused.id });

      // Two people and a model on a panel: a person hands in one report and is left out of the next step.
      const claim = { kind: "claim", id: "C-004" } as const;
      const { id } = await exercise("reviews.create", { subject: claim, level: "panel" });
      const proposed = await exercise("reviews.propose", { id });
      const profile = { knows: "x", asks: ["x"], reads: [] };
      const person = (name: string) => ({
        ...profile,
        name,
        by: { kind: "person" as const, name },
      });
      await exercise("reviews.edit", {
        id,
        reviewers: [...proposed.reviewers.slice(0, 1), person("Ana"), person("Luis")],
      });
      await exercise("reviews.start", { id });
      const holds = { holds: "yes" as const, text: "x" };
      await exercise("reviews.report", {
        id,
        reviewer: "r4",
        report: {
          claimed: "x",
          design: holds,
          analysis: holds,
          otherExplanations: "x",
          missing: "x",
          needed: "x",
          concerns: [],
          cannotJudge: [],
        },
      });
      await settled(id);
      await exercise("reviews.skip", { id, reviewer: "r5" });
      await exercise("reviews.text", { id, item: "i1" });
      await exercise("reviews.answers.draft", { id, concern: "r1-1" });
      const answers = [{ concern: "r1-1", text: "x", accepted: false }];
      await exercise("reviews.answers.save", { id, answers });
      await exercise("reviews.answers.send", { id, answers });
      await exercise("reviews.secondReport", {
        id,
        reviewer: "r4",
        report: { decisions: [{ concern: "r1-1", stance: "resolved", reason: "x" }] },
      });
      assert.equal((await settled(id)).step, "finished");
      await exercise("reviews.get", { id });
      await exercise("reviews.record", { id });
      await exercise("reviews.list", {});

      // These three answer with a refusal here; reviews.test.ts follows them to their end.
      for (const method of ["reviews.cancel", "reviews.resume", "reviews.revise"] as const) {
        seen.add(method);
        await assert.rejects(call(method, { id }), /rejected/);
      }
      const ours = (name: string) => name.startsWith("reviews.");
      assert.deepEqual(
        [...seen].sort(),
        Object.keys(METHODS).filter(ours).sort(),
        "every review method is exercised",
      );
      assert.ok(events.some((one) => one.event === "review.changed"));
    },
    { agent: models.agent },
  );
});

test("every script and console method's real response and every console event pass the protocol validators", () =>
  withKernelServer(
    {
      language: "python",
      async *run(source, _signal, hooks) {
        yield { output_type: "stream", name: "stdout", text: "start\n" };
        if (source.startsWith("ask")) await hooks?.input?.("name? ", false);
        hooks?.clear?.(false);
        yield { output_type: "display_data", data: { "image/png": "iVBORw0KGgo=" }, metadata: {} };
      },
    },
    async ({ exercise, events, seen, until }) => {
      const { path } = (await exercise("scripts.create", {})) as { path: string };
      await exercise("scripts.list", {});
      await exercise("scripts.asNotebook", { path });
      const { console } = (await exercise("console.create", {})) as { console: string };
      await exercise("scripts.configure", { path, arguments: "--plot", folder: "", console });
      await exercise("scripts.read", { path });
      await exercise("scripts.run", { path });
      const asked = (await exercise("console.run", { console, source: "ask()" })) as {
        runId: string;
      };
      const question = () =>
        events.some(
          (e) => e.event === "console.entry" && JSON.stringify(e.data).includes("name? "),
        );
      for (let attempt = 0; attempt < 200 && !question(); attempt++)
        await new Promise((resolve) => setTimeout(resolve, 10));
      await exercise("console.input", { runId: asked.runId, value: "Ada" });
      await exercise("console.cancel", { runId: asked.runId });
      const last = (await exercise("console.run", { console, source: "plot()" })) as { id: string };
      const ended = () =>
        events.some(
          (e) =>
            e.event === "console.entry" &&
            (e.data as { entry: { id: string; status: string } }).entry.id === last.id &&
            (e.data as { entry: { status: string } }).entry.status === "ok",
        );
      for (let attempt = 0; attempt < 200 && !ended(); attempt++)
        await new Promise((resolve) => setTimeout(resolve, 10));
      const plot = { console, id: last.id, output: 0 };
      await exercise("console.keepOutput", plot);
      await exercise("references.create", {
        from: "console",
        ...plot,
        title: "The plot",
        text: "",
        tags: [],
      });
      await exercise("scripts.runs", { path });
      const { id } = (await exercise("jobs.start", {
        path,
        name: "Long one",
        maxSeconds: 60,
        graceSeconds: 1,
      })) as { id: string };
      await exercise("jobs.stop", { id });
      for (let attempt = 0; attempt < 200; attempt++) {
        const { job } = (await exercise("jobs.read", { id })) as { job: { state: string } };
        if (job.state !== "running") break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      await exercise("jobs.list", { path });
      await exercise("jobs.forget", { id });
      await until("jobs.changed");
      await exercise("console.read", { console });
      await exercise("console.complete", { console, source: "pri", cursor: 3 });
      await exercise("console.help", { console, source: "print", cursor: 5 });
      await exercise("console.variables", { console });
      await exercise("console.variable", { console, name: "x" });
      await exercise("console.restart", { console });
      await exercise("console.shutdown", { console });
      await exercise("console.clear", { console });
      await until("console.cleared");
      const ours = (name: string) => /^(scripts|console|jobs)\./.test(name);
      assert.deepEqual(
        [...seen].filter(ours).sort(),
        Object.keys(METHODS).filter(ours).sort(),
        "every method of the scripts, their consoles and the jobs is exercised",
      );
      assert.deepEqual(
        [...new Set(events.map((event) => event.event))].filter(ours).sort(),
        // An injected kernel has no process to announce, as for a notebook.
        Object.keys(EVENTS)
          .filter((name) => ours(name) && name !== "console.kernel")
          .sort(),
        "every console event is emitted",
      );
      for (const event of events) assert.deepEqual(validateEvent(event), [], event.event);
    },
  ));

test("unknown fields in a request are rejected, for every method", () =>
  withHarness(async ({ raw }) => {
    for (const method of Object.keys(METHODS) as MethodName[]) {
      const base = Object.fromEntries(
        readCalls
          .filter(([name]) => name === method)
          .flatMap(([, params]) => Object.entries(params as object)),
      );
      const response = await raw(method, { ...base, bogus: true });
      assert.equal(errorOf(response).code, "invalid_params", method);
      assert.match(errorOf(response).message, /bogus/);
    }
  }));

test("the validators refuse results and events that break the contract", () => {
  // A DOI lookup names the provider that answered, and its fields are the library's own.
  assert.deepEqual(
    validateResult("imports.lookupDoi", {
      status: "found",
      doi: "10.5555/x.1",
      providers: ["crossref"],
      provider: "crossref",
      fields: { title: "A work", year: "2024", authors: ["Ruiz, J."] },
      problems: [],
    }),
    [],
  );
  assert.notDeepEqual(
    validateResult("imports.lookupDoi", {
      status: "found",
      doi: "10.5555/x.1",
      providers: ["crossref"],
      provider: "elsewhere",
      fields: {},
      problems: [],
    }),
    [],
    "an unknown provider is not an answer",
  );
  assert.notDeepEqual(
    validateResult("imports.lookupDoi", {
      status: "found",
      doi: "10.5555/x.1",
      providers: ["crossref"],
      fields: { venue: "not a stored field" },
      problems: [],
    }),
    [],
    "a field the library does not store is refused",
  );
  assert.notDeepEqual(validateResult("library.sources", { total: 1 }), []);
  assert.notDeepEqual(validateResult("library.sources", { total: 0, rows: [], extra: 1 }), []);
  assert.notDeepEqual(
    validateResult("app.info", { protocol: 2, projectName: "x", serverPid: 1 }),
    [],
  );
  assert.deepEqual(
    validateResult("app.info", { protocol: PROTOCOL_VERSION, projectName: "x", serverPid: 1 }),
    [],
  );
  assert.notDeepEqual(validateResult("nope", {}), []);
  // A parse result is a union told apart by `ok`; a query node is checked all the way down.
  assert.notDeepEqual(validateResult("discover.parse", { ok: false, error: {} }), []);
  assert.notDeepEqual(
    validateResult("discover.parse", {
      ok: true,
      query: { kind: "and", items: [{ kind: "term", value: "" }] },
      formatted: {},
    }),
    [],
  );
  assert.deepEqual(
    validateResult("discover.parse", {
      ok: true,
      query: { kind: "not", item: { kind: "phrase", value: "a b", field: "title" } },
      formatted: { openalex: 'NOT title:"a b"' },
    }),
    [],
  );
  assert.notDeepEqual(
    validateResult("discover.search", { status: "online", perProvider: [], results: [] }),
    [],
  );
  assert.notDeepEqual(
    validateParams("library.importFile", { path: "a.bib", libraryId: "t", format: "pdf" }),
    [],
  );
  assert.notDeepEqual(validateResult("files.read", { kind: "text", text: "x" }), []);
  assert.notDeepEqual(validateResult("files.read", { kind: "video", bytes: 1 }), []);
  assert.notDeepEqual(
    validateResult("files.read", {
      kind: "csv",
      columns: ["a"],
      rows: [[1]],
      totalRows: 1,
    }),
    [],
  );
  assert.notDeepEqual(validateEvent({ event: "files.changed", data: { paths: [""] } }), []);
  assert.notDeepEqual(validateEvent({ event: "nope", data: {} }), []);
  assert.notDeepEqual(
    validateEvent({
      event: "agent.item",
      data: {
        sessionId: "s1",
        item: { kind: "tool", id: "t", tool: "x", state: "paused", summary: "" },
      },
    }),
    [],
  );
  assert.notDeepEqual(
    validateParams("agent.dialog.answer", { sessionId: "s", dialogId: "d", answer: 3 }),
    [],
  );
  assert.deepEqual(
    validateParams("agent.dialog.answer", { sessionId: "s", dialogId: "d", answer: null }),
    [],
  );
  // A decision on a confirmation that offered "Don't ask again" (ADR-0052).
  for (const answer of [
    { approved: false },
    { approved: true },
    { approved: true, remember: { scope: "everywhere" } },
  ])
    assert.deepEqual(
      validateParams("agent.dialog.answer", { sessionId: "s", dialogId: "d", answer }),
      [],
    );
  for (const answer of [
    { approved: "yes" },
    { remember: { scope: "notebook" } },
    { approved: true, remember: { scope: "galaxy" } },
    { approved: true, remember: { scope: "notebook" }, extra: 1 },
  ])
    assert.notDeepEqual(
      validateParams("agent.dialog.answer", { sessionId: "s", dialogId: "d", answer }),
      [],
    );
  const offer = { kind: "run", notebook: "a.ipynb", cell: "cell 4", after: "x = 1" };
  const asked = (remember: unknown) => ({
    event: "agent.dialog",
    data: {
      sessionId: "s",
      dialogId: "d",
      request: { kind: "confirm", title: "t", message: "m", remember },
    },
  });
  assert.deepEqual(validateEvent(asked(offer)), []);
  assert.deepEqual(validateEvent(asked({ ...offer, kind: "edit", before: "x = 0" })), []);
  assert.notDeepEqual(validateEvent(asked({ ...offer, kind: "delete" })), []);
  assert.notDeepEqual(validateEvent({ event: "library.changed", data: {} }), []);
  assert.notDeepEqual(
    validateEvent({
      event: "task.updated",
      data: { task: { id: "T", kind: "folder_import", owner: "user", state: "done" } },
    }),
    [],
  );
});

test("the embedding task and the model download's consent are validated", () => {
  const task = (change: object) => ({
    event: "task.updated",
    data: {
      task: {
        id: "E-0001",
        kind: "embedding",
        owner: "app",
        state: "running",
        libraryId: "thesis",
        phase: "embedding",
        progress: { done: 3, total: 10 },
        ...change,
      },
    },
  });
  assert.deepEqual(validateEvent(task({})), []);
  assert.deepEqual(validateEvent(task({ phase: "downloading_model", libraryId: "" })), []);
  assert.notDeepEqual(validateEvent(task({ phase: "warming_up" })), []);
  assert.notDeepEqual(validateEvent(task({ owner: "user" })), []);
  assert.notDeepEqual(validateEvent(task({ progress: { done: 3 } })), []);
  assert.deepEqual(validateParams("settings.index.model.download", { consent: true }), []);
  for (const consent of [false, "true", 1, undefined])
    assert.notDeepEqual(validateParams("settings.index.model.download", { consent }), []);
  assert.notDeepEqual(validateParams("settings.index.model.download", {}), []);
});

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { AgentScript } from "@kinquiria/driver";
import { recordExpansion, recordRun } from "@kinquiria/harness";
import { ingestProviderJson } from "@kinquiria/library";
import { scriptAgent } from "./agent.js";
import { createFixtureProject } from "./fixture.js";
import { EVENTS, METHODS } from "./methods.js";
import {
  type MethodName,
  PROTOCOL_VERSION,
  validateEvent,
  validateParams,
  validateResult,
} from "./protocol.js";
import { createWorkbenchServer } from "./server.js";
import { errorOf, fakeEmbedding, NOW, withHarness } from "./test-support.js";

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

const isAgent = (name: string) => name.startsWith("agent.") || name === "discover.ask";
// What only a kernel can produce: the first test has none, the notebook test below has one.
const needsKernel = (name: string) =>
  ["notebook.cancel", "notebook.output", "notebook.run.done"].includes(name);

type Calls = readonly (readonly [MethodName, unknown])[];

const readCalls: Calls = [
  ["app.info", {}],
  ["app.ping", {}],
  ["library.libraries", {}],
  ["project.bibliometrics", {}],
  ["project.bibliometrics.works", { limit: 5 }],
  ["project.network", { kind: "cocitation" }],
  ["library.bibliometrics", { libraryId: "thesis" }],
  ["library.bibliometrics.works", { libraryId: "thesis", limit: 5 }],
  ["library.network", { libraryId: "thesis", kind: "cocitation" }],
  ["library.sources", { libraryId: "thesis", filter: "mesh", offset: 0, limit: 5 }],
  ["library.source", { qualifiedRef: "thesis:S-0001" }],
  ["library.sameWork", {}],
  ["library.retrieve", { query: "wave" }],
  ["import.folder.preview", { folder: "papers", libraryId: "thesis" }],
  ["files.tree", { dir: "papers", includeHidden: true }],
  ["files.read", { path: "project.yaml", maxBytes: 4096 }],
  ["manuscript.list", {}],
  ["manuscript.read", { path: "manuscript/main.tex" }],
  ["manuscript.proposals", { path: "manuscript/main.tex" }],
  ["manuscript.build", { path: "manuscript/main.tex" }],
  ["map.list", {}],
  ["map.read", { path: "maps/fatigue.canvas" }],
  ["notebook.list", {}],
  ["notebook.read", { path: "analysis/coupons.ipynb" }],
  ["notebook.run", { path: "analysis/coupons.ipynb", cellId: "load" }],
  ["tasks.list", {}],
  ["discover.providers", {}],
];

const embedding = fakeEmbedding(false);

test("every method's real response and every emitted event pass the protocol validators", () =>
  withHarness(
  ["notebook.permissions.list", {}],
  ["notebook.permissions.forget", { kind: "run", scope: "project" }],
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
        assert.doesNotMatch(
          JSON.stringify({ response, events }),
          /gentle-pi|posture|\b(scout|worker|verifier|critic|judge|writer)\b/i,
        );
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
      const proposed = await proposeSameConcept(fixture.projectDir, {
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
      const second = await proposeSameConcept(fixture.projectDir, {
        forms: ["contract r", "contract s"],
        preferredLabel: "R",
        origin: "note-tag",
        evidence: "Contract test.",
        proposedBy: "procedure:contract-test",
        ts: new Date().toISOString(),
      });
      await exercise("vocabulary.proposal.reject", { proposalId: second.proposalId });
      const third = await proposeSameConcept(fixture.projectDir, {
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
      await exercise("vocabulary.migration.plan", {});
      await exercise("vocabulary.migration.run", {});
      await exercise("taxonomy.get", {});
      await exercise("taxonomy.assign.run", {});
      const savedTheme = (await exercise("taxonomy.theme.save", {
        theme: {
          label: "Contract theme",
          definition: "Written by the contract test.",
          includes: ["contract a"],
          excludes: [],
        },
        note: "Contract",
      })) as { themeId: string };
      await exercise("taxonomy.get", { versionId: 1 });
      await exercise("taxonomy.assign.run", {});
      await exercise("taxonomy.theme.assignments", { themeId: savedTheme.themeId });
      await exercise("taxonomy.assign.confirm", {
        sourceRef: "thesis#S-0001",
        themeId: savedTheme.themeId,
      });
      await exercise("taxonomy.assign.override", {
        sourceRef: "thesis#S-0001",
        themeId: "unclear",
      });
      // Settings methods are declared once with all other protocol methods. Credentials have
      // no scope field: both their values and environment names are user-global only.
      await exercise("settings.get", {});
      await exercise("settings.set", { scope: "project", key: "packages.pypi", value: false });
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
      await exercise("plugins.remove", { id: "npm:pi-acme-provider" });
      await exercise("plugins.remove", { id: fixture.projectDir });
      await exercise("providers.disconnect", { id: "ollama" });
      await exercise("sources.credentials.list", {});
      await exercise("sources.credentials.set", {
        name: "SCOPUS_API_KEY",
        credential: { kind: "environment", name: "CONTRACT_SCOPUS_KEY" },
      });
      await exercise("sources.credentials.clear", { name: "SCOPUS_API_KEY" });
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
      // Every kind of file.read result, and a write the watcher turns into files.changed.
      const root = fixture.projectDir;
      await writeFile(join(root, "table.csv"), "a,b\n1,x\n2,\n");
      await writeFile(join(root, "plot.png"), Buffer.from("89504e470d0a1a0a", "hex"));
      await writeFile(join(root, "blob.bin"), Buffer.from([0, 255]));
      await exercise("files.tree", {});
      await exercise("files.read", { path: "table.csv" });
      await exercise("files.read", { path: "plot.png" });
      await exercise("files.read", { path: "blob.bin" });
      const pdf = (await exercise("files.tree", { dir: "papers" })) as {
        entries: { path: string }[];
      };
      const firstPdf = pdf.entries.find((entry) => entry.path.endsWith(".pdf"));
      assert.ok(firstPdf, "the fixture has a pdf");
      await exercise("files.read", { path: firstPdf.path });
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
      await exercise("settings.set", { scope: "project", key: "notebook.idleSeconds", value: 3600 });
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
      const key = run.keys[0] as string;
      await exercise("discover.runs", {});
      await exercise("discover.run", { runId: run.id });
      await exercise("discover.judge", { keys: [key], verdict: "relevant" });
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
      await exercise("discover.expansions", {});
      await exercise("discover.expansion", { expansionId: expansion.id });
      await exercise("discover.accept", { expansionId: expansion.id, key, libraryId: "thesis" });
      const saved = (await exercise("discover.saved.save", {
        name: "Contract",
        query: "mesh",
        providers: ["openalex"],
      })) as { id: string };
      await exercise("discover.saved.list", {});
      await exercise("discover.saved.run", saved);
      await exercise("discover.saved.remove", saved);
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
      await exercise("library.importFile", {
        path: "refs.bib",
        libraryId: "thesis",
        format: "bibtex",
      });
      await exercise("library.fullText", { libraryId: "thesis", sourceId: "S-0002" });
      await exercise("library.fullTexts.preview", { libraryId: "thesis" });
      const pass = (await exercise("library.fullTexts.start", { libraryId: "thesis" })) as {
        taskId: string;
      };
      await exercise("library.fullTexts.skipSite", { taskId: pass.taskId, host: "doi.org" });
      await exercise("library.fullTexts.cancel", { taskId: pass.taskId });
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
      await exercise("library.rename", { id: "scratch", name: "Scratch 2", confirmed: true });
      await exercise("library.unregister", { id: "scratch" });
      const started = (await exercise("import.folder.start", {
        folder: "papers",
        libraryId: "thesis",
        lookupOnline: false,
      })) as { taskId: string };
      await exercise("import.folder.cancel", { taskId: started.taskId });
      await finished(started.taskId);
      await exercise("tasks.list", {});
      await call("tasks.list", {});

      assert.deepEqual(
        [...seen].sort(),
        Object.keys(METHODS)
          .filter((name) => !isAgent(name) && !needsKernel(name))
          .sort(),
        "every method but the agent's and the kernel's is exercised",
      );
      const names = new Set(events.map((e) => e.event));
      for (const name of [
        "project.preparing",
        "app.pinged",
        "task.updated",
        "library.changed",
        "discover.changed",
        "files.changed",
        "manuscript.changed",
        "map.changed",
        "notebook.changed",
      ])
        assert.ok(names.has(name), `event ${name} emitted`);
      assert.deepEqual(
        Object.keys(EVENTS)
          .filter((name) => !isAgent(name) && !needsKernel(name))
          .sort(),
        [...names].sort(),
      );
      for (const event of events) assert.deepEqual(validateEvent(event), [], event.event);
    },
    { embedding: { support: embedding.support, autoDelayMs: 60_000 } },
  ));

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
    await exercise("discover.ask", { question: "Which papers?" });
    await exercise("agent.status", {});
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
    await exercise("agent.abort", { sessionId });
    await exercise("agent.transcript", { sessionId });
    assert.deepEqual(
      [...seen].sort(),
      Object.keys(METHODS).filter(isAgent).sort(),
      "every agent method is exercised",
    );
    assert.deepEqual(
      [...new Set(events.map((event) => event.event))].sort(),
      Object.keys(EVENTS).filter(isAgent).sort(),
      "every agent event is emitted",
    );
    for (const event of events) assert.deepEqual(validateEvent(event), [], event.event);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("every notebook method's real response and every notebook event pass the protocol validators", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-notebook-contract-"));
  const fixture = await createFixtureProject(dir, { now: () => NOW });
  const server = createWorkbenchServer({
    projectDir: fixture.projectDir,
    registry: fixture.registry,
    now: () => NOW,
    watch: false,
    kernel: {
      language: "python",
      async *run(_source, signal) {
        yield { output_type: "stream", name: "stdout", text: "start\n" };
        await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
      },
    },
  });
  const events: { event: string; data: unknown }[] = [];
  server.subscribe((event) => events.push(event));
  const seen = new Set<string>();
  let counter = 0;
  const exercise = async (method: MethodName, params: unknown) => {
    seen.add(method);
    assert.deepEqual(validateParams(method, params), [], method);
    const response = await server.handle({ id: `n${++counter}`, method, params });
    assert.ok(response.ok, `${method}: ${JSON.stringify(response)}`);
    const result = response.ok ? response.result : undefined;
    assert.deepEqual(validateResult(method, result), [], method);
    return result as Record<string, unknown>;
  };
  try {
    const read = await exercise("notebook.read", { path: fixture.notebook });
    assert.deepEqual(read.kernel, { available: true, language: "python" });
    await exercise("notebook.list", {});
    const { runId } = (await exercise("notebook.run", {
      path: fixture.notebook,
      cellId: "load",
    })) as { runId: string };
    for (
      let attempt = 0;
      attempt < 200 && !events.some((e) => e.event === "notebook.output");
      attempt++
    )
      await new Promise((resolve) => setTimeout(resolve, 10));
    await exercise("notebook.cancel", { runId });
    await exercise("notebook.restart", { path: fixture.notebook });
    await exercise("notebook.create", {});
    for (
      let attempt = 0;
      attempt < 200 && !events.some((e) => e.event === "notebook.run.done");
      attempt++
    )
      await new Promise((resolve) => setTimeout(resolve, 10));
    await exercise("notebook.save", {
      path: fixture.notebook,
      notebook: read.notebook,
      baseRevision: read.revision,
    });
    assert.deepEqual(
      [...seen].sort(),
      Object.keys(METHODS)
        .filter((name) => name.startsWith("notebook."))
        .sort(),
      "every notebook method is exercised",
    );
    assert.deepEqual(
      [...new Set(events.map((event) => event.event))].sort(),
      Object.keys(EVENTS)
        .filter((name) => name.startsWith("notebook."))
        .sort(),
      "every notebook event is emitted",
    );
    for (const event of events) assert.deepEqual(validateEvent(event), [], event.event);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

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
      rows: [["1"]],
      totalRows: 1,
      summary: [{ type: "text", count: 1, missing: 0, distinct: 1, top: [["1"]] }],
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
    await exercise("notebook.permissions.list", {});
    await exercise("notebook.permissions.forget", { kind: "run", scope: "project" });
  // A decision on a confirmation that offered "Don't ask again" (ADR-0052).
  for (const answer of [
    { approved: false },
    { approved: true },
    { approved: true, remember: { scope: "everywhere" } },
  ])
    assert.deepEqual(validateParams("agent.dialog.answer", { sessionId: "s", dialogId: "d", answer }), []);
  for (const answer of [
    { approved: "yes" },
    { remember: { scope: "notebook" } },
    { approved: true, remember: { scope: "galaxy" } },
    { approved: true, remember: { scope: "notebook" }, extra: 1 },
  ])
    assert.notDeepEqual(validateParams("agent.dialog.answer", { sessionId: "s", dialogId: "d", answer }), []);
  const offer = { kind: "run", notebook: "a.ipynb", cell: "cell 4", after: "x = 1" };
  const asked = (remember: unknown) => ({
    event: "agent.dialog",
    data: { sessionId: "s", dialogId: "d", request: { kind: "confirm", title: "t", message: "m", remember } },
  });
  assert.deepEqual(validateEvent(asked(offer)), []);
  assert.deepEqual(validateEvent(asked({ ...offer, kind: "edit", before: "x = 0" })), []);
  assert.notDeepEqual(validateEvent(asked({ ...offer, kind: "delete" })), []);

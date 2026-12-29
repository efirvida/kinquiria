import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { type AgentScript, type DriverEvent, ScriptedDriver } from "@kinquiria/driver";
import {
  annotateResult,
  type GroundedPort,
  retrieveFromLibraryIndexed,
  scopeCall,
  workspaceSearch,
} from "@kinquiria/harness";
import type { AgentOptions } from "./agent-setup.js";
import { createFixtureProject } from "./fixture.js";
import { createGroundedSources, type GroundedSources } from "./grounded-sources.js";
import type { AgentItem, GroundedSummary } from "./methods.js";
import {
  type MethodName,
  type Methods,
  validateEvent,
  validateParams,
  validateResult,
  type WorkbenchEvent,
} from "./protocol.js";
import { createWorkbenchServer } from "./server.js";
import { errorOf, NOW } from "./test-support.js";

let counter = 0;
const hitsIn = (result: Record<string, unknown>) =>
  (result.hits ?? []) as { handle: string; kind: string }[];
const QUERY = "wave propagation solvers";

/**
 * A driver that runs the REAL search over the session's scope when the session is created and replays it as the
 * events a model run would produce; `write` says what the agent then writes, given the handles it was handed.
 */
function searching(
  write: (handles: string[], hits: readonly { handle: string }[]) => string,
  ports: GroundedPort[] = [],
  extra: Exclude<DriverEvent, { type: "dialog" }>[] = [],
): AgentOptions {
  return {
    async createDriver(onDialog, _session, _work, grounded) {
      if (grounded) ports.push(grounded);
      const events: Exclude<DriverEvent, { type: "dialog" }>[] = [];
      if (grounded) {
        // What the harness does around the project's own tool: scope the call, then give the hits handles.
        const scope = grounded.scope();
        const first = scope.libraries[0];
        const input: Record<string, unknown> = {
          query: QUERY,
          ...(first ? { libraryRoot: first.root } : {}),
        };
        const raw = first
          ? JSON.parse(
              JSON.stringify(
                await retrieveFromLibraryIndexed({
                  workspace: scope.workspace,
                  libraryRoot: first.root,
                  query: QUERY,
                  limit: 20,
                }),
              ),
            )
          : { hits: [] };
        if (first) assert.equal(scopeCall(grounded, "library_retrieve", input), undefined);
        const result = annotateResult(grounded, "library_retrieve", input, raw) ?? {};
        events.push(
          { type: "tool_start", id: "t1", name: "library_retrieve", input },
          {
            type: "tool_end",
            id: "t1",
            name: "library_retrieve",
            result: { content: [{ type: "text", text: JSON.stringify(result) }], details: result },
            isError: false,
          },
        );
        const all = [...hitsIn(result)];
        if (scope.notes && existsSync(scope.notes.dir)) {
          const notesInput: Record<string, unknown> = { query: QUERY };
          assert.equal(scopeCall(grounded, "workspace_search", notesInput), undefined);
          const found = JSON.parse(
            JSON.stringify(workspaceSearch({ workspace: scope.workspace, query: QUERY })),
          );
          const noted = annotateResult(grounded, "workspace_search", notesInput, found) ?? {};
          events.push(
            { type: "tool_start", id: "t2", name: "workspace_search", input: notesInput },
            {
              type: "tool_end",
              id: "t2",
              name: "workspace_search",
              result: { content: [{ type: "text", text: JSON.stringify(noted) }], details: noted },
              isError: false,
            },
          );
          all.push(...hitsIn(noted));
        }
        events.push(...extra);
        events.push({
          type: "text",
          text: write(
            all.map((h) => h.handle),
            all,
          ),
        });
      } else events.push({ type: "text", text: "plain answer" });
      const script: AgentScript = {
        version: 1,
        steps: [
          { action: "prompt", text: "*" },
          { action: "event", event: { type: "turn_start" } },
          ...events.map((event) => ({ action: "event" as const, event })),
          { action: "event", event: { type: "turn_end" } },
        ],
      };
      return ScriptedDriver.create(script, onDialog);
    },
  };
}

async function withRig(
  agent: AgentOptions,
  run: (rig: {
    call<M extends MethodName>(m: M, p: Methods[M]["params"]): Promise<Methods[M]["result"]>;
    raw(
      method: string,
      params: unknown,
    ): ReturnType<ReturnType<typeof createWorkbenchServer>["handle"]>;
    events: WorkbenchEvent[];
    items(id: string): AgentItem[];
    idle(id: string): Promise<void>;
    dir: string;
    projectDir: string;
    registry: string;
    open(sources?: GroundedSources): ReturnType<typeof createWorkbenchServer>;
  }) => Promise<void>,
  options: { keep?: boolean; sources?: (real: GroundedSources) => GroundedSources } = {},
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "wb-grounded-"));
  const fixture = await createFixtureProject(dir, { now: () => NOW });
  const events: WorkbenchEvent[] = [];
  const servers: ReturnType<typeof createWorkbenchServer>[] = [];
  const open = (sources?: GroundedSources) => {
    const real = createGroundedSources({
      projectDir: fixture.projectDir,
      scopes: () => [
        { id: "thesis", root: join(fixture.projectDir, "libs", "thesis") },
        { id: "lab-shared", root: join(fixture.projectDir, "libs", "lab-shared") },
      ],
    });
    const server = createWorkbenchServer({
      projectDir: fixture.projectDir,
      registry: fixture.registry,
      now: () => NOW,
      watch: false,
      agent,
      keepSessions: options.keep === true,
      groundedSources: sources ?? options.sources?.(real) ?? real,
    });
    servers.push(server);
    server.subscribe((event) => events.push(event));
    return server;
  };
  let server = open();
  const raw = (method: string, params: unknown) =>
    server.handle({ id: `g${++counter}`, method, params });
  const call = async <M extends MethodName>(method: M, params: Methods[M]["params"]) => {
    assert.deepEqual(validateParams(method, params), [], `params of ${method}`);
    const response = await raw(method, params);
    assert.equal(response.ok, true, JSON.stringify(response));
    if (!response.ok) throw new Error("unreachable");
    assert.deepEqual(validateResult(method, response.result), [], `result of ${method}`);
    return response.result as Methods[M]["result"];
  };
  const items = (sessionId: string) => {
    const byId = new Map<string, AgentItem>();
    for (const event of events)
      if (
        event.event === "agent.item" &&
        (event.data as { sessionId: string }).sessionId === sessionId
      ) {
        const item = (event.data as { item: AgentItem }).item;
        byId.set(item.id, item);
      }
    return [...byId.values()];
  };
  const idle = async (sessionId: string) => {
    for (let attempt = 0; attempt < 400; attempt++) {
      const found = (await call("agent.sessions", {})).sessions.find((s) => s.id === sessionId);
      if (found?.state === "idle" || found?.state === "error") return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error("session did not settle");
  };
  try {
    await run({
      call,
      raw,
      events,
      items,
      idle,
      dir,
      projectDir: fixture.projectDir,
      registry: fixture.registry,
      open: (sources) => {
        server = open(sources);
        return server;
      },
    });
    for (const event of events) assert.deepEqual(validateEvent(event), [], event.event);
  } finally {
    for (const s of servers) await s.close();
    await rm(dir, { recursive: true, force: true });
  }
}

const groundedOf = async (
  rig: Parameters<Parameters<typeof withRig>[1]>[0],
  id: string,
): Promise<GroundedSummary | undefined> =>
  (await rig.call("agent.sessions", {})).sessions.find((s) => s.id === id)?.grounded;

test("a grounded session is stored with its scope and the header's numbers; other sessions are unchanged", () =>
  withRig(
    searching(() => "x"),
    async (rig) => {
      const plain = await rig.call("agent.session.create", { kind: "research" });
      assert.equal(await groundedOf(rig, plain.sessionId), undefined);

      const { sessionId } = await rig.call("agent.session.create", {
        kind: "research",
        grounded: {},
      });
      const grounded = await groundedOf(rig, sessionId);
      assert.ok(grounded);
      assert.deepEqual(
        grounded.items.map((i) => [i.kind, i.kind === "library" ? i.id : "notes", i.selected]),
        [
          ["library", "thesis", true],
          ["library", "lab-shared", true],
          ["notes", "notes", true],
        ],
      );
      const thesis = grounded.items.find((i) => i.kind === "library" && i.id === "thesis");
      assert.ok(thesis?.kind === "library");
      assert.equal(thesis.label, "Thesis");
      assert.equal(
        grounded.sources,
        grounded.items.reduce((n, i) => n + (i.kind === "library" ? i.sources : 0), 0),
      );
      assert.ok(grounded.sources > 0);
      // Fixture: only the first four thesis sources have full text.
      assert.ok(grounded.abstractOnly > 0 && grounded.abstractOnly < grounded.sources);
      assert.equal(grounded.cited, 0);
      const notes = grounded.items.find((i) => i.kind === "notes");
      assert.ok(notes?.kind === "notes");
      assert.match(notes.label, /^Notes · /);
      assert.equal(grounded.notes, notes.count);
      const [summary] = (await rig.call("agent.sessions", {})).sessions.filter(
        (s) => s.id === sessionId,
      );
      assert.equal(summary?.createdAt, NOW.toISOString());
    },
  ));

test("a scope names known libraries; code sessions and empty scopes are refused", () =>
  withRig(
    searching(() => "x"),
    async (rig) => {
      const only = await rig.call("agent.session.create", {
        kind: "research",
        grounded: { libraries: ["thesis"], notes: false },
      });
      const grounded = await groundedOf(rig, only.sessionId);
      assert.deepEqual(
        grounded?.items.map((i) => i.selected),
        [true, false, false],
      );
      assert.equal(grounded?.notes, 0);
      assert.equal(
        errorOf(
          await rig.raw("agent.session.create", {
            kind: "research",
            grounded: { libraries: ["nope"] },
          }),
        ).code,
        "not_found",
      );
      assert.equal(
        errorOf(await rig.raw("agent.session.create", { kind: "code" } as never)).code,
        "invalid_params",
      );
      assert.equal(
        errorOf(
          await rig.raw("agent.session.create", {
            kind: "research",
            grounded: { libraries: [], notes: false },
          }),
        ).code,
        "invalid_params",
      );
    },
  ));

test("setScope changes what is ticked, announces it, and refuses a plain session", () =>
  withRig(
    searching(() => "x"),
    async (rig) => {
      const { sessionId } = await rig.call("agent.session.create", {
        kind: "research",
        grounded: {},
      });
      const changed = await rig.call("agent.session.setScope", {
        sessionId,
        libraries: ["lab-shared"],
        notes: false,
      });
      assert.deepEqual(
        changed.grounded.items.map((i) => i.selected),
        [false, true, false],
      );
      assert.deepEqual(await groundedOf(rig, sessionId), changed.grounded);
      assert.ok(rig.events.some((e) => e.event === "agent.scope"));
      assert.equal(
        errorOf(
          await rig.raw("agent.session.setScope", { sessionId, libraries: ["x"], notes: true }),
        ).code,
        "not_found",
      );
      assert.equal(
        errorOf(await rig.raw("agent.session.setScope", { sessionId, libraries: [], notes: false }))
          .code,
        "invalid_params",
      );
      const plain = await rig.call("agent.session.create", { kind: "research" });
      assert.equal(
        errorOf(
          await rig.raw("agent.session.setScope", {
            sessionId: plain.sessionId,
            libraries: [],
            notes: true,
          }),
        ).code,
        "rejected",
      );
    },
  ));

test("the driver gets the session's live scope and a handle counter nothing else can move", () => {
  const ports: GroundedPort[] = [];
  return withRig(
    searching(() => "x", ports),
    async (rig) => {
      const { sessionId } = await rig.call("agent.session.create", {
        kind: "research",
        grounded: { libraries: ["thesis"] },
      });
      const port = ports[0];
      assert.ok(port);
      assert.deepEqual(
        port.scope().libraries.map((l) => l.id),
        ["thesis"],
      );
      assert.ok(port.scope().notes !== undefined);
      await rig.call("agent.session.setScope", {
        sessionId,
        libraries: ["lab-shared"],
        notes: false,
      });
      assert.deepEqual(
        port.scope().libraries.map((l) => l.id),
        ["lab-shared"],
      );
      assert.equal(port.scope().notes, undefined);
      // The search at creation took the first handles; the counter goes on, never back.
      const next = port.handle();
      assert.equal(port.handle(), next + 1);
      assert.ok(next > 1);
    },
  );
});

test("a grounded turn: plain-words trace, numbered citations with the stored quote, unresolved and gaps", () =>
  withRig(
    searching(
      (handles) =>
        `Fixture sources discuss wave propagation ${handles[0]}; another says so too ${handles[1]}. A claim with a made-up one [[h:999]].\n\nNot found in the selected sources: the exponent under variable-amplitude loading.`,
    ),
    async (rig) => {
      const { sessionId } = await rig.call("agent.session.create", {
        kind: "research",
        grounded: {},
      });
      await rig.call("agent.prompt", { sessionId, text: "What do the sources say?" });
      await rig.idle(sessionId);
      const items = rig.items(sessionId);
      assert.deepEqual(
        items.map((i) => i.kind),
        ["user_text", "tool", "tool", "agent_text", "grounded_turn"],
      );

      const tool = items[1];
      assert.ok(tool?.kind === "tool");
      assert.equal(tool.state, "done");
      assert.match(
        tool.summary,
        new RegExp(`^Looked in Library ‘Thesis’ for “${QUERY}” · \\d+ passages?$`),
      );
      assert.equal(tool.looked?.library, "Thesis");
      assert.equal(tool.looked?.query, QUERY);
      assert.deepEqual(tool.looked?.found?.libraries, ["Thesis"]);
      assert.equal(typeof tool.ms, "number");

      const notesTool = items[2];
      assert.ok(notesTool?.kind === "tool");
      assert.match(
        notesTool.summary,
        new RegExp(`^Searched your notes for “${QUERY}” · (no passages|\\d+ passages?)$`),
      );
      const text = items[3];
      assert.ok(text?.kind === "agent_text");
      assert.equal(
        text.text,
        "Fixture sources discuss wave propagation[1]; another says so too[2]. A claim with a made-up one[?].",
      );
      assert.deepEqual(
        text.segments?.map((s) => s.kind),
        ["text", "citation", "text", "citation", "text", "unresolved", "text"],
      );

      const turn = items[4];
      assert.ok(turn?.kind === "grounded_turn");
      assert.equal(turn.state, "grounded");
      assert.equal(turn.searches, 2); // the libraries and the notes
      assert.equal(turn.unresolved, 1);
      assert.deepEqual(turn.gaps, [
        { text: "the exponent under variable-amplitude loading.", origin: "agent" },
      ]);
      assert.equal(turn.citations.length, 2);
      const [first] = turn.citations;
      assert.ok(first);
      assert.equal(first.n, 1);
      assert.equal(first.evidence, "literature");
      assert.equal(first.stale, false);
      assert.match(first.label, /^[A-Z][a-z]+ 20\d\d · p\. \d+$/); // authors and year; the fixture's text has no pages
      assert.ok(first.quote?.includes("wave propagation"));
      assert.ok(first.locator);
      assert.ok(first.textAssetId?.startsWith("sha256:"));
      assert.match(first.quoteHash, /^sha256:[0-9a-f]{64}$/);

      // Nothing the person reads names a tool, a handle or a query syntax.
      const shown = JSON.stringify(items.filter((i) => i.kind !== "grounded_turn"));
      assert.doesNotMatch(
        shown,
        /library_retrieve|library_search_across|workspace_search|\[\[|handle|\bAND\b/,
      );
      assert.doesNotMatch(JSON.stringify(turn), /library_retrieve|\[\[/);

      // The session list says how many sources were cited.
      assert.equal((await groundedOf(rig, sessionId))?.cited, 2);
      assert.deepEqual(await rig.call("agent.transcript", { sessionId }), { items, dialogs: [] });
    },
  ));

test("a grounded turn that answers with no search is shown as ungrounded", () =>
  withRig(
    {
      async createDriver(onDialog) {
        return ScriptedDriver.create(
          {
            version: 1,
            steps: [
              { action: "prompt", text: "*" },
              {
                action: "event",
                event: { type: "text", text: "From my own knowledge, probably 3." },
              },
            ],
          },
          onDialog,
        );
      },
    },
    async (rig) => {
      const { sessionId } = await rig.call("agent.session.create", {
        kind: "research",
        grounded: {},
      });
      await rig.call("agent.prompt", { sessionId, text: "How many?" });
      await rig.idle(sessionId);
      const turn = rig.items(sessionId).find((i) => i.kind === "grounded_turn");
      assert.ok(turn?.kind === "grounded_turn");
      assert.equal(turn.state, "ungrounded");
      assert.equal(turn.searches, 0);
      assert.deepEqual(turn.citations, []);
    },
  ));

test("a search that finds nothing becomes a gap when the agent wrote none; a handle from nowhere stays unresolved", () => {
  const empty: AgentOptions = {
    async createDriver(onDialog) {
      const result = { status: "no_evidence", hits: [], searched: { libraries: [], notes: true } };
      return ScriptedDriver.create(
        {
          version: 1,
          steps: [
            { action: "prompt", text: "*" },
            {
              action: "event",
              event: {
                type: "tool_start",
                id: "t1",
                name: "library_retrieve",
                input: { query: "zzz" },
              },
            },
            {
              action: "event",
              event: {
                type: "tool_end",
                id: "t1",
                name: "library_retrieve",
                result: {
                  content: [{ type: "text", text: JSON.stringify(result) }],
                  details: result,
                },
                isError: false,
              },
            },
            { action: "event", event: { type: "text", text: "Nothing to report [[h:1]]." } },
          ],
        },
        onDialog,
      );
    },
  };
  return withRig(empty, async (rig) => {
    const { sessionId } = await rig.call("agent.session.create", {
      kind: "research",
      grounded: {},
    });
    await rig.call("agent.prompt", { sessionId, text: "zzz?" });
    await rig.idle(sessionId);
    const items = rig.items(sessionId);
    const tool = items.find((i) => i.kind === "tool");
    assert.ok(tool?.kind === "tool");
    assert.match(tool.summary, /· no passages$/);
    const turn = items.find((i) => i.kind === "grounded_turn");
    assert.ok(turn?.kind === "grounded_turn");
    assert.equal(turn.state, "grounded");
    assert.deepEqual(turn.gaps, [{ text: "“zzz”", origin: "search" }]);
    assert.equal(turn.unresolved, 1);
  });
});

test("notes in scope: a person's note and an agent-written note are cited under their own label, never as literature", () =>
  withRig(
    searching((handles, hits) => {
      const kinds = hits as unknown as { handle: string; kind: string }[];
      const noteHandles = kinds.filter((h) => h.kind === "note").map((h) => h.handle);
      return `On the literature ${handles[0]}. Notes say ${noteHandles.join(" ")}.`;
    }),
    async (rig) => {
      const notes = layoutPath(rig.projectDir, "notes");
      mkdirSync(notes, { recursive: true });
      const { formatNote } = await import("@kinquiria/core");
      const make = (id: string, by: "person" | "agent", body: string) =>
        formatNote({
          reference: {
            id,
            type: "note",
            created: NOW.toISOString(),
            origin: {
              by,
              actor: { id: by === "agent" ? "agent:harness" : "human:me" },
              project: "p",
              from: "test",
            },
            title: `Note ${id}`,
            anchor: {},
          },
          body,
        });
      writeFileSync(
        join(notes, "mine.md"),
        make("R-aaaaaaaa", "person", "Wave propagation depends on mesh size."),
      );
      writeFileSync(
        join(notes, "agent.md"),
        make("R-bbbbbbbb", "agent", "Solvers for wave propagation converge."),
      );
      const { sessionId } = await rig.call("agent.session.create", {
        kind: "research",
        grounded: {},
      });
      assert.equal((await groundedOf(rig, sessionId))?.notes, 2);
      await rig.call("agent.prompt", { sessionId, text: "q" });
      await rig.idle(sessionId);
      const turn = rig.items(sessionId).find((i) => i.kind === "grounded_turn");
      assert.ok(turn?.kind === "grounded_turn");
      const byEvidence = Object.fromEntries(turn.citations.map((c) => [c.evidence, c]));
      assert.ok(byEvidence.literature);
      assert.equal(byEvidence["your-note"]?.label, "Your note · Note R-aaaaaaaa");
      assert.equal(byEvidence["agent-note"]?.label, "Agent-written note · Note R-bbbbbbbb");
      assert.equal(byEvidence["agent-note"]?.sourceId, undefined);
      // Only the literature citation counts as a source cited.
      assert.equal((await groundedOf(rig, sessionId))?.cited, 1);
    },
  ));

test("citations persist with the session; a source whose text asset changed is stale and shows no quote", async () => {
  let current: string | undefined;
  let holds = true;
  await withRig(
    searching((handles) => `One ${handles[0]}.`),
    async (rig) => {
      const { sessionId } = await rig.call("agent.session.create", {
        kind: "research",
        grounded: {},
      });
      await rig.call("agent.prompt", { sessionId, text: "q" });
      await rig.idle(sessionId);
      const before = (await rig.call("agent.transcript", { sessionId })).items.find(
        (i) => i.kind === "grounded_turn",
      );
      assert.ok(before?.kind === "grounded_turn");
      const cited = before.citations[0];
      assert.ok(cited?.quote);
      assert.equal(cited.stale, false);
      current = cited.textAssetId;
      await new Promise((resolve) => setTimeout(resolve, 600)); // the session file is written soon after the last item
      // The same project, reopened: the citation is there, and still matches.
      rig.open();
      const reopened = (await rig.call("agent.transcript", { sessionId })).items.find(
        (i) => i.kind === "grounded_turn",
      );
      assert.ok(reopened?.kind === "grounded_turn");
      assert.deepEqual(reopened.citations[0]?.quote, cited.quote);
      assert.equal(reopened.citations[0]?.stale, false);
      assert.equal((await groundedOf(rig, sessionId))?.cited, 1);
      // The library's text changed since, and no longer has the passage: a stale citation, no quote.
      rig.open({
        ...createGroundedSources({
          projectDir: rig.projectDir,
          scopes: () => [{ id: "thesis", root: join(rig.projectDir, "libs", "thesis") }],
        }),
        textAssets: async () => new Map([[cited.sourceId ?? "", "sha256:changed"]]),
        sourceHolds: async () => holds,
      });
      // Another PDF whose text still has the passage: the citation stands.
      const kept = (await rig.call("agent.transcript", { sessionId })).items.find(
        (i) => i.kind === "grounded_turn",
      );
      assert.equal(kept?.kind === "grounded_turn" && kept.citations[0]?.stale, false);
      holds = false;
      const stale = (await rig.call("agent.transcript", { sessionId })).items.find(
        (i) => i.kind === "grounded_turn",
      );
      assert.ok(stale?.kind === "grounded_turn");
      assert.equal(stale.citations[0]?.stale, true);
      assert.equal(stale.citations[0]?.quote, undefined);
      assert.equal(stale.citations[0]?.label, cited.label);
      assert.equal(stale.citations[0]?.quoteHash, cited.quoteHash);
      // The exact call is in the log, not in the transcript.
      const log = readFileSync(
        layoutPath(rig.projectDir, "sessions", `${sessionId}.log.jsonl`),
        "utf8",
      );
      assert.match(log, /"tool":"library_retrieve"/);
      assert.match(log, new RegExp(QUERY));
    },
    { keep: true },
  );
  assert.ok(current);
});

test("a reopened grounded session keeps its scope, its handles and its counter", () => {
  const ports: GroundedPort[] = [];
  return withRig(
    searching((handles) => `One ${handles[0]}.`, ports),
    async (rig) => {
      const { sessionId } = await rig.call("agent.session.create", {
        kind: "research",
        grounded: { libraries: ["thesis"], notes: false },
      });
      await rig.call("agent.prompt", { sessionId, text: "q" });
      await rig.idle(sessionId);
      const used = ports[0]?.handle() ?? 0;
      assert.ok(used > 1);
      await new Promise((resolve) => setTimeout(resolve, 600));
      rig.open();
      const grounded = await groundedOf(rig, sessionId);
      assert.deepEqual(
        grounded?.items.map((i) => i.selected),
        [true, false, false],
      );
      const file = JSON.parse(
        readFileSync(layoutPath(rig.projectDir, "sessions", `${sessionId}.json`), "utf8"),
      );
      assert.deepEqual(file.grounded, { libraries: ["thesis"], notes: false });
      assert.ok(file.registry.length > 0);
      assert.ok(file.handleCounter >= used - 1);
    },
    { keep: true },
  );
});

/** A driver that replays the events of a model run that reaches a search through `capability_call`. */
function throughCapabilityCall(reported: boolean, fails = false): AgentOptions {
  const hit = {
    handle: "[[h:1]]",
    kind: "passage",
    label: "Okonkwo 2019 · p. 7",
    text: "The Basquin exponent was fitted.",
    score: 1,
  };
  const result = { status: "ok", hits: [hit], searched: { libraries: [], notes: false } };
  const shaped = { content: [{ type: "text", text: JSON.stringify(result) }], details: result };
  const arguments_ = { query: "Basquin exponent" };
  const send = (event: Exclude<DriverEvent, { type: "dialog" }>) =>
    ({ action: "event", event }) as const;
  return {
    async createDriver(onDialog) {
      return ScriptedDriver.create(
        {
          version: 1,
          steps: [
            { action: "prompt", text: "*" },
            send({ type: "tool_start", id: "s1", name: "capability_search", input: { text: "x" } }),
            send({
              type: "tool_end",
              id: "s1",
              name: "capability_search",
              result: { content: [{ type: "text", text: "{}" }] },
              isError: false,
            }),
            send({
              type: "tool_start",
              id: "c1",
              name: "capability_call",
              input: { tool: "library_retrieve", arguments: arguments_ },
            }),
            ...(reported
              ? [
                  send({
                    type: "tool_start",
                    id: "c1/1",
                    name: "library_retrieve",
                    input: arguments_,
                  }),
                  send({
                    type: "tool_end",
                    id: "c1/1",
                    name: "library_retrieve",
                    result: shaped,
                    isError: false,
                  }),
                ]
              : []),
            send({
              type: "tool_end",
              id: "c1",
              name: "capability_call",
              result: fails ? { content: [{ type: "text", text: "refused" }] } : shaped,
              isError: fails,
            }),
            send({ type: "text", text: "The exponent was fitted [[h:1]]." }),
          ],
        },
        onDialog,
      );
    },
  };
}

for (const reported of [true, false])
  test(`a call through capability_call is drawn and registered as the tool it ran (nested call ${reported ? "reported, as Pi does" : "not reported"}); capability_search draws nothing`, () =>
    withRig(throughCapabilityCall(reported), async (rig) => {
      const { sessionId } = await rig.call("agent.session.create", {
        kind: "research",
        grounded: {},
      });
      await rig.call("agent.prompt", { sessionId, text: "Basquin?" });
      await rig.idle(sessionId);
      const items = rig.items(sessionId);
      const rows = items.filter((i) => i.kind === "tool");
      assert.equal(rows.length, 1, JSON.stringify(rows));
      const row = rows[0];
      assert.ok(row?.kind === "tool");
      assert.equal(row.state, "done");
      assert.match(row.summary, /^Searched Library|^Searched your libraries/);
      assert.match(row.summary, /· 1 passage$/);
      assert.ok(!items.some((i) => i.kind === "tool" && /Working in the project/.test(i.summary)));
      const turn = items.find((i) => i.kind === "grounded_turn");
      assert.ok(turn?.kind === "grounded_turn");
      assert.equal(turn.state, "grounded");
      assert.equal(turn.searches, 1);
      assert.equal(turn.citations.length, 1);
      assert.equal(turn.unresolved, 0);
    }));

test("a refused capability_call that ran no nested call is drawn as the failed tool it named", () =>
  withRig(throughCapabilityCall(false, true), async (rig) => {
    const { sessionId } = await rig.call("agent.session.create", {
      kind: "research",
      grounded: {},
    });
    await rig.call("agent.prompt", { sessionId, text: "Basquin?" });
    await rig.idle(sessionId);
    const rows = rig.items(sessionId).filter((i) => i.kind === "tool");
    assert.equal(rows.length, 1);
    assert.ok(rows[0]?.kind === "tool");
    assert.equal(rows[0].state, "error");
    assert.match(rows[0].summary, /^Could not search/);
  }));

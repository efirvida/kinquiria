import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { formatNote, layoutPath, type Reference } from "@kinquiria/core";
import {
  ASSET_MEDIA_TYPE,
  admitImport,
  attachFullText,
  createLibrary,
  ingestBibtex,
  loadLibraryState,
  storeAsset,
} from "@kinquiria/library";
import { GROUNDED_BRIEF } from "./delegation/grounding.js";
import {
  annotateResult,
  authorsYear,
  citedExtension,
  GAP_MARKER,
  type GroundedExtensionHost,
  type GroundedHit,
  type GroundedPort,
  groundedExtension,
  HANDLE,
  MAX_HITS_PER_SOURCE,
  passageLabel,
  scopeCall,
} from "./grounded.js";
import { searchAcrossLibraries } from "./libraries-tool.js";
import { retrieveFromLibraryIndexed } from "./retrieval-service.js";
import { workspaceSearch } from "./workspace.js";

let dir: string;
const ts = "2026-10-25T00:00:00.000Z";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "grounded-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** A library with one source whose text has many sections on the same subject, and one with a single section. */
async function seed(id: string) {
  const root = join(dir, id);
  createLibrary({ root, id, name: `${id} library`, ts });
  const imported = ingestBibtex(
    "@article{a, title={Basquin exponents}, author={Okonkwo, Nneka and Reyes, Ana}, year={2019}, doi={10.1000/a}}\n@article{b, title={Suresh on fatigue}, author={Suresh, S.}, year={1998}, doi={10.1000/b}}",
  );
  const out = await admitImport({
    root,
    importId: "I-0001",
    format: "bibtex",
    adapterVersion: imported.adapterVersion,
    payloadHash: imported.payloadHash,
    entries: imported.entries,
    state: loadLibraryState(root),
    actor: { id: "test" },
    ts,
  });
  assert.equal(out.accepted, true);
  const sections = (n: number) =>
    Array.from(
      { length: n },
      (_, k) =>
        `<sec><title>Part ${k}</title><p>The Basquin exponent of the laminate ${k} is fitted ${"under constant amplitude loading of coupons ".repeat(8)}.</p></sec>`,
    ).join("");
  for (const [sourceId, body] of [
    ["S-0001", sections(6)],
    ["S-0002", sections(1)],
  ] as const) {
    const stored = storeAsset(root, Buffer.from(`<article><body>${body}</body></article>`));
    const attached = await attachFullText({
      root,
      sourceId,
      versionKind: "publication",
      acquired: {
        byteHash: stored.byteHash,
        bytes: stored.bytes,
        mediaType: ASSET_MEDIA_TYPE.jats,
        retrievedAt: ts,
      },
      actor: { id: "test" },
      ts,
    });
    assert.equal(attached.accepted, true);
  }
  return { id, name: `${id} library`, root };
}

function note(id: string, by: "person" | "agent", title: string, body: string): string {
  const reference: Reference = {
    id,
    type: "note",
    created: ts,
    origin: {
      by,
      actor: { id: by === "agent" ? "agent:harness" : "human:me" },
      project: "p",
      from: "test",
    },
    title,
    anchor: {},
  };
  return formatNote({ reference, body });
}

function port(scope: ReturnType<GroundedPort["scope"]>) {
  let n = 0;
  return { scope: () => scope, handle: () => ++n } satisfies GroundedPort;
}

type Lib = Awaited<ReturnType<typeof seed>>;
const retrieve = async (lib: Lib, query: string, limit = 50) => {
  const result = await retrieveFromLibraryIndexed({
    workspace: dir,
    libraryRoot: lib.root,
    query,
    limit,
  });
  // What the tool's own result is: the JSON of its details.
  return JSON.parse(JSON.stringify(result));
};
const hitsOf = (annotated: Record<string, unknown> | undefined) =>
  (annotated?.hits ?? []) as {
    handle: string;
    kind: string;
    sourceId?: string;
    libraryId?: string;
    label: string;
    text: string;
    noteId?: string;
    by?: string;
  }[];

test("library_retrieve: hits get handles, the stored text and a label from the record; at most K per source", async () => {
  const library = await seed("thesis");
  const p = port({ workspace: dir, libraries: [library] });
  const input = { libraryRoot: library.root, query: "Basquin exponent laminate" };
  const annotated = annotateResult(
    p,
    "library_retrieve",
    input,
    await retrieve(library, input.query),
  );
  const hits = hitsOf(annotated);
  assert.equal(annotated?.status, "ok");
  const per = new Map<string, number>();
  for (const hit of hits) {
    per.set(hit.sourceId ?? "", (per.get(hit.sourceId ?? "") ?? 0) + 1);
    assert.match(hit.handle, /^\[\[h:\d+\]\]$/);
    assert.ok(hit.text.includes("Basquin"));
  }
  assert.ok(per.size >= 2);
  for (const count of per.values()) assert.ok(count <= MAX_HITS_PER_SOURCE);
  assert.deepEqual(
    hits.map((h) => h.handle),
    hits.map((_, k) => `[[h:${k + 1}]]`),
  );
  assert.match(hits.find((h) => h.sourceId === "S-0001")?.label ?? "", /^Okonkwo & Reyes 2019/);
  assert.ok(
    String((annotated?.scoped as { note?: string } | undefined)?.note).includes("not searched"),
  );
  assert.ok(String(annotated?.cite).includes("handle"));
  // Fields the tool returned stay.
  assert.ok(Array.isArray(annotated?.libraryLanguages));
  const locator = ((annotated?.hits ?? []) as { locator?: unknown }[])[0]?.locator;
  assert.ok(locator);
});

test("nothing found is no_evidence, with no handles", async () => {
  const library = await seed("thesis");
  const input = { libraryRoot: library.root, query: "zzzxqv" };
  const annotated = annotateResult(
    port({ workspace: dir, libraries: [library] }),
    "library_retrieve",
    input,
    await retrieve(library, input.query),
  );
  assert.equal(annotated?.status, "no_evidence");
  assert.deepEqual(annotated?.hits, []);
});

test("library_search_across: only the selected libraries' hits come back, whatever the tool searched", async () => {
  const thesis = await seed("thesis");
  const other = await seed("other");
  const result = JSON.parse(
    JSON.stringify(
      await searchAcrossLibraries({
        workspace: dir,
        libraries: [
          { ...thesis, status: "ok" },
          { ...other, status: "ok" },
        ],
        query: "Basquin",
        limit: 50,
      }),
    ),
  );
  assert.ok(result.hits.some((h: { libraryId: string }) => h.libraryId === "other"));
  const annotated = annotateResult(
    port({ workspace: dir, libraries: [thesis] }),
    "library_search_across",
    {},
    result,
  );
  assert.deepEqual([...new Set(hitsOf(annotated).map((h) => h.libraryId))], ["thesis"]);
  assert.ok(hitsOf(annotated).every((h) => h.handle.startsWith("[[h:")));
});

test("workspace_search: only note hits in the selected notes get handles, labelled by who wrote them", async () => {
  const library = await seed("thesis");
  const notes = layoutPath(dir, "notes");
  mkdirSync(notes, { recursive: true });
  writeFileSync(
    join(notes, "mine.md"),
    note(
      "R-aaaaaaaa",
      "person",
      "My view on Basquin",
      "I think the Basquin exponent depends on the layup.\n\nUnrelated paragraph.",
    ),
  );
  writeFileSync(
    join(notes, "theirs.md"),
    note("R-bbbbbbbb", "agent", "Exponent summary", "The Basquin exponent is -0.09 for glass."),
  );
  const result = JSON.parse(
    JSON.stringify(workspaceSearch({ workspace: dir, query: "Basquin exponent" })),
  );
  assert.equal(result.hits.length, 2);
  const scope = { workspace: dir, libraries: [library], notes: { dir: notes, label: "Notes · P" } };
  const annotated = annotateResult(
    port(scope),
    "workspace_search",
    { query: "Basquin exponent" },
    result,
  );
  const hits = hitsOf(annotated);
  assert.equal(hits.length, 2);
  for (const hit of hits) assert.match(hit.handle, /^\[\[n:\d+\]\]$/);
  assert.equal(
    hits.find((h) => h.noteId === "R-aaaaaaaa")?.label,
    "Your note · My view on Basquin",
  );
  assert.equal(
    hits.find((h) => h.noteId === "R-aaaaaaaa")?.text,
    "I think the Basquin exponent depends on the layup.",
  );
  assert.equal(
    hits.find((h) => h.noteId === "R-bbbbbbbb")?.label,
    "Agent-written note · Exponent summary",
  );
  assert.equal(hits.find((h) => h.noteId === "R-bbbbbbbb")?.by, "agent");
  // Notes not ticked: no note passage is returned at all.
  const without = annotateResult(
    port({ workspace: dir, libraries: [library] }),
    "workspace_search",
    { query: "Basquin" },
    result,
  );
  assert.deepEqual(without?.hits, []);
  assert.equal(without?.status, "no_evidence");
});

test("the scope is enforced before the tool runs, whatever the agent passed", async () => {
  const thesis = await seed("thesis");
  const other = await seed("other");
  const one = port({ workspace: dir, libraries: [thesis] });
  // Another library: refused, and the reason says so.
  const blocked = scopeCall(one, "library_retrieve", { libraryRoot: other.root, query: "x" });
  assert.equal(blocked?.block, true);
  assert.match(blocked?.reason ?? "", /not among the sources selected.*not searched/);
  // The selected one, by an absolute or a relative path.
  assert.equal(
    scopeCall(one, "library_read", { libraryRoot: other.root, sourceId: "S-0001" })?.block,
    true,
    "a source outside the selection is not read either",
  );
  assert.equal(scopeCall(one, "library_retrieve", { libraryRoot: thesis.root }), undefined);
  assert.equal(scopeCall(one, "library_retrieve", { libraryRoot: "thesis" }), undefined);
  // No root: the only selected library.
  const input: Record<string, unknown> = { query: "x", workspace: "/elsewhere" };
  assert.equal(scopeCall(one, "library_retrieve", input), undefined);
  assert.equal(input.libraryRoot, thesis.root);
  assert.equal(input.workspace, dir);
  // A search of a few passages gets the usual number; one of many keeps its own.
  for (const [asked, given] of [
    [3, undefined],
    [40, 40],
  ]) {
    const few: Record<string, unknown> = { query: "x", limit: asked };
    scopeCall(one, "library_retrieve", few);
    assert.equal(few.limit, given);
  }
  // Several selected and none named: asked to name one, from the selection only.
  const both = port({ workspace: dir, libraries: [thesis, other] });
  assert.match(
    scopeCall(both, "library_retrieve", { query: "x" })?.reason ?? "",
    /Several libraries are selected.*thesis.*other/,
  );
  // Across: narrowed to the selection; a registry or project of the agent's own is dropped.
  const across: Record<string, unknown> = {
    query: "x",
    registry: "/mine.json",
    projectDir: "/mine",
    libraries: ["other", "secret"],
  };
  assert.equal(scopeCall(one, "library_search_across", across), undefined);
  assert.deepEqual(across.libraries, ["thesis"]);
  assert.equal(across.registry, undefined);
  assert.equal(across.projectDir, undefined);
  // Nothing selected: nothing searched.
  assert.equal(
    scopeCall(port({ workspace: dir, libraries: [] }), "library_retrieve", {})?.block,
    true,
  );
  // Notes: left out of workspace_search when not ticked.
  const kinds: Record<string, unknown> = { query: "x" };
  assert.equal(scopeCall(one, "workspace_search", kinds), undefined);
  // The tool requires `workspace`: a call that left it out is given the session's, never undefined (a live Haiku run hit this).
  assert.equal(kinds.workspace, dir);
  assert.deepEqual(kinds.kinds, ["proposal", "claim", "reference"]);
  assert.equal(scopeCall(one, "workspace_search", { kinds: ["note"] })?.block, true);
  const withNotes: Record<string, unknown> = {};
  scopeCall(
    port({ workspace: dir, libraries: [], notes: { dir: layoutPath(dir, "notes"), label: "N" } }),
    "workspace_search",
    withNotes,
  );
  assert.deepEqual(withNotes.kinds, ["note", "proposal", "claim", "reference"]);
  // Other tools are not touched.
  assert.equal(scopeCall(one, "library_sources", { libraryRoot: other.root }), undefined);
});

test("labels follow the library record", () => {
  assert.equal(authorsYear(["Okonkwo, Nneka"], 2019), "Okonkwo 2019");
  assert.equal(authorsYear(["A B", "Reyes, Ana"], 2021), "B & Reyes 2021");
  assert.equal(authorsYear(["A One", "B Two", "C Three"], undefined), "One et al.");
  assert.equal(
    passageLabel({
      authors: ["Okonkwo, N.", "X, Y", "Z, W"],
      year: 2019,
      page: 7,
      section: "4.1 Results",
    }),
    "Okonkwo et al. 2019 · p. 7 · §4.1",
  );
  assert.equal(
    passageLabel({ authors: [], title: "A title", section: "Methods" }),
    "A title · § Methods",
  );
});

test("the extension is hooks only: it scopes the call, annotates the result and briefs each turn", async () => {
  const library = await seed("thesis");
  const hooks: Record<string, (event: never) => unknown> = {};
  const host = {
    on: (name: string, handler: (event: never) => unknown) => {
      hooks[name] = handler;
    },
  } as unknown as GroundedExtensionHost;
  groundedExtension(
    port({
      workspace: dir,
      libraries: [library],
      notes: { dir: layoutPath(dir, "notes"), label: "Notes · P" },
    }),
  )(host);
  assert.deepEqual(Object.keys(hooks).sort(), ["before_agent_start", "tool_call", "tool_result"]);
  const input = { query: "Basquin exponent" } as Record<string, unknown>;
  assert.equal(
    (hooks.tool_call as (e: unknown) => unknown)({ toolName: "library_retrieve", input }),
    undefined,
  );
  assert.equal(input.libraryRoot, library.root);
  const details = await retrieve(library, "Basquin exponent");
  const out = (
    hooks.tool_result as (
      e: unknown,
    ) => { content: { text: string }[]; details: { hits: { handle: string }[] } } | undefined
  )({
    toolName: "library_retrieve",
    input,
    isError: false,
    details: undefined,
    content: [{ type: "text", text: JSON.stringify(details) }],
  });
  assert.ok(out && out.details.hits.length > 0);
  assert.equal(
    JSON.parse(out.content[0]?.text ?? "{}").hits[0].handle,
    out.details.hits[0]?.handle,
  );
  // Errors and other tools pass through.
  assert.equal(
    (hooks.tool_result as (e: unknown) => unknown)({
      toolName: "library_retrieve",
      input,
      isError: true,
      content: [],
    }),
    undefined,
  );
  assert.equal(
    (hooks.tool_result as (e: unknown) => unknown)({
      toolName: "library_sources",
      input,
      isError: false,
      content: [],
    }),
    undefined,
  );
  const sections: Record<string, string> = {};
  const brief = (
    hooks.before_agent_start as (e: unknown) => {
      message: { content: string };
    }
  )({ systemPromptOptions: { sections } });
  assert.deepEqual(
    sections,
    { grounded: GROUNDED_BRIEF },
    "the sources, which change, are not there",
  );
  assert.ok(brief.message.content.includes(GAP_MARKER));
  assert.match(brief.message.content, /Library ‘thesis library’ \(thesis, root /);
  assert.match(brief.message.content, /Notes · P/);
  assert.equal("a [[h:3]] b [[n:4]] [[x:1]]".match(HANDLE)?.join(","), "[[h:3]],[[n:4]]");
});

/**
 * Pi 1.11 (`agent-session.js` `_executeNestedToolCall`): a call a tool makes through `ctx.executeTool()` runs through
 * the same hooks as a model-issued one: `tool_call` then `tool_result` fire with the INNER tool's name (and a
 * `parentToolCallId`), `tool_call` may mutate or block the very `args` object that runs, and what `tool_result`
 * returns is what `executeTool` hands back to the caller. This replays that pipeline over the extension.
 */
function nestedPipeline(hooks: Record<string, (event: never) => unknown>) {
  return async (
    name: string,
    args: Record<string, unknown>,
    run: (args: Record<string, unknown>) => Promise<{ content: { type: string; text?: string }[] }>,
  ) => {
    const blocked = (
      hooks.tool_call as (e: unknown) => { block: true; reason: string } | undefined
    )({ toolName: name, toolCallId: "outer/1", parentToolCallId: "outer", input: args });
    if (blocked)
      return { isError: true, result: { content: [{ type: "text", text: blocked.reason }] } };
    const result = await run(args);
    const hook = (
      hooks.tool_result as (
        e: unknown,
      ) => { content: { text: string }[]; details: unknown } | undefined
    )({
      toolName: name,
      toolCallId: "outer/1",
      parentToolCallId: "outer",
      input: args,
      isError: false,
      content: result.content,
      details: undefined,
    });
    return { isError: false, result: hook ?? result };
  };
}

test("a call made through capability_call is scoped and shaped like the direct call (Pi fires the hooks for nested calls)", async () => {
  const library = await seed("thesis");
  const hooks: Record<string, (event: never) => unknown> = {};
  const host = {
    on: (name: string, handler: (event: never) => unknown) => {
      hooks[name] = handler;
    },
  } as unknown as GroundedExtensionHost;
  groundedExtension(port({ workspace: dir, libraries: [library] }))(host);
  const nested = nestedPipeline(hooks);

  // Where to look is replaced, a hit comes back with a handle.
  let ran: Record<string, unknown> = {};
  const ok = await nested(
    "library_retrieve",
    { query: "Basquin exponent", libraryRoot: "/elsewhere" },
    async (args) => {
      ran = args;
      return {
        content: [
          { type: "text", text: JSON.stringify(await retrieve(library, "Basquin exponent")) },
        ],
      };
    },
  );
  assert.equal(ok.isError, true, "a library outside the scope is refused");
  const inScope = await nested("library_retrieve", { query: "Basquin exponent" }, async (args) => {
    ran = args;
    return {
      content: [
        { type: "text", text: JSON.stringify(await retrieve(library, "Basquin exponent")) },
      ],
    };
  });
  assert.equal(ran.libraryRoot, library.root);
  const body = JSON.parse(inScope.result.content[0]?.text ?? "{}");
  assert.ok(body.hits.length > 0 && typeof body.hits[0].handle === "string");

  // Notes are not among the sources: the nested workspace_search is blocked before it runs.
  let executed = false;
  const noNotes = await nested("workspace_search", { query: "x", kinds: ["note"] }, async () => {
    executed = true;
    return { content: [] };
  });
  assert.equal(noNotes.isError, true);
  assert.equal(executed, false);
});

test("a session not tied to chosen sources keeps every hit, with handles, and the model reads only what it can use", async () => {
  const library = await seed("thesis");
  const hooks: Record<string, (event: never) => unknown> = {};
  citedExtension(port({ workspace: dir, libraries: [library] }))({
    on: (name: string, handler: (event: never) => unknown) => {
      hooks[name] = handler;
    },
  } as unknown as GroundedExtensionHost);
  assert.deepEqual(Object.keys(hooks), ["tool_result"]);
  const details = await retrieve(library, "Basquin exponent");
  const hits = (details as { hits: Record<string, unknown>[] }).hits.map((hit) => ({
    ...hit,
    regions: [{ page: 4, x: 1, y: 1, width: 1, height: 1 }],
  }));
  const search = (input: Record<string, unknown>) =>
    (
      hooks.tool_result as (e: unknown) => {
        content: { text: string }[];
        details: { hits: GroundedHit[] };
      }
    )({
      toolName: "library_retrieve",
      input,
      isError: false,
      details: { ...(details as object), hits },
      content: [],
    });
  // The agent may leave the folder out (a live Haiku run did): the project's only library is meant.
  const out = search({});
  assert.ok(search({ libraryRoot: library.root }).details.hits[0]?.handle);
  const elsewhere = search({ libraryRoot: "/elsewhere" }).details.hits;
  assert.equal(
    elsewhere.length,
    hits.length,
    "a passage of another library is kept, without a handle",
  );
  assert.equal(elsewhere[0]?.handle, undefined);
  assert.equal(out.details.hits.length, hits.length);
  assert.ok(out.details.hits.every(({ handle, block }) => handle !== undefined && block));
  assert.equal(out.details.hits[0]?.page, 4, "the page comes from where the PDF drew it");
  const read = JSON.parse(out.content[0]?.text ?? "{}").hits[0];
  assert.deepEqual([read.handle, read.page], [out.details.hits[0]?.handle, 4]);
  assert.equal(read.regions, undefined);
  assert.equal(read.score, undefined);
});

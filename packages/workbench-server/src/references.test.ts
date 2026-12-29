import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath, layoutRelative, parseNote } from "@kinquiria/core";
import type { AgentScript } from "@kinquiria/driver";
import { scriptAgent } from "./agent-setup.js";
import { createFixtureProject } from "./fixture.js";
import { type MethodName, type Methods, validateParams, validateResult } from "./protocol.js";
import { createWorkbenchServer } from "./server.js";
import { errorOf, NOW } from "./test-support.js";

let counter = 0;
const FRAGMENT = "http://tools.ietf.org/rfc/rfc3778";
const ASSET = "sha256:b72e9c779185fe4e31cc21ca7277c6adba64e98318dc5cbeb4a0e9391897c92a";
const QUOTE = "Table 3 gives b = -0.092 for the quasi-isotropic laminate at R = 0.1.";
const passage = {
  handle: "[[h:1]]",
  kind: "passage",
  label: "Okonkwo et al. 2019 · p. 7 · §4.1",
  text: QUOTE,
  score: 1,
  libraryId: "thesis",
  sourceId: "S-0001",
  qualifiedRef: "thesis:S-0001",
  textAssetId: ASSET,
  page: 7,
  section: "4.1",
  locator: {
    assetId: ASSET,
    selectors: [
      { type: "FragmentSelector", conformsTo: FRAGMENT, value: "page=7" },
      { type: "TextQuoteSelector", exact: QUOTE },
    ],
  },
};
const ANSWER = "Okonkwo et al. report `b = -0.092` at R = 0.1 [[h:1]]. Nothing more is said.";
const script: AgentScript = {
  version: 1,
  steps: [
    { action: "prompt", text: "*" },
    { action: "event", event: { type: "turn_start" } },
    {
      action: "event",
      event: {
        type: "tool_start",
        id: "t1",
        name: "library_retrieve",
        input: { query: "basquin exponent" },
      },
    },
    {
      action: "event",
      event: {
        type: "tool_end",
        id: "t1",
        name: "library_retrieve",
        result: { content: [{ type: "text", text: "1 passage" }], details: { hits: [passage] } },
        isError: false,
      },
    },
    { action: "event", event: { type: "text", text: ANSWER } },
    { action: "event", event: { type: "turn_end" } },
  ],
};

async function withServer(
  run: (rig: {
    call<M extends MethodName>(m: M, p: Methods[M]["params"]): Promise<Methods[M]["result"]>;
    raw(
      method: string,
      params: unknown,
    ): ReturnType<ReturnType<typeof createWorkbenchServer>["handle"]>;
    projectDir: string;
    session: string;
    message: string;
    notes(): { name: string; text: string }[];
  }) => Promise<void>,
  replay: AgentScript = script,
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "wb-references-"));
  const fixture = await createFixtureProject(dir, { now: () => NOW });
  const server = createWorkbenchServer({
    projectDir: fixture.projectDir,
    registry: fixture.registry,
    now: () => NOW,
    watch: false,
    agent: scriptAgent(replay),
  });
  const raw = (method: string, params: unknown) =>
    server.handle({ id: `r${++counter}`, method, params });
  const call = async <M extends MethodName>(method: M, params: Methods[M]["params"]) => {
    assert.deepEqual(validateParams(method, params), [], `params of ${method}`);
    const response = await raw(method, params);
    assert.equal(response.ok, true, JSON.stringify(response));
    if (!response.ok) throw new Error("unreachable");
    assert.deepEqual(validateResult(method, response.result), [], `result of ${method}`);
    return response.result as Methods[M]["result"];
  };
  try {
    const { sessionId } = await call("agent.session.create", { kind: "research", grounded: {} });
    await call("agent.prompt", { sessionId, text: "What do my sources say?" });
    for (let i = 0; i < 400; i++) {
      const found = (await call("agent.sessions", {})).sessions.find((s) => s.id === sessionId);
      if (found?.state === "idle") break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const { items } = await call("agent.transcript", { sessionId });
    const text = items.find((item) => item.kind === "agent_text");
    assert.ok(text, "the answer arrived");
    await run({
      call,
      raw,
      projectDir: fixture.projectDir,
      session: sessionId,
      message: text.id,
      notes: () => {
        const notes = layoutPath(fixture.projectDir, "notes");
        return readdirSync(notes)
          .filter((name) => name.endsWith(".md"))
          .map((name) => ({ name, text: readFileSync(join(notes, name), "utf8") }));
      },
    });
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
}

const noteOf = (text: string) => {
  const parsed = parseNote(text);
  assert.ok("note" in parsed, JSON.stringify(parsed));
  return parsed.note;
};

test("a note on a cited passage is a source-passage note anchored on that passage, by the agent in the session", () =>
  withServer(async (rig) => {
    const before = rig.notes().length;
    const made = await rig.call("references.create", {
      from: "answer" as const,
      sessionId: rig.session,
      messageId: rig.message,
      type: "source-passage",
      citation: 1,
      title: "Basquin exponent, Okonkwo 2019",
      text: "Okonkwo et al. report b = -0.092 at R = 0.1 [Okonkwo et al. 2019, p. 7].",
      tags: ["fatigue"],
    });
    assert.equal(made.existing, false);
    assert.match(
      made.path,
      new RegExp(
        `^${layoutRelative("notes").replace(/\./g, "\\.")}/basquin-exponent-okonkwo-2019\\.md$`,
      ),
    );
    assert.equal(rig.notes().length, before + 1);
    const note = noteOf(readFileSync(join(rig.projectDir, made.path), "utf8"));
    const reference = note.reference;
    assert.equal(reference.type, "source-passage");
    assert.equal(reference.id, made.id);
    assert.equal(reference.origin.by, "agent");
    assert.equal(reference.origin.actor.session, rig.session);
    assert.equal(reference.origin.actor.id, "agent:harness");
    assert.equal(reference.origin.from, "agent");
    assert.ok(reference.origin.project !== "");
    assert.deepEqual(reference.tags, ["fatigue"]);
    if (reference.type !== "source-passage") throw new Error("unreachable");
    assert.deepEqual(reference.anchor.target, { source: "thesis:S-0001" });
    assert.equal(reference.anchor.locator.assetId, ASSET);
    assert.match(
      note.body,
      /^# Basquin exponent, Okonkwo 2019\n\nOkonkwo et al\. report b = -0\.092/,
    );
  }));

test("a note on a selection of the answer is an answer note: the message and the quoted text", () =>
  withServer(async (rig) => {
    const made = await rig.call("references.create", {
      from: "answer" as const,
      sessionId: rig.session,
      messageId: rig.message,
      type: "answer",
      quote: "report b = -0.092 at R = 0.1[1].",
      title: "Report",
      text: "Okonkwo reports b.",
      tags: [],
    });
    const reference = noteOf(readFileSync(join(rig.projectDir, made.path), "utf8")).reference;
    if (reference.type !== "answer") throw new Error(`type ${reference.type}`);
    assert.equal(reference.anchor.session, rig.session);
    assert.equal(reference.anchor.turn, rig.message);
    assert.equal(reference.anchor.quote?.exact, "report b = -0.092 at R = 0.1[1].");
    assert.equal(reference.origin.by, "agent");
    assert.equal(reference.tags, undefined);
  }));

test("a free note anchors nothing but keeps its origin", () =>
  withServer(async (rig) => {
    const made = await rig.call("references.create", {
      from: "answer" as const,
      sessionId: rig.session,
      messageId: rig.message,
      type: "note",
      title: "Free words",
      text: "My own words.",
      tags: [],
    });
    const reference = noteOf(readFileSync(join(rig.projectDir, made.path), "utf8")).reference;
    assert.equal(reference.type, "note");
    assert.deepEqual(reference.anchor, {});
    assert.equal(reference.origin.by, "agent");
    assert.equal(reference.origin.actor.session, rig.session);
  }));

test("the same note twice from the same answer is one note, and the second call returns the first", () =>
  withServer(async (rig) => {
    const start = rig.notes().length;
    const params = {
      from: "answer" as const,
      sessionId: rig.session,
      messageId: rig.message,
      type: "source-passage" as const,
      citation: 1,
      title: "Basquin exponent",
      text: "Okonkwo et al. report b.",
      tags: [],
    };
    const first = await rig.call("references.create", params);
    const again = await rig.call("references.create", { ...params, title: "Another title" });
    assert.equal(again.existing, true);
    assert.equal(again.id, first.id);
    assert.equal(again.path, first.path);
    assert.equal(rig.notes().length, start + 1);
    // Other words are another note.
    const other = await rig.call("references.create", { ...params, text: "Different words." });
    assert.equal(other.existing, false);
    assert.equal(rig.notes().length, start + 2);
    // An answer note dedupes on its quote too.
    const quoted = { ...params, type: "answer" as const, quote: "Nothing more is said." };
    const a = await rig.call("references.create", quoted);
    assert.equal((await rig.call("references.create", quoted)).id, a.id);
  }));

test("refusals: no such message, a quote that is not in the answer, a citation that does not exist, an empty title", () =>
  withServer(async (rig) => {
    const start = rig.notes().length;
    const base = {
      from: "answer" as const,
      sessionId: rig.session,
      messageId: rig.message,
      type: "answer" as const,
      title: "T",
      text: "x",
      tags: [],
    };
    assert.equal(
      errorOf(await rig.raw("references.create", { ...base, messageId: "nope", quote: "x" })).code,
      "not_found",
    );
    assert.equal(
      errorOf(await rig.raw("references.create", { ...base, sessionId: "nope", quote: "x" })).code,
      "not_found",
    );
    assert.equal(
      errorOf(await rig.raw("references.create", { ...base, quote: "never said" })).code,
      "rejected",
    );
    assert.equal(errorOf(await rig.raw("references.create", base)).code, "invalid_params");
    assert.equal(
      errorOf(await rig.raw("references.create", { ...base, type: "source-passage", citation: 9 }))
        .code,
      "not_found",
    );
    assert.equal(
      errorOf(await rig.raw("references.create", { ...base, type: "source-passage" })).code,
      "invalid_params",
    );
    assert.equal(
      errorOf(await rig.raw("references.create", { ...base, title: "  ", quote: "Nothing" })).code,
      "invalid_params",
    );
    assert.equal(rig.notes().length, start);
  }));

test("a selection of the rendered answer matches the answer's Markdown source", () =>
  withServer(async (rig) => {
    // The page shows `b = -0.092` without its backticks; the quote is what the person selected.
    const made = await rig.call("references.create", {
      from: "answer" as const,
      sessionId: rig.session,
      messageId: rig.message,
      type: "answer",
      quote: "Okonkwo et al. report b = -0.092 at R = 0.1[1]",
      title: "Rendered",
      text: "x",
      tags: [],
    });
    assert.equal(made.existing, false);
  }));

test("a passage whose source changed since the answer cannot anchor a note", () => {
  const changed: AgentScript = JSON.parse(
    JSON.stringify(script).replaceAll(ASSET, `sha256:${"a".repeat(64)}`),
  ) as AgentScript;
  return withServer(async (rig) => {
    const start = rig.notes().length;
    const response = await rig.raw("references.create", {
      from: "answer" as const,
      sessionId: rig.session,
      messageId: rig.message,
      type: "source-passage",
      citation: 1,
      title: "Stale",
      text: "x",
      tags: [],
    });
    assert.equal(errorOf(response).code, "rejected");
    assert.match(errorOf(response).message, /changed since this answer/);
    assert.equal(rig.notes().length, start);
  }, changed);
});

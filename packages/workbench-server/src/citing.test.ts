import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { HttpClient, HttpResponse } from "@kinquiria/discovery";
import { howCited } from "@kinquiria/harness";
import { refusingHttp } from "./discover.js";
import { createFixtureProject, type FixtureProject } from "./fixture.js";
import { type MethodName, type Methods, validateResult } from "./protocol.js";
import { createWorkbenchServer } from "./server.js";
import { errorOf, NOW } from "./test-support.js";

const REF = { qualifiedRef: "thesis:S-0001" };
const cited = (title: string, sentence: string | undefined, intents: string[] = []) => ({
  contexts: sentence === undefined ? [] : [sentence],
  intents,
  citingPaper: { title, year: 2024, externalIds: null },
});
const ANSWER: HttpResponse = {
  status: 200,
  headers: {},
  body: JSON.stringify({
    data: [
      cited("Uses it", "We follow [1].", ["methodology"]),
      cited("Compares", "Lower than in [1].", ["result"]),
      cited("Silent", undefined),
    ],
  }),
};

interface Context {
  call<M extends MethodName>(
    method: M,
    params: Methods[M]["params"],
  ): Promise<Methods[M]["result"]>;
  raw(method: string, params: unknown): Promise<unknown>;
  readonly fixture: FixtureProject;
  readonly clock: { now: Date };
}
async function withServer(http: HttpClient, run: (context: Context) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "wb-citing-"));
  const fixture = await createFixtureProject(dir, { now: () => NOW });
  const clock = { now: NOW };
  const server = createWorkbenchServer({
    projectDir: fixture.projectDir,
    registry: fixture.registry,
    now: () => clock.now,
    watch: false,
    http,
    env: { SEMANTIC_SCHOLAR_API_KEY: "s2-key-0123456789" },
    credentialsPath: join(dir, "credentials.json"),
  });
  let id = 0;
  const raw = (method: string, params: unknown) =>
    server.handle({ id: `h${++id}`, method, params });
  try {
    await run({
      raw,
      fixture,
      clock,
      async call(method, params) {
        const response = await raw(method, params);
        assert.ok(response.ok, JSON.stringify(response));
        const result = response.result as never;
        assert.deepEqual(validateResult(method, result), [], `result of ${method}`);
        return result;
      },
    });
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
}

test("nothing is asked until a person does; then the sentences are kept with their date", async () => {
  const asked: { url: string; headers: unknown }[] = [];
  const http: HttpClient = {
    async get(url, init) {
      asked.push({ url, headers: init?.headers });
      return ANSWER;
    },
  };
  await withServer(http, async ({ call, raw }) => {
    assert.deepEqual(await call("library.source.citing", REF), {});
    assert.equal(asked.length, 0);
    // Asked twice at once, it is read once.
    const [first] = await Promise.all([
      call("library.source.citing.read", REF),
      call("library.source.citing.read", REF),
    ]);
    assert.equal(asked.length, 1);
    assert.match(asked[0]?.url ?? "", /DOI:10\.5555%2Fthesis\.1\/citations/);
    assert.deepEqual(asked[0]?.headers, { "x-api-key": "s2-key-0123456789" });
    assert.equal(first.read?.asOf, NOW.toISOString());
    assert.equal(first.read?.citations, 3);
    assert.deepEqual(
      first.read?.works.map(({ title }) => title),
      ["Compares", "Uses it"],
    );
    assert.deepEqual(await call("library.source.citing", REF), first);
    assert.equal(asked.length, 1);
    const unknown = await raw("library.source.citing", { qualifiedRef: "thesis:S-9999" });
    assert.ok(errorOf(unknown as never).code);
  });
});

test("a read that fails is said, and an earlier read stays", async () => {
  let answer: HttpResponse = { status: 500, headers: {}, body: "" };
  await withServer({ get: async () => answer }, async ({ call, clock }) => {
    const at = NOW.toISOString();
    assert.deepEqual(await call("library.source.citing.read", REF), {
      failed: { at, reason: "failed" },
    });
    answer = ANSWER;
    const good = await call("library.source.citing.read", REF);
    assert.equal(good.failed, undefined);
    clock.now = new Date(NOW.getTime() + 3_600_000);
    answer = { status: 404, headers: {}, body: "" };
    assert.deepEqual(await call("library.source.citing.read", REF), {
      read: good.read,
      failed: { at: clock.now.toISOString(), reason: "unknown_work" },
    });
  });
});

test("without a DOI or a network nothing is asked, and the reason is said", async () => {
  await withServer(refusingHttp(), async ({ call }) => {
    assert.deepEqual(await call("library.source.citing.read", REF), { blocked: "no-grant" });
    await call("library.source.edit", { ...REF, fields: {}, clear: ["doi"] });
    assert.deepEqual(await call("library.source.citing.read", REF), { blocked: "no-doi" });
  });
});

test("the agent reads what the person read, and what it reads itself is not kept", async () => {
  let requests = 0;
  const http: HttpClient = {
    async get() {
      requests++;
      return ANSWER;
    },
  };
  await withServer(http, async ({ call, fixture }) => {
    const ask = (requestBudget: number, more = {}) =>
      howCited(
        {
          workspace: fixture.projectDir,
          libraryRoot: fixture.thesisRoot,
          sourceId: "S-0001",
          requestBudget,
          ...more,
        },
        { env: {}, credentialsPath: join(fixture.projectDir, "none.json"), http, now: () => NOW },
      );
    assert.equal((await ask(0)).status, "not_read");
    assert.equal(requests, 0);
    const own = await ask(1, { limit: 1 });
    assert.ok(own.status === "read");
    assert.deepEqual(
      [own.from, own.withSentence, own.citations, own.omitted],
      ["provider", 2, 3, 1],
    );
    assert.match(own.note, /never means support or contradiction/);
    assert.deepEqual(await call("library.source.citing", REF), {});
    await call("library.source.citing.read", REF);
    const kept = await ask(0);
    assert.ok(kept.status === "read");
    assert.equal(kept.from, "snapshot");
    assert.equal(requests, 2);
    await assert.rejects(ask(11), /requestBudget/);
    await assert.rejects(ask(0, { sourceId: "S-9999" }), /does not exist/);
  });
});

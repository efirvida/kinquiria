import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { CREDENTIAL_NAMES } from "@kinquiria/discovery";
import { ScriptedDriver, SdkDriver, type SdkDriverOptions } from "@kinquiria/driver";
import { METHODS } from "./methods.js";
import { createPluginsService } from "./plugins.js";
import { type MethodName, type Methods, validateResult } from "./protocol.js";
import { createRoutingService } from "./routing.js";
import { createWorkbenchServer, type WorkbenchServerOptions } from "./server.js";
import { createSettingsStore } from "./settings.js";
import { errorOf, fakePackages, withHarness } from "./test-support.js";

const SECRET = "test-secret-never-expose-0123456789";
const ENV_SECRET = "environment-secret-never-expose-0123456789";

/** This oracle deliberately has no production redaction: a leaking method must fail it. */
function assertSecretFree(value: unknown) {
  const text = JSON.stringify(value);
  for (const secret of [SECRET, ENV_SECRET])
    assert.equal(text.includes(secret), false, "secret escaped");
  assert.doesNotMatch(text, /gentle-pi|posture|\b(scout|worker|verifier|critic|judge|writer)\b/i);
}

async function fixture(
  run: (f: {
    root: string;
    events: { event: string }[];
    call: <M extends MethodName>(method: M, params?: unknown) => Promise<Methods[M]["result"]>;
    raw: (
      method: string,
      params?: unknown,
    ) => ReturnType<ReturnType<typeof createWorkbenchServer>["handle"]>;
  }) => Promise<void>,
  options: Partial<WorkbenchServerOptions> = {},
) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "wb-settings-")));
  const server = createWorkbenchServer({
    projectDir: join(root, "project"),
    registry: join(root, "user", "libraries.json"),
    env: { TEST_SOURCE: ENV_SECRET },
    watch: false,
    ...options,
  });
  const events: { event: string }[] = [];
  server.subscribe((event) => events.push(event));
  const raw = (method: string, params: unknown = {}) =>
    server.handle({ id: "settings", method, params });
  const call = async <M extends MethodName>(method: M, params: unknown = {}) => {
    const response = await raw(method, params);
    assertSecretFree(response);
    assert.ok(response.ok, `${method}: ${JSON.stringify(response)}`);
    assert.deepEqual(validateResult(method, response.result), [], method);
    return response.result as Methods[M]["result"];
  };
  try {
    await run({ root, events, call, raw });
    assertSecretFree(events);
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
}

test("settings: defaults, per-value override and reset; needs-you cannot be disabled", () =>
  fixture(async ({ call, raw }) => {
    const defaults = await call("settings.get", { scope: "user" });
    assert.equal(defaults.values["notifications.needs_you.inApp"]?.value, true);
    await call("settings.set", { scope: "user", key: "manuscript.autoBuild", value: false });
    const over = await call("settings.set", {
      scope: "project",
      key: "manuscript.autoBuild",
      value: true,
    });
    assert.deepEqual(over.values["manuscript.autoBuild"], { value: true, overridden: true });
    const reset = await call("settings.set", {
      scope: "project",
      key: "manuscript.autoBuild",
      reset: true,
    });
    assert.deepEqual(reset.values["manuscript.autoBuild"], { value: false, overridden: false });
    const before = await call("settings.get", { scope: "project" });
    for (const params of [
      { key: "notifications.needs_you.inApp", value: false },
      { key: "SCOPUS_API_KEY", value: SECRET },
      {
        key: "notifications.quietHours",
        value: { enabled: true, start: "25:00", end: "07:00", days: [1] },
      },
    ]) {
      const response = await raw("settings.set", { scope: "project", ...params });
      assert.equal(response.ok, false);
      assertSecretFree(response);
      assert.deepEqual(await call("settings.get", { scope: "project" }), before);
    }
  }));

test("routing: seven kinds and any work, the ceiling, several reviewers with their warning, and reset", () =>
  fixture(async ({ call, raw }) => {
    const row = async (kind: string) =>
      (await call("routing.get", { scope: "project" })).rows.find(
        (r: { kind: string }) => r.kind === kind,
      );
    const initial = await call("routing.get", { scope: "project" });
    assert.deepEqual(
      initial.rows.map((r: { kind: string }) => r.kind),
      [
        "conversation",
        "searching",
        "reading",
        "analysis",
        "writing",
        "reviewing",
        "judging",
        "any",
      ],
    );
    assert.equal((await row("conversation"))?.thinking.value, "medium");
    assert.equal((await row("writing"))?.thinking.value, null, "as each task needs");
    const model = { provider: "openai", id: "gpt-fixture", family: "gpt" };
    await call("settings.set", { scope: "user", key: "thinkingCeiling", value: "low" });
    // The agent's own model has nothing to go back to; a kind of work goes back to the agent's.
    await call("routing.set", { scope: "project", kind: "conversation", model });
    assert.equal((await row("conversation"))?.model.overridden, false);
    await call("routing.set", { scope: "project", kind: "reading", models: [model] });
    assert.equal((await row("reading"))?.models.overridden, true);
    // The conversation has one model, and the work that is handed over a list of those that may do it.
    assert.equal((await raw("routing.set", { scope: "user", kind: "reading", model })).ok, false);
    const list = { scope: "user", kind: "conversation", models: [model] };
    assert.equal((await raw("routing.set", list)).ok, false);
    await call("routing.set", {
      scope: "user",
      kind: "reviewing",
      models: [{ ...model, id: "gpt-default" }],
    });
    await call("routing.set", {
      scope: "project",
      kind: "reviewing",
      models: [model, { ...model, id: "gpt-other" }],
      thinking: "high",
    });
    const reviewing = await row("reviewing");
    assert.deepEqual(reviewing?.models, {
      value: [model, { ...model, id: "gpt-other" }],
      overridden: true,
    });
    assert.equal(reviewing?.thinking.value, "low");
    assert.match(reviewing?.warning ?? "", /same family/);
    await call("routing.set", { scope: "project", kind: "reviewing", reset: true });
    assert.equal((await row("reviewing"))?.models.overridden, false);
  }));

test("routing: choices stored under the twelve older kinds move to the seven, and a newer choice stands", () =>
  fixture(async ({ root, call }) => {
    const model = (id: string) => ({ provider: "openai", id, family: "gpt" });
    mkdirSync(join(root, "user"), { recursive: true });
    writeFileSync(
      join(root, "user", "settings.json"),
      JSON.stringify({
        routing: {
          literature_search: { model: model("search") },
          extraction: { model: model("old-read") },
          reading: { model: model("new-read") },
          code_writing: { model: model("code"), thinking: "high" },
          verification: { model: model("a"), secondModel: model("b") },
          method_review: { model: model("b"), secondModel: model("c") },
          review_comparison: { model: model("weigh") },
          code_review: { model: model("dropped") },
        },
      }),
    );
    const { rows } = await call("routing.get", { scope: "user" });
    const of = (kind: string) => rows.find((r: { kind: string }) => r.kind === kind);
    const ids = (kind: string) => of(kind)?.models.value.map((m: { id: string }) => m.id);
    assert.deepEqual(["searching", "reading", "analysis", "any"].map(ids), [
      ["search"],
      ["new-read"],
      ["code"],
      [],
    ]);
    assert.equal(of("analysis")?.thinking.value, "high");
    assert.deepEqual(
      of("reviewing")?.models.value.map((m: { id: string }) => m.id),
      ["a", "b", "c"],
    );
    assert.deepEqual(
      of("judging")?.models.value.map((m: { id: string }) => m.id),
      ["weigh"],
    );
    assert.doesNotMatch(JSON.stringify(rows), /dropped/);
  }));

test("routing: the models that light and hard tasks had may now do any work, the agent's among them", () =>
  fixture(async ({ root, call }) => {
    const model = (id: string) => ({ provider: "openai", id, family: "gpt" });
    mkdirSync(join(root, "user"), { recursive: true });
    const file = join(root, "user", "settings.json");
    const store = (routing: object) => writeFileSync(file, JSON.stringify({ routing }));
    const any = async () =>
      (await call("routing.get", { scope: "user" })).rows
        .find((r: { kind: string }) => r.kind === "any")
        ?.models.value.map((m: { id: string }) => m.id);
    store({
      conversation: { model: model("talk") },
      light: { model: model("small") },
      hard: { model: model("talk") },
      writing: { model: null },
    });
    assert.deepEqual(await any(), ["small", "talk"]);
    const answers = async () => (await call("routing.get", { scope: "user" })).answers?.id;
    assert.equal(await answers(), "talk");
    // With none for the conversation, one of any work answers it, and that is what is said.
    store({ any: { models: [model("small")] } });
    assert.equal(await answers(), "small");
    store({});
    assert.equal(await answers(), undefined);
    store({ conversation: { model: model("talk") }, light: { model: null } });
    assert.deepEqual(await any(), []);
    // A project that had only the model for hard tasks goes on using the person's for the rest.
    store({ conversation: { model: model("mid") }, light: { model: model("small") } });
    const own = join(root, "project", ".kinquiria");
    mkdirSync(own, { recursive: true });
    writeFileSync(
      join(own, "settings.json"),
      JSON.stringify({ routing: { hard: { model: model("dear") } } }),
    );
    const { rows } = await call("routing.get", { scope: "project" });
    assert.deepEqual(
      rows
        .find((r: { kind: string }) => r.kind === "any")
        ?.models.value.map((m: { id: string }) => m.id)
        .sort(),
      ["dear", "mid", "small"],
    );
  }));

test("routing: one question takes a model that can be used now, while there is one", () =>
  fixture(async ({ root }) => {
    const model = (provider: string) => ({ provider, id: "m", family: "f" });
    const store = createSettingsStore({ dataDir: join(root, "user") });
    store.setRoute({ scope: "user", kind: "reading", models: [model("near"), model("far")] });
    const price = ({ provider }: { provider: string }) => (provider === "far" ? 9 : 1);
    const chosen = (reached: (one: { provider: string }) => boolean) =>
      createRoutingService(store, price, reached).usual("reading").model?.provider;
    assert.equal(
      chosen(() => true),
      "far",
    );
    assert.equal(
      chosen(({ provider }) => provider === "near"),
      "near",
    );
    assert.equal(
      chosen(() => false),
      "far",
      "with none, it is the one that is said to be missing",
    );
  }));

test("plugins: two that are installed at once wait for each other, and a refusal of the disk is said in words", async () => {
  const kept = new Set<string>();
  let refuses = false;
  const port = {
    ...fakePackages(),
    any: () => true,
    list: async () => [...kept].map((source) => ({ source, installedPath: `/p/${source}` })),
    // As npm does: what there is is read at the start, and all of it is written at the end.
    install: async (source: string) => {
      if (refuses)
        throw new Error(
          "node npm-cli.js install failed with code 1:\nnpm error code EACCES\nnpm error syscall mkdir\nnpm error path /p",
        );
      const before = [...kept];
      await new Promise((resolve) => setTimeout(resolve, 20));
      kept.clear();
      for (const one of [...before, source]) kept.add(one);
    },
    load: async (paths: readonly string[]) => ({
      entries: paths.map((id) => ({ id, name: id, authMethods: [], models: [] })) as never,
      errors: [],
    }),
  };
  const service = createPluginsService({ port, env: {}, online: () => true });
  await Promise.all([service.install({ name: "pi-a" }), service.install({ name: "pi-b" })]);
  assert.deepEqual([...kept], ["npm:pi-a", "npm:pi-b"]);
  refuses = true;
  await assert.rejects(service.install({ name: "pi-c" }), /does not let the application write/);
});

test("source credentials: every declared name, owner-only storage, named environment only, discovery consumes it", () =>
  fixture(async ({ root, call, raw }) => {
    for (const name of CREDENTIAL_NAMES) {
      await call("sources.credentials.set", { name, credential: { kind: "value", value: SECRET } });
    }
    const result = await call("sources.credentials.list");
    assert.equal(result.credentials.length, CREDENTIAL_NAMES.length);
    assert.ok(result.credentials.every((c: { set: boolean }) => c.set));
    const path = join(root, "user", "secrets", "credentials.json");
    // Windows has no such modes.
    if (process.platform !== "win32") {
      assert.equal(statSync(path).mode & 0o777, 0o600);
      assert.equal(statSync(join(root, "user", "secrets")).mode & 0o777, 0o700);
    }
    await call("sources.credentials.set", {
      name: "SCOPUS_API_KEY",
      credential: { kind: "environment", name: "TEST_SOURCE" },
    });
    assert.equal(readFileSync(path, "utf8").includes(ENV_SECRET), false);
    assert.ok(readFileSync(path, "utf8").includes("TEST_SOURCE"));
    const discovery = await call("discover.providers");
    assert.equal(
      discovery.providers.find((p: { id: string }) => p.id === "scopus")?.keyState,
      "set",
    );
    const before = readFileSync(path, "utf8");
    assert.equal(
      (
        await raw("sources.credentials.set", {
          scope: "project",
          name: "SCOPUS_API_KEY",
          credential: { kind: "value", value: SECRET },
        })
      ).ok,
      false,
    );
    assert.equal(readFileSync(path, "utf8"), before);
    for (const name of CREDENTIAL_NAMES) await call("sources.credentials.clear", { name });
    assertSecretFree(readFileSync(path, "utf8"));
  }));

test(
  "credentials: unsafe modes are refused without a leak or mutation",
  { skip: process.platform === "win32" && "its files have no mode" },
  () =>
    fixture(async ({ root, call, raw }) => {
      await call("sources.credentials.set", {
        name: "SCOPUS_API_KEY",
        credential: { kind: "value", value: SECRET },
      });
      const path = join(root, "user", "secrets", "credentials.json");
      const before = readFileSync(path, "utf8");
      chmodSync(path, 0o644);
      const response = await raw("sources.credentials.list");
      assert.equal(response.ok, false);
      assertSecretFree(response);
      assert.equal(readFileSync(path, "utf8"), before);
    }),
);

test("project files containing credentials are refused, not silently ignored", () =>
  fixture(async ({ root, raw }) => {
    const dir = layoutPath(join(root, "project"), "applicationFolder");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "settings.json"),
      JSON.stringify({ credentials: { SCOPUS_API_KEY: SECRET } }),
    );
    const response = await raw("settings.get", { scope: "project" });
    assert.equal(response.ok, false);
    assertSecretFree(response);
    if (!response.ok) assert.equal(response.error.code, "rejected");
  }));

test("providers: four auth methods, explicit offline actions, editing and disconnect; no fake inventory", () =>
  fixture(async ({ root, call, raw }) => {
    const before = await call("providers.list");
    assert.ok(before.providers.every((p: { status: string }) => p.status === "Not connected"));
    const connected = await call("providers.connect", {
      id: "openai",
      authMethod: "api_key",
      credential: { kind: "value", value: SECRET },
    });
    assert.equal(connected.status, "ok");
    assert.equal(connected.provider.status, "Connected");
    assert.equal(connected.provider.modelCount, 0);
    for (const method of ["providers.test", "providers.refreshModels"] as const)
      assert.equal((await call(method, { id: "openai" })).status, "offline");
    assert.equal(
      (await call("providers.connect", { id: "anthropic", authMethod: "subscription" })).status,
      "not_available",
    );
    await call("providers.connect", {
      id: "ollama",
      authMethod: "local",
      baseUrl: "http://127.0.0.1:11434/v1",
    });
    await call("providers.connect", {
      id: "compatible",
      authMethod: "compatible",
      baseUrl: "https://models.example/v1",
    });
    await call("providers.edit", {
      id: "openai",
      authMethod: "api_key",
      credential: { kind: "environment", name: "TEST_SOURCE" },
    });
    const list = await call("providers.list");
    assert.equal(
      list.providers.find((p: { id: string }) => p.id === "openai")?.credential.environment,
      "TEST_SOURCE",
    );
    await call("providers.disconnect", { id: "openai" });
    assert.equal(
      (await call("providers.list")).providers.find((p: { id: string }) => p.id === "openai")
        ?.status,
      "Not connected",
    );
    assert.equal(
      (
        await raw("providers.connect", {
          id: "ollama",
          authMethod: "local",
          baseUrl: "https://remote.example",
        })
      ).ok,
      false,
    );
    // No key may escape the vault into ordinary persisted settings or provider metadata.
    for (const name of readdirSync(join(root, "user"))) {
      const path = join(root, "user", name);
      if (statSync(path).isFile()) assertSecretFree(readFileSync(path, "utf8"));
    }
    assert.equal((await call("settings.tools")).status, "not_available");
    // This project has no library to index.
    assert.equal((await call("settings.index")).status, "not_available");
    assert.equal(existsSync(join(root, "project", "credentials.json")), false);
  }));

test("secrecy oracle detects a method accidentally returning a stored value (mutation check)", () => {
  for (const method of Object.keys(METHODS))
    assert.throws(
      () => assertSecretFree({ id: "x", ok: true, method, result: { value: SECRET } }),
      /secret escaped/,
    );
});

test("provider fakes: offline sends zero requests, explicit refresh preserves context and errors reveal no key", async () => {
  let online = false;
  let sent = 0;
  let error = false;
  const network = {
    online: () => online,
    test: async () => {
      sent++;
      if (error) throw new Error(SECRET);
    },
    models: async () => {
      sent++;
      return [{ id: "fixture", name: "Fixture", family: "fixture", contextWindow: 32768 }];
    },
  };
  await fixture(
    async ({ call }) => {
      await call("providers.connect", {
        id: "openai",
        authMethod: "api_key",
        credential: { kind: "value", value: SECRET },
      });
      assert.equal(sent, 0);
      for (const method of ["providers.test", "providers.refreshModels"] as const)
        assert.equal((await call(method, { id: "openai" })).status, "offline");
      assert.equal(sent, 0);
      online = true;
      const refreshed = await call("providers.refreshModels", { id: "openai" });
      assert.equal(sent, 1);
      assert.equal(refreshed.provider.modelCount, 1);
      assert.equal(refreshed.provider.models[0]?.contextWindow, 32768);
      error = true;
      assert.equal((await call("providers.test", { id: "openai" })).provider.status, "Error");
      assert.equal(sent, 2);
    },
    { providerNetwork: network },
  );
});

test("driver creation reads current user credentials and effective routing, never a prompt or project credential", async (t) => {
  const created: SdkDriverOptions[] = [];
  t.mock.method(SdkDriver, "create", async (options: SdkDriverOptions) => {
    created.push(options);
    return ScriptedDriver.create(
      { version: 1, steps: [] },
      options.onDialog,
    ) as unknown as SdkDriver;
  });
  await fixture(async ({ call, raw }) => {
    assert.deepEqual(await call("agent.status"), {
      available: false,
      setUp: false,
      reason: "No agent is connected.",
    });
    await call("providers.connect", {
      id: "openai",
      authMethod: "api_key",
      credential: { kind: "environment", name: "TEST_SOURCE" },
    });
    await call("routing.set", {
      scope: "user",
      kind: "conversation",
      model: { provider: "openai", id: "fixture", family: "fixture" },
      thinking: "high",
    });
    await call("settings.set", { scope: "project", key: "thinkingCeiling", value: "low" });
    assert.deepEqual(await call("agent.status"), { available: true, setUp: true, local: false });
    const { sessionId } = await call("agent.session.create", { kind: "research" });
    assert.equal(created.length, 1);
    assert.equal(created[0]?.credentials?.openai, ENV_SECRET);
    assert.equal(created[0]?.model.id, "fixture");
    assert.equal(created[0]?.thinkingLevel, "low");
    assert.equal((await raw("agent.prompt", { sessionId, text: ENV_SECRET })).ok, false);
    assert.deepEqual((await call("agent.transcript", { sessionId })).items, []);
    await call("providers.disconnect", { id: "openai" });
    assert.equal((await call("agent.status")).available, false);
  });
});

test("the model of each kind of work reaches the driver and the delegated work; one out of reach blocks it", async (t) => {
  const created: SdkDriverOptions[] = [];
  t.mock.method(SdkDriver, "create", async (options: SdkDriverOptions) => {
    created.push(options);
    return ScriptedDriver.create(
      { version: 1, steps: [] },
      options.onDialog,
    ) as unknown as SdkDriver;
  });
  type Route = { models: string[]; thinking?: string; ceiling: string; blocked?: string };
  const route = (kind: string) =>
    (
      (globalThis as Record<symbol, unknown>)[Symbol.for("kinquiria.delegated-work")] as (
        kind: string,
      ) => Route
    )(kind);
  await fixture(async ({ call }) => {
    const connect = (id: string) =>
      call("providers.connect", {
        id,
        authMethod: "api_key",
        credential: { kind: "environment", name: "TEST_SOURCE" },
      });
    const model = (provider: string, id: string) => ({ provider, id, family: id });
    const set = (kind: string, rest: object) =>
      call("routing.set", { scope: "user", kind, ...rest });
    await connect("openai");
    await connect("anthropic");
    await set("conversation", { model: model("openai", "talk") });
    await set("writing", { models: [model("anthropic", "pen")], thinking: "high" });
    await set("reviewing", { models: [model("openai", "a"), model("anthropic", "b")] });
    await call("agent.session.create", { kind: "research" });
    // The independent judges take the model of their own row, not that of another.
    const judge = (globalThis as Record<symbol, unknown>)[Symbol.for("kinquiria.judge-model")] as (
      kind: string,
    ) => { id: string } | undefined;
    await set("searching", { models: [model("openai", "searcher")] });
    await set("reading", { models: [model("anthropic", "reader")] });
    assert.deepEqual([judge("searching")?.id, judge("reading")?.id], ["searcher", "reader"]);
    for (const kind of ["searching", "reading"]) await set(kind, { reset: true });
    assert.deepEqual(Object.keys(created[0]?.credentials ?? {}).sort(), ["anthropic", "openai"]);
    assert.deepEqual(route("writing"), {
      models: ["anthropic/pen"],
      thinking: "high",
      ceiling: "high",
    });
    assert.deepEqual(route("reviewing").models, ["openai/a", "anthropic/b"]);
    assert.deepEqual(route("reading").models, [], "the agent's own");
    // With none of its own, a kind of work takes those of any work; who reviews never does.
    const any = [model("openai", "small"), model("anthropic", "big")];
    await set("any", { models: any, thinking: "low" });
    assert.deepEqual(route("reading"), {
      models: ["openai/small", "anthropic/big"],
      thinking: "low",
      ceiling: "high",
    });
    assert.deepEqual(route("writing").models, ["anthropic/pen"], "what was chosen stands");
    await set("reviewing", { reset: true });
    assert.deepEqual(route("reviewing"), { models: [], ceiling: "high" });
    // Of those that may do it, the ones that can be used are enough; with none, the work is not done.
    await set("any", { models: [model("google", "far"), ...any] });
    assert.deepEqual(route("reading").models, ["openai/small", "anthropic/big"]);
    await set("any", { models: [model("google", "far")], thinking: null });
    assert.match(route("reading").blocked ?? "", /for any work, far, .*connect google/);
    // Settings are read when the work is handed over, not when the session opened.
    await set("writing", { models: [model("openai", "other")], thinking: null });
    assert.deepEqual(route("writing"), { models: ["openai/other"], ceiling: "high" });
    await set("judging", { models: [model("google", "far")] });
    assert.match(route("judging").blocked ?? "", /connect google/);
  });
});

test("providers: sign-in with a subscription account returns the page to open and connects once it finishes", () => {
  let finish: () => void = () => {};
  let signedOut = false;
  return fixture(
    async ({ call }) => {
      const started = await call("providers.signIn", { id: "openai" });
      assert.equal(started.status, "ok");
      assert.equal(started.authUrl, "https://auth.openai.com/oauth/authorize?x=1");
      assert.equal(started.provider.status, "Checking");
      finish();
      await new Promise((resolve) => setTimeout(resolve, 20));
      const row = (await call("providers.list")).providers.find(
        (p: { id: string }) => p.id === "openai",
      );
      assert.equal(row?.status, "Connected");
      assert.equal(row?.authMethod, "subscription");
      const refreshed = await call("providers.refreshModels", { id: "openai" });
      assert.equal(refreshed.status, "ok");
      assert.equal(refreshed.provider.models[0]?.id, "gpt-test");
      assert.equal((await call("providers.signIn", { id: "google" })).status, "not_available");
      await call("providers.disconnect", { id: "openai" });
      assert.equal(signedOut, true);
    },
    {
      providerNetwork: { online: () => true, test: async () => {}, models: async () => [] },
      catalog: [
        {
          id: "openai",
          name: "OpenAI",
          apiKey: true,
          signIn: { subscription: true, label: "Sign in with ChatGPT" },
          baseUrl: undefined,
          models: [{ id: "gpt-test", name: "GPT test", contextWindow: 1000 }],
        },
        {
          id: "google",
          name: "Google",
          apiKey: true,
          signIn: undefined,
          baseUrl: undefined,
          models: [],
        },
      ],
      subscriptions: {
        signIn: (_p, _path, onUrl, _signal, _plugins) =>
          new Promise<void>((resolve) => {
            onUrl("https://auth.openai.com/oauth/authorize?x=1");
            finish = resolve;
          }),
        signedIn: async () => true,
        signOut: async () => {
          signedOut = true;
        },
      },
    },
  );
});

test("plugins: only the app's own packages count; a plugin's providers join the list and leave with it", () =>
  fixture(
    async ({ root, call, raw }) => {
      const path = join(root, "acme.js");
      writeFileSync(path, "export default () => {};");
      assert.equal((await raw("plugins.add", { path: "npm:acme" })).ok, false);
      assert.equal((await raw("plugins.add", { path: "relative/acme.js" })).ok, false);
      assert.equal((await raw("plugins.add", { path: join(root, "missing.js") })).ok, false);
      assert.equal((await raw("plugins.install", { name: "../escape" })).ok, false);
      const added = await call("plugins.add", { path });
      assert.deepEqual(added.plugins, [{ id: path, name: "acme", providers: ["Acme AI"] }]);
      const acme = (await call("providers.list")).providers.find(
        (p: { id: string }) => p.id === "acme",
      );
      assert.deepEqual(acme?.methods, ["api_key"]);
      await call("providers.connect", {
        id: "acme",
        authMethod: "api_key",
        credential: { kind: "value", value: SECRET },
      });
      const found = await call("plugins.search", { query: "acme" });
      assert.deepEqual(found.results, [
        { name: "pi-acme-provider", version: "1.0.0", description: "Acme AI", installed: false },
      ]);
      const installed = await call("plugins.install", { name: "pi-acme-provider" });
      assert.deepEqual(
        installed.plugins.map((p: { name: string }) => p.name),
        ["acme", "pi-acme-provider"],
      );
      assert.equal((await call("plugins.search", { query: "acme" })).results[0]?.installed, true);
      await call("plugins.remove", { id: "npm:pi-acme-provider" });
      assert.deepEqual((await call("plugins.remove", { id: path })).plugins, []);
      assert.equal(
        (await call("providers.list")).providers.some((p: { id: string }) => p.id === "acme"),
        false,
      );
    },
    {
      providerNetwork: { online: () => true, test: async () => {}, models: async () => [] },
      packages: fakePackages(),
    },
  ));

test("plugins: a plugin is offered only when the program it drives is on this machine, and not twice", () =>
  fixture(
    async ({ call }) => {
      assert.deepEqual((await call("plugins.detect")).detected, []);
    },
    { env: { PATH: "" } },
  ));

test("plugins: searching and installing refuse offline and never touch a package", () =>
  fixture(async ({ raw }) => {
    assert.equal((await raw("plugins.search", { query: "x" })).ok, false);
    assert.equal((await raw("plugins.install", { name: "pi-x" })).ok, false);
  }));

test("the app's own settings, credentials and plugins live in a hidden home folder, not beside any project", async () => {
  const root = await mkdtemp(join(tmpdir(), "wb-home-"));
  const home = join(root, ".kinquiria");
  const server = createWorkbenchServer({
    projectDir: join(root, "anywhere", "project"),
    env: { KINQUIRIA_HOME: home },
    watch: false,
  });
  try {
    const response = await server.handle({
      id: "home",
      method: "providers.connect",
      params: { id: "ollama", authMethod: "local", baseUrl: "http://127.0.0.1:11434" },
    });
    assert.ok(response.ok);
    assert.ok(existsSync(join(home, "providers.json")));
    assert.equal(existsSync(join(root, "anywhere", "project", "providers.json")), false);
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("providers: a plugin provider already signed in on this machine connects with one press and no key", () =>
  fixture(
    async ({ call }) => {
      const row = () =>
        call("providers.list").then((l) =>
          l.providers.find((p: { id: string }) => p.id === "bridge"),
        );
      assert.deepEqual((await row())?.methods, ["subscription"]);
      const answer = await call("providers.signIn", { id: "bridge" });
      assert.equal(answer.status, "ok");
      assert.equal(answer.authUrl, undefined);
      assert.match(answer.reason ?? "", /Claude Code login/);
      assert.equal((await row())?.status, "Connected");
      assert.equal(
        (await call("providers.refreshModels", { id: "bridge" })).provider.modelCount,
        1,
      );
    },
    {
      providerNetwork: { online: () => true, test: async () => {}, models: async () => [] },
      catalog: [
        {
          id: "bridge",
          name: "Pi Claude",
          apiKey: true,
          signIn: undefined,
          baseUrl: undefined,
          ambient: "Claude Code login",
          models: [{ id: "claude-x", name: "Claude X", contextWindow: 1000 }],
        },
      ],
    },
  ));

test("providers: registering a provider reads its models at once; offline it still saves", async () => {
  const seen: string[] = [];
  const network = {
    online: () => true,
    test: async () => {},
    models: async () => {
      seen.push("models");
      return [{ id: "gpt-x", name: "GPT X", family: "gpt" }];
    },
  };
  await fixture(
    async ({ call }) => {
      const connected = await call("providers.connect", {
        id: "openai",
        authMethod: "api_key",
        credential: { kind: "value", value: SECRET },
      });
      assert.equal(connected.status, "ok");
      assert.equal(connected.provider.modelCount, 1);
      assert.deepEqual(seen, ["models"]);
    },
    { providerNetwork: network },
  );
});

test("providers: plugins that finish loading after startup announce it, so the list is read again", async () => {
  const root = await mkdtemp(join(tmpdir(), "wb-late-"));
  const late = fakePackages();
  await late.addLocal("/fake/late");
  const server = createWorkbenchServer({
    projectDir: join(root, "project"),
    registry: join(root, "user", "libraries.json"),
    watch: false,
    packages: { ...late, any: () => true },
  });
  const events: string[] = [];
  server.subscribe((e) => events.push(e.event));
  try {
    for (let i = 0; i < 100 && !events.includes("providers.changed"); i++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    assert.ok(events.includes("providers.changed"));
    const list = await server.handle({ id: "late", method: "providers.list", params: {} });
    const providers = (list as { result: { providers: { id: string }[] } }).result.providers;
    assert.ok(providers.some((p) => p.id === "acme"));
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("agent.status tells a model that was never set up from one that cannot be used now, and every change of a provider is announced", async () => {
  let works = true;
  const network = {
    online: () => true,
    test: async () => {
      if (!works) throw new Error("401");
    },
    models: async () => [{ id: "fixture", name: "Fixture", family: "fixture" }],
  };
  await fixture(
    async ({ call, events }) => {
      const told = () => events.filter(({ event }) => event === "providers.changed").length;
      const changes = async (work: () => Promise<unknown>) => {
        const before = told();
        await work();
        assert.ok(told() > before, "the change is announced");
        return await call("agent.status");
      };
      assert.equal((await call("agent.status")).setUp, false);
      const connected = await changes(() =>
        call("providers.connect", {
          id: "openai",
          authMethod: "api_key",
          credential: { kind: "value", value: SECRET },
        }),
      );
      assert.deepEqual(connected, { available: true, setUp: true, local: false });
      works = false;
      assert.deepEqual(await changes(() => call("providers.test", { id: "openai" })), {
        available: false,
        setUp: true,
        reason: "Provider request failed; check the key and endpoint.",
        cause: "failed",
      });
      // One model that works is enough, and one of this computer needs no network.
      const both = await changes(() =>
        call("providers.connect", {
          id: "ollama",
          authMethod: "local",
          baseUrl: "http://127.0.0.1:11434",
        }),
      );
      assert.deepEqual(both, { available: true, setUp: true, local: true });
      await changes(() => call("providers.disconnect", { id: "ollama" }));
      assert.equal((await call("agent.status")).cause, "failed");
      const none = await changes(() => call("providers.disconnect", { id: "openai" }));
      assert.equal(none.setUp, false);
    },
    { providerNetwork: network },
  );
});

test("agent.status says at once that the plugin of the model still loads, and what became of it", async () => {
  const root = await mkdtemp(join(tmpdir(), "wb-plugin-status-"));
  const configDir = join(root, "user");
  mkdirSync(configDir, { recursive: true });
  writeFileSync(
    join(configDir, "providers.json"),
    JSON.stringify({ acme: { id: "acme", authMethod: "api_key", connected: true, models: [] } }),
  );
  let settle: (outcome: "loads" | "fails") => void = () => {};
  const outcome = new Promise<"loads" | "fails">((resolve) => {
    settle = resolve;
  });
  const late = fakePackages();
  await late.addLocal("/fake/late");
  const server = createWorkbenchServer({
    projectDir: join(root, "project"),
    registry: join(configDir, "libraries.json"),
    watch: false,
    packages: {
      ...late,
      any: () => true,
      load: async (paths) => {
        if ((await outcome) === "loads") return late.load(paths);
        return { entries: [], errors: [{ path: "/fake/late", message: "broken" }] };
      },
    },
  });
  const status = async () =>
    (
      (await server.handle({ id: "status", method: "agent.status", params: {} })) as {
        result: object;
      }
    ).result;
  const changed = new Promise<void>((resolve) => {
    server.subscribe((event) => {
      if (event.event === "providers.changed") resolve();
    });
  });
  try {
    assert.deepEqual(await status(), {
      available: false,
      setUp: true,
      reason: "The plugin that brings the model is loading.",
      cause: "loading",
    });
    settle("fails");
    await changed;
    assert.deepEqual(await status(), {
      available: false,
      setUp: true,
      reason: "The plugin that brings the model could not be loaded.",
      cause: "failed",
    });
  } finally {
    settle("fails");
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("plugins: installing a plugin whose provider is already signed in connects it and reads its models", () =>
  fixture(
    async ({ call }) => {
      await call("plugins.install", { name: "pi-bridge" });
      const row = (await call("providers.list")).providers.find(
        (p: { id: string }) => p.id === "bridge",
      );
      assert.equal(row?.status, "Connected");
      assert.equal(row?.modelCount, 1);
    },
    {
      providerNetwork: { online: () => true, test: async () => {}, models: async () => [] },
      packages: {
        ...fakePackages(),
        load: async () => ({
          entries: [
            {
              id: "bridge",
              name: "Pi Claude",
              apiKey: true,
              signIn: undefined,
              baseUrl: undefined,
              ambient: "Claude Code login",
              models: [{ id: "claude-x", name: "Claude X", contextWindow: 1000 }],
            },
          ],
          errors: [],
        }),
      },
    },
  ));

test("providers: a plugin provider already signed in is connected once at startup, and stays disconnected when the person disconnects it", async () => {
  const root = await mkdtemp(join(tmpdir(), "wb-ambient-"));
  const packages = fakePackages();
  await packages.addLocal("/fake/bridge");
  const make = () =>
    createWorkbenchServer({
      projectDir: join(root, "project"),
      registry: join(root, "user", "libraries.json"),
      watch: false,
      providerNetwork: { online: () => true, test: async () => {}, models: async () => [] },
      packages: {
        ...packages,
        any: () => true,
        load: async () => ({
          entries: [
            {
              id: "bridge",
              name: "Pi Claude",
              apiKey: true,
              signIn: undefined,
              baseUrl: undefined,
              ambient: "Claude Code login",
              models: [{ id: "claude-x", name: "Claude X", contextWindow: 1000 }],
            },
          ],
          errors: [],
        }),
      },
    });
  const status = async (server: ReturnType<typeof make>) => {
    const r = (await server.handle({ id: "s", method: "providers.list", params: {} })) as {
      result: { providers: { id: string; status: string }[] };
    };
    return r.result.providers.find((p) => p.id === "bridge")?.status;
  };
  const wait = async (server: ReturnType<typeof make>, want: string) => {
    for (let i = 0; i < 100 && (await status(server)) !== want; i++)
      await new Promise((resolve) => setTimeout(resolve, 20));
  };
  const first = make();
  try {
    await wait(first, "Connected");
    assert.equal(await status(first), "Connected");
    await first.handle({ id: "d", method: "providers.disconnect", params: { id: "bridge" } });
  } finally {
    await first.close();
  }
  const second = make();
  try {
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(await status(second), "Not connected");
  } finally {
    await second.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("providers: one whose plugin no longer offers the way it was signed in is said as it is, and the rest is still looked at", async () => {
  const root = await mkdtemp(join(tmpdir(), "wb-no-login-"));
  const packages = fakePackages();
  await packages.addLocal("/fake/bridge");
  const make = (login: { ambient?: string; apiKey: boolean }) =>
    createWorkbenchServer({
      projectDir: join(root, "project"),
      registry: join(root, "user", "libraries.json"),
      watch: false,
      providerNetwork: { online: () => true, test: async () => {}, models: async () => [] },
      packages: {
        ...packages,
        any: () => true,
        load: async () => ({
          entries: [
            {
              id: "bridge",
              name: "Pi Claude",
              signIn: undefined,
              baseUrl: undefined,
              ...login,
              models: [{ id: "claude-x", name: "Claude X", contextWindow: 1000 }],
            },
          ],
          errors: [],
        }),
      },
    });
  type Listed = { providers: { id: string; status: string; reason?: string }[] };
  const list = async (server: ReturnType<typeof make>) =>
    (await server.handle({ id: "s", method: "providers.list", params: {} })) as {
      result?: Listed;
      error?: { message: string };
    };
  const bridge = async (server: ReturnType<typeof make>) =>
    (await list(server)).result?.providers.find((one) => one.id === "bridge");
  const first = make({ ambient: "Claude Code login", apiKey: true });
  try {
    for (let i = 0; i < 100 && (await bridge(first))?.status !== "Connected"; i++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal((await bridge(first))?.status, "Connected");
  } finally {
    await first.close();
  }
  // The login of the other program is gone: with no way left to sign in, and with a key as the only way.
  for (const login of [{ apiKey: false }, { apiKey: true }]) {
    const next = make(login);
    try {
      for (let i = 0; i < 100 && (await bridge(next)) === undefined; i++)
        await new Promise((resolve) => setTimeout(resolve, 20));
      const listed = await list(next);
      assert.equal(listed.error, undefined, "the list of providers answers");
      const row = await bridge(next);
      assert.equal(row?.status, "Not connected");
      assert.match(row?.reason ?? "", /signed in is not offered/);
      const tested = (await next.handle({
        id: "t",
        method: "providers.test",
        params: { id: "bridge" },
      })) as { result?: { status: string } };
      assert.equal(tested.result?.status, "not_available");
      const ready = (await next.handle({ id: "r", method: "startup.readiness", params: {} })) as {
        result?: { provider: { connected: unknown[] } };
        error?: { message: string };
      };
      assert.equal(ready.error, undefined, "the computer is looked at");
      assert.deepEqual(ready.result?.provider.connected, []);
    } finally {
      await next.close();
    }
  }
  await rm(root, { recursive: true, force: true });
});

// ADR-0053: the notebook kernel's limits are stored settings (in seconds) with exact ranges; nothing is clamped.
const KERNEL_RANGES = [
  ["notebook.idleSeconds", 1800, 60, 21600, "1 min", "6 h"],
  ["notebook.cellSeconds", 600, 10, 86400, "10 s", "24 h"],
] as const;

test("notebook kernel settings: defaults from ADR-0053, both range ends accepted, outside refused with the range", () =>
  fixture(async ({ call, raw }) => {
    const before = await call("settings.get", { scope: "user" });
    for (const [key, fallback, low, high, lowText, highText] of KERNEL_RANGES) {
      assert.deepEqual(before.values[key], { value: fallback, overridden: false }, key);
      for (const ok of [low, high]) {
        const set = await call("settings.set", { scope: "user", key, value: ok });
        assert.equal(set.values[key]?.value, ok, key);
      }
      for (const bad of [low - 1, high + 1]) {
        const refused = await raw("settings.set", { scope: "user", key, value: bad });
        assert.equal(refused.ok, false, `${key}=${bad}`);
        const message = JSON.stringify(refused);
        assert.ok(message.includes(`between ${lowText} and ${highText}`), message);
      }
      for (const bad of [1.5, "10", true, -1, 0, Number.NaN]) {
        const refused = await raw("settings.set", { scope: "user", key, value: bad });
        assert.equal(refused.ok, false, `${key}=${String(bad)}`);
      }
      // A refusal changes nothing.
      assert.equal((await call("settings.get", { scope: "user" })).values[key]?.value, high, key);
    }
    assert.equal(
      (await raw("settings.set", { scope: "user", key: "notebook.nope", value: 5 })).ok,
      false,
    );
  }));

test("notebook kernel settings: a project value overrides the default and resets to it", () =>
  fixture(async ({ call }) => {
    await call("settings.set", { scope: "user", key: "notebook.idleSeconds", value: 3600 });
    const over = await call("settings.set", {
      scope: "project",
      key: "notebook.idleSeconds",
      value: 600,
    });
    assert.deepEqual(over.values["notebook.idleSeconds"], { value: 600, overridden: true });
    assert.deepEqual(
      (await call("settings.get", { scope: "user" })).values["notebook.idleSeconds"],
      {
        value: 3600,
        overridden: false,
      },
    );
    const reset = await call("settings.set", {
      scope: "project",
      key: "notebook.idleSeconds",
      reset: true,
    });
    assert.deepEqual(reset.values["notebook.idleSeconds"], { value: 3600, overridden: false });
  }));

// ADR-0065: appearance is personal. Four keys (and the list of installed classic schemes) at user scope only.
test("appearance settings: defaults, validated values, user scope only", () =>
  fixture(async ({ call, raw }) => {
    const before = await call("settings.get", { scope: "user" });
    assert.deepEqual(before.values["appearance.theme"], { value: "system", overridden: false });
    assert.deepEqual(before.values["appearance.interfaceScale"], { value: 100, overridden: false });
    assert.deepEqual(before.values["appearance.editorFontSize"], { value: 14, overridden: false });
    assert.deepEqual(before.values["appearance.editorScheme"], {
      value: "default",
      overridden: false,
    });
    assert.deepEqual(before.values["appearance.installedSchemes"], {
      value: "",
      overridden: false,
    });
    const good: [string, string | number | boolean][] = [
      ["files.openWithoutAsking", "analysis,notes"],
      ["appearance.theme", "dark"],
      ["appearance.interfaceScale", 150],
      ["appearance.editorFontSize", 32],
      ["appearance.editorFontSize", 10],
      ["appearance.editorScheme", "hc-dark"],
      ["appearance.editorScheme", "dracula"],
      ["appearance.editorScheme", "default"],
      ["appearance.installedSchemes", "dracula,monokai"],
      ["appearance.language", "es"],
      ["appearance.sideNames", true],
      ["appearance.pdfPages", "original"],
      ["appearance.interfaceLetters", "serif"],
      ["appearance.interfaceLetters", "system"],
      ["appearance.contrast", "high"],
      ["appearance.contrast", "normal"],
      ["appearance.editorFont", "fira"],
      ["appearance.editorLigatures", true],
      ["appearance.editorLineHeight", "wide"],
      ["appearance.editorTabSize", 8],
      ["appearance.editorCaret", "block"],
      ["appearance.editorBlinking", false],
      ["appearance.editorKeys", "vim"],
      ["appearance.keys", '{"Ctrl+Alt+B":"Ctrl+Shift+B","F2":"F6"}'],
    ];
    for (const [key, value] of good) {
      const set = await call("settings.set", { scope: "user", key, value });
      assert.equal(set.values[key]?.value, value, `${key}=${value}`);
    }
    const bad: [string, unknown][] = [
      ["appearance.theme", "sepia"],
      ["appearance.theme", 1],
      ["appearance.interfaceScale", 90],
      ["appearance.interfaceScale", "100"],
      ["appearance.interfaceScale", 200],
      ["appearance.editorFontSize", 9],
      ["appearance.editorFontSize", 33],
      ["appearance.editorFontSize", 14.5],
      ["appearance.editorFontSize", "14"],
      ["appearance.editorScheme", "nope"],
      ["appearance.editorScheme", true],
      ["appearance.installedSchemes", "hc-dark"],
      ["appearance.installedSchemes", "dracula,dracula"],
      ["appearance.installedSchemes", "nope"],
      ["appearance.installedSchemes", 3],
      ["appearance.language", "xx"],
      ["appearance.sideNames", "yes"],
      ["appearance.pdfPages", "dark"],
      ["appearance.interfaceLetters", "Comic Sans"],
      ["appearance.contrast", true],
      ["appearance.editorFont", "Comic Sans"],
      ["appearance.editorTabSize", 0],
      ["appearance.editorTabSize", 9],
      ["appearance.editorWrap", "on"],
      ["appearance.editorCaret", "beam"],
      ["appearance.editorKeys", "nano"],
      ["appearance.keys", "[]"],
      ["appearance.keys", '{"F2":"press this"}'],
      ["appearance.keys", '{"F2":"F6","F3":"F6"}'],
    ];
    for (const [key, value] of bad) {
      const refused = await raw("settings.set", { scope: "user", key, value });
      assert.equal(refused.ok, false, `${key}=${String(value)}`);
    }
    // A refusal changes nothing.
    const after = await call("settings.get", { scope: "user" });
    assert.equal(after.values["appearance.interfaceScale"]?.value, 150);
    assert.equal(after.values["appearance.editorFontSize"]?.value, 10);
    // A reset returns to the default.
    const reset = await call("settings.set", {
      scope: "user",
      key: "appearance.interfaceScale",
      reset: true,
    });
    assert.deepEqual(reset.values["appearance.interfaceScale"], { value: 100, overridden: false });
  }));

test("appearance settings: a project can neither set nor reset one, and a project file holding one is refused", () =>
  fixture(async ({ root, call, raw }) => {
    await call("settings.set", { scope: "user", key: "appearance.interfaceScale", value: 130 });
    const keys = [
      ["appearance.theme", "dark"],
      ["appearance.interfaceScale", 85],
      ["appearance.editorFontSize", 20],
      ["appearance.editorScheme", "hc-light"],
      ["appearance.installedSchemes", "dracula"],
      ["appearance.language", "es"],
      ["appearance.sideNames", true],
      ["appearance.pdfPages", "original"],
      ["appearance.interfaceLetters", "serif"],
    ] as const;
    for (const [key, value] of keys) {
      const set = await raw("settings.set", { scope: "project", key, value });
      assert.equal(set.ok, false, key);
      assert.match(JSON.stringify(set), /InvalidParams|invalid_params|personal/i, key);
      const reset = await raw("settings.set", { scope: "project", key, reset: true });
      assert.equal(reset.ok, false, `reset ${key}`);
    }
    // The project's view of the values is the person's, never overridden.
    const view = await call("settings.get", { scope: "project" });
    assert.deepEqual(view.values["appearance.interfaceScale"], { value: 130, overridden: false });
    // A file written by hand (a collaborator's project) cannot impose one.
    mkdirSync(layoutPath(join(root, "project"), "applicationFolder"), { recursive: true });
    writeFileSync(
      layoutPath(join(root, "project"), "settings"),
      JSON.stringify({ values: { "appearance.interfaceScale": 150 } }),
    );
    assert.equal((await raw("settings.get", { scope: "project" })).ok, false);
  }));

test("a project says whether its manuscript builds by itself and after how long, within its range", () =>
  withHarness(async (h) => {
    const values = async () => (await h.call("settings.get", {})).values;
    assert.equal((await values())["manuscript.autoBuild"]?.value, true);
    assert.equal((await values())["manuscript.quietSeconds"]?.value, 3);
    await h.call("settings.set", { scope: "project", key: "manuscript.autoBuild", value: false });
    await h.call("settings.set", { scope: "project", key: "manuscript.quietSeconds", value: 10 });
    assert.equal((await values())["manuscript.autoBuild"]?.value, false);
    assert.equal((await values())["manuscript.quietSeconds"]?.value, 10);
    for (const value of [0, 61, 2.5, "3"])
      assert.equal(
        errorOf(
          await h.raw("settings.set", { scope: "project", key: "manuscript.quietSeconds", value }),
        ).code,
        "invalid_params",
      );
  }));

test("settings of earlier versions that nothing reads: a file that has them opens, and they go at the next change", () =>
  fixture(async ({ root, call, raw }) => {
    const old = {
      "packages.pypi": false,
      "tools.texEngine": "texlive",
      "notebook.jobDeadlineSeconds": 7200,
      "notifications.onlyMine": true,
      "notifications.background_started.toast": true,
    };
    const user = join(root, "user", "settings.json");
    const project = layoutPath(join(root, "project"), "settings");
    for (const [path, values] of [
      [user, { ...old, "manuscript.quietSeconds": 7 }],
      // A mirror that travels with a project is not used: it would choose where this computer's packages come from.
      [project, { ...old, "packages.mirror": "https://else.example/conda" }],
    ] as const) {
      mkdirSync(join(path, ".."), { recursive: true });
      writeFileSync(path, JSON.stringify({ values }), { mode: 0o600 });
    }
    const { values } = await call("settings.get", { scope: "project" });
    assert.equal(values["manuscript.quietSeconds"]?.value, 7);
    assert.deepEqual(values["packages.mirror"], { value: "", overridden: false });
    for (const key of Object.keys(old)) {
      assert.equal(Object.hasOwn(values, key), false, key);
      const refused = await raw("settings.set", { scope: "user", key, value: true });
      assert.equal(refused.ok, false, key);
    }
    await call("settings.set", { scope: "user", key: "manuscript.quietSeconds", value: 8 });
    assert.deepEqual(JSON.parse(readFileSync(user, "utf8")).values, {
      "manuscript.quietSeconds": 8,
    });
  }));

test("the mirror of packages is one for the computer, and holds no password", () =>
  fixture(async ({ call, raw }) => {
    const key = "packages.mirror";
    const value = "https://packages.example.org/conda";
    assert.equal((await raw("settings.set", { scope: "project", key, value })).ok, false);
    for (const bad of ["packages", "https://me:secret@packages.example.org", "ftp://a.example"])
      assert.equal((await raw("settings.set", { scope: "user", key, value: bad })).ok, false, bad);
    const saved = await call("settings.set", { scope: "user", key, value });
    assert.equal(saved.values[key]?.value, value);
  }));

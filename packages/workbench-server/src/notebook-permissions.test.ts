import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { headlessUiCompat } from "@kinquiria/driver";
import { type NotebookPort, notebookTools } from "@kinquiria/harness";
import { InvalidParams } from "./errors.js";
import { createNotebookPermissions } from "./notebook-permissions.js";
import { validateParams } from "./protocol.js";
import { errorOf, withHarness } from "./test-support.js";

describe("the remembered notebook permissions", () => {
  let dir: string;
  const clock = () => new Date("2026-11-02T10:00:00.000Z");
  const open = () =>
    createNotebookPermissions({
      configDir: join(dir, "config"),
      projectDir: join(dir, "project"),
      now: clock,
    });
  before(() => {
    dir = mkdtempSync(join(tmpdir(), "wb-nbperm-"));
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  it("is empty at first, so everything asks", () => {
    const store = open();
    assert.deepEqual(store.list(), []);
    assert.equal(store.allows("run", "a.ipynb"), false);
  });

  it("survives a restart, keeps run and edit apart, and records when it was granted", () => {
    open().grant("run", "notebook", "a.ipynb");
    open().grant("edit", "project", "a.ipynb");
    open().grant("run", "everywhere", "a.ipynb");
    const store = open();
    assert.deepEqual(
      store.list().map((r) => [r.kind, r.scope, r.notebook, r.grantedAt]),
      [
        ["run", "everywhere", undefined, "2026-11-02T10:00:00.000Z"],
        ["run", "notebook", "a.ipynb", "2026-11-02T10:00:00.000Z"],
        ["edit", "project", undefined, "2026-11-02T10:00:00.000Z"],
      ],
    );
    assert.equal(store.allows("edit", "zzz.ipynb"), true, "project covers every notebook");
    // Windows has no such modes.
    if (process.platform !== "win32") {
      assert.equal(statSync(join(dir, "config", "notebook-permissions.json")).mode & 0o777, 0o600);
    }
    assert.match(
      readFileSync(layoutPath(join(dir, "project"), "notebookPermissions"), "utf8"),
      /a\.ipynb/,
    );
  });

  it("does not duplicate a grant that is already there", () => {
    open().grant("edit", "project", "a.ipynb");
    assert.equal(
      open()
        .list()
        .filter((r) => r.kind === "edit").length,
      1,
    );
  });

  it("forgets one grant, idempotently, and then asks again", () => {
    const store = open();
    assert.deepEqual(store.forget({ kind: "run", scope: "notebook", notebook: "a.ipynb" }), {
      forgotten: true,
    });
    assert.deepEqual(store.forget({ kind: "run", scope: "notebook", notebook: "a.ipynb" }), {
      forgotten: false,
    });
    assert.equal(store.list().length, 2);
    assert.deepEqual(store.forget({ kind: "run", scope: "everywhere" }), { forgotten: true });
    assert.equal(store.allows("run", "a.ipynb"), false);
    assert.equal(store.allows("edit", "a.ipynb"), true, "the other kind stays");
  });

  it("wants a notebook for the notebook scope and only for it", () => {
    assert.throws(() => open().forget({ kind: "run", scope: "notebook" }), InvalidParams);
    assert.throws(
      () => open().forget({ kind: "run", scope: "project", notebook: "a.ipynb" }),
      InvalidParams,
    );
  });

  it("treats a damaged file as 'not remembered', so the person is asked", () => {
    mkdirSync(layoutPath(join(dir, "project"), "applicationFolder"), { recursive: true });
    writeFileSync(layoutPath(join(dir, "project"), "notebookPermissions"), "{ nope");
    assert.equal(open().allows("edit", "a.ipynb"), false);
  });
});

describe("the notebook permission methods", () => {
  it("list what is remembered and forget it, through the real service", () =>
    withHarness(async ({ call, raw, fixture }) => {
      assert.deepEqual(await call("notebook.permissions.list", {}), { permissions: [] });
      const store = createNotebookPermissions({
        configDir: join(fixture.projectDir, "no-such-config"),
        projectDir: fixture.projectDir,
        now: clock(),
      });
      store.grant("run", "notebook", "analysis/coupons.ipynb");
      const listed = await call("notebook.permissions.list", {});
      assert.deepEqual(listed.permissions, [
        {
          kind: "run",
          scope: "notebook",
          notebook: "analysis/coupons.ipynb",
          grantedAt: "2026-11-02T10:00:00.000Z",
        },
      ]);
      const forget = {
        kind: "run",
        scope: "notebook",
        notebook: "analysis/coupons.ipynb",
      } as const;
      assert.deepEqual(await call("notebook.permissions.forget", forget), { forgotten: true });
      assert.deepEqual(await call("notebook.permissions.forget", forget), { forgotten: false });
      assert.deepEqual((await call("notebook.permissions.list", {})).permissions, []);
      const bad = await raw("notebook.permissions.forget", { kind: "run", scope: "notebook" });
      assert.equal(errorOf(bad).code, "invalid_params");
      const unknown = await raw("notebook.permissions.forget", {
        kind: "delete",
        scope: "project",
      });
      assert.equal(errorOf(unknown).code, "invalid_params");
    }));
});

describe("the restart question's remembered answer (ADR-0064)", () => {
  it("is remembered everywhere, apart from run and edit, listed and forgotten like the rest", () =>
    withHarness(async ({ call, raw }) => {
      assert.equal(
        (await call("notebook.permissions.list", {})).permissions.some((r) => r.kind === "restart"),
        false,
      );
      assert.deepEqual(await call("notebook.permissions.grant", { kind: "restart" }), {
        granted: true,
      });
      assert.deepEqual(await call("notebook.permissions.grant", { kind: "restart" }), {
        granted: false,
      });
      const listed = (await call("notebook.permissions.list", {})).permissions;
      assert.deepEqual(
        listed.map((r) => [r.kind, r.scope]),
        [["restart", "everywhere"]],
      );
      assert.deepEqual(
        await call("notebook.permissions.forget", { kind: "restart", scope: "everywhere" }),
        {
          forgotten: true,
        },
      );
      assert.deepEqual((await call("notebook.permissions.list", {})).permissions, []);
      // The method grants this one kind: the agent's run and edit are only ever granted by its own confirmation.
      const run = await raw("notebook.permissions.grant", { kind: "run" });
      assert.equal(errorOf(run).code, "invalid_params");
    }));
  it("does not let the agent's run and edit through", () => {
    const dir = mkdtempSync(join(tmpdir(), "wb-nbrestart-"));
    try {
      const store = createNotebookPermissions({
        configDir: join(dir, "c"),
        projectDir: join(dir, "p"),
      });
      store.grant("restart", "everywhere", "");
      assert.equal(store.allows("restart", "a.ipynb"), true);
      assert.equal(store.allows("run", "a.ipynb"), false);
      assert.equal(store.allows("edit", "a.ipynb"), false);
      assert.throws(() => store.grant("restart", "project", "a.ipynb"), InvalidParams);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("a person's answer to the agent's notebook confirmation", () => {
  let dir: string;
  before(() => {
    dir = mkdtempSync(join(tmpdir(), "wb-nbask-"));
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  /** The real store, the real harness tools and the driver's own UI context; the answer goes through the protocol check. */
  function rig(answers: unknown[]) {
    const own = mkdtempSync(join(dir, "rig-"));
    const store = createNotebookPermissions({
      configDir: join(own, "config"),
      projectDir: join(own, "project"),
      now: clock(),
    });
    const asked: unknown[] = [];
    const ran: string[] = [];
    const port: NotebookPort = {
      list: async () => [],
      read: async (path) => ({
        path,
        revision: "r1",
        cells: [{ index: 4, type: "code", source: "x = 1\nx", executionCount: null, outputs: 0 }],
        kernel: { available: true },
      }),
      run: async (target) => {
        ran.push(target.path);
        return { runId: "R-1" };
      },
      save: async () => ({ revision: "r2" }),
      insertCell: async () => ({ revision: "r3", index: 1 }),
    };
    const ui = headlessUiCompat(async (request) => {
      asked.push(request);
      const answer = answers.shift();
      assert.deepEqual(
        validateParams("agent.dialog.answer", { sessionId: "s", dialogId: "d", answer }),
        [],
      );
      return answer as never;
    });
    const execute = notebookTools(port, { permissions: store }).find(
      (t) => t.name === "execute_cell",
    );
    assert.ok(execute);
    const runCell = (path: string) =>
      execute.execute(
        { path, cellIndex: 4 },
        {
          ui: {
            hasUI: true,
            confirm: (t, m, o) => ui.confirm(t, m, { remember: o } as never) as never,
          },
        },
      );
    return { store, asked, ran, runCell };
  }

  it("with 'Don't ask again' and a scope, makes the next matching run proceed without asking", async () => {
    const r = rig([{ approved: true, remember: { scope: "notebook" } }, false]);
    await r.runCell("a.ipynb");
    await r.runCell("a.ipynb");
    assert.equal(r.asked.length, 1);
    assert.equal(r.ran.length, 2);
    assert.deepEqual((r.asked[0] as { remember: unknown }).remember, {
      kind: "run",
      notebook: "a.ipynb",
      cell: "cell 5",
      after: "x = 1\nx",
    });
    assert.deepEqual(
      r.store.list().map((g) => [g.kind, g.scope, g.notebook]),
      [["run", "notebook", "a.ipynb"]],
    );
    // 'This notebook' does not cover another notebook: it asks, and a refusal runs nothing.
    await r.runCell("b.ipynb");
    assert.equal(r.asked.length, 2);
    assert.equal(r.ran.length, 2);
  });

  it("approved without the box ticked is not remembered, and the next run asks again", async () => {
    const r = rig([true, { approved: true }]);
    await r.runCell("a.ipynb");
    await r.runCell("a.ipynb");
    assert.equal(r.asked.length, 2);
    assert.deepEqual(r.store.list(), []);
  });

  it("denied runs nothing and remembers nothing, even with a scope sent along", async () => {
    const r = rig([{ approved: false, remember: { scope: "everywhere" } }]);
    const answer = await r.runCell("a.ipynb");
    assert.equal((answer.details as { status?: string }).status, "declined");
    assert.equal(r.ran.length, 0);
    assert.deepEqual(r.store.list(), []);
  });

  it("refuses a scope the protocol does not name", () => {
    assert.notDeepEqual(
      validateParams("agent.dialog.answer", {
        sessionId: "s",
        dialogId: "d",
        answer: { approved: true, remember: { scope: "galaxy" } },
      }),
      [],
    );
  });
});

function clock() {
  return () => new Date("2026-11-02T10:00:00.000Z");
}

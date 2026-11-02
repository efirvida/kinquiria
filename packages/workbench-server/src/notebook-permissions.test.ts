import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { InvalidParams } from "./errors.js";
import { createNotebookPermissions } from "./notebook-permissions.js";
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
    assert.equal(statSync(join(dir, "config", "notebook-permissions.json")).mode & 0o777, 0o600);
    assert.match(
      readFileSync(join(dir, "project", ".workbench", "notebook-permissions.json"), "utf8"),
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
    mkdirSync(join(dir, "project", ".workbench"), { recursive: true });
    writeFileSync(join(dir, "project", ".workbench", "notebook-permissions.json"), "{ nope");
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

function clock() {
  return () => new Date("2026-11-02T10:00:00.000Z");
}

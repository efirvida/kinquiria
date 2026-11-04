import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CONFIRM_TEXT_CAP,
  type ConfirmAnswer,
  type NotebookPermissionKind,
  type NotebookPermissionScope,
  type NotebookPermissions,
  type NotebookPort,
  notebookTools,
} from "./index.js";

const cells = [
  { index: 0, id: "load", type: "code", source: "import numpy as np", outputs: 0 },
  { index: 1, id: "fit", type: "code", source: "fit()", outputs: 0 },
];
const make = (kernel = true) => {
  const calls = { ran: 0, saved: 0 };
  const port: NotebookPort = {
    list: async () => [],
    read: async (path) => ({ path, revision: "r1", cells, kernel: { available: kernel } }),
    run: async () => {
      calls.ran++;
      return { runId: "R-1" };
    },
    save: async () => {
      calls.saved++;
      return { revision: "r2" };
    },
    insertCell: async () => ({ revision: "r3", index: 1 }),
  };
  return { port, calls };
};

/** An in-memory store with the semantics the server's store has. */
function memory() {
  const granted: { kind: NotebookPermissionKind; scope: NotebookPermissionScope; nb: string }[] =
    [];
  const permissions: NotebookPermissions = {
    allows: (kind, nb) =>
      granted.some((g) => g.kind === kind && (g.scope !== "notebook" || g.nb === nb)),
    grant: (kind, scope, nb) => void granted.push({ kind, scope, nb }),
  };
  return { permissions, granted };
}

function person(answers: (boolean | ConfirmAnswer)[]) {
  const asked: { title: string; message: string }[] = [];
  return {
    asked,
    ui: {
      hasUI: true,
      confirm: async (title: string, message: string) => {
        asked.push({ title, message });
        return answers.shift() ?? false;
      },
    },
  };
}

const tool = (port: NotebookPort, name: string, permissions?: NotebookPermissions) => {
  const found = notebookTools(port, permissions ? { permissions } : {}).find(
    (t) => t.name === name,
  );
  assert.ok(found);
  return found;
};
const status = (a: { details: unknown }) => (a.details as { status?: string }).status;
const run = (nb = "a.ipynb") => ({ path: nb, cellId: "fit" });
const edit = (nb = "a.ipynb") => ({
  path: nb,
  cellId: "fit",
  source: "fit(2)",
  baseRevision: "r1",
});

describe("the gate on the agent's notebook changes", () => {
  it("asks before a run, naming the notebook and showing the cell's code", async () => {
    const { port, calls } = make();
    const p = person([true]);
    await tool(port, "execute_cell").execute(run(), { ui: p.ui });
    assert.equal(calls.ran, 1);
    assert.match(p.asked[0]?.title ?? "", /a\.ipynb/);
    assert.equal(p.asked[0]?.message, "fit()");
  });

  it("asks before an edit and shows the cell before and after", async () => {
    const { port, calls } = make();
    const p = person([true]);
    await tool(port, "notebook_edit").execute(edit(), { ui: p.ui });
    assert.equal(calls.saved, 1);
    assert.match(p.asked[0]?.message ?? "", /Before:\nfit\(\)\n\nAfter:\nfit\(2\)/);
  });

  it("does not run or write when the person declines", async () => {
    const { port, calls } = make();
    const p = person([false, { approved: false, remember: { scope: "everywhere" } }]);
    const { permissions, granted } = memory();
    assert.equal(
      status(await tool(port, "execute_cell", permissions).execute(run(), { ui: p.ui })),
      "declined",
    );
    assert.equal(
      status(await tool(port, "notebook_edit", permissions).execute(edit(), { ui: p.ui })),
      "declined",
    );
    assert.deepEqual(calls, { ran: 0, saved: 0 });
    assert.equal(
      granted.length,
      0,
      "a declined answer grants nothing, even with a remember choice",
    );
  });

  it("never asks to read", async () => {
    const { port } = make();
    const p = person([]);
    for (const name of ["use_notebook", "notebook_read"])
      await tool(port, name).execute({ path: "a.ipynb" }, { ui: p.ui });
    assert.equal(p.asked.length, 0);
  });

  it("refuses to run or edit when nobody can be asked", async () => {
    const { port, calls } = make();
    for (const [name, params] of [
      ["execute_cell", run()],
      ["notebook_edit", edit()],
    ] as const) {
      await assert.rejects(
        tool(port, name).execute(params, { ui: { hasUI: false, confirm: async () => true } }),
        /needs a person to confirm it/,
      );
      await assert.rejects(tool(port, name).execute(params), /needs a person to confirm it/);
    }
    assert.deepEqual(calls, { ran: 0, saved: 0 });
  });

  it("shows a long cell up to a stated cap and says it was cut", async () => {
    const long = "x".repeat(CONFIRM_TEXT_CAP * 3);
    const { port } = make();
    const big: NotebookPort = {
      ...port,
      read: async (path) => ({
        path,
        revision: "r1",
        cells: [{ index: 0, id: "fit", type: "code", source: long }],
        kernel: { available: true },
      }),
    };
    const p = person([true]);
    await tool(big, "execute_cell").execute(run(), { ui: p.ui });
    const message = p.asked[0]?.message ?? "";
    assert.match(
      message,
      new RegExp(`truncated: showing the first ${CONFIRM_TEXT_CAP} of ${long.length} characters`),
    );
    assert.ok(message.length < long.length);
  });

  it("does not ask about a run that no kernel could perform", async () => {
    const { port } = make(false);
    const p = person([]);
    await tool(port, "execute_cell").execute(run(), { ui: p.ui });
    assert.equal(p.asked.length, 0);
  });
});

describe("remembered permissions", () => {
  it("are granted only by a person's approval with a remember choice", async () => {
    const { port } = make();
    const { permissions, granted } = memory();
    const p = person([
      true,
      { approved: true },
      { approved: true, remember: { scope: "project" } },
    ]);
    for (let i = 0; i < 3; i++)
      await tool(port, "execute_cell", permissions).execute(run(), { ui: p.ui });
    assert.deepEqual(granted, [{ kind: "run", scope: "project", nb: "a.ipynb" }]);
  });

  it("let the next call proceed without asking, for its kind only", async () => {
    const { port, calls } = make();
    const { permissions } = memory();
    const p = person([{ approved: true, remember: { scope: "project" } }, true]);
    await tool(port, "execute_cell", permissions).execute(run(), { ui: p.ui });
    await tool(port, "execute_cell", permissions).execute(run(), { ui: p.ui });
    assert.equal(p.asked.length, 1);
    assert.equal(calls.ran, 2);
    await tool(port, "notebook_edit", permissions).execute(edit(), { ui: p.ui });
    assert.equal(p.asked.length, 2, "approving runs does not approve edits");
  });

  it("scope notebook covers that notebook only; project and everywhere cover both", async () => {
    const { port } = make();
    for (const [scope, coversOther] of [
      ["notebook", false],
      ["project", true],
      ["everywhere", true],
    ] as const) {
      const { permissions } = memory();
      const p = person([{ approved: true, remember: { scope } }, true]);
      await tool(port, "execute_cell", permissions).execute(run("a.ipynb"), { ui: p.ui });
      await tool(port, "execute_cell", permissions).execute(run("b.ipynb"), { ui: p.ui });
      assert.equal(p.asked.length, coversOther ? 1 : 2, scope);
    }
  });

  it("proceed with no interactive user once remembered", async () => {
    const { port, calls } = make();
    const { permissions } = memory();
    const p = person([{ approved: true, remember: { scope: "everywhere" } }]);
    await tool(port, "execute_cell", permissions).execute(run(), { ui: p.ui });
    await tool(port, "execute_cell", permissions).execute(run());
    assert.equal(calls.ran, 2);
  });

  it("ignore a scope the contract does not name", async () => {
    const { port } = make();
    const { permissions, granted } = memory();
    const p = person([{ approved: true, remember: { scope: "galaxy" as never } }]);
    await tool(port, "execute_cell", permissions).execute(run(), { ui: p.ui });
    assert.equal(granted.length, 0);
  });
});

describe("the offer a confirmation carries so the person can remember the answer", () => {
  const offers = () => {
    const seen: unknown[] = [];
    return {
      seen,
      ui: {
        hasUI: true,
        confirm: async (_title: string, _message: string, offer?: unknown) => {
          seen.push(offer);
          return true;
        },
      },
    };
  };

  it("holds the cell's code for a run", async () => {
    const { port } = make();
    const o = offers();
    await tool(port, "execute_cell").execute(run(), { ui: o.ui });
    assert.deepEqual(o.seen, [
      { kind: "run", notebook: "a.ipynb", cell: 'cell "fit"', after: "fit()" },
    ]);
  });

  it("holds the cell's source before and after for an edit", async () => {
    const { port } = make();
    const o = offers();
    await tool(port, "notebook_edit").execute(edit(), { ui: o.ui });
    assert.deepEqual(o.seen, [
      { kind: "edit", notebook: "a.ipynb", cell: 'cell "fit"', before: "fit()", after: "fit(2)" },
    ]);
  });
});

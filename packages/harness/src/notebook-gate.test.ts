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
    const long = "0123456789\n".repeat(CONFIRM_TEXT_CAP / 10);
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
    // Whole lines only, and how many are missing: a line is never cut in the middle.
    const shown = message.split("\n").filter((text) => text === "0123456789").length;
    assert.match(
      message,
      new RegExp(`\\[${long.split("\n").length - shown} lines are left out\\]$`),
    );
    assert.ok(message.length < long.length);
  });

  /** A notebook that changes under the person: each question finds the next of `reads`. */
  const moving = (reads: readonly { revision: string; source: string; extra?: number }[]) => {
    const { port } = make();
    const saved: unknown[] = [];
    let at = 0;
    const now = () => {
      const read = reads[Math.min(at, reads.length - 1)];
      assert.ok(read);
      return read;
    };
    const moved: NotebookPort = {
      ...port,
      read: async (path) => {
        const { revision, source, extra = 0 } = now();
        const before = Array.from({ length: extra }, (_, index) => ({
          index,
          id: `x${index}`,
          type: "code",
          source: "",
        }));
        return {
          path,
          revision,
          cells: [...before, { index: extra, id: "fit", type: "code", source }],
          kernel: { available: true },
        };
      },
      save: async (input) => {
        saved.push(input);
        return { revision: "saved" };
      },
    };
    const offers: { cell?: string; moved?: boolean; after?: string }[] = [];
    const ui = {
      hasUI: true,
      confirm: async (_title: string, _message: string, offer?: object) => {
        offers.push(offer as (typeof offers)[number]);
        at += 1;
        return true;
      },
    };
    return { port: moved, ui, offers, saved };
  };

  it("asks again when the file moved while the person was answering, and writes over the file as it is now", async () => {
    const m = moving([
      { revision: "r1", source: "fit()" },
      { revision: "r2", source: "fit()", extra: 1 },
    ]);
    assert.equal(
      status(await tool(m.port, "notebook_edit").execute(edit(), { ui: m.ui })),
      "saved",
    );
    assert.deepEqual(
      m.offers.map(({ cell, moved }) => [cell, moved]),
      [
        ["cell 1", undefined],
        ["cell 2", true],
      ],
    );
    assert.equal((m.saved[0] as { baseRevision: string }).baseRevision, "r2");
  });

  it("does not write over what someone wrote in the same cell meanwhile", async () => {
    const m = moving([
      { revision: "r1", source: "fit()" },
      { revision: "r2", source: "fit(3)" },
    ]);
    const outcome = await tool(m.port, "notebook_edit").execute(edit(), { ui: m.ui });
    assert.equal(status(outcome), "conflict");
    assert.equal((outcome.details as { revision: string }).revision, "r2");
    assert.equal(m.saved.length, 0);
  });

  it("does not ask about a change made from an old revision", async () => {
    const m = moving([{ revision: "r9", source: "fit()" }]);
    assert.equal(
      status(await tool(m.port, "notebook_edit").execute(edit(), { ui: m.ui })),
      "conflict",
    );
    assert.equal(m.offers.length, 0);
  });

  it("asks again to run a cell whose code changed, with the code that will run", async () => {
    const m = moving([
      { revision: "r1", source: "fit()" },
      { revision: "r2", source: "fit(3)" },
    ]);
    await tool(m.port, "execute_cell").execute(run(), { ui: m.ui });
    assert.deepEqual(
      m.offers.map(({ after }) => after),
      ["fit()", "fit(3)"],
    );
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
      { kind: "run", notebook: "a.ipynb", cell: "cell 2", after: "fit()" },
    ]);
  });

  it("holds the cell's source before and after for an edit", async () => {
    const { port } = make();
    const o = offers();
    await tool(port, "notebook_edit").execute(edit(), { ui: o.ui });
    assert.deepEqual(o.seen, [
      { kind: "edit", notebook: "a.ipynb", cell: "cell 2", before: "fit()", after: "fit(2)" },
    ]);
  });
});

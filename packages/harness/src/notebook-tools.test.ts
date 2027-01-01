import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type NotebookPort,
  type NotebookRead,
  type NotebookRun,
  type NotebookSummary,
  notebookTools,
} from "./index.js";
import type { CapabilityEntry } from "./manifests.js";
import { NOTEBOOK_CAPABILITIES, notebookExtension } from "./notebook-tools.js";

const read: NotebookRead = {
  path: "analysis/coupons.ipynb",
  revision: "sha256:aa",
  cells: [
    { index: 0, type: "code", source: "print(1)", executionCount: null, outputs: 0 },
    { index: 1, id: "fit", type: "code", source: "print(2)", executionCount: null, outputs: 0 },
  ],
  kernel: { available: true, language: "python" },
};
const summaries: readonly NotebookSummary[] = [
  { path: "analysis/coupons.ipynb", cells: 2, revision: "sha256:aa" },
];

interface Calls {
  readonly read: string[];
  readonly saved: unknown[];
  readonly ran: unknown[];
  readonly inserted: unknown[];
}

function fake(over: Partial<NotebookPort> = {}): { port: NotebookPort; calls: Calls } {
  const calls: Calls = { read: [], saved: [], ran: [], inserted: [] };
  const port: NotebookPort = {
    list: async () => summaries,
    read: async (path) => {
      calls.read.push(path);
      return { ...read, path };
    },
    run: async (input): Promise<NotebookRun> => {
      calls.ran.push(input);
      return { runId: "R-0001" };
    },
    save: async (input) => {
      calls.saved.push(input);
      return { revision: "sha256:bb" };
    },
    insertCell: async (input) => {
      calls.inserted.push(input);
      return { revision: "sha256:cc", index: 2, cellId: "new1" };
    },
    ...over,
  };
  return { port, calls };
}

const byName = (port: NotebookPort | undefined, name: string) => {
  const tool = notebookTools(port).find((candidate) => candidate.name === name);
  assert.ok(tool !== undefined, `${name} is registered`);
  return tool;
};
const yes = { ui: { hasUI: true, confirm: async () => true } };
const detailsOf = (answer: { details: unknown }) => answer.details as Record<string, unknown>;

describe("the notebook tools", () => {
  it("are the five names the vocabulary settled on, and each says what it does", () => {
    const tools = notebookTools(fake().port);
    assert.deepEqual(
      tools.map((tool) => tool.name),
      ["use_notebook", "notebook_read", "notebook_edit", "notebook_insert", "execute_cell"],
    );
    for (const tool of tools) {
      assert.ok(tool.label.length > 0, `${tool.name} has a label`);
      assert.ok(tool.description.length > 40, `${tool.name} explains itself`);
    }
  });

  it("use_notebook claims no more than it does: it reads, and keeps nothing in scope", () => {
    const opened = byName(fake().port, "use_notebook");
    assert.match(opened.description, /^Read one notebook/);
    assert.doesNotMatch(opened.description, /scope/i);
  });

  it("read through the port and hand the revision back to the model", async () => {
    const { port, calls } = fake();
    const opened = await byName(port, "use_notebook").execute({ path: "analysis/coupons.ipynb" });
    assert.equal(detailsOf(opened).revision, "sha256:aa");
    assert.equal(calls.read[0], "analysis/coupons.ipynb");
    const cells = detailsOf(await byName(port, "notebook_read").execute({ path: read.path })) as {
      cells: readonly { index: number; id?: string }[];
    };
    assert.deepEqual(
      cells.cells.map((cell) => cell.id ?? cell.index),
      [0, "fit"],
      "a cell without an id is addressed by its index",
    );
  });

  it("runs by id or by declared index, and refuses both at once", async () => {
    const { port, calls } = fake();
    const run = byName(port, "execute_cell");
    assert.equal(
      detailsOf(await run.execute({ path: read.path, cellIndex: 1 }, yes)).runId,
      "R-0001",
    );
    assert.deepEqual(calls.ran[0], { path: read.path, cellIndex: 1 });
    await run.execute({ path: read.path, cellId: "fit" }, yes);
    assert.deepEqual(calls.ran[1], { path: read.path, cellId: "fit" });
    const both = await run.execute({ path: read.path, cellId: "fit", cellIndex: 1 }, yes);
    assert.equal(detailsOf(both).status, "invalid");
    const neither = await run.execute({ path: read.path });
    assert.match(String(detailsOf(neither).problem), /cellId or cellIndex is required/);
  });

  it("passes a missing kernel through instead of inventing a run", async () => {
    const { port } = fake({
      run: async () => ({ status: "kernel_unavailable", reason: "no kernel in this build" }),
    });
    const answer = await byName(port, "execute_cell").execute(
      { path: read.path, cellId: "fit" },
      yes,
    );
    assert.deepEqual(detailsOf(answer), {
      status: "kernel_unavailable",
      reason: "no kernel in this build",
    });
  });

  it("edits one cell against the revision that was read", async () => {
    const { port, calls } = fake();
    const edit = byName(port, "notebook_edit");
    const saved = await edit.execute(
      {
        path: read.path,
        cellId: "fit",
        source: "print(3)",
        baseRevision: "sha256:aa",
      },
      yes,
    );
    assert.deepEqual(detailsOf(saved), { status: "saved", revision: "sha256:bb" });
    assert.deepEqual(calls.saved[0], {
      path: read.path,
      baseRevision: "sha256:aa",
      cells: [{ address: { cellId: "fit" }, source: "print(3)" }],
    });
  });

  it("refuses an edit with no revision, so nothing is written blind", async () => {
    const { port, calls } = fake();
    const answer = await byName(port, "notebook_edit").execute({
      path: read.path,
      cellId: "fit",
      source: "print(3)",
    });
    assert.equal(detailsOf(answer).status, "invalid");
    assert.match(String(detailsOf(answer).problem), /baseRevision is required/);
    assert.equal(calls.saved.length, 0);
  });

  it("says notebooks are unreachable when the session gave no port", async () => {
    for (const tool of notebookTools(undefined)) {
      const answer = await tool.execute({
        path: read.path,
        cellId: "load",
        baseRevision: "sha256:aa",
      });
      assert.deepEqual(detailsOf(answer).status, "unavailable");
      assert.match(String(detailsOf(answer).reason), /no notebook port/);
    }
  });

  it("declares one capability per tool, in the code namespace, with no network", () => {
    assert.deepEqual(
      NOTEBOOK_CAPABILITIES.map((entry) => [entry.tool, entry.manifest.capability]),
      [
        ["use_notebook", "code.use_notebook"],
        ["notebook_read", "code.notebook_read"],
        ["notebook_edit", "code.notebook_edit"],
        ["notebook_insert", "code.notebook_insert"],
        ["execute_cell", "code.execute_cell"],
      ],
    );
    for (const entry of NOTEBOOK_CAPABILITIES as readonly CapabilityEntry[]) {
      assert.equal(entry.manifest.namespace, "code");
      assert.equal(entry.manifest.network, "none");
      assert.ok(
        String(entry.manifest.limitations ?? "").length > 20,
        `${entry.tool} states its limits`,
      );
    }
  });

  it("registers the five tools into the extension host, active and direct, with the port behind them", async () => {
    const { port } = fake();
    const registered: {
      name: string;
      defaultActive: boolean;
      exposure: string;
      execute: (id: string, params: Record<string, unknown>) => Promise<unknown>;
    }[] = [];
    notebookExtension(port)({ registerTool: (tool) => registered.push(tool) });
    assert.deepEqual(
      registered.map((tool) => [tool.name, tool.defaultActive, tool.exposure]),
      [
        ["use_notebook", true, "direct"],
        ["notebook_read", true, "direct"],
        ["notebook_edit", true, "direct"],
        ["notebook_insert", true, "direct"],
        ["execute_cell", true, "direct"],
      ],
    );
    const opened = (await registered[0]?.execute("t", { path: read.path })) as { details: unknown };
    assert.equal(detailsOf(opened as never).revision, "sha256:aa");
  });
});

describe("the Pi bridge of a notebook confirmation", () => {
  const registerAll = (port: NotebookPort) => {
    const tools: {
      name: string;
      execute: (
        id: string,
        params: Record<string, unknown>,
        signal?: AbortSignal,
        onUpdate?: unknown,
        context?: unknown,
      ) => Promise<unknown>;
    }[] = [];
    notebookExtension(port)({ registerTool: (tool) => tools.push(tool as never) });
    return tools;
  };

  it("passes the offer in the confirm options and honours a richer answer", async () => {
    const { port, calls } = fake();
    const asked: unknown[] = [];
    const context = {
      hasUI: true,
      ui: {
        confirm: async (_t: string, _m: string, options: unknown) => {
          asked.push(options);
          return { approved: true, remember: { scope: "notebook" } };
        },
      },
    };
    const granted: unknown[] = [];
    const tools: { name: string; execute: (...args: never[]) => Promise<unknown> }[] = [];
    notebookExtension(port, {
      permissions: {
        allows: () => false,
        grant: (...args) => void granted.push(args),
      },
    })({ registerTool: (tool) => tools.push(tool as never) });
    const execute = tools.find((t) => t.name === "execute_cell");
    await execute?.execute(
      "t" as never,
      { path: read.path, cellIndex: 0 } as never,
      undefined as never,
      undefined as never,
      context as never,
    );
    assert.deepEqual(granted, [["run", "notebook", read.path]]);
    assert.equal(calls.ran.length, 1);
    assert.deepEqual((asked[0] as { remember: unknown }).remember, {
      kind: "run",
      notebook: read.path,
      cell: "cell 1",
      after: "print(1)",
    });
  });

  it("still works when the context answers a boolean", async () => {
    const { port, calls } = fake();
    const context = { hasUI: true, ui: { confirm: async () => false } };
    const execute = registerAll(port).find((t) => t.name === "execute_cell");
    const answer = (await execute?.execute(
      "t",
      { path: read.path, cellIndex: 0 },
      undefined,
      undefined,
      context,
    )) as { details: { status?: string } };
    assert.equal(answer.details.status, "declined");
    assert.equal(calls.ran.length, 0);
  });
});

describe("adding a cell", () => {
  const insert = (params: Record<string, unknown> = {}) => ({
    path: read.path,
    source: "print('hola')",
    baseRevision: "sha256:aa",
    ...params,
  });

  it("asks first, then adds the cell and says where it went", async () => {
    const { port, calls } = fake();
    const asked: string[] = [];
    const ui = {
      hasUI: true,
      confirm: async (title: string) => {
        asked.push(title);
        return true;
      },
    };
    const answer = await byName(port, "notebook_insert").execute(insert(), { ui });
    assert.deepEqual(asked, ["Add a code cell at the end of analysis/coupons.ipynb?"]);
    assert.deepEqual(detailsOf(answer), {
      status: "saved",
      revision: "sha256:cc",
      index: 2,
      cellId: "new1",
    });
    assert.deepEqual(calls.inserted, [
      { path: read.path, baseRevision: "sha256:aa", source: "print('hola')", type: "code" },
    ]);
  });

  it("offers the person the cell as an addition to the place it will have", async () => {
    const { port } = fake();
    const offers: unknown[] = [];
    const ui = {
      hasUI: true,
      confirm: async (_title: string, _message: string, offer?: unknown) => {
        offers.push(offer);
        return true;
      },
    };
    await byName(port, "notebook_insert").execute(insert(), { ui });
    await byName(port, "notebook_insert").execute(insert({ afterCellId: "fit" }), { ui });
    assert.deepEqual(offers, [
      { kind: "edit", notebook: read.path, cell: "cell 3", before: "", after: "print('hola')" },
      { kind: "edit", notebook: read.path, cell: "cell 3", before: "", after: "print('hola')" },
    ]);
  });

  it("names the cell for the person by its place, not by the id the model used", async () => {
    const { port } = fake();
    const offers: { kind: string; cell: string }[] = [];
    const ui = {
      hasUI: true,
      confirm: async (_title: string, _message: string, offer?: unknown) => {
        offers.push(offer as { kind: string; cell: string });
        return true;
      },
    };
    await byName(port, "notebook_edit").execute(
      { path: read.path, cellId: "fit", source: "print(3)", baseRevision: "sha256:aa" },
      { ui },
    );
    await byName(port, "execute_cell").execute({ path: read.path, cellId: "fit" }, { ui });
    await byName(port, "execute_cell").execute({ path: read.path, cellIndex: 0 }, { ui });
    assert.deepEqual(
      offers.map((offer) => `${offer.kind} ${offer.cell}`),
      ["edit cell 2", "run cell 2", "run cell 1"],
    );
  });

  it("puts the cell after the one named, and can be a Markdown cell", async () => {
    const { port, calls } = fake();
    await byName(port, "notebook_insert").execute(
      insert({ afterCellId: "fit", type: "markdown" }),
      yes,
    );
    assert.deepEqual(calls.inserted, [
      {
        path: read.path,
        baseRevision: "sha256:aa",
        source: "print('hola')",
        type: "markdown",
        after: { cellId: "fit" },
      },
    ]);
  });

  it("adds nothing when the person declines", async () => {
    const { port, calls } = fake();
    const no = { ui: { hasUI: true, confirm: async () => false } };
    const answer = await byName(port, "notebook_insert").execute(insert(), no);
    assert.equal(detailsOf(answer).status, "declined");
    assert.equal(calls.inserted.length, 0);
  });

  it("refuses without a person to ask, and writes nothing", async () => {
    const { port, calls } = fake();
    await assert.rejects(() => byName(port, "notebook_insert").execute(insert()), /needs a person/);
    assert.equal(calls.inserted.length, 0);
  });

  it("says what is wrong with a call before it asks anyone", async () => {
    const { port, calls } = fake();
    const tool = byName(port, "notebook_insert");
    for (const params of [
      insert({ baseRevision: "" }),
      insert({ source: 3 }),
      insert({ type: "raw" }),
      insert({ afterCellId: "nope" }),
      insert({ afterCellId: "fit", afterCellIndex: 1 }),
    ]) {
      assert.equal(detailsOf(await tool.execute(params, yes)).status, "invalid");
    }
    assert.equal(calls.inserted.length, 0);
  });

  it("does not ask the person for a code cell that has no code yet: the model writes it whole, once", async () => {
    const { port, calls } = fake();
    const asked: string[] = [];
    const ui = {
      hasUI: true,
      confirm: async (title: string) => {
        asked.push(title);
        return true;
      },
    };
    const tool = byName(port, "notebook_insert");
    for (const source of ["// placeholder", "# placeholder\n", "", "  \n# to do\n// later"]) {
      const answer = detailsOf(await tool.execute(insert({ source }), { ui }));
      assert.equal(answer.status, "invalid", JSON.stringify(source));
      assert.match(String(answer.problem), /complete source/);
    }
    assert.deepEqual(asked, []);
    assert.equal(calls.inserted.length, 0);
    // Words are what a Markdown cell is made of, and a comment above code is code with its comment.
    await tool.execute(insert({ source: "# Methods", type: "markdown" }), { ui });
    await tool.execute(insert({ source: "# the fit\nfit(x)" }), { ui });
    await tool.execute(insert({ source: "#eval 1 + 1" }), { ui });
    assert.equal(calls.inserted.length, 3);
  });

  it("answers unavailable when the session has no notebook port", async () => {
    const answer = await byName(undefined, "notebook_insert").execute(insert());
    assert.equal(detailsOf(answer).status, "unavailable");
  });
});

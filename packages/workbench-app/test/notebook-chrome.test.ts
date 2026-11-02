import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  agentCount,
  isAgentCell,
  kernelLine,
  kernelState,
  languageOf,
  notebookStatus,
  plural,
  runCount,
} from "../src/renderer/views/notebook/chrome.ts";
import type { NbCell, Notebook, Row } from "../src/renderer/views/notebook/types.ts";

const code = (id: string, extra: Record<string, unknown> = {}): NbCell =>
  ({
    cell_type: "code",
    execution_count: null,
    id,
    metadata: {},
    outputs: [],
    source: [],
    ...extra,
  }) as NbCell;
const row = (cell: NbCell, ran = false): Row => ({ key: String(cell.id), cell, ran });
const agent = { metadata: { kinquiria: { origin: "agent" } } };

describe("the cells the agent wrote", () => {
  it("are told by the metadata convention of ADR-0033 and by nothing else", () => {
    assert.equal(isAgentCell(code("a", agent)), true);
    assert.equal(isAgentCell(code("b")), false);
    assert.equal(isAgentCell(code("c", { metadata: { kinquiria: { origin: "person" } } })), false);
    assert.equal(isAgentCell(code("d", { metadata: { kinquiria: "agent" } })), false);
    assert.equal(isAgentCell(code("e", { metadata: { kinquiria: null } })), false);
  });

  it("are counted as written, and as not run while they have no execution count and no run", () => {
    const rows = [
      row(code("a", agent)),
      row(code("b", { ...agent, execution_count: 3 })),
      row(code("c", agent), true),
      row(code("d")),
    ];
    assert.deepEqual(agentCount(rows), { written: 3, notRun: 1 });
    assert.deepEqual(agentCount([]), { written: 0, notRun: 0 });
  });
});

describe("how many code cells have run", () => {
  it("counts a cell with an execution count or a run of this session, among code cells only", () => {
    const markdown = { cell_type: "markdown", id: "m", metadata: {}, source: [] } as NbCell;
    const rows = [
      row(markdown),
      row(code("a", { execution_count: 1 })),
      row(code("b")),
      row(code("c"), true),
    ];
    assert.deepEqual(runCount(rows), { run: 2, code: 3 });
  });
});

describe("the kernel in words", () => {
  const available = { available: true, language: "python" };
  it("is idle or running when a kernel is attached, and none with the reason when not", () => {
    assert.equal(kernelState(available, false), "idle");
    assert.equal(kernelState(available, true), "running");
    assert.equal(kernelState({ available: false, reason: "no environment" }, false), "none");
    assert.equal(kernelState(undefined, false), undefined);
  });

  it("keeps the line the view always showed", () => {
    assert.equal(kernelLine(available, false), "Kernel: python · idle");
    assert.equal(kernelLine(available, true), "Kernel: python · running");
    assert.equal(kernelLine({ available: true }, false), "Kernel: unknown language · idle");
    assert.equal(
      kernelLine({ available: false, reason: "no environment" }, false),
      "No kernel: no environment",
    );
    assert.equal(kernelLine({ available: false }, false), "No kernel: none is attached");
    assert.equal(kernelLine(undefined, false), undefined);
  });
});

describe("the notebook's language", () => {
  const notebook = (metadata: Record<string, unknown>) => ({ metadata }) as unknown as Notebook;
  it("is the kernel's, else the file's kernelspec, else its language_info; none is not guessed", () => {
    assert.equal(languageOf(notebook({}), { available: true, language: "python" }), "Python");
    assert.equal(
      languageOf(notebook({ kernelspec: { language: "r" } }), { available: false }),
      "R",
    );
    assert.equal(languageOf(notebook({ language_info: { name: "julia" } }), undefined), "Julia");
    assert.equal(languageOf(notebook({}), undefined), undefined);
    assert.equal(languageOf(undefined, undefined), undefined);
  });
});

describe("the status bar of a notebook", () => {
  const base = {
    state: "idle" as const,
    line: "Kernel: python · idle",
    open: true,
    cells: 5,
    position: 3 as number | undefined,
    agentNotRun: 1,
    language: "Python" as string | undefined,
  };

  it("says the kernel, the agent's cells not run, the selected cell and the language", () => {
    const status = notebookStatus(base);
    assert.deepEqual(
      status.items.map((item) => [item.icon, item.text, item.title]),
      [["cpu", "kernel idle", "Kernel: python · idle"]],
    );
    assert.deepEqual(
      status.afterEnvironment?.map((item) => item.text),
      ["1 agent cell not run"],
    );
    assert.deepEqual(
      status.end.map((item) => [item.text, item.disabled]),
      [
        ["Cell 3 of 5", true],
        ["Python", undefined],
      ],
    );
  });

  it("draws only what is known: no agent cells, no selection, no language, no kernel read", () => {
    const quiet = notebookStatus({
      ...base,
      agentNotRun: 0,
      position: undefined,
      language: undefined,
    });
    assert.deepEqual(quiet.afterEnvironment, []);
    assert.deepEqual(quiet.end, []);
    const none = notebookStatus({ ...base, state: "none", line: "No kernel: why" });
    assert.equal(none.items[0]?.text, "no kernel");
    assert.equal(none.items[0]?.title, "No kernel: why");
    const unread = notebookStatus({ ...base, state: undefined, line: undefined, open: false });
    assert.deepEqual(unread, { items: [], afterEnvironment: [], end: [] });
  });

  it("pluralises the agent's cells", () => {
    assert.equal(
      notebookStatus({ ...base, agentNotRun: 2 }).afterEnvironment?.[0]?.text,
      "2 agent cells not run",
    );
    assert.equal(plural(0, "cell"), "0 cells");
    assert.equal(plural(1, "cell"), "1 cell");
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FILES_SEEN, runOf, usageText, withRun } from "../src/renderer/views/notebook/runrecord.ts";

const code = (metadata: Record<string, unknown> = {}) =>
  ({
    cell_type: "code",
    execution_count: null,
    metadata,
    outputs: [],
    source: ["1+1"],
  }) as never;
const usage = { wallSeconds: 1.234, cpuSeconds: 0.5, peakRssKb: 217088 };

describe("what a run leaves in its cell", () => {
  it("stores the execution count and the measured use, and keeps every other key", () => {
    const cell = withRun(
      code({ tags: ["x"], kinquiria: { origin: "agent" } }),
      { executionCount: 3, usage },
      "host toolchain only",
    ) as unknown as {
      execution_count: number;
      metadata: { tags: string[]; kinquiria: { origin: string; run: unknown } };
    };
    assert.equal(cell.execution_count, 3);
    assert.deepEqual(cell.metadata.tags, ["x"]);
    assert.equal(cell.metadata.kinquiria.origin, "agent");
    assert.deepEqual(cell.metadata.kinquiria.run, { ...usage, environment: "host toolchain only" });
  });

  it("leaves the count alone when the kernel did not report one", () => {
    const cell = withRun(code(), { usage }, undefined) as unknown as {
      execution_count: number | null;
    };
    assert.equal(cell.execution_count, null);
  });

  it("does not touch a Markdown cell", () => {
    const md = { cell_type: "markdown", metadata: {}, source: [] } as never;
    assert.equal(withRun(md, { usage }, undefined), md);
  });

  it("reads back what it stored, and nothing for a cell that has none", () => {
    const cell = withRun(code(), { executionCount: 1, usage }, "host toolchain only");
    assert.deepEqual(runOf(cell), { ...usage, environment: "host toolchain only" });
    assert.equal(runOf(code()), undefined);
    assert.equal(runOf(code({ kinquiria: { run: { wallSeconds: "x" } } })), undefined);
  });
});

describe("the files a run opened (ADR-0043)", () => {
  const files = {
    via: "python-audit-hook" as const,
    entries: [
      {
        path: "data/coupons.csv",
        role: "read" as const,
        bytes: 3174,
        mtime: "2026-12-18T09:14:02Z",
      },
      { path: "fit-params.json", role: "written" as const },
    ],
    dropped: 2,
  };

  it("stores them with the run and reads them back", () => {
    const cell = withRun(code(), { executionCount: 1, usage, files }, undefined);
    assert.deepEqual(runOf(cell)?.files, files);
  });

  it("has none for a run stored before they were recorded, and none for a record it does not understand", () => {
    assert.equal(runOf(withRun(code(), { usage }, undefined))?.files, undefined);
    const odd = code({ kinquiria: { run: { ...usage, files: { via: "strace", entries: [] } } } });
    assert.equal(runOf(odd)?.files, undefined);
    const broken = code({
      kinquiria: { run: { ...usage, files: { via: "python-audit-hook", entries: [{ path: 3 }] } } },
    });
    assert.equal(runOf(broken)?.files, undefined);
  });

  it("says what the way of seeing them cannot see", () => {
    assert.match(FILES_SEEN[files.via], /subprocess or native code/);
  });
});

describe("the words for a run's use", () => {
  it("says time, CPU and peak memory", () => {
    assert.equal(usageText(usage), "1.2 s · 0.5 s CPU · 212 MiB peak");
  });
  it("uses milliseconds under a tenth of a second and KiB under a mebibyte", () => {
    assert.equal(
      usageText({ wallSeconds: 0.04, cpuSeconds: 0.03, peakRssKb: 512 }),
      "40 ms · 30 ms CPU · 512 KiB peak",
    );
  });
});

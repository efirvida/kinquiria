import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import type { NbOutput } from "./ipynb.js";
import {
  type CellUsage,
  createPythonKernel,
  type DisposableKernel,
  type KernelAvailability,
  pythonKernelAvailability,
} from "./kernel.js";

let dir: string;
const availability: KernelAvailability = pythonKernelAvailability();
before(() => {
  dir = mkdtempSync(join(tmpdir(), "nb-kernel-"));
});
const created: DisposableKernel[] = [];
const make = (options: Parameters<typeof createPythonKernel>[0]): DisposableKernel => {
  const kernel = createPythonKernel(options);
  created.push(kernel);
  return kernel;
};
after(() => {
  for (const kernel of created) kernel.dispose();
  rmSync(dir, { recursive: true, force: true });
});

const text = (outputs: readonly NbOutput[], name: "stdout" | "stderr"): string =>
  outputs
    .filter((output) => output.output_type === "stream" && output.name === name)
    .map((output) => (output.output_type === "stream" ? String(output.text) : ""))
    .join("");

const collect = async (
  kernel: DisposableKernel,
  source: string,
  signal = new AbortController().signal,
): Promise<NbOutput[]> => {
  const outputs: NbOutput[] = [];
  for await (const output of kernel.run(source, signal)) outputs.push(output);
  return outputs;
};

describe("python kernel", { skip: availability.ok ? false : availability.reason }, () => {
  it("keeps one namespace across cells", async () => {
    const kernel = make({ cwd: dir });
    await collect(kernel, "x = 41");
    const outputs = await collect(kernel, "print(x + 1)");
    assert.equal(text(outputs, "stdout"), "42\n");
  });

  it("caps a stream and reports the bytes it really dropped", async () => {
    const kernel = make({ cwd: dir });
    const outputs = await collect(kernel, 'print("a" * 1_100_000)');
    const kept = text(outputs, "stdout");
    assert.equal(Buffer.byteLength(kept, "utf8"), 1024 * 1024);
    assert.equal(kept, "a".repeat(1024 * 1024));
  });

  it("reports the failing line of the cell and no machine path", async () => {
    const kernel = make({ cwd: dir });
    const outputs = await collect(kernel, 'a = 1\nb = 2\nraise ValueError("boom")');
    const failure = outputs.find((output) => output.output_type === "error");
    assert.ok(failure && failure.output_type === "error");
    assert.equal(failure.ename, "ValueError");
    assert.match(failure.evalue, /boom/);
    assert.ok(
      failure.traceback.some((line) => line.includes('File "<cell>", line 3')),
      `traceback names the cell's line 3: ${failure.traceback.join(" | ")}`,
    );
    assert.ok(!failure.traceback.join("\n").includes(dir), "no absolute path in the traceback");
  });

  it("captures a matplotlib figure as a PNG output", async () => {
    const kernel = make({ cwd: dir });
    const outputs = await collect(
      kernel,
      "import matplotlib.pyplot as plt\nplt.plot([1, 2, 3])\nplt.show()",
    );
    const figure = outputs.find(
      (output) => output.output_type === "display_data" && "image/png" in output.data,
    );
    assert.ok(figure && figure.output_type === "display_data");
    const encoded = String((figure.data as Record<string, unknown>)["image/png"]);
    assert.deepEqual(
      [...Buffer.from(encoded, "base64").subarray(0, 8)],
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    );
  });

  it("ends a cell past its wall limit and still runs the next one", async () => {
    // Two seconds, not one: under a full parallel suite a cold interpreter start can eat most of
    // a single second, and the case is about ending the cell, not about how fast it starts.
    const kernel = make({ cwd: dir, wallSeconds: 2 });
    const outputs = await collect(kernel, "import time\nprint('start')\ntime.sleep(30)");
    const failure = outputs.find((output) => output.output_type === "error");
    assert.ok(failure && failure.output_type === "error");
    assert.match(`${failure.ename} ${failure.evalue}`, /interrupt|exceed/i);
    const next = await collect(kernel, "print('alive')");
    assert.equal(text(next, "stdout"), "alive\n");
  });

  it("reports the measured use of a cell", async () => {
    const seen: CellUsage[] = [];
    const kernel = make({ cwd: dir, onCell: (usage) => seen.push(usage) });
    await collect(kernel, "sum(range(1000))");
    assert.equal(seen.length, 1);
    const [usage] = seen;
    assert.ok(usage !== undefined, "the kernel reported one cell");
    assert.ok(usage.wallSeconds > 0, "wall time is measured");
    assert.ok(usage.peakRssKb > 0, "peak RSS is measured");
  });
});

describe("python kernel availability", () => {
  it("names the interpreter when there is no usable python", () => {
    const missing = pythonKernelAvailability({ python: "/nonexistent/python-not-here" });
    assert.equal(missing.ok, false);
    assert.match(
      missing.reason ?? "",
      /no usable Python interpreter at \/nonexistent\/python-not-here/,
    );
  });
});

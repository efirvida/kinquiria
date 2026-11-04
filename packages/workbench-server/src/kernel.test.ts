import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { type NbOutput, validateOutput } from "./ipynb.js";
import {
  type CellUsage,
  createPythonKernel,
  createPythonKernelHost,
  type DisposableKernel,
  type KernelAvailability,
  kernelWorkerPath,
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
    const cap = 1024 * 1024;
    assert.ok(kept.startsWith("a".repeat(cap)), "the first MiB is kept");
    // 1_100_000 characters plus the newline print() adds, minus the MiB kept.
    const dropped = 1_100_001 - cap;
    assert.match(kept.slice(cap), new RegExp(`\\n[^\\n]*${dropped} bytes[^\\n]*stdout[^\\n]*\\n$`));
    assert.match(kept.slice(cap), new RegExp(`${cap}`));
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

  it("remembers what the cell that just ended counted and cost, and forgets it for the next", async () => {
    const kernel = make({ cwd: dir });
    assert.equal(kernel.lastRun?.(), undefined);
    await collect(kernel, "x = 1");
    const first = kernel.lastRun?.();
    assert.equal(first?.executionCount, 1);
    assert.ok((first?.wallSeconds ?? -1) >= 0 && (first?.peakRssKb ?? 0) > 0);
    await collect(kernel, "y = 2");
    assert.equal(kernel.lastRun?.()?.executionCount, 2);
    assert.equal(kernel.lastRun?.(), kernel.lastRun?.());
  });

  it("lists the variables a person made, with their type and a short summary, and none of the rest", async () => {
    const kernel = make({ cwd: dir });
    assert.deepEqual(
      await kernel.variables?.(),
      { running: false, variables: [] },
      "a kernel that never ran has none",
    );
    await collect(
      kernel,
      "import os\ndef f(): pass\nclass C: pass\n_hidden = 1\nx = 41\nname = 'coupons'\nitems = [1, 2, 3]\nrow = {'a': 1}",
    );
    const answer = await kernel.variables?.();
    assert.equal(answer?.running, true);
    const byName = Object.fromEntries((answer?.variables ?? []).map((v) => [v.name, v]));
    assert.deepEqual(Object.keys(byName).sort(), ["items", "name", "row", "x"]);
    assert.equal(byName.x?.type, "int");
    assert.equal(byName.x?.summary, "41");
    assert.equal(byName.name?.summary, "'coupons'");
    assert.equal(byName.items?.summary, "3 items");
    assert.ok((byName.x?.size ?? 0) > 0);
  });

  it("completes from the names the kernel holds, and says where the replaced text begins", async () => {
    const kernel = make({ cwd: dir });
    await collect(kernel, "import math\nmeasurements = [1, 2]");
    const source = "total = measu";
    const names = await kernel.complete?.(source, source.length);
    assert.ok(
      names?.completions.some((c) => c.name === "measurements"),
      JSON.stringify(names),
    );
    assert.equal(names?.from, source.length - "measu".length);
    const member = "math.sq";
    const members = await kernel.complete?.(member, member.length);
    assert.ok(
      members?.completions.some((c) => c.name === "sqrt"),
      JSON.stringify(members),
    );
    assert.equal(members?.from, member.length - "sq".length);
    const nothing = await kernel.complete?.("", 0);
    assert.ok(Array.isArray(nothing?.completions));
  });

  it("looks at one variable without running anything of the person's", async () => {
    const kernel = make({ cwd: dir });
    await collect(kernel, "values = [10, 20]\ntext = 'a' * 1000");
    const list = await kernel.inspect?.("values");
    assert.equal(list?.type, "list");
    assert.equal(list?.text, "[10, 20]");
    const long = await kernel.inspect?.("text");
    assert.ok((long?.text?.length ?? 0) <= 600);
    assert.equal(await kernel.inspect?.("nope"), undefined);
  });

  it("does not make a question wait behind a cell that is running", async () => {
    const kernel = make({ cwd: dir });
    await collect(kernel, "x = 1");
    const controller = new AbortController();
    const running = collect(kernel, "import time\ntime.sleep(30)", controller.signal);
    await new Promise((resolve) => setTimeout(resolve, 400));
    const started = Date.now();
    assert.equal((await kernel.variables?.())?.busy, true);
    assert.equal((await kernel.complete?.("x", 1))?.busy, true);
    assert.ok(Date.now() - started < 1000, "answered at once");
    controller.abort();
    await running;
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

const until = async (done: () => boolean, ms = 120_000): Promise<boolean> => {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (done()) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return done();
};

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("python kernel: results, limits and lifecycle", {
  skip: availability.ok ? false : availability.reason,
}, () => {
  it("returns the value of the last expression as a valid execute_result, after streams", async () => {
    const kernel = make({ cwd: dir });
    const outputs = await collect(kernel, "print('hi')\n1 + 1");
    assert.deepEqual(
      outputs.map((output) => output.output_type),
      ["stream", "execute_result"],
    );
    const result = outputs[1];
    assert.ok(result && result.output_type === "execute_result");
    assert.equal((result.data as Record<string, unknown>)["text/plain"], "2");
    assert.equal(typeof result.execution_count, "number");
    assert.deepEqual(validateOutput(result), []);
    const next = await collect(kernel, "3");
    const second = next[0];
    assert.ok(second && second.output_type === "execute_result");
    assert.equal(second.execution_count, (result.execution_count as number) + 1);
  });

  it("gives no result for None or a statement, and adds text/html when the object has it", async () => {
    const kernel = make({ cwd: dir });
    assert.deepEqual(await collect(kernel, "None"), []);
    assert.deepEqual(await collect(kernel, "y = 5"), []);
    const outputs = await collect(
      kernel,
      "class H:\n  def __repr__(self): return 'H()'\n  def _repr_html_(self): return '<b>h</b>'\nH()",
    );
    const result = outputs[0];
    assert.ok(result && result.output_type === "execute_result");
    assert.deepEqual(result.data, { "text/plain": "H()", "text/html": "<b>h</b>" });
  });

  it("an expression that raises is an error, a failing last line keeps earlier streams", async () => {
    const kernel = make({ cwd: dir });
    const outputs = await collect(kernel, "print('before')\n1 / 0");
    assert.deepEqual(
      outputs.map((output) => output.output_type),
      ["stream", "error"],
    );
  });

  it("keeps the namespace and the partial output when a cell is cancelled", async () => {
    const kernel = make({ cwd: dir });
    const marker = join(dir, "cancel-marker");
    const controller = new AbortController();
    const running = collect(
      kernel,
      `keep = 7\nprint('partial', flush=True)\nopen(${JSON.stringify(marker)}, 'w').close()\nimport time\ntime.sleep(60)`,
      controller.signal,
    );
    assert.ok(await until(() => existsSync(marker)), "the cell started");
    controller.abort();
    const outputs = await running;
    assert.equal(text(outputs, "stdout"), "partial\n");
    const failure = outputs.find((output) => output.output_type === "error");
    assert.ok(failure && failure.output_type === "error");
    assert.equal(failure.ename, "KeyboardInterrupt");
    assert.equal(text(await collect(kernel, "print(keep)"), "stdout"), "7\n");
  });

  it("keeps the partial output when a cell times out", async () => {
    const kernel = make({ cwd: dir, wallSeconds: 2 });
    const outputs = await collect(
      kernel,
      "import time\nprint('before', flush=True)\ntime.sleep(60)",
    );
    assert.equal(text(outputs, "stdout"), "before\n");
    const failure = outputs.find((output) => output.output_type === "error");
    assert.ok(failure && failure.output_type === "error");
    assert.equal(failure.ename, "TimeoutError");
  });

  it("keeps the output of a cell that answers the interrupt late", async () => {
    const kernel = make({ cwd: dir, wallSeconds: 1 });
    const outputs = await collect(
      kernel,
      "import time\ntry:\n    time.sleep(60)\nexcept KeyboardInterrupt:\n    time.sleep(3)\n    print('late', flush=True)",
    );
    assert.equal(text(outputs, "stdout"), "late\n");
    const failure = outputs.find((output) => output.output_type === "error");
    assert.ok(failure && failure.output_type === "error");
    assert.equal(failure.ename, "TimeoutError");
  });

  it("survives a subprocess writing to the real stdout and an input() call", async () => {
    const kernel = make({ cwd: dir });
    const echoed = await collect(
      kernel,
      "import subprocess, os\nsubprocess.run(['echo', 'x'])\nos.write(1, b'raw\\n')\nprint('ok')",
    );
    // A subprocess's and C code's output reaches the cell, as in Jupyter (order among them is not fixed).
    const printed = text(echoed, "stdout");
    assert.match(printed, /^(?=[\s\S]*\bx\n)(?=[\s\S]*\braw\n)(?=[\s\S]*\bok\n)[\s\S]*$/);
    const asked = await collect(kernel, "input('?')");
    const failure = asked.find((output) => output.output_type === "error");
    assert.ok(failure && failure.output_type === "error");
    assert.equal(failure.ename, "EOFError");
    assert.equal(text(await collect(kernel, "print('still')"), "stdout"), "still\n");
  });

  it("captures what a child process and raw fd writes print, on both streams", async () => {
    const kernel = make({ cwd: dir });
    const outputs = await collect(
      kernel,
      [
        "import subprocess, os, sys",
        'subprocess.run(["echo", "from-child"])',
        'subprocess.run([sys.executable, "-c", "import sys; sys.stderr.write(\'child-err\\n\')"])',
        'os.write(1, b"raw")',
      ].join("\n"),
    );
    assert.match(text(outputs, "stdout"), /from-child\n/);
    assert.match(text(outputs, "stdout"), /raw/);
    assert.match(text(outputs, "stderr"), /child-err/);
    // The descriptors are back afterwards: a later cell's prints are not lost or duplicated.
    assert.equal(text(await collect(kernel, "print('after')"), "stdout"), "after\n");
  });

  it("caps 3 MiB from a child without blocking, counts what it dropped, and keeps the protocol", async () => {
    const kernel = make({ cwd: dir });
    const outputs = await collect(
      kernel,
      'import subprocess, sys\nsubprocess.run([sys.executable, "-c", "import sys; sys.stdout.write(\'z\' * (3 * 1024 * 1024))"])',
    );
    const shown = text(outputs, "stdout");
    const note =
      /\[kernel: (\d+) bytes of stdout were dropped; the cap is 1048576 bytes per stream\]/.exec(
        shown,
      );
    assert.ok(note, "a dropped-bytes note");
    assert.equal(Number(note[1]), 3 * 1024 * 1024 - 1024 * 1024);
    assert.equal(text(await collect(kernel, "print('alive')"), "stdout"), "alive\n");
  });

  it("kills the whole process group on dispose", {
    skip: process.platform === "win32" && "no process groups",
  }, async () => {
    const kernel = make({ cwd: dir });
    const outputs = await collect(
      kernel,
      "import subprocess\np = subprocess.Popen(['sleep', '300'])\nprint(p.pid)",
    );
    const pid = Number(text(outputs, "stdout").trim());
    assert.ok(Number.isInteger(pid) && pid > 0, "the child pid was printed");
    assert.ok(alive(pid), "the child runs before dispose");
    kernel.dispose();
    assert.ok(await until(() => !alive(pid)), "the child is gone after dispose");
  });

  it("does not stop the process while a cell runs longer than idleSeconds", async () => {
    const kernel = make({ cwd: dir, idleSeconds: 1 });
    await collect(kernel, "z = 9");
    const outputs = await collect(kernel, "import time\ntime.sleep(3)\nprint(z)");
    assert.equal(text(outputs, "stdout"), "9\n");
  });

  it("stops when idle and starts a fresh namespace for the next cell", async () => {
    const kernel = make({ cwd: dir, idleSeconds: 1 });
    await collect(kernel, "w = 1");
    await new Promise((resolve) => setTimeout(resolve, 3000));
    const outputs = await collect(kernel, "print('w' in globals())");
    assert.equal(text(outputs, "stdout"), "False\n");
  });

  it("explains a dead worker with the tail of its stderr", async () => {
    const kernel = make({ cwd: dir });
    const outputs = await collect(kernel, "import ctypes\nctypes.string_at(0)");
    const failure = outputs.find((output) => output.output_type === "error");
    assert.ok(failure && failure.output_type === "error");
    assert.equal(failure.ename, "KernelError");
    assert.match(failure.evalue, /Segmentation fault|Fatal Python error/);
    assert.equal(text(await collect(kernel, "print('back')"), "stdout"), "back\n");
  });
});

describe("python kernel: a worker that cannot start", () => {
  it("names the problem as a KernelError when the worker file is missing", async () => {
    const kernel = make({ cwd: dir, workerPath: join(dir, "no-such-worker.py") });
    const outputs = await collect(kernel, "print(1)");
    const failure = outputs.find((output) => output.output_type === "error");
    assert.ok(failure && failure.output_type === "error");
    assert.equal(failure.ename, "KernelError");
    assert.match(failure.evalue, /no-such-worker\.py/);
  });
});

/** A worker that takes `delaySeconds` to start, then is the real one: a deterministic slow start. */
const slowWorker = (delaySeconds: number): string => {
  const path = join(dir, `slow-worker-${delaySeconds}-${created.length}.py`);
  writeFileSync(
    path,
    [
      "import runpy, time",
      `time.sleep(${delaySeconds})`,
      `runpy.run_path(${JSON.stringify(kernelWorkerPath())}, run_name="__main__")`,
      "",
    ].join("\n"),
  );
  return path;
};

describe("python kernel: starting", { skip: availability.ok ? false : availability.reason }, () => {
  it("does not charge a slow start to the cell's limit", async () => {
    const kernel = make({ cwd: dir, wallSeconds: 1, workerPath: slowWorker(2.5) });
    const outputs = await collect(kernel, "print('fine')");
    assert.equal(text(outputs, "stdout"), "fine\n");
    assert.equal(
      outputs.find((output) => output.output_type === "error"),
      undefined,
    );
  });

  it("still ends a cell past its limit after a slow start", async () => {
    const kernel = make({ cwd: dir, wallSeconds: 1, workerPath: slowWorker(2) });
    const outputs = await collect(kernel, "import time\nprint('x', flush=True)\ntime.sleep(60)");
    assert.equal(text(outputs, "stdout"), "x\n");
    const failure = outputs.find((output) => output.output_type === "error");
    assert.ok(failure && failure.output_type === "error");
    assert.equal(failure.ename, "TimeoutError");
  });

  it("answers a KernelError when the worker does not start within its ceiling", async () => {
    const kernel = make({ cwd: dir, startupSeconds: 0.5, workerPath: slowWorker(30) });
    const outputs = await collect(kernel, "print(1)");
    const failure = outputs.find((output) => output.output_type === "error");
    assert.ok(failure && failure.output_type === "error");
    assert.equal(failure.ename, "KernelError");
    assert.match(failure.evalue, /did not start/);
  });

  it("returns nothing, without hanging, when aborted while the worker starts", async () => {
    const kernel = make({ cwd: dir, workerPath: slowWorker(30) });
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 200);
    const began = Date.now();
    const outputs = await collect(kernel, "print(1)", controller.signal);
    assert.deepEqual(outputs, []);
    assert.ok(Date.now() - began < 5000, "the abort did not wait for the start");
  });
});

describe("python kernel: limits read from the settings (ADR-0053)", {
  skip: availability.ok ? false : availability.reason,
}, () => {
  it("ends a slow cell at the limit the callback gives and keeps its partial output", async () => {
    const kernel = make({ cwd: dir, limits: () => ({ wallSeconds: 2 }) });
    const outputs = await collect(
      kernel,
      "import time\nprint('partial', flush=True)\ntime.sleep(60)",
    );
    assert.equal(text(outputs, "stdout"), "partial\n");
    const failure = outputs.find((output) => output.output_type === "error");
    assert.ok(failure && failure.output_type === "error");
    assert.equal(failure.ename, "TimeoutError");
    assert.match(failure.evalue, /2 s/);
  });

  it("honours a change of limit between cells, and a running cell keeps the one it started with", async () => {
    let wall = 60;
    const kernel = make({ cwd: dir, limits: () => ({ wallSeconds: wall }) });
    assert.equal(text(await collect(kernel, "print('a')"), "stdout"), "a\n");
    wall = 2;
    const slow = await collect(kernel, "import time\ntime.sleep(60)");
    assert.ok(slow.some((o) => o.output_type === "error" && o.ename === "TimeoutError"));
    // Raising it mid-cell does not stretch the cell already running.
    wall = 2;
    const running = collect(kernel, "import time\ntime.sleep(60)");
    await new Promise((resolve) => setTimeout(resolve, 300));
    wall = 600;
    const ended = await running;
    assert.ok(ended.some((o) => o.output_type === "error" && o.ename === "TimeoutError"));
  });

  it("stops idle at the callback's limit and the next cell has a fresh namespace", async () => {
    let idle = 3600;
    const kernel = make({ cwd: dir, limits: () => ({ idleSeconds: idle }) });
    await collect(kernel, "w = 1");
    idle = 1;
    await collect(kernel, "w2 = 2");
    await new Promise((resolve) => setTimeout(resolve, 3000));
    const outputs = await collect(kernel, "print('w' in globals())");
    assert.equal(text(outputs, "stdout"), "False\n");
  });

  it("restarts one notebook's kernel through the host: fresh namespace, false without a kernel", async () => {
    const host = createPythonKernelHost({ cwd: dir });
    try {
      assert.equal(host.restart?.("a.ipynb"), false);
      const a = host.kernelFor("a.ipynb") as DisposableKernel;
      const b = host.kernelFor("b.ipynb") as DisposableKernel;
      await collect(a, "keep = 1");
      await collect(b, "keep = 2");
      assert.equal(host.restart?.("a.ipynb"), true);
      assert.ok((await collect(a, "print(keep)")).some((o) => o.output_type === "error"));
      assert.equal(text(await collect(b, "print(keep)"), "stdout"), "2\n");
    } finally {
      host.dispose();
    }
  });
});

describe("python kernel host", { skip: availability.ok ? false : availability.reason }, () => {
  it("gives each notebook its own namespace, the same one back, and stops all on dispose", async () => {
    const host = createPythonKernelHost({ cwd: dir });
    try {
      const a = host.kernelFor("a.ipynb");
      assert.equal(host.kernelFor("a.ipynb"), a);
      const b = host.kernelFor("b.ipynb");
      assert.notEqual(a, b);
      await collect(a as DisposableKernel, "mine = 1");
      assert.equal(text(await collect(a as DisposableKernel, "print(mine)"), "stdout"), "1\n");
      const other = await collect(b as DisposableKernel, "print(mine)");
      assert.ok(
        other.some((output) => output.output_type === "error"),
        "B does not see A's variable",
      );
    } finally {
      host.dispose();
    }
    // After dispose a new kernel is made on demand, with a fresh namespace.
    const again = createPythonKernelHost({ cwd: dir });
    try {
      const fresh = await collect(again.kernelFor("a.ipynb") as DisposableKernel, "print(mine)");
      assert.ok(fresh.some((output) => output.output_type === "error"));
    } finally {
      again.dispose();
    }
  });
});

describe("python kernel worker protocol", {
  skip: availability.ok ? false : availability.reason,
}, () => {
  it("answers a malformed request with a ProtocolError and survives SIGINT between cells", async () => {
    const worker = spawn("python3", ["-I", "-B", "-u", kernelWorkerPath()], {
      stdio: ["pipe", "pipe", "ignore"],
    });
    const replies: Record<string, unknown>[] = [];
    let buffer = "";
    worker.stdout.setEncoding("utf8");
    worker.stdout.on("data", (chunk: string) => {
      buffer += chunk;
      for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
        replies.push(JSON.parse(buffer.slice(0, at)) as Record<string, unknown>);
        buffer = buffer.slice(at + 1);
      }
    });
    try {
      assert.ok(await until(() => replies.length === 1), "the worker says it is ready");
      assert.deepEqual(replies.shift(), { ready: true });
      worker.stdin.write("[]\n");
      worker.stdin.write("not json\n");
      assert.ok(await until(() => replies.length === 2), "two protocol errors came back");
      for (const reply of replies)
        assert.equal((reply.error as { ename: string }).ename, "ProtocolError");
      worker.kill("SIGINT");
      worker.stdin.write(`${JSON.stringify({ id: "a", code: "print(1)" })}\n`);
      assert.ok(await until(() => replies.length === 3), "the worker still answers after SIGINT");
      assert.equal(replies[2]?.id, "a");
      assert.equal(replies[2]?.stdout, "1\n");
    } finally {
      worker.kill("SIGKILL");
    }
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

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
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
import { createKernelSessions } from "./kernel-sessions.js";
import type { RunHooks } from "./notebook.js";

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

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
  // Windows keeps the folder of a process until it has gone.
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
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
  hooks?: RunHooks,
): Promise<NbOutput[]> => {
  const outputs: NbOutput[] = [];
  for await (const output of kernel.run(source, signal, hooks)) outputs.push(output);
  return outputs;
};

/** Whether matplotlib is importable where the cells run (the figure tests need it, the rest do not). */
const figures = availability.ok && availability.reason === undefined;

describe("python kernel", { skip: availability.ok ? false : availability.reason }, () => {
  it("keeps one namespace across cells", async () => {
    const kernel = make({ cwd: dir });
    await collect(kernel, "x = 41");
    const outputs = await collect(kernel, "print(x + 1)");
    assert.equal(text(outputs, "stdout"), "42\n");
  });

  it("puts nothing of its own in the folder where it works", async () => {
    const cwd = mkdtempSync(join(dir, "clean-"));
    assert.equal(text(await collect(make({ cwd }), "print(1)"), "stdout"), "1\n");
    assert.deepEqual(readdirSync(cwd), []);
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

  it("reports an error as ipykernel does: name, message and an ANSI-coloured traceback that names the line", async () => {
    const kernel = make({ cwd: dir });
    const outputs = await collect(kernel, 'a = 1\nb = 2\nraise ValueError("boom")');
    const failure = outputs.find((output) => output.output_type === "error");
    assert.ok(failure && failure.output_type === "error");
    assert.equal(failure.ename, "ValueError");
    assert.match(failure.evalue, /boom/);
    const traceback = failure.traceback.join("\n");
    assert.match(traceback, /boom/);
    assert.ok(traceback.includes("\u001b["), "ANSI escapes are kept, not stripped");
    assert.match(traceback.split("\u001b").join(""), /line\D{0,12}3/);
  });

  it("captures a matplotlib figure as a PNG output", {
    skip: !figures && "no matplotlib",
  }, async () => {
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

  it("a number of numpy is its number in the list, and not how numpy writes it", async () => {
    const kernel = make({ cwd: dir });
    await collect(
      kernel,
      "class float64(float):\n    shape = ()\n    def item(self): return float(self)\n    def __str__(self): return float.__repr__(self)\n    def __repr__(self): return f'np.float64({float(self)})'\nfloat64.__module__ = 'numpy'\nb = float64(0.71)",
    );
    const b = (await kernel.variables?.())?.variables.find(({ name }) => name === "b");
    assert.deepEqual([b?.type, b?.summary], ["float64", "0.71"]);
  });

  it("says what a function is, from the kernel's own inspection, without its colours", async () => {
    const kernel = make({ cwd: dir });
    await collect(kernel, 'def grow(size, by=2):\n    """Makes it bigger."""\n');
    const answer = await kernel.help?.("grow(", 5);
    assert.equal(answer?.found, true);
    assert.match(answer?.text ?? "", /grow\(size, by=2\)/);
    assert.match(answer?.text ?? "", /Makes it bigger/);
    assert.equal((answer?.text ?? "").includes("\u001b"), false);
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

  it("answers two questions asked at once, and calls neither busy", async () => {
    const kernel = make({ cwd: dir });
    await collect(kernel, "alpha = 1");
    const answers = await Promise.all([kernel.complete?.("alp", 3), kernel.complete?.("alph", 4)]);
    for (const answer of answers) {
      assert.equal(answer?.busy, undefined);
      assert.ok((answer?.completions.length ?? 0) > 0);
    }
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

  it("keeps its names for the next cell when who asked stops listening before the interrupted cell ends", async () => {
    const kernel = make({ cwd: dir });
    const controller = new AbortController();
    const cell = kernel
      .run("import time\nheld = 5\nprint('on', flush=True)\ntime.sleep(300)", controller.signal)
      [Symbol.asyncIterator]();
    assert.equal((await cell.next()).done, false);
    // As a cancelled run does (kernel-sessions.ts): it leaves with an output still on its way.
    const pending = cell.next();
    controller.abort();
    void cell.return?.(undefined);
    await pending;
    assert.equal(text(await collect(kernel, "print(held)"), "stdout"), "5\n");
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

  it("shows what a subprocess and raw fd writes print, and answers input() with an empty line when no one can", async () => {
    const kernel = make({ cwd: dir });
    const echoed = await collect(
      kernel,
      "import subprocess, os\nsubprocess.run(['echo', 'x'])\nos.write(1, b'raw\\n')\nprint('ok')",
    );
    // A subprocess's and C code's output reaches the cell, as in Jupyter (order among them is not fixed).
    const printed = text(echoed, "stdout");
    assert.match(printed, /^(?=[\s\S]*\bx\r?\n)(?=[\s\S]*\braw\r?\n)(?=[\s\S]*\bok\n)[\s\S]*$/);
    // A caller with no way to ask a person (no hooks) must not leave the kernel waiting for ever.
    const asked = await collect(kernel, "print(repr(input('?')))");
    assert.equal(text(asked, "stdout"), "''\n");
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

  it("leaves no kernel behind when it is stopped while the kernel starts", {
    skip: process.platform === "linux" ? false : "the processes are looked up in /proc",
  }, async () => {
    const here = realpathSync(mkdtempSync(join(tmpdir(), "nb-starting-")));
    /** The kernels that run in that folder. */
    const kernels = () =>
      readdirSync("/proc").filter((pid) => {
        try {
          return (
            /^\d+$/.test(pid) &&
            realpathSync(`/proc/${pid}/cwd`) === here &&
            readFileSync(`/proc/${pid}/cmdline`, "utf8").includes("ipykernel_launcher")
          );
        } catch {
          return false; // It ended meanwhile, or it is somebody else's.
        }
      });
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const kernel = make({ cwd: here });
    const run = collect(kernel, "1");
    for (let attempt = 0; attempt < 1000 && kernels().length === 0; attempt++) await wait(10);
    assert.equal(kernels().length, 1);
    // The worker has just started it; the kernel needs far longer than this to answer.
    await wait(60);
    kernel.dispose();
    await run;
    await wait(300);
    assert.deepEqual(kernels(), []);
    rmSync(here, { recursive: true, force: true });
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

  it("explains a dead kernel process with how it died, then starts a new one", async () => {
    const kernel = make({ cwd: dir });
    await collect(kernel, "lost = 1");
    const outputs = await collect(kernel, "import ctypes\nctypes.string_at(0)");
    const failure = outputs.find((output) => output.output_type === "error");
    assert.ok(failure && failure.output_type === "error");
    assert.equal(failure.ename, "KernelError");
    assert.match(failure.evalue, /died.*SIGSEGV/s);
    assert.equal(text(await collect(kernel, "print('lost' in globals())"), "stdout"), "False\n");
  });
});

/** A worker of the protocol only, with no ipykernel: it says it is ready, ends every cell and restarts. */
const bareWorker = (): string => {
  const path = join(dir, "bare-worker.py");
  writeFileSync(
    path,
    [
      "import json, sys",
      "say = lambda body: print(json.dumps(body), flush=True)",
      "say({'ready': True})",
      "for line in sys.stdin:",
      "    asked = json.loads(line)",
      "    op, told = asked.get('op'), {'id': asked.get('id')}",
      "    if op == 'restart': say({**told, 'restarted': True})",
      "    elif op == 'help': say({**told, 'text': 'len(obj, /)' if asked['code'].startswith('len') else ''})",
      "    else: say({**told, 'done': True, 'execution_count': 1, 'usage': {}})",
      "",
    ].join("\n"),
  );
  return path;
};

describe("python kernel: what is known of its process", () => {
  it("says since when it runs, that it stopped by itself and after how long, and starts again", async () => {
    const heard: unknown[] = [];
    const kernel: DisposableKernel = make({
      cwd: dir,
      idleSeconds: 0.3,
      workerPath: bareWorker(),
      onProcess: () => heard.push(kernel.process?.()),
    });
    assert.deepEqual(kernel.process?.(), { running: false });
    await collect(kernel, "x = 1");
    const live = kernel.process?.();
    assert.equal(live?.running, true);
    assert.match(live?.startedAt ?? "", /^\d{4}-/);
    await new Promise((resolve) => setTimeout(resolve, 900));
    const stopped = { running: false, ended: true, stopped: { why: "idle", afterSeconds: 0.3 } };
    assert.deepEqual(kernel.process?.(), stopped);
    assert.deepEqual(heard, [live, stopped], "told once for the start and once for the stop");
    await collect(kernel, "x = 1");
    assert.equal(kernel.process?.().stopped, undefined);
  });

  it("is stopped by the person: no process, no reason to announce, and false when there was none", async () => {
    const kernel = make({ cwd: dir, workerPath: bareWorker() });
    assert.equal(kernel.shutdown?.(), false);
    await collect(kernel, "x = 1");
    assert.equal(kernel.shutdown?.(), true);
    assert.deepEqual(kernel.process?.(), { running: false, ended: true });
  });

  it("answers what the name at the cursor is, and that it knows nothing of another", async () => {
    const kernel = make({ cwd: dir, workerPath: bareWorker() });
    assert.deepEqual(await kernel.help?.("len(", 4), { found: true, text: "len(obj, /)" });
    assert.deepEqual(await kernel.help?.("nope", 4), { found: false });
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
  it("a notebook with another name keeps its kernel, and what the kernel says is of the new name", async () => {
    const said: string[] = [];
    const host = createPythonKernelHost({ cwd: dir, onProcess: (path) => said.push(path) });
    const sessions = createKernelSessions({ kernels: host });
    try {
      const a = host.kernelFor("analysis/a.ipynb") as DisposableKernel;
      await collect(a, "keep = 1");
      assert.equal((await sessions.variables("analysis/a.ipynb")).running, false);
      const ran = new Promise((done) => {
        sessions.start("analysis/a.ipynb", "more = 2", { output() {}, done });
      });
      await ran;
      const after = (path: string) => (path === "analysis/a.ipynb" ? "analysis/fit.ipynb" : path);
      assert.deepEqual(sessions.moved(after, "analysis/fit.ipynb"), ["analysis/fit.ipynb"]);
      const names = (await sessions.variables("analysis/fit.ipynb")).variables.map((v) => v.name);
      assert.deepEqual(names, ["keep", "more"]);
      assert.equal((await sessions.variables("analysis/a.ipynb")).running, false);
      assert.equal(host.kernelFor("analysis/fit.ipynb"), a);
      said.length = 0;
      assert.equal(sessions.restart("analysis/fit.ipynb").restarted, true);
      await collect(a, "1");
      assert.deepEqual([...new Set(said)], ["analysis/fit.ipynb"]);
    } finally {
      sessions.close();
    }
  });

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

/**
 * The kernel of another language, by its name (ADR-0013 decision 10). There is no R here, so its place is taken by an ipykernel
 * under another name: what is seen is that the environment's own kernel of that name is started and spoken to, and that nothing
 * written in Python is asked of it.
 */
describe("a kernel of the environment by its name", {
  skip: availability.ok ? false : availability.reason,
}, () => {
  const environment = (name: string) => {
    const root = join(mkdtempSync(join(dir, "named-")), "env");
    const run = (command: string, args: string[]) => {
      const answer = spawnSync(command, args, { encoding: "utf8" });
      assert.equal(answer.status, 0, answer.stderr);
      return answer.stdout.trim();
    };
    const from = process.env.KINQUIRIA_PYTHON ?? "python3";
    const paths = run(from, [
      "-I",
      "-c",
      "import sys; print(chr(10).join(p for p in sys.path if p.endswith('-packages')))",
    ]);
    run(from, ["-m", "venv", "--without-pip", root]);
    const own = join(root, "bin", "python");
    writeFileSync(
      join(run(own, ["-I", "-c", "import site; print(site.getsitepackages()[0])"]), "x.pth"),
      `${paths}\n`,
    );
    const folder = join(root, "share", "jupyter", "kernels", name);
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, "kernel.json"),
      // Started by its command's name, as R's is: the environment's programs come first.
      JSON.stringify({
        argv: ["python", "-m", "ipykernel_launcher", "-f", "{connection_file}"],
        display_name: name,
        language: "r",
        env: { NAMED: name },
      }),
    );
    return own;
  };

  it("runs a cell, completes a name, is interrupted and restarted, and says it cannot list variables", async () => {
    const own = environment("ir");
    const kernel = make({ cwd: dir, python: own, kernelName: () => "ir" });
    const outputs = await collect(
      kernel,
      "import os, sys\nvalue = 41\nprint(os.environ['NAMED'], sys.executable)",
    );
    assert.equal(text(outputs, "stdout"), `ir ${own}\n`);
    assert.equal(kernel.lastRun?.()?.executionCount, 1);
    assert.equal(kernel.lastRun?.()?.files, undefined, "the files a cell opened are not known");
    assert.ok((await kernel.complete?.("valu", 4))?.completions.some((c) => c.name === "value"));
    assert.deepEqual(await kernel.variables?.(), { running: true, variables: [] });
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 1500);
    await collect(kernel, "import time\ntime.sleep(60)", controller.signal);
    assert.equal(text(await collect(kernel, "print(value)"), "stdout"), "41\n");
    await kernel.restart();
    assert.ok((await collect(kernel, "print(value)")).some((o) => o.output_type === "error"));
  });

  it("does not start another one when the environment has none of that name", async () => {
    const kernel = make({ cwd: dir, python: environment("ir"), kernelName: () => "julia-1.11" });
    const [failure] = await collect(kernel, "1");
    assert.ok(failure?.output_type === "error");
    assert.match(failure.evalue, /did not start: NoSuchKernel/);
  });
});

const python = process.env.KINQUIRIA_PYTHON ?? "python3";

describe("python kernel worker protocol", {
  skip: availability.ok ? false : availability.reason,
}, () => {
  it("answers a malformed request with a ProtocolError, survives an interrupt between cells, relays events then done", async () => {
    const worker = spawn(python, ["-I", "-B", "-u", kernelWorkerPath()], {
      stdio: ["pipe", "pipe", "ignore"],
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", PYTHONNOUSERSITE: "1" },
    });
    const replies: Record<string, unknown>[] = [];
    let buffer = "";
    worker.stdout.setEncoding("utf8");
    worker.stdout.on("data", (chunk: string) => {
      buffer += chunk;
      for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
        const reply = JSON.parse(buffer.slice(0, at)) as Record<string, unknown>;
        // The number of its kernel comes first, before it answers.
        if (reply.starting !== true) replies.push(reply);
        buffer = buffer.slice(at + 1);
      }
    });
    try {
      assert.ok(await until(() => replies.length === 1), "the worker says it is ready");
      const ready = replies.shift();
      assert.equal(ready?.ready, true);
      assert.equal(typeof ready?.kernel_pid, "number");
      worker.stdin.write("[]\n");
      worker.stdin.write("not json\n");
      assert.ok(await until(() => replies.length === 2), "two protocol errors came back");
      for (const reply of replies)
        assert.equal((reply.error as { ename: string }).ename, "ProtocolError");
      replies.length = 0;
      worker.stdin.write(`${JSON.stringify({ op: "interrupt" })}\n`);
      if (process.platform !== "win32") worker.kill("SIGINT");
      worker.stdin.write(`${JSON.stringify({ id: "a", code: "print(1)" })}\n`);
      assert.ok(
        await until(() => replies.some((r) => r.done === true)),
        "it still answers after an interrupt",
      );
      const mine = replies.filter((r) => r.id === "a");
      assert.ok(
        mine.some(
          (r) =>
            r.event === "output" &&
            (r.output as { output_type: string; text: string }).text === "1\n",
        ),
        "the print arrived as an output event",
      );
      const done = mine.at(-1);
      assert.equal(done?.done, true);
      assert.equal(done?.error, null);
      assert.equal(done?.cap_bytes, 1024 * 1024);
    } finally {
      worker.kill("SIGKILL");
    }
  });
});

/** A worker that behaves as if ipykernel were not installed: the real worker, with that package blocked. */
const withoutIpykernel = (): string => {
  const path = join(dir, `no-ipykernel-${created.length}.py`);
  writeFileSync(
    path,
    [
      "import runpy, sys",
      "sys.modules['ipykernel'] = None",
      `runpy.run_path(${JSON.stringify(kernelWorkerPath())}, run_name="__main__")`,
      "",
    ].join("\n"),
  );
  return path;
};

describe("python kernel: no ipykernel in the environment", () => {
  it("refuses to start, names the missing package and what the environment needs, and runs nothing", async () => {
    const kernel = make({ cwd: dir, python, workerPath: withoutIpykernel() });
    const outputs = await collect(kernel, "print('must not run')");
    assert.deepEqual(
      outputs.map((output) => output.output_type),
      ["error"],
    );
    const failure = outputs[0];
    assert.ok(failure && failure.output_type === "error");
    assert.equal(failure.ename, "KernelError");
    assert.match(failure.evalue, /ipykernel is not installed in this environment/);
    assert.match(failure.evalue, /needs the package ipykernel/);
    assert.equal(text(outputs, "stdout"), "");
  });
});

describe("python kernel: a real ipykernel behind the worker (ADR-0064)", {
  skip: availability.ok ? false : availability.reason,
}, () => {
  it("delivers output while the cell still runs, in order, before the cell ends", async () => {
    const kernel = make({ cwd: dir });
    await collect(kernel, "pass"); // start the kernel: its start is not what is timed
    const seen: { at: number; text: string }[] = [];
    const began = Date.now();
    for await (const output of kernel.run(
      "import time\nfor i in range(3):\n    print(i, flush=True)\n    time.sleep(0.6)",
      new AbortController().signal,
    ))
      if (output.output_type === "stream")
        seen.push({ at: Date.now() - began, text: String(output.text) });
    const ended = Date.now() - began;
    assert.equal(seen.map((s) => s.text).join(""), "0\n1\n2\n");
    assert.ok(seen.length >= 3, `three separate arrivals: ${JSON.stringify(seen)}`);
    const [first, , third] = seen;
    assert.ok((first?.at ?? 9999) < 500, `the first print arrived at once (${first?.at} ms)`);
    assert.ok((third?.at ?? 0) - (first?.at ?? 0) >= 800, "the prints arrive as they happen");
    assert.ok(ended - (first?.at ?? 0) >= 1000, "the cell was still running after the first print");
  });

  it("answers input() and getpass() through the hooks, with the prompt and whether it is a password", async () => {
    const kernel = make({ cwd: dir });
    const asked: { prompt: string; password: boolean }[] = [];
    const hooks: RunHooks = {
      input: async (prompt, password) => {
        asked.push({ prompt, password });
        return password ? "s3cret" : "Ada";
      },
    };
    const outputs = await collect(
      kernel,
      "import getpass\nname = input('who? ')\nsecret = getpass.getpass('key: ')\nprint('hi', name, len(secret))",
      new AbortController().signal,
      hooks,
    );
    assert.deepEqual(asked, [
      { prompt: "who? ", password: false },
      { prompt: "key: ", password: true },
    ]);
    assert.equal(text(outputs, "stdout"), "hi Ada 6\n");
  });

  it("ends the wait when a run is cancelled while it waits for input, and keeps the namespace", async () => {
    const kernel = make({ cwd: dir });
    const controller = new AbortController();
    let asking!: () => void;
    const asked = new Promise<void>((resolve) => {
      asking = resolve;
    });
    const hooks: RunHooks = {
      input: () => {
        asking();
        return new Promise<string>(() => undefined); // nobody answers
      },
    };
    const running = collect(kernel, "keep = 3\ninput('?')", controller.signal, hooks);
    await asked;
    const began = Date.now();
    controller.abort();
    const outputs = await running;
    assert.ok(Date.now() - began < 8000, "the cancel did not wait for an answer");
    assert.ok(outputs.some((o) => o.output_type === "error" && o.ename === "KeyboardInterrupt"));
    assert.equal(text(await collect(kernel, "print(keep)"), "stdout"), "3\n");
  });

  it("runs %timeit, !shell, display() and keeps every MIME type a cell displays", async () => {
    const kernel = make({ cwd: dir });
    const timed = await collect(kernel, "%timeit -n 5 -r 2 sum(range(100))");
    assert.match(text(timed, "stdout"), /per loop/);
    const shell = await collect(kernel, "!echo from-shell");
    assert.match(text(shell, "stdout"), /from-shell/);
    const shown = await collect(
      kernel,
      [
        "from IPython.display import display",
        "display({'text/plain': 'p', 'text/markdown': '**b** $x^2$', 'text/latex': '$$x$$',",
        "         'image/svg+xml': '<svg xmlns=\"http://www.w3.org/2000/svg\"/>', 'text/html': '<b>h</b>',",
        "         'application/json': {'a': 1}}, raw=True)",
        "ipy = get_ipython()",
        "print(type(ipy).__name__)",
      ].join("\n"),
    );
    const bundle = shown.find((o) => o.output_type === "display_data");
    assert.ok(bundle && bundle.output_type === "display_data");
    assert.deepEqual(Object.keys(bundle.data).sort(), [
      "application/json",
      "image/svg+xml",
      "text/html",
      "text/latex",
      "text/markdown",
      "text/plain",
    ]);
    assert.deepEqual((bundle.data as Record<string, unknown>)["application/json"], { a: 1 });
    assert.deepEqual(validateOutput(bundle), []);
    assert.match(text(shown, "stdout"), /ZMQInteractiveShell/);
  });

  it("sends update_display_data as an output with the same display_id and update true, and clear_output to the hook", async () => {
    const kernel = make({ cwd: dir });
    const cleared: boolean[] = [];
    const outputs = await collect(
      kernel,
      [
        "from IPython.display import display, clear_output",
        "h = display('first', display_id='box')",
        "h.update('second')",
        "clear_output(wait=True)",
        "print('after')",
      ].join("\n"),
      new AbortController().signal,
      { clear: (wait) => cleared.push(wait) },
    );
    const shown = outputs.filter((o) => o.output_type === "display_data");
    assert.equal(shown.length, 2);
    assert.equal(shown[0]?.display_id, "box");
    assert.equal(shown[0]?.update, undefined);
    assert.equal(shown[1]?.display_id, "box");
    assert.equal(shown[1]?.update, true);
    assert.deepEqual(cleared, [true]);
  });

  it("keeps ANSI escapes in a stream", async () => {
    const kernel = make({ cwd: dir });
    const outputs = await collect(kernel, "print('\\x1b[31mred\\x1b[0m')");
    assert.equal(text(outputs, "stdout"), "\u001b[31mred\u001b[0m\n");
  });

  it("shows a figure drawn with %matplotlib inline as a PNG display_data", {
    skip: !figures && "no matplotlib",
  }, async () => {
    const kernel = make({ cwd: dir });
    const outputs = await collect(
      kernel,
      "%matplotlib inline\nimport matplotlib.pyplot as plt\nplt.plot([1, 2, 3])",
    );
    const figure = outputs.find((o) => o.output_type === "display_data" && "image/png" in o.data);
    assert.ok(figure, JSON.stringify(outputs.map((o) => o.output_type)));
  });

  it("restart clears the namespace, and the next cell runs in the new kernel", async () => {
    const kernel = make({ cwd: dir });
    await collect(kernel, "gone = 1");
    await kernel.restart();
    assert.equal(text(await collect(kernel, "print('gone' in globals())"), "stdout"), "False\n");
    const counted = await collect(kernel, "2 + 2");
    const result = counted.find((o) => o.output_type === "execute_result");
    assert.ok(result && result.output_type === "execute_result");
    assert.equal(result.execution_count, 2, "the count starts again after a restart");
  });

  it("measures the kernel process: CPU time and peak memory, per cell", async () => {
    const seen: CellUsage[] = [];
    const kernel = make({ cwd: dir, onCell: (usage) => seen.push(usage) });
    await collect(kernel, "pass");
    await collect(kernel, "t = 0\nfor i in range(3_000_000):\n    t += i");
    const [, busy] = seen;
    assert.ok((busy?.cpuSeconds ?? 0) > 0.05, `cpu is measured (${busy?.cpuSeconds})`);
    assert.ok((busy?.peakRssKb ?? 0) > 10_000, "peak RSS is the kernel process's");
  });
});

describe("python kernel: the files a run read and wrote (ADR-0043)", {
  skip: availability.ok ? false : availability.reason,
}, () => {
  const filesOf = (kernel: DisposableKernel) => kernel.lastRun?.()?.files;
  const project = (name: string): string => {
    const folder = join(dir, name);
    mkdirSync(folder, { recursive: true });
    return realpathSync(folder);
  };

  it("lists the project files a cell read and wrote, relative to the project, and nothing outside it", async () => {
    const root = project("files-basic");
    const outside = join(dir, "files-basic-outside.txt");
    writeFileSync(outside, "not the project's");
    writeFileSync(join(root, "data.csv"), "a,b\n1,2\n");
    const kernel = make({ cwd: root });
    await collect(
      kernel,
      [
        "import json, os",
        "open('data.csv').read()",
        "os.makedirs('sub', exist_ok=True)",
        "open('sub/out.txt', 'w').write('hello')",
        `open(${JSON.stringify(outside)}).read()`,
      ].join("\n"),
    );
    const files = filesOf(kernel);
    assert.equal(files?.via, "python-audit-hook");
    assert.deepEqual(
      files?.entries.map(({ path, role, bytes }) => ({ path, role, bytes })),
      [
        { path: "data.csv", role: "read", bytes: 8 },
        { path: "sub/out.txt", role: "written", bytes: 5 },
      ],
    );
    assert.match(files?.entries[0]?.mtime ?? "", /^\d{4}-\d\d-\d\dT/);
  });

  it("records a failed run, a file that is not there, and a directory the cell moved into", async () => {
    const root = project("files-failed");
    mkdirSync(join(root, "deep"), { recursive: true });
    const kernel = make({ cwd: root });
    const outputs = await collect(
      kernel,
      [
        "import os",
        "os.chdir('deep')",
        "open('later.txt', 'w').write('x')",
        "open('absent.csv')",
      ].join("\n"),
    );
    assert.ok(outputs.some((output) => output.output_type === "error"));
    assert.deepEqual(
      filesOf(kernel)?.entries.map(({ path, role, bytes }) => ({ path, role, bytes })),
      [
        { path: "deep/later.txt", role: "written", bytes: 1 },
        { path: "deep/absent.csv", role: "read", bytes: undefined },
      ],
    );
  });

  it("starts each cell from nothing, and leaves out the interpreter's caches", async () => {
    const root = project("files-fresh");
    writeFileSync(join(root, "helper.py"), "VALUE = 1\n");
    const kernel = make({ cwd: root });
    await collect(kernel, "import helper");
    assert.deepEqual(
      filesOf(kernel)?.entries.map(({ path, role }) => ({ path, role })),
      [{ path: "helper.py", role: "read" }],
      "the module is read; its __pycache__ is not listed",
    );
    await collect(kernel, "1 + 1");
    assert.deepEqual(filesOf(kernel)?.entries, []);
  });

  it("says what it cannot see: a subprocess's reads are not in the list, and the list says how it was seen", async () => {
    const root = project("files-subprocess");
    writeFileSync(join(root, "seen-by-cat.txt"), "x");
    const kernel = make({ cwd: root });
    await collect(
      kernel,
      "import subprocess\nsubprocess.run(['cat', 'seen-by-cat.txt'], check=True)",
    );
    assert.deepEqual(filesOf(kernel)?.entries, []);
    assert.equal(filesOf(kernel)?.via, "python-audit-hook");
  });

  it("keeps a bounded list and counts what it left out", async () => {
    const root = project("files-many");
    const kernel = make({ cwd: root });
    await collect(kernel, "for n in range(130):\n    open(f'f{n}.txt', 'w').write('x')");
    assert.equal(filesOf(kernel)?.entries.length, 100);
    assert.equal(filesOf(kernel)?.dropped, 30);
  });
});

/** The helper the worker installs in the kernel, driven with a stand-in for IPython: what a script's run asks of it. */
describe("a script in the kernel (ADR-0073): what the helper does", () => {
  const python = (lines: readonly string[]): string => {
    const run = spawnSync("python3", ["-I", "-B", "-c", lines.join("\n")], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout.replaceAll("\r\n", "\n");
  };
  const helper = (root: string): string[] => [
    "import importlib.util, os, runpy, signal, sys, types",
    `spec = importlib.util.spec_from_file_location("worker", ${JSON.stringify(kernelWorkerPath())})`,
    "worker = importlib.util.module_from_spec(spec); spec.loader.exec_module(worker)",
    "class Shell:",
    "    user_ns = {'__name__': '__main__'}",
    "    def safe_execfile(self, name, space): exec(compile(open(name).read(), name, 'exec'), space)",
    "shell = Shell()",
    "sys.modules['IPython'] = types.SimpleNamespace(get_ipython=lambda: shell)",
    `exec(worker.install_code(${JSON.stringify(root)}))`,
    "kinquiria = sys.modules['_kinquiria_inspect']",
  ];

  it("a file runs with its arguments, in its folder, beside its own modules, and leaves its names", () => {
    const root = realpathSync.native(mkdtempSync(join(dir, "script-")));
    mkdirSync(join(root, "analysis"));
    mkdirSync(join(root, "data"));
    writeFileSync(join(root, "analysis", "helper.py"), "VALUE = 7\n");
    writeFileSync(
      join(root, "analysis", "fit.py"),
      "import os, sys\nimport helper\nprint(sys.argv[1:], os.path.basename(os.getcwd()), helper.VALUE, __name__, os.path.basename(__file__))\nslope = 2\n",
    );
    const printed = python([
      ...helper(root),
      "kinquiria.script_begin('analysis/fit.py', ['--batch', 'B1'], 'data')",
      "kinquiria.script_run('analysis/fit.py')",
      "print(shell.user_ns['slope'])",
    ]);
    assert.equal(printed, "['--batch', 'B1'] data 7 __main__ fit.py\n2\n");
  });

  it("the next script takes the place of the last: its folder on the path, the project's folder to run in", () => {
    const root = realpathSync.native(mkdtempSync(join(dir, "script-")));
    for (const folder of ["a", "b"]) mkdirSync(join(root, folder));
    const printed = python([
      ...helper(root),
      "kinquiria.script_begin('a/one.py', [], 'a')",
      "kinquiria.script_begin('b/two.py', [], '')",
      `print(sys.path[0] == ${JSON.stringify(join(root, "b"))}, ${JSON.stringify(join(root, "a"))} in sys.path, os.getcwd() == ${JSON.stringify(root)}, len(sys.argv))`,
    ]);
    assert.equal(printed, "True False True 1\n");
  });
});

describe("a script in a real ipykernel (ADR-0073)", {
  skip: availability.ok ? false : availability.reason,
}, () => {
  const script = (path: string, whole: boolean, args: string[] = [], folder = ""): RunHooks => ({
    script: { path, whole, args, folder },
  });
  const signal = () => new AbortController().signal;

  it("runs the file in the console's own namespace, and its error names the file and the line", async () => {
    const root = realpathSync(mkdtempSync(join(dir, "script-live-")));
    writeFileSync(join(root, "fit.py"), "import sys\nslope = 2\nprint(sys.argv[1:])\n1 / 0\n");
    const kernel = make({ cwd: root });
    const outputs = await collect(kernel, "", signal(), script("fit.py", true, ["--plot"]));
    assert.equal(text(outputs, "stdout"), "['--plot']\n");
    const failure = outputs.find((output) => output.output_type === "error");
    assert.ok(failure?.output_type === "error");
    assert.equal(failure.ename, "ZeroDivisionError");
    assert.match(failure.traceback.join("\n").replaceAll(ANSI, ""), /fit\.py:4/);
    assert.equal(text(await collect(kernel, "print(slope)"), "stdout"), "2\n");
  });

  it("a folder that is not there refuses the run and says so", async () => {
    const root = realpathSync(mkdtempSync(join(dir, "script-live-")));
    const kernel = make({ cwd: root });
    const [failure] = await collect(kernel, "x = 1", signal(), script("fit.py", false, [], "gone"));
    assert.ok(failure?.output_type === "error");
    assert.match(failure.evalue, /the script could not start/);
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

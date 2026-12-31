import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath, parseNote } from "@kinquiria/core";
import { type ScriptPort, scriptTools } from "@kinquiria/harness";
import type { ConsoleEntry } from "./consoles.js";
import { createDocumentService } from "./documents.js";
import { type NbOutput, parseNotebook } from "./ipynb.js";
import { createKernelSessions } from "./kernel-sessions.js";
import type { Kernel, KernelHost, RunHooks } from "./notebook.js";
import { createNotebookPermissions } from "./notebook-permissions.js";
import { createScriptPort } from "./notebook-port.js";
import { pathAfter } from "./path-after.js";
import { createProjectScanner } from "./project-scan.js";
import { type MethodName, validateEvent, validateResult } from "./protocol.js";
import { writeRename } from "./renames.js";
import { cellsOf, createScriptsService, splitArguments } from "./scripts.js";

const FIT = "analysis/fit.py";
const TEXT = "import numpy as np\n\n# %% Fit\nslope = 2\nprint(slope)\n\n# %% Plot\nplot()\n";
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const stdout = (text: string): NbOutput => ({ output_type: "stream", name: "stdout", text });
const figure: NbOutput = {
  output_type: "display_data",
  data: { "image/png": PNG, "text/plain": "<Figure>" },
  metadata: {},
};

/** A kernel per session that prints what it was given, draws when asked to, and says what happened to it. */
function host() {
  const seen: { session: string; source: string; script: RunHooks["script"] }[] = [];
  const restarted: string[] = [];
  const made = new Map<string, Kernel>();
  const kernels: KernelHost = {
    language: "python",
    kernelFor(session) {
      const kernel = made.get(session) ?? {
        language: "python",
        async *run(source: string, signal: AbortSignal, hooks?: RunHooks) {
          seen.push({ session, source, script: hooks?.script });
          yield stdout("one\n");
          yield stdout("two\n");
          if (source.includes("plot()")) yield figure;
          if (source.includes("clear()")) {
            hooks?.clear?.(true);
            yield stdout("after\n");
          }
          if (source.includes("input()"))
            yield stdout(`${await hooks?.input?.("Batch? ", false)}\n`);
          if (source.includes("boom"))
            yield { output_type: "error", ename: "ValueError", evalue: "boom", traceback: [] };
          if (source.includes("WAIT"))
            await new Promise((resolve) => signal.addEventListener("abort", resolve));
        },
        lastRun: () => ({ wallSeconds: 1.2, cpuSeconds: 1, peakRssKb: 2048 }),
        variables: async () => ({
          running: true,
          variables: [{ name: "slope", type: "int", summary: "2", size: 28 }],
        }),
        shutdown: () => true,
      };
      made.set(session, kernel);
      return kernel;
    },
    restart(session) {
      restarted.push(session);
      return made.has(session);
    },
    dispose() {
      made.clear();
    },
  };
  return { kernels, seen, restarted };
}

const valid = <T>(method: MethodName, result: T): T => {
  assert.deepEqual(validateResult(method, result), []);
  return result;
};

async function withScripts(
  run: (rig: {
    dir: string;
    scripts: ReturnType<typeof createScriptsService>;
    port: ScriptPort;
    kernel: ReturnType<typeof host>;
    heard: string[];
    /** The console once nothing runs in it. */
    settled(console?: string): Promise<readonly ConsoleEntry[]>;
    cancel(runId: string): void;
    answer(runId: string, value: string): void;
  }) => Promise<void>,
  reason?: string,
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "wb-scripts-"));
  await mkdir(layoutPath(dir, "applicationFolder"), { recursive: true });
  await mkdir(join(dir, "analysis"));
  await mkdir(join(dir, "data"));
  await writeFile(join(dir, FIT), TEXT);
  const kernel = host();
  const heard: string[] = [];
  const documents = createDocumentService({ projectDir: dir, changed: () => undefined });
  const sessions = createKernelSessions({
    kernels: kernel.kernels,
    kernelGate: () =>
      reason === undefined
        ? {
            description: {
              environment: "fatigue",
              python: "3.12",
              lockfile: "abcd1234",
              sandboxed: false,
            },
          }
        : { reason },
  });
  const tell = (event: string, data: object) => {
    assert.deepEqual(validateEvent({ event, data } as never), []);
    heard.push(event);
  };
  const scripts = createScriptsService({
    projectDir: dir,
    documents,
    scanner: createProjectScanner({ projectDir: dir }),
    sessions,
    entry: (entry) => tell("console.entry", { entry }),
    output: (console, id, output) => tell("console.output", { console, id, output }),
    clear: (console, id, wait) => tell("console.output.clear", { console, id, wait }),
    cleared: (console) => tell("console.cleared", { console }),
  });
  const settled = async (console = "1") => {
    for (let attempt = 0; attempt < 400; attempt++) {
      const { entries } = valid("console.read", scripts.console.read(console));
      if (entries.length > 0 && entries.every((entry) => entry.status !== "running"))
        return entries;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error("the console did not settle");
  };
  try {
    await run({
      dir,
      scripts,
      port: createScriptPort(scripts, documents, sessions.info),
      kernel,
      heard,
      settled,
      cancel: sessions.cancel,
      answer: sessions.input,
    });
  } finally {
    sessions.close();
    await rm(dir, { recursive: true, force: true });
  }
}

test("the scripts are the project's .py files in any folder; a new one never takes another's name", () =>
  withScripts(async ({ dir, scripts }) => {
    await mkdir(join(dir, ".hidden"));
    await writeFile(join(dir, ".hidden/no.py"), "");
    await writeFile(join(dir, "setup.py"), "");
    const paths = async () =>
      valid("scripts.list", await scripts.list()).scripts.map((row) => row.path);
    assert.deepEqual(await paths(), [FIT, "setup.py"]);
    const first = valid("scripts.create", await scripts.create({}));
    assert.equal(first.path, "analysis/Untitled.py");
    assert.equal((await scripts.create({})).path, "analysis/Untitled-2.py");
    assert.equal(await readFile(join(dir, first.path), "utf8"), "");
    await assert.rejects(scripts.read("analysis/fit.ipynb"), /not a \.py file/);
    // Made for a table, it reads it; anything else is refused and leaves no file.
    await writeFile(join(dir, "lives.csv"), "a,b\n1,2\n");
    const reading = await scripts.create({ data: "lives.csv" });
    assert.equal(reading.path, "analysis/lives.py");
    assert.equal((await scripts.create({ data: "lives.csv" })).path, "analysis/lives-2.py");
    assert.equal(
      await readFile(join(dir, reading.path), "utf8"),
      'import pandas as pd\n\ndata = pd.read_csv("lives.csv")\ndata.head()\n',
    );
    await assert.rejects(scripts.create({ data: "setup.py" }), /not a CSV or TSV file/);
  }));

test("the file runs whole from disk with its arguments and folder; the console keeps what it printed", () =>
  withScripts(async ({ scripts, kernel, settled, heard }) => {
    valid(
      "scripts.configure",
      await scripts.configure({ path: FIT, arguments: '--batch "B 1"', folder: "data/" }),
    );
    const started = valid("scripts.run", await scripts.run({ path: FIT }));
    assert.ok("runId" in started);
    const [entry] = await settled();
    assert.deepEqual(kernel.seen[0]?.script, {
      path: FIT,
      whole: true,
      args: ["--batch", "B 1"],
      folder: "data",
    });
    assert.equal(entry?.kind, "file");
    assert.equal(entry?.path, FIT);
    assert.equal(entry?.status, "ok");
    assert.equal(entry?.seconds, 1.2);
    // Chunks of one stream are one text, as in a cell.
    assert.deepEqual(entry?.outputs, [stdout("one\ntwo\n"), figure]);
    assert.equal(heard[0], "console.entry");
    assert.equal(heard.at(-1), "console.entry");
  }));

test("some lines run as a cell: blank ones before them are left out, so an error's line is found", () =>
  withScripts(async ({ scripts, kernel, settled }) => {
    await scripts.run({ path: FIT, lines: { from: 2, to: 5 } });
    const [entry] = await settled();
    assert.equal(kernel.seen[0]?.source, "# %% Fit\nslope = 2\nprint(slope)");
    assert.equal(kernel.seen[0]?.script?.whole, false);
    assert.deepEqual([entry?.kind, entry?.from, entry?.to], ["lines", 3, 5]);
    await scripts.run({ path: FIT, lines: { from: 5, to: 5, columns: { from: 7, to: 12 } } });
    await settled();
    assert.equal(kernel.seen[1]?.source, "slope");
    await assert.rejects(scripts.run({ path: FIT, lines: { from: 4, to: 40 } }), /has 9 lines/);
  }));

test("a run leaves its record: its number, what ran, whether it was clean, how it ended, what it used and where", () =>
  withScripts(async ({ dir, scripts, kernel, settled }) => {
    await scripts.run({ path: FIT });
    await settled();
    await scripts.run({ path: FIT, lines: { from: 4, to: 4 } });
    await settled();
    await scripts.run({ path: FIT });
    await settled();
    await scripts.run({ path: FIT, clean: true });
    await settled();
    const { runs } = valid("scripts.runs", await scripts.runs(FIT));
    assert.deepEqual(
      runs.map(({ run, clean, from, to, status }) => ({ run, clean, from, to, status })),
      [
        { run: 4, clean: true, from: undefined, to: undefined, status: "ok" },
        { run: 3, clean: false, from: undefined, to: undefined, status: "ok" },
        { run: 2, clean: false, from: 4, to: 4, status: "ok" },
        { run: 1, clean: true, from: undefined, to: undefined, status: "ok" },
      ],
    );
    assert.deepEqual(kernel.restarted, ["console:1"]);
    const [line] = (await readFile(layoutPath(dir, "scriptRuns"), "utf8")).split("\n");
    const record = JSON.parse(line ?? "");
    assert.match(record.source, /^sha256:/);
    assert.equal(record.environment, "fatigue");
    assert.equal(record.lockfile, "abcd1234");
    assert.equal(record.wallSeconds, 1.2);
    assert.deepEqual(valid("scripts.runs", await scripts.runs("analysis/other.py")).runs, []);
  }));

test("a script with another name keeps its arguments, its folder, its console and its runs, also of the one that goes on", () =>
  withScripts(async ({ dir, scripts, settled, cancel }) => {
    const now = "analysis/study/fit-sn.py";
    await mkdir(join(dir, "analysis/data"), { recursive: true });
    const { console } = scripts.console.create();
    await scripts.configure({ path: FIT, arguments: "--n 5", folder: "analysis/data", console });
    await scripts.run({ path: FIT });
    await settled(console);
    await writeFile(join(dir, FIT), "WAIT\n");
    const going = await scripts.run({ path: FIT });
    assert.ok("runId" in going);
    await mkdir(join(dir, "analysis/study"));
    await rename(join(dir, FIT), join(dir, now));
    writeRename(dir, { at: new Date().toISOString(), from: FIT, to: now });
    scripts.moved(pathAfter({ from: FIT, to: now }));
    const { arguments: args, folder, console: its } = await scripts.read(now);
    assert.deepEqual([args, folder, its], ["--n 5", "analysis/data", console]);
    assert.equal((await scripts.read(FIT)).arguments, "");
    cancel(going.runId);
    for (let tries = 0; (await scripts.runs(now)).runs.length < 2 && tries < 50; tries++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal((await scripts.runs(now)).runs.length, 2);
    assert.deepEqual((await scripts.runs(FIT)).runs, []);
    const paths = scripts.console.read(console).entries.map(({ path }) => path);
    assert.deepEqual([...new Set(paths)], [now]);
    // Another one that takes the old name has nothing of it.
    await writeFile(join(dir, FIT), TEXT);
    await scripts.run({ path: FIT });
    await settled();
    assert.equal((await scripts.runs(FIT)).runs.length, 1);
  }));

test("typed code runs in the console and is no script's run", () =>
  withScripts(async ({ scripts, kernel, settled }) => {
    valid("console.run", scripts.console.run("1", "x = 1"));
    const [entry] = await settled();
    assert.deepEqual([entry?.kind, entry?.source], ["typed", "x = 1"]);
    assert.equal(kernel.seen[0]?.script, undefined);
    assert.deepEqual((await scripts.runs(FIT)).runs, []);
    // It used the kernel: a file that runs after it does not start clean.
    await scripts.run({ path: FIT });
    await settled();
    assert.equal((await scripts.runs(FIT)).runs[0]?.clean, false);
  }));

test("clear_output, an error and a question reach the console; Stop ends a run as cancelled", () =>
  withScripts(async ({ scripts, settled, cancel, answer }) => {
    scripts.console.run("1", "clear()");
    assert.deepEqual((await settled())[0]?.outputs, [stdout("after\n")]);
    scripts.console.run("1", "boom");
    assert.equal((await settled())[1]?.status, "error");
    const asking = scripts.console.run("1", "input()");
    assert.ok("runId" in asking);
    while (scripts.console.read("1").entries[2]?.question === undefined)
      await new Promise((resolve) => setTimeout(resolve, 5));
    answer(asking.runId, "B2");
    const answered = (await settled())[2];
    assert.equal(answered?.question, undefined);
    assert.deepEqual(answered?.outputs, [stdout("one\ntwo\nB2\n")]);
    const waiting = scripts.console.run("1", "WAIT");
    assert.ok("runId" in waiting);
    await new Promise((resolve) => setTimeout(resolve, 20));
    cancel(waiting.runId);
    assert.equal((await settled())[3]?.status, "cancelled");
  }));

test("Clear empties the console and keeps its plots; another console is another kernel", () =>
  withScripts(async ({ scripts, kernel, settled }) => {
    await scripts.run({ path: FIT });
    await settled();
    scripts.console.run("1", "x");
    await settled();
    scripts.console.clear("1");
    const kept = scripts.console.read("1").entries;
    assert.deepEqual(
      kept.map((entry) => [entry.path, entry.hidden, entry.outputs]),
      [[FIT, true, [figure]]],
    );
    const made = valid("console.create", scripts.console.create());
    assert.deepEqual(made, { console: "2" });
    const state = await scripts.configure({ path: FIT, console: "2" });
    assert.deepEqual([state.console, state.consoles], ["2", ["1", "2"]]);
    await scripts.run({ path: FIT });
    await settled("2");
    assert.equal(kernel.seen.at(-1)?.session, "console:2");
    assert.equal(
      valid("console.variables", await scripts.console.variables("2")).variables.length,
      1,
    );
    await assert.rejects(scripts.console.variables("9"), /no such console/);
  }));

test("a plot is kept with the script and the run it came from, and a note keeps it too", () =>
  withScripts(async ({ dir, scripts, settled }) => {
    await scripts.run({ path: FIT });
    const [entry] = await settled();
    const plot = { console: "1", id: entry?.id ?? "", output: 1 };
    const { artifact } = valid("console.keepOutput", await scripts.console.keepOutput(plot));
    assert.equal(artifact.file, "fit-plot.png");
    const { path } = await scripts.makeNote({
      from: "console",
      ...plot,
      title: "The slope",
      text: "It holds.",
      tags: [],
    });
    const parsed = parseNote(await readFile(join(dir, path), "utf8"));
    assert.ok("note" in parsed);
    assert.equal(parsed.note.reference.type, "figure");
    const anchor = parsed.note.reference.anchor as { script?: string; run?: number };
    assert.deepEqual([anchor.script, anchor.run], [FIT, 1]);
    assert.match(parsed.note.body, /fit-plot-2\.png/);
    await assert.rejects(scripts.console.keepOutput({ ...plot, output: 7 }), /no longer/);
  }));

test("arguments and folder are kept for the file; a folder outside or missing is refused", () =>
  withScripts(async ({ scripts }) => {
    await scripts.configure({ path: FIT, arguments: "--plot" });
    const read = valid("scripts.read", await scripts.read(FIT));
    assert.deepEqual([read.arguments, read.folder, read.console], ["--plot", "", "1"]);
    for (const folder of ["../out", "/tmp", ".kinquiria", "gone"])
      await assert.rejects(scripts.configure({ path: FIT, folder }), /folder/);
    await assert.rejects(scripts.configure({ path: FIT, arguments: '"open' }), /not closed/);
    assert.deepEqual(splitArguments(`a "b c" 'd "e' f\\ g ""`), ["a", "b c", 'd "e', "f g", ""]);
  }));

test("copy as a notebook: a cell for each block, text blocks as text, and the script stays", () =>
  withScripts(async ({ dir, scripts }) => {
    const made = valid("scripts.asNotebook", await scripts.asNotebook(FIT));
    assert.equal(made.path, "analysis/fit.ipynb");
    const notebook = parseNotebook(await readFile(join(dir, made.path), "utf8"));
    assert.deepEqual(
      notebook.cells.map((cell) => cell.source),
      ["import numpy as np", "# Fit\nslope = 2\nprint(slope)", "# Plot\nplot()"],
    );
    assert.equal((await scripts.asNotebook(FIT)).path, "analysis/fit-2.ipynb");
    assert.equal(await readFile(join(dir, FIT), "utf8"), TEXT);
    const [text] = cellsOf("# %% [markdown]\n# # Title\n# Words.\n");
    assert.deepEqual([text?.cell_type, text?.source], ["markdown", "# Title\nWords."]);
  }));

test("without a kernel nothing runs and nothing is recorded: the reason is said", () =>
  withScripts(async ({ scripts }) => {
    const none = { status: "kernel_unavailable", reason: "no environment" };
    assert.deepEqual(valid("scripts.run", await scripts.run({ path: FIT })), none);
    assert.deepEqual(valid("console.run", scripts.console.run("1", "x")), none);
    assert.deepEqual((await scripts.runs(FIT)).runs, []);
  }, "no environment"));

test("the agent asks before it edits or runs a script, and an answer about cells does not cover scripts", () =>
  withScripts(async ({ dir, scripts, port, settled }) => {
    const permissions = createNotebookPermissions({
      configDir: join(dir, "config"),
      projectDir: dir,
    });
    permissions.grant("run", "everywhere", "");
    permissions.grant("edit", "everywhere", "");
    const asked: { title: string; offer: Record<string, unknown> }[] = [];
    const answers: unknown[] = [
      { approved: true, remember: { scope: "notebook" } },
      { approved: true },
      false,
    ];
    const tools = scriptTools(port, { permissions });
    const call = async (name: string, params: Record<string, unknown>) =>
      (
        await tools
          .find((tool) => tool.name === name)
          ?.execute(params, {
            ui: {
              hasUI: true,
              confirm: async (title, _message, offer) => {
                asked.push({ title, offer: offer as never });
                return answers.shift() as never;
              },
            },
          })
      )?.details as Record<string, unknown>;

    const ran = await call("run_script", { path: FIT });
    assert.equal(ran.status, "ok");
    assert.match(String(ran.outputs), /two\n\[a figure was drawn\]|a figure was drawn/);
    assert.equal(asked[0]?.title, "Run fit.py?");
    assert.deepEqual(asked[0]?.offer.script, { lines: 8 });
    assert.equal((await settled())[0]?.by, "agent");
    assert.equal((await scripts.runs(FIT)).runs[0]?.by, "agent");
    // Remembered for this script: it does not ask again to run it.
    await call("run_script", { path: FIT, from: 4 });
    assert.equal(asked.length, 1);

    const { revision, text } = await call("script_read", { path: FIT });
    assert.match(String(text), /^1: import numpy as np\n/);
    const edit = { path: FIT, from: 4, source: "slope = 3", baseRevision: revision };
    assert.equal((await call("script_edit", edit)).status, "saved");
    assert.equal(asked[1]?.title, "Change line 4 of fit.py?");
    assert.deepEqual(asked[1]?.offer.script, { lines: 9, from: 4, to: 4 });
    assert.equal(asked[1]?.offer.before, "slope = 2");
    assert.equal(await readFile(join(dir, FIT), "utf8"), TEXT.replace("slope = 2", "slope = 3"));
    // The revision it read is old now.
    assert.equal((await call("script_edit", edit)).status, "conflict");
    const again = (await call("script_read", { path: FIT })).revision;
    const refused = await call("script_edit", { ...edit, baseRevision: again });
    assert.equal(refused.status, "declined");
    assert.deepEqual(permissions.list().filter((row) => row.kind.endsWith("-script")).length, 1);
  }));

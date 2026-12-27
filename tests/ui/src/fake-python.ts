import { chmodSync, writeFileSync } from "node:fs";
import { FAKE_LAB } from "../../../packages/workbench-server/src/jupyterlab-fake.ts";

/**
 * The interpreter of the environment a fake pixi makes (`fake-pixi.ts`): a real process that speaks the kernel worker's protocol, so a
 * journey starts, interrupts, restarts and stops a kernel as the application does. It runs no Python: what a cell does is told by words
 * in its source.
 *   `WAIT`        prints `waiting` and goes on until it is interrupted
 *   `input(`      asks for a line and prints it
 *   `raise`       prints a line and fails at the line that holds the word
 *   `import x`    of a module of `MISSING` fails as Python does when it is not installed
 *   `WRITE name` writes that file of the project, also when it is interrupted, and says so
 *   `LONG`        prints 40 lines
 *   `ARGV`        prints the arguments and the folder a script was given
 *   `print(f"b =` and `value_counts()` print what analysis.html shows of them
 *   `PLOT`, or `plt.xlabel` in a script, also draws a figure with dark ink on nothing
 *   anything else prints `ok`; the lines of a script that only prepare something print nothing
 * Asked for JupyterLab it is a server that answers with the name of the file (`FAKE_LAB`).
 * After the first cell it holds the names that notebook.html draws; `np.poly` is completed and `np.polyfit` explained.
 */
const program = () => `
const say = (body) => process.stdout.write(JSON.stringify(body) + "\\n");
const MISSING = ["meshio"];
const NAMES = [
  ["ax", "Axes", "<Axes>", 0], ["b", "float64", "-0.0878", 8], ["coupons", "DataFrame", "48 × 7", 23654], ["logA", "float64", "2.1002", 8],
  ["logN", "Series", "46", 410], ["n", "ndarray", "(50,)", 400], ["r2", "float64", "0.8832", 8], ["valid", "DataFrame", "46 × 7", 22630],
].map(([name, type, summary, size]) => ({ name, type, summary, size }));
const COMPLETIONS = [
  ["polyfit", "function", "(x, y, deg, rcond, full, w, cov)"], ["polyval", "function", "(p, x)"], ["polyder", "function", "(p, m=1)"], ["poly1d", "class", "class"],
].map(([name, kind, detail]) => ({ name, kind, detail }));
const HELP = "Signature: np.polyfit(x, y, deg, rcond=None, full=False, w=None, cov=False)\\nDocstring:\\nLeast squares polynomial fit.\\n\\nFit a polynomial of degree deg to points (x, y). Returns the coefficients, highest power first.\\n\\nParameters\\n----------\\nx : array_like, shape (M,)\\nFile:      numpy/lib/polynomial.py\\nType:      function";
const FIGURE = '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="200" fill="none" stroke="#222"><path d="M40 10v160h310"/><path d="M50 30L340 150" stroke-width="2"/></svg>';
const SAID = [['print(f"b =', "b = -0.088   A = 126.0 MPa   R2 = 0.883"], ["value_counts()", "batch\\nB1    16\\nB3    16\\nB2    14\\nName: count, dtype: int64"]];
let count = 0, scripts = false, started = Date.now(), current, answered;
const out = (id, output) => say({ id, event: "output", output });
const stream = (id, text) => out(id, { output_type: "stream", name: "stdout", text });
let whole, wrote = [];
const fail = (id, ename, evalue, line) => out(id, { output_type: "error", ename, evalue, traceback: ["Traceback (most recent call last)", whole === undefined ? "Cell In[" + count + "], line " + line : "File ~/project/" + whole + ":" + line, ename + ": " + evalue] });
const done = (id) => { current = undefined; say({ id, done: true, execution_count: count, usage: { wall_s: 0.2, cpu_s: 0.1, peak_rss_kb: 93750 }, files: { via: "python-audit-hook", entries: wrote } }); wrote = []; };
const run = ({ id, code, script }) => {
  count += 1;
  scripts = script !== undefined;
  whole = script !== undefined && script.whole ? script.path : undefined;
  const lines = code.split("\\n");
  for (const [, name] of code.matchAll(/WRITE (\\S+)/g)) { require("node:fs").writeFileSync(name, "a,b\\n1,2\\n"); wrote.push({ path: name, role: "written", bytes: 8 }); }
  const module = MISSING.find((name) => code.includes("import " + name));
  if (code.includes("WAIT")) { current = id; stream(id, "waiting\\n"); return; }
  if (code.includes("input(")) { answered = (value) => { stream(id, "got " + value + "\\n"); done(id); }; say({ id, event: "input_request", prompt: "Operator initials: ", password: false }); return; }
  if (module !== undefined) fail(id, "ModuleNotFoundError", "No module named '" + module + "'", 1 + lines.findIndex((line) => line.includes("import " + module)));
  else if (code.includes("raise")) { stream(id, "before\\n"); fail(id, "ValueError", "cycles must be positive", 1 + lines.findIndex((line) => line.includes("raise"))); }
  else if (code.includes("LONG")) stream(id, Array.from({ length: 40 }, (_, at) => "step " + (at + 1)).join("\\n") + "\\n");
  else if (code.includes("ARGV")) stream(id, JSON.stringify({ args: script && script.args, folder: script && script.folder }) + "\\n");
  else {
    const said = SAID.find(([word]) => code.includes(word));
    if (said !== undefined || script === undefined || script.whole) stream(id, (said === undefined ? "ok" : said[1]) + "\\n");
  }
  if (code.includes("PLOT") || (script !== undefined && code.includes("plt.xlabel"))) out(id, { output_type: "display_data", metadata: {}, data: { "image/svg+xml": FIGURE, "text/plain": "<Figure size 640x480 with 1 Axes>" } });
  done(id);
};
const interrupt = () => { if (current === undefined) return; const id = current; fail(id, "KeyboardInterrupt", "", 1); done(id); };
say({ ready: true });
require("node:readline").createInterface({ input: process.stdin }).on("line", (text) => {
  const ask = JSON.parse(text), id = ask.id;
  if (ask.op === undefined) return run(ask);
  if (ask.op === "interrupt") return interrupt();
  if (ask.op === "input_reply") { const next = answered; answered = undefined; return next && next(ask.value); }
  if (ask.op === "restart") { count = 0; return say({ id, restarted: true }); }
  if (ask.op === "variables") return say({ id, variables: count === 0 ? [] : NAMES.filter(({ name }) => !scripts || (name !== "ax" && name !== "logN")) });
  if (ask.op === "inspect") {
    const row = NAMES.find((item) => item.name === ask.name);
    if (row === undefined) return say({ id, error: "gone" });
    return say({ id, ...row, ...(row.name === "coupons" ? { table: { columns: ["", "coupon_id", "cycles", "stress"], rows: [["0", "BJ-B1-01", "523400", "38.0"], ["1", "BJ-B1-02", "154300", "44.0"], ["2", "BJ-B1-03", "4870", "60.0"]], shape: [48, 7] } } : { text: row.summary }) });
  }
  if (ask.op === "complete") { const typed = /\\w*$/.exec(ask.code.slice(0, ask.pos))[0]; return say({ id, from: ask.pos - typed.length, completions: COMPLETIONS.filter((item) => item.name.startsWith(typed)) }); }
  if (ask.op === "help") return say({ id, text: /polyfit\\b/.test(ask.code) ? HELP : "" });
});
`;

export function writeFakePython(path: string): void {
  writeFileSync(path, `#!${process.execPath}\nif (process.argv.some((arg) => arg.includes("jupyterlab.labapp"))) {${FAKE_LAB}} else {${program()}}`);
  chmodSync(path, 0o755);
}

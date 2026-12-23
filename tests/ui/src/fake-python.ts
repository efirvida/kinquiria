import { chmodSync, writeFileSync } from "node:fs";

/**
 * The interpreter of the environment a fake pixi makes (`fake-pixi.ts`): a real process that speaks the kernel worker's protocol, so a
 * journey starts, interrupts, restarts and stops a kernel as the application does. It runs no Python: what a cell does is told by words
 * in its source.
 *   `WAIT`        prints `waiting` and goes on until it is interrupted
 *   `input(`      asks for a line and prints it
 *   `raise`       prints a line and fails at the line that holds the word
 *   `import x`    of a module of `MISSING` fails as Python does when it is not installed
 *   `LONG`        prints 40 lines
 *   anything else prints `ok`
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
let count = 0, started = Date.now(), current, answered;
const out = (id, output) => say({ id, event: "output", output });
const stream = (id, text) => out(id, { output_type: "stream", name: "stdout", text });
const fail = (id, ename, evalue, line) => out(id, { output_type: "error", ename, evalue, traceback: ["Traceback (most recent call last)", "Cell In[" + count + "], line " + line, ename + ": " + evalue] });
const done = (id) => { current = undefined; say({ id, done: true, execution_count: count, usage: { wall_s: 0.2, cpu_s: 0.1, peak_rss_kb: 93750 }, files: { via: "python-audit-hook", entries: [] } }); };
const run = ({ id, code }) => {
  count += 1;
  const lines = code.split("\\n");
  const module = MISSING.find((name) => code.includes("import " + name));
  if (code.includes("WAIT")) { current = id; stream(id, "waiting\\n"); return; }
  if (code.includes("input(")) { answered = (value) => { stream(id, "got " + value + "\\n"); done(id); }; say({ id, event: "input_request", prompt: "Operator initials: ", password: false }); return; }
  if (module !== undefined) fail(id, "ModuleNotFoundError", "No module named '" + module + "'", 1 + lines.findIndex((line) => line.includes("import " + module)));
  else if (code.includes("raise")) { stream(id, "before\\n"); fail(id, "ValueError", "cycles must be positive", 1 + lines.findIndex((line) => line.includes("raise"))); }
  else if (code.includes("LONG")) stream(id, Array.from({ length: 40 }, (_, at) => "step " + (at + 1)).join("\\n") + "\\n");
  else stream(id, "ok\\n");
  done(id);
};
process.on("SIGINT", () => { if (current === undefined) return; const id = current; fail(id, "KeyboardInterrupt", "", 1); done(id); });
say({ ready: true });
require("node:readline").createInterface({ input: process.stdin }).on("line", (text) => {
  const ask = JSON.parse(text), id = ask.id;
  if (ask.op === undefined) return run(ask);
  if (ask.op === "input_reply") { const next = answered; answered = undefined; return next && next(ask.value); }
  if (ask.op === "restart") { count = 0; return say({ id, restarted: true }); }
  if (ask.op === "variables") return say({ id, variables: count === 0 ? [] : NAMES });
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
  writeFileSync(path, `#!${process.execPath}\n${program()}`);
  chmodSync(path, 0o755);
}

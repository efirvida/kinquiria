import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import type { RunLean } from "./lean-check.js";
import { createProofs, markTheorems, theoremsOf } from "./proofs.js";

/** A stand-in for `lean --server`: a line with `bad` is an error, one with `sorry` a warning, `die` ends the process. */
const FAKE = `#!/usr/bin/env node
let buffer = Buffer.alloc(0); const texts = new Map();
const send = (m) => { const b = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...m })); process.stdout.write("Content-Length: " + b.length + "\\r\\n\\r\\n"); process.stdout.write(b); };
const range = (l, a, b) => ({ start: { line: l, character: a }, end: { line: l, character: b } });
const read = (uri, version, text) => {
  texts.set(uri, text); if (text.includes("die")) process.exit(3);
  if (text.includes("crash")) return send({ method: "$/lean/fileProgress", params: { textDocument: { uri, version }, processing: [{ kind: 2 }] } });
  const diagnostics = text.split("\\n").flatMap((l, i) => l.includes("bad") ? [{ range: range(i, l.indexOf("bad"), l.indexOf("bad") + 3), severity: 1, message: "unknown" }] : l.includes("sorry") ? [{ range: range(i, 0, 5), severity: 2, message: "declaration uses \`sorry\`" }] : []);
  setTimeout(() => { send({ method: "textDocument/publishDiagnostics", params: { uri, version, diagnostics } }); send({ method: "$/lean/fileProgress", params: { textDocument: { uri, version }, processing: [] } }); }, 40);
};
const on = (m) => {
  const p = m.params, uri = p?.textDocument?.uri, text = texts.get(uri) ?? "";
  if (m.method === "textDocument/didOpen") return read(uri, p.textDocument.version, p.textDocument.text);
  if (m.method === "textDocument/didChange") return read(uri, p.textDocument.version, p.contentChanges[0].text);
  if (m.method === "exit") process.exit(0);
  if (m.id === undefined) return;
  let result = null;
  if (m.method === "initialize") result = { capabilities: {} };
  if (m.method === "textDocument/documentSymbol") result = text.split("\\n").flatMap((l, i) => { const f = /^theorem (\\w+)/.exec(l); return f ? [{ name: f[1], kind: 6, range: range(i, 0, l.length), selectionRange: range(i, 8, 8 + f[1].length) }] : []; });
  if (m.method === "$/lean/plainGoal" && p.position.line > 0) result = { goals: ["⊢ line " + p.position.line] };
  if (m.method === "textDocument/hover") result = { contents: { value: process.env.SECRET ?? "no secret" } };
  if (m.method === "textDocument/completion") result = { items: [{ label: "div_pos", kind: 3, detail: "0 < a / b" }] };
  if (m.method === "textDocument/definition") result = [{ uri: "file:///other.lean", range: range(9, 0, 1) }, { targetUri: uri, targetSelectionRange: range(0, 8, 9) }];
  send({ id: m.id, result });
};
process.stdin.on("data", (c) => { buffer = Buffer.concat([buffer, c]); for (;;) { const s = buffer.toString("latin1"); const h = /Content-Length: (\\d+)\\r\\n\\r\\n/.exec(s); if (!h) return; const at = h.index + h[0].length, n = Number(h[1]); if (buffer.length < at + n) return; const m = JSON.parse(buffer.subarray(at, at + n)); buffer = buffer.subarray(at + n); on(m); } });
`;
const A = "theorem a : 1 = 1 := rfl";
const B = "theorem b : 2 = 2 := rfl";

/** The programs of the check: they find every theorem of the text proved, and each ends where its line does. */
const run: RunLean = async (program, args, { cwd }) => {
  const said = (lines: object[]) => ({
    code: 0,
    out: lines.map((l) => JSON.stringify(l)),
    err: "",
  });
  const { readFileSync } = await import("node:fs");
  const lines = readFileSync(join(cwd, "KinquiriaChecked.lean"), "utf8").split("\n");
  const found = lines.flatMap((l, i) => {
    const name = /^theorem (\w+)/.exec(l)?.[1];
    return name === undefined ? [] : [{ name, i, length: l.length }];
  });
  if (args.includes("axioms"))
    return said([
      ...found.map(({ name }) => ({ name, axioms: [], uses: [], gap: false })),
      { end: true },
    ]);
  if (args.includes("statements"))
    return said([
      ...found.map(({ name, i, length }) => ({
        name,
        states: "s",
        line: i + 1,
        lastLine: i + 1,
        lastColumn: length,
      })),
      { end: true },
    ]);
  return said([]);
};

function rig(
  t: TestContext,
  options: { installed?: boolean; readMs?: number; idleMs?: number } = {},
) {
  const home = mkdtempSync(join(tmpdir(), "kq-proofs-"));
  const root = join(home, "lean");
  const projectDir = join(home, "project");
  mkdirSync(join(root, "bin"), { recursive: true });
  mkdirSync(join(projectDir, ".kinquiria"), { recursive: true });
  writeFileSync(join(root, "bin", "lean"), FAKE);
  chmodSync(join(root, "bin", "lean"), 0o755);
  writeFileSync(join(projectDir, "f.lean"), `${A}\n${B}\n`);
  const events: string[] = [];
  const make = () =>
    createProofs({
      projectDir,
      configDir: join(home, "config"),
      workDir: join(home, "work"),
      lean: {
        place: async () => (options.installed === false ? undefined : { root, libraries: [] }),
        status: async () => ({ version: "4.37.1" }),
      },
      env: { PATH: process.env.PATH, SECRET: "a key" },
      now: () => new Date("2026-12-28T09:41:00Z"),
      changed: (path, state) => events.push(`${path} ${state}`),
      run,
      ...(options.readMs === undefined ? {} : { readMs: options.readMs }),
      ...(options.idleMs === undefined ? {} : { idleMs: options.idleMs }),
    });
  const proofs = make();
  t.after(async () => {
    await proofs.close();
    rmSync(home, { recursive: true, force: true });
  });
  return { proofs, make, home, projectDir, events };
}
const windows = process.platform === "win32" ? "the stand-in is a script" : false;
const states = (answer: { state: string; theorems?: readonly { name: string; state: string }[] }) =>
  answer.theorems?.map(({ name, state }) => `${name} ${state}`) ?? answer.state;

describe("the files of proofs", { skip: windows }, () => {
  it("reads nothing until the person says yes, and keeps the yes out of the project", async (t) => {
    const { proofs, projectDir } = rig(t);
    assert.deepEqual(await proofs.read({ path: "f.lean", text: A }), { state: "ask" });
    assert.equal(proofs.status().running, false);
    proofs.allow();
    assert.deepEqual(states(await proofs.read({ path: "f.lean", text: A })), ["a none"]);
    assert.deepEqual(readdirSync(join(projectDir, ".kinquiria")), []);
  });

  it("says that Lean is not installed before it asks anything", async (t) => {
    const { proofs } = rig(t, { installed: false });
    assert.deepEqual(await proofs.read({ path: "f.lean", text: A }), { state: "not_installed" });
    await assert.rejects(proofs.start("f.lean"), /not installed/);
  });

  it("gives the errors, the goals, the names and where they are, with none of the application's keys", async (t) => {
    const { proofs } = rig(t);
    proofs.allow();
    const text = `${A}\ntheorem b : bad\ntheorem c : sorry`;
    const read = await proofs.read({ path: "f.lean", text });
    assert.deepEqual(states(read), ["a none", "b error", "c gap"]);
    assert.ok(read.state === "read");
    const [error] = read.messages;
    assert.equal(text.slice(error?.from, error?.to), "bad");
    const at = { path: "f.lean", text, line: 2, column: 3 };
    assert.deepEqual(await proofs.goals(at), { state: "read", goals: ["⊢ line 1"] });
    assert.deepEqual(await proofs.goals({ ...at, line: 1 }), { state: "outside" });
    assert.deepEqual(await proofs.hover(at), { state: "read", text: "no secret" });
    assert.deepEqual(await proofs.definition(at), { state: "read", line: 1, column: 9 });
    assert.deepEqual(await proofs.complete(at), {
      state: "read",
      items: [{ label: "div_pos", kind: "function", detail: "0 < a / b" }],
    });
  });

  it("answers an older text as replaced, and the newer one with its own", async (t) => {
    const { proofs } = rig(t);
    proofs.allow();
    await proofs.read({ path: "f.lean", text: A });
    const [older, newer] = await Promise.all([
      proofs.read({ path: "f.lean", text: `${A}\nbad` }),
      proofs.read({ path: "f.lean", text: B }),
    ]);
    assert.equal(older.state, "superseded");
    assert.deepEqual(states(newer), ["b none"]);
  });

  it("says why when Lean ends by itself, and does not start it for ever", async (t) => {
    const { proofs } = rig(t);
    proofs.allow();
    const crashed = await proofs.read({ path: "f.lean", text: "crash" });
    assert.ok(crashed.state === "unavailable" && /memory/.test(crashed.reason));
    const died = await proofs.read({ path: "f.lean", text: "die" });
    assert.ok(died.state === "unavailable" && /times in a row/.test(died.reason));
    assert.deepEqual(states(await proofs.read({ path: "f.lean", text: A, restart: true })), [
      "a none",
    ]);
  });

  it("a text that is the same after Lean stopped is read again, and not taken as read", async (t) => {
    const { proofs } = rig(t);
    proofs.allow();
    await proofs.read({ path: "f.lean", text: `${A}\nbad` });
    await proofs.release();
    const again = await proofs.read({ path: "f.lean", text: `${A}\nbad` });
    assert.equal(again.state === "read" && again.messages.length, 1);
  });

  it("keeps what a check found, also for the next time the project is opened, and each mark while it holds", async (t) => {
    const { proofs, make, events } = rig(t);
    await proofs.start("f.lean");
    while (!events.includes("f.lean ended")) await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(events, ["f.lean checking", "f.lean ended"]);
    const next = make();
    t.after(() => next.close());
    const same = await next.read({ path: "f.lean", text: `${A}\n${B}\n` });
    assert.deepEqual(states(same), ["a proved", "b proved"]);
    assert.ok(same.state === "read" && same.check?.current === "yes");
    // The second one changed: the first still holds.
    const changed = await next.read({ path: "f.lean", text: `${A}\n${B} + more\n` });
    assert.deepEqual(states(changed), ["a proved", "b changed"]);
    // Something before both changed: neither holds.
    const before = await next.read({ path: "f.lean", text: `def x := 1\n${A}\n${B}\n` });
    assert.deepEqual(states(before), ["a changed", "b changed"]);
  });
});

describe("the theorems of a text", () => {
  const range = (line: number, from: number, to: number) => ({
    start: { line, character: from },
    end: { line, character: to },
  });
  it("have the names Lean gives them, and definitions and private ones are not there", () => {
    const text = [
      "namespace Foo",
      "def d := 1",
      "@[simp] theorem a : x := y",
      "private theorem p : x := y",
      "theorem _root_.z : x := y",
      "end Foo",
    ].join("\n");
    const one = (name: string, line: number, at: number) => ({
      name,
      kind: 6,
      range: range(line, 0, (text.split("\n")[line] as string).length),
      selectionRange: range(line, at, at + name.length),
    });
    const inner = [one("d", 1, 4), one("a", 2, 16), one("p", 3, 16), one("_root_.z", 4, 8)];
    const section = {
      name: "<section>",
      kind: 3,
      range: range(1, 0, 1),
      selectionRange: range(1, 0, 1),
      children: inner,
    };
    const space = {
      name: "Foo",
      kind: 3,
      range: range(0, 0, 1),
      selectionRange: range(0, 10, 13),
      children: [section],
    };
    assert.deepEqual(
      theoremsOf(text, [space]).map(({ name, line }) => [name, line]),
      [
        ["Foo.a", 3],
        ["z", 5],
      ],
    );
  });
  it("written as a lemma are found in the text, and those in a comment are not", () => {
    const text = [
      "namespace Foo",
      "/- lemma no : x := y /- inside -/",
      "lemma nor : x := y -/",
      "@[simp]",
      "lemma one : x := y",
      '#eval "',
      'lemma none : x := y"',
      "  protected lemma _root_.two : x := y",
      "private lemma hidden : x := y",
      "end Foo",
      "lemma three : x := y",
    ].join("\n");
    const space = {
      name: "Foo",
      kind: 3,
      range: { start: { line: 0, character: 0 }, end: { line: 9, character: 7 } },
      selectionRange: range(0, 10, 13),
    };
    assert.deepEqual(
      theoremsOf(text, [space]).map(({ name, line }) => [name, line]),
      [
        ["Foo.one", 5],
        ["two", 8],
        ["three", 11],
      ],
    );
  });
  it("a theorem ends where it did only when another thing begins after it", () => {
    const kept = {
      text: A,
      result: {
        state: "checked" as const,
        messages: [],
        theorems: [
          {
            name: "a",
            state: "proved" as const,
            axioms: [],
            through: [],
            end: { line: 1, column: A.length },
          },
        ],
      },
    };
    const after = (rest: string) =>
      markTheorems(A + rest, [{ name: "a", from: 0, to: A.length, line: 1 }], [], kept)[0]?.state;
    for (const rest of [
      "",
      "\n\n",
      " -- said\n",
      "\n/-- b -/\ntheorem b : x",
      "\nopen Foo\n",
      "\n#check a",
    ])
      assert.equal(after(rest), "proved", JSON.stringify(rest));
    for (const rest of [
      " + 1",
      "\n  more",
      "\ntermination_by n",
      "\nopen Foo in simp",
      "\nunknown",
      "\n  end",
    ])
      assert.equal(after(rest), "changed", JSON.stringify(rest));
  });
  it("a theorem that went on after what was checked is a changed one", () => {
    const kept = {
      text: `${A}\n  more`,
      result: {
        state: "checked" as const,
        messages: [],
        theorems: [
          {
            name: "a",
            state: "proved" as const,
            axioms: [],
            through: [],
            end: { line: 2, column: 6 },
          },
        ],
      },
    };
    const marks = markTheorems(A, [{ name: "a", from: 0, to: A.length, line: 1 }], [], kept);
    assert.equal(marks[0]?.state, "changed");
  });
});

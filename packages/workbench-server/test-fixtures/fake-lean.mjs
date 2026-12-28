// A stand-in for the programs of Lean: `lean --server` (its language server over stdio), `lean --json` (compiles),
// `leanchecker`, and the two readings of the application's own audit. It knows no Lean: it finds the theorems by their
// lines, takes `h1` and `bad` for unknown names, `sorry` for a gap and `endurance` for an axiom of the file. `die` ends the
// server; `crash` ends the process of the file.
import { readFileSync } from "node:fs";
import { basename } from "node:path";

const [program, ...args] = process.argv.slice(2);

/** Each theorem with the lines from its own to the next declaration. */
function theorems(text) {
  const lines = text.split("\n");
  const begins = lines.flatMap((line, at) => (/^(theorem|def|noncomputable|axiom|\/--|end|namespace)\b|^\/--/.test(line) ? [at] : []));
  return lines.flatMap((line, at) => {
    const name = /^theorem ([\w.]+)/.exec(line)?.[1];
    if (name === undefined) return [];
    let last = (begins.find((next) => next > at) ?? lines.length) - 1;
    while (last > at && lines[last].trim() === "") last--;
    return [{ name, line: at, last, end: lines[last].length, at: "theorem ".length, body: lines.slice(at, last + 1).join("\n") }];
  });
}
const wrong = (text) =>
  text.split("\n").flatMap((line, at) => {
    const found = /\b(h1|bad)\b/.exec(line);
    return found ? [{ line: at, from: found.index, to: found.index + found[0].length, severity: 1, message: `Unknown identifier \`${found[0]}\`` }] : [];
  });
const gaps = (text) =>
  theorems(text).flatMap(({ line, at, name, body }) =>
    /\bsorry\b/.test(body) ? [{ line, from: at, to: at + name.length, severity: 2, message: "declaration uses `sorry`" }] : [],
  );

if (basename(program) === "leanchecker") process.exit(0);
else if (args.includes("--server")) serve();
else if (args.includes("--run")) audit();
else {
  const text = readFileSync(args.at(-1), "utf8");
  for (const { line, from, severity, message } of [...wrong(text), ...gaps(text)])
    console.log(JSON.stringify({ severity: severity === 1 ? "error" : "warning", pos: { line: line + 1, column: from }, data: message }));
  if (text.includes("-- slow")) setTimeout(() => process.exit(0), 60_000);
  else process.exit(wrong(text).length > 0 ? 1 : 0);
}

function audit() {
  const all = theorems(readFileSync("KinquiriaChecked.lean", "utf8"));
  const usesOf = ({ name, body }) => all.map((one) => one.name).filter((other) => other !== name && new RegExp(`\\b${other}\\b`).test(body));
  const axiomsOf = (one, seen = new Set()) => {
    if (seen.has(one.name)) return [];
    seen.add(one.name);
    return [
      ...(/\bsorry\b/.test(one.body) ? ["sorryAx"] : []),
      ...(/\bendurance\b/.test(one.body) ? ["endurance"] : []),
      ...usesOf(one).flatMap((name) => axiomsOf(all.find((other) => other.name === name), seen)),
    ];
  };
  const lines = readFileSync("KinquiriaChecked.lean", "utf8").split("\n");
  // A definition is one line or goes on indented.
  const defs = lines.flatMap((line, at) => {
    const name = /^(?:noncomputable )?def ([\w.]+)/.exec(line)?.[1];
    if (name === undefined) return [];
    let last = at;
    while (/^\s+\S/.test(lines[last + 1] ?? "")) last++;
    return [{ name, line: at, last, body: lines.slice(at, last + 1).join("\n") }];
  });
  const statementOf = (one) => one.body.replace(/^theorem \S+\s*/, "").split(":=")[0].trim();
  const termsOf = (text, seen = new Set()) => {
    for (const def of defs)
      if (!seen.has(def) && new RegExp(`\\b${def.name}\\b`).test(text)) {
        seen.add(def);
        termsOf(def.body.replace(/^.*?def \S+/, ""), seen);
      }
    return [...seen];
  };
  if (args.at(-1) === "statements") for (const { name, line, last } of defs) console.log(JSON.stringify({ term: name, line: line + 1, lastLine: last + 1 }));
  for (const one of all)
    console.log(
      JSON.stringify(
        args.at(-1) === "axioms"
          ? { name: one.name, axioms: ["propext", ...axiomsOf(one)], uses: usesOf(one), gap: /\bsorry\b/.test(one.body), terms: termsOf(statementOf(one)).map(({ name }) => name), meaning: [statementOf(one), ...termsOf(statementOf(one)).map(({ body }) => body)].join("\n") }
          : { name: one.name, states: statementOf(one), line: one.line + 1, lastLine: one.last + 1, lastColumn: one.end },
      ),
    );
  console.log(JSON.stringify({ end: true }));
}

function serve() {
  let buffer = Buffer.alloc(0);
  const texts = new Map();
  const send = (message) => {
    const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...message }));
    process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`);
    process.stdout.write(body);
  };
  const range = (line, from, to, last = line) => ({ start: { line, character: from }, end: { line: last, character: to } });
  const read = (uri, version, text) => {
    texts.set(uri, text);
    const progress = (processing) => send({ method: "$/lean/fileProgress", params: { textDocument: { uri, version }, processing } });
    if (/\bdie\b/.test(text)) process.exit(3);
    if (/\bcrash\b/.test(text)) return progress([{ kind: 2 }]);
    setTimeout(() => {
      const diagnostics = [...wrong(text), ...gaps(text)].map(({ line, from, to, severity, message }) => ({ range: range(line, from, to), severity, message }));
      send({ method: "textDocument/publishDiagnostics", params: { uri, version, diagnostics } });
      progress([]);
    }, 40);
  };
  const answer = (method, params, text) => {
    const { line } = params?.position ?? {};
    const own = theorems(text);
    if (method === "initialize") return { capabilities: {} };
    if (method === "textDocument/documentSymbol")
      return own.map((one) => ({ name: one.name, kind: 6, range: range(one.line, 0, one.end, one.last), selectionRange: range(one.line, one.at, one.at + one.name.length) }));
    if (method === "$/lean/plainGoal") {
      const within = own.find((one) => line > one.line && line <= one.last);
      if (within === undefined) return null;
      const over = line === within.last && !/\b(sorry|h1|bad)\b/.test(text.split("\n")[line]);
      return { goals: over ? [] : [`h0 : 0 ≤ x\n⊢ goal of ${within.name}`] };
    }
    // A name of Mathlib, of which there is no text to open.
    const ofMathlib = /div_nonneg/.test(text.split("\n")[line] ?? "");
    if (method === "textDocument/hover" && ofMathlib)
      return { contents: { value: "```lean\ndiv_nonneg.{u_1} {α : Type u_1} (ha : 0 ≤ a) : 0 ≤ a / b\n```\n***\n*import Mathlib.Algebra.Order.Field.Basic*" } };
    if (method === "textDocument/hover") return { contents: { value: `\`\`\`lean\ndiv_pos : 0 < a / b\n\`\`\`\n***\n${process.env.SECRET ?? "Of two positive numbers."}` } };
    if (method === "textDocument/completion")
      return { items: ["midpoint", "div_pos", "div_nonneg"].map((label) => ({ label, kind: 3, detail: "0 < a / b" })) };
    if (method === "textDocument/definition" && ofMathlib) return [];
    if (method === "textDocument/definition")
      return [{ uri: "file:///other.lean", range: range(9, 0, 1) }, { targetUri: params.textDocument.uri, targetSelectionRange: range(0, 8, 9) }];
    return null;
  };
  process.stdin.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const head = /Content-Length: (\d+)\r\n\r\n/.exec(buffer.toString("latin1"));
      if (!head) return;
      const at = head.index + head[0].length;
      if (buffer.length < at + Number(head[1])) return;
      const { id, method, params } = JSON.parse(buffer.subarray(at, at + Number(head[1])));
      buffer = buffer.subarray(at + Number(head[1]));
      const uri = params?.textDocument?.uri;
      if (method === "textDocument/didOpen") read(uri, params.textDocument.version, params.textDocument.text);
      else if (method === "textDocument/didChange") read(uri, params.textDocument.version, params.contentChanges[0].text);
      else if (method === "exit") process.exit(0);
      else if (id !== undefined) send({ id, result: answer(method, params, texts.get(uri) ?? "") });
    }
  });
}

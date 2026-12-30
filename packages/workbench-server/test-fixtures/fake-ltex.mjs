// A stand-in for ltex-ls-plus, for tests and for the UI specs: it speaks the same stdio framing, answers `initialize`,
// pulls `workspace/configuration` before it checks (as LTeX+ does), and "finds" a few fixed things in the text:
//   - the word `tset`                  -> a spelling finding (MORFOLOGIK_RULE_EN_US), unless it is in the dictionary
//   - the words `results shows`        -> a grammar finding (SUBJECT_VERB_AGREEMENT), unless the rule is disabled
//   - the same inside \cite{...} or a kq macro are never found (the commands of the configuration say they are not prose)
// Nothing here knows a real language model. Options (argv): --start-ms N, --check-ms N, --log FILE (JSON lines of what it
// received), --flag WORD (repeatable: WORD is reported as a spelling finding wherever it appears), --pid-file FILE, --crash-at N (exit with code 3 on the Nth check), --never-start (never answers initialize),
// --die-at-start (exits before answering initialize).
import { appendFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const at = args.indexOf(name);
  return at < 0 ? fallback : args[at + 1];
};
const flag = (name) => args.includes(name);
const startMs = Number(opt("--start-ms", 0));
const checkMs = Number(opt("--check-ms", 0));
const logFile = opt("--log");
const crashAt = Number(opt("--crash-at", 0));
const flagged = args.flatMap((a, at) => (a === "--flag" && args[at + 1] !== undefined ? [args[at + 1]] : []));
if (opt("--pid-file")) writeFileSync(opt("--pid-file"), String(process.pid));
const note = (entry) => {
  if (logFile) appendFileSync(logFile, `${JSON.stringify({ at: Date.now(), ...entry })}\n`);
};
if (flag("--die-at-start")) process.exit(2);

let buffer = Buffer.alloc(0);
const send = (message) => {
  const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...message }));
  process.stdout.write(Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]));
};
let nextId = 9000;
const asked = new Map();
const ask = (method, params) =>
  new Promise((resolve) => {
    const id = ++nextId;
    asked.set(id, resolve);
    send({ id, method, params });
  });
const documents = new Map();
let checks = 0;

const lineCol = (text, offset) => {
  const before = text.slice(0, offset);
  const line = before.split("\n").length - 1;
  return { line, character: offset - (before.lastIndexOf("\n") + 1) };
};
const findAll = (text, needle) => {
  const out = [];
  for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + 1)) out.push(at);
  return out;
};
const hidden = (text, at) => {
  const open = text.lastIndexOf("{", at);
  const head = text.slice(Math.max(0, open - 12), open);
  return /\\(cite\w*|kq\w+|ref|label)(\[[^\]]*\])?$/.test(head) && text.indexOf("}", open) > at;
};

/** The line LTeX+ writes for a hidden finding: the rule and an expression of its sentence. */
const hide = (text, { at, code }) => {
  const from = Math.max(text.lastIndexOf(".", at), text.lastIndexOf("\n", at)) + 1;
  const end = text.indexOf(".", at);
  const sentence = text.slice(from, end < 0 ? undefined : end + 1).trim();
  return JSON.stringify({ rule: code, sentence: `^\\Q${sentence}\\E$` });
};
const findings = (text, config) => {
  const language = config.language;
  const words = config.dictionary?.[language] ?? [];
  const disabled = config.disabledRules?.[language] ?? [];
  const out = [];
  if (!words.includes("tset") && !disabled.includes("MORFOLOGIK_RULE_EN_US"))
    for (const at of findAll(text, "tset"))
      if (!hidden(text, at))
        out.push({ at, length: 4, code: "MORFOLOGIK_RULE_EN_US", message: "'tset': Possible spelling mistake found.", fixes: ["test", "set"] });
  for (const word of flagged)
    if (!words.includes(word) && !disabled.includes("MORFOLOGIK_RULE_EN_US"))
      for (const at of findAll(text, word))
        if (!hidden(text, at))
          out.push({ at, length: word.length, code: "MORFOLOGIK_RULE_EN_US", message: `'${word}': Possible spelling mistake found.`, fixes: [] });
  if (!disabled.includes("SUBJECT_VERB_AGREEMENT"))
    for (const at of findAll(text, "results shows"))
      out.push({ at, length: 13, code: "SUBJECT_VERB_AGREEMENT", message: "Possible agreement error: “results shows”", fixes: ["results show"] });
  const here = config.hiddenFalsePositives?.[language] ?? [];
  return out.filter((f) => !here.includes(hide(text, f))).sort((a, b) => a.at - b.at);
};
const lastFindings = new Map();

const handle = async (message) => {
  const { id, method, params } = message;
  if (method === undefined && id !== undefined) {
    asked.get(id)?.(message.result);
    asked.delete(id);
    return;
  }
  note({ method, ...(method === "workspace/didChangeConfiguration" ? { settings: params.settings } : {}) });
  if (method === "initialize") {
    if (flag("--never-start")) return;
    setTimeout(() => send({ id, result: { capabilities: { textDocumentSync: 1, codeActionProvider: {} }, serverInfo: { name: "fake-ltex", version: "0" } } }), startMs);
  } else if (method === "shutdown") send({ id, result: null });
  else if (method === "exit") process.exit(0);
  else if (method === "textDocument/didOpen") documents.set(params.textDocument.uri, params.textDocument.text);
  else if (method === "textDocument/didChange") documents.set(params.textDocument.uri, params.contentChanges[0].text);
  else if (method === "textDocument/didClose") documents.delete(params.textDocument.uri);
  else if (method === "workspace/executeCommand") {
    checks++;
    if (crashAt > 0 && checks === crashAt) process.exit(3);
    const { uri, text } = params.arguments[0];
    const [config] = await ask("workspace/configuration", { items: [{ scopeUri: uri, section: "ltex" }] });
    note({ method: "config-pulled", config });
    if (checkMs > 0) await new Promise((resolve) => setTimeout(resolve, checkMs));
    const found = findings(text, config);
    lastFindings.set(uri, { text, found });
    send({
      method: "textDocument/publishDiagnostics",
      params: {
        uri,
        diagnostics: found.map((f) => ({
          range: { start: lineCol(text, f.at), end: lineCol(text, f.at + f.length) },
          severity: 3,
          code: f.code,
          source: "LTeX",
          message: f.message,
        })),
      },
    });
    send({ id, result: { success: true } });
  } else if (method === "textDocument/codeAction") {
    const entry = lastFindings.get(params.textDocument.uri);
    const actions = [];
    for (const diagnostic of params.context.diagnostics) {
      const f = entry?.found.find((x) => x.code === diagnostic.code && lineCol(entry.text, x.at).line === diagnostic.range.start.line);
      for (const fix of f?.fixes ?? [])
        actions.push({
          title: `Use '${fix}'`,
          kind: "quickfix.ltex.acceptSuggestions",
          diagnostics: [diagnostic],
          edit: { documentChanges: [{ textDocument: { uri: params.textDocument.uri, version: 1 }, edits: [{ range: diagnostic.range, newText: fix }] }] },
        });
      if (f)
        actions.push({
          title: "Hide false positive",
          kind: "quickfix.ltex.hideFalsePositives",
          diagnostics: [diagnostic],
          command: {
            title: "Hide false positive",
            command: "_ltex.hideFalsePositives",
            arguments: [{ uri: params.textDocument.uri, falsePositives: { "en-US": [hide(entry.text, f)] } }],
          },
        });
    }
    send({ id, result: actions });
  } else if (id !== undefined) send({ id, result: null });
};

process.stdin.on("data", (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  for (;;) {
    const end = buffer.indexOf("\r\n\r\n");
    if (end < 0) return;
    const length = Number(/Content-Length: (\d+)/i.exec(buffer.subarray(0, end).toString())[1]);
    if (buffer.length < end + 4 + length) return;
    const message = JSON.parse(buffer.subarray(end + 4, end + 4 + length).toString());
    buffer = buffer.subarray(end + 4 + length);
    void handle(message);
  }
});
process.stdin.on("end", () => process.exit(0));

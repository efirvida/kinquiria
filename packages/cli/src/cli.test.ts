import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { type FileChange, FileLedger, revisionHash, sha256Hex } from "@gentle-science/ledger";
import { main } from "./index.js";

const sha = (b: Buffer | string) => `sha256:${createHash("sha256").update(b).digest("hex")}`;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const BIN = fileURLToPath(new URL("./bin.js", import.meta.url));

let root: string;
let n = 0;

function entity(dir: string, kind: string, id: string, extra: Record<string, unknown>) {
  const c: Record<string, unknown> = { schemaVersion: 1, kind, id, ...extra };
  c.canonicalHash = revisionHash(c);
  return { path: `${dir}/${id}.json`, bytes: `${JSON.stringify(c, null, 2)}\n`, kind, id };
}

async function commit(ledger: FileLedger, items: ReturnType<typeof entity>[]) {
  const tx = `tx-${++n}`;
  const changes: FileChange[] = items.map((e) => ({
    path: e.path,
    operation: "create",
    newByteHash: sha256Hex(e.bytes),
    newCanonicalHash: revisionHash(JSON.parse(e.bytes) as Record<string, unknown>),
  }));
  const r = await ledger.commitTransaction({
    transaction: {
      schemaVersion: 1,
      transactionId: tx,
      phase: "commit",
      ts: "2026-10-23T12:00:00Z",
      author: { id: "a" },
      baseRevisions: [],
      changes,
      canonicalization: "canonical-json.v1",
      eventId: `ev-${tx}`,
    },
    event: {
      schemaVersion: 1,
      id: `ev-${tx}`,
      ts: "2026-10-23T12:00:01Z",
      type: "derivation",
      activity: { kind: "synthesis", instrument: "t@0.1.0", capabilityVersion: "0.1.0" },
      used: [],
      generated: items.map((e) => ({ kind: e.kind, id: e.id })),
      agent: { id: "a" },
      outcome: "success",
    },
    contents: Object.fromEntries(items.map((e) => [e.path, e.bytes])),
  });
  assert.ok(r.accepted, r.problems.join(";"));
}

/** Runs `research` in-process and captures its streams. */
async function run(...argv: string[]) {
  let out = "";
  let err = "";
  const code = await main(argv, {
    out: (s) => {
      out += s;
    },
    err: (s) => {
      err += s;
    },
    cwd: root,
  });
  return { code, out, err };
}

/** Every file under `dir` with its bytes hash, to prove a command wrote nothing. */
function tree(dir: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[path.slice(dir.length + 1)] = sha(readFileSync(path));
  }
  return files;
}

beforeEach(async () => {
  root = join(tmpdir(), `cli-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(join(root, "files"), { recursive: true });
  writeFileSync(join(root, "files/fit.png"), PNG);
  const ledger = new FileLedger(root);
  await commit(ledger, [
    entity("questions", "question", "Q-0001", { text: "q" }),
    entity("claims", "claim", "C-0001", { text: "a claim", questionIds: ["Q-0001"] }),
    entity("artifacts", "artifact", "A-0001", {
      file: "files/fit.png",
      byteHash: sha(PNG),
      caption: "Fit",
    }),
  ]);
  await ledger.reindex();
});
afterEach(() => {
  for (const suffix of ["", "-out", "-empty"])
    rmSync(`${root}${suffix}`, { recursive: true, force: true });
});

const drift = () =>
  writeFileSync(join(root, "claims/C-0001.json"), '{"kind":"claim","id":"C-0001"}\n');

describe("research check", () => {
  it("reports a clean ledger with exit 0, defaulting to the cwd", async () => {
    const r = await run("check");
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /no drift or conflicts/i);
  });

  it("names each drifted path and exits 1", async () => {
    drift();
    const r = await run("check", root);
    assert.equal(r.code, 1);
    assert.match(r.out, /content-hash-mismatch.*claims\/C-0001\.json/);
  });

  it("prints a line diff between the admitted revision and the drifted file", async () => {
    const before = readFileSync(join(root, "claims/C-0001.json"), "utf8");
    const edited = before.replace('"text": "a claim"', '"text": "an edited claim"');
    assert.notEqual(edited, before);
    writeFileSync(join(root, "claims/C-0001.json"), edited);
    const r = await run("check", root);
    assert.equal(r.code, 1);
    assert.match(r.out, /^- {3}"text": "a claim",$/m);
    assert.match(r.out, /^\+ {3}"text": "an edited claim",$/m);
  });

  it("says the admitted bytes are missing instead of printing a diff, and stays read-only", async () => {
    drift();
    rmSync(join(root, "ledger/revisions"), { recursive: true, force: true });
    const before = tree(root);
    const r = await run("check", root);
    assert.equal(r.code, 1);
    assert.match(r.out, /admitted revision bytes not available/);
    assert.doesNotMatch(r.out, /^[-+] /m);
    assert.deepEqual(tree(root), before);
  });

  it("includes the diff in the JSON result", async () => {
    const before = readFileSync(join(root, "claims/C-0001.json"), "utf8");
    writeFileSync(join(root, "claims/C-0001.json"), before.replace("a claim", "other"));
    const r = await run("check", root, "--json");
    const result = JSON.parse(r.out) as { drift: { diff?: string[] }[] };
    assert.ok(result.drift[0]?.diff?.includes('-   "text": "a claim",'));
  });

  it("prints the check result as JSON on request", async () => {
    drift();
    const r = await run("check", root, "--json");
    assert.equal(r.code, 1);
    const result = JSON.parse(r.out) as { drift: { path: string }[]; conflicts: string[] };
    assert.deepEqual(
      result.drift.map((d) => d.path),
      ["claims/C-0001.json"],
    );
    assert.deepEqual(result.conflicts, []);
  });

  it("changes nothing in the ledger, clean or drifted", async () => {
    const before = tree(root);
    assert.equal((await run("check", root)).code, 0);
    assert.deepEqual(tree(root), before);
    drift();
    const drifted = tree(root);
    assert.equal((await run("check", root)).code, 1);
    assert.deepEqual(tree(root), drifted);
  });

  it("refuses a directory that is not a ledger with exit 2 and creates nothing in it", async () => {
    const empty = `${root}-empty`;
    mkdirSync(empty);
    const r = await run("check", empty);
    assert.equal(r.code, 2);
    assert.match(r.err, /not a ledger/i);
    assert.deepEqual(readdirSync(empty), []);
  });
});

describe("research handoff", () => {
  it("prints the Markdown handoff with exit 0 when integrity is ok", async () => {
    const r = await run("handoff", root);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /^# Research handoff/);
    assert.match(r.out, /C-0001/);
  });

  it("writes to a file with -o and prints nothing else to stdout", async () => {
    const file = join(`${root}-out`, "handoff.md");
    mkdirSync(`${root}-out`);
    const r = await run("handoff", root, "-o", file);
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, "");
    assert.match(readFileSync(file, "utf8"), /^# Research handoff/);
  });

  it("prints JSON on request", async () => {
    const r = await run("handoff", root, "--json");
    assert.equal(r.code, 0, r.err);
    const h = JSON.parse(r.out) as { integrity: { ok: boolean }; claims: { id: string }[] };
    assert.equal(h.integrity.ok, true);
    assert.deepEqual(
      h.claims.map((c) => c.id),
      ["C-0001"],
    );
  });

  it("still produces the handoff but exits 1 when integrity is not ok", async () => {
    drift();
    const r = await run("handoff", root);
    assert.equal(r.code, 1);
    assert.match(r.out, /Resolve before relying on anything below/);
  });
});

describe("research build", () => {
  it("builds the manuscript from a template file and exits 0", async () => {
    const template = join(root, "paper.md");
    writeFileSync(template, "{{figure:A-0001}}\n");
    const out = `${root}-out`;
    const r = await run("build", template, "--out", out);
    assert.equal(r.code, 0, r.err);
    assert.match(readFileSync(join(out, "manuscript.md"), "utf8"), /figures\/A-0001\.png/);
    assert.ok(existsSync(join(out, "build-manifest.json")));
  });

  it("lists each problem and exits 1", async () => {
    const template = join(root, "paper.md");
    writeFileSync(template, "{{figure:A-9999}}\n");
    const r = await run("build", template, "--out", `${root}-out`, "--ledger", root);
    assert.equal(r.code, 1);
    assert.match(r.err, /artifact_unknown.*A-9999/);
  });

  it("requires --out", async () => {
    const template = join(root, "paper.md");
    writeFileSync(template, "x\n");
    const r = await run("build", template);
    assert.equal(r.code, 2);
    assert.match(r.err, /--out/);
  });
});

describe("usage", () => {
  it("exits 2 with usage on no command, an unknown command or an unknown option", async () => {
    for (const argv of [[], ["frobnicate"], ["check", "--nope"]]) {
      const r = await run(...argv);
      assert.equal(r.code, 2, argv.join(" "));
      assert.match(r.err, /usage: research/i, argv.join(" "));
    }
  });

  it("prints usage with exit 0 on --help", async () => {
    const r = await run("--help");
    assert.equal(r.code, 0);
    assert.match(r.out, /usage: research/i);
  });
});

describe("the research binary", () => {
  it("runs as a process and returns the command's exit code", () => {
    drift();
    const r = spawnSync(process.execPath, [BIN, "check", root], { encoding: "utf8" });
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stdout, /claims\/C-0001\.json/);
  });

  it("exits quietly with the command's code when the reader closes the pipe (| head)", async () => {
    drift();
    for (const [command, code] of [
      ["check", 1],
      ["handoff", 1],
    ] as const) {
      const child = spawn(process.execPath, [BIN, command, root], { stdio: "pipe" });
      child.stdout.destroy();
      let stderr = "";
      child.stderr.on("data", (d) => {
        stderr += d;
      });
      const status = await new Promise((done) => child.on("close", done));
      assert.doesNotMatch(stderr, /EPIPE|Error/, command);
      assert.equal(status, code, command);
    }
  });
});

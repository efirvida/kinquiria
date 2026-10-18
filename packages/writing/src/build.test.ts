import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type FileChange, FileLedger, revisionHash, sha256Hex } from "@gentle-science/ledger";
import { buildManuscript, pandocArgs, renderWithPandoc } from "./index.js";

const sha = (b: Buffer | string) => `sha256:${createHash("sha256").update(b).digest("hex")}`;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const CSV = "name,value\nalpha,1.5\nbeta,2\n";

let root: string;
let out: string;
let ledger: FileLedger;
let n = 0;

function entity(dir: string, kind: string, id: string, extra: Record<string, unknown>) {
  const c: Record<string, unknown> = { schemaVersion: 1, kind, id, ...extra };
  c.canonicalHash = revisionHash(c);
  return { path: `${dir}/${id}.json`, bytes: `${JSON.stringify(c, null, 2)}\n`, kind, id };
}
async function commit(items: ReturnType<typeof entity>[]) {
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
      ts: "2026-10-18T12:00:00Z",
      author: { id: "a" },
      baseRevisions: [],
      changes,
      canonicalization: "canonical-json.v1",
      eventId: `ev-${tx}`,
    },
    event: {
      schemaVersion: 1,
      id: `ev-${tx}`,
      ts: "2026-10-18T12:00:01Z",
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

beforeEach(async () => {
  root = join(tmpdir(), `m6d-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  out = `${root}-out`;
  mkdirSync(join(root, "ledger"), { recursive: true });
  mkdirSync(join(root, "files"), { recursive: true });
  writeFileSync(join(root, "files/fit.png"), PNG);
  writeFileSync(join(root, "files/t.csv"), CSV);
  ledger = new FileLedger(root);
  await commit([
    entity("artifacts", "artifact", "A-0001", {
      file: "files/fit.png",
      byteHash: sha(PNG),
      caption: "Fit",
    }),
    entity("artifacts", "artifact", "A-0002", {
      file: "files/t.csv",
      byteHash: sha(CSV),
      caption: "Values",
    }),
  ]);
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(out, { recursive: true, force: true });
});

describe("figures and tables come from artifacts, by hash", () => {
  it("copies a figure into the build and references it, and builds a table from CSV", async () => {
    const r = await buildManuscript(ledger, "{{figure:A-0001}}\n\n{{table:A-0002}}\n", {
      outDir: out,
    });
    assert.equal(r.ok, true, JSON.stringify(r.problems));
    assert.deepEqual(readFileSync(join(out, "figures/A-0001.png")), PNG);
    const md = readFileSync(join(out, "manuscript.md"), "utf8");
    assert.match(md, /!\[Fit\]\(figures\/A-0001\.png\)/);
    assert.match(md, /\| name \| value \|\n\| --- \| --- \|\n\| alpha \| 1\.5 \|/);
    assert.match(md, /Table: Values/);
  });

  it("refuses an artifact whose bytes no longer match its recorded hash, and copies nothing", async () => {
    writeFileSync(join(root, "files/fit.png"), Buffer.from("tampered"));
    const r = await buildManuscript(ledger, "{{figure:A-0001}}", { outDir: out });
    assert.equal(r.ok, false);
    assert.equal(r.problems[0]?.code, "artifact_drifted");
    assert.ok(!existsSync(join(out, "figures/A-0001.png")));
    assert.match(readFileSync(join(out, "manuscript.md"), "utf8"), /\{\{figure:A-0001\}\}/);
  });

  it("reports unknown artifacts and a missing file", async () => {
    rmSync(join(root, "files/t.csv"));
    const r = await buildManuscript(ledger, "{{figure:A-9999}} {{table:A-0002}}", { outDir: out });
    assert.deepEqual(
      r.problems.map((p) => p.code),
      ["artifact_unknown", "artifact_missing"],
    );
  });

  it("writes a manifest of what each build used", async () => {
    await buildManuscript(ledger, "{{figure:A-0001}}", { outDir: out });
    const m = JSON.parse(readFileSync(join(out, "build-manifest.json"), "utf8"));
    assert.equal(m.artifacts[0].id, "A-0001");
    assert.equal(m.artifacts[0].byteHash, sha(PNG));
  });
});

describe("pandoc as an external process", () => {
  it("builds citeproc arguments from data and never links pandoc", () => {
    assert.deepEqual(
      pandocArgs({ input: "m.md", output: "m.pdf", bib: "refs.bib", csl: "j.csl" }),
      ["m.md", "--citeproc", "--bibliography", "refs.bib", "--csl", "j.csl", "-o", "m.pdf"],
    );
  });

  it("passes the PDF engine only when asked", () => {
    assert.deepEqual(pandocArgs({ input: "m.md", output: "m.pdf", pdfEngine: "xelatex" }), [
      "m.md",
      "--citeproc",
      "-o",
      "m.pdf",
      "--pdf-engine",
      "xelatex",
    ]);
  });

  it("reports a non-zero exit or a missing binary as a failure, not a built file", async () => {
    const bad = await renderWithPandoc({ input: "m.md", output: "m.pdf" }, async () => ({
      code: 64,
      stderr: "boom",
    }));
    assert.deepEqual([bad.ok, bad.stderr], [false, "boom"]);
    const none = await renderWithPandoc({ input: "m.md", output: "m.pdf" }, async () => {
      throw Object.assign(new Error("spawn pandoc ENOENT"), { code: "ENOENT" });
    });
    assert.deepEqual([none.ok, none.reason], [false, "pandoc_unavailable"]);
  });
});

/**
 * Values from the ledger, built with the real `pdflatex` of this computer (ADR-0068, M4e). Skipped where it is not on
 * `PATH`. The ledger is the one a library keeps (`<library root>/ledger`).
 */

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { contentHash } from "@kinquiria/core/content-hash";
import { admit, run, tamper } from "./kq-test-ledger.js";
import { build, dir, have, PAPER, skip, textOf, withTools } from "./kq-test-support.js";
import type { Harness } from "./test-support.js";

const rootOf = async (h: Harness): Promise<string> => {
  const first = (await h.call("library.libraries", {})).path.find((x) => x.root !== undefined);
  assert.ok(first?.root, "a library with a root");
  return first.root;
};
const defs = (h: Harness) => readFileSync(join(dir(h), "kq-generated", "references.tex"), "utf8");

test(
  "an admitted scalar builds into the PDF as the ledger holds it: no rounding, no grouping, escaped for TeX",
  { skip },
  () =>
    withTools(async (h) => {
      await admit(await rootOf(h), [
        run("R-0001", {
          mean: 4.25,
          sum: 0.1 + 0.2,
          big: 1234567.891,
          tiny: 1e-7,
          huge: 1e21,
          neg: -2,
          n: 12,
          ok: true,
          none: null,
          label: "fit_1 & 50%",
        }),
      ]);
      const fields = ["mean", "sum", "big", "tiny", "huge", "neg", "n", "ok", "none", "label"];
      writeFileSync(
        join(dir(h), "main.tex"),
        PAPER(fields.map((f) => `${f}=[\\kqvalue{R-0001/result.${f}}]`).join("\\\\\n")),
      );
      const result = await build(h);
      assert.equal(result.status, "built", JSON.stringify(result));
      if (result.status !== "built") return;
      assert.equal(result.unresolvedReferences, undefined, JSON.stringify(result));
      assert.doesNotMatch(result.log, /Package kq Warning|LaTeX (Warning|Error)/);
      const text = await textOf(join(dir(h), "main.pdf"));
      for (const want of [
        "mean=[4.25]",
        "sum=[0.30000000000000004]",
        "big=[1234567.891]",
        "tiny=[1e-7]",
        "huge=[1e+21]",
        "neg=[-2]",
        "n=[12]",
        "ok=[true]",
        "none=[null]",
      ])
        assert.ok(text.includes(want), `${want} is in: ${text}`);
      assert.match(text, /label=\[fit.1 & 50%\]/);
      assert.match(defs(h), /\\@namedef\{kq@val@R-0001\/result\.mean\}#1\{4\.25\}/);
    }),
);

test(
  "a drifted entity, an unknown one, a missing field, a field that is not a scalar and a malformed argument each give the mark with its own reason and an entry",
  { skip },
  () =>
    withTools(async (h) => {
      const files = await admit(await rootOf(h), [
        run("R-0001", { mean: 4.25 }),
        run("R-0002", { mean: 1 }),
      ]);
      tamper(files.get("R-0002") as string, (r) => {
        (r.result as Record<string, unknown>).mean = 987654;
      });
      writeFileSync(
        join(dir(h), "main.tex"),
        PAPER(
          [
            "R-0002/result.mean",
            "R-9999/result.mean",
            "R-0001/result.nope",
            "R-0001/nested.a",
            "R-0001",
            "R-0001/result.mean",
          ]
            .map((a) => `\\kqvalue{${a}}`)
            .join("\n\n"),
        ),
      );
      const result = await build(h);
      assert.equal(result.status, "built", JSON.stringify(result));
      if (result.status !== "built") return;
      assert.deepEqual(
        result.unresolvedReferences?.map((u) => [u.id, u.macro, u.reason, u.line]),
        [
          [
            "R-0002/result.mean",
            "kqvalue",
            "drifted: runs/R-0002.json differs from its admitted revision",
            5,
          ],
          ["R-9999/result.mean", "kqvalue", "not admitted: no admitted entity R-9999", 7],
          ["R-0001/result.nope", "kqvalue", "R-0001 has no field result.nope", 9],
          ["R-0001/nested.a", "kqvalue", "R-0001#nested.a is not a scalar", 11],
          ["R-0001", "kqvalue", "expected <entity>/<field>, for example C-004/mean", 13],
        ],
      );
      const text = await textOf(join(dir(h), "main.pdf"));
      assert.match(text, /\?\? R-0002\/result\.mean: drifted: runs\/R-0002\.json differs/);
      assert.match(text, /\?\? R-9999\/result\.mean: not admitted/);
      assert.ok(!text.includes("987654"), "the drifted value is not printed");
      assert.match(result.log, /Package kq Warning: R-9999\/result\.mean: not admitted/);
      assert.ok(text.includes("4.25"), "the admitted one next to them is");
    }),
);

test("a project with no ledger says so, and the build still runs", { skip }, () =>
  withTools(async (h) => {
    for (const library of (await h.call("library.libraries", {})).path)
      if (library.root !== undefined)
        rmSync(join(library.root, "ledger"), { recursive: true, force: true });
    writeFileSync(join(dir(h), "main.tex"), PAPER("\\kqvalue{C-004/mean}"));
    const result = await build(h);
    assert.equal(result.status, "built", JSON.stringify(result));
    if (result.status !== "built") return;
    assert.equal(result.unresolvedReferences?.[0]?.reason, "the project has no ledger");
    assert.match(
      await textOf(join(dir(h), "main.pdf")),
      /\?\? C-004\/mean: the project has no ledger/,
    );
  }),
);

test("editing the entity after the build gives the drifted mark on the next one", { skip }, () =>
  withTools(async (h) => {
    const files = await admit(await rootOf(h), [run("R-0001", { mean: 4.25 })]);
    writeFileSync(join(dir(h), "main.tex"), PAPER("[\\kqvalue{R-0001/result.mean}]"));
    const first = await build(h);
    assert.equal(first.status, "built", JSON.stringify(first));
    if (first.status !== "built") return;
    assert.equal(first.unresolvedReferences, undefined);
    assert.ok((await textOf(join(dir(h), "main.pdf"))).includes("[4.25]"));
    tamper(files.get("R-0001") as string, (r) => {
      (r.result as Record<string, unknown>).mean = 5;
    });
    const second = await build(h);
    assert.equal(second.status, "built", JSON.stringify(second));
    if (second.status !== "built") return;
    assert.match(second.unresolvedReferences?.[0]?.reason ?? "", /^drifted:/);
    assert.ok(!(await textOf(join(dir(h), "main.pdf"))).includes("[5]"));
  }),
);

test(
  "a name TeX cannot hold in a macro name is refused with its reason, and the value builds with xelatex too",
  { skip: skip ?? (have("xelatex") ? undefined : "xelatex is not on PATH") },
  () =>
    withTools(async (h) => {
      await admit(await rootOf(h), [run("R-0001", { mean: 4.25, "a b": 1 })]);
      writeFileSync(
        join(dir(h), "main.tex"),
        PAPER("[\\kqvalue{R-0001/result.mean}]\n\n\\kqvalue{R-0001/result.a b}"),
      );
      const result = await build(h, "xelatex");
      assert.equal(result.status, "built", JSON.stringify(result));
      if (result.status !== "built") return;
      assert.ok((await textOf(join(dir(h), "main.pdf"))).includes("[4.25]"));
      assert.deepEqual(
        result.unresolvedReferences?.map((u) => u.reason),
        ["the name has a character a macro name cannot hold"],
      );
    }),
);

/** Every file under `folder` with its bytes' digest, and every folder: what a build must leave as it found it. */
function treeOf(folder: string): string[] {
  const out: string[] = [];
  const walk = (at: string, rel: string) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const path = `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        out.push(`${path}/`);
        walk(join(at, entry.name), path);
      } else out.push(`${path} ${contentHash(readFileSync(join(at, entry.name)))}`);
    }
  };
  walk(folder, "");
  return out.sort();
}

test(
  "building reads the ledger and writes nothing in it: not its index folder, not its watermark, even when the index is missing or stale",
  { skip },
  () =>
    withTools(async (h) => {
      const root = await rootOf(h);
      await admit(root, [run("R-0001", { mean: 4.25 })]);
      writeFileSync(join(dir(h), "main.tex"), PAPER("Mean \\kqvalue{R-0001/result.mean}."));
      const ledger = join(root, "ledger");
      // The index is a projection that may be missing (an export, a copy) or behind a writer's last commit.
      rmSync(join(ledger, "index"), { recursive: true, force: true });
      const before = treeOf(root);
      const result = await build(h);
      assert.equal(result.status, "built", JSON.stringify(result));
      assert.match(await textOf(join(dir(h), "main.pdf")), /Mean 4\.25/);
      assert.deepEqual(treeOf(root), before);
      assert.equal(existsSync(join(ledger, "index")), false);
      // Behind: a watermark that is not what the history says.
      mkdirSync(join(ledger, "index"));
      writeFileSync(
        join(ledger, "index", "watermark.json"),
        '{"committedTransactions":0,"eventCount":0,"updatedAt":""}\n',
      );
      const stale = treeOf(root);
      const again = await build(h);
      assert.equal(again.status, "built", JSON.stringify(again));
      assert.deepEqual(treeOf(root), stale);
    }),
);

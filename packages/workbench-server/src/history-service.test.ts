import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { anchorOf } from "@kinquiria/formats";
import { errorOf, type Harness, withHarness } from "./test-support.js";

const file = (h: Harness, path = h.fixture.manuscript) => join(h.fixture.projectDir, path);
const read = (h: Harness, path?: string) => readFileSync(file(h, path), "utf8");
const save = async (h: Harness, text: string) => {
  const path = h.fixture.manuscript;
  const { revision } = await h.call("manuscript.read", { path });
  return h.call("manuscript.save", { path, text, baseRevision: revision });
};
const versions = (h: Harness, path = h.fixture.manuscript) => h.call("history.list", { path });

test("a save keeps the text of before and of now, and going back keeps the text it leaves", () =>
  withHarness(async (h) => {
    const path = h.fixture.manuscript;
    const first = read(h);
    assert.deepEqual(await versions(h), { versions: [], named: [] });
    const { revision } = await save(h, first.replace("50 coupons", "sixty bonded coupons"));
    const list = await versions(h);
    assert.deepEqual(
      list.versions.map(({ by }) => by),
      [["you"], ["you"]],
    );
    assert.deepEqual([list.versions[1]?.added, list.versions[1]?.removed], [2, 1]);
    const id = list.versions[0]?.id as string;
    assert.equal((await h.call("history.read", { path, id })).text, first);

    const stale = errorOf(
      await h.raw("history.restore", { path, id, baseRevision: "sha256:other" }),
    );
    assert.equal(stale.code, "conflict");
    await h.call("history.restore", { path, id, baseRevision: revision });
    assert.equal(read(h), first);
    const after = await versions(h);
    assert.equal(after.named[0]?.own, "before-restore");
    const left = await h.call("history.read", { path, id: after.named[0]?.id as string });
    assert.match(left.text, /sixty bonded coupons/);
    assert.ok(h.events.some(({ event }) => event === "history.changed"));
  }));

test("a version with a name has the whole manuscript and brings it all back", () =>
  withHarness(async (h) => {
    const path = h.fixture.manuscript;
    const folder = path.split("/").slice(0, -1).join("/");
    const beside = (name: string) => (folder === "" ? name : `${folder}/${name}`);
    mkdirSync(join(file(h), "..", "figures"), { recursive: true });
    writeFileSync(file(h, beside("figures/plot.png")), Buffer.from([1, 2, 3]));
    writeFileSync(file(h, beside("methods.tex")), "The methods.\n");
    writeFileSync(file(h, beside("own.bib")), "@misc{a, title={A}}\n");
    await save(
      h,
      read(h).replace(
        "\\end{document}",
        "\\input{methods}\n\\includegraphics[width=1cm]{figures/plot}\n% \\includegraphics{no}\n\\bibliography{own}\n\\end{document}",
      ),
    );
    const covers = await h.call("history.covers", { path });
    assert.deepEqual([covers.texts, covers.figures], [2, 1]);
    assert.ok(covers.bibliographies >= 1);
    const { id } = await h.call("history.name", { path, name: "Sent to Ana" });
    assert.equal((await versions(h, beside("methods.tex"))).named[0]?.name, "Sent to Ana");

    writeFileSync(file(h, beside("methods.tex")), "Other methods.\n");
    writeFileSync(file(h, beside("figures/plot.png")), Buffer.from([9]));
    const { revision } = await h.call("manuscript.read", { path });
    const back = await h.call("history.restore", { path, id, baseRevision: revision });
    assert.equal(back.files, 2);
    assert.equal(read(h, beside("methods.tex")), "The methods.\n");
    assert.deepEqual([...readFileSync(file(h, beside("figures/plot.png")))], [1, 2, 3]);

    await h.call("history.name", { path, name: "Sent to Ana, again", id });
    assert.ok((await versions(h)).named.some(({ name }) => name === "Sent to Ana, again"));
    await h.call("history.unname", { id });
    assert.ok(!(await versions(h)).named.some(({ name }) => name !== undefined));
    assert.ok((await h.call("history.space", {})).bytes > 0);
    await h.call("history.clear", {});
  }));

test("a suggestion that is accepted is a version", () =>
  withHarness(async (h) => {
    const path = h.fixture.manuscript;
    const text = read(h);
    const at = text.indexOf("50 coupons");
    const { ids } = await h.call("manuscript.suggest", {
      path,
      suggestions: [
        {
          anchor: anchorOf(text, at, at + "50 coupons".length),
          change: { quote: "50 coupons", prefix: "", suffix: "", replacement: "60 coupons" },
        },
      ],
      withdrawn: [],
    });
    const proposalId = ids[0] as string;
    await h.call("manuscript.decide", { proposalId, decision: "accept", confirmed: true });
    const list = await versions(h);
    assert.equal(list.versions.length, 2);
    const id = list.versions[1]?.id as string;
    assert.match((await h.call("history.read", { path, id })).text, /60 coupons/);
  }));

test("a version is read by the new name of its file as soon as the file has it", () =>
  withHarness(async (h) => {
    const path = h.fixture.manuscript;
    await h.call("history.name", { path, name: "Sent" });
    const id = (await versions(h)).named[0]?.id as string;
    await h.call("files.rename", { from: path, to: "renamed.tex" });
    assert.notEqual((await h.call("history.read", { path: "renamed.tex", id })).text, "");
  }));

test("a version that is not there, or a path outside the project, is refused", () =>
  withHarness(async (h) => {
    const path = h.fixture.manuscript;
    assert.equal(errorOf(await h.raw("history.read", { path, id: "V-none" })).code, "not_found");
    await assert.rejects(h.call("history.name", { path: "../outside.tex", name: "x" }));
  }));

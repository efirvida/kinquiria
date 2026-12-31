import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";
import { layoutPath } from "@kinquiria/core";
import { anchorOf } from "@kinquiria/formats";
import { syncProject } from "@kinquiria/harness";
import { annotatedPdf } from "../../harness/dist/pdf-notes-test-support.js";
import type { MethodName, Methods, WorkbenchResponse } from "./protocol.js";
import { validateResult } from "./protocol.js";
import { unpackReviewCopy } from "./review-copies.js";
import { readReviewFile } from "./review-file.js";
import { createWorkbenchServer } from "./server.js";
import { errorOf, fakePackages, type Harness, NOW, withHarness } from "./test-support.js";

const signAs = (h: Pick<Harness, "call">, value: string) =>
  h.call("settings.set", { scope: "user", key: "person.name", value });

/** Another computer: a folder of its own, where the file arrives. */
async function elsewhere(
  run: (at: {
    dir: string;
    open(
      file: string,
      use: (h: Pick<Harness, "call" | "raw"> & { projectDir: string }) => Promise<void>,
    ): Promise<void>;
  }) => Promise<void>,
): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "kq-reviewer-"));
  let n = 0;
  try {
    await run({
      dir,
      async open(file, use) {
        const { path } = await unpackReviewCopy(file);
        const registry = join(dir, "registry.json");
        syncProject({ workspace: path, registry });
        const server = createWorkbenchServer({
          projectDir: path,
          registry,
          env: {},
          packages: fakePackages(),
          credentialsPath: join(dir, "secrets", "credentials.json"),
          now: () => NOW,
        });
        const raw = (method: string, params: unknown): Promise<WorkbenchResponse> =>
          server.handle({ id: `e${++n}`, method, params });
        const call = async <M extends MethodName>(method: M, params: Methods[M]["params"]) => {
          const answer = await raw(method, params);
          assert.equal(answer.ok, true, JSON.stringify(answer));
          const { result } = answer as { result: unknown };
          assert.deepEqual(validateResult(method, result), [], method);
          return result as Methods[M]["result"];
        };
        try {
          await use({ call, raw, projectDir: path });
        } finally {
          await server.close();
        }
      },
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Sends the manuscript of the fixture: the file, written where the other person has it. */
async function send(h: Harness, dir: string, ask?: string): Promise<{ file: string; id: string }> {
  const { id, name, file } = await h.call("review.make", {
    path: h.fixture.manuscript,
    comments: true,
    ...(ask === undefined ? {} : { ask }),
  });
  await h.call("review.sent", { id });
  const at = join(dir, name);
  writeFileSync(at, Buffer.from(file, "base64"));
  return { file: at, id };
}
const textOf = (h: Harness) =>
  readFileSync(join(h.fixture.projectDir, h.fixture.manuscript), "utf8");
const on = (text: string, words: string) => {
  const from = text.indexOf(words);
  assert.ok(from >= 0, words);
  return anchorOf(text, from, from + words.length);
};

test("a manuscript goes out in a file, is reviewed elsewhere, and what comes back is added and never written over", () =>
  withHarness((h) =>
    elsewhere(async ({ dir, open }) => {
      const path = h.fixture.manuscript;
      const text = textOf(h);
      const root = h.fixture.projectDir;
      writeFileSync(join(root, path.replace(/\.tex$/, ".pdf")), "%PDF-1.5 the page");
      writeFileSync(join(root, "private.txt"), "nobody else reads this");
      assert.match(
        errorOf(await h.raw("review.make", { path, comments: true })).message,
        /how you sign/,
      );
      await signAs(h, "M. Alvarez");
      const mine = await h.call("manuscript.comment", {
        path,
        anchor: on(text, "50 coupons"),
        kind: "question",
        text: "Are these enough?",
      });
      const before = await h.call("review.prepare", { path });
      assert.deepEqual([before.comments, before.pdf], [1, true]);
      const pdf = join(root, path.replace(/\.tex$/, ".pdf"));
      utimesSync(pdf, new Date(), new Date(Date.now() + 60_000));
      assert.equal((await h.call("review.prepare", { path })).pdfOld, undefined);
      utimesSync(pdf, new Date(), new Date(0));
      assert.equal((await h.call("review.prepare", { path })).pdfOld, true);
      const { file } = await send(h, dir, "Please look at the results first.");
      assert.doesNotMatch(gunzipSync(readFileSync(file)).toString(), /private\.txt/);
      const { named } = await h.call("history.list", { path });
      assert.equal(named[0]?.own, "sent");

      let back = "";
      await open(file, async (there) => {
        // The two can have the same account name on their computers.
        assert.deepEqual((await there.call("review.received", {})).copy, {
          from: "M. Alvarez",
          at: NOW.toISOString(),
          ask: "Please look at the results first.",
          main: path,
          suggestions: 0,
          comments: 0,
        });
        assert.equal((await there.call("manuscript.read", { path })).text, text);
        const said = (await there.call("manuscript.comments", { path })).comments;
        assert.deepEqual(
          said.map(({ by, byYou, text: words }) => [by, byYou, words]),
          [["M. Alvarez", undefined, "Are these enough?"]],
        );

        const { revision } = await there.call("manuscript.read", { path });
        for (const refused of [
          await there.raw("manuscript.save", { path, text: "gone", baseRevision: revision }),
          await there.raw("files.write", { path, text: "gone", baseRevision: revision }),
          await there.raw("files.rename", { from: path, to: "other.tex" }),
          await there.raw("files.delete", { path, revision }),
        ])
          assert.match(errorOf(refused).message, /copy to review/);

        await there.call("manuscript.comment.reply", {
          commentId: mine.id,
          text: "I would add ten.",
        });
        await there.call("manuscript.comment", {
          path,
          anchor: on(text, "50 coupons"),
          kind: "comment",
          text: "Say of which batch.",
        });
        const { ids } = await there.call("manuscript.suggest", {
          path,
          suggestions: [
            {
              change: { quote: "50 coupons", prefix: "", suffix: "", replacement: "fifty coupons" },
              anchor: on(text, "50 coupons"),
            },
          ],
          withdrawn: [],
        });
        assert.match(
          errorOf(
            await there.raw("manuscript.decide", {
              proposalId: ids[0],
              decision: "accept",
              confirmed: true,
            }),
          ).message,
          /copy to review/,
        );
        assert.match(errorOf(await there.raw("review.give", {})).message, /how you sign/);
        await signAs(there, "Priya Nair");
        const { copy } = await there.call("review.received", {});
        assert.deepEqual([copy?.suggestions, copy?.comments], [1, 2]);
        const given = await there.call("review.give", {});
        assert.match(given.name, /-review-priya-nair\.kqreview$/);
        back = given.file;
      });
      // Nothing of the manuscript travels back but the words that were written on.
      assert.doesNotMatch(gunzipSync(Buffer.from(back, "base64")).toString(), /documentclass/);

      const taken = await h.call("review.take", { file: back, path });
      assert.deepEqual(taken, { from: "Priya Nair", main: path, comments: 2, suggestions: 1 });
      assert.equal(textOf(h), text);
      const { comments } = await h.call("manuscript.comments", { path });
      const byText = (text: string) => {
        const found = comments.find((one) => one.text === text);
        return [
          found?.by,
          found?.byYou,
          found?.answers.map((one) => [one.by, one.byYou, one.text]),
        ];
      };
      assert.equal(comments.length, 2);
      assert.deepEqual(byText("Are these enough?"), [
        "M. Alvarez",
        true,
        [["Priya Nair", undefined, "I would add ten."]],
      ]);
      assert.deepEqual(byText("Say of which batch."), ["Priya Nair", undefined, []]);
      const { proposals } = await h.call("manuscript.proposals", { path });
      const theirs = proposals.find(({ by }) => by.name === "Priya Nair");
      assert.deepEqual([theirs?.status, theirs?.by.byYou], ["pending", undefined]);

      // The same file twice adds nothing, also once its suggestion was decided.
      const again = { from: "Priya Nair", main: path, comments: 0, suggestions: 0 };
      assert.deepEqual(await h.call("review.take", { file: back, path }), again);
      const decided = await h.call("manuscript.decide", {
        proposalId: theirs?.id as string,
        decision: "accept",
        confirmed: true,
      });
      assert.equal(decided.status, "accepted");
      assert.match(textOf(h), /fifty coupons/);
      assert.deepEqual(await h.call("review.take", { file: back, path }), again);
      assert.match(textOf(h), /fifty coupons/);
    }),
  ));

test("the same copy opened twice is the folder that is there, and another takes another name", () =>
  withHarness((h) =>
    elsewhere(async ({ dir }) => {
      await signAs(h, "M. Alvarez");
      const { file } = await send(h, dir);
      const first = await unpackReviewCopy(file);
      assert.equal(first.made, true);
      assert.deepEqual(await unpackReviewCopy(file), { path: first.path, made: false });
      const { file: second } = await send(h, dir);
      assert.equal(second, file);
      const other = await unpackReviewCopy(second);
      assert.deepEqual([other.made, other.path], [true, `${first.path} 2`]);
      assert.deepEqual(
        readdirSync(dir).filter((name) => name.startsWith(".")),
        [],
      );
    }),
  ));

test("the notes of a PDF become comments on the words they were on, and those without a place keep their page", () =>
  withHarness(async (h) => {
    const path = h.fixture.manuscript;
    const text = textOf(h);
    const root = h.fixture.projectDir;
    await signAs(h, "M. Alvarez");
    const wanted = { path, comments: false, pdf: true as const };
    assert.match(errorOf(await h.raw("review.make", wanted)).message, /no PDF yet/);
    const page = Buffer.from("%PDF-1.5 the page");
    writeFileSync(join(root, path.replace(/\.tex$/, ".pdf")), page);
    const sent = await h.call("review.make", wanted);
    assert.match(sent.name, /-review\.pdf$/);
    assert.deepEqual(Buffer.from(sent.file, "base64"), page);
    await h.call("review.sent", { id: sent.id });
    assert.equal((await h.call("history.list", { path })).named[0]?.own, "sent");

    // What the PDF says of the text: the line of the coupons as it prints.
    const line = (text.split("\n").find((one) => one.includes("50 coupons")) ?? "").slice(0, 80);
    const pdf = annotatedPdf([
      {
        lines: [
          [40, 700, line],
          [40, 300, "Figure 1: The rig."],
        ],
        notes: [
          { on: "50 coupons", author: "Ines\\nKarlsson", text: "46 in the table." },
          { point: [300, 450], text: "The axis has no units.", author: "Ines Karlsson" },
          { point: [300, 450], answers: 1, text: "Agreed." },
        ],
      },
    ]).toString("base64");
    const taken = await h.call("review.take", { file: pdf, path });
    assert.deepEqual(taken, {
      from: "Ines Karlsson",
      main: path,
      comments: 3,
      suggestions: 0,
      notes: { placed: 1, unplaced: 1 },
    });
    assert.equal(textOf(h), text);
    const { comments } = await h.call("manuscript.comments", { path });
    const by = (words: string) => comments.find((one) => one.text === words);
    const placed = by("46 in the table.");
    assert.deepEqual(
      [placed?.by, placed?.guest, placed?.words, placed?.printed],
      ["Ines Karlsson", true, "50 coupons", { page: 1 }],
    );
    assert.equal(text.indexOf("50 coupons"), placed?.anchor.start);
    const loose = by("The axis has no units.");
    assert.deepEqual([loose?.words, loose?.printed], ["", { page: 1, on: "Figure 1" }]);
    assert.deepEqual(
      loose?.answers.map((one) => [one.by, one.text]),
      [["Reviewer", "Agreed."]],
    );

    // Twice is once, also when the person gave one its place; and it can go out again in a copy.
    await h.call("manuscript.comment.place", {
      commentId: loose?.id as string,
      anchor: on(text, "50 coupons"),
    });
    assert.deepEqual(await h.call("review.take", { file: pdf, path }), {
      ...taken,
      comments: 0,
      notes: { placed: 0, unplaced: 0 },
    });
    assert.equal((await h.call("review.prepare", { path })).comments, 2);
    const none = annotatedPdf([{ lines: [[40, 700, "Nothing"]], notes: [] }]).toString("base64");
    assert.match(errorOf(await h.raw("review.take", { file: none, path })).message, /no notes/);
    const broken = Buffer.from("%PDF-1.4 broken").toString("base64");
    assert.match(
      errorOf(await h.raw("review.take", { file: broken, path })).message,
      /could not be read/,
    );
  }));

test("a review of something else, a copy, and a damaged file are refused and add nothing", () =>
  withHarness((h) =>
    elsewhere(async ({ dir, open }) => {
      await signAs(h, "M. Alvarez");
      const { file, id } = await send(h, dir);
      const take = async (bytes: Buffer) =>
        errorOf(
          await h.raw("review.take", {
            file: bytes.toString("base64"),
            path: h.fixture.manuscript,
          }),
        ).message;
      assert.match(await take(readFileSync(file)), /first page/);
      assert.match(await take(Buffer.from("not a file")), /not a review file/);
      assert.match(await take(gzipSync("{}")), /not a review file/);
      assert.match(
        await take(gzipSync(JSON.stringify({ kind: "kinquiria-review", schemaVersion: 2 }))),
        /later version/,
      );
      let back = Buffer.alloc(0);
      await open(file, async (there) => {
        await signAs(there, "Priya Nair");
        back = Buffer.from((await there.call("review.give", {})).file, "base64");
      });
      await assert.rejects(async () => {
        const at = join(dir, "back.kqreview");
        writeFileSync(at, back);
        await unpackReviewCopy(at);
      }, /came back/);
      rmSync(layoutPath(h.fixture.projectDir, "sentCopies", `${id}.json`));
      assert.match(await take(back), /not sent from this project/);
    }),
  ));

test("nothing in a copy chooses where it is written", async () => {
  const good = {
    kind: "kinquiria-review-copy",
    schemaVersion: 1,
    id: "K-00000000-0000",
    from: "M. Alvarez",
    at: NOW.toISOString(),
    main: "main.tex",
    files: [{ path: "main.tex", bytes: "" }],
    comments: [],
  };
  const comment = {
    id: "C-00000000-0000",
    name: "Priya",
    at: NOW.toISOString(),
    text: "Why?",
    path: "main.tex",
    about: "comment",
    words: "a",
    anchor: { exact: "a", prefix: "", suffix: "", start: 0 },
    answers: [],
  };
  const packed = (value: object) => gzipSync(JSON.stringify(value));
  assert.equal(readReviewFile(packed({ ...good, comments: [comment] })).kind, "copy");
  const withFile = (path: string) => ({
    ...good,
    files: [...good.files, { path, bytes: "eA==" }],
  });
  // A figure that was kept lives in the folder of the application, and goes with the text that uses it.
  const figure = ".kinquiria/kept-outputs/files/cycles.png";
  assert.equal(readReviewFile(packed(withFile(figure))).kind, "copy");
  for (const path of [
    "../out.tex",
    "/etc/out.tex",
    "a/../../out.tex",
    "C:/out.tex",
    "a\\..\\out.tex",
    ".kinquiria/project.tex",
    ".kinquiria/kept-outputs/x.png",
    ".kinquiria/kept-outputs/files/../../settings.png",
    ".kinquiria/kept-outputs/files/.hidden.png",
    ".kinquiria/kept-outputs/files/run.sh",
    "a/.hidden/x.tex",
    "run.sh",
    "latexmkrc",
    "style.sty",
    "nul.tex",
    "a/con/x.tex",
    "trailing./x.tex",
    "a\u202e.tex",
    "MAIN.tex",
    "",
  ])
    assert.throws(() => readReviewFile(packed(withFile(path))), /damaged/, path);
  for (const wrong of [
    { ...good, main: "other.tex" },
    { ...good, id: "../../x" },
    { ...good, from: "Two\nlines" },
    { ...good, at: "yesterday" },
    { ...good, files: "none" },
    { ...good, comments: [{ ...comment, id: "C-../../x" }] },
    { ...good, comments: [comment, comment] },
    { ...good, comments: [{ ...comment, anchor: { ...comment.anchor, start: -1 } }] },
    { ...good, comments: [{ ...comment, answers: [{ id: "x" }] }] },
  ])
    assert.throws(() => readReviewFile(packed(wrong)), /damaged/);

  const dir = mkdtempSync(join(tmpdir(), "kq-hostile-"));
  try {
    const inside = join(dir, "in");
    mkdirSync(inside);
    const file = join(inside, "x.kqreview");
    writeFileSync(file, packed(withFile("../out.tex")));
    await assert.rejects(unpackReviewCopy(file), /damaged/);
    assert.deepEqual([readdirSync(dir), readdirSync(inside)], [["in"], ["x.kqreview"]]);
    assert.equal(existsSync(join(dir, "out.tex")), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a small file that opens into a huge one is refused", () => {
  const bomb = gzipSync(Buffer.alloc(3 * 1024 * 1024));
  assert.ok(bomb.length < 10 * 1024);
  assert.throws(() => readReviewFile(bomb, 1024 * 1024), /damaged/);
});

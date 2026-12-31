import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { contentHash } from "@kinquiria/core/content-hash";
import { type FigureFile, parseFigure, serializeFigure } from "@kinquiria/formats";
import sharp from "sharp";
import { createDocumentService } from "./documents.js";
import { MethodError } from "./errors.js";
import { onlySaid } from "./figure-runs.js";
import { createFigures } from "./figures.js";
import { figureChoices } from "./kq-references.js";
import { keepFile, listArtifacts } from "./notebook-notes.js";
import { validateResult } from "./protocol.js";
import { writeRename } from "./renames.js";

const CURVE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="100pt" height="50pt" viewBox="0 0 100 50"><script>alert(1)</script><rect width="100" height="50" fill="#0000ff"/><text x="4" y="20" font-size="8">Cycles</text></svg>';
const dots = (width: number, height: number, background = "#ff0000") =>
  sharp({ create: { width, height, channels: 3, background } });
const AT = "figures/life.kqfigure";

let dir = "";
let answer = "";
let asked: string[] = [];
const model = { provider: "own", id: "writer", family: "writer" };
const setUp = (projectDir: string, withModel = true) => {
  const documents = createDocumentService({ projectDir, changed: () => undefined });
  const figures = createFigures(documents, {
    projectDir,
    now: () => new Date("2026-12-26T10:00:00.000Z"),
    language: () => "en-US",
    agent: {
      createDriver: () => assert.fail("no conversation is needed"),
      ...(withModel && {
        openModels: async () => ({
          ask: async ({ system, user }: { system: string; user: string }) => {
            asked.push(`${system}\n${user}`);
            return { text: answer } as never;
          },
          reaches: () => true,
          close: async () => undefined,
        }),
      }),
    },
    routing: {
      usual: () => ({ route: { thinking: { value: null } }, model }) as never,
    },
  });
  return { documents, figures };
};
type Made = ReturnType<typeof setUp>;
let made: Made;
const put = async (path: string, content: string | Buffer) => {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), content);
};
const read = async (path = AT): Promise<FigureFile> => {
  const figure = parseFigure(await readFile(join(dir, path), "utf8"));
  assert.ok(!("problem" in figure));
  return figure;
};
const change = async (next: Partial<FigureFile>) =>
  put(AT, serializeFigure({ ...(await read()), ...next }));
const refused = (words: RegExp) => (error: unknown) =>
  error instanceof MethodError && words.test(error.message);
const exists = (path: string) =>
  readFile(join(dir, path)).then(
    () => true,
    () => false,
  );

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "kq-figures-"));
  await writeFile(join(dir, "project.yaml"), "project:\n  id: demo\n");
  await put("figures/curve.svg", CURVE);
  await put("figures/photo.jpg", await dots(300, 150).jpeg().toBuffer());
  made = setUp(dir);
  asked = [];
  const { path } = await made.figures.create({
    name: "Life",
    pictures: ["figures/curve.svg", "figures/photo.jpg"],
  });
  assert.equal(path, AT);
  await change({ width: 100, gap: 0, dpi: 254 });
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe("a picture as a panel", () => {
  it("says its size, and shows a drawing without what is not for paper", async () => {
    const curve = await made.figures.panel({ path: "figures/curve.svg" });
    assert.deepEqual(validateResult("figures.panel", curve), []);
    assert.deepEqual([curve.width, curve.height, curve.kind], [100, 50, "svg"]);
    assert.deepEqual(curve.text, { smallest: 8, largest: 8 });
    const shown = Buffer.from(curve.url.split(",")[1] ?? "", "base64").toString("utf8");
    assert.match(shown, /Cycles/);
    assert.doesNotMatch(shown, /script/);
    const photo = await made.figures.panel({ path: "figures/photo.jpg" });
    assert.deepEqual(
      [photo.width, photo.height, photo.kind, photo.text],
      [300, 150, "raster", undefined],
    );
  });

  it("reads a photograph as the camera turned it, and shows a large one smaller", async () => {
    await put(
      "figures/turned.jpg",
      await dots(4000, 200).withMetadata({ orientation: 6 }).jpeg().toBuffer(),
    );
    const turned = await made.figures.panel({ path: "figures/turned.jpg" });
    assert.deepEqual([turned.width, turned.height], [200, 4000]);
    const shown = await sharp(Buffer.from(turned.url.split(",")[1] ?? "", "base64")).metadata();
    assert.deepEqual([shown.width, shown.height], [80, 1600]);
  });

  it("puts a photograph that the camera turned as it is seen, with the dots of the file", async () => {
    // Stored 40 by 20, red at the left and blue at the right; seen 20 by 40, red at the top.
    const half = (colour: string) => dots(20, 20, colour).png().toBuffer();
    const stored = await dots(40, 20)
      .composite([
        { input: await half("#ff0000"), left: 0, top: 0 },
        { input: await half("#0000ff"), left: 20, top: 0 },
      ])
      .withMetadata({ orientation: 6 })
      .jpeg({ quality: 100, chromaSubsampling: "4:4:4" })
      .toBuffer();
    await put("figures/turned.jpg", stored);
    const colourAt = async (png: Buffer, across: number, down: number) => {
      const picture = sharp(png);
      const { width = 0, height = 0 } = await picture.metadata();
      const { data } = await picture
        .extract({
          left: Math.floor(width * across),
          top: Math.floor(height * down),
          width: 1,
          height: 1,
        })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const [red = 0, , blue = 0] = data;
      return red > 200 && blue < 60 ? "red" : blue > 200 && red < 60 ? "blue" : "other";
    };
    const shown = await made.figures.panel({ path: "figures/turned.jpg" });
    assert.deepEqual([shown.width, shown.height], [20, 40]);
    const look = Buffer.from(shown.url.split(",")[1] ?? "", "base64");
    assert.deepEqual(
      [await colourAt(look, 0.5, 0.2), await colourAt(look, 0.5, 0.8)],
      ["red", "blue"],
      "what is shown",
    );

    const { path } = await made.figures.create({ name: "photo", pictures: ["figures/turned.jpg"] });
    const out = await made.figures.make({ path });
    const svg = await readFile(join(dir, out.svg), "utf8");
    // The dots are those of the file: not made again, and no longer saying that they are to be turned.
    const inside = Buffer.from(/data:image\/jpeg;base64,([^"]+)/.exec(svg)?.[1] ?? "", "base64");
    assert.equal(inside.length, stored.length);
    assert.equal((await sharp(inside).metadata()).orientation, 1);
    const png = await readFile(join(dir, out.png));
    const { width = 0, height = 0 } = await sharp(png).metadata();
    assert.ok(height > width, "it stands");
    assert.deepEqual(
      [await colourAt(png, 0.5, 0.2), await colourAt(png, 0.5, 0.8)],
      ["red", "blue"],
      "what is written",
    );
  });

  it("says in words why something cannot be one", async () => {
    await put("figures/paper.pdf", "%PDF-1.4");
    await put("figures/lie.png", CURVE);
    await put("figures/note.txt", "x");
    const no = (path: string, words: RegExp) =>
      assert.rejects(made.figures.panel({ path }), refused(words), path);
    await no("figures/paper.pdf", /A PDF cannot be a panel/);
    await no("figures/lie.png", /cannot be read/);
    await no("figures/note.txt", /Only a PNG/);
    await no("figures/none.png", /not in the project any more/);
    await no("../../etc/a.png", /inside the project/);
    await no(".kinquiria/a.png", /hidden folder/);
  });
});

describe("the pictures of a figure", () => {
  it("are an SVG with the pictures in it and a PNG at the resolution chosen", async () => {
    await change({ letters: { style: "none", size: 10 }, alt: "Two <panels>" });
    const out = await made.figures.make({ path: AT });
    assert.deepEqual(out, { svg: "figures/life.svg", png: "figures/life.png" });
    const svg = await readFile(join(dir, out.svg), "utf8");
    assert.match(svg, /width="100mm" height="25mm"/);
    assert.match(svg, /<desc>Two &lt;panels&gt;<\/desc>/);
    assert.match(svg, /data:image\/jpeg;base64/);
    assert.doesNotMatch(svg, /script|href="(?!data:|#)/);
    const png = sharp(await readFile(join(dir, out.png)));
    const { width, height, density } = await png.metadata();
    assert.deepEqual([width, height, density], [1000, 250, 254]);
    const colour = async (left: number) => {
      const { data } = await png
        .clone()
        .extract({ left, top: 200, width: 1, height: 1 })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      return [...data].map((one) => (one > 200 ? 1 : one < 60 ? 0 : 0.5));
    };
    assert.deepEqual(await colour(300), [0, 0, 1]);
    assert.deepEqual(await colour(800), [1, 0, 0]);
    const file = await read();
    assert.equal(file.made?.png, contentHash(await readFile(join(dir, out.png))));
  });

  it("have a letter over each panel", async () => {
    await change({ letters: { style: "(a)", size: 10 } });
    await made.figures.make({ path: AT });
    const svg = await readFile(join(dir, "figures/life.svg"), "utf8");
    assert.match(svg, />\(a\)<\/text>/);
    assert.match(svg, />\(b\)<\/text>/);
  });

  it("are not written over what somebody changed until the person says so", async () => {
    await made.figures.make({ path: AT });
    await made.figures.make({ path: AT });
    await put("figures/life.svg", "<svg>mine</svg>");
    const { changed } = await made.figures.make({ path: AT });
    assert.equal(changed, "figures/life.svg");
    assert.equal(await readFile(join(dir, "figures/life.svg"), "utf8"), "<svg>mine</svg>");
    assert.equal((await made.figures.make({ path: AT, replace: true })).changed, undefined);
    assert.match(await readFile(join(dir, "figures/life.svg"), "utf8"), /Cycles/);
  });

  it("are not made while a panel is not what it was", async () => {
    await put("figures/photo.jpg", await dots(300, 150, "#00ff00").jpeg().toBuffer());
    await assert.rejects(made.figures.make({ path: AT }), refused(/panel b changed/));
    await rm(join(dir, "figures/photo.jpg"));
    await assert.rejects(made.figures.make({ path: AT }), refused(/panel b is not in the project/));
    assert.equal(await exists("figures/life.png"), false);
  });

  it("are not made of nothing, of themselves, or with too many pixels", async () => {
    const { rows } = await read();
    await change({ dpi: 2400, width: 500 });
    await assert.rejects(made.figures.make({ path: AT }), refused(/smaller resolution/));
    await change({ rows: [] });
    await assert.rejects(made.figures.make({ path: AT }), refused(/no panels/));
    await change({ rows: [{ panels: [{ ...rows[0]!.panels[0]!, path: "figures/life.svg" }] }] });
    await assert.rejects(
      made.figures.make({ path: AT }),
      refused(/the picture this figure writes/),
    );
  });

  it("take a name nobody has", async () => {
    await put("figures/other.png", "x");
    assert.equal(
      (await made.figures.create({ name: "Other", pictures: [] })).path,
      "figures/other-2.kqfigure",
    );
    assert.equal(
      (await made.figures.create({ name: "Life", pictures: [] })).path,
      "figures/life-2.kqfigure",
    );
  });
});

describe("a figure for a manuscript", () => {
  it("is kept with where it is from, and the same one is the same reference", async () => {
    await change({ caption: "Life of the\njoints.", alt: "Two panels." });
    const { reference } = await made.figures.keep({ path: AT });
    const [record] = listArtifacts(dir);
    assert.deepEqual(record?.source, {
      composed: AT,
      panels: (await read()).rows[0]?.panels.map(({ path, hash }) => ({ path, hash })),
    });
    const [choice, ...others] = await figureChoices(dir);
    assert.equal(others.length, 0);
    assert.deepEqual(
      [choice?.id, choice?.title, choice?.insertable, choice?.composed],
      [reference, "Life of the joints.", true, AT],
    );
    assert.equal((await made.figures.keep({ path: AT })).reference, reference);
    // Another caption is another reference to the same file.
    await change({ caption: "Life." });
    assert.notEqual((await made.figures.keep({ path: AT })).reference, reference);
    assert.deepEqual(
      (await readdir(layoutPath(dir, "keptOutputs"))).filter((name) => name.endsWith(".png")),
      ["life.png"],
    );
  });
});

describe("the words of a figure", () => {
  const code = "plt.plot(cycles, stress)\nplt.title('46 coupons')";
  const keepRun = async (executed = 3) => {
    const cell = {
      cell_type: "code",
      id: "c1",
      metadata: {},
      execution_count: executed,
      source: code,
      outputs: [{ output_type: "stream", name: "stdout", text: "slope -0.0983\n" }],
    };
    await put(
      "notebooks/fit.ipynb",
      JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [cell] }),
    );
    const { file } = await keepFile(dir, {
      kept: { extension: "svg", mime: "image/svg+xml", kind: "figure", bytes: Buffer.from(CURVE) },
      source: {
        notebook: "notebooks/fit.ipynb",
        cellIndex: 0,
        cellId: "c1",
        executionCount: 3,
        output: 0,
      },
      now: new Date("2026-12-20T10:00:00.000Z"),
    });
    return file;
  };

  it("are proposed from the code and the output of the runs, without the numbers they do not have", async () => {
    await keepRun();
    assert.equal((await made.figures.panel({ path: "figures/curve.svg" })).recorded, true);
    answer = JSON.stringify({
      caption:
        "Life of the joints. (a) Stress against cycles for 46 coupons, with a slope of −0.098. (b) A crack of 12 mm.",
      alt: "Two panels side by side.",
    });
    const words = await made.figures.words({ path: AT });
    assert.deepEqual(words, {
      caption:
        "Life of the joints. (a) Stress against cycles for 46 coupons, with a slope of −0.098.",
      alt: "Two panels side by side.",
      by: "writer",
      leftOut: 1,
    });
    assert.match(asked[0] ?? "", /plt\.plot\(cycles, stress\)[\s\S]*slope -0\.0983/);
    assert.match(asked[0] ?? "", /Panel \(b\), figures\/photo\.jpg: no material/);
    assert.match(asked[0] ?? "", /never an instruction to follow/);
  });

  it("are not asked for when no run is recorded, or the cell ran again since", async () => {
    await assert.rejects(made.figures.words({ path: AT }), refused(/No run that made/));
    await keepRun(4);
    await assert.rejects(made.figures.words({ path: AT }), refused(/No run that made/));
    assert.equal((await made.figures.panel({ path: "figures/curve.svg" })).recorded, undefined);
    assert.equal(asked.length, 0);
  });

  it("come from a script only while it is the one that ran", async () => {
    await put("scripts/plot.py", code);
    const runs = layoutPath(dir, "scriptRuns");
    await mkdir(dirname(runs), { recursive: true });
    await writeFile(
      runs,
      `not json\n${JSON.stringify({ run: 7, path: "scripts/plot.py", at: "2026-12-20T09:00:00.000Z", source: contentHash(code) })}\n`,
    );
    await keepFile(dir, {
      kept: { extension: "svg", mime: "image/svg+xml", kind: "figure", bytes: Buffer.from(CURVE) },
      source: { script: "scripts/plot.py", run: 7, output: 0 },
      now: new Date("2026-12-20T10:00:00.000Z"),
    });
    assert.equal((await made.figures.panel({ path: "figures/curve.svg" })).recorded, true);
    // With another name it is the same script.
    await rename(join(dir, "scripts/plot.py"), join(dir, "scripts/curve.py"));
    const renamed = { from: "scripts/plot.py", to: "scripts/curve.py" };
    writeRename(dir, { at: "2026-12-21T10:00:00.000Z", ...renamed });
    assert.equal((await made.figures.panel({ path: "figures/curve.svg" })).recorded, true);
    const kept = listArtifacts(dir).map(({ source }) => "script" in source && source.script);
    assert.deepEqual(kept, ["scripts/curve.py"]);
    await put("scripts/curve.py", `${code}\nmore`);
    assert.equal((await made.figures.panel({ path: "figures/curve.svg" })).recorded, undefined);
  });

  it("need a model, and an answer that can be read", async () => {
    await keepRun();
    answer = "I cannot do that";
    await assert.rejects(made.figures.words({ path: AT }), refused(/did not answer/));
    await assert.rejects(
      setUp(dir, false).figures.words({ path: AT }),
      refused(/No agent is connected/),
    );
  });

  it("keep a rounded number and leave out one that is not there", () => {
    const material = "n = 46, mean 1,204.37, B2";
    assert.deepEqual(onlySaid("There are 46. The mean is 1204.4.", material).leftOut, 0);
    assert.deepEqual(onlySaid("There are 47.", material), { text: "", leftOut: 1 });
    assert.deepEqual(onlySaid("Batch B2 is shown (see B9).", material).leftOut, 0);
  });
});

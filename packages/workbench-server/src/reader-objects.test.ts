import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { PdfLayout } from "@kinquiria/harness";
import { ASSET_MEDIA_TYPE, type PdfStructureProvider } from "@kinquiria/library";
import {
  createReaderObjects,
  FORMULAS_NOT_DETECTED,
  headingsOfLayout,
  objectsOfBlocks,
  objectsOfLayout,
  parseLayout,
} from "./reader-objects.js";

const region = (page: number, x: number, y: number, width: number, height: number) => ({
  page,
  x,
  y,
  width,
  height,
});
const block = (kind: string, regions: ReturnType<typeof region>[], caption?: string) => ({
  kind,
  section: "",
  ...(caption === undefined ? {} : { caption, text: caption }),
  source: "test",
  confidence: "high" as const,
  regions,
});
const layout = (over: Partial<PdfLayout> = {}): PdfLayout => ({
  format: "pdf-layout@1",
  reader: "lowfi-reader@1",
  members: { pdfjs: "x", liteparse: null },
  degraded: ["tables"],
  notServed: [],
  pages: [
    {
      page: 1,
      blocks: [
        block("paragraph", [region(1, 0, 0, 500, 20)]),
        block("figure", [region(1, 50, 300, 200, 100)], "Fig. 1 Setup.\nSecond line"),
        block("figure", []),
      ],
    },
    {
      page: 2,
      blocks: [
        block(
          "table",
          [region(2, 40, 80, 300, 120), region(2, 40, 400, 300, 60)],
          "Table 1 Results",
        ),
      ],
    },
  ],
  images: [{ page: 3, region: region(3, 10, 10, 90, 40), source: "pdfjs", confidence: "low" }],
  ...over,
});

test("a layout maps to boxes: a table's regions each, a figure, an uncaptioned image, nothing for a block without regions", () => {
  const objects = objectsOfLayout(layout());
  assert.deepEqual(objects, [
    { page: 1, kind: "figure", x: 50, y: 300, width: 200, height: 100, caption: "Fig. 1 Setup." },
    { page: 2, kind: "table", x: 40, y: 80, width: 300, height: 120, caption: "Table 1 Results" },
    { page: 2, kind: "table", x: 40, y: 400, width: 300, height: 60, caption: "Table 1 Results" },
    { page: 3, kind: "image", x: 10, y: 10, width: 90, height: 40 },
  ]);
});

const words = (text: string, at: ReturnType<typeof region>, kind = "caption") => ({
  ...block(kind, [at]),
  text,
});
const onePage = (blocks: unknown[], images: PdfLayout["images"] = []) =>
  layout({ pages: [{ page: 1, width: 600, height: 800, blocks }] as never, images });

test("a table without a caption near it is not a table: an equation or a paragraph gives no box", () => {
  assert.deepEqual(
    objectsOfLayout(
      onePage([
        block("table", [region(1, 38, 473, 251, 29)], ""),
        words("Table 1 Far", region(1, 38, 100, 90, 17)),
      ]),
    ),
    [],
  );
});

test("a table without a caption that opens the page after another table is what follows of it, in one box", () => {
  const page = (number: number, blocks: unknown[]) => ({
    page: number,
    width: 600,
    height: 800,
    blocks,
  });
  const first = [
    words("Table 1 Life", region(1, 40, 600, 90, 10)),
    block("table", [region(1, 40, 620, 300, 100)], ""),
  ];
  const next = (extra: unknown[]) => [
    words("A running head", region(2, 40, 40, 200, 10), "paragraph"),
    ...extra,
    words("Batch Life", region(2, 40, 120, 300, 10), "paragraph"),
    block("table", [region(2, 40, 136, 300, 60)], ""),
    block("table", [region(2, 40, 136, 300, 90)], ""),
  ];
  const found = (pages: unknown[]) =>
    objectsOfLayout(layout({ pages: pages as never, images: [] })).filter((one) => one.page === 2);
  assert.deepEqual(found([page(1, first), page(2, next([]))]), [
    { page: 2, kind: "table", x: 40, y: 120, width: 300, height: 106 },
  ]);
  // After a paragraph, or after a page without a table, it is not.
  const text = words("The scatter is larger.", region(2, 40, 100, 300, 12), "paragraph");
  assert.deepEqual(
    found([page(1, first), page(2, next([{ ...text, regions: [region(2, 400, 100, 150, 12)] }]))]),
    [],
  );
  assert.deepEqual(found([page(1, []), page(2, next([]))]), []);
});

test("a table whose caption is over its head takes it in", () => {
  const found = objectsOfLayout(
    onePage([
      words("Table 4 Results for spherical shell.", region(1, 346, 56, 83, 17)),
      block("table", [region(1, 352, 93, 160, 28)], ""),
      // Of the other column.
      words("Table 5 Another", region(1, 40, 60, 83, 17)),
    ]),
  );
  assert.deepEqual(found, [
    {
      page: 1,
      kind: "table",
      x: 346,
      y: 56,
      width: 166,
      height: 65,
      caption: "Table 4 Results for spherical shell.",
    },
  ]);
});

test("a figure is named by the words under it, and the pictures under one caption are one figure", () => {
  const found = objectsOfLayout(
    onePage([
      block(
        "figure",
        [region(1, 60, 50, 200, 180), region(1, 64, 258, 198, 170)],
        "Fig. 8. The roof.",
      ),
      words("Fig. 9. The shell.", region(1, 120, 440, 86, 7)),
      block(
        "figure",
        [region(1, 320, 50, 100, 80), region(1, 430, 50, 100, 90)],
        "Fig. 10. Two panels.",
      ),
    ]),
  );
  assert.deepEqual(
    found.map(({ caption, x, y, width, height }) => [caption, x, y, width, height]),
    [
      ["Fig. 8. The roof.", 60, 50, 200, 180],
      ["Fig. 10. Two panels.", 320, 50, 210, 90],
      ["Fig. 9. The shell.", 64, 258, 198, 170],
    ],
  );
});

test("a logo, the picture of a whole scanned page and a part of a figure are not pictures to mark", () => {
  const image = (at: ReturnType<typeof region>) => ({
    page: 1,
    region: at,
    source: "pdfjs",
    confidence: "low" as const,
  });
  const found = objectsOfLayout(
    onePage(
      [block("figure", [region(1, 50, 300, 200, 100)], "Fig. 1 Setup.")],
      [
        image(region(1, 10, 10, 30, 30)),
        image(region(1, 0, 0, 600, 800)),
        image(region(1, 60, 310, 80, 60)),
        image(region(1, 300, 500, 120, 90)),
      ],
    ),
  );
  assert.deepEqual(
    found.map(({ kind, x }) => [kind, x]),
    [
      ["figure", 50],
      ["image", 300],
    ],
  );
});

test("a chart that is drawn and not a picture is a figure, with the numbers and the names of its axes", () => {
  const long =
    "The specimens were tested at a constant amplitude and at room temperature until they failed.";
  const page = (blocks: ReturnType<typeof words>[], ...drawings: ReturnType<typeof region>[]) =>
    objectsOfLayout(
      layout({ pages: [{ page: 1, width: 595, height: 842, blocks }], images: [], drawings }),
    );
  const caption = words("Figure 5. Stress against cycles", region(1, 90, 470, 300, 10));
  const labels = [
    words("500", region(1, 66, 158, 15, 9), "paragraph"),
    words("Cycles to failure", region(1, 240, 447, 64, 9), "paragraph"),
  ];
  const text = words(long, region(1, 60, 130, 450, 10), "paragraph");
  const drawn = region(1, 86, 160, 404, 266);
  assert.deepEqual(page([text, ...labels, caption], drawn), [
    {
      page: 1,
      kind: "figure",
      x: 66,
      y: 158,
      width: 424,
      height: 298,
      caption: "Figure 5. Stress against cycles",
    },
  ]);
  // A drawing with a paragraph between it and the caption is of something else, and so is one that is far.
  const between = words(long, region(1, 60, 440, 450, 10), "paragraph");
  assert.deepEqual(page([between, caption], drawn), []);
  assert.deepEqual(page([caption], region(1, 86, 60, 404, 266)), []);
  // Two panels, one over the other, are one figure.
  assert.equal(page([caption], drawn, region(1, 86, 40, 404, 80))[0]?.y, 40);
});

test("a sentence that begins with a figure is not its caption", () => {
  const about = words(
    "Figure 22 shows the radial distributions",
    region(1, 100, 225, 300, 10),
    "paragraph",
  );
  const blocks = [
    block("figure", [region(1, 100, 100, 300, 120)], "Figure 22 shows the radial distributions"),
    about,
  ];
  const [found] = objectsOfLayout(layout({ pages: [{ page: 1, blocks }], images: [] }));
  assert.equal(found?.kind, "figure");
  assert.equal(found?.caption, undefined);
});

test("a picture that is stored in strips is one, named by the words under the last", () => {
  const strip = (y: number) => region(1, 100, y, 300, 40);
  const objects = objectsOfLayout(
    layout({
      pages: [
        {
          page: 1,
          blocks: [block("figure", [strip(180)], "Figure 17. Velocity")],
        },
      ],
      images: [100, 140, 300].map((y) => ({
        page: 1,
        region: strip(y),
        source: "pdfjs",
        confidence: "low",
      })),
    }),
  );
  assert.deepEqual(
    objects.map(({ kind, y, height, caption }) => [kind, y, height, caption]),
    [
      ["figure", 100, 120, "Figure 17. Velocity"],
      ["image", 300, 40, undefined],
    ],
  );
});

test("the headings of a layout come in reading order with their place", () => {
  const found = headingsOfLayout(
    onePage([
      words("1.  Introduction", region(1, 38, 166, 90, 12), "heading"),
      words("Some text", region(1, 38, 186, 90, 12), "paragraph"),
      words("1.1. Scope", region(1, 38, 300, 90, 12), "heading"),
      { ...words("Nowhere", region(1, 0, 0, 1, 1), "heading"), regions: [] },
    ]),
  );
  assert.deepEqual(found, [
    { page: 1, y: 166, text: "1. Introduction" },
    { page: 1, y: 300, text: "1.1. Scope" },
  ]);
});

test("what was found is kept in the folder and read by the next session; two calls at once read the PDF once", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "reader-objects-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const { provider, calls } = fake(okLayout);
  const hash = `sha256:${"a".repeat(64)}`;
  const load = async () => Buffer.from("%PDF-");
  const one = createReaderObjects({ provider, folder });
  const [first, second] = await Promise.all([one.objects(hash, load), one.objects(hash, load)]);
  assert.equal(calls.n, 1);
  assert.equal(second, first);
  assert.deepEqual(await createReaderObjects({ provider, folder }).objects(hash, load), first);
  assert.equal(calls.n, 1);
  // A copy that is damaged is one that is not there.
  for (const name of readdirSync(folder)) writeFileSync(join(folder, name), "{");
  assert.deepEqual(await createReaderObjects({ provider, folder }).objects(hash, load), first);
  assert.equal(calls.n, 2);
});

test("degenerate or non-finite regions are not boxes", () => {
  const bad = layout({
    pages: [
      {
        page: 1,
        blocks: [block("figure", [region(1, 0, 0, 0, 10), region(1, Number.NaN, 0, 5, 5)])],
      },
    ],
    images: [],
  });
  assert.deepEqual(objectsOfLayout(bad), []);
});

test("blocks of a stored structure map to figure, table and formula boxes", () => {
  const objects = objectsOfBlocks([
    {
      kind: "paragraph",
      section: "",
      text: "x",
      start: 0,
      end: 1,
      regions: [region(1, 0, 0, 9, 9)],
    },
    {
      kind: "formula",
      section: "",
      text: "E=mc2",
      start: 2,
      end: 7,
      regions: [region(2, 5, 6, 70, 12)],
    },
    {
      kind: "table",
      section: "",
      text: "Table 2\nA\tB",
      start: 8,
      end: 20,
      regions: [region(1, 1, 2, 3, 4)],
    },
    { kind: "figure", section: "", text: "Fig", start: 21, end: 24 },
  ]);
  assert.deepEqual(objects, [
    { page: 1, kind: "table", x: 1, y: 2, width: 3, height: 4, caption: "Table 2" },
    { page: 2, kind: "formula", x: 5, y: 6, width: 70, height: 12 },
  ]);
});

test("an unreadable stored layout is refused, a readable one parsed", () => {
  assert.ok("reason" in parseLayout(Buffer.from("nope")));
  assert.ok("reason" in parseLayout(Buffer.from('{"format":"other"}')));
  const parsed = parseLayout(Buffer.from(JSON.stringify(layout())));
  assert.ok("layout" in parsed);
  if ("layout" in parsed) assert.equal(objectsOfLayout(parsed.layout).length, 4);
});

const fake = (answer: () => ReturnType<PdfStructureProvider["structure"]>) => {
  const calls = { n: 0 };
  const provider: PdfStructureProvider = {
    id: "fake",
    version: "1",
    availability: async () => ({ status: "available" }),
    structure: () => {
      calls.n += 1;
      return answer();
    },
  };
  return { provider, calls };
};
const okLayout = () =>
  Promise.resolve({
    status: "ok" as const,
    raw: {
      bytes: Buffer.from(JSON.stringify(layout())),
      mediaType: ASSET_MEDIA_TYPE.pdfLayout,
      extractor: "fake@1+pdfjs-x",
    },
  });

test("the engine runs once per byte hash, and says what it could not serve", async () => {
  const { provider, calls } = fake(okLayout);
  const service = createReaderObjects({ provider });
  const load = async () => Buffer.from("%PDF-");
  const first = await service.objects("sha256:a", load);
  const again = await service.objects("sha256:a", load);
  assert.equal(calls.n, 1);
  assert.equal(again, first);
  assert.equal(first.engine, "fake@1+pdfjs-x");
  assert.equal(first.objects.length, 4);
  assert.deepEqual(first.degraded, ["tables", FORMULAS_NOT_DETECTED]);
  await service.objects("sha256:b", load);
  assert.equal(calls.n, 2);
});

test("an engine that fails, throws or returns garbage gives no boxes and a reason, and is retried", async () => {
  for (const answer of [
    () => Promise.resolve({ status: "failed" as const, detail: "broken file" }),
    () => Promise.reject(new Error("time limit exceeded")),
    () =>
      Promise.resolve({
        status: "ok" as const,
        raw: {
          bytes: Buffer.from("garbage"),
          mediaType: ASSET_MEDIA_TYPE.pdfLayout,
          extractor: "fake@1",
        },
      }),
  ]) {
    const { provider, calls } = fake(answer);
    const service = createReaderObjects({ provider });
    const result = await service.objects("sha256:z", async () => Buffer.from("x"));
    assert.deepEqual(result.objects, []);
    assert.equal(result.degraded.length, 1);
    assert.notEqual(result.degraded[0], "");
    await service.objects("sha256:z", async () => Buffer.from("x"));
    assert.equal(calls.n, 2);
  }
});

test("stored structure is read before the engine runs, and an empty one falls back to the engine", async () => {
  const { provider, calls } = fake(okLayout);
  const service = createReaderObjects({ provider });
  const stored = [
    {
      kind: "layout" as const,
      extractor: "lowfi-reader@1+stored",
      bytes: Buffer.from(JSON.stringify(layout())),
    },
  ];
  const hit = await service.objects(
    "sha256:s",
    async () => Buffer.from("x"),
    () => stored,
  );
  assert.equal(calls.n, 0);
  assert.equal(hit.engine, "lowfi-reader@1+stored");
  assert.equal(hit.objects.length, 4);
  const empty = [
    {
      kind: "layout" as const,
      extractor: "stored",
      bytes: Buffer.from(JSON.stringify(layout({ pages: [], images: [] }))),
    },
  ];
  const fell = await service.objects(
    "sha256:t",
    async () => Buffer.from("x"),
    () => empty,
  );
  assert.equal(calls.n, 1);
  assert.equal(fell.engine, "fake@1+pdfjs-x");
});

test("the local reader on the fixture PDF never throws and never invents a box", async () => {
  const pdf = await readFile(
    join(process.cwd(), "../../tests/ui/fixtures/reader/okonkwo-2019.pdf"),
  );
  const result = await createReaderObjects().objects("sha256:fixture", async () => pdf);
  console.log("fixture:", JSON.stringify(result));
  assert.match(result.engine, /^lowfi/);
  assert.ok(result.degraded.includes(FORMULAS_NOT_DETECTED) || result.degraded.length > 0);
  for (const o of result.objects) {
    assert.ok(o.page >= 1 && o.page <= 3);
    assert.ok(o.width > 0 && o.height > 0);
  }
});

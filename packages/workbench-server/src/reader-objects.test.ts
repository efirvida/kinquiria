import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type { PdfLayout } from "@kinquiria/harness";
import { ASSET_MEDIA_TYPE, type PdfStructureProvider } from "@kinquiria/library";
import {
  createReaderObjects,
  FORMULAS_NOT_DETECTED,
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

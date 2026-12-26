import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "node:test";
import type { OcrEngine } from "@kinquiria/harness";
import { attachPdfOf, fixturePdf, scanEngine, serveScanData } from "./scan-fixture.js";
import { errorOf, withHarness } from "./test-support.js";

type Harness = Parameters<Parameters<typeof withHarness>[0]>[0];

/** Waits for the reading of the open PDF to end. */
async function ended({ call }: Harness, handle: string) {
  for (;;) {
    const { reading } = await call("reader.scan", { handle });
    if (reading === undefined) return call("reader.scan", { handle });
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
const lastOf = ({ events }: Harness) =>
  events.filter(({ event }) => event === "reader.scan.changed").at(-1)?.data as {
    state: string;
    error?: string;
  };

test("a scan of the project is read page by page once the person agrees to fetch its language", async () => {
  const data = await serveScanData();
  try {
    await withHarness(
      async (h) => {
        const { call, raw, fixture } = h;
        await writeFile(join(fixture.projectDir, "scan.pdf"), fixturePdf(""));
        const { handle } = await call("reader.open", { path: "scan.pdf" });
        const before = await call("reader.scan", { handle });
        assert.equal(before.available, true);
        assert.equal(before.read, undefined);
        assert.ok(before.languages.every(({ installed }) => !installed));
        assert.equal(
          errorOf(await raw("reader.scan.read", { handle, language: "spa" }))?.code,
          "confirmation_required",
        );
        assert.equal(data.served(), 0, "nothing is fetched before the person agrees");
        const started = await call("reader.scan.read", { handle, language: "spa", download: true });
        assert.equal(started.state, "downloading");
        const { read, languages } = await ended(h, handle);
        assert.equal(lastOf(h).state, "done");
        assert.deepEqual(read, {
          language: "es",
          engine: "A stand-in",
          data: "tessdata_fast 4.1.0",
          lines: 3,
          doubtful: 1,
        });
        assert.equal(languages.find(({ code }) => code === "spa")?.installed, true);
        const page = await call("reader.scan.page", { handle, page: 1 });
        assert.deepEqual(
          page.lines.map(({ text }) => text),
          ["Creep of joints", "The joints were held for ten days", "at a steady load."],
        );
        assert.ok(page.lines.every(({ x, y }) => x > 0 && y > 0));
        assert.ok(errorOf(await raw("reader.scan.page", { handle, page: 9 })));
        // Read again, nothing is fetched.
        await call("reader.scan.read", { handle, language: "spa" });
        await ended(h, handle);
        assert.equal(data.served(), 1);
      },
      { env: data.env, scanEngine: scanEngine() },
    );
  } finally {
    await data.close();
  }
});

test("a reference whose PDF is a scan can be searched after it is read, and says how it was read", async () => {
  const data = await serveScanData();
  try {
    await withHarness(
      async (h) => {
        const { call, fixture } = h;
        await attachPdfOf(fixture.thesisRoot, "S-0005", fixturePdf(""));
        const { handle } = await call("reader.open", { qualifiedRef: "thesis:S-0005" });
        await call("reader.scan.read", { handle, language: "eng", download: true });
        const { read } = await ended(h, handle);
        assert.equal(read?.language, "en");
        assert.ok(
          !existsSync(join(fixture.projectDir, ".kinquiria", "reader", "scans")),
          "the library keeps it",
        );
        const { hits } = await call("library.retrieve", { query: "joints held steady load" });
        const hit = hits.find(({ qualifiedRef }) => qualifiedRef === "thesis:S-0005");
        assert.equal(hit?.extractor, "pdf-ocr-json@1");
        assert.match(hit?.text ?? "", /ten days at a steady load/);
      },
      { env: data.env, scanEngine: scanEngine() },
    );
  } finally {
    await data.close();
  }
});

test("a reading that fails or is stopped leaves nothing behind and says why", async () => {
  const data = await serveScanData("wrong-hash");
  let release = () => {};
  const waits: OcrEngine = {
    version: "Slow",
    recognise: () =>
      new Promise((done) => {
        release = () => done([]);
      }),
  };
  try {
    await withHarness(
      async (h) => {
        const { call, fixture } = h;
        await writeFile(join(fixture.projectDir, "scan.pdf"), fixturePdf(""));
        const { handle } = await call("reader.open", { path: "scan.pdf" });
        await call("reader.scan.read", { handle, language: "eng", download: true });
        await ended(h, handle);
        assert.equal(lastOf(h).state, "failed");
        assert.match(lastOf(h).error ?? "", /checksum/);
        await mkdir(join(dirname(fixture.registry), "tools", "ocr"), { recursive: true });
        await writeFile(join(dirname(fixture.registry), "tools", "ocr", "eng.traineddata"), "x");
        await call("reader.scan.read", { handle, language: "eng" });
        while ((await call("reader.scan", { handle })).reading?.total === 0)
          await new Promise((resolve) => setTimeout(resolve, 5));
        await call("reader.scan.stop", { handle });
        release();
        assert.equal((await ended(h, handle)).read, undefined);
        assert.equal(lastOf(h).state, "cancelled");
      },
      { env: data.env, scanEngine: async () => waits },
    );
  } finally {
    await data.close();
  }
});

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import type { Reference } from "@kinquiria/core";
import { contentHash } from "@kinquiria/core/content-hash";
import { assetPath } from "@kinquiria/library";
import { pdfWithSigns } from "../../harness/dist/pdf-signs-test-support.js";
import { citeResolvers } from "./kq-cite.js";
import { createPrintedPages } from "./printed-pages.js";

type Passage = Reference & { type: "source-passage" };

test("a passage is cited with the page that the article prints, and its PDF is read once", async (t) => {
  const own = mkdtempSync(join(tmpdir(), "kq-pages-"));
  t.after(() => rmSync(own, { recursive: true, force: true }));
  const pdf = pdfWithSigns(
    [1, 211, 212, 213].map((page, at) => [at === 0 ? "A repository" : `${page}`]),
  );
  const assetId = contentHash(pdf);
  const file = assetPath(own, assetId);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, pdf);
  const folder = join(own, "cache");
  mkdirSync(folder);
  const passage = (page: number, source = "thesis:S-0001") =>
    ({
      id: "R-00000001",
      type: "source-passage",
      anchor: {
        target: { source },
        locator: {
          assetId,
          selectors: [
            {
              type: "FragmentSelector",
              conformsTo: "http://tools.ietf.org/rfc/rfc3778",
              value: `page=${page}&viewrect=1,1,9,9`,
            },
          ],
        },
      },
    }) as unknown as Passage;
  const pageOf = createPrintedPages({
    folder,
    target: (id) => {
      if (id !== "thesis") throw new Error("no such library");
      return { root: own };
    },
    pagesOf: () => "211–213",
  });
  assert.deepEqual(await Promise.all([2, 4, 1].map((page) => pageOf(passage(page)))), [
    "211",
    "213",
    null,
  ]);
  assert.equal(readdirSync(folder).length, 1);
  rmSync(file);
  assert.equal(await pageOf(passage(2)), "211", "from what was kept");
  assert.equal(await pageOf(passage(3)), "212", "all that was read near it is kept");

  const { cite } = citeResolvers(
    () =>
      ({
        keys: { "thesis:S-0001": { key: "ada2020" } },
        where: new Map([["thesis:S-0001", {}]]),
      }) as never,
    pageOf,
  );
  const said = async (page: number) => {
    const found = await cite?.(passage(page), "R-00000001");
    return found?.ok ? found.plain?.(undefined) : found?.reason;
  };
  assert.equal(await said(2), "\\cite[p.~211]{ada2020}");
  assert.equal(await said(1), "\\cite{ada2020}");
  rmSync(folder, { recursive: true });
  assert.equal(await pageOf(passage(3, "other:S-0001")), undefined);
  assert.equal(await said(3), "\\cite[p.~3]{ada2020}", "with nothing better, its place in the PDF");
});

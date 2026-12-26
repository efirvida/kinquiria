/** Stand-ins for the reading of scans: a program that finds the same lines on every page, and the data it asks for. */
import type { OcrEngine } from "@kinquiria/harness";
import { ASSET_MEDIA_TYPE, attachFullText, storeAsset } from "@kinquiria/library";
import { type FakeMode, serveArchive } from "./managed-tool-fake.js";
import { SCAN_OVERRIDE_ENV } from "./scan-text.js";

export { fixturePdf } from "./fixture.js";

const word = (text: string, x: number, y: number, size = 10) => ({
  text,
  x,
  y,
  width: text.length * size * 0.5,
  height: size * 0.74,
});
const line = (text: string, y: number, confidence = 0.95, size = 10) => {
  let x = 72;
  const words = text.split(" ").map((one) => {
    const placed = word(one, x, y, size);
    x += placed.width + size * 0.3;
    return placed;
  });
  return { ...word(text, 72, y, size), confidence, words };
};

export const scanEngine = (): (() => Promise<OcrEngine>) => async () => ({
  version: "A stand-in",
  recognise: async ({ pages }) =>
    pages.map((pageNum) => ({
      pageNum,
      width: 612,
      height: 792,
      textItems: [
        line("Creep of joints", 80, 0.97, 18),
        line("The joints were held for ten days", 120),
        line("at a steady load.", 133, 0.6),
      ],
    })),
});

export const serveScanData = (mode: FakeMode = "good") =>
  serveArchive({
    archive: Buffer.from("stands for the data of a language"),
    mode,
    envName: SCAN_OVERRIDE_ENV,
    name: "any.traineddata",
  });

/** Gives a source of a library a PDF. */
export async function attachPdfOf(root: string, sourceId: string, pdf: Buffer): Promise<void> {
  const stored = storeAsset(root, pdf);
  const attached = await attachFullText({
    root,
    sourceId,
    versionKind: "publication",
    acquired: { ...stored, mediaType: ASSET_MEDIA_TYPE.pdf },
    actor: { id: "app:test" },
    ts: "2026-10-25T10:00:00.000Z",
  });
  if (!attached.accepted) throw new Error(attached.problems.join("; "));
}

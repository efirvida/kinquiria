// Template for a new processor (LiteParse, MinerU, a vision model, a hosted API ...).
// Copy to adapters/<engine>.mjs, then `node run.mjs <engine>`; report.mjs picks the cache up by itself.
//
// Contract (see schema.mjs, validated on every run; a malformed result fails loudly):
//   - blocks:   in reading order; kind is one of title|abstract|heading|paragraph|table|figure|formula|caption|list_item|other;
//               page is 1-based (null if unknown); region is optional.
//   - regions:  { page, x, y, width, height } in PDF points, origin at the TOP-LEFT of the page's CropBox, y down.
//               A bottom-left engine converts with flipBottomLeft(box, cropHeight, { x: cropX0, y: cropY0 }).
//   - tables:   { page, rows, cols, cellTexts?, region? };  figures: { page, region? };  formulas: { page, text? }
//   - headings: { text, level?, page? }, text as printed (with its number: "2.1. Method").
//   - references (optional): [{ raw, doi? }]; leave it out when the engine does not read references.
//   - seconds:  wall time of this paper, or null when it was not measured (e.g. a stored output).
//   - optional `has(sourceId)`: return false to skip papers the adapter has no output for.
import { readFileSync } from "node:fs";

export default {
  id: "template",
  version: "0.0.0",
  async run(pdfPath, sourceId, _options) {
    const t0 = performance.now();
    const bytes = readFileSync(pdfPath);
    void bytes; // call the processor here
    return {
      engine: "template", engineVersion: "0.0.0", sourceId,
      seconds: (performance.now() - t0) / 1000,
      pages: 1,
      blocks: [], tables: [], figures: [], formulas: [], headings: [],
    };
  },
};

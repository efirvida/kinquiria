// node export-pdfs.mjs LIB_ROOT OUT_DIR
// Writes the original application/pdf asset of each source (newest version that has one) as OUT_DIR/S-xxxx.pdf.
// Read-only on the library: use a COPY of a test library, never a real one.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ASSET_MEDIA_TYPE, loadCatalogState, readAsset } from "../../packages/library/dist/index.js";

const [root, out] = process.argv.slice(2);
if (!root || !out) { console.error("usage: node export-pdfs.mjs LIB_ROOT OUT_DIR"); process.exit(2); }
const { state } = loadCatalogState(root);
mkdirSync(out, { recursive: true });
let written = 0;
for (const source of state.sources.map((s) => s.id).sort()) {
  const versions = state.versions.filter((v) => v.sourceId === source).map((v) => v.id).sort().reverse();
  const pdf = versions.map((vid) => state.assets.find((a) => a.sourceVersionId === vid && a.mediaType === ASSET_MEDIA_TYPE.pdf && a.derivedFrom === undefined)).find(Boolean);
  if (!pdf) continue;
  writeFileSync(join(out, `${source}.pdf`), readAsset(root, pdf.byteHash));
  written += 1;
}
console.log(`${written} PDFs of ${state.sources.length} sources written to ${out}`);

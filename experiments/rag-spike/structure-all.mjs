// Runs the app's GROBID path (structure-tool) over every source with a PDF in a COPY of the test library.
import { extractStructure } from "../../packages/harness/dist/structure-tool.js";
import { loadCatalogState, ASSET_MEDIA_TYPE } from "../../packages/library/dist/index.js";
const workspace = process.argv[2];
const libraryRoot = process.argv[3];
const { state } = loadCatalogState(`${workspace}/${libraryRoot}`);
const ids = [...new Set(state.assets.filter((a) => a.mediaType === ASSET_MEDIA_TYPE.pdf)
  .map((a) => state.versions.find((v) => v.id === a.sourceVersionId)?.sourceId).filter(Boolean))].sort();
console.log(`${ids.length} sources with a PDF`);
for (const sourceId of ids) {
  const t = performance.now();
  try {
    const r = await extractStructure({ workspace, libraryRoot, sourceId });
    console.log(sourceId, r.status, JSON.stringify(r.blocks), `${((performance.now() - t) / 1000).toFixed(1)}s`, r.problems.join("; "));
  } catch (e) { console.log(sourceId, "error", e.message); }
}

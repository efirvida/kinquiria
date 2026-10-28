import { loadCatalogState, readAsset, extractTextAsync } from "../../packages/library/dist/index.js";
const root = process.argv[2];
const { state } = loadCatalogState(root);
for (const s of state.sources.sort((a, b) => (a.id < b.id ? -1 : 1))) {
  const vs = state.versions.filter((v) => v.sourceId === s.id);
  const title = vs.map((v) => v.title).find(Boolean) ?? "";
  const abs = (vs.map((v) => v.abstract).find(Boolean) ?? "").slice(0, 260).replace(/\s+/g, " ");
  const tei = state.assets.find((a) => a.mediaType.includes("tei") && vs.some((v) => v.id === a.sourceVersionId));
  let t = "";
  if (!title && tei) { const x = await extractTextAsync(tei.mediaType, readAsset(root, tei.byteHash)); t = x.blocks?.find((b) => b.kind === "title")?.text ?? ""; }
  console.log(`${s.id} | ${title || t} | ${abs}`);
}

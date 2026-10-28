// lowfi-pdfjs-only: the lowfi provider with liteparse made unloadable, i.e. what a platform without the native addon gets
// (`degraded: ["tables", "regions"]`). See lowfi.mjs.
import { join } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { makeLowfi } from "./lowfi.mjs";

const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "packages", "harness", "dist");
const { LowFidelityProvider } = await import(join(dist, "index.js"));

export default makeLowfi("lowfi-pdfjs-only", new LowFidelityProvider({ liteparse: async () => undefined }));

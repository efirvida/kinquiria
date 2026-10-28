// The composite over the pure JS/WASM engines only (pdfjs, pdf-oxide): see ../fusion-rules.pure.json and ./ensemble.mjs.
import { makeEnsemble } from "./ensemble.mjs";

export default makeEnsemble("ensemble-pure", "fusion-rules.pure.json");

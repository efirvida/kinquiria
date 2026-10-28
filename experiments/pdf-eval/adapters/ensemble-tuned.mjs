// ensemble-tuned: see ../fusion-rules.tuned.json and ./ensemble.mjs (reads caches only).
import { makeEnsemble } from "./ensemble.mjs";

export default makeEnsemble("ensemble-tuned", "fusion-rules.tuned.json");

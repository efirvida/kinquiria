#!/usr/bin/env node
/**
 * Puts the embedding model of the retrieval index on this machine — only when asked to.
 *
 *   node scripts/provision-embeddings.mjs                    prints what it would download and exits; no network
 *   node scripts/provision-embeddings.mjs --allow-download   downloads it (running this with the flag is the consent)
 *   node scripts/provision-embeddings.mjs --module <dir>     use @huggingface/transformers installed under <dir>/node_modules
 *
 * Destination: <app home>/models/embeddings, where the data folder is KINQUIRIA_DATA_HOME, KINQUIRIA_HOME or ~/.kinquiria. To remove
 * the model, delete that directory. See docs/research/retrieval-index.md.
 */
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const MODEL = "Xenova/multilingual-e5-small";
const LICENCE = "MIT";
const DIMENSION = 384;
const APPROX_SIZE = "~118 MB (quantized q8)";
const SOURCE = `https://huggingface.co/${MODEL}`;

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
};

const { appDataHome } = await import(pathToFileURL(resolve(import.meta.dirname, "../packages/harness/dist/index.js")).href);
const home = appDataHome();
const destination = join(home, "models", "embeddings");

if (flag("--help") || flag("-h")) {
  console.log(
    "usage: node scripts/provision-embeddings.mjs [--allow-download] [--module <dir with node_modules/@huggingface/transformers>]",
  );
  process.exit(0);
}

if (!flag("--allow-download")) {
  console.log(`Nothing was downloaded. This would download:
  model:       ${MODEL}
  licence:     ${LICENCE}
  size:        ${APPROX_SIZE}
  from:        ${SOURCE}
  destination: ${destination}
Run again with --allow-download to do it. To remove the model later, delete ${destination}.`);
  process.exit(0);
}

/** The entry file of the package installed under `<dir>/node_modules`, read from its package.json. */
function entryOf(dir) {
  const root = join(dir, "node_modules", "@huggingface", "transformers");
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const dot = manifest.exports?.["."] ?? manifest.exports;
  const pick = (value) =>
    typeof value === "string"
      ? value
      : value === undefined || value === null
        ? undefined
        : (pick(value.node) ?? pick(value.import) ?? pick(value.default));
  return join(root, pick(dot) ?? manifest.module ?? manifest.main);
}

async function loadTransformers() {
  const where = option("--module");
  try {
    if (where === undefined) return await import("@huggingface/transformers");
    return await import(pathToFileURL(entryOf(resolve(where))).href);
  } catch (error) {
    console.error(`@huggingface/transformers could not be loaded: ${error?.message ?? error}

Install it into a temporary directory, then point this script at that directory:
  tmp=$(mktemp -d) && npm install --prefix "$tmp" @huggingface/transformers
  node scripts/provision-embeddings.mjs --allow-download --module "$tmp"
Nothing was downloaded.`);
    process.exit(1);
  }
}

const transformers = await loadTransformers();
mkdirSync(destination, { recursive: true });
transformers.env.cacheDir = destination;
transformers.env.allowLocalModels = true;
transformers.env.allowRemoteModels = true;

console.log(`Downloading ${MODEL} (${APPROX_SIZE}) into ${destination} ...`);
await transformers.pipeline("feature-extraction", MODEL, { dtype: "q8" });

// Verify from the files alone: no network, as the app will read it.
transformers.env.allowRemoteModels = false;
const extract = await transformers.pipeline("feature-extraction", MODEL, {
  dtype: "q8",
  local_files_only: true,
});
const out = await extract(["query: finite volume schemes for conservation laws"], {
  pooling: "mean",
  normalize: true,
});
const width = out.dims[out.dims.length - 1];
if (width !== DIMENSION) {
  console.error(`The model embeds to ${width} dimensions, expected ${DIMENSION}. It was left in place; remove ${destination} if unwanted.`);
  process.exit(1);
}

const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else files.push(path);
  }
};
walk(join(destination, MODEL));
const bytes = files.reduce((sum, path) => sum + statSync(path).size, 0);

writeFileSync(
  join(destination, MODEL, "MODEL.json"),
  `${JSON.stringify(
    {
      model: MODEL,
      licence: LICENCE,
      dtype: "q8",
      dimension: DIMENSION,
      source: SOURCE,
      bytes,
      provisionedAt: new Date().toISOString(),
    },
    null,
    2,
  )}\n`,
);
console.log(`Done: ${MODEL} loads and embeds to ${width} dimensions (${(bytes / 1e6).toFixed(0)} MB) in ${destination}.`);

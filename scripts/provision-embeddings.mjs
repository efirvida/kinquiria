#!/usr/bin/env node
/**
 * Puts the model that the search by meaning uses on this machine — only when asked to.
 *
 *   node scripts/provision-embeddings.mjs                    prints what it would download and exits; no network
 *   node scripts/provision-embeddings.mjs --allow-download   downloads it (running this with the flag is the consent)
 *   node scripts/provision-embeddings.mjs --module <file>    the entry file of a @huggingface/transformers that is elsewhere
 *
 * It does what the application does (`provisionEmbeddingModel`). See ADR-0018.
 */
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const { DEFAULT_EMBEDDING_MODEL, embeddingModel, embeddingModelDirectory, provisionEmbeddingModel } =
  await import(pathToFileURL(resolve(import.meta.dirname, "../packages/harness/dist/index.js")).href);
const args = process.argv.slice(2);
const module = args.includes("--module") ? args[args.indexOf("--module") + 1] : undefined;
const { id, licence, bytes } = embeddingModel(DEFAULT_EMBEDDING_MODEL);
const directory = embeddingModelDirectory();
const about = `  model:       ${id}
  licence:     ${licence}
  size:        about ${Math.round(bytes / 1e6)} MB
  from:        https://huggingface.co/${id}
  destination: ${directory}`;

if (!args.includes("--allow-download")) {
  console.log(`Nothing was downloaded. This would download:
${about}
Run again with --allow-download to do it. To remove the model later, delete ${directory}.`);
  process.exit(0);
}
console.log(`Downloading:\n${about}`);
const report = await provisionEmbeddingModel({
  allowDownload: true,
  ...(module === undefined ? {} : { load: () => import(pathToFileURL(resolve(module)).href) }),
});
console.log(`Done: it loads and gives ${report.dimension} numbers a text (${Math.round(report.bytes / 1e6)} MB).`);

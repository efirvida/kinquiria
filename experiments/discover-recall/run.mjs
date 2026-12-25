/** `node run.mjs <review> <folder outside the repository> [everything|title_and_abstract]`: the searches as the application asks them, kept as answered. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import * as d from "../../packages/discovery/dist/index.js";
const [, , id, dir, within = "everything"] = process.argv;
const { reviews, limit } = JSON.parse(readFileSync("reviews.json", "utf8"));
const review = reviews.find((r) => r.id === id);
mkdirSync(dir, { recursive: true });
const connectors = [d.openalex({ within }), d.crossref(), d.pubmed(), d.arxiv(), d.semanticScholar()];
const runs = [];
const started = Date.now();
for (const text of review.queries) {
  const from = Date.now();
  const run = await d.runDiscovery({ query: d.parseQuery(text), connectors, http: d.fetchHttp({ userAgent: "kinquiria research harness", timeoutMs: 60_000 }), options: { limit, yearTo: review.yearTo } });
  runs.push({ ...run, ms: Date.now() - from });
  console.log(id, runs.length, run.coverage.map((c) => `${c.provider}:${c.status}:${c.returned}/${c.total ?? "?"}`).join(" "));
}
writeFileSync(`${dir}/${id}.json.gz`, gzipSync(JSON.stringify({ id, within, ms: Date.now() - started, runs })));

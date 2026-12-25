/** `node score.mjs <folder with the answers> <report.json>`: what the searches found, read as the application reads it.  */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ingest } from "../../packages/library/dist/index.js";
import { score } from "./match.mjs";
const dir = process.argv[2];
for (const line of readFileSync("FROZEN.sha256", "utf8").trim().split("\n")) {
  const [hash, path] = line.split("  ");
  if (createHash("sha256").update(readFileSync(path)).digest("hex") !== hash) throw new Error(`${path} changed after it was frozen`);
}
const formats = { arxiv: "provider-atom", pubmed: "provider-xml" };
const report = [];
for (const review of JSON.parse(readFileSync("reviews.json", "utf8")).reviews) {
  const path = `${dir}/${review.id}.json.gz`;
  if (!existsSync(path)) continue;
  const bytes = readFileSync(path);
  const { ms, runs } = JSON.parse(gunzipSync(bytes));
  const found = [];
  const problems = new Set();
  const asked = {};
  for (const run of runs) {
    for (const c of run.coverage) {
      const a = (asked[c.provider] ??= { requests: 0, statuses: {}, total: 0 });
      a.requests += c.requests.length;
      a.statuses[c.status] = (a.statuses[c.status] ?? 0) + 1;
      a.total += c.total ?? 0;
    }
    for (const provider of new Set(run.payloads.map((p) => p.provider))) {
      const records = [];
      for (const p of run.payloads.filter((p) => p.provider === provider)) {
        const text = p.text.trimStart();
        const format = text.startsWith("{") || text.startsWith("[") ? "provider-json" : (formats[provider] ?? "provider-xml");
        const result = ingest(format, p.text, { provider });
        for (const e of result.entries) records.push({ doi: e.fields.doi, openalex: e.fields.openalex, title: e.fields.title });
        for (const said of result.problems) problems.add(`${provider}: ${said}`);
      }
      found.push({ provider, records });
    }
  }
  const studies = JSON.parse(readFileSync(`data/${review.id}.included.json`, "utf8"));
  report.push({ id: review.id, date: runs[0].startedAt, ms, answers: createHash("sha256").update(bytes).digest("hex"), asked, problems: [...problems].slice(0, 5), ...score(studies, found) });
}
writeFileSync(process.argv[3], `${JSON.stringify(report, null, 1)}\n`);
for (const { missed, ...r } of report) console.log(JSON.stringify(r), "missed", missed.length);

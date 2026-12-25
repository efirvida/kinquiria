/** `node freeze.mjs <folder with the *_ids.csv of SYNERGY+>`: the included studies, with the title and the DOI OpenAlex gives. Once. */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const dir = process.argv[2];
const { reviews } = JSON.parse(readFileSync("reviews.json", "utf8"));
const hashes = [];
const sha = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
for (const { id } of reviews) {
  const out = `data/${id}.included.json`;
  if (existsSync(out)) throw new Error(`${out} exists: a frozen set is never written again`);
  const [head, ...lines] = readFileSync(`${dir}/${id}.csv`, "utf8").trim().split(/\r?\n/);
  const at = Object.fromEntries(head.split(",").map((name, i) => [name, i]));
  const rows = lines.map((l) => l.split(",")).filter((c) => /^1/.test(c[at.label_included]));
  const studies = rows.map((c) => ({ doi: c[at.doi] || undefined, openalex: c[at.openalex_id] || undefined }));
  for (const field of ["openalex", "doi"]) {
    const wanted = studies.filter((s) => s[field] && !s.title);
    for (let i = 0; i < wanted.length; i += 50) {
      const part = wanted.slice(i, i + 50);
      const clean = (v) => (field === "doi" ? v.replace("https://doi.org/", "").toLowerCase() : /W\d+/.exec(v)[0]);
      const url = new URL("https://api.openalex.org/works");
      url.searchParams.set("filter", `${field}:${part.map((s) => clean(s[field])).filter((v) => !/[,|]/.test(v)).join("|")}`);
      url.searchParams.set("per-page", "100");
      url.searchParams.set("select", "id,doi,title,publication_year");
      const answer = await fetch(url);
      if (!answer.ok) throw new Error(`${id}: HTTP ${answer.status}`);
      for (const w of (await answer.json()).results)
        for (const s of part) if (clean(s[field]) === clean((field === "doi" ? w.doi : w.id) ?? "W0")) Object.assign(s, { doi: s.doi ?? w.doi ?? undefined, openalex: w.id, title: w.title ?? undefined, year: w.publication_year });
    }
  }
  writeFileSync(out, `${JSON.stringify(studies, null, 1)}\n`);
  hashes.push(`${sha(out)}  ${out}`);
  console.log(id, studies.length, "with a title", studies.filter((s) => s.title).length);
}
hashes.push(`${sha("reviews.json")}  reviews.json`);
writeFileSync("FROZEN.sha256", `${hashes.join("\n")}\n`);

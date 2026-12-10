// node diag.mjs : where the constant few ms of candidate B on small pages comes from (filter only / pass-through proxy / B)
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { serve } from "./serve.mjs";
const here = fileURLToPath(new URL(".", import.meta.url));
const { chromium } = createRequire(join(here, "../../tests/ui/package.json"))("@playwright/test");
const srv = await serve(); const b = await chromium.launch(); const pg = await b.newPage();
await pg.goto(`http://127.0.0.1:${srv.port}/harness.html`); await pg.waitForFunction(() => window.ready);
await pg.evaluate(() => { window.diagOnly = true; });
const th = { fg: "#e5e7e9", bg: "#1b1f22" };
for (const [name, url, scale] of [["text @3", "/fixtures/text.pdf", 3], ["paper @3", "/fixtures/paper.pdf", 3], ["dense p5 @1.5", "/fixtures/dense.pdf", 1.5]]) {
  const r = await pg.evaluate((a) => window.run(a), { url, pageNo: name.startsWith("dense") ? 5 : 1, scale, th, reps: 15, shots: false });
  console.log(name, Object.fromEntries(Object.entries(r.times).map(([k, v]) => [k, v.warmMedian])));
}
await b.close(); srv.close();

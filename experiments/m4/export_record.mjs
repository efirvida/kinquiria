// Exports a ledger for the M4 reuse test. Usage: node export_record.mjs <ledgerRoot> <round>
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const { FileLedger, buildHandoff, renderHandoffMarkdown } = await import(join(here, "../../packages/ledger/dist/index.js"));
const [root, round] = process.argv.slice(2);
if (!root || !round) throw new Error("usage: export_record.mjs <ledgerRoot> <round>");
const out = join(here, "private", `record-${round}`);
rmSync(out, { recursive: true, force: true });
const exported = await new FileLedger(root).exportReadable(out);
// The handoff is built from the exported copy, as a receiver would.
const handoff = renderHandoffMarkdown(await buildHandoff(new FileLedger(out)));
writeFileSync(join(out, "handoff.md"), handoff);
console.log(JSON.stringify({ out, ...exported }));

// Builds the self-contained packet for the human reuse test (#58, round H).
// Usage: node build_packet.mjs <ledgerRoot> <outDir>
// The packet holds two exported copies of the record (one with a planted edit),
// the `research` CLI with its workspace packages, and the instructions. It never
// contains expectations or earlier rounds' answers.
import { chmodSync, cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const repo = join(here, "../..", "..");
const [root, out] = process.argv.slice(2);
if (!root || !out) throw new Error("usage: build_packet.mjs <ledgerRoot> <outDir>");
if (existsSync(out)) throw new Error(`refusing to overwrite ${out}`);

const { FileLedger, buildHandoff, renderHandoffMarkdown } = await import(
  join(repo, "packages/ledger/dist/index.js")
);

async function exportRecord(target) {
  // Check evidence pointers are repo-relative (experiments/m4/round-c/...).
  const exported = await new FileLedger(root).exportReadable(target, { evidenceRoot: repo });
  if (exported.problems?.length) throw new Error(JSON.stringify(exported.problems));
  // The handoff is built from the exported copy, as a receiver would.
  const handoff = renderHandoffMarkdown(await buildHandoff(new FileLedger(target)));
  writeFileSync(join(target, "handoff.md"), handoff);
}

await exportRecord(join(out, "record"));

// The second copy: one admitted claim edited by hand after export. `check` must catch it.
await exportRecord(join(out, "record-received"));
const planted = join(out, "record-received/claims/C-0003.json");
const before = readFileSync(planted, "utf8");
const after = before.replace("acts only near the blade tip", "acts mainly near the blade tip");
if (after === before) throw new Error("planted edit did not apply");
writeFileSync(planted, after);

// The CLI and the workspace packages it loads: package.json and compiled code only.
for (const pkg of ["core", "ledger", "library", "writing", "cli"]) {
  const from = join(repo, "packages", pkg);
  const to = join(out, "tools/node_modules/@gentle-science", pkg);
  cpSync(join(from, "package.json"), join(to, "package.json"));
  cpSync(join(from, "dist"), join(to, "dist"), {
    recursive: true,
    filter: (src) => !/\.test\.|\.tsbuildinfo$|\.map$/.test(src),
  });
}
const wrapper = join(out, "research");
writeFileSync(
  wrapper,
  '#!/bin/sh\nexec node "$(dirname "$0")/tools/node_modules/@gentle-science/cli/dist/bin.js" "$@"\n',
);
chmodSync(wrapper, 0o755);

for (const file of ["README.md", "questions.md", "answers.md"])
  cpSync(join(here, "packet", file), join(out, file));
rmSync(join(out, "tools/node_modules/@gentle-science/cli/dist/.tsbuildinfo"), { force: true });
console.log(JSON.stringify({ out, planted: "record-received/claims/C-0003.json" }));

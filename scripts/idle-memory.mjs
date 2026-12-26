/**
 * The memory an application and every process it started hold, on Linux: `node scripts/idle-memory.mjs <pid> [seconds]`.
 *
 * It adds the proportional set size (PSS) of each process, which counts a page shared by three processes as a third in each,
 * so the sum is what the computer gives to the application. It reads it once a second and prints the median.
 */
import { readdirSync, readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const [root, seconds = "10"] = process.argv.slice(2);
if (root === undefined) throw new Error("usage: node scripts/idle-memory.mjs <pid> [seconds]");

function tree(pid) {
  const parents = new Map();
  for (const entry of readdirSync("/proc")) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      // After the name, which is in brackets and can hold spaces: the state, then the parent.
      const stat = readFileSync(`/proc/${entry}/stat`, "utf8");
      parents.set(entry, stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
    } catch {
      // It ended meanwhile.
    }
  }
  const found = [pid];
  for (const one of found)
    for (const [child, parent] of parents) if (parent === one) found.push(child);
  return found;
}

function kindOf(pid) {
  // Chromium joins the words of some of its processes with spaces.
  const words = readFileSync(`/proc/${pid}/cmdline`, "utf8").split(/[\0 ]/);
  const said = (name) => words.find((word) => word.startsWith(name))?.slice(name.length);
  const type = said("--type=") ?? "main";
  const sub = said("--utility-sub-type=");
  return sub === undefined ? type : `${type} ${sub}`;
}

const samples = [];
for (let at = 0; at < Number(seconds); at++) {
  const rows = tree(root).flatMap((pid) => {
    try {
      const pss = /^Pss:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/smaps_rollup`, "utf8"));
      return [{ kind: kindOf(pid), megabytes: Number(pss?.[1] ?? 0) / 1024 }];
    } catch {
      return [];
    }
  });
  samples.push({ rows, total: rows.reduce((sum, { megabytes }) => sum + megabytes, 0) });
  await sleep(1000);
}
samples.sort((a, b) => a.total - b.total);
const { rows, total } = samples[Math.floor(samples.length / 2)];
for (const { kind, megabytes } of rows.sort((a, b) => b.megabytes - a.megabytes))
  console.log(`${megabytes.toFixed(0).padStart(6)} MB  ${kind}`);
console.log(`${total.toFixed(0).padStart(6)} MB  in all, ${rows.length} processes`);

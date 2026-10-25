// Read selected local runtime usage metadata only; never opens credentials or provider bodies.
import { readFileSync, readdirSync } from "node:fs";
const base = "/src-e2e/experiments/orchestrator-e2e";
const cases = new Map();
const totals = {};
let observed = 0;
for (let i = 1; i <= 4; i++) {
  for (const line of readFileSync(`${base}/attempt-${i}.jsonl`, "utf8").trim().split("\n")) {
    const r = JSON.parse(line);
    if (!r.events) continue;
    const parent = r.parent ?? r.events.find(e => e.session)?.session;
    cases.set(parent, r.case);
    const out = totals[r.case] ??= { parentTokens: 0, nativeChildTokens: 0, nativeChildren: 0, observedEventTokens: 0 };
    out.parentTokens += r.events.filter(e => e.session === parent).reduce((n, e) => n + (e.tokens ?? 0), 0);
    out.observedEventTokens += r.tokens;
    observed += r.tokens;
  }
}
let unmatched = 0;
const replay = "/tmp/pi-subagents-uid-1000/async-subagent-results/completion-replay";
for (const file of readdirSync(replay).filter(f => f.endsWith(".json"))) {
  const row = JSON.parse(readFileSync(`${replay}/${file}`, "utf8"));
  const name = cases.get(row.sessionId);
  if (!name) { unmatched++; continue; }
  for (const r of row.completion?.results ?? []) {
    const u = r.usage ?? {};
    totals[name].nativeChildren++;
    totals[name].nativeChildTokens += (u.input ?? 0) + (u.output ?? 0) + (u.cacheRead ?? 0) + (u.cacheWrite ?? 0);
  }
}
for (const t of Object.values(totals)) t.accountedTokens = t.parentTokens + t.nativeChildTokens;
console.log(JSON.stringify({ totals, observedEventTokens: observed, accountedTokens: Object.values(totals).reduce((n, t) => n + t.accountedTokens, 0), unmatchedNativeRuns: unmatched, limitations: ["Code subprocess usage was discarded by code_delegate and is not recoverable here.", "Native completion metadata may omit unfinished/unretained runs; observed event tokens remain a separate lower bound."] }));

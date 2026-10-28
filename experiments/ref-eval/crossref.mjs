// Crossref lookup of one reference string: polite (1 request per second, named user agent), every 200
// response cached on disk (resume-safe), and the acceptance rules as pure functions.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { jaccard, windowJaccard, words, years } from "./refs.mjs";

export const USER_AGENT = "gentle-science research harness";
export const MAX_ENTRY_CHARS = 400;

export const cacheKey = (entry) => createHash("sha1").update(entry).digest("hex");

export function queryUrl(entry) {
  const q = encodeURIComponent(entry.slice(0, MAX_ENTRY_CHARS));
  return `https://api.crossref.org/works?query.bibliographic=${q}&rows=1&select=DOI,title,issued,author`;
}

/** The query string for an entry: the label (`[12]`, `12.`) is not part of the reference. */
export const entryQuery = (text) => text.replace(/^\s*(?:\[\d+\]|\d+\.)\s*/, "").trim();

/**
 * Acceptance of the top hit. Two title rules are computed so the choice can be audited:
 * `window` (primary): token Jaccard of the returned title against the best window of the entry words, >= 0.6;
 * `whole` (literal reading of the brief): Jaccard of title words against all entry words, >= 0.6.
 * Both require >= 3 title words and, when both years exist, agreement within one year (online-first vs print).
 */
export function judge(entry, item) {
  const title = item?.title?.[0];
  const doi = item?.DOI?.toLowerCase();
  if (!title || !doi) return { accepted: false, window: false, whole: false, reason: "no title/DOI in the response" };
  const tw = words(title);
  const ew = words(entry);
  const win = tw.length >= 3 ? windowJaccard(tw, ew) : 0;
  const whole = tw.length >= 3 ? jaccard(tw, ew) : 0;
  const ys = years(entry);
  const hitYear = item.issued?.["date-parts"]?.[0]?.[0];
  const yearOk = !hitYear || ys.length === 0 || ys.some((y) => Math.abs(y - hitYear) <= 1);
  return {
    accepted: win >= 0.6 && yearOk,
    window: win >= 0.6 && yearOk,
    whole: whole >= 0.6 && yearOk,
    windowScore: +win.toFixed(3),
    wholeScore: +whole.toFixed(3),
    yearOk,
    doi,
    title,
    ...(hitYear ? { year: hitYear } : {}),
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * A resolver with its own pacing. `fetchImpl` is injectable for tests.
 * Returns { item|null, cached, requests, failed? } ; 200 answers (even with no items) are cached.
 */
export function makeResolver({ cacheDir, fetchImpl = fetch, minGapMs = 1000, retries = 2, log = () => {} }) {
  mkdirSync(cacheDir, { recursive: true });
  let last = 0;
  const stats = { requests: 0, cacheHits: 0, failures: [] };
  return {
    stats,
    async lookup(entry) {
      const file = join(cacheDir, `${cacheKey(entry.slice(0, MAX_ENTRY_CHARS))}.json`);
      if (existsSync(file)) {
        stats.cacheHits++;
        const saved = JSON.parse(readFileSync(file, "utf8"));
        return { item: saved.item, cached: true, at: saved.at };
      }
      for (let attempt = 0; attempt <= retries; attempt++) {
        const wait = last + minGapMs - Date.now();
        if (wait > 0) await sleep(wait);
        last = Date.now();
        stats.requests++;
        try {
          const res = await fetchImpl(queryUrl(entry), { headers: { "user-agent": USER_AGENT, accept: "application/json" } });
          if (res.status === 429 || res.status >= 500) {
            log(`HTTP ${res.status}, retry ${attempt + 1}`);
            await sleep(minGapMs * 5 * (attempt + 1));
            continue;
          }
          if (res.status !== 200) {
            stats.failures.push({ entry: entry.slice(0, 80), status: res.status });
            return { item: null, cached: false, failed: `HTTP ${res.status}` };
          }
          const json = await res.json();
          const item = json?.message?.items?.[0] ?? null;
          const at = new Date().toISOString();
          writeFileSync(file, JSON.stringify({ entry: entry.slice(0, MAX_ENTRY_CHARS), item, at }));
          return { item, cached: false, at };
        } catch (e) {
          log(`fetch error ${e.message}, retry ${attempt + 1}`);
          await sleep(minGapMs * 2);
        }
      }
      stats.failures.push({ entry: entry.slice(0, 80), status: "exhausted retries" });
      return { item: null, cached: false, failed: "exhausted retries" };
    },
  };
}

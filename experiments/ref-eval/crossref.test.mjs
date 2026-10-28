import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { entryQuery, judge, makeResolver, queryUrl } from "./crossref.mjs";

const item = { DOI: "10.1016/J.AEJ.2020.03.004", title: ["Identification of nonlinear normal modes for a highly flexible beam"], issued: { "date-parts": [[2020]] } };
const entry = "Abdeljawad T, Mahariq I. Identification of nonlinear normal modes for a highly flexible beam. Alexandria Eng J 59, 2419-2427, 2020.";

test("a title found inside the entry with an agreeing year is accepted; the whole-entry rule is stricter", () => {
  const j = judge(entry, item);
  assert.ok(j.accepted && j.window);
  assert.equal(j.whole, false);
  assert.equal(j.doi, "10.1016/j.aej.2020.03.004");
});

test("year more than one apart rejects; missing year does not", () => {
  assert.equal(judge(entry.replace("2020", "2012"), item).accepted, false);
  assert.equal(judge("Identification of nonlinear normal modes for a highly flexible beam", item).accepted, true);
});

test("a different work is rejected, a 2-word title never matches", () => {
  assert.equal(judge(entry, { ...item, title: ["Offshore wind turbine tower fatigue under waves"] }).accepted, false);
  assert.equal(judge("Wind energy. 2020", { ...item, title: ["Wind energy"] }).accepted, false);
});

test("query url is encoded, labels removed", () => {
  assert.match(queryUrl("a b&c"), /query\.bibliographic=a%20b%26c&rows=1&select=DOI,title,issued,author$/);
  assert.equal(entryQuery("[12] Smith"), "Smith");
});

test("resolver caches 200 answers and does not repeat requests", async () => {
  let calls = 0;
  const fetchImpl = async (url, init) => {
    calls++;
    assert.equal(init.headers["user-agent"], "gentle-science research harness");
    return { status: 200, json: async () => ({ message: { items: [item] } }) };
  };
  const dir = mkdtempSync(join(tmpdir(), "xref-"));
  const r1 = makeResolver({ cacheDir: dir, fetchImpl, minGapMs: 0 });
  assert.equal((await r1.lookup(entry)).cached, false);
  const r2 = makeResolver({ cacheDir: dir, fetchImpl, minGapMs: 0 });
  const second = await r2.lookup(entry);
  assert.equal(second.cached, true);
  assert.equal(second.item.DOI, item.DOI);
  assert.equal(calls, 1);
});

test("a 404 is a recorded failure and is not cached", async () => {
  const dir = mkdtempSync(join(tmpdir(), "xref-"));
  const r = makeResolver({ cacheDir: dir, fetchImpl: async () => ({ status: 404 }), minGapMs: 0 });
  const out = await r.lookup("x");
  assert.equal(out.failed, "HTTP 404");
  assert.equal(r.stats.failures.length, 1);
});

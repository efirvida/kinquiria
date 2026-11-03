import assert from "node:assert/strict";
import { test } from "node:test";
import {
  declinedBecause,
  identification,
  importingLine,
  progressLine,
  when,
  whoIs,
} from "../src/renderer/views/library/outcomes.ts";

test("the progress line names the file the server is on, else the next unread file", () => {
  assert.equal(
    progressLine("running", { done: 17, total: 52, current: { index: 18, path: "papers/a.pdf" } }),
    "File 18 of 52",
  );
  assert.equal(progressLine("running", { done: 17, total: 52 }), "File 18 of 52");
  assert.equal(progressLine("queued", undefined), "Waiting to start");
  assert.equal(progressLine("done", { done: 52, total: 52 }), "52 of 52 files read");
});

test("the status bar line comes from the task row alone: its folder and its current file", () => {
  const progress = { done: 17, total: 52, current: { index: 18, path: "smith2019.pdf" } };
  assert.equal(importingLine("papers/", "running", progress), "Importing papers/ · file 18 of 52");
  assert.equal(importingLine("papers", "running", progress), "Importing papers/ · file 18 of 52");
  assert.equal(
    importingLine("papers", "done", { done: 52, total: 52 }),
    "Imported papers/ · 52 of 52 files read",
  );
});

test("a typed value is a DOI when it looks like one, and a title otherwise", () => {
  assert.deepEqual(identification(" 10.1016/j.ijfatigue.2021.106123 "), {
    doi: "10.1016/j.ijfatigue.2021.106123",
  });
  assert.deepEqual(identification("doi:10.1234/abcd"), { doi: "doi:10.1234/abcd" });
  assert.deepEqual(identification("https://doi.org/10.1234/abcd"), {
    doi: "https://doi.org/10.1234/abcd",
  });
  // A malformed DOI is still sent as a DOI, so that the server refuses it with its reason.
  assert.deepEqual(identification("10.12"), { doi: "10.12" });
  assert.deepEqual(identification("Fatigue of bonded joints"), {
    title: "Fatigue of bonded joints",
  });
});

test("a refused decision says why in the server's words; a recorded one says nothing", () => {
  assert.equal(declinedBecause({ accepted: true, problems: [], actionId: "A-1" }), undefined);
  assert.equal(
    declinedBecause({ accepted: false, problems: ['"10.12" is not a valid DOI', "second reason"] }),
    '"10.12" is not a valid DOI second reason',
  );
});

test("the person at this workbench is called you, anyone else by name; a time reads as the mockups write it", () => {
  assert.equal(whoIs("app:workbench"), "you");
  assert.equal(whoIs("Ada Lovelace"), "Ada Lovelace");
  assert.match(when("2026-10-31T11:04:00Z"), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  assert.equal(when("not a time"), "not a time");
});

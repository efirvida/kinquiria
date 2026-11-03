import assert from "node:assert/strict";
import { test } from "node:test";
import { alreadyTyped, declinedBecause, when } from "../src/renderer/views/library/outcomes.ts";

const TS = "2026-10-31T11:04:00.000Z";

test("the server's refusal of a second typed value is shown in the mockup's words", () => {
  const server = `already decided: app:workbench typed this on ${TS}. It cannot be typed again.`;
  assert.equal(
    declinedBecause({ accepted: false, problems: [server] }),
    `Already decided: you typed this on ${when(TS)}. It cannot be typed again.`,
  );
  assert.equal(
    declinedBecause({
      accepted: false,
      problems: [`already decided: person:ada typed this on ${TS}. It cannot be typed again.`],
    }),
    `Already decided: person:ada typed this on ${when(TS)}. It cannot be typed again.`,
  );
});

test("the early client guard says the same sentence as the server's refusal", () => {
  assert.equal(
    alreadyTyped("app:workbench", TS),
    declinedBecause({
      accepted: false,
      problems: [`already decided: app:workbench typed this on ${TS}. It cannot be typed again.`],
    }),
  );
});

test("any other refusal, such as a malformed DOI, is the server's sentence as it is", () => {
  const problem = "“10.12” is not a valid DOI; a DOI looks like 10.1234/abcd";
  assert.equal(declinedBecause({ accepted: false, problems: [problem] }), problem);
});

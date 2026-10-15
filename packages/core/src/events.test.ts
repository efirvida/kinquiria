import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { ALL_ENTITY_KINDS } from "./entities.js";
import type { LedgerEvent } from "./events.js";
import { EVENT_SCHEMA_VERSION, validateEvent } from "./events.js";

function validEvent(overrides: Partial<LedgerEvent> = {}): unknown {
  return {
    schemaVersion: EVENT_SCHEMA_VERSION,
    id: "ev-0001",
    ts: "2026-09-22T12:04:11Z",
    type: "derivation",
    activity: {
      kind: "extraction",
      instrument: "evidence.extract_claims@1.2.0",
      capabilityVersion: "1.2.0",
    },
    used: [{ kind: "asset", id: "sha256:9f2c" }],
    generated: [{ kind: "claim", id: "C-004" }],
    agent: { id: "worker-3", model: "provider/model", session: "ses-77" },
    outcome: "success",
    note: "Locators: p.4 §3.2, Figure 2b",
    ...overrides,
  };
}

describe("validateEvent", () => {
  it("accepts a well-formed derivation", () => {
    assert.deepEqual(validateEvent(validEvent()), []);
  });

  it("rejects a non-object", () => {
    assert.equal(validateEvent("nope").length, 1);
    assert.equal(validateEvent(null).length, 1);
  });

  it("rejects an unsupported schema version rather than guessing", () => {
    const problems = validateEvent(validEvent({ schemaVersion: 99 }));
    assert.equal(problems.length, 1);
    assert.equal(problems[0]?.path, "$.schemaVersion");
  });

  it("rejects an unparseable timestamp", () => {
    const problems = validateEvent(validEvent({ ts: "yesterday" }));
    assert.equal(problems[0]?.path, "$.ts");
  });

  it("rejects an unknown entity kind", () => {
    const problems = validateEvent(
      validEvent({ generated: [{ kind: "hypothesis" as never, id: "H-1" }] }),
    );
    assert.equal(problems.length, 1);
    assert.equal(problems[0]?.path, "$.generated[0].kind");
  });

  it("rejects a derivation that neither consumes nor produces anything", () => {
    const problems = validateEvent(validEvent({ used: [], generated: [] }));
    assert.equal(problems.length, 1);
    assert.equal(problems[0]?.path, "$.used");
  });

  it("accepts a partially-valid event but reports every problem, not just the first", () => {
    const problems = validateEvent(
      validEvent({
        id: "",
        outcome: "maybe" as never,
        activity: { kind: "telepathy" as never, instrument: "", capabilityVersion: "" },
      }),
    );
    const paths = problems.map((p) => p.path).sort();
    assert.deepEqual(paths, [
      "$.activity.capabilityVersion",
      "$.activity.instrument",
      "$.activity.kind",
      "$.id",
      "$.outcome",
    ]);
  });

  it("treats env as optional but shape-checked when present", () => {
    assert.deepEqual(validateEvent(validEvent({ env: { digest: "sha256:abc" } })), []);
    const problems = validateEvent(validEvent({ env: { digest: "" } as never }));
    assert.equal(problems[0]?.path, "$.env.digest");
  });

  it("accepts a blocked outcome: a recorded failure is a first-class result", () => {
    assert.deepEqual(validateEvent(validEvent({ outcome: "blocked" })), []);
  });

  it("accepts a verification event that generates a check entity", () => {
    const event = validEvent({
      type: "verification",
      activity: {
        kind: "verification",
        instrument: "evidence.verify_locator@0.1.0",
        capabilityVersion: "0.1.0",
      },
      used: [{ kind: "evidence-link", id: "E-004" }],
      generated: [{ kind: "check", id: "K-0001" }],
    });
    assert.deepEqual(validateEvent(event), []);
  });
});

describe("JSON schemas", () => {
  function readSchema(name: string): Record<string, unknown> {
    return JSON.parse(readFileSync(new URL(`../schemas/${name}`, import.meta.url), "utf8"));
  }

  it("list exactly the entity kinds the TypeScript contract declares", () => {
    const event = readSchema("event.schema.json") as { $defs: { entityKind: { enum: string[] } } };
    const capability = readSchema("capability.schema.json") as {
      $defs: { entityKindArray: { items: { enum: string[] } } };
    };
    const expected = [...ALL_ENTITY_KINDS].sort();
    assert.deepEqual([...event.$defs.entityKind.enum].sort(), expected);
    assert.deepEqual([...capability.$defs.entityKindArray.items.enum].sort(), expected);
  });
});

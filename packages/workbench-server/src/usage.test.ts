import assert from "node:assert/strict";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { DriverEvent, PiDriver } from "@kinquiria/driver";
import type { AgentOptions } from "./agent-setup.js";
import { createUsage } from "./usage.js";

const root = mkdtempSync(join(tmpdir(), "wb-usage-"));
after(() => rmSync(root, { recursive: true, force: true }));
let n = 0;
const setup = (at = "2026-12-24T12:00:00") => {
  const dir = join(root, String(++n), "usage");
  const clock = { at: new Date(at) };
  return { dir, clock, usage: createUsage({ dir, now: () => clock.at }) };
};

test("usage: nothing used is no row, and never a zero", () => {
  const { usage } = setup();
  usage.spent("reading", { tokens: 0 });
  assert.deepEqual(usage.month(), { from: "2026-12-01", to: "2026-12-24", rows: [] });
});

test("usage: sums by kind of work, and says how much has no known price", () => {
  const { dir, usage } = setup();
  usage.spent("reading", { tokens: 100, cost: 0.5 });
  usage.spent("reading", { tokens: 50 });
  usage.spent("writing", { tokens: 400 });
  usage.spent("judging", { tokens: 10, cost: 0 });
  assert.deepEqual(usage.month().rows, [
    { work: "writing", tokens: 400, unpriced: 400 },
    { work: "reading", tokens: 150, unpriced: 50, cost: 0.5 },
    { work: "judging", tokens: 10, unpriced: 10 },
  ]);
  // A line cut by a crash, or of another program, is passed over.
  appendFileSync(join(dir, "2026-12.jsonl"), 'nonsense\n{"work":"reading","tok');
  assert.equal(usage.month().rows.length, 3);
  assert.match(
    readFileSync(join(dir, "2026-12.jsonl"), "utf8"),
    /^\{"at":"[^"]+","work":"reading","tokens":100,"cost":0.5\}\n/,
  );
});

test("usage: a month is its own, and the first one begins the day the counting began", () => {
  const { usage, clock } = setup("2026-12-10T12:00:00");
  usage.spent("reading", { tokens: 1 });
  clock.at = new Date("2026-12-20T12:00:00");
  assert.equal(usage.month().from, "2026-12-10");
  clock.at = new Date("2027-01-05T12:00:00");
  assert.deepEqual(usage.month(), { from: "2027-01-01", to: "2027-01-05", rows: [] });
  usage.spent("reading", { tokens: 2 });
  assert.equal(usage.month().from, "2027-01-01");
});

test("usage: a folder that cannot be written does not stop the work", () => {
  mkdirSync(root, { recursive: true });
  const file = join(root, "a-file");
  writeFileSync(file, "");
  const usage = createUsage({ dir: join(file, "usage"), now: () => new Date() });
  usage.spent("reading", { tokens: 5 });
  assert.deepEqual(usage.month().rows, []);
});

test("usage: an answer goes to the kind of work of its session, and a helper's to the helper's, once", async () => {
  const { usage } = setup();
  let say: (event: DriverEvent) => void = () => {};
  const driver = {
    subscribe(listener: (event: DriverEvent) => void) {
      say = listener;
      return () => {};
    },
  } as unknown as PiDriver;
  const agent = usage.counted({ createDriver: async () => driver } as unknown as AgentOptions);
  const open = (work?: "writing") =>
    (agent.createDriver as (...args: unknown[]) => Promise<PiDriver>)(undefined, undefined, work);
  await open();
  say({ type: "usage", tokens: 10, cached: 0, cost: 0.1 });
  await open("writing");
  say({ type: "usage", tokens: 20, cached: 0 });
  say({ type: "subagent_start", id: "h1", work: "reading" } as DriverEvent);
  say({ type: "subagent_end", id: "h1", tokens: 100, cost: 1 } as DriverEvent);
  // It went on after its end: it tells all it has used so far.
  say({ type: "subagent_start", id: "h1", work: "reading" } as DriverEvent);
  say({ type: "subagent_end", id: "h1", tokens: 130, cost: 1.5 } as DriverEvent);
  assert.deepEqual(usage.month().rows, [
    { work: "reading", tokens: 130, unpriced: 0, cost: 1.5 },
    { work: "writing", tokens: 20, unpriced: 20 },
    { work: "conversation", tokens: 10, unpriced: 0, cost: 0.1 },
  ]);
});

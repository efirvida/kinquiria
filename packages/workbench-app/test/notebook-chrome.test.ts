import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { agentCount, agentWroteAt, isAgentCell } from "../src/renderer/views/notebook/chrome.ts";
import type { NbCell, Row } from "../src/renderer/views/notebook/types.ts";

const code = (id: string, extra: Record<string, unknown> = {}): NbCell =>
  ({
    cell_type: "code",
    execution_count: null,
    id,
    metadata: {},
    outputs: [],
    source: [],
    ...extra,
  }) as NbCell;
const row = (cell: NbCell, ran = false): Row => ({ key: String(cell.id), cell, ran });
const agent = { metadata: { kinquiria: { origin: "agent" } } };

describe("the cells the agent wrote", () => {
  it("are told by the metadata convention of ADR-0033 and by nothing else", () => {
    assert.equal(isAgentCell(code("a", agent)), true);
    assert.equal(isAgentCell(code("b")), false);
    assert.equal(isAgentCell(code("c", { metadata: { kinquiria: { origin: "person" } } })), false);
    assert.equal(isAgentCell(code("d", { metadata: { kinquiria: "agent" } })), false);
    assert.equal(isAgentCell(code("e", { metadata: { kinquiria: null } })), false);
  });

  it("say when they were written, when it was recorded", () => {
    const at = "2026-12-23T11:36:00Z";
    assert.equal(agentWroteAt(code("a", { metadata: { kinquiria: { origin: "agent", at } } })), at);
    assert.equal(agentWroteAt(code("b", agent)), undefined);
    assert.equal(agentWroteAt(code("c", { metadata: { kinquiria: { at } } })), undefined);
  });

  it("are counted as written, and as not run while they have no execution count and no run", () => {
    const rows = [
      row(code("a", agent)),
      row(code("b", { ...agent, execution_count: 3 })),
      row(code("c", agent), true),
      row(code("d")),
    ];
    assert.deepEqual(agentCount(rows), { written: 3, notRun: 1 });
    assert.deepEqual(agentCount([]), { written: 0, notRun: 0 });
  });
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { withEdits } from "@kinquiria/formats";
import {
  lostToKeep,
  type OwnSuggestion,
  ownIn,
  rebase,
  toKeep,
} from "../src/renderer/viewers/manuscript/suggesting.ts";
import type { Proposal } from "../src/renderer/viewers/manuscript/types.ts";

const BASE =
  "Joints fail by cumulative damage.\nWe tested 48 coupons.\n\nThe mean life was long.\n";
let made = 0;
const kept = ({ id, change, anchor }: OwnSuggestion): Proposal => ({
  id: id ?? `P-${++made}`,
  path: "main.tex",
  status: "pending",
  inputsChanged: false,
  ts: "2026-12-24T10:00:00Z",
  by: { kind: "person", name: "Ana", byYou: true },
  change: { type: "replace", ...change },
  anchor,
});
/** What the server holds after it was told. */
const after = (proposals: readonly Proposal[], told: ReturnType<typeof toKeep>): Proposal[] => [
  ...proposals.filter(
    ({ id }) => !told.withdrawn.includes(id) && !told.suggestions.some((one) => one.id === id),
  ),
  ...told.suggestions.map(kept),
];
const shown = (base: string, proposals: readonly Proposal[]) =>
  withEdits(base, ownIn(base, proposals));

test("what is typed is kept as suggestions that make the same text; more typing writes over the same one", () => {
  let text = BASE.replace("fail", "failed").replace("was long", "rose");
  let proposals = after([], toKeep(BASE, text, []));
  assert.equal(proposals.length, 2);
  assert.equal(shown(BASE, proposals), text);
  assert.deepEqual(toKeep(BASE, text, proposals), { suggestions: [], withdrawn: [] });
  const ids = proposals.map(({ id }) => id).sort();
  text = text.replace("rose", "rose markedly");
  const told = toKeep(BASE, text, proposals);
  assert.equal(told.suggestions.length, 1);
  proposals = after(proposals, told);
  assert.deepEqual(proposals.map(({ id }) => id).sort(), ids);
  assert.equal(shown(BASE, proposals), text);
});

test("writing the words of the file again takes the suggestion back", () => {
  const proposals = after([], toKeep(BASE, BASE.replace("fail", "failed"), []));
  assert.deepEqual(toKeep(BASE, BASE, proposals), {
    suggestions: [],
    withdrawn: [proposals[0]?.id],
  });
});

test("whatever is typed, what is kept makes the same text", () => {
  let seed = 11;
  const next = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  const bits = ["", " ", "\n", "\n\n", "new", "x y", ".", "\\cite{a} "];
  for (let i = 0; i < 400; i++) {
    let text = BASE;
    let proposals: Proposal[] = [];
    for (let step = 0; step < 3; step++) {
      const from = next(text.length);
      const to = Math.min(text.length, from + next(9));
      text = text.slice(0, from) + (bits[next(bits.length)] as string) + text.slice(to);
      proposals = after(proposals, toKeep(BASE, text, proposals));
      assert.equal(shown(BASE, proposals), text, JSON.stringify(text));
    }
  }
});

test("the file changes under the suggestions: they go on in the new one, and what lost its words is kept", () => {
  const text = BASE.replace("fail", "failed").replace("was long", "rose");
  const added = `Before.\n${BASE}`;
  assert.deepEqual(rebase(BASE, text, added), { text: `Before.\n${text}`, lost: [] });
  const gone = BASE.replace("The mean life was long.\n", "");
  const moved = rebase(BASE, text, gone);
  assert.equal(moved.text, gone.replace("fail", "failed"));
  assert.equal(moved.lost.length, 1);
  const held = moved.lost.map(kept);
  assert.deepEqual(lostToKeep(moved.lost, held), []);
  assert.equal(lostToKeep(moved.lost, []).length, 1);
  // Accepted: the file has it now, and it is not lost.
  assert.deepEqual(rebase(BASE, text, BASE.replace("fail", "failed")), { text, lost: [] });
});

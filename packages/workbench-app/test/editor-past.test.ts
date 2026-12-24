import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { forgetPasts, keepPast, takePast } from "../src/renderer/ui/editorPast.ts";

const text = () => ({
  gone: false,
  dispose() {
    this.gone = true;
  },
});
afterEach(forgetPasts);

it("gives a text back once, with its place", () => {
  const model = text();
  keepPast("a.txt", { model, place: 13 });
  assert.deepEqual(takePast("a.txt"), { model, place: 13 });
  assert.equal(takePast("a.txt"), undefined);
  assert.equal(model.gone, false);
});

it("lets go of a text that is replaced, of the oldest past twenty, and of all when the project is left", () => {
  const [first, second] = [text(), text()];
  keepPast("a.txt", { model: first, place: null });
  keepPast("a.txt", { model: second, place: null });
  assert.deepEqual([first.gone, second.gone], [true, false]);
  const others = Array.from({ length: 20 }, text);
  for (const [at, model] of others.entries()) keepPast(`${at}.txt`, { model, place: null });
  assert.equal(second.gone, true);
  assert.equal(others[0]?.gone, false);
  forgetPasts();
  assert.ok(others.every(({ gone }) => gone));
});

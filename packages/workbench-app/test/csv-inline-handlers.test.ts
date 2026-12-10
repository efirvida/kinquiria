import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  keepCornerUnselectable,
  withoutInlineHandlers,
} from "../src/renderer/viewers/csv/noInlineHandlers.ts";

class FakeElement {
  attributes = new Map<string, string>();
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
}
const g = globalThis as unknown as { Element?: unknown };
const saved = g.Element;
afterEach(() => {
  g.Element = saved;
});

describe("withoutInlineHandlers", () => {
  it("drops on* attributes while building, keeps the others, and restores setAttribute", () => {
    g.Element = FakeElement;
    const before = FakeElement.prototype.setAttribute;
    const el = withoutInlineHandlers(() => {
      const e = new FakeElement();
      e.setAttribute("onselectstart", "return false");
      e.setAttribute("unselectable", "on");
      return e;
    });
    assert.equal(el.attributes.has("onselectstart"), false);
    assert.equal(el.attributes.get("unselectable"), "on");
    assert.equal(FakeElement.prototype.setAttribute, before);
  });

  it("restores setAttribute when the build throws", () => {
    g.Element = FakeElement;
    const before = FakeElement.prototype.setAttribute;
    assert.throws(
      () =>
        withoutInlineHandlers(() => {
          throw new Error("x");
        }),
      /x/,
    );
    assert.equal(FakeElement.prototype.setAttribute, before);
  });
});

describe("keepCornerUnselectable", () => {
  it("cancels selectstart on the corner, as the dropped handler did", () => {
    let listener: ((e: { preventDefault(): void }) => void) | undefined;
    let type = "";
    const host = {
      querySelector: (selector: string) =>
        selector === ".jss_corner"
          ? {
              addEventListener: (t: string, l: typeof listener) => {
                type = t;
                listener = l;
              },
            }
          : null,
    } as unknown as HTMLElement;
    keepCornerUnselectable(host);
    let prevented = false;
    listener?.({ preventDefault: () => (prevented = true) });
    assert.equal(type, "selectstart");
    assert.equal(prevented, true);
  });
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { latexSource, type MathSource, mathToTree } from "../src/renderer/ui/math-tree.ts";

const el = (
  localName: string,
  attrs: Record<string, string>,
  ...kids: MathSource[]
): MathSource => ({
  nodeType: 1,
  localName,
  attributes: Object.entries(attrs).map(([name, value]) => ({ name, value })),
  childNodes: kids,
});
const text = (t: string): MathSource => ({ nodeType: 3, textContent: t });

test("only a math element becomes a tree", () => {
  assert.equal(mathToTree(el("span", {})), undefined);
  assert.equal(mathToTree(text("x")), undefined);
});

test("whitelisted elements and attributes stay; everything else is dropped", () => {
  const tree = mathToTree(
    el(
      "math",
      {
        display: "block",
        style: "x:y",
        onclick: "alert(1)",
        xmlns: "http://www.w3.org/1998/Math/MathML",
      },
      el(
        "semantics",
        {},
        el("mrow", { href: "javascript:1" }, el("mi", { mathvariant: "normal" }, text("S"))),
        el("script", {}, text("alert(1)")),
        el("annotation", { encoding: "application/x-tex" }, text("S")),
      ),
    ),
  );
  assert.deepEqual(tree, {
    tag: "math",
    attrs: { display: "block" },
    children: [
      {
        tag: "semantics",
        attrs: {},
        children: [
          {
            tag: "mrow",
            attrs: {},
            children: [{ tag: "mi", attrs: { mathvariant: "normal" }, children: ["S"] }],
          },
        ],
      },
    ],
  });
});

test("latexSource strips the delimiters and reads the display mode", () => {
  assert.deepEqual(latexSource("$$S = A N^b$$"), { src: "S = A N^b", display: true });
  assert.deepEqual(latexSource("\\[x\\]"), { src: "x", display: true });
  assert.deepEqual(latexSource(" $x$ "), { src: "x", display: false });
  assert.deepEqual(latexSource("x^2"), { src: "x^2", display: false });
});

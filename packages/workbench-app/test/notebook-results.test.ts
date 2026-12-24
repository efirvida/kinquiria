import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { helpText } from "../src/renderer/views/notebook/helptext.ts";
import { longText } from "../src/renderer/views/notebook/longtext.ts";
import { plotsOf } from "../src/renderer/views/notebook/plots.ts";
import { textMark } from "../src/renderer/views/notebook/textmark.ts";
import type { NbCell, Row } from "../src/renderer/views/notebook/types.ts";

describe("the mark of a text", () => {
  it("is the same for the same text and another for another", () => {
    assert.equal(textMark("x = 1"), textMark("x = 1"));
    assert.notEqual(textMark("x = 1"), textMark("x = 2"));
    assert.match(textMark(""), /^[0-9a-f]{8}$/);
  });
});

describe("a long text output", () => {
  const lines = (n: number) => Array.from({ length: n }, (_, at) => `line ${at}`).join("\n");
  it("scrolls in its box past fifteen lines, and says how many more there are", () => {
    assert.deepEqual(longText(lines(15)), {
      text: lines(15),
      long: false,
      more: 0,
      cut: undefined,
    });
    assert.equal(longText(`${lines(40)}\n`).more, 25);
  });
  it("takes the kernel's own line about its limit out of the text", () => {
    const text = `${lines(3)}\n[kernel: 214000 bytes of stream output dropped; the cap is 1000000 bytes per output]\n`;
    assert.deepEqual(longText(text), {
      text: lines(3),
      long: false,
      more: 0,
      cut: { bytes: 214000, limit: 1000000 },
    });
  });
});

describe("the help of a function", () => {
  it("is how it is called and the start of what it does; all of it is there too", () => {
    const text =
      "Signature: np.polyfit(x, y, deg)\nDocstring:\nLeast squares polynomial fit.\n\nFit a polynomial.\n\nMore.\nFile:      /x.py\nType:      function";
    const help = helpText(text);
    assert.equal(help.signature, "np.polyfit(x, y, deg)");
    assert.equal(help.brief, "Least squares polynomial fit. Fit a polynomial.");
    assert.equal(help.whole, text);
  });
  it("is shown whole when it has another shape", () => {
    assert.deepEqual(helpText("just words"), {
      signature: undefined,
      brief: undefined,
      whole: "just words",
    });
  });
});

describe("the plots of a notebook", () => {
  const row = (key: string, source: string, outputs: object[]): Row => ({
    key,
    ran: false,
    cell: { cell_type: "code", source, metadata: {}, execution_count: 1, outputs } as NbCell,
  });
  const figure = { output_type: "display_data", metadata: {}, data: { "image/png": "AAAA" } };
  const text = { output_type: "stream", name: "stdout", text: "x" };
  it("are its images, with the title the code gave them", () => {
    assert.deepEqual(
      plotsOf([
        row("a", "x = 1", [text]),
        row("b", 'plt.title("S–N curve")\nplt.show()', [text, figure]),
        row("c", 'ax.set_title(f"run {n}")', [figure]),
      ]),
      [
        { key: "b", cell: 2, output: 1, title: "S–N curve" },
        { key: "c", cell: 3, output: 0, title: undefined },
      ],
    );
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MethodError } from "./errors.js";
import { type SvgPart, scaleOf, svgPart } from "./svg-part.js";

const HEAD =
  '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 50">';
const part = (inside: string, head = HEAD): SvgPart => {
  return svgPart(Buffer.from(`${head}${inside}</svg>`), "p1-");
};
const problem = (text: string): string => {
  try {
    svgPart(Buffer.from(text), "p1-");
  } catch (error) {
    return error instanceof MethodError ? error.message : assert.fail(String(error));
  }
  return assert.fail("it was taken");
};

describe("a drawing made safe to be a part of a figure", () => {
  it("leaves out scripts, what answers to the person and pieces of a web page", () => {
    const { inside, leftOut } = part(
      '<script>alert(1)</script><rect width="1" height="1" onclick="alert(1)" ONLOAD="x"/><foreignObject><body xmlns="http://www.w3.org/1999/xhtml"><img src="http://x.test/a"/></body></foreignObject><animate attributeName="href" to="http://x.test"/><circle r="2"/>',
    );
    assert.equal(inside, '<g id="p1-all"><rect width="1" height="1"/><circle r="2"/></g>');
    assert.equal(leftOut, true);
  });

  it("keeps the links inside the drawing and the pictures in it, and no other", () => {
    const { inside } = part(
      '<use xlink:href="#dot"/><use href="other.svg#dot"/><image xlink:href="https://x.test/a.png"/><image href="data:image/png;base64,iVBOR w0="/><image href="data:image/svg+xml;base64,AAAA"/><image href="file:///etc/passwd"/><a href="javascript:alert(1)"><path d="M0 0"/></a><rect fill="url(#grad)"/><rect fill="url(http://x.test/p#a)"/><rect style="fill: url(\'https://x.test\'); stroke:red"/>',
    );
    assert.doesNotMatch(inside, /x\.test|passwd|javascript|svg\+xml|other\.svg/);
    assert.match(inside, /<use xlink:href="#p1-dot"\/>/);
    assert.match(inside, /xlink:href="data:image\/png;base64,iVBORw0="/);
    assert.match(inside, /fill="url\(#p1-grad\)"/);
    assert.match(inside, /style="stroke:red"/);
    assert.match(inside, /<g><path d="M0 0"\/><\/g>/);
  });

  it("does not hide a link behind an escape, an entity or a broken url", () => {
    const { inside } = part(
      '<rect fill="u&#114;l(https://x.test/a)"/><rect style="fill:u\\72l(https://x.test/b)"/><rect fill="url(https://x.test/c"/><style>@import "https://x.test/d.css"; @font-face{font-family:a;src:url(https://x.test/e)} rect{fill:url(//x.test/f)} .k{stroke:blue}</style>',
    );
    assert.doesNotMatch(inside, /x\.test/);
    assert.match(inside, /#p1-all \.k\{stroke:blue\}/);
  });

  it("never expands what a document type defines", () => {
    const made = svgPart(
      Buffer.from(
        `<?xml version="1.0"?><!DOCTYPE svg PUBLIC "a" "b" [<!ENTITY x "boom"><!ENTITY y SYSTEM "file:///etc/passwd">]>${HEAD}<text>&x;&y;ok &lt;b&gt;</text></svg>`,
      ),
      "p1-",
    );
    assert.equal(made.inside, '<g id="p1-all"><text>ok &lt;b&gt;</text></g>');
  });

  it("gives its names a prefix and keeps its styles to itself", () => {
    const { inside } = part(
      '<style><![CDATA[ .a > path, #line, svg {stroke:#fff} * {stroke-linecap:butt} ]]></style><path id="line" class="a" clip-path="url(#line)"/>',
    );
    assert.match(inside, /#p1-all \.a &gt; path,#p1-all #p1-line,#p1-all\{stroke:#fff\}/);
    assert.match(inside, /#p1-all \*\{stroke-linecap:butt\}/);
    assert.match(inside, /<path id="p1-line" class="a" clip-path="url\(#p1-line\)"\/>/);
  });

  it("reads the size of the letters where the drawing says it", () => {
    const sizes = (inside: string, head?: string) => {
      const { text } = part(inside, head);
      return text && [text.smallest, text.largest].map((one) => Number(one.toFixed(3)));
    };
    assert.deepEqual(
      sizes('<text font-size="8">a</text><text style="font-size:12px">b</text>'),
      [8, 12],
    );
    assert.deepEqual(sizes('<text style="font: 6pt sans-serif">a</text>'), [8, 8]);
    assert.deepEqual(
      sizes(
        '<style>.t{font-size:10px} text{font-size:3px}</style><text>a</text><text class="t">b</text>',
      ),
      [3, 3],
    );
    assert.deepEqual(
      sizes(
        '<style>text{font-size:3px} .t{font-size:10px}</style><text>a</text><text class="t">b</text>',
      ),
      [3, 10],
    );
    assert.deepEqual(
      sizes(
        '<g font-size="10" transform="translate(1 2) scale(0.5)"><text>a<tspan font-size="50%">b</tspan></text></g>',
      ),
      [2.5, 5],
    );
    // Letters drawn as shapes, and a text with nothing in it.
    assert.equal(sizes('<path d="M0 0"/><text font-size="2"> </text>'), undefined);
    assert.equal(scaleOf("matrix(0 2 -2 0 5 5)"), 2);
  });

  it("takes the size from the viewBox or from the width and the height", () => {
    assert.deepEqual(part("", HEAD).viewBox, [0, 0, 100, 50]);
    assert.deepEqual(part("", '<svg width="72pt" height="36pt">').viewBox, [0, 0, 96, 48]);
    assert.match(problem('<svg width="100%" height="100%"><g/></svg>'), /size/);
  });

  it("refuses what is not a drawing, or is broken", () => {
    for (const text of [
      "",
      "hello",
      "<html><svg/></html>",
      `${HEAD}<g>`,
      `${HEAD}<g a=b></g></svg>`,
      `${HEAD}<!-- `,
    ])
      assert.match(problem(text), /cannot be read/);
    assert.match(problem(`${HEAD}${"<g>".repeat(300)}${"</g>".repeat(300)}</svg>`), /too large/);
  });
});

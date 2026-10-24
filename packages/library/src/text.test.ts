import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ASSET_MEDIA_TYPE, extractText, registerTextExtractor, sha256Bytes } from "./index.js";

const bytes = (text: string) => Buffer.from(text, "utf8");

const HTML = `<!DOCTYPE html><html><head><title>Ignored title</title>
<style>p { color: red }</style><script>var secret = 1;</script></head>
<body><nav>Menu</nav><h1>Finite&nbsp;element &amp; friends</h1>
<p>FEM is the   finite-element
method.</p><p>Second &lt;paragraph&gt; &#8364;5 &#x41;.</p></body></html>`;

const JATS = `<?xml version="1.0"?>
<article article-type="research-article"><front><article-meta>
<title-group><article-title>On meshes</article-title></title-group>
<abstract><p>We study meshes.</p></abstract></article-meta></front>
<body><sec><title>Introduction</title><p>Meshes matter <xref ref-type="bibr" rid="b1">[1]</xref>.</p>
<sec><title>Detail</title><p>Nested <italic>text</italic> here.</p></sec></sec></body>
<back><ref-list><ref id="b1"><mixed-citation>Doe 2020, Do not index me.</mixed-citation></ref></ref-list></back></article>`;

function extracted(result: ReturnType<typeof extractText>) {
  assert.equal(result.status, "extracted", result.status === "not_extracted" ? result.reason : "");
  if (result.status !== "extracted") throw new Error("unreachable");
  return result;
}

describe("extractText html", () => {
  const result = extracted(extractText(ASSET_MEDIA_TYPE.html, bytes(HTML)));

  it("keeps visible text, drops script, style, nav and head", () => {
    assert.match(result.text, /Finite element & friends/);
    assert.match(result.text, /FEM is the finite-element method\./);
    assert.doesNotMatch(result.text, /secret|color: red|Menu|Ignored title/);
  });

  it("decodes named and numeric entities", () => {
    assert.match(result.text, /Second <paragraph> €5 A\./);
  });

  it("returns blocks whose ranges slice the text back exactly, with headings marked", () => {
    assert.ok(result.blocks.length >= 3);
    for (const block of result.blocks) {
      assert.equal(result.text.slice(block.start, block.end), block.text);
    }
    assert.deepEqual(
      result.blocks.filter((b) => b.kind === "heading").map((b) => b.text),
      ["Finite element & friends"],
    );
  });

  it("is deterministic and names the extractor and the text hash", () => {
    const again = extracted(extractText(ASSET_MEDIA_TYPE.html, bytes(HTML)));
    assert.equal(again.text, result.text);
    assert.equal(result.textHash, sha256Bytes(bytes(result.text)));
    assert.match(result.extractor, /^html-text@\d+$/);
  });
});

describe("extractText jats", () => {
  const result = extracted(extractText(ASSET_MEDIA_TYPE.jats, bytes(JATS)));

  it("extracts title, abstract and body in reading order with section paths", () => {
    assert.deepEqual(
      result.blocks.map((b) => [b.kind, b.section, b.text]),
      [
        ["title", "", "On meshes"],
        ["abstract", "Abstract", "We study meshes."],
        ["heading", "Introduction", "Introduction"],
        ["paragraph", "Introduction", "Meshes matter [1]."],
        ["heading", "Introduction > Detail", "Detail"],
        ["paragraph", "Introduction > Detail", "Nested text here."],
      ],
    );
  });

  it("leaves the reference list out of the text and ranges still slice exactly", () => {
    assert.doesNotMatch(result.text, /Do not index me/);
    for (const block of result.blocks)
      assert.equal(result.text.slice(block.start, block.end), block.text);
  });
});

describe("extractText refusals", () => {
  it("says not_extracted, with the reason, when no extractor exists for the media type", () => {
    const result = extractText(ASSET_MEDIA_TYPE.pdf, bytes("%PDF-1.7"));
    assert.equal(result.status, "not_extracted");
    assert.match((result as { reason: string }).reason, /no extractor for application\/pdf/);
  });

  it("says not_extracted when the bytes are not valid for the extractor", () => {
    const result = extractText(ASSET_MEDIA_TYPE.jats, bytes("<root>no article</root>"));
    assert.equal(result.status, "not_extracted");
  });

  it("uses a registered extractor for another media type", () => {
    registerTextExtractor(ASSET_MEDIA_TYPE.csv, {
      id: "csv-lines@1",
      extract: (data) => ({ text: data.toString("utf8"), blocks: [] }),
    });
    const result = extracted(extractText(ASSET_MEDIA_TYPE.csv, bytes("a,b\n1,2")));
    assert.equal(result.extractor, "csv-lines@1");
    assert.equal(result.text, "a,b\n1,2");
  });
});

describe("extractText plain text", () => {
  it("splits on blank lines into paragraph blocks whose ranges slice the text", () => {
    const result = extractText(
      ASSET_MEDIA_TYPE.text,
      Buffer.from("First   paragraph\nsecond line.\n\n\nSecond paragraph.\n"),
    );
    assert.equal(result.status, "extracted");
    if (result.status !== "extracted") return;
    assert.deepEqual(
      result.blocks.map((b) => b.text),
      ["First paragraph second line.", "Second paragraph."],
    );
    for (const block of result.blocks)
      assert.equal(result.text.slice(block.start, block.end), block.text);
    assert.equal(result.extractor, "plain-text@1");
  });

  it("refuses empty text with a reason", () => {
    assert.equal(
      extractText(ASSET_MEDIA_TYPE.text, Buffer.from("  \n\n ")).status,
      "not_extracted",
    );
  });
});

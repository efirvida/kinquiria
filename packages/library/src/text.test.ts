import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ASSET_MEDIA_TYPE,
  extractText,
  extractTextAsync,
  extractTextWith,
  extractTextWithAsync,
  registerLegacyTextExtractor,
  registerTextExtractor,
  sha256Bytes,
} from "./index.js";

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

  it("names the section of each paragraph by the headings over it; the title of the page is none", () => {
    const page = `<h1>Joints</h1><p>First.</p><h2>Methods</h2><h3>Tests</h3><p>Second.</p><h2>References</h2><li>Third.</li>`;
    const { blocks } = extracted(extractText(ASSET_MEDIA_TYPE.html, bytes(page)));
    assert.deepEqual(
      blocks.filter((b) => b.kind === "paragraph").map((b) => [b.text, b.section]),
      [
        ["First.", ""],
        ["Second.", "Methods > Tests"],
        ["Third.", "References"],
      ],
    );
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
        ["heading", "References", "References"],
        ["paragraph", "References", "Doe 2020, Do not index me."],
      ],
    );
  });

  it("gives ranges that slice the text exactly", () => {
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

describe("extraction by the extractor a text asset names", () => {
  const MEDIA = "application/x-by-id-test";
  const reading = (id: string, word: string) => ({
    id,
    extract: async (data: Buffer) => ({
      text: `${word}:${data.toString("utf8")}`,
      blocks: [],
    }),
  });

  it("runs the named extractor even when another is the default, and the default stays the default", async () => {
    const undoOld = registerTextExtractor(MEDIA, reading("old@1", "old"));
    const undoNew = registerTextExtractor(MEDIA, reading("new@1", "new"));
    const undoKept = registerLegacyTextExtractor(MEDIA, reading("old@1", "old"));
    try {
      const byDefault = await extractTextAsync(MEDIA, bytes("x"));
      assert.equal(byDefault.status === "extracted" && byDefault.extractor, "new@1");
      const named = await extractTextWithAsync("old@1", MEDIA, bytes("x"));
      assert.equal(named.status === "extracted" && named.extractor, "old@1");
      assert.equal(named.status === "extracted" && named.text, "old:x");
      const same = await extractTextWithAsync("new@1", MEDIA, bytes("x"));
      assert.equal(same.status === "extracted" && same.text, "new:x");
    } finally {
      undoKept();
      undoNew();
      undoOld();
    }
  });

  it("says which extractor is missing instead of falling back to the default", async () => {
    const undo = registerTextExtractor(MEDIA, reading("new@1", "new"));
    try {
      const result = await extractTextWithAsync("gone@1", MEDIA, bytes("x"));
      assert.equal(result.status, "not_extracted");
      assert.match((result as { reason: string }).reason, /gone@1.*not registered/);
      const sync = extractTextWith("gone@1", MEDIA, bytes("x"));
      assert.match((sync as { reason: string }).reason, /gone@1/);
    } finally {
      undo();
    }
  });

  it("forgets an extractor when its registration is undone", async () => {
    const undo = registerLegacyTextExtractor(MEDIA, reading("temp@1", "t"));
    assert.equal((await extractTextWithAsync("temp@1", MEDIA, bytes("x"))).status, "extracted");
    undo();
    assert.equal((await extractTextWithAsync("temp@1", MEDIA, bytes("x"))).status, "not_extracted");
  });

  it("does not read another media type with the named extractor", async () => {
    const undo = registerLegacyTextExtractor(MEDIA, reading("typed@1", "t"));
    try {
      const result = await extractTextWithAsync(
        "typed@1",
        ASSET_MEDIA_TYPE.html,
        bytes("<p>x</p>"),
      );
      assert.equal(result.status, "not_extracted");
      assert.match((result as { reason: string }).reason, /typed@1 reads .*not text\/html/);
    } finally {
      undo();
    }
  });

  it("reads the built-in formats by id, and an asset that names none with the default", async () => {
    const html = await extractTextWithAsync(
      "html-text@1",
      ASSET_MEDIA_TYPE.html,
      bytes("<p>Hi</p>"),
    );
    assert.equal(html.status === "extracted" && html.text, "Hi");
    assert.equal(
      extractTextWith("html-text@1", ASSET_MEDIA_TYPE.html, bytes("<p>Hi</p>")).status,
      "extracted",
    );
    const unnamed = await extractTextWithAsync(
      undefined,
      ASSET_MEDIA_TYPE.html,
      bytes("<p>Hi</p>"),
    );
    assert.equal(unnamed.status === "extracted" && unnamed.text, "Hi");
  });

  it("reports an asynchronous named extractor to a synchronous caller", () => {
    const undo = registerLegacyTextExtractor(MEDIA, reading("slow@1", "s"));
    try {
      const result = extractTextWith("slow@1", MEDIA, bytes("x"));
      assert.match((result as { reason: string }).reason, /asynchronous/);
    } finally {
      undo();
    }
  });
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { markdownOfHtml } from "./html-markdown.js";

test("a note of Zotero 11 keeps its titles, marks, links, lists, quotes and formulas", () => {
  assert.equal(
    markdownOfHtml(
      '<div data-schema-version="9"><h1>On the test</h1><p>The load was <strong>too high</strong>, see <em>Fig. 2</em> &amp; the <a href="https://example.org/x">page</a>.</p><ul><li>one</li><li>two<ol><li>first</li></ol></li></ul><blockquote><p>quoted</p><p>twice</p></blockquote><p><span class="math">$x_1^2$</span></p><pre class="math">$$E=mc^2$$</pre></div>',
    ),
    [
      "# On the test",
      "The load was **too high**, see *Fig. 2* & the [page](https://example.org/x).",
      "- one\n- two\n  1. first",
      "> quoted\n>\n> twice",
      "$x_1^2$",
      "$$E=mc^2$$",
    ].join("\n\n"),
  );
});

test("a table, a break and code", () => {
  assert.equal(
    markdownOfHtml(
      "<table><tbody><tr><th>a</th><th>b</th></tr><tr><td>1|2</td></tr></tbody></table><p>one<br/>two</p><pre>x &lt; 1\n  y</pre>",
    ),
    "| a | b |\n| --- | --- |\n| 1\\|2 |  |\n\none\\\ntwo\n\n```\nx < 1\n  y\n```",
  );
});

test("words are never lost, what is not text gives nothing, and no word becomes a mark", () => {
  assert.equal(markdownOfHtml("plain <span>and <b>open"), "plain and **open**");
  assert.equal(markdownOfHtml("<style>p{}</style><!-- no --><p>a_b * c</p>"), "a\\_b \\* c");
  assert.equal(
    markdownOfHtml("<p># no title</p><p>1. no list</p>"),
    "\\# no title\n\n1\\. no list",
  );
  assert.equal(
    markdownOfHtml('<p><a href="javascript:x()">bad</a> 3 < 4 &bogus; &#233;</p>'),
    "bad 3 < 4 &bogus; é",
  );
  assert.equal(markdownOfHtml(""), "");
});

test("what is in a place that it should not be is kept, and a line of money is not a formula", () => {
  assert.equal(
    markdownOfHtml("<ul><li>a</li><ul><li>b</li></ul></ul><ul><p>x</p></ul>"),
    "- a\n  - b\n\n- x",
  );
  assert.equal(
    markdownOfHtml(
      "<table><caption>Loads</caption><tr><td><p>first</p><p>second</p></td></tr></table>",
    ),
    "Loads\n\n| first second |\n| --- |",
  );
  assert.equal(markdownOfHtml("<p>costs $5 and $6</p>"), "costs \\$5 and \\$6");
  assert.equal(
    markdownOfHtml('<a href="https://example.org/a_(b">x</a>'),
    "[x](https://example.org/a_%28b)",
  );
});

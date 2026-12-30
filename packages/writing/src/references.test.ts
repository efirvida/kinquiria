import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Reference } from "@kinquiria/core";
import { renderReferences } from "./references.js";

test("each type of reference has its own rendering, and what cannot be shown is a problem by name", (t) => {
  const projectDir = mkdtempSync(join(tmpdir(), "wr-ref-"));
  t.after(() => rmSync(projectDir, { recursive: true, force: true }));
  mkdirSync(join(projectDir, "kept"));
  const keep = (name: string, bytes: string) => {
    writeFileSync(join(projectDir, "kept", name), bytes);
    return {
      artifact: `kept/${name}`,
      hash: `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
    };
  };
  const changed = { ...keep("old.png", "now"), hash: `sha256:${"0".repeat(64)}` };
  const made: Record<string, { type: string; anchor: object; title?: string; body?: string }> = {
    "R-00000001": {
      type: "source-passage",
      anchor: {
        target: { source: "thesis:S-0001" },
        locator: {
          selectors: [
            {
              type: "FragmentSelector",
              conformsTo: "http://tools.ietf.org/rfc/rfc3778",
              value: "page=3",
            },
          ],
        },
      },
    },
    "R-00000002": { type: "figure", anchor: keep("a.png", "png"), title: "Fit" },
    "R-00000003": { type: "table", anchor: keep("a.csv", "x\n1"), title: "Lives" },
    "R-00000004": { type: "note", anchor: {}, body: "# T\n\nMy {{value:R-1#x}} words." },
    "R-00000005": { type: "answer", anchor: { quote: { exact: "It drifts." } } },
    "R-00000006": { type: "figure", anchor: changed },
    "R-00000007": { type: "link", anchor: { url: "https://x" } },
    "R-00000008": {
      type: "file",
      anchor: { path: "a.md", selectors: [{ type: "TextQuoteSelector", exact: "Two\nlines" }] },
    },
    "R-00000010": {
      type: "file",
      anchor: {
        path: "a.md",
        selectors: [{ type: "TextQuoteSelector", exact: "# *Not* a <b>\n\n2. $x$" }],
      },
    },
    "R-00000011": {
      type: "file",
      anchor: {
        path: "a.py",
        selectors: [{ type: "TextQuoteSelector", exact: "  if x:\n    y = `1`\n" }],
      },
    },
    "R-00000012": { type: "link", anchor: { url: "https://x/a b>c" } },
    "R-00000009": { type: "cell", anchor: { notebook: "a.ipynb", cell: "c1" } },
  };
  const render = (id: string) =>
    renderReferences(`{{cite:${id}}}`, {
      projectDir,
      noteOf: (one) => {
        const found = made[one];
        return found && { reference: found as unknown as Reference, body: found.body ?? "" };
      },
      table: (csv, caption) => `T(${csv}|${caption})`,
    });
  assert.equal(render("R-00000001").text, "{{cite:S-0001, p. 3}}");
  assert.equal(render("R-00000002").text, "![Fit](figures/R-00000002.png)");
  assert.equal(render("R-00000003").text, "T(x\n1|Lives)");
  assert.equal(render("R-00000004").text, "My \\{\\{value:R-1#x}} words.");
  assert.match(render("R-00000005").text, /> It drifts\.\n>\n> \(An answer of the agent/);
  assert.equal(render("R-00000007").text, "<https://x>");
  assert.equal(render("R-00000008").text, "\n\n> Two\n> lines\n\n");
  assert.equal(render("R-00000010").text, "\n\n> \\# \\*Not\\* a \\<b>\n>\n> 2\\. \\$x\\$\n\n");
  assert.equal(render("R-00000011").text, "\n\n> ```\n>   if x:\n>     y = `1`\n> ```\n\n");
  assert.equal(render("R-00000012").text, "<https://x/a%20b%3Ec>");
  const codes = ["R-00000006", "R-00000009", "R-00000099"].map((id) => {
    const { problems, text } = render(id);
    assert.equal(text, `{{cite:${id}}}`, "what is not resolved stays visible");
    return problems[0]?.code;
  });
  assert.deepEqual(codes, ["artifact_drifted", "field_missing", "entity_unknown"]);
  assert.equal(render("S-0001").text, "{{cite:S-0001}}");
});

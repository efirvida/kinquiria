import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

/**
 * The renderer loads the mockups' stylesheets together, and a mockup page loads only some of them. A selector two of them
 * give rules to is a mix in the application that no page shows: each selector belongs to one stylesheet.
 */
const mockups = new URL("../../../docs/design/mockups/", import.meta.url);
const renderer = new URL("../src/renderer/", import.meta.url);

interface Sheet {
  readonly name: string;
  readonly css: string;
}

/** Splits at the commas that are not inside parentheses, brackets or quotes. */
const selectorsOf = (list: string): string[] =>
  (list.match(/(?:\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|\[[^\]]*\]|"[^"]*"|[^,([])+/g) ?? [])
    .map((selector) => selector.replace(/\s+/g, " ").trim())
    .filter((selector) => selector !== "");

/** What a stylesheet gives rules to, each with the at-rules around it. `:root` holds everyone's custom properties, so there it is the property. */
function targets(css: string): Set<string> {
  const found = new Set<string>();
  const around: string[] = [];
  let text = "";
  const tokens = css
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .match(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[{};]|[^{};"']+/g);
  for (const token of tokens ?? []) {
    if (token === "{") {
      const head = text.replace(/\s+/g, " ").trim();
      const context = around.filter((outer) => outer.startsWith("@")).join(" ");
      if (
        !context.includes("@keyframes") &&
        (!head.startsWith("@") || head.startsWith("@keyframes"))
      )
        for (const selector of selectorsOf(head))
          if (selector !== ":root") found.add(`${context} ${selector}`.trim());
      around.push(head);
      text = "";
    } else if (token === "}" || token === ";") {
      const property = /^\s*([\w-]+)\s*:/.exec(text)?.[1];
      if (around.at(-1) === ":root" && property !== undefined)
        found.add(`${around.join(" ")} ${property}`);
      if (token === "}") around.pop();
      text = "";
    } else text += token;
  }
  return found;
}

/** Every selector with rules in more than one stylesheet, and which ones. */
function givenTwice(sheets: readonly Sheet[]): string[] {
  const owners = new Map<string, Set<string>>();
  for (const { name, css } of sheets)
    for (const target of targets(css))
      owners.set(target, (owners.get(target) ?? new Set()).add(name));
  return [...owners]
    .filter(([, names]) => names.size > 1)
    .map(([target, names]) => `${target} is in ${[...names].join(" and ")}`);
}

/** The mockups' stylesheets that a file of the renderer imports. */
const imported = readdirSync(renderer, { recursive: true, encoding: "utf8" })
  .filter((file) => /\.(css|tsx?)$/.test(file))
  .flatMap((file) =>
    [
      ...readFileSync(new URL(file.replaceAll("\\", "/"), renderer), "utf8").matchAll(
        /(?:@import url\(|from )"[./]*docs\/design\/mockups\/([\w-]+\.css)/g,
      ),
    ].map((found) => found[1] as string),
  );

/** The pages that load a stylesheet. Two stylesheets with the same pages are never seen apart, so they count as one. */
const pages = readdirSync(mockups).filter((file) => file.endsWith(".html"));
const loadedBy = (sheet: string) =>
  pages.filter((page) => readFileSync(new URL(page, mockups), "utf8").includes(`href="${sheet}"`));

const read = (name: string) => readFileSync(new URL(name, mockups), "utf8");

test("no selector has rules in two of the mockups' stylesheets that the application loads together", () => {
  const together = new Map<string, Sheet>();
  for (const name of new Set(imported)) {
    const key = loadedBy(name).join(" ");
    const other = together.get(key);
    together.set(key, {
      name: other ? `${other.name} + ${name}` : name,
      css: `${other?.css ?? ""}\n${read(name)}`,
    });
  }
  assert.ok(together.size > 30, "the stylesheets were found");
  assert.deepEqual(givenTwice([...together.values()]), []);
});

test("every stylesheet the application takes from the mockups is drawn by a page", () => {
  assert.deepEqual(
    imported.filter((name) => loadedBy(name).length === 0),
    [],
  );
});

test("a selector given twice is named, with its stylesheets", () => {
  const sheet = (name: string, css: string): Sheet => ({ name, css });
  assert.deepEqual(
    givenTwice([
      sheet("a.css", ".src { color: red; } .note, .other { margin: 0; }"),
      sheet(
        "b.css",
        '/* .other { } */ .x:is(.src, .y), .quoted::after { content: "} .src {"; }\n.note { display: flex; }',
      ),
    ]),
    [".note is in a.css and b.css"],
  );
  assert.deepEqual(
    givenTwice([
      sheet("a.css", "@media print { .job { gap: 1px; } } .job { gap: 2px; }"),
      sheet("b.css", "@media print { .job { gap: 3px; } }"),
    ]),
    ["@media print .job is in a.css and b.css"],
  );
  assert.deepEqual(
    givenTwice([
      sheet("a.css", ":root { --a: 1px; --b: 2px; }"),
      sheet("b.css", ":root { --b: 3px; }\n@keyframes spin { to { top: 0; } }"),
      sheet("c.css", "@keyframes spin { to { left: 0; } }"),
    ]),
    [":root --b is in a.css and b.css", "@keyframes spin is in b.css and c.css"],
  );
});

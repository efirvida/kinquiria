import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { contrast } from "../src/renderer/appearance/schemes.ts";

const css = readFileSync(new URL("../../../docs/design/tokens.css", import.meta.url), "utf8");
/** The colours that a rule of the style sheet gives. */
function colours(selector: string): Record<string, string> {
  const from = css.indexOf(`${selector} {`);
  assert.notEqual(from, -1, selector);
  const body = css.slice(from, css.indexOf("}", from));
  return Object.fromEntries(
    [...body.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map(([, name, value]) => [name, value]),
  );
}

test("with high contrast, text is at least 7:1 on every surface it is on, and lines 3:1", () => {
  const light = { ...colours(":root"), ...colours(':root[data-contrast="high"]') };
  const strong = colours(':root[data-contrast="high"][data-theme="dark"]');
  const dark = { ...light, ...colours(':root[data-theme="dark"]'), ...strong };
  // The same when it is the computer that says that the theme is dark.
  assert.deepEqual(colours(':root[data-contrast="high"]:not([data-theme])'), strong);
  for (const all of [light, dark]) {
    const least = (name: string, on: readonly string[], ratio: number) => {
      for (const surface of on) {
        const is = contrast(all[name] as string, all[surface] as string);
        assert.ok(is >= ratio, `${name} on ${surface}: ${is.toFixed(2)}`);
      }
    };
    const surfaces = ["paper", "surface", "sunken"];
    const roles = ["primary", "agent", "supported", "refuted", "inconclusive", "not-run"];
    const soft = roles.map((role) => `${role}-soft`);
    for (const ink of ["ink", "ink-muted", "ink-faint"]) least(ink, [...surfaces, ...soft], 7);
    for (const role of roles) least(role, [...surfaces, `${role}-soft`], 7);
    for (const role of ["primary", "agent"]) least(`on-${role}`, [role, `${role}-hover`], 7);
    for (const n of [1, 2, 3, 4, 5, 6]) least(`author-${n}`, surfaces, 7);
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) least(`series-${n}`, surfaces, 4.5);
    least("border", surfaces, 3);
    least("border-strong", surfaces, 4.5);
  }
});

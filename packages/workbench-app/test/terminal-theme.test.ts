import assert from "node:assert/strict";
import { test } from "node:test";
import { SCHEMES, terminalTheme } from "../src/renderer/appearance/schemes.ts";

const channels = (hex: string) =>
  [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];

test("what a program prints in red, green or blue is so in every scheme", () => {
  for (const scheme of SCHEMES) {
    const theme = terminalTheme(scheme) as unknown as Record<string, string>;
    const most = (name: string) => {
      const all = channels(theme[name] as string);
      return all.indexOf(Math.max(...all));
    };
    if (scheme.terminal === undefined) assert.equal(most("red"), 0, `${scheme.id} ${theme.red}`);
    assert.equal(most("green"), 1, `${scheme.id} ${theme.green}`);
    assert.equal(most("blue"), 2, `${scheme.id} ${theme.blue}`);
    const names = ["red", "green", "yellow", "blue", "magenta", "cyan"];
    assert.equal(new Set(names.map((name) => theme[name])).size, names.length, scheme.id);
    for (const colour of Object.values(theme)) assert.match(colour, /^#[0-9a-f]{6,8}$/i, scheme.id);
  }
});

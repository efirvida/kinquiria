import assert from "node:assert/strict";
import { test } from "node:test";
import { pageColour } from "../src/renderer/views/reader/page-colours.ts";

const change = pageColour({ ink: "#e5e7e9", paper: "#1b1f22" });

test("in a dark theme the page's black becomes the text and its white the paper", () => {
  assert.equal(change("#000000"), "#e5e7e9");
  assert.equal(change("#ffffff"), "#1b1f22");
});

test("a coloured text keeps its hue and gets lighter; a pale fill gets dark", () => {
  const red = change("#990000") as string;
  const channel = (hex: string, at: number) => Number.parseInt(hex.slice(at, at + 2), 16);
  assert.ok(channel(red, 1) > 0x99, red);
  assert.ok(channel(red, 1) > channel(red, 3) && channel(red, 1) > channel(red, 5), red);
  const tint = change("#cce0ff") as string;
  assert.ok(channel(tint, 1) < 0x90 && channel(tint, 5) > channel(tint, 1), tint);
});

test("what is not a plain colour is left as it is", () => {
  const pattern = { pattern: true };
  assert.equal(change(pattern), pattern);
  assert.equal(change("rgba(0,0,0,0)"), "rgba(0,0,0,0)");
});

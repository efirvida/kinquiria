import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BUILT_IN_SCHEMES, CLASSIC_SCHEMES } from "../../workbench-server/dist/methods.js";
import {
  BUILT_IN,
  CLASSICS,
  chosenScheme,
  contrast,
  lowestToken,
  monacoTheme,
  resolve,
  SCHEMES,
  schemeOf,
  schemeProperties,
  TOKEN_ROLES,
} from "../src/renderer/appearance/schemes.ts";

/** ADR-0065 table 1: every token on the editor background, per scheme, in the order of TOKEN_ROLES. */
const TABLE_1: Record<string, number[]> = {
  light: [16.39, 6.18, 9.49, 9.24, 5.99, 6.13, 6.08, 9.49, 6.18],
  dark: [13.38, 6.35, 8.8, 9.12, 6.88, 7.38, 6.64, 8.8, 6.35],
  black: [11.23, 6.83, 8.33, 10.8, 13.66, 12.36, 10.79, 10.31, 11.23],
  "hc-dark": [21.0, 10.93, 10.53, 13.92, 15.9, 15.17, 10.47, 10.84, 14.46],
  "hc-light": [21.0, 9.04, 9.13, 9.85, 9.08, 9.4, 10.42, 10.15, 12.96],
  "dark-plus": [11.25, 5.0, 5.65, 9.81, 6.31, 9.81, 11.8, 8.18, 11.89],
  monokai: [13.94, 3.03, 3.93, 5.23, 10.44, 5.23, 9.58, 9.01, 13.94],
  "solarized-dark": [4.75, 2.79, 4.69, 3.3, 4.75, 3.3, 4.08, 4.68, 4.75],
  "solarized-light": [4.13, 2.48, 2.97, 4.21, 2.93, 4.21, 3.41, 2.98, 4.13],
  dracula: [13.36, 3.03, 5.97, 5.9, 12.74, 5.9, 10.38, 10.29, 13.36],
  "github-dark": [12.26, 6.15, 7.51, 9.73, 12.31, 9.73, 9.72, 9.77, 12.26],
  "github-light": [14.65, 4.55, 5.36, 7.59, 12.81, 7.59, 5.05, 7.39, 14.65],
};
const HIGH = ["hc-dark", "hc-light"].map((id) => schemeOf(id));

describe("the schemes of ADR-0065", () => {
  it("are the ids the server accepts", () => {
    assert.deepEqual(
      BUILT_IN.map((s) => s.id),
      [...BUILT_IN_SCHEMES],
    );
    assert.deepEqual(
      CLASSICS.map((s) => s.id),
      [...CLASSIC_SCHEMES],
    );
    assert.equal(new Set(SCHEMES.map((s) => s.id)).size, SCHEMES.length);
  });

  it("reproduce every contrast of the ADR's table 1", () => {
    for (const scheme of SCHEMES) {
      const expected = TABLE_1[scheme.id];
      assert.ok(expected, scheme.id);
      TOKEN_ROLES.forEach((role, at) => {
        const ratio = contrast(scheme[role], scheme.bg);
        assert.ok(
          Math.abs(ratio - (expected[at] as number)) < 0.011,
          `${scheme.id} ${role}: ${ratio.toFixed(3)} vs ${expected[at]}`,
        );
      });
      assert.equal(lowestToken(scheme).toFixed(2), Math.min(...expected).toFixed(2), scheme.id);
    }
  });

  it("high contrast: every colour is at least 7:1 on the background, and every token on the selection", () => {
    for (const scheme of HIGH) {
      assert.ok(scheme?.hc);
      const s = resolve(scheme);
      for (const role of TOKEN_ROLES)
        assert.ok(contrast(s[role], s.bg) >= 7, `${s.id} ${role} on the background`);
      for (const role of TOKEN_ROLES)
        assert.ok(contrast(s[role], s.selection) >= 7, `${s.id} ${role} on the selection`);
      const others = [
        s.lineNumber,
        s.lineNumberActive,
        ...s.brackets,
        s.added,
        s.modified,
        s.deleted,
        s.error,
        s.warning,
        s.cursor,
        s.focus,
      ];
      assert.equal(s.brackets.length, 6);
      for (const colour of others) assert.ok(contrast(colour, s.bg) >= 7, `${s.id} ${colour}`);
    }
  });

  it("high contrast: the background and the text are pure, and the diff colours are not red and green", () => {
    const dark = schemeOf("hc-dark");
    const light = schemeOf("hc-light");
    assert.deepEqual([dark?.bg, dark?.text], ["#000000", "#ffffff"]);
    assert.deepEqual([light?.bg, light?.text], ["#ffffff", "#000000"]);
    for (const s of [dark, light]) {
      assert.notEqual(s?.added, s?.deleted);
      assert.notEqual(s?.string, s?.error);
    }
  });

  it("only the two high contrast schemes claim 7:1, and none of the others reaches it by accident", () => {
    for (const scheme of SCHEMES.filter((s) => !s.hc))
      assert.ok(lowestToken(scheme) < 7, `${scheme.id} would be high contrast`);
  });

  it("the default of a mode is black in dark and light in light", () => {
    assert.equal(chosenScheme("default", "dark").id, "black");
    assert.equal(chosenScheme("default", "light").id, "light");
    assert.equal(chosenScheme("dracula", "light").id, "dracula");
    assert.equal(chosenScheme("gone", "dark").id, "black");
  });

  it("make a Monaco theme with the scheme's background, base and six bracket colours", () => {
    const hc = monacoTheme(schemeOf("hc-dark") as never);
    assert.equal(hc.base, "vs-dark");
    assert.equal(hc.colors["editor.background"], "#000000");
    assert.equal(hc.colors["editorBracketHighlight.foreground6"], "#8fb8ff");
    assert.equal(hc.colors.focusBorder, "#ffffff");
    const solarized = monacoTheme(schemeOf("solarized-light") as never);
    assert.equal(solarized.base, "vs");
    assert.equal(solarized.colors["editor.background"], "#fdf6e3");
    assert.equal(
      monacoTheme(schemeOf("dracula") as never).colors["editorBracketHighlight.foreground3"],
      "#f8f8f2",
    );
  });

  it("black gives the coloured text of outputs its own red and white; the others leave the theme's", () => {
    assert.equal(schemeProperties(schemeOf("black") as never)["--ansi-red"], "#ff00ff");
    assert.equal(schemeProperties(schemeOf("hc-dark") as never)["--ansi-red"], undefined);
  });

  it("black keeps the owner's own colours for the marks, the minimap and the scroll bar", () => {
    const { colors } = monacoTheme(schemeOf("black") as never);
    assert.deepEqual(
      [
        "editor.background",
        "editorGutter.addedBackground",
        "editorGutter.modifiedBackground",
        "editorGutter.deletedBackground",
        "minimap.background",
        "minimapGutter.addedBackground",
        "scrollbarSlider.background",
        "scrollbarSlider.activeBackground",
      ].map((key) => colors[key]),
      ["#000000", "#ff0088", "#0000ff", "#00ff00", "#252525", "#00ff7b", "#c97554", "#62fa1b"],
    );
  });

  it("set the --syn-* and --code-* properties from the scheme", () => {
    const props = schemeProperties(schemeOf("hc-dark") as never);
    assert.equal(props["--syn-cmd"], "#ffa24d");
    assert.equal(props["--code-bg"], "#000000");
    assert.equal(props["--code-fg"], "#ffffff");
  });
});

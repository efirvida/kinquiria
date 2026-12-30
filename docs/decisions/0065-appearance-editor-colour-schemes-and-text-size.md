# ADR-0065 — Appearance: a high-contrast editor colour scheme, the size of the interface and the size of the editor font are personal settings

**Date:** 2026-11-25
**Status:** Accepted on 2026-11-25, under the maintainer's standing instruction to proceed without asking. Drafted for the maintainer's requests of the same day; the maintainer reviews the mockup [`settings-appearance.html`](../design/mockups/settings-appearance.html) and may change any value below. No app code exists yet.
**Amends:** [ADR-0013](0013-desktop-workbench.md) decision 14 (a third kind of setting that has no project level) and the Settings section list (Appearance gets a page). Builds on [ADR-0060](0060-project-files-open-in-one-viewer-per-type-and-are-editable.md) (Monaco is the text editor).

## Context

The researchers who use the app have eyesight problems, so legibility is a requirement, not a polish. The maintainer asked, on 2026-11-25, for three things:

1. **An editor colour scheme.** In dark mode the default is a high-contrast scheme with a pure black editor background, close to the maintainer's VS Code (`editor.background` `#000000`, white text, saturated tokens, bracket pairs coloured, no red/green pair carrying meaning, every foreground at least 7:1 on black). Light mode keeps today's light scheme. Later, the classic schemes (Dark+, Monokai, Solarized Dark and Light, Dracula, GitHub Dark and Light, a high-contrast light) are options that can be installed.
2. **The size of the whole interface**, as a user setting.
3. **The size of the editor font**, as a user setting.

What the code does today:

- `docs/design/tokens.css` holds the palette. A theme is `:root` (light) or `[data-theme="dark"]`; `theme.ts` stores `light | dark | system` in `localStorage` under `gs-theme` and sets the attribute before first paint.
- The editor takes its colours from the tokens (`ui/TextEditor.tsx`, `applyTheme`): `editor.background` is `--surface`, the text is `--ink`, tokens come from `--syn-cmd`, `--syn-math`, `--syn-brace` plus `--supported`, `--inconclusive` and `--primary`. It reads its size from `--code-size` (13.5 px).
- **Every size in the tokens is in `px`** (`--text-xs … --text-3xl`, `--s-1 … --s-8`, `--code-size`, 29 declarations in `tokens.css`), and controls have fixed pixel heights in the mockups (`.btn` 28 px, `.btn-sm` 24 px, tree rows 30 px). Changing the root `font-size` therefore scales nothing today.
- Settings live in `packages/workbench-server/src/settings.ts` (keys in `SETTING_KEYS`, `methods.ts`), with `user` and `project` scopes; the agent cannot change them (ADR-0013 decision 14).
- The contrast of today's schemes was never measured. Measured now (table 1): the light scheme's lowest token is **5.99:1** and the dark scheme's **6.35:1**, which pass WCAG AA (4.5:1) but not the 7:1 (AAA) the maintainer asks for.

## Decision

### 1. Three personal settings, stored in the user's settings, with no project level

| Key | Values | Default |
|---|---|---|
| `appearance.theme` | `system`, `light`, `dark` | `system` |
| `appearance.interfaceScale` | `85`, `100`, `115`, `130`, `150` (percent) | `100` |
| `appearance.editorFontSize` | integer, 10 to 32 (px) | `14` |
| `appearance.editorScheme` | a scheme id (decision 4) | `default` (resolved per mode, decision 4) |

- They are added to `SETTING_KEYS` and `settings.ts` and read and written by the existing `settings.get` and `settings.set`, with **scope `user` only**: `settings.set` with scope `project` for an `appearance.*` key is rejected with `InvalidParams`. Appearance is a property of the person's eyes and screen, not of the project, so a project file shared with a collaborator must never impose a size or a scheme on them. This is a third kind of setting next to ADR-0013's "user defaults and project overrides" and its "credentials have one level".
- The agent cannot change them (the same rule as every setting).
- **First paint.** The renderer cannot wait for a server call to choose colours and sizes, so, as `gs-theme` does today, the renderer mirrors the four values into `localStorage` (`gs-theme` stays; `gs-interface-scale`, `gs-editor-font-size`, `gs-editor-scheme` are added) and applies them before the first paint. The server's value is the truth: on start the renderer reads `settings.get`, and if it differs it writes the mirror and applies the value. A cleared `localStorage` costs one frame of defaults, never a lost setting.
- The mockup page draws no scope switch (the scope bar of the sibling pages): there is nothing to override per project, and the page says so in its header.

### 2. Interface size: a zoom factor, not the root font size

- Values: **85, 100, 115, 130, 150 %**. They are a fixed list, not a free slider, so each value is tested and a person can say which one they use. 100 % is today's interface.
- **Implementation: the shell's zoom factor.** In Electron, the main process calls `webContents.setZoomFactor(percent / 100)` when the window is created and when the setting changes (the renderer asks through the existing preload bridge; no new channel type, no `contextBridge` exposure of Electron objects). In the browser build (Vite dev server, web deploy) the same value is applied with the CSS `zoom` property on `<html>`.
- **Why not "root `font-size` so `rem` scales".** It was the first idea, and it does not work on this code: sizes are `px` everywhere (see Context), so it would scale only text that is already `rem`, and controls would stay the same height while their text grew. Converting every token and every fixed height to `rem` is a rewrite of the design system with a regression risk in every screen. A zoom factor scales text, spacing, icons, control heights, borders and images together, which is what "the size of the whole interface" means to a person who cannot read small text, and it keeps the mockups' pixel geometry true at 100 %.
- **What scales:** everything in the window: text, icons, spacing, controls, panels, the activity bar, tables, the editor (Monaco and its minimap, because the zoom factor applies to the page it lives in), PDF pages and images (their own zoom multiplies with it).
- **What does not scale, and why:** the operating system's window frame, menu bar and context menus on platforms that draw them natively (the OS owns them: the person uses the OS's own size setting); OS notifications (drawn by the OS); the OS file dialogs; the text in the OS title bar. Nothing else is exempt.
- **Layout.** At 150 % a 1440 px-wide window has 960 CSS px of room. The side panel and the dock already have collapsed forms; below 960 CSS px the app is out of scope here (there is no narrow-window design yet), so the setting shows the CSS width left at the chosen size, and the page warns when it is under 1000. This is stated, not designed; see open items.
- **Keyboard.** Ctrl/⌘ `+`, `-`, `0` step through the five values and reset to 100 % (Electron's own zoom accelerators are bound to the same setting, so there is one zoom, not two). The Reader's PDF zoom is a different, per-document zoom and keeps its own keys.

### 3. Editor font size: 10 to 32 px, and the notebook follows it

- Range **10 to 32 px, step 1**, default **14** (today 13.5, rounded so the stepper shows an integer; the difference is under half a pixel). A stepper with a number field, `-` and `+` buttons, and a live preview (the Preview block of the page). Values outside the range are clamped, not refused.
- It sets `fontSize` on Monaco and `--code-size` for the renderer. The line height is the font size times 1.5 (today 21 px for 13.5 px is 1.56), so it scales with the text.
- **Applies to:** the text editor (Files, ADR-0060), the manuscript source (a viewer of Files), the diff editor, **notebook code cells and their output text**, and Markdown/raw cell sources in edit mode. One setting for every place where a person reads or writes code, so a researcher who needs 20 px does not have to find five settings. It does not change the notebook's rendered Markdown text (that is body text and follows the interface size) nor the terminal-like trace blocks of the agent (UI text, interface size).
- The size is in CSS px **before** the interface size: effective size = font size × interface size. The page shows the effective size beside the stepper (for example "14 px × 115 % = 16.1 px on screen").

### 4. Editor colour schemes

A **scheme** is a named set of colours for the editor and for the app's `--syn-*` tokens. Schemes are data (JSON), not code.

| Id | Name | Mode | Built in | Meets 7:1 |
|---|---|---|---|---|
| `light` | Light | light | yes | no (5.99:1, today's scheme) |
| `dark` | Dark | dark | yes | no (6.35:1, today's dark scheme, kept) |
| `black` | Black | dark | yes | no (6.83:1; the dark default since 2026-12-23) |
| `hc-dark` | High contrast dark | dark | yes | **yes** |
| `hc-light` | High contrast light | light | yes | **yes** |
| `dark-plus` | Dark+ | dark | installable | no |
| `monokai` | Monokai | dark | installable | no |
| `solarized-dark` | Solarized Dark | dark | installable | no |
| `solarized-light` | Solarized Light | light | installable | no |
| `dracula` | Dracula | dark | installable | no |
| `github-dark` | GitHub Dark | dark | installable | no |
| `github-light` | GitHub Light | light | installable | no |

- **Default.** `appearance.editorScheme` holds `default` until the person picks one. `default` means `hc-dark` when the resolved app theme is dark and `light` when it is light, so *System* follows the operating system and the editor follows it. A card is marked **Default** for the current mode. Choosing a scheme stores its id; choosing the card marked Default stores `default` again.
- **A scheme and the app theme are separate.** The scheme colours the editor surface and the syntax tokens only. The rest of the interface (panels, text, buttons) stays in the theme's tokens. A dark scheme in the light theme (or the reverse) is allowed: it is a person's choice, shown honestly, and the editor is a contained rectangle. The scheme cards of the current mode come first and the others follow.
- **Installable.** The four built-in schemes ship in the app. The seven classic ones are listed under *More schemes*, each with *Install*; installing copies the bundled scheme file into `~/.kinquiria/themes/` (the app-owned home of ADR-0013 decisions 26 to 28, `KINQUIRIA_HOME`) and makes the card selectable; *Remove* deletes the file and, if it was selected, falls back to `default`. They are bundled data, so *Install* needs no network. A scheme the person writes (a VS Code theme file) is **not decided** (open items).
- **What "high contrast" guarantees** (`hc-dark`, `hc-light`), checked by the script in the appendix and rerun by a test when the schemes are built:
  - every token foreground is at least **7:1** on the editor background, and also on the selection background;
  - the editor background is `#000000` (dark) and `#ffffff` (light), the text `#ffffff` and `#000000`;
  - **no red/green pair carries a meaning.** Syntax uses six hues that are separable for the common colour vision types (orange, cyan, lime, gold, magenta, blue) and also differ in weight or style (comments italic, commands medium); the diff gutter and minimap use added = cyan, modified = gold, deleted = pink, **and** a different shape (a bar, a dot, a triangle), so meaning never rests on hue alone. Errors are drawn with a wavy underline and a gutter icon, warnings with a dotted underline, so a red/yellow difference is not needed;
  - bracket pairs are coloured with six colours, each at least 7:1, and the matching bracket has a 1 px box in the text colour;
  - the cursor, the focus border and the selection boundary are the text colour (21:1), 2 px thick.
- The contrast of the classic schemes is **not** a guarantee and is shown honestly: the page labels them *Classic* and the ADR table lists their lowest token (Solarized Light's comment is 2.48:1). They are options a person asks for; the default for nobody.

### 5. How a scheme maps to Monaco and to the `--syn-*` tokens

- `applyTheme()` in `TextEditor.tsx` stops reading `--surface`, `--ink` and so on directly. It reads the **resolved scheme** (the JSON) and calls `monaco.editor.defineTheme` with `base` `vs-dark` (a dark background) or `vs` (a light one, and `hc-black` is not used because Monaco's own high-contrast base overrides token colours), `inherit: true`, rules, and `colors`:
  - `text` → `editor.foreground`, rule `""`; `comment` → rule `comment` (italic); `command` → `keyword`, `keyword.control`; `math` → `keyword.math`, `string.math`; `string` → `string`; `number` → `number`; `function` → `type.property`; `type` → `type.identifier`; `brace` → `delimiter`, `delimiter.bracket`;
  - `bg` → `editor.background`, `editorWidget.background`, `editorSuggestWidget.background`; selection → `editor.selectionBackground`, `editor.inactiveSelectionBackground`; line numbers, cursor, indent guides, `editorBracketHighlight.foreground1…6` (the six colours; today they are all `--syn-brace`), `editorBracketMatch.border`, `editorGutter.addedBackground`, `modifiedBackground`, `deletedBackground`, `minimapGutter.*`, `editorError.foreground`, `editorWarning.foreground`.
- **The app's `--syn-*` tokens follow the scheme** wherever code is drawn outside Monaco (the mockups' `.tk-*` classes: `--syn-cmd`, `--syn-math`, `--syn-brace`, `--syn-comment`; the agent's code blocks, the LaTeX/Python previews). The renderer sets these four custom properties, and the new `--code-bg` and `--code-fg`, on the editor surfaces (`.ed-scroll`, notebook cells, code blocks) from the scheme, so a scheme never leaks into the panels around the editor. When the scheme is `default` for the mode, the values are today's tokens, so the light theme's look does not change at all.
- Monaco is the only engine that uses a full scheme. CodeMirror (if any view still uses it) and the Markdown code blocks use the five token colours.

### 6. A deliberate, named difference from two mockups

The black editor background (`#000000` in the dark theme, from the default `hc-dark`) is **a deliberate difference** from [`files-text.html`](../design/mockups/files-text.html) and [`files-manuscript.html`](../design/mockups/files-manuscript.html), whose editor surface is `--surface` (`#1b1f22` in dark). It is the maintainer's request of 2026-11-25. By [the rule that a screen follows its mockup](../../ARCHITECTURE.md#the-mockups-are-the-specification), this ADR is the justification that `tests/ui/parity-allowlist.json` must cite, naming those two files and the element: the editor surface and its token colours (`.ed-scroll`, `.code .tk-*`) in the **dark theme**. The light theme is unchanged and still matches. The mockups are not edited (the maintainer may ask for dark variants later). The notebook's mockups (`notebook*.html`) draw code cells on `--sunken`/`--surface`; the same difference applies to code cells in the dark theme and is added to the allowlist when the notebook follows the scheme.

### 7. What is not decided

- Whether a person can bring their own scheme (a VS Code `*.json` theme or a `.tmTheme`), and where the file is validated. The installable directory makes it possible; nothing is built for it.
- How the classic schemes are distributed later (bundled, a Pi package, as ADR-0013 decisions 26 to 28 do for plugins, or a download). This ADR bundles them.
- A high-contrast **interface** (not only the editor): borders, focus rings and muted text of the panels measured against 7:1. Today's tokens are not measured. A separate measurement and ADR.
- Whether the light scheme's 5.99:1 should be lifted to 7:1. The maintainer said the light mode keeps the current scheme; `hc-light` is the option for those who need more.
- Reduced motion, a minimum click target at 85 %, and an OS-driven scale ("follow the system's text size").
- The behaviour below 1000 CSS px of width at 130–150 % (a narrow layout).

## Consequences

- **Positive:** a person with low vision can pick 150 % and a 24 px editor in one page and keep both, and the default editor in the dark theme is a scheme with a measured 10.5:1 minimum. One page, personal, never imposed by a project file.
- **Negative:** the zoom factor shrinks the usable CSS width, so 150 % on a laptop leaves narrow panels; the side panel and dock may need a collapsed default at that size. A scheme in a theme it was not made for can look odd (a light scheme in the dark theme is a bright rectangle). Today's light and dark schemes do not meet 7:1; the ADR says so and does not fix it.
- **Neutral:** the editor in the dark theme changes from `#1b1f22` to `#000000` for everyone on the next release, unless they choose *Dark*. The maintainer decides whether to keep that as the default (it is their request).
- **Tests when built:** a node test computes every contrast of the two high-contrast schemes from the JSON and fails below 7:1; a Playwright journey sets each of the five scales and the font size and reads Monaco's `fontSize` and the zoom factor, and photographs the page and the editor in both themes.

## Open items

1. Mockup pages for the **Editor and LaTeX** and **About** rows of the side panel (they still have `href="#"`).
2. The narrow-window layout for 130–150 %.
3. Whether the notebook's rendered Markdown should follow the editor size (decided: no, interface size).
4. Whether *Dark* (today's dark scheme) stays as an option next to `hc-dark`. This ADR keeps it so no one loses the look they have.
5. The maintainer measured the modified blue `#0000ff` at 2.4:1 and the minimap deleted `#770909` at 1.3:1; computed here: **2.44:1** and **1.83:1** (both on `#000000`). The first agrees; the second is 1.83:1 on pure black, so 1.3:1 may have been measured on another background. Both fail 7:1, and both are replaced in `hc-dark` (cyan `#5fe3ff` 13.92:1 for added, gold `#ffd84a` 15.17:1 for modified, pink `#ff8fd0` 10.09:1 for deleted).

## Contrast tables

WCAG relative luminance, ratio = (L1 + 0.05) / (L2 + 0.05), computed by the script in the appendix. "Light" and "Dark" are today's tokens (the two `mix` values are `color-mix(in srgb, …)` as in `tokens.css`). Text = the plain ink; the columns are the editor token roles of decision 5.

**Table 1: token foregrounds on the editor background.**

| Scheme | Background | text | comment | command | math | string | number | function | type | brace | Lowest | Meets 7:1 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `light` | `#ffffff` | 16.39 | 6.18 | 9.49 | 9.24 | 5.99 | 6.13 | 6.08 | 9.49 | 6.18 | **5.99** | no |
| `dark` | `#1b1f22` | 13.38 | 6.35 | 8.80 | 9.12 | 6.88 | 7.38 | 6.64 | 8.80 | 6.35 | **6.35** | no |
| `black` | `#000000` | 11.23 | 6.83 | 8.33 | 10.80 | 13.66 | 12.36 | 10.79 | 10.31 | 11.23 | **6.83** | no |
| `hc-dark` | `#000000` | 21.00 | 10.93 | 10.53 | 13.92 | 15.90 | 15.17 | 10.47 | 10.84 | 14.46 | **10.47** | yes |
| `hc-light` | `#ffffff` | 21.00 | 9.04 | 9.13 | 9.85 | 9.08 | 9.40 | 10.42 | 10.15 | 12.96 | **9.04** | yes |
| `dark-plus` | `#1e1e1e` | 11.25 | 5.00 | 5.65 | 9.81 | 6.31 | 9.81 | 11.80 | 8.18 | 11.89 | **5.00** | no |
| `monokai` | `#272822` | 13.94 | 3.03 | 3.93 | 5.23 | 10.44 | 5.23 | 9.58 | 9.01 | 13.94 | **3.03** | no |
| `solarized-dark` | `#002b36` | 4.75 | 2.79 | 4.69 | 3.30 | 4.75 | 3.30 | 4.08 | 4.68 | 4.75 | **2.79** | no |
| `solarized-light` | `#fdf6e3` | 4.13 | 2.48 | 2.97 | 4.21 | 2.93 | 4.21 | 3.41 | 2.98 | 4.13 | **2.48** | no |
| `dracula` | `#282a36` | 13.36 | 3.03 | 5.97 | 5.90 | 12.74 | 5.90 | 10.38 | 10.29 | 13.36 | **3.03** | no |
| `github-dark` | `#0d1117` | 12.26 | 6.15 | 7.51 | 9.73 | 12.31 | 9.73 | 9.72 | 9.77 | 12.26 | **6.15** | no |
| `github-light` | `#ffffff` | 14.65 | 4.55 | 5.36 | 7.59 | 12.81 | 7.59 | 5.05 | 7.39 | 14.65 | **4.55** | no |

**Table 2: the other foregrounds of the high-contrast schemes.**

`hc-dark`: other foregrounds on `#000000`
| Role | Colour | Ratio |
|---|---|---|
| line number | `#b8b8b8` | 10.59 |
| active line number | `#ffffff` | 21.00 |
| bracket 1 | `#ffd84a` | 15.17 |
| bracket 2 | `#f09bff` | 10.84 |
| bracket 3 | `#5fe3ff` | 13.92 |
| bracket 4 | `#ffa24d` | 10.53 |
| bracket 5 | `#b6f26b` | 15.90 |
| bracket 6 | `#8fb8ff` | 10.47 |
| diff added | `#5fe3ff` | 13.92 |
| diff modified | `#ffd84a` | 15.17 |
| diff deleted | `#ff8fd0` | 10.09 |
| error | `#ff9a9a` | 10.34 |
| warning | `#ffd84a` | 15.17 |
| cursor | `#ffffff` | 21.00 |
| focus border | `#ffffff` | 21.00 |

On the selection `#0a2463`:  text 14.53, comment 7.56, command 7.28, math 9.63, string 11.00, number 10.50, function 7.24, type 7.50, brace 10.00

`hc-light`: other foregrounds on `#ffffff`
| Role | Colour | Ratio |
|---|---|---|
| line number | `#4a4a4a` | 8.86 |
| active line number | `#000000` | 21.00 |
| bracket 1 | `#5c4200` | 9.40 |
| bracket 2 | `#6b1a7d` | 10.15 |
| bracket 3 | `#00457a` | 9.85 |
| bracket 4 | `#7a3300` | 9.13 |
| bracket 5 | `#0b5428` | 9.08 |
| bracket 6 | `#1633a0` | 10.42 |
| diff added | `#00457a` | 9.85 |
| diff modified | `#5c4200` | 9.40 |
| diff deleted | `#8f1a66` | 8.37 |
| error | `#a40000` | 8.14 |
| warning | `#5c4200` | 9.40 |
| cursor | `#000000` | 21.00 |
| focus border | `#000000` | 21.00 |

On the selection `#e3eeff`:  text 17.94, comment 7.73, command 7.80, math 8.41, string 7.76, number 8.03, function 8.90, type 8.67, brace 11.07

Maintainer VS Code: modified #0000ff on #000000 2.44  minimap deleted #770909 1.83
 Palette colour-blind check inputs:

## Appendix: the script

```python
def lin(c):
    c /= 255
    return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
def lum(h):
    h = h.lstrip('#'); r, g, b = (int(h[i:i+2], 16) for i in (0, 2, 4))
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
def ratio(a, b):
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)
def mix(a, b, p):
    a = a.lstrip('#'); b = b.lstrip('#')
    return '#' + ''.join('%02x' % round(int(a[i:i+2], 16) * p / 100 + int(b[i:i+2], 16) * (100 - p) / 100) for i in (0, 2, 4))
TOK = ['text', 'comment', 'command', 'math', 'string', 'number', 'function', 'type', 'brace']
S = {
 'light':          dict(bg='#ffffff', text='#1c2024', comment='#5b626a', command=mix('#1c2024','#9a5432',45), math=mix('#1c2024','#4f6577',40), string='#2a7046', number='#875800', function='#0d6e69', type=mix('#1c2024','#9a5432',45), brace='#5b626a'),
 'dark':           dict(bg='#1b1f22', text='#e5e7e9', comment='#9aa1a8', command=mix('#e5e7e9','#d98b63',45), math=mix('#e5e7e9','#93a9bc',40), string='#5cb980', number='#d9a441', function='#3db5ac', type=mix('#e5e7e9','#d98b63',45), brace='#9aa1a8'),
 'hc-dark':        dict(bg='#000000', text='#ffffff', comment='#b3bcc6', command='#ffa24d', math='#5fe3ff', string='#b6f26b', number='#ffd84a', function='#8fb8ff', type='#f09bff', brace='#d0d7de'),
 'hc-light':       dict(bg='#ffffff', text='#000000', comment='#3f4a55', command='#7a3300', math='#00457a', string='#0b5428', number='#5c4200', function='#1633a0', type='#6b1a7d', brace='#2b323a'),
 'dark-plus':      dict(bg='#1e1e1e', text='#d4d4d4', comment='#6a9955', command='#569cd6', math='#b5cea8', string='#ce9178', number='#b5cea8', function='#dcdcaa', type='#4ec9b0', brace='#ffd700'),
 'monokai':        dict(bg='#272822', text='#f8f8f2', comment='#75715e', command='#f92672', math='#ae81ff', string='#e6db74', number='#ae81ff', function='#a6e22e', type='#66d9ef', brace='#f8f8f2'),
 'solarized-dark': dict(bg='#002b36', text='#839496', comment='#586e75', command='#859900', math='#d33682', string='#2aa198', number='#d33682', function='#268bd2', type='#b58900', brace='#839496'),
 'solarized-light':dict(bg='#fdf6e3', text='#657b83', comment='#93a1a1', command='#859900', math='#d33682', string='#2aa198', number='#d33682', function='#268bd2', type='#b58900', brace='#657b83'),
 'dracula':        dict(bg='#282a36', text='#f8f8f2', comment='#6272a4', command='#ff79c6', math='#bd93f9', string='#f1fa8c', number='#bd93f9', function='#50fa7b', type='#8be9fd', brace='#f8f8f2'),
 'github-dark':    dict(bg='#0d1117', text='#c9d1d9', comment='#8b949e', command='#ff7b72', math='#79c0ff', string='#a5d6ff', number='#79c0ff', function='#d2a8ff', type='#ffa657', brace='#c9d1d9'),
 'github-light':   dict(bg='#ffffff', text='#24292f', comment='#6e7781', command='#cf222e', math='#0550ae', string='#0a3069', number='#0550ae', function='#8250df', type='#953800', brace='#24292f'),
}
SEL = {'hc-dark': '#0a2463', 'hc-light': '#e3eeff'}
HC_EXTRAS = {
 'hc-dark': {'line number': '#b8b8b8', 'active line number': '#ffffff', 'bracket 1': '#ffd84a', 'bracket 2': '#f09bff', 'bracket 3': '#5fe3ff', 'bracket 4': '#ffa24d', 'bracket 5': '#b6f26b', 'bracket 6': '#8fb8ff', 'diff added': '#5fe3ff', 'diff modified': '#ffd84a', 'diff deleted': '#ff8fd0', 'error': '#ff9a9a', 'warning': '#ffd84a', 'cursor': '#ffffff', 'focus border': '#ffffff'},
 'hc-light': {'line number': '#4a4a4a', 'active line number': '#000000', 'bracket 1': '#5c4200', 'bracket 2': '#6b1a7d', 'bracket 3': '#00457a', 'bracket 4': '#7a3300', 'bracket 5': '#0b5428', 'bracket 6': '#1633a0', 'diff added': '#00457a', 'diff modified': '#5c4200', 'diff deleted': '#8f1a66', 'error': '#a40000', 'warning': '#5c4200', 'cursor': '#000000', 'focus border': '#000000'},
}
```

## Implementation

### Settings > Appearance (2026-11-25)

**Built.**

- **Server** (`methods.ts`, `settings.ts`): `appearance.theme`, `appearance.interfaceScale`, `appearance.editorFontSize`, `appearance.editorScheme` in `SETTING_KEYS`, validated (theme `system|light|dark`; scale one of 85, 100, 115, 130, 150; font size an integer 10 to 32; scheme `default` or one of the eleven ids), user scope only. `settings.set` with scope `project` (a value or a reset) is `InvalidParams`, and a project `settings.json` that holds one is `rejected` when read. Tests in `settings.test.ts`.
- **Schemes** (`renderer/appearance/schemes.ts`): one data module with the eleven palettes of the appendix, the contrast functions, `monacoTheme()` and `schemeProperties()`. `packages/workbench-app/test/appearance-schemes.test.ts` recomputes every ratio of table 1 (within 0.011), asserts 7:1 on the background and on the selection for every token of `hc-dark` and `hc-light`, 7:1 for their other foregrounds, that no classic reaches 7:1 by accident, and that the ids equal the server's.
- **Store** (`renderer/appearance/appearance.ts`, `sync.tsx`): one store for the Appearance page, the title bar's theme menu (`ThemeMenu` now reads and writes it) and the editors. First paint reads `localStorage` (`gs-theme`, `gs-interface-scale`, `gs-editor-font-size`, `gs-editor-scheme`) from `main.tsx`; `AppearanceSync` reads `settings.get` (user) once the bridge is there, applies and mirrors what differs, and writes every change with `settings.set`. Ctrl/⌘ `+`, `-`, `0` step the five scales.
- **Interface size.** Electron: the renderer asks main with `appearance.setZoom { percent }` over `ipcRenderer.invoke` (preload: one more channel name next to `shell.openExternal`, nothing exposed); main refuses anything but the five values and calls `webContents.setZoomFactor`. Browser build: CSS `zoom` on `<html>`.
- **Editor font size.** `--code-size` and `--code-line` (size × 1.5) on `<html>`; Monaco takes `fontSize` and `lineHeight` and updates live; notebook source, output text, completions and stdin prompt take `--code-line` (21 px at 14 px, so the mockups' value is kept at the default); CodeMirror in the cells reads the same variables.
- **Scheme.** `TextEditor` defines the Monaco theme from the chosen scheme and redefines it when the appearance changes. `--syn-*`, `--code-bg`, `--code-fg` are set on `<html>` only when the scheme is made for the mode on screen and is not today's own scheme of that mode (see deviations).
- **View** (`views/settings/Appearance.tsx`, `settings-appearance.css` imported by `app.css`): every region, control, label and state of the mockup: header with the lock note, Theme, Interface size (sample, room note and the under-1000 warning), Editor font size (stepper), Editor colour scheme (four built-in cards, seven classics with Install/Installed/Remove), Preview, Reset to defaults with its note. No scope bar, as the mockup draws none. Settings side-panel row "Appearance" now links to `#/settings/appearance`. New icon `undo`.
- **Tests.** `tests/ui/src/parity.spec.ts`: `Settings appearance`, `Settings appearance large` (`#large`, seeded 150 % and 24 px), `Settings appearance classics` (`#classics`, seven installed, Dracula chosen), light and dark. `tests/ui/src/settings-appearance.spec.ts`: the interface-size journey (applied, persisted, reload, Ctrl+0), the font (Monaco and a notebook cell at 20 px / 30 px, clamped), high contrast dark (kept after reload, editor `rgb(0, 0, 0)`), install and choose Dracula (`rgb(40, 42, 54)`) and remove, Reset to defaults, the theme menu and the page as one setting. `settings.spec.ts` gained the Appearance page (axe, both themes).

**Deviations and decisions.**

1. **A fifth key, `appearance.installedSchemes`**, a comma-separated list of installed classic ids (validated against the seven, no duplicates), holds Install/Remove. Decision 4 says Install copies the scheme into the app-owned themes folder; the schemes are bundled data and the setting is what the page reads, so nothing is copied. The file-based form stays open for the day a person's own scheme (decision 7) exists.
2. **A server that still holds the default theme (`system`) while the browser holds a choice** keeps the browser's choice and writes it to the server (a person who chose a theme before this setting existed does not lose it).
3. **The sample of the interface size does not scale itself** (`.sample { zoom: var(--z) }` in the mockup stands in for a page that does not zoom). In the app the page itself is zoomed, so the sample is already at the chosen size; scaling it again would draw it twice as large.
4. **`--syn-*` on `<html>` follows the scheme only when the scheme is made for the mode on screen** (a light scheme in the dark theme would put dark ink on the agent's dark code blocks). Monaco and the Preview always draw the scheme whole.
5. The black editor background of decision 6 is colour only: the structural parity gate does not see it, so no allowlist row cites this ADR. The three new parity screens carry the two standing rows every settings screen carries (the retired Manuscripts entry, the side-panel splitter).
6. `tests/ui/src/parity.spec.ts`: `PARITY_HEIGHT=<px>` makes both pages that tall, so a long page is photographed whole.

**Not done.**

- The notebook's code cells follow the editor **font size** but not the colour **scheme** (they keep their own `--syn-kw` mapping and `--sunken` surface); decision 6's notebook allowlist row is therefore not needed yet.
- The shapes of the diff gutter (bar, dot, triangle) of decision 4: Monaco's gutter colours are set, but there is no diff editor in the app to draw the shapes.
- Narrow-window layout at 130–150 % (open item 2) and below 1000 CSS px: only the page's warning exists.
- Electron: `setZoomFactor` is unit-tested only through the preload test (channel and payload); no Electron window was driven (the e2e journeys run in the browser build with CSS zoom).

## Corrections (2026-12-10)

- "No app code exists yet" is out of date: the settings (`packages/workbench-server/src/settings.ts`) and the schemes (`packages/workbench-app/src/renderer/appearance/schemes.ts`, `appearance.ts`) are built.
- The link to ADR-0013 pointed at a file that does not exist; corrected.
- The record was missing from the index; added.

## Amendment (maintainer, 2026-12-23): the dark default is the maintainer's own theme

The maintainer confirmed that the black editor is their explicit requirement, made after their VS Code theme, and allowed copying it value for value. That theme is *Dark 2026* of VS Code 1.150 (MIT licence) with `editor.background` `#000000`.

- A built-in scheme **`black`** holds those values, and `default` means `black` in dark. This replaces `hc-dark` as the default in decisions 4 and 6; `hc-dark` stays as a choice.
- Its lowest colour is the comment, 6.83:1, a little under the 7:1 of the high-contrast schemes. Who needs 7:1 for every colour picks *High contrast dark*.
- Text on the selection has less contrast than in the high-contrast schemes (the comment, 2.5:1), as in VS Code.
- Over Dark 2026 it has the maintainer's own colours of the change marks, the minimap and the scroll bar (`editorGutter.*`, `minimap.*`, `minimapGutter.*`, `scrollbarSlider.*`), as the maintainer gave them. In this scheme added is pink and deleted is green; the rule of decision 4 about red and green stays for the high-contrast schemes.
- Not copied: the colours of the side bar, the panels and the terminal. A scheme colours the editor only (decision 4), and there is no terminal. Their magenta in place of red in a terminal goes to the red text of notebook outputs in the dark theme.
- A scheme has one colour for each kind of token, so commands of LaTeX take the colour that VS Code gives to keywords, not to functions.

## Amendment (2026-12-26): the letters of the interface

- Settings › Appearance has a choice of the family of letters of the interface, beside its size: IBM Plex Sans (the default), IBM Plex Serif, or the letters of the computer. Only families that come with the application or are already on the computer are offered; nothing is downloaded.
- It is the setting `appearance.interfaceLetters` (`sans`, `serif`, `system`), personal like the others, and *Reset* puts it back.
- It changes `--font-sans` only. Reading views and notes keep the serif, and code keeps the mono.

## Amendment of 2026-12-30: a scheme from a file

Settings › Appearance › More colour schemes reads a colour theme of VS Code (`appearance/vscode-theme.ts`). It takes the colours of the editor (`colors`) and, for each role of decision 5, the colour the theme gives to the scope that role has in VS Code (`tokenColors`); what the theme leaves out has the colour VS Code gives. The file is not kept: the colours that were read are, in `appearance.ownSchemes`, at most eight schemes. A theme that is only a pointer to another file, or that colours the window and not the text, is refused in words. The new scheme is chosen at once, and its lowest contrast is shown as that of the others.

## Amendment of 2026-12-30: high contrast of the interface

This closes the point left open under "A high-contrast **interface**".

- Settings › Appearance › Advanced has a switch, *High contrast*, for the whole window in both themes. Until the person chooses, it is what the computer asks for (`prefers-contrast: more`). It is the setting `appearance.contrast` (`system`, `high`, `normal`), personal like the others, and *Reset* puts it back.
- The page says `data-contrast="high"` and `tokens.css` has the colours: text at least 7:1 on every surface it is drawn on, lines at least 3:1, series of a chart at least 4.5:1. The hue of each role stays. A test measures every pair in the file.
- The editor keeps its own scheme: it is chosen apart, and two of them have high contrast (decision 4).
- A window with the forced colours of Windows is drawn by the browser with those, as before.

## Amendment of 2026-12-30: how the editor is drawn, and its keys

- Settings › Writing › Advanced › Editor has the letters (IBM Plex Mono, JetBrains Mono, Fira Code or the computer's), the joined signs, the height of a line, the spaces of a tab, the wrapping, the minimap, spaces and tabs, the cursor and the space after the last line. They are personal settings (`appearance.editor*`) of the one editor, so files, manuscripts, notes and cells have them. A cell has no minimap and ends where its text does.
- A file that is indented keeps its own indentation, and what is chosen for one file (Alt+Z, *Indentation*) wins over the setting.
- Keys like those of VS Code, Vim or Emacs. Vim is `monaco-vim` (MIT), read only when it is chosen; its line, with the mode, a search and a command, is under the text. The keys of Emacs are of the application, on the commands of the editor. The cells of a notebook keep Jupyter's (ADR-0064), and Ctrl with a letter is the editor's while it has the keyboard.
- A person can change the keys of a command. The application is written with the original ones; `ui/own-keys.ts` hears the keyboard first and turns the new keys into the original ones. Menus, tips, the palette and Help show the new ones. Commands of different places with the same keys change together. Ctrl+A, C, V, X and Z are the same in every program and are not in the list.

## The diff gutter (2026-12-30)

The shapes of decision 4 are given up. What changed between two versions of a file is shown in the text, as added and removed words that differ by a line under them or through them and not only by colour ([ADR-0086](0086-the-application-keeps-the-versions-and-a-manuscript-is-shared-as-a-file.md)); there is no gutter to draw a shape in.

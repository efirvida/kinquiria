# Source design system

Synced from repository CSS; not a proposed starter. Values below are source-declared, not new dashboard tokens. Dark and system variants are copied verbatim into the board.

## `docs/design/tokens.css` — 82 declarations

| Token | Source value |
|---|---|
| `--paper` | `#f6f5f1` |
| `--surface` | `#ffffff` |
| `--sunken` | `#eeece6` |
| `--border` | `#dedad0` |
| `--border-strong` | `#c9c4b8` |
| `--ink` | `#1c2024` |
| `--ink-muted` | `#5b626a` |
| `--ink-faint` | `#6b7178` |
| `--primary` | `#0d6e69` |
| `--primary-hover` | `#0a5a56` |
| `--primary-soft` | `#e2f0ee` |
| `--on-primary` | `#ffffff` |
| `--agent` | `#4b55c8` |
| `--agent-hover` | `#3d46ad` |
| `--agent-soft` | `#ecedfb` |
| `--on-agent` | `#ffffff` |
| `--supported` | `#2a7046` |
| `--supported-soft` | `#e3f2e8` |
| `--refuted` | `#b4382f` |
| `--refuted-soft` | `#f9e5e3` |
| `--inconclusive` | `#875800` |
| `--inconclusive-soft` | `#fbf0d9` |
| `--not-run` | `#6b7178` |
| `--not-run-soft` | `#eef0f1` |
| `--author-1` | `#a63f62` |
| `--author-2` | `#266d89` |
| `--author-3` | `#4f6577` |
| `--author-4` | `#8a4f7d` |
| `--author-5` | `#9a5432` |
| `--author-6` | `#7a5aa6` |
| `--series-1` | `#0072b2` |
| `--series-2` | `#d55e00` |
| `--series-3` | `#008a65` |
| `--series-4` | `#b8659a` |
| `--series-5` | `#a86e00` |
| `--series-6` | `#8c564b` |
| `--series-7` | `#7d7200` |
| `--series-8` | `#6b7178` |
| `--pdf-paper` | `#ffffff` |
| `--pdf-ink` | `#242424` |
| `--pdf-muted` | `#7a7a7a` |
| `--pdf-rule` | `#c7c7c7` |
| `--pdf-fill` | `#f0f0f0` |
| `--syn-cmd` | `color-mix(in srgb, var(--ink) 45%, var(--author-5))` |
| `--syn-math` | `color-mix(in srgb, var(--ink) 40%, var(--author-3))` |
| `--syn-brace` | `var(--ink-muted)` |
| `--syn-comment` | `var(--ink-faint)` |
| `--font-sans` | `"IBM Plex Sans", system-ui, -apple-system, "Segoe UI", sans-serif` |
| `--font-serif` | `"IBM Plex Serif", Georgia, "Times New Roman", serif` |
| `--font-mono` | `"IBM Plex Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace` |
| `--text-xs` | `11px` |
| `--text-sm` | `12px` |
| `--text-md` | `13px` |
| `--text-lg` | `14px` |
| `--text-xl` | `16px` |
| `--text-2xl` | `20px` |
| `--text-3xl` | `24px` |
| `--leading-ui` | `1.4` |
| `--leading-read` | `1.62` |
| `--code-size` | `13.5px` |
| `--read-size` | `16px` |
| `--read-measure` | `72ch` |
| `--s-1` | `4px` |
| `--s-2` | `8px` |
| `--s-3` | `12px` |
| `--s-4` | `16px` |
| `--s-5` | `20px` |
| `--s-6` | `24px` |
| `--s-8` | `32px` |
| `--radius-control` | `6px` |
| `--radius-card` | `10px` |
| `--radius-full` | `999px` |
| `--shadow-float` | `0 1px 2px rgb(20 23 25 / 0.06), 0 8px 24px rgb(20 23 25 / 0.12)` |
| `--focus-ring` | `0 0 0 2px var(--surface), 0 0 0 4px var(--primary)` |
| `--titlebar-h` | `38px` |
| `--statusbar-h` | `24px` |
| `--activitybar-w` | `48px` |
| `--sidepanel-w` | `264px` |
| `--dock-w` | `380px` |
| `--ease` | `cubic-bezier(0.2, 0.7, 0.3, 1)` |
| `--dur-fast` | `120ms` |
| `--dur-base` | `180ms` |

## `docs/design/mockups/notebook.css` — 5 declarations

| Token | Source value |
|---|---|
| `--syn-kw` | `color-mix(in srgb, var(--ink) 30%, var(--author-6))` |
| `--syn-fn` | `color-mix(in srgb, var(--ink) 35%, var(--author-2))` |
| `--syn-str` | `color-mix(in srgb, var(--ink) 35%, var(--author-5))` |
| `--syn-num` | `var(--syn-math)` |
| `--syn-note` | `var(--ink-muted)` |

## `docs/design/mockups/notifications.css` — 4 declarations

| Token | Source value |
|---|---|
| `--drawer-h` | `276px` |
| `--nc-w` | `380px` |
| `--bar` | `var(--refuted)` |
| `--bar` | `var(--agent)` |

## Rules

Use paper for shell, surface for content, sunken for inputs; ink-muted for explanatory copy. Teal means app actions, indigo means agent authorship, series tokens only encode chart categories with named legends. Use source font-sans for UI, font-serif for reading, font-mono for identifiers. IBM Plex is retained as the declared first family; offline boards make no font requests and use its exact source fallback stacks. Space uses s-1 through s-8; controls radius-control, panels radius-card, chips radius-full. Floating surfaces use shadow-float, keyboard focus uses focus-ring. Source components: docs/design/mockups/mockup.css; notifications: docs/design/mockups/notifications.css. Dashboard introduces layout dimensions, not new design tokens.

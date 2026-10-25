/*
 * Manuscript source pane: a real CodeMirror 6 editor (ADR-0013 decision 5) with the review layer drawn as decorations,
 * and the right-click menu. Mockup only: no build step, so the modules load from esm.sh at pinned versions.
 * All packages are MIT. `?deps=` makes every package share one copy of state, view, language and the Lezer runtime.
 * Highlighting is the MIT `stex` legacy mode, never Overleaf's AGPL grammar or `codemirror-lang-latex`.
 */
/* Loaded as a classic script with dynamic imports, so the mockup also works when opened as a file (file://),
   where Chrome blocks local module scripts. esm.sh serves the modules with CORS. */
(async () => {
  "use strict";
  const { EditorState, EditorSelection, StateField, StateEffect, Annotation, RangeSet } = await import("https://esm.sh/@codemirror/state@6.7.6");
  const { EditorView, Decoration, WidgetType, GutterMarker, gutter, lineNumbers, lineNumberMarkers, keymap, drawSelection, closeHoverTooltips } = await import("https://esm.sh/@codemirror/view@6.43.15?deps=@codemirror/state@6.7.6");
  const { StreamLanguage, HighlightStyle, syntaxHighlighting } = await import("https://esm.sh/@codemirror/language@6.13.1?deps=@codemirror/state@6.7.6,@codemirror/view@6.43.15,@lezer/common@1.5.4,@lezer/highlight@1.2.5");
  const { defaultKeymap, history, historyKeymap, selectAll, toggleComment } = await import("https://esm.sh/@codemirror/commands@6.11.1?deps=@codemirror/state@6.7.6,@codemirror/view@6.43.15,@codemirror/language@6.13.1,@lezer/common@1.5.4,@lezer/highlight@1.2.5");
  const { linter, forEachDiagnostic, forceLinting } = await import("https://esm.sh/@codemirror/lint@6.9.7?deps=@codemirror/state@6.7.6,@codemirror/view@6.43.15");
  const { tags: t } = await import("https://esm.sh/@lezer/highlight@1.2.5?deps=@lezer/common@1.5.4");
  const { stex } = await import("https://esm.sh/@codemirror/legacy-modes@6.5.5/mode/stex");


/* ---------- The document ---------- */

/* The pane shows main.tex from line 7 on, and the gutter counts from 7 so it matches the review cards ("line 16"). */
const FIRST_LINE = 7;

const DOC = [
  String.raw`\title{Fatigue life of bonded composite joints under variable-amplitude loading}`,
  String.raw`\author{M. Alvarez \and J. Okafor \and L. Brandt}`,
  String.raw`\date{}`,
  ``,
  String.raw`\begin{document}`,
  String.raw`\maketitle`,
  ``,
  String.raw`\begin{abstract}`,
  String.raw`Bonded glass-fibre joints see variable-amplitude loading in service, yet design rules rely on constant-amplitude tests. % TODO: cite the spectrum standard`,
  /* The document is exactly main.tex on disk (ADR-0013 decisions 4 and 7). Tomás's inserted `substantially` is in it, as in
     Overleaf. His deleted `markedly` is not: it is a widget. The agent's sentence is not in it until a person accepts it. */
  String.raw`Across 48 coupons the mean life to failure rose to \gsval{C-004/mean}\,cycles, substantially longer than the baseline layup.`,
  String.raw`These results shows that the layup is robust.`,
  String.raw`\end{abstract}`,
  ``,
  String.raw`\section{Introduction}\label{sec:intro}`,
  String.raw`Cumulative fatigue damage is commonly modelled as a linear sum over load blocks~\cite{okonkwo2019},`,
  String.raw`\begin{equation}\label{eq:miner}`,
  String.raw`  D = \sum_{i=1}^{k} \frac{n_i}{N_i} \le 1,`,
  String.raw`\end{equation}`,
  String.raw`where $n_i$ is the number of cycles at stress range $\Delta\sigma_i$ and $N_i$ is the life at that range (Figure~\ref{fig:setup}).`,
  ``,
  String.raw`\begin{figure}[t]`,
  String.raw`  \centering`,
  String.raw`  \includegraphics[width=.9\linewidth]{figures/coupon-setup}`,
  String.raw`  \caption{Test setup for the 48 coupons.}\label{fig:setup}`,
  String.raw`\end{figure}`,
  ``,
  String.raw`\input{sections/methods}`,
].join("\n");

/* What \gsval{...} resolves to. The real value comes from the Ledger through the generated gs-values.tex. */
const LEDGER = { "C-004/mean": "231 400" };

/* Review items. Anchors are marks on text ranges; the gutter marker of a thread is derived from where its anchor is now. */
const PEOPLE = { 1: "Tomás Herrera", 2: "Priya Nair", 5: "Ines Karlsson" };
const ME = 1; // the person at the keyboard in this mockup: Tomás Herrera, author colour 1
const AGENT_SENTENCE = "Failure initiated at the adhesive interface in 41 of 48 coupons.";
const THREADS = {
  nair: { by: 2, comments: [2, 1] },
  karlsson: { by: 5, comments: [5] },
};

const COMMENT_PAGE = "manuscript-comment.html";

/* ---------- Small helpers ---------- */

const $ = (sel, root = document) => root.querySelector(sel);

function el(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else node.setAttribute(k, v === true ? "" : v);
  }
  node.append(...kids);
  return node;
}

function icon(name, cls = "") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", `i ${cls}`.trim());
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

/* The status bar shows what a mockup action would have done, for a moment. */
let statusTimer = 0;
function status(message) {
  const box = $("#sb-msg");
  if (!box) return;
  box.textContent = message;
  box.hidden = false;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { box.hidden = true; }, 2600);
}

const fileLine = (state, pos) => state.doc.lineAt(pos).number + FIRST_LINE - 1;

/* ---------- Review layer: anchors, tracked changes, claim chip (mapped through every edit) ---------- */

class ClaimChipWidget extends WidgetType {
  constructor(id, dots) { super(); this.id = id; this.dots = dots; }
  eq(other) { return other.id === this.id; }
  toDOM() {
    const states = ["supported", "supported", "inconclusive", "notrun"];
    const dots = el("span", { class: "dots", "aria-hidden": "true" }, ...states.map((s) => el("span", { class: `dot s-${s}` })));
    return el("button", {
      class: "claim-chip", type: "button", "data-claim": this.id,
      "aria-label": `Claim ${this.id}. Locator: supported. Semantic support: supported. Execution: inconclusive. Method: not run.`,
      title: `${this.id} · locator supported · semantic supported · execution inconclusive · method not run`,
    }, `${this.id} `, dots);
  }
  ignoreEvent() { return true; }
}

/* Sidecar records, drawn as decorations. Every decoration carries a `group` id; accepting or rejecting works on a group.
     insert  a mark on text that IS in the document (a person's suggested insertion); reject removes the text
     delete  an inline widget for text that is NOT in the document (a person's suggested deletion); reject re-inserts it
     agent   a ghost block for text that is NOT in the document until a person accepts it (ADR-0013 decision 4)
   Anchors and the claim chip live here too. The whole set is mapped through every edit, so records follow their text. */

class DeletionWidget extends WidgetType {
  constructor(text, by, group) { super(); this.text = text; this.by = by; this.group = group; }
  eq(other) { return other.text === this.text && other.by === this.by && other.group === this.group; }
  toDOM() {
    return el("del", {
      class: `tc tc-del by-${this.by}`, "data-group": this.group,
      title: `Deleted text · ${PEOPLE[this.by]}`,
    }, this.text);
  }
}

class AgentGhostWidget extends WidgetType {
  constructor(group, text) { super(); this.group = group; this.text = text; }
  eq(other) { return other.group === this.group && other.text === this.text; }
  toDOM(view) {
    const accept = el("button", { class: "ghost-btn is-accept", type: "button", "aria-label": "Accept agent proposal: insert this sentence" }, icon("check", "i-sm"), "Accept");
    const reject = el("button", { class: "ghost-btn", type: "button", "aria-label": "Reject agent proposal" }, icon("x", "i-sm"), "Reject");
    accept.addEventListener("click", () => acceptAgent(view, this.group));
    reject.addEventListener("click", () => dropRecord(view, this.group, "review.reject"));
    const box = el("div", {
      class: "agent-ghost", role: "group", "data-group": this.group,
      "aria-label": "Agent proposal, not in the document yet: insert a sentence",
    }, icon("sparkle"), el("span", { class: "ghost-label" }, "Agent proposes"), el("span", { class: "ghost-text" }, this.text),
    el("span", { class: "ghost-actions" }, accept, reject));
    /* Padding lives on an outer element: CodeMirror measures a block widget without its margins, and the gutter would drift */
    return el("div", { class: "agent-ghost-wrap" }, box);
  }
  ignoreEvent() { return true; }
}

let recordId = 0;
const newGroup = (prefix) => `${prefix}-${++recordId}`;

const insertMark = (by, group) => Decoration.mark({
  tagName: "ins", class: `tc by-${by}`, inclusive: true, bar: by, group, record: { kind: "insert", by },
  attributes: { title: `Inserted text · ${PEOPLE[by]}` },
});
const deleteWidget = (text, by, group) => Decoration.widget({
  widget: new DeletionWidget(text, by, group), side: -1, bar: by, group, record: { kind: "delete", by, text },
});
const agentGhost = (group, text) => Decoration.widget({
  widget: new AgentGhostWidget(group, text), block: true, side: 1, group, record: { kind: "agent", text },
});

function buildReviewLayer(doc) {
  const text = doc.toString();
  const find = (needle, from = 0) => {
    const i = text.indexOf(needle, from);
    if (i < 0) throw new Error(`Review layer: "${needle}" not found in the document`);
    return [i, i + needle.length];
  };
  const across = text.indexOf("Across 48 coupons");
  const out = [];
  const anchor = (needle, from, thread) => {
    const [a, b] = find(needle, from);
    const by = THREADS[thread].by;
    out.push(Decoration.mark({
      class: `anchor by-${by}`, inclusive: false, thread,
      attributes: { title: `Comment by ${PEOPLE[by]}` },
    }).range(a, b));
  };
  anchor("constant-amplitude tests", 0, "nair");
  anchor("48 coupons", across, "karlsson");

  /* Tomás replaced `markedly` with `substantially` in Suggesting mode: one change, two records */
  const [subFrom, subTo] = find("substantially", across);
  out.push(insertMark(1, "tc-1").range(subFrom, subTo));
  out.push(deleteWidget("markedly", 1, "tc-1").range(subFrom));

  /* The agent proposes a sentence after the one that ends the line of the claim */
  const [, claimEnd] = find("baseline layup.", across);
  out.push(Decoration.widget({ widget: new ClaimChipWidget("C-004"), side: 1, claim: "C-004" }).range(claimEnd));
  out.push(agentGhost("agent-1", AGENT_SENTENCE).range(claimEnd));
  return Decoration.set(out, true);
}

/* Suggesting mode (the pane header's Editing / Suggesting switch). */
const setSuggesting = StateEffect.define();
const suggestingField = StateField.define({
  create: () => $('.seg[aria-label="Editing mode"] [aria-pressed="true"]')?.textContent.trim() === "Suggesting",
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setSuggesting)) value = e.value;
    return value;
  },
});

const dropGroup = StateEffect.define();   // value: group id; removes its records, leaves the text as it is
const Untracked = Annotation.define();    // edits made by accept / reject are never themselves tracked

/* Typing, pasting, Enter, Backspace, Delete and Cut. Programmatic edits (menu Format wraps, the grammar fix, comment toggling) stay untracked. */
const isTypedEdit = (tr) => (tr.isUserEvent("input") && !tr.isUserEvent("input.comment")) || tr.isUserEvent("delete");

/* Suggesting mode, simply: a typed or pasted insertion gets an `insert` mark; a deletion is really removed from the
   document and leaves a `delete` widget with the removed text. Limits (a mockup, not a full track-changes engine):
   - only typing, paste, Enter, Backspace, Delete and Cut are tracked (not undo, redo, or the menu's Format, grammar fix and comment toggle);
   - text deleted from inside the person's own suggested insertion is simply removed, with no widget;
   - one change makes at most one widget, and deleted text that spans other people's insertions is not split;
   - consecutive Backspace / Delete presses merge into one widget; any other adjacency does not;
   - undoing a tracked deletion brings the text back but leaves its widget behind;
   - typed changes get no card in the Review dock, only the two seeded records do. */
function trackEdits(deco, before, tr) {
  const dropped = new Set();
  const added = [];
  const backward = tr.isUserEvent("delete.backward");
  const own = (v, kind) => v.spec.record?.kind === kind && v.spec.record.by === ME;
  tr.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
    let group = newGroup("tc");
    let removed = "";
    if (toA > fromA) {
      const ownInserts = [];
      before.between(fromA, toA, (f, t, v) => { if (own(v, "insert")) ownInserts.push([Math.max(f, fromA), Math.min(t, toA)]); });
      ownInserts.sort((a, b) => a[0] - b[0]);
      let at = fromA;
      for (const [a, b] of ownInserts) {
        if (a > at) removed += tr.startState.sliceDoc(at, a);
        at = Math.max(at, b);
      }
      if (at < toA) removed += tr.startState.sliceDoc(at, toA);
    }
    if (removed) {
      deco.between(fromB, fromB, (f, t, v) => {
        if (f === fromB && t === fromB && own(v, "delete") && !dropped.has(v)) {
          dropped.add(v);
          group = v.spec.group;
          removed = backward ? removed + v.spec.record.text : v.spec.record.text + removed;
        }
      });
      added.push(deleteWidget(removed, ME, group).range(fromB));
    }
    if (inserted.length) {
      let inside = false;
      deco.between(fromB, toB, (f, t, v) => { if (own(v, "insert") && f <= fromB && t >= toB) inside = true; });
      if (!inside) added.push(insertMark(ME, group).range(fromB, toB));
    }
  });
  return deco.update({ filter: (_f, _t, v) => !dropped.has(v), add: added, sort: true });
}

const reviewLayer = StateField.define({
  create: (state) => buildReviewLayer(state.doc),
  update(value, tr) {
    let deco = tr.docChanged ? value.map(tr.changes) : value;
    if (tr.docChanged && tr.startState.field(suggestingField) && !tr.annotation(Untracked) && isTypedEdit(tr)) {
      deco = trackEdits(deco, value, tr);
    }
    for (const e of tr.effects) {
      if (e.is(dropGroup)) deco = deco.update({ filter: (_f, _t, v) => v.spec.group !== e.value });
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

function recordsOf(state, group) {
  const parts = [];
  state.field(reviewLayer).between(0, state.doc.length, (from, to, v) => {
    if (v.spec.group === group && v.spec.record) parts.push({ from, to, record: v.spec.record });
  });
  return parts;
}

/* Accept a change: the records go, the text stays as it is. Reject: insertions are removed, deletions come back. */
function dropRecord(view, group, userEvent) {
  view.dispatch({ effects: dropGroup.of(group), annotations: Untracked.of(true), userEvent });
}
function acceptGroup(view, group) { dropRecord(view, group, "review.accept"); }
function rejectGroup(view, group) {
  const merged = new Map();
  for (const { from, to, record } of recordsOf(view.state, group)) {
    const slot = merged.get(from) ?? { from, to: from, insert: "" };
    if (record.kind === "insert") slot.to = Math.max(slot.to, to);
    if (record.kind === "delete") slot.insert += record.text;
    merged.set(from, slot);
  }
  view.dispatch({
    changes: [...merged.values()], effects: dropGroup.of(group), annotations: Untracked.of(true), userEvent: "review.reject",
  });
}
/* Accepting the agent's proposal is what puts its text into the document (ADR-0013 decision 4), as a new line */
function acceptAgent(view, group) {
  const part = recordsOf(view.state, group).find((p) => p.record.kind === "agent");
  if (!part) return;
  view.dispatch({
    changes: { from: part.from, insert: `\n${part.record.text}` }, effects: dropGroup.of(group),
    annotations: Untracked.of(true), userEvent: "review.accept",
  });
}

function agentPending(state) {
  let n = 0;
  state.field(reviewLayer).between(0, state.doc.length, (_f, _t, v) => { if (v.spec.record?.kind === "agent") n += 1; });
  return n;
}

/* ---------- Structure: \gsval pills, math, keys, environment names (re-read from the text on every edit) ---------- */

class ValuePillWidget extends WidgetType {
  constructor(key) { super(); this.key = key; }
  eq(other) { return other.key === this.key; }
  toDOM() {
    const value = LEDGER[this.key];
    const pill = el("span", {
      class: `val-pill${value ? "" : " is-missing"}`, "data-key": this.key,
      title: `\\gsval{${this.key}} = ${value ?? "not in the ledger"} · generated into gs-values.tex from the Ledger`,
      "aria-label": `\\gsval{${this.key}} equals ${value ?? "unknown"}`,
    }, icon("list-checks"), el("span", { class: "key" }, this.key), el("b", {}, value ?? "—"));
    return pill;
  }
  ignoreEvent() { return false; }
}

const KEY_COMMANDS = /\\(begin|end|cite[a-z]*|ref|eqref|label)\*?(?:\[[^\]\n]*\])?\{([^}\n]*)\}/g;
const GSVAL = /\\gsval\{([^}\n]*)\}/g;
const INLINE_MATH = /\$[^$\n]+\$/g;
const MATH_ENV = /\\begin\{(equation|align)\*?\}(?:\\label\{[^}\n]*\})?([\s\S]*?)\\end\{\1\*?\}/g;

function buildStructure(state) {
  const text = state.doc.toString();
  const marks = [];
  const pills = [];
  for (const m of text.matchAll(GSVAL)) {
    pills.push(Decoration.replace({ widget: new ValuePillWidget(m[1]) }).range(m.index, m.index + m[0].length));
  }
  for (const m of text.matchAll(KEY_COMMANDS)) {
    const keyAt = m.index + m[0].lastIndexOf("{") + 1;
    const cls = m[1] === "begin" || m[1] === "end" ? "cm-envname" : "cm-key";
    marks.push(Decoration.mark({ class: cls }).range(keyAt, keyAt + m[2].length));
  }
  for (const m of text.matchAll(INLINE_MATH)) marks.push(Decoration.mark({ class: "cm-math" }).range(m.index, m.index + m[0].length));
  for (const m of text.matchAll(MATH_ENV)) {
    const bodyAt = m.index + m[0].indexOf(m[2], m[0].indexOf("}"));
    if (m[2].trim()) marks.push(Decoration.mark({ class: "cm-math" }).range(bodyAt, bodyAt + m[2].length));
  }
  return { pills: Decoration.set(pills, true), all: Decoration.set([...pills, ...marks], true) };
}

const structure = StateField.define({
  create: buildStructure,
  update: (value, tr) => (tr.docChanged ? buildStructure(tr.state) : value),
  provide: (f) => [
    EditorView.decorations.from(f, (v) => v.all),
    EditorView.atomicRanges.of((view) => view.state.field(f).pills),
  ],
});

/* What is under a document position, for the context menu. */
const TOKEN = /\\(cite[a-z]*|ref|eqref|label|gsval)\*?(?:\[[^\]\n]*\])?\{([^}\n]*)\}/g;
function tokenAt(state, pos) {
  const line = state.doc.lineAt(pos);
  for (const m of line.text.matchAll(TOKEN)) {
    const from = line.from + m.index;
    const to = from + m[0].length;
    if (pos >= from && pos <= to) {
      const cmd = m[1];
      const kind = cmd.startsWith("cite") ? "cite" : cmd === "gsval" ? "gsval" : cmd === "label" ? "label" : "ref";
      return { kind, cmd, key: m[2], from, to };
    }
  }
  return null;
}

/* ---------- Left margin: review markers, tracked-change bars (one custom gutter) ---------- */

class MarginMarker extends GutterMarker {
  constructor(thread, bar) {
    super();
    this.thread = thread;
    this.bar = bar;
    this.elementClass = bar ? `cb-${bar}` : "";
  }
  eq(other) { return other.thread === this.thread && other.bar === this.bar && other.line === this.line; }
  toDOM() {
    const holder = el("span", { class: "margin-cell" });
    if (!this.thread) return holder;
    const { by, comments } = THREADS[this.thread];
    const multi = new Set(comments).size > 1;
    const names = [...new Set(comments)].map((n) => PEOPLE[n]);
    const line = this.line;
    const who = names.length > 1 ? names.join(" and ") : names[0];
    const btn = el("button", {
      class: `gm by-${by}${multi ? " is-multi" : ""}`, type: "button",
      "aria-label": `${comments.length} comment${comments.length > 1 ? "s" : ""} on line ${line}, by ${who}`,
      title: `${comments.length} comment${comments.length > 1 ? "s" : ""} · ${names.join(", ")}`,
    }, icon("comment"), el("span", { class: "n" }, String(comments.length)));
    if (multi) {
      btn.append(el("span", { class: "gm-who", "aria-hidden": "true" }, ...[...new Set(comments)].map((n) => el("i", { class: `by-${n}` }))));
    }
    btn.addEventListener("click", () => status(`Would scroll the Review panel to the thread by ${names[0]}`));
    holder.append(btn);
    return holder;
  }
}

function buildMargin(state) {
  const byLine = new Map();
  const layer = state.field(reviewLayer);
  layer.between(0, state.doc.length, (from, _to, deco) => {
    const { thread, bar } = deco.spec;
    if (!thread && !bar) return;
    const line = state.doc.lineAt(from);
    const slot = byLine.get(line.from) ?? { thread: null, bar: null };
    slot.thread ??= thread ?? null;
    slot.bar ??= bar ?? null;
    byLine.set(line.from, slot);
  });
  const markers = [...byLine.entries()].sort((a, b) => a[0] - b[0]).map(([pos, slot]) => {
    const marker = new MarginMarker(slot.thread, slot.bar);
    marker.line = fileLine(state, pos);
    return marker.range(pos);
  });
  return RangeSet.of(markers);
}

const marginGutter = gutter({
  class: "cm-margin",
  markers: (view) => buildMargin(view.state),
  lineMarkerChange: (update) => update.docChanged,
});

/* ---------- The synced line (SyncTeX): follows the cursor line, tinted, with its number in teal ---------- */

class SyncNumber extends GutterMarker {
  constructor() { super(); this.elementClass = "is-sync"; }
}
const syncNumber = new SyncNumber();
const syncLine = [
  EditorView.decorations.compute(["selection"], (state) => {
    const line = state.doc.lineAt(state.selection.main.head);
    return Decoration.set([Decoration.line({ class: "cm-sync-line" }).range(line.from)]);
  }),
  lineNumberMarkers.compute(["selection"], (state) => {
    const line = state.doc.lineAt(state.selection.main.head);
    return RangeSet.of([syncNumber.range(line.from)]);
  }),
];

/* ---------- Grammar: LTeX+ stand-in (lint diagnostics, offline) ---------- */

const GRAMMAR_RULES = [
  { id: "SUBJECT_VERB_AGREEMENT", re: /\bresults shows\b/g, message: "Possible agreement error: “results shows”", fix: "results show" },
];

const ltex = linter((view) => {
  const text = view.state.doc.toString();
  const found = [];
  for (const rule of GRAMMAR_RULES) {
    for (const m of text.matchAll(rule.re)) {
      found.push({
        from: m.index, to: m.index + m[0].length, severity: "warning", source: `LTeX+ · ${rule.id}`,
        message: rule.message, rule: rule.id,
        actions: [
          { name: rule.fix, apply(v, from, to) { v.dispatch({ changes: { from, to, insert: rule.fix }, userEvent: "input.complete", annotations: Untracked.of(true) }); } },
          { name: "Ignore this rule", apply() { status(`Would ignore ${rule.id} in this project`); } },
        ],
      });
    }
  }
  return found;
}, { delay: 250 });

function grammarAt(state, pos) {
  let hit = null;
  forEachDiagnostic(state, (d, from, to) => { if (!hit && pos >= from && pos <= to) hit = { ...d, from, to }; });
  return hit;
}

/* ---------- Theme: our tokens only, so both themes work without a reload ---------- */

const editorTheme = EditorView.theme({
  "&": { height: "100%", color: "var(--ink)", backgroundColor: "var(--surface)", fontSize: "var(--code-size)" },
  "&.cm-focused": { outline: "none", boxShadow: "inset 0 0 0 2px var(--primary)" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "21px", overflow: "auto" },
  ".cm-content": { padding: "var(--s-2) 0", caretColor: "var(--ink)" },
  ".cm-line": { padding: "0 var(--s-3) 0 var(--s-2)" },
  "&.cm-focused .cm-cursor, .cm-cursor": { borderLeftColor: "var(--ink)", borderLeftWidth: "1.5px" },
  ".cm-selectionBackground": { backgroundColor: "color-mix(in srgb, var(--primary) 16%, transparent)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": { backgroundColor: "color-mix(in srgb, var(--primary) 28%, transparent)" },
  ".cm-sync-line": { backgroundColor: "color-mix(in srgb, var(--primary) 9%, transparent)" },

  ".cm-gutters": { backgroundColor: "var(--surface)", color: "var(--ink-faint)", border: "none" },
  ".cm-gutterElement": { boxSizing: "border-box" },
  ".cm-lineNumbers .cm-gutterElement": {
    minWidth: "26px", padding: "0 var(--s-3) 0 0", textAlign: "right", fontVariantNumeric: "tabular-nums",
  },
  ".cm-lineNumbers .cm-gutterElement.is-sync": { color: "var(--primary)", fontWeight: "500" },
  ".cm-margin": { width: "46px" },

  ".cm-math, .cm-math span": { color: "var(--syn-math)", fontWeight: "400" },
  ".cm-envname, .cm-envname span": { color: "var(--ink)", fontWeight: "600" },

  ".cm-lintRange-warning": {
    backgroundImage: "none", paddingBottom: "0",
    textDecoration: "underline wavy var(--inconclusive)", textDecorationThickness: "1.5px", textUnderlineOffset: "4px",
  },
  ".cm-tooltip": {
    backgroundColor: "var(--surface)", color: "var(--ink)", border: "1px solid var(--border-strong)",
    borderRadius: "var(--radius-control)", boxShadow: "var(--shadow-float)", fontFamily: "var(--font-sans)", fontSize: "var(--text-sm)",
  },
  ".cm-tooltip-lint": { maxWidth: "280px", overflow: "hidden" },
  ".cm-diagnostic": { padding: "6px var(--s-2)", marginLeft: "0", lineHeight: "1.4", whiteSpace: "normal", borderLeft: "3px solid var(--border-strong)" },
  ".cm-diagnostic-warning": { borderLeftColor: "var(--inconclusive)" },
  ".cm-diagnosticSource": { display: "block", marginTop: "2px", color: "var(--ink-muted)", fontSize: "var(--text-xs)", opacity: "1" },
  ".cm-diagnosticAction": {
    margin: "6px 6px 0 0", padding: "0 var(--s-2)", height: "22px", border: "1px solid var(--border-strong)", borderRadius: "var(--radius-control)",
    backgroundColor: "var(--surface)", color: "var(--ink)", fontSize: "var(--text-sm)", cursor: "pointer",
  },
  ".cm-diagnosticAction:first-of-type": { borderColor: "var(--primary)", backgroundColor: "var(--primary-soft)", color: "var(--primary)", fontWeight: "500" },
});

/* stex token names -> Lezer tags (legacy-modes maps them). Command names, braces, comments and math come from the --syn-* roles.
   Environment names and keys are marked from the text above, because stex gives numbers and environment names the same tag. */
const highlight = syntaxHighlighting(HighlightStyle.define([
  { tag: t.tagName, color: "var(--syn-cmd)", fontWeight: "500" },
  { tag: t.bracket, color: "var(--syn-brace)" },
  { tag: t.comment, color: "var(--syn-comment)", fontStyle: "italic" },
  { tag: [t.keyword, t.number, t.special(t.variableName)], color: "var(--syn-math)" },
]));

/* ---------- Editing commands used by the menu and the keys ---------- */

const state0 = () => EditorState.create({
  doc: DOC,
  selection: initialSelection(),
  extensions: [
    history(),
    drawSelection(),
    EditorView.lineWrapping,
    EditorState.allowMultipleSelections.of(true),
    StreamLanguage.define(stex),
    highlight,
    suggestingField,
    reviewLayer,
    structure,
    marginGutter,
    lineNumbers({ formatNumber: (n) => String(n + FIRST_LINE - 1) }),
    syncLine,
    ltex,
    editorTheme,
    keymap.of([
      { key: "Ctrl-Alt-m", run: () => { location.href = COMMENT_PAGE; return true; } },
      ...defaultKeymap,
      ...historyKeymap,
    ]),
    EditorView.contentAttributes.of({ "aria-label": "main.tex source", spellcheck: "false" }),
    EditorView.updateListener.of(onUpdate),
    EditorView.domEventHandlers({
      mousedown(event) { return event.button === 2; },
    }),
  ],
});

function initialSelection() {
  /* Ln 16, Col 38, as the status bar read before the pane was an editor */
  const lines = DOC.split("\n");
  const start = lines.slice(0, 16 - FIRST_LINE).join("\n").length + 1;
  return EditorSelection.cursor(start + 37);
}

/* "1 agent proposal pending": the status bar item follows the sidecar, not the document */
function showPending(state) {
  const n = agentPending(state);
  const text = `${n} agent proposal${n === 1 ? "" : "s"} pending`;
  for (const id of ["sb-agent"]) {
    const node = document.getElementById(id);
    if (!node) continue;
    node.hidden = n === 0;
    node.querySelector(".pending-text").textContent = text;
  }
}

function onUpdate(update) {
  if (update.docChanged || update.transactions?.some((t) => t.effects.length)) showPending(update.state);
  if (!update.selectionSet && !update.docChanged) return;
  const { state } = update;
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  const n = line.number + FIRST_LINE - 1;
  const pos = $("#sb-pos");
  if (pos) pos.textContent = `Ln ${n}, Col ${head - line.from + 1}`;
  const sync = $("#sync-line");
  if (sync) sync.textContent = String(n);
}

let clipboardFallback = "";

function selectedText(view) {
  return view.state.selection.ranges.map((r) => view.state.sliceDoc(r.from, r.to)).join("\n");
}

async function copyText(text) {
  clipboardFallback = text;
  try { await navigator.clipboard.writeText(text); } catch { /* blocked: the in-page copy stays */ }
}

const actions = {
  copy(view) {
    const text = selectedText(view);
    if (text) { copyText(text); status("Copied"); }
  },
  cut(view) {
    const text = selectedText(view);
    if (!text) return;
    copyText(text);
    view.dispatch(view.state.replaceSelection(""), { userEvent: "delete.cut", scrollIntoView: true });
  },
  async paste(view) {
    let text = clipboardFallback;
    try { text = await navigator.clipboard.readText(); } catch { /* blocked: paste what this page copied */ }
    if (!text) { status("Clipboard is empty"); return; }
    view.dispatch(view.state.replaceSelection(text.replace(/\r\n?/g, "\n")), { userEvent: "input.paste", scrollIntoView: true });
  },
  selectAll: (view) => { selectAll(view); },
  toggleComment: (view) => { toggleComment(view); },
  wrap(view, before, after) {
    view.dispatch(view.state.changeByRange((r) => ({
      changes: [{ from: r.from, insert: before }, { from: r.to, insert: after }],
      range: EditorSelection.range(r.from + before.length, r.to + before.length),
    })), { userEvent: "input", annotations: Untracked.of(true), scrollIntoView: true });
  },
};

/* ---------- Context menu (imitates the native Electron menu) ---------- */

const GROUP_BREAK = { separator: true };

function buildMenuModel(view, hit) {
  const { state } = view;
  const sel = state.selection.main;
  const hasSel = !sel.empty;
  const suggesting = $('.seg [aria-pressed="true"]')?.textContent.trim() === "Suggesting";
  const say = (msg) => () => status(msg);
  const groups = [];

  if (hit.grammar) {
    const g = hit.grammar;
    groups.push([
      ...g.actions.slice(0, 1).map((a) => ({ label: a.name, bold: true, run: () => a.apply(view, g.from, g.to) })),
      { label: "Add to dictionary", run: say("Would add “results shows” to the project dictionary") },
      ...g.actions.slice(1).map((a) => ({ label: a.name, run: () => a.apply(view, g.from, g.to) })),
    ]);
  }
  if (hit.token?.kind === "cite") {
    const key = hit.token.key;
    groups.push([
      { label: "Open reference", run: say(`Would open reference ${key}`) },
      { label: "Open PDF", run: say(`Would open the PDF of ${key}`) },
      { label: "Claims citing it", run: say(`Would list the claims that cite ${key}`) },
    ]);
  }
  if (hit.token && (hit.token.kind === "ref" || hit.token.kind === "label")) {
    const key = hit.token.key;
    groups.push([
      { label: "Go to definition", run: say(`Would go to \\label{${key}}`) },
      { label: "Find references", run: say(`Would find references to ${key}`) },
      { label: "Rename label…", run: say(`Would rename ${key} across the project`) },
    ]);
  }
  if (hit.token?.kind === "gsval") {
    const claim = hit.token.key.split("/")[0];
    groups.push([
      { label: `Show claim ${claim}`, run: say(`Would show claim ${claim} in the Claim panel`) },
      { label: "Where this value comes from", run: say(`Would open the ledger entry for ${hit.token.key}`) },
      { label: "Refresh from the ledger", icon: "refresh", run: say(`Would refresh ${hit.token.key} from the ledger`) },
    ]);
  }

  groups.push([
    { label: "Cut", hint: "Ctrl+X", disabled: !hasSel, run: () => actions.cut(view) },
    { label: "Copy", hint: "Ctrl+C", disabled: !hasSel, run: () => actions.copy(view) },
    { label: "Paste", hint: "Ctrl+V", run: () => actions.paste(view) },
    { label: "Paste as plain text", hint: "Ctrl+Shift+V", run: () => actions.paste(view) },
    { label: "Select all", hint: "Ctrl+A", run: () => actions.selectAll(view) },
    { label: "Toggle % comment", hint: "Ctrl+/", run: () => actions.toggleComment(view) },
  ]);

  if (hasSel) {
    groups.push([{
      label: "Format", children: [
        { label: "Bold", hint: "\\textbf", run: () => actions.wrap(view, "\\textbf{", "}") },
        { label: "Italic", hint: "\\emph", run: () => actions.wrap(view, "\\emph{", "}") },
        { label: "Monospace", hint: "\\texttt", run: () => actions.wrap(view, "\\texttt{", "}") },
        { label: "Inline math", hint: "$…$", run: () => actions.wrap(view, "$", "$") },
        {
          label: "Display math", children: [
            { label: "equation", run: () => actions.wrap(view, "\\begin{equation}\n", "\n\\end{equation}") },
            { label: "align", run: () => actions.wrap(view, "\\begin{align}\n", "\n\\end{align}") },
          ],
        },
      ],
    }]);
    groups.push([
      { label: "Link to claim…", icon: "link", run: say("Would open the claim picker for the selection") },
      { label: "Find evidence in library", icon: "library", run: say("Would search the library for evidence for the selection") },
    ]);
    groups.push([
      { label: "Comment", icon: "comment", hint: "Ctrl+Alt+M", run: () => { location.href = COMMENT_PAGE; } },
      { label: "Note", icon: "note", run: say("Would save an anchored note on the selection") },
      {
        label: "Suggest edit", icon: "pencil", disabled: suggesting,
        title: suggesting ? "The pane is already in Suggesting mode" : "Switch to Suggesting for this span only",
        run: say("Would switch to Suggesting for this span"),
      },
    ]);
    groups.push([{
      label: "Ask the agent", agent: true, children: [
        { label: "Rewrite more clearly", agent: true, run: say("Would ask the agent to rewrite the selection; the reply arrives as a proposal") },
        { label: "Check against sources", agent: true, run: say("Would ask the agent to check the selection against the sources") },
        { label: "Explain", agent: true, run: say("Would ask the agent to explain the selection") },
        { label: "Other…", agent: true, run: say("Would open the agent with the selection attached") },
      ],
    }]);
    groups.push([{ label: "Show in PDF", icon: "arrow-right", run: say("Would scroll the PDF to the selection (SyncTeX)") }]);
  }

  groups.push([{
    label: "Insert", children: [
      { label: "Citation from library…", run: say("Would open the library picker and insert \\cite{…}") },
      { label: "Reference to label…", run: say("Would list the labels of the project") },
      { label: "Value from ledger…", run: say("Would insert a \\gsval{…} from the ledger") },
      { label: "Figure from artifact…", run: say("Would insert a figure from a run artifact") },
      { label: "Table from run…", run: say("Would insert a table from a run") },
    ],
  }]);

  return groups.flatMap((g, i) => (i ? [GROUP_BREAK, ...g] : g));
}

const menus = {
  layer: null, stack: [], view: null, hoverTimer: 0, returnFocus: true,
};

function closeMenu({ refocus = true } = {}) {
  if (!menus.layer) return;
  clearTimeout(menus.hoverTimer);
  menus.layer.remove();
  menus.layer = null;
  document.documentElement.classList.remove("has-ctx-menu");
  menus.stack = [];
  document.removeEventListener("keydown", onMenuKey, true);
  document.removeEventListener("mousedown", onOutside, true);
  window.removeEventListener("blur", closeMenu);
  window.removeEventListener("resize", closeMenu);
  if (refocus && menus.view) menus.view.focus();
}

function onOutside(e) {
  if (!menus.layer?.contains(e.target)) closeMenu({ refocus: false });
}

function renderMenu(items, label) {
  const menu = el("div", { class: "menu ctx-menu", role: "menu", "aria-label": label, tabindex: "-1" });
  for (const item of items) {
    if (item.separator) { menu.append(el("hr", { class: "menu-sep", role: "separator" })); continue; }
    const row = el("button", {
      class: `menu-item${item.agent ? " is-agent" : ""}${item.bold ? " is-primary" : ""}`, type: "button", role: "menuitem", tabindex: "-1",
      "aria-disabled": item.disabled ? "true" : null, "aria-haspopup": item.children ? "menu" : null,
      "aria-expanded": item.children ? "false" : null, title: item.title,
    });
    row.append(item.icon || item.agent ? icon(item.agent ? "sparkle" : item.icon, "ci") : el("span", { class: "ci" }));
    row.append(el("span", { class: "label" }, item.label));
    if (item.hint) row.append(el("span", { class: "hint" }, item.hint));
    if (item.children) row.append(icon("chevron-right", "sub"));
    row._item = item;
    menu.append(row);
  }
  return menu;
}

/* Place a fixed menu at x, y; flip to the other side of the anchor (or clamp) so it stays inside the viewport. */
function place(menu, x, y, anchorRect) {
  menu.style.left = "0px";
  menu.style.top = "0px";
  const w = menu.offsetWidth;
  const h = menu.offsetHeight;
  const pad = 6;
  let left = x;
  if (left + w > innerWidth - pad) left = anchorRect ? anchorRect.left - w + 4 : x - w;
  left = Math.max(pad, Math.min(left, innerWidth - w - pad));
  let top = y;
  if (top + h > innerHeight - pad) top = anchorRect ? innerHeight - h - pad : y - h;
  top = Math.max(pad, Math.min(top, innerHeight - h - pad));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
}

function enabledRows(menu) {
  return [...menu.querySelectorAll(":scope > .menu-item")].filter((r) => r.getAttribute("aria-disabled") !== "true");
}

function focusRow(row) {
  if (!row) return;
  row.focus({ preventScroll: true });
}

function closeFrom(depth) {
  while (menus.stack.length > depth) {
    const m = menus.stack.pop();
    m.opener?.setAttribute("aria-expanded", "false");
    m.el.remove();
  }
}

function openSubmenu(row, { focus = false } = {}) {
  const item = row._item;
  const owner = row.closest(".ctx-menu");
  const depth = menus.stack.findIndex((m) => m.el === owner) + 1;
  if (menus.stack[depth]?.opener === row) { if (focus) focusRow(enabledRows(menus.stack[depth].el)[0]); return; }
  closeFrom(depth);
  const sub = renderMenu(item.children, item.label);
  sub.classList.add("ctx-sub");
  menus.layer.append(sub);
  menus.stack.push({ el: sub, opener: row });
  row.setAttribute("aria-expanded", "true");
  const r = row.getBoundingClientRect();
  place(sub, r.right - 2, r.top - 5, r);
  if (focus) focusRow(enabledRows(sub)[0]);
}

function activate(row) {
  const item = row._item;
  if (!item || row.getAttribute("aria-disabled") === "true") return;
  if (item.children) { openSubmenu(row, { focus: true }); return; }
  const view = menus.view;
  closeMenu();
  view.focus();
  item.run?.();
}

function onMenuKey(e) {
  if (!menus.layer) return;
  const active = document.activeElement;
  const menu = active?.closest?.(".ctx-menu") ?? menus.stack[0].el;
  const depth = Math.max(0, menus.stack.findIndex((m) => m.el === menu));
  const rows = enabledRows(menu);
  const i = rows.indexOf(active);
  let handled = true;
  switch (e.key) {
    case "ArrowDown": focusRow(rows[(i + 1) % rows.length]); break;
    case "ArrowUp": focusRow(rows[(i <= 0 ? rows.length : i) - 1]); break;
    case "Home": focusRow(rows[0]); break;
    case "End": focusRow(rows[rows.length - 1]); break;
    case "ArrowRight": if (active?._item?.children) openSubmenu(active, { focus: true }); break;
    case "ArrowLeft":
      if (depth > 0) { const opener = menus.stack[depth].opener; closeFrom(depth); focusRow(opener); }
      break;
    case "Enter": case " ": if (active?._item) activate(active); break;
    case "Escape":
      if (depth > 0) { const opener = menus.stack[depth].opener; closeFrom(depth); focusRow(opener); } else closeMenu();
      break;
    case "Tab": break;
    default: handled = false;
  }
  if (handled) { e.preventDefault(); e.stopPropagation(); }
}

function openMenu(view, x, y, hit, { keyboard = false } = {}) {
  closeMenu({ refocus: false });
  menus.view = view;
  view.dispatch({ effects: closeHoverTooltips });
  const layer = el("div", { class: "ctx-layer" });
  const root = renderMenu(buildMenuModel(view, hit), "Editor context menu");
  layer.append(root);
  document.body.append(layer);
  menus.layer = layer;
  document.documentElement.classList.add("has-ctx-menu");
  menus.stack = [{ el: root, opener: null }];
  place(root, x, y);

  root.addEventListener("mouseover", (e) => {
    const row = e.target.closest(".menu-item");
    if (!row || !row._item) return;
    const owner = row.closest(".ctx-menu");
    const depth = menus.stack.findIndex((m) => m.el === owner) + 1;
    clearTimeout(menus.hoverTimer);
    if (row.getAttribute("aria-disabled") !== "true") row.focus({ preventScroll: true });
    if (row._item.children) menus.hoverTimer = setTimeout(() => openSubmenu(row), 90);
    else menus.hoverTimer = setTimeout(() => closeFrom(depth), 90);
  });
  layer.addEventListener("mouseover", (e) => {
    const owner = e.target.closest(".ctx-sub");
    if (!owner) return;
    const row = e.target.closest(".menu-item");
    if (row && row._item && row.getAttribute("aria-disabled") !== "true") row.focus({ preventScroll: true });
    if (row?._item?.children) { clearTimeout(menus.hoverTimer); menus.hoverTimer = setTimeout(() => openSubmenu(row), 90); }
  });
  layer.addEventListener("click", (e) => {
    const row = e.target.closest(".menu-item");
    if (row) activate(row);
  });
  layer.addEventListener("contextmenu", (e) => e.preventDefault());

  document.addEventListener("keydown", onMenuKey, true);
  document.addEventListener("mousedown", onOutside, true);
  window.addEventListener("blur", closeMenu);
  window.addEventListener("resize", closeMenu);
  if (keyboard) focusRow(enabledRows(root)[0]); else root.focus({ preventScroll: true });
}

/* What is under the pointer or caret: the grammar finding, the \cite / \ref / \label / \gsval token, the selection. */
function contextAt(view, pos, target) {
  const pill = target?.closest?.(".val-pill");
  let token = tokenAt(view.state, pos);
  if (pill) {
    const at = view.posAtDOM(pill);
    token = tokenAt(view.state, at) ?? token;
  }
  return { token, grammar: grammarAt(view.state, pos) };
}

function installContextMenu(view) {
  view.dom.addEventListener("contextmenu", (e) => {
    if (!e.target.closest(".cm-content")) return;
    e.preventDefault();
    const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }, false);
    const sel = view.state.selection.main;
    if (sel.empty || pos < sel.from || pos > sel.to) view.dispatch({ selection: EditorSelection.cursor(pos) });
    openMenu(view, e.clientX, e.clientY, contextAt(view, pos, e.target));
  });
  view.dom.addEventListener("keydown", (e) => {
    if (e.key !== "ContextMenu" && !(e.key === "F10" && e.shiftKey)) return;
    e.preventDefault();
    const head = view.state.selection.main.head;
    const c = view.coordsAtPos(head) ?? view.dom.getBoundingClientRect();
    openMenu(view, c.left, (c.bottom ?? c.top) + 2, contextAt(view, head, null), { keyboard: true });
  });
  /* A scroll in the editor moves what the menu pointed at */
  view.scrollDOM.addEventListener("scroll", () => closeMenu({ refocus: false }), { passive: true });
}

/* ---------- Pane header and dock: Editing / Suggesting switch, Accept / Reject on the review cards ---------- */

function wireReviewChrome(view) {
  const seg = $('.seg[aria-label="Editing mode"]');
  seg?.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
    view.dispatch({ effects: setSuggesting.of(btn.textContent.trim() === "Suggesting") });
    status(btn.textContent.trim() === "Suggesting" ? "Suggesting: your edits become tracked changes" : "Editing: your edits go straight into the text");
  });
  /* Each review card in the dock names its record: data-review="<group>", its buttons data-act="accept|reject" */
  $(".dock")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-act]");
    const card = btn?.closest("[data-review]");
    if (!card) return;
    const group = card.dataset.review;
    if (btn.dataset.act === "accept") (group.startsWith("agent") ? acceptAgent : acceptGroup)(view, group);
    else (group.startsWith("agent") ? (v, g) => dropRecord(v, g, "review.reject") : rejectGroup)(view, group);
    card.hidden = true;
    const count = $(".tab-count");
    if (count) count.textContent = String(Math.max(0, Number(count.textContent) - 1));
  });
}

/* ---------- Mount ---------- */

const host = $("#editor");
try {
  const view = new EditorView({ state: state0(), parent: host });
  host.querySelector(".editor-fallback")?.remove();
  installContextMenu(view);
  wireReviewChrome(view);
  showPending(view.state);
  onUpdate({ selectionSet: true, state: view.state });
  /* Hooks for the test script and for anyone poking at the mockup in the console */
  window.gsEditor = { view, status, openMenu, closeMenu, forceLinting: () => forceLinting(view) };
  document.documentElement.dataset.editor = "ready";
} catch (error) {
  console.error(error);
  host.querySelector(".editor-fallback")?.removeAttribute("hidden");
  document.documentElement.dataset.editor = "failed";
}
})().catch((e) => {
  const host = document.getElementById("editor");
  if (host) host.insertAdjacentHTML("afterbegin", `<p class="editor-error" role="alert">The editor could not load (${e && e.message ? e.message : e}). It needs network access to esm.sh.</p>`);
  console.error(e);
});

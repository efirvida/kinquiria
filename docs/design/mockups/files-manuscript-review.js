/* The review states of the manuscript viewer (files-manuscript-review.html), chosen by address (#hash).
   Mockup only: the application draws these from the editor's own state. Nothing here is behaviour of the product.
   An element with data-s is shown only in the listed states; with data-s-hide it is hidden in them. The tokens "review" (the dock of
   manuscript.html), "sel" (a selection) and "plus" (the "+" in the gutter) stand for groups of states. */
(() => {
  "use strict";
  const SEL = ["sel", "plus"];
  const MSG = {
    suggesting: "Suggesting: your edits become tracked changes",
    editing: "Editing: your edits go straight into the text",
    "note-saved": "Note saved",
    posted: "Comment posted",
    "posted-agent": "Comment posted · the agent will reply with a proposal",
    "write-first": "Write the comment first",
    "select-comment": "Select some text, or put the cursor on a line with text, to comment on it",
    "select-note": "Select some text, or put the cursor on a line with text, to keep a note on it",
    "no-text": "There is no text on this line to comment on",
    copied: "Copied",
    "clipboard-empty": "Clipboard is empty",
  };
  const POSTED = { tokens: ["review", ...SEL], cur: 18, count: 6, meta: "5 open · 1 anchor lost", focus: true };
  const STATES = {
    "hint-idle": {},
    "hint-selected": { tokens: SEL, cur: 18, focus: true },
    "line-plus": { tokens: ["plus19"] },
    composer: { tokens: ["review", ...SEL], cur: 18, field: true },
    "composer-invalid": { tokens: ["review", ...SEL], cur: 18, invalid: true, field: true, msg: "write-first" },
    "comment-posted": { ...POSTED, msg: "posted" },
    "comment-posted-agent": { ...POSTED, msg: "posted-agent" },
    note: { tokens: SEL, cur: 18 },
    "status-note-saved": { tokens: SEL, cur: 18, focus: true, msg: "note-saved" },
    tooltip: { tokens: ["plus"] },
    ghost: {},
    editing: { mode: "Editing", msg: "editing" },
    "status-suggesting": { msg: "suggesting" },
    "review-dock": { tokens: ["review"] },
    accepted: { tokens: ["review"], count: 4, meta: "3 open · 1 anchor lost" },
    rejected: { tokens: ["review"], count: 4, meta: "3 open · 1 anchor lost" },
    "status-select-text-comment": { cur: 10, pos: "Ln 10, Col 1", focus: true, msg: "select-comment" },
    "status-select-text-note": { cur: 10, pos: "Ln 10, Col 1", focus: true, msg: "select-note" },
    "status-no-text": { msg: "no-text" },
    "status-copied": { msg: "copied" },
    "status-clipboard-empty": { msg: "clipboard-empty" },
  };
  const $ = (s) => document.querySelector(s);

  const apply = () => {
    const id = location.hash.slice(1);
    const name = STATES[id] ? id : "hint-idle";
    const st = STATES[name];
    const tokens = [name, ...(st.tokens ?? [])];
    document.documentElement.dataset.s = name;
    for (const node of document.querySelectorAll("[data-s]")) node.hidden = !node.dataset.s.split(" ").some((t) => tokens.includes(t));
    for (const node of document.querySelectorAll("[data-s-hide]")) node.hidden = node.dataset.sHide.split(" ").some((t) => tokens.includes(t));

    const selected = tokens.includes("sel");
    $("#sel-hint .when-idle").hidden = selected;
    $("#sel-hint .when-selected").hidden = !selected;
    document.querySelector(".pane-body").classList.toggle("cm-focused", !!st.focus);

    const cur = st.cur ?? 16;
    document.querySelectorAll(".code-line").forEach((l) => {
      const n = l.querySelector(".ln");
      l.classList.toggle("is-cur", n.lastChild && n.lastChild.nodeType === 3 && parseInt(n.lastChild.textContent, 10) === cur);
    });
    $("#sync-line").textContent = String(cur);
    $("#sb-pos").textContent = st.pos ?? (cur === 18 ? "Ln 18, Col 45" : "Ln 16, Col 38");

    document.querySelectorAll('.seg[aria-label="Editing mode"] button').forEach((b) => {
      b.setAttribute("aria-pressed", String(b.textContent.trim() === (st.mode ?? "Suggesting")));
    });
    const ta = $("#draft-text");
    if (ta) { if (st.invalid) ta.setAttribute("aria-invalid", "true"); else ta.removeAttribute("aria-invalid"); if (st.field) ta.focus(); }
    if (st.count != null) { $("#rv-count").textContent = String(st.count); $("#rv-meta").textContent = st.meta; }
    else { $("#rv-count").textContent = "5"; $("#rv-meta").textContent = "4 open · 1 anchor lost"; }

    const box = $("#sb-msg");
    if (!st.msg) { box.hidden = true; box.textContent = ""; return; }
    if (st.msg === "note-saved") {
      const span = document.createElement("span");
      const link = document.createElement("a");
      link.href = "map.html";
      link.textContent = "Open in Notes";
      span.append(MSG[st.msg], " · ", link);
      box.replaceChildren(span);
    } else box.textContent = MSG[st.msg];
    box.hidden = false;
  };
  addEventListener("hashchange", apply);
  apply();
})();

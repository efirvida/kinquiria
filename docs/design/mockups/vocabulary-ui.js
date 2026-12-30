/* Small parts shared by the vocabulary pages (keywords, keyword-review, taxonomy, taxonomy-theme, vocabulary-map).
   Needs shared-ui.js. Styles: vocabulary.css. Mockup only: nothing is saved.
     VocabularyUI.icon(name) / esc(text) / plural(n, one, many)
     VocabularyUI.menu(id)                     wires the button #id and the menu it controls: a choice closes it, arrow keys move in it.
     VocabularyUI.fold(label, meta, body, {open, id})   a folded section of Details (.ref-fold), with its count.
     VocabularyUI.origin(row)                  who gave a keyword to its references: the authors, the agent or you.
     VocabularyUI.say(html, undo)              one line at the foot of the main area; undo adds an Undo button.
     VocabularyUI.dialog({title, note, body, ok, danger, onOpen, onOk})   one dialog with Cancel and one decision. Returns open(button).
     VocabularyUI.agentPanel({you, agent, about})   the Agent tab: the same agent, about what is selected.
     VocabularyUI.importDialog / suggestDialog      Import a vocabulary… and Suggest missing keywords…, the same from every page. */
(() => {
  const icon = (name, cls = 'i') => '<svg class="' + cls + '" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const plural = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many);

  /* Icons a page's own sprite may lack. */
  const ICONS = {
    'arrow-left': '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    'arrow-right': '<path d="M5 12h14M13 6l6 6-6 6"/>',
    'arrow-up': '<path d="M12 19V5M6 11l6-6 6 6"/>',
    'arrow-down': '<path d="M12 5v14M6 13l6 6 6-6"/>',
    'corner-down': '<path d="M6 5v7a3 3 0 0 0 3 3h9M14.5 11.5L18 15l-3.5 3.5"/>',
    'user': '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c.6-3.6 3.3-5.5 7-5.5s6.400 1.900 7 5.500"/>',
    'shuffle': '<path d="M4 7h3c5 0 5 10 10 10h3M4 17h3c1.700 0 2.800-1.100 3.700-2.600M13.300 9.600C14.200 8.100 15.300 7 17 7h3M17.500 4.500L20 7l-2.500 2.500M17.500 14.500L20 17l-2.500 2.500"/>',
    'split': '<path d="M12 20v-6M12 14L6 8M12 14l6-6M6 12V8h4M18 12V8h-4"/>',
    'history': '<path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.500M4 4.500v4h4M12 8v4.500l3 1.800"/>',
    'help-circle': '<circle cx="12" cy="12" r="9"/><path d="M9.600 9.500a2.500 2.500 0 1 1 3.600 2.200c-.8.400-1.200.9-1.200 1.800M12 16.700v.1"/>',
    'merge': '<path d="M12 4v7M12 11l-6 7M12 11l6 7M6 14v4h4M18 14v4h-4"/>',
    'layers': '<path d="M12 4l8.500 4.500L12 13 3.500 8.500z"/><path d="M3.500 12.500L12 17l8.500-4.500M3.500 16.500L12 21l8.500-4.500"/>',
    'pin': '<path d="M12 15v6M8 4h8l-1 6 3 3v2H6v-2l3-3z"/>',
    'link': '<path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700l-1.200 1.200"/><path d="M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700l1.200-1.200"/>',
    'save': '<path d="M5 4h11l3 3v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
    'scatter': '<circle cx="6" cy="7" r="2"/><circle cx="17.500" cy="6" r="1.500"/><circle cx="14" cy="16" r="3"/><circle cx="5.500" cy="18" r="1.300"/>',
    'copy': '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    'bar-chart': '<path d="M5 20V11M12 20V4M19 20v-6"/>',
    'trash': '<path d="M5 7h14M10 11v6M14 11v6M9 7V4h6v3M7 7l1 13h8l1-13"/>',
    'calendar': '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
    'info': '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.1"/>'
  };
  const missing = Object.keys(ICONS).filter(id => !document.getElementById('i-' + id));
  if (missing.length) document.body.insertAdjacentHTML('afterbegin', '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">' + missing.map(id => '<symbol id="i-' + id + '" viewBox="0 0 24 24">' + ICONS[id] + '</symbol>').join('') + '</svg>');

  function menu(id) {
    const button = document.getElementById(id), panel = document.getElementById(button.getAttribute('aria-controls'));
    const items = () => [...panel.querySelectorAll('[role^="menuitem"]:not([hidden]):not(:disabled)')];
    const pop = SharedUI.popover({ button, panel, inside: '.menu-anchor:has(#' + id + ')', onChange: open => { if (open && items()[0]) items()[0].focus(); } });
    panel.addEventListener('click', event => {
      const item = event.target.closest('[role="menuitem"], [role="menuitemradio"]');
      if (item && item.getAttribute('aria-disabled') !== 'true') { pop.set(false); if (document.activeElement === document.body || panel.contains(document.activeElement)) button.focus(); }
    });
    panel.addEventListener('keydown', event => {
      const all = items(), at = all.indexOf(document.activeElement);
      const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[event.key];
      if (next === undefined || at < 0) return;
      event.preventDefault(); all[(next + all.length) % all.length].focus();
    });
    return pop;
  }

  const fold = (label, meta, body, { open = false, id = '' } = {}) => '<details class="ref-fold"' + (id ? ' id="' + id + '"' : '') + (open ? ' open' : '') + '><summary>' + icon('chevron-right', 'i i-sm twisty')
    + '<span class="label">' + label + '</span><span class="meta tnum">' + meta + '</span></summary>' + body + '</details>';

  function origin(row) {
    const parts = [];
    if (row.extracted) parts.push('<span title="Printed by the authors in their keywords">' + row.extracted + ' by authors</span>');
    if (row.inferred) parts.push('<span class="is-inferred" title="Suggested by the agent and accepted by you. The authors did not print it.">' + icon('sparkle') + row.inferred + ' by the agent</span>');
    if (row.manual) parts.push('<span title="Added by you">' + icon('user') + row.manual + ' by you</span>');
    return '<span class="kt-prov">' + (parts.join('') || '<span>by you, no references yet</span>') + '</span>';
  }

  function say(html, undo) {
    let line = document.getElementById('vt-say');
    if (!line) {
      document.querySelector('.main').insertAdjacentHTML('beforeend', '<div class="vt-say" id="vt-say" role="status"></div>');
      line = document.getElementById('vt-say');
    }
    line.innerHTML = icon('check-circle') + '<span class="grow">' + html + '</span>' + (undo ? '<button class="btn btn-ghost btn-sm" type="button" data-undo>Undo</button>' : '')
      + '<button class="btn btn-ghost btn-icon btn-sm" type="button" data-hide aria-label="Hide this message" title="Hide">' + icon('x') + '</button>';
    line.hidden = false;
    line.querySelector('[data-hide]').onclick = () => { line.hidden = true; };
    if (undo) line.querySelector('[data-undo]').onclick = () => { undo(); line.hidden = true; };
  }

  let seq = 0;
  function dialog({ title, note = '', body = '', ok, danger, onOpen, onOk }) {
    const id = 'vd-' + (++seq);
    document.body.insertAdjacentHTML('beforeend', '<div class="scrim" hidden><div class="dialog modal kt-editor vt-dialog" role="dialog" aria-modal="true" aria-labelledby="' + id + '">'
      + '<button class="btn btn-ghost btn-icon btn-sm dialog-close" type="button" aria-label="Close" title="Close">' + icon('x') + '</button>'
      + '<h2 class="dialog-title" id="' + id + '">' + title + '</h2>' + (note ? '<p class="dialog-note">' + note + '</p>' : '')
      + '<form>' + body + '<div class="dialog-actions"><button class="btn" type="button" data-cancel>Cancel</button><button class="btn ' + (danger ? 'btn-danger' : 'btn-primary') + '" type="submit">' + ok + '</button></div></form></div></div>');
    const root = document.body.lastElementChild, modal = SharedUI.modal({ root });
    root.querySelector('.dialog-close').onclick = modal.close;
    root.querySelector('[data-cancel]').onclick = modal.close;
    root.querySelector('form').onsubmit = event => { event.preventDefault(); modal.close(); if (onOk) onOk(root); };
    const open = (from, data) => { if (onOpen) onOpen(root, data); modal.open(root.querySelector('form input, form select, form textarea, form [data-choose]') || root.querySelector('[data-cancel]'), from); };
    open.root = root;
    return open;
  }

  const agentPanel = ({ you, agent, about }) => '<div class="dock-scroll">'
    + '<p class="meta">About: <b>' + esc(about) + '</b></p>'
    + '<div class="msg msg-user"><div class="msg-head">' + icon('comment') + 'You<span class="when">10:31</span></div><div class="msg-body"><p>' + you + '</p></div></div>'
    + '<div class="msg msg-agent"><div class="msg-head">' + icon('sparkle') + 'Agent<span class="when">10:31</span></div><div class="msg-body"><p>' + agent + '</p></div></div></div>'
    + '<div class="composer"><div class="composer-box"><label class="sr-only" for="prompt">Message the agent</label>'
    + '<textarea class="textarea" id="prompt" rows="2" placeholder="Message the agent. Type @ to mention a keyword, theme or reference."></textarea>'
    + '<div class="composer-bar"><label class="sr-only" for="model">Model</label><select class="select" id="model"><option>Sonnet 5.5</option><option>Opus 5.5</option><option>Fable 5.1</option><option>Haiku 5.5</option></select>'
    + '<button class="btn btn-sm btn-primary btn-icon send" type="button" aria-label="Send message" title="Send (Enter)">' + icon('arrow-up') + '</button></div></div>'
    + '<p class="composer-hint">Enter to send · Shift+Enter for a new line</p></div>';

  const choice = (name, value, title, text, on) => '<label class="choice"><input type="radio" name="' + name + '" value="' + value + '"' + (on ? ' checked' : '') + '><span><b>' + title + '</b><span class="meta">' + text + '</span></span></label>';

  /* Both end in the review queue: an imported list and the agent only suggest. */
  let importer, suggester;
  const importDialog = from => (importer = importer || dialog({
    title: 'Import a vocabulary', ok: 'Look for matches',
    note: 'A published list of subjects can show that two of your keywords mean the same. Your references keep their own keywords, and each match waits in Suggested keywords until you accept it.',
    body: '<div class="vt-file"><button class="btn" type="button" data-choose>' + icon('folder-open') + 'Choose a file…</button><span class="meta trunc" data-file role="status">No file chosen</span></div>'
      + '<p class="field-help">A SKOS file (.rdf, .ttl, .nt), or a table (.csv, .tsv) with the name of each subject and, if it has them, its code and its other names.</p>',
    onOpen: root => {
      const ok = root.querySelector('[type="submit"]'), file = root.querySelector('[data-file]'), choose = root.querySelector('[data-choose]');
      ok.disabled = true; file.textContent = 'No file chosen';
      choose.onclick = () => { file.textContent = 'MSC2020.ttl'; ok.disabled = false; };
    },
    onOk: () => say('MSC2020: 6,206 subjects read, 2 suggestions. They wait in <a href="keyword-review.html">Suggested keywords</a>.'),
  }))(from);
  const suggestDialog = from => (suggester = suggester || dialog({
    title: 'Suggest missing keywords', ok: 'Start',
    note: 'The agent reads references that have no keywords and suggests some, with the sentence each one comes from. They wait in Suggested keywords until you accept them.',
    body: '<div class="choices" role="radiogroup" aria-label="Which references">' + choice('which', 'none', '12 references without keywords', 'It reads their title and abstract, 25 references at a time.', true)
      + choice('which', 'all', 'All 214 references', 'Takes longer. It never repeats a suggestion you rejected.') + '</div>',
    onOk: () => {
      say('The agent is reading 12 references. Its suggestions will wait in <a href="keyword-review.html">Suggested keywords</a>.');
      setTimeout(() => say('The agent finished. 9 new suggestions wait in <a href="keyword-review.html">Suggested keywords</a>.'), 6000);
    },
  }))(from);

  window.VocabularyUI = { icon, esc, plural, menu, fold, origin, say, dialog, agentPanel, choice, importDialog, suggestDialog };
})();

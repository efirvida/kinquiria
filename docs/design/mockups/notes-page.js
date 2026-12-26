/* notes.html. The address keeps the state, so each can be linked and looked at:
     (none) the list      #graph        #filter (the Filters open)      #selected (two notes chosen)      #empty (no notes yet)
     #note, #note=<id>    #edit         #conflict (changed outside the app)
     #new  #rename  #delete (nothing uses it)  #in-use (refused, with what uses it)  #share  #memory  #claim   dialogs over the list */
(() => {
  const { NOTES, KIND, byId, ic, esc, tags, details } = NoteParts;
  const $ = id => document.getElementById(id);
  const table = document.querySelector('.notes-table');
  const showDock = SharedUI.dockTabs();
  const state = { selected: ['spectrum'], anchor: 'spectrum', sort: 'when', columns: { tags: true, used: true, when: true, on: false, by: false }, tags: new Set() };
  const COLUMNS = [['tags', 'Tags', '35%'], ['used', 'Used in', '72px'], ['on', 'Belongs to', '18%'], ['by', 'Written by', '92px'], ['when', 'Updated', '112px']];

  /* ---------- The table ---------- */
  function shown() {
    const q = $('notes-search').value.trim().toLowerCase(), kind = $('nf-kind').value, by = $('nf-by').value;
    const list = NOTES.filter(n => (!q || (n.title + n.body + (n.on || '')).toLowerCase().includes(q)) && (!kind || n.kind === kind) && (!by || n.by === by)
      && [...state.tags].every(t => n.tags.some(x => x.label === t)));
    if (state.sort === 'title') list.sort((a, b) => a.title.localeCompare(b.title));
    if (state.sort === 'used') list.sort((a, b) => b.used.length - a.used.length);
    return list;
  }
  function cell(n, key) {
    if (key === 'tags') {
      const all = (n.suggested ? ['<span class="tag tag-proposed" title="Suggested by the agent. Accept or reject it in Details.">' + ic('sparkle') + esc(n.suggested) + '</span>'] : []).concat(n.tags.map(t => tags({ tags: [t] })));
      return '<div class="notes-tags">' + all.slice(0, 2).join('') + (all.length > 2 ? '<span class="meta" title="' + n.tags.map(t => esc(t.label)).join(', ') + '">+' + (all.length - 2) + '</span>' : '') + '</div>';
    }
    if (key === 'used') return String(n.used.length);
    if (key === 'on') return esc(n.on || '');
    if (key === 'by') return n.by === 'agent' ? 'The agent' : 'You';
    return n.when;
  }
  function draw() {
    const cols = COLUMNS.filter(c => state.columns[c[0]]), list = shown();
    const head = (key, label) => '<th scope="col"' + (key === 'used' ? ' class="r"' : '') + (state.sort === key ? ' aria-sort="' + (key === 'title' ? 'ascending' : 'descending') + '"' : '') + '>' + (['title', 'used', 'when'].includes(key) ? '<button type="button" data-sort="' + key + '">' + label + (state.sort === key ? ic(key === 'title' ? 'arrow-up' : 'arrow-down') : '') + '</button>' : label) + '</th>';
    table.querySelector('colgroup').innerHTML = '<col>' + cols.map(c => '<col style="width:' + c[2] + '">').join('');
    table.querySelector('thead').innerHTML = '<tr>' + head('title', 'Title') + cols.map(c => head(c[0], c[1])).join('') + '</tr>';
    table.querySelector('tbody').innerHTML = list.map(n => {
      const on = state.selected.includes(n.id);
      return '<tr data-id="' + n.id + '" aria-selected="' + on + '" tabindex="' + (n.id === state.anchor || (!list.some(x => x.id === state.anchor) && n === list[0]) ? 0 : -1) + '">'
        + '<td><span class="cell-lead"><svg class="i" role="img" aria-label="' + KIND[n.kind][1] + '"><use href="#i-' + KIND[n.kind][0] + '"/></svg><span class="notes-title"><span class="cell-title">' + esc(n.title) + '</span>' + (n.on || n.by === 'agent' ? '<span class="cell-meta">' + [n.on, n.by === 'agent' ? 'by the agent' : ''].filter(Boolean).map(esc).join(' · ') + '</span>' : '') + '</span></span></td>'
        + cols.map(c => '<td' + (c[0] === 'used' ? ' class="r"' : '') + '>' + cell(n, c[0]) + '</td>').join('') + '</tr>';
    }).join('');
    $('notes-none').hidden = list.length > 0;
    $('notes-count').textContent = list.length === NOTES.length ? NOTES.length + ' notes' : list.length + ' of ' + NOTES.length + ' notes';
    const active = state.tags.size + ($('nf-kind').value ? 1 : 0) + ($('nf-by').value ? 1 : 0) + ($('nf-when').selectedIndex ? 1 : 0);
    $('notes-filter').querySelector('span').textContent = active ? 'Filters · ' + active : 'Filters';
  }

  /* ---------- Details ---------- */
  function drawDetails() {
    const host = $('details');
    if (location.hash === '#empty') { host.innerHTML = '<p class="muted">Select a note to see its text, its tags and where it is used.</p>'; return; }
    const chosen = state.selected.map(byId);
    if (!chosen.length) { host.innerHTML = '<p class="muted">Select a note to see its text, its tags and where it is used.</p>'; return; }
    if (chosen.length > 1) {
      host.innerHTML = '<section class="ref-sec"><h2 class="ref-title">' + chosen.length + ' notes selected</h2><ul class="np-used notes-chosen">' + chosen.map(n => '<li>' + ic(KIND[n.kind][0]) + '<span class="trunc">' + esc(n.title) + '</span></li>').join('') + '</ul>'
        + '<div class="ref-actions"><button class="btn btn-primary" type="button" data-map>Make a map</button><button class="btn" type="button" data-tag>Add a tag…</button></div></section>';
      host.querySelector('[data-map]').addEventListener('click', () => NoteParts.makeMap());
      host.querySelector('[data-tag]').addEventListener('click', () => NoteParts.dialog({ title: 'Add a tag to ' + chosen.length + ' notes', body: '<div data-t></div>', actions: [{ label: 'Cancel' }, { label: 'Add', kind: 'primary' }], onOpen: root => NoteTags.mount(root.querySelector('[data-t]'), { id: 'many', suggestions: NoteParts.SUGGESTED }) }));
      return;
    }
    const page = !$('note-page').hidden, graph = !$('notes-graph').hidden;
    const why = graph && window.NotesGraph ? NotesGraph.reasons(chosen[0].id) : [];
    details(host, chosen[0], { text: !page, open: !page, foldUsed: !page, extra: graph ? '<details class="ref-fold" open><summary>' + ic('chevron-right', 'i-sm twisty') + '<span class="label">Connected because it</span><span class="meta">' + why.length + '</span></summary>' + (why.length ? '<ul class="notes-reasons">' + why.map(w => '<li>' + esc(w) + '</li>').join('') + '</ul>' : '<p class="note-caption">Nothing connects it to another note.</p>') + '</details>' : '' });
    NoteParts.agent($('panel-agent'), { about: [[KIND[chosen[0].kind][0], chosen[0].title]], ask: [{ label: 'Summarise this note' }, { label: 'Find related notes and sources' }, { label: 'What contradicts it?' }] });
  }
  function select(ids, anchor) { state.selected = ids; state.anchor = anchor || ids[0] || state.anchor; draw(); drawDetails(); if (window.NotesGraph && ids.length === 1) NotesGraph.select(ids[0]); }
  NoteParts.onChange = () => { draw(); };

  const openNote = id => { location.hash = '#note=' + id; };
  table.addEventListener('click', event => {
    const sort = event.target.closest('[data-sort]');
    if (sort) { state.sort = sort.dataset.sort; draw(); table.querySelector('[data-sort="' + state.sort + '"]').focus(); return; }
    const row = event.target.closest('tr[data-id]');
    if (!row) return;
    const id = row.dataset.id, ids = shown().map(n => n.id);
    if (event.shiftKey) { const a = ids.indexOf(state.anchor), b = ids.indexOf(id); select(ids.slice(Math.min(a, b), Math.max(a, b) + 1), state.anchor); }
    else if (event.ctrlKey || event.metaKey) select(state.selected.includes(id) ? state.selected.filter(x => x !== id) : [...state.selected, id], id);
    else select([id], id);
    table.querySelector('tr[data-id="' + id + '"]')?.focus();
  });
  table.addEventListener('dblclick', event => { const row = event.target.closest('tr[data-id]'); if (row) openNote(row.dataset.id); });
  table.addEventListener('contextmenu', event => {
    const row = event.target.closest('tr[data-id]');
    if (!row) return;
    event.preventDefault();
    if (!state.selected.includes(row.dataset.id)) select([row.dataset.id]);
    RowMenu.open([{ label: 'Open', icon: 'file-text', hint: 'Enter', run: () => openNote(row.dataset.id) }, ...NoteParts.rows(byId(row.dataset.id))], { x: event.clientX, y: event.clientY, from: table.querySelector('tr[data-id="' + row.dataset.id + '"]'), label: 'Note' });
  });
  table.addEventListener('keydown', event => {
    const row = event.target.closest('tr[data-id]');
    if (!row || event.target !== row) return;
    const ids = shown().map(n => n.id), at = ids.indexOf(row.dataset.id);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: ids.length - 1 }[event.key];
    if (to !== undefined) {
      event.preventDefault();
      const id = ids[Math.max(0, Math.min(ids.length - 1, to))];
      if (event.shiftKey) select([...new Set([...state.selected, id])], id); else select([id], id);
      table.querySelector('tr[data-id="' + id + '"]').focus();
    } else if (event.key === 'Enter') openNote(row.dataset.id);
    else if (event.key === 'F2') { event.preventDefault(); NoteParts.rename(byId(row.dataset.id)); }
    else if (event.key === 'Delete') NoteParts.remove(byId(row.dataset.id));
    else if (event.key === 'n' && !event.ctrlKey && !event.metaKey) { event.preventDefault(); NoteParts.makeNote(); }
  });

  /* ---------- Filters ---------- */
  const counts = {};
  NOTES.forEach(n => n.tags.forEach(t => { (counts[t.label] = counts[t.label] || { n: 0, kind: t.kind }).n += 1; }));
  /* The vocabulary first, then the tags that are only the person's. */
  const optionsOf = vocabulary => Object.entries(counts).filter(([, c]) => (c.kind === 'vocabulary') === vocabulary).sort((a, b) => b[1].n - a[1].n).map(([label, c]) => '<label class="notes-tag-option"><input type="checkbox" value="' + esc(label) + '"><span>' + esc(label) + '</span><span class="tnum muted">' + c.n + '</span></label>').join('');
  document.querySelector('.notes-tag-options').innerHTML = optionsOf(true) + '<p class="notes-tag-own">Your own tags</p>' + optionsOf(false);
  const filters = SharedUI.popover({ button: $('notes-filter'), panel: $('notes-filter-panel'), inside: '.menu-anchor:has(#notes-filter)' });
  $('notes-filter-panel').addEventListener('change', event => {
    if (event.target.type === 'checkbox') event.target.checked ? state.tags.add(event.target.value) : state.tags.delete(event.target.value);
    draw();
  });
  function clear() {
    state.tags.clear();
    $('notes-filter-panel').querySelectorAll('input').forEach(i => { i.checked = false; });
    ['nf-kind', 'nf-by', 'nf-when'].forEach(id => { $(id).selectedIndex = 0; });
    draw();
  }
  $('nf-clear').addEventListener('click', clear);
  $('notes-none-clear').addEventListener('click', () => { $('notes-search').value = ''; clear(); });
  $('notes-search').addEventListener('input', draw);
  SharedUI.popover({ button: $('ng-show'), panel: $('ng-show-panel'), inside: '.menu-anchor:has(#ng-show)' });

  $('notes-new').addEventListener('click', () => NoteParts.makeNote());
  $('empty-new').addEventListener('click', () => NoteParts.makeNote());
  RowMenu.bind($('notes-more'), () => $('notes-graph').hidden
    ? [{ label: 'Columns', icon: 'columns', sub: COLUMNS.map(c => ({ label: c[1], checked: state.columns[c[0]], run: on => { state.columns[c[0]] = on; draw(); } })) },
       { label: 'Make a map from the selected notes…', icon: 'network', run: () => NoteParts.makeMap() }, '-',
       { label: 'Notes from agent memory…', icon: 'inbox', run: () => NoteParts.memory() }]
    : [{ label: 'Make a map from these notes…', icon: 'network', run: () => NoteParts.makeMap() },
       { label: 'Save the graph as a picture', icon: 'download', run: () => window.NotesGraph && NotesGraph.save() }]);

  /* ---------- One note ---------- */
  function fillNote(note) {
    const page = $('note-page');
    page.querySelector('h1').textContent = note.title;
    page.querySelector('[data-body]').innerHTML = note.body;
    const lines = note.source || ['# ' + note.title, '', page.querySelector('[data-body]').textContent];
    $('note-source').innerHTML = lines.map((line, i) => '<div class="code-line' + (i === lines.length - 1 ? ' is-cur' : '') + '"><span class="ln" contenteditable="false">' + (i + 1) + '</span><span class="lc">' + esc(line) + '</span></div>').join('');
  }
  $('note-read').addEventListener('click', () => { location.hash = '#note=' + state.selected[0]; });
  $('note-edit').addEventListener('click', () => { location.hash = '#edit'; });
  $('note-source').addEventListener('input', () => { $('note-unsaved').hidden = false; });
  $('note-source').addEventListener('keydown', event => { if ((event.ctrlKey || event.metaKey) && event.key === 's') { event.preventDefault(); $('note-unsaved').hidden = true; } });
  document.querySelectorAll('[data-settle]').forEach(b => b.addEventListener('click', () => { location.hash = '#edit'; }));

  /* ---------- The address ---------- */
  $('view-table').addEventListener('click', () => { location.hash = '#'; });
  $('view-graph').addEventListener('click', () => { location.hash = '#graph'; });
  const DIALOG = { '#new': () => NoteParts.makeNote({ title: 'Test plan B3' }), '#rename': () => NoteParts.rename(byId('spectrum')), '#delete': () => NoteParts.remove(byId('interface')), '#in-use': () => NoteParts.remove(byId('spectrum')), '#share': () => NoteParts.share(byId('okonkwo')), '#offer': () => NoteParts.offerTag('block-order'), '#memory': NoteParts.memory };
  NoteParts.onDialogClose = () => { if (DIALOG[location.hash]) history.replaceState(null, '', location.pathname + location.search); };
  function route() {
    const hash = location.hash, one = /^#note(?:=(.+))?$/.exec(hash), edit = hash === '#edit' || hash === '#conflict';
    // The menu of a note selects it before its dialog opens.
    if (hash === '#share') state.selected = [state.anchor = 'okonkwo'];
    if (DIALOG[hash]) { if (!table.tBodies[0].rows.length) { draw(); drawDetails(); } DIALOG[hash](); return; }
    if (one) { if (one[1]) state.selected = [byId(one[1]).id]; else if (state.selected.length !== 1) state.selected = ['spectrum']; }
    if (hash === '#retracted') state.selected = ['okonkwo'];
    if (hash === '#selected') state.selected = ['spectrum', 'rainflow', 'okonkwo'];
    if (edit && state.selected.length !== 1) state.selected = ['spectrum'];
    state.anchor = state.selected[0] || state.anchor;
    const page = !!one || edit || hash === '#retracted', empty = hash === '#empty', graph = hash === '#graph';
    $('notes-list').hidden = page || empty;
    $('note-page').hidden = !page;
    $('notes-empty').hidden = !empty;
    $('notes-table').hidden = graph;
    $('notes-graph').hidden = !graph;
    $('view-table').setAttribute('aria-pressed', String(!graph));
    $('view-graph').setAttribute('aria-pressed', String(graph));
    if (page) {
      fillNote(byId(state.selected[0]));
      $('note-reading').hidden = edit;
      $('note-editing').hidden = !edit;
      $('note-read').setAttribute('aria-pressed', String(!edit));
      $('note-edit').setAttribute('aria-pressed', String(edit));
      $('note-conflict').hidden = hash !== '#conflict';
      $('note-unsaved').hidden = hash !== '#conflict';
    }
    document.querySelectorAll('.sidepanel [role="treeitem"]').forEach(item => item.setAttribute('aria-selected', String(page ? item.dataset.note === state.selected[0] : item.getAttribute('href') === 'notes.html')));
    if (page) document.querySelector('.sidepanel details').open = true;
    draw();
    drawDetails();
    filters.set(hash === '#filter');
  }
  window.addEventListener('hashchange', route);
  window.NotesPage = { select: id => { state.selected = [id]; state.anchor = id; draw(); drawDetails(); }, redraw: drawDetails };
  route();
  showDock('panel-details');
})();

/* reader.html. Tools of the page, what a passage opens, the notes of this source, and Extract. The address keeps the state:
     #note (or #view-note), #note=<id>   the card of a note        #edit-note      the same form that makes every note
     #delete-note  nothing uses it       #note-in-use  refused     #selection      text selected, with its bar
     #evidence     that passage for or against a claim              #find   #colour-menu   #own-colours
     #contents-closed   #contents-looking   #contents-read   #contents-none   #figure  a figure chosen, with its bar   #figure-menu   #figure-tool   #figure-note  the form of a note on it
     #annotations  Notes   #details   #claim   #agent     the dock
     #no-text      a scan  #scan-ask  read its text   #scan-reading  #scan-failed  #scan-read  its text was read   #pdf-replaced  the file changed: moved, needs review, lost
     #extract  #extract-equation  */
(() => {
  const { ic, esc, tags, form, dialog, claim, agent, swatches, pickColour } = NoteParts;
  const $ = id => document.getElementById(id);
  const root = document.documentElement, stage = document.querySelector('.stage'), pages = [...document.querySelectorAll('.stage > .rd-page')];
  const pop = $('rd-pop'), sel = $('rd-sel'), gutter = $('rd-gutter');
  const showDock = SharedUI.dockTabs();

  /* ---------- The notes on this source ---------- */
  const V = label => ({ label, kind: 'vocabulary' }), F = label => ({ label, kind: 'free' });
  const C4 = ['target', 'C-004 · Mean life to failure', 'claim', 'ledger.html'], MAP = ['network', 'Why bonded joints fail early', 'map', 'map.html'];
  const NOTES = [
    { id: 'whole', place: 'The whole source', title: 'Best data set we have for bonded joints', text: 'Best data set we have for bonded joints. Ask for the raw traces.', colour: '', by: 'you', when: '12 Oct', tags: [], used: [] },
    { id: 'conditions', place: 'p. 3', title: 'Conditioned for 28 days', text: '', colour: 'Yellow', by: 'you', when: '14 Oct', tags: [], used: [] },
    { id: 'spectrum-b', place: 'p. 3', title: 'Spectrum B is a 12-block sequence', text: 'Same number of blocks as ours, different peak.', colour: 'Blue', by: 'you', when: '14 Oct', tags: [V('spectrum loading')], used: [MAP] },
    { id: 'failure', place: 'p. 3', title: 'Definition of failure', text: '', colour: 'Pink', by: 'you', when: '14 Oct', tags: [], used: [] },
    { id: 'runouts', place: 'p. 3', title: 'No run-outs', text: 'So the means are not censored.', colour: 'Orange', by: 'you', when: '14 Oct', tags: [], used: [] },
    { id: 'gain', place: 'p. 3', title: 'The 38 % gain holds only for spectrum B', text: 'The 38 % gain holds only for spectrum B. Check it against C-004 before citing it.', colour: 'Green', by: 'you', when: 'today, 10:58', tags: [V('fatigue'), F('block-order')], used: [C4, MAP],
      also: { title: 'The number is the ratio of two means of 16 coupons.', by: 'agent' } },
    { id: 'okonkwo', place: 'p. 3', title: 'Load ratio drifts between blocks', text: 'The authors see faster stiffness loss when R changes from one block to the next. They do not say by how much.', colour: 'Blue', by: 'agent', when: '13 Oct', tags: [V('fatigue'), F('check-later')], used: [C4], answer: true },
    { id: 'rainflow-p6', place: 'p. 6', title: 'Rainflow under-predicts every coupon', text: 'Rainflow under-predicts every coupon by a factor of 2.3.', colour: 'Blue', by: 'you', when: '15 Oct', tags: [], used: [MAP] }
  ];
  NOTES.splice(6, 0, { id: 'fig-5', place: 'p. 3', figure: 'Figure 5', title: 'Read the curve of T1', text: 'Read the curve of T1 and compare it with ours.', colour: 'Orange', by: 'you', when: 'today, 11:20', tags: [], used: [] });
  const byId = id => NOTES.find(n => n.id === id);
  const regionOf = name => [...document.querySelectorAll('.stage .rd-region')].find(el => nameOf(el) === name);
  const nameOf = el => el.getAttribute('aria-label') || 'Equation 1';
  document.querySelectorAll('.rd-region').forEach(el => { el.querySelector('.rd-region-name').textContent = nameOf(el); });
  const markOf = id => document.querySelector('mark[data-note="' + id + '"]') || (byId(id)?.figure ? regionOf(byId(id).figure) : null);
  /* The picture of a figure or a table, without its caption: what a note on it shows in place of a quote */
  const pictureOf = name => { const el = regionOf(name)?.querySelector('svg:not(.i), table, .eq-body'); return el ? '<div class="rd-pic" role="img" aria-label="' + esc(name) + '">' + el.outerHTML + '</div>' : ''; };
  function frame(note) {
    const el = regionOf(note.figure);
    if (!el) return;
    el.classList.add('is-framed');
    el.style.setProperty('--fr', 'var(--hl-' + note.colour.toLowerCase() + '-rule)');
    el.querySelector('.rd-frame-sign')?.remove();
    if (note.text) el.insertAdjacentHTML('beforeend', '<span class="rd-frame-sign" aria-hidden="true">' + ic('sticky-note') + '</span>');
  }
  const sw = colour => { const key = colour.toLowerCase(); return '--sw:var(--hl-' + key + ');--sw-rule:var(--hl-' + key + '-rule)'; };
  const dot = colour => colour ? '<span class="rd-dot" role="img" aria-label="' + colour + '" title="' + colour + '" style="' + sw(colour) + '"></span>' : ic('book-open', 'i-sm');
  const quoteOf = note => markOf(note.id)?.textContent || '';
  NOTES.filter(n => n.figure).forEach(frame);
  const PLACES = { /* #pdf-replaced */
    'spectrum-b': ['Moved', 'is-off', 'arrow-right', 'Now on p. 4. The words are the same.'],
    gain: ['Needs review', 'is-doubt', 'circle-half', 'The new file says 36 %, not 38 %.'],
    'rainflow-p6': ['Lost its place', 'is-error', 'link-off', 'The passage is not in the new file. The note is kept.']
  };
  let replaced = false, openId = '';

  function drawNotes() {
    const first = ['rainflow-p6', 'gain', 'spectrum-b'].filter(id => replaced && PLACES[id]); /* what needs a person comes first */
    const list = [...first.map(byId), ...NOTES.filter(n => !first.includes(n.id))];
    $('source-notes-count').textContent = NOTES.length + 1;
    $('rd-notes').innerHTML = list.map(n => {
      const p = replaced && PLACES[n.id];
      return '<li class="rd-hl' + (n.id === openId ? ' is-open' : '') + '" data-id="' + n.id + '" tabindex="0"' + (n.id === openId ? ' aria-current="true"' : '') + '><div class="rd-hl-top">' + dot(n.colour) + '<span>' + (n.figure ? n.figure + ' · ' : '') + n.place + '</span>' + (n.by === 'agent' ? '<span class="np-agent">' + ic('sparkle', 'ico-agent') + 'by the agent</span>' : '')
        + (p ? '<span class="st st-sm rd-state ' + p[1] + '">' + ic(p[2]) + p[0] + '</span>' : '') + '<button class="btn btn-ghost btn-icon btn-sm rd-hl-more" type="button" aria-label="Actions for: ' + esc(n.title) + '" title="More">' + ic('more') + '</button></div>'
        + (n.text ? '<p class="rd-hl-q">' + esc(n.text) + '</p>' : (n.figure ? '' : '<p class="rd-hl-q is-bare">' + esc(quoteOf(n)) + '</p>')) + (n.figure ? pictureOf(n.figure) : '')
        + (n.answer ? '<p class="np-unchecked"><span>' + ic('circle-half') + 'Support not checked</span></p>' : '')
        + (p ? '<p class="rd-hl-why">' + p[3] + '</p>' + (p[0] === 'Moved' ? '' : '<div class="rd-hl-acts"><button class="btn btn-sm" type="button" data-place="again">Choose the passage</button>' + (p[0] === 'Needs review' ? '<button class="btn btn-ghost btn-sm" type="button" data-place="keep">Keep it here</button>' : '') + '</div>') : '')
        + (n.also ? '<div class="rd-hl-2"><p class="np-agent rd-hl-why">' + ic('sparkle', 'ico-agent') + 'Also here, by the agent</p><p class="rd-hl-q">' + esc(n.also.title) + '</p></div>' : '') + '</li>';
    }).join('');
  }
  $('rd-shared').innerHTML = [['p. 3', 'Compare this ratio with the ISO 9664 correction.', 'Marta Selvaggi · Rotor hub review'], ['p. 9', 'The discussion leaves humidity out.', 'Jonas Reuter · Coupon database']].map(n => '<li class="rd-hl"><div class="rd-hl-top"><span>' + n[0] + '</span><button class="btn btn-ghost btn-sm rd-hl-more" type="button" data-copy>Copy to this project</button></div><p class="rd-hl-q">' + n[1] + '</p><p class="rd-hl-why">' + n[2] + '</p></li>').join('');
  $('rd-shared').addEventListener('click', event => { const b = event.target.closest('[data-copy]'); if (b) { b.textContent = 'Copied'; b.disabled = true; } });

  const noteRows = note => [{ label: 'Edit…', icon: 'pencil', run: () => edit(note) }, { label: 'Colour', icon: 'highlighter', sub: ['Yellow', 'Green', 'Blue', 'Pink', 'Orange'].map(c => ({ label: c, dot: c.toLowerCase(), on: c === note.colour, run: () => recolour(note, c) })) }, ...NoteParts.rows(note, { inReader: true })];
  function recolour(note, colour) {
    const mark = markOf(note.id);
    if (mark && !note.figure) { mark.classList.remove('hl-' + note.colour.toLowerCase()); mark.classList.add('hl-' + colour.toLowerCase()); }
    note.colour = colour; if (note.figure) frame(note); drawNotes();
  }
  $('rd-notes').addEventListener('click', event => {
    const row = event.target.closest('.rd-hl'), note = byId(row.dataset.id), more = event.target.closest('.rd-hl-more'), place = event.target.closest('[data-place]');
    if (more) { const box = more.getBoundingClientRect(); RowMenu.open(noteRows(note), { x: box.left, y: box.bottom + 4, from: more, label: 'Note' }); return; }
    if (place) {
      if (place.dataset.place === 'keep') { delete PLACES[note.id]; drawNotes(); } else { setTool('select'); notice('Select the new passage for “' + esc(note.title) + '”.', [['Cancel', () => notice('')]]); }
      return;
    }
    openNote(note);
  });
  $('rd-notes').addEventListener('keydown', event => {
    const row = event.target;
    if (!row.matches('.rd-hl')) return;
    const all = [...$('rd-notes').children], to = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (to) { event.preventDefault(); all[all.indexOf(row) + to]?.focus(); }
    if (event.key === 'Enter') openNote(byId(row.dataset.id));
    if (event.key === 'Delete') NoteParts.remove(byId(row.dataset.id));
  });
  $('rd-notes').addEventListener('contextmenu', event => { const row = event.target.closest('.rd-hl'); event.preventDefault(); RowMenu.open(noteRows(byId(row.dataset.id)), { x: event.clientX, y: event.clientY, from: row, label: 'Note' }); });
  $('source-note-new').addEventListener('click', () => dialog({ title: 'Note on Okonkwo 2019', body: '<div data-f></div>', actions: [{ label: 'Cancel' }, { label: 'Save note', kind: 'primary' }], onOpen: r => { form(r.querySelector('[data-f]'), { id: 'whole' }); r.querySelector('textarea').focus(); } }));

  /* ---------- The card next to a passage ---------- */
  function place(el, box, width = 340) {
    const s = stage.getBoundingClientRect();
    el.hidden = false;
    el.style.left = Math.max(-40, Math.min(s.width - width + 40, box.left - s.left)) + 'px';
    el.style.top = (box.bottom - s.top + 12) + 'px';
    const arrow = el.querySelector('.rd-pop-arrow');
    if (arrow) arrow.style.left = Math.max(12, Math.min(width - 24, box.left - s.left - parseFloat(el.style.left) + 16)) + 'px';
    const below = el.getBoundingClientRect().bottom - gutter.getBoundingClientRect().bottom + 12;
    if (below > 0) gutter.scrollTop += below;
  }
  const boxOf = el => [...el.getClientRects()].pop();
  function closePop(focus) { if (pop.hidden) return; const mark = markOf(openId); pop.hidden = true; openId = ''; document.querySelectorAll('.is-active').forEach(m => m.classList.remove('is-active')); drawNotes(); if (focus && mark) mark.focus(); }
  const head = (icon, title, where) => '<span class="rd-pop-arrow" aria-hidden="true"></span><div class="rd-pop-head">' + ic(icon) + '<h3>' + title + '</h3><span class="meta grow">' + where + '</span><button class="btn btn-ghost btn-icon btn-sm" type="button" data-close aria-label="Close" title="Close">' + ic('x') + '</button></div>';
  function fill(html, label, box) {
    sel.hidden = true;
    pop.setAttribute('aria-label', label);
    pop.innerHTML = html;
    pop.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => closePop(true)));
    place(pop, box);
  }
  function activate(note) {
    document.querySelectorAll('.is-active').forEach(m => m.classList.remove('is-active'));
    openId = note.id;
    const mark = markOf(note.id);
    if (mark) mark.classList.add('is-active');
    drawNotes();
    return mark;
  }
  function openNote(note) {
    const mark = activate(note);
    if (!mark) { pop.hidden = true; return; }
    fill(head(note.text ? 'sticky-note' : note.figure ? 'image' : 'highlighter', note.text ? 'Note' : note.figure ? 'Mark' : 'Highlight', (note.figure ? note.figure + ' · ' : '') + note.place)
      + (note.figure ? pictureOf(note.figure) : '')
      + (note.text ? '<p>' + esc(note.text) + '</p>' : '')
      + (note.tags.length ? '<div class="notes-tags rd-card-tags" role="group" aria-label="Tags">' + tags(note) + '</div>' : '')
      + (note.answer ? '<p class="np-unchecked"><span>' + ic('circle-half') + 'Passage found. Support not checked.</span></p>' : '')
      + (note.also ? '<p class="rd-also"><span class="np-agent">' + ic('sparkle', 'ico-agent') + 'Also here, by the agent:</span> ' + esc(note.also.title) + '</p>' : '')
      + '<p class="meta">' + (note.by === 'agent' ? 'The agent' : 'You') + ' · ' + note.when + (note.used.length ? ' · used in ' + note.used.length + (note.used.length === 1 ? ' place' : ' places') : '') + '</p>'
      + '<div class="ref-actions">' + (note.text ? '<button class="btn btn-sm" type="button" data-edit>' + ic('pencil') + 'Edit</button>' : '<button class="btn btn-sm" type="button" data-edit>' + ic('sticky-note') + 'Add a note</button>') + '<button class="btn btn-sm" type="button" data-evidence>' + ic('target') + 'Use as evidence…</button><button class="btn btn-ghost btn-icon btn-sm" type="button" data-more aria-label="Note actions" title="More">' + ic('more') + '</button></div>', note.text ? 'Note' : note.figure ? 'Mark' : 'Highlight', boxOf(mark));
    pop.querySelector('[data-edit]').addEventListener('click', () => edit(note));
    pop.querySelector('[data-evidence]').addEventListener('click', () => evidence(mark));
    RowMenu.bind(pop.querySelector('[data-more]'), () => noteRows(note).slice(1));
  }
  function edit(note) {
    const mark = activate(note) || (note.figure ? regionOf(note.figure) : null);
    const box = mark ? boxOf(mark) : stage.querySelector('h2').getBoundingClientRect();
    fill(head('sticky-note', NOTES.includes(note) ? 'Edit note' : 'New note', (note.figure ? note.figure + ' · ' : '') + note.place) + (note.figure ? pictureOf(note.figure) : '') + (note.latex || '') + '<div data-f></div><div class="dialog-actions"><button class="btn btn-sm" type="button" data-cancel>Cancel</button><button class="btn btn-sm btn-primary" type="button" data-save>Save note</button></div>', 'Edit note', box);
    form(pop.querySelector('[data-f]'), { id: 'card', text: note.text, tags: note.tags, colour: note.colour || 'Yellow' });
    place(pop, box);
    const field = pop.querySelector('textarea');
    field.focus();
    pop.querySelector('[data-cancel]').addEventListener('click', () => mark && NOTES.includes(note) ? openNote(note) : closePop());
    pop.querySelector('[data-save]').addEventListener('click', () => {
      note.text = field.value.trim();
      if (note.figure) setTimeout(() => frame(note));
      const chosen = pop.querySelector('.rd-swatch[aria-checked="true"]').title;
      if (!NOTES.includes(note)) NOTES.push(note);
      if (chosen !== note.colour) recolour(note, chosen);
      drawNotes();
      if (mark) openNote(note);
    });
  }
  function evidence(anchor) {
    const region = anchor.closest('.rd-region');
    fill(head('target', 'Use as evidence', (region ? nameOf(region) + ' · ' : '') + 'p. 3') + (region ? pictureOf(nameOf(region)) : '<blockquote class="quote">' + esc(anchor.textContent.trim().slice(0, 160)) + '</blockquote>')
      + '<div class="dialog-field"><label class="field-label" for="ev-claim">Claim</label><select class="select" id="ev-claim"><option>C-004 · Mean life to failure</option><option>C-007 · Failure starts at the interface</option><option>C-011 · Rainflow under-predicts damage</option><option value="new">New claim from this passage…</option></select></div>'
      + '<fieldset class="rd-rel"><legend class="field-label">This passage</legend><div class="rd-rel-group"><label><input type="radio" name="ev-rel"><span>Supports it</span></label><label><input type="radio" name="ev-rel"><span>Is against it</span></label><label><input type="radio" name="ev-rel"><span>Mentions it</span></label></div></fieldset>'
      + '<div class="dialog-actions"><button class="btn btn-sm" type="button" data-close>Cancel</button><button class="btn btn-sm btn-primary" type="button" data-add>Add evidence</button></div>', 'Use as evidence', boxOf(anchor));
    pop.querySelector('#ev-claim').addEventListener('change', event => { if (event.target.value === 'new') { closePop(); newClaim(anchor.textContent.trim()); } });
    pop.querySelector('[data-add]').addEventListener('click', () => { closePop(true); openClaim(); });
  }
  function newClaim(text) {
    dialog({ title: 'New claim from this passage', body: '<blockquote class="quote">' + esc(text) + '</blockquote><div class="dialog-field"><label class="field-label" for="nc">What do you claim?</label><textarea class="textarea" id="nc" rows="3"></textarea></div><p class="dialog-note">It starts as a draft with this passage as its first evidence.</p>', actions: [{ label: 'Cancel' }, { label: 'Make draft', kind: 'primary' }] });
  }

  /* ---------- Selected text ---------- */
  let range = null, colour = 'Yellow';
  const SELECTION = () => [
    { label: 'Copy', icon: 'copy', hint: 'Ctrl+C', run: () => {} }, { label: 'Copy with citation', icon: 'quote', run: () => {} }, '-',
    { label: 'Explain this passage', icon: 'sparkle', agent: true, run: () => doSelected('ask') }, { label: 'New claim from this passage…', icon: 'target', run: () => newClaim(String(range || '')) },
    { label: 'Put in the manuscript…', icon: 'file-text', href: 'files-manuscript.html#insert-passage-words' }
  ];
  sel.innerHTML = '<button class="btn btn-ghost btn-sm" type="button" data-do="highlight">' + ic('highlighter') + 'Highlight</button><button class="btn btn-ghost btn-sm" type="button" data-do="note">' + ic('sticky-note') + 'Note</button><button class="btn btn-ghost btn-sm" type="button" data-do="evidence">' + ic('target') + 'Evidence…</button><button class="btn btn-ghost btn-sm" type="button" data-do="ask">' + ic('sparkle', 'ico-agent') + 'Ask the agent</button><button class="btn btn-ghost btn-icon btn-sm" type="button" data-more aria-label="More for the selected text" title="More">' + ic('more') + '</button>';
  RowMenu.bind(sel.querySelector('[data-more]'), SELECTION);
  function wrap(kind) {
    if (!range) return null;
    const mark = document.createElement('mark');
    const id = 'new-' + Date.now();
    mark.className = 'hl hl-person hl-' + colour.toLowerCase();
    mark.dataset.note = id; mark.tabIndex = 0; mark.setAttribute('role', 'button');
    try { mark.append(range.extractContents()); range.insertNode(mark); } catch (error) { return null; }
    getSelection().removeAllRanges(); sel.hidden = true; range = null;
    const note = { id, place: 'p. ' + (mark.closest('.rd-page') === pages[1] ? 4 : 3), title: mark.textContent.slice(0, 60), text: '', colour, by: 'you', when: 'now', tags: [], used: [] };
    NOTES.push(note);
    drawNotes();
    if (kind === 'note') edit(note);
    return mark;
  }
  function doSelected(what) {
    if (what === 'ask') { ask(String(range)); sel.hidden = true; return; }
    const mark = wrap(what);
    if (what === 'evidence' && mark) evidence(mark);
  }
  sel.addEventListener('mousedown', event => event.preventDefault());
  sel.addEventListener('click', event => { const b = event.target.closest('[data-do]'); if (b) doSelected(b.dataset.do); });
  function onSelected() {
    const s = getSelection();
    if (!s.rangeCount || s.isCollapsed || !stage.contains(s.anchorNode) || !s.anchorNode.parentElement.closest('.rd-page')) { sel.hidden = true; return; }
    range = s.getRangeAt(0).cloneRange();
    if (tool === 'highlight' || tool === 'note') { wrap(tool); return; }
    place(sel, [...range.getClientRects()].pop(), sel.offsetWidth || 380);
    place(sel, [...range.getClientRects()].pop(), sel.offsetWidth);
  }
  function ask(text) { showDock('panel-agent'); drawAgent(text); $('prompt').focus(); }

  /* ---------- Tools ---------- */
  let tool = 'select';
  function setTool(next) {
    tool = next;
    $('rd-tools').querySelectorAll('button').forEach(b => { b.setAttribute('aria-pressed', String(b.dataset.tool === next)); });
    pages.forEach(p => { p.classList.remove('is-hand', 'is-select', 'is-highlight', 'is-note', 'is-figure'); p.classList.add('is-' + next); });
    $('hl-colour').hidden = next !== 'highlight' && next !== 'note';
    unchoose();
  }
  $('rd-tools').addEventListener('click', event => { const b = event.target.closest('button'); if (b && b.getAttribute('aria-disabled') !== 'true') setTool(b.dataset.tool); });
  function setColour(next) {
    colour = next;
    $('hl-colour').querySelector('.rd-dot').setAttribute('style', sw(next));
    $('hl-colour').setAttribute('aria-label', 'Highlight colour: ' + next);
    $('hl-colour').title = 'Highlight colour: ' + next;
  }
  RowMenu.bind($('hl-colour'), () => ['Yellow', 'Green', 'Blue', 'Pink', 'Orange'].map(c => ({ label: c, dot: c.toLowerCase(), on: c === colour, run: () => setColour(c) })));
  setColour(colour);

  let zoom = 110;
  function setZoom(next) { zoom = Math.max(50, Math.min(200, next)); $('rd-zoom').firstElementChild.textContent = zoom + ' %'; $('rd-zoom').setAttribute('aria-label', 'Zoom, ' + zoom + ' percent'); stage.style.zoom = zoom / 110; closePop(); }
  RowMenu.bind($('rd-zoom'), [
    { label: 'Zoom in', icon: 'zoom-in', hint: 'Ctrl +', run: () => setZoom(zoom + 10) }, { label: 'Zoom out', icon: 'zoom-out', hint: 'Ctrl −', run: () => setZoom(zoom - 10) }, '-',
    { label: 'Fit width', icon: 'maximize', run: () => setZoom(125) }, { label: 'Fit page', icon: 'file', hint: 'Ctrl 0', run: () => setZoom(90) }
  ]);
  const pageNo = $('page-no');
  function goPage(n) { n = Math.max(1, Math.min(14, n || 3)); pageNo.value = n; const p = pages[n - 3]; if (p) gutter.scrollTop = p.offsetTop * zoom / 110; }
  pageNo.addEventListener('change', () => goPage(parseInt(pageNo.value, 10)));
  function ownColours(on) { root.dataset.pages = on ? 'original' : 'theme'; }
  const pageRows = () => [
    { label: 'Previous page', icon: 'chevron-left', hint: 'PgUp', run: () => goPage(+pageNo.value - 1) }, { label: 'Next page', icon: 'chevron-right', hint: 'PgDn', run: () => goPage(+pageNo.value + 1) }, '-',
    { label: 'Find evidence in this PDF', icon: 'sparkle', agent: true, run: () => ask('') }, '-',
    { label: 'Show the document’s own colours', checked: root.dataset.pages === 'original', run: ownColours }
  ];
  RowMenu.bind($('rd-more'), pageRows);

  /* A figure, a table or an equation: a click takes all of it, its corners adjust the box, and its bar says what can be done with it.
     It is not text: nothing is selected, the note shows its picture and not a quote, and the mark is a frame. */
  const figbar = $('rd-figure');
  const EXTRACT = { table: 'Extract table…', chart: 'Extract data from the chart…', equation: 'Extract equation…' };
  let chosen = null;
  function unchoose() { figbar.hidden = true; if (chosen) { chosen.classList.remove('is-chosen'); chosen.querySelectorAll('.rd-handle').forEach(h => h.remove()); if (chosen.classList.contains('rd-drag')) chosen.remove(); } chosen = null; }
  const figNote = el => NOTES.find(n => n.figure === nameOf(el));
  /* An equation is noted with its LaTeX, drawn over the form to compare it with the page. One that could not be read says so, and the agent can. */
  const MATH = '<div class="rd-math"><i>ρ</i> = <i>N</i><sub>T1</sub> / <i>N</i><sub>0</sub></div>', TEX = '\\rho=\\frac{N_{\\mathrm{T}1}}{N_{0}}';
  function newNote(el, unread) {
    if (el.dataset.region === 'equation' && !figNote(el)) return edit({ id: 'new-' + Date.now(), figure: nameOf(el), place: 'p. 3', title: nameOf(el), text: unread ? '' : '$$' + TEX + '$$\n', latex: unread ? line('alert', UNREAD, true) + askRead : MATH, colour, by: 'you', when: 'now', tags: [], used: [] });
    const note = figNote(el) || { id: 'new-' + Date.now(), figure: nameOf(el), place: 'p. 3', title: nameOf(el), text: '', colour, by: 'you', when: 'now', tags: [], used: [] };
    figbar.hidden = true;
    edit(note);
  }
  function mark(el) { if (!figNote(el)) NOTES.push({ id: 'new-' + Date.now(), figure: nameOf(el), place: 'p. 3', title: nameOf(el), text: '', colour, by: 'you', when: 'now', tags: [], used: [] }); const note = figNote(el); unchoose(); frame(note); drawNotes(); }
  const figureRows = el => [{ label: 'Copy the picture', icon: 'copy' }, { label: 'Copy with citation', icon: 'quote' }]; /* What it can be read as comes first: one button when what was found there says it, a menu when the person has to. */
  const extractRows = el => (el.classList.contains('rd-drag') ? [{ label: EXTRACT.chart, icon: 'table', run: () => extract.area() }, { label: EXTRACT.table, icon: 'table', run: () => extract.table() }, { label: EXTRACT.equation, icon: 'table', run: () => extract.equation() }] : [{ label: EXTRACT[el.dataset.region], icon: 'table', run: () => extract[el.dataset.region]() }]);
  const regionRows = el => [...extractRows(el), '-', { label: 'Note…', icon: 'sticky-note', run: () => newNote(el) }, { label: 'Mark', icon: 'image', run: () => mark(el) }, { label: 'Use as evidence…', icon: 'target', run: () => evidence(el) }, { label: 'Ask the agent', icon: 'sparkle', agent: true, run: () => ask(nameOf(el)) }, '-', ...figureRows(el)];
  function choose(el) {
    closePop(); unchoose(); sel.hidden = true;
    chosen = el;
    el.classList.add('is-chosen');
    el.insertAdjacentHTML('beforeend', ['nw', 'ne', 'sw', 'se'].map(c => '<span class="rd-handle is-' + c + '" aria-hidden="true"></span>').join(''));
    figbar.setAttribute('aria-label', nameOf(el));
    const reads = extractRows(el);
    figbar.innerHTML = '<button class="btn btn-ghost btn-sm" type="button" data-extract>' + ic('table') + (reads.length === 1 ? reads[0].label : 'Extract…') + '</button><button class="btn btn-ghost btn-sm" type="button" data-do="note">' + ic('sticky-note') + 'Note</button><button class="btn btn-ghost btn-sm" type="button" data-do="mark">' + ic('image') + 'Mark</button><button class="btn btn-ghost btn-sm" type="button" data-do="evidence">' + ic('target') + 'Evidence…</button><button class="btn btn-ghost btn-sm" type="button" data-do="ask">' + ic('sparkle', 'ico-agent') + 'Ask the agent</button><button class="btn btn-ghost btn-icon btn-sm" type="button" data-more aria-label="More for this figure" title="More">' + ic('more') + '</button>';
    if (reads.length === 1) figbar.querySelector('[data-extract]').addEventListener('click', reads[0].run);
    else RowMenu.bind(figbar.querySelector('[data-extract]'), () => extractRows(el));
    RowMenu.bind(figbar.querySelector('[data-more]'), () => figureRows(el));
    place(figbar, el.getBoundingClientRect(), 420);
    place(figbar, el.getBoundingClientRect(), figbar.offsetWidth);
  }
  figbar.addEventListener('click', event => {
    const what = event.target.closest('[data-do]')?.dataset.do, el = chosen;
    if (what === 'note') newNote(el);
    if (what === 'mark') mark(el);
    if (what === 'evidence') { unchoose(); evidence(el); }
    if (what === 'ask') { unchoose(); ask(nameOf(el)); }
  });
  let drag = null;
  stage.addEventListener('pointerdown', event => {
    if (event.button || event.target.closest('button, .rd-pop, .sel-bar')) return;
    if (tool === 'hand') drag = { y: event.clientY, top: gutter.scrollTop, moved: false };
    if (tool === 'figure' && !event.target.closest('.rd-region')) {
      unchoose();
      const s = stage.getBoundingClientRect(), el = document.createElement('div');
      stage.querySelectorAll('.rd-drag').forEach(old => old.remove());
      el.className = 'rd-drag';
      stage.append(el);
      drag = { x0: event.clientX - s.left, y0: event.clientY - s.top, s, el };
      event.preventDefault();
    }
  });
  addEventListener('pointermove', event => {
    if (!drag) return;
    if (drag.el) {
      const x = event.clientX - drag.s.left, y = event.clientY - drag.s.top;
      Object.assign(drag.el.style, { left: Math.min(x, drag.x0) + 'px', top: Math.min(y, drag.y0) + 'px', width: Math.abs(x - drag.x0) + 'px', height: Math.abs(y - drag.y0) + 'px' });
    } else if (Math.abs(event.clientY - drag.y) > 3 || drag.moved) { drag.moved = true; document.body.classList.add('is-panning'); gutter.scrollTop = drag.top - (event.clientY - drag.y); }
  });
  addEventListener('pointerup', event => {
    const was = drag;
    drag = null;
    document.body.classList.remove('is-panning');
    if (was && was.el) {
      if (was.el.offsetWidth < 8) { was.el.remove(); return; }
was.el.dataset.region = 'chart'; was.el.setAttribute('aria-label', 'Marked area'); was.el.innerHTML = '<span class="rd-region-name" aria-hidden="true">Marked area</span>';
      setTimeout(() => choose(was.el));
    }
    if (tool !== 'hand' && tool !== 'figure' && stage.contains(event.target) && !event.target.closest('.rd-pop, .sel-bar')) setTimeout(onSelected);
    if (was && was.moved) stage.addEventListener('click', e => e.stopPropagation(), { once: true, capture: true });
  });
  stage.addEventListener('click', event => {
    const mark = event.target.closest('mark[data-note]'), region = event.target.closest('.rd-region');
    if (event.target.closest('.sel-bar')) return;
    if (mark && getSelection().isCollapsed) openNote(byId(mark.dataset.note));
    else if (region && (tool === 'hand' || tool === 'select' || tool === 'figure') && getSelection().isCollapsed) { if (figNote(region)) { unchoose(); openNote(figNote(region)); } else choose(region); }
    else if (!event.composedPath().some(el => el === pop || el === sel)) { closePop(); if (tool !== 'figure') unchoose(); } /* the path, because a click that redraws the card removes its target */
  });
  stage.addEventListener('keydown', event => { const mark = event.target.closest('mark[data-note]'); if (mark && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); openNote(byId(mark.dataset.note)); } });
  stage.addEventListener('contextmenu', event => {
    if (event.target.closest('.rd-pop')) return;
    event.preventDefault();
    const mark = event.target.closest('mark[data-note]'), region = event.target.closest('.rd-region');
    const rows = !sel.hidden ? [{ label: 'Highlight', icon: 'highlighter', run: () => doSelected('highlight') }, { label: 'Note…', icon: 'sticky-note', run: () => doSelected('note') }, { label: 'Use as evidence…', icon: 'target', run: () => doSelected('evidence') }, { label: 'Ask the agent', icon: 'sparkle', agent: true, run: () => doSelected('ask') }, '-', ...SELECTION().slice(0, 2)]
      : mark ? noteRows(byId(mark.dataset.note)) : region ? regionRows(region) : pageRows();
    RowMenu.open(rows, { x: event.clientX, y: event.clientY, from: mark || gutter, label: 'Page' });
  });
  SharedUI.escape(() => { if (!pop.hidden) closePop(true); else if (!sel.hidden) { getSelection().removeAllRanges(); sel.hidden = true; } else if (!$('find-bar').hidden) find(false); else if (chosen) unchoose(); else setTool('select'); }, '.row-menu, .np-scrim');
  gutter.addEventListener('keydown', event => { if (event.target === gutter && event.key === 'PageDown') { event.preventDefault(); goPage(+pageNo.value + 1); } if (event.target === gutter && event.key === 'PageUp') { event.preventDefault(); goPage(+pageNo.value - 1); } });

  /* ---------- Find ---------- */
  let hits = [], at = 0;
  function unfind() { hits.forEach(m => { const p = m.parentNode; if (p) { m.replaceWith(...m.childNodes); p.normalize(); } }); hits = []; $('find-count').textContent = ''; }
  function find(open) {
    $('find-bar').hidden = !open; $('rd-find').setAttribute('aria-expanded', String(open));
    if (open) { $('find-text').focus(); search(); } else { unfind(); $('rd-find').focus(); }
  }
  function search() {
    unfind();
    const q = $('find-text').value.trim().toLowerCase();
    if (q.length < 2) return;
    const nodes = [];
    pages.forEach(p => { const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); while (w.nextNode()) if (!w.currentNode.parentElement.closest('button, svg')) nodes.push(w.currentNode); });
    nodes.forEach(node => { let i; while ((i = node.data.toLowerCase().indexOf(q)) >= 0) { const hit = node.splitText(i); node = hit.splitText(q.length); const m = document.createElement('mark'); m.className = 'is-found'; hit.replaceWith(m); m.append(hit); hits.push(m); } });
    at = 0; step(0);
  }
  function step(by) {
    if (!hits.length) { $('find-count').textContent = 'No match'; return; }
    hits[at].classList.remove('is-here');
    at = (at + by + hits.length) % hits.length;
    hits[at].classList.add('is-here');
    hits[at].scrollIntoView({ block: 'nearest' });
    $('find-count').textContent = (at + 1) + ' of ' + hits.length;
  }
  $('rd-find').addEventListener('click', () => find($('find-bar').hidden));
  $('find-text').addEventListener('input', search);
  $('find-text').addEventListener('keydown', event => { if (event.key === 'Enter') step(event.shiftKey ? -1 : 1); });
  $('find-prev').addEventListener('click', () => step(-1));
  $('find-next').addEventListener('click', () => step(1));
  $('find-close').addEventListener('click', () => find(false));
  document.addEventListener('keydown', event => { if ((event.ctrlKey || event.metaKey) && event.key === 'f') { event.preventDefault(); find(true); } });

  /* ---------- The notice over the pages ---------- */
  function notice(html, acts = []) {
    const box = $('rd-notice');
    box.innerHTML = html ? '<div class="rd-notice" role="status">' + ic('alert') + '<p>' + html + '</p>' + acts.map((a, i) => '<button class="btn btn-sm" type="button" data-i="' + i + '">' + a[0] + '</button>').join('') + '</div>' : '';
    box.querySelectorAll('[data-i]').forEach(b => b.addEventListener('click', acts[b.dataset.i][1]));
  }
  function scan(on) {
    $('rd-tools').querySelectorAll('[data-tool="select"], [data-tool="highlight"]').forEach(b => { b.setAttribute('aria-disabled', String(on)); if (on) b.title = 'This PDF is a scan: it has no text to select'; });
    $('rd-find').setAttribute('aria-disabled', String(on));
    if (on && tool === 'select') setTool('hand');
    $('rd-find').disabled = on;
    if (on) notice('This PDF is a scan, so its text cannot be selected or searched. You can still mark an area and note it.', [['Read its text…', askScan], ['Mark an area', () => setTool('figure')]]);
  }
  /* The text of a scan, read on this computer when the person asks. */
  function askScan() {
    const languages = ['English', 'Spanish', 'French', 'German', 'Portuguese', 'Italian', 'Catalan', 'Dutch', 'Polish', 'Russian'];
    dialog({
      title: 'Read the text of this scan',
      body: '<div class="dialog-field"><label class="field-label" for="scan-language">Language of the text</label><select class="select" id="scan-language">' + languages.map(name => '<option>' + name + '</option>').join('') + '</select>'
        + '<p class="meta">The first time, 4.1 MB for English are downloaded from github.com.</p></div>'
        + '<p class="meta">It is read on this computer. Numbers, formulas and tables can come out wrong.</p>',
      actions: [{ label: 'Cancel' }, { label: 'Read', kind: 'primary', run: () => { location.hash = '#scan-reading'; } }]
    });
  }
  const SCAN = {
    '#scan-ask': askScan,
    /* “Extract data from the chart…” from the list of commands, with no figure chosen yet. */
    '#extract-first': () => { setTool('figure'); notice('Click it on the page, or draw a box around it.', [['Cancel', () => { setTool('select'); notice(''); }]]); },
    '#scan-reading': () => notice('Reading its text… 8 of 17 pages', [['Stop', () => { location.hash = '#no-text'; }]]),
    '#scan-failed': () => notice('The text could not be read. The application cannot reach github.com.', [['Try again…', askScan], ['Mark an area', () => setTool('figure')]]),
    '#scan-read': () => notice('This text was read from the pictures of the pages. Check its numbers and formulas on the page.', [['Read again…', askScan], ['Done', () => notice('')]])
  };

  /* ---------- Dock: the agent and the claim ---------- */
  function drawAgent(passage) {
    const turns = '<div class="msg msg-user"><div class="msg-head">' + ic('comment') + 'You<span class="when">10:52</span></div><div class="msg-body"><p>What does the 38 % compare?</p></div></div>'
      + '<div class="msg msg-agent"><div class="msg-head">' + ic('sparkle') + 'Agent<span class="when">10:52</span></div><div class="msg-body"><p>The mean life of adhesive T1 with the mean life of the baseline, 16 coupons each, under spectrum B only (<a class="rd-cite" href="#cite">p. 3, Table 2</a>). The paper gives no ratio for the other two spectra.</p></div>'
      + '<p class="np-unchecked"><span>' + ic('circle-half') + 'Passage found. Support not checked.</span></p></div>';
    agent($('panel-agent'), { about: [passage ? ['quote', passage] : ['file-text', 'Okonkwo 2019 · p. 3']], turns, ask: [{ label: 'Find evidence in this PDF' }] });
    $('panel-agent').querySelector('.rd-cite').addEventListener('click', event => { event.preventDefault(); document.querySelector('.rd-table').scrollIntoView({ block: 'center' }); choose(document.querySelector('.rd-table')); });
  }
  function openClaim() {
    $('claim-view').hidden = false; $('ref-view').hidden = true;
    claim($('claim-view'), { back: 'Okonkwo 2019' }).onBack(() => { $('claim-view').hidden = true; $('ref-view').hidden = false; });
    showDock('panel-reference');
  }
  $('ref-view').querySelectorAll('.claim-chip').forEach(b => b.addEventListener('click', openClaim));
  $('ref-ask').addEventListener('click', () => ask(''));
  RowMenu.bind($('ref-more'), [{ label: 'Open in Library', icon: 'library', href: 'library.html' }, { label: 'Copy citation', icon: 'quote' }, { label: 'Open DOI in browser', icon: 'external' }]);
  document.querySelector('.abstract-more').addEventListener('click', event => {
    const b = event.currentTarget, open = b.getAttribute('aria-expanded') !== 'true';
    b.setAttribute('aria-expanded', String(open)); $('abstract-text').classList.toggle('is-clamped', !open); b.firstChild.textContent = open ? 'Show less' : 'Show more';
  });
  $('kw-list').addEventListener('click', event => { const b = event.target.closest('button'); if (!b) return; b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); $('kw-add').disabled = !$('kw-list').querySelector('[aria-pressed="true"]'); });
  $('doc-add').addEventListener('click', () => dialog({ title: 'Add to a library', body: '<div class="np-choices" role="radiogroup" aria-label="Library"><label class="np-choice"><input type="radio" name="lib" checked><span><b>Thesis</b><span class="meta">214 references</span></span></label><label class="np-choice"><input type="radio" name="lib"><span><b>Review 2024</b><span class="meta">61 references</span></span></label></div>', actions: [{ label: 'Cancel' }, { label: 'Add', kind: 'primary', run: () => { $('doc-result').hidden = false; ['doc-add', 'doc-discard', 'ref-edit'].forEach(id => { $(id).disabled = true; }); } }] }));

  /* ---------- Contents ---------- */
  const toc = $('rd-toc'), wide = () => toc.closest('.rd-main').clientWidth >= 760;
  function contents(open) { toc.hidden = !open; $('rd-contents').setAttribute('aria-expanded', String(open)); }
  $('rd-contents').addEventListener('click', () => contents(toc.hidden));
  /* A PDF without bookmarks: while its text is looked through, with the headings found in it, and with none. */
  function readContents(said) {
    contents(true);
    $('toc-said').hidden = !said; $('toc-said').textContent = said;
    const found = !said || /these headings/.test(said);
    toc.querySelectorAll('[role="treeitem"]').forEach(item => { const section = item.querySelector('use[href="#i-hash"], use[href="#i-file-text"]'); if (section) item.style.display = found ? '' : 'none'; });
  }
  document.querySelectorAll('.rd-toc [role="treeitem"]').forEach(item => {
    item.tabIndex = item.getAttribute('aria-selected') === 'true' ? 0 : -1;
    item.addEventListener('click', () => {
      document.querySelectorAll('.rd-toc [role="treeitem"]').forEach(o => { o.setAttribute('aria-selected', String(o === item)); o.tabIndex = o === item ? 0 : -1; });
      if (!item.hasAttribute('aria-expanded')) {
        const name = /^(Figure|Table) \d+/.exec(item.querySelector('.label').textContent), el = name && regionOf(name[0]);
        goPage(+item.querySelector('.badge-count').textContent);
        if (el) { el.scrollIntoView({ block: 'center' }); choose(el); }
        if (!wide()) contents(false);
      }
      else if (item.nextElementSibling) {
        const open = item.getAttribute('aria-expanded') !== 'true';
        item.setAttribute('aria-expanded', String(open)); item.querySelector('.twisty use').setAttribute('href', open ? '#i-chevron-down' : '#i-chevron-right');
        for (let n = item.nextElementSibling; n && +n.getAttribute('aria-level') > 1; n = n.nextElementSibling) n.hidden = !open;
      }
    });
    item.addEventListener('keydown', event => {
      const all = [...document.querySelectorAll('.rd-toc [role="treeitem"]')].filter(o => !o.hidden), to = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (to) { event.preventDefault(); all[all.indexOf(item) + to]?.focus(); }
      if (event.key === 'Enter' || event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); item.click(); }
    });
  });

  /* ---------- Extract ---------- */
  const picture = what => { const el = document.querySelector('.stage [data-region="' + what + '"]').cloneNode(true); el.querySelectorAll('.rd-region-name, .rd-handle, .rd-frame-sign').forEach(e => e.remove()); el.classList.remove('is-chosen', 'is-framed'); return '<section aria-label="On the page"><h3>On the page · p. 3</h3><div class="pdf-page rd-page" role="img" aria-label="' + nameOf(document.querySelector('.stage [data-region="' + what + '"]')) + '"><div aria-hidden="true">' + el.outerHTML + '</div></div></section>'; };
  const cells = rows => rows.map(r => '<tr>' + r.slice(0, 3).map((c, i) => '<td class="' + (i ? 'r' : '') + (r[3] && i === 2 ? ' is-doubt' : '') + '"><input value="' + esc(c) + '" aria-label="' + esc(i ? r[0] + ', column ' + (i + 1) : 'Row name') + '"></td>').join('') + '</tr>').join('');
  const grid = (heads, rows) => '<div class="rd-x-table"><table class="table"><thead><tr>' + heads.map((h, i) => '<th scope="col"' + (i ? ' class="r"' : '') + '><input value="' + esc(h) + '" aria-label="Head, column ' + (i + 1) + '"></th>').join('') + '</tr></thead><tbody>' + cells(rows) + '</tbody></table></div>';
  const line = (icon, text, doubt) => '<p class="rd-x-note' + (doubt ? ' is-doubt' : '') + '">' + ic(icon) + '<span>' + text + '</span></p>';
  const save = { label: 'Save as CSV', kind: 'primary' };
  const UNREAD = 'Its LaTeX could not be read here: its lines cannot be told apart.';
  const askRead = '<div class="rd-x-ask"><button class="btn btn-sm btn-ask" type="button" data-ask>' + ic('sparkle') + 'Ask the agent to read it</button></div>';
  /* What is sent, and to whom, before it is sent (as in chart-data.html #permission). */
  const permission = what => { const el = document.querySelector('.stage [data-region="' + what + '"]').cloneNode(true); el.classList.remove('is-chosen', 'is-framed'); el.querySelectorAll('.rd-region-name, .rd-handle, .rd-frame-sign').forEach(e => e.remove()); return dialog({ title: 'Send this picture to Anthropic?', body: '<p class="dialog-note">The agent copies what is printed in it. Only this picture is sent, once. Compare what it reads with the page.</p><div class="rd-shot" role="img" aria-label="The picture that would be sent"><div class="pdf-page rd-page" inert>' + el.outerHTML + '</div></div>', actions: [{ label: 'Don’t send' }, { label: 'Send the picture', kind: 'primary' }] }); };
  const read = (what, inner) => '<div class="rd-x">' + picture(what) + '<section aria-label="What was read"><h3>What was read</h3>' + inner + '</section></div>';
  const texField = text => '<div class="dialog-field"><label class="field-label" for="eq-tex">LaTeX</label><textarea class="textarea mono" id="eq-tex" rows="3">' + text + '</textarea></div>';
  const equation = (inner, empty) => dialog({ title: 'Equation 1', wide: true, body: read('equation', inner), actions: [{ label: 'Cancel' }, { label: 'Copy LaTeX', kind: 'primary', disabled: empty }], onOpen: r => r.querySelector('[data-ask]')?.addEventListener('click', () => permission('equation')) });
  const extract = {
    table: () => dialog({ title: 'Table 2', wide: true, body: '<div class="rd-x">' + picture('table') + '<section aria-label="What was read"><h3>What was read</h3>' + grid(['Adhesive', 'Mean life (cycles)', 'Ratio'], [['Baseline', '167 700', '1.00'], ['Toughened T1', '231 400', '1.38'], ['Toughened T2', '198 900', '1.19']]) + line('info', 'Read from the text of the PDF. Type over a cell to correct it; the value as printed is kept beside it. The CSV writes numbers as programs read them. A cell that is empty on the page stays empty.') + '</section></div>',
      actions: [{ label: 'Cancel' }, save], onOpen: r => r.addEventListener('change', event => { const cell = event.target.closest('td, th'); if (cell) { cell.classList.add('is-doubt'); event.target.title = 'Printed: ' + event.target.defaultValue; const n = r.querySelector('.rd-x-note'); n.innerHTML = ic('pencil') + '<span>You changed ' + r.querySelectorAll('.is-doubt').length + ' value' + (r.querySelectorAll('.is-doubt').length === 1 ? '' : 's') + '. The printed values are kept beside yours.</span>'; } }) }),
    /* A head over a group of columns is one cell over them, and the table goes on in the next page. */
    long: added => dialog({ title: 'Table 2', wide: true, body: '<div class="rd-x">' + (added ? picture('table').replace('</section>', '<h3>On the page · p. 4</h3>' + /<div class="pdf-page[\s\S]*(?=<\/section>)/.exec(picture('table'))[0] + '</section>') : picture('table')) + '<section aria-label="What was read"><h3>What was read</h3>' + grid(['Adhesive', 'Mean (cycles)', 'Ratio'], [['Baseline', '167 700', '1.00'], ['Toughened T1', '231 400', '1.38']].concat(added ? [['Toughened T2', '198 900', '1.19']] : [])).replace('<thead>', '<thead><tr><th scope="col"><input value="" aria-label="Head, column 1"></th><th scope="col" class="r" colspan="2"><input value="Life" aria-label="Head, columns 2 to 3"></th></tr>') + (added ? '' : '<div class="rd-x-ask"><button class="btn btn-sm" type="button" data-more-rows>' + ic('plus') + 'Add the rows of page 4</button></div>') + line('info', 'Read from the text of the PDF. Type over a cell to correct it; the value as printed is kept beside it. The CSV writes numbers as programs read them. A cell that is empty on the page stays empty.') + '</section></div>', actions: [{ label: 'Cancel' }, save], onOpen: r => r.querySelector('[data-more-rows]')?.addEventListener('click', () => { location.hash = 'extract-long-added'; }) }),
    /* The data of a chart are work, not a question: they open in a tab (ADR-0082). An area without text starts with nothing read. */
    chart: () => { location.href = 'chart-data.html'; },
    area: () => { location.href = 'chart-data.html#axes-empty'; },
    equation: () => equation(MATH + texField(TEX) + line('info', 'Read from the signs of the PDF. Compare it with the page, and type over it to correct it.')),
    /* Its lines cannot be told apart, or it has a sign that the PDF does not name: nothing is guessed. */
    unread: () => equation(texField('') + line('alert', UNREAD, true) + askRead, true),
    asked: () => equation(MATH + texField(TEX) + line('sparkle', 'Read by the agent. Compare each sign with the page.', true)),
    /* A scan, or a table that is a picture. */
    empty: () => dialog({ title: 'Table 2', wide: true, body: read('table', line('alert', 'No table could be read here: this part of the page has no text.', true) + askRead), actions: [{ label: 'Close' }], onOpen: r => r.querySelector('[data-ask]').addEventListener('click', () => permission('table')) })
  };

  /* ---------- The address ---------- */
  function selectText() {
    setTool('select');
    const node = [...pages[0].querySelectorAll('p.body')].find(p => p.textContent.startsWith('The scatter')).firstChild, r = document.createRange();
    r.setStart(node, 0); r.setEnd(node, 65);
    getSelection().removeAllRanges(); getSelection().addRange(r);
    onSelected();
  }
  function route() {
    const h = location.hash, one = /^#note=(.+)$/.exec(h);
    replaced = h === '#pdf-replaced';
    closePop(); sel.hidden = true; notice(''); scan(h === '#no-text' || h.startsWith('#scan-') && h !== '#scan-read'); if (SCAN[h]) SCAN[h](); ownColours(h === '#own-colours');
    drawNotes(); drawAgent('');
    const waiting = h.startsWith('#inbox-document') || h.startsWith('#edit-') && h !== '#edit-note' || h === '#edit' || ['#excluded', '#delete', '#delete-refused'].includes(h);
    showDock(waiting || h === '#details' ? 'panel-reference' : h === '#agent' ? 'panel-agent' : 'panel-notes');
    if (h === '#retracted') notice('You marked this work as retracted.', [['See why', () => showDock('panel-reference')]]);
    if (replaced) notice('The file of this source was replaced, and 3 notes are not at their old place: 1 lost, 1 to review, 1 moved.', [['Look again', () => { delete PLACES['rainflow-p6']; notice('Found 1 more. 1 note needs review and 1 moved.', [['Done', () => { location.hash = '#annotations'; }]]); drawNotes(); }]]);
    if (one) openNote(byId(one[1]) || byId('gain'));
    const go = { '#note': () => openNote(byId('gain')), '#view-note': () => openNote(byId('gain')), '#edit-note': () => edit(byId('gain')), '#delete-note': () => NoteParts.remove(byId('conditions')), '#note-in-use': () => NoteParts.remove(byId('gain')), '#selection': selectText,
      '#evidence': () => { activate(byId('gain')); evidence(markOf('gain')); }, '#find': () => { $('find-text').value = 'stiffness'; find(true); }, '#colour-menu': () => { setTool('highlight'); $('hl-colour').click(); }, '#figure': () => { regionOf('Table 2').scrollIntoView({ block: 'center' }); choose(regionOf('Table 2')); }, '#figure-menu': () => { choose(regionOf('Table 2')); figbar.querySelector('[data-more]').click(); }, '#figure-tool': () => setTool('figure'), '#figure-note': () => { regionOf('Table 2').scrollIntoView({ block: 'center' }); newNote(regionOf('Table 2')); }, '#contents-closed': () => contents(false),
      '#contents-looking': () => readContents('This PDF has no bookmarks. Looking for its headings…'), '#contents-read': () => readContents('This PDF has no bookmarks: these headings were read from its text.'), '#contents-none': () => readContents('This PDF has no bookmarks, and no headings were found in its text.'), '#claim': openClaim,
      '#extract': extract.table, '#extract-long': () => extract.long(), '#extract-long-added': () => extract.long(true), '#extract-empty': extract.empty, '#extract-equation': extract.equation, '#extract-unread': extract.unread, '#extract-asked': extract.asked, '#extract-permission': () => { extract.unread(); permission('equation'); },
      '#equation-note': () => { regionOf('Equation 1').scrollIntoView({ block: 'center' }); newNote(regionOf('Equation 1')); }, '#equation-note-unread': () => { regionOf('Equation 1').scrollIntoView({ block: 'center' }); newNote(regionOf('Equation 1'), true); } }[h];
    if (go) go();
  }
  setTool('select');
  contents(wide());
  addEventListener('hashchange', route);
  route();
})();

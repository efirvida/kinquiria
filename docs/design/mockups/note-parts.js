/* What a note is made of, ONE implementation for the notes list, the map and the reader (sample data, mockup only).
     NoteParts.NOTES                      the project's notes; NoteParts.byId(id)
     NoteParts.details(host, note, opts)  the note in the dock's Details: where it belongs, text, tags, where it is used.
                                          opts: { text, open, foldUsed, extra } text: also show the note's text; open: the Open button;
                                          extra: more HTML before "Used in".
     NoteParts.rows(note, opts)           the rows of a note's "…" and of its right-click menu.
     NoteParts.form(host, opts)           the one form that makes or edits a note. opts: { id, title, about, quote, place, text, tags, colour }
                                          returns { tags }.
     NoteParts.claim(host, opts)          a claim in Details: statement, checks, evidence for and against.
     NoteParts.dialog({ title, body, actions, wide, onOpen })  a modal; actions: [{ label, kind, run }]. Returns { close, root }.
     NoteParts.makeNote(opts)             the form in a dialog. NoteParts.remove(note), .rename(note), .share(note), .memory()
   Needs shared-ui.js, menu.js, row-menu.js and note-tags.js. */
(() => {
  const ic = (name, cls = '') => '<svg class="i' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  const esc = value => String(value).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const chip = '<button class="claim-chip" type="button" data-claim="C-004" aria-label="Claim C-004. 3 of 4 checks done, 1 inconclusive." title="C-004 · 3 of 4 checks done, 1 inconclusive">C-004 <span class="dots" aria-hidden="true"><span class="dot s-supported"></span><span class="dot s-supported"></span><span class="dot s-inconclusive"></span><span class="dot s-notrun"></span></span></button>';

  const KIND = { free: ['file-text', 'Note'], source: ['book-open', 'Note on a source'], claim: ['target', 'Note on a claim'], cell: ['notebook', 'Note on a notebook cell'] };
  const v = label => ({ label, kind: 'vocabulary' }), f = label => ({ label, kind: 'free' });
  const MAP = ['network', 'Why bonded joints fail early', 'map', 'map.html'];
  const CLAIM = ['target', 'C-004 · Mean life to failure', 'claim', 'ledger.html'];
  const link = (title, id) => ['file-text', title, 'note', 'notes.html#note=' + id];

  const NOTES = [
    { id: 'spectrum', title: 'Spectrum loading hypotheses', kind: 'free', by: 'you', when: '14 Oct · 11:08', tags: [v('fatigue'), v('spectrum loading'), f('block-order')], suggested: 'interface failure',
      used: [MAP, CLAIM, link('Rainflow counting or cycle blocks', 'rainflow'), ['sparkle', 'Literature scan · 14 Oct', 'conversation', 'agent.html']],
      body: '<p>Okonkwo’s stiffness-degradation model fits constant-amplitude data well, but our joints fail earlier under block spectra than a linear damage sum predicts. Two explanations are worth testing before the next batch. The counting argument itself is in <a class="wikilink-text" href="notes.html#note=rainflow">Rainflow counting or cycle blocks</a>.</p>'
        + '<h2>Working hypotheses</h2><ol><li><strong>Block order.</strong> Low–high sequences degrade the interface faster than high–low ones.</li><li><strong>Non-conservative sums.</strong> Miner’s rule underestimates damage once the load ratio drifts, as discussed in <a class="wikilink-text is-missing" href="notes.html#new" title="This note does not exist yet. Click to make it.">Test plan B3</a>.</li></ol>'
        + '<p>The 48-coupon batch agrees with the first hypothesis (' + chip + '). Its numbers have not been reproduced yet, so I treat it as a lead and not as a result.</p>'
        + '<h2>Open question</h2><p>Is <var>R</var> constant across the whole spectrum? If not, the S–N curve at <var>R</var> = 0.1 is the wrong reference.</p>',
      source: ['# Spectrum loading hypotheses', '', 'Okonkwo’s stiffness-degradation model fits constant-amplitude data well, but our joints fail earlier under block spectra than a linear damage sum predicts. The counting argument itself is in [[Rainflow counting or cycle blocks]].', '', '## Working hypotheses', '', '1. **Block order.** Low–high sequences degrade the interface faster than high–low ones.', '2. **Non-conservative sums.** Miner’s rule underestimates damage once the load ratio drifts.'] },
    { id: 'rainflow', title: 'Rainflow counting or cycle blocks', kind: 'free', by: 'you', when: '14 Oct · 09:42', tags: [v('fatigue'), v('spectrum loading'), f('block-order')],
      used: [MAP, link('Spectrum loading hypotheses', 'spectrum')],
      body: '<p>Rainflow counting keeps the ranges and loses their order. Cycle blocks keep the order and need the whole load history. For joints where the sequence matters, only the second can explain an early failure.</p>' },
    { id: 'interface', title: 'Interface failure modes', kind: 'free', by: 'you', when: '13 Oct · 16:30', tags: [v('interface failure'), { label: 'bond-line damage', kind: 'gone' }], used: [],
      body: '<p>Adhesive failure at the interface, cohesive failure inside the bond line, and mixed. Batch B2 is almost all interface.</p>' },
    { id: 'okonkwo', title: 'Load ratio drifts between blocks', kind: 'source', on: 'Okonkwo 2019 · p. 3', href: 'reader.html#note=okonkwo', by: 'agent', when: '13 Oct · 09:20', tags: [v('fatigue'), v('S–N curve'), f('check-later')], answer: true,
      quote: 'Stiffness loss accelerated once the load ratio drifted between blocks.',
      used: [link('Residuals of batch B2', 'residuals'), ['file-code', 'main.tex', 'manuscript', 'files-manuscript.html']],
      body: '<p>The authors see faster stiffness loss when R changes from one block to the next. They do not say by how much.</p>' },
    { id: 'execution', title: 'Reproduce the ratio of C-004', kind: 'claim', on: 'C-004 · Mean life to failure', href: 'ledger.html', by: 'you', when: '12 Oct · 14:05', tags: [v('fatigue'), f('check-later'), { label: 's-n curve', kind: 'free', near: 'S–N curve' }], used: [],
      body: '<p>The 1.38 comes from Table 2. Run it again from the raw coupons before citing it.</p>' },
    { id: 'residuals', title: 'Residuals of batch B2', kind: 'cell', on: 'fatigue-sn-fit · cell 2', href: 'notebook.html', by: 'you', when: '12 Oct · 10:18', tags: [v('S–N curve'), { label: 'adhesive lots', kind: 'vocabulary', now: 'adhesive batches' }], used: [link('Load ratio drifts between blocks', 'okonkwo')],
      body: '<p>B2 sits below the fitted line at every level. Same machine, different adhesive lot.</p>' }
  ];
  const byId = id => NOTES.find(note => note.id === id) || NOTES[0];
  const SUGGESTED = {
    used: [{ label: 'block-order', count: 2 }, { label: 'check-later', count: 2 }],
    keywords: [{ label: 'fatigue', count: 31 }, { label: 'S–N curve', count: 12 }, { label: 'spectrum loading', count: 9 }, { label: 'interface failure', count: 4 }],
    themes: [{ label: 'Fatigue life' }, { label: 'Adhesive joints' }]
  };

  const tag = t => t.kind === 'vocabulary' ? '<span class="tag tag-solid" title="In your vocabulary">' + ic('tag') + esc(t.label) + '</span>'
    : t.kind === 'gone' ? '<span class="tag" title="No longer in your vocabulary; kept as a plain tag">' + esc(t.label) + '</span>'
    : '<span class="tag" title="Your own tag">' + esc(t.label) + '</span>';
  const tags = note => note.tags.map(tag).join('');
  const usedCount = note => note.used.length;

  /* ---------- Dialogs ---------- */
  function dialog({ title, body, actions = [], wide = false, onOpen }) {
    const scrim = document.createElement('div');
    scrim.className = 'scrim np-scrim';
    scrim.hidden = true;
    scrim.innerHTML = '<div class="dialog np-dialog' + (wide ? ' is-wide' : '') + '" role="dialog" aria-modal="true" aria-labelledby="np-title">'
      + '<button class="btn btn-ghost btn-icon btn-sm dialog-close" type="button" aria-label="Close" title="Close">' + ic('x') + '</button>'
      + '<h2 class="dialog-title" id="np-title">' + title + '</h2><div class="np-body">' + body + '</div>'
      + (actions.length ? '<div class="dialog-actions">' + actions.map((a, i) => '<button class="btn' + (a.kind ? ' btn-' + a.kind : '') + '" type="button" data-i="' + i + '"' + (a.disabled ? ' disabled' : '') + '>' + a.label + '</button>').join('') + '</div>' : '') + '</div>';
    document.body.append(scrim);
    const root = scrim.firstElementChild;
    const modal = SharedUI.modal({ root: scrim, layers: [scrim], onClose: () => {
      setTimeout(() => scrim.remove());
      if (NoteParts.onDialogClose) NoteParts.onDialogClose();
    } });
    root.querySelector('.dialog-close').addEventListener('click', modal.close);
    root.querySelectorAll('.dialog-actions [data-i]').forEach(button => button.addEventListener('click', () => {
      const action = actions[button.dataset.i];
      if (!action.run || action.run() !== false) modal.close();
    }));
    modal.open(root.querySelector('.np-body input, .np-body textarea') || root.querySelector('.dialog-close'));
    if (onOpen) onOpen(root, modal);
    return { close: modal.close, root };
  }

  /* ---------- The form ---------- */
  const COLOURS = ['Yellow', 'Green', 'Blue', 'Pink', 'Orange'];
  const swatches = (chosen, label) => '<div class="rd-swatches" role="radiogroup" aria-label="' + label + '">' + COLOURS.map(name => {
    const key = name.toLowerCase();
    return '<button class="rd-swatch" type="button" role="radio" aria-checked="' + (name === chosen) + '" aria-label="' + name + '" title="' + name + '" style="--sw:var(--hl-' + key + ');--sw-rule:var(--hl-' + key + '-rule)">' + ic('check', 'i-sm') + '</button>';
  }).join('') + '</div>';

  const ABOUT = {
    '': null,
    reference: ['Which reference', 'Okonkwo 2019'],
    claim: ['Which claim', 'C-004 Mean life to failure'],
    file: ['File, and which lines or rows', 'data/coupons.csv, rows 12 to 27'],
    link: ['Web address', 'https://']
  };

  function form(host, { id = 'note', title = null, about = false, quote = '', text = '', tags: chosen = [], colour = '' } = {}) {
    host.innerHTML = '<div class="np-form">'
      + (quote ? '<blockquote class="quote">' + esc(quote) + '</blockquote>' : '')
      + (title === null ? '' : '<div class="dialog-field"><label class="field-label" for="' + id + '-title">Title</label><input class="input" id="' + id + '-title" value="' + esc(title) + '" autocomplete="off"></div>')
      + '<div class="dialog-field"><label class="field-label" for="' + id + '-text">Note</label><textarea class="textarea" id="' + id + '-text" rows="4" placeholder="Write in your own words. [[ links to another note.">' + esc(text) + '</textarea></div>'
      + (about ? '<div class="dialog-field"><label class="field-label" for="' + id + '-about">About</label><select class="select" id="' + id + '-about"><option value="">Nothing in particular</option><option value="reference">A reference</option><option value="claim">A claim</option><option value="file">A file, or some of its lines</option><option value="link">A web page</option></select></div><div class="dialog-field" data-which hidden><label class="field-label" for="' + id + '-which"></label><input class="input" id="' + id + '-which" autocomplete="off"></div>' : '')
      + '<div data-tags></div>'
      + (colour ? '<div class="np-colour"><span class="field-label">Colour</span>' + swatches(colour, 'Highlight colour') + '</div>' : '')
      + '</div>';
    const select = host.querySelector('#' + id + '-about');
    if (select) select.addEventListener('change', () => {
      const which = host.querySelector('[data-which]'), row = ABOUT[select.value];
      which.hidden = !row;
      if (row) { which.querySelector('label').textContent = row[0]; which.querySelector('input').placeholder = row[1]; }
    });
    pickColour(host);
    return { tags: NoteTags.mount(host.querySelector('[data-tags]'), { id: id + '-tags', suggestions: SUGGESTED, tags: chosen }) };
  }
  function pickColour(host) {
    host.querySelectorAll('.rd-swatches').forEach(group => group.addEventListener('click', event => {
      const one = event.target.closest('.rd-swatch');
      if (one) group.querySelectorAll('.rd-swatch').forEach(other => other.setAttribute('aria-checked', String(other === one)));
    }));
  }

  function makeNote({ title = '' } = {}) {
    dialog({ title: 'New note', body: '<div data-form></div>', actions: [{ label: 'Cancel' }, { label: 'Save note', kind: 'primary' }],
      onOpen: root => { form(root.querySelector('[data-form]'), { id: 'new', title, about: true }); root.querySelector('#new-title').focus(); } });
  }
  function makeMap() {
    dialog({ title: 'New map', body: '<div class="dialog-field"><label class="field-label" for="new-map">Name</label><input class="input" id="new-map" autocomplete="off" placeholder="For example, the question it answers"></div>', actions: [{ label: 'Cancel' }, { label: 'Make map', kind: 'primary' }] });
  }

  /* A conversation is what was said on a day: it does not rest on the note. */
  const restsOn = note => note.used.filter(u => u[2] !== 'conversation');
  const usedList = list => '<ul class="np-used">' + list.map(u => '<li>' + ic(u[0], u[0] === 'sparkle' ? 'ico-agent' : '') + '<a class="trunc" href="' + u[3] + '">' + esc(u[1]) + '</a><span class="kind">' + u[2] + '</span></li>').join('') + '</ul>';

  function remove(note) {
    if (restsOn(note).length) {
      dialog({ title: 'This note is in use', body: '<p>“' + esc(note.title) + '” cannot be deleted while something rests on it. Remove it there first.</p>' + usedList(restsOn(note)), actions: [{ label: 'Close' }] });
      return;
    }
    dialog({ title: 'Delete this note?', body: '<p>Nothing rests on “' + esc(note.title) + '”. It goes to the trash of this computer.</p>', actions: [{ label: 'Cancel' }, { label: 'Delete', kind: 'danger' }] });
  }
  function rename(note) {
    const n = note.used.length;
    dialog({ title: 'Rename note', body: '<div class="dialog-field"><label class="field-label" for="np-name">Title</label><input class="input" id="np-name" value="' + esc(note.title) + '" autocomplete="off"></div>' + (n ? '<p class="dialog-note">The ' + (n === 1 ? 'link' : n + ' links') + ' to it will follow the new title.</p>' : ''), actions: [{ label: 'Cancel' }, { label: 'Rename', kind: 'primary' }] });
  }
  function share(note) {
    dialog({ title: 'Share this note', body: '<div class="np-choices" role="radiogroup" aria-label="Who can read it">'
      + '<label class="np-choice"><input type="radio" name="np-share" checked><span><b>Only this project</b><span class="meta">The default for every note.</span></span></label>'
      + '<label class="np-choice"><input type="radio" name="np-share"><span><b>Everyone who uses the library “Thesis”</b><span class="meta">Other projects can read and copy it. You stay its author, and you can take it back.</span></span></label></div>'
      + '<label class="np-choice np-agents"><input type="checkbox"><span><b>Also let coding agents remember it</b><span class="meta">Only this note, on this computer.</span></span></label>', actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'primary' }] });
  }
  function memory() {
    dialog({ title: 'Notes from agent memory', body: '<p class="dialog-note">What coding agents remember about this project. Choose what becomes a note here.</p><div class="np-choices np-list">'
      + [['Coupons of batch B2 used a different adhesive lot', '9 Oct'], ['The spectrum file repeats block 7 twice', '6 Oct'], ['Stiffness is measured between 10 % and 40 % of peak load', '2 Oct']].map(m => '<label class="np-choice"><input type="checkbox"><span><b>' + m[0] + '</b><span class="meta">Remembered ' + m[1] + '</span></span></label>').join('')
      + '</div>', actions: [{ label: 'Cancel' }, { label: 'Make notes', kind: 'primary' }] });
  }
  function offerTag(label) {
    dialog({ title: 'Add “' + esc(label) + '” to the vocabulary?', body: '<p>It goes to the review queue as a new keyword. If it is accepted there, every note with this tag follows it.</p>', actions: [{ label: 'Cancel' }, { label: 'Send to review', kind: 'primary' }] });
  }

  function rows(note, { inMap = false, inReader = false } = {}) {
    const own = note.tags.find(t => t.kind !== 'vocabulary');
    const list = [];
    if (!inMap) list.push({ label: 'Open in map', icon: 'network', href: 'map.html#note=' + note.id });
    list.push({ label: 'Make a claim from it…', icon: 'target', run: () => claimFrom(note) });
    list.push({ label: 'Put in the manuscript…', icon: 'file-text', href: 'files-manuscript.html#insert-note' });
    list.push({ label: 'Copy link', icon: 'link' });
    if (own) list.push({ label: 'Add “' + own.label + '” to the vocabulary…', icon: 'tag', run: () => offerTag(own.label) });
    list.push('-');
    if (!inReader) list.push({ label: 'Rename…', icon: 'pencil', hint: 'F2', run: () => rename(note) });
    list.push({ label: 'Share…', icon: 'upload', run: () => share(note) });
    list.push({ label: 'Delete…', icon: 'trash', hint: 'Del', run: () => remove(note) });
    return list;
  }
  function claimFrom(note) {
    dialog({ title: 'New claim from this note', body: '<div class="dialog-field"><label class="field-label" for="np-claim">What do you claim?</label><textarea class="textarea" id="np-claim" rows="3">' + esc(note.title) + '</textarea></div><p class="dialog-note">It starts as a draft and keeps the link to this note.</p>', actions: [{ label: 'Cancel' }, { label: 'Make draft', kind: 'primary' }] });
  }

  /* ---------- Details ---------- */
  function details(host, note, { text = true, open = true, extra = '', inMap = false, foldUsed = false } = {}) {
    const kind = KIND[note.kind];
    const gone = note.tags.filter(t => t.kind === 'gone');
    host.innerHTML = '<section class="ref-sec np-note" aria-labelledby="np-note-title">'
      + '<div class="ref-kind"><span class="chip">' + ic(kind[0]) + kind[1] + '</span><button class="btn btn-ghost btn-icon btn-sm" type="button" data-more aria-label="Note actions" title="Note actions">' + ic('more') + '</button></div>'
      + '<h2 class="ref-title" id="np-note-title">' + esc(note.title) + '</h2>'
      + '<p class="ref-line">' + (note.by === 'agent' ? '<span class="np-agent">' + ic('sparkle', 'ico-agent') + 'Written by the agent</span>' : 'Written by you') + ' · ' + note.when + '</p>'
      + (note.on ? '<p class="np-on"><a href="' + note.href + '">' + esc(note.on) + '</a>' + (location.hash === '#retracted' ? ' <span class="chip chip-refuted lb-mark" title="You marked it as retracted.">' + ic('x-circle') + 'Retracted</span>' : '') + '</p>' : '')
      + (note.quote ? '<blockquote class="quote">' + esc(note.quote) + '</blockquote>' : '')
      + (note.answer ? '<p class="np-unchecked" data-unchecked><span>' + ic('circle-half') + 'Passage found. Support not checked.</span></p>' : '')
      + (text ? '<div class="np-text' + (note.source ? ' is-clamped' : '') + '">' + note.body + '</div>' : '')
      + (open || text ? '<div class="ref-actions">' + (open ? '<a class="btn btn-primary" href="notes.html#note=' + note.id + '">Open note</a>' : '') + '<button class="btn" type="button" data-ask>' + ic('sparkle', 'ico-agent') + 'Ask the agent</button></div>' : '')
      + '</section>'
      + '<section class="ref-sec" aria-label="Tags"><div class="np-tagline"><h3 class="ref-label">Tags</h3><button class="btn btn-ghost btn-sm" type="button" data-tag-edit>Edit</button></div><div class="notes-tags" data-tags>' + (tags(note) || '<span class="meta">None</span>') + '</div>'
      + gone.map(t => '<p class="note-caption">“' + esc(t.label) + '” is no longer in your vocabulary, so it is a plain tag now.</p>').join('')
      + note.tags.filter(t => t.now || t.near).map(t => '<p class="note-caption np-word">' + (t.now ? '“' + esc(t.label) + '” is now called “' + esc(t.now) + '” in your vocabulary.' : 'Your vocabulary has “' + esc(t.near) + '”.') + ' <button class="btn btn-ghost btn-sm" type="button" data-word="' + esc(t.label) + '">Use “' + esc(t.now || t.near) + '”</button></p>').join('')
      + (note.suggested ? '<section class="proposal np-proposal" aria-label="Suggested tag"><div class="proposal-head">' + ic('sparkle', 'ico-agent') + '<span class="label">Suggested tag</span></div><p class="np-sug"><span class="tag tag-proposed">' + esc(note.suggested) + '</span></p><div class="ref-actions"><button class="btn btn-sm btn-primary" type="button" data-accept>Accept</button><button class="btn btn-sm" type="button" data-reject>Reject</button></div></section>' : '')
      + '</section>' + extra
      + '<details class="ref-fold"' + (foldUsed ? '' : ' open') + '><summary>' + ic('chevron-right', 'i-sm twisty') + '<span class="label">Used in</span><span class="meta">' + (usedCount(note) || 'nothing yet') + '</span></summary>' + (usedCount(note) ? usedList(note.used) : '<p class="note-caption">No map, claim, note or conversation uses it.</p>') + '</details>';
    RowMenu.bind(host.querySelector('[data-more]'), () => rows(note, { inMap }));
    const on = (sel, run) => { const el = host.querySelector(sel); if (el) el.addEventListener('click', run); };
    on('[data-tag-edit]', () => { const box = host.querySelector('[data-tags]'); NoteTags.mount(box, { id: 'np-tags', suggestions: SUGGESTED, tags: note.tags.map(t => ({ label: t.label, kind: t.kind === 'vocabulary' ? 'vocabulary' : 'free' })) }); box.classList.add('is-editing'); box.querySelector('input').focus(); host.querySelector('[data-tag-edit]').hidden = true; });
    on('[data-accept]', () => { note.tags.push(v(note.suggested)); note.suggested = ''; details(host, note, { text, open, extra, inMap, foldUsed }); if (NoteParts.onChange) NoteParts.onChange(); });
    on('[data-reject]', () => { note.suggested = ''; host.querySelector('.np-proposal').remove(); if (NoteParts.onChange) NoteParts.onChange(); });
    host.querySelectorAll('[data-word]').forEach(b => b.addEventListener('click', () => { note.tags = note.tags.map(t => t.label === b.dataset.word ? v(t.now || t.near) : t); details(host, note, { text, open, extra, inMap, foldUsed }); if (NoteParts.onChange) NoteParts.onChange(); }));
    on('[data-ask]', () => { const tab = document.getElementById('tab-agent'); if (tab) tab.click(); });
  }

  /* ---------- A claim in Details ---------- */
  const CHECKS = [
    ['supported', 'Passage found', 'Passed', 'The quoted words are in all three sources.'],
    ['supported', 'Source supports it', 'Passed', 'Two of the three sources measure the same joints under spectrum B.'],
    ['inconclusive', 'Result repeated', 'Inconclusive', 'The run gives a ratio of 1.38, but only for 16 coupons.'],
    ['notrun', 'Method is sound', 'Not checked', 'Nobody has looked at the sample size or the test design.']
  ];
  const EVIDENCE = [['Whitfield 2021', 'p. 7 · Table 4', 'median life ratio of 1.34 for the toughened system under block loading'], ['Okonkwo 2019', 'p. 9', 'the toughened adhesives outlasted the baseline in all three spectra']];
  function claim(host, { back = '' } = {}) {
    const row = e => '<li class="rd-ev"><div class="rd-ev-top"><span class="rd-ev-src">' + e[0] + '</span><a class="meta" href="reader.html">' + e[1] + '</a></div><p class="quote">' + e[2] + '</p></li>';
    host.innerHTML = (back ? '<button class="btn btn-ghost btn-sm np-back" type="button" data-back>' + ic('arrow-left') + back + '</button>' : '')
      + '<section class="ref-sec" aria-label="Claim C-004"><div class="ref-kind"><span class="chip">' + ic('target') + 'Claim C-004</span></div>'
      + '<p class="claim-statement">Mean fatigue life of the adhesive joints exceeds the baseline by at least 30 % under variable-amplitude loading.</p>'
      + '<p class="ref-line">Glass-fibre single-lap joints · spectrum B · 23 °C</p>'
      + '<div class="ref-actions"><a class="btn" href="ledger.html">Open in Claims</a></div></section>'
      + '<section class="ref-sec" aria-labelledby="np-for"><h3 class="ref-label" id="np-for">Evidence for <span class="count">2</span></h3><ul class="rd-evs">' + EVIDENCE.map(row).join('') + '</ul>'
      + '<h3 class="ref-label np-against">Evidence against <span class="count">1</span></h3><ul class="rd-evs">' + row(['Haverkamp 2018', 'p. 11', 'no gain was found once the block order was reversed']) + '</ul></section>'
      + '<details class="ref-fold" open><summary>' + ic('chevron-right', 'i-sm twisty') + '<span class="label">Checks</span><span class="meta">3 of 4 done, 1 inconclusive</span></summary><ul class="np-checks">'
      + CHECKS.map(c => '<li><span class="dot s-' + c[0] + '" aria-hidden="true"></span><span><b>' + c[1] + '</b><span class="meta">' + c[3] + '</span></span><span class="np-state">' + c[2] + '</span></li>').join('') + '</ul></details>';
    const b = host.querySelector('[data-back]');
    return { onBack: run => { if (b) b.addEventListener('click', run); } };
  }

  /* ---------- The agent in the dock: the same conversation as in the Agent place, about what is selected ---------- */
  function agent(host, { about = [], turns = '', ask = [] } = {}) {
    host.innerHTML = '<div class="dock-scroll" tabindex="0" role="region" aria-label="Agent conversation">' + (turns || '<p class="muted">Ask about what is selected here. The answer says where in your sources it comes from.</p>')
      + (ask.length ? '<div class="np-ask">' + ask.map((a, i) => '<button class="btn btn-sm" type="button" data-ask="' + i + '">' + a.label + '</button>').join('') + '</div>' : '') + '</div>'
      + '<div class="composer"><div class="np-context">' + about.map(a => '<span class="chip" title="The question is about this"><svg class="i" aria-hidden="true"><use href="#i-' + a[0] + '"/></svg><span class="trunc">' + esc(a[1]) + '</span></span>').join('') + '</div>'
      + '<div class="composer-box"><label class="sr-only" for="prompt">Message the agent</label><textarea class="textarea" id="prompt" rows="2" placeholder="Message the agent. Type @ to add a note or a reference."></textarea>'
      + '<div class="composer-bar"><label class="sr-only" for="model">Model</label><select class="select" id="model"><option>Sonnet 5.5</option><option>Opus 5.5</option><option>Fable 5.1</option><option>Haiku 5.5</option></select>'
      + '<label class="sr-only" for="thinking">Thinking level</label><select class="select" id="thinking"><option>Thinking: off</option><option>Thinking: low</option><option selected>Thinking: medium</option><option>Thinking: high</option></select>'
      + '<button class="btn btn-sm btn-primary btn-icon send" type="button" aria-label="Send message" title="Send (Enter)">' + ic('arrow-up') + '</button></div></div></div>';
    host.querySelectorAll('[data-ask]').forEach(b => b.addEventListener('click', () => { const a = ask[b.dataset.ask]; if (a.run) a.run(); else { const box = host.querySelector('textarea'); box.value = a.label; box.focus(); } }));
  }

  window.NoteParts = { agent, NOTES, KIND, SUGGESTED, byId, ic, esc, tags, details, rows, form, claim, dialog, makeNote, makeMap, remove, rename, share, offerTag, memory, swatches, pickColour, usedList, onChange: null, onDialogClose: null };
})();

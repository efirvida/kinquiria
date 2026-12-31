/* Documents to review: the inbox of documents imported from PDFs and .bib files that no library holds yet.
   Mockup only. Sample people, times and ids, labelled as such. Nothing enters a library without the person's
   choice: the add dialog is the only way in, and it adds one document to one library.
   Hash states: #empty (nothing waits), #offline (the list cannot be read), and the DOI fill control in the
   edit dialog: #fill (a DOI is there and the control waits), #fill-busy (asking), #fill-done (what the
   record gave), #fill-nothing (no provider knows the DOI) and #fill-unavailable (no network grant).
   The keywords field in the same dialog is one text field with suggestions (keyword-suggest.js): #kw-suggest (a term
   is being typed and the suggestions are open), #kw-picked (one was chosen and a new term typed after it),
   #kw-nomatch (a typed term matches nothing and stays as typed) and #kw-unavailable (no keyword list can be read).
   #imported (what a .bib file brought), #from-zotero (what was read from Zotero), #match (a work found only by its title, to accept or reject), #conflict (a DOI another
   library already holds), #conflict-title (a library held the document back: it has a work with the same title. Held back
   for its authors and year, the card says "Same authors and year").
   #added (several were added: they leave the list), #incomplete (the ones with details missing, that can be added as they are).
   #conflict-notes (the same, and the document brings notes from Zotero: they go to that reference),
   #conflict-only (the same, and there is no other library to put a copy in), #conflict-pdf (the same, and that reference has no PDF: it takes the one of the document; the button of the page does it for all).
   #many (three documents selected), #many-menu (their right-click), #many-add and #many-discard (what is asked of them).
   Discard: #discard (the confirmation for a document of a folder import) and #discard-excluded (for a document
   excluded from a library). Open PDF opens the reader on the document's stored PDF copy; a .bib entry has none. */
(() => {
  'use strict';

  SharedUI.dockTabs();

  const table = document.getElementById('inbox-table');
  const rows = [...table.tBodies[0].rows];
  const scroll = document.querySelector('.inbox-scroll');
  const discardResult = document.getElementById('discard-result');
  const addResult = document.getElementById('add-result');
  const empty = document.querySelector('.inbox-empty');
  const offline = document.querySelector('.inbox-offline');
  const GROUPS = ['ready', 'confirm', 'incomplete'];
  const { menu, contextMenu } = LibraryUI;
  let group = '';
  const sidepanelChip = document.querySelector('a.tree-row[href="imports-inbox.html"] .chip');
  const refBody = document.getElementById('ref-body');
  const refNone = document.getElementById('ref-none');

  const LIBRARIES = { thesis: 'Thesis', 'review-2024': 'Review 2024', 'survey-2022': 'Survey 2022', 'lab-shared': 'Lab shared', 'archive-2019': 'Archive 2019' };
  /* Sample records that already belong to a library: a DOI or ISBN held there refuses a second record. */
  const HELD = {
    doi: { '10.5555/thesis.1': { library: 'Thesis', href: 'library.html' } },
    isbn: { '9780555599999': { library: 'Review 2024', href: 'library.html' } }
  };

  const icon = name => '<svg class="i" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  const escape = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const waiting = () => rows.filter(row => row.dataset.state === 'waiting' && !row.hidden);

  /* The sidepanel chip and the counts follow the rows, so the page never disagrees with the list. */
  function updateCounts(override) {
    const list = rows.filter(row => row.dataset.state === 'waiting');
    const values = override || { waiting: list.length, ready: 0, confirm: 0, incomplete: 0 };
    if (!override) list.forEach(row => { values[row.dataset.group] += 1; });
    ['waiting', ...GROUPS].forEach(name => { document.getElementById('count-' + name).textContent = values[name] ?? '—'; });
    const add = document.getElementById('inbox-add-ready'), ready = list.filter(row => row.dataset.group === 'ready' && !row.dataset.excluded).length;
    const rest = document.getElementById('inbox-add-incomplete');
    rest.hidden = !!override || group !== 'incomplete' || values.incomplete === 0;
    rest.lastElementChild.textContent = 'Add these ' + values.incomplete + ' to a library…';
    document.getElementById('inbox-join').hidden = !!override || group !== 'confirm' || !toThesis();
    if (brings()) document.getElementById('inbox-join').lastElementChild.textContent = 'Add what 1 document brings to its reference';
    add.hidden = !!override || ready === 0 || group === 'incomplete' || group === 'confirm';
    add.lastElementChild.textContent = 'Add the ' + ready + ' ready to a library…';
    if (sidepanelChip) {
      sidepanelChip.textContent = values.waiting;
      sidepanelChip.title = values.waiting === 0 ? 'No documents wait for a person to add them to a library'
        : values.waiting + ' documents wait for a person to add them to a library';
    }
  }

  /* Reference panel (dock): the selected document, its identifiers and where it came from. */
  const refMany = document.getElementById('ref-many');
  function showSelected(row) {
    refMany.hidden = true; refBody.hidden = false;
    rows.forEach(other => { other.setAttribute('aria-selected', String(other === row)); other.tabIndex = other === row ? 0 : -1; });
    document.getElementById('ref-kind').lastChild.textContent = row.dataset.kind;
    document.getElementById('ref-title').textContent = row.dataset.title || 'No title could be read';
    document.getElementById('ref-doi').textContent = row.dataset.doi || 'None in the file';
    document.getElementById('ref-source').textContent = row.dataset.source;
    document.getElementById('ref-imported').textContent = row.dataset.imported;
    document.getElementById('ref-brings').hidden = document.getElementById('ref-brings-dt').hidden = location.hash !== '#conflict-notes' && location.hash !== '#from-zotero';
    const from = excludedFrom(row);
    document.getElementById('ref-state').textContent = row.dataset.state === 'done' ? 'Added to a library' : from ? 'Excluded from ' + from : 'Not in a library yet';
    const line = [row.dataset.authors, row.dataset.year, row.dataset.venue].filter(Boolean).join(' · ');
    document.getElementById('ref-line').textContent = line || 'Only the file and its name are known.';
    showQuestion(row, from);
    const open = document.getElementById('ref-open');
    const hasPdf = row.dataset.from === 'pdf';
    open.hidden = !hasPdf;
  }

  /* What the person has to settle before the document is added: a work found only by its title (ADR-0010: a title match only
     proposes), a DOI another library holds, or details that are missing. Nothing is chosen for them. */
  const TITLE_MATCH = {
    ferreira2009: { title: 'Bonded joint testing: a report', line: 'Ferreira, L. · 2009 · Laboratory report', doi: '10.5555/rep.2009.041', same: 'Same author and year. The title is alike, not the same.' },
    draft2019: { title: 'A fatigue model for scarf repairs', line: 'Adler, K. · 2020 · Compos. Part B', doi: '10.5555/cpb.2020.077', same: 'Only 3 words of the title are the same.' }
  };
  /* The reference is in a library that can be changed and has no PDF: it takes the one of the document. */
  const brings = () => location.hash === '#conflict-notes';
  // There is one library only, and it has the work already.
  const only = () => location.hash === '#conflict-only';
  const toThesis = () => location.hash === '#conflict-pdf' || brings();
  const alike = () => location.hash === '#conflict-title' ? 'title' : 'DOI';
  function showQuestion(row, from) {
    const host = document.getElementById('ref-question'), found = TITLE_MATCH[row.dataset.doc];
    const add = document.getElementById('ref-add');
    const asks = row.dataset.group === 'confirm' && row.dataset.state === 'waiting';
    add.classList.toggle('btn-primary', !asks);
    add.hidden = row.dataset.state === 'done';
    host.innerHTML = !asks ? (from ? '<p class="note-caption">Adding it back to ' + from + ' restores its edits, keywords and notes.</p>' : row.dataset.group === 'incomplete' && row.dataset.state === 'waiting' ? '<div class="lb-state"><p>' + icon('minus-circle') + '<span><b>Incomplete.</b> ' + (row.dataset.doi ? 'No source knows the DOI in its text.' : 'No title or DOI could be read.') + ' You can type what is missing, or add it as it is.</span></p></div>' : '')
      : found ? '<article class="proposal lb-app-proposal" aria-label="Title match"><div class="proposal-head">' + icon('help-circle') + '<span class="label">Is it this work?</span></div><p class="lb-found-t"><b>' + escape(found.title) + '</b></p><p class="meta">' + escape(found.line) + '<br>' + found.doi + '</p><p class="lb-prop-text">' + found.same + ' Found by Crossref.</p><div class="card-actions"><button class="btn btn-sm btn-primary" type="button" data-answer="yes">' + icon('check') + 'Accept</button><button class="btn btn-sm" type="button" data-answer="no">Reject</button></div></article>'
      : '<article class="proposal lb-app-proposal" aria-label="Same ' + alike() + '"><div class="proposal-head">' + icon('alert') + '<span class="label">Same ' + alike() + ' as a reference you have</span></div><table class="table is-wrap lb-differ" aria-label="Both records"><thead><tr><td></td><th scope="col">This document</th><th scope="col">' + (toThesis() ? 'Thesis' : 'Lab shared') + '</th></tr></thead><tbody><tr><th scope="row">Year</th><td>2023</td><td>2022</td></tr><tr><th scope="row">Authors</th><td>Hassan, R.</td><td>Hassan, R. and Lee, S.</td></tr><tr><th scope="row">PDF</th>' + (brings() ? '<td>None</td><td>Yes</td>' : '<td>Yes</td><td>None</td>') + '</tr></tbody></table><div class="card-actions">' + (toThesis() ? '<button class="btn btn-sm btn-primary" type="button" data-answer="pdf">' + (brings() ? 'Add what it brings' : 'Add its PDF') + '</button>' : '<button class="btn btn-sm btn-primary" type="button" data-answer="same">Same work</button>') + '<button class="btn btn-sm" type="button" data-answer="two">Two works</button><a class="btn btn-sm" href="library.html">Open that reference</a></div><p class="meta">' + (toThesis() ? 'It is the same work: ' + (brings() ? 'what it brings' : 'the PDF') + ' goes to the reference in Thesis. Nothing else of it changes.' : only() ? 'Same work: Lab shared has it already, so this document can be discarded.' : 'Same work: a copy goes to the library you choose, and Lab shared is not changed.') + '</p></article>';
  }
  document.getElementById('ref-question').addEventListener('click', event => {
    const answer = event.target.closest('[data-answer]')?.dataset.answer;
    if (!answer) return;
    const row = selectedRow(), found = TITLE_MATCH[row.dataset.doc];
    row.dataset.group = answer === 'no' ? 'incomplete' : 'ready';
    if (answer === 'yes') { row.dataset.doi = found.doi; row.dataset.title = found.title; row.querySelector('.cell-title').textContent = found.title; }
    const [word, why, name] = { yes: ['Ready', 'Confirmed by you', 'check-circle'], no: ['Incomplete', 'You rejected the match', 'minus-circle'], same: ['Ready', 'Same work, says you', 'check-circle'], pdf: ['Added', (brings() ? 'What it brings is in Thesis' : 'Its PDF is in Thesis'), 'check-circle'], two: ['Ready', 'A different work, says you', 'check-circle'] }[answer];
    const state = row.cells[1];
    state.innerHTML = '<span class="st st-sm ' + (answer === 'no' ? 'is-off' : 'is-on') + '">' + icon(name) + word + '</span><span class="cell-meta">' + why + '</span>';
    updateCounts(); showSelected(row);
    if (answer === 'same') openAdd(row, document.getElementById('ref-add'));
  });

  /* The library a document was excluded from (its name), or undefined. */
  const excludedFrom = row => row.dataset.excluded ? LIBRARIES[row.dataset.excluded] : undefined;

  /* Provenance of a field: what the file or the record gave, what the person typed, or nothing was read. */
  function sourceLabel(row) {
    if (row.dataset.outcome === 'identified') return 'From the record found';
    return row.dataset.from === 'bib' ? 'From the .bib entry' : 'From the file';
  }
  function provenance(name, value, initial, row) {
    const slot = document.querySelector('[data-prov="' + name + '"]');
    if (value !== initial) slot.innerHTML = '<span class="chip typed-chip">' + icon('pencil') + 'Typed by you</span>';
    else if (initial) slot.innerHTML = '<span class="chip">' + icon('file-text') + escape(sourceLabel(row)) + '</span>';
    else slot.innerHTML = '<span class="meta">Not read</span>';
  }

  /* Keywords: one text field, terms separated by commas or semicolons. KeywordSuggest (keyword-suggest.js) lists the
     library's keywords and preferred terms that match the term being typed; choosing one is never required, and a
     typed term that is not in the list stays as typed. The list is the sample vocabulary (vocabulary-fixture.js). */
  const keywordsInput = document.getElementById('ed-keywords-in');
  const keywordsNote = document.getElementById('ed-keywords-note');
  const LIBRARY_KEYWORDS = VocabularyFixture.entries().map(row => ({ form: row.name, count: row.count, term: row.kind === 'term', variants: row.kind === 'term' ? row.term.variants : [] }));
  const KEYWORDS_UNAVAILABLE = 'No suggestions right now. Type the keywords, separated by commas.';
  const keywordSuggest = KeywordSuggest.mount(keywordsInput, {
    items: LIBRARY_KEYWORDS,
    menu: document.getElementById('ed-keywords-menu'),
    list: document.getElementById('ed-keywords-list'),
    more: document.getElementById('ed-keywords-more'),
  });

  function paintKeywordSuggest(unavailable) {
    keywordSuggest.set({ items: LIBRARY_KEYWORDS, unavailable });
    keywordsNote.hidden = !unavailable;
    keywordsNote.textContent = unavailable ? KEYWORDS_UNAVAILABLE : '';
  }

  /* Keyword states (hash): a term is being typed, one was chosen, a typed term matches nothing, or no list can be read. */
  const KEYWORD_STATES = ['#kw-suggest', '#kw-picked', '#kw-nomatch', '#kw-unavailable'];
  function typeKeywords(text) {
    keywordsInput.value = text;
    keywordsInput.setSelectionRange(text.length, text.length);
    keywordsInput.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function showKeywordState(hash) {
    if (hash === '#kw-unavailable') return paintKeywordSuggest(true);
    if (hash === '#kw-suggest') return typeKeywords('cohesive zone model, fin');
    if (hash === '#kw-nomatch') return typeKeywords('cohesive zone model, weld seam');
    typeKeywords('cohesive zone model, fin');
    keywordsInput.focus();
    keywordSuggest.open();
    const first = document.querySelector('#ed-keywords-list [role="option"]');
    if (first) first.click();
    typeKeywords(keywordsInput.value + 'weld seam');
    keywordSuggest.close();
  }

  /* Edit metadata */
  const editDialog = document.getElementById('edit-ref');
  const editScrim = document.getElementById('ed-scrim');
  const editForm = document.getElementById('ed-form');
  const refusal = document.getElementById('ed-refusal');
  const FIELDS = ['title', 'authors', 'year', 'venue', 'doi', 'issn', 'isbn', 'url', 'abstract', 'keywords', 'volume', 'pages', 'publisher', 'type'];
  const readValue = (row, name) => {
    if (name === 'type') return row.dataset.kind === 'Unknown' ? '' : row.dataset.kind;
    if (name === 'abstract' || name === 'keywords' || name === 'volume' || name === 'pages' || name === 'publisher') return '';
    return row.dataset[name] || '';
  };
  let active = null;
  let initials = {};
  let savedRow = null;

  const editModal = SharedUI.modal({
    root: editDialog, layers: [editDialog, editScrim], initial: null,
    onClose: () => { refusal.hidden = true; refusal.innerHTML = ''; }
  });

  function fillEditor(row) {
    active = row;
    initials = {};
    document.getElementById('ed-note').textContent = 'Imported ' + row.dataset.imported + ' from ' + row.dataset.source + '. The file itself is not changed.';
    FIELDS.forEach(name => {
      const control = document.getElementById('ed-' + name + '-in');
      const value = readValue(row, name);
      initials[name] = value;
      control.value = value || (name === 'type' ? 'Unknown' : '');
      provenance(name, value, value, row);
    });
    refusal.hidden = true;
    refusal.innerHTML = '';
    showFill('idle', row);
    paintKeywordSuggest(false);
  }

  editDialog.querySelector('.dialog-close').addEventListener('click', editModal.close);

  function openEditor(row, from) {
    fillEditor(row);
    editModal.open(document.getElementById('ed-title-in'), from);
  }

  /* The DOI row's fill control: one button that asks the metadata providers to fill every field the DOI
     knows. It never invents a value: a field the record does not hold keeps what the file or the person
     gave it. The mockup's fixture stands in for the record, so the fill writes the values the page already
     attributes to the record and leaves the rest alone. */
  const fillButton = document.getElementById('ed-fill');
  const fillLabel = document.getElementById('ed-fill-label');
  const fillMessage = document.getElementById('ed-fill-msg');
  const DOI_SHAPE = /^10\.\d{4,9}\/\S+$/;
  const RECORD_FIELDS = ['title', 'authors', 'year', 'doi'];
  const doiValue = () => document.getElementById('ed-doi-in').value.trim();
  const doiShaped = () => DOI_SHAPE.test(doiValue());

  /* The line under the DOI: what the control is doing, what came back, or why it cannot ask. */
  function fillNote(state) {
    const doi = '<code>' + escape(doiValue()) + '</code>';
    if (state === 'busy')
      return ['', 'clock', 'Asking Crossref, then OpenAlex, for DOI ' + doi + '. The fields stay as they are until an answer arrives.'];
    if (state === 'done')
      return ['is-ok', 'check-circle', 'Crossref answered for DOI ' + doi + '. Every field it knows is marked From the record found; the ones it does not know were left as they were.'];
    if (state === 'nothing')
      return ['is-warn', 'alert', 'Nothing was found for DOI ' + doi + ': Crossref does not know it and OpenAlex does not either. Nothing was changed.'];
    if (state === 'unavailable')
      return ['', 'lock', 'The network is off for this project, so nothing was asked. The fields stay as they are.'];
    if (!doiShaped()) return ['', 'info', 'Fill is off until the DOI field holds a DOI.'];
    return undefined;
  }

  function showFill(state, row) {
    const asking = state === 'busy';
    fillLabel.textContent = asking ? 'Asking…' : 'Fill the other fields';
    fillButton.title = state === 'unavailable'
      ? 'The network is off for this project'
      : doiShaped() ? 'Ask Crossref, OpenAlex and doi.org for every field this DOI knows' : 'Fill is off until the DOI field holds a DOI';
    fillButton.disabled = asking || state === 'unavailable' || !doiShaped();
    if (state === 'unavailable') fillButton.setAttribute('aria-disabled', 'true');
    else fillButton.removeAttribute('aria-disabled');
    if (state === 'done') {
      for (const name of RECORD_FIELDS) {
        const value = readValue(row, name);
        if (!value) continue;
        document.getElementById('ed-' + name + '-in').value = value;
        initials[name] = value;
        document.querySelector('[data-prov="' + name + '"]').innerHTML =
          '<span class="chip">' + icon('file-text') + 'From the record found</span>';
      }
    }
    const note = fillNote(state);
    fillMessage.hidden = note === undefined;
    fillMessage.className = note === undefined || !note[0] ? 'ed-msg' : 'ed-msg ' + note[0];
    fillMessage.innerHTML = note === undefined ? '' : icon(note[1]) + '<span>' + note[2] + '</span>';
  }

  /* A press asks, then shows what came back; the answer itself is the server's (imports.lookupDoi). */
  fillButton.addEventListener('click', () => {
    if (fillButton.disabled) return;
    showFill('busy', active);
    window.setTimeout(() => showFill('done', active), 700);
  });

  editForm.addEventListener('input', event => {
    const name = event.target.name;
    if (!FIELDS.includes(name)) return;
    provenance(name, event.target.value, initials[name], active);
    if (name === 'doi') showFill('idle', active);
  });
  editForm.addEventListener('change', event => {
    const name = event.target.name;
    if (name === 'type') provenance(name, event.target.value, initials[name], active);
  });

  const normal = (name, value) => name === 'doi' ? value.trim().toLowerCase() : value.replace(/[\s-]/g, '');

  editForm.addEventListener('submit', event => {
    event.preventDefault();
    for (const name of ['doi', 'isbn']) {
      const value = normal(name, document.getElementById('ed-' + name + '-in').value);
      const hit = value && HELD[name][value];
      if (hit) {
        refusal.hidden = false;
        refusal.innerHTML = '<svg class="i" aria-hidden="true"><use href="#i-x-circle"/></svg><div><p><b>Not saved.</b> ' +
          (name === 'doi' ? 'DOI' : 'ISBN') + ' <code>' + escape(document.getElementById('ed-' + name + '-in').value.trim()) + '</code> already belongs to <b>' + escape(hit.library) +
          '</b>. The same work would be kept twice.</p>' +
          '<div class="refusal-actions"><a class="btn btn-sm" href="' + hit.href + '">Open that reference</a>' +
          '<button class="btn btn-sm" type="button" id="ed-discard">Discard this document</button></div></div>';
        document.getElementById('ed-discard').onclick = () => { editModal.close(); openDiscard(active); };
        document.getElementById('ed-' + name + '-in').focus();
        return;
      }
    }
    const title = document.getElementById('ed-title-in').value.trim();
    if (title) {
      active.dataset.title = title;
      active.querySelector('td .cell-title').textContent = title;
      active.querySelector('td .cell-title').title = title;
    }
    savedRow = active;
    setResult(active, 'Your changes are saved.');
    editModal.close();
  });
  document.getElementById('ed-cancel').addEventListener('click', editModal.close);

  /* Add to a library: a person's choice, one document, one library. */
  const addDialog = document.getElementById('add-lib');
  const addScrim = document.getElementById('al-scrim');
  const addButton = document.getElementById('al-add');
  let addTarget = null;

  const addModal = SharedUI.modal({
    root: addDialog, layers: [addDialog, addScrim], initial: null,
    onClose: () => { addButton.disabled = true; }
  });

  addDialog.querySelector('.dialog-close').addEventListener('click', addModal.close);

  /* All the ready ones at once: one library for all. A document that was excluded before waits for its own decision. */
  const readyRows = () => waiting().filter(row => row.dataset.group === 'ready' && !row.dataset.excluded);
  function openAddReady(from, list) {
    addTarget = list || readyRows();
    addNote.innerHTML = 'Add <b>' + addTarget.length + ' documents</b>? Each becomes one reference in the library you choose. The ones to confirm stay here.';
    addDialog.querySelectorAll('input[name="al-target"]').forEach(input => { input.checked = false; });
    addButton.disabled = true;
    addModal.open(addDialog.querySelector('input:not(:disabled)'), from);
  }
  const addNote = document.getElementById('al-note'), ADD_ONE = addNote.innerHTML;
  function openAdd(row, from) {
    addTarget = [row];
    addNote.innerHTML = ADD_ONE;
    document.getElementById('al-doc').textContent = row.dataset.title || row.dataset.source;
    /* A document excluded from a library is added back there by default (the same reference returns). */
    addDialog.querySelectorAll('input[name="al-target"]').forEach(input => { input.checked = input.value === row.dataset.excluded; });
    addButton.disabled = !row.dataset.excluded;
    addModal.open(addDialog.querySelector('input:not(:disabled)'), from);
  }

  document.getElementById('al-targets').addEventListener('change', () => { addButton.disabled = false; });
  document.getElementById('al-cancel').addEventListener('click', addModal.close);
  addButton.addEventListener('click', () => {
    const picked = addDialog.querySelector('input[name="al-target"]:checked');
    added(addTarget, LIBRARIES[picked.value]);
    addModal.close();
    updateCounts();
    const shown = document.querySelector('tr[aria-selected="true"]');
    if (addTarget.includes(shown)) showSelected(shown);
  });

  /* One says it in its row. Of several, those added leave the list, and one line says how many they were. */
  function added(list, library) {
    list.forEach(row => { row.dataset.state = list.length > 1 ? 'discarded' : 'done'; if (list.length === 1) setResult(row, 'Added to ' + library + '.', true); });
    if (list.length === 1) return;
    addResult.innerHTML = list.length + ' documents added to ' + library + '. <a href="library.html">Go to the library</a>'; addResult.hidden = false;
    filter(); showSelected(waiting()[0]);
  }

  function setResult(row, text, done) {
    const result = row.querySelector('.inbox-result');
    result.hidden = false;
    result.innerHTML = icon(done ? 'check-circle' : 'check') + '<span>' + escape(text) + '</span>';
    if (done) row.querySelector('.inbox-actions').hidden = true;
  }

  /* Discard: a document leaves Documents to review for good, after a confirmation (remove-dialogs.js). */
  function openDiscard(row, from) {
    RemoveDialogs.confirm({
      kind: 'discard', title: row.dataset.title || row.dataset.source, hasPdf: row.dataset.from === 'pdf', excludedFrom: excludedFrom(row), from,
      onConfirm: () => {
        row.hidden = true;
        row.dataset.state = 'discarded';
        row.setAttribute('aria-selected', 'false');
        discardResult.hidden = false;
        discardResult.textContent = 'Discarded ' + (row.dataset.title || row.dataset.source) + '. Your notes and annotations stay in the project.';
        updateCounts();
        const next = waiting()[0];
        if (next) showSelected(next);
        return { ok: true };
      }
    });
  }

  /* Several documents selected with Ctrl or Shift, as in the references: what is asked of one of them is asked of all. The
     ones to confirm are looked at one by one, so they are not added with the others. */
  const picked = () => rows.filter(row => row.getAttribute('aria-selected') === 'true');
  const together = () => picked().filter(row => row.dataset.group !== 'confirm');
  const discardMany = from => RemoveDialogs.confirm({ kind: 'discard', many: true, title: picked().length + ' documents', from,
    onConfirm: () => { picked().forEach(row => { row.hidden = true; row.dataset.state = 'discarded'; }); updateCounts(); showSelected(waiting()[0]); return { ok: true }; } });
  const manyRows = () => [
    { label: 'Add ' + together().length + ' to a library…', icon: 'library', act: () => openAddReady(document.getElementById('many-add'), together()) },
    { label: 'Discard ' + picked().length + '…', icon: 'trash', act: () => discardMany(document.getElementById('many-discard')) }
  ];
  function many(list) {
    list = rows.filter(row => list.includes(row));
    if (list.length < 2) return showSelected(list[0] || rows[0]);
    rows.forEach(row => { row.setAttribute('aria-selected', String(list.includes(row))); row.tabIndex = row === list[0] ? 0 : -1; });
    refBody.hidden = true; refMany.hidden = false;
    document.getElementById('many-title').textContent = list.length + ' documents selected';
    ['many-add', 'many-discard'].forEach((id, at) => { const button = document.getElementById(id); button.lastChild.textContent = manyRows()[at].label; button.onclick = manyRows()[at].act; });
    document.getElementById('many-list').innerHTML = list.map(row => '<li><span class="cell-title">' + escape(row.querySelector('.cell-title').textContent) + '</span><span class="meta">' + escape(row.querySelector('.cell-meta').textContent) + '</span></li>').join('');
  }

  /* Wiring: a row selects; its actions show on the selected, hovered or focused row, and a right-click gives the same rows. */
  const actionRows = row => [
    { label: 'Add to library…', icon: 'library', act: () => openAdd(row, document.getElementById('ref-more')) },
    { label: 'Edit metadata…', icon: 'pencil', act: () => openEditor(row, document.getElementById('ref-more')) },
    ...(row.dataset.from === 'pdf' ? [{ label: 'Open PDF', icon: 'book-open', act: () => { location.href = 'reader.html'; } }] : []),
    { sep: true },
    { label: 'Discard…', icon: 'trash', key: 'Del', act: () => openDiscard(row, document.getElementById('ref-more')) }
  ];
  rows.forEach(row => {
    row.addEventListener('click', event => {
      if (event.target.closest('button, a')) return;
      const seen = waiting();
      if (event.ctrlKey || event.metaKey) many(picked().includes(row) ? picked().filter(one => one !== row) : rows.filter(one => one === row || picked().includes(one)));
      else if (event.shiftKey) { const [a, b] = [seen.indexOf(selectedRow()), seen.indexOf(row)].sort((x, y) => x - y); many(seen.slice(a, b + 1)); }
      else showSelected(row);
    });
    row.addEventListener('contextmenu', event => { if (picked().length > 1 && picked().includes(row)) return contextMenu(event, 'These documents', manyRows, row); showSelected(row); contextMenu(event, 'This document', () => actionRows(row), row); });
    row.querySelector('.inbox-more').addEventListener('click', () => showSelected(row));
    menu(row.querySelector('.inbox-more'), 'This document', () => actionRows(row));
  });
  table.tBodies[0].addEventListener('keydown', event => {
    if (event.target.closest('button, a')) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') { event.preventDefault(); many(waiting()); return; }
    const seen = waiting(), i = seen.indexOf(selectedRow());
    const next = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: seen.length - 1 }[event.key];
    if (seen[next]) { event.preventDefault(); showSelected(seen[next]); seen[next].focus(); }
    else if (event.key === 'Enter') openAdd(selectedRow(), selectedRow());
    else if (event.key === 'Delete') openDiscard(selectedRow(), selectedRow());
  });
  const selectedRow = () => rows.find(row => row.getAttribute('aria-selected') === 'true') || rows[0];
  document.getElementById('ref-edit').addEventListener('click', event => openEditor(selectedRow(), event.currentTarget));
  document.getElementById('ref-add').addEventListener('click', event => openAdd(selectedRow(), event.currentTarget));
  menu(document.getElementById('ref-more'), 'This document', () => actionRows(selectedRow()).slice(1));
  const addReady = document.getElementById('inbox-add-ready');
  addReady.addEventListener('click', () => openAddReady(addReady));
  menu(document.getElementById('inbox-more'), 'More', () => [
    { label: 'Import references (.bib, .ris)…', icon: 'upload', act: () => { location.hash = '#imported'; } },
    { label: 'Import from Zotero…', icon: 'book-open', act: () => { location.href = 'library.html#zotero'; } },
    { label: 'Import from EndNote…', icon: 'book-open', act: () => { location.href = 'library.html#endnote'; } },
    { label: 'Import a folder of PDFs…', icon: 'folder-open', act: () => { location.href = 'folder-import.html'; } }
  ]);

  /* The groups and the search. */
  const search = document.getElementById('inbox-search');
  const buttons = [...document.querySelectorAll('.seg [data-show]')];
  function filter() {
    const query = search.value.trim().toLowerCase();
    rows.forEach(row => { row.hidden = row.dataset.state === 'discarded' || !!group && (row.dataset.group !== group || row.dataset.state !== 'waiting') || !row.textContent.toLowerCase().includes(query); });
    buttons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.show === group)));
    document.getElementById('inbox-none').hidden = rows.some(row => !row.hidden);
  }
  buttons.forEach(button => button.addEventListener('click', () => { group = button.dataset.show; filter(); updateCounts(); const first = waiting()[0]; if (first) showSelected(first); }));
  search.addEventListener('input', filter);
  document.getElementById('inbox-retry').onclick = () => { location.hash = ''; };
  const imported = document.getElementById('imported');
  imported.querySelector('button').onclick = () => { imported.hidden = true; };

  /* States: an empty list, a list the server did not answer for, and the fill control in every state it
     can be in. The fill states open the editor on the document whose DOI was read from its text and never
     resolved: that is the document a person presses Fill on. */
  const FILL_STATES = {
    '#fill': 'idle',
    '#fill-busy': 'busy',
    '#fill-done': 'done',
    '#fill-nothing': 'nothing',
    '#fill-unavailable': 'unavailable'
  };
  function showHashState() {
    showState();
    if (location.hash === '#discard' || location.hash === '#discard-excluded') {
      const row = rows.find(candidate => candidate.dataset.doc === (location.hash === '#discard' ? 'ruiz2020' : 'tanaka2014'));
      showSelected(row);
      openDiscard(row, document.getElementById('ref-more'));
      return;
    }
    if (location.hash === '#add-ready') { openAddReady(addReady); return; }
    const state = FILL_STATES[location.hash];
    const keywordState = KEYWORD_STATES.includes(location.hash);
    if (state === undefined && !keywordState) {
      if (editModal.isOpen()) editModal.close();
      return;
    }
    const row = rows.find(candidate => candidate.dataset.doc === 'smith2019');
    showSelected(row);
    fillEditor(row);
    showFill(state || 'idle', row);
    if (keywordState) showKeywordState(location.hash);
    editModal.open(document.getElementById('ed-title-in'));
  }
  /* Every state starts from the whole list, so a hash change in place never leaves a previous state's
     notice or hidden list behind. */
  function showState() {
    const hash = location.hash;
    refBody.hidden = hash === '#offline' || hash === '#empty';
    refNone.hidden = !refBody.hidden;
    scroll.hidden = false;
    discardResult.hidden = addResult.hidden = true;
    empty.hidden = true;
    imported.hidden = hash !== '#imported' && hash !== '#from-zotero';
    if (hash === '#from-zotero') imported.querySelector('.rm-notice-text').innerHTML = '<p><b>Zotero:</b> 212 entries added to this list. 2 were already here. 58 notes and marks came with them.</p><details class="lb-more"><summary>1 PDF could not be copied</summary><p>Handbook of adhesion</p></details>';
    document.querySelector('.inbox > .toolbar').hidden = hash === '#empty' || hash === '#offline';
    offline.hidden = true;
    group = hash === '#match' || hash.startsWith('#conflict') ? 'confirm' : hash === '#incomplete' ? 'incomplete' : '';
    filter();
    if (hash === '#offline') {
      scroll.hidden = true;
      offline.hidden = false;
      updateCounts({ waiting: '—' });
      if (sidepanelChip) { sidepanelChip.textContent = '—'; sidepanelChip.title = 'It cannot be read right now'; }
      return;
    }
    if (hash === '#empty') {
      rows.forEach(row => { row.hidden = true; });
      scroll.hidden = true;
      empty.hidden = false;
      updateCounts();
      return;
    }
    updateCounts();
  }
  window.addEventListener('hashchange', showHashState);
  showHashState();
  if (location.hash.startsWith('#many')) {
    many(['ruiz2020', 'smith2019', 'brandt2016'].map(doc => rows.find(row => row.dataset.doc === doc)));
    if (location.hash === '#many-add') manyRows()[0].act();
    if (location.hash === '#many-discard') manyRows()[1].act();
    if (location.hash === '#many-menu') { const at = picked()[1].getBoundingClientRect(); contextMenu(new MouseEvent('contextmenu', { clientX: at.left + 200, clientY: at.top + 12 }), 'These documents', manyRows, picked()[1]); }
    return;
  }
  const START = { '#match': 'ferreira2009', '#conflict': 'hassan2023', '#conflict-title': 'hassan2023', '#conflict-pdf': 'hassan2023', '#conflict-notes': 'hassan2023', '#imported': 'brandt2016' };
  if (location.hash === '#added') { added(rows.filter(row => row.dataset.group === 'ready' && row.dataset.state === 'waiting' && !row.dataset.excluded), 'Thesis'); updateCounts(); return; }
  if (location.hash === '#incomplete') { showSelected(waiting()[0]); return; }
  if (FILL_STATES[location.hash] === undefined && !location.hash.startsWith('#kw-') && !location.hash.startsWith('#discard')) showSelected(rows.find(row => row.dataset.doc === START[location.hash]) || rows[0]);
})();

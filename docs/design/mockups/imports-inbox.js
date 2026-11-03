/* Documents to review: the inbox of documents imported from PDFs and .bib files that no library holds yet.
   Mockup only. Sample people, times and ids, labelled as such. Nothing enters a library without the person's
   choice: the add dialog is the only way in, and it adds one document to one library.
   Hash states: #empty (nothing waits), #offline (the list cannot be read), and the DOI fill control in the
   edit dialog: #fill (a DOI is there and the control waits), #fill-busy (asking), #fill-done (what the
   record gave), #fill-nothing (no provider knows the DOI) and #fill-unavailable (no network grant).
   The keywords field in the same dialog is one text field with suggestions (keyword-suggest.js): #kw-suggest (a term
   is being typed and the suggestions are open), #kw-picked (one was chosen and a new term typed after it),
   #kw-nomatch (a typed term matches nothing and stays as typed) and #kw-unavailable (no keyword list can be read).
   Discard: #discard (the confirmation for a document of a folder import) and #discard-excluded (for a document
   excluded from a library). Open PDF opens the reader on the document's stored PDF copy; a .bib entry has none. */
(() => {
  'use strict';

  SharedUI.dockTabs();

  const table = document.getElementById('inbox-table');
  const rows = [...table.tBodies[0].rows];
  const scroll = document.querySelector('.inbox-scroll');
  const discardResult = document.getElementById('discard-result');
  const empty = document.querySelector('.inbox-empty');
  const offline = document.querySelector('.inbox-offline');
  const counts = {
    waiting: document.getElementById('count-waiting'),
    identified: document.getElementById('count-identified'),
    unidentified: document.getElementById('count-unidentified')
  };
  const sidepanelChip = document.querySelector('a.tree-row[href="imports-inbox.html"] .chip');
  const statusReview = document.getElementById('sb-review');
  const refBody = document.querySelector('.ref-scroll');
  const refNone = document.getElementById('ref-none');

  const SAMPLE_NOW = '2026-10-31 11:04';
  const LIBRARIES = { thesis: 'Thesis', 'review-2024': 'Review 2024', 'survey-2022': 'Survey 2022', 'lab-shared': 'Lab shared', 'archive-2019': 'Archive 2019' };
  /* Sample records that already belong to a library: a DOI or ISBN held there refuses a second record. */
  const HELD = {
    doi: { '10.5555/thesis.1': { library: 'Thesis', id: 'thesis:S-0001', href: 'library.html' } },
    isbn: { '9780555599999': { library: 'Review 2024', id: 'review-2024:S-0077', href: 'library.html' } }
  };

  const icon = name => '<svg class="i" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  const escape = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const waiting = () => rows.filter(row => row.dataset.state === 'waiting' && !row.hidden);

  /* The sidepanel chip and the counts follow the rows, so the page never disagrees with the list. */
  function updateCounts(override) {
    const list = waiting();
    const identified = list.filter(row => row.dataset.outcome === 'identified').length;
    const values = override || { waiting: list.length, identified, unidentified: list.length - identified };
    counts.waiting.textContent = values.waiting;
    counts.identified.textContent = values.identified;
    counts.unidentified.textContent = values.unidentified;
    if (sidepanelChip) {
      sidepanelChip.textContent = values.waiting;
      sidepanelChip.title = values.waiting === 0 ? 'No documents wait for a person to add them to a library'
        : values.waiting + ' documents wait for a person to add them to a library';
    }
    statusReview.lastChild.textContent = typeof values.waiting === 'number' ? values.waiting + ' documents to review' : 'Documents to review unavailable';
  }

  /* Reference panel (dock): the selected document, its identifiers and where it came from. */
  function showSelected(row) {
    rows.forEach(other => other.setAttribute('aria-selected', String(other === row)));
    document.getElementById('ref-kind').lastChild.textContent = row.dataset.kind;
    document.getElementById('ref-title').textContent = row.dataset.title || 'No title could be read';
    document.getElementById('ref-doi').textContent = row.dataset.doi || 'None in the file';
    document.getElementById('ref-source').textContent = row.dataset.source;
    document.getElementById('ref-imported').textContent = row.dataset.imported;
    const from = excludedFrom(row);
    document.getElementById('ref-state').lastChild.textContent = row.dataset.state === 'done' ? 'Added to a library' : from ? 'Excluded from ' + from : 'Not in a library yet';
    document.getElementById('ref-caption').textContent = from
      ? 'Excluded from ' + from + '. Adding it back to ' + from + ' restores the same reference, with its edits and keywords. Nothing adds it for you.'
      : 'Not in a library yet. Nothing adds it for you: choose a library, and it becomes one reference there.';
    const open = document.getElementById('ref-open');
    const hasPdf = row.dataset.from === 'pdf';
    if (hasPdf) { open.href = 'reader.html'; open.removeAttribute('aria-disabled'); open.title = 'Opens in the reader inside the app'; }
    else { open.removeAttribute('href'); open.setAttribute('aria-disabled', 'true'); open.title = 'Open PDF: no PDF is attached'; }
  }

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
  const KEYWORDS_UNAVAILABLE = 'Unavailable: the library’s keyword list could not be read, so there are no suggestions. Type the keywords, separated by commas.';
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
    document.getElementById('ed-note').textContent = 'Imported ' + row.dataset.imported + ' from ' + row.dataset.source + '. Fields you type are marked as typed; the file itself is not changed.';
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
      return ['', 'lock', 'Unavailable: this build has no network grant; online lookup is unavailable. The fields stay as they are.'];
    if (!doiShaped()) return ['', 'info', 'Fill is off until the DOI field holds a DOI.'];
    return undefined;
  }

  function showFill(state, row) {
    const asking = state === 'busy';
    fillLabel.textContent = asking ? 'Asking…' : 'Fill the other fields';
    fillButton.title = state === 'unavailable'
      ? 'Unavailable: this build has no network grant; online lookup is unavailable'
      : doiShaped() ? 'Ask Crossref and OpenAlex for every field this DOI knows' : 'Fill is off until the DOI field holds a DOI';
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
          '</b>, as <code>' + escape(hit.id) + '</code>. The same work would be kept twice, so this document is refused here.</p>' +
          '<div class="refusal-actions"><a class="btn btn-sm" href="' + hit.href + '">Open ' + escape(hit.id) + '</a>' +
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
    setResult(active, 'Metadata saved by you · ' + SAMPLE_NOW + '. Typed fields stay marked as typed.');
    editModal.close();
  });
  document.getElementById('ed-cancel').addEventListener('click', editModal.close);

  /* Add to a library: a person's choice, one document, one library. */
  const addDialog = document.getElementById('add-lib');
  const addScrim = document.getElementById('al-scrim');
  const addButton = document.getElementById('al-add');
  let addTarget = null;
  let nextId = 218;

  const addModal = SharedUI.modal({
    root: addDialog, layers: [addDialog, addScrim], initial: null,
    onClose: () => { addButton.disabled = true; }
  });

  addDialog.querySelector('.dialog-close').addEventListener('click', addModal.close);

  function openAdd(row, from) {
    addTarget = row;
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
    const id = picked.value + ':S-0' + nextId++;
    setResult(addTarget, 'Added to ' + LIBRARIES[picked.value] + ' as ' + id + '. Recorded by you · ' + SAMPLE_NOW + '.', true);
    addTarget.dataset.state = 'done';
    addModal.close();
    updateCounts();
    if (addTarget === document.querySelector('tr[aria-selected="true"]')) showSelected(addTarget);
  });

  function setResult(row, text, done) {
    const result = row.querySelector('.inbox-result');
    result.hidden = false;
    result.innerHTML = icon(done ? 'check-circle' : 'check') + '<span>' + escape(text) + '</span>';
    if (done) {
      row.querySelector('.inbox-actions').querySelectorAll('button').forEach(button => { if (!button.disabled) button.hidden = true; });
    }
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

  /* Wiring: rows select, the row buttons open the two dialogs, the dock repeats them for the selected document. */
  rows.forEach(row => {
    row.addEventListener('click', event => {
      if (event.target.closest('button, a')) return;
      showSelected(row);
    });
    row.querySelector('.inbox-edit').addEventListener('click', event => { showSelected(row); openEditor(row, event.currentTarget); });
    row.querySelector('.inbox-add').addEventListener('click', event => { showSelected(row); openAdd(row, event.currentTarget); });
    row.querySelector('.inbox-discard').addEventListener('click', event => { showSelected(row); openDiscard(row, event.currentTarget); });
  });
  const selectedRow = () => rows.find(row => row.getAttribute('aria-selected') === 'true') || rows[0];
  document.getElementById('ref-edit').addEventListener('click', event => openEditor(selectedRow(), event.currentTarget));
  document.getElementById('ref-add').addEventListener('click', event => openAdd(selectedRow(), event.currentTarget));
  document.getElementById('ref-discard').addEventListener('click', event => openDiscard(selectedRow(), event.currentTarget));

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
      openDiscard(row, document.getElementById('ref-discard'));
      return;
    }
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
    discardResult.hidden = true;
    empty.hidden = true;
    offline.hidden = true;
    if (hash !== '#empty') rows.forEach(row => { row.hidden = false; });
    if (hash === '#offline') {
      scroll.hidden = true;
      offline.hidden = false;
      updateCounts({ waiting: '—', identified: '—', unidentified: '—' });
      if (sidepanelChip) { sidepanelChip.textContent = '—'; sidepanelChip.title = 'Unavailable: the workbench server did not answer'; }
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
  if (FILL_STATES[location.hash] === undefined) showSelected(rows[0]);
})();

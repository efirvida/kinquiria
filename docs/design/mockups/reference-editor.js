/* Reference editor for a reference that is already in a library (ADR-0057, owner request L129). One component for
   the Library dock (library.html) and the reference modal (reference-modal.js: Keywords, Taxonomy, Vocabulary map).
   Mockup only: sample values, labelled as such. The dialog uses the markup and classes of the inbox editor
   (imports-inbox.html #edit-ref) so the two look the same, but it is its own component: an accepted reference has no
   DOI fill, a field is cleared explicitly, and keywords can only be added.
     ReferenceEditor.mount({ before })     writes the dialog into <body> once. Returns { open(button) }.
     ReferenceEditor.mount({ layout:'inline', kind, scroll, foot })
                                           the same editor drawn INLINE in the reader's dock (reader.html, owner request L136):
                                           one column, no scrim, the PDF stays beside it so text can be copied from it. `kind` is
                                           'accepted' (a reference of the library) or 'waiting' (a document of Documents to review:
                                           no Clear, a DOI fill, marks From the file). Next to Title, Authors, Year, Venue, DOI, Abstract
                                           and Keywords a 'Use the selected text as <field>' button puts the PDF's selection there.
     ReferenceEditor.bind(button)          makes button open the editor; in the read-only state (hash #edit-readonly) the
                                           button is disabled and says why in words, under it.
   Hash states (library.html): #edit (the dialog is open), #edit-typed (fields typed earlier are marked Typed by you),
   #edit-duplicate (a DOI that another reference holds was typed and Save was pressed), #edit-keyword-held (a keyword the
   library already holds was typed and Save was pressed), #edit-readonly (the library is read-only: no editing).
   The reader adds #edit-selection (inline editor open while a passage of the PDF is selected: Use selection is enabled) and,
   for a waiting document, #inbox-document-edit (reader.html draws the document's Reference tab under #inbox-document).
   Needs shared-ui.js. Loads vocabulary-fixture.js and keyword-suggest.js itself when the page does not. */
(() => {
  'use strict';

  const icon = (name, cls) => '<svg class="i' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const READ_ONLY = 'Read-only library: nothing can be edited here';
  const NOW = '2026-11-02';

  /* The reference of library.html's Reference panel. `doi` was typed earlier (the panel marks it so). */
  const SAMPLE = {
    title: 'A stiffness-degradation model for glass-fibre adhesive joints under spectrum loading',
    authors: 'C. Okonkwo; M. Selvaggi; J. Reuter; P. Raman; H. Aalto',
    year: '2019', venue: 'Composite Structures', doi: '10.1016/j.compstruct.2019.04.071', issn: '', isbn: '', url: '',
    abstract: 'Glass-fibre adhesive joints in wind-turbine blades see variable-amplitude loading that constant-amplitude S–N data do not capture. We propose a stiffness-degradation model in which the joint compliance grows with a damage variable driven by the load-block spectrum, and calibrate it on 54 single-lap coupons tested under three spectrum shapes. Predicted residual stiffness agrees with measurement within 8 % up to 70 % of the fatigue life, and the model reduces the scatter of life predictions compared with linear damage accumulation. We discuss the limits of the calibration for thicker bond lines and for environmental conditioning.',
    volume: '218', pages: '14–27', publisher: '', type: 'Journal article'
  };
  const DECLARED = ['fatigue', 'adhesive joints', 'stiffness degradation', 'spectrum loading', 'glass fibre'];
  const TYPED_AT_OPEN = ['doi'];
  /* Fields that can be read from the source: all but the title (a reference keeps its title) and the keywords (they stay). */
  const CLEARABLE = ['authors', 'year', 'venue', 'doi', 'issn', 'isbn', 'url', 'abstract', 'volume', 'pages', 'publisher', 'type'];
  const FIELDS = ['title', 'authors', 'year', 'venue', 'doi', 'issn', 'isbn', 'url', 'abstract', 'keywords', 'volume', 'pages', 'publisher', 'type'];
  /* A DOI or ISBN another reference of the path holds refuses a second one. */
  const HELD = {
    doi: { '10.5555/thesis.1': { library: 'Thesis', id: 'thesis:S-0001', href: 'library.html' } },
    isbn: { '9780555599999': { library: 'Review 2024', id: 'review-2024:S-0077', href: 'library.html' } }
  };

  /* The fields the PDF's selection can fill (the title is read from the first page, the abstract from the front matter...). */
  const USE_FIELDS = ['title', 'authors', 'year', 'venue', 'doi', 'abstract', 'keywords'];
  const APPENDS = ['abstract', 'keywords'];
  let layout = 'dialog';
  const useButton = (name, label) => '<button class="btn btn-ghost btn-icon btn-sm ed-use" type="button" data-use="' + name + '" aria-label="Use the selected text as ' + label + '" title="Select text in the PDF first" disabled aria-disabled="true">' + icon('corner-down') + '</button>';
  const row = (name, label, control, extra) => {
    const head = '<label class="field-label" for="ed-' + name + '-in">' + label + '</label>';
    const inline = layout === 'inline';
    return '<div class="ed-row' + (name === 'abstract' ? ' ed-row-wide' : '') + '">'
      + (inline && USE_FIELDS.includes(name) ? '<div class="ed-label-line">' + head + useButton(name, label) + '</div>' : head)
      + control + '<span class="ed-prov" data-prov="' + name + '"></span>' + (extra || '') + '</div>';
  };
  const input = (name, cls) => '<input class="input' + (cls ? ' ' + cls : '') + '" id="ed-' + name + '-in" name="' + name + '" autocomplete="off">';
  /* A document waiting in Documents to review, opened in the reader (reader.html #inbox-document). `typed` is empty; what the file
     gave is marked From the file, and the DOI fill (as in imports-inbox.html #edit-ref) lays a record over the empty fields. */
  const WAITING = {
    title: 'A stiffness-degradation model for glass-fibre adhesive joints under spectrum loading',
    authors: '', year: '2019', venue: '', doi: '', issn: '', isbn: '', url: '', abstract: '', volume: '', pages: '', publisher: '', type: 'Journal article'
  };
  const WAITING_NOTE = 'Imported 2026-11-01 from okonkwo-2019.pdf. Fields you type are marked as typed; the file itself is not changed.';
  const DOI_SHAPE = /^10\.\d{4,9}\/\S+$/;
  /* What the providers hold for the accepted reference's DOI: the year differs from the one read (the issue year, not the online-first one). */
  const ACCEPTED_RECORD = { year: '2020', issn: '0263-8223', publisher: 'Elsevier' };
  const FILL_RECORD = { authors: 'C. Okonkwo; M. Selvaggi; J. Reuter; P. Raman; H. Aalto', venue: 'Composite Structures', volume: '218', pages: '14–27', publisher: 'Elsevier' };

  function markup(kind) {
    const inline = layout === 'inline', accepted = kind === 'accepted';
    const keywordsRow = row('keywords', 'Keywords', '<div class="ed-control">' + (accepted ? '<ul class="keywords ed-held" id="ed-keywords-held" aria-label="Keywords the reference has"></ul>' : '')
      + '<div class="menu-anchor"><input class="input" id="ed-keywords-in" name="keywords" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="ed-keywords-list" autocomplete="off" aria-describedby="ed-keywords-hint">'
      + '<div class="menu" id="ed-keywords-menu" style="left:0;right:0" hidden><div id="ed-keywords-list" role="listbox" aria-label="Keywords in the library"></div><p class="menu-note" id="ed-keywords-more" hidden></p></div></div>'
      + '<p class="meta ed-hint" id="ed-keywords-hint">' + (accepted ? 'Keywords can be added here, including ones other references already have; the ones the source declares stay. Separate new ones with commas or semicolons.' : 'Separate them with commas or semicolons. The library’s keywords are suggested as you type; a new one stays as typed.') + '</p></div>');
    /* The DOI line has the fill button in both editors, always drawn: a record can change after it was read, so asking again is
       how a complete reference is brought up to date. It is off only while the DOI field does not hold a DOI. */
    const doiRow = row('doi', 'DOI', '<div class="ed-doi-line">' + input('doi', 'mono').replace('autocomplete="off"', 'autocomplete="off" aria-describedby="ed-fill-msg"')
        + '<button class="btn btn-sm ed-fill" type="button" id="ed-fill" aria-describedby="ed-fill-msg" title="Fill is off until the DOI field holds a DOI" disabled>' + icon(accepted ? 'refresh' : 'download') + '<span id="ed-fill-label">' + (accepted ? 'Refresh from the DOI' : 'Fill the other fields') + '</span></button></div>',
        '<p class="ed-msg" id="ed-fill-msg" role="status"></p>');
    const fields = '<div class="notice is-error" id="ed-refusal" role="alert" hidden></div>'
      + '<div class="ed-grid">'
      + row('title', 'Title', input('title'))
      + row('authors', 'Authors', input('authors'))
      + row('year', 'Year', input('year', 'ed-short').replace('autocomplete', 'inputmode="numeric" autocomplete'))
      + row('venue', 'Venue', input('venue'))
      + doiRow
      + row('issn', 'ISSN', input('issn', 'mono'))
      + row('isbn', 'ISBN', input('isbn', 'mono'))
      + row('url', 'URL', input('url', 'mono'))
      + row('abstract', 'Abstract', '<textarea class="textarea" id="ed-abstract-in" name="abstract" rows="3"></textarea>')
      + keywordsRow
      + row('volume', 'Volume', input('volume', 'ed-short'))
      + row('pages', 'Pages', input('pages', 'ed-short'))
      + row('publisher', 'Publisher', input('publisher'))
      + row('type', 'Type', '<select class="select" id="ed-type-in" name="type"><option>Journal article</option><option>Book</option><option>Book chapter</option><option>Preprint</option><option>Conference paper</option><option>Report</option><option>Unknown</option></select>')
      + '</div>';
    const note = accepted ? 'What you change here is your own assertion, laid over what was read from the file and the records. The original stays in the history; nothing is overwritten.' : WAITING_NOTE;
    if (inline)
      return '<section class="edit-ref is-inline' + (accepted ? ' is-accepted' : '') + '" id="edit-inline">'
        + '<div class="ed-head"><h3 class="ref-label" id="ed-title">Edit metadata</h3><p class="dialog-note" id="ed-note">' + note + '</p></div>'
        + '<form id="ed-form" novalidate>' + fields + '</form></section>';
    return '<div class="scrim" id="ed-scrim" hidden></div>'
      + '<div class="dialog is-modal edit-ref is-accepted" id="edit-ref" role="dialog" aria-modal="true" aria-labelledby="ed-title" aria-describedby="ed-note" hidden>'
      + '<button class="btn btn-ghost btn-icon btn-sm dialog-close" type="button" aria-label="Close" title="Close">' + icon('x') + '</button>'
      + '<div class="dialog-head">' + icon('pencil', 'i-lg') + '<div><h2 class="dialog-title" id="ed-title">Edit metadata</h2>'
      + '<p class="dialog-note" id="ed-note">' + note + '</p></div></div>'
      + '<form id="ed-form" novalidate>' + fields
      + '<div class="dialog-actions"><button class="btn" type="button" id="ed-cancel">Cancel</button><button class="btn btn-primary" type="submit" id="ed-save">Save</button></div>'
      + '</form></div>';
  }

  /* A page that does not load library.css (Keywords, Taxonomy) takes the editor's rules from it, from the marker on. */
  async function ensureStyles() {
    if (document.querySelector('style[data-reference-editor]') || document.querySelector('link[href^="library.css"]')) return;
    const css = await (await fetch('library.css')).text();
    const at = css.indexOf('/* reference-editor.js:');
    const style = document.createElement('style');
    style.dataset.referenceEditor = '';
    style.textContent = at < 0 ? '' : css.slice(at);
    document.head.append(style);
  }
  const load = src => new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src; script.onload = resolve; script.onerror = reject;
    document.head.append(script);
  });
  async function ensureScripts() {
    if (!window.VocabularyFixture) await load('vocabulary-fixture.js');
    if (!window.KeywordSuggest) await load('keyword-suggest.js');
  }

  let mounted;
  const states = {
    accepted: () => ({ values: { ...SAMPLE }, typed: new Set(TYPED_AT_OPEN), keywords: [...DECLARED], filled: {} }),
    waiting: () => ({ values: { ...WAITING }, typed: new Set(), keywords: [], filled: {} })
  };
  let state = states.accepted();
  /* The passage of the PDF the person selected last. A caret in a field keeps it (so one passage can fill several fields);
     a click on the PDF with nothing selected forgets it. */
  let picked = '';
  const clean = text => text.replace(/\s+/g, ' ').trim();
  const inPdf = node => !!(node && (node.nodeType === 1 ? node : node.parentElement) && (node.nodeType === 1 ? node : node.parentElement).closest('.rd-page'));

  function mount({ before = null, layout: want = 'dialog', kind = 'accepted', scroll = null, foot = null, views = [] } = {}) {
    if (mounted) return mounted;
    layout = want;
    state = states[kind]();
    const inline = layout === 'inline', accepted = kind === 'accepted';
    if (inline) scroll.innerHTML = markup(kind);
    else {
      const holder = new DOMParser().parseFromString(markup(kind), 'text/html').body;
      while (holder.firstChild) document.body.insertBefore(holder.firstChild, before);
    }
    const dialog = document.getElementById(inline ? 'edit-inline' : 'edit-ref'), scrim = document.getElementById('ed-scrim');
    const form = document.getElementById('ed-form'), refusal = document.getElementById('ed-refusal');
    const control = name => document.getElementById('ed-' + name + '-in');
    const cancel = inline ? foot.querySelector('#ed-cancel') : document.getElementById('ed-cancel');
    let initial = {}, cleared = new Set(), suggest = null, opener = null;
    /* Fields a refresh changed and the person has not decided on yet: name -> the value it had. */
    const pending = new Map();

    const resetRefusal = () => { refusal.hidden = true; refusal.innerHTML = ''; };
    const modal = inline ? null : SharedUI.modal({ root: dialog, layers: [dialog, scrim], initial: null, onClose: resetRefusal });
    const close = () => {
      if (!inline) return modal.close();
      resetRefusal();
      scroll.hidden = true; foot.hidden = true;
      views.forEach(view => { view.hidden = false; });
      if (opener) opener.focus();
    };
    const isOpen = () => (inline ? !scroll.hidden : modal.isOpen());
    if (!inline) dialog.querySelector('.dialog-close').addEventListener('click', modal.close);
    cancel.addEventListener('click', close);
    if (inline) foot.querySelector('#ed-save').addEventListener('click', () => form.requestSubmit());

    const label = name => dialog.querySelector('label[for="ed-' + name + '-in"]').textContent;
    const typedChip = '<span class="chip typed-chip">' + icon('pencil') + 'Typed by you</span>';
    /* The mark of a field: what the person typed, what was read, or that nothing was. A cleared field says so. */
    function paint(name) {
      const slot = dialog.querySelector('[data-prov="' + name + '"]');
      const value = name === 'keywords' ? control('keywords').value.trim() : control(name).value;
      let html;
      if (!accepted) {
        if (name === 'keywords') html = value ? typedChip : '<span class="meta">Not read</span>';
        else if (state.filled[name] !== undefined && value === state.filled[name]) html = '<span class="chip">' + icon('file-text') + 'From the record found</span>';
        else if (value !== initial[name] || state.typed.has(name)) html = typedChip;
        else if (initial[name] && !(name === 'type' && initial[name] === 'Unknown')) html = '<span class="chip">' + icon('file-text') + 'From the file</span>';
        else html = '<span class="meta">Not read</span>';
        slot.innerHTML = html;
        return;
      }
      if (cleared.has(name)) html = '<span class="chip">' + icon('x') + 'Cleared when you save</span>';
      else if (pending.has(name)) {
        const was = pending.get(name);
        html = '<span class="chip is-pending">' + icon('refresh') + 'Update proposed</span>'
          + '<span class="meta ed-was">' + (was === '' ? 'Was empty' : 'Was: ' + esc(was)) + '</span>'
          + '<button class="btn btn-sm" type="button" data-accept="' + name + '" aria-label="Accept the new ' + esc(label(name)) + '">Accept</button>'
          + '<button class="btn btn-ghost btn-sm" type="button" data-reject="' + name + '" aria-label="Keep the previous ' + esc(label(name)) + '">Keep previous</button>';
        slot.innerHTML = html;
        return;
      }
      else if (state.filled[name] !== undefined && value === state.filled[name]) html = '<span class="chip">' + icon('file-text') + 'From the record found</span>';
      else if (name === 'keywords') html = value ? typedChip : '<span class="chip">' + icon('file-text') + 'From the record</span>';
      else if (value !== initial[name]) html = value === '' ? '<span class="meta">Not changed: use Clear to remove it</span>' : typedChip;
      else if (state.typed.has(name)) html = typedChip;
      else if (initial[name]) html = '<span class="chip">' + icon('file-text') + 'From the record</span>';
      else html = '<span class="meta">Not read</span>';
      if (CLEARABLE.includes(name) && (initial[name] || cleared.has(name)))
        html += cleared.has(name)
          ? '<button class="btn btn-ghost btn-sm ed-clear" type="button" data-clear="' + name + '" aria-label="Keep ' + esc(label(name)) + '">Keep</button>'
          : '<button class="btn btn-ghost btn-sm ed-clear" type="button" data-clear="' + name + '" aria-label="Clear ' + esc(label(name)) + '">Clear</button>';
      slot.innerHTML = html;
    }

    /* Use selection: the PDF's passage into a field. Replaces a single-value field; adds to the abstract and to the keywords. */
    function refreshUse() {
      dialog.querySelectorAll('[data-use]').forEach(button => {
        const name = button.dataset.use;
        button.disabled = picked === '' || (accepted && cleared.has(name));
        button.setAttribute('aria-disabled', String(button.disabled));
        button.title = picked === '' ? 'Select text in the PDF first' : (APPENDS.includes(name) ? 'Add the selected text to ' : 'Put the selected text in ') + label(name);
      });
    }
    function use(name) {
      if (!picked) return;
      const field = control(name), value = field.value.trim();
      field.value = !APPENDS.includes(name) || value === '' ? picked : value + (name === 'keywords' ? ', ' : ' ') + picked;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (inline) {
      document.addEventListener('selectionchange', () => {
        const selection = getSelection();
        if (selection && !selection.isCollapsed && inPdf(selection.anchorNode)) picked = clean(selection.toString());
        else if (selection && selection.isCollapsed && inPdf(selection.anchorNode)) picked = '';
        refreshUse();
      });
      dialog.addEventListener('mousedown', event => { if (event.target.closest('[data-use]')) event.preventDefault(); });
    }

    dialog.addEventListener('click', event => {
      const useButton = event.target.closest('[data-use]');
      if (useButton) return use(useButton.dataset.use);
      const accept = event.target.closest('[data-accept]'), reject = event.target.closest('[data-reject]');
      if (accept || reject) {
        const name = (accept || reject).dataset[accept ? 'accept' : 'reject'];
        if (reject) { control(name).value = pending.get(name); delete state.filled[name]; }
        pending.delete(name);
        paint(name); gate(); fillNote('decided');
        return;
      }
      const button = event.target.closest('[data-clear]');
      if (!button) return;
      const name = button.dataset.clear;
      if (cleared.has(name)) { cleared.delete(name); control(name).disabled = false; control(name).value = initial[name]; }
      else { cleared.add(name); control(name).value = ''; control(name).disabled = true; }
      paint(name);
      refreshUse();
    });
    form.addEventListener('input', event => {
      if (!FIELDS.includes(event.target.name)) return;
      paint(event.target.name);
      if (event.target.name === 'doi') fillNote('idle');
    });
    form.addEventListener('change', event => { if (event.target.name === 'type') paint('type'); });

    /* The DOI fill of a waiting document (imports-inbox.html): a record's values go into the fields that are still empty. */
    const fillButton = document.getElementById('ed-fill'), fillMessage = document.getElementById('ed-fill-msg');
    function fillNote(which) {
      const doi = control('doi').value.trim();
      const shaped = DOI_SHAPE.test(doi);
      fillButton.disabled = !shaped || which === 'busy';
      fillButton.title = shaped ? (accepted ? 'Ask Crossref, OpenAlex and doi.org again; the fields you typed stay' : 'Ask Crossref, OpenAlex and doi.org for every field this DOI knows') : 'Fill is off until the DOI field holds a DOI';
      const waiting = pending.size;
      const note = accepted && waiting > 0 ? ['is-warn', 'refresh', waiting + (waiting === 1 ? ' field was' : ' fields were') + ' updated from the record for DOI <code>' + esc(doi) + '</code>. Accept each change or keep the previous value; Save is off until every one is decided. <button class="btn btn-ghost btn-sm" type="button" data-accept-all>Accept all</button><button class="btn btn-ghost btn-sm" type="button" data-reject-all>Keep all previous</button>']
        : which === 'done' && accepted ? ['is-ok', 'check-circle', 'Crossref answered for DOI <code>' + esc(doi) + '</code>. Nothing differs from what the reference already holds.']
        : which === 'decided' ? ['is-ok', 'check-circle', 'Every update is decided. Nothing is saved until you press Save.']
        : which === 'done' ? ['is-ok', 'check-circle', 'Crossref answered for DOI <code>' + esc(doi) + '</code>. Every field it knows is marked From the record found' + (accepted ? ', except the ones you typed' : '') + '; the ones it does not know were left as they were. Nothing is saved until you press Save.']
        : !shaped ? ['', 'info', 'Fill is off until the DOI field holds a DOI.'] : null;
      fillMessage.hidden = !note;
      fillMessage.className = note && note[0] ? 'ed-msg ' + note[0] : 'ed-msg';
      fillMessage.innerHTML = note ? icon(note[1]) + '<span>' + note[2] + '</span>' : '';
    }
    /* Save waits while an update is undecided. */
    function gate() {
      const save = document.getElementById('ed-save');
      save.disabled = pending.size > 0;
      save.title = pending.size > 0 ? 'Accept or keep the previous value of each updated field first' : '';
    }
    fillButton.addEventListener('click', () => {
      pending.clear();
      Object.entries(accepted ? ACCEPTED_RECORD : FILL_RECORD).forEach(([name, value]) => {
        const current = control(name).value;
        const typedNow = accepted ? (state.typed.has(name) || (current !== initial[name] && current !== state.filled[name])) : (current !== '' && current !== state.filled[name]);
        if (typedNow || cleared.has(name)) return;
        if (accepted && current !== value) pending.set(name, current);
        control(name).value = value; state.filled[name] = value; paint(name);
      });
      gate();
      fillNote('done');
    });
    fillMessage.addEventListener('click', event => {
      const all = event.target.closest('[data-accept-all], [data-reject-all]');
      if (!all) return;
      [...pending.keys()].forEach(name => dialog.querySelector('[data-' + (all.hasAttribute('data-accept-all') ? 'accept' : 'reject') + '="' + name + '"]').click());
    });

    function fill() {
      cleared = new Set();
      pending.clear();
      gate();
      resetRefusal();
      FIELDS.forEach(name => {
        if (name === 'keywords') return;
        initial[name] = state.values[name];
        control(name).disabled = false;
        control(name).value = state.values[name] || (name === 'type' ? 'Unknown' : '');
      });
      if (accepted) document.getElementById('ed-keywords-held').innerHTML = state.keywords.map(word => '<li><span class="chip">' + esc(word) + '</span></li>').join('');
      control('keywords').value = '';
      FIELDS.forEach(paint);
      fillNote('idle');
      refreshUse();
      if (suggest) suggest.set({ items: items(), unavailable: false });
    }
    const items = () => VocabularyFixture.entries().map(entry => ({ form: entry.name, count: entry.count, term: entry.kind === 'term', variants: entry.kind === 'term' ? entry.term.variants : [] }));

    function refuse(html) {
      refusal.hidden = false;
      refusal.innerHTML = icon('x-circle') + '<div>' + html + '</div>';
    }
    const normal = (name, value) => name === 'doi' ? value.trim().toLowerCase() : value.replace(/[\s-]/g, '');
    form.addEventListener('submit', event => {
      event.preventDefault();
      for (const name of ['doi', 'isbn']) {
        const typed = control(name).value;
        const hit = !cleared.has(name) && typed !== initial[name] && HELD[name][normal(name, typed)];
        if (!hit) continue;
        refuse('<p><b>Not saved.</b> ' + name.toUpperCase() + ' <code>' + esc(typed.trim()) + '</code> already belongs to <b>' + esc(hit.library) + '</b>, as <code>' + esc(hit.id) +
          '</code>. The same work would be kept twice, so ' + (accepted ? 'this edit is refused. Nothing was saved.' : 'this document is refused here.') + '</p><div class="refusal-actions"><a class="btn btn-sm" href="' + hit.href + '">Open ' + esc(hit.id) + '</a>'
          + (accepted ? '' : '<button class="btn btn-sm" type="button" id="ed-discard">Discard this document</button>') + '</div>');
        control(name).focus();
        return;
      }
      const words = control('keywords').value.split(/[,;]/).map(word => word.trim()).filter(Boolean);
      const held = accepted && words.find(word => VocabularyFixture.entry(word) && !state.keywords.some(own => own.toLowerCase() === word.toLowerCase()));
      if (held) {
        refuse('<p><b>Not saved.</b> The keyword <code>' + esc(held) + '</code> is already held by the library. A keyword is a declared label and cannot be attached to a second reference from here. Nothing was saved, not even the other changes.</p>');
        control('keywords').focus();
        return;
      }
      FIELDS.forEach(name => {
        if (name === 'keywords') return;
        if (cleared.has(name)) { state.values[name] = ''; state.typed.add(name); return; }
        const value = control(name).value;
        if (value === '' ) return;
        if (value !== initial[name]) { state.values[name] = value; state.typed.add(name); }
      });
      words.forEach(word => { if (!state.keywords.includes(word)) state.keywords.push(word); });
      if (words.length) state.typed.add('keywords');
      show();
      close();
    });

    /* The dock repeats the new values: the title, the venue, the year line and the DOI. */
    function show() {
      const set = (selector, text) => { const node = document.querySelector(selector); if (node && text !== undefined) node.textContent = text; };
      set('#ref-title', state.values.title);
      if (!inline) return;
      set('#ref-venue', state.values.venue || 'Not read');
      set('#ref-year', [state.values.year, state.values.volume && 'Vol. ' + state.values.volume, state.values.pages && 'pp. ' + state.values.pages].filter(Boolean).join(' · '));
      set('#ref-doi', state.values.doi || 'None in the file');
      const caption = document.getElementById('ref-typed-note');
      if (caption && state.typed.size) { caption.hidden = false; caption.textContent = 'Typed by you on ' + NOW + '. Nothing was looked up.'; }
    }

    async function open(from, hash) {
      await ensureStyles();
      await ensureScripts();
      if (!suggest) {
        suggest = KeywordSuggest.mount(control('keywords'), { items: items(), menu: document.getElementById('ed-keywords-menu'), list: document.getElementById('ed-keywords-list'), more: document.getElementById('ed-keywords-more') });
      }
      if (hash === '#edit-typed') ['title', 'volume', 'pages'].forEach(name => state.typed.add(name));
      opener = from;
      fill();
      if (inline) {
        views.forEach(view => { view.hidden = true; });
        scroll.hidden = false; foot.hidden = false; scroll.scrollTop = 0;
        const head = document.getElementById('ed-title');
        head.tabIndex = -1; head.focus({ preventScroll: true });
        if (hash === '#edit-selection') {
          const passage = document.querySelector('.rd-page .rd-col p, .rd-page p');
          if (passage) { const range = document.createRange(); range.selectNodeContents(passage); getSelection().removeAllRanges(); getSelection().addRange(range); }
        }
      }
      if (hash === '#edit-duplicate') { control('doi').value = '10.5555/thesis.1'; paint('doi'); form.requestSubmit(); }
      if (hash === '#edit-keyword-held') { control('keywords').value = 'cohesive zone model'; paint('keywords'); form.requestSubmit(); }
      if (!inline) modal.open(control('title'), from);
    }

    mounted = { open, close, isOpen };
    return mounted;
  }

  /* A button that opens the editor. A read-only library draws it disabled, with the reason beside it in words. */
  let options = {};
  function bind(button, how) {
    options = how || {};
    const readOnly = location.hash === '#edit-readonly';
    if (readOnly) {
      const note = document.createElement('p');
      note.className = 'meta edit-note';
      note.id = 'edit-readonly-' + (document.querySelectorAll('.edit-note').length + 1);
      note.textContent = READ_ONLY;
      button.parentElement.append(note);
      button.disabled = true;
      button.setAttribute('aria-disabled', 'true');
      button.setAttribute('aria-describedby', note.id);
      button.title = READ_ONLY;
      return;
    }
    button.addEventListener('click', () => mount(options).open(button));
  }

  /* The hash states open the editor on the page that has the dock. */
  function fromHash() {
    const hash = location.hash;
    if (!['#edit', '#edit-typed', '#edit-duplicate', '#edit-keyword-held', '#edit-selection', '#inbox-document-edit'].includes(hash)) return;
    const button = document.getElementById('ref-edit');
    if (button) mount(options).open(button, hash);
  }
  window.addEventListener('hashchange', () => { if (mounted && mounted.isOpen()) mounted.close(); fromHash(); });
  window.addEventListener('DOMContentLoaded', fromHash);

  window.ReferenceEditor = { mount, bind, READ_ONLY };
})();

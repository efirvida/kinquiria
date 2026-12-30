/* Keyword panel: the Details of ONE keyword or preferred term (Keywords, Taxonomy when a keyword of a theme is clicked,
   and the vocabulary map). One component: markup, content and actions. It reads the sample vocabulary (vocabulary-fixture.js)
   and uses the TermEditor and the ReferenceModal.
   Needs shared-ui.js, vocabulary-ui.js, term-editor.js, vocabulary-fixture.js, reference-modal.js. Styles: vocabulary.css (.kt-*).
     KeywordDock.mount(host, { onChange, referenceBefore, page, extra, readOnly })
         host              the element that receives the panel (see vocabulary.css #kd-single).
         onChange({kind})  after the project selection ('project') or a preferred term ('term') changed, so the page redraws.
         referenceBefore   where the reference modal is written in <body> (see reference-modal.js).
         page              'keywords' | 'taxonomy' | 'map': the … menu leaves out the link to the page it is on.
         extra(row)        optional: folded sections of the page itself, put first (the map: Appears together with).
         readOnly()        optional: the reason in words when the library cannot be changed.
       returns { show(rowOrName), refresh(), current() }   show() paints a row of VocabularyFixture.entries(), or finds it by name;
                                                   refresh() paints the current one again after a change.
     KeywordDock.documentList({ list, more, reference, cite })
                                                  the list of references shared by this panel and the map's Connection panel:
                                                  five rows, then "Show all N" / "Show fewer"; a title opens the reference modal.
                                                  list/more are the <ul> and the toggle button; cite writes the citation before the title.
                                                  returns { show(items, key) }   items [{cite, title}]; key resets the list when it changes.
     KeywordDock.editTerm(rows, onChange)         the preferred term editor for the given rows ([] for a new term),
                                                  shared with the page's own New preferred term and Make a preferred term. */
(() => {
  const fixture = () => window.VocabularyFixture;
  const {icon, esc, plural, fold, origin, say, menu} = window.VocabularyUI;

  function documentList({ list, more, reference, cite = false }) {
    let all = false, current;
    function show(items, key) {
      if (current !== key) { all = false; current = key; }
      const rows = all ? items : items.slice(0, 5);
      list.innerHTML = rows.map(item => '<li>' + (cite ? '<span class="kt-cite">' + esc(item.cite) + '</span>' : '') + '<button class="kt-doc" type="button" aria-haspopup="dialog">' + esc(item.title) + '</button></li>').join('');
      more.hidden = items.length <= 5;
      more.setAttribute('aria-expanded', String(all));
      more.querySelector('span').textContent = all ? 'Show fewer' : 'Show all ' + items.length;
      more.onclick = () => { all = !all; show(items, key); if (!all) more.focus(); };
      list.querySelectorAll('.kt-doc').forEach(button => button.onclick = () => reference.open(button));
    }
    return { show };
  }

  function editTerm(rows, onChange) {
    const {keywords, terms, termOf} = fixture();
    const editing = rows.find(row => row.kind === 'term')?.term;
    TermEditor.open({
      title: editing ? 'Edit preferred term' : 'New preferred term',
      name: editing?.name || '',
      chosen: [...(editing?.variants || []), ...rows.flatMap(row => row.members.map(m => m.form))],
      keywords, editing: editing?.name,
      ownerOf: form => termOf(form)?.name,
      onSave: ({ name, variants }) => {
        if (editing) { editing.name = name; editing.variants = variants; }
        else terms.push({name, variants, history: [['2026-12-23', 'Preferred term created from ' + variants.length + ' keywords']]});
        onChange({kind: 'term'});
      },
    });
  }

  /* Notes tagged with a keyword (P25), by the name shown. */
  const NOTES = { 'FEM': ['Mesh size and the peel stress at the taper', 'Which solver we use and why'], 'cohesive zone model': ['Cohesive-zone calibration'], 'variable amplitude loading': ['Spectrum loading hypotheses'] };

  function mount(host, { onChange = () => {}, referenceBefore, page = 'keywords', extra, readOnly = () => '' } = {}) {
    const reference = ReferenceModal.mount({ before: referenceBefore });
    let row;

    function show(target) {
      const {project, cited, titleAt} = fixture();
      row = typeof target === 'string' ? fixture().entry(target) : target;
      if (!row) return;
      const isTerm = row.kind === 'term', locked = readOnly(), name = esc(row.name);
      const inProj = project.has(row.name), cites = cited[row.name] || [], notes = NOTES[row.name] || [];
      const history = isTerm ? row.term.history : row.manual ? [['2026-10-20', 'Added by you']] : [['2026-08-14', 'Found in a reference on import']];
      /* What Discover sends for it: its name and, for a preferred term, its variants, each word once. */
      const words = [row.name, ...(isTerm ? row.members.map(m => m.form) : [])].filter((w, i, all) => all.findIndex(o => o.toLowerCase() === w.toLowerCase()) === i);
      const item = (id, name, label) => '<button class="menu-item" type="button" role="menuitem" id="' + id + '">' + icon(name, id === 'kd-ask' ? 'i ico-agent' : 'i') + label + '</button>';
      const link = (href, name, label) => '<a class="menu-item" role="menuitem" href="' + href + '">' + icon(name) + label + '</a>';
      const list = isTerm
        ? row.members.map(m => '<li><span class="kt-li-main"><span class="kt-li-name">' + esc(m.form) + '</span><span class="kt-printed">Printed as ' + m.printed.map(esc).join(', ') + '</span></span><span class="kt-count tnum">' + m.count + '</span></li>').join('')
        : row.printed.length ? row.printed.map(label => '<li><span class="kt-li-name">' + esc(label) + '</span></li>').join('') : '<li><span class="meta">You wrote this keyword; no reference prints it.</span></li>';
      host.innerHTML = '<div class="dock-scroll ref-scroll">'
        + '<section class="ref-sec" aria-labelledby="kd-name"><div class="ref-kind"><span class="chip">' + icon(isTerm ? 'layers' : 'tag') + (isTerm ? 'Preferred term' : 'Keyword') + '</span>'
        + '<div class="menu-anchor kt-more-anchor"><button class="btn btn-ghost btn-icon btn-sm" type="button" id="kd-more" aria-haspopup="menu" aria-expanded="false" aria-controls="kd-more-menu" aria-label="More about this keyword" title="More">' + icon('more') + '</button>'
        + '<div class="menu" id="kd-more-menu" role="menu" aria-label="More about this keyword" hidden>'
        + link('discover-search.html#build=' + encodeURIComponent(row.name), 'search', 'Search literature with it…')
        + (page === 'keywords' ? '' : link('keywords.html', 'tag', 'Show in Keywords')) + (page === 'map' ? '' : link('vocabulary-map.html', 'scatter', 'Show on the map'))
        + item('kd-copy', 'copy', 'Copy a link for notes')
        + (locked ? '' : item('kd-ask', 'sparkle', 'Ask the agent for variants') + (isTerm ? '<div class="menu-sep" role="separator"></div>' + item('kd-split', 'split', 'Split into ' + row.members.length + ' keywords') : ''))
        + '</div></div></div>'
        + '<h2 class="ref-title" id="kd-name">' + name + '</h2>'
        + '<div class="kt-line"><span>' + plural(row.count, 'reference') + '</span>' + origin(row) + '</div>'
        + '<p class="kt-line" id="kd-project-state">' + (inProj || cites.length ? icon(inProj ? 'pin' : 'link') + (inProj ? 'In this project, chosen by you' : 'In this project because it is cited') : 'Not in this project') + '</p>'
        + '<div class="ref-actions">' + (inProj || !cites.length ? '<button class="btn' + (inProj ? '' : ' btn-primary') + '" type="button" id="kd-project-toggle">' + icon(inProj ? 'x' : 'pin') + (inProj ? 'Remove from project' : 'Add to project') + '</button>' : '')
        + '<button class="btn" type="button" id="edit-term" aria-haspopup="dialog"' + (locked ? ' disabled title="' + locked + '"' : '') + '>' + icon(isTerm ? 'pencil' : 'layers') + (isTerm ? 'Edit…' : 'Add to a term…') + '</button></div>'
        + (locked ? '<p class="kt-line">' + icon('lock') + locked + '</p>' : '')
        + '</section>'
        + (extra ? extra(row) : '')
        + fold(isTerm ? 'Variants' : 'Printed as', isTerm ? row.members.length : row.printed.length, '<ul class="kt-list" id="kd-variant-rows">' + list + '</ul>', { open: isTerm && page === 'keywords' })
        + (page === 'map' ? '' : fold('Words a search uses', words.length, '<ul class="kt-list" id="kd-search-words">' + words.map(w => '<li><span class="kt-li-name">' + esc(w) + '</span></li>').join('') + '</ul>' + (words.length > 1 ? '<p class="ref-line">A work with any of them is found.</p>' : '')))
        + fold('References', row.count, '<ul class="kt-docs" id="group-documents"></ul><button class="btn btn-ghost btn-sm abstract-more" type="button" id="kd-docs-more" aria-expanded="false" aria-controls="group-documents" hidden><span>Show all</span>' + icon('chevron-down', 'i i-sm') + '</button>')
        /* On the map, Details says what is linked; the rest is one step away in Keywords (its … menu). */
        + (page === 'map' ? '' : fold('Notes', notes.length, notes.length ? '<ul class="kt-list">' + notes.map(n => '<li><a class="wikilink-text" href="notes.html">' + esc(n) + '</a></li>').join('') + '</ul>' : '<p class="ref-line">No note has this tag.</p>')
        + fold('Used in', cites.length, cites.length ? '<ul class="kt-list" id="kd-project-cites">' + cites.map(([kind, label, href]) => '<li><a class="wikilink-text" href="' + href + '">' + esc(label) + '</a><span class="kt-count">' + kind + '</span></li>').join('') + '</ul><p class="ref-line">It stays in the project while it is used here.</p>' : '<p class="ref-line">Nothing in this project cites it.</p>')
        + fold('History', history.length, '<ul class="hist" id="kd-hist-rows">' + history.map(([when, what]) => '<li><time>' + when + '</time><span>' + esc(what) + '</span></li>').join('') + '</ul>'))
        + '</div>';
      const $ = selector => host.querySelector(selector);
      menu('kd-more');
      documentList({ list: $('#group-documents'), more: $('#kd-docs-more'), reference }).show(Array.from({length: row.count}, (_, i) => ({title: titleAt(i)})), row.name);
      if ($('#kd-project-toggle')) $('#kd-project-toggle').onclick = () => { fixture().toggleProject([row.name]); onChange({kind: 'project'}); };
      $('#edit-term').onclick = () => editTerm([row], onChange);
      $('#kd-copy').onclick = () => say('Copied: <code>[[' + (isTerm ? 'term' : 'kw') + ':' + name + ']]</code>');
      if ($('#kd-ask')) $('#kd-ask').onclick = () => say('The agent is reading ' + plural(row.count, 'reference') + ' of ' + name + '. The variants it finds will wait in <a href="keyword-review.html">Suggested keywords</a>.');
      if ($('#kd-split')) $('#kd-split').onclick = () => {
        const {terms} = fixture(), at = terms.indexOf(row.term), term = row.term;
        terms.splice(at, 1); onChange({kind: 'term'});
        say(name + ' is now ' + term.variants.length + ' separate keywords.', () => { terms.splice(at, 0, term); onChange({kind: 'term'}); });
      };
    }

    /* After a change the row may be stale (a term renamed in place): find it again, then paint. */
    const refresh = () => show(fixture().entries().find(entry => row.term ? entry.term === row.term : entry.name === row.name) || row);
    return { show, refresh, current: () => row };
  }
  window.KeywordDock = { mount, editTerm, documentList };
})();

/* Keyword panel: the dock panel of ONE keyword or preferred term (Keywords, and Taxonomy when a keyword of a theme
   is clicked). One component: markup, content and actions. It reads the sample vocabulary (vocabulary-fixture.js)
   and uses ProjectCell's toggle, the TermEditor and the ReferenceModal.
   Needs shared-ui.js, project-cell.js, term-editor.js, vocabulary-fixture.js, reference-modal.js. Styles: vocabulary.css (.kt-*).
     KeywordDock.mount(host, { onChange, referenceBefore })
         host              the element that receives the panel (a flex column, see vocabulary.css #kd-single).
         onChange({kind})  after the project selection ('project') or a preferred term ('term') changed, so the page redraws.
         referenceBefore   where the reference modal is written in <body> (see reference-modal.js).
       returns { show(rowOrName), refresh(), current() }   show() paints a row of VocabularyFixture.entries(), or finds it by name;
                                                   refresh() paints the current one again after a change.
     KeywordDock.documentList({ list, more, reference, cite })
                                                  the list of documents shared by this panel and the keyword map's Connection panel:
                                                  five rows, then "Show all N" / "Show fewer"; a title opens the reference modal.
                                                  list/more are the <ul> and the toggle button; cite writes the citation before the title.
                                                  returns { show(items, key) }   items [{cite, title}]; key resets the list when it changes.
     KeywordDock.editTerm(rows, onChange)         the preferred term editor for the given rows ([] for a new term),
                                                  shared with the page's own New preferred term and Make a preferred term. */
(() => {
  const fixture = () => window.VocabularyFixture;
  const icon = name => '<svg class="i" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const markup = `
<div class="dock-head">
  <h2 class="kt-title"><svg class="i" aria-hidden="true"><use href="#i-layers"/></svg><span>FEM</span></h2>
  <button class="btn btn-ghost btn-icon btn-sm" type="button" aria-label="More actions" aria-disabled="true" disabled title="Additional keyword actions are not exposed by the server. Not yet available."><svg class="i" aria-hidden="true"><use href="#i-more"/></svg></button>
</div>
<div class="dock-scroll">
  <section class="ref-sec kt-summary" aria-label="Summary">
    <p class="kt-kind" id="kd-kind">Preferred term · 3 variants</p>
    <dl class="kt-facts">
      <div><dt>Documents</dt><dd class="tnum" id="kd-docs">52</dd></div>
      <div><dt>Provenance</dt><dd id="kd-prov"></dd></div>
      <div><dt>Project</dt><dd class="kt-project-fact"><span id="kd-project-state">Selected by you</span><button class="btn btn-ghost btn-sm" type="button" id="kd-project-toggle"><svg class="i" aria-hidden="true"><use href="#i-pin"/></svg><span>Remove</span></button></dd></div>
    </dl>
    <ul class="kt-cites" id="kd-project-cites" aria-label="Cited in" hidden></ul>
  </section>
  <section class="ref-sec" aria-labelledby="kd-variants">
    <h3 class="ref-label" id="kd-variants"><span id="kd-variants-label">Variants</span> <span class="count">3</span><button class="btn btn-sm" type="button" id="edit-term"><svg class="i" aria-hidden="true"><use href="#i-pencil"/></svg><span>Edit…</span></button></h3>
    <ul class="kt-list" id="kd-variant-rows"></ul>
  </section>
  <section class="ref-sec" aria-labelledby="kd-documents">
    <h3 class="ref-label" id="kd-documents">Documents <span class="count">52</span></h3>
    <ul class="kt-docs" id="group-documents"></ul>
    <button class="btn btn-ghost btn-sm abstract-more" type="button" id="kd-docs-more" aria-expanded="false" aria-controls="group-documents" hidden><span>Show all</span><svg class="i i-sm" aria-hidden="true"><use href="#i-chevron-down"/></svg></button>
  </section>
  <section class="ref-sec" aria-labelledby="kd-hist">
    <h3 class="ref-label" id="kd-hist">History <span class="count">1</span></h3>
    <ul class="hist" id="kd-hist-rows"></ul>
  </section>
</div>
<div class="dock-foot has-note">
  <button class="btn btn-ghost btn-ask" type="button" title="Starts an agent task. Its answer arrives as proposals in the review queue."><svg class="i" aria-hidden="true"><use href="#i-sparkle"/></svg>Ask the agent for variants</button>
  <span class="meta">Answers arrive as <a href="keyword-review.html">proposals in the queue</a>.</span>
</div>`;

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
        else terms.push({name, variants, history: [['2026-10-30', 'Preferred term created from ' + variants.length + ' keywords · mockup preview']]});
        onChange({kind: 'term'});
      },
    });
  }

  function mount(host, { onChange = () => {}, referenceBefore } = {}) {
    const $ = selector => host.querySelector(selector);
    const reference = ReferenceModal.mount({ before: referenceBefore });
    host.innerHTML = markup;
    let row;
    const docs = documentList({ list: $('#group-documents'), more: $('#kd-docs-more'), reference });

    function show(target) {
      const {provenance, project, cited, titleAt} = fixture();
      row = typeof target === 'string' ? fixture().entry(target) : target;
      if (!row) return;
      const isTerm = row.kind === 'term';
      $('.kt-title').innerHTML = icon(isTerm ? 'layers' : 'tag') + '<span title="' + esc(row.name) + '">' + esc(row.name) + '</span>';
      $('#kd-kind').textContent = isTerm ? 'Preferred term · ' + row.members.length + ' variants' : 'Keyword · not in a preferred term';
      $('#kd-docs').textContent = row.count;
      $('#kd-prov').innerHTML = provenance(row);
      const inProj = project.has(row.name), cites = cited[row.name] || [];
      $('#kd-project-state').textContent = inProj && cites.length ? 'Selected, and cited in ' + cites.length + (cites.length === 1 ? ' place' : ' places') : inProj ? 'Selected by you' : cites.length ? 'Cited in ' + cites.length + (cites.length === 1 ? ' place' : ' places') : 'Not in this project';
      const toggle = $('#kd-project-toggle');
      toggle.title = !inProj && cites.length ? 'Select it too, so it stays in the project if the citations are removed.' : inProj ? 'Remove it from your selection.' : 'Add it to this project.';
      toggle.querySelector('span').textContent = inProj ? 'Remove' : 'Add';
      toggle.setAttribute('aria-label', (inProj ? 'Remove ' : 'Add ') + row.name + (inProj ? ' from this project' : ' to this project'));
      toggle.onclick = () => { fixture().toggleProject([row.name]); onChange({kind: 'project'}); };
      $('#kd-project-cites').hidden = !cites.length;
      $('#kd-project-cites').innerHTML = cites.map(([kind, label, href]) => '<li><span class="meta">' + kind + '</span> <a class="wikilink-text" href="' + href + '">' + esc(label) + '</a></li>').join('');
      $('#kd-variants-label').textContent = isTerm ? 'Variants' : 'Printed as';
      $('#kd-variants .count').textContent = isTerm ? row.members.length : row.printed.length;
      $('#kd-variant-rows').innerHTML = isTerm
        ? row.members.map(member => '<li><span class="kt-li-main"><span class="kt-li-name">' + esc(member.form) + '</span><span class="kt-printed">Printed as ' + member.printed.map(esc).join(', ') + '</span></span><span class="kt-count tnum">' + member.count + '</span></li>').join('')
        : (row.printed.length ? row.printed.map(label => '<li><span class="kt-li-main"><span class="kt-li-name">' + esc(label) + '</span></span></li>').join('') : '<li><span class="meta">You wrote this keyword; no source prints it.</span></li>');
      $('#edit-term span').textContent = isTerm ? 'Edit…' : 'Add to a preferred term…';
      /* Five documents, then "Show all N" expands the list in place; the dock scrolls. */
      $('#kd-documents .count').textContent = row.count;
      docs.show(Array.from({length: row.count}, (_, i) => ({title: titleAt(i)})), row.name);
      const history = isTerm ? row.term.history : row.manual ? [['2026-10-20', 'Written by E. Firvida']] : [['2026-08-14', 'Found in source metadata on import']];
      $('#kd-hist .count').textContent = history.length;
      $('#kd-hist-rows').innerHTML = history.map(([when, what], i) => '<li><time>' + when + '</time><span' + (i ? '' : ' class="is-now"') + '>' + esc(what) + '</span></li>').join('');
    }

    /* After a change the row may be stale (a term renamed in place): find it again, then paint. */
    const refresh = () => show(fixture().entries().find(entry => row.term ? entry.term === row.term : entry.name === row.name) || row);
    $('#edit-term').onclick = () => editTerm([row], onChange);
    return { show, refresh, current: () => row };
  }
  window.KeywordDock = { mount, editTerm, documentList };
})();

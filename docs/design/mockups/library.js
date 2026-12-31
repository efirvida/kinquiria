/* The Library page (library.html): the table with its filters, columns and order, the reference in the dock, its "…" and
   right-click rows, and the dialogs of the page. Mockup only: sample data, and the actions change only this page.
   States by hash:
     #empty                       a library with nothing in it          #none        no reference is selected
     #empty-waiting               the same, with what was imported waiting in Documents to review
     #filters                     the Filters panel open                #ref-menu, #remove-menu   the reference's "…" open
     #retraction                  a reference reported as retracted, with the suggestion in Review
     #concern                     its journal published an expression of concern, and a correction before it
     #doi                         a reference with no DOI, and the work found by its title, in Review
     #not-enriched                a reference no database has answered for (also #failed, #offline: why not)
     #no-fulltext, #two-files     no PDF; a PDF and the publisher's XML
     #complete, #complete-running, #complete-waiting, #complete-done, #complete-cancelled, #complete-offline
                                  Complete this library. The older names #get-full-texts… and #enrich-library… open the same.
     #add-reference, #add-found, #add-known, #add-nothing         Add a reference, and the three answers
     #zotero, #zotero-again, #zotero-reading, #zotero-closed, #zotero-forbidden
     #endnote, #endnote-ready, #endnote-away, #endnote-old        Import from EndNote: before the file, what it has, its PDFs not beside it, a library of an older version
     #many, #many-menu            three references selected, and their right-click
     #many-delete                 deleting them
     #library-menu                the right-click on a library of the side panel
     #reading-list                what is to read, from the side panel
     #export                      the page's "…", with the list as a file
     #two-pdfs                    a reference with several PDFs: each opens from Details
     #history, #merge, #split     the history of a reference, and joining or separating records
     #citing, #citing-reading     how other works cite the reference, before it is asked and while it is read
     #citing-read                 their sentences, those that compare results first
     #citing-cut                  the same, of a work with more citations than are read
     #citing-none, #citing-nobody                    no citation has a sentence; no citation is known
     #citing-failed, #citing-no-answer, #citing-unknown, #citing-stale     why it was not read; with an earlier read, that one stays
     #citing-no-doi, #citing-offline, #citing-offline-read                 it cannot be asked now
     #to-read, #read              the reference marked to read; read, with what the person takes from it (reading.js)
     #edit…                       reference-editor.js      #excluded…, #delete…   remove-dialogs.js */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const { icon, esc, menu, contextMenu, dialog, agentTab } = LibraryUI;
  const showTab = SharedUI.dockTabs();
  SharedUI.rovingTabs(document.querySelector('.library-views'));

  /* ---------- sample references ---------- */
  const REFS = {
    castellanos: { full: 'Rafael Castellanos, Ines Brandt', cited: 5, doi: '10.5555/cmame.2024.310', abstract: 'A surrogate model replaces the finite element solution while a damage law is fitted to full-field displacements. The fit needs forty times fewer solutions than direct optimisation, with the same error on two benchmark joints.', keywords: ['damage law', 'surrogate model'] },
    duarte: { full: 'Sofia Duarte, Kenji Nakamura', cited: 12, doi: '10.5555/efm.2023.118', abstract: 'Life distributions of scarf repairs are estimated from as few as six coupons per stress level. A hierarchical model shares information between levels and gives wider, better calibrated intervals than separate fits.', keywords: ['fatigue', 'scarf repair'], used: '1 claim' },
    lindqvist: { full: 'Lindqvist, A.', cited: null, lacks: true, keywords: [] },
    whitfield: { full: 'Lena Whitfield, Tomas Haverkamp', cited: 87, doi: '10.1016/j.ijfatigue.2021.106123', abstract: 'A cohesive-zone law is calibrated for mixed-mode fatigue delamination from three coupon geometries. One set of parameters predicts crack growth within a factor of two in every mode ratio that was tested.', keywords: ['cohesive zone', 'delamination', 'fatigue'], used: '1 claim' },
    nakamura: { full: 'Kenji Nakamura, Elena Moreau', cited: 58, doi: '10.5555/fead.2020.055', abstract: 'Explicit fatigue simulations with cohesive elements depend on the element length unless the length of the process zone is resolved by at least five elements. A correction for coarser meshes is proposed.', keywords: ['cohesive zone', 'mesh'] },
    okonkwo: {},
    haverkamp: { full: 'Tomas Haverkamp, Sofia Duarte', cited: 96, doi: '10.5555/ffe.2018.204', abstract: 'Rainflow counting and cycle blocks are compared on 64 variable-amplitude joint tests. Cycle blocks predict shorter lives in every spectrum with rare overloads.', keywords: ['fatigue', 'spectrum loading'], used: '1 claim', retraction: 'reported' },
    moreau: { full: 'Elena Moreau', cited: 211, doi: '10.5555/jast.2017.009', abstract: 'Eleven test standards for bonded joints are compared by how they treat humidity and temperature. Only two prescribe ageing before fatigue loading.', keywords: ['environmental ageing', 'test standard'], merged: true }
  };
  const KIND = { article: 'Journal article', book: 'Book', preprint: 'Preprint' };

  /* ---------- the table ---------- */
  const table = document.querySelector('.table-scroll table');
  const rows = [...table.tBodies[0].rows];
  const search = document.querySelector('.toolbar input[type="search"]');
  const count = document.querySelector('.toolbar .tnum');
  const items = [...document.querySelectorAll('.sidepanel [role="treeitem"][data-scope]')];
  const params = new URLSearchParams(location.search);
  let scope = params.get('library') || 'all', workKind = params.get('workKind') || '';
  if (!items.some(item => item.dataset.scope === scope && (item.dataset.workKind || '') === workKind)) { scope = 'all'; workKind = ''; }
  let selected = rows.find(row => row.getAttribute('aria-selected') === 'true');
  const readOnly = row => row.dataset.library === 'group-shared';
  const cell = (row, name) => name === 'title' ? row.querySelector('.cell-title').title : row.querySelector('[data-col="' + name + '"]').textContent.trim();

  const F = { from: $('f-from'), to: $('f-to'), text: $('f-text'), keyword: $('f-keyword'), theme: $('f-theme'), reading: $('f-reading'), claims: $('f-claims'), retracted: $('f-retracted'), lacks: $('f-lacks') };
  const active = () => [F.from.value || F.to.value, F.text.value, F.keyword.value, F.theme.value, F.reading.value, F.claims.checked, F.retracted.checked, F.lacks.checked].filter(Boolean).length;
  const clearFilters = () => { [F.from, F.to, F.text, F.keyword, F.theme, F.reading].forEach(field => { field.value = ''; }); [F.claims, F.retracted, F.lacks].forEach(field => { field.checked = false; }); apply(); };

  function apply() {
    const current = items.find(item => item.dataset.scope === scope && (item.dataset.workKind || '') === workKind);
    const query = search.value.trim().toLowerCase();
    let visible = 0;
    rows.forEach(row => {
      const year = Number(cell(row, 'year')), d = row.dataset;
      const show = (scope === 'all' || d.library === scope) && (!workKind || row.querySelector('[data-work-kind]').dataset.workKind === workKind) &&
        row.textContent.toLowerCase().includes(query) && (!F.from.value || year >= Number(F.from.value)) && (!F.to.value || year <= Number(F.to.value)) &&
        (!F.text.value || d.text === F.text.value) && (!F.keyword.value || d.keywords.includes(F.keyword.value)) && (!F.theme.value || d.theme === F.theme.value) && (!F.reading.value || (d.reading ?? '') === F.reading.value) &&
        (!F.claims.checked || d.claims !== '0') && (!F.retracted.checked || !!d.retraction) && (!F.lacks.checked || !!d.lacks);
      row.hidden = !show;
      if (show) visible += 1;
    });
    items.forEach(item => {
      const here = item === current;
      if (item.dataset.workKind) item.hidden = item.dataset.scope !== scope;
      item.setAttribute('aria-selected', String(here));
      item.tabIndex = here ? 0 : -1;
      if (item.dataset.scope !== 'all' && !item.dataset.workKind) {
        const open = item.dataset.scope === scope;
        item.setAttribute('aria-expanded', String(open));
        item.querySelector('.twisty use').setAttribute('href', open ? '#i-chevron-down' : '#i-chevron-right');
      }
    });
    const parent = items.find(item => item.dataset.scope === scope && !item.dataset.workKind);
    table.setAttribute('aria-label', 'References in ' + parent.querySelector('.label').textContent.trim());
    search.placeholder = scope === 'all' ? 'Search your references' : 'Search this library';
    search.setAttribute('aria-label', search.placeholder);
    count.textContent = visible + ' of ' + Number(current.dataset.total).toLocaleString('en-US');
    $('lib-filter-label').textContent = active() ? 'Filters · ' + active() : 'Filters';
    $('lib-none').hidden = visible > 0;
  }
  items.forEach(item => {
    const pick = () => { scope = item.dataset.scope; workKind = item.dataset.workKind || ''; apply(); };
    item.addEventListener('click', pick);
    item.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pick(); return; }
      const seen = items.filter(entry => !entry.hidden), i = seen.indexOf(item);
      const next = { ArrowDown: Math.min(seen.length - 1, i + 1), ArrowUp: Math.max(0, i - 1), Home: 0, End: seen.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      items.forEach(entry => { entry.tabIndex = entry === seen[next] ? 0 : -1; });
      seen[next].focus();
    });
  });
  search.addEventListener('input', apply);

  /* Filters: one panel, applied as they are set. */
  const panel = $('lib-filter-panel'), filterButton = $('lib-filter');
  const filterPopover = SharedUI.popover({ button: filterButton, panel, onChange: open => { if (open) { const at = filterButton.getBoundingClientRect(); panel.style.left = at.left + 'px'; panel.style.top = at.bottom + 4 + 'px'; F.from.focus(); } } });
  panel.addEventListener('input', apply);
  panel.addEventListener('submit', event => event.preventDefault());
  $('f-clear').onclick = clearFilters;
  $('lib-none-clear').onclick = () => { search.value = ''; clearFilters(); search.focus(); };

  /* Columns and order: rows of "…". A click on a column title orders by it, too. */
  const COLUMNS = [['author', 'Author'], ['year', 'Year'], ['venue', 'Venue'], ['text', 'Text'], ['library', 'Library'], ['cited', 'Cited by'], ['claims', 'Claims'], ['files', 'Files']];
  const isOn = name => !table.tHead.querySelector('[data-col="' + name + '"]').hidden;
  const setColumn = (name, on) => {
    table.querySelectorAll('[data-col="' + name + '"]').forEach(part => { part.hidden = !on; });
    table.style.minWidth = 260 + [...table.querySelectorAll('col[data-col]')].filter(col => !col.hidden).reduce((sum, col) => sum + parseInt(col.style.width, 10), 0) + 'px';
  };
  let order = { by: 'year', down: true };
  function sort(by, down = by === order.by ? !order.down : ['year', 'cited', 'added'].includes(by)) {
    order = { by, down };
    const value = row => ['year', 'cited'].includes(by) ? Number(cell(row, by)) : cell(row, by).toLowerCase();
    rows.sort((a, b) => (value(a) < value(b) ? -1 : value(a) > value(b) ? 1 : 0) * (down ? -1 : 1)).forEach(row => table.tBodies[0].append(row));
    [...table.tHead.rows[0].cells].forEach(th => { if ((th.dataset.col || 'title') === by) th.setAttribute('aria-sort', down ? 'descending' : 'ascending'); else th.removeAttribute('aria-sort'); });
  }
  table.tHead.addEventListener('click', event => { const th = event.target.closest('th'); if (th) sort(th.dataset.col || 'title'); });
  /* A list or a selection as a file: the same three formats everywhere. */
  const FORMATS = what => [['BibTeX (.bib)', 'bib'], ['RIS (.ris)', 'ris'], ['CSL-JSON (.json)', 'json']].map(([label, ext]) => ({ label, act: () => said(what + ' saved in references.' + ext + '.') }));
  const said = text => { const at = $('ref-many').hidden ? 'ref-notice' : 'many-notice'; $(at).innerHTML = '<div class="rm-notice" role="status">' + icon('check-circle') + '<div class="rm-notice-text"><p>' + text + '</p></div></div>'; };
  menu($('lib-more'), 'More', () => [
    { label: scope === 'all' ? 'Complete your libraries…' : 'Complete this library…', icon: 'download', act: () => complete('ready') },
    { label: 'Check for retractions…', icon: 'alert', act: () => complete('ready') },
    { label: 'Export this list', icon: 'download', sub: FORMATS('214 references') },
    { sep: true },
    { label: 'Order by', icon: 'sort', sub: [['title', 'Title'], ['author', 'Author'], ['year', 'Year'], ['cited', 'Cited by'], ['added', 'Date added']].map(([by, label]) => ({ label: label + (by === order.by ? (order.down ? ' ↓' : ' ↑') : ''), act: () => sort(by) })) },
    { label: 'Columns', icon: 'columns', sub: COLUMNS.map(([name, label]) => ({ label, checked: isOn(name), act: on => setColumn(name, on) })) }
  ]);

  /* ---------- the reference in the dock ---------- */
  const reviewTab = $('tab-review');
  function select(row) {
    selected = row;
    rows.forEach(other => { other.setAttribute('aria-selected', String(other === row)); other.tabIndex = other === row ? 0 : -1; });
    $('ref-none').hidden = !!row; $('ref-body').hidden = !row; $('ref-many').hidden = true;
    $('ref-notice').innerHTML = '';
    reviewTab.hidden = !row || (row.dataset.retraction !== 'reported' && !row.dataset.doiMatch);
    $('retraction').hidden = !row || row.dataset.retraction !== 'reported'; $('doi-match').hidden = !row || !row.dataset.doiMatch;
    if (reviewTab.hidden && reviewTab.getAttribute('aria-selected') === 'true') showTab('panel-reference');
    if (!row) return;
    const id = row.dataset.ref, ref = REFS[id];
    $('ref-kind').lastChild.textContent = KIND[row.querySelector('[data-work-kind]').dataset.workKind];
    $('ref-added').textContent = 'Added ' + cell(row, 'added');
    $('ref-full').hidden = id !== 'okonkwo';
    const other = $('ref-other');
    other.hidden = id === 'okonkwo';
    if (!other.hidden) other.innerHTML = panelOf(row, ref);
  }
  const fold = (label, meta, body) => '<details class="ref-fold"><summary>' + icon('chevron-right', 'i-sm twisty') + '<span class="label">' + label + '</span><span class="meta">' + meta + '</span></summary>' + body + '</details>';
  function panelOf(row, ref) {
    const hasText = row.dataset.text === 'full';
    const why = { '#failed': 'Crossref did not answer: too many requests. Try again in a minute.', '#offline': 'The network is off, so nothing was asked.' }[location.hash];
    const state = row.dataset.doiMatch
      ? '<div class="lb-state"><p>' + icon('help-circle') + '<span><b>A DOI was found by its title.</b> You have not confirmed it yet.</span></p><button class="btn btn-sm" type="button" data-act="review">See if it is this work</button></div>'
      : row.dataset.lacks
      ? '<div class="lb-state"><p>' + icon('minus-circle') + '<span><b>Details not completed.</b> ' + (why || 'Only what the file says is known: no source has answered yet.') + '</span></p><button class="btn btn-sm" type="button" data-act="enrich">' + (why ? icon('refresh') + 'Try again' : icon('download') + 'Complete this reference') + '</button></div>'
      : row.dataset.retraction === 'reported' ? '<div class="lb-state is-warn"><p>' + icon('alert') + '<span><b>Crossref reports a retraction.</b> You have not decided yet.</span></p><button class="btn btn-sm" type="button" data-act="review">See what rests on it</button></div>'
      : row.dataset.retraction === 'concern' ? '<div class="lb-state is-warn"><p>' + icon('alert') + '<span><b>Its journal published an expression of concern.</b> 2026-12-12.</span></p><a class="btn btn-sm" href="https://doi.org/10.5555/notice.2">Read the notice</a></div>'
      : row.dataset.retraction === 'yes' ? '<div class="lb-state is-bad"><p>' + icon('x-circle') + '<span><b>Retracted.</b> Accepted by you today. 2 claims need their checks again.</span></p></div>' : '';
    return '<section class="ref-sec" aria-labelledby="other-title"><h2 class="ref-title" id="other-title">' + esc(cell(row, 'title')) + '</h2><div class="authors" role="list" aria-label="Authors">' + ref.full.split(/, (?=[A-Z][a-z])/).map(name => '<span class="author" role="listitem">' + esc(name) + '</span>').join('') + '</div>' +
      '<p class="ref-line">' + esc(row.querySelector('[data-col="venue"]').title) + ' · ' + cell(row, 'year') + ' · ' + (ref.cited === null ? 'citations unknown' : 'cited by ' + ref.cited) + '</p>' + state +
      '<div class="ref-actions">' + (hasText ? '<a class="btn btn-primary" href="reader.html">' + icon('book-open') + 'Open PDF</a>' : '<button class="btn btn-primary" type="button" data-act="fulltext" title="Open copies, and what your network can already read">' + icon('download') + 'Get full text</button>') +
      '<button class="btn" type="button" data-act="ask">' + icon('sparkle', 'ico-agent') + 'Ask the agent</button></div></section>' +
      ReadingMark.html(row.dataset.reading) +
      '<section class="ref-sec" aria-labelledby="other-abs"><h3 class="ref-label" id="other-abs">Abstract</h3>' + (ref.abstract ? '<p class="abstract">' + esc(ref.abstract) + '</p>' : '<p class="muted">Not known yet.</p>') + '</section>' +
      fold('Notes', id0(row) ? '1' : '0', (id0(row) ? '<ul class="note-list"><li class="note-row">' + icon('pencil') + '<span class="loc">p. 6 · Table 2</span><span class="text">Overload cases only</span></li></ul>' : '<p class="muted">No notes on this work.</p>') + '<button class="btn btn-sm" type="button">' + icon('plus') + 'New note</button>') +
      fold('Keywords', String(ref.keywords.length), ref.keywords.length ? '<ul class="keywords kw-pick" aria-label="Keywords">' + ref.keywords.map(word => '<li><button class="chip" type="button" aria-pressed="false" title="Choose for the project’s keywords">' + icon('plus') + esc(word) + '</button></li>').join('') + '</ul><div class="kw-foot"><button class="btn btn-sm btn-primary" type="button" disabled>Add to project keywords</button></div>' : '<p class="muted">None known.</p>') +
      fold('Themes', '0', '<p class="muted">In no theme.</p><button class="btn btn-sm" type="button" aria-expanded="false">' + icon('plus') + 'Add to a theme' + icon('chevron-down', 'i-sm') + '</button>') +
      fold('Used in', ref.used || 'nothing yet', ref.used ? '<dl class="ref-dl is-wide"><dt>Claims · 1</dt><dd><button class="claim-chip" type="button" aria-label="Claim C-011, 3 of 4 checks done, 2 inconclusive" title="3 of 4 checks done, 2 inconclusive">C-011</button></dd></dl>' : '<p class="muted">No claim, map or manuscript uses it.</p>') +
      fold('How it is cited', ...citing(ref.doi ? 'ask' : 'no-doi')).replace('<details', '<details data-citing') +
      fold('Details', 'identifiers, file, checks', '<dl class="ref-dl"><dt>Library</dt><dd>' + (readOnly(row) ? 'Lab shared <span class="muted">· read-only</span>' : 'thesis') + '</dd><dt>DOI</dt><dd>' + (ref.doi ? '<span class="id">' + ref.doi + '</span><button class="btn btn-ghost btn-icon btn-sm" type="button" aria-label="Copy DOI" title="Copy DOI">' + icon('copy') + '</button>' : 'None known') + '</dd>' +
        '<dt>Retraction</dt><dd>' + (ref.lacks ? 'Not checked' : ref.retraction && row.dataset.retraction !== 'concern' ? 'Reported by Crossref' : 'None reported') + (ref.lacks ? '' : ' <span class="muted">· Crossref, 2026-12-20</span>') + '</dd>' + (row.dataset.retraction === 'concern' ? '<dt>Corrections</dt><dd><a href="https://doi.org/10.5555/notice.1">2025-03-04</a></dd>' : '') + '<dt>Details completed</dt><dd>' + (ref.lacks ? 'No' : '2026-10-24 <span class="muted">· Crossref, OpenAlex</span>') + '</dd>' +
        (ref.merged ? '<dt>Records</dt><dd>2 joined <span class="muted">· by you, 2026-05-08</span></dd>' : '') + '<dt>File</dt><dd>' + (hasText ? 'PDF attached' : 'No PDF attached') + '</dd></dl>' + (readOnly(row) ? '' : '<div class="ref-block-actions"><button class="btn btn-sm" type="button" aria-haspopup="dialog">' + icon('pencil') + 'Edit metadata…</button><button class="btn btn-ghost btn-sm" type="button">' + icon('upload') + (hasText ? 'Replace file…' : 'Attach a file…') + '</button></div>'));
  }
  document.addEventListener('reading-marked', event => { selected.dataset.reading = event.detail; });
  /* How other works cite the reference: a sentence of theirs, and what the source says the citation is for. */
  const USES = { result: 'compares results', methodology: 'uses its method', background: 'background' };
  const CITING = [
    ['Residual stiffness of thick bond lines under blade spectra', 2024, ['result', 'methodology'], ['Our residual stiffness is 5 % above the one reported in [14] at half of the life.', 'The damage variable follows the block formulation of [14].']],
    ['Life prediction of scarf joints with variable-amplitude loading', 2023, ['result'], ['Compared with Okonkwo et al., the scatter of the predicted lives falls from 2.1 to 1.7.']],
    ['A block-wise damage law for bonded steel joints', 2022, ['methodology'], ['We fit the compliance to the load blocks as proposed in [9].']],
    ['Spectrum shapes for coupon tests of adhesives', 2024, ['methodology'], ['The three spectrum shapes are those of [22].']],
    ['Fatigue of structural adhesives in wind energy: a review', 2023, ['background'], ['Stiffness-based models avoid counting cycles [31, 32].']],
    ['Monitoring bonded blades with strain sensors', 2025, [], ['Loss of stiffness has been used as a measure of damage [7].']],
    ['Humidity and the compliance of epoxy joints', 2021, [], ['The model of [18] leaves out environmental conditioning.']]
  ];
  const HAVE = 40, OF = 68, FIRST = 5;
  const citingRows = use => CITING.filter(([, , uses]) => !use || (use === 'none' ? !uses.length : uses.includes(use))).map(([title, year, uses, sentences], i) =>
    '<li' + (i < FIRST ? '' : ' hidden') + '><p><a href="https://doi.org/10.5555/citing.' + (i + 1) + '">' + title + '</a> <span class="meta tnum">' + year + '</span></p>' +
    (uses.length ? '<p class="lb-uses">' + uses.map(name => '<span class="chip">' + USES[name] + '</span>').join('') + '</p>' : '') +
    sentences.map(text => '<blockquote class="quote">' + text + '</blockquote>').join('') + '</li>').join('');
  function citing(state) {
    const again = '<button class="btn btn-sm" type="button" data-act="citing"' + (state === 'offline-read' ? ' disabled title="There is no network access here."' : '') + '>' + icon('refresh') + 'Read again</button>';
    const cannot = why => '<div class="unavailable"><p class="unavailable-title">' + icon('clock') + 'How it is cited: not yet available</p><p class="unavailable-reason">' + why + '</p></div>';
    if (state === 'ask') return ['not read yet', '<button class="btn btn-sm" type="button" data-act="citing">Read how it is cited</button>'];
    if (state === 'reading') return ['not read yet', '<button class="btn btn-sm" type="button" aria-busy="true" disabled>Reading…</button>'];
    if (state === 'no-doi') return ['needs a DOI', cannot('This reference has no DOI.')];
    if (state === 'offline') return ['not read yet', cannot('There is no network access here.')];
    const why = { failed: 'Semantic Scholar did not answer: too many requests. Try again in a minute.', 'no-answer': 'Semantic Scholar did not answer. Try again later.', unknown: 'Semantic Scholar does not know this DOI.' }[state];
    if (why) return ['not read yet', '<div class="lb-state"><p>' + icon('minus-circle') + '<span><b>Not read.</b> ' + why + '</span></p><button class="btn btn-sm" type="button" data-act="citing">' + icon('refresh') + 'Try again</button></div>'];
    if (state === 'none') return ['0 of 12', '<p class="meta">None of its 12 citations has its sentence · Semantic Scholar, 2026-12-26</p>' + again];
    if (state === 'nobody') return ['0 of 0', '<p class="meta">No work that cites it is known · Semantic Scholar, 2026-12-26</p>' + again];
    return [HAVE + ' of ' + OF, '<p class="meta">' + HAVE + ' of ' + OF + ' citations have their sentence · Semantic Scholar, 2026-12-26' + (state === 'cut' ? '. There are more: only the first ' + OF + ' were read' : '') + '</p>' +
      (state === 'stale' ? '<p class="lb-warn">' + icon('alert') + 'It could not be read again, so this is what was read before.</p>' : '') +
      '<select class="select" aria-label="Show citations"><option value="">All · ' + HAVE + '</option><option value="result">Compares results · 6</option><option value="methodology">Uses its method · 11</option><option value="background">Background · 14</option><option value="none">No label · 12</option></select>' +
      '<ul class="lb-citing" id="citing-list" aria-label="Works that cite it">' + citingRows() + '</ul>' +
      '<button class="btn btn-ghost btn-sm abstract-more" type="button" aria-expanded="false" aria-controls="citing-list"><span>Show all ' + HAVE + '</span>' + icon('chevron-down', 'i-sm') + '</button>' + again];
  }
  function paintCiting(state) {
    const place = [...document.querySelectorAll('[data-citing]')].find(one => !one.closest('[hidden]'));
    const [meta, body] = citing(state);
    place.open = true;
    place.querySelector('summary .meta').textContent = meta;
    [...place.children].slice(1).forEach(child => child.remove());
    place.insertAdjacentHTML('beforeend', body);
    const list = place.querySelector('.lb-citing'), all = place.querySelector('.abstract-more'), pick = place.querySelector('select');
    if (!list) return;
    const showAll = open => {
      [...list.children].forEach((row, i) => { row.hidden = !open && i >= FIRST; });
      all.setAttribute('aria-expanded', String(open)); all.firstChild.textContent = open ? 'Show fewer' : 'Show all ' + (pick.value ? list.children.length : HAVE);
      all.hidden = list.children.length <= FIRST;
    };
    all.onclick = () => showAll(all.getAttribute('aria-expanded') !== 'true');
    pick.onchange = () => { list.innerHTML = citingRows(pick.value); showAll(false); };
  }
  $('ref-body').addEventListener('click', event => {
    if (!event.target.closest('[data-act="citing"]')) return;
    paintCiting('reading'); setTimeout(() => paintCiting('read'), 900);
  });
  const id0 = row => row.dataset.ref === 'haverkamp';
  const notice = (html, kind) => { $('ref-notice').innerHTML = '<div class="rm-notice' + (kind ? ' is-' + kind : '') + '" role="status">' + icon(kind === 'error' ? 'x-circle' : 'check-circle') + '<div class="rm-notice-text"><p>' + html + '</p></div></div>'; };
  $('ref-other').addEventListener('click', event => {
    const act = event.target.closest('[data-act]')?.dataset.act;
    if (act === 'ask') agentTab('About ' + cell(selected, 'title'));
    if (act === 'review') showTab('panel-review');
    if (act === 'enrich') enrich();
    if (act === 'fulltext') notice('Looking for a full text. It shows in <b>For you</b> while it runs.');
  });
  $('ref-ask').onclick = () => agentTab('About ' + cell(selected, 'title'));
  function enrich() {
    const ref = REFS[selected.dataset.ref];
    if (ref.lacks) {
      Object.assign(ref, { lacks: false, cited: 34, full: 'Erik Lindqvist, Sofia Duarte', doi: '10.5555/em.2022.077', abstract: 'Digital image correlation gives the displacement field around the crack tip of single-lap joints during fatigue. The field locates the tip within 0.2 mm, without a clip gauge.', keywords: ['adhesive joints', 'digital image correlation'] });
      delete selected.dataset.lacks;
      select(selected);
      notice('Crossref filled the DOI, the authors, the abstract and 2 keywords.');
    } else notice('The sources had nothing new for this reference.');
  }

  /* The rows of "…" and of a right-click: what works on this reference, and nothing else. */
  const refRows = () => {
    const ref = REFS[selected.dataset.ref];
    const cite = { label: 'Copy citation', icon: 'quote', sub: [{ label: 'As text (APA)', key: '⌘C' }, { label: 'As BibTeX' }, { label: 'Key for the manuscript' }].map(row => ({ ...row, act: () => notice('Copied.') })) };
    const history = { label: 'History…', icon: 'history', act: () => historyDialog() };
    /* The other libraries that can be written; with none there is no row. */
    const copies = ['thesis'].filter(name => name !== cell(selected, 'library')).map(name => ({ label: name, act: () => notice('Copied to ' + name + '.') }));
    const copyTo = copies.length ? [{ label: 'Copy to another library', icon: 'library', sub: copies }] : [];
    if (readOnly(selected)) return [cite, ...copyTo, history, { note: 'Lab shared is read-only: its references cannot be edited or removed here.' }];
    return [cite,
      { label: 'Edit metadata…', icon: 'pencil', key: 'E', act: edit },
      { label: 'Complete this reference', icon: 'download', act: enrich },
      ...copyTo,
      history,
      ref.merged ? { label: 'Split into 2 records…', icon: 'split', act: splitDialog } : { label: 'Merge with another…', icon: 'merge', act: mergeDialog },
      { sep: true },
      { label: 'Exclude from library', icon: 'inbox', act: () => exclude() },
      { label: 'Delete…', icon: 'trash', key: 'Del', act: remove },
      { note: 'Exclude sends it to Documents to review. Delete removes it and its PDF copy for good.' }];
  };
  const edit = () => { ReferenceEditor.mount().open($('ref-more')); };
  menu($('ref-more'), 'This reference', refRows);
  ReferenceEditor.bind($('ref-edit'));
  if (location.hash === '#edit-readonly') { $('ref-more').disabled = true; $('ref-details').open = true; }

  /* Several references, as a list of files does it: Ctrl adds or takes out one, Shift takes all from the last one, Ctrl+A takes all. */
  const picked = () => rows.filter(row => row.getAttribute('aria-selected') === 'true');
  const themes = () => ['Fatigue models', 'Bonded joints', 'FE validation'].map(label => ({ label, act: () => said(picked().length > 1 ? picked().length + ' references added to ' + label + '.' : 'Added to ' + label + '.') }));
  const manyRows = () => [
    { label: 'Copy citations', icon: 'quote', sub: ['As text (APA)', 'As BibTeX', 'Keys for the manuscript'].map(label => ({ label, act: () => said('Copied.') })) },
    { label: 'Export', icon: 'download', sub: FORMATS(picked().length + ' references') },
    { label: 'Mark as to read', icon: 'bookmark', act: () => said(picked().length + ' references marked as to read.') },
    { label: 'Add to a theme', icon: 'list-tree', sub: themes() },
    { label: 'Copy to another library', icon: 'library', sub: [{ label: 'Lab shared', act: () => said(picked().length + ' references copied to Lab shared.') }] },
    { label: 'Merge these two…', icon: 'merge', act: mergeDialog, off: picked().length === 2 ? '' : TWO },
    { sep: true },
    { label: 'Delete…', icon: 'trash', key: 'Del', act: removeMany }];
  const removeMany = () => RemoveDialogs.confirm({ kind: 'delete', many: picked().length, title: picked().length + ' references', library: 'thesis', from: $('many-delete'), onConfirm: () => { select(null); return { ok: true }; } });
  const TWO = 'Select two references of the same library.';
  function many(list) {
    if (list.length < 2) { select(list[0] || selected); return; }
    selected = list[list.length - 1];
    rows.forEach(row => { row.setAttribute('aria-selected', String(list.includes(row))); row.tabIndex = row === selected ? 0 : -1; });
    reviewTab.hidden = true; showTab('panel-reference');
    $('ref-none').hidden = true; $('ref-body').hidden = true; $('ref-many').hidden = false; $('many-notice').innerHTML = '';
    $('many-title').textContent = list.length + ' references selected';
    $('many-merge').disabled = list.length !== 2; $('many-merge').title = list.length === 2 ? '' : TWO;
    $('many-list').innerHTML = picked().map(row => '<li><span class="cell-title">' + esc(cell(row, 'title')) + '</span><span class="meta">' + esc(cell(row, 'author')) + ' · ' + cell(row, 'year') + '</span></li>').join('');
  }
  [['many-cite', 0], ['many-export', 1], ['many-theme', 3], ['many-copy', 4]].forEach(([id, at]) => menu($(id), manyRows()[at].label, () => manyRows()[at].sub));
  $('many-read').onclick = () => manyRows()[2].act();
  $('many-delete').onclick = removeMany;
  $('many-merge').onclick = () => mergeDialog();
  menu($('theme-add'), 'Add to a theme', themes);
  rows.forEach(row => {
    row.addEventListener('click', event => {
      const seen = rows.filter(one => !one.hidden);
      if (event.ctrlKey || event.metaKey) many(picked().includes(row) ? picked().filter(one => one !== row) : [...picked(), row]);
      else if (event.shiftKey) { const [a, b] = [seen.indexOf(selected), seen.indexOf(row)].sort((x, y) => x - y); many(seen.slice(a, b + 1)); }
      else select(row);
    });
    row.addEventListener('dblclick', () => { location.href = 'reader.html'; });
    row.addEventListener('contextmenu', event => {
      if (picked().length > 1 && picked().includes(row)) return contextMenu(event, 'These references', manyRows, row);
      select(row); contextMenu(event, 'This reference', () => [...(/Full text/.test(cell(row, 'text')) ? [{ label: 'Open PDF', icon: 'book-open', act: () => { location.href = 'reader.html'; } }] : []), ...refRows()], row);
    });
  });
  table.tBodies[0].addEventListener('keydown', event => {
    const seen = rows.filter(row => !row.hidden), i = seen.indexOf(selected);
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') { event.preventDefault(); many(seen); return; }
    if (picked().length > 1 && event.key === 'Delete') { removeMany(); return; }
    const next = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: seen.length - 1 }[event.key];
    if (seen[next]) { event.preventDefault(); select(seen[next]); seen[next].focus(); }
    else if (event.key === 'Enter') location.href = 'reader.html';
    else if (event.key.toLowerCase() === 'e' && !readOnly(selected)) { event.preventDefault(); edit(); }
    else if (event.key === 'Delete' && !readOnly(selected)) remove();
  });

  /* ---------- exclude and delete (ADR-0058, remove-dialogs.js) ---------- */
  /* What left the library has no details here until it is back. */
  new MutationObserver(() => {
    const away = !!$('ref-notice').querySelector('.rm-undo');
    [...$('ref-body').children].forEach(part => { if (part.id !== 'ref-notice') part.style.display = away ? 'none' : ''; });
  }).observe($('ref-notice'), { childList: true, subtree: true });
  const exclude = dependants => RemoveDialogs.exclude($('ref-notice'), { library: 'thesis', dependants });
  const remove = () => RemoveDialogs.confirm({
    kind: 'delete', title: cell(selected, 'title'), library: 'thesis', from: $('ref-more'),
    onConfirm: () => {
      if (location.hash === '#delete-refused') return { ok: false, message: 'Not deleted. Claims C-004 and C-011 rest on this reference. Settle them first, or exclude it instead.' };
      notice('Deleted. Your notes stay in the project.');
      return { ok: true };
    }
  });

  /* ---------- history, merge, split ---------- */
  function historyDialog() {
    const ref = REFS[selected.dataset.ref];
    const list = [
      ['DOI', 'none', '10.1016/j.compstruct.2019.04.071', 'You', '2026-10-31 11:04'],
      ['Year', '2018', '2019', 'You', '2026-10-31 11:02'],
      ['Venue', 'Comp. Struct.', 'Composite Structures', 'Crossref', '2026-10-24 09:14'],
      ref.merged && ['Records', '1', '2 joined', 'You', '2026-05-08 16:20']
    ].filter(Boolean);
    dialog('ref-history', {
      title: 'History of this reference', icon: 'history', wide: true, note: esc(cell(selected, 'title')),
      body: '<table class="table is-wrap lb-history" aria-label="Changes, newest first"><colgroup><col style="width:74px"><col><col><col style="width:128px"><col style="width:92px"></colgroup><thead><tr><th scope="col">Field</th><th scope="col">Before</th><th scope="col">After</th><th scope="col">Who</th><th scope="col"><span class="sr-only">Action</span></th></tr></thead><tbody>' +
        list.map(([field, from, to, who, when]) => '<tr><th scope="row">' + field + '</th><td class="muted">' + from + '</td><td>' + to + '</td><td>' + who + '<span class="cell-meta">' + when + '</span></td><td>' + (readOnly(selected) || field === 'Records' || from === 'none' ? '' : '<button class="btn btn-sm btn-ghost" type="button" aria-label="Use again: ' + from + ' as ' + field + '">Use again</button>') + '</td></tr>').join('') +
        '</tbody></table><p class="meta">Added from papers/fatigue.bib on ' + cell(selected, 'added') + '. Every value it ever had is kept.</p>'
    }).openFrom($('ref-more'));
  }
  function mergeDialog() {
    const d = dialog('ref-merge', {
      title: 'Merge with another reference', icon: 'merge', wide: true, note: 'For one work that is in thesis twice. Notes, files and claims of both stay, and you can split them again.',
      body: '<label class="field-label" for="merge-find">The other reference</label><div class="field">' + icon('search') + '<input class="input" id="merge-find" type="search" value="stiffness degradation glass"></div>' +
        '<ul class="choices lb-pick"><li><label class="choice"><input type="radio" name="merge" checked><span><b>Stiffness degradation model for glass fibre joints</b><span class="meta">Okonkwo · 2018 · Conference paper · same first author</span></span></label></li></ul>' +
        '<h3 class="ref-label">They differ in 3 fields. Keep:</h3><table class="table is-wrap lb-differ" aria-label="Fields that differ"><tbody>' +
        [['Title', 'A stiffness-degradation model for glass-fibre adhesive joints…', 'Stiffness degradation model for glass fibre joints'], ['Year', '2019', '2018'], ['Kind', 'Journal article', 'Conference paper']].map(([field, a, b], i) =>
          '<tr><th scope="row">' + field + '</th><td><label><input type="radio" name="keep' + i + '" checked> ' + a + '</label></td><td><label><input type="radio" name="keep' + i + '"> ' + b + '</label></td></tr>').join('') +
        '</tbody></table><p class="lb-warn">' + icon('alert') + 'C-011 cites the other record. Its check of the passage has to be done again.</p>',
      actions: [{ label: 'Cancel' }, { label: 'Merge', primary: true, act: () => notice('Merged. <a href="#split">Split them again</a>') }]
    });
    d.openFrom($('ref-more'));
  }
  function splitDialog() {
    dialog('ref-split', {
      title: 'Split into 2 records?', icon: 'split', note: 'You joined them on 2026-05-08. Each record goes back to what it was.',
      body: '<ul class="dialog-list lb-records"><li><span><b>Environmental ageing and bond-line fatigue: a review of test standards</b><span class="meta">2017 · J. Adhes. Sci. Technol. · keeps the 2 notes made since</span></span></li><li><span><b>Test standards for bonded joints after ageing</b><span class="meta">2015 · Report · 1 PDF</span></span></li></ul>',
      actions: [{ label: 'Cancel' }, { label: 'Split', primary: true, act: () => notice('Split. Both records are in thesis.') }]
    }).openFrom($('ref-more'));
  }

  /* ---------- the retraction suggestion (ADR-0020) ---------- */
  const card = $('retraction'), haverkamp = rows.find(row => row.dataset.ref === 'haverkamp');
  function decide(accepted) {
    haverkamp.querySelector('.lb-mark')?.remove();
    if (accepted) haverkamp.querySelector('.cell-lead').insertAdjacentHTML('beforeend', '<span class="chip chip-refuted lb-mark" title="Retracted: accepted by you today">' + icon('x-circle') + 'Retracted</span>');
    if (accepted) haverkamp.dataset.retraction = 'yes'; else delete haverkamp.dataset.retraction;
    select(haverkamp); showTab('panel-reference');
    if (!accepted) notice('Not marked. Your reason is kept in its history.');
  }
  card.addEventListener('click', event => {
    const button = event.target.closest('[data-act]');
    if (!button) return;
    if (button.dataset.act === 'accept') return decide(true);
    const reason = $('retraction-reason');
    if (reason.hidden) { reason.hidden = false; button.textContent = 'Reject'; button.disabled = true; $('retraction-why').focus(); } else decide(false);
  });
  $('retraction-why').addEventListener('input', event => { card.querySelector('[data-act="reject"]').disabled = !event.target.value.trim(); });

  /* ---------- the DOI found by a title (ADR-0010: a title match only proposes) ---------- */
  $('doi-match').addEventListener('click', event => {
    const answer = event.target.closest('[data-answer]')?.dataset.answer;
    if (!answer) return;
    delete selected.dataset.doiMatch;
    if (answer === 'yes') REFS[selected.dataset.ref].doi = '10.5555/em.2022.118';
    select(selected); showTab('panel-reference');
    notice(answer === 'yes' ? 'The DOI is added.' : 'Not added. This work is not suggested again.');
  });

  /* ---------- Complete this library: one action, one list of progress ---------- */
  const WORK = [
    { id: 'details', label: 'Missing details', ready: '12 references lack an author, a venue or an abstract', run: ['8 of 12', 66], now: '7 completed, 1 not in any source', done: '11 completed, 1 not in any source' },
    { id: 'dois', label: 'DOIs', ready: '6 references have none', run: ['6 of 6', 100], done: '3 found. 2 match only by title: <a href="#doi">confirm them</a>. 1 not found' },
    { id: 'texts', label: 'Full texts', ready: '31 references have no PDF; 2 cannot be looked up', run: ['12 of 29', 41], now: '5 stored, 4 have no open copy, 2 to open yourself, 1 failed', done: '14 stored, 9 have no open copy, 5 to open yourself, 1 failed' },
    { id: 'counts', label: 'Citation counts', ready: 'Read on 2026-10-24', run: ['Waiting', 0], done: '204 of 214 read from OpenAlex today' },
    { id: 'retractions', label: 'Retractions', ready: '10 references were never checked', run: ['Waiting', 0], done: '204 checked with Crossref, 1 reported; 10 have no DOI and stay <b>not checked</b>' }
  ];
  const yourself = many => '<details class="ref-fold lb-yourself" open><summary>' + icon('chevron-right', 'i-sm twisty') + '<span class="label">Open these yourself</span><span class="meta">' + many + '</span></summary><p class="meta">Their sites ask for a sign-in or a robot check. Open the page, then attach the file it gives you.</p><ul class="dialog-list">' +
    [['Modeling and control of a 15 MW reference turbine', 'Robot check'], ['Multi-objective laminate stacking optimisation', 'Sign-in'], ['Peel stresses in thick bond lines', 'Sign-in'], ['Moisture uptake of epoxy pastes', 'Robot check'], ['Crack arrest in bonded stiffeners', 'Sign-in']].slice(0, many).map(([title, why]) =>
      '<li><span class="fta-ref"><span class="fta-t">' + title + '</span><span class="meta">' + why + '</span></span><button class="btn btn-ghost btn-sm" type="button">' + icon('external') + 'Open</button><button class="btn btn-ghost btn-sm" type="button">' + icon('upload') + 'Attach…</button></li>').join('') + '</ul></details>';
  function complete(state) {
    const all = scope === 'all', running = state === 'running' || state === 'waiting', done = state === 'done' || state === 'cancelled';
    const line = work => {
      const [words, pct] = state === 'cancelled' && work.run[1] === 0 ? ['Not started', 0] : work.run;
      if (state === 'ready') return '<label class="lb-step"><input type="checkbox" checked><span class="lb-step-text"><b>' + work.label + '</b><span class="meta">' + work.ready + '</span></span></label>';
      if (state === 'done') return '<div class="lb-step">' + icon('check-circle') + '<span class="lb-step-text"><b>' + work.label + '</b><span class="meta">' + work.done + '</span></span></div>';
      if (state === 'offline') return '<div class="lb-step">' + icon('minus-circle') + '<span class="lb-step-text"><b>' + work.label + '</b><span class="meta">Nothing was asked</span></span></div>';
      return '<div class="lb-step">' + icon(pct === 100 ? 'check-circle' : 'clock') + '<span class="lb-step-text"><b>' + work.label + '</b><span class="meta">' + (pct === 100 ? work.done : work.now || words) + '</span></span>' +
        (pct && pct < 100 ? '<span class="progress" role="progressbar" aria-label="' + work.label + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><span style="width:' + pct + '%"></span></span><span class="meta tnum lb-of">' + words + '</span>' : '') + '</div>';
    };
    const lead = {
      ready: 'New references with a DOI are completed automatically. This asks for what is still missing. It never goes around a paywall or a robot check.',
      running: 'You can close this. It goes on, and <b>For you</b> shows how far it is.', waiting: 'You can close this. It goes on, and <b>For you</b> shows how far it is.',
      done: 'Finished. What failed is still missing: a service did not answer, or its answer could not be read. Do this again later to try it.', cancelled: 'Stopped. What was found stays; running it again skips it.', offline: ''
    }[state];
    const d = dialog('fta', {
      title: all ? 'Complete your libraries' : 'Complete this library', icon: 'download', wide: true, note: lead,
      body: (state === 'waiting' ? '<div class="notice is-warn" role="status">' + icon('lock') + '<div><p><b>Waiting for you.</b> onlinelibrary.wiley.com asks if you are a robot. Answer in the window that opened; its 6 references then go on by themselves.</p><button class="btn btn-sm" type="button">Skip this site</button></div></div>' : '') +
        (state === 'offline' ? '<div class="notice is-error" role="alert">' + icon('alert') + '<p>The network is off for this project, so nothing was looked up.</p></div>' : '') +
        '<div class="lb-steps" role="group" aria-label="What is missing">' + WORK.map(line).join('') + '</div>' +
        (running ? yourself(2) : done ? yourself(state === 'done' ? 5 : 2) : '') + (all && state === 'ready' ? '<p class="meta">Lab shared is read-only and is left out.</p>' : ''),
      actions: state === 'ready' ? [{ label: 'Cancel' }, { label: 'Start', primary: true, id: 'fta-start', act: () => { setTimeout(() => complete('running')); } }] : running ? [{ label: 'Stop', id: 'fta-cancel', act: () => { setTimeout(() => complete('cancelled')); } }] : [{ label: 'Close' }]
    });
    d.classList.add('fta');
    d.openFrom($('lib-more'));
  }

  /* ---------- Add a reference ---------- */
  function addReference(state = 'ask') {
    const work = '<p class="lb-found-t"><b>Cohesive-zone calibration under spectrum loading in joints</b></p><p class="meta">Ruiz et al. · 2020 · Int. J. Fatigue · 10.5555/ijf.2020.014</p>';
    const answer = {
      ask: '',
      found: '<div class="lb-found" role="status">' + work + '<div class="lb-field"><label for="add-to">Add to</label><select class="select" id="add-to"><option>thesis</option><option>Review 2024</option></select></div></div>',
      known: '<div class="lb-found" role="status">' + work + '<p class="lb-warn">' + icon('info') + 'It is already in thesis. Nothing to add.</p></div>',
      nothing: '<div class="lb-found" role="status"><p>' + icon('alert') + ' No source knows this. Check it, or <button class="btn btn-sm btn-ghost" type="button" data-type>type the reference yourself</button></p></div>'
    }[state];
    const d = dialog('add-ref', {
      title: 'Add a reference', icon: 'plus',
      body: '<label class="field-label" for="add-find">DOI, ISBN, arXiv number, link or title</label><div class="lb-find"><input class="input" id="add-find" autocomplete="off"' + (state === 'ask' ? '' : ' value="' + (state === 'nothing' ? '10.5555/unknown' : '10.5555/ijf.2020.014') + '"') + '><button class="btn" type="button" id="add-go">Find</button></div>' + answer,
      actions: state === 'found' ? [{ label: 'Cancel' }, { label: 'Add', primary: true }] : [{ label: state === 'known' ? 'Close' : 'Cancel' }, ...(state === 'ask' ? [{ label: 'Type it yourself…', act: () => { setTimeout(edit); } }] : [])]
    });
    d.querySelector('#add-go').onclick = () => addReference({ '10.5555/unknown': 'nothing', '10.1016/j.compstruct.2019.04.071': 'known' }[d.querySelector('#add-find').value.trim()] || 'found');
    d.querySelector('#add-find').onkeydown = event => { if (event.key === 'Enter') d.querySelector('#add-go').click(); };
    const type = d.querySelector('[data-type]');
    if (type) type.onclick = () => { d.close(); edit(); };
    d.openFrom($('lib-add'));
  }
  const importBib = () => { location.href = 'imports-inbox.html#imported'; };
  const addMenu = [...document.querySelectorAll('#lib-add-menu .menu-item')];
  const addRow = text => addMenu.find(item => item.textContent.includes(text));
  addRow('Add a reference')?.addEventListener('click', event => { event.preventDefault(); $('lib-add').click(); addReference(); });
  addRow('.bib')?.addEventListener('click', event => { event.preventDefault(); importBib(); });
  $('empty-add').onclick = () => addReference(); $('empty-bib').onclick = importBib; $('empty-zotero').onclick = () => { location.hash = '#zotero'; }; $('empty-endnote').onclick = () => { location.hash = '#endnote'; };

  /* ---------- Import from EndNote: first its file, then what it has; nothing is written in EndNote ---------- */
  function endnote(state = 'start') {
    const chosen = state === 'ready' || state === 'away';
    const says = text => '<div class="notice is-warn" role="status">' + icon('alert') + '<div><p>' + text + '</p></div></div>';
    const file = '<div class="lb-field"><span>Library of EndNote</span><span class="lb-folder"><span class="trunc" id="en-file"' + (chosen || state === 'old' ? ' title="~/Documents/Thesis.enl">~/Documents/Thesis.enl' : '>A file .enl or .enlx, or the XML that it exports') + '</span><button class="btn btn-sm" type="button" id="en-choose">Choose file…</button></span></div>';
    const body = file + (state === 'old' ? says('This library was made by an older EndNote, which keeps it in another form. In EndNote: File › Export, as XML. Then choose that file here.') : '') +
      (chosen ? '<div class="lb-field"><label for="en-to">Add to</label><select class="select" id="en-to"><option>thesis</option><option>Review 2024</option></select></div><div class="choices"><label class="choice"><input type="checkbox"' + (state === 'away' ? ' disabled' : ' checked') + '><span><b>Copy the PDFs</b><span class="meta">' + (state === 'away' ? '96 references have one, and they are not beside the file. Put the folder Thesis.Data next to it.' : '96 references have one. They stay in EndNote too.') + '</span></span></label><label class="choice"><input type="checkbox" checked><span><b>Copy the research notes</b><span class="meta">14 references have some.</span></span></label></div>' : '');
    const d = dialog('endnote', {
      title: 'Import from EndNote', icon: 'book-open', body,
      note: 'What is read waits in Documents to review. EndNote is not changed.',
      actions: [{ label: 'Cancel' }].concat(chosen ? [{ label: 'Read 181 references', primary: true, act: () => { location.href = 'imports-inbox.html#from-zotero'; } }] : [])
    });
    d.openFrom($('lib-add'));
    $('en-choose').addEventListener('click', () => { d.close(); setTimeout(() => endnote('ready')); });
  }
  addRow('EndNote')?.addEventListener('click', event => { event.preventDefault(); $('lib-add').click(); endnote(); });

  /* ---------- Import from Zotero: what is read waits in Documents to review; nothing is written in Zotero ---------- */
  function zotero(state = 'ready') {
    const again = state === 'again';
    const says = (text, more) => '<div class="notice is-warn" role="status">' + icon('alert') + '<div><p>' + text + '</p>' + (more ? '<p class="meta">' + more + '</p>' : '') + '</div></div>';
    const choice = (type, name, on, label, meta) => '<label class="choice"><input type="' + type + '" name="' + name + '"' + (on ? ' checked' : '') + '><span><b>' + label + '</b><span class="meta">' + meta + '</span></span></label>';
    const field = (id, label, options) => '<div class="lb-field"><label for="' + id + '">' + label + '</label><select class="select" id="' + id + '">' + options.map(option => '<option>' + option + '</option>').join('') + '</select></div>';
    const body = {
      closed: says('Zotero does not answer. Open it and try again.'),
      forbidden: says('Zotero does not let other programs read it.', 'In Zotero: Settings › Advanced › Allow other applications on this computer to communicate with Zotero.'),
      reading: '<p role="status">80 of 214 references</p><span class="progress" role="progressbar" aria-label="Reading Zotero…" aria-valuemin="0" aria-valuemax="214" aria-valuenow="80"><span style="width:37%"></span></span><p class="meta">You can close this: it goes on. If you stop it, what was read stays.</p>'
    }[state] || field('zt-place', 'What to read', ['My Library (214)', '\u2003Thesis (86)', '\u2003\u2003Creep (12)', 'Joints group (40)']) + field('zt-to', 'Add to', ['thesis', 'Review 2024']) +
      '<div class="choices">' + (again ? choice('radio', 'zt-what', true, 'New or changed', '8 since 12 October') + choice('radio', 'zt-what', false, 'Everything', '214 references') : '') + choice('checkbox', 'zt-pdfs', true, 'Copy the PDFs', 'They stay in Zotero too') + choice('checkbox', 'zt-notes', true, 'Copy the notes and the marks on the PDFs', 'They are yours to change here') + choice('checkbox', 'zt-themes', true, 'Make themes of the collections', 'Each reference has the theme of its collection. They are in Library › Themes') + '</div>';
    const d = dialog('zotero', {
      title: 'Import from Zotero', icon: 'book-open', body,
      note: state === 'closed' || state === 'forbidden' ? '' : 'What is read waits in Documents to review. Zotero is not changed.',
      actions: state === 'reading' ? [{ label: 'Stop' }] : [{ label: 'Cancel' }, state === 'closed' || state === 'forbidden' ? { label: 'Try again', primary: true, act: () => { setTimeout(zotero); } } : { label: again ? 'Read 8 references' : 'Read 214 references', primary: true, act: () => { location.href = 'imports-inbox.html#from-zotero'; } }]
    });
    d.openFrom($('lib-add'));
  }
  addRow('Zotero')?.addEventListener('click', event => { event.preventDefault(); $('lib-add').click(); zotero(); });

  /* ---------- states ---------- */
  const byRef = name => rows.find(row => row.dataset.ref === name);
  function show() {
    const hash = location.hash.slice(1);
    const waiting = hash === 'empty-waiting', empty = waiting || hash === 'empty';
    $('empty-waiting').hidden = $('empty-review').hidden = !waiting; $('empty-start').hidden = waiting; $('empty-add').classList.toggle('btn-primary', !waiting);
    document.querySelector('.table-scroll').hidden = empty; document.querySelector('.toolbar').hidden = empty; $('lib-empty').hidden = !empty;
    if (empty && !waiting) document.querySelector('.tree-row[href="imports-inbox.html"] .trail')?.replaceChildren();
    if (empty || hash === 'none') return select(null);
    const start = { retraction: 'haverkamp', concern: 'haverkamp', retracted: 'haverkamp', doi: 'lindqvist', 'not-enriched': 'lindqvist', failed: 'lindqvist', offline: 'lindqvist', 'no-fulltext': 'lindqvist', 'citing-no-doi': 'lindqvist', split: 'moreau' }[hash];
    if (hash === 'concern') {
      const row = byRef('haverkamp'), chip = row.querySelector('.lb-mark');
      row.dataset.retraction = 'concern';
      if (chip) { chip.title = 'Its journal warns that what it says may not hold.'; chip.lastChild.textContent = 'Expression of concern'; }
    }
    if (hash === 'doi') { byRef('lindqvist').dataset.doiMatch = 'yes'; document.querySelector('dialog[open]')?.close(); }
    if (hash === 'to-read' || hash === 'read') byRef('okonkwo').dataset.reading = hash.replace('-', '_');
    select(start ? byRef(start) : selected || byRef('okonkwo'));
    if (hash.startsWith('many')) {
      many(['okonkwo', 'haverkamp', 'moreau'].map(byRef));
      if (hash === 'many-delete') removeMany();
      if (hash === 'many-menu') { const at = byRef('haverkamp').getBoundingClientRect(); contextMenu(new MouseEvent('contextmenu', { clientX: at.left + 200, clientY: at.top + 12 }), 'These references', manyRows, byRef('haverkamp')); }
    }
    F.reading.value = hash === 'reading-list' ? 'to_read' : F.reading.value;
    if (hash === 'library-menu') { const row = items.find(item => item.dataset.scope === 'thesis'), at = row.getBoundingClientRect(); row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: at.left + 60, clientY: at.top + 12 })); }
    if (hash === 'reading-list') { ['okonkwo', 'whitfield', 'moreau'].forEach(name => { byRef(name).dataset.reading = 'to_read'; }); apply(); items.forEach(item => item.setAttribute('aria-selected', 'false')); document.querySelector('.sidepanel [href$="#reading-list"]').setAttribute('aria-current', 'page'); }
    if (hash === 'export') $('lib-more').click();
    if (hash === 'retraction' || hash === 'doi') showTab('panel-review');
    if (hash === 'retracted') decide(true);
    if (hash.startsWith('citing')) paintCiting(hash.slice(7) || 'ask');
    if (hash === 'filters') filterPopover.set(true);
    if (hash === 'ref-menu' || hash === 'remove-menu') $('ref-more').click();
    if (hash === 'two-pdfs') { $('ref-details').open = true; if (!$('ft-pdf-2')) $('ft-chips').innerHTML = [1, 2].map(n => '<a class="chip" id="ft-pdf-' + n + '" href="reader.html">' + icon('paperclip') + 'PDF ' + n + '</a>').join(''); }
    if (hash === 'two-files') { $('ref-details').open = true; if (!$('ft-xml')) $('ft-chips').insertAdjacentHTML('beforeend', '<span class="chip" id="ft-xml">' + icon('paperclip') + 'XML attached</span>'); }
    if (/^(complete|get-full-texts|enrich-library)/.test(hash)) complete({ running: 'running', waiting: 'waiting', done: 'done', cancelled: 'cancelled', failed: 'offline', offline: 'offline' }[hash.split('-').pop()] || (hash === 'complete' ? 'ready' : 'running'));
    if (hash.startsWith('add-')) addReference({ 'add-found': 'found', 'add-known': 'known', 'add-nothing': 'nothing' }[hash]);
    if (hash.startsWith('zotero')) zotero(hash.split('-')[1]);
    if (hash.startsWith('endnote')) endnote(hash.split('-')[1]);
    if (hash === 'history') historyDialog();
    if (hash === 'merge') mergeDialog();
    if (hash === 'split') splitDialog();
    if (hash === 'exclude-refused') exclude();
    if (hash === 'excluded' || hash === 'excluded-dependants') exclude(RemoveDialogs.SAMPLE_DEPENDANTS);
    if (hash === 'delete' || hash === 'delete-refused') { remove(); if (hash === 'delete-refused') $('rm-confirm').click(); }
  }
  /* The keywords of the shown reference: chosen one by one, then added to the project together. */
  const kwList = $('kw-list'), kwAdd = $('kw-add');
  const chosen = () => [...kwList.querySelectorAll('button.chip[aria-pressed="true"]')];
  kwList.addEventListener('click', event => {
    const chip = event.target.closest('button.chip');
    if (!chip) return;
    chip.setAttribute('aria-pressed', String(chip.getAttribute('aria-pressed') !== 'true'));
    kwAdd.disabled = !chosen().length;
    kwAdd.textContent = chosen().length ? 'Add ' + chosen().length + ' to project keywords' : 'Add to project keywords';
  });
  kwAdd.addEventListener('click', () => {
    chosen().forEach(chip => { chip.closest('li').innerHTML = '<span class="chip chip-selected" title="In the project’s keywords">' + icon('check') + esc(chip.textContent.trim()) + '</span>'; });
    kwAdd.disabled = true; kwAdd.textContent = 'Add to project keywords';
  });
  const more = document.querySelector('.abstract-more');
  more.addEventListener('click', () => {
    const open = more.getAttribute('aria-expanded') === 'true';
    $('abstract-text').classList.toggle('is-clamped', open);
    more.setAttribute('aria-expanded', String(!open));
    more.firstChild.nodeValue = open ? 'Show more' : 'Show less';
  });

  apply();
  show();
  window.addEventListener('hashchange', show);
})();

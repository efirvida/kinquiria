/* Library side panel: ONE source for every screen of the Library activity (library, library-manager,
   folder-import, library-bibliometrics, keywords, vocabulary-map, keyword-review, taxonomy, discover).
   A page writes <aside class="sidepanel" aria-label="Library side panel" data-current="…"></aside>
   followed by <script src="library-sidepanel.js"></script>. data-current: references | imports | keywords |
   review | taxonomy | vocabulary-map | discover. Counts (identity.md, Side panel counts): a row's number counts what it
   opens (.badge-count); only what waits for a person uses the teal chip. The app renders it once
   (LibrarySwitcher), so it never changes between views. Needs shared-ui.js (SharedUI.popover). */
(() => {
  const aside = document.currentScript.previousElementSibling;
  if (!aside || !aside.classList.contains('sidepanel')) return;
  aside.innerHTML = `
      <div class="panel-head">
        <h2 class="panel-title">Library</h2>
        <div class="menu-anchor">
          <button class="btn btn-ghost btn-icon btn-sm" type="button" id="lib-add" aria-haspopup="menu" aria-expanded="false" aria-controls="lib-add-menu" aria-label="Add to the library" title="Add to the library"><svg class="i" aria-hidden="true"><use href="#i-plus"/></svg></button>
          <div class="menu" id="lib-add-menu" role="menu" aria-label="Add to the library" hidden>
            <a class="menu-item" role="menuitem" href="library.html#add-reference"><svg class="i" aria-hidden="true"><use href="#i-plus"/></svg>Add a reference…</a>
            <a class="menu-item" role="menuitem" href="imports-inbox.html#imported"><svg class="i" aria-hidden="true"><use href="#i-upload"/></svg>Import references (.bib, .ris)…</a>
            <a class="menu-item" role="menuitem" href="library.html#zotero"><svg class="i" aria-hidden="true"><use href="#i-book-open"/></svg>Import from Zotero…</a>
            <a class="menu-item" role="menuitem" href="library.html#endnote"><svg class="i" aria-hidden="true"><use href="#i-book-open"/></svg>Import from EndNote…</a>
            <a class="menu-item" role="menuitem" href="folder-import.html"><svg class="i" aria-hidden="true"><use href="#i-folder-open"/></svg>Import a folder of PDFs…</a>
            <a class="menu-item" role="menuitem" href="reviews.html#new"><svg class="i" aria-hidden="true"><use href="#i-list-checks"/></svg>Systematic review…</a>
            <div class="menu-sep" role="separator"></div>
            <a class="menu-item" role="menuitem" href="library-manager.html#libraries"><svg class="i" aria-hidden="true"><use href="#i-library"/></svg>Manage libraries…</a>
          </div>
        </div>
      </div>
      <div class="panel-body">
        <div class="panel-section">
          <div class="section-label">Libraries</div>
          <ul class="tree" role="tree" aria-label="Libraries">
            <li class="tree-row" role="treeitem" aria-level="1" aria-selected="true" tabindex="0" data-scope="all" data-total="1296"><span class="twisty-gap"></span><svg class="i" aria-hidden="true"><use href="#i-library"/></svg><span class="label">All libraries</span><span class="trail"><span class="badge-count">1,296</span></span></li>
            <li class="tree-row" role="treeitem" aria-level="1" aria-expanded="false" aria-selected="false" tabindex="-1" data-scope="thesis" data-total="214"><svg class="i twisty" aria-hidden="true"><use href="#i-chevron-right"/></svg><svg class="i" aria-hidden="true"><use href="#i-library"/></svg><span class="label">thesis</span><span class="trail"><span class="badge-count">214</span></span></li>
            <!-- Example document kinds, using Bibliometrics' classification and labels. Only present kinds appear.
                 While loading: one unavailable child labelled “Loading document types…”.
                 On failure: “Document types unavailable”, with the server reason in words. -->
            <li class="tree-row literature-collection" role="treeitem" aria-level="2" aria-selected="false" tabindex="-1" data-scope="thesis" data-work-kind="article" data-total="148" hidden><span class="twisty-gap"></span><svg class="i" aria-hidden="true"><use href="#i-folder"/></svg><span class="label">Journal article</span><span class="trail"><span class="badge-count">148</span></span></li>
            <li class="tree-row literature-collection" role="treeitem" aria-level="2" aria-selected="false" tabindex="-1" data-scope="thesis" data-work-kind="book" data-total="32" hidden><span class="twisty-gap"></span><svg class="i" aria-hidden="true"><use href="#i-folder"/></svg><span class="label">Book</span><span class="trail"><span class="badge-count">32</span></span></li>
            <li class="tree-row literature-collection" role="treeitem" aria-level="2" aria-selected="false" tabindex="-1" data-scope="thesis" data-work-kind="preprint" data-total="22" hidden><span class="twisty-gap"></span><svg class="i" aria-hidden="true"><use href="#i-folder"/></svg><span class="label">Preprint</span><span class="trail"><span class="badge-count">22</span></span></li>
            <li class="tree-row literature-collection" role="treeitem" aria-level="2" aria-selected="false" tabindex="-1" data-scope="thesis" data-work-kind="chapter" data-total="12" hidden><span class="twisty-gap"></span><svg class="i" aria-hidden="true"><use href="#i-folder"/></svg><span class="label">Book chapter</span><span class="trail"><span class="badge-count">12</span></span></li>
            <li class="tree-row" role="treeitem" aria-level="1" aria-expanded="false" aria-selected="false" tabindex="-1" data-scope="group-shared" data-total="1082" title="Read-only"><svg class="i twisty" aria-hidden="true"><use href="#i-chevron-right"/></svg><svg class="i" aria-hidden="true"><use href="#i-library"/></svg><span class="label">Lab shared</span><span class="trail"><svg class="i" aria-hidden="true" title="Read-only"><use href="#i-lock"/></svg><span class="badge-count">1,082</span></span></li>
            <li class="tree-row literature-collection" role="treeitem" aria-level="2" aria-selected="false" tabindex="-1" data-scope="group-shared" data-work-kind="article" data-total="1000" hidden><span class="twisty-gap"></span><svg class="i" aria-hidden="true"><use href="#i-folder"/></svg><span class="label">Journal article</span><span class="trail"><span class="badge-count">1,000</span></span></li>
            <li class="tree-row literature-collection" role="treeitem" aria-level="2" aria-selected="false" tabindex="-1" data-scope="group-shared" data-work-kind="book" data-total="82" hidden><span class="twisty-gap"></span><svg class="i" aria-hidden="true"><use href="#i-folder"/></svg><span class="label">Book</span><span class="trail"><span class="badge-count">82</span></span></li>
          </ul>
          <nav class="tree" aria-label="To read, and themes">
            <a class="tree-row" href="library.html#reading-list"><svg class="i" aria-hidden="true"><use href="#i-bookmark"/></svg><span class="label">To read</span><span class="trail"><span class="badge-count" title="3 references to read">3</span></span></a>
            <a class="tree-row" href="taxonomy.html"><svg class="i" aria-hidden="true"><use href="#i-list-tree"/></svg><span class="label">Themes</span><span class="trail"><span class="badge-count" title="9 themes">9</span></span></a>
          </nav>
        </div>
        <details class="panel-section is-folded">
          <summary class="section-label"><svg class="i i-sm twisty" aria-hidden="true"><use href="#i-chevron-right"/></svg><span class="label">Vocabulary</span><span class="chip chip-selected" title="16 proposals wait for a person">16</span></summary>
          <nav class="tree" aria-label="Vocabulary">
            <a class="tree-row" href="keywords.html"><svg class="i" aria-hidden="true"><use href="#i-tag"/></svg><span class="label">Keywords</span><span class="trail"><span class="badge-count" title="318 keywords">318</span></span></a>
            <a class="tree-row" href="keyword-review.html"><svg class="i" aria-hidden="true"><use href="#i-inbox"/></svg><span class="label">Suggested keywords</span><span class="trail"><span class="chip chip-selected" title="16 proposals wait for a person">16</span></span></a>
            <a class="tree-row" href="vocabulary-map.html"><svg class="i" aria-hidden="true"><use href="#i-scatter"/></svg><span class="label">Vocabulary map</span></a>
          </nav>
        </details>
        <details class="panel-section is-folded">
          <summary class="section-label"><svg class="i i-sm twisty" aria-hidden="true"><use href="#i-chevron-right"/></svg><span class="label">Imports</span><span class="chip chip-selected" title="14 documents wait for a person to add them to a library">14</span></summary>
          <nav class="tree" aria-label="Imports">
            <a class="tree-row" href="imports-inbox.html"><svg class="i" aria-hidden="true"><use href="#i-file-text"/></svg><span class="label">Documents to review</span><span class="trail"><span class="chip chip-selected" title="14 documents wait for a person to add them to a library">14</span></span></a>
          </nav>
        </details>
        <div class="panel-section">
          <div class="section-label">Discover</div>
          <nav class="tree" aria-label="Discover">
            <a class="tree-row" href="discover-search.html#start"><svg class="i" aria-hidden="true"><use href="#i-compass"/></svg><span class="label">Search literature</span></a>
            <a class="tree-row" href="reviews.html#new"><svg class="i" aria-hidden="true"><use href="#i-list-checks"/></svg><span class="label">Systematic review…</span></a>
          </nav>
        </div>
        <details class="panel-section is-folded">
          <summary class="section-label"><svg class="i i-sm twisty" aria-hidden="true"><use href="#i-chevron-right"/></svg><span class="label">Saved searches</span><span class="chip chip-selected" title="3 new results and 2 changed since the last visit">3 new, 2 changed</span></summary>
          <ul class="tree" aria-label="Saved searches">
            <li class="tree-row"><svg class="i" aria-hidden="true"><use href="#i-bookmark"/></svg><span class="label">cohesive zone fatigue, 2019+</span><span class="trail"><span class="chip chip-selected" title="3 new results since the last visit">3 new</span></span></li>
            <li class="tree-row"><svg class="i" aria-hidden="true"><use href="#i-bookmark"/></svg><span class="label">scarf repair, review articles</span><span class="trail"><span class="badge-count">17</span></span></li>
            <li class="tree-row"><svg class="i" aria-hidden="true"><use href="#i-bookmark"/></svg><span class="label">rainflow counting joints</span><span class="trail"><span class="badge-count">9</span></span></li>
            <li class="tree-row"><svg class="i" aria-hidden="true"><use href="#i-bookmark"/></svg><span class="label">adhesive ageing standards</span><span class="trail"><span class="badge-count">24</span></span></li>
          </ul>
        </details>
      </div>
`;
  aside.querySelectorAll('details').forEach((d) => { const cur = { keywords: 'keywords.html', review: 'keyword-review.html', taxonomy: 'taxonomy.html', 'vocabulary-map': 'vocabulary-map.html', imports: 'imports-inbox.html' }[aside.dataset.current]; if (cur && d.querySelector(`[href="${cur}"]`)) d.open = true; });
  /* The icons this panel draws, so a page need not carry them: only the ones the page's own sprite lacks are added. */
  const ICONS = {
    'list-checks': '<path d="M10.5 6H21M10.5 12H21M10.5 18H21M3 6l1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/>',
    'bookmark': '<path d="M7 3.5h10a1 1 0 0 1 1 1V21l-6-4-6 4V4.5a1 1 0 0 1 1-1z"/>',
    'chevron-down': '<path d="M6 9l6 6 6-6"/>',
    'chevron-right': '<path d="M9 6l6 6-6 6"/>',
    'compass': '<circle cx="12" cy="12" r="9"/><path d="M15.8 8.2l-2 5.6-5.6 2 2-5.6z"/>',
    'file-text': '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6M9 9h2"/>',
    'folder': '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    'folder-open': '<path d="M3 18V6a1.5 1.5 0 0 1 1.5-1.5H9l2 2.5h6.5A1.5 1.5 0 0 1 19 8.5V10"/><path d="M3.2 18.6l2.1-7.4a1.6 1.6 0 0 1 1.5-1.2H21a.8.8 0 0 1 .8 1l-2 7.2a1.6 1.6 0 0 1-1.5 1.2H4.2"/>',
    'inbox': '<path d="M4 13l2.2-7a1.5 1.5 0 0 1 1.4-1h8.8a1.5 1.5 0 0 1 1.4 1L20 13v4.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><path d="M4 13h4.5l1 2.5h5l1-2.5H20"/>',
    'library': '<path d="M4.5 4v16M9.5 4v16M14 5.5l5 14.5"/>',
    'list-tree': '<path d="M4 5h4M4 5v10a2 2 0 0 0 2 2h2M4 10h4M11 5h9M11 10h9M11 17h9"/>',
    'lock': '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    'plus': '<path d="M12 5v14M5 12h14"/>',
    'scatter': '<circle cx="6" cy="7" r="2"/><circle cx="17.5" cy="6" r="1.5"/><circle cx="14" cy="16" r="3"/><circle cx="5.5" cy="18" r="1.3"/><path d="M7.8 7.6l4.4 6.4M15.6 7.3l-1 5.6M6.7 17.5l4.3-.9"/>',
    'tag': '<path d="M3.5 4.5a1 1 0 0 1 1-1h6.6a1 1 0 0 1 .7.3l8.4 8.4a1 1 0 0 1 0 1.4l-6.6 6.6a1 1 0 0 1-1.4 0L3.8 11.8a1 1 0 0 1-.3-.7z"/><circle cx="8" cy="8" r="1.3"/>',
    'pencil': '<path d="M4 20l4-1L19.5 7.5a2.1 2.1 0 0 0-3-3L5 16z"/><path d="M14.5 6.5l3 3"/>',
    'file-down': '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 11.5v5.5M9.5 14.8l2.5 2.5 2.5-2.5"/>',
    'x': '<path d="M6 6l12 12M18 6L6 18"/>',
    'upload': '<path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>'
  };
  const missing = Object.keys(ICONS).filter(id => !document.getElementById('i-' + id));
  if (missing.length) document.body.insertAdjacentHTML('afterbegin', '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">' + missing.map(id => '<symbol id="i-' + id + '" viewBox="0 0 24 24">' + ICONS[id] + '</symbol>').join('') + '</svg>');
  const current = aside.dataset.current;
  const links = { imports: 'imports-inbox.html', keywords: 'keywords.html', review: 'keyword-review.html', taxonomy: 'taxonomy.html', 'vocabulary-map': 'vocabulary-map.html', discover: 'discover-search.html#start' };
  if (links[current]) aside.querySelector('a.tree-row[href="' + links[current] + '"]')?.setAttribute('aria-current', 'page');
  /* The library tree: on References the page's own script filters the table. Elsewhere a row opens References with that scope. */
  const params = new URLSearchParams(location.search);
  const scope = params.get('library'), kind = params.get('workKind') || '';
  const items = [...aside.querySelectorAll('[role="treeitem"][data-scope]')];
  if (current !== 'references') {
    items.forEach(item => {
      const here = scope ? item.dataset.scope === scope && (item.dataset.workKind || '') === kind : item.dataset.scope === 'all';
      item.setAttribute('aria-selected', String(here && current === 'references'));
      if (item.dataset.workKind) item.hidden = item.dataset.scope !== scope;
      if (item.dataset.scope !== 'all' && !item.dataset.workKind) {
        item.setAttribute('aria-expanded', String(item.dataset.scope === scope));
        item.querySelector('.twisty use').setAttribute('href', item.dataset.scope === scope ? '#i-chevron-down' : '#i-chevron-right');
      }
      const open = () => { location.href = 'library.html?library=' + encodeURIComponent(item.dataset.scope) + (item.dataset.workKind ? '&workKind=' + encodeURIComponent(item.dataset.workKind) : ''); };
      item.addEventListener('click', open);
      item.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); } });
    });
  }
  /* A right-click on a library: what Manage libraries does with it, where it is. */
  items.filter(item => item.dataset.scope !== 'all' && !item.dataset.workKind).forEach(item => item.addEventListener('contextmenu', event => {
    const manage = hash => () => { location.href = 'library-manager.html' + hash; };
    window.LibraryUI?.contextMenu(event, 'This library', () => [
      { label: 'Rename…', icon: 'pencil', act: manage('#rename') },
      { label: 'Show in file manager', icon: 'folder-open' },
      { label: 'Share…', icon: 'share', act: manage('#share') },
      { label: 'Export library…', icon: 'file-down', act: manage('#export') },
      { sep: true },
      { label: 'Remove from this project…', icon: 'x', act: manage('#remove') }
    ], item);
  }));
  /* "+": everything that adds to the library, in one menu. */
  SharedUI.popover({ button: aside.querySelector('#lib-add'), panel: aside.querySelector('#lib-add-menu'), inside: '.sidepanel .menu-anchor' });
})();

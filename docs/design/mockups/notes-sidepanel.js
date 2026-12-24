/* Side panel of Notes: ONE source for notes.html and map.html.
     <aside class="sidepanel" aria-label="Notes side panel" data-current="all"></aside><script src="notes-sidepanel.js"></script>
   data-current: all (the list, where the section Notes starts folded because the page is that list) | map. Needs note-parts.js. */
(() => {
  const aside = document.currentScript.previousElementSibling;
  const { NOTES, KIND, ic, esc } = NoteParts;
  const inMap = aside.dataset.current === 'map';
  const row = note => '<li role="none"><a class="tree-row" role="treeitem" aria-level="1" aria-selected="false" data-note="' + note.id + '" href="' + (inMap ? '' : 'notes.html') + '#note=' + note.id + '" title="' + KIND[note.kind][1] + (note.on ? ': ' + esc(note.on) : '') + '">'
    + '<svg class="i origin" role="img" aria-label="' + KIND[note.kind][1] + '"><use href="#i-' + KIND[note.kind][0] + '"/></svg><span class="label">' + esc(note.title) + '</span></a></li>';
  aside.innerHTML = '<div class="panel-head"><h2 class="panel-title">Notes</h2><button class="btn btn-ghost btn-icon btn-sm" type="button" id="notes-add" aria-label="New note or map" title="New note or map">' + ic('plus') + '</button></div>'
    + '<div class="panel-body"><ul class="tree" role="tree" aria-label="All project notes"><li role="none"><a class="tree-row" role="treeitem" aria-level="1" aria-selected="' + !inMap + '" href="notes.html">' + ic('file-text') + '<span class="label">All notes</span><span class="trail"><span class="badge-count">' + NOTES.length + '</span></span></a></li></ul>'
    + '<div class="panel-section"><div class="section-label">Maps</div><ul class="tree" role="tree" aria-label="Maps">'
    + '<li role="none"><a class="tree-row" role="treeitem" aria-level="1" aria-selected="' + inMap + '" href="map.html">' + ic('network') + '<span class="label">Why bonded joints fail early</span></a></li>'
    + '<li role="none"><a class="tree-row" role="treeitem" aria-level="1" aria-selected="false" href="map.html">' + ic('network') + '<span class="label">Test programme B3</span></a></li></ul></div>'
    + '<details class="panel-section is-folded"' + (inMap ? ' open' : '') + '><summary class="section-label">' + ic('chevron-right', 'i-sm twisty') + '<span class="label">Notes</span><span class="badge-count">' + NOTES.length + '</span></summary><ul class="tree" role="tree" aria-label="Notes">' + NOTES.map(row).join('') + '</ul></details></div>';
  RowMenu.bind(aside.querySelector('#notes-add'), [
    { label: 'New note…', icon: 'file-text', hint: 'N', run: () => NoteParts.makeNote() },
    { label: 'New map…', icon: 'network', run: () => NoteParts.makeMap() }
  ]);
  aside.addEventListener('contextmenu', event => {
    const one = event.target.closest('[data-note]');
    if (!one) return;
    event.preventDefault();
    RowMenu.open(NoteParts.rows(NoteParts.byId(one.dataset.note), { inMap }), { x: event.clientX, y: event.clientY, from: one, label: 'Note' });
  });
})();

/* map.html: what is around the canvas (map-canvas.js draws it): "+ Add", "…", and Details of the selected card or line.
   #note=<id> selects that note's card (or shows the note with "Add to this map"); #suggestion, #claim, #reference, #line and #nothing select those;
   #add-note, #add-reference, #add-claim, #add-image open the list to choose from. */
(() => {
  const { ic, esc, byId, NOTES, KIND, dialog, details, claim, agent } = NoteParts;
  const cv = document.getElementById('cv'), host = document.getElementById('details');
  const showDock = SharedUI.dockTabs();

  const LISTS = {
    note: ['Add a note', 'Search your notes', NOTES.map(n => [n.title, n.on || 'Note', n.id])],
    reference: ['Add a reference', 'Search your library', [['Okonkwo 2019', 'A stiffness-degradation model for glass-fibre adhesive joints'], ['Whitfield 2021', 'Cohesive-zone calibration for mixed-mode fatigue delamination'], ['Haverkamp 2018', 'Rainflow counting versus cycle-block approaches'], ['Lindqvist 2022', 'Digital image correlation of crack tip fields']]],
    claim: ['Add a claim', 'Search your claims', [['C-004', 'Mean life to failure exceeds the baseline by 30 %'], ['C-007', 'Failure starts at the adhesive interface'], ['C-011', 'Rainflow counting under-predicts damage']]],
    figure: ['Add an image or a file', 'Search the project', [['figures/sn-curve.svg', 'Image'], ['figures/setup.png', 'Image'], ['figures/fractograph-b2-07.png', 'Image'], ['data/coupons.csv', 'Table']]]
  };
  function choose(kind, at) {
    const [title, search, list] = LISTS[kind], p = at || MapCanvas.center();
    dialog({
      title, body: '<div class="field"><svg class="i" aria-hidden="true"><use href="#i-search"/></svg><input class="input" type="search" aria-label="' + search + '" placeholder="' + search + '"></div><div class="np-choices np-pick" role="radiogroup" aria-label="' + title + '">'
        + list.map((row, i) => '<label class="np-choice"><input type="radio" name="np-pick" value="' + i + '"' + (i ? '' : ' checked') + '><span><b>' + esc(row[0]) + '</b><span class="meta">' + esc(row[1]) + '</span></span></label>').join('') + '</div>',
      actions: [{ label: 'Cancel' }, { label: 'Add to the map', kind: 'primary', run: () => {
        const row = list[document.querySelector('[name="np-pick"]:checked').value];
        MapCanvas.add(kind === 'figure' ? 'figure' : kind, p, el => {
          const head = el.querySelector('.nd-head').outerHTML;
          el.innerHTML = head + '<h3>' + esc(row[0]) + '</h3>' + (kind === 'note' ? '' : '<p class="meta">' + esc(row[1]) + '</p>');
          el.setAttribute('aria-label', row[0]);
          if (kind === 'note') { el.dataset.note = row[2]; el.classList.add('is-sourced'); el.querySelector('.nd-head').lastChild.textContent = 'Your note'; }
        });
      } }],
      onOpen: root => root.querySelector('input[type="search"]').addEventListener('input', event => {
        const q = event.target.value.toLowerCase();
        root.querySelectorAll('.np-pick label').forEach(label => { label.hidden = !label.textContent.toLowerCase().includes(q); });
      })
    });
  }

  RowMenu.bind(document.getElementById('map-add'), [
    { label: 'Text', icon: 'type', hint: 'N', run: () => { const n = MapCanvas.add('note', MapCanvas.center()); MapCanvas.edit(n.id); } },
    { label: 'Group', icon: 'frame', run: () => MapCanvas.add('group', MapCanvas.center()) }, '-',
    { label: 'A note…', icon: 'file-text', run: () => choose('note') },
    { label: 'A reference…', icon: 'library', run: () => choose('reference') },
    { label: 'A claim…', icon: 'target', run: () => choose('claim') },
    { label: 'An image or a file…', icon: 'image', run: () => choose('figure') }
  ]);
  const name = document.querySelector('.map-title').textContent;
  RowMenu.bind(document.getElementById('map-more'), [
    { label: 'Suggest connections', icon: 'sparkle', agent: true, run: () => showDock('panel-agent') }, '-',
    { label: 'Rename map…', icon: 'pencil', run: () => dialog({ title: 'Rename map', body: '<div class="dialog-field"><label class="field-label" for="map-name">Name</label><input class="input" id="map-name" value="' + esc(name) + '"></div>', actions: [{ label: 'Cancel' }, { label: 'Rename', kind: 'primary' }] }) },
    { label: 'Delete map…', icon: 'trash', run: () => dialog({ title: 'Delete this map?', body: '<p>It goes to the trash of this computer. The cards that only hold text go with it. Your notes, references and claims stay.</p>', actions: [{ label: 'Cancel' }, { label: 'Delete', kind: 'danger' }] }) }
  ]);

  /* ---------- Details ---------- */
  const NAMES = { note: ['file-text', 'Text'], question: ['help-circle', 'Question'], group: ['frame', 'Group'], reference: ['library', 'Reference'], figure: ['image', 'Image'] };
  let linksOpen = false; /* a folded section stays as the person left it */
  const links = d => '<details class="ref-fold"' + (linksOpen ? ' open' : '') + '><summary>' + ic('chevron-right', 'i-sm twisty') + '<span class="label">Connected to</span><span class="meta">' + (d.links.length || 'nothing yet') + '</span></summary>'
    + (d.links.length ? '<ul class="np-used np-links">' + d.links.map(l => '<li>' + (l.agent ? ic('sparkle', 'ico-agent') : ic('link')) + '<button class="trunc" type="button" data-go="' + l.id + '">' + esc(l.title) + '</button><span class="kind">' + (l.agent ? 'suggested' : esc(l.label)) + '</span></li>').join('') + '</ul>' : '') + '</details>';
  const head = (icon, label) => '<div class="ref-kind"><span class="chip">' + ic(icon) + label + '</span><button class="btn btn-ghost btn-icon btn-sm" type="button" data-more aria-label="Card actions" title="Card actions">' + ic('more') + '</button></div>';
  const ask = '<button class="btn" type="button" data-ask>' + ic('sparkle', 'ico-agent') + 'Ask the agent</button>';

  function draw(d) {
    if (!d) host.innerHTML = '<p class="muted">Select a card or a line to see what it is and what it is connected to.</p>';
    else if (d.type === 'edge') {
      host.innerHTML = '<section class="ref-sec"><div class="ref-kind"><span class="chip">' + ic('link') + 'Line</span></div><p><b>' + esc(d.from) + '</b></p><p class="ref-line">' + (esc(d.label) || 'is connected to') + '</p><p><b>' + esc(d.to) + '</b></p>'
        + '<div class="ref-actions"><button class="btn" type="button" data-label>' + (d.label ? 'Change the words' : 'Add words') + '</button><button class="btn btn-ghost" type="button" data-cut>Delete line</button></div></section>';
      host.querySelector('[data-label]').addEventListener('click', () => MapCanvas.editEdge(d.id));
      host.querySelector('[data-cut]').addEventListener('click', () => MapCanvas.removeEdge(d.id));
    } else if (d.el.dataset.note) details(host, byId(d.el.dataset.note), { inMap: true, extra: links(d) });
    else if (d.kind === 'claim') { claim(host); host.insertAdjacentHTML('beforeend', links(d)); }
    else if (d.kind === 'proposal') {
      host.innerHTML = '<section class="proposal" aria-label="Suggested card"><div class="proposal-head">' + ic('sparkle', 'ico-agent') + '<span class="label">Suggested card</span></div><p><b>' + esc(d.title) + '</b></p><p>It answers the question of this map: if counting drops the order of the blocks, it cannot see the damage the order causes.</p><p class="proposal-where"><a href="reader.html">Haverkamp 2018 · p. 4</a></p>'
        + '<div class="ref-actions"><button class="btn btn-sm btn-primary" type="button" data-yes>Accept</button><button class="btn btn-sm" type="button" data-no>Reject</button></div></section>' + links(d);
      host.querySelector('[data-yes]').addEventListener('click', () => MapCanvas.accept(d.id));
      host.querySelector('[data-no]').addEventListener('click', () => MapCanvas.remove(d.id));
    } else {
      const [icon, label] = NAMES[d.kind] || NAMES.note, body = d.el.querySelector('h3 ~ p:not(.meta)');
      const act = d.kind === 'reference' ? '<a class="btn btn-primary" href="reader.html">Open PDF</a><a class="btn" href="library.html">Open in Library</a>'
        : d.kind === 'figure' ? '<a class="btn" href="notebook.html">Open where it was made</a>' : '<button class="btn" type="button" data-edit>Edit</button>' + ask;
      host.innerHTML = '<section class="ref-sec">' + head(icon, label) + '<h2 class="ref-title">' + esc(d.kind === 'figure' ? d.el.querySelector('.meta')?.textContent || d.title : d.title) + '</h2>' + (d.kind === 'reference' ? '<p class="ref-line">Composite Structures · 2019 · cited by 143</p>' : body ? '<p class="ref-line">' + esc(body.textContent) + '</p>' : '') + '<div class="ref-actions">' + act + '</div></section>' + links(d);
      RowMenu.bind(host.querySelector('[data-more]'), () => MapCanvas.rows(d.id));
      host.querySelector('[data-edit]')?.addEventListener('click', () => MapCanvas.edit(d.id));
      host.querySelector('[data-ask]')?.addEventListener('click', () => showDock('panel-agent'));
    }
    host.querySelectorAll('.np-links').forEach(list => list.parentElement.addEventListener('toggle', event => { linksOpen = event.target.open; }));
    host.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => MapCanvas.select(b.dataset.go)));
    agent(document.getElementById('panel-agent'), { about: [['network', name]].concat(d && d.title ? [['file-text', d.title]] : []), ask: [{ label: 'Suggest connections' }, { label: 'Suggest a card from the library' }, { label: 'What is missing in this map?' }] });
    const id = d && d.el && d.el.dataset.note;
    document.querySelectorAll('.sidepanel [data-note]').forEach(row => row.setAttribute('aria-selected', String(row.dataset.note === id)));
  }
  cv.addEventListener('map:select', event => draw(event.detail));

  function route() {
    const hash = location.hash, note = /^#note=(.+)$/.exec(hash);
    if (note) {
      const card = MapCanvas.find(el => el.dataset.note === note[1]);
      if (card) return MapCanvas.select(card.id);
      const one = byId(note[1]);
      details(host, one, { inMap: true });
      host.querySelector('.ref-actions').insertAdjacentHTML('afterbegin', '<button class="btn btn-primary" type="button" data-put>Add to this map</button>');
      host.querySelector('.ref-actions a').classList.remove('btn-primary');
      host.querySelector('[data-put]').addEventListener('click', () => MapCanvas.add('note', MapCanvas.center(), el => { el.dataset.note = one.id; el.classList.add('is-sourced'); el.innerHTML = '<div class="nd-head">' + ic(KIND[one.kind][0]) + 'Your note</div><h3>' + esc(one.title) + '</h3>'; }));
      document.querySelectorAll('.sidepanel [data-note]').forEach(row => row.setAttribute('aria-selected', String(row.dataset.note === one.id)));
      return;
    }
    /* What a card stands for was retracted: the card says it as the Library does. */
    if (hash === '#retracted') MapCanvas.find(el => el.dataset.id === 'ref').el.querySelector('.nd-head').insertAdjacentHTML('beforeend', '<span class="chip chip-refuted lb-mark" title="You marked it as retracted.">' + ic('x-circle') + 'Retracted</span>');
    const pick = { '#suggestion': 'n-agent', '#claim': 'claim', '#reference': 'ref', '#retracted': 'ref' }[hash];
    if (pick) MapCanvas.select(pick);
    else if (hash === '#line') document.querySelector('.edge-label').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
    else if (hash === '#nothing') draw(null);
    /* A map that was just made. */
    else if (hash === '#blank') { document.querySelectorAll('.node, .edge, .edge-label').forEach((one) => one.remove()); document.querySelector('main .toolbar').insertAdjacentHTML('afterend', '<p class="map-hint">Add a note, a reference, a claim or a figure with Add, and connect them as you see them.</p>'); }
    else if (hash.startsWith('#add-')) choose(hash === '#add-image' ? 'figure' : hash.slice(5));
  }
  window.addEventListener('hashchange', route);
  window.MapPage = { choose, route };
})();

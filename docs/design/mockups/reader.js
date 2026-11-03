/* Reader page: the note card has three states, kept in the address so each can be linked and looked at.
   (none)        the read-only card of the existing note (Edit, Delete…)
   #edit-note    the editor (the Selected passage panel), reached by Edit; Cancel and Save come back
   #delete-note  the read-only card asking to confirm a delete */
(() => {
  const view = document.getElementById('note-view');
  const editor = document.getElementById('note-edit-panel');
  const actions = document.getElementById('note-actions');
  const chip = document.getElementById('note-row-chip');
  const confirm = document.getElementById('note-confirm');
  if (!view || !editor || !actions || !confirm) return;
  const show = () => {
    const state = location.hash;
    const editing = state === '#edit-note';
    view.hidden = editing;
    editor.hidden = !editing;
    confirm.hidden = state !== '#delete-note';
    actions.hidden = state === '#delete-note';
    if (chip) chip.textContent = editing ? 'Editing' : 'Open';
  };
  const go = (hash) => { location.hash = hash; };
  document.getElementById('note-edit').addEventListener('click', () => go('#edit-note'));
  document.getElementById('note-delete').addEventListener('click', () => go('#delete-note'));
  document.getElementById('note-keep').addEventListener('click', () => go('#view-note'));
  editor.querySelectorAll('.dialog-actions .btn').forEach((button) => button.addEventListener('click', () => go('#view-note')));
  window.addEventListener('hashchange', show);
  show();
})();

/* The colour control of the toolbar: a swatch button that opens the five colours; the one chosen is what new highlights get.
   #colour-menu opens it. The swatches of the note card and of the editor pick the colour of that highlight. */
(() => {
  const button = document.getElementById('hl-colour');
  const menu = document.getElementById('hl-colour-menu');
  if (!button || !menu) return;
  const dot = button.querySelector('.rd-dot');
  const set = (open) => {
    menu.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  };
  const check = (group, chosen) => group.querySelectorAll('.rd-swatch').forEach((swatch) => swatch.setAttribute('aria-checked', String(swatch === chosen)));
  button.addEventListener('click', () => set(menu.hidden));
  menu.addEventListener('click', (event) => {
    const swatch = event.target.closest('.rd-swatch');
    if (!swatch) return;
    check(menu, swatch);
    dot.style.setProperty('--sw', swatch.style.getPropertyValue('--sw'));
    dot.style.setProperty('--sw-rule', swatch.style.getPropertyValue('--sw-rule'));
    const name = swatch.getAttribute('aria-label');
    button.setAttribute('aria-label', `Highlight colour: ${name}`);
    button.title = `Highlight colour: ${name}`;
    set(false);
    button.focus();
  });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !menu.hidden) { set(false); button.focus(); } });
  document.addEventListener('mousedown', (event) => { if (!menu.hidden && !menu.contains(event.target) && !button.contains(event.target)) set(false); });
  document.querySelectorAll('.rd-colour-row .rd-swatches').forEach((group) =>
    group.addEventListener('click', (event) => { const swatch = event.target.closest('.rd-swatch'); if (swatch) check(group, swatch); }));
  const fromHash = () => set(location.hash === '#colour-menu');
  window.addEventListener('hashchange', fromHash);
  fromHash();
})();

/* The dock's Reference and Annotations tabs: the PDF's outline and its notes are apart from the reference's own summary.
   (none) the Reference tab    #annotations  the Annotations tab */
(() => {
  const tabs = { reference: document.getElementById('tab-reference'), annotations: document.getElementById('tab-annotations') };
  const panels = { reference: document.getElementById('panel-reference'), annotations: document.getElementById('panel-annotations') };
  if (!tabs.reference || !tabs.annotations || !panels.reference || !panels.annotations) return;
  const show = (which) => {
    Object.keys(tabs).forEach((name) => {
      tabs[name].setAttribute('aria-selected', String(name === which));
      panels[name].hidden = name !== which;
    });
  };
  tabs.reference.addEventListener('click', () => { show('reference'); history.replaceState(null, '', location.pathname + location.search); });
  tabs.annotations.addEventListener('click', () => { show('annotations'); history.replaceState(null, '', '#annotations'); });
  window.addEventListener('hashchange', () => show(location.hash === '#annotations' ? 'annotations' : 'reference'));
  show(location.hash === '#annotations' ? 'annotations' : 'reference');
})();

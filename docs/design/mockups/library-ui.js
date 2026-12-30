/* Small parts shared by the Library pages (library, library-manager, folder-import, imports-inbox, library-bibliometrics,
   reviews). Loaded after shared-ui.js and menu.js, before the page's own script. It only defines window.LibraryUI.
     LibraryUI.icon(name)                 the markup of an icon; the icons a page's sprite lacks are added once.
     LibraryUI.menu(button, label, rows)  a button that opens a menu. rows is a list or a function that returns it, read at every
                                          opening, so the menu shows only what applies to what is selected. A row is
                                          { label, icon, key, act } | { label, icon, sub: [rows] } | { label, checked, act } (stays
                                          open) | { sep: true } | { note: 'why something is absent' }. At most 8 rows (rule 9).
     LibraryUI.contextMenu(event, label, rows, returnTo)   the same rows at the pointer (ADR-0072), or at returnTo from the keyboard.
     LibraryUI.dialog(id, { title, note, icon, body, actions, wide })
                                          a dialog written once into <body>. actions: [{ label, act, primary, danger, id, off }]; act may
                                          return false to keep it open. Returns the element with .openFrom(button) and .close().
     LibraryUI.agentTab(text)             shows the dock's Agent tab with what is selected as context.
     LibraryUI.exportRows(name, extra)    the one Export menu of every chart and network. */
(() => {
  'use strict';
  const ICONS = {
    'arrow-left': '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    'ban': '<circle cx="12" cy="12" r="9"/><path d="M5.7 5.7l12.6 12.6"/>',
    'chevron-up': '<path d="M6 15l6-6 6 6"/>',
    'circle-dashed': '<circle cx="12" cy="12" r="9" stroke-dasharray="3.2 3.2"/>',
    'columns': '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M9.5 5v14M14.5 5v14"/>',
    'file-code': '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M10 12l-2 2.5 2 2.5M14 12l2 2.5-2 2.5"/>',
    'help-circle': '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.3c-.8.4-1.1.9-1.1 1.7M12 16.8v.1"/>',
    'history': '<path d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5"/><path d="M4 4v4.5h4.5M12 8v4.5l3 1.8"/>',
    'image': '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="8.8" cy="9.8" r="1.6"/><path d="M4 17l5-4.5 3.5 3 3-2.5 4.5 4"/>',
    'merge': '<path d="M7 4v4c0 4 5 4 5 8v4M17 4v4c0 4-5 4-5 8"/>',
    'more': '<circle cx="5.5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="18.5" cy="12" r="1"/>',
    'share': '<circle cx="6" cy="12" r="2.3"/><circle cx="17.5" cy="6" r="2.3"/><circle cx="17.5" cy="18" r="2.3"/><path d="M8.1 10.9l7.3-3.8M8.1 13.1l7.3 3.8"/>',
    'split': '<path d="M12 20v-5c0-4-5-3-5-8V4M12 15c0-4 5-3 5-8V4"/>',
    'table': '<rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/><path d="M3.5 9.5h17M3.5 14.5h17M9.5 9.5v10"/>',
    'trash': '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4L17.5 7M10 11v6M14 11v6"/>'
  };
  const lacks = Object.keys(ICONS).filter(name => !document.getElementById('i-' + name));
  if (lacks.length) document.body.insertAdjacentHTML('afterbegin', '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">' +
    lacks.map(name => '<symbol id="i-' + name + '" viewBox="0 0 24 24">' + ICONS[name] + '</symbol>').join('') + '</svg>');

  const icon = (name, cls) => '<svg class="i' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- menus ---------- */
  let opener = null;
  const session = Menu.session({ onClose: () => { if (opener) opener.setAttribute('aria-expanded', 'false'); opener = null; } });

  function show(rows, label, { x, y, anchor, returnTo }) {
    const host = document.createElement('div');
    const cards = [];
    const build = (list, name, depth) => {
      const card = document.createElement('div');
      card.className = 'menu lb-menu';
      const box = document.createElement('div');
      box.setAttribute('role', 'menu'); box.setAttribute('aria-label', name);
      card.append(box);
      list.forEach(row => {
        if (row.sep) { box.insertAdjacentHTML('beforeend', '<div class="menu-sep" role="separator"></div>'); return; }
        if (row.note) { card.insertAdjacentHTML('beforeend', '<p class="menu-note">' + row.note + '</p>'); return; }
        const check = 'checked' in row;
        const item = document.createElement('button');
        item.type = 'button'; item.className = 'menu-item'; item.tabIndex = -1;
        item.setAttribute('role', check ? 'menuitemcheckbox' : 'menuitem');
        if (check) item.setAttribute('aria-checked', String(row.checked));
        if (row.sub) { item.setAttribute('aria-haspopup', 'menu'); item.setAttribute('aria-expanded', 'false'); }
        item.innerHTML = (check ? '<span class="box" aria-hidden="true">' + icon('check') + '</span>' : row.icon ? icon(row.icon) : '<span class="twisty-gap"></span>') +
          '<span class="grow">' + esc(row.label) + '</span>' + (row.key ? '<span class="hint">' + row.key + '</span>' : '') + (row.sub ? icon('chevron-right', 'i-sm') : '');
        item.addEventListener('pointerenter', () => { closeFrom(depth + 1); if (row.sub) openSub(item, row, depth); });
        item.addEventListener('click', () => {
          if (row.sub) { openSub(item, row, depth); cards[depth + 1].querySelector('.menu-item').focus(); return; }
          if (check) { row.checked = !row.checked; item.setAttribute('aria-checked', String(row.checked)); row.act(row.checked); return; }
          session.close(true);
          if (row.act) row.act();
        });
        item.openSub = () => openSub(item, row, depth);
        if (row.off) { item.disabled = true; item.title = row.off; }
        box.append(item);
      });
      host.append(card);
      cards[depth] = card;
      return card;
    };
    const closeFrom = depth => { while (cards.length > depth) { const card = cards.pop(); card.remove(); if (card.from) card.from.setAttribute('aria-expanded', 'false'); } };
    const openSub = (item, row, depth) => {
      if (cards[depth + 1] && cards[depth + 1].from === item) return;
      closeFrom(depth + 1);
      const card = build(row.sub, row.label, depth + 1);
      card.from = item; item.setAttribute('aria-expanded', 'true');
      const at = item.getBoundingClientRect();
      Menu.place(card, at.right + 2, at.top - 5, { anchor: at });
    };
    const first = build(rows, label, 0);
    session.open(host, returnTo, { keys: { handler: event => {
      const depth = cards.findIndex(card => card.contains(document.activeElement));
      if (depth < 0) return;
      Menu.key(event, {
        rows: [...cards[depth].querySelectorAll('.menu-item')], active: document.activeElement, depth,
        hasSub: item => item.hasAttribute('aria-haspopup'),
        openSub: item => { item.openSub(); cards[depth + 1].querySelector('.menu-item').focus(); },
        closeSub: () => { const from = cards[depth].from; closeFrom(depth); from.focus(); },
        closeAll: refocus => session.close(refocus), escape: 'sub'
      });
    } } });
    if (anchor) { const at = anchor.getBoundingClientRect(); first.style.left = '0px'; x = at.right - first.offsetWidth; if (x < at.left && at.left < innerWidth / 2) x = at.left; y = at.bottom + 4; if (y + first.offsetHeight > innerHeight - 6) y = at.top - first.offsetHeight - 4; }
    Menu.place(first, x, y);
    first.querySelector('.menu-item').focus({ preventScroll: true });
  }

  const read = rows => typeof rows === 'function' ? rows() : rows;
  function menu(button, label, rows) {
    button.setAttribute('aria-haspopup', 'menu'); button.setAttribute('aria-expanded', 'false');
    let wasOpen = false;
    button.addEventListener('pointerdown', () => { wasOpen = opener === button; }, true);
    button.addEventListener('click', event => {
      event.stopPropagation();
      if (wasOpen) { wasOpen = false; return; }
      show(read(rows), label, { anchor: button, returnTo: button });
      opener = button; button.setAttribute('aria-expanded', 'true');
    });
  }
  function contextMenu(event, label, rows, returnTo) {
    event.preventDefault();
    const at = event.clientX || event.clientY ? null : returnTo.getBoundingClientRect();
    show(read(rows), label, { x: at ? at.left + 24 : event.clientX, y: at ? at.bottom : event.clientY, returnTo });
  }

  /* ---------- dialogs ---------- */
  function dialog(id, { title, note, icon: name, body = '', actions = [], wide = false }) {
    document.getElementById(id)?.remove(); document.getElementById(id + '-scrim')?.remove();
    document.body.insertAdjacentHTML('beforeend',
      '<div class="scrim" id="' + id + '-scrim" hidden></div>' +
      '<div class="dialog is-modal lb-dialog' + (wide ? ' is-wide' : '') + '" id="' + id + '" role="dialog" aria-modal="true" aria-labelledby="' + id + '-title" hidden>' +
      '<button class="btn btn-ghost btn-icon btn-sm dialog-close" type="button" aria-label="Close" title="Close">' + icon('x') + '</button>' +
      '<div class="dialog-head">' + (name ? icon(name, 'i-lg') : '') + '<div><h2 class="dialog-title" id="' + id + '-title">' + title + '</h2>' + (note ? '<p class="dialog-note">' + note + '</p>' : '') + '</div></div>' +
      '<div class="lb-dialog-body">' + body + '</div>' +
      (actions.length ? '<div class="dialog-actions">' + actions.map((action, i) => '<button class="btn' + (action.primary ? ' btn-primary' : action.danger ? ' btn-danger' : '') + '" type="button" data-i="' + i + '"' + (action.id ? ' id="' + action.id + '"' : '') + (action.off ? ' disabled' : '') + '>' + action.label + '</button>').join('') + '</div>' : '') + '</div>');
    const root = document.getElementById(id);
    const modal = SharedUI.modal({ root, layers: [root, document.getElementById(id + '-scrim')], initial: ['.lb-dialog-body input', '.dialog-actions .btn-primary', '.dialog-actions .btn', '.dialog-close'].map(part => root.querySelector(part)).find(Boolean) });
    root.querySelector('.dialog-close').onclick = modal.close;
    root.querySelectorAll('.dialog-actions [data-i]').forEach(button => { button.onclick = () => { const act = actions[button.dataset.i].act; if (!act || act(root) !== false) modal.close(); }; });
    root.openFrom = from => modal.open(undefined, from);
    root.close = modal.close;
    root.isOpen = modal.isOpen;
    return root;
  }

  function agentTab(text) {
    document.querySelector('.dock [aria-controls="panel-agent"]').click();
    const about = document.getElementById('agent-about');
    if (about) { about.hidden = !text; about.querySelector('.trunc').textContent = text || ''; }
    document.getElementById('prompt').focus();
  }

  const exportRows = (name, extra = [], save = () => {}) => [
    { label: 'SVG', icon: 'image', act: () => save(name, 'svg') },
    { label: 'PNG', icon: 'image', act: () => save(name, 'png') },
    { label: 'PDF', icon: 'file-text', act: () => save(name, 'pdf') },
    { label: 'Data as CSV', icon: 'table', act: () => save(name, 'csv') },
    ...extra,
    { note: 'The caption and the number of works are always written in the file.' }
  ];

  window.LibraryUI = { icon, esc, menu, contextMenu, dialog, agentTab, exportRows };
})();

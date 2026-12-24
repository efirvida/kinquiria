/* A menu made of rows, for the reader, the notes list and the map: the same rows open from "…", from "+" and from a right click.
   How a menu opens, is placed, answers the keyboard and closes is menu.js; this file draws the rows and the submenus.
     RowMenu.open(rows, { x, y, from, label })   opens at a point; focus goes back to `from`.
     RowMenu.bind(button, rows | () => rows)     the button opens it under itself (aria-haspopup, aria-expanded).
   A row: '-' (a line) or { label, icon, hint, href, run, sub, agent, danger, checked, dot, on }.
   checked true or false draws a check box row, which stays open when it is pressed. Loaded after menu.js. */
(() => {
  const session = Menu.session({ onClose: () => { if (opener) opener.setAttribute('aria-expanded', 'false'); opener = null; } });
  let opener = null;

  function icon(id, cls) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'i' + (cls ? ' ' + cls : ''));
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#' + (id.startsWith('i-') ? id : 'i-' + id));
    svg.append(use);
    return svg;
  }

  const rowsOf = menu => [...menu.querySelectorAll(':scope > .menu-item')];

  function closeSubs(menu, except) {
    menu.querySelectorAll(':scope > .menu-item[aria-haspopup]').forEach(other => {
      if (other === except) return;
      other.setAttribute('aria-expanded', 'false');
      other.nextElementSibling.hidden = true;
    });
  }

  function openSub(row, focus = true) {
    const menu = row.parentElement, sub = row.nextElementSibling;
    closeSubs(menu, row);
    sub.hidden = false;
    row.setAttribute('aria-expanded', 'true');
    sub.style.top = (row.offsetTop - 5) + 'px';
    sub.style.left = 'calc(100% + 2px)';
    sub.style.right = 'auto';
    if (sub.getBoundingClientRect().right > innerWidth - 8) { sub.style.left = 'auto'; sub.style.right = 'calc(100% + 2px)'; }
    const over = sub.getBoundingClientRect().bottom - innerHeight + 8;
    if (over > 0) sub.style.top = (row.offsetTop - 5 - over) + 'px';
    if (focus) rowsOf(sub)[0]?.focus();
  }

  function build(rows, label, root) {
    const menu = document.createElement('div');
    menu.className = root ? 'menu row-menu' : 'menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', label);
    if (!root) menu.hidden = true;
    rows.forEach(it => {
      if (it === '-') {
        const line = document.createElement('hr');
        line.className = 'menu-sep';
        menu.append(line);
        return;
      }
      const check = typeof it.checked === 'boolean';
      const row = document.createElement(it.href ? 'a' : 'button');
      row.className = 'menu-item' + (it.danger ? ' is-danger' : '');
      if (it.href) row.href = it.href; else row.type = 'button';
      row.setAttribute('role', check ? 'menuitemcheckbox' : 'menuitem');
      row.tabIndex = -1;
      if (check) {
        row.setAttribute('aria-checked', String(it.checked));
        const box = document.createElement('span');
        box.className = 'box';
        box.append(icon('check'));
        row.append(box);
      } else if (it.dot) { /* a highlight colour; the one in use has the tick */
        const dot = document.createElement('span');
        dot.className = 'rd-dot';
        dot.style.setProperty('--sw', 'var(--hl-' + it.dot + ')');
        dot.style.setProperty('--sw-rule', 'var(--hl-' + it.dot + '-rule)');
        row.setAttribute('role', 'menuitemradio');
        row.setAttribute('aria-checked', String(!!it.on));
        row.append(dot);
      } else if (it.icon) row.append(icon(it.icon, it.agent ? 'ico-agent' : ''));
      row.append(it.label);
      if (it.hint) {
        const hint = document.createElement('span');
        hint.className = 'hint';
        hint.textContent = it.hint;
        row.append(hint);
      }
      if (it.dot && it.on) row.append(icon('check', 'sub-caret'));
      menu.append(row);
      if (it.sub) {
        row.setAttribute('aria-haspopup', 'menu');
        row.setAttribute('aria-expanded', 'false');
        row.append(icon('chevron-right', 'sub-caret'));
        menu.append(build(it.sub, it.label, false));
        row.addEventListener('mouseenter', () => openSub(row, false));
        row.addEventListener('click', event => { event.preventDefault(); openSub(row); });
        return;
      }
      row.addEventListener('mouseenter', () => { closeSubs(menu); row.focus({ preventScroll: true }); });
      row.addEventListener('click', event => {
        if (check) {
          it.checked = !it.checked;
          row.setAttribute('aria-checked', String(it.checked));
          if (it.run) it.run(it.checked);
          return;
        }
        if (!it.href) event.preventDefault();
        session.close(true);
        if (it.run) it.run();
      });
    });
    return menu;
  }

  function onKey(event) {
    const current = event.target.closest('.menu');
    Menu.key(event, {
      rows: rowsOf(current),
      active: event.target.closest('.menu-item'),
      depth: current === session.element ? 0 : 1,
      hasSub: row => row.hasAttribute('aria-haspopup'),
      openSub,
      closeSub: () => { const row = current.previousElementSibling; current.hidden = true; row.setAttribute('aria-expanded', 'false'); row.focus(); },
      closeAll: back => session.close(back),
      escape: 'all',
      tab: 'close'
    });
  }

  function open(rows, { x, y, from, label = 'Actions' }) {
    const menu = build(rows, label, true);
    session.open(menu, from, { keys: { on: 'menu', handler: onKey } });
    Menu.place(menu, x, y, { pad: 8, flip: false, rect: true });
    rowsOf(menu)[0]?.focus();
  }

  function bind(button, rows) {
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');
    let wasOpen = false;
    button.addEventListener('pointerdown', () => { wasOpen = button.getAttribute('aria-expanded') === 'true'; }, true);
    button.addEventListener('click', event => {
      event.stopPropagation();
      if (wasOpen) { wasOpen = false; return; }
      const box = button.getBoundingClientRect();
      const label = button.getAttribute('aria-label') || button.textContent.trim();
      open(typeof rows === 'function' ? rows() : rows, { x: box.left, y: box.bottom + 4, from: button, label });
      opener = button;
      button.setAttribute('aria-expanded', 'true');
    });
  }

  window.RowMenu = { open, bind, close: session.close, isOpen: session.isOpen };
})();

/* Behaviour of every Settings page. Loaded at the end of the body, after shared-ui.js, settings-nav.js and setup-items.js.
     data-default="10"      on a select, input or switch: its value in All projects. A value that differs is marked on its row,
                            with a way back. The markup holds the value of this project.
     data-only="project"    drawn in that scope only (project | all).
     data-level="computer"  a section that is the same in all projects; it says so while This project is chosen.
     data-open / data-close / data-menu / data-say   open a dialog, close it, a menu, a line of result.
   Address: #id goes to a place (opening its folds), #name opens the dialog dlg-name when no place has that name, #state shows a state (data-s="none").
   Several can be joined with &. */
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const scope = $('#scope');
  const scopeIs = () => scope && $('[data-to="all"]', scope).getAttribute('aria-pressed') === 'true' ? 'all' : 'project';
  const read = (c) => c.matches('.switch') ? (c.getAttribute('aria-checked') === 'true' ? 'on' : 'off') : c.value;
  const write = (c, v) => { if (c.matches('.switch')) c.setAttribute('aria-checked', String(v === 'on')); else c.value = v; };
  const row = (c) => c.closest('.set-row, tr, li');
  /* Only the page moves, never the window around it. */
  const show = (el) => { el.scrollIntoView({ block: 'start' }); document.scrollingElement.scrollTop = 0; document.body.scrollTop = 0; const a = $('.app'); if (a) a.scrollTop = 0; };
  window.SettingsShow = show;

  /* ---- Scope and what this project changes ---- */
  const kept = new Map($$('[data-default]').map((c) => [c, { project: read(c), all: c.dataset.default }]));
  function mark(c) {
    const k = kept.get(c), changed = scopeIs() === 'project' && k.project !== k.all;
    const host = c.closest('td') || $('div', row(c)) || row(c);
    let note = $(`.over[data-for="${c.id}"]`, row(c));
    if (!changed) { if (note) note.remove(); return; }
    if (!note) {
      note = document.createElement('p');
      note.className = 'over'; note.dataset.for = c.id;
      const label = (c.getAttribute('aria-label') || (c.labels && c.labels[0] ? c.labels[0].textContent : '') || (document.getElementById(c.getAttribute('aria-labelledby')) || {}).textContent || 'this setting').trim();
      note.innerHTML = `<span class="tag tag-over">${c.closest('td') ? 'Changed' : 'Changed for this project'}</span><button class="btn btn-ghost btn-sm" type="button"></button>`;
      const b = $('button', note);
      const text = c.matches('.switch') ? k.all : c.matches('select') ? [...c.options].find((o) => o.value === k.all).text : k.all + (c.dataset.unit ? ' ' + c.dataset.unit : '');
      b.textContent = c.closest('td') ? 'Undo' : 'Go back to ' + text; b.title = 'Go back to ' + text;
      b.setAttribute('aria-label', c.closest('td') ? `Undo: ${label} goes back to ${text}` : `Go back to ${text}: ${label}`);
      b.addEventListener('click', () => { k.project = k.all; write(c, k.all); changedAll(); c.focus(); });
      host.append(note);
    }
  }
  function changedAll() {
    kept.forEach((_, c) => mark(c));
    $$('details.adv, details.adv-row').forEach((d) => {
      const n = $$('.over', d).length, at = $(':scope > summary .changed', d);
      if (at) at.textContent = n ? n + ' changed for this project' : '';
    });
  }
  function setScope(to) {
    if (scope) $$('button', scope).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.to === to)));
    $$('[data-only]').forEach((e) => { e.hidden = e.dataset.only !== to; });
    $$('[data-level]').forEach((e) => { e.classList.toggle('is-shared', to === 'project'); });
    const note = $('#scope-note');
    if (note && $('[data-to="project"]', scope) && !$('[data-to="project"]', scope).disabled) note.textContent = to === 'project' ? 'What you change here is only for Blade fatigue study, except what is the same in all projects.' : 'A project can have its own value instead.';
    kept.forEach((k, c) => write(c, k[to]));
    changedAll();
    document.dispatchEvent(new CustomEvent('scope', { detail: to }));
  }
  $$('[data-level="computer"] > .sec-head').forEach((h) => { const s = document.createElement('span'); s.className = 'meta shared-note'; s.textContent = 'Same in all projects'; h.append(s); });
  $$('details.adv > summary, details.adv-row > summary').forEach((s) => { const e = document.createElement('span'); e.className = 'meta changed'; s.append(e); });
  if (scope) scope.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && !b.disabled) setScope(b.dataset.to); });
  const store = (c) => { const k = kept.get(c); if (k) { k[scopeIs()] = read(c); if (scopeIs() === 'all') return; const n = $(`.over[data-for="${c.id}"]`, row(c)); if (n) n.remove(); changedAll(); } };
  document.addEventListener('change', (e) => store(e.target));
  document.addEventListener('click', (e) => {
    const sw = e.target.closest('.switch');
    if (sw && !sw.disabled) { write(sw, read(sw) === 'on' ? 'off' : 'on'); store(sw); sw.dispatchEvent(new Event('switched', { bubbles: true })); }
  });

  /* ---- Folds stay as the person left them ---- */
  $$('details.adv').forEach((d) => {
    const key = 'gs-fold-' + location.pathname.split('/').pop();
    try { if (localStorage.getItem(key) === 'open') d.open = true; } catch { /* private window */ }
    d.addEventListener('toggle', () => { try { localStorage.setItem(key, d.open ? 'open' : 'closed'); } catch { /* private window */ } });
  });

  /* ---- Menus: arrows move, a choice closes ---- */
  $$('[data-menu]').forEach((b) => {
    const m = document.getElementById(b.dataset.menu);
    b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-controls', m.id);
    const items = () => $$('.menu-item', m).filter((i) => i.offsetParent);
    const pop = SharedUI.popover({ button: b, panel: m, onChange: (open) => { if (open) { m.classList.toggle('is-above', b.getBoundingClientRect().bottom + m.offsetHeight > innerHeight - 40); items()[0].focus(); } } });
    m.addEventListener('keydown', (e) => {
      const l = items(), i = l.indexOf(document.activeElement);
      const to = { ArrowDown: (i + 1) % l.length, ArrowUp: (i + l.length - 1) % l.length, Home: 0, End: l.length - 1 }[e.key];
      if (to !== undefined) { e.preventDefault(); l[to].focus(); }
      if (e.key === 'Tab') pop.set(false);
    });
    m.addEventListener('click', (e) => { if (e.target.closest('.menu-item')) { pop.set(false); if (!e.target.closest('[data-open]')) b.focus(); } });
  });

  /* ---- Dialogs ---- */
  const dialogs = {};
  $$('.set-dialog').forEach((d) => {
    const scrim = d.parentElement;
    dialogs[d.id] = SharedUI.modal({ root: scrim, layers: [scrim], initial: $('[data-first]', d) || $('input, select, button:not(.dialog-close)', d) });
  });
  const openDialog = (id, from) => { const d = document.getElementById(id); dialogs[id].open(undefined, from); d.dispatchEvent(new CustomEvent('opened', { detail: from })); };
  document.addEventListener('click', (e) => {
    const o = e.target.closest('[data-open]');
    if (o) { const menu = o.closest('.menu'); openDialog(o.dataset.open, menu ? $(`[aria-controls="${menu.id}"]`) : o); }
    const c = e.target.closest('[data-close], .set-dialog .dialog-close');
    if (c) dialogs[c.closest('.set-dialog').id].close();
    const say = e.target.closest('[data-say]');
    if (say) {
      const r = say.closest('.set-row, li, tr, .set-section, .adv-row');
      let p = $('.say', r);
      if (!p) { p = document.createElement('p'); p.className = 'say'; p.setAttribute('role', 'status'); (r.matches('tr') ? r.cells[0] : $('div', r) || r).append(p); }
      p.textContent = '';
      setTimeout(() => { p.textContent = say.dataset.say; }, 0);
    }
    const drop = e.target.closest('[data-drop]');
    if (drop) { const li = drop.closest('li, tr'), list = li.parentElement; li.remove(); const next = $('button', list); if (next) next.focus(); const box = list.closest('[data-empty]'); if (box && !list.children.length) box.innerHTML = `<p class="meta set-empty" role="status">${box.dataset.empty}</p>`; }
  });

  /* ---- Address ---- */
  function route() {
    const parts = decodeURIComponent(location.hash.slice(1)).split('&').filter(Boolean);
    const states = $$('[data-s]');
    const known = new Set(states.flatMap((e) => e.dataset.s.split(' ')));
    const now = parts.find((p) => known.has(p)) || document.body.dataset.state || '';
    states.forEach((e) => { e.hidden = !e.dataset.s.split(' ').includes(now); });
    parts.forEach((p) => {
      if (p === 'advanced') { const a = $('details.adv'); a.open = true; show(a); return; }
      if (p === 'all') { setScope('all'); return; }
      if (dialogs[p]) { openDialog(p, null); return; }
      const at = document.getElementById(p);
      if (!at && dialogs['dlg-' + p]) { openDialog('dlg-' + p, null); return; }
      if (!at) return;
      for (let d = at; d; d = d.parentElement) if (d.matches('details')) d.open = true;
      show(at);
      const focus = $('summary, h2', at) || at;
      if (!focus.matches('summary')) focus.tabIndex = -1;
      focus.focus({ preventScroll: true });
    });
  }
  setScope(scopeIs());
  addEventListener('hashchange', route);
  route();
})();

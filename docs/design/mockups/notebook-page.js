/* The notebook's own behaviour: which cell is selected, what is shown under it, and the states of the page
   (notebook.html#restart, #running, #stopped, #conflict, #complete, #help, #details, #blank, #no-environment...).
   Loaded before analysis-place.js, which draws the menus and calls these. */
/* In a folder of another computer (far-place.js): #far, #far-new, #far-start, #far-asks, #far-waiting, #far-silent, #far-ended,
   #far-no-python, #far-where, #far-agent, #far-ask (the agent asks to run a cell there). */
(() => {
  if (!window.AnalysisFar) return;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const use = (n, c = 'i') => `<svg class="${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  ['#cell-4', '#tab-agent .tab-count', '[data-part="jobs"]', '.kept', '.saved-line'].forEach((s) => $$(s).forEach((one) => one.remove()));
  // Nothing of it was kept in the project yet.
  $$('.out-actions').forEach((one) => { if (!$('[data-act="keep"]', one)) one.insertAdjacentHTML('afterbegin', '<button class="btn btn-sm" type="button" data-act="keep" title="Keep it to put it in the manuscript, to use it as evidence and to check it again"><svg class="i" aria-hidden="true"><use href="#i-pin"/></svg>Keep</button>'); });
  // A heading can be folded, as in notebook-keys.html, and a table is named by its cell.
  $('#cell-0').setAttribute('aria-label', 'Text cell, heading'); $('#cell-0').classList.add('is-heading');
  $('#cell-0 .cell-gutter').innerHTML = `<button class="btn btn-ghost btn-icon btn-sm heading-toggle" type="button" aria-expanded="true" aria-label="Fold this section" title="Fold this section">${use('chevron-right', 'i twisty')}</button>`;
  $('#cell-1 .out-table').setAttribute('aria-label', 'Table of cell 1');
})();
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const nb = $('.nb'), scroll = $('.nb-scroll'), place = () => window.AnalysisPlace;
  const cells = () => $$('.cell', nb).filter((c) => !c.hidden);
  const current = () => $('.cell.is-selected', nb);
  const tools = document.createElement('div');
  tools.className = 'cell-tools';
  tools.innerHTML = '<button class="btn btn-ghost btn-icon btn-sm" type="button" data-menu="cell" data-align="end" aria-haspopup="menu" aria-expanded="false" aria-label="Cell actions" title="Cell actions, also with the right button of the mouse"><svg class="i" aria-hidden="true"><use href="#i-more"/></svg></button>';
  function name(cell) { cell.setAttribute('aria-label', cell.getAttribute('aria-label').replace(/, selected$/, '') + (cell.classList.contains('is-selected') ? ', selected' : '')); }
  function select(cell, focus) {
    if (!cell) return;
    $$('.cell', nb).forEach((c) => { c.classList.toggle('is-selected', c === cell); c.tabIndex = c === cell ? 0 : -1; name(c); });
    $('.cell-main', cell).prepend(tools);
    if (focus) { cell.focus({ preventScroll: true }); cell.scrollIntoView({ block: 'nearest' }); }
  }
  const toTop = (cell, gap = 16) => { scroll.scrollTop += cell.getBoundingClientRect().top - scroll.getBoundingClientRect().top - gap; };
  function details(cell, on) {
    const box = $('.run-details', cell), b = $('.cell-time', cell); if (!box) return;
    box.hidden = on === undefined ? !box.hidden : !on;
    b.setAttribute('aria-expanded', String(!box.hidden));
  }
  function hide(cell) {
    const out = $('.out', cell); if (!out) return;
    out.hidden = !out.hidden;
    let line = $('.out-hidden', cell);
    if (out.hidden && !line) {
      line = document.createElement('div'); line.className = 'out-hidden';
      line.innerHTML = '<button class="btn btn-sm btn-ghost" type="button" data-show aria-expanded="false">Show output</button><span class="meta">1 output hidden</span>';
      out.before(line);
    } else if (line) line.remove();
  }
  nb.addEventListener('click', (e) => {
    const cell = e.target.closest('.cell'); if (!cell) return;
    if (!cell.classList.contains('is-selected')) select(cell);
    if (e.target.closest('.cell-time')) details(cell);
    if (e.target.closest('button[data-show]')) hide(cell);
    const line = e.target.closest('[data-line]');
    if (line) { const p = $('.src', cell); p.focus(); p.classList.add('is-editing'); }
    const fold = e.target.closest('.heading-toggle');
    if (fold) {
      const on = fold.getAttribute('aria-expanded') !== 'true', under = $$('[data-under="' + cell.id + '"]', nb);
      fold.setAttribute('aria-expanded', String(on)); fold.title = on ? 'Fold this section' : 'Unfold this section'; fold.setAttribute('aria-label', fold.title);
      under.forEach((c) => { c.hidden = !on; }); $('.heading-hidden', cell).hidden = on;
    }
  });
  nb.addEventListener('contextmenu', (e) => {
    const cell = e.target.closest('.cell'); if (!cell) return;
    e.preventDefault(); select(cell);
    place().openMenu(e.target.closest('.out') ? 'output' : 'cell', e.clientX, e.clientY, null, cell);
  });
  document.addEventListener('keydown', (e) => {
    if (!e.target.classList.contains('cell') || place().dialogOpen()) return;
    const list = cells(), i = list.indexOf(e.target), key = e.key.toLowerCase();
    if (e.shiftKey && (key === 'arrowdown' || key === 'arrowup')) { const to = list[i + (key === 'arrowdown' ? 1 : -1)]; if (to) { e.preventDefault(); to.classList.add('is-also'); } return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const to = key === 'arrowdown' || key === 'j' ? list[i + 1] : key === 'arrowup' || key === 'k' ? list[i - 1] : null;
    if (to) { e.preventDefault(); $$('.is-also').forEach((c) => c.classList.remove('is-also')); select(to, true); }
    if (key === 'o') hide(e.target);
    if (key === 'enter') { const p = $('.src', e.target); if (p) { e.preventDefault(); p.focus(); p.classList.add('is-editing'); } }
  });
  nb.addEventListener('focusout', (e) => { if (e.target.classList && e.target.classList.contains('src')) e.target.classList.remove('is-editing'); });
  nb.addEventListener('keydown', (e) => { if (e.key === 'Escape' && e.target.classList.contains('src')) current().focus(); });

  /* The line above the cells: one thing at a time. */
  const notice = $('#nb-notice');
  function say(html, cls = '') { notice.className = 'notice ' + cls; notice.innerHTML = html; notice.hidden = false; }
  const ic = (id) => `<svg class="i" aria-hidden="true"><use href="#i-${id}"/></svg>`;
  const where = (text, dot) => { const b = $('[data-menu="where"]'); $('.where-text', b).textContent = text; $('.kdot', b).className = 'kdot ' + dot; };
  const status = (text) => { const s = $('.statusbar > div:first-child'); s.innerHTML = text ? `<a class="sb-item" href="#cell-2">${text}</a>` : ''; };
  const home = window.AnalysisFar ? window.AnalysisFar.place : 'fatigue-fe';
  const quiet = () => { notice.hidden = true; where(home + ' · idle', ''); status(''); };

  /* The cell that the agent wrote. While the agent asks in its tab, the question is there and not here too. */
  const own = $('#cell-4.is-agent'), bar = own && $('.agent-actions', own);
  function asking(on) { if (!bar) return; bar.hidden = on; $('.cell-state', own).textContent = on ? 'asking' : 'not run'; }
  function settled(on) { const n = $('#tab-agent .tab-count'), m = $('.side-panel .trail'); if (n) n.hidden = on; if (m) m.hidden = on; }
  function runOwn() {
    $('.count', own).textContent = '[4]'; $('.cell-state', own).textContent = '0.2 s'; bar.hidden = true; settled(true);
    own.setAttribute('aria-label', 'Code cell 4, written by the agent');
    const out = document.createElement('div'); out.className = 'out'; out.innerHTML = '<pre class="out-text">array([-0.101, -0.076])</pre>'; $('.src', own).after(out);
  }
  if (bar) {
    const [run, change, discard] = $$('button', bar);
    run.addEventListener('click', runOwn);
    change.addEventListener('click', () => { const p = $('.src', own); p.focus(); p.classList.add('is-editing'); });
    discard.addEventListener('click', () => {
      const p = document.createElement('p'); p.className = 'saved-line'; p.setAttribute('role', 'status');
      p.innerHTML = 'Cell discarded. <button class="btn btn-sm" type="button">Undo</button>';
      own.replaceWith(p); settled(true);
      $('button', p).addEventListener('click', (e) => { e.stopPropagation(); p.replaceWith(own); settled(false); }); $('button', p).focus();
    });
  }

  window.AnalysisActs = {
    details() { details(current(), true); $('.run-details', current()).scrollIntoView({ block: 'center' }); },
    hide() { hide(current()); }, clear() { const o = $('.out', current()); if (o) o.remove(); },
    up() { const c = current(), p = c.previousElementSibling; if (p) p.before(c); }, down() { const c = current(), n = c.nextElementSibling; if (n && n.classList.contains('cell')) n.after(c); },
    lines() { $$('.src').forEach((s) => s.classList.toggle('show-lines')); },
    keep(from) { const c = (from && from.closest && from.closest('.cell')) || current(), k = $('.kept', c), a = $('.out-actions', c); if (k) k.hidden = false; if (a) { const b = $('[data-act="keep"]', a); if (b) b.remove(); } },
    noted() { const c = current(), p = document.createElement('p'); p.className = 'saved-line'; p.setAttribute('role', 'status'); p.innerHTML = `${ic('check')}<span>Note created: <a class="cite" href="notes.html">S–N curve, B1 to B3</a></span>`; $('.saved-line', c)?.remove(); $('.out', c).append(p); window.AnalysisActs.keep(); },
    restarted() { quiet(); where(home + ' · idle', ''); $$('.cell-gutter .count').forEach((n) => { n.textContent = '[ ]'; }); place().vars.empty('No variables yet. Run a cell to make some.'); },
    running() {
      quiet(); where(home + ' · running', 'is-busy'); status(`${ic('clock')}Cell 2 is running, 1 is waiting`);
      const stop = $('[aria-label="Interrupt kernel"]'); stop.disabled = false; stop.title = 'Interrupt (I I)';
      const c = $('#cell-2'), later = [$('#cell-3')];
      $('.count', c).textContent = '[*]'; $('.cell-time', c).outerHTML = '<span class="cell-state tnum" role="status">8 s</span>'; c.classList.add('is-running');
      $('.out', c).innerHTML = '<pre class="out-text">resampling: 412 of 1000</pre><span class="progress" role="progressbar" aria-label="Resampling" aria-valuemin="0" aria-valuemax="1000" aria-valuenow="412"><span style="width:41%"></span></span>';
      later.forEach((l) => { $('.count', l).textContent = '[*]'; $('.cell-time', l).outerHTML = '<span class="cell-state">waiting</span>'; $('.out', l).remove(); });
    },
    stopped() {
      quiet(); where(home + ' · stopped', 'is-off');
      say(`${ic('info')}<div class="conflict-body"><h3 class="conflict-title">The kernel stopped after 30 minutes without use</h3><p>Its variables are gone; the text and the outputs are here. The next run starts it again, from a clean start.</p><div class="card-actions"><button class="btn btn-sm" type="button" data-act="running">Run all</button></div></div>`);
      place().vars.empty('The kernel is stopped, so it holds no variables.');
    },
    conflict() {
      say(`${ic('alert')}<div class="conflict-body"><h3 class="conflict-title">The file changed outside the application</h3><p>Your text is still here and has not been saved. Cells do not run until you choose.</p><div class="card-actions"><button class="btn btn-sm" type="button" data-act="settle">Reload theirs</button><button class="btn btn-sm btn-primary" type="button" data-act="settle">Keep mine (overwrite)</button></div></div>`, 'is-warn conflict');
      notice.setAttribute('role', 'alert'); $('.toolbar .btn-primary').disabled = true;
    },
    show() { if (own) { select(own); asking(true); scroll.scrollTop = scroll.scrollHeight; } },
    answered(allowed, what) { asking(false); if (allowed && what === 'ask') runOwn(); },
    settle() { quiet(); $('.toolbar .btn-primary').disabled = false; },
    'no-environment'() {
      where('no environment', 'is-off');
      say(`${ic('info')}<div class="conflict-body"><h3 class="conflict-title">This project has no environment</h3><p>You can read and write, but cells cannot run yet.</p><div class="card-actions"><a class="btn btn-sm" href="notebook-first-use.html">Create an environment…</a></div></div>`);
      $('.toolbar .btn-primary').disabled = true;
      place().vars.empty('Nothing has run here yet. The variables are listed when a cell or a script runs.');
    },
    far() { quiet(); },
    'far-new'() {
      quiet(); where('campus-cluster · not started', 'is-off'); place().vars.empty('No variables yet. Run a cell to make some.');
      $$('.cell-gutter .count', nb).forEach((n) => { n.textContent = '[ ]'; }); $$('.cell-time, .cell-code .out', nb).forEach((n) => n.remove()); $('#nb-plots').hidden = true;
      $$('.cell-code', nb).forEach((n, i) => n.setAttribute('aria-label', `Code cell ${i + 1}, not run`)); select($('#cell-0'));
    },
    'far-waiting'() {
      this['far-new'](); select($('#cell-1')); $('#cell-1').setAttribute('aria-label', 'Code cell 1, waiting, selected'); $('.toolbar .btn-primary').disabled = true; where('campus-cluster · waits', 'is-busy'); status(`${ic('clock')}Python waits in the queue of campus-cluster`);
      const c = $('#cell-1'), stop = $('[aria-label="Interrupt kernel"]');
      $('.count', c).textContent = '[*]'; $('.cell-no', c).insertAdjacentHTML('afterend', '<span class="cell-state">waiting</span>');
      stop.disabled = false; stop.title = 'Interrupt (I I)';
      say(`${ic('clock')}<div class="conflict-body"><h3 class="conflict-title">Python waits for its turn on campus-cluster</h3><p>Others with more priority go first. It runs when it starts; you can go on writing.</p><div class="card-actions"><button class="btn btn-sm" type="button">Do not wait</button></div></div>`);
    },
    'far-silent'() { quiet(); where('campus-cluster · does not answer', 'is-off'); say(`${ic('alert')}<div class="conflict-body"><h3 class="conflict-title">campus-cluster does not answer since 13:20</h3><p>Python goes on there. What it prints comes when the computer answers again.</p></div>`, 'is-warn'); },
    'far-ended'() { this.stopped(); },
    'far-where'() { quiet(); place().openMenu('where', 0, 0, $('[data-menu="where"]')); },
    'far-no-python'() { this['far-new'](); say(`${ic('alert')}<div class="conflict-body"><h3 class="conflict-title">Python of campus-cluster cannot run this yet</h3><p>It does not have ipykernel. Add it there in a terminal, with the same modules loaded:</p><pre class="out-text">python3 -m pip install --user ipykernel</pre><div class="card-actions"><button class="btn btn-sm" type="button">Open a terminal</button></div></div>`, 'is-warn'); },
    complete() { edit('complete'); }, help() { edit('help'); },
    blank() {
      $$('.cell', nb).forEach((c) => c.remove());
      nb.prepend($('#blank-cell').content.cloneNode(true)); select($('.cell', nb));
      const f = $('[data-part="files"]'); $('.tree-row[aria-current]', f)?.removeAttribute('aria-current');
      $('ul[aria-label="Notebooks"]', f).insertAdjacentHTML('afterbegin', `<li><a class="tree-row" href="#blank" aria-current="page">${ic('notebook')}<span class="label">Untitled</span></a></li>`);
      const t = $('.main .tab[aria-selected="true"] .tab-name'); t.textContent = 'Untitled.ipynb'; document.title = document.title.replace(/^[^ ]+/, 'Untitled'); $('.main h1.sr-only').textContent = 'Untitled'; $('.main').setAttribute('aria-label', 'Notebook Untitled');
      place().vars.empty('No variables yet. Run a cell to make some.'); $('#nb-plots').hidden = true; $('#tab-agent .tab-count').remove(); window.AnalysisAbout = 'Untitled';
      place().drawAgent();
    },
  };
  // What a window of the folder is asked over.
  if (window.AnalysisFar) window.addEventListener('load', () => window.AnalysisActs[location.hash === '#far-start' ? 'far-new' : 'far']());
  function edit(which) { const c = $('#cell-2'), t = $('#edit-' + which); $('.src', c).replaceWith(t.content.cloneNode(true)); select(c); toTop(c); }

  cells().forEach((c) => { c.tabIndex = -1; });
  select(current() || cells()[0]);
  $$('[data-jump]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); const c = $(a.getAttribute('href')); select(c, true); toTop(c); }));
  const first = document.body.dataset.show;
  if (first) toTop($(first));
})();

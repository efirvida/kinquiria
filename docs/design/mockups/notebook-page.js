/* The notebook's own behaviour: which cell is selected, what is shown under it, and the states of the page
   (notebook.html#restart, #running, #stopped, #conflict, #complete, #help, #details, #blank, #no-environment...).
   Loaded before analysis-place.js, which draws the menus and calls these. */
/* The same notebook in a folder of another computer (ADR-0108, decision 14): #far, #far-new, #far-start, #far-asks, #far-waiting,
   #far-silent, #far-ended, #far-no-python, #far-where. The panel and the tabs are the ones of analysis-folder.html; what needs the
   project (the agent, keep, notes, jobs, JupyterLab) is not there. */
(() => {
  if (!location.hash.startsWith('#far')) return;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const use = (n, c = 'i') => `<svg class="${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  ['files.css', 'files-shell.css', 'computers.css'].forEach((href) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; $('link[href="analysis.css"]').before(l); });
  document.body.insertAdjacentHTML('afterbegin', '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><symbol id="i-terminal" viewBox="0 0 24 24"><rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M7 9.5l3 2.5-3 2.5M12.5 15H17"/></symbol></svg>');
  const TREE = [['case', 'closed'], ['data', 'closed'], ['logs', 'closed'], ['scripts', 'closed'], ['fatigue-sn-fit.ipynb'], ['README.md']], open = 'fatigue-sn-fit.ipynb';
  const panel = $('.sidepanel');
  panel.removeAttribute('data-part');
  panel.innerHTML = `<div class="panel-head"><h2 class="panel-title">Analysis</h2><button class="btn btn-ghost btn-icon btn-sm" type="button" data-menu="newfile" aria-label="New" title="New">${use('plus')}</button></div>
    <button class="an-place" type="button" data-menu="place" title="/home/blades/scarf-joint">${use('monitor')}<span class="label">scarf-joint</span><span class="meta">campus-cluster</span>${use('chevron-down', 'i i-sm')}</button>
    <button class="an-place an-mods" type="button" title="openmpi/4.1.4, python/3.12">${use('box')}<span class="label">Modules</span><span class="meta">2</span></button>
    <button class="an-place an-mods" type="button" title="Open a terminal in this folder (Ctrl+\`)">${use('terminal')}<span class="label">Terminal</span></button>
    <div class="panel-body"><ul class="tree" role="tree" aria-label="Files of scarf-joint">${TREE.map(([name, folder]) => `<li class="tree-row" role="treeitem" aria-level="1"${folder ? ' aria-expanded="false"' : ''} aria-selected="${name === open}" tabindex="${name === open ? 0 : -1}" style="--lvl:0">${folder ? use('chevron-right', 'i twisty') : '<span class="twisty-gap"></span>'}<span data-icon="${folder ? 'folder' : 'file'}" data-name="${name}"></span><span class="label">${name}</span></li>`).join('')}</ul></div>`;
  document.addEventListener('DOMContentLoaded', () => $$('[data-icon]', panel).forEach((s) => { s.outerHTML = FileIcons[s.dataset.icon](s.dataset.name); }));
  const tabs = $('.main .tabbar');
  tabs.className = 'tabbar fx-head'; tabs.removeAttribute('role'); tabs.removeAttribute('aria-label');
  tabs.innerHTML = `<div class="fx-tabs" role="tablist" aria-label="Open files"><button class="tab" role="tab" aria-selected="true" type="button" title="${open}">${use('notebook')}<span class="trunc">${open}</span> <span class="tab-close" role="img" aria-label="Close ${open}">${use('x', 'i i-sm')}</span></button></div>`;
  ['#cell-4', '#tab-agent', '#panel-agent', '[data-part="jobs"]', '.out-actions', '.kept', '.saved-line'].forEach((s) => $$(s).forEach((one) => one.remove()));
  // A heading can be folded, as in notebook-keys.html, and a table is named by its cell.
  $('#cell-0').setAttribute('aria-label', 'Text cell, heading'); $('#cell-0').classList.add('is-heading');
  $('#cell-0 .cell-gutter').innerHTML = `<button class="btn btn-ghost btn-icon btn-sm heading-toggle" type="button" aria-expanded="true" aria-label="Fold this section" title="Fold this section">${use('chevron-right', 'i twisty')}</button>`;
  $('#cell-1 .out-table').setAttribute('aria-label', 'Table of cell 1');
  const select = (id, label, options, on) => `<div class="dialog-field"><label class="field-label" for="${id}">${label}</label><select class="select" id="${id}">${options.map((o) => `<option${o === on ? ' selected' : ''}>${o}</option>`).join('')}</select></div>`;
  const number = (id, label, value) => `<div class="dialog-field"><label class="field-label" for="${id}">${label}</label><input class="input" id="${id}" inputmode="numeric" value="${value}"></div>`;
  const asks = (title, note, go) => ({ title, first: '#fs-queue', note, inner: `<div class="cp-pair">${select('fs-queue', 'Queue', ['short', 'cpu', 'long', 'gpu'], 'cpu')}${select('fs-max', 'Stop it at the latest after', ['20 minutes', '2 hours', '8 hours', '1 day', '4 days'], '2 hours')}${number('fs-cores', 'Cores', 4)}${number('fs-mem', 'Memory, in GB', 8)}${number('fs-gpus', 'GPUs', 0)}</div><p class="meta">cpu: up to 4 days, 12 nodes free. You have 1 of 4 places running and 2 of 24 in all.</p>`, actions: [['Cancel'], [go, true]] });
  window.AnalysisDialogs = {
    'far-start': asks('Start Python on campus-cluster', 'It waits in the queue and runs in /home/blades/scarf-joint, until you stop it or after 30 minutes without use. This is kept for the notebooks of this folder.', 'Start and run'),
    'far-asks': asks('What Python asks for on campus-cluster', 'It is for the notebooks of this folder, from the next start.', 'Save'),
  };
  $$('.cell .btn, .cell a').forEach((one) => { if (/Ask the agent/.test(one.textContent)) one.remove(); });
  const PROJECT = /^(Keep|Make a note…|Use in a claim…|Run as a job…|Run this cell as a job…|Runs of this notebook…|Show in Files|Open in JupyterLab|Ask the agent)$/;
  window.AnalysisFar = {
    place: 'campus-cluster',
    // The rows of a menu that a folder of another computer has too, with no two lines together.
    rows: (all) => all.filter((r) => !r || r.note || !PROJECT.test(r.label)).filter((r, i, its) => r || (i > 0 && its[i - 1] && i < its.length - 1)),
    where: (item, sep) => [
      { note: 'Python 3.12 on <b>campus-cluster</b>, since 11:02. The code runs there with your own permissions, and stops by itself after 30 minutes without use.' }, sep,
      item('Restart…', { icon: 'refresh', act: 'restart', key: '0  0' }), item('Restart and clear outputs…', { act: 'restart-clear' }), item('Stop and give its place back…', { act: 'shutdown' }), sep,
      item('What it asks for…', { icon: 'sliders', act: 'far-asks' }), item('Other computers…', { icon: 'monitor', href: 'computers.html' })],
  };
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
      place().vars.empty('There is no kernel, so there are no variables.');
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
      say(`${ic('clock')}<div class="conflict-body"><h3 class="conflict-title">Python waits for its turn on campus-cluster</h3><p>Others with more priority go first. The cell runs when it starts; you can go on writing.</p><div class="card-actions"><button class="btn btn-sm" type="button">Do not wait</button></div></div>`);
    },
    'far-silent'() { quiet(); where('campus-cluster · does not answer', 'is-off'); say(`${ic('alert')}<div class="conflict-body"><h3 class="conflict-title">campus-cluster does not answer since 13:20</h3><p>Python goes on there. What it prints comes when the computer answers again.</p></div>`, 'is-warn'); },
    'far-ended'() { this.stopped(); },
    'far-where'() { quiet(); place().openMenu('where', 0, 0, $('[data-menu="where"]')); },
    'far-no-python'() { this['far-new'](); say(`${ic('alert')}<div class="conflict-body"><h3 class="conflict-title">Python of campus-cluster cannot run notebooks yet</h3><p>It does not have ipykernel. Add it there in a terminal, with the same modules loaded:</p><pre class="out-text">python3 -m pip install --user ipykernel</pre><div class="card-actions"><button class="btn btn-sm" type="button">Open a terminal</button></div></div>`, 'is-warn'); },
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

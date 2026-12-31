/* Welcome: what is missing to begin, and the dialogs of a project (new, switch, open, failed, migrate). States: see welcome.html. */
(() => {
  const $ = (s) => document.querySelector(s);
  const icon = (n) => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const hash = decodeURIComponent(location.hash.slice(1)).split('&');
  const is = (h) => hash.includes(h);

  /* ---- Getting ready: only what is missing is in view; the rest is folded under Ready ---- */
  const first = is('first');
  const NEED = ['step-provider', 'step-isolation', 'pixi', 'tectonic'];
  /* While something needed is missing, the optional things wait folded; then they come into view. One that is being set up stays in view. */
  const needed = () => !$('#step-provider').hidden || !$('#step-isolation').hidden || [...document.querySelectorAll('.setup [data-setup]')].some((r) => NEED.includes(r.dataset.setup) && !['ready', 'own'].includes(r.dataset.state));
  function sort() {
    const missing = $('#missing'), later = $('#later-list'), done = $('#done-list');
    document.querySelectorAll('.setup [data-setup]').forEach((r) => { const ok = r.dataset.state === 'ready' || r.dataset.state === 'own'; const optional = !NEED.includes(r.dataset.setup) && r.dataset.state === 'missing' && needed(); const to = ok ? done : optional ? later : missing; if (r.parentElement !== to) to.append(r); });
    const left = [...missing.children].filter((r) => !r.hidden), n = [...done.children].filter((r) => !r.hidden).length;
    const main = left.filter((r) => NEED.includes(r.id) || NEED.includes(r.dataset.setup)).length;
    $('#later').hidden = !later.children.length; $('#later-n').textContent = later.children.length;
    $('#done').hidden = !n; $('#done-n').textContent = n;
    $('#setup-note').textContent = !left.length ? 'Everything is ready.' : main ? 'Set up what you need, now or later. You can already open a project.' : 'Optional: add these when you want them.';
    missing.hidden = !left.length;
  }
  $('#step-provider').hidden = !first; $('#done-provider').hidden = first;
  $('#step-isolation').hidden = !is('no-isolation'); $('#done-isolation').hidden = is('no-isolation');
  $('#recent').hidden = first; document.body.classList.toggle('is-first', first);
  $('#sb-update').hidden = !is('update');
  const asked = hash.map((h) => h.split('=')[0]);
  document.querySelectorAll('.setup [data-setup]').forEach((r) => { if (!asked.includes(r.dataset.setup)) SetupItems.draw(r, is('ready') ? 'ready' : first ? 'missing' : r.dataset.state); });
  document.addEventListener('setup', (e) => { if (e.detail.state !== 'downloading') sort(); });
  sort();
  $('#clear-list').addEventListener('click', () => { $('#recent').hidden = true; document.body.classList.add('is-first'); $('[data-show="new"]').focus(); });

  /* ---- Dialogs of a project ---- */
  const dlg = $('#startup'), body = $('#dialog-body'), title = $('#dialog-title'), desc = $('#dialog-description');
  const HERE = ['Blade fatigue study', '~/research/blade-fatigue-study'], OLD = ['Untitled study', '~/research/untitled-study'];
  const STAGES = ['Libraries', 'Searches', 'Comments', 'Keywords'];
  dlg.addEventListener('cancel', (e) => e.preventDefault());
  dlg.querySelector('.dialog-close').addEventListener('click', () => dlg.close());
  function open(small, heading, text, html) {
    dlg.classList.toggle('is-loading', small);
    dlg.setAttribute('aria-labelledby', small ? 'load-name' : 'dialog-title');
    title.textContent = heading; desc.textContent = text; desc.hidden = !text;
    body.innerHTML = html;
    if (!dlg.open) dlg.showModal();
    const at = body.querySelector('[data-first]') || body.querySelector('button, input'); if (at) at.focus();
  }
  const card = (p, html, acts) => open(true, '', '', `<div class="load-view"><h2 class="load-name" id="load-name">${p[0]}</h2>${html}${acts ? `<div class="card-actions">${acts}</div>` : ''}</div>`);
  const VIEWS = {
    new() {
      open(false, 'New project', 'A project is a folder on this computer. Your files stay in it.', `<form class="form-view" id="new-project" novalidate>
        <label class="field-label" for="name">Name</label><input class="input" id="name" maxlength="80" autocomplete="off" aria-describedby="form-error" data-first>
        <label class="field-label" for="folder-path">Folder</label><div class="folder-line"><input class="input mono" id="folder-path" readonly value="~/research"><button class="btn" type="button">Change…</button></div>
        <p class="field-help" id="folder-made" hidden></p>
        <p id="form-error" class="error" role="alert"></p>
        <div class="card-actions"><button class="btn" type="button" data-shut>Cancel</button><button class="btn btn-primary" type="submit">Create project</button></div></form>`);
      $('#name').addEventListener('input', () => { const n = $('#name').value.trim(); $('#folder-made').hidden = !n; $('#folder-made').textContent = `It will be the folder ~/research/${n}`; });
      $('#new-project').addEventListener('submit', (e) => { e.preventDefault(); const n = $('#name').value.trim(); if (!n) { $('#form-error').textContent = 'Give the project a name.'; $('#name').setAttribute('aria-invalid', 'true'); $('#name').focus(); return; } location.href = 'start.html'; });
    },
    /* A folder that has work and is not a project yet: what was found, and what is added (ADR-0113). */
    begin(empty) {
      const row = (label, path, meta) => `<li><span class="migrate-main"><span class="migrate-label">${label}</span>${path ? `<span class="migrate-path mono">${path}</span>` : ''}</span><span class="meta">${meta}</span></li>`;
      open(false, 'Start a project in this folder?', '~/research/thesis', `<form class="migrate-view" id="begin">
        <p>Your files stay as they are. One folder is added beside them, <span class="mono">.kinquiria</span>, with what the application keeps.</p>
        ${empty ? '' : `<div class="card begin-found"><ul class="migrate-list" aria-label="Found in this folder">${row('Main document', 'thesis.tex', 'Opens first') + row('References', 'references.bib', '282') + row('PDFs', '', '209')}</ul></div>
        <div class="choices"><label class="choice"><input type="checkbox" id="begin-references" checked><span><b>Bring its references to the library</b><span class="meta">They wait in Library, in Documents to review. The file does not change.</span></span></label></div>`}
        <div class="card-actions"><button class="btn" type="button" data-shut>Cancel</button><button class="btn btn-primary" type="submit" data-first>Start project</button></div></form>`);
      $('#begin').addEventListener('submit', (e) => { e.preventDefault(); VIEWS.loading(['thesis', '~/research/thesis'], 1); });
    },
    'begin-empty'() { VIEWS.begin(true); },
    selector() {
      const others = [...document.querySelectorAll('#recent [data-project]')].map((b) => b.dataset.project.split('|')).filter((p) => p[0] !== HERE[0]);
      open(false, 'Switch project', `${HERE[0]} stays open until the next one is ready.`, `<div class="form-view"><ul class="recents card" aria-label="Recent projects">${others.map((p) => `<li><button class="recent-row" type="button" data-project="${p.join('|')}">${icon('folder')}<span class="recent-main"><span class="recent-name">${p[0]}</span><span class="recent-path mono">${p[1]}</span></span></button></li>`).join('')}</ul>
        <div class="card-actions"><button class="btn" type="button" data-show="new">${icon('plus')}New project…</button><button class="btn" type="button">${icon('folder-open')}Open project…</button><button class="btn btn-ghost" type="button">Open an example…</button><button class="btn btn-ghost" type="button">Open a review copy…</button></div></div>`);
    },
    loading(p = OLD, n = 1) {
      card(p, `<div class="progress" role="progressbar" aria-label="Opening ${p[0]}" aria-valuemin="0" aria-valuemax="4" aria-valuenow="${n}" aria-valuetext="${n} of 4"><span style="width:${n * 25}%"></span></div>
        <p role="status" class="load-step"><span>${STAGES[n]}</span><span class="load-count">${n} / 4</span></p>`, '<button class="btn btn-ghost" type="button" data-shut>Cancel</button>');
    },
    failed() {
      card(OLD, '<p role="alert" class="load-failed">This project could not be opened</p><p class="meta load-reason">Its description, <span class="mono">.kinquiria/project.yaml</span>, has an error in line 3. Nothing was changed.</p>', '<button class="btn" type="button" data-shut>Cancel</button><button class="btn" type="button">Open the file</button><button class="btn btn-primary" type="button" data-show="loading" data-first>Try again</button>');
    },
    migrate(resume, unread) {
      const li = (a, b, c) => `<li><span class="migrate-main"><span class="migrate-label">${a}</span>${b ? `<span class="migrate-path mono">${b}</span>` : ''}</span><span class="meta">${c}</span></li>`;
      const fold = (t, n, list) => `<details class="is-folded card"><summary>${icon('chevron-right').replace('class="i"', 'class="i twisty"')}<span class="label">${t}</span><span class="meta">${n}</span></summary><ul class="migrate-list">${list}</ul></details>`;
      open(false, resume ? 'Finish updating this project' : 'Update this project', resume ? 'An earlier update was interrupted. Nothing was lost.' : `${OLD[0]} was made by an earlier version. It is updated once, and then it opens.`, `<div class="migrate-view">
        <p>What the application keeps goes into one folder, <span class="mono">.kinquiria</span>. Your own files and folders are not moved, renamed or changed.</p>
        ${unread ? `<div class="gap" role="status">${icon('alert')}<p><b>1 file could not be read:</b> <span class="mono">maps/broken.canvas</span>. It stays as it is, and its links are not updated.</p></div>` : ''}
        <div class="migrate-folds">${fold('What moves', '294 files', li('Notes', 'notes → .kinquiria/notes', '12') + li('Claims and checks', 'ledger → .kinquiria/ledger', '148') + li('Library', 'library → .kinquiria/library', '96') + li('Settings and searches', '.workbench → .kinquiria', '37') + li('Description of the project', 'project.yaml → .kinquiria/project.yaml', '1'))}
        ${fold('Links that are updated', '11 in 6 files', li('Folders in the description', '', '2') + li('Links to notes in maps', '', '5') + li('Figures in notes', '', '4'))}</div>
        <p class="meta migrate-safety">A copy of every file it changes is kept first. If something fails, everything goes back.</p>
        <div class="card-actions"><button class="btn" type="button" data-shut>Cancel</button><button class="btn btn-primary" type="button" data-show="migrating" data-first>${resume ? 'Finish the update' : 'Update project'}</button></div></div>`);
    },
    warnings() { VIEWS.migrate(false, true); },
    resume() { VIEWS.migrate(true); },
    migrating() { card(OLD, `<div class="progress is-indeterminate" role="progressbar" aria-label="Updating ${OLD[0]}"><span></span></div><p role="status" class="load-step"><span>Updating the project</span></p>`); },
    'migrate-failed'() { card(OLD, '<p role="alert" class="load-failed">The project could not be updated</p><p class="meta load-reason">The application may not write in this folder. Nothing in it was changed.</p>', '<button class="btn" type="button" data-shut>Cancel</button><button class="btn btn-primary" type="button" data-show="migrating" data-first>Try again</button>'); },
    'migrate-blocked'() { card(OLD, '<p role="alert" class="load-failed">This project cannot be updated</p><p class="meta load-reason"><span class="mono">.kinquiria/notes</span> already exists, and nothing is overwritten. Nothing in the folder was changed.</p>', '<button class="btn" type="button" data-shut>Close</button>'); },
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.show) VIEWS[b.dataset.show]();
    else if (b.dataset.project) { const p = b.dataset.project.split('|'); if (p[0] === HERE[0]) location.href = 'files.html'; else VIEWS.loading(p); }
    else if (b.hasAttribute('data-shut')) dlg.close();
  });
  const view = hash.find((h) => VIEWS[h]);
  if (view === 'loading') VIEWS.loading(['Sepsis biomarkers review'], 2); else if (view) VIEWS[view]();
})();

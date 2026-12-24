/* The environments page: choosing one, searching packages, adding one, updates. Loaded before analysis-place.js. */
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const list = $('.env-list'), rows = $$('.env-row', list), q = $('#pkg-q'), found = $('#pkg-found'), ask = $('#add-ask'), prog = $('#add-prog');
  let wanted = 'meshio', isDefault = 'fatigue-fe';
  const name = () => $('.env-row[aria-selected="true"] .env-name', list).textContent;
  const page = (id) => { $('#env-page').hidden = id !== 'env-page'; $('#env-new').hidden = id !== 'env-new'; };
  const tab = SharedUI.tabs($$('.subtabs [role="tab"]'));
  SharedUI.rovingTabs($('.subtabs'));
  function paint() { $('#env-default').hidden = name() !== isDefault; rows.forEach((r) => { let m = $('.meta', r); if ($('.env-name', r).textContent === isDefault) { if (!m) r.insertAdjacentHTML('beforeend', '<span class="meta">default</span>'); } else if (m) m.remove(); }); }
  function choose(row) {
    rows.forEach((r) => { r.setAttribute('aria-selected', String(r === row)); r.tabIndex = r === row ? 0 : -1; });
    $('#env-h').textContent = name(); $('.main').setAttribute('aria-label', 'Environment ' + name());
    $('#env-meta').textContent = `${row.dataset.lang}, ${row.dataset.n} packages, ${row.dataset.size}`;
    $('#pkg-all').textContent = 'Show all ' + row.dataset.n; page('env-page'); paint();
  }
  rows.forEach((row, i) => {
    row.addEventListener('click', () => choose(row));
    row.addEventListener('keydown', (e) => { const to = e.key === 'ArrowDown' ? rows[i + 1] : e.key === 'ArrowUp' ? rows[i - 1] : null; if (to) { e.preventDefault(); choose(to); to.focus(); } });
  });
  function search() {
    const text = q.value.trim().toLowerCase(); let have = 0, can = 0;
    $$('#pkg-body tr').forEach((r) => { r.hidden = !r.textContent.toLowerCase().includes(text); if (!r.hidden) have += 1; });
    $$('[data-pkg]', found).forEach((r) => { r.hidden = !text || !r.textContent.toLowerCase().includes(text); if (!r.hidden) can += 1; });
    $('.count', found).textContent = can;
    $('#pkg-have').hidden = have === 0; found.hidden = can === 0; $('#pkg-none').hidden = have + can > 0;
    $('.pkg-foot').hidden = !!text; ask.hidden = true; prog.hidden = true;
  }
  q.addEventListener('input', search);
  $('#env-add').addEventListener('click', () => { page('env-page'); tab($('#t-pkg')); q.focus(); });
  found.addEventListener('click', (e) => { const r = e.target.closest('button') && e.target.closest('[data-pkg]'); if (!r) return; wanted = r.dataset.pkg; $('#add-title').textContent = `Add ${wanted} to ${name()}?`; ask.hidden = false; prog.hidden = true; $('.btn-primary', ask).focus(); });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-settle]'); if (!b) return;
    const p = document.createElement('p'); p.className = 'saved-line'; p.setAttribute('role', 'status'); p.textContent = b.dataset.settle;
    b.closest('.proposal').replaceWith(p);
    const n = $$('.proposal').length, c = $('#tab-review .tab-count'); if (n) c.textContent = n; else c.remove();
  });
  window.AnalysisMenus = { env: ['Environment', () => [
    { label: 'Use it by default', icon: 'check', act: 'default' }, { label: 'Look for updates', icon: 'refresh', act: 'updates' }, null,
    { label: 'New environment…', icon: 'plus', act: 'new' }, { label: 'Limits and package sources…', icon: 'sliders', href: 'settings-notebooks.html' }]] };
  const form = () => page('env-new');
  window.AnalysisActs = {
    packages() { page('env-page'); tab($('#t-pkg')); }, used() { tab($('#t-runs')); }, details() { tab($('#t-det')); },
    add() { q.value = 'meshio'; search(); $('[data-pkg="meshio"] button').click(); },
    adding() { if (!q.value) { q.value = 'meshio'; search(); } ask.hidden = true; prog.hidden = false; $('#add-prog-text').textContent = `Adding ${wanted}, 9.4 MB. The bell shows how far it is.`; },
    settled() { ask.hidden = true; prog.hidden = true; $('#env-updates').hidden = true; },
    updates() { tab($('#t-pkg')); $('#env-updates').hidden = false; },
    default() { isDefault = name(); paint(); }, new: form,
  };
  ['installing', 'offline', 'failed', 'no-pixi'].forEach((s) => { window.AnalysisActs[s] = () => { form(); $('[data-part="env-form"]').state(s); }; });
})();

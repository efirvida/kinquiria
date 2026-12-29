/* A script in a folder of another computer (analysis.html#far…, far-place.js): the file is run as a program of there, and its blocks in a
   session of Python that stays, with its console under the text. Loaded before analysis-place.js.
   #far, #far-run (the ways to run), #far-where, #far-new (nothing ran), #far-waiting, #far-tabs (what was run as a program, behind), #far-agent,
   #far-ask (the agent asks to change a line of there). */
(() => {
  if (!window.AnalysisFar) return;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const use = (n, c = 'i') => `<svg class="${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const state = location.hash.slice(1), isNew = /^far-(new|waiting)$/.test(state);
  ['[data-part="jobs"]', '#omore'].forEach((s) => $$(s).forEach((one) => one.remove()));
  $('.toolbar .btn-split .btn-primary').title = 'Run it on campus-cluster (F5)';
  $('.an-run').childNodes[1].textContent = 'fit_sn.py, lines 10 to 15 ';
  const where = (text, look) => { $('#where').innerHTML = `<span class="kdot${look}"></span>${text} ${use('chevron-down', 'i i-sm')}`; };
  where(`campus-cluster · ${{ 'far-new': 'not started', 'far-waiting': 'waits' }[state] || 'idle'}`, { 'far-new': ' is-off', 'far-waiting': ' is-busy' }[state] || '');
  const plots = $('.dock-scroll > .an-h');
  $('.meta', plots).textContent = '1 of 1'; $$('.btn', plots).forEach((b) => { b.disabled = true; });
  if (isNew) { plots.remove(); $('[data-part="variables"]').dataset.first = 'yes'; $('figure.plot').remove(); $('.ref-actions').remove(); $('.an-out').innerHTML = ''; }
  if (state === 'far-waiting') {
    const stop = $('.toolbar [aria-label="Stop"]'); stop.disabled = false; stop.title = 'Stop';
    $('.an-out').innerHTML = `<p class="an-run">${use('play', 'i i-sm')}fit_sn.py, lines 10 to 15 <span class="meta">11:42 · running</span></p>`;
    $('.toolbar').insertAdjacentHTML('afterend', `<section class="notice" id="nb-notice" aria-label="About this script">${use('clock')}<div class="conflict-body"><h3 class="conflict-title">Python waits for its turn on campus-cluster</h3><p>Others with more priority go first. It runs when it starts; you can go on writing.</p><div class="card-actions"><button class="btn btn-sm" type="button">Do not wait</button></div></div></section>`);
    $('.statusbar > div:first-child').innerHTML = `<a class="sb-item" href="#far-waiting">${use('clock')}Python waits in the queue of campus-cluster</a>`;
  }
  if (state === 'far-tabs') {
    const box = $('.an-console'), under = document.createElement('section');
    under.className = 'fr-runs has-tabs'; under.setAttribute('aria-label', 'Under the file');
    under.innerHTML = '<div class="fr-tabs"><div class="tablist-flat" role="tablist" aria-label="Under the file"><button class="tab" type="button" role="tab" aria-selected="true">Console</button><button class="tab" type="button" role="tab" aria-selected="false">Runs</button><button class="tab" type="button" role="tab" aria-selected="false">Terminal</button></div></div><div class="fr-panel" role="tabpanel" aria-label="Console"></div>';
    box.replaceWith(under); $('.fr-panel', under).append(box);
  }
  const place = () => window.AnalysisPlace;
  window.AnalysisActs = {
    far() {}, 'far-tabs'() {},
    'far-new'() { place().vars.empty('No variables yet. Run a block to make some.'); },
    'far-waiting'() { this['far-new'](); },
    'far-run'() { place().openMenu('run', 0, 0, $('#run')); },
    'far-where'() { place().openMenu('where', 0, 0, $('#where')); },
  };
})();

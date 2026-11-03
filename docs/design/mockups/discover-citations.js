/* Mockup only: Discover, Citations. The works that cite the articles already in the library (ADR-free mockup, owner S11, L94/L95).
   Sorted by how many of the library's articles a work cites; nothing imported without a click; the stored snapshot stays visible
   and is marked stale when a refresh fails. Review states by URL hash: #no-grant, #no-doi, #budget, #stale (default: live). */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var icon = function (name, cls) { return '<svg class="' + (cls || 'i') + '" aria-hidden="true"><use href="#i-' + name + '"/></svg>'; };
  var esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); };

  /* The library's articles that have a DOI (the design sample: 38 with a DOI, 4 without). */
  var LIB = {
    A: { t: 'Fatigue crack growth in adhesive joints under overload sequences', doi: '10.1016/j.ijadhadh.2014.02.005' },
    B: { t: 'Rainflow counting versus cycle-block approaches for variable-amplitude joint tests', doi: '10.1111/ffe.12790' },
    C: { t: 'Damage-based life models for adhesively bonded composites', doi: '10.1016/j.compstruct.2019.111234' },
    D: { t: 'Interface damage in bonded scarf repairs under cyclic load', doi: '10.1016/j.compositesa.2021.106512' },
    E: { t: 'S–N data for structural adhesives at R = 0.1', doi: '10.1016/j.ijfatigue.2017.02.011' },
    F: { t: 'Mixed-mode delamination growth in bonded CFRP joints', doi: '10.1016/j.engfracmech.2020.107003' },
    G: { t: 'Cure-dependent fatigue properties of epoxy adhesives', doi: '10.1016/j.polymertesting.2018.05.009' }
  };

  /* One entry per citing work. cites: the library articles it lists in its references. prov: the providers that gave it. */
  var CIT = {
    c1: { t: 'Calibrating cohesive-zone laws against block-spectrum fatigue tests of bonded joints', y: 2025, v: 'Int. J. Fatigue', au: 'A. Brandt, L. Okafor, M. Ito', doi: '10.1016/j.ijfatigue.2025.108410', cites: ['A', 'B', 'C', 'E'], prov: ['OpenAlex', 'Crossref'], cited: 6, lib: false, ab: 'Cohesive-zone parameters are calibrated against block-spectrum tests of bonded lap joints and compared with a Paris-type baseline.' },
    c2: { t: 'Digital image correlation of adhesive fatigue cracks under spectrum loading', y: 2026, v: 'Exp. Mech.', au: 'K. Ibarra, S. Lund', doi: '10.1007/s11340-026-00912-4', cites: ['A', 'D', 'F'], prov: ['OpenAlex'], cited: 2, lib: false, ab: 'Crack-opening fields from digital image correlation are used to follow adhesive fatigue cracks under spectrum loading.' },
    c3: { t: 'Machine-learning surrogates for S–N curves of structural adhesives', y: 2026, v: 'Comput. Mater. Sci.', au: 'R. Haddad, E. Novak', doi: '10.1016/j.commatsci.2026.113905', cites: ['E', 'G'], prov: ['Semantic Scholar'], cited: 3, lib: false, ab: 'A neural surrogate reproduces S–N curves of structural adhesives from test conditions, trained on a public dataset.' },
    c4: { t: 'Rainflow counting versus cycle-block approaches for variable-amplitude joint tests', y: 2018, v: 'Fatigue Fract. Eng. M.', au: 'S. Okonkwo, T. Berg', doi: '10.1111/ffe.12790', cites: ['A', 'C'], prov: ['OpenAlex', 'Crossref'], cited: 14, lib: true, ab: null },
    c5: { t: 'Residual strength of bonded repairs after block loading', y: 2020, v: 'Int. J. Adhes. Adhes.', au: 'M. Varga, L. Chen', doi: '10.1016/j.ijadhadh.2020.102601', cites: ['D'], prov: ['Crossref'], cited: 9, lib: false, ab: 'Bonded repairs are tested after block loading, and residual strength is related to the damage state of the adhesive layer.' },
    c6: { t: 'Fatigue of bonded joints in offshore composite risers', y: 2024, v: 'Ocean Eng.', au: 'P. Lund, A. Reyes', doi: '10.1016/j.oceaneng.2024.117221', cites: ['C'], prov: ['Semantic Scholar'], cited: 1, lib: false, ab: null },
    c7: { t: 'Round-robin spectrum fatigue tests on single-lap joints', y: 2021, v: 'Exp. Mech.', au: 'D. Ferreira, N. Ito', doi: '10.1007/s11340-021-00771-2', cites: ['A'], prov: ['OpenAlex'], cited: 5, lib: false, ab: 'Nine laboratories ran the same spectrum sequence on single-lap joints, and the scatter in lives is reported.' },
    c8: { t: 'Interface toughness scatter in bonded lap joints', y: 2023, v: 'Eng. Fract. Mech.', au: 'L. Petrov, A. Haas', doi: '10.1016/j.engfracmech.2023.109358', cites: ['F'], prov: ['OpenAlex'], cited: 4, lib: false, ab: 'Toughness of bonded lap joints scatters strongly between specimens, and a Weibull model describes the spread.' }
  };

  /* The default snapshot text, kept so that the review states can go back to it. */
  var LIVE = {
    counts: $('cit-counts').innerHTML,
    asof: $('cit-asof').innerHTML,
    provSum: $('cit-prov-sum').textContent,
    provList: $('cit-prov-list').innerHTML
  };

  /* The dock's Result tab: the row's detail. */
  var showDock = SharedUI.dockTabs();
  var current = 'c1';
  function showDetail(id) {
    var d = CIT[id]; if (!d) return;
    current = id;
    document.querySelectorAll('#cit-rows tr').forEach(function (tr) { tr.setAttribute('aria-selected', tr.getAttribute('data-id') === id ? 'true' : 'false'); });
    $('rs-title').textContent = d.t;
    $('rs-meta').textContent = d.au + ' · ' + d.v + ' · ' + d.y;
    $('rs-abs').textContent = d.ab || 'No abstract from the providers.';
    $('rs-abs').classList.toggle('is-clamped', !!d.ab);
    $('rs-abs-by').textContent = d.ab ? 'Abstract from ' + d.prov[0] : '';
    $('rs-more').hidden = !d.ab; $('rs-more').setAttribute('aria-expanded', 'false'); $('rs-more').firstChild.nodeValue = 'Show more';
    $('rs-cites-count').textContent = String(d.cites.length);
    $('rs-cites-list').innerHTML = d.cites.map(function (k) {
      return '<li><span class="cit-article">' + esc(LIB[k].t) + '</span><span class="meta mono">' + esc(LIB[k].doi) + '</span></li>';
    }).join('');
    var open = '<a class="btn btn-ghost btn-icon btn-sm" href="#" aria-label="Open DOI in browser" title="Open DOI in browser">' + icon('external') + '</a>';
    var rows = [
      ['DOI', d.doi, open],
      ['Venue', d.v],
      ['Year', d.y],
      ['Cited by', d.cited + ' · ' + d.prov[0]]
    ];
    $('rs-dl').innerHTML = rows.map(function (r) { return '<div class="ref-dl-row"><dt>' + r[0] + '</dt><dd>' + esc(r[1]) + (r[2] || '') + '</dd></div>'; }).join('');
    $('rs-found').textContent = d.prov.join(' and ') + ' · from the DOIs of ' + d.cites.length + ' of your articles.';
    var lib = $('rs-lib');
    lib.className = 'st st-sm ' + (d.lib ? 'is-on' : 'is-off');
    lib.innerHTML = d.lib ? icon('check') + 'In library' : icon('circle-dashed') + 'Not in library';
    $('rs-import').disabled = !!d.lib;
    $('rs-import').innerHTML = icon('download') + 'Import';
    $('rs-foot-note').textContent = d.lib ? 'Already in the library.' : 'Nothing is imported until you choose.';
  }
  document.querySelectorAll('#cit-rows tr').forEach(function (tr) {
    tr.addEventListener('click', function (event) {
      if (event.target.closest('button, a')) return;
      showDetail(tr.getAttribute('data-id')); showDock('panel-result');
    });
    tr.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && event.target === tr) { showDetail(tr.getAttribute('data-id')); showDock('panel-result'); }
    });
  });

  /* Import: only a person's click. The row's action and the dock's button both say so while it runs. */
  function importWork(id, button) {
    if (button.getAttribute('aria-busy') === 'true') return;
    button.setAttribute('aria-busy', 'true');
    button.disabled = true;
    button.innerHTML = icon('refresh') + 'Importing…';
    setTimeout(function () {
      button.removeAttribute('aria-busy');
      var row = document.querySelector('#cit-rows tr[data-id="' + id + '"] .act-cell');
      if (row) row.innerHTML = '<span class="st st-sm is-on">' + icon('check') + 'In library</span>';
      CIT[id].lib = true;
      if (current === id) showDetail(id);
    }, 1400);
  }
  document.querySelectorAll('#cit-rows .act-cell .btn').forEach(function (button) {
    button.addEventListener('click', function (event) {
      event.stopPropagation();
      importWork(button.closest('tr').getAttribute('data-id'), button);
    });
  });
  $('rs-import').addEventListener('click', function () { importWork(current, $('rs-import')); });

  /* Sort by how many of the library's articles a work cites. Descending first. */
  var sortButton = $('cit-sort'), sortHead = sortButton.closest('th');
  sortButton.addEventListener('click', function () {
    var descending = sortHead.getAttribute('aria-sort') !== 'descending';
    sortHead.setAttribute('aria-sort', descending ? 'descending' : 'ascending');
    var body = $('cit-rows');
    var rows = [...body.querySelectorAll('tr')];
    rows.sort(function (a, b) {
      var x = Number(a.getAttribute('data-cites')), y = Number(b.getAttribute('data-cites'));
      return descending ? y - x : x - y;
    });
    rows.forEach(function (tr) { body.appendChild(tr); });
  });

  /* Refresh: a person asks; it reads the providers again and shows the new time. */
  var refresh = $('cit-refresh');
  refresh.addEventListener('click', function () {
    if (refresh.disabled) return;
    refresh.setAttribute('aria-busy', 'true');
    refresh.innerHTML = icon('refresh') + 'Refreshing…';
    setTimeout(function () {
      refresh.removeAttribute('aria-busy');
      refresh.innerHTML = icon('refresh') + 'Refresh';
      applyState('live');
      $('cit-asof').innerHTML = 'As of <b class="tnum">2026-11-01 08:40</b> · refreshed when opened if the snapshot is older than 24 hours';
    }, 1400);
  });

  /* The review states. Each keeps the stored snapshot visible unless no DOI exists to ask about. */
  var STATES = {
    live: {},
    'no-grant': {
      refresh: 'Needs a network grant',
      note: ['is-warn', 'Needs a network grant. This build cannot ask the providers, so the snapshot cannot be refreshed. The stored snapshot stays readable.'],
      provSum: 'Providers: none asked · no network grant',
      provList: '<li>No provider was asked: this build has no network grant.</li>'
    },
    'no-doi': {
      refresh: 'No article in the library has a DOI to ask about',
      table: false,
      counts: '<b>0</b> of your articles with a DOI · <b>4</b> without a DOI are not asked',
      provSum: 'Providers: none asked · no DOI in the library',
      provList: '<li>No provider was asked: no article in the library has a DOI.</li>'
    },
    budget: {
      refresh: 'OpenAlex is out of budget',
      note: ['is-warn', 'OpenAlex is out of budget: the last refresh used 500 of 500 requests. Raise the request budget in Settings, Data sources, then refresh.'],
      provSum: 'Providers: 2 read · 1 out of budget',
      provList: '<li class="warn"><svg class="i" aria-hidden="true"><use href="#i-alert"/></svg>OpenAlex: out of budget, 500 of 500 requests used</li><li>Crossref read 08:12 for 38 DOIs</li><li>Semantic Scholar read 08:12 for 38 DOIs</li>'
    },
    stale: {
      stale: true,
      asof: 'Snapshot read <b class="tnum">2026-10-30 09:00</b> · last refresh failed <b class="tnum">2026-11-01 07:40</b>',
      note: ['is-warn', 'The last refresh failed at 07:40: Semantic Scholar was rate-limited, so 11 DOIs were not read. The snapshot of 2026-10-30 09:00 stays visible and is marked stale.'],
      provSum: 'Providers: 2 read · 1 failed',
      provList: '<li>OpenAlex snapshot read 2026-10-30 09:00</li><li>Crossref snapshot read 2026-10-30 09:00</li><li class="warn"><svg class="i" aria-hidden="true"><use href="#i-alert"/></svg>Semantic Scholar: refresh failed 07:40, rate-limited · 11 DOIs not read</li>'
    }
  };
  function applyState(name) {
    var s = STATES[name] || STATES.live;
    var off = !!s.refresh;
    refresh.disabled = off;
    if (off) { refresh.setAttribute('aria-disabled', 'true'); refresh.title = s.refresh; }
    else { refresh.removeAttribute('aria-disabled'); refresh.removeAttribute('title'); }
    $('cit-counts').innerHTML = s.counts || LIVE.counts;
    $('cit-asof').innerHTML = s.asof || LIVE.asof;
    $('cit-stale').hidden = !s.stale;
    $('cit-prov-sum').textContent = s.provSum || LIVE.provSum;
    $('cit-prov-list').innerHTML = s.provList || LIVE.provList;
    var note = $('cit-note');
    note.hidden = !s.note;
    if (s.note) { note.className = 'cit-note ' + s.note[0]; $('cit-note-text').textContent = s.note[1]; }
    var hasDoi = s.table !== false;
    $('cit-table-wrap').hidden = !hasDoi;
    $('cit-empty').hidden = hasDoi;
    $('rs-body').hidden = !hasDoi; $('rs-foot').hidden = !hasDoi; $('rs-empty').hidden = hasDoi;
    $('cit-sort').disabled = !hasDoi;
  }

  /* The modes strip: arrow keys move along it; Enter follows the real link. */
  SharedUI.rovingTabs(document.querySelector('.modes'));

  /* Initial state: the first row is selected and its detail is in the Result tab. */
  var h = location.hash.replace('#', '');
  applyState(STATES[h] ? h : 'live');
  showDetail('c1');
})();

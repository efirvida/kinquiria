/* Open problems (problems.html, ADR-0017): what the works of the library say is not known, and what later works did about it.
   No problem is called open or solved: the page says what was read and what was found, and the person judges.
   What the agent proposes is apart: it is drawn only when asked for, with its own mark, and is never counted with the rest.
   States: #P-01 (or any problem), #none-selected, #proposed, #new, #look, #empty. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var icon = AgentUI.icon;
  var agent = '<svg class="i ico-agent" aria-hidden="true"><use href="#i-sparkle"/></svg>';
  var KINDS = [['resolves', 'Say they solve it'], ['disputes', 'Dispute a solution'], ['addresses', 'Work on it'], ['reaffirms', 'Say it is still not known']];

  /* poses and later: [work, year, place, quote]; later has its kind first; a later link proposed by the agent ends in true */
  var PROBLEMS = [
    { id: 'P-01', text: 'How the thickness of the bond line changes the life of a joint under variable loading', scope: 'Single-lap joints, toughened epoxy, block spectra',
      poses: [['Okonkwo et al.', 2019, 'page 14', 'the role of thickness under spectrum loading remains to be established']],
      later: [['resolves', 'Duarte et al.', 2023, 'page 9', 'a life model with thickness as a parameter predicts all four spectra'], ['disputes', 'Wang and Li', 2022, 'page 11', 'no single dependence on thickness holds above 0.4 mm'], ['reaffirms', 'Nakamura et al.', 2020, 'page 2', 'thickness effects in spectrum fatigue are still not understood']] },
    { id: 'P-02', text: 'Whether parameters calibrated in mode I hold in mixed-mode fatigue', scope: 'Cohesive-zone models of bonded laminates',
      poses: [['Moreau et al.', 2017, 'page 16', 'transfer to mixed mode has not been tested'], ['Haverkamp et al.', 2018, 'page 12', 'further work should calibrate and validate in different modes']],
      later: [['addresses', 'Okonkwo et al.', 2019, 'page 12', 'the mode I parameters reproduced two of three mixities']] },
    { id: 'P-03', text: 'What the humidity of service does to the fatigue threshold', scope: 'Toughened epoxy, 23 to 60 °C',
      poses: [['Nakamura et al.', 2020, 'page 15', 'data on aged specimens near the threshold are lacking']], later: [] }
  ];
  var PROPOSED = [
    { id: 'P-04', proposed: true, text: 'Why scarf repairs fail earlier when the spectrum has few large cycles', scope: 'Scarf repairs, block spectra', poses: [['Duarte et al.', 2023, 'page 13', 'the early failures under sparse overloads are not explained by the model']], later: [] },
    { id: 'P-05', proposed: true, text: 'Which counting method suits joints whose stiffness falls during the test', scope: 'Not stated in the source', poses: [['Haverkamp et al.', 2018, 'page 11', 'rainflow assumes a constant stiffness, and how to relax this is an open question']], later: [['addresses', 'Duarte et al.', 2023, 'page 7', 'cycles were counted on the measured strain']] },
    { id: 'P-06', proposed: true, text: 'Whether machine-learned S–N curves hold outside the tests they were fitted to', scope: 'Adhesive joints', poses: [['Wang and Li', 2022, 'page 14', 'extrapolation beyond the training range was not assessed']], later: [] }
  ];
  var state = { view: 'all', selected: 'P-01', empty: false };
  function all() { return state.empty ? [] : PROBLEMS.concat(PROPOSED); }
  function find(id) { return all().filter(function (p) { return p.id === id; })[0]; }
  function n(count, one, many) { return count + ' ' + (count === 1 ? one : many); }
  function later(p, kind) { return p.later.filter(function (l) { return l[0] === kind; }); }
  /* What the later works did, in words, never as a state of the problem. */
  function summary(p) {
    var solved = later(p, 'resolves').length, disputed = later(p, 'disputes').length;
    if (solved) return n(solved, 'work says it solves it', 'works say they solve it') + (disputed ? '<span class="lg-prog">' + n(disputed, 'work disputes it', 'works dispute it') + '</span>' : '');
    if (later(p, 'addresses').length) return n(later(p, 'addresses').length, 'work tries', 'works try') + '<span class="lg-prog">none says it solves it</span>';
    return 'None found in your library';
  }
  function shown(p) {
    if (state.view === 'proposed' ? !p.proposed : p.proposed) return false;
    return (p.id + ' ' + p.text + ' ' + p.scope).toLowerCase().indexOf($('find').value.trim().toLowerCase()) >= 0;
  }
  var tag = '<span class="tag tag-agent">Proposed by the agent</span>';

  function list() {
    var rows = all().filter(shown);
    if (!rows.some(function (p) { return p.id === state.selected; })) state.selected = rows.length ? state.selected && find(state.selected) ? rows[0].id : '' : '';
    $('problems').querySelector('tbody').innerHTML = rows.map(function (p) {
      return '<tr data-id="' + p.id + '" tabindex="' + (p.id === state.selected ? 0 : -1) + '" aria-selected="' + (p.id === state.selected) + '"><td><span class="lg-text">' + p.text + '</span><span class="lg-meta"><span class="mono">' + p.id + '</span><span>' + p.scope + '</span>' + (p.proposed ? tag : '') + '</span></td>' +
        '<td>' + n(p.poses.length, 'work', 'works') + '<span class="lg-prog">' + p.poses.map(function (s) { return s[0].split(' ')[0] + ' ' + s[1]; }).join(', ') + '</span></td><td>' + summary(p) + '</td></tr>';
    }).join('');
    var none = !rows.length;
    $('problems').hidden = none; $('empty').hidden = !state.empty; $('none').hidden = !none || state.empty;
    $('count').textContent = state.empty ? '' : n(rows.length, 'problem', 'problems');
    document.querySelectorAll('.tree-row').forEach(function (row) { var on = row.dataset.show === state.view; row.setAttribute('aria-selected', on); row.tabIndex = on ? 0 : -1; if (row.dataset.show !== 'claims') row.querySelector('.badge-count').textContent = all().filter(function (p) { return !!p.proposed === (row.dataset.show === 'proposed'); }).length; });
  }
  function passage(s, proposed) {
    return '<div class="lg-ev"><blockquote class="quote">“' + s[3] + '”</blockquote><a href="reader.html">' + s[0] + ' ' + s[1] + '</a><span class="meta">, ' + s[2] + '</span>' + (proposed ? ' ' + tag : '') + '</div>';
  }
  function detail() {
    var p = find(state.selected);
    $('about-id').textContent = p ? p.id : 'your open problems';
    if (!p) { $('detail').innerHTML = '<p class="lg-nothing">Select a problem to see who states it and what later works did.</p>'; return; }
    var item = function (glyph, name, attr) { return '<button class="menu-item" type="button" role="menuitem" ' + attr + '>' + icon(glyph) + '<span class="grow">' + name + '</span></button>'; };
    var groups = KINDS.map(function (k) {
      var works = later(p, k[0]);
      return works.length ? '<h3 class="lg-rel">' + k[1] + '<span class="meta tnum">' + works.length + '</span></h3>' + works.map(function (w) { return passage(w.slice(1)); }).join('') : '';
    }).join('');
    $('detail').innerHTML =
      '<section aria-label="Statement"><div class="lg-top"><span class="mono">' + p.id + '</span><span class="grow"></span>' + (p.proposed ? '' : '<div class="menu-anchor"><button class="btn btn-ghost btn-icon btn-sm" type="button" id="opts" aria-haspopup="menu" aria-expanded="false" aria-controls="opts-menu" aria-label="Problem options" title="Problem options">' + icon('more') + '</button><div class="menu" id="opts-menu" role="menu" aria-label="Problem options" hidden>' +
        item('pencil', 'Edit…', 'data-edit') + item('comment', 'Make a note', '') + item('copy', 'Copy the text', '') + '<div class="menu-sep" role="separator"></div>' + item('trash', 'Remove', 'data-remove') + '</div></div>') + '</div>' +
      '<h2 class="claim-statement">' + p.text + '.</h2><p class="lg-scope"><b>Applies to</b> ' + p.scope + '</p></section>' +
      (p.proposed ? '<section class="proposal" aria-label="Proposal"><div class="proposal-head">' + agent + '<span class="label">Agent proposes</span><span class="what">this problem</span></div><p class="lg-draft-note">Read the words of the work first.</p><div class="card-actions"><button class="btn btn-sm btn-primary" type="button" data-keep>Keep</button><button class="btn btn-sm" type="button" data-edit>Edit…</button><button class="btn btn-sm btn-ghost" type="button" data-remove>Discard</button></div></section>' : '') +
      '<section aria-label="Stated by"><h2 class="ref-label">Stated by</h2>' + p.poses.map(function (s) { return passage(s); }).join('') + '</section>' +
      '<section aria-label="Later work"><div class="lg-sec"><h2 class="ref-label">Later work</h2><div class="menu-anchor"><button class="btn btn-sm" type="button" id="add" aria-haspopup="menu" aria-expanded="false" aria-controls="add-menu">Look for more' + icon('chevron-down').replace('class="i"', 'class="i i-sm"') + '</button><div class="menu" id="add-menu" role="menu" aria-label="Look for more" hidden>' +
        item('search', 'Search the literature…', 'data-search') + item('quote', 'Add a passage…', '') + '<button class="menu-item" type="button" role="menuitem" data-look>' + agent + '<span class="grow">Look in my library…</span></button></div></div></div>' +
        groups + (p.later.length ? '' : '<p class="meta">None found in your library.</p>') +
        '<p class="meta op-read">14 of 23 works could be read. Works outside your library were not looked at.</p></section>';
    AgentUI.menu('opts');
    AgentUI.menu('add');
  }
  function refresh() { list(); detail(); }

  var edit = AgentUI.modal('edit'), look = AgentUI.modal('look-dialog');
  function openLook() { look.open(); }
  $('look').addEventListener('click', openLook);
  $('empty-look').addEventListener('click', openLook);
  $('problem-new').addEventListener('click', function () { edit.open(); });
  $('empty-new').addEventListener('click', function () { edit.open(); });
  $('l-go').addEventListener('click', function () { look.close(); state.empty = false; state.view = 'proposed'; state.selected = 'P-04'; refresh(); });
  $('find').addEventListener('input', refresh);
  $('none-clear').addEventListener('click', function () { $('find').value = ''; refresh(); });
  document.addEventListener('click', function (event) {
    var row = event.target.closest('#problems tbody tr'), side = event.target.closest('.tree-row');
    if (row) { state.selected = row.dataset.id; refresh(); }
    else if (side && side.dataset.show === 'claims') location.href = 'ledger.html';
    else if (side) { state.view = side.dataset.show; refresh(); }
    else if (event.target.closest('[data-look]')) openLook();
    else if (event.target.closest('[data-search]')) location.href = 'discover-search.html';
    else if (event.target.closest('[data-edit]')) edit.open();
    else if (event.target.closest('[data-keep]')) { var p = find(state.selected); PROPOSED.splice(PROPOSED.indexOf(p), 1); p.proposed = false; PROBLEMS.push(p); refresh(); }
    else if (event.target.closest('[data-remove]')) { [PROBLEMS, PROPOSED].forEach(function (l) { var i = l.indexOf(find(state.selected)); if (i >= 0) l.splice(i, 1); }); refresh(); }
  });
  SharedUI.dockTabs();

  var hash = location.hash.slice(1);
  if (hash === 'empty') { state.empty = true; state.selected = ''; }
  if (hash === 'none-selected') state.selected = '';
  if (hash === 'proposed') { state.view = 'proposed'; state.selected = 'P-04'; }
  if (/^P-\d+$/.test(hash)) { state.selected = hash; if (find(hash) && find(hash).proposed) state.view = 'proposed'; }
  refresh();
  if (hash === 'none-selected') { state.selected = ''; document.querySelectorAll('#problems tr[aria-selected="true"]').forEach(function (r) { r.setAttribute('aria-selected', false); }); detail(); }
  if (hash === 'new') edit.open();
  if (hash === 'look') openLook();
})();

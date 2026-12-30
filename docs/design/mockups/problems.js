/* Open problems (problems.html, ADR-0017): what the works of the library say is not known, and what later works did about it.
   No problem is called open or solved: the page says what was read and what was found, and the person judges.
   What the agent proposes is apart: it is drawn only when asked for, with its own mark, and is never counted with the rest.
  The filter by theme shows the problems that works of the theme state. A work that solves one problem and states another is what
   chains them: it is said under its words (Leaves open).
   Two problems can be one: a person says so and their works are read together, or separated again; the agent only proposes it.
   States: #P-01 (or any problem), #none-selected, #proposed, #new, #new-work (a passage chosen), #edit, #look,
   #merge (which problem is the same), #merged (two read together), #same (the agent says two are one),
   #looking (the agent is reading), #empty. */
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
      later: [['resolves', 'Duarte et al.', 2023, 'page 9', 'a life model with thickness as a parameter predicts all four spectra', false, ['pass']], ['disputes', 'Wang and Li', 2022, 'page 11', 'no single dependence on thickness holds above 0.4 mm', false, ['fail', 'The page speaks of static strength, not of fatigue life.']], ['reaffirms', 'Nakamura et al.', 2020, 'page 2', 'thickness effects in spectrum fatigue are still not understood']] },
    { id: 'P-02', text: 'Whether parameters calibrated in mode I hold in mixed-mode fatigue', scope: 'Cohesive-zone models of bonded laminates',
      poses: [['Moreau et al.', 2017, 'page 16', 'transfer to mixed mode has not been tested'], ['Haverkamp et al.', 2018, 'page 12', 'further work should calibrate and validate in different modes']],
      later: [['addresses', 'Okonkwo et al.', 2019, 'page 12', 'the mode I parameters reproduced two of three mixities'], ['addresses', 'Wang and Li', 2022, 'page 6', 'the calibration was repeated on mixed-mode bending specimens', true]] },
    { id: 'P-03', text: 'What the humidity of service does to the fatigue threshold', scope: 'Toughened epoxy, 23 to 60 °C',
      poses: [['Duarte et al.', 2023, 'page 13', 'the model was not calibrated for humid air'], ['Nakamura et al.', 2020, 'page 15', 'data on aged specimens near the threshold are lacking']], later: [] }
  ];
  var PROPOSED = [
    { id: 'P-04', proposed: true, text: 'Why scarf repairs fail earlier when the spectrum has few large cycles', scope: 'Scarf repairs, block spectra', poses: [['Duarte et al.', 2023, 'page 13', 'the early failures under sparse overloads are not explained by the model']], later: [] },
    { id: 'P-05', proposed: true, text: 'Which counting method suits joints whose stiffness falls during the test', scope: 'Not stated in the source', poses: [['Haverkamp et al.', 2018, 'page 11', 'rainflow assumes a constant stiffness, and how to relax this is an open question']], later: [['addresses', 'Duarte et al.', 2023, 'page 7', 'cycles were counted on the measured strain']] },
    { id: 'P-06', proposed: true, text: 'Whether machine-learned S–N curves hold outside the tests they were fitted to', scope: 'Adhesive joints', poses: [['Wang and Li', 2022, 'page 14', 'extrapolation beyond the training range was not assessed']], later: [] }
  ];
  var state = { view: 'problems', selected: 'P-01', empty: false };
  function all() { return state.empty ? [] : PROBLEMS.concat(PROPOSED); }
  function find(id) { return all().filter(function (p) { return p.id === id; })[0]; }
  function n(count, one, many) { return count + ' ' + (count === 1 ? one : many); }
  /* What a person has not kept is drawn beside the problem, and never counted. */
  function later(p, kind, all) { return p.later.filter(function (l) { return l[0] === kind && (all || !l[5]); }); }
  /* What the later works did, in words, never as a state of the problem. */
  function summary(p) {
    var solved = later(p, 'resolves').length, disputed = later(p, 'disputes').length;
    if (solved) return n(solved, 'work says it solves it', 'works say they solve it') + (disputed ? '<span class="lg-prog">' + n(disputed, 'work disputes it', 'works dispute it') + '</span>' : '');
    if (later(p, 'addresses').length) return n(later(p, 'addresses').length, 'work tries', 'works try') + '<span class="lg-prog">none says it solves it</span>';
    return 'None found in your library';
  }
  function shown(p) {
    if (state.view === 'proposed' ? !p.proposed : p.proposed) return false;
    if ($('theme').value && THEME[$('theme').value].indexOf(p.id) < 0) return false;
    return [p].concat(p.merged || []).map(function (m) { return m.id + ' ' + m.text + ' ' + m.scope; }).join(' ').toLowerCase().indexOf($('find').value.trim().toLowerCase()) >= 0;
  }
  var tag = '<span class="tag tag-agent">Proposed by the agent</span>';

  function list() {
    var rows = all().filter(shown);
    if (!rows.some(function (p) { return p.id === state.selected; })) state.selected = rows.length ? state.selected && find(state.selected) ? rows[0].id : '' : '';
    $('problems').querySelector('tbody').innerHTML = rows.map(function (p) {
      return '<tr data-id="' + p.id + '" tabindex="' + (p.id === state.selected ? 0 : -1) + '" aria-selected="' + (p.id === state.selected) + '"><td><span class="lg-text">' + p.text + '</span><span class="lg-meta"><span class="mono">' + p.id + '</span><span>' + p.scope + '</span>' + (p.merged || []).map(function (m) { return '<span title="' + m.text + '">Also ' + m.id + '</span>'; }).join('') + (p.proposed ? tag : '') + (p.same ? '<span class="tag tag-agent">Same as ' + p.same[0] + '?</span>' : '') + '</span></td>' +
        '<td>' + n(p.poses.length, 'work', 'works') + '<span class="lg-prog">' + p.poses.map(function (s) { return s[0].split(' ')[0] + ' ' + s[1]; }).join(', ') + '</span></td><td>' + summary(p) + '</td></tr>';
    }).join('');
    var none = !rows.length;
    $('theme').hidden = state.empty; $('problems').hidden = none; $('empty').hidden = !state.empty; $('none').hidden = !none || state.empty;
    $('count').textContent = state.empty ? '' : n(rows.length, 'problem', 'problems');
    document.querySelectorAll('.tree-row').forEach(function (row) { var on = row.dataset.show === state.view; row.setAttribute('aria-selected', on); row.tabIndex = on ? 0 : -1; if (row.dataset.show === 'problems' || row.dataset.show === 'proposed') row.querySelector('.badge-count').textContent = all().filter(function (p) { return !!p.proposed === (row.dataset.show === 'proposed'); }).length; });
  }
  /* What a work that solves a problem says is not known: the problem it leaves, which is one of the list. */
  var THEME = { 'Fatigue of bonded joints': ['P-01', 'P-02', 'P-03'], 'Scarf repair': ['P-04'] };
  function leaves(p, s) {
    var open = PROBLEMS.filter(function (o) { return o !== p && o.poses.some(function (w) { return w[0] === s[0] && w[1] === s[1]; }); });
    return open.length ? '<p class="meta">Leaves open ' + open.map(function (o) { return '<a href="#' + o.id + '" title="' + o.text + '">' + o.id + '</a>'; }).join(', ') + '</p>' : '';
  }
  /* A second reader sees the page and the problem, not who proposed the work: what is said to solve or to dispute has its word. */
  var READING = { pass: ['check', 'A second reading agrees'], fail: ['alert', 'A second reading disagrees'], inconclusive: ['alert', 'A second reading cannot tell'] };
  function reading(r) { return r ? '<p class="meta"><span class="st st-sm' + (r[0] === 'fail' ? ' lg-bad' : '') + '">' + icon(READING[r[0]][0]) + READING[r[0]][1] + '</span> ' + (r[1] || '') + '</p>' : ''; }
  function passage(s, proposed, p) {
    return '<div class="lg-ev"><blockquote class="quote">“' + s[3] + '”</blockquote><a href="reader.html">' + s[0] + ' ' + s[1] + '</a><span class="meta">, ' + s[2] + '</span>' + reading(s[5]) + (p ? leaves(p, s) : '') + (proposed ? tag + '<div class="card-actions"><button class="btn btn-sm" type="button" data-link="keep">Keep</button><button class="btn btn-sm btn-ghost" type="button" data-link="discard">Discard</button></div>' : '') + '</div>';
  }
  /* The other sentence of a problem that was said twice. Its works are among those of the page, and it can be separated. */
  function alsoSaid(p) {
    return !p.merged ? '' : '<section aria-label="Also said as"><h2 class="ref-label">Also said as</h2>' + p.merged.map(function (m) { return '<div class="lg-ev"><p>' + m.text + '</p><span class="meta"><span class="mono">' + m.id + '</span> ' + m.scope + '</span><div class="card-actions"><button class="btn btn-sm" type="button" data-split="' + m.id + '">Separate</button></div></div>'; }).join('') + '</section>';
  }
  function sameAs(p) {
    return !p.same ? '' : '<section class="proposal" aria-label="Same problem"><div class="proposal-head">' + agent + '<span class="label">Agent proposes</span><span class="what">that this is the same as ' + p.same[0] + '</span></div><p class="lg-other-text">' + find(p.same[0]).text + '</p><p class="lg-scope"><b>Applies to</b> ' + find(p.same[0]).scope + '</p><p class="lg-draft-note">' + p.same[1] + '</p><div class="card-actions"><button class="btn btn-sm btn-primary" type="button" data-same="keep">Merge</button><button class="btn btn-sm btn-ghost" type="button" data-same="discard">Discard</button></div></section>';
  }
  /* The one that is open keeps its sentence, and the works of both are read together. */
  function merge(p, other) {
    PROBLEMS.splice(PROBLEMS.indexOf(other), 1);
    p.before = { poses: p.poses, later: p.later }; p.other = other;
    p.poses = p.poses.concat(other.poses); p.later = p.later.concat(other.later); p.merged = (p.merged || []).concat([other]);
    delete p.same; delete other.same; refresh();
  }
  function split(p) { p.poses = p.before.poses; p.later = p.before.later; delete p.merged; PROBLEMS.push(p.other); PROBLEMS.sort(function (a, b) { return a.id < b.id ? -1 : 1; }); refresh(); }
  function detail() {
    var p = find(state.selected);
    $('about-id').textContent = p ? p.id : 'your open problems';
    if (!p) { $('detail').innerHTML = '<p class="lg-nothing">Select a problem to see who states it and what later works did.</p>'; return; }
    var item = function (glyph, name, attr) { return '<button class="menu-item" type="button" role="menuitem" ' + attr + '>' + icon(glyph) + '<span class="grow">' + name + '</span></button>'; };
    var groups = KINDS.map(function (k) {
      var works = later(p, k[0], true);
      return works.length ? '<h3 class="lg-rel">' + k[1] + (later(p, k[0]).length ? '<span class="meta tnum">' + later(p, k[0]).length + '</span>' : '') + '</h3>' + works.map(function (w) { return passage(w.slice(1), w[5], k[0] === 'resolves' ? p : null); }).join('') : '';
    }).join('');
    $('detail').innerHTML =
      '<section aria-label="Statement"><div class="lg-top"><span class="mono">' + p.id + '</span><span class="grow"></span>' + (p.proposed ? '' : '<div class="menu-anchor"><button class="btn btn-ghost btn-icon btn-sm" type="button" id="opts" aria-haspopup="menu" aria-expanded="false" aria-controls="opts-menu" aria-label="Problem options" title="Problem options">' + icon('more') + '</button><div class="menu" id="opts-menu" role="menu" aria-label="Problem options" hidden>' +
        item('pencil', 'Edit…', 'data-edit') + item('copy', 'Copy the text', '') + item('merge', 'Same problem as…', 'data-merge') + '<div class="menu-sep" role="separator"></div>' + item('trash', 'Remove', 'data-remove') + '</div></div>') + '</div>' +
      '<h2 class="claim-statement">' + p.text + '.</h2><p class="lg-scope"><b>Applies to</b> ' + p.scope + '</p></section>' + alsoSaid(p) + sameAs(p) +
      (p.proposed ? '<section class="proposal" aria-label="Proposal"><div class="proposal-head">' + agent + '<span class="label">Agent proposes</span><span class="what">this problem</span></div><p class="lg-draft-note">Read the words of the work first.</p><div class="card-actions"><button class="btn btn-sm btn-primary" type="button" data-keep>Keep</button><button class="btn btn-sm" type="button" data-edit>Edit…</button><button class="btn btn-sm btn-ghost" type="button" data-remove>Discard</button></div></section>' : '') +
      '<section aria-label="Stated by"><h2 class="ref-label">Stated by</h2>' + p.poses.map(function (s) { return passage(s); }).join('') + '</section>' +
      '<section aria-label="Later work"><div class="lg-sec"><h2 class="ref-label">Later work</h2><div class="menu-anchor"><button class="btn btn-sm" type="button" id="add" aria-haspopup="menu" aria-expanded="false" aria-controls="add-menu">Look for more' + icon('chevron-down').replace('class="i"', 'class="i i-sm"') + '</button><div class="menu" id="add-menu" role="menu" aria-label="Look for more" hidden>' +
        item('search', 'Search the literature…', 'data-search') + item('link', 'Works that cite it…', 'data-citing') + item('quote', 'Add a passage…', 'data-edit') + '<button class="menu-item" type="button" role="menuitem" data-look>' + agent + '<span class="grow">Look in my library</span></button></div></div></div>' +
        groups + (p.later.length ? '' : '<p class="meta">None found in your library.</p>') +
        '<p class="meta lg-read">14 of 23 works could be read. Works outside your library were not looked at.</p></section>';
    AgentUI.menu('opts');
    AgentUI.menu('add');
  }
  function refresh() { list(); detail(); }
  /* While the agent reads, the line says so and nothing asks it again. */
  function looking() { $('looking').hidden = false; $('look').style.display = 'none'; }

  var edit = AgentUI.modal('edit'), look = AgentUI.modal('look-dialog'), same = AgentUI.modal('merge');
  function openMerge(p) {
    $('merge-title').textContent = p.id + ' is the same problem as…';
    $('merge-note').textContent = 'The works of both are read together, and ' + p.id + ' keeps its sentence and what it applies to. You can separate them later.';
    $('merge-with').innerHTML = PROBLEMS.filter(function (o) { return o !== p; }).map(function (o) { return '<label class="choice"><input type="radio" name="same-as" value="' + o.id + '"><span><b>' + o.text + '</b><span class="meta">' + o.id + ' · ' + o.scope + '</span></span></label>'; }).join('');
    same.open();
  }
  $('merge-go').addEventListener('click', function () { var on = document.querySelector('#merge-with input:checked'); if (!on) { document.querySelector('#merge-with input').focus(); return; } same.close(); merge(find(state.selected), find(on.value)); });
  function openLook() { look.open(); }
  $('look').addEventListener('click', openLook);
  $('empty-look').addEventListener('click', openLook);
  $('problem-new').addEventListener('click', function () { openEdit(); });
  $('empty-new').addEventListener('click', function () { openEdit(); });
  $('l-go').addEventListener('click', function () { look.close(); looking(); });
  $('find').addEventListener('input', refresh);
  $('theme').addEventListener('change', refresh);
  $('none-clear').addEventListener('click', function () { $('find').value = ''; $('theme').value = ''; refresh(); });
  /* The window of a problem: the works it has, and each one that is added says what it does about the problem. */
  var SAYS = ['Says it is not known', 'Says it solves it', 'Disputes a solution', 'Works on it', 'Says it is still not known'];
  var works = [];
  function drawWorks() {
    $('e-ev').hidden = !works.length;
    $('e-ev').innerHTML = works.map(function (w, i) {
      return '<li><span class="grow">' + w[0] + '</span>' + (w[2] ? '<select class="select" aria-label="What it says about the problem">' + SAYS.map(function (x) { return '<option' + (x === w[1] ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select><button class="btn btn-ghost btn-icon btn-sm" type="button" aria-label="Remove ' + w[0] + '" title="Remove" data-drop="' + i + '">' + icon('x') + '</button>' : '<span class="meta">' + w[1] + '</span>') + '</li>';
    }).join('');
  }
  function openEdit(p, added) {
    $('edit-title').textContent = p ? 'Edit ' + p.id : 'New open problem';
    $('edit-note').hidden = !!p;
    $('e-text').value = p ? p.text : ''; $('e-scope').value = p ? p.scope : '';
    works = p ? p.poses.map(function (s) { return [s[0] + ' ' + s[1] + ', ' + s[2], SAYS[0]]; }).concat(p.later.map(function (l) { return [l[1] + ' ' + l[2] + ', ' + l[3], { resolves: SAYS[1], disputes: SAYS[2], addresses: SAYS[3], reaffirms: SAYS[4] }[l[0]]]; })) : [];
    if (added) works.push(['Nakamura et al. 2020, page 15', SAYS[0], true]);
    drawWorks(); edit.open();
  }
  ['e-pass', 'e-note'].forEach(function (id) { $(id).addEventListener('click', function () { works.push(['Nakamura et al. 2020, page 15', SAYS[0], true]); drawWorks(); }); });
  $('e-save').addEventListener('click', edit.close);
  document.addEventListener('click', function (event) {
    var drop = event.target.closest('[data-drop]');
    if (drop) { works.splice(Number(drop.dataset.drop), 1); drawWorks(); return; }
    var row = event.target.closest('#problems tbody tr'), side = event.target.closest('.tree-row');
    if (row) { state.selected = row.dataset.id; refresh(); }
    else if (side && side.dataset.show !== 'problems' && side.dataset.show !== 'proposed') location.href = 'ledger.html';
    else if (side) { state.view = side.dataset.show; refresh(); }
    else if (event.target.closest('[data-look]')) { looking(); }
    else if (event.target.closest('[data-link]')) { var kept = event.target.closest('[data-link]').dataset.link === 'keep', q = find(state.selected); q.later = q.later.filter(function (l) { return kept || !l[5]; }); q.later.forEach(function (l) { l.length = 5; }); refresh(); }
    else if (event.target.closest('[data-search]')) location.href = 'discover-search.html';
    else if (event.target.closest('[data-merge]')) openMerge(find(state.selected));
    else if (event.target.closest('[data-split]')) split(find(state.selected));
    else if (event.target.closest('[data-same]')) { var here = find(state.selected), twin = find(here.same[0]); if (event.target.closest('[data-same]').dataset.same === 'keep') merge(here, twin); else { delete here.same; delete twin.same; refresh(); } }
    else if (event.target.closest('[data-edit]')) openEdit(find(state.selected));
    else if (event.target.closest('[data-keep]')) { var p = find(state.selected); PROPOSED.splice(PROPOSED.indexOf(p), 1); p.proposed = false; PROBLEMS.push(p); refresh(); }
    else if (event.target.closest('[data-remove]')) { [PROBLEMS, PROPOSED].forEach(function (l) { var i = l.indexOf(find(state.selected)); if (i >= 0) l.splice(i, 1); }); refresh(); }
  });
  SharedUI.dockTabs();

  var hash = location.hash.slice(1);
  if (hash === 'empty') { state.empty = true; state.selected = ''; }
  if (hash === 'none-selected') state.selected = '';
  if (hash === 'proposed') { state.view = 'proposed'; state.selected = 'P-04'; }
  if (/^P-\d+$/.test(hash)) { state.selected = hash; if (find(hash) && find(hash).proposed) state.view = 'proposed'; }
  if (hash === 'merged') merge(PROBLEMS[0], PROBLEMS[2]);
  if (hash === 'same') { var why = 'Both ask what sets the life of a joint near its threshold, and a model that answers one answers the other.'; PROBLEMS[0].same = ['P-03', why]; PROBLEMS[2].same = ['P-01', why]; }
  refresh();
  if (hash === 'merge') openMerge(find(state.selected));
  if (hash === 'none-selected') { state.selected = ''; document.querySelectorAll('#problems tr[aria-selected="true"]').forEach(function (r) { r.setAttribute('aria-selected', false); }); detail(); }
  if (hash === 'new') openEdit();
  if (hash === 'new-work') openEdit(null, true);
  if (hash === 'edit') openEdit(find(state.selected));
  if (hash === 'looking') { looking(); }
  if (hash === 'look') openLook();
})();

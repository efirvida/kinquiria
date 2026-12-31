/* Systematic review (reviews.html, ADR-0019 to 0021). Mockup only: a sample review; the counts add up.
   Parts by hash: #protocol, #screening (the start), #extraction, #flow. States: #new (a first protocol), #edit-protocol (makes
   version 3), #conflict (two decisions that differ), #earlier (decided with an earlier version of the protocol, to look at again), #exclude (the reason an exclusion needs), #full-text (the second stage), #cell-invalid (a quote that is not
   in the document), #add-works (works that no search found, chosen in the library) and #flow-elsewhere (the flow that counts them),
   #retracted and #flow-retracted (an included work was retracted). */
(() => {
  'use strict';
  const $ = id => document.getElementById(id), { icon, esc, menu, contextMenu, dialog, agentTab, exportRows } = LibraryUI;
  SharedUI.dockTabs();

  /* The side panel's Reviews section: it exists only in a project that has a review. */
  const panel = document.querySelector('.sidepanel .panel-body');
  panel.querySelector('[aria-label="Imports"]').closest('details').insertAdjacentHTML('afterend', '<details class="panel-section is-folded" id="lib-reviews" open><summary class="section-label">' + icon('chevron-right', 'i-sm twisty') + '<span class="label">Systematic reviews</span></summary><nav class="tree" aria-label="Systematic reviews"><a class="tree-row" href="reviews.html" aria-current="page">' + icon('list-checks') + '<span class="label">Cohesive zones in fatigue of bonded joints</span><span class="trail"><span class="chip chip-selected" title="14 works wait for your decision">14</span></span></a></nav></details>');

  const CRITERIA = { E1: 'Not about bonded joints', E2: 'No fatigue loading', E3: 'No cohesive-zone model', E4: 'No test data to compare with' };
  const WORKS = [
    { t: 'A cohesive zone model for fatigue crack growth in adhesive joints under spectrum loading', m: 'Adler et al. · 2023 · Int. J. Fatigue', a: 'Bonded double-lap joints were loaded with a wind-turbine spectrum. A cohesive zone model with a damage law per cycle block predicts the crack length within 15 % of the tests. Load sequence matters more than the mean stress.', s: 'include', q: 'A cohesive zone model with a damage law per cycle block predicts the crack length within 15 % of the tests.' },
    { t: 'Static strength of thick adhesive bond lines in blade shells', m: 'Moreau and Sato · 2021 · Compos. Struct.', a: 'The static strength of bond lines from 3 to 12 mm was measured in four-point bending. Strength falls with thickness. Fatigue was not studied.', s: 'exclude', c: 'E2', q: 'Fatigue was not studied.' },
    { t: 'Fatigue delamination of bonded laminates with a rate-dependent interface', m: 'Lindqvist et al. · 2022 · Eng. Fract. Mech.', a: 'Delamination under cyclic loading is modelled with an interface whose toughness depends on the opening rate. Predictions follow the measured growth in mode I and mixed mode.', s: 'include', q: 'Delamination under cyclic loading is modelled with an interface whose toughness depends on the opening rate.' },
    { t: 'Life prediction of scarf repairs from S–N curves', m: 'Duarte · 2020 · J. Adhes. Sci. Technol.', a: 'S–N curves of repaired laminates are combined with a linear damage sum. The approach needs no crack model.', s: 'exclude', c: 'E3', q: 'The approach needs no crack model.' },
    { t: 'Interface damage in composite joints: progress report', m: 'Brandt · 2019 · Conference paper', a: 'Progress on a numerical method for joints is reported. Results will follow.', s: 'unclear' },
    { t: 'Virtual crack closure and cohesive elements compared for bonded fatigue', m: 'Whitfield et al. · 2021 · Finite Elem. Anal. Des.', a: 'Two methods are compared on the same bonded fatigue tests. Cohesive elements need a finer mesh, and both reproduce the measured growth.', d: 'include', by: 'You' },
    { t: 'Fatigue of bolted composite joints in humid air', m: 'Nkeng · 2018 · Compos. Part B', a: 'Bolted joints were cycled at 85 % humidity.', d: 'exclude', c: 'E1', q: 'Bolted joints were cycled at 85 % humidity.', by: 'You' },
    { t: 'A damage model for paste adhesives under cyclic shear', m: 'Hassan et al. · 2022 · Int. J. Adhes. Adhes.', a: 'A continuum damage model is fitted to cyclic shear tests of a paste adhesive. The bond line is reduced to an interface with a traction–separation law.', two: ['include', 'exclude'], c: 'E3', q: 'A continuum damage model is fitted to cyclic shear tests of a paste adhesive.' },
    { t: 'Mixed-mode fatigue of joints with a toughened epoxy', m: 'Tanaka et al. · 2017 · Polym. Test.', a: 'Growth rates are measured for four mode ratios. A cohesive law is calibrated in an appendix.', two: ['exclude', 'include'], c: 'E3', q: 'A cohesive law is calibrated in an appendix.' },
    { t: 'Fatigue design of adhesive joints: open questions', m: 'Ferreira · 2016 · Technical report', a: 'Open questions in the design of joints are listed.', d: 'unclear', by: 'You' },
    { stage: 'full', t: 'Cycle jump strategies for cohesive fatigue models', m: 'Sato et al. · 2020 · Comput. Methods Appl. M.', a: 'Four cycle jump strategies are compared for cohesive elements under fatigue loading.', s: 'exclude', c: 'E4', q: 'No comparison with experiments is attempted here.', p: 11 },
    { stage: 'full', t: 'Stiffness loss of bonded joints under block loading', m: 'Okonkwo et al. · 2019 · Compos. Struct.', a: 'A model of stiffness loss is calibrated on 54 single-lap coupons.', d: 'include', by: 'You' },
    { stage: 'full', t: 'An interface law for repeated impact on joints', m: 'Raman · 2017 · Compos. Part B', a: 'An interface law is used for repeated impact.', d: 'exclude', c: 'E3', q: 'The interface is linear up to failure.', p: 6, by: 'You' }
  ];
  const COUNTS = { abstract: { todo: 14, conflict: 2, unclear: 6, include: 33, exclude: 135 }, full: { todo: 1, conflict: 0, unclear: 0, include: 18, exclude: 9 } };
  let stage = 'abstract', COUNT = COUNTS.abstract;
  const SHOW = [['todo', 'To decide'], ['conflict', 'Disagreements'], ['unclear', 'Unclear'], ['include', 'Included'], ['exclude', 'Excluded']];
  const WORD = { include: 'Include', exclude: 'Exclude', unclear: 'Unclear' }, ICON = { include: 'check-circle', exclude: 'minus-circle', unclear: 'help-circle' };
  /* Decided with an earlier version: they are looked at again one by one; a new decision, also the same, takes the work out. */
  const EARLIER = 38, earlier = w => location.hash === '#earlier' && w.d && !w.again;
  const inList = w => (w.stage || 'abstract') === stage && (show === 'earlier' ? earlier(w) : groupOf(w) === show);
  const groupOf = w => w.two ? 'conflict' : w.d || 'todo';
  /* An included work that was retracted says so wherever it is listed, and the flow counts it. */
  const retracted = w => location.hash.endsWith('retracted') && w.t.startsWith('Stiffness loss') ? '<span class="chip chip-refuted lb-mark" title="You marked it as retracted.">' + icon('x-circle') + 'Retracted</span>' : '';
  const body = $('rv-body'), tbody = $('rv-works').tBodies[0];
  let show = 'todo', part = 'screening', current, cell;

  const fill = html => { document.querySelector('.dock [aria-controls="panel-reference"]').click(); $('rv-none').hidden = !!html; body.hidden = !html; body.innerHTML = html || ''; };
  const mark = (text, quote) => quote ? esc(text).replace(esc(quote), '<mark>' + esc(quote) + '</mark>') : esc(text);

  /* ---------- screening ---------- */
  const verdict = w => w.two ? '<span class="rv-verdict is-conflict">' + icon('split') + 'You: ' + w.two[0] + ', agent: ' + w.two[1] + '</span>'
    : w.d ? '<span class="rv-verdict is-' + w.d + '">' + icon(ICON[w.d]) + WORD[w.d] + (w.c ? ', ' + w.c : '') + '</span><span class="cell-meta">You</span>'
    : '<span class="rv-verdict is-suggested">' + icon('sparkle') + (w.s === 'unclear' ? 'Cannot tell' : 'Suggests ' + w.s) + (w.c ? ', ' + w.c : '') + '</span>';
  function drawWorks() {
    $('rv-show').innerHTML = SHOW.map(([id, label]) => '<option value="' + id + '"' + (id === show ? ' selected' : '') + '>' + label + ' · ' + COUNT[id] + '</option>').join('') + (location.hash === '#earlier' ? '<option value="earlier"' + (show === 'earlier' ? ' selected' : '') + '>Decided with an earlier version · ' + COUNT.earlier + '</option>' : '');
    const list = WORKS.filter(inList);
    if (!list.includes(current)) current = list[0];
    tbody.innerHTML = list.map(w => '<tr data-i="' + WORKS.indexOf(w) + '" aria-selected="' + (w === current) + '" tabindex="' + (w === current ? 0 : -1) + '"><td><div class="cell-lead"><span class="cell-title" title="' + esc(w.t) + '">' + esc(w.t) + '</span>' + retracted(w) + '</div><span class="cell-meta">' + esc(w.m) + '</span></td><td>' + verdict(w) + '</td></tr>').join('');
    $('rv-shown').innerHTML = (list.length ? list.length < COUNT[show] ? list.length + ' of ' + COUNT[show] + ' works.' : '' : 'None here.') + (stage === 'full' ? ' 1 is not in your library. <a href="#full-text">Add it</a><br>4 of the 33 works have no full text yet. <a href="library.html#complete">Get full texts</a>' : '');
    $('rv-progress').textContent = 190 - COUNTS.abstract.todo - COUNTS.abstract.conflict + ' of 190 decided';
    drawWork();
  }
  const criteria = picked => Object.entries(CRITERIA).map(([id, text]) => '<option value="' + id + '"' + (id === picked ? ' selected' : '') + '>' + id + ' · ' + text + '</option>').join('');
  function drawWork() {
    const w = current;
    if (!w) return fill('');
    const suggestion = !w.d && !w.two && w.s !== 'unclear' ? '<article class="proposal" aria-label="Agent suggestion"><div class="proposal-head">' + icon('sparkle', 'ico-agent') + '<span class="label">' + WORD[w.s] + (w.c ? ': ' + CRITERIA[w.c].toLowerCase() : '') + '</span></div><blockquote class="rv-quote">' + esc(w.q) + '</blockquote><p class="meta">' + (w.p ? 'Page ' + w.p : 'Abstract') + '</p><div class="card-actions"><button class="btn btn-sm btn-primary" type="button" data-act="accept">' + icon('check') + 'Accept</button><button class="btn btn-sm" type="button" data-act="reject">Reject</button></div></article>' : '';
    const conflict = w.two ? '<div class="rv-form"><div class="rv-side"><b>You: ' + w.two[0] + '</b>' + (w.two[0] === 'exclude' ? '<p class="meta">' + w.c + ' · ' + CRITERIA[w.c] + '</p>' : '<p class="meta">2026-12-18</p>') + '</div><div class="rv-side"><b>Agent: ' + w.two[1] + '</b>' + (w.two[1] === 'exclude' ? '<p class="meta">' + w.c + ' · ' + CRITERIA[w.c] + '</p>' : '') + '<blockquote class="rv-quote">' + esc(w.q) + '</blockquote></div><label class="field-label" for="rv-why">Why</label><input class="input" id="rv-why" placeholder="The reason stays with both decisions"><div class="card-actions"><button class="btn btn-sm" type="button" data-settle="include" disabled>Include</button><button class="btn btn-sm" type="button" data-settle="exclude" disabled>Exclude</button></div></div>' : '';
    const decide = w.two ? '' : '<div class="rv-decide" role="group" aria-label="Your decision">' + ['include', 'exclude', 'unclear'].map(d => '<button class="btn" type="button" data-decide="' + d + '" aria-pressed="' + (w.d === d) + '" title="' + WORD[d] + ' (' + d[0].toUpperCase() + ')">' + WORD[d] + '</button>').join('') + '</div>' +
      '<form class="rv-form" id="rv-reason" hidden><label class="field-label" for="rv-criterion">Why is it excluded?</label><select class="select" id="rv-criterion">' + '<option value="" disabled' + (w.d ? '' : ' selected') + '>Choose…</option>' + criteria(w.d && w.c) + '</select><label class="field-label" for="rv-text">Sentence that shows it</label><textarea class="textarea" id="rv-text" rows="2" placeholder="Select it in the abstract, or paste it">' + esc(w.d && w.q || '') + '</textarea><div class="card-actions"><button class="btn btn-sm btn-primary" type="submit">Exclude</button><button class="btn btn-sm" type="button" data-act="cancel">Cancel</button></div></form>';
    fill('<section class="ref-sec"><h2 class="ref-title">' + esc(w.t) + '</h2><p class="ref-line">' + esc(w.m) + '</p>' + (retracted(w) && '<p class="np-on">' + retracted(w) + '</p>') + suggestion + conflict + (stage === 'full' ? '<div class="ref-actions"><a class="btn btn-ghost" href="reader.html">' + icon('book-open') + 'Open the text</a></div>' : '') + decide + '</section><section class="ref-sec"><h3 class="ref-label">Abstract</h3><p class="abstract">' + mark(w.a, w.q) + '</p></section>' + (w.d === 'exclude' ? '<section class="ref-sec"><h3 class="ref-label">Excluded because</h3><p>' + w.c + ' · ' + CRITERIA[w.c] + '</p><blockquote class="rv-quote">' + esc(w.q) + '</blockquote><p class="meta">' + (w.p ? 'Page ' + w.p : 'Abstract') + '. You, 2026-12-18, with version 2 of the protocol</p></section>' : ''));
    const why = $('rv-why');
    if (why) why.oninput = () => body.querySelectorAll('[data-settle]').forEach(button => { button.disabled = !why.value.trim(); });
    const reason = $('rv-reason');
    if (reason) reason.onsubmit = event => { event.preventDefault(); if (!$('rv-criterion').value) return $('rv-criterion').focus(); if (!$('rv-text').value.trim()) return $('rv-text').focus(); w.c = $('rv-criterion').value; w.q = $('rv-text').value.trim(); settle('exclude'); };
  }
  function settle(d) {
    const from = groupOf(current), list = WORKS.filter(inList), next = list[list.indexOf(current) + 1] || list[0];
    if (d !== 'exclude') delete current.c;
    COUNT[from]--; COUNT[d]++;
    if (show === 'earlier') COUNT.earlier--;
    current.again = true;
    delete current.two; current.d = d; current.by = 'You';
    current = next; drawWorks();
    tbody.querySelector('[aria-selected="true"]')?.focus();
  }
  function decide(d) { if (!current || current.two) return; if (d !== 'exclude') return settle(d); $('rv-reason').hidden = false; $('rv-criterion').focus(); }
  tbody.addEventListener('click', event => { const row = event.target.closest('tr'); if (row) { current = WORKS[row.dataset.i]; drawWorks(); tbody.querySelector('[aria-selected="true"]').focus(); } });
  tbody.addEventListener('contextmenu', event => { const row = event.target.closest('tr'); if (!row) return; current = WORKS[row.dataset.i]; drawWorks(); contextMenu(event, 'This work', [...(current.two ? [] : [{ label: 'Include', icon: 'check-circle', key: 'I', act: () => decide('include') }, { label: 'Exclude…', icon: 'minus-circle', key: 'E', act: () => decide('exclude') }, { label: 'Unclear', icon: 'help-circle', key: 'U', act: () => decide('unclear') }, { sep: true }]), { label: 'Open the text', icon: 'book-open', act: () => { location.href = 'reader.html'; } }, { label: 'Ask the agent', icon: 'sparkle', act: () => agentTab('About ' + current.t) }], tbody.querySelector('[aria-selected="true"]')); });
  tbody.addEventListener('keydown', event => {
    const row = event.target.closest('tr'), to = { ArrowDown: row.nextElementSibling, ArrowUp: row.previousElementSibling }[event.key];
    if (to) { event.preventDefault(); current = WORKS[to.dataset.i]; drawWorks(); tbody.querySelector('[aria-selected="true"]').focus(); }
    const d = { i: 'include', e: 'exclude', u: 'unclear' }[event.key.toLowerCase()];
    if (d && !event.ctrlKey && !event.metaKey) { event.preventDefault(); decide(d); }
  });
  $('rv-show').onchange = event => { show = event.target.value; drawWorks(); };
  const setStage = to => { stage = to; COUNT = COUNTS[to]; $('rv-stage').value = to; };
  $('rv-stage').onchange = event => { setStage(event.target.value); show = 'todo'; current = undefined; drawWorks(); };
  body.addEventListener('click', event => {
    const d = event.target.closest('button')?.dataset;
    if (!d) return;
    if (d.decide) decide(d.decide);
    if (d.settle) settle(d.settle);
    if (d.act === 'accept') settle(current.s);
    if (d.act === 'reject') { current.s = 'unclear'; delete current.c; delete current.q; drawWorks(); }
    if (d.act === 'cancel') $('rv-reason').hidden = true;
    if (d.value) setCell(d.value);
  });

  /* ---------- extraction ---------- */
  const FIELDS = [['Material', 'text'], ['Load ratio R', 'number'], ['Specimens', 'number'], ['Model', 'one of 4']];
  const STATE = { proposed: ['sparkle', 'Suggested'], confirmed: ['check', 'Confirmed'], changed: ['pencil', 'Written by you'], none: ['minus-circle', 'Not reported'], invalid: ['alert', 'Quote not found'] };
  const C = (v, s, q, p) => ({ v, s, q, p });
  const TABLE = [
    ['Adler 2023', C('Glass/epoxy', 'confirmed', 'Unidirectional glass/epoxy adherends were used.', 4), C('0.1', 'confirmed', 'The load ratio was R = 0.1.', 5), C('24', 'proposed', 'A total of 24 joints were tested.', 5), C('Block-wise', 'proposed', 'Damage grows per cycle block.', 7)],
    ['Lindqvist 2022', C('Carbon/epoxy', 'confirmed', 'Carbon/epoxy plates, 16 plies.', 3), C('0.1', 'proposed', 'All tests at R = 0.1.', 4), C('Not reported', 'none'), C('Rate-dependent', 'confirmed', 'The toughness depends on the opening rate.', 6)],
    ['Whitfield 2021', C('Glass/epoxy', 'confirmed', 'Adherends of glass/epoxy.', 2), C('0.1', 'changed', 'R = 0.1 unless stated.', 4), C('18', 'confirmed', 'Six specimens for each of three geometries.', 4), C('Cycle-wise', 'proposed', 'Damage is added at every cycle.', 5)],
    ['Okonkwo 2019', C('Glass/epoxy', 'confirmed', 'Glass-fibre laminates with an epoxy paste.', 3), C('−1', 'invalid', 'fully reversed loading, R = −1', 6), C('54', 'confirmed', '54 single-lap coupons.', 5), C('Block-wise', 'confirmed', 'Stiffness loss is fitted per load block.', 7)],
    ['Duarte 2023', C('Glass/epoxy', 'proposed', 'Repaired glass/epoxy laminates.', 2), C('Not reported', 'none'), C('30', 'confirmed', 'Six coupons per stress level, five levels.', 3), C('Cycle-wise', 'confirmed', 'Damage per cycle.', 5)],
    ['Hassan 2020', C('Aluminium', 'confirmed', 'Aluminium 2024-T3 adherends.', 3), C('0.5', 'proposed', 'R was held at 0.5.', 3), C('12', 'proposed', 'Twelve joints.', 3), C('Cycle-wise', 'proposed', 'Cycle-by-cycle damage.', 4)]
  ];
  function drawCells() {
    const only = $('rv-cells-show').value, all = TABLE.flatMap(row => row.slice(1)), n = state => all.filter(c => c.s === state).length;
    $('rv-cells-count').textContent = n('proposed') + ' to confirm, ' + n('invalid') + ' quote not found, ' + n('none') + ' not reported';
    $('rv-cells').innerHTML = '<colgroup><col style="width:130px">' + FIELDS.map(() => '<col>').join('') + '</colgroup><thead><tr><th scope="col">Work</th>' + FIELDS.map(([name]) => '<th scope="col">' + name + '</th>').join('') + '</tr></thead><tbody>' + TABLE.map((row, r) => '<tr><td class="cell-title">' + row[0] + '</td>' + row.slice(1).map((c, i) => '<td class="rv-cell is-' + c.s + (only && only !== c.s ? ' is-dim' : '') + '" role="gridcell" tabindex="' + (c === cell ? 0 : -1) + '" data-cell="' + r + ',' + (i + 1) + '" aria-selected="' + (c === cell) + '" title="' + STATE[c.s][1] + '">' + icon(STATE[c.s][0]) + '<span class="trunc">' + esc(c.v) + '</span>' + (c.s === 'none' ? '' : '<span class="sr-only">, ' + STATE[c.s][1].toLowerCase() + '</span>') + '</td>').join('') + '</tr>').join('') + '</tbody>';
  }
  function drawCell() {
    if (!cell) return fill('');
    const r = TABLE.find(row => row.includes(cell)), [name, type] = FIELDS[r.indexOf(cell) - 1], s = cell.s;
    fill('<section class="ref-sec"><p class="ref-line">' + r[0] + '</p><h2 class="ref-title">' + name + ': ' + esc(cell.v) + '</h2><p class="rv-verdict' + (s === 'proposed' ? ' is-suggested' : s === 'invalid' ? ' is-conflict' : s === 'none' ? '' : ' is-include') + '">' + icon(STATE[s][0]) + STATE[s][1] + '</p>' +
      (cell.q ? '<blockquote class="rv-quote">' + esc(cell.q) + '</blockquote><p class="meta">Page ' + cell.p + (s === 'invalid' ? '. This sentence is not on the page: check it before you use the value.' : '') + '</p>' : '<p class="meta">Read in full: the text does not say.</p>') +
      '<div class="ref-actions">' + (s === 'proposed' || s === 'invalid' ? '<button class="btn' + (s === 'proposed' ? ' btn-primary' : '') + '" type="button" data-value="' + (s === 'proposed' ? 'confirm' : 'change') + '">' + (s === 'proposed' ? 'Confirm' : 'Correct…') + '</button>' : '') + (s !== 'invalid' ? '<button class="btn" type="button" data-value="change">' + (s ? 'Change…' : 'Write it…') + '</button>' : '') + (s !== 'none' ? '<button class="btn" type="button" data-value="none">Not reported</button>' : '') + '<a class="btn btn-ghost" href="reader.html">' + icon('book-open') + 'Open the page</a></div>' +
      '<form class="rv-form" id="rv-change" hidden><label class="field-label" for="rv-new">Value (' + type + ')</label><input class="input" id="rv-new" value="' + (s === 'none' ? '' : esc(cell.v)) + '"><label class="field-label" for="rv-new-quote">Sentence that shows it</label><textarea class="textarea" id="rv-new-quote" rows="2" placeholder="Select it in the text, or paste it"></textarea><div class="card-actions"><button class="btn btn-sm btn-primary" type="submit">Save</button></div></form></section>');
    $('rv-change').onsubmit = event => { event.preventDefault(); const quote = $('rv-new-quote').value.trim(); if (!quote) return $('rv-new-quote').focus(); Object.assign(cell, { v: $('rv-new').value, q: quote, p: cell.p || 1, s: 'changed' }); drawCells(); drawCell(); };
  }
  function setCell(act) { if (act === 'confirm') cell.s = 'confirmed'; if (act === 'none') Object.assign(cell, { v: 'Not reported', s: 'none', q: '' }); if (act === 'change') { $('rv-change').hidden = false; $('rv-new').focus(); return; } drawCells(); drawCell(); }
  $('rv-cells').addEventListener('click', event => { const at = event.target.closest('[data-cell]')?.dataset.cell.split(','); if (!at) return; pickCell(at); });
  const pickCell = at => { cell = TABLE[at[0]][at[1]]; drawCells(); drawCell(); $('rv-cells').querySelector('[aria-selected="true"]').focus(); };
  $('rv-cells').addEventListener('keydown', event => {
    const by = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[event.key], at = event.target.dataset.cell?.split(',').map(Number);
    if (!by || !at) return;
    event.preventDefault();
    if (TABLE[at[0] + by[0]] && at[1] + by[1] >= 1 && at[1] + by[1] <= FIELDS.length) pickCell([at[0] + by[0], at[1] + by[1]]);
  });
  $('rv-cells-show').onchange = drawCells;

  /* ---------- flow: counted from the records every time ---------- */
  const num = (n, text) => '<button class="rv-num" type="button" data-records="' + esc(text) + '" data-n="' + n + '" aria-pressed="false">' + n + ' ' + text + '</button>';
  function drawFlow() {
    const A = COUNTS.abstract, F = COUNTS.full;
    const elsewhere = location.hash === '#flow-elsewhere';
    $('part-flow').innerHTML = '<div class="rv-flow"><div class="rv-step">' + num(238, 'found') + '<p class="meta">OpenAlex 142, Semantic Scholar 96</p></div><div class="rv-apart"><p class="meta">Semantic Scholar gave the first 96 of 1,204 matches. The other 1,108 were not read.</p></div>' +
      '<div class="rv-step">' + num(190, 'different works') + '</div><div class="rv-apart">' + num(elsewhere ? 62 : 48, 'found twice') + (elsewhere ? '<div>' + num(14, 'added from elsewhere') + '</div><ul><li>' + num(12, 'from the references of other works') + '</li><li>' + num(2, 'that somebody suggested') + '</li></ul>' : '') + '</div>' +
      '<div class="rv-step">' + num(190 - A.todo, 'screened by title and abstract') + '</div><div class="rv-apart">' + num(A.exclude, 'excluded') + '<ul>' + [['71', 'E1'], ['44', 'E2'], [String(A.exclude - 115), 'E3']].map(([n, id]) => '<li>' + num(n, CRITERIA[id].toLowerCase()) + '</li>').join('') + '</ul><ul><li>' + num(A.unclear, 'unclear') + '</li><li>' + num(A.todo, 'not decided yet') + '</li><li>' + num(A.conflict, 'disagreements, not settled') + '</li></ul></div>' +
      '<div class="rv-step">' + num(A.include, 'full texts to read') + '</div><div class="rv-apart">' + num(5, 'without the full text') + '</div>' +
      '<div class="rv-step">' + num(A.include - 5, 'read in full') + '</div><div class="rv-apart">' + num(F.exclude, 'excluded') + '<ul><li>' + num(6, CRITERIA.E3.toLowerCase()) + '</li><li>' + num(F.exclude - 6, CRITERIA.E4.toLowerCase()) + '</li></ul><ul><li>' + num(A.include - 5 - F.exclude - F.include, 'not decided yet') + '</li></ul></div>' +
      '<div class="rv-step is-last">' + num(F.include, 'included') + '</div>' + (location.hash === '#flow-retracted' ? '<div class="rv-apart">' + num(1, 'retracted, or reported as retracted') + '</div>' : '') + '</div>' +
      '<p class="meta">The agent made 41 decisions as second reader, and you changed 6. Its accuracy on this question is <b>not measured</b>.</p>';
  }
  $('part-flow').addEventListener('click', event => {
    const button = event.target.closest('[data-records]');
    if (!button) return;
    $('part-flow').querySelectorAll('[data-records]').forEach(other => other.setAttribute('aria-pressed', String(other === button)));
    const n = Number(button.dataset.n), list = /^retracted/.test(button.dataset.records) ? WORKS.filter(retracted) : WORKS.slice(0, Math.min(5, n));
    fill('<section class="ref-sec"><h2 class="ref-title">' + n + ' ' + esc(button.dataset.records) + '</h2><ul class="lb-works">' + list.map(w => '<li><a href="library.html">' + esc(w.t) + '</a> ' + retracted(w) + '<p class="meta">' + esc(w.m) + '</p></li>').join('') + '</ul>' + (n > list.length ? '<p class="meta">' + list.length + ' of ' + n + ' works.</p>' : '') + '</section>');
  });

  /* ---------- protocol ---------- */
  const READERS = { one: 'You decide alone', agent: 'You decide, and the agent is the second reader', two: 'Two people decide' };
  const readers = '<select class="select" id="rv-readers" aria-label="Who decides"><option value="one">' + READERS.one + '</option><option value="agent" selected>' + READERS.agent + '</option><option value="two" disabled>' + READERS.two + ' (needs a second person in the project)</option></select>';
  const score = '<p class="meta">Its accuracy on this kind of question is <b>not measured</b>. It only suggests; the report says how often you changed it.</p>';
  const VIEW = [['I', 'Studies fatigue of bonded joints'], ['I', 'Uses a cohesive-zone model'], ...Object.entries(CRITERIA)];
  function drawProtocol(mode) {
    const edit = mode !== 'read', fresh = mode === 'new', list = VIEW.filter(([id]) => id !== 'I'), incl = VIEW.filter(([id]) => id === 'I');
    const field = (id, label, value, hint) => '<section><h2><label for="' + id + '">' + label + '</label></h2><textarea class="textarea" id="' + id + '" rows="2" placeholder="' + hint + '">' + (fresh ? '' : value) + '</textarea></section>';
    const QUESTION = 'How well do cohesive-zone models predict fatigue life of bonded composite joints?';
    const x = name => '<button class="btn btn-ghost btn-icon btn-sm" type="button" aria-label="Remove ' + name + '" title="Remove">' + icon('x') + '</button>';
    const lines = (rows, label) => '<ul class="rv-list' + (edit ? ' is-edit' : '') + '">' + (fresh ? [] : rows).map(([id, text], i) => { const name = id === 'I' ? 'I' + (i + 1) : id; return '<li><span>' + name + '</span>' + (edit ? '<input class="input" aria-label="' + name + '" value="' + text + '">' + x(name) : '<span>' + text + '</span>') + '</li>'; }).join('') + '</ul>' + (edit ? '<div class="rv-add"><input class="input" aria-label="' + label + '" placeholder="' + label + '"><button class="btn btn-sm" type="button">Add</button></div>' : '');
    const FIELDS = [['Material', 'Text', 'The adherends, not the adhesive'], ['Load ratio R', 'Number', 'Lowest over highest load'], ['Specimens', 'Number', 'Tested in fatigue'], ['Model', 'One of several', '', 'Cycle-wise; block-wise; rate-dependent; other']];
    const fields = edit
      ? '<ul class="rv-list is-fields is-edit">' + FIELDS.map(([name, kind, means, answers]) => '<li><input class="input" aria-label="Name of the value" value="' + name + '"><select class="select" aria-label="What ' + name + ' is">' + ['Text', 'Number', 'One of several'].map(one => '<option' + (one === kind ? ' selected' : '') + '>' + one + '</option>').join('') + '</select>' + x(name) + '<input class="input" aria-label="What ' + name + ' means" placeholder="What it means, for whoever reads the works" value="' + means + '">' + (answers ? '<input class="input" aria-label="Answers of ' + name + '" placeholder="Its answers, with ; between them" value="' + answers + '">' : '') + '</li>').join('') + '</ul>'
      : '<ul class="rv-list is-fields">' + FIELDS.map(([name, kind, means, answers]) => '<li><span>' + name + '</span><span>' + (answers ? 'Cycle-wise, block-wise, rate-dependent or other' : kind + '. ' + means) + '</span></li>').join('') + '</ul>';
    $('part-protocol').innerHTML = '<div class="rv-protocol">' +
      (edit ? (fresh ? '<section><h2><label for="rv-title">Name</label></h2><input class="input" id="rv-title" placeholder="For example: Cohesive zones in fatigue of bonded joints"></section>' : '<p class="lb-warn">' + icon('info') + 'Saving makes version 3. The 174 decisions stay with version 2, and you choose which to look at again.</p>') + field('rv-question', 'Question', QUESTION, 'What do you want to know?') : '<section><h2>Question</h2><p>' + QUESTION + '</p></section>') +
      '<section><h2>Include when</h2>' + lines(incl, 'Another reason to include') + '</section><section><h2>Exclude when</h2>' + lines(list, 'Another reason to exclude') + '</section>' +
      '<section><h2>Where to search</h2>' + (fresh ? '<p>' + ['OpenAlex', 'Crossref', 'arXiv', 'Semantic Scholar', 'PubMed'].map((name, i) => '<label class="lb-check"><input type="checkbox"' + (i ? '' : ' checked') + '>' + name + '</label>').join('') + '</p>' + '<input class="input" aria-label="Search words" placeholder="Search words, as in Discover">' : '<p>OpenAlex and Semantic Scholar: cohesive zone, fatigue, and bonded or adhesive. From 2010. <a href="discover-search.html">Open the search</a></p>') + '</section>' +
      '<section><h2>What to extract</h2>' + (fresh ? '' : fields) + (edit ? '<div class="rv-add"><input class="input" aria-label="Another value to extract" placeholder="Another value to extract"><button class="btn btn-sm" type="button">Add</button></div>' : '') + '</section>' +
      '<section><h2>Who decides</h2>' + (edit ? readers : '<p>' + READERS.agent + '.</p>') + score + '</section>' +
      '<div class="rv-acts">' + (edit ? '<button class="btn btn-primary" type="button" id="rv-save">' + (fresh ? 'Start the review' : 'Save as version 3') + '</button><button class="btn" type="button" id="rv-cancel">Cancel</button>' : '<button class="btn" type="button" id="rv-edit">' + icon('pencil') + 'Change…</button>') + '</div>' +
      (edit ? '' : '<details class="ref-fold"><summary>' + icon('chevron-right', 'i-sm twisty') + '<span class="label">Versions</span><span class="meta">2</span></summary><ul class="rv-list is-fields"><li><span>Version 2</span><span>2026-12-12, by you. Added E4. 174 decisions</span></li><li><span>Version 1</span><span>2026-12-04, by you. 38 decisions, looked at again in version 2</span></li></ul></details>') + '</div>';
    if ($('rv-edit')) $('rv-edit').onclick = () => { location.hash = 'edit-protocol'; };
    if ($('rv-cancel')) $('rv-cancel').onclick = () => { if (fresh) location.href = 'library.html'; else location.hash = 'protocol'; };
    if ($('rv-save')) $('rv-save').onclick = () => { if (!fresh) $('rv-version').textContent = 'Protocol version 3'; location.hash = fresh ? 'screening' : 'protocol'; };
  }

  /* ---------- the report as a section of a manuscript (#add-to-manuscript) ---------- */
  function toManuscript() {
    const list = [['A cohesive-zone model for adhesive joints under spectrum loading', 'manuscript/main.tex'], ['Cohesive zones in fatigue: a review', 'manuscript/review.tex']];
    NoteParts.dialog({
      title: 'Add the report to a manuscript',
      body: '<div class="field"><svg class="i" aria-hidden="true"><use href="#i-search"/></svg><input class="input" type="search" aria-label="Search the manuscripts" placeholder="Search the manuscripts"></div><div class="np-choices np-pick" role="radiogroup" aria-label="Add the report to a manuscript">'
        + list.map(([name, where], i) => '<label class="np-choice"><input type="radio" name="np-pick"' + (i ? '' : ' checked') + '><span><b>' + esc(name) + '</b><span class="meta">' + where + '</span></span></label>').join('') + '</div><p class="meta">It is added as a section, before the references.</p>',
      actions: [{ label: 'Cancel' }, { label: 'Add', kind: 'primary' }],
      onOpen: root => root.querySelector('input[type="search"]').focus()
    });
  }

  /* Works that no search of the review found: several at once, and where they were heard of. */
  function addWorks() {
    const list = [['Haverkamp 2018', 'Block loading and the order of cycles in bonded joints'], ['Okafor 2020', 'Traction–separation laws for paste adhesives under cyclic shear'], ['Lindqvist 2022', 'Fatigue delamination of bonded laminates with a rate-dependent interface'], ['Marsh 2015', 'Crack growth in thick bond lines of wind-turbine blades']];
    NoteParts.dialog({
      title: 'Add works from your library',
      body: '<p class="dialog-note">For works that the search did not find. They are screened like the others, and the flow counts them apart.</p><div class="field"><svg class="i" aria-hidden="true"><use href="#i-search"/></svg><input class="input" type="search" aria-label="Search your library" placeholder="Search your library"></div><div class="np-choices np-pick" role="group" aria-label="Add works from your library">'
        + list.map(([name, title], i) => '<label class="np-choice"><input type="checkbox"' + (i < 2 ? ' checked' : '') + '><span><b>' + name + '</b><span class="meta">' + title + '</span></span></label>').join('') + '</div>'
        + '<div class="dialog-field"><label class="field-label" for="rv-from">Where they come from</label><select class="select" id="rv-from"><option>The references of other works</option><option>Somebody suggested them</option><option>Another place</option></select></div>',
      actions: [{ label: 'Cancel' }, { label: 'Add 2', kind: 'primary' }],
      onOpen: root => root.querySelector('input[type="search"]').focus()
    });
  }

  /* ---------- the page ---------- */
  menu($('rv-more'), 'This review', () => [
    ...(part === 'protocol' ? [] : [{ label: 'Change the protocol…', icon: 'pencil', act: () => { location.hash = 'edit-protocol'; } }]),
    ...(part === 'extraction' ? [{ label: 'Ask the agent to read what it has not read', icon: 'sparkle', act: () => agentTab('Full texts, 2 to read') }] : COUNT.todo ? [{ label: 'Ask the agent to screen the rest', icon: 'sparkle', act: () => agentTab('Screening, ' + COUNT.todo + ' to decide') }] : []),
    { label: 'Search again', icon: 'refresh', act: () => { location.href = 'discover-search.html'; } },
    { label: 'Add works from your library…', icon: 'library', act: addWorks },
    { sep: true },
    { label: 'Export the report', icon: 'download', sub: [{ label: 'Word', icon: 'file-text' }, { label: 'LaTeX', icon: 'file-text' }, { label: 'Add to a manuscript…', icon: 'pencil', act: toManuscript }, { note: 'The report says what is not decided yet and which works have no full text.' }] },
    { label: 'Export the flow', icon: 'share', sub: exportRows('flow') },
    { label: 'Export the decisions and values as CSV', icon: 'table' }
  ]);
  const parts = [...document.querySelectorAll('[data-part]')];
  parts.forEach(button => { button.onclick = () => { if (location.hash === '#' + button.dataset.part) show_(); else location.hash = button.dataset.part; }; });
  function show_() {
    const hash = location.hash.slice(1), fresh = hash === 'new';
    part = { protocol: 'protocol', new: 'protocol', 'edit-protocol': 'protocol', extraction: 'extraction', 'cell-invalid': 'extraction', flow: 'flow', 'flow-retracted': 'flow', 'flow-elsewhere': 'flow' }[hash] || 'screening';
    parts.forEach(button => { button.setAttribute('aria-pressed', String(button.dataset.part === part)); });
    ['protocol', 'screening', 'extraction', 'flow'].forEach(id => { $('part-' + id).hidden = id !== part; });
    $('rv-name').textContent = fresh ? 'New systematic review' : 'Cohesive zones in fatigue of bonded joints';
    $('rv-version').textContent = 'Protocol version ' + (hash === 'earlier' ? 3 : 2);
    ['rv-version', 'rv-more'].forEach(id => { $(id).hidden = fresh; });
    document.querySelector('.rv-steps').hidden = fresh; $('lib-reviews').hidden = fresh;
    $('rv-none').textContent = fresh ? 'Its works appear here once the review starts.' : { protocol: 'Select a work in Screening to see it here.', screening: 'Select a work to see it here.', extraction: 'Select a value to see where it comes from.', flow: 'Select a number to see its works.' }[part];
    fill('');
    if (part === 'protocol') drawProtocol(fresh ? 'new' : hash === 'edit-protocol' ? 'edit' : 'read');
    if (part === 'screening') { show = hash === 'conflict' || hash === 'earlier' ? hash : hash === 'retracted' ? 'include' : 'todo'; COUNTS.abstract.earlier = EARLIER; COUNTS.full.earlier = 27; current = hash === 'exclude' ? WORKS[4] : undefined; setStage(hash === 'full-text' || hash === 'retracted' ? 'full' : 'abstract'); drawWorks(); if (hash === 'exclude') decide('exclude'); }
    if (part === 'extraction') { cell = hash === 'cell-invalid' ? TABLE[3][2] : TABLE[0][3]; drawCells(); drawCell(); }
    if (part === 'flow') drawFlow();
    if (hash === 'flow-retracted') $('part-flow').querySelector('[data-records^="retracted"]').click();
    if (hash === 'add-to-manuscript') toManuscript();
    if (hash === 'add-works') addWorks();
  }
  window.addEventListener('hashchange', show_);
  show_();
})();

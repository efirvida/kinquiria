/* Claims (ledger.html): the list, its filters, and the Details of the selected claim, all drawn from one fixture.
   Checks are always in the same order: passage found, source supports it, result repeated, method is sound.
   Outcomes: p passed, i inconclusive, f failed, n not checked. There is no overall verdict, on purpose (ADR-0001).
   States: #C-011 (or any claim), #none-selected, #new, #check, #retract, #sources, #damage, #filters, #empty,
   #pick-passage and #pick-note (choosing evidence), #no-passages (nothing to choose from), #new-evidence (a claim with a
   passage chosen), #edit-evidence (the evidence of a draft), #not-found (a draft with a passage that is not in its text),
   #comments (a comment in each step), #against (what would show it false, and where somebody looked for it), #looked (saying so), #pick-result and #no-results (choosing a figure or a table of your own, ADR-0084),
   #pick-proof and #no-proofs (choosing a theorem of your Lean files, ADR-0085), #proof (a claim with a proof nobody compared with it yet), #proof-read, #proof-differs, #proof-changed, #proof-gap, #proof-other, #proof-refused, #proof-lost, #read-proof (the two texts side by side), #new-proof (a claim begun from a theorem),
   #estimated (a claim on numbers read from a figure, and on a result that has a newer one), #old-data (on a result made with data that changed, ADR-0094). */
(function () {
  'use strict';
  var DIMS = ['Passage found', 'Source supports it', 'Result repeated', 'Method is sound'];
  var OUT = { p: ['supported', 'Passed'], i: ['inconclusive', 'Inconclusive'], f: ['refuted', 'Failed'], n: ['notrun', 'Not checked'] };
  var $ = function (id) { return document.getElementById(id); };
  var icon = AgentUI.icon;

  /* evidence: [for | against | mentions, source, place, quote, why it was not found, { estimate, newer, oldData }]; checks: outcome, who and when, reason, limits */
  var CLAIMS = [
    { id: 'C-004', text: 'Mean fatigue life of the adhesive joints exceeds the baseline by at least 30 % under variable-amplitude loading', scope: 'Single-lap', more: 'glass-fibre/epoxy, toughened adhesive, 23 °C', ver: 3, last: ['Result', '1 day', 1], checks: 'ppin', used: ['results.tex, 2 places', 'Fatigue models, map'],
      ev: [['for', 'Okonkwo et al. 2019', 'page 7', 'the mean life rose by 34 % with respect to the reference joints'], ['for', 'Your result: life ratio', 'fatigue-sn-fit', 'ratio 1.31, n = 46']],
      why: ['', '', 'The second run gave 1.27, outside the tolerance of 2 %. The seed was not fixed.', ''], limits: ['', 'Judged on one laminate only.', '', ''], old: { 2: 'Passed on version 2, 9 December' } },
    { id: 'C-007', text: 'Secant stiffness loss precedes visible crack initiation in digital image correlation', scope: 'Single-lap', more: 'R = 0.1', ver: 5, last: ['Method', '3 days', 3], checks: 'pppi', used: ['results.tex, 1 place'], ev: [['for', 'Okonkwo et al. 2019', 'page 9', 'stiffness fell in every specimen before a crack was seen'], ['for', 'Your result: life ratio', 'fatigue-sn-fit', '44 of 46 coupons']], why: ['', '', '', 'The camera saw one side of the joint.'] },
    { id: 'C-011', text: 'Rainflow counting predicts block-spectrum life of bonded joints within a factor of 2', scope: 'Single-lap', more: 'block spectra with up to 6 levels', ver: 4, last: ['Support', '2 days', 2], checks: 'pini', used: ['results.tex, 1 place'],
      ev: [['for', 'Haverkamp et al. 2018', 'page 5', 'predicted lives fall within a factor of 1.9 of the tests'], ['against', 'Duarte et al. 2023', 'page 9', 'rainflow counting overestimated life by a factor of 2.6'], ['against', 'Moreau et al. 2017', 'page 3', 'predictions were unconservative after ageing']],
      why: ['', 'Two readings disagree: one takes the factor over all blocks, the other finds two blocks left out.', '', 'The counting threshold is not reported.'], saw: ['', 'Neither reading saw the agent’s reasons.', '', ''],
      findings: [['Priya Nair', 'open', 'Duarte 2023 tests scarf joints, not single-lap ones. Does it count against this claim?', '2 days'], ['The agent', 'addressed', 'The claim did not say how many load levels it covers.', 'answered in version 4'], ['Tomás Herrera', 'confirmed', 'The passage is on page 5, not on page 6.', 'checked again in version 3']] },
    { id: 'C-012', text: 'Mode mixity has no significant effect on the fatigue threshold energy release rate', scope: 'DCB, MMB', more: 'fatigue threshold only', ver: 2, last: ['Support', '4 days', 4], checks: 'ppnf', ev: [['for', 'Nakamura et al. 2020', 'page 11', 'no significant effect of mode ratio was observed (p = 0.21)']], why: ['Checked with an older rule for finding passages. Worth doing again.', '', '', 'A test that finds no difference does not show there is none.'], stale: 0 },
    { id: 'C-015', text: 'A bond-line thickness between 0.1 and 0.3 mm does not change the life ratio', scope: 'Single-lap', draft: 'you', ver: 1, last: null, checks: 'nnnn', ev: [] },
    { id: 'C-016', text: 'Cohesive-zone parameters calibrated on mode I data transfer to mixed-mode fatigue', scope: 'DCB, MMB', ver: 6, last: ['Result', '5 days', 5], checks: 'pipn', ev: [['for', 'Okonkwo et al. 2019', 'page 12', 'the mode I parameters reproduced the mixed-mode growth rates'], ['for', 'Your result: calibrated parameters', 'cohesive-calibration', 'error 7 %']], why: ['', 'The source covers one mode ratio.', '', ''] },
    { id: 'C-018', text: 'A 0.2 mm bond-line maximises the fatigue life of the scarf repair', scope: 'Scarf repair', ver: 2, last: ['Support', '6 days', 6], checks: 'pinn', retracted: true, ev: [['for', 'Castel et al. 2014', 'page 8', 'the longest lives were obtained at 0.2 mm']], why: ['', 'One thickness series, four specimens.', '', ''] },
    { id: 'C-019', text: 'Humidity ageing shifts the S–N slope of the adhesive joint by less than 10 %', scope: 'Single-lap', more: 'glass-fibre/epoxy, toughened adhesive, aged 28 days at 23 °C and 50 % humidity', draft: 'agent', ver: 1, last: ['Passage', '20 min', 0], checks: 'pnnn', ev: [['for', 'Moreau et al. 2017', 'page 3', 'the slope changed by 6 % after conditioning'], ['mentions', 'Okonkwo et al. 2019', 'page 14', 'environmental conditioning was not studied']] },
    { id: 'C-021', text: 'Static strength of the scarf repair recovers at least 90 % of the pristine joint', scope: 'Scarf repair', ver: 4, last: ['Method', '1 day', 1], checks: 'pppp', used: ['Chapter 4, map'], ev: [['for', 'Duarte et al. 2023', 'page 6', 'repairs reached 93 % of the pristine strength']] },
    { id: 'C-023', text: 'Cycle-block loading underestimates damage relative to rainflow-counted spectra', scope: 'Single-lap', ver: 3, last: ['Passage', '2 days', 2], checks: 'ipin', ev: [['for', 'Haverkamp et al. 2018', 'pages 6 and 9', 'block loading gave consistently lower damage sums']], why: ['The same words are on page 6 and on page 9.', '', 'The damage sum changed with the block order.', ''], choose: true }
  ];
  /* What can be evidence: a highlight or a note on a passage of a reference. */
  var PASSAGES = [
    { src: 'Moreau et al. 2017', at: 'page 3', quote: 'the slope changed by 6 % after conditioning' },
    { src: 'Okonkwo et al. 2019', at: 'page 7', quote: 'the mean life rose by 34 % with respect to the reference joints', note: 'Holds only for spectrum B. Check the variance before citing.' },
    { src: 'Okonkwo et al. 2019', at: 'page 9', quote: 'stiffness fell in every specimen before a crack was seen', note: 'They saw it in every specimen, but the camera was on one side.' }
  ];
  /* Or a figure or a table you kept: from a notebook, from a script, or read from a figure of a paper. */
  var RESULTS = [
    { name: 'Fatigue life of the coupons', at: 'fatigue-sn-fit, cell 3' },
    { name: 'Stress against cycles, reference joints', at: 'Figure 5, Wang and Li 2022', estimate: true }
  ];
  /* Or a theorem of a Lean file, that Lean checked. */
  var PROOFS = [
    { name: 'damage_eqStress', at: 'proofs/fatigue.lean', states: '(hC : 0 < C) (hm : 0 < m) (hn : ∀ i ∈ s, 0 ≤ n i) (hσ : ∀ i ∈ s, 0 ≤ σ i) (hN : 0 < ∑ i ∈ s, n i) :\n(∑ i ∈ s, n i) / life C m (eqStress s n σ m) = damage s n σ C m' },
    { name: 'mean_nonneg', at: 'proofs/fatigue.lean', states: '0 ≤ (∑ i ∈ s, n i * σ i ^ m) / ∑ i ∈ s, n i' }
  ];
  /* What it is written with, as the file has it: without it nobody can tell what the theorem says. */
  var TERMS = '/-- Basquin: cycles to failure at a stress amplitude σ. -/\nnoncomputable def life (C m σ : ℝ) : ℝ := C / σ ^ m\n\n/-- Miner: the damage of n i cycles at each σ i. -/\nnoncomputable def damage (s : Finset ℕ) (n σ : ℕ → ℝ) (C m : ℝ) : ℝ :=\n  ∑ i ∈ s, n i / life C m (σ i)\n\n/-- The m-th power mean of the stresses. -/\nnoncomputable def eqStress (s : Finset ℕ) (n σ : ℕ → ℝ) (m : ℝ) : ℝ :=\n  ((∑ i ∈ s, n i * σ i ^ m) / ∑ i ∈ s, n i) ^ (1 / m)';
  /* Two facts, never one: Lean accepts the proof, and a person says that the theorem states what the claim says. */
  function proofState(p) {
    var st = function (glyph, text, bad) { return '<span class="st st-sm' + (bad ? ' lg-bad' : '') + '">' + icon(glyph) + text + '</span>'; };
    var act = function (text) { return '<div class="card-actions"><button class="btn btn-sm" type="button" data-read-proof>' + text + '</button></div>'; };
    if (p.gap) return st('alert', 'Rests on a gap: mean_nonneg is not proved', true);
    if (p.other) return st('alert', 'It is proved, and it states something else than when it was added', true);
    if (p.refused) return st('alert', 'Lean does not accept its file', true);
    if (p.lost) return st('alert', 'The theorem is not in its file any more', true);
    if (p.changed) return st('alert', 'The theorem changed since it was checked', true) + '<div class="card-actions"><button class="btn btn-sm" type="button" data-again>Check again</button></div>';
    return st('check-circle', 'Proved, checked by Lean 4.37.1') + (p.read === 'same' ? st('check-circle', 'States what the claim says, by you, today') + act('Compare again…') : p.read === 'differs' ? st('alert', 'States something else: ' + p.why, true) + act('Compare again…') : st('info', 'Nobody has compared it with the claim yet') + act('Compare with the claim…'));
  }
  var ESTIMATED = '<span class="st st-sm" title="Its numbers were read from a figure, not measured.">' + icon('info') + 'Estimated</span>';
  var LABEL = { 'for': 'For', against: 'Against', mentions: 'Only mentions it' };
  CLAIMS.forEach(function (c) { c.outs = c.checks.split(''); });
  var state = { view: 'all', sort: 'id', selected: 'C-019', open: '' };

  function count(c, rel) { return c.ev.filter(function (e) { return e[0] === rel; }).length; }
  function has(c, out) { return c.outs.indexOf(out) >= 0; }
  function dots(c) { return '<span class="dots" aria-hidden="true">' + c.outs.map(function (o) { return '<span class="dot s-' + OUT[o][0] + '"></span>'; }).join('') + '</span>'; }
  function progress(c) {
    var n = function (o) { return c.outs.filter(function (x) { return x === o; }).length; };
    return (4 - n('n')) + ' of 4 done' + (n('f') ? ' · ' + n('f') + ' failed' : '') + (n('i') ? ' · ' + n('i') + ' inconclusive' : '');
  }
  function spoken(c) { return c.outs.map(function (o, i) { return DIMS[i] + ': ' + OUT[o][1].toLowerCase(); }).join('. ') + '.'; }
  function status(c) {
    if (c.draft) return '<span class="tag' + (c.draft === 'agent' ? ' tag-agent' : ' lg-draft') + '">' + (c.draft === 'agent' ? 'Draft by the agent' : 'Draft') + '</span>';
    return '';
  }

  /* ---------- List ---------- */
  function shown(c) {
    var dim = $('dim').value, out = $('out').value, scope = $('scope').value;
    if ((c.id + ' ' + c.text + ' ' + c.scope).toLowerCase().indexOf($('find').value.trim().toLowerCase()) < 0) return false;
    if (state.view === 'drafts' && !c.draft) return false;
    if (state.view === 'unsettled' && !has(c, 'f') && !has(c, 'i')) return false;
    if (state.view === 'findings' && !(c.findings || []).some(function (f) { return f[1] === 'open'; })) return false;
    if (state.view === 'saved' && c.scope !== 'Scarf repair') return false;
    if (out && !(dim ? c.outs[dim] === out : has(c, out))) return false;
    if (scope && c.scope !== scope) return false;
    if ($('f-against').checked && !count(c, 'against')) return false;
    return !$('f-retracted').checked || !!c.retracted;
  }
  function list() {
    var kind = document.querySelector('.lg-other[data-kind="' + state.view + '"]');
    document.querySelectorAll('.lg-other').forEach(function (t) { t.hidden = t !== kind; });
    $('claims').hidden = !!kind;
    var order = { id: function (a, b) { return a.id < b.id ? -1 : 1; }, last: function (a, b) { return (a.last ? a.last[2] : 99) - (b.last ? b.last[2] : 99); }, against: function (a, b) { return count(b, 'against') - count(a, 'against'); } }[state.sort];
    var rows = CLAIMS.filter(shown).sort(order);
    $('claims').tBodies[0].innerHTML = rows.map(function (c) {
      var against = count(c, 'against');
      return '<tr data-id="' + c.id + '" aria-selected="' + (c.id === state.selected) + '" tabindex="' + (c.id === state.selected ? 0 : -1) + '"><td><span class="lg-text">' + c.text + '</span><span class="lg-meta"><span class="mono">' + c.id + '</span><span>' + c.scope + '</span>' + status(c) + (c.plan ? '<span>' + (c.plan.found ? 'Found on the way' : 'Planned') + '</span>' : '') + (c.retracted ? '<span class="st st-sm lg-bad">' + icon('minus-circle') + 'Rests on a retracted source</span>' : '') + (c.ev.some(function (e) { return e[5] && e[5].estimate; }) ? '<span class="st st-sm">' + icon('info') + 'Rests on estimated data</span>' : '') + '</span></td>' +
        '<td><span>' + count(c, 'for') + ' for</span><br><span class="' + (against ? 'lg-against' : 'muted') + '">' + against + ' against</span></td>' +
        '<td><span role="img" aria-label="' + spoken(c) + '" title="' + spoken(c) + '">' + dots(c) + '</span><span class="lg-prog">' + progress(c) + '</span></td>' +
        '<td data-c="last">' + (c.last ? c.last[0] + ', ' + c.last[1] : 'None yet') + '</td><td data-c="ver" class="tnum">' + c.ver + '</td></tr>';
    }).join('');
    document.querySelectorAll('#more-menu [data-col]').forEach(function (row) {
      document.querySelectorAll('#claims [data-c="' + row.dataset.col + '"]').forEach(function (cell) { cell.hidden = row.getAttribute('aria-checked') !== 'true'; });
    });
    var active = [$('out').value, $('scope').value, $('f-against').checked, $('f-retracted').checked].filter(Boolean).length;
    $('filters').querySelector('span').textContent = active ? 'Filters · ' + active : 'Filters';
    $('count').textContent = kind ? kind.tBodies[0].rows.length + ' shown' : rows.length + (rows.length === 1 ? ' claim' : ' claims');
    $('none').hidden = !!kind || rows.length > 0;
    document.querySelectorAll('[data-show]').forEach(function (row) { var on = row.dataset.show === state.view; row.setAttribute('aria-selected', String(on)); row.tabIndex = on ? 0 : -1; });
  }
  function summary() {
    $('sum-meta').textContent = CLAIMS.length + ' claims, by kind of check';
    $('summary').querySelector('tbody').innerHTML = DIMS.map(function (name, i) {
      return '<tr><td>' + name + '</td>' + ['p', 'i', 'f', 'n'].map(function (o) {
        var n = CLAIMS.filter(function (c) { return c.outs[i] === o; }).length;
        return '<td class="tnum"><span class="lg-n"><span class="dot s-' + OUT[o][0] + '"></span>' + n + '</span></td>';
      }).join('') + '</tr>';
    }).join('');
  }

  /* ---------- Details ---------- */
  function fold(id, label, meta, body) {
    return '<details class="ref-fold" data-fold="' + id + '"' + (state.open === id ? ' open' : '') + '><summary>' + icon('chevron-right').replace('class="i"', 'class="i i-sm twisty"') + '<span class="label">' + label + '</span><span class="meta">' + meta + '</span></summary>' + body + '</details>';
  }
  /* What the plan of the study has to do with it (ADR-0092). */
  function planned(c) {
    if (!c.plan) return '';
    return '<p class="lg-scope">' + (c.plan.found ? '<b>Found on the way</b> it was not in the <a href="study-plan.html#fixed">plan</a>' : '<b>Planned</b> “' + c.plan.expects + '”, in the <a href="study-plan.html#fixed">plan</a> since ' + c.plan.since) + '</p>' + (c.plan.late ? '<p class="st st-sm lg-bad">' + icon('alert') + 'A result it rests on was kept before that.</p>' : '');
  }
  /* "Nothing against" says something only when somebody looked for it, and where. */
  function looked(c) { return (c.looked || []).map(function (l) { return '<p class="meta">Looked for by you, ' + l[0] + ': ' + l[1] + '</p>'; }).join(''); }
  function evidence(c) {
    return ['for', 'against', 'mentions'].map(function (rel) {
      var items = c.ev.filter(function (e) { return e[0] === rel; });
      if (!items.length) return rel === 'mentions' ? '' : '<h3 class="lg-rel is-' + rel + '">' + LABEL[rel] + '<span class="meta">' + (rel !== 'against' ? 'none recorded' : c.looked ? 'none found' : 'none, nobody looked for it yet') + '</span></h3>' + (rel === 'against' ? looked(c) : '');
      return '<h3 class="lg-rel is-' + rel + '">' + LABEL[rel] + '<span class="meta tnum">' + items.length + '</span></h3>' + items.map(function (e) {
        var own = e[1].indexOf('Your result') === 0;
        if (e[5] && e[5].proof) return '<div class="lg-ev">' + '<a href="files-lean.html#proved">' + e[1] + '</a><span class="meta">, ' + e[2] + '</span>' + proofState(e[5].proof) + '</div>';
        return '<div class="lg-ev">' + (e[3] ? '<blockquote class="quote">“' + e[3] + '”</blockquote>' : '') + '<a href="' + (own ? 'notebook.html' : 'reader.html') + '">' + e[1] + '</a><span class="meta">, ' + e[2] + '</span>' + (c.retracted ? '<span class="st st-sm lg-bad">' + icon('minus-circle') + 'Retracted</span>' : '') + (e[4] ? '<span class="st st-sm lg-bad" title="' + e[4] + '">' + icon('alert') + 'Not found</span>' : '') + (e[5] && e[5].estimate ? ESTIMATED : '') + (e[5] && e[5].newer ? '<p class="meta">There is a newer one: ' + e[5].newer + '</p>' : '') + (e[5] && e[5].oldData ? '<p class="meta">Made with an earlier version of ' + e[5].oldData + '</p>' : '') + '</div>';
      }).join('') + (rel === 'against' ? looked(c) : '');
    }).join('');
  }
  function checks(c) {
    return '<ul class="lg-checks" aria-label="Checks">' + c.outs.map(function (o, i) {
      var head = '<span class="dot s-' + OUT[o][0] + '"></span><span class="grow">' + DIMS[i] + '</span><span class="lg-out">' + OUT[o][1] + '</span>';
      if (o === 'n') return '<li class="lg-check">' + head + '</li>';
      var line = function (label, text) { return text ? '<dt>' + label + '</dt><dd>' + text + '</dd>' : ''; };
      return '<li><details><summary class="lg-check">' + head + '</summary><dl class="lg-dl">' + line('Why', (c.why || [])[i] || 'It agrees with the source.') + line('Limits', (c.limits || [])[i]) + line('Who', c.by && c.by[i] ? c.by[i] : i === 0 ? 'The application, by comparing the text' : 'The agent, after a separate reading') + line('Saw', (c.saw || [])[i]) + line('On', 'version ' + c.ver) + line('Before', c.old && c.old[i]) + '</dl>' +
        (c.choose && i === 0 ? '<div class="card-actions"><button class="btn btn-sm" type="button" data-place="6">It is page 6</button><button class="btn btn-sm" type="button" data-place="9">It is page 9</button></div>' : '') +
        (c.stale === i ? '<div class="card-actions"><button class="btn btn-sm" type="button" data-again>Check again</button></div>' : '') + '</details></li>';
    }).join('') + '</ul>';
  }
  function findings(c) {
    var STEP = { open: ['circle-dot', 'Open'], addressed: ['circle-half', 'Answered'], confirmed: ['check-circle', 'Closed'] };
    var all = c.findings || [], open = all.filter(function (f) { return f[1] === 'open'; }).length;
    return fold('findings', 'Comments', all.length ? all.length + (open ? ' · ' + open + ' open' : '') : 'none', all.map(function (f, i) {
      return '<article class="lg-finding" aria-label="Comment by ' + f[0] + ', ' + STEP[f[1]][1].toLowerCase() + '"><div class="lg-f-top"><b>' + f[0] + '</b><span class="st st-sm lg-st-' + f[1] + '">' + icon(STEP[f[1]][0]) + STEP[f[1]][1] + '</span></div><p>' + f[2] + '</p><p class="meta">' + f[3] + '</p>' +
        (f[1] === 'open' ? '<div class="card-actions"><button class="btn btn-sm" type="button" data-step="' + i + ':addressed">Mark as answered</button><button class="btn btn-sm btn-ghost" type="button" data-edit>Edit the claim…</button></div>' : f[1] === 'addressed' ? '<div class="card-actions"><button class="btn btn-sm" type="button" data-step="' + i + ':confirmed">Close</button><button class="btn btn-sm btn-ghost" type="button" data-step="' + i + ':open">Open again</button></div>' : '<div class="card-actions"><button class="btn btn-sm btn-ghost" type="button" data-step="' + i + ':open">Open again</button></div>') + '</article>';
    }).join('') + '<div class="lg-say"><label class="sr-only" for="say">Comment on this claim</label><input class="input" id="say" placeholder="Comment on this claim"><button class="btn btn-sm" type="button" data-say>Add</button></div>');
  }
  function history(c) {
    var rows = [];
    if (c.accepted) rows.push('Accepted by you, just now');
    if (!c.draft && !c.accepted) rows.push('Accepted by you, version 1');
    if (c.id === 'C-011') rows.push('You rejected a suggestion of the agent: “within a factor of 3”');
    if (c.ver > 1) rows.unshift('Version ' + c.ver + ': the text or its limits changed');
    rows.push(c.draft === 'agent' || c.id !== 'C-015' ? 'Drafted by the agent, from a literature search' : 'Written by you');
    return fold('history', 'History', 'version ' + c.ver, '<ol class="lg-hist">' + rows.map(function (r) { return '<li>' + r + '</li>'; }).join('') + '</ol>');
  }
  function detail() {
    var c = CLAIMS.find(function (x) { return x.id === state.selected; });
    $('about-id').textContent = c ? c.id : 'your claims';
    if (!c) { $('detail').innerHTML = '<p class="lg-nothing">Select a claim to see its evidence and its checks.</p>'; return; }
    var item = function (glyph, name, attr) { return '<button class="menu-item" type="button" role="menuitem" ' + attr + '>' + icon(glyph) + '<span class="grow">' + name + '</span></button>'; };
    $('detail').innerHTML =
      '<section aria-label="Statement"><div class="lg-top"><span class="mono">' + c.id + '</span>' + status(c) + '<span class="grow"></span><div class="menu-anchor"><button class="btn btn-ghost btn-icon btn-sm" type="button" id="opts" aria-haspopup="menu" aria-expanded="false" aria-controls="opts-menu" aria-label="Claim options" title="Claim options">' + icon('more') + '</button><div class="menu" id="opts-menu" role="menu" aria-label="Claim options" hidden>' +
      item('pencil', 'Edit…', 'data-edit') + item('quote', 'Add evidence…', 'data-edit data-adding') + item('comment', 'Make a note', '') + item('copy', 'Copy the text', '') + (c.ev.length && !c.retracted ? '<div class="menu-sep" role="separator"></div>' + item('minus-circle', 'A source was retracted…', 'data-retract="' + c.ev[0][1] + '"') : '') + '</div></div></div>' +
      '<h2 class="claim-statement">' + c.text + '.</h2><p class="lg-scope"><b>Applies to</b> ' + c.scope + (c.more ? ', ' + c.more : '') + '</p>' + (c.falseIf ? '<p class="lg-scope"><b>False if</b> ' + c.falseIf + '</p>' : '') + planned(c) + '</section>' +
      (c.draft ? '<section class="' + (c.draft === 'agent' ? 'proposal' : 'card') + '" aria-label="Draft">' + (c.draft === 'agent' ? '<div class="proposal-head"><svg class="i ico-agent" aria-hidden="true"><use href="#i-sparkle"/></svg><span class="label">Agent proposes</span><span class="what">this claim</span></div>' : '') + '<p class="lg-draft-note">Once accepted, with your name, you can cite it in a manuscript. Its checks stay as they are.</p><div class="card-actions"><button class="btn btn-primary" type="button" data-accept' + (c.outs[0] === 'p' ? '' : ' disabled title="' + (c.ev.length ? 'Every passage has to be found in its source first.' : 'It needs a passage that was found in its source first.') + '"') + '>Accept</button><button class="btn" type="button" data-reject>' + (c.draft === 'agent' ? 'Reject' : 'Discard') + '</button></div></section>' : '') +
      '<section aria-label="Evidence"><div class="lg-sec"><h2 class="ref-label">Evidence</h2><button class="btn btn-sm" type="button" data-act="evidence">Add evidence…</button></div>' + evidence(c) + '</section>' +
      '<section aria-label="Checks"><div class="lg-sec"><h2 class="ref-label">Checks</h2><div class="menu-anchor"><button class="btn btn-sm" type="button" id="do" aria-haspopup="menu" aria-expanded="false" aria-controls="do-menu">Check' + icon('chevron-down').replace('class="i"', 'class="i i-sm"') + '</button><div class="menu" id="do-menu" role="menu" aria-label="Check" hidden>' +
      item('search', 'Look for the passages again', 'data-again') + item('pencil', 'Record what you checked…', 'data-check') + item('target', 'Record a search against it…', 'data-looked') + '<button class="menu-item" type="button" role="menuitem" data-ask>' + '<svg class="i ico-agent" aria-hidden="true"><use href="#i-sparkle"/></svg><span class="grow">Have it reviewed…</span></button></div></div></div>' + checks(c) + '</section>' +
      '<div class="lg-folds">' + findings(c) + fold('used', 'Used in', c.used ? String(c.used.length) : 'nowhere yet', '<ul class="lg-hist">' + (c.used || []).map(function (u) { return '<li>' + u + '</li>'; }).join('') + '</ul>') + history(c) + '</div>';
    AgentUI.menu('opts');
    AgentUI.menu('do');
  }
  function select(id) { state.selected = id; state.open = ''; list(); detail(); }
  function refresh() { list(); summary(); detail(); }
  function say(text) { $('fixed').innerHTML = icon('check-circle') + '<span>' + text + '</span>'; $('fixed').hidden = false; }

  /* The open problems are the same page with another list. */
  document.querySelectorAll('[data-show="problems"], [data-show="proposed"]').forEach(function (row) { row.addEventListener('click', function (event) { event.stopPropagation(); location.href = 'problems.html' + (row.dataset.show === 'proposed' ? '#proposed' : ''); }, true); });
  document.querySelector('[data-show="plan"]').addEventListener('click', function (event) { event.stopPropagation(); location.href = 'study-plan.html'; }, true);
  $('problem-new').addEventListener('click', function () { location.href = 'problems.html#new'; });

  /* ---------- Acts ---------- */
  var edit = AgentUI.modal('edit'), check = AgentUI.modal('check'), looking = AgentUI.modal('looked'), reading = AgentUI.modal('same'), retract = AgentUI.modal('retract'), pick = AgentUI.modal('pick'), save = AgentUI.modal('save');
  var tab = SharedUI.dockTabs(), editing = null, retracting = '';
  /* The evidence in the window: of an accepted claim it stays, of a draft it can go, and what is new says how it bears on the claim. */
  var lines = [], picking = [];
  function drawLines() {
    $('e-ev').hidden = !lines.length;
    $('e-ev').innerHTML = lines.map(function (e, i) {
      var place = e.ev[1] + ', ' + e.ev[2];
      return '<li><span class="grow">' + place + '</span>' +
        (e.fresh ? '<select class="select" aria-label="How it bears on the claim">' + (e.ev[0] ? '' : '<option value="" disabled selected>Choose…</option>') + Object.keys(LABEL).map(function (r) { return '<option value="' + r + '"' + (r === e.ev[0] ? ' selected' : '') + '>' + LABEL[r] + '</option>'; }).join('') + '</select>' : '<span class="meta">' + LABEL[e.ev[0]] + '</span>') +
        (e.fresh || editing.draft ? '<button class="btn btn-ghost btn-icon btn-sm" type="button" data-out="' + i + '" aria-label="Remove ' + place + '" title="Remove">' + icon('x') + '</button>' : '') + '</li>';
    }).join('');
  }
  function openPick(kind, none) {
    var notes = kind === 'note', proof = kind === 'proof', own = kind === 'result' || proof, search = proof ? 'Search your theorems' : own ? 'Search your results' : notes ? 'Search your notes' : 'Search your passages';
    picking = none ? [] : proof ? PROOFS : own ? RESULTS : PASSAGES.filter(function (p) { return !notes || p.note; });
    $('pick-title').textContent = proof ? 'Add a proof' : own ? 'Add a result' : notes ? 'Add a note' : 'Add a passage';
    $('pick-find').value = ''; $('pick-find').placeholder = search; $('pick-find').setAttribute('aria-label', search);
    $('pick-list').innerHTML = picking.map(function (p, i) { return '<label class="np-choice"><input type="radio" name="pick" value="' + i + '"' + (i ? '' : ' checked') + '><span><b>' + (own ? p.name : notes ? p.note : '“' + p.quote + '”') + '</b><span class="meta">' + (own ? p.at + (p.estimate ? ', estimated' : '') : p.src + ', ' + p.at) + '</span></span></label>'; }).join('');
    $('pick-none').hidden = picking.length > 0;
    $('pick-none').textContent = proof ? 'No proofs yet. A theorem of a Lean file is here once Lean has checked it.' : own ? 'No results yet. Keep a figure or a table of a notebook, or read one from a figure of a paper.' : notes ? 'No notes on a passage yet. Open a PDF of your library, select some text and choose Note.' : 'No passages yet. Open a PDF of your library, select some text and choose Highlight.';
    $('pick-go').disabled = !picking.length;
    pick.open();
  }
  $('pick-find').addEventListener('input', function () { var q = this.value.toLowerCase(); $('pick-list').querySelectorAll('label').forEach(function (l) { l.hidden = l.textContent.toLowerCase().indexOf(q) < 0; }); });
  $('pick-go').addEventListener('click', function () { var p = picking[document.querySelector('[name="pick"]:checked').value]; lines.push({ fresh: true, ev: p.states ? ['for', 'Your proof: ' + p.name, p.at, '', '', { proof: {} }] : p.name ? ['', 'Your result: ' + p.name, p.at, '', '', { estimate: p.estimate }] : ['', p.src, p.at, p.quote] }); drawLines(); pick.close(); });
  $('e-ev').addEventListener('click', function (event) { var out = event.target.closest('[data-out]'); if (out) { lines.splice(out.dataset.out, 1); drawLines(); } });
  $('e-ev').addEventListener('change', function (event) { lines[[].indexOf.call($('e-ev').children, event.target.closest('li'))].ev[0] = event.target.value; });
  $('e-pass').addEventListener('click', function () { openPick('passage'); });
  $('e-note').addEventListener('click', function () { openPick('note'); });
  $('e-result').addEventListener('click', function () { openPick('result'); });
  $('e-proof').addEventListener('click', function () { openPick('proof'); });
  function openEdit(c, adding) {
    editing = c || null;
    lines = c ? c.ev.map(function (ev) { return { ev: ev }; }) : [];
    drawLines();
    $('edit-title').textContent = c ? (adding ? 'Add evidence to ' : 'Edit ') + c.id : 'New claim';
    $('edit-note').textContent = c && !c.draft ? 'This makes version ' + (c.ver + 1) + '. The checks have to be done again.' : 'One sentence that evidence can support or contradict.';
    $('e-text').value = c ? c.text : '';
    $('e-scope').value = c ? c.scope + (c.more ? ', ' + c.more : '') : '';
    $('e-false').value = c && c.falseIf || '';
    $('e-plan-field').hidden = !state.plan;
    $('e-plan').value = c && c.plan ? (c.plan.found ? 'found' : c.plan.expects) : '';
    $('e-save').textContent = c && !c.draft ? 'Save version ' + (c.ver + 1) : 'Save as a draft';
    edit.open();
  }
  function openRetract(source) {
    retracting = source;
    $('retract-title').textContent = 'Mark ' + source + ' as retracted?';
    var hit = CLAIMS.filter(function (c) { return c.ev.some(function (e) { return e[1] === source; }); });
    $('r-list').innerHTML = hit.map(function (c) { return '<li><span class="mono">' + c.id + '</span><span>' + c.text + '</span></li>'; }).join('');
    retract.open();
  }
  $('e-save').addEventListener('click', function () {
    var text = $('e-text').value.trim().replace(/\.$/, '');
    if (!text) { $('e-text').focus(); return; }
    var open = [].find.call($('e-ev').querySelectorAll('select'), function (s) { return !s.value; }); if (open) { open.focus(); return; }
    if (editing) { editing.text = text; if (!editing.draft) { editing.ver += 1; editing.outs = ['n', 'n', 'n', 'n']; editing.last = null; } editing.ev = lines.map(function (e) { return e.ev; }); if (editing.draft) editing.outs[0] = editing.ev.length ? 'p' : 'n'; }
    else { CLAIMS.push({ id: 'C-024', text: text, scope: $('e-scope').value || 'Not said', draft: 'you', ver: 1, last: null, outs: [lines.length ? 'p' : 'n', 'n', 'n', 'n'], ev: lines.map(function (e) { return e.ev; }) }); state.selected = 'C-024'; state.view = 'all'; }
    edit.close(); refresh();
  });
  $('c-save').addEventListener('click', function () {
    var c = CLAIMS.find(function (x) { return x.id === state.selected; }), i = $('c-dim').selectedIndex;
    var found = document.querySelector('[name="o"]:checked');
    if (!found) { document.querySelector('[name="o"]').focus(); return; }
    c.outs[i] = found.value;
    c.why = (c.why || ['', '', '', '']).slice(); c.why[i] = $('c-why').value || 'No reason given.';
    c.limits = (c.limits || ['', '', '', '']).slice(); c.limits[i] = $('c-lim').value;
    c.by = c.by || []; c.by[i] = 'You, just now'; c.last = [DIMS[i].split(' ')[0], 'now', 0];
    check.close(); refresh();
  });
  function openSame() {
    var c = CLAIMS.find(function (x) { return x.id === state.selected; });
    $('same-claim').textContent = c.text + '.'; $('same-scope').textContent = c.scope; $('same-proof').textContent = PROOFS[0].states; $('same-terms').textContent = TERMS; $('same-why').value = '';
    document.querySelectorAll('[name="same"]').forEach(function (r) { r.checked = false; });
    reading.open();
  }
  $('same-save').addEventListener('click', function () {
    var c = CLAIMS.find(function (x) { return x.id === state.selected; }), said = document.querySelector('[name="same"]:checked');
    if (!said) { document.querySelector('[name="same"]').focus(); return; }
    if (said.value === 'differs' && !$('same-why').value.trim()) { $('same-why').focus(); return; }
    c.ev.forEach(function (e) { if (e[5] && e[5].proof) { e[5].proof.read = said.value; e[5].proof.why = $('same-why').value.trim(); } });
    reading.close(); refresh();
  });
  $('l-save').addEventListener('click', function () {
    var c = CLAIMS.find(function (x) { return x.id === state.selected; }), where = $('l-where').value.trim();
    if (!where) { $('l-where').focus(); return; }
    c.looked = (c.looked || []).concat([['just now', where]]); looking.close(); refresh();
  });
  $('r-go').addEventListener('click', function () {
    CLAIMS.forEach(function (c) { if (c.ev.some(function (e) { return e[1] === retracting; })) c.retracted = true; });
    document.querySelectorAll('.lg-other [data-retract]').forEach(function (b) { if (b.dataset.retract === retracting) b.outerHTML = '<span class="st st-sm lg-bad">' + icon('minus-circle') + 'Marked as retracted by you</span>'; });
    retract.close(); refresh(); say(retracting + ' is marked as retracted.');
  });
  $('s-go').addEventListener('click', function () {
    var row = document.querySelector('#saved [data-show]').cloneNode(true);
    row.removeAttribute('data-show'); row.setAttribute('aria-selected', 'false');
    row.querySelector('.label').textContent = $('s-name').value; row.querySelector('.badge-count').textContent = CLAIMS.filter(shown).length;
    $('saved').appendChild(row); $('saved').closest('details').open = true; $('saved-n').textContent = $('saved').children.length;
    save.close();
  });
  $('claim-new').addEventListener('click', function () { openEdit(); });
  $('empty-new').addEventListener('click', function () { openEdit(); });
  document.addEventListener('click', function (event) {
    var b = event.target.closest('[data-accept],[data-reject],[data-edit],[data-check],[data-looked],[data-ask],[data-again],[data-retract],[data-step],[data-say],[data-place],[data-fixed],[data-read-proof]');
    if (!b) return;
    var c = CLAIMS.find(function (x) { return x.id === state.selected; }), d = b.dataset;
    if ('accept' in d) { delete c.draft; c.accepted = true; refresh(); }
    else if ('reject' in d) { CLAIMS.splice(CLAIMS.indexOf(c), 1); state.selected = ''; refresh(); }
    else if ('edit' in d) openEdit(c, 'adding' in d);
    else if ('check' in d) check.open();
    else if ('looked' in d) looking.open();
    else if ('readProof' in d) openSame();
    else if ('ask' in d) location.href = 'reviewer-panel.html#new';
    else if ('again' in d) { delete c.stale; c.outs[0] = c.choose ? 'i' : c.ev.length ? 'p' : 'n'; if (c.why && !c.choose) c.why[0] = ''; refresh(); }
    else if ('place' in d) { delete c.choose; c.outs[0] = 'p'; c.why[0] = 'You chose page ' + d.place + '.'; refresh(); }
    else if ('retract' in d) openRetract(d.retract);
    else if ('step' in d) { var at = d.step.split(':'); c.findings[at[0]][1] = at[1]; state.open = 'findings'; refresh(); }
    else if ('say' in d) { if ($('say').value.trim()) { c.findings = (c.findings || []).concat([['You', 'open', $('say').value.trim(), 'now']]); state.open = 'findings'; refresh(); } }
    else if ('fixed' in d) { $('damage').hidden = true; say(d.fixed); }
  });
  $('damage-show').addEventListener('click', function () { var on = $('damage-diff').hidden; $('damage-diff').hidden = !on; $('damage-show').setAttribute('aria-expanded', String(on)); });

  /* ---------- List controls ---------- */
  $('claims').tBodies[0].addEventListener('click', function (event) { var row = event.target.closest('tr'); if (row) { select(row.dataset.id); tab('panel-claim'); } });
  $('claims').tBodies[0].addEventListener('keydown', function (event) {
    var row = event.target.closest('tr'), next = { ArrowDown: 'nextElementSibling', ArrowUp: 'previousElementSibling' }[event.key];
    if (!next || !row[next]) return;
    event.preventDefault(); select(row[next].dataset.id); $('claims').querySelector('[aria-selected="true"]').focus();
  });
  document.querySelectorAll('.sidepanel [role="tree"]').forEach(function (tree) {
    var go = function (row) { if (row && row.dataset.show) { state.view = row.dataset.show; list(); row.focus(); } };
    tree.addEventListener('click', function (event) { go(event.target.closest('[role="treeitem"]')); });
    tree.addEventListener('keydown', function (event) {
      var row = event.target.closest('[role="treeitem"]'), next = { ArrowDown: row.nextElementSibling, ArrowUp: row.previousElementSibling, Enter: row, ' ': row }[event.key];
      if (next) { event.preventDefault(); go(next); }
    });
  });
  SharedUI.popover({ button: $('filters'), panel: $('filters-panel') });
  AgentUI.menu('more');
  $('more-menu').addEventListener('click', function (event) { var row = event.target.closest('[data-sort]'); if (row) state.sort = row.dataset.sort; list(); });
  $('view-save').addEventListener('click', function () { save.open(); });
  ['find', 'dim', 'out', 'scope', 'f-against', 'f-retracted'].forEach(function (id) { $(id).addEventListener('input', list); });
  function clear() { ['find', 'dim', 'out', 'scope'].forEach(function (id) { $(id).value = ''; }); $('f-against').checked = $('f-retracted').checked = false; state.view = 'all'; list(); }
  $('filters-clear').addEventListener('click', clear);
  $('none-clear').addEventListener('click', clear);

  function fromHash() {
    var name = location.hash.slice(1);
    $('damage').hidden = name !== 'damage';
    if (CLAIMS.some(function (c) { return c.id === name; })) state.selected = name;
    if (name === 'none-selected') state.selected = '';
    if (name === 'comments') { state.selected = 'C-011'; state.open = 'findings'; }
    if (name === 'not-found') {
      var draft = CLAIMS.find(function (c) { return c.id === 'C-015'; });
      state.selected = draft.id; draft.outs[0] = 'i'; draft.last = ['Passage', 'now', 0]; draft.why = ['The words of one passage are not on its page.', '', '', ''];
      draft.ev = [['for', 'Moreau et al. 2017', 'page 3', 'the slope changed by 6 % after conditioning'], ['against', 'Okonkwo et al. 2019', 'page 7', 'life fell with every added tenth of a millimetre', 'The words are not on this page.']];
    }
    if (name === 'estimated') {
      var own = CLAIMS.find(function (c) { return c.id === 'C-015'; });
      state.selected = own.id; own.outs[0] = 'p'; own.last = ['Passage', 'now', 0];
      own.ev = [['for', 'Your result: ' + RESULTS[1].name, RESULTS[1].at, '', '', { estimate: true }], ['for', 'Your result: ' + RESULTS[0].name, RESULTS[0].at, '', '', { newer: 'Fatigue life, all the coupons' }]];
    }
    if (name === 'old-data') {
      own = CLAIMS.find(function (c) { return c.id === 'C-015'; });
      state.selected = own.id; own.outs[0] = 'p'; own.last = ['Passage', 'now', 0];
      own.ev = [['for', 'Your result: ' + RESULTS[0].name, RESULTS[0].at, '', '', { oldData: 'data/coupons.csv' }]];
    }
    if (name.indexOf('proof') === 0 || name === 'read-proof') {
      own = CLAIMS.find(function (c) { return c.id === 'C-015'; });
      own.text = 'With Miner’s rule and a Basquin line, a spectrum of loads does the same damage as all its cycles at the equivalent stress'; own.scope = 'Any spectrum with a Basquin exponent above zero';
      state.selected = own.id; own.outs[0] = 'p'; own.last = ['Passage', 'now', 0];
      own.ev = [['for', 'Your proof: ' + PROOFS[0].name, PROOFS[0].at, '', '', { proof: { 'proof-read': { read: 'same' }, 'proof-differs': { read: 'differs', why: 'it leaves out that the exponent is the same for every load' }, 'proof-changed': { changed: true }, 'proof-gap': { gap: true }, 'proof-other': { other: true }, 'proof-refused': { refused: true }, 'proof-lost': { lost: true } }[name] || {} }]];
    }
    if (name === 'against') { own = CLAIMS.find(function (c) { return c.id === 'C-019'; }); own.falseIf = 'the slope changes by more than 10 % after 1000 h'; own.looked = [['just now', 'OpenAlex, 84 works on ageing of adhesives']]; }
    if (['planned', 'found', 'planned-late', 'edit-planned'].indexOf(name) >= 0) {
      state.plan = true; $('plan-is').textContent = 'Fixed'; own = CLAIMS.find(function (c) { return c.id === 'C-019'; });
      state.selected = own.id; own.plan = name === 'found' ? { found: true } : { expects: 'The slope does not change with ageing', since: '3 November 2026', late: name === 'planned-late' };
    }
    if (name === 'sources') { state.view = 'sources'; $('records').open = true; }
    if (name === 'empty') { CLAIMS.length = 0; state.selected = ''; }
    refresh();
    if (name === 'empty') { $('claims').hidden = $('none').hidden = $('summary').hidden = true; $('empty').hidden = false; $('records').hidden = $('saved').closest('details').hidden = true; document.querySelectorAll('[data-show] .badge-count').forEach(function (n) { n.textContent = '0'; }); }
    if (name === 'filters') $('filters').click();
    if (['new', 'pick-passage', 'pick-note', 'pick-result', 'pick-proof', 'no-passages', 'no-results', 'no-proofs', 'new-evidence', 'new-proof'].indexOf(name) >= 0) openEdit();
    if (name === 'edit-planned') openEdit(CLAIMS.find(function (c) { return c.id === 'C-019'; }));
    if (name === 'edit-evidence') openEdit(CLAIMS.find(function (c) { return c.id === 'C-019'; }), true);
    if (['pick-passage', 'pick-note', 'pick-result', 'pick-proof'].indexOf(name) >= 0) openPick(name.slice(5));
    if (name === 'no-passages') openPick('passage', true);
    if (name === 'no-results') openPick('result', true);
    if (name === 'no-proofs') openPick('proof', true);
    if (name === 'read-proof') openSame();
    if (name === 'new-evidence') { lines = [{ fresh: true, ev: ['', 'Moreau et al. 2017', 'page 3', PASSAGES[0].quote] }]; drawLines(); }
    if (name === 'new-proof') { lines = [{ fresh: true, ev: ['for', 'Your proof: ' + PROOFS[0].name, PROOFS[0].at, '', '', { proof: {} }] }]; drawLines(); }
    if (name === 'check') check.open();
    if (name === 'looked') looking.open();
    if (name === 'retract') openRetract('Haverkamp et al. 2018');
  }
  window.addEventListener('hashchange', fromHash);
  fromHash();
})();

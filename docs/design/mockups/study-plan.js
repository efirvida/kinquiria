/* The plan of the study (study-plan.html, ADR-0092): six questions, answered before the data are looked at, and fixed with a date.
   A fixed plan is never written over: a change is a new version, with its reason. The page says what it can know, and judges nothing:
   how many of the person's results were kept before the plan was fixed, and which claims it foresaw.
   States: (none) a draft half written, #empty, #fixing, #fixing-late (results were kept before), #fixed, #late, #changing, #version-1. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var icon = AgentUI.icon;
  var ASKS = [
    ['question', 'What do you want to find out?', 'One question that the study can answer.', 2],
    ['expects', 'What do you expect to find?', 'One thing on each line. Each claim can say later which one it answers.', 4],
    ['measures', 'What do you measure, and how many?', 'The outcome, its unit, and how many specimens, people or runs.', 3],
    ['analysis', 'How will you analyse it?', 'The model or the test, and what is compared with what.', 3],
    ['excludes', 'What will you leave out, and why?', 'The rule to drop a measurement, written before you see it.', 2],
    ['wrong', 'What would show that you are wrong?', '', 2]
  ];
  var PLAN = {
    question: 'Does a thicker bond line shorten the fatigue life of single-lap joints under a variable load?',
    expects: ['Fatigue life falls as the bond line gets thicker', 'The order of the loads changes the life less than the thickness does'],
    measures: 'Cycles to failure, in 24 joints: six for each of four thicknesses from 0.1 to 0.5 mm.',
    analysis: 'A log-linear fit of life against stress for each thickness, and the slopes compared with 95 % intervals.',
    excludes: 'Joints that break in the adherend and not in the adhesive.',
    wrong: 'The intervals of the slopes at 0.1 and 0.5 mm overlap.'
  };
  var CLAIMS = { 0: ['C-004', 'Mean fatigue life of the adhesive joints exceeds the baseline by at least 30 % under variable-amplitude loading'] };
  var state = { is: 'draft', late: 0, version: 1, shown: 0 };

  function form(values, changing) {
    return (changing ? '' : '<p class="sp-lead">Write it before you look at the data. Later, each claim can say whether you planned to look for it or found it on the way.</p>') +
      ASKS.map(function (a) {
        var v = values[a[0]] || '';
        return '<div class="sp-q"><label class="field-label" for="sp-' + a[0] + '">' + a[1] + '</label><textarea class="textarea" id="sp-' + a[0] + '" rows="' + a[3] + '">' + (Array.isArray(v) ? v.join('\n') : v) + '</textarea>' + (a[2] ? '<p class="field-help">' + a[2] + '</p>' : '') + '</div>';
      }).join('') +
      (changing ? '<div class="sp-q"><label class="field-label" for="sp-why">Why does the plan change?</label><input class="input" id="sp-why"></div><div class="sp-acts"><button class="btn" type="button" data-leave>Cancel</button><button class="btn btn-primary" type="button" data-save>Fix version 2</button></div>' : '');
  }
  function read(values) {
    return ASKS.map(function (a) {
      var v = values[a[0]];
      var body = !v || !v.length ? '<p class="sp-none">Not said.</p>' : Array.isArray(v) ? '<ul class="sp-expects">' + v.map(function (e, i) {
        var c = CLAIMS[i];
        return '<li>' + e + ('<span class="meta">' + (c ? '<a class="mono" href="ledger.html#' + c[0] + '" title="' + c[1] + '">' + c[0] + '</a>' : 'No claim yet') + '</span>') + '</li>';
      }).join('') + '</ul>' : '<p>' + v + '</p>';
      return '<section class="sp-q" aria-label="' + a[1] + '"><h2>' + a[1] + '</h2>' + body + '</section>';
    }).join('');
  }
  /* What was kept before a version was fixed: the first one is the plan, and each later one is named. */
  function late(old) {
    var n = state.version > 1 && !old ? 5 : state.late;
    return n ? '<p class="notice">' + icon('info') + '<span>' + n + ' of your results were kept before ' + (state.version > 1 && !old ? 'version 2' : 'this plan') + ' was registered.</span></p>' : '';
  }
  function side() {
    if (state.is === 'draft') return '<p class="lg-nothing">Register the plan to see here its versions and the claims that were not in it.</p>';
    var versions = [['Version 1', '3 November 2026, by you', '']];
    if (state.version > 1) versions.unshift(['Version 2', '20 November 2026, by you', 'Only 18 joints could be made.']);
    return '<section aria-label="Versions"><h2 class="ref-label">Versions</h2><ul class="sp-side">' + versions.map(function (v, i) {
      var n = versions.length - i, shown = n === (state.shown || state.version);
      return '<li><div class="lg-sec"><span>' + v[0] + '<span class="meta">, ' + v[1] + '</span></span>' + (shown ? '' : '<button class="btn btn-sm btn-ghost" type="button" data-version="' + n + '" aria-label="See version ' + n + '">See</button>') + '</div>' + (v[2] ? '<p>' + v[2] + '</p>' : '') + '</li>';
    }).join('') + '</ul></section>' +
      '<section aria-label="Found on the way"><h2 class="ref-label">Found on the way</h2><ul class="sp-side"><li><a class="mono" href="ledger.html#C-012">C-012</a> Mode mixity has no significant effect on the fatigue threshold energy release rate</li></ul></section>' +
      '<section aria-label="Claims that do not say it"><h2 class="ref-label">Claims that do not say it</h2><ul class="sp-side"><li><a class="mono" href="ledger.html#C-019">C-019</a> Humidity ageing shifts the S–N slope of the adhesive joint by less than 10 %</li></ul></section>';
  }
  function draw() {
    var draft = state.is === 'draft', changing = state.is === 'changing', old = state.shown && state.shown < state.version;
    $('fix').hidden = !draft; $('change').hidden = draft || changing || !!old; $('current').hidden = !old;
    $('fix').disabled = draft && !state.values.question;
    $('plan-is').textContent = draft ? (state.values.question ? 'Draft' : 'Not written') : 'Registered';
    $('standing').textContent = draft ? (state.values.question ? 'Draft, saved' : 'Not written yet') : old ? 'Version 1, registered on 3 November 2026' : changing ? 'Changing version 1' : state.version > 1 ? 'Version 2, registered on 20 November 2026' : 'Registered on 3 November 2026';
    $('plan').innerHTML = draft || changing ? form(state.values, changing) : late(old) + read(state.values);
    $('detail').innerHTML = side();
    $('about-id').textContent = 'the study plan';
  }
  var fixing = AgentUI.modal('fixing');
  function openFixing() {
    $('fixing-late').hidden = !state.late;
    $('fixing-late').innerHTML = icon('info') + '<span>' + state.late + ' of your results are already kept. The plan will say so.</span>';
    fixing.open();
  }
  $('fix').addEventListener('click', openFixing);
  $('fixing-go').addEventListener('click', function () { state.is = 'fixed'; fixing.close(); draw(); });
  $('change').addEventListener('click', function () { state.is = 'changing'; draw(); $('sp-question').focus(); });
  $('current').addEventListener('click', function () { state.shown = 0; draw(); });
  document.addEventListener('click', function (event) {
    var b = event.target.closest('[data-leave],[data-save],[data-version]');
    if (!b) return;
    if ('version' in b.dataset) { state.shown = Number(b.dataset.version); }
    else if ('leave' in b.dataset) state.is = 'fixed';
    else { if (!$('sp-why').value.trim()) { $('sp-why').focus(); return; } state.is = 'fixed'; state.version = 2; }
    draw();
  });
  var tab = SharedUI.dockTabs();
  document.querySelectorAll('.sidepanel [data-show]').forEach(function (row) {
    row.addEventListener('click', function () {
      var show = row.dataset.show;
      if (show !== 'plan') location.href = show === 'problems' || show === 'proposed' ? 'problems.html' + (show === 'proposed' ? '#proposed' : '') : 'ledger.html';
    });
  });
  $('claim-new').addEventListener('click', function () { location.href = 'ledger.html#new'; });
  $('problem-new').addEventListener('click', function () { location.href = 'problems.html#new'; });
  function fromHash() {
    var name = location.hash.slice(1);
    state = { is: 'draft', late: 0, version: 1, shown: 0, values: PLAN };
    if (name === 'empty') state.values = {};
    if (['fixed', 'late', 'changing', 'version-1', 'version-2'].indexOf(name) >= 0) state.is = name === 'changing' ? 'changing' : 'fixed';
    if (name === 'late' || name === 'fixing-late') state.late = 3;
    if (name === 'version-1' || name === 'version-2') state.version = 2;
    if (name === 'version-1') state.shown = 1;
    draw();
    if (name.indexOf('fixing') === 0) openFixing();
  }
  window.addEventListener('hashchange', fromHash);
  fromHash();
}());

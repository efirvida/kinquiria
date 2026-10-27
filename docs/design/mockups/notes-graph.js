/* Mockup only: invented note data for GraphView, the one component that draws every data graph (ADR-0013 decision 15).
 * This page supplies nodes, edges and groups; the look, the layout and the exports are GraphView's. */
(function () {
  'use strict';
  var section = document.getElementById('notes-graph');
  var host = document.getElementById('ng-chart');
  if (!section || !host) return;
  var root = document.documentElement;
  function el(id) { return document.getElementById(id); }
  function esc(text) { return String(text).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  /* Read the table's existing tag markup verbatim, including proposed and unresolved tags. */
  var NOTES = Array.from(document.querySelectorAll('.notes-table tbody tr')).map(function (row, i) {
    var cells = row.cells;
    return { name: cells[1].querySelector('.cell-title').textContent, home: cells[0].textContent.trim(),
      origin: cells[0].innerHTML, tags: cells[2].innerHTML,
      firstTag: cells[2].querySelector('.tag').textContent.trim(),
      context: Array.from(cells[1].querySelectorAll('.notes-secondary')).map(function (p) { return p.textContent; }),
      agent: i === 3 };
  });
  var byName = {};
  NOTES.forEach(function (n) { byName[n.name] = n; });
  function name(i) { return NOTES[i].name; }
  /* a, b, kind, plain-words reason; link direction is preserved. */
  var LINKS = [
    [0, 1, 'link', 'Links to'], [0, 3, 'link', 'Links to'], [3, 5, 'link', 'Links to'],
    [0, 1, 'vocabulary', 'Shares vocabulary tags ‘fatigue’ and ‘spectrum loading’ with'],
    [0, 3, 'vocabulary', 'Shares vocabulary tag ‘fatigue’ with'],
    [0, 4, 'vocabulary', 'Shares vocabulary tag ‘fatigue’ with'],
    [1, 3, 'vocabulary', 'Shares vocabulary tag ‘fatigue’ with'],
    [1, 4, 'vocabulary', 'Shares vocabulary tag ‘fatigue’ with'],
    [3, 5, 'vocabulary', 'Shares vocabulary tag ‘S–N curve’ with'],
    [0, 1, 'free', 'Shares free tag ‘block-order’ with'],
    [3, 4, 'free', 'Shares free tag ‘check-later’ with']
  ].map(function (l) { return { a: name(l[0]), b: name(l[1]), kind: l[2], reason: l[3] }; });

  /* Precomputed Leiden communities (networkanalysis-ts), seed 'notes-1'.
   * The real app computes this live; names come from each group's dominant vocabulary tags. */
  var AUTO = ['Fatigue, spectrum loading', 'Fatigue, spectrum loading', 'Interface failure', 'S–N curve', 'Fatigue, spectrum loading', 'S–N curve'];
  var state = { selected: name(0), groupBy: 'Connections (automatic)', hidden: {}, edges: {}, look: 'points' };
  var gv = null;
  var groups = [];
  var groupOf = {};
  function regroup() {
    groups = [];
    NOTES.forEach(function (n, i) {
      var group = AUTO[i];
      if (state.groupBy === 'Concept') group = i === 2 ? 'Interface failure' : i === 5 ? 'S–N curve' : 'Fatigue';
      if (state.groupBy === 'Theme') group = i === 2 ? 'Joints and materials' : 'Fatigue and loading';
      if (state.groupBy === 'Tag') group = n.firstTag;
      if (state.groupBy === 'Where it lives') group = n.home;
      var index = groups.findIndex(function (g) { return g.name === group; });
      if (index < 0) { index = groups.length; groups.push({ name: group, count: 0 }); }
      groups[index].count++;
      groupOf[n.name] = index;
    });
    el('ng-groups').innerHTML = groups.map(function (g, i) {
      return '<button class="lg lg-btn" type="button" aria-pressed="true" data-theme-i="' + i + '" title="' + esc(g.name) + '"><svg viewBox="0 0 14 14" aria-hidden="true"><circle class="sw sw-' + (i + 1) + '" cx="7" cy="7" r="5"/></svg>' + esc(g.name) + ' · ' + g.count + '</button>';
    }).join('');
  }
  function visible() {
    var nodes = NOTES.filter(function (n) { return !state.hidden[groupOf[n.name]]; });
    var names = {};
    nodes.forEach(function (n) { names[n.name] = true; });
    return { nodes: nodes, links: LINKS.filter(function (l) { return !state.edges[l.kind] && names[l.a] && names[l.b]; }) };
  }
  function neighbours(selected, links) {
    var near = {};
    links.forEach(function (l) { if (l.a === selected) near[l.b] = true; if (l.b === selected) near[l.a] = true; });
    return near;
  }
  function count(n) { return Object.keys(neighbours(n.name, LINKS)).length; }
  /* Deterministic spiral only seeds the layout; no hand-placed note coordinates. */
  function seed(n) {
    var i = NOTES.indexOf(n), angle = i * 2.399963, r = 60 + 30 * Math.sqrt(i + 1);
    return [Math.cos(angle) * r, Math.sin(angle) * r];
  }
  /* The tag chips of the table row, read as cards use them: vocabulary, free, proposed by the agent, unresolved. */
  function cardOf(n) {
    var box = document.createElement('div');
    box.innerHTML = n.tags;
    return { title: n.name, origin: n.home + (n.agent ? ' · written by the agent' : ''),
      tags: Array.from(box.querySelectorAll('.tag')).map(function (t) {
        return { text: t.textContent.trim(), kind: t.classList.contains('tag-proposed') ? 'proposed' : t.classList.contains('tag-unresolved') ? 'unresolved' : t.classList.contains('tag-solid') ? 'vocabulary' : 'free' };
      }) };
  }
  function denominator(data) {
    var active = groups.filter(function (g, i) { return !state.hidden[i]; }).length;
    var alone = data.nodes.filter(function (n) { return !Object.keys(neighbours(n.name, data.links)).length; }).length;
    return data.nodes.length + ' notes shown of 6 · ' + active + ' groups · ' + alone + ' with no connection';
  }
  function graphData() {
    var d = visible();
    return {
      groups: groups.map(function (g) { return g.name; }),
      nodes: d.nodes.map(function (n) {
        return { id: n.name, label: n.name, value: count(n), group: groupOf[n.name], pos: seed(n), card: cardOf(n),
          tip: '<b>' + esc(n.name) + '</b><br/>' + count(n) + ' connections · ' + esc(groups[groupOf[n.name]].name) + '<br/>' + esc(n.home) + (n.agent ? ' · written by the agent' : '') };
      }),
      edges: d.links.map(function (l) { return { source: l.a, target: l.b, kind: l.kind, tip: esc(l.a) + '<br/>' + esc(l.reason + ' ‘' + l.b + '’') }; })
    };
  }
  function updateDock() {
    var n = byName[state.selected], dock = section.querySelector('.notes-detail'), g = groups[groupOf[n.name]];
    dock.querySelector('h2').textContent = n.name;
    dock.querySelector('.notes-origin').innerHTML = n.origin + (n.context.length ? ' · ' + esc(n.context.join(' · ')) : '');
    dock.querySelector('.notes-group').textContent = 'Group: ' + g.name + ' · ' + g.count + (g.count === 1 ? ' note' : ' notes');
    dock.querySelector('.notes-tags').innerHTML = n.tags;
    var reasons = LINKS.filter(function (l) { return l.a === n.name || l.b === n.name; }).map(function (l) {
      var other = l.a === n.name ? l.b : l.a;
      return '<li>' + esc((l.kind === 'link' && l.b === n.name ? 'Linked from' : l.reason) + ' ‘' + other + '’') + '</li>';
    });
    dock.querySelector('.notes-reasons').innerHTML = reasons.length ? reasons.join('') : '<li>No connection</li>';
  }
  function render() {
    if (!gv || section.hidden) return;
    gv.setData(graphData());
    gv.select(state.selected);
    el('ng-denom').innerHTML = denominator(visible()).replace(/\d+/g, '<b>$&</b>');
  }
  var workbench = document.querySelector('.workbench'), maxBtn = el('ng-max');
  function setMax(on) {
    workbench.classList.toggle('is-chart-max', on);
    maxBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    var label = on ? 'Restore the layout (Esc)' : 'Expand the map (Esc to return)';
    maxBtn.setAttribute('aria-label', label); maxBtn.title = label;
    maxBtn.querySelector('use').setAttribute('href', on ? '#i-minimize' : '#i-maximize');
    requestAnimationFrame(function () { if (gv && !section.hidden) { gv.resize(); gv.fit(); } });
  }
  maxBtn.addEventListener('click', function () { setMax(!workbench.classList.contains('is-chart-max')); });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && workbench.classList.contains('is-chart-max') && !document.querySelector('[role="menu"]:not([hidden]), .nc:not([hidden])')) setMax(false); });
  el('ng-zoom-in').addEventListener('click', function () { if (gv) gv.zoomBy(1.25); });
  el('ng-zoom-out').addEventListener('click', function () { if (gv) gv.zoomBy(0.8); });
  el('ng-fit').addEventListener('click', function () { if (gv) gv.fit(); });
  el('cluster-by').addEventListener('change', function () { state.groupBy = this.value; state.hidden = {}; regroup(); render(); });
  section.querySelectorAll('[data-edge-kind]').forEach(function (b) { b.addEventListener('change', function () { state.edges[b.dataset.edgeKind] = !b.checked; render(); }); });
  section.querySelectorAll('[data-look]').forEach(function (b) {
    b.addEventListener('click', function () {
      state.look = b.dataset.look;
      section.querySelectorAll('[data-look]').forEach(function (o) { o.setAttribute('aria-pressed', o === b ? 'true' : 'false'); });
      if (gv) gv.setLook(state.look);
    });
  });
  el('group-detail').addEventListener('input', function () { el('ng-detail-val').textContent = this.value; });
  el('ng-groups').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-theme-i]'); if (!b) return;
    var i = +b.dataset.themeI; state.hidden[i] = !state.hidden[i];
    b.setAttribute('aria-pressed', state.hidden[i] ? 'false' : 'true'); render();
  });
  el('ng-export').addEventListener('click', function () {
    if (!gv) return;
    var data = visible();
    var svg = gv.exportSvg({ title: 'Notes · Blade fatigue study', lines: [denominator(data), 'Group by: ' + state.groupBy, 'Size: connections. Colour and legend: group. Line style: connection kind.'] });
    var url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })), a = document.createElement('a');
    a.href = url; a.download = 'notes-blade-fatigue-study.svg'; document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  });
  function show() {
    if (section.hidden) { if (workbench.classList.contains('is-chart-max')) setMax(false); return; }
    if (!gv) {
      if (!window.cytoscape || !window.GraphView) { host.textContent = 'The graph could not load.'; return; }
      gv = GraphView.create(host, {
        sizing: { base: 16, k: 6 }, labelSizing: { base: 10.5, k: 0.55 }, labelled: 12, containers: true, look: state.look,
        onSelect: function (id) { state.selected = id; updateDock(); },
        onTag: function (text) { state.tag = state.tag === text ? null : text; gv.setTagFocus(state.tag); },
        onZoom: function (pct) { el('ng-zoom-pct').textContent = pct + '%'; }
      });
    }
    gv.resize(); render();
  }
  /* The existing switch uses replaceState (no hashchange). Observe its hidden attribute
   * instead of changing the table/filter navigation script; hashchange runs that switch too. */
  new MutationObserver(show).observe(section, { attributes: true, attributeFilter: ['hidden'] });
  regroup(); show();
})();

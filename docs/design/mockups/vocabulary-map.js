/*
 * Kinquiria mockups — the vocabulary map (vocabulary-map.html).
 *
 * Mockup only. A derived view of the vocabulary drawn by GraphView (ADR-0013 decision 15, Cytoscape): a force graph
 * of concepts, sized by source count, linked by co-occurrence and, with Theme links on, hung from theme hubs. Every colour is read from the page's CSS
 * variables at runtime and re-read when the theme changes, so nothing is hard-coded here.
 * The data below is invented for the mockup; the app derives it from the library and the vocabulary. Theme links are
 * derived from VocabularyFixture.themes on every draw and never stored (ADR-0040: only a theme's own Includes count, never inherited).
 */
(function () {
  'use strict';

  var host = document.getElementById('km-chart');
  if (!host) return;
  if (!window.cytoscape || !window.GraphView) { host.textContent = 'The graph library did not load.'; return; }

  var root = document.documentElement;
  var TOTAL_CONCEPTS = 112;
  var TOTAL_SOURCES = 214;
  var NO_KEYWORDS = 12;

  /* Colour: the TOP-LEVEL themes of the taxonomy (VocabularyFixture.themes, parent null), in the taxonomy's order; the legend,
     the node colours and the Theme buttons all read this one list (ADR-0054). Series colour n = (index % 8) + 1, as in the app. */
  var THEMES = VocabularyFixture.themes.filter(function (t) { return !t.parent; }).map(function (t) { return { name: t.name, symbol: 'circle' }; });

  /* name, sources, theme */
  var CONCEPTS = [
    ['adhesive joint', 58, 0], ['fatigue life prediction', 47, 1], ['FEM', 44, 2],
    ['composite laminate', 36, 0], ['cohesive zone model', 31, 2], ['S–N curve', 27, 1],
    ['carbon fibre composite', 24, 0], ['variable amplitude loading', 22, 1], ['glass fibre composite', 21, 0],
    ['single-lap joint', 19, 0], ['damage accumulation', 18, 1], ['crack growth rate', 17, 1],
    ['mixed-mode delamination', 16, 2], ['constant amplitude loading', 16, 1], ['Paris law', 15, 1],
    ['stiffness degradation', 14, 1], ['environmental ageing', 13, 0], ['rainflow counting', 12, 1],
    ['damage mechanics', 12, 2], ['Miner’s rule', 11, 1], ['surface treatment', 11, 0],
    ['digital image correlation', 10, 3], ['traction–separation law', 10, 2], ['mesh sensitivity', 9, 2],
    ['adhesive thickness', 9, 0], ['DCB test', 9, 3], ['scarf repair', 8, 0],
    ['wind turbine', 14, 2], ['IEA 15MW wind turbine', 6, 2], ['NREL Phase VI', 4, 3],
    ['monopile foundation', 5, 2], ['floating platform', 4, 2], ['mooring line fatigue', 3, 1],
    ['machine learning', 8, -1], ['acoustic emission', 8, 3], ['test standards', 7, -1],
    ['hygrothermal ageing', 7, 0], ['fatigue threshold', 7, 1], ['surrogate model', 6, -1],
    ['stress ratio', 6, 1], ['bondline defects', 6, 0], ['XFEM', 6, 2],
    ['bolted joint', 5, -1], ['thermography', 5, 3],
    /* Only linked below 3 sources in common: they appear when the minimum is lowered. */
    ['lap shear strength', 8, 0], ['creep', 6, -1], ['strain gauge', 6, -1], ['peel stress', 5, 0],
    ['ultrasonic testing', 5, 3], ['fractography', 5, 3], ['thermal fatigue', 4, -1], ['probabilistic design', 4, -1],
    ['moisture diffusion', 4, 0], ['X-ray tomography', 4, 3], ['Bayesian calibration', 3, 2], ['digital twin', 3, -1]
  ].map(function (c) { return { name: c[0], sources: c[1], theme: -1 }; });

  /* A keyword takes the colour of the top-level theme that includes it, or that includes it through a subtheme; no theme: -1 (grey). */
  (function () {
    var topOf = function (name) { var t = VocabularyFixture.themes.filter(function (x) { return x.name === name; })[0]; return t.parent ? topOf(t.parent) : name; };
    VocabularyFixture.themeHubs(CONCEPTS.map(function (c) { return c.name; })).forEach(function (h) {
      var top = THEMES.map(function (t) { return t.name; }).indexOf(topOf(h.name));
      h.includes.forEach(function (n) { CONCEPTS.forEach(function (c) { if (c.name === n && c.theme < 0) c.theme = top; }); });
    });
  })();

  /* a, b, sources in common, inferred? */
  var LINKS = [
    ['cohesive zone model', 'FEM', 14], ['cohesive zone model', 'adhesive joint', 12],
    ['cohesive zone model', 'fatigue life prediction', 11], ['cohesive zone model', 'mixed-mode delamination', 9],
    ['cohesive zone model', 'traction–separation law', 8], ['cohesive zone model', 'crack growth rate', 6],
    ['cohesive zone model', 'damage mechanics', 6], ['cohesive zone model', 'single-lap joint', 5],
    ['cohesive zone model', 'surrogate model', 4], ['cohesive zone model', 'DCB test', 4],
    ['cohesive zone model', 'stress ratio', 3], ['cohesive zone model', 'adhesive thickness', 3],
    ['adhesive joint', 'fatigue life prediction', 13], ['adhesive joint', 'single-lap joint', 12],
    ['adhesive joint', 'composite laminate', 9], ['adhesive joint', 'surface treatment', 7],
    ['adhesive joint', 'FEM', 6], ['adhesive joint', 'environmental ageing', 5],
    ['adhesive joint', 'adhesive thickness', 5], ['adhesive joint', 'bondline defects', 4],
    ['adhesive joint', 'bolted joint', 3], ['adhesive joint', 'hygrothermal ageing', 3],
    ['fatigue life prediction', 'damage accumulation', 9], ['fatigue life prediction', 'S–N curve', 9],
    ['fatigue life prediction', 'stiffness degradation', 7], ['fatigue life prediction', 'constant amplitude loading', 7],
    ['fatigue life prediction', 'composite laminate', 6], ['fatigue life prediction', 'carbon fibre composite', 5],
    ['fatigue life prediction', 'single-lap joint', 5], ['fatigue life prediction', 'environmental ageing', 4],
    ['fatigue life prediction', 'machine learning', 3],
    ['FEM', 'mesh sensitivity', 9], ['FEM', 'XFEM', 6],
    ['FEM', 'damage mechanics', 5], ['FEM', 'composite laminate', 5],
    ['FEM', 'traction–separation law', 4], ['FEM', 'single-lap joint', 4],
    ['FEM', 'Paris law', 3],
    ['composite laminate', 'carbon fibre composite', 11], ['composite laminate', 'glass fibre composite', 10],
    ['composite laminate', 'mixed-mode delamination', 4],
    ['S–N curve', 'constant amplitude loading', 9], ['S–N curve', 'carbon fibre composite', 4],
    ['S–N curve', 'stiffness degradation', 3], ['S–N curve', 'test standards', 3], ['S–N curve', 'machine learning', 3],
    ['variable amplitude loading', 'constant amplitude loading', 8], ['variable amplitude loading', 'rainflow counting', 8],
    ['variable amplitude loading', 'Miner’s rule', 7], ['variable amplitude loading', 'damage accumulation', 6],
    ['variable amplitude loading', 'crack growth rate', 6], ['variable amplitude loading', 'stress ratio', 5],
    ['variable amplitude loading', 'Paris law', 4], ['variable amplitude loading', 'glass fibre composite', 3],
    ['damage accumulation', 'Miner’s rule', 8], ['damage accumulation', 'stiffness degradation', 6],
    ['damage accumulation', 'damage mechanics', 5], ['damage accumulation', 'acoustic emission', 3],
    ['rainflow counting', 'Miner’s rule', 6], ['crack growth rate', 'Miner’s rule', 4],
    ['crack growth rate', 'test standards', 3], ['crack growth rate', 'fatigue threshold', 4],
    ['crack growth rate', 'XFEM', 3], ['crack growth rate', 'acoustic emission', 3], ['crack growth rate', 'DCB test', 3],
    ['Paris law', 'fatigue threshold', 5], ['fatigue threshold', 'stress ratio', 3], ['constant amplitude loading', 'stress ratio', 4],
    ['mixed-mode delamination', 'DCB test', 6], ['mixed-mode delamination', 'digital image correlation', 5],
    ['mixed-mode delamination', 'traction–separation law', 4], ['mixed-mode delamination', 'scarf repair', 3],
    ['damage mechanics', 'traction–separation law', 4], ['stiffness degradation', 'acoustic emission', 3],
    ['traction–separation law', 'XFEM', 3], ['mesh sensitivity', 'XFEM', 3],
    ['environmental ageing', 'hygrothermal ageing', 6], ['environmental ageing', 'surface treatment', 3],
    ['hygrothermal ageing', 'glass fibre composite', 3], ['adhesive thickness', 'single-lap joint', 3],
    ['single-lap joint', 'surface treatment', 4], ['bondline defects', 'thermography', 3], ['bondline defects', 'acoustic emission', 3],
    ['thermography', 'digital image correlation', 3], ['digital image correlation', 'acoustic emission', 4],
    ['DCB test', 'test standards', 4], ['surrogate model', 'machine learning', 6],
    /* NREL Phase VI never shares an article with 'wind turbine': only the theme Wind turbines links them (through its hub). */
    ['monopile foundation', 'wind turbine', 3], ['floating platform', 'monopile foundation', 3], ['mooring line fatigue', 'fatigue life prediction', 3],
    ['wind turbine', 'IEA 15MW wind turbine', 4], ['IEA 15MW wind turbine', 'NREL Phase VI', 3],
    ['wind turbine', 'FEM', 3], ['wind turbine', 'fatigue life prediction', 3],
    /* Below the default minimum of 3 */
    ['cohesive zone model', 'digital image correlation', 2], ['cohesive zone model', 'acoustic emission', 2],
    ['cohesive zone model', 'mesh sensitivity', 2], ['variable amplitude loading', 'S–N curve', 2],
    ['adhesive joint', 'lap shear strength', 2], ['adhesive joint', 'peel stress', 2], ['adhesive joint', 'creep', 2],
    ['adhesive joint', 'scarf repair', 2], ['lap shear strength', 'single-lap joint', 2], ['peel stress', 'single-lap joint', 2],
    ['creep', 'environmental ageing', 2], ['thermal fatigue', 'fatigue life prediction', 2], ['thermal fatigue', 'creep', 1],
    ['probabilistic design', 'fatigue life prediction', 2], ['probabilistic design', 'surrogate model', 2],
    ['Bayesian calibration', 'surrogate model', 2], ['Bayesian calibration', 'probabilistic design', 1],
    ['digital twin', 'surrogate model', 1], ['digital twin', 'machine learning', 2],
    ['strain gauge', 'test standards', 2], ['strain gauge', 'digital image correlation', 2],
    ['ultrasonic testing', 'acoustic emission', 2], ['ultrasonic testing', 'bondline defects', 2],
    ['X-ray tomography', 'bondline defects', 1], ['X-ray tomography', 'composite laminate', 2],
    ['fractography', 'crack growth rate', 2], ['fractography', 'mixed-mode delamination', 1],
    ['moisture diffusion', 'hygrothermal ageing', 2], ['moisture diffusion', 'environmental ageing', 1],
    ['FEM', 'digital image correlation', 2], ['bolted joint', 'FEM', 1],
    ['Paris law', 'rainflow counting', 1],
    /* Only with inferred keywords on */
    ['damage accumulation', 'rainflow counting', 4, true], ['composite laminate', 'scarf repair', 3, true],
    ['stiffness degradation', 'damage mechanics', 4, true], ['machine learning', 'mesh sensitivity', 3, true],
    ['constant amplitude loading', 'rainflow counting', 3, true], ['adhesive thickness', 'bondline defects', 3, true],
    ['XFEM', 'cohesive zone model', 4, true], ['carbon fibre composite', 'hygrothermal ageing', 3, true]
  ].map(function (l) { return { a: l[0], b: l[1], w: l[2], inferred: !!l[3] }; });

  /* What the app would read for the selected concept; the other concepts show counts only. */
  var SATELLITES = 'cohesive zone model';

  var byName = {};
  CONCEPTS.forEach(function (c) { byName[c.name] = c; });

  var els = {
    min: document.getElementById('minco'),
    minVal: document.getElementById('minco-val'),
    inferred: document.getElementById('inf'),
    denom: document.getElementById('km-denom'),
    shown: document.getElementById('sb-shown'),
    pct: document.getElementById('km-zoom-pct'),
    title: document.getElementById('kd-title'),
    sources: document.getElementById('kd-sources'),
    kgTerm: document.getElementById('kd-kg-dt'),
    kgDef: document.getElementById('kd-kg-dd'),
    co: document.getElementById('kd-co'),
    coList: document.getElementById('co-list'),
    coCount: document.getElementById('co-count'),
    coNote: document.getElementById('co-note'),
    sat: document.getElementById('sat-sec'),
    themes: document.getElementById('thm'),
    links: document.getElementById('km-links'),
    tab: document.getElementById('tab-concept'),
    nodePanel: document.getElementById('panel-concept'),
    themePanel: document.getElementById('panel-theme'),
    edgePanel: document.getElementById('panel-connection')
  };

  /* The project's keywords (selected or cited, ADR-0038). The map opens on them when there are any. */
  var PROJECT = {};
  ['cohesive zone model', 'FEM', 'S–N curve', 'variable amplitude loading', 'damage accumulation',
   'fatigue life prediction', 'adhesive joint', 'traction–separation law', 'mixed-mode delamination', 'crack growth rate',
   'single-lap joint', 'damage mechanics', 'wind turbine', 'IEA 15MW wind turbine', 'NREL Phase VI', 'monopile foundation', 'floating platform', 'mooring line fatigue'].forEach(function (name) { PROJECT[name] = true; });
  var state = { min: 3, inferred: false, themes: VocabularyFixture.themes.length > 0, selected: SATELLITES, hidden: {}, scope: 'library',
    pick: null, before: null, focus: null, items: {} };
  var cy = null;

  function esc(text) { return String(text).replace(/[&<>"]/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]; }); }

  /* ---------- Data: what the controls leave visible ---------- */

  var HUB = 'theme:';
  var HUB_SIDE = 24;
  function pairKey(a, b) { return a < b ? a + '||' + b : b + '||' + a; }

  /* What the controls leave on the map: keywords, co-occurrence edges, and with Theme links on the theme hubs, each hub
     hanging from its own Includes (an 'includes' edge) and from its parent hub (a 'parent' edge). A hub is shown when one
     of its Includes is visible, or when one of its descendants is (so the path up to the top theme stays connected). */
  function visible() {
    var co = LINKS.filter(function (l) { return l.w >= state.min && (state.inferred || !l.inferred); })
      .map(function (l) { return { kind: 'co', key: pairKey(l.a, l.b), a: l.a, b: l.b, co: l.w, inferred: l.inferred }; });
    var themes = state.themes ? VocabularyFixture.themeHubs(CONCEPTS.map(function (c) { return c.name; })) : [];
    var linked = {};
    co.forEach(function (l) { linked[l.a] = true; linked[l.b] = true; });
    themes.forEach(function (t) { t.includes.forEach(function (n) { linked[n] = true; }); });
    var nodes = CONCEPTS.filter(function (c) { return linked[c.name] && !state.hidden[c.theme] && (state.scope !== 'project' || PROJECT[c.name]); });
    var names = {};
    nodes.forEach(function (c) { names[c.name] = true; });
    co = co.filter(function (l) { return names[l.a] && names[l.b]; });
    var by = {}, shown = {};
    themes.forEach(function (t) { by[t.name] = t; t.includes = t.includes.filter(function (n) { return names[n]; }); });
    themes.forEach(function (t) {
      if (!t.includes.length) return;
      for (var up = t; up && !shown[up.name]; up = by[up.parent]) shown[up.name] = true;
    });
    var hubs = themes.filter(function (t) { return shown[t.name]; }).map(function (t) {
      return { kind: 'hub', key: 'h:' + t.name, id: HUB + t.name, name: t.name, parent: t.parent, definition: t.definition, includes: t.includes };
    });
    var incl = [], parents = [];
    hubs.forEach(function (h) {
      h.includes.forEach(function (kw) { incl.push({ kind: 'includes', key: 'i:' + kw + '||' + h.name, kw: kw, theme: h.name }); });
      if (h.parent) parents.push({ kind: 'parent', key: 'p:' + h.name + '||' + h.parent, child: h.name, parent: h.parent });
    });
    return { nodes: nodes, links: co, hubs: hubs, incl: incl, parents: parents, cooccur: co.length };
  }

  function neighbours(name) {
    var out = {};
    visible().links.forEach(function (l) {
      if (l.a === name) out[l.b] = l.co;
      else if (l.b === name) out[l.a] = l.co;
    });
    return out;
  }

  /* Initial positions: a deterministic spiral per theme, so the layout starts the same way every time. */
  function seed(name) {
    var c = byName[name];
    var i = CONCEPTS.indexOf(c);
    var centre = [[-0.5, -0.35], [0.5, -0.3], [-0.35, 0.45], [0.55, 0.4], [0, -0.55], [0, 0.05]][c.theme < 0 ? 5 : c.theme];
    var angle = i * 2.399963;
    var r = 0.12 + 0.028 * Math.sqrt(i + 1) * 3.2;
    return [centre[0] * 300 + Math.cos(angle) * r * 160, centre[1] * 220 + Math.sin(angle) * r * 120];
  }

  /* ---------- The graph: GraphView draws it, this page only supplies data ---------- */

  var gv = GraphView.create(host, {
    sizing: { base: 8, k: 4.2 }, labelSizing: { base: 10.5, k: 0.55 }, labelled: 12, labelEvents: true, curve: true, repulsion: 6800, edgeLength: 110,
    onSelect: onNode,
    onZoom: function (pct) { els.pct.textContent = pct + '%'; }
  });

  /* A hub starts among its keywords (or its child hubs), so the layout opens with each theme near what it includes. */
  function hubSeed(h, all) {
    var pts = h.includes.map(seed);
    if (!pts.length) all.filter(function (c) { return c.parent === h.name; }).forEach(function (c) { pts.push(hubSeed(c, all)); });
    if (!pts.length) return [0, 0];
    return [pts.reduce(function (t, p) { return t + p[0]; }, 0) / pts.length, pts.reduce(function (t, p) { return t + p[1]; }, 0) / pts.length];
  }

  function graphData() {
    var d = visible();
    return {
      groups: THEMES.map(function (t) { return t.name; }),
      nodes: d.nodes.map(function (c) {
        return { id: c.name, label: c.name, value: c.sources, group: c.theme, pos: seed(c.name),
          tip: '<b>' + esc(c.name) + '</b><br/>' + c.sources + ' of ' + TOTAL_SOURCES + ' sources · ' + (c.theme < 0 ? 'no theme' : esc(THEMES[c.theme].name.toLowerCase())) };
      }).concat(d.hubs.map(function (h) {
        return { id: h.id, label: h.name, value: 1.5, group: 0, pos: hubSeed(h, d.hubs),
          tip: '<b>' + esc(h.name) + '</b><br/>Theme · ' + plural(h.includes.length, 'keyword', 'keywords') + ' in view' };
      })),
      edges: d.links.map(function (l) {
        return { source: l.a, target: l.b, weight: l.co, kind: 'plain', inferred: l.inferred, tip: itemTip(l) };
      }).concat(d.incl.map(function (i) {
        return { source: i.kw, target: HUB + i.theme, kind: 'includes', tip: itemTip(i) };
      }), d.parents.map(function (p) {
        return { source: HUB + p.child, target: HUB + p.parent, kind: 'parent', tip: itemTip(p) };
      }))
    };
  }

  function caption() {
    var data = visible();
    return { title: 'Vocabulary map · thesis library',
      lines: [data.nodes.length + ' keywords shown of ' + TOTAL_CONCEPTS + ' · ' + TOTAL_SOURCES + ' sources · ' + NO_KEYWORDS + ' without keywords',
        data.cooccur + ' links of at least ' + state.min + ' sources in common · ' + (state.inferred ? 'declared and inferred keywords' : 'declared keywords only'),
        'Size: sources per keyword. Line width: sources in common. Colour: top-level theme; grey: no theme.']
        .concat(state.themes && data.hubs.length ? [plural(data.hubs.length, 'theme', 'themes') + ' drawn as squares: dotted lines to the keywords a theme includes, dash-dot lines to its parent theme. Derived from the taxonomy, not from the authors’ keywords.'] : []) };
  }

  /* ---------- Rendering and the rest of the page ---------- */

  function render() {
    var d = visible();
    state.items = {};
    [].concat(d.hubs, d.parents, d.incl, d.links).forEach(function (it) { state.items[it.key] = it; });
    if (state.pick && !state.items[state.pick]) clearEdge(true);
    if (state.selected && state.selected.indexOf(HUB) === 0 && !state.items['h:' + state.selected.slice(HUB.length)]) state.selected = null;
    gv.setData(graphData());
    if (!state.pick) gv.select(state.selected);
    updateText();
    paintLinks([].concat(d.hubs, d.parents, d.incl, d.links));
    paintEdges();
  }

  function updateText() {
    var data = visible();
    els.denom.innerHTML = '<b>' + data.nodes.length + '</b> keywords shown of <b>' + TOTAL_CONCEPTS + '</b> · <b>' + TOTAL_SOURCES + '</b> sources · <b>' + NO_KEYWORDS + '</b> without keywords · <b>' + data.cooccur + '</b> links' + (state.themes ? ' · <b>' + data.hubs.length + '</b> themes' : '');
    els.shown.textContent = data.nodes.length + ' shown · min. ' + state.min + ' sources';
    els.minVal.textContent = state.min;
    host.parentNode.setAttribute('aria-label', 'Vocabulary map: ' + data.nodes.length + ' keywords, ' + data.cooccur + ' links of at least ' + state.min + ' sources in common' + (state.themes ? ' and ' + plural(data.hubs.length, 'theme', 'themes') + ' drawn as squares' : '') + '. Scroll to zoom, drag to pan, click a keyword, a theme or a connection to select it.');
    document.querySelectorAll('.lg-theme').forEach(function (lg) { lg.hidden = !state.themes; });
    /* The colour legend counts every keyword that carries each colour; keywords no theme includes are the rest of the vocabulary. */
    var counts = {}, themed = 0;
    CONCEPTS.forEach(function (c) { if (c.theme >= 0) { counts[c.theme] = (counts[c.theme] || 0) + 1; themed++; } });
    counts[-1] = TOTAL_CONCEPTS - themed;
    document.querySelectorAll('.lg-n').forEach(function (n) {
      var i = n.getAttribute('data-n'), btn = n.closest('button');
      n.textContent = counts[i] || 0;
      btn.title = (i === '-1' ? 'Keywords that no theme includes' : THEMES[i].name) + ': ' + plural(counts[i] || 0, 'keyword', 'keywords');
    });
    document.getElementById('lg-note').hidden = THEMES.length <= 8;
  }

  function updateDock() {
    var c = byName[state.selected];
    if (!c) return;
    var near = neighbours(c.name);
    var list = Object.keys(near).map(function (n) { return { name: n, w: near[n] }; }).sort(function (a, b) { return b.w - a.w || (a.name < b.name ? -1 : 1); });
    var top = list.slice(0, 5);
    els.title.textContent = c.name;
    els.title.title = c.name;
    els.sources.textContent = c.sources + ' of ' + TOTAL_SOURCES;
    var full = c.name === SATELLITES;
    els.kgTerm.hidden = !full;
    els.kgDef.hidden = !full;
    els.sat.hidden = !full;
    els.co.textContent = list.length + (list.length === 1 ? ' keyword' : ' keywords') + ', at least ' + state.min + ' sources';
    els.coCount.textContent = 'top ' + top.length + ' of ' + list.length;
    els.coList.innerHTML = top.map(function (n) {
      return '<li><a class="wikilink-text" href="#" data-concept="' + esc(n.name) + '">' + esc(n.name) + '</a><span class="bar" aria-hidden="true"><span style="width:' + Math.round(n.w / top[0].w * 100) + '%"></span></span><span class="n">' + n.w + '</span></li>';
    }).join('');
    els.coNote.textContent = 'Sources in common. ' + (state.inferred ? 'Declared and inferred keywords.' : 'Declared keywords only, because inferred keywords are off.');
  }

  function select(name) {
    if (!byName[name]) return;
    gv.select(name);
  }

  /* ---------- Themes and connections: hubs and lines are selectable, hoverable and reachable from the keyboard ---------- */

  var reference = ReferenceModal.mount();
  var docs = KeywordDock.documentList({ list: document.getElementById('kc-docs'), more: document.getElementById('kc-docs-more'), reference: reference, cite: true });
  var DASH = { includes: [0.1, 5], parent: [9, 4, 2, 4] };
  var fixture = VocabularyFixture;

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function cssVar(name) { return getComputedStyle(root).getPropertyValue(name).trim(); }
  function isHub(id) { return !!id && id.indexOf(HUB) === 0; }

  /* One sentence per kind of line: the tooltip, the keyboard name and the panel's heading say the same thing. */
  function sentence(it) {
    if (it.kind === 'includes') return it.kw + ' is an include of theme ' + it.theme;
    if (it.kind === 'parent') return it.child + ' is a child of theme ' + it.parent;
    return it.a + ' and ' + it.b;
  }
  function itemTip(it) {
    if (it.kind !== 'co') return esc(sentence(it));
    return esc(it.a) + ' and ' + esc(it.b) + '<br/><b>' + plural(it.co, 'article', 'articles') + '</b> in common' + (it.inferred ? ' · inferred' : '');
  }
  function itemName(it) {
    if (it.kind === 'hub') return 'Theme: ' + it.name + ', ' + plural(it.includes.length, 'keyword', 'keywords') + ' in view';
    return 'Connection: ' + sentence(it) + (it.kind === 'co' ? ', ' + plural(it.co, 'shared article', 'shared articles') : '');
  }
  function endsOf(it) {
    if (it.kind === 'hub') return [it.id];
    if (it.kind === 'includes') return [it.kw, HUB + it.theme];
    if (it.kind === 'parent') return [HUB + it.child, HUB + it.parent];
    return [it.a, it.b];
  }
  function itemOfEdge(ele) {
    var kind = ele.data('kind'), s = ele.source().id(), t = ele.target().id(), cut = HUB.length;
    if (kind === 'includes') return state.items['i:' + s + '||' + t.slice(cut)];
    if (kind === 'parent') return state.items['p:' + s.slice(cut) + '||' + t.slice(cut)];
    return state.items[pairKey(s, t)];
  }

  /* GraphView draws the nodes and lines; the theme hubs (a rounded square in the primary teal), the two theme line styles
     and the selection are set on each element as it is added, and again whenever a redraw adds it anew. */
  function paintEdge(ele) {
    var it = itemOfEdge(ele);
    if (!it) return;
    var style = { 'transition-duration': 0 }, on = state.pick === it.key, focus = state.focus === it.key;
    ele.removeStyle();
    if (it.kind === 'includes') {
      style['line-color'] = cssVar('--primary'); style['line-style'] = 'dotted'; style['line-cap'] = 'round'; style.width = 1.8;
    } else if (it.kind === 'parent') {
      style['line-color'] = cssVar('--primary'); style['line-style'] = 'dashed'; style['line-dash-pattern'] = DASH.parent; style['line-cap'] = 'round'; style.width = 2;
    }
    if (on || focus) {
      style['line-color'] = cssVar('--ink');
      style['line-opacity'] = 1;
      style.width = Math.max(ele.data('w'), 2.2) + 2.5;
      style['z-index'] = 30;
    } else if (state.pick) style['line-opacity'] = 0.14;
    ele.style(style);
  }
  /* The ends of a selected or focused line are named on the map, whatever their size. */
  function paintEdges() {
    var ends = {}, focusHub = state.focus && state.items[state.focus] && state.items[state.focus].kind === 'hub' ? state.items[state.focus].id : null;
    [state.pick, state.focus].forEach(function (key) { if (key && state.items[key]) endsOf(state.items[key]).forEach(function (id) { ends[id] = true; }); });
    cy.edges().forEach(paintEdge);
    cy.nodes(':childless').forEach(function (n) {
      var style = { 'transition-duration': 0 }, sel = n.hasClass('sel');
      n.removeStyle();
      if (isHub(n.id())) {
        /* A theme is not a keyword: a larger teal rounded square whose label sits in an outlined pill, so the two read apart
           by shape, size and label, not by colour alone. */
        style.shape = 'round-rectangle'; style.width = HUB_SIDE + (sel ? 4 : 0); style.height = HUB_SIDE + (sel ? 4 : 0); style['background-color'] = cssVar('--primary'); style['background-opacity'] = 1; style.color = cssVar('--ink');
        style['text-opacity'] = 1; style['font-weight'] = 700; style['font-size'] = 12; style['text-margin-x'] = sel ? 0 : 7; style['text-outline-width'] = 0; style['z-index'] = 15;
        style['text-background-color'] = cssVar('--surface'); style['text-background-opacity'] = 1; style['text-background-shape'] = 'round-rectangle';
        style['text-background-padding'] = 3; style['text-border-width'] = 1.5; style['text-border-color'] = cssVar('--primary'); style['text-border-opacity'] = 1; style['text-border-style'] = 'solid';
        style['border-width'] = 1.5; style['border-color'] = cssVar('--surface');
        if (n.id() === focusHub || sel) { style['border-width'] = n.id() === focusHub ? 3 : 2.5; style['border-color'] = cssVar('--ink'); style['text-border-color'] = cssVar('--ink'); }
      } else if (ends[n.id()]) style['text-opacity'] = 1;
      n.style(style);
    });
  }
  cy = gv.cy;
  cy.on('add', 'edge', function (ev) { paintEdge(ev.target); });
  cy.on('add', 'node', function (ev) { if (isHub(ev.target.id())) paintEdges(); });
  cy.on('tap', 'edge', function (ev) { var it = itemOfEdge(ev.target); if (it) selectItem(it.key); });
  cy.on('tap', function (ev) { if (ev.target === cy && state.pick) clearEdge(); });
  cy.on('mouseover', 'edge', function () { host.style.cursor = 'pointer'; });
  cy.on('mouseout', 'edge', function () { host.style.cursor = ''; });

  /* A keyword or a theme hub was selected: the dock shows it and no line stays selected. */
  function onNode(name) {
    if (!name) { state.selected = null; return; }
    state.selected = name;
    if (state.pick) { state.pick = null; paintEdges(); markLinks(); }
    else paintEdges();
    if (isHub(name)) { showPanel('theme'); updateTheme(state.items['h:' + name.slice(HUB.length)]); }
    else { showPanel('keyword'); updateDock(); }
  }

  var PANELS = { keyword: ['panel-concept', 'tag', 'Keyword'], connection: ['panel-connection', 'link', 'Connection'], theme: ['panel-theme', 'list-tree', 'Theme'] };
  function showPanel(mode) {
    els.nodePanel.hidden = mode !== 'keyword';
    els.edgePanel.hidden = mode !== 'connection';
    els.themePanel.hidden = mode !== 'theme';
    els.tab.setAttribute('aria-controls', PANELS[mode][0]);
    els.tab.innerHTML = '<svg class="i" aria-hidden="true"><use href="#i-' + PANELS[mode][1] + '"/></svg>' + PANELS[mode][2];
  }

  function selectItem(key) {
    var it = state.items[key];
    if (!it) return;
    els.tab.click();
    if (it.kind === 'hub') { gv.select(it.id); return; }
    if (!state.pick) state.before = state.selected;
    state.pick = key;
    gv.select(null);
    paintEdges();
    showPanel('connection');
    updateConnection(it);
    markLinks();
  }

  /* Escape, or a click on empty canvas: the dock returns to what it showed before. */
  function clearEdge(quiet) {
    if (!state.pick) return;
    state.pick = null;
    paintEdges();
    showPanel(isHub(state.before) ? 'theme' : 'keyword');
    markLinks();
    if (!quiet && state.before) gv.select(state.before);
    else if (state.before) { state.selected = state.before; if (!isHub(state.before)) updateDock(); }
  }

  function chipLabel(button, name, icon, select) {
    button.innerHTML = '<svg class="i" aria-hidden="true"><use href="#i-' + icon + '"/></svg><span class="trunc">' + esc(name) + '</span>';
    button.title = 'Select ' + name + ' on the map';
    button.onclick = function () { gv.select(select); };
  }
  function themeLink(name) { return '<a class="wikilink-text" href="taxonomy.html" title="Open ' + esc(name) + ' in Taxonomy">' + esc(name) + '</a>'; }
  function icon(n) { return '<svg class="i" aria-hidden="true"><use href="#i-' + n + '"/></svg>'; }

  /* Who changed a theme, from its change log; with a keyword, only the lines about that keyword. */
  function historyRows(themeName, keyword) {
    var theme = fixture.themes.filter(function (t) { return t.name === themeName; })[0];
    return theme.history.filter(function (h) {
      return !keyword || h[2].some(function (f) { return fixture.nodeKey(f) === fixture.nodeKey(keyword); });
    }).map(function (h) { return [h[0], themeName + ': ' + h[1]]; });
  }

  function updateConnection(it) {
    var a = document.getElementById('kc-a'), b = document.getElementById('kc-b'), mid = document.getElementById('kc-mid');
    var why = [], rows = [];
    if (it.kind === 'co') {
      chipLabel(a, it.a, 'tag', it.a); chipLabel(b, it.b, 'tag', it.b);
      mid.textContent = '—'; mid.setAttribute('aria-hidden', 'true');
      why.push('<li>' + icon('scatter') + '<span>Co-occur in <b class="tnum">' + plural(it.co, 'article', 'articles') + '</b></span><span class="kind">' + (it.inferred ? 'inferred keywords' : 'declared keywords') + '</span></li>');
    } else {
      mid.removeAttribute('aria-hidden');
      if (it.kind === 'includes') {
        chipLabel(a, it.kw, 'tag', it.kw); chipLabel(b, it.theme, 'list-tree', HUB + it.theme);
        mid.textContent = 'is an include of theme';
        why.push('<li>' + icon('list-tree') + '<span>Include of theme: ' + themeLink(it.theme) + '</span><span class="kind">its own Includes</span></li>');
        rows = historyRows(it.theme, it.kw);
      } else {
        chipLabel(a, it.child, 'list-tree', HUB + it.child); chipLabel(b, it.parent, 'list-tree', HUB + it.parent);
        mid.textContent = 'is a child of theme';
        why.push('<li>' + icon('corner-down') + '<span>Parent theme: ' + themeLink(it.parent) + '</span><span class="kind">one level up</span></li>');
        rows = historyRows(it.child);
      }
    }
    document.getElementById('kc-why').innerHTML = why.join('');
    document.getElementById('kc-docs-sec').hidden = it.kind !== 'co';
    if (it.kind === 'co') {
      document.getElementById('kc-docs-count').textContent = it.co;
      docs.show(fixture.documentsFor(it.key, it.co), it.key);
    }
    document.getElementById('kc-hist-l').firstChild.nodeValue = it.kind === 'includes' ? 'Added to the theme ' : 'Theme history ';
    document.getElementById('kc-hist-sec').hidden = !rows.length;
    document.getElementById('kc-hist-count').textContent = rows.length;
    document.getElementById('kc-hist').innerHTML = rows.map(function (h, i) { return '<li><time>' + h[0] + '</time><span' + (i ? '' : ' class="is-now"') + '>' + esc(h[1]) + '</span></li>'; }).join('');
  }

  /* The Theme panel: where it sits in the taxonomy, what it includes (its own Includes) and its child themes. */
  function updateTheme(h) {
    if (!h) return;
    var theme = fixture.themes.filter(function (t) { return t.name === h.name; })[0];
    var kids = fixture.themes.filter(function (t) { return t.parent === h.name; });
    document.getElementById('kth-title').textContent = h.name;
    document.getElementById('kth-title').title = h.name;
    document.getElementById('kth-path').textContent = fixture.themePath(h.name).join(' › ');
    document.getElementById('kth-def').textContent = theme.definition;
    document.getElementById('kth-inc-count').textContent = h.includes.length + ' of ' + theme.includes.length + ' in view';
    document.getElementById('kth-includes').innerHTML = theme.includes.map(function (form) {
      var key = fixture.nodeKey(form), c = CONCEPTS.filter(function (x) { return fixture.nodeKey(x.name) === key; })[0];
      var name = c ? c.name : (fixture.entry(form) || { name: form }).name, on = c && h.includes.indexOf(c.name) >= 0;
      return '<li><button class="chip" type="button" data-select="' + esc(c ? c.name : '') + '"' + (on ? '' : ' disabled aria-disabled="true" title="Not on the map with the current filters"') + '>' + icon('tag') + '<span class="trunc">' + esc(name) + '</span></button></li>';
    }).join('');
    document.getElementById('kth-kids-count').textContent = kids.length;
    document.getElementById('kth-kids').innerHTML = kids.length ? kids.map(function (k) {
      var on = !!state.items['h:' + k.name];
      return '<li><button class="chip" type="button" data-select="' + esc(on ? HUB + k.name : '') + '"' + (on ? '' : ' disabled aria-disabled="true" title="Not on the map with the current filters"') + '>' + icon('list-tree') + '<span class="trunc">' + esc(k.name) + '</span></button></li>';
    }).join('') : '<li><span class="meta">No child themes.</span></li>';
  }
  els.themePanel.addEventListener('click', function (ev) {
    var b = ev.target.closest('button[data-select]');
    if (b && b.dataset.select) gv.select(b.dataset.select);
  });

  /* Keyboard: themes and connections are one roving group, like the tabs. Arrow keys move, Enter or Space selects,
     Escape clears. The line, or the hub, is drawn heavier on the map while its button has focus. */
  function paintLinks(list) {
    els.links.innerHTML = list.map(function (it, i) {
      return '<button type="button" data-key="' + esc(it.key) + '" tabindex="' + (i ? -1 : 0) + '" aria-pressed="' + (state.pick === it.key || state.selected === it.id) + '"></button>';
    }).join('');
    els.links.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-label', itemName(state.items[b.dataset.key])); });
  }
  function markLinks() {
    els.links.querySelectorAll('button').forEach(function (b) {
      var it = state.items[b.dataset.key];
      b.setAttribute('aria-pressed', String(state.pick === b.dataset.key || (it.kind === 'hub' && state.selected === it.id)));
    });
  }
  els.links.addEventListener('click', function (ev) { var b = ev.target.closest('button'); if (b) selectItem(b.dataset.key); });
  els.links.addEventListener('focusin', function (ev) { var b = ev.target.closest('button'); if (b) { state.focus = b.dataset.key; paintEdges(); } });
  els.links.addEventListener('focusout', function () { state.focus = null; paintEdges(); });
  els.links.addEventListener('keydown', function (ev) {
    var items = [].slice.call(els.links.querySelectorAll('button')), i = items.indexOf(document.activeElement), next = -1;
    if (i < 0) return;
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') next = (i + 1) % items.length;
    else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') next = (i + items.length - 1) % items.length;
    else if (ev.key === 'Home') next = 0;
    else if (ev.key === 'End') next = items.length - 1;
    if (next < 0) return;
    ev.preventDefault();
    items.forEach(function (b, n) { b.tabIndex = n === next ? 0 : -1; });
    items[next].focus();
  });

  /* The export keeps the two theme line styles: GraphView writes the paths in the order of the edges. */
  function themeLines(svg) {
    var edges = gv.cy.edges(), n = 0;
    return svg.replace(/<path d="[^"]*" fill="none"[^>]*\/>/g, function (path) {
      var ele = edges[n++], it = ele && itemOfEdge(ele);
      if (!it || it.kind === 'co') return path;
      return path.replace(/\/>$/, ' stroke-dasharray="' + (it.kind === 'parent' ? '9 4 2 4' : '0.1 5') + '" stroke-linecap="round"/>');
    });
  }

  /* Expand: the map takes the side panel's and the dock's space; Esc or the same button returns. */
  var maxBtn = document.getElementById('km-max');
  var workbench = document.querySelector('.workbench');
  function setMax(on) {
    workbench.classList.toggle('is-chart-max', on);
    maxBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    var label = on ? 'Restore the layout (Esc)' : 'Expand the map (Esc to return)';
    maxBtn.setAttribute('aria-label', label);
    maxBtn.setAttribute('title', label);
    maxBtn.querySelector('use').setAttribute('href', on ? '#i-minimize' : '#i-maximize');
    requestAnimationFrame(function () { gv.resize(); gv.fit(); });
  }
  maxBtn.addEventListener('click', function () { setMax(!workbench.classList.contains('is-chart-max')); });
  SharedUI.escape(function () {
    if (state.pick) clearEdge();
    else if (workbench.classList.contains('is-chart-max')) setMax(false);
  }, '[role="menu"]:not([hidden]), .nc:not([hidden]), .ref-scrim:not([hidden])');

  var inProject = CONCEPTS.filter(function (c) { return PROJECT[c.name]; }).length;
  var scopeControl = KeywordScope.mount(document.getElementById('km-scope'), {
    library: 'thesis', total: TOTAL_CONCEPTS, inProject: inProject,
    onChange: function (value) { state.scope = value; render(); }
  });
  state.scope = scopeControl.value();
  els.min.addEventListener('input', function () { state.min = +els.min.value; render(); });
  els.inferred.addEventListener('click', function () {
    var on = els.inferred.getAttribute('aria-checked') !== 'true';
    els.inferred.setAttribute('aria-checked', on ? 'true' : 'false');
    state.inferred = on;
    render();
  });
  if (!VocabularyFixture.themes.length) { els.themes.disabled = true; els.themes.title = 'The project has no themes yet.'; }
  els.themes.setAttribute('aria-checked', state.themes ? 'true' : 'false');
  els.themes.addEventListener('click', function () {
    state.themes = els.themes.getAttribute('aria-checked') !== 'true';
    els.themes.setAttribute('aria-checked', state.themes ? 'true' : 'false');
    render();
  });
  els.coList.addEventListener('click', function (ev) {
    var a = ev.target.closest('a[data-concept]');
    if (a) { ev.preventDefault(); select(a.getAttribute('data-concept')); }
  });
  document.getElementById('km-zoom-in').addEventListener('click', function () { gv.zoomBy(1.25); });
  document.getElementById('km-zoom-out').addEventListener('click', function () { gv.zoomBy(0.8); });
  document.getElementById('km-fit').addEventListener('click', function () { gv.fit(); });
  /* The Theme buttons of the legend: one per top-level theme, before the 'No theme' one. */
  (function () {
    var none = document.querySelector('.lg-btn[data-theme-i="-1"]');
    THEMES.forEach(function (t, i) {
      var b = document.createElement('button');
      b.className = 'lg lg-btn'; b.type = 'button'; b.setAttribute('aria-pressed', 'true'); b.setAttribute('data-theme-i', i);
      b.innerHTML = '<svg viewBox="0 0 14 14" aria-hidden="true"><circle class="sw sw-' + (i % 8 + 1) + '" cx="7" cy="7" r="5"/></svg><span class="lg-name"></span><span class="lg-n tnum" data-n="' + i + '"></span>';
      b.querySelector('.lg-name').textContent = t.name;
      none.parentNode.insertBefore(b, none);
    });
  })();

  document.querySelectorAll('.lg-btn[data-theme-i]').forEach(function (b) {
    b.addEventListener('click', function () {
      var i = +b.getAttribute('data-theme-i');
      var off = !state.hidden[i];
      state.hidden[i] = off;
      b.setAttribute('aria-pressed', off ? 'false' : 'true');
      render();
    });
  });

  /* ---------- Export: an SVG written by GraphView, with the caption and denominators ---------- */

  document.getElementById('km-export').addEventListener('click', function () {
    var svg = themeLines(gv.exportSvg(caption()));
    var url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    var a = document.createElement('a');
    a.href = url;
    a.download = 'vocabulary-map-thesis-min' + state.min + '.svg';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  });

  render();
  updateDock();
})();

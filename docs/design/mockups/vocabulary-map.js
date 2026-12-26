/*
 * Kinquiria mockups — the vocabulary map (vocabulary-map.html).
 *
 * Mockup only. A derived view of the vocabulary drawn by GraphView (ADR-0013 decision 15, Cytoscape): a force graph
 * of concepts, sized by the references that have them, linked by the references they share and, with Theme links on, hung from theme hubs. Every colour is read from the page's CSS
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
  var TOTAL_CONCEPTS = 318;
  var TOTAL_SOURCES = 214;
  var NO_KEYWORDS = 12;

  /* Colour: the TOP-LEVEL themes of the taxonomy (VocabularyFixture.themes, parent null), in the taxonomy's order; the legend,
     the node colours and the Themes of Filters all read this one list (ADR-0054). Series colour n = (index % 8) + 1, as in the app. */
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

  var UI = VocabularyUI, icon = UI.icon, plural = UI.plural, fold = UI.fold;
  /* The number of references is the one of the shared sample vocabulary, when the sample has the keyword. */
  CONCEPTS.forEach(function (c) {
    var row = VocabularyFixture.entry(c.name), most = Math.max.apply(null, [0].concat(LINKS.filter(function (l) { return l.a === c.name || l.b === c.name; }).map(function (l) { return l.w; })));
    if (row && row.count >= most) { c.row = row; c.sources = row.count; }
  });

  var els = {
    min: document.getElementById('minco'), minVal: document.getElementById('minco-val'),
    inferred: document.getElementById('inf'), themes: document.getElementById('thm'),
    denom: document.getElementById('km-denom'), pct: document.getElementById('km-zoom-pct'),
    links: document.getElementById('km-links'), tab: document.getElementById('tab-details'),
    nodePanel: document.getElementById('kd-single'), otherPanel: document.getElementById('km-item'), none: document.getElementById('km-none')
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

  /* The map draws at most this many: the keywords with the most references, then the strongest links. Below the map a sentence
     says what was left out. #large lowers the numbers, so that the sample is too large. */
  var LIMIT = location.hash === '#large' ? { keywords: 14, links: 16 } : { keywords: 300, links: 600 };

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
    var allowed = co, all = nodes.length;
    if (nodes.length > LIMIT.keywords || co.length > LIMIT.links) {
      var themed = {}, held = {};
      themes.forEach(function (t) { t.includes.forEach(function (n) { themed[n] = true; }); });
      var kept = nodes.slice().sort(function (a, b) { return b.sources - a.sources || (a.name < b.name ? -1 : 1); }).slice(0, LIMIT.keywords).map(function (c) { return c.name; });
      co = co.filter(function (l) { return kept.indexOf(l.a) !== -1 && kept.indexOf(l.b) !== -1; }).sort(function (a, b) { return b.co - a.co || (a.key < b.key ? -1 : 1); }).slice(0, LIMIT.links);
      co.forEach(function (l) { held[l.a] = true; held[l.b] = true; });
      nodes = nodes.filter(function (c) { return kept.indexOf(c.name) !== -1 && (held[c.name] || themed[c.name]); });
      names = {};
      nodes.forEach(function (c) { names[c.name] = true; });
    }
    var left = { keywords: all - nodes.length, links: allowed.length - co.length };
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
    return { nodes: nodes, links: co, hubs: hubs, incl: incl, parents: parents, cooccur: co.length, allowed: allowed, left: left };
  }

  function neighbours(name) {
    var out = {};
    visible().allowed.forEach(function (l) {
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
          tip: '<b>' + esc(c.name) + '</b><br/>' + c.sources + ' of ' + TOTAL_SOURCES + ' references · ' + (c.theme < 0 ? 'no theme' : esc(THEMES[c.theme].name)) };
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
      lines: [data.nodes.length + ' of ' + TOTAL_CONCEPTS + ' keywords · ' + TOTAL_SOURCES + ' references · ' + NO_KEYWORDS + ' without keywords',
        data.cooccur + ' links, at least ' + state.min + ' shared references · ' + (state.inferred ? 'keywords of the authors and suggested ones' : 'keywords of the authors only'),
        'Size: references with the keyword. Line width: shared references. Colour: top-level theme; grey: no theme.']
        .concat(state.themes && data.hubs.length ? [plural(data.hubs.length, 'theme', 'themes') + ' drawn as squares: dotted lines to its keywords, dash-dot lines to the theme above.'] : []) };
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
    countFilters();
  }

  function leftOut(left) {
    if (!left.keywords && !left.links) return '';
    return 'Too large to draw whole. ' + (left.keywords ? plural(left.keywords, 'keyword') + ' and ' + plural(left.links, 'link') + ' are not drawn, the ones with the fewest references.' : left.links === 1 ? 'The weakest link is not drawn.' : 'The ' + left.links + ' weakest links are not drawn.');
  }
  function updateText() {
    var data = visible(), left = leftOut(data.left);
    els.denom.innerHTML = '<span><b>' + data.nodes.length + '</b> of ' + (state.scope === 'project' ? inProject + ' keywords in this project' : TOTAL_CONCEPTS + ' keywords') + ' · <b>' + TOTAL_SOURCES + '</b> references, ' + NO_KEYWORDS + ' without keywords · <b>' + data.cooccur + '</b> links, at least ' + plural(state.min, 'shared reference') + (left ? '<span id="km-left"> · ' + left + ' Raise the number in Filters, or hide a theme.</span>' : '') + '</span>';
    els.minVal.textContent = state.min;
    host.parentNode.setAttribute('aria-label', 'Vocabulary map: ' + data.nodes.length + ' keywords, ' + data.cooccur + ' links of at least ' + state.min + ' shared references' + (state.themes ? ' and ' + plural(data.hubs.length, 'theme') + ' drawn as squares' : '') + '. Scroll to zoom, drag to move, click a keyword, a theme or a line to select it.');
    document.querySelectorAll('.lg-theme').forEach(function (lg) { lg.hidden = !state.themes; });
    document.getElementById('lg-inferred').hidden = !state.inferred;
  }

  /* A keyword: the same Details as in Keywords (keyword-dock.js), with what it appears together with first. */
  var keywordDock = KeywordDock.mount(els.nodePanel, { page: 'map', onChange: function () { if (state.selected) updateDock(); }, extra: function (row) {
    var near = neighbours(row.concept || row.name), all = Object.keys(near).sort(function (a, b) { return near[b] - near[a] || (a < b ? -1 : 1); }), top = all.slice(0, 5);
    return fold('Appears together with', all.length > 5 ? '5 of ' + all.length : all.length, all.length ? '<ul class="co-list">' + top.map(function (n) {
      return '<li><button class="wikilink-text" type="button" data-select="' + esc(n) + '">' + esc(n) + '</button><span class="bar" aria-hidden="true"><span style="width:' + Math.round(near[n] / near[top[0]] * 100) + '%"></span></span><span class="n">' + near[n] + '</span></li>';
    }).join('') + '</ul><p class="ref-line">Shared references, at least ' + state.min + '. ' + (state.inferred ? 'Suggested keywords count too.' : 'Suggested keywords do not count.') + '</p>' : '<p class="ref-line">No keyword shares ' + state.min + ' references with it.</p>', { open: true });
  } });
  function updateDock() {
    var c = byName[state.selected];
    if (!c) return;
    keywordDock.show(c.row ? Object.assign({}, c.row, { concept: c.name }) : { kind: 'keyword', name: c.name, concept: c.name, members: [{ form: c.name }], printed: [c.name], extracted: c.sources, inferred: 0, manual: 0, count: c.sources });
  }

  function select(name) {
    if (!byName[name]) return;
    gv.select(name);
  }

  /* ---------- Themes and connections: hubs and lines are selectable, hoverable and reachable from the keyboard ---------- */

  var reference = ReferenceModal.mount();
  var DASH = { includes: [0.1, 5], parent: [9, 4, 2, 4] };
  var fixture = VocabularyFixture;

  function cssVar(name) { return getComputedStyle(root).getPropertyValue(name).trim(); }
  function isHub(id) { return !!id && id.indexOf(HUB) === 0; }

  /* One sentence per kind of line: the tooltip, the keyboard name and the panel's heading say the same thing. */
  function sentence(it) {
    if (it.kind === 'includes') return it.kw + ' is a keyword of the theme ' + it.theme;
    if (it.kind === 'parent') return it.child + ' is under the theme ' + it.parent;
    return it.a + ' and ' + it.b;
  }
  function itemTip(it) {
    if (it.kind !== 'co') return esc(sentence(it));
    return esc(it.a) + ' and ' + esc(it.b) + '<br/><b>' + plural(it.co, 'shared reference') + '</b>' + (it.inferred ? ' · suggested keywords' : '');
  }
  function itemName(it) {
    if (it.kind === 'hub') return 'Theme: ' + it.name + ', ' + plural(it.includes.length, 'keyword', 'keywords') + ' in view';
    return 'Connection: ' + sentence(it) + (it.kind === 'co' ? ', ' + plural(it.co, 'shared reference') : '');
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
    if (!name) { state.selected = null; if (!state.pick) showPanel('none'); return; }
    state.selected = name;
    if (state.pick) { state.pick = null; paintEdges(); markLinks(); }
    else paintEdges();
    if (isHub(name)) { showPanel('item'); updateTheme(state.items['h:' + name.slice(HUB.length)]); }
    else { showPanel('keyword'); updateDock(); }
  }

  function showPanel(mode) {
    els.nodePanel.hidden = mode !== 'keyword';
    els.otherPanel.hidden = mode !== 'item';
    els.none.hidden = mode !== 'none';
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
    showPanel('item');
    updateConnection(it);
    markLinks();
  }

  /* Escape, or a click on empty canvas: the dock returns to what it showed before. */
  function clearEdge(quiet) {
    if (!state.pick) return;
    state.pick = null;
    paintEdges();
    showPanel(isHub(state.before) ? 'item' : state.before ? 'keyword' : 'none');
    if (isHub(state.before) && quiet) updateTheme(state.items['h:' + state.before.slice(HUB.length)]);
    markLinks();
    if (!quiet && state.before) gv.select(state.before);
    else if (state.before) { state.selected = state.before; if (!isHub(state.before)) updateDock(); }
  }

  /* Who changed a theme, from its change log; with a keyword, only the lines about that keyword. */
  function historyRows(themeName, keyword) {
    var theme = fixture.themes.filter(function (t) { return t.name === themeName; })[0];
    return theme.history.filter(function (h) {
      return !keyword || h[2].some(function (f) { return fixture.nodeKey(f) === fixture.nodeKey(keyword); });
    }).map(function (h) { return [h[0], themeName + ': ' + h[1]]; });
  }

  /* The head of Details for a line or a theme: what it is, its title, one line of facts. */
  function head(name, label, title, facts, after) {
    return '<section class="ref-sec" aria-labelledby="km-title"><div class="ref-kind"><span class="chip">' + icon(name) + label + '</span></div><h2 class="ref-title" id="km-title">' + title + '</h2><p class="kt-line">' + facts + '</p>' + (after || '') + '</section>';
  }
  function ends(list) {
    return '<ul class="kt-list">' + list.map(function (e) {
      return '<li><button class="th-kw-open" type="button"' + (e.id ? ' data-select="' + esc(e.id) + '"' : ' disabled title="Not on the map with these filters"') + '>' + icon(e.theme ? 'list-tree' : 'tag') + '<span>' + esc(e.name) + '</span></button></li>';
    }).join('') + '</ul>';
  }
  function hist(rows) { return '<ul class="hist">' + rows.map(function (h) { return '<li><time>' + h[0] + '</time><span>' + esc(h[1]) + '</span></li>'; }).join('') + '</ul>'; }

  /* Why two things are linked. */
  function updateConnection(it) {
    var html, rows = [];
    if (it.kind === 'co') {
      html = head('link', 'Connection', esc(it.a) + ' and ' + esc(it.b), '<span>' + plural(it.co, 'reference') + ' have both</span><span>' + (it.inferred ? 'with keywords the agent suggested' : 'with keywords their authors printed') + '</span>')
        + fold('References', it.co, '<ul class="kt-docs" id="kc-docs"></ul><button class="btn btn-ghost btn-sm abstract-more" type="button" id="kc-docs-more" aria-expanded="false" aria-controls="kc-docs" hidden><span>Show all</span>' + icon('chevron-down', 'i i-sm') + '</button>', { open: true })
        + fold('Keywords', 2, ends([{ id: it.a, name: it.a }, { id: it.b, name: it.b }]));
    } else if (it.kind === 'includes') {
      rows = historyRows(it.theme, it.kw);
      html = head('link', 'Connection', esc(it.kw) + ' in ' + esc(it.theme), 'The theme includes this keyword.') + fold('Keyword and theme', 2, ends([{ id: it.kw, name: it.kw }, { id: HUB + it.theme, name: it.theme, theme: true }]), { open: true }) + (rows.length ? fold('History', rows.length, hist(rows)) : '');
    } else {
      rows = historyRows(it.child);
      html = head('link', 'Connection', esc(it.child) + ' under ' + esc(it.parent), 'One theme is part of the other.') + fold('Themes', 2, ends([{ id: HUB + it.child, name: it.child, theme: true }, { id: HUB + it.parent, name: it.parent, theme: true }]), { open: true }) + (rows.length ? fold('History', rows.length, hist(rows)) : '');
    }
    els.otherPanel.innerHTML = '<div class="dock-scroll ref-scroll">' + html + '</div>';
    if (it.kind === 'co') KeywordDock.documentList({ list: document.getElementById('kc-docs'), more: document.getElementById('kc-docs-more'), reference: reference, cite: true }).show(fixture.documentsFor(it.key, it.co), it.key);
  }

  /* A theme: where it is, what it includes and the themes below it. */
  function updateTheme(h) {
    if (!h) return;
    var theme = fixture.themes.filter(function (t) { return t.name === h.name; })[0];
    var kids = fixture.themes.filter(function (t) { return t.parent === h.name; });
    els.otherPanel.innerHTML = '<div class="dock-scroll ref-scroll">' + head('list-tree', 'Theme', esc(h.name), h.parent ? 'in ' + esc(h.parent) : 'Top level', '<p class="ref-line">' + esc(theme.definition) + '</p><div class="ref-actions"><a class="btn btn-primary" href="taxonomy-theme.html">' + icon('list-tree') + 'Open theme</a></div>')
      + fold('Keywords', h.includes.length + ' of ' + theme.includes.length + ' on the map', ends(theme.includes.map(function (form) {
        var key = fixture.nodeKey(form), c = CONCEPTS.filter(function (x) { return fixture.nodeKey(x.name) === key; })[0];
        return { name: c ? c.name : (fixture.entry(form) || { name: form }).name, id: c && h.includes.indexOf(c.name) >= 0 ? c.name : '' };
      })), { open: true })
      + (kids.length ? fold('Themes below', kids.length, ends(kids.map(function (k) { return { name: k.name, theme: true, id: state.items['h:' + k.name] ? HUB + k.name : '' }; }))) : '') + '</div>';
  }
  document.querySelector('.dock').addEventListener('click', function (ev) { var b = ev.target.closest('button[data-select]'); if (b) gv.select(b.dataset.select); });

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
  }, '[role="menu"]:not([hidden]), #km-filter-panel:not([hidden]), .scrim:not([hidden]), .nc:not([hidden]), .ref-scrim:not([hidden])');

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
  document.getElementById('km-zoom-in').addEventListener('click', function () { gv.zoomBy(1.25); });
  document.getElementById('km-zoom-out').addEventListener('click', function () { gv.zoomBy(0.8); });
  document.getElementById('km-fit').addEventListener('click', function () { gv.fit(); });
  /* One row per top-level theme, then the keywords without one: in the legend (colour) and in Filters (show or hide). */
  THEMES.concat({ name: 'No theme' }).forEach(function (t, n) {
    var i = n < THEMES.length ? n : -1, sw = '<svg viewBox="0 0 14 14" aria-hidden="true"><circle class="sw sw-' + (i < 0 ? 'none' : i % 8 + 1) + '" cx="7" cy="7" r="5"/></svg>';
    document.getElementById('lg-themes').insertAdjacentHTML('beforeend', '<span class="lg">' + sw + esc(t.name) + '</span>');
    document.getElementById('km-themes').insertAdjacentHTML('beforeend', '<label class="km-check"><input type="checkbox" checked data-theme-i="' + i + '">' + sw + '<span>' + esc(t.name) + '</span></label>');
  });
  document.getElementById('lg-note').hidden = THEMES.length <= 8;
  document.getElementById('km-themes').addEventListener('change', function (ev) { state.hidden[ev.target.dataset.themeI] = !ev.target.checked; render(); });

  /* The number of filters that differ from the start shows on the button. */
  var filterButton = document.getElementById('km-filter');
  SharedUI.popover({ button: filterButton, panel: document.getElementById('km-filter-panel'), inside: '.menu-anchor:has(#km-filter)' });
  function countFilters() {
    var n = (state.min !== 3) + state.inferred + !state.themes + Object.keys(state.hidden).filter(function (k) { return state.hidden[k]; }).length;
    filterButton.classList.toggle('has-filters', n > 0); filterButton.querySelector('span').textContent = n ? 'Filters · ' + n : 'Filters';
  }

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
  showPanel('keyword');
  updateDock();
  if (location.hash === '#theme') selectItem('h:Variable-amplitude loading');
  if (location.hash === '#connection') selectItem(pairKey('cohesive zone model', 'FEM'));
  if (location.hash === '#filters') filterButton.click();
})();

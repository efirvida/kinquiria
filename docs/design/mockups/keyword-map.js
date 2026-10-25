/*
 * Gentle Science mockups — the keyword map (keyword-map.html).
 *
 * Mockup only. A derived view of vocabulary v3 drawn with Apache ECharts (ADR-0013 decision 15): a force graph
 * of concepts, sized by source count, linked by co-occurrence. Every colour is read from the page's CSS
 * variables at runtime and re-read when the theme changes, so nothing is hard-coded here.
 * The data below is invented for the mockup; the app derives it from the library and the vocabulary.
 */
(function () {
  'use strict';

  var host = document.getElementById('km-chart');
  if (!host) return;
  if (!window.echarts) { host.textContent = 'The chart library did not load.'; return; }

  var root = document.documentElement;
  var VERSION = 'v3';
  var TOTAL_CONCEPTS = 112;
  var TOTAL_SOURCES = 214;
  var NO_KEYWORDS = 12;

  /* Themes: a hue from --series-n and a node shape each, so colour is never the only cue. */
  var THEMES = [
    { name: 'Joints and materials', symbol: 'circle' },
    { name: 'Fatigue and loading', symbol: 'circle' },
    { name: 'Numerical modelling', symbol: 'circle' },
    { name: 'Testing and measurement', symbol: 'circle' }
  ];

  /* name, sources, theme */
  var CONCEPTS = [
    ['adhesive joint', 58, 0], ['fatigue life prediction', 47, 1], ['finite element method', 44, 2],
    ['composite laminate', 36, 0], ['cohesive zone model', 31, 2], ['S–N curve', 27, 1],
    ['carbon fibre composite', 24, 0], ['variable amplitude loading', 22, 1], ['glass fibre composite', 21, 0],
    ['single-lap joint', 19, 0], ['damage accumulation', 18, 1], ['crack growth rate', 17, 1],
    ['mixed-mode delamination', 16, 2], ['constant amplitude loading', 16, 1], ['Paris law', 15, 1],
    ['stiffness degradation', 14, 1], ['environmental ageing', 13, 0], ['rainflow counting', 12, 1],
    ['damage mechanics', 12, 2], ['Miner’s rule', 11, 1], ['surface treatment', 11, 0],
    ['digital image correlation', 10, 3], ['traction–separation law', 10, 2], ['mesh sensitivity', 9, 2],
    ['adhesive thickness', 9, 0], ['DCB test', 9, 3], ['scarf repair', 8, 0],
    ['machine learning', 8, 2], ['acoustic emission', 8, 3], ['test standards', 7, 3],
    ['hygrothermal ageing', 7, 0], ['fatigue threshold', 7, 1], ['surrogate model', 6, 2],
    ['stress ratio', 6, 1], ['bondline defects', 6, 0], ['XFEM', 6, 2],
    ['bolted joint', 5, 0], ['thermography', 5, 3],
    /* Only linked below 3 sources in common: they appear when the minimum is lowered. */
    ['lap shear strength', 8, 0], ['creep', 6, 1], ['strain gauge', 6, 3], ['peel stress', 5, 0],
    ['ultrasonic testing', 5, 3], ['fractography', 5, 3], ['thermal fatigue', 4, 1], ['probabilistic design', 4, 2],
    ['moisture diffusion', 4, 0], ['X-ray tomography', 4, 3], ['Bayesian calibration', 3, 2], ['digital twin', 3, 2]
  ].map(function (c) { return { name: c[0], sources: c[1], theme: c[2] }; });

  /* a, b, sources in common, inferred? */
  var LINKS = [
    ['cohesive zone model', 'finite element method', 14], ['cohesive zone model', 'adhesive joint', 12],
    ['cohesive zone model', 'fatigue life prediction', 11], ['cohesive zone model', 'mixed-mode delamination', 9],
    ['cohesive zone model', 'traction–separation law', 8], ['cohesive zone model', 'crack growth rate', 6],
    ['cohesive zone model', 'damage mechanics', 6], ['cohesive zone model', 'single-lap joint', 5],
    ['cohesive zone model', 'surrogate model', 4], ['cohesive zone model', 'DCB test', 4],
    ['cohesive zone model', 'stress ratio', 3], ['cohesive zone model', 'adhesive thickness', 3],
    ['adhesive joint', 'fatigue life prediction', 13], ['adhesive joint', 'single-lap joint', 12],
    ['adhesive joint', 'composite laminate', 9], ['adhesive joint', 'surface treatment', 7],
    ['adhesive joint', 'finite element method', 6], ['adhesive joint', 'environmental ageing', 5],
    ['adhesive joint', 'adhesive thickness', 5], ['adhesive joint', 'bondline defects', 4],
    ['adhesive joint', 'bolted joint', 3], ['adhesive joint', 'hygrothermal ageing', 3],
    ['fatigue life prediction', 'damage accumulation', 9], ['fatigue life prediction', 'S–N curve', 9],
    ['fatigue life prediction', 'stiffness degradation', 7], ['fatigue life prediction', 'constant amplitude loading', 7],
    ['fatigue life prediction', 'composite laminate', 6], ['fatigue life prediction', 'carbon fibre composite', 5],
    ['fatigue life prediction', 'single-lap joint', 5], ['fatigue life prediction', 'environmental ageing', 4],
    ['fatigue life prediction', 'machine learning', 3],
    ['finite element method', 'mesh sensitivity', 9], ['finite element method', 'XFEM', 6],
    ['finite element method', 'damage mechanics', 5], ['finite element method', 'composite laminate', 5],
    ['finite element method', 'traction–separation law', 4], ['finite element method', 'single-lap joint', 4],
    ['finite element method', 'Paris law', 3],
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
    ['finite element method', 'digital image correlation', 2], ['bolted joint', 'finite element method', 1],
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
    sat: document.getElementById('sat-sec')
  };

  var state = { min: 3, inferred: false, selected: SATELLITES, hidden: {}, pos: {} };
  var chart = echarts.init(host, null, { renderer: 'canvas' });
  var view = null;

  /* ---------- Colours: read from the page's variables, never written here ---------- */

  var probe = document.createElement('canvas');
  probe.width = 1;
  probe.height = 1;
  var pctx = probe.getContext('2d', { willReadFrequently: true });

  function cssVar(name) { return getComputedStyle(root).getPropertyValue(name).trim(); }

  function parse(css) {
    pctx.clearRect(0, 0, 1, 1);
    pctx.fillStyle = css;
    pctx.fillRect(0, 0, 1, 1);
    var d = pctx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  }

  function rgba(c, a) { return 'rgba(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]) + ',' + (a === undefined ? c[3] : a) + ')'; }

  function mix(a, b, t) {
    var x = parse(a);
    var y = parse(b);
    return rgba([x[0] * t + y[0] * (1 - t), x[1] * t + y[1] * (1 - t), x[2] * t + y[2] * (1 - t)], 1);
  }

  function alpha(css, a) { return rgba(parse(css), a); }

  function palette() {
    return {
      ink: cssVar('--ink'), muted: cssVar('--ink-muted'), faint: cssVar('--ink-faint'),
      surface: cssVar('--surface'), sunken: cssVar('--sunken'), border: cssVar('--border'), borderStrong: cssVar('--border-strong'),
      primary: cssVar('--primary'), shadow: cssVar('--shadow-float'), font: cssVar('--font-sans'),
      series: [cssVar('--series-1'), cssVar('--series-2'), cssVar('--series-3'), cssVar('--series-4')]
    };
  }

  /* ---------- Data: what the controls leave visible ---------- */

  function visible() {
    var links = LINKS.filter(function (l) { return l.w >= state.min && (state.inferred || !l.inferred); });
    var linked = {};
    links.forEach(function (l) { linked[l.a] = true; linked[l.b] = true; });
    var nodes = CONCEPTS.filter(function (c) { return linked[c.name] && !state.hidden[c.theme]; });
    var names = {};
    nodes.forEach(function (c) { names[c.name] = true; });
    links = links.filter(function (l) { return names[l.a] && names[l.b]; });
    return { nodes: nodes, links: links };
  }

  function neighbours(name) {
    var out = {};
    visible().links.forEach(function (l) {
      if (l.a === name) out[l.b] = l.w;
      else if (l.b === name) out[l.a] = l.w;
    });
    return out;
  }

  function size(c) { return Math.round(8 + Math.sqrt(c.sources) * 4.2); }
  function labelSize(c) { return Math.round((10.5 + Math.sqrt(c.sources) * 0.55) * 10) / 10; }

  /* Initial positions: a deterministic spiral per theme, so the force layout starts the same way every time. */
  function seed(name) {
    var c = byName[name];
    var i = CONCEPTS.indexOf(c);
    var centre = [[-0.5, -0.35], [0.5, -0.3], [-0.35, 0.45], [0.55, 0.4]][c.theme];
    var angle = i * 2.399963;
    var r = 0.12 + 0.028 * Math.sqrt(i + 1) * 3.2;
    return [centre[0] * 300 + Math.cos(angle) * r * 160, centre[1] * 220 + Math.sin(angle) * r * 120];
  }

  /* ---------- ECharts option ---------- */

  function option(mode, extent) {
    var P = palette();
    if (mode === 'export') P.font = P.font.replace(/"/g, '');
    var data = visible();
    var near = neighbours(state.selected);
    var exporting = mode === 'export';
    var shown = data.nodes.slice().sort(function (a, b) { return b.sources - a.sources; });
    /* VOSviewer-style labelling: the selected concept, its neighbours and the largest concepts carry a label;
       the rest show theirs on hover. The selected label is exempt from overlap hiding, because ECharts ranks
       labels by node area and would otherwise drop it behind a larger neighbour. */
    var labelled = {};
    shown.forEach(function (c, i) { if (i < 12) labelled[c.name] = true; });
    var selIdx = -1;
    shown.forEach(function (c, i) { if (c.name === state.selected) selIdx = i; });

    /* VOSviewer look: round nodes filled with their cluster colour, labels without boxes sized by weight,
       curved links tinted by cluster, everything not adjacent to the selection faded. */
    var hasSel = Object.keys(near).length > 0;
    var nodes = shown.map(function (c) {
      var hue = P.series[c.theme];
      var isSel = c.name === state.selected;
      var isNear = near[c.name] !== undefined;
      var dim = hasSel && !isSel && !isNear;
      var p = state.pos[c.name] || seed(c.name);
      return {
        name: c.name, value: c.sources, category: c.theme, x: p[0], y: p[1],
        symbol: 'circle', symbolSize: size(c) + (isSel ? 4 : 0),
        itemStyle: {
          color: alpha(hue, dim ? 0.28 : 0.92), borderColor: isSel ? P.ink : P.surface, borderWidth: isSel ? 2.5 : 1.2,
          shadowBlur: isSel ? 10 : 0, shadowColor: alpha(hue, 0.6)
        },
        label: {
          show: exporting || isSel || isNear || (!dim && !!labelled[c.name]), position: isSel ? 'top' : 'right', distance: isSel ? 9 : 5,
          color: dim ? P.faint : P.ink, fontWeight: isSel ? 700 : (isNear ? 500 : 400),
          fontSize: isSel ? labelSize(c) + 2 : labelSize(c), fontFamily: P.font,
          textBorderColor: P.surface, textBorderWidth: 3
        },
        emphasis: { label: { show: true } }
      };
    });

    var themeOf = {};
    shown.forEach(function (c) { themeOf[c.name] = c.theme; });
    var links = data.links.map(function (l) {
      var incident = l.a === state.selected || l.b === state.selected;
      var hue = P.series[themeOf[l.a]];
      return {
        source: l.a, target: l.b, value: l.w, inferred: l.inferred,
        lineStyle: {
          width: Math.round((0.6 + Math.sqrt(l.w) * (incident ? 0.9 : 0.55)) * 10) / 10,
          color: incident ? hue : alpha(hue, hasSel ? 0.12 : 0.35),
          opacity: incident ? 0.75 : 1, type: l.inferred ? 'dashed' : 'solid', curveness: 0.22
        }
      };
    });

    var caption = exporting ? captionText(data) : null;
    var series = {
      type: 'graph', layout: exporting ? 'none' : 'force', roam: !exporting, draggable: !exporting, focusNodeAdjacency: false,
      data: nodes, links: links,
      categories: THEMES.map(function (t, i) {
        return { name: t.name, symbol: 'circle', itemStyle: { color: P.series[i], borderColor: P.surface } };
      }),
      force: { repulsion: 420, gravity: 0.06, edgeLength: [50, 170], friction: 0.15, layoutAnimation: false },
      /* Symbols keep their pixel size at any fit, so node size reads as the number of sources. */
      nodeScaleRatio: 0,
      scaleLimit: { min: 0.4, max: 5 },
      edgeSymbol: ['none', 'none'],
      labelLayout: function (p) { return { hideOverlap: p.dataIndex !== selIdx }; },
      emphasis: { focus: 'adjacency', scale: 1.15, lineStyle: { opacity: 0.9 }, label: { fontWeight: 600 } },
      lineStyle: { curveness: 0.06 }
    };
    /* Only a position is given, never both a width and a height (or all four edges): ECharts then keeps the
       graph's aspect ratio (util/layout.js getLayoutRect) and scales x and y alike. Fixing all four edges
       stretched the graph to the box with different x and y scales, which squashed every circle. */
    if (exporting) { series.left = 'center'; series.top = 24; }
    else { series.left = 'center'; series.top = 'middle'; }

    var out = {
      animation: !exporting, animationDuration: 280, animationDurationUpdate: 180,
      backgroundColor: exporting ? P.surface : 'transparent',
      textStyle: { fontFamily: P.font },
      aria: { enabled: true },
      tooltip: {
        trigger: 'item', confine: true, backgroundColor: P.surface, borderColor: P.borderStrong, borderWidth: 1, padding: [6, 10],
        textStyle: { color: P.ink, fontFamily: P.font, fontSize: 12 },
        extraCssText: 'box-shadow:' + P.shadow + ';border-radius:10px;',
        formatter: function (p) {
          if (p.dataType === 'edge') return esc(p.data.source) + ' and ' + esc(p.data.target) + '<br/><b>' + p.data.value + '</b> sources in common' + (p.data.inferred ? ' · inferred' : '');
          var c = byName[p.name];
          return '<b>' + esc(p.name) + '</b><br/>' + c.sources + ' of ' + TOTAL_SOURCES + ' sources · ' + THEMES[c.theme].name.toLowerCase();
        }
      },
      series: [series]
    };
    if (caption) {
      out.title = {
        text: caption.title, subtext: caption.sub, left: 24, bottom: 12, itemGap: 6,
        textStyle: { color: P.ink, fontFamily: P.font, fontSize: 14, fontWeight: 600 },
        subtextStyle: { color: P.muted, fontFamily: P.font, fontSize: 12, lineHeight: 17 }
      };
    }
    return out;
  }

  function esc(text) { return String(text).replace(/[&<>"]/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]; }); }

  function captionText(data) {
    return {
      title: 'Keyword map · thesis library · vocabulary ' + VERSION,
      sub: data.nodes.length + ' concepts shown of ' + TOTAL_CONCEPTS + ' · ' + TOTAL_SOURCES + ' sources · ' + NO_KEYWORDS + ' without keywords\n' +
        data.links.length + ' links of at least ' + state.min + ' sources in common · ' + (state.inferred ? 'declared and inferred keywords' : 'declared keywords only') +
        '\nSize: sources per concept. Line width: sources in common. Colour and shape: theme.'
    };
  }

  /* ---------- Rendering and the rest of the page ---------- */

  function capture() {
    try {
      var data = chart.getModel().getSeriesByIndex(0).getData();
      data.each(function (i) {
        var l = data.getItemLayout(i);
        if (l && isFinite(l[0]) && isFinite(l[1])) state.pos[data.getName(i)] = [l[0], l[1]];
      });
    } catch (err) { /* the chart has no layout yet */ }
  }

  function render() {
    capture();
    chart.setOption(option('live'), { replaceMerge: ['series'] });
    updateText();
    updateDock();
  }

  function updateText() {
    var data = visible();
    els.denom.innerHTML = '<b>' + data.nodes.length + '</b> concepts shown of <b>' + TOTAL_CONCEPTS + '</b> · <b>' + TOTAL_SOURCES + '</b> sources · <b>' + NO_KEYWORDS + '</b> without keywords · <b>' + data.links.length + '</b> links';
    els.shown.textContent = data.nodes.length + ' shown · min. ' + state.min + ' sources';
    els.minVal.textContent = state.min;
    host.parentNode.setAttribute('aria-label', 'Keyword map: ' + data.nodes.length + ' concepts and ' + data.links.length + ' links, at least ' + state.min + ' sources in common. Scroll to zoom, drag to pan, click a concept to select it.');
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
    els.co.textContent = list.length + (list.length === 1 ? ' concept' : ' concepts') + ', at least ' + state.min + ' sources';
    els.coCount.textContent = 'top ' + top.length + ' of ' + list.length;
    els.coList.innerHTML = top.map(function (n) {
      return '<li><a class="wikilink-text" href="#" data-concept="' + esc(n.name) + '">' + esc(n.name) + '</a><span class="bar" aria-hidden="true"><span style="width:' + Math.round(n.w / top[0].w * 100) + '%"></span></span><span class="n">' + n.w + '</span></li>';
    }).join('');
    els.coNote.textContent = 'Sources in common. ' + (state.inferred ? 'Declared and inferred keywords.' : 'Declared keywords only, because inferred keywords are off.');
  }

  function select(name) {
    if (!byName[name]) return;
    state.selected = name;
    render();
  }

  function zoomPct() {
    var z = chart.getOption().series[0].zoom || 1;
    els.pct.textContent = Math.round(z * 100) + '%';
  }

  function zoomBy(factor) {
    chart.dispatchAction({ type: 'graphRoam', seriesIndex: 0, zoom: factor, originX: host.clientWidth / 2, originY: host.clientHeight / 2 });
    zoomPct();
  }

  /* Fit: drop the roam state (zoom and pan) and draw again, so the whole graph is back in view.
     A graphRoam with zoom 1 multiplies the current zoom by 1 and changes nothing. */
  function fit() {
    chart.clear();
    render();
    zoomPct();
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
    requestAnimationFrame(function () { chart.resize(); fit(); });
  }
  maxBtn.addEventListener('click', function () { setMax(!workbench.classList.contains('is-chart-max')); });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && workbench.classList.contains('is-chart-max') && !document.querySelector('[role="menu"]:not([hidden]), .nc:not([hidden])')) setMax(false);
  });

  chart.on('click', function (p) { if (p.dataType === 'node') select(p.name); });
  chart.on('graphRoam', zoomPct);

  els.min.addEventListener('input', function () { state.min = +els.min.value; render(); });
  els.inferred.addEventListener('click', function () {
    var on = els.inferred.getAttribute('aria-checked') !== 'true';
    els.inferred.setAttribute('aria-checked', on ? 'true' : 'false');
    state.inferred = on;
    render();
  });
  els.coList.addEventListener('click', function (ev) {
    var a = ev.target.closest('a[data-concept]');
    if (a) { ev.preventDefault(); select(a.getAttribute('data-concept')); }
  });
  document.getElementById('km-zoom-in').addEventListener('click', function () { zoomBy(1.25); });
  document.getElementById('km-zoom-out').addEventListener('click', function () { zoomBy(0.8); });
  document.getElementById('km-fit').addEventListener('click', fit);
  document.querySelectorAll('.lg-btn[data-theme-i]').forEach(function (b) {
    b.addEventListener('click', function () {
      var i = +b.getAttribute('data-theme-i');
      var off = !state.hidden[i];
      state.hidden[i] = off;
      b.setAttribute('aria-pressed', off ? 'false' : 'true');
      render();
    });
  });

  /* ---------- Export: an SVG made by ECharts' SVG renderer, with the caption and denominators ---------- */

  function exportSvg() {
    capture();
    var extent = { w: host.clientWidth, h: host.clientHeight, caption: 92 };
    var ex = echarts.init(null, null, { renderer: 'svg', ssr: true, width: extent.w, height: extent.h + extent.caption });
    ex.setOption(option('export', extent));
    var svg = ex.renderToSVGString({ useViewBox: true });
    ex.dispose();
    var blob = new Blob([svg], { type: 'image/svg+xml' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'keyword-map-thesis-' + VERSION + '-min' + state.min + '.svg';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  document.getElementById('km-export').addEventListener('click', exportSvg);

  /* ---------- Theme and size ---------- */

  var themeTimer = 0;
  function retheme() {
    window.clearTimeout(themeTimer);
    themeTimer = window.setTimeout(render, 0);
  }
  new MutationObserver(retheme).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', retheme);

  if ('ResizeObserver' in window) new ResizeObserver(function () { chart.resize(); }).observe(host);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { render(); });

  render();
})();

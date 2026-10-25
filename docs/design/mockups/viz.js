/*
 * Gentle Science mockups — the shared visualization helper (window.GSViz).
 *
 * Mockup only. One API over Apache ECharts (ADR-0013 decision 15): every chart in the mockups draws through
 * GSViz.network or GSViz.bars, so they share one look, one theme and one export.
 *
 *   GSViz.network(host, { nodes:[{id,label,size,category}], links:[{a,b,weight}], categories:[{name}],
 *                         selected, labelTop, onSelect, roam, units:{size,weight}, description })
 *   GSViz.bars(host,    { x:[], y:[], highlight, partial, xTitle, yTitle, unit, compact, description })
 *   GSViz.exportSVG(chart, caption)   an SVG string: the chart with the caption lines under it
 *   GSViz.download(svg, filename)     saves that string as a file
 *   GSViz.get(host)                   the handle of a mounted chart: { chart, select(id), update(patch), fit(), relayout(), dispose() }
 *
 * Every colour is read from the page's CSS variables at runtime and re-read when data-theme changes, so nothing
 * is hard-coded here. A classic script (no modules), so pages work from file://. Load ECharts first.
 */
(function () {
  'use strict';

  var root = document.documentElement;
  var handles = [];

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
    var series = [];
    for (var i = 1; i <= 8; i++) series.push(cssVar('--series-' + i));
    return {
      ink: cssVar('--ink'), muted: cssVar('--ink-muted'), faint: cssVar('--ink-faint'),
      surface: cssVar('--surface'), border: cssVar('--border'), borderStrong: cssVar('--border-strong'),
      primary: cssVar('--primary'), shadow: cssVar('--shadow-float'), font: cssVar('--font-sans'), series: series
    };
  }

  function esc(text) { return String(text).replace(/[&<>"]/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]; }); }

  function tooltipBase(P) {
    return {
      trigger: 'item', confine: true, backgroundColor: P.surface, borderColor: P.borderStrong, borderWidth: 1, padding: [6, 10],
      textStyle: { color: P.ink, fontFamily: P.font, fontSize: 12 },
      extraCssText: 'box-shadow:' + P.shadow + ';border-radius:10px;'
    };
  }

  /* ---------- Network: a force graph of round nodes ---------- */

  /* A deterministic start per category: categories sit on a wide ellipse and their nodes spiral outwards, so the
     force layout begins the same way every time. */
  function seed(st, id) {
    var n = st.byId[id];
    var k = Math.max(st.o.categories.length, 1);
    var angle = (n.category / k) * 2 * Math.PI - Math.PI / 2;
    var inCat = st.rank[id];
    var a = inCat * 2.399963;
    var r = 10 + 9 * Math.sqrt(inCat);
    return [Math.cos(angle) * 190 + Math.cos(a) * r * 1.4, Math.sin(angle) * 80 + Math.sin(a) * r];
  }

  /* Symbols keep their pixel size at any fit, so they shrink with the host: a card is not a full view. */
  function symbolSize(st, n) {
    var k = Math.max(0.62, Math.min(1, Math.min(st.host.clientWidth, st.host.clientHeight) / 320));
    return Math.round((9 + Math.sqrt(n.size) * 1.9) * k);
  }
  function labelSize(st, n) { return Math.round((10.5 + Math.sqrt(n.size) * 0.18) * 10) / 10; }

  function neighbours(st) {
    var out = {};
    st.o.links.forEach(function (l) {
      if (l.a === st.selected) out[l.b] = l.weight;
      else if (l.b === st.selected) out[l.a] = l.weight;
    });
    return out;
  }

  function networkOption(st, P, mode) {
    var o = st.o;
    var exporting = mode === 'export';
    if (exporting) P.font = P.font.replace(/"/g, '');
    var near = neighbours(st);
    var hasSel = Object.keys(near).length > 0;
    /* The selected node comes first: ECharts calls the label callback in data order, and the others need to know
       where the selected label sits. */
    var shown = o.nodes.slice().sort(function (a, b) {
      return (b.id === st.selected) - (a.id === st.selected) || b.size - a.size;
    });
    var labelled = {};
    shown.forEach(function (n, i) { if (i < o.labelTop) labelled[n.id] = true; });
    var selIdx = shown[0] && shown[0].id === st.selected ? 0 : -1;
    var selRect = null;
    /* The strongest neighbours of the selection are labelled too; the weaker ones show theirs on hover. */
    var closest = {};
    Object.keys(near).sort(function (a, b) { return near[b] - near[a]; }).slice(0, o.labelTop).forEach(function (id) { closest[id] = true; });

    /* Labels point away from the selection, so a neighbour's label never lands on the selected one's. */
    var sel = st.pos[st.selected];
    var above = 0;
    Object.keys(near).forEach(function (id) { if (sel && st.pos[id] && st.pos[id][1] < sel[1]) above++; });
    var selSide = above > Object.keys(near).length - above ? 'bottom' : 'top';

    var nodes = shown.map(function (n) {
      var hue = P.series[n.category % P.series.length];
      var isSel = n.id === st.selected;
      var isNear = near[n.id] !== undefined;
      var dim = hasSel && !isSel && !isNear;
      var p = st.pos[n.id] || seed(st, n.id);
      var text = n.label;
      return {
        id: n.id, name: n.id, value: n.size, category: n.category, x: p[0], y: p[1],
        symbol: 'circle', symbolSize: symbolSize(st, n) + (isSel ? 4 : 0),
        itemStyle: {
          color: alpha(hue, dim ? 0.28 : 0.92), borderColor: isSel ? P.ink : P.surface, borderWidth: isSel ? 2.5 : 1.2,
          shadowBlur: isSel ? 10 : 0, shadowColor: alpha(hue, 0.6)
        },
        label: {
          show: exporting || isSel || !!closest[n.id] || (!dim && !!labelled[n.id]), position: isSel ? selSide : (sel && p[1] < sel[1] ? 'top' : 'bottom'), distance: isSel ? 8 : 3,
          formatter: function () { return text; },
          color: dim ? P.faint : P.ink, fontWeight: isSel ? 700 : (isNear ? 500 : 400),
          fontSize: isSel ? labelSize(st, n) + 1.5 : labelSize(st, n), fontFamily: P.font,
          textBorderColor: P.surface, textBorderWidth: 3
        },
        emphasis: { label: { show: true } }
      };
    });

    var links = o.links.map(function (l) {
      var incident = l.a === st.selected || l.b === st.selected;
      var hue = P.series[st.byId[l.a].category % P.series.length];
      return {
        source: l.a, target: l.b, value: l.weight,
        lineStyle: {
          width: Math.round((0.6 + Math.sqrt(l.weight) * (incident ? 0.9 : 0.55)) * 10) / 10,
          color: incident ? hue : alpha(hue, hasSel ? 0.14 : 0.38),
          opacity: incident ? 0.75 : 1, curveness: 0.22
        }
      };
    });

    var series = {
      type: 'graph', layout: exporting || st.laidOut ? 'none' : 'force', roam: exporting ? false : o.roam, draggable: !exporting, focusNodeAdjacency: false,
      data: nodes, links: links,
      categories: o.categories.map(function (c, i) {
        return { name: c.name, symbol: 'circle', itemStyle: { color: P.series[i % P.series.length], borderColor: P.surface } };
      }),
      /* Heavier nodes push harder; the more two references are co-cited, the shorter the line between them. */
      force: { repulsion: [160, 360], gravity: 0.05, edgeLength: [40, 130], friction: 0.15, layoutAnimation: false },
      /* Symbols keep their pixel size at any fit, so node size reads as the count. */
      nodeScaleRatio: 0,
      scaleLimit: { min: 0.4, max: 5 },
      edgeSymbol: ['none', 'none'],
      /* ECharts ranks labels by node area and would drop the selected one behind a larger neighbour. */
      labelLayout: function (p) {
        if (p.dataIndex === selIdx) { selRect = p.labelRect; return { hideOverlap: false }; }
        /* A label that would land on the selected one steps aside; ECharts hides it if it then hits another. */
        var r = p.labelRect;
        if (selRect && r.x < selRect.x + selRect.width && r.x + r.width > selRect.x && r.y < selRect.y + selRect.height && r.y + r.height > selRect.y) {
          var right = r.x + r.width / 2 > selRect.x + selRect.width / 2;
          return { hideOverlap: true, dx: right ? selRect.x + selRect.width - r.x + 3 : selRect.x - (r.x + r.width) - 3 };
        }
        return { hideOverlap: true };
      },
      emphasis: { focus: 'adjacency', scale: 1.15, lineStyle: { opacity: 0.9 }, label: { fontWeight: 600 } },
      lineStyle: { curveness: 0.06 },
      /* Only a position, never both a width and a height or all four edges: ECharts then keeps the graph's aspect
         ratio and scales x and y alike. Fixing all four edges stretched the graph and squashed every circle. */
      left: 'center', top: 'middle',
      /* Room around the graph for labels, which the fit does not count; zoom keeps the aspect ratio. */
      zoom: exporting ? 0.9 : 0.8
    };

    var labelOf = {};
    o.nodes.forEach(function (n) { labelOf[n.id] = n.label; });
    var out = base(P, exporting, o);
    out.tooltip.formatter = function (p) {
      if (p.dataType === 'edge') {
        return esc(labelOf[p.data.source]) + ' and ' + esc(labelOf[p.data.target]) + '<br/><b>' + p.data.value + '</b> ' + esc(o.units.weight);
      }
      var n = st.byId[p.name];
      return '<b>' + esc(n.label) + '</b><br/>' + n.size + ' ' + esc(o.units.size) + ' · ' + esc((o.categories[n.category] || {}).name || '');
    };
    out.series = [series];
    return out;
  }

  function base(P, exporting, o) {
    var out = {
      animation: !exporting, animationDuration: 280, animationDurationUpdate: 180,
      backgroundColor: exporting ? P.surface : 'transparent',
      textStyle: { fontFamily: P.font },
      aria: { enabled: true },
      tooltip: tooltipBase(P)
    };
    if (o.description) out.aria.label = { description: o.description };
    return out;
  }

  function network(host, opts) {
    var o = {
      nodes: opts.nodes || [], links: opts.links || [], categories: opts.categories || [{ name: '' }],
      labelTop: opts.labelTop === undefined ? 8 : opts.labelTop, onSelect: opts.onSelect || null, roam: !!opts.roam,
      units: opts.units || { size: 'items', weight: 'times linked' }, description: opts.description || ''
    };
    var st = { o: o, host: host, selected: opts.selected, pos: {}, byId: {}, rank: {}, laidOut: false };
    var count = {};
    o.nodes.forEach(function (n) {
      st.byId[n.id] = n;
      st.rank[n.id] = count[n.category] = (count[n.category] === undefined ? 0 : count[n.category] + 1);
    });

    var h = mount(host, st, function (P, mode) { return networkOption(st, P, mode); });
    h.capture = function () {
      try {
        var data = h.chart.getModel().getSeriesByIndex(0).getData();
        data.each(function (i) {
          var l = data.getItemLayout(i);
          if (l && isFinite(l[0]) && isFinite(l[1])) st.pos[data.getName(i)] = [l[0], l[1]];
        });
      } catch (err) { /* the chart has no layout yet */ }
    };
    /* A force layout is as tall as it is wide, which leaves a wide card half empty. It runs once; its result is
       stretched to the host's proportions and kept, so selecting a node never reshuffles the graph. */
    function stretch() {
      var ids = Object.keys(st.pos);
      if (!ids.length) return;
      var xs = ids.map(function (id) { return st.pos[id][0]; });
      var ys = ids.map(function (id) { return st.pos[id][1]; });
      var w = Math.max.apply(null, xs) - Math.min.apply(null, xs) || 1;
      var h2 = Math.max.apply(null, ys) - Math.min.apply(null, ys) || 1;
      var target = Math.min(2.2, host.clientWidth / Math.max(host.clientHeight, 1));
      var sx = Math.max(1, target * h2 / w);
      var sy = Math.max(1, w / (target * h2));
      ids.forEach(function (id) { st.pos[id] = [st.pos[id][0] * sx, st.pos[id][1] * sy]; });
    }
    h.beforeRender = function () {
      if (st.laidOut) { h.capture(); return; }
      h.chart.setOption(networkOption(st, palette(), 'live'), { replaceMerge: ['series'] });
      h.capture();
      stretch();
      st.laidOut = true;
    };
    /* A new host shape (expand, collapse) gets a new layout; selection and options are kept. */
    h.relayout = function () {
      st.pos = {};
      st.laidOut = false;
      h.fit();
    };
    h.select = function (id) {
      if (!st.byId[id]) return;
      st.selected = id;
      h.render();
      if (o.onSelect) o.onSelect(id);
    };
    h.chart.on('click', function (p) { if (p.dataType === 'node') h.select(p.name); });
    h.render();
    return h;
  }

  /* ---------- Bars: neutral columns, one highlighted ---------- */

  function barsOption(st, P, mode, width) {
    var o = st.o;
    var exporting = mode === 'export';
    if (exporting) P.font = P.font.replace(/"/g, '');
    var compact = !exporting && (o.compact !== undefined ? o.compact : width < 480);
    var fs = compact ? 10.5 : 12;
    var hl = o.highlight === undefined ? null : String(o.highlight);
    var part = o.partial === undefined ? null : String(o.partial);
    var neutral = mix(P.muted, P.surface, 0.55);
    var radius = compact ? [2, 2, 0, 0] : [3, 3, 0, 0];

    var data = o.y.map(function (v, i) {
      var x = String(o.x[i]);
      var on = x === hl;
      var item = {
        value: v,
        itemStyle: { color: on ? P.primary : neutral, borderRadius: radius },
        label: { color: on ? P.primary : P.muted, fontWeight: on ? 600 : 400 }
      };
      if (x === part && !on) {
        item.itemStyle = { color: P.surface, borderColor: P.muted, borderWidth: 1.5, borderType: 'dashed', borderRadius: radius };
      }
      return item;
    });

    var maxLen = 1;
    o.y.forEach(function (v) { maxLen = Math.max(maxLen, String(v).length); });
    var out = base(P, exporting, o);
    out.grid = { left: o.yTitle ? 24 : 4, right: 8, top: 22, bottom: o.xTitle ? 24 : 4, containLabel: true };
    out.xAxis = {
      type: 'category', data: o.x.map(String), boundaryGap: true,
      axisTick: { show: false }, axisLine: { lineStyle: { color: P.borderStrong } },
      axisLabel: {
        color: P.muted, fontSize: fs, fontFamily: P.font, margin: 8, interval: function (i, v) { return !compact || i % 2 === 0 || v === hl; },
        formatter: function (v) { var t = v + (v === part ? '*' : ''); return v === hl ? '{hl|' + t + '}' : t; },
        rich: { hl: { color: P.primary, fontWeight: 600, fontSize: fs, fontFamily: P.font } }
      },
      name: o.xTitle || '', nameLocation: 'middle', nameGap: 32,
      nameTextStyle: { color: P.ink, fontSize: 12, fontWeight: 500, fontFamily: P.font }
    };
    out.yAxis = {
      type: 'value', minInterval: 1, splitNumber: compact ? 2 : 5,
      axisLine: { show: false }, axisTick: { show: false },
      splitLine: { lineStyle: { color: P.border } },
      axisLabel: { color: P.muted, fontSize: fs, fontFamily: P.font, margin: 8 },
      name: o.yTitle || '', nameLocation: 'middle', nameGap: maxLen * 7 + 18,
      nameTextStyle: { color: P.ink, fontSize: 12, fontWeight: 500, fontFamily: P.font }
    };
    out.tooltip.formatter = function (p) {
      return '<b>' + esc(p.name) + '</b>: ' + p.value + ' ' + esc(o.unit) + (String(p.name) === part ? ' (partial year)' : '');
    };
    out.series = [{
      type: 'bar', data: data, barMaxWidth: compact ? 16 : 30, barCategoryGap: '30%',
      label: { show: true, position: 'top', fontSize: fs, fontFamily: P.font, distance: 4 },
      emphasis: { itemStyle: { opacity: 0.8 } }
    }];
    return out;
  }

  function bars(host, opts) {
    var o = {
      x: opts.x || [], y: opts.y || [], highlight: opts.highlight, partial: opts.partial, xTitle: opts.xTitle, yTitle: opts.yTitle,
      unit: opts.unit || 'records', compact: opts.compact, description: opts.description || ''
    };
    var st = { o: o };
    var h = mount(host, st, function (P, mode, width) { return barsOption(st, P, mode, width); });
    h.select = function (x) { o.highlight = x; h.render(); };
    h.render();
    return h;
  }

  /* ---------- Mounting: one chart per host, themed, resized, rendered on demand ---------- */

  function mount(host, st, build) {
    if (!window.echarts) { host.textContent = 'The chart library did not load.'; throw new Error('GSViz: ECharts is not loaded'); }
    var h = { host: host, st: st, build: build, chart: echarts.init(host, null, { renderer: 'canvas' }) };
    h.render = function () {
      if (h.beforeRender) h.beforeRender();
      h.chart.setOption(build(palette(), 'live', host.clientWidth), { replaceMerge: ['series'] });
    };
    h.update = function (patch) {
      Object.keys(patch).forEach(function (k) { st.o[k] = patch[k]; });
      h.render();
    };
    /* Fit: drop the roam state (zoom and pan) and draw again. A graphRoam with zoom 1 multiplies the current zoom
       by 1 and changes nothing, so the chart is cleared instead. */
    h.fit = function () {
      h.chart.clear();
      h.render();
    };
    h.dispose = function () {
      h.chart.dispose();
      handles.splice(handles.indexOf(h), 1);
    };
    handles.push(h);
    host.__gsviz = h;

    /* The bars choose their density from the width, so they redraw when the width crosses the threshold. */
    var last = host.clientWidth < 480;
    if ('ResizeObserver' in window) {
      new ResizeObserver(function () {
        h.chart.resize();
        var narrow = host.clientWidth < 480;
        if (narrow !== last) { last = narrow; if (st.o.compact === undefined && !h.capture) h.render(); }
      }).observe(host);
    }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (!h.chart.isDisposed()) h.render(); });
    return h;
  }

  function handleOf(target) {
    if (target && target.chart && target.build) return target;
    for (var i = 0; i < handles.length; i++) if (handles[i].chart === target) return handles[i];
    if (target && target.nodeType === 1 && target.__gsviz) return target.__gsviz;
    throw new Error('GSViz: not a chart made by GSViz');
  }

  /* One observer for the whole page: every chart re-reads its colours when the theme changes. */
  var themeTimer = 0;
  function retheme() {
    window.clearTimeout(themeTimer);
    themeTimer = window.setTimeout(function () {
      handles.slice().forEach(function (h) { if (h.host.isConnected && !h.chart.isDisposed()) h.render(); });
    }, 0);
  }
  new MutationObserver(retheme).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', retheme);

  /* ---------- Export: an SVG made by ECharts' SVG renderer, with the caption written under the chart ---------- */

  function wrap(text, font, maxWidth) {
    pctx.font = font;
    var out = [];
    String(text).split('\n').forEach(function (para) {
      var line = '';
      para.split(' ').forEach(function (word) {
        var next = line ? line + ' ' + word : word;
        if (line && pctx.measureText(next).width > maxWidth) { out.push(line); line = word; }
        else line = next;
      });
      out.push(line);
    });
    return out;
  }

  /* caption: a string or an array of lines; the first is the title, the rest carry the denominator and the legend.
     An empty caption exports the bare chart. */
  function exportSVG(target, caption) {
    var h = handleOf(target);
    if (h.capture) h.capture();
    var P = palette();
    var W = Math.max(h.host.clientWidth, 720);
    var H = W === h.host.clientWidth ? h.host.clientHeight : Math.round(W * 0.56);
    var ex = echarts.init(null, null, { renderer: 'svg', ssr: true, width: W, height: H });
    ex.setOption(h.build(P, 'export', W));
    var inner = ex.renderToSVGString({ useViewBox: true });
    ex.dispose();

    var lines = caption === undefined || caption === null || caption === '' ? [] : [].concat(caption);
    var font = P.font.replace(/"/g, '');
    var pad = 24;
    var rows = [];
    lines.forEach(function (text, i) {
      var f = i === 0 ? '600 14px ' + font : '400 12px ' + font;
      wrap(text, f, W - pad * 2).forEach(function (row) { rows.push({ text: row, title: i === 0 }); });
    });
    var y = H + 8;
    var body = rows.map(function (r) {
      y += r.title ? 22 : 17;
      return '<text x="' + pad + '" y="' + (y - 5) + '" fill="' + esc(r.title ? P.ink : P.muted) + '" font-size="' + (r.title ? 14 : 12) + '"' + (r.title ? ' font-weight="600"' : '') + '>' + esc(r.text) + '</text>';
    }).join('');
    var total = rows.length ? y + 12 : H;
    var title = lines.length ? String(lines[0]) : 'Chart';

    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + total + '" viewBox="0 0 ' + W + ' ' + total + '" role="img" aria-label="' + esc(title) + '" font-family="' + esc(font) + '">' +
      '<title>' + esc(title) + '</title>' +
      '<rect width="' + W + '" height="' + total + '" fill="' + esc(P.surface) + '"/>' +
      inner.replace(/^<\?xml[^>]*>\s*/, '') +
      (rows.length ? '<line x1="' + pad + '" x2="' + (W - pad) + '" y1="' + (H + 2) + '" y2="' + (H + 2) + '" stroke="' + esc(P.border) + '"/>' : '') +
      body + '</svg>';
  }

  function download(svg, filename) {
    var url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  window.GSViz = {
    network: network, bars: bars, exportSVG: exportSVG, download: download,
    get: function (host) { return host.__gsviz || null; }
  };
})();

/*
 * Kinquiria mockups — GraphView, the one component that draws every data graph (ADR-0013 decision 15).
 *
 * Mockup only. A view (vocabulary-map.js, notes-graph.js) gives it data and callbacks; it owns the engine
 * (Cytoscape.js with the fcose layout), the look read from the page's CSS variables and read again on a
 * theme change, the node and edge grammar, selection and labelling, zoom, and the exports.
 * Nodes are points (circles sized by a value) or read-only cards (an SVG card drawn from one template).
 * Cytoscape draws on a canvas, so labels are not selectable text; the pages keep their figure label.
 *
 *   var gv = GraphView.create(host, config);
 *   config.labelEvents: true makes a node's label as clickable as the node (pointer cursor too); the notes graph leaves it off.
 *   gv.setData({ nodes, edges, groups });     nodes: { id, label, value, group, pos, card, tip }
 *                                             edges: { source, target, weight, kind, inferred, tip }
 *   gv.select(id)  gv.setLook('points'|'cards')  gv.fit()  gv.zoomBy(f)  gv.resize()  gv.exportSvg(caption)  gv.exportPng()
 */
(function () {
  'use strict';
  var root = document.documentElement;
  var CARD_W = 240, CARD_H = 84;

  /* ---------- Colours: read from the page's variables, never written here ---------- */
  var probe = document.createElement('canvas');
  probe.width = probe.height = 1;
  var pctx = probe.getContext('2d', { willReadFrequently: true });
  function cssVar(name) { return getComputedStyle(root).getPropertyValue(name).trim(); }
  function parse(css) {
    pctx.clearRect(0, 0, 1, 1); pctx.fillStyle = css; pctx.fillRect(0, 0, 1, 1);
    var d = pctx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  }
  function alpha(css, a) { var c = parse(css); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function palette(plainFont) {
    var font = cssVar('--font-sans');
    return {
      ink: cssVar('--ink'), muted: cssVar('--ink-muted'), faint: cssVar('--ink-faint'), surface: cssVar('--surface'),
      sunken: cssVar('--sunken'), border: cssVar('--border'), borderStrong: cssVar('--border-strong'), primary: cssVar('--primary'),
      agent: cssVar('--agent'), shadow: cssVar('--shadow-float'), font: plainFont ? font.replace(/"/g, '') : font,
      series: [1, 2, 3, 4, 5, 6, 7, 8].map(function (i) { return cssVar('--series-' + i); })
    };
  }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  /* ---------- The card template: the same card for every graph that shows notes ---------- */
  function textWidth(text, font) { pctx.font = font; return pctx.measureText(text).width; }
  function cardSvg(card, hue, P) {
    var f = P.font.replace(/"/g, '');
    var title = card.title.length > 30 ? card.title.slice(0, 29) + '…' : card.title;
    var x = 14, chips = '';
    (card.tags || []).slice(0, 3).forEach(function (t) {
      var txt = t.kind === 'free' && t.text.charAt(0) !== '#' ? '#' + t.text : t.text;
      var w = Math.ceil(textWidth(txt, '10px ' + f)) + (t.kind === 'vocabulary' || t.kind === 'proposed' ? 22 : 14);
      if (x + w > CARD_W - 8) return;
      var stroke = t.kind === 'proposed' ? P.agent : P.borderStrong;
      var fill = t.kind === 'vocabulary' ? P.sunken : t.kind === 'proposed' ? alpha(P.agent, 0.12) : 'none';
      var tx = x + (t.kind === 'vocabulary' || t.kind === 'proposed' ? 16 : 7);
      chips += '<rect x="' + x + '" y="52" width="' + w + '" height="17" rx="8.5" fill="' + fill + '" stroke="' + stroke + '"' + (t.kind === 'proposed' ? ' stroke-dasharray="3 2"' : '') + '/>' +
        (t.kind === 'vocabulary' || t.kind === 'proposed' ? '<circle cx="' + (x + 9) + '" cy="60.5" r="2.4" fill="' + (t.kind === 'proposed' ? P.agent : P.muted) + '"/>' : '') +
        '<text x="' + tx + '" y="64" font-size="10" font-family="' + esc(f) + '" fill="' + (t.kind === 'unresolved' ? P.faint : t.kind === 'proposed' ? P.agent : P.muted) + '"' + (t.kind === 'unresolved' ? ' text-decoration="line-through"' : '') + '>' + esc(txt) + '</text>';
      x += w + 5;
    });
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + CARD_W + '" height="' + CARD_H + '">' +
      '<rect x="1" y="1" width="' + (CARD_W - 2) + '" height="' + (CARD_H - 2) + '" rx="9" fill="' + P.surface + '" stroke="' + P.borderStrong + '"/>' +
      '<rect x="1" y="1" width="6" height="' + (CARD_H - 2) + '" rx="3" fill="' + hue + '"/>' +
      '<text x="16" y="24" font-size="12.5" font-weight="600" font-family="' + esc(f) + '" fill="' + P.ink + '">' + esc(title) + '</text>' +
      '<text x="16" y="40" font-size="10.5" font-family="' + esc(f) + '" fill="' + P.muted + '">' + esc(card.origin || '') + '</text>' + chips + '</svg>';
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
  }

  function create(host, cfg) {
    cfg = cfg || {};
    var vp0Saved = null;
    var state = { look: cfg.look || 'points', tag: null, selected: null, hidden: {}, pos: {}, nodes: [], edges: [], groups: [], baseZoom: 1 };
    var cy = cytoscape({
      container: host, elements: [], boxSelectionEnabled: false, autoungrabify: false,
      minZoom: 0.05, maxZoom: 8, pixelRatio: 'auto'
    });
    /* Cards are real HTML laid over the canvas and moved with the graph: crisp text, buttons that work, the page's own tag styles. */
    var layer = document.createElement('div'), cardEls = {}, raf = 0, drag = null;
    layer.className = 'gv-cards'; layer.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;display:none;';
    host.appendChild(layer);
    var tip = document.createElement('div');
    tip.setAttribute('role', 'tooltip');
    tip.style.cssText = 'position:fixed;z-index:60;pointer-events:none;display:none;max-width:280px;padding:6px 10px;border-radius:10px;font-size:12px;line-height:1.4;';
    document.body.appendChild(tip);

    function sizeOf(n) { var s = cfg.sizing || { base: 8, k: 4.2 }; return Math.round(s.base + Math.sqrt(n.value || 0) * s.k); }
    function fontOf(n) { var s = cfg.labelSizing || { base: 10.5, k: 0.55 }; return Math.round((s.base + Math.sqrt(n.value || 0) * s.k) * 10) / 10; }
    function hueOf(P, g) { return P.series[g % P.series.length]; }

    /* ---------- Style sheet ---------- */
    function styleSheet(P) {
      var rules = [
        { selector: 'node:childless', style: {
          shape: 'ellipse', width: 'data(size)', height: 'data(size)', 'background-opacity': 0.92, 'border-width': 1.2, 'border-color': P.surface,
          label: 'data(label)', 'font-family': P.font, 'font-size': 'data(fs)', color: P.ink, 'text-outline-color': P.surface, 'text-outline-width': 3,
          'text-valign': 'center', 'text-halign': 'right', 'text-margin-x': 5, 'text-opacity': 0, 'overlay-opacity': 0, 'z-index': 10,
          'transition-property': 'background-opacity opacity text-opacity border-width width height', 'transition-duration': '240ms', 'transition-timing-function': 'ease-out' } },
        /* Option labelEvents: a click or hover on a node's label counts as one on the node (off by default; the notes graph keeps it off). */
        { selector: 'node:childless.labelled, node:childless.near, node:childless.hover', style: { 'text-opacity': 1 } },
        { selector: 'node.near', style: { 'font-weight': 500 } },
        { selector: 'node.dim', style: { 'background-opacity': 0.28, color: P.muted } },
        { selector: 'node.sel', style: { width: 'data(sizeSel)', height: 'data(sizeSel)', 'border-width': 2.5, 'border-color': P.ink, 'text-opacity': 1,
          'font-weight': 700, 'font-size': 'data(fsSel)', 'text-valign': 'top', 'text-halign': 'center', 'text-margin-x': 0, 'text-margin-y': -9, 'z-index': 20 } },
        { selector: 'node.card', style: { shape: 'round-rectangle', width: CARD_W, height: CARD_H, 'background-opacity': 0, 'border-width': 0, label: '', 'text-opacity': 0 } },
        { selector: 'node.card.sel', style: { width: CARD_W, height: CARD_H, 'border-width': 0 } },
        { selector: 'node:parent', style: { shape: 'round-rectangle', 'background-opacity': 0.08, 'border-width': 1, 'border-opacity': 0.35, label: 'data(label)',
          'text-valign': 'top', 'text-halign': 'center', 'text-margin-y': -4, 'text-opacity': 1, color: P.muted, 'font-size': 13, padding: 22, 'z-index': 1,
          'text-outline-width': 0 } },
        { selector: 'edge', style: { width: 'data(w)', 'curve-style': 'unbundled-bezier', 'control-point-distances': 'data(cpd)', 'control-point-weights': 0.5,
          'line-opacity': 0.35, 'target-arrow-shape': 'none', 'overlay-opacity': 0, 'z-index': 5,
          'transition-property': 'line-opacity width', 'transition-duration': '240ms', 'transition-timing-function': 'ease-out' } },
        { selector: 'edge[kind = "vocabulary"], edge[?inferred]', style: { 'line-style': 'dashed', 'line-dash-pattern': [6, 5] } },
        { selector: 'edge[kind = "free"]', style: { 'line-style': 'dotted', 'line-cap': 'round' } },
        { selector: 'edge.faded', style: { 'line-opacity': 0.12 } },
        { selector: 'edge.inc', style: { 'line-opacity': 0.75, width: 'data(wInc)' } }
      ];
      if (cfg.labelEvents) rules.push({ selector: 'node:childless', style: { 'text-events': 'yes' } });
      /* Group -1 is "no group": a neutral grey, the same as the page's legend swatch (only a page that uses it gets it). */
      rules.push({ selector: 'node[group = -1]', style: { 'background-color': P.muted } });
      rules.push({ selector: 'edge[group = -1]', style: { 'line-color': P.faint } });
      for (var i = 0; i < P.series.length; i++) {
        rules.push({ selector: 'node[group = ' + i + ']', style: { 'background-color': P.series[i] } });
        rules.push({ selector: 'node:parent[group = ' + i + ']', style: { 'background-color': P.series[i], 'border-color': P.series[i] } });
        rules.push({ selector: 'edge[group = ' + i + ']', style: { 'line-color': P.series[i] } });
      }
      return rules;
    }

    function visible() {
      var nodes = state.nodes.filter(function (n) { return !state.hidden[n.group]; });
      var ids = {}; nodes.forEach(function (n) { ids[n.id] = true; });
      return { nodes: nodes, edges: state.edges.filter(function (e) { return ids[e.source] && ids[e.target]; }) };
    }

    function build(relayout) {
      vp0Saved = { zoom: cy.zoom(), pan: { x: cy.pan('x'), y: cy.pan('y') } };
      var from = {}; cy.nodes(':childless').forEach(function (n) { from[n.id()] = [n.position('x'), n.position('y')]; });
      var P = palette(), data = visible(), els = [], cards = state.look === 'cards';
      if (cfg.containers) {
        var used = {}; data.nodes.forEach(function (n) { used[n.group] = (used[n.group] || 0) + 1; });
        Object.keys(used).forEach(function (g) { els.push({ group: 'nodes', data: { id: 'grp:' + g, label: state.groups[g] + ' · ' + used[g], group: +g } }); });
      }
      data.nodes.forEach(function (n) {
        var p = state.pos[n.id] || n.pos || [0, 0], s = sizeOf(n), f = fontOf(n);
        var d = { id: n.id, label: n.label, group: n.group, size: s, sizeSel: s + 4, fs: f, fsSel: f + 2 };
        if (cfg.containers) d.parent = 'grp:' + n.group;
        if (cards && n.card) d.img = cardSvg(n.card, hueOf(P, n.group), P);
        els.push({ group: 'nodes', data: d, position: { x: p[0], y: p[1] }, classes: cards ? 'card' : '' });
      });
      var gi = {}; data.nodes.forEach(function (n) { gi[n.id] = n.group; });
      data.edges.forEach(function (e, i) {
        var w = e.kind === 'anchor' ? 4 : e.weight ? Math.round((0.6 + Math.sqrt(e.weight) * 0.55) * 10) / 10 : 1.5;
        els.push({ group: 'edges', data: { id: 'e' + i, source: e.source, target: e.target, kind: e.kind || 'plain', inferred: !!e.inferred, group: gi[e.source],
          w: w, wInc: e.kind === 'anchor' ? 5 : e.weight ? Math.round((0.6 + Math.sqrt(e.weight) * 0.9) * 10) / 10 : 2, cpd: 0, tip: e.tip || '' } });
      });
      cy.batch(function () { cy.elements().remove(); cy.add(els); cy.style().fromJson(styleSheet(P)).update(); });
      cardsBuild(data.nodes, P);
      if (relayout !== false) layout(from);
      curves(); classes(); cardsSync();
    }

    function layout(from) {
      var cards = state.look === 'cards';
      cy.layout({ name: 'fcose', quality: 'default', randomize: false, animate: false, fit: false, packComponents: false, nodeDimensionsIncludeLabels: false,
        nodeRepulsion: function () { return cards ? 14000 : (cfg.repulsion || 5200); },
        idealEdgeLength: function () { return cards ? 320 : (cfg.edgeLength || 95); }, nodeSeparation: cards ? 120 : 60, gravity: cfg.gravity || 0.25, gravityRangeCompound: 1.5, gravityCompound: 1.0, gravityRange: 3.8 }).run();
      /* Spread the laid-out points so the graph fills the box at zoom 1: sizes and fonts then keep their pixel size,
         as symbols did before, and the number of connections or sources stays readable at any fit. */
      var pts = cy.nodes(':childless'), deg = {};
      cy.edges().forEach(function (e) { deg[e.source().id()] = true; deg[e.target().id()] = true; });
      var linked = pts.filter(function (n) { return deg[n.id()]; }), alone = pts.filter(function (n) {
        if (deg[n.id()]) return false;
        /* In a container, only a group made wholly of unconnected notes moves; a lone note inside a connected group stays in it. */
        return !cfg.containers || n.parent().children().every(function (c) { return !deg[c.id()]; });
      });
      /* Notes with no connection sit in a row just below the connected ones, not far off at the frame's edge. */
      if (alone.length && linked.length) {
        var mb = linked.boundingBox({ includeLabels: false });
        alone.forEach(function (n, i) { n.position({ x: mb.x1 + mb.w * (i + 1) / (alone.length + 1), y: mb.y2 + (cards ? 260 : 110) }); });
      }
      var b = pts.boundingBox({ includeLabels: false }), pad = 90 + (cards ? CARD_W : 40);
      var sx = (host.clientWidth - pad) / Math.max(1, b.w - (cards ? CARD_W : 40)), sy = (host.clientHeight - pad) / Math.max(1, b.h - (cards ? CARD_H : 40));
      var k = Math.max(cards ? 1 : 0.5, Math.min(4, sx, sy)), cx = (b.x1 + b.x2) / 2, cyy = (b.y1 + b.y2) / 2;
      cy.batch(function () { pts.forEach(function (n) { n.position({ x: (n.position('x') - cx) * k, y: (n.position('y') - cyy) * k }); }); });
      pts.forEach(function (n) { state.pos[n.id()] = [n.position('x'), n.position('y')]; });
      fit();
      move(from);
    }

    /* Motion: nodes glide from where they were (or bloom out of the centre on the first draw) to their new places while the
       view follows; new nodes fade in; a change of selection or filter eases through style transitions. Skipped when the
       person asks the system for reduced motion. */
    var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
    function move(from) {
      if (cfg.animate === false || (still && still.matches)) { curves(); return; }
      var ms = cfg.duration || 650, ease = 'ease-in-out-cubic', vp1 = { zoom: cy.zoom(), pan: { x: cy.pan('x'), y: cy.pan('y') } };
      var centre = { x: 0, y: 0 }, n0 = 0;
      Object.keys(from || {}).forEach(function (k) { centre.x += from[k][0]; centre.y += from[k][1]; n0++; });
      if (n0) { centre.x /= n0; centre.y /= n0; }
      var vp0 = n0 ? vp0Saved : { zoom: vp1.zoom * 0.6, pan: { x: vp1.pan.x + host.clientWidth * 0.2, y: vp1.pan.y + host.clientHeight * 0.2 } };
      cy.batch(function () {
        cy.nodes(':childless').forEach(function (n) {
          var f = from && from[n.id()];
          n.data('toX', n.position('x')); n.data('toY', n.position('y'));
          n.position(f ? { x: f[0], y: f[1] } : centre);
          if (!f && n0) { n.style('opacity', 0); n.animate({ style: { opacity: 1 } }, { duration: ms, easing: ease }); }
        });
      });
      cy.nodes(':childless').forEach(function (n) { n.animate({ position: { x: n.data('toX'), y: n.data('toY') } }, { duration: ms, easing: ease }); });
      cy.zoom(vp0.zoom); cy.pan(vp0.pan);
      cy.animate({ zoom: vp1.zoom, pan: vp1.pan }, { duration: ms, easing: ease });
      var t0 = Date.now(), tick = window.setInterval(function () { curves(); if (Date.now() - t0 > ms + 60) window.clearInterval(tick); }, 40);
    }

    /* Parallel edges between two nodes fan out; a single edge bends a little when the view asks for curves. */
    function curves() {
      var pairs = {};
      cy.edges().forEach(function (e) { var k = [e.source().id(), e.target().id()].sort().join('|'); (pairs[k] = pairs[k] || []).push(e); });
      Object.keys(pairs).forEach(function (k) {
        var list = pairs[k], n = list.length;
        list.forEach(function (e, i) {
          var len = Math.max(1, Math.hypot(e.source().position('x') - e.target().position('x'), e.source().position('y') - e.target().position('y')));
          var off = n > 1 ? (i - (n - 1) / 2) * 0.22 : (cfg.curve ? 0.1 : 0);
          var flip = e.source().id() < e.target().id() ? 1 : -1;
          e.data('cpd', off * len * flip);
        });
      });
    }

    function classes() {
      var data = visible(), near = {}, hasNear = false, i, byId = {};
      data.nodes.forEach(function (n) { byId[n.id] = n; });
      data.edges.forEach(function (e) {
        if (e.source === state.selected) { near[e.target] = true; hasNear = true; }
        if (e.target === state.selected) { near[e.source] = true; hasNear = true; }
      });
      var top = {}; data.nodes.slice().sort(function (a, b) { return (b.value || 0) - (a.value || 0); }).slice(0, cfg.labelled || 12).forEach(function (n) { top[n.id] = true; });
      cy.batch(function () {
        cy.nodes().forEach(function (n) {
          if (n.isParent()) return;
          var id = n.id(), isSel = id === state.selected;
          n.toggleClass('sel', isSel); n.toggleClass('near', !!near[id]);
          var node = byId[id], has = !state.tag || (node && node.card && node.card.tags.some(function (t) { return t.text === state.tag; }));
          n.toggleClass('dim', state.tag ? !has : hasNear && !isSel && !near[id]);
          n.toggleClass('labelled', !!top[id] && state.look !== 'cards');
        });
        cy.edges().forEach(function (e) {
          var inc = e.source().id() === state.selected || e.target().id() === state.selected;
          e.toggleClass('inc', inc); e.toggleClass('faded', hasNear && !inc);
        });
      });
    }

    function zoomPct() {
      if (cfg.onZoom) cfg.onZoom(Math.round(cy.zoom() / state.baseZoom * 100));
    }
    function fit() {
      cy.fit(cy.elements(), 36);
      state.baseZoom = cy.zoom() || 1;
      cy.minZoom(state.baseZoom * 0.4); cy.maxZoom(state.baseZoom * 6);
      zoomPct();
    }

    function chip(t) {
      var text = esc(t.text), cls = t.kind === 'vocabulary' ? 'tag tag-solid' : t.kind === 'proposed' ? 'tag tag-proposed' : t.kind === 'unresolved' ? 'tag tag-unresolved' : 'tag';
      var icon = t.kind === 'vocabulary' ? '<svg class="i" aria-hidden="true"><use href="#i-tag"/></svg>' : t.kind === 'proposed' ? '<svg class="i" aria-hidden="true"><use href="#i-sparkle"/></svg>' : '';
      return '<button type="button" class="' + cls + '" data-tag="' + text + '" aria-pressed="false">' + icon + (t.kind === 'free' && text.charAt(0) !== '#' ? '#' : '') + text + '</button>';
    }
    function cardsBuild(nodes, P) {
      layer.innerHTML = ''; cardEls = {};
      if (state.look !== 'cards') { layer.style.display = 'none'; return; }
      layer.style.display = 'block';
      nodes.forEach(function (n) {
        if (!n.card) return;
        var el = document.createElement('div');
        el.className = 'gv-card'; el.style.setProperty('--c', hueOf(P, n.group)); el.setAttribute('role', 'group'); el.setAttribute('aria-label', n.card.title);
        el.innerHTML = '<b>' + esc(n.card.title) + '</b><span class="gv-o">' + esc(n.card.origin || '') + '</span><div class="gv-t">' + (n.card.tags || []).slice(0, 3).map(chip).join('') + '</div>';
        el.addEventListener('click', function (ev) {
          var b = ev.target.closest('[data-tag]');
          if (b) { ev.stopPropagation(); if (cfg.onTag) cfg.onTag(b.getAttribute('data-tag')); return; }
          if (!drag || !drag.moved) api.select(n.id);
        });
        /* The card lives inside Cytoscape's container: keep its own pointer events from reaching the canvas handlers. */
        el.addEventListener('pointerenter', function () { tip.style.display = 'none'; });
        ['mousedown', 'touchstart', 'dblclick'].forEach(function (t) { el.addEventListener(t, function (ev) { ev.stopPropagation(); }); });
        el.addEventListener('pointerdown', function (ev) {
          if (ev.target.closest('[data-tag]')) return;
          drag = { id: n.id, x: ev.clientX, y: ev.clientY, moved: false }; el.setPointerCapture(ev.pointerId);
        });
        el.addEventListener('pointermove', function (ev) {
          if (!drag || drag.id !== n.id) return;
          var dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
          if (!drag.moved && Math.hypot(dx, dy) < 4) return;
          drag.moved = true; drag.x = ev.clientX; drag.y = ev.clientY;
          var node = cy.getElementById(n.id), z = cy.zoom(), p = node.position();
          node.position({ x: p.x + dx / z, y: p.y + dy / z }); state.pos[n.id] = [node.position('x'), node.position('y')];
        });
        el.addEventListener('pointerup', function () { window.setTimeout(function () { drag = null; }, 0); curves(); });
        el.addEventListener('wheel', function (ev) {
          ev.preventDefault(); ev.stopPropagation(); var r = host.getBoundingClientRect();
          cy.zoom({ level: cy.zoom() * (ev.deltaY < 0 ? 1.1 : 0.91), renderedPosition: { x: ev.clientX - r.left, y: ev.clientY - r.top } });
        }, { passive: false });
        layer.appendChild(el); cardEls[n.id] = el;
      });
    }
    function cardsSync() {
      if (state.look !== 'cards') return;
      var z = cy.zoom();
      cy.nodes(':childless').forEach(function (n) {
        var el = cardEls[n.id()]; if (!el) return;
        var p = n.renderedPosition();
        el.style.transform = 'translate(' + (p.x - CARD_W / 2) + 'px,' + (p.y - CARD_H / 2) + 'px) scale(' + z + ')';
        el.classList.toggle('is-sel', n.hasClass('sel')); el.classList.toggle('is-dim', n.hasClass('dim'));
        el.style.opacity = n.hasClass('dim') ? 0.45 : n.style('opacity');
        el.querySelectorAll('[data-tag]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-tag') === state.tag ? 'true' : 'false'); });
      });
    }
    function queueSync() { if (raf) return; raf = window.requestAnimationFrame(function () { raf = 0; cardsSync(); }); }
    cy.on('render', queueSync);

    /* ---------- Events ---------- */
    cy.on('tap', 'node', function (ev) { var n = ev.target; if (n.isParent()) return; api.select(n.id()); });
    cy.on('zoom', zoomPct);
    cy.on('dragfree', 'node', function (ev) { var n = ev.target; if (!n.isParent()) state.pos[n.id()] = [n.position('x'), n.position('y')]; curves(); });
    cy.on('mouseover', 'node', function (ev) { var n = ev.target; if (n.isParent()) return; n.addClass('hover'); if (cfg.labelEvents) host.style.cursor = 'pointer'; showTip(ev, nodeTip(n.id())); });
    cy.on('mouseout', 'node', function (ev) { ev.target.removeClass('hover'); if (cfg.labelEvents) host.style.cursor = ''; tip.style.display = 'none'; });
    cy.on('mouseover', 'edge', function (ev) { if (ev.target.data('tip')) showTip(ev, ev.target.data('tip')); });
    cy.on('mouseout', 'edge', function () { tip.style.display = 'none'; });
    function nodeTip(id) { var n = state.nodes.filter(function (x) { return x.id === id; })[0]; return n && n.tip ? n.tip : ''; }
    function showTip(ev, html) {
      if (!html) return;
      var P = palette(), o = ev.originalEvent;
      tip.style.background = P.surface; tip.style.color = P.ink; tip.style.border = '1px solid ' + P.borderStrong; tip.style.boxShadow = P.shadow; tip.style.fontFamily = P.font;
      tip.innerHTML = html; tip.style.display = 'block';
      tip.style.left = Math.min(window.innerWidth - 300, (o ? o.clientX : 0) + 14) + 'px'; tip.style.top = ((o ? o.clientY : 0) + 14) + 'px';
    }

    /* ---------- The API ---------- */
    var api = {
      cy: cy,
      setData: function (d) {
        state.nodes = d.nodes; state.edges = d.edges; state.groups = d.groups || state.groups;
        if (d.hidden) state.hidden = d.hidden;
        build(true);
      },
      setHidden: function (h) { state.hidden = h; build(true); },
      select: function (id) { state.selected = id; classes(); cardsSync(); if (cfg.onSelect) cfg.onSelect(id); },
      setTagFocus: function (text) { state.tag = text; classes(); cardsSync(); },
      setLook: function (look) { state.look = look; build(true); },
      fit: fit, resize: function () { cy.resize(); },
      zoomBy: function (f) { cy.zoom({ level: cy.zoom() * f, renderedPosition: { x: host.clientWidth / 2, y: host.clientHeight / 2 } }); },
      retheme: function () { if (state.nodes.length) build(false); },
      exportPng: function () { return cy.png({ output: 'blob-promise', full: true, scale: 2, bg: palette().surface }); },
      destroy: function () { cy.destroy(); tip.remove(); layer.remove(); },

      /* Our own SVG: nodes, edges and labels from the model, then the caption (title and lines of text). */
      exportSvg: function (caption) {
        var P = palette(true), pad = 24, lines = caption ? caption.lines || [] : [], capH = caption ? 46 + lines.length * 17 : 0;
        var bb = cy.elements().boundingBox({ includeLabels: true, includeOverlays: false });
        var W = Math.ceil(bb.w + pad * 2), H = Math.ceil(bb.h + pad * 2 + capH), ox = pad - bb.x1, oy = pad - bb.y1, out = [];
        out.push('<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" font-family="' + esc(P.font) + '">');
        out.push('<rect width="' + W + '" height="' + H + '" fill="' + P.surface + '"/><g transform="translate(' + ox + ' ' + oy + ')">');
        cy.nodes(':parent').forEach(function (n) {
          var b = n.boundingBox({ includeLabels: false }), c = P.series[n.data('group') % P.series.length];
          out.push('<rect x="' + b.x1 + '" y="' + b.y1 + '" width="' + b.w + '" height="' + b.h + '" rx="10" fill="' + alpha(c, 0.08) + '" stroke="' + alpha(c, 0.35) + '"/>' +
            '<text x="' + (b.x1 + b.w / 2) + '" y="' + (b.y1 + 16) + '" text-anchor="middle" font-size="13" fill="' + P.muted + '">' + esc(n.data('label')) + '</text>');
        });
        cy.edges().forEach(function (e) {
          var s = e.sourceEndpoint(), t = e.targetEndpoint(), cp = e.controlPoints(), kind = e.data('kind');
          var d = cp && cp.length ? 'M' + s.x + ' ' + s.y + 'Q' + cp[0].x + ' ' + cp[0].y + ' ' + t.x + ' ' + t.y : 'M' + s.x + ' ' + s.y + 'L' + t.x + ' ' + t.y;
          var dash = kind === 'vocabulary' || e.data('inferred') ? ' stroke-dasharray="6 5"' : kind === 'free' ? ' stroke-dasharray="1 5" stroke-linecap="round"' : '';
          out.push('<path d="' + d + '" fill="none" stroke="' + e.style('line-color') + '" stroke-opacity="' + e.style('line-opacity') + '" stroke-width="' + e.style('width').replace('px', '') + '"' + dash + '/>');
        });
        cy.nodes(':childless').forEach(function (n) {
          var p = n.position(), sel = n.hasClass('sel');
          if (state.look === 'cards' && n.data('img')) {
            out.push('<image href="' + n.data('img') + '" x="' + (p.x - CARD_W / 2) + '" y="' + (p.y - CARD_H / 2) + '" width="' + CARD_W + '" height="' + CARD_H + '"/>' +
              (sel ? '<rect x="' + (p.x - CARD_W / 2) + '" y="' + (p.y - CARD_H / 2) + '" width="' + CARD_W + '" height="' + CARD_H + '" rx="9" fill="none" stroke="' + P.primary + '" stroke-width="3"/>' : ''));
            return;
          }
          var r = parseFloat(n.style('width')) / 2;
          out.push('<circle cx="' + p.x + '" cy="' + p.y + '" r="' + r + '" fill="' + n.style('background-color') + '" fill-opacity="' + n.style('background-opacity') + '" stroke="' + (sel ? P.ink : P.surface) + '" stroke-width="' + (sel ? 2.5 : 1.2) + '"/>');
          if (n.style('text-opacity') > 0) {
            out.push(sel ? '<text x="' + p.x + '" y="' + (p.y - r - 9) + '" text-anchor="middle" font-weight="700" font-size="' + n.data('fsSel') + '" fill="' + P.ink + '">' + esc(n.data('label')) + '</text>'
              : '<text x="' + (p.x + r + 5) + '" y="' + (p.y + 4) + '" font-size="' + n.data('fs') + '" fill="' + (n.hasClass('dim') ? P.muted : P.ink) + '">' + esc(n.data('label')) + '</text>');
          }
        });
        out.push('</g>');
        if (caption) {
          out.push('<text x="' + pad + '" y="' + (H - capH + 24) + '" font-size="14" font-weight="600" fill="' + P.ink + '">' + esc(caption.title) + '</text>');
          lines.forEach(function (l, i) { out.push('<text x="' + pad + '" y="' + (H - capH + 24 + 20 + i * 17) + '" font-size="12" fill="' + P.muted + '">' + esc(l) + '</text>'); });
        }
        out.push('</svg>');
        return out.join('');
      }
    };

    /* Theme and size: read the tokens again; keep positions. */
    var timer = 0;
    function retheme() { window.clearTimeout(timer); timer = window.setTimeout(api.retheme, 0); }
    new MutationObserver(retheme).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', retheme);
    if ('ResizeObserver' in window) new ResizeObserver(function () { cy.resize(); }).observe(host);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(retheme);
    return api;
  }

  window.GraphView = { create: create };
})();

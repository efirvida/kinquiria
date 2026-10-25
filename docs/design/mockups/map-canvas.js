/*
 * Gentle Science mockups — the editable map canvas (map.html).
 *
 * Mockup only. In the app this is xyflow / React Flow (ADR-0013 decision 15); this file shows the same
 * behaviour without React: nodes are DOM cards in a pannable, zoomable world, edges are SVG paths computed
 * from the nodes' measured boxes, so they always attach.
 *
 * Edges: for each edge the sides are chosen from the two boxes, edges that share a side are spread along it
 * (sorted by where the other end is, so they do not cross), and the curve is React Flow's smooth bezier.
 * Labels sit at the curve's midpoint. Everything is recomputed on drag, zoom, resize and edit.
 */
(function () {
  'use strict';

  var cv = document.getElementById('cv');
  if (!cv) return;
  var world = document.getElementById('cv-world');
  var pathLayer = document.getElementById('edge-paths');
  var labelLayer = document.getElementById('edge-labels');
  var minimap = document.getElementById('cv-minimap');
  var minimapSvg = document.getElementById('cv-minimap-svg');
  var pct = document.getElementById('cv-zoom-pct');
  var sbZoom = document.getElementById('sb-zoom');
  var toolbar = document.getElementById('cv-tools');
  var SVG_NS = 'http://www.w3.org/2000/svg';

  var MIN_K = 0.2;
  var MAX_K = 2.5;
  /* Room kept free by "fit": the zoom bar at the bottom. The minimap sits in the empty bottom-right corner of the layout. */
  var FIT_PAD = { top: 24, right: 24, bottom: 56, left: 24 };

  var view = { x: 0, y: 0, k: 1 };
  var nodes = {};
  var edges = [];
  var selected = null;
  var tool = 'select';
  var connectFrom = null;
  var clipboard = null;
  var seq = 100;
  var zTop = 10;
  var touched = false;
  var frame = 0;
  var menu = null;
  var menuReturn = null;

  /* ---------- Registry ---------- */

  function cssNum(el, name) { return parseFloat(el.style.getPropertyValue(name)) || 0; }

  function register(el) {
    var n = { id: el.getAttribute('data-id'), el: el, kind: el.getAttribute('data-kind'), group: el.classList.contains('nd-group') };
    n.x = cssNum(el, '--x');
    n.y = cssNum(el, '--y');
    nodes[n.id] = n;
    return n;
  }

  function setPos(n, x, y) {
    n.x = x;
    n.y = y;
    n.el.style.setProperty('--x', x);
    n.el.style.setProperty('--y', y);
  }

  function worldScale() {
    var m = new DOMMatrixReadOnly(getComputedStyle(world).transform);
    return m.a || 1;
  }

  /* The box of a node in world units, from its real rendered size (never from a stored height). */
  function measure(n, k) {
    var r = n.el.getBoundingClientRect();
    return { x: n.x, y: n.y, w: r.width / k, h: r.height / k };
  }

  function boxes() {
    var k = worldScale();
    var out = {};
    Object.keys(nodes).forEach(function (id) { out[id] = measure(nodes[id], k); });
    return out;
  }

  /* ---------- Edges ---------- */

  function sides(a, b) {
    var dx = b.x + b.w / 2 - (a.x + a.w / 2);
    var dy = b.y + b.h / 2 - (a.y + a.h / 2);
    var nx = Math.abs(dx) / ((a.w + b.w) / 2);
    var ny = Math.abs(dy) / ((a.h + b.h) / 2);
    if (nx > ny) return dx > 0 ? ['r', 'l'] : ['l', 'r'];
    return dy > 0 ? ['b', 't'] : ['t', 'b'];
  }

  function portAt(b, side, f) {
    if (side === 't') return { x: b.x + b.w * f, y: b.y, nx: 0, ny: -1 };
    if (side === 'b') return { x: b.x + b.w * f, y: b.y + b.h, nx: 0, ny: 1 };
    if (side === 'l') return { x: b.x, y: b.y + b.h * f, nx: -1, ny: 0 };
    return { x: b.x + b.w, y: b.y + b.h * f, nx: 1, ny: 0 };
  }

  /* React Flow's control offset: half the distance when the other end is ahead, a soft loop when it is behind. */
  function offset(d) { return d >= 0 ? 0.5 * d : 0.25 * 25 * Math.sqrt(-d); }

  function layoutEdges() {
    var bx = boxes();
    var buckets = {};

    edges.forEach(function (e) {
      var a = bx[e.from];
      var b = bx[e.to];
      e.ok = !!(a && b);
      if (!e.ok) return;
      var s = sides(a, b);
      e.sa = s[0];
      e.sb = s[1];
      [[e.from, e.sa, 'fs', b], [e.to, e.sb, 'ft', a]].forEach(function (end) {
        var key = end[0] + ':' + end[1];
        (buckets[key] = buckets[key] || []).push({ e: e, prop: end[2], other: end[3], side: end[1] });
      });
    });

    Object.keys(buckets).forEach(function (key) {
      var list = buckets[key];
      var vertical = list[0].side === 't' || list[0].side === 'b';
      list.sort(function (p, q) {
        var pv = vertical ? p.other.x + p.other.w / 2 : p.other.y + p.other.h / 2;
        var qv = vertical ? q.other.x + q.other.w / 2 : q.other.y + q.other.h / 2;
        return pv - qv;
      });
      list.forEach(function (item, i) { item.e[item.prop] = (i + 1) / (list.length + 1); });
    });

    edges.forEach(function (e) {
      if (!e.ok) { e.path.removeAttribute('d'); e.hit.removeAttribute('d'); if (e.label) e.label.hidden = true; return; }
      var p0 = portAt(bx[e.from], e.sa, e.fs);
      var p1 = portAt(bx[e.to], e.sb, e.ft);
      var c0 = { x: p0.x + p0.nx * offset((p1.x - p0.x) * p0.nx + (p1.y - p0.y) * p0.ny),
                 y: p0.y + p0.ny * offset((p1.x - p0.x) * p0.nx + (p1.y - p0.y) * p0.ny) };
      var c1 = { x: p1.x + p1.nx * offset((p0.x - p1.x) * p1.nx + (p0.y - p1.y) * p1.ny),
                 y: p1.y + p1.ny * offset((p0.x - p1.x) * p1.nx + (p0.y - p1.y) * p1.ny) };
      var d = 'M' + r2(p0.x) + ' ' + r2(p0.y) + ' C' + r2(c0.x) + ' ' + r2(c0.y) + ' ' + r2(c1.x) + ' ' + r2(c1.y) + ' ' + r2(p1.x) + ' ' + r2(p1.y);
      e.path.setAttribute('d', d);
      e.hit.setAttribute('d', d);
      if (e.label) {
        e.label.hidden = false;
        e.label.style.left = r2((p0.x + 3 * c0.x + 3 * c1.x + p1.x) / 8) + 'px';
        e.label.style.top = r2((p0.y + 3 * c0.y + 3 * c1.y + p1.y) / 8) + 'px';
      }
    });
  }

  function r2(v) { return Math.round(v * 100) / 100; }

  function paintEdge(e) {
    e.path.classList.toggle('is-agent', !!e.agent);
    e.path.classList.toggle('is-selected', !!selected && selected.type === 'edge' && selected.id === e.id);
    if (e.label) {
      e.label.classList.toggle('is-agent', !!e.agent);
      e.label.classList.toggle('is-selected', !!selected && selected.type === 'edge' && selected.id === e.id);
    }
  }

  function ensureLabel(e, text) {
    if (!e.label) {
      e.label = document.createElement('span');
      e.label.className = 'edge-label';
      e.label.setAttribute('data-edge', e.id);
      labelLayer.appendChild(e.label);
    }
    if (typeof text === 'string') e.label.textContent = text;
  }

  function addEdge(spec) {
    var e = { id: spec.id || 'e-' + (++seq), from: spec.from, to: spec.to, agent: !!spec.agent };
    e.hit = document.createElementNS(SVG_NS, 'path');
    e.hit.setAttribute('class', 'edge-hit');
    e.hit.setAttribute('data-edge', e.id);
    e.path = document.createElementNS(SVG_NS, 'path');
    e.path.setAttribute('class', 'edge');
    e.path.setAttribute('data-from', e.from);
    e.path.setAttribute('data-to', e.to);
    e.path.setAttribute('data-edge', e.id);
    pathLayer.appendChild(e.hit);
    pathLayer.appendChild(e.path);
    if (spec.label) ensureLabel(e, spec.label);
    edges.push(e);
    paintEdge(e);
    return e;
  }

  function removeEdge(e) {
    e.hit.remove();
    e.path.remove();
    if (e.label) e.label.remove();
    edges.splice(edges.indexOf(e), 1);
    if (selected && selected.type === 'edge' && selected.id === e.id) selected = null;
  }

  function edgeById(id) { return edges.filter(function (e) { return e.id === id; })[0]; }

  /* ---------- View: pan, zoom, fit ---------- */

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function applyView(animate) {
    if (animate) {
      world.classList.add('is-animating');
      window.setTimeout(function () { world.classList.remove('is-animating'); schedule(); }, 260);
    }
    world.style.transform = 'translate(' + r2(view.x) + 'px,' + r2(view.y) + 'px) scale(' + view.k + ')';
    cv.style.backgroundSize = r2(20 * view.k) + 'px ' + r2(20 * view.k) + 'px';
    cv.style.backgroundPosition = r2(view.x) + 'px ' + r2(view.y) + 'px';
    var text = Math.round(view.k * 100) + '%';
    pct.textContent = text;
    if (sbZoom) sbZoom.textContent = text;
    schedule();
  }

  function schedule() {
    if (frame) return;
    frame = window.requestAnimationFrame(function () {
      frame = 0;
      layoutEdges();
      drawMinimap();
    });
  }

  function zoomAt(factor, cx, cy, animate) {
    var rect = cv.getBoundingClientRect();
    var px = cx - rect.left;
    var py = cy - rect.top;
    var k = clamp(view.k * factor, MIN_K, MAX_K);
    var f = k / view.k;
    view.x = px - (px - view.x) * f;
    view.y = py - (py - view.y) * f;
    view.k = k;
    touched = true;
    applyView(animate);
  }

  function contentBounds() {
    var bx = boxes();
    var x0 = Infinity; var y0 = Infinity; var x1 = -Infinity; var y1 = -Infinity;
    Object.keys(bx).forEach(function (id) {
      var b = bx[id];
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
    });
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  function fit(animate) {
    var b = contentBounds();
    var rect = cv.getBoundingClientRect();
    var aw = rect.width - FIT_PAD.left - FIT_PAD.right;
    var ah = rect.height - FIT_PAD.top - FIT_PAD.bottom;
    var k = clamp(Math.min(aw / b.w, ah / b.h), MIN_K, 1.25);
    view.k = k;
    view.x = FIT_PAD.left + (aw - b.w * k) / 2 - b.x * k;
    view.y = FIT_PAD.top + (ah - b.h * k) / 2 - b.y * k;
    applyView(animate);
  }

  function toWorld(cx, cy) {
    var rect = cv.getBoundingClientRect();
    return { x: (cx - rect.left - view.x) / view.k, y: (cy - rect.top - view.y) / view.k };
  }

  /* ---------- Minimap ---------- */

  function drawMinimap() {
    if (minimap.classList.contains('is-collapsed')) return;
    var bx = boxes();
    var rect = cv.getBoundingClientRect();
    var vx = -view.x / view.k;
    var vy = -view.y / view.k;
    var vw = rect.width / view.k;
    var vh = rect.height / view.k;
    var b = contentBounds();
    var x0 = Math.min(b.x, vx) - 24;
    var y0 = Math.min(b.y, vy) - 24;
    var x1 = Math.max(b.x + b.w, vx + vw) + 24;
    var y1 = Math.max(b.y + b.h, vy + vh) + 24;
    minimapSvg.setAttribute('viewBox', [x0, y0, x1 - x0, y1 - y0].map(r2).join(' '));
    var out = '';
    Object.keys(bx).forEach(function (id) {
      var n = nodes[id];
      var cls = n.group ? 'is-group' : n.kind === 'question' ? 'is-main' : n.kind === 'proposal' ? 'is-agent' : '';
      var q = bx[id];
      out += '<rect class="mm-node ' + cls + '" x="' + r2(q.x) + '" y="' + r2(q.y) + '" width="' + r2(q.w) + '" height="' + r2(q.h) + '" rx="8"/>';
    });
    out += '<rect class="mm-view" x="' + r2(vx) + '" y="' + r2(vy) + '" width="' + r2(vw) + '" height="' + r2(vh) + '" rx="6"/>';
    minimapSvg.innerHTML = out;
  }

  function minimapGo(ev) {
    var ctm = minimapSvg.getScreenCTM();
    if (!ctm) return;
    var pt = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(ctm.inverse());
    var rect = cv.getBoundingClientRect();
    view.x = rect.width / 2 - pt.x * view.k;
    view.y = rect.height / 2 - pt.y * view.k;
    touched = true;
    applyView();
  }

  /* ---------- Selection ---------- */

  function select(type, id) {
    selected = type ? { type: type, id: id } : null;
    Object.keys(nodes).forEach(function (key) {
      var on = !!selected && selected.type === 'node' && selected.id === key;
      nodes[key].el.classList.toggle('is-selected', on);
      if (on) nodes[key].el.setAttribute('aria-current', 'true'); else nodes[key].el.removeAttribute('aria-current');
    });
    edges.forEach(paintEdge);
  }

  function nodeFrom(target) {
    var el = target.closest && target.closest('.nd, .nd-group');
    return el ? nodes[el.getAttribute('data-id')] : null;
  }

  /* ---------- Nodes: create, edit, remove ---------- */

  var HEADS = {
    note: ['i-file-text', 'Note', false],
    reference: ['i-library', 'Reference', true],
    claim: ['i-target', 'Claim', true]
  };

  function icon(id, cls) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'i' + (cls ? ' ' + cls : ''));
    svg.setAttribute('aria-hidden', 'true');
    var use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', '#' + id);
    svg.appendChild(use);
    return svg;
  }

  function headHtml(kind) {
    var h = HEADS[kind];
    return '<div class="nd-head"><svg class="i" aria-hidden="true"><use href="#' + h[0] + '"/></svg>' + h[1] + '</div>';
  }

  function createNode(kind, wx, wy) {
    var id = 'n-' + (++seq);
    var el;
    if (kind === 'group') {
      el = document.createElement('div');
      el.className = 'nd-group';
      el.setAttribute('data-kind', 'group');
      el.innerHTML = '<span class="nd-group-label"><svg class="i" aria-hidden="true"><use href="#i-frame"/></svg><span class="nd-group-title">New group</span></span>';
      el.style.setProperty('--w', 240);
      el.style.setProperty('--h', 160);
      el.setAttribute('aria-label', 'Group');
    } else {
      el = document.createElement('article');
      el.className = 'nd' + (HEADS[kind][2] ? ' is-sourced' : '');
      el.setAttribute('data-kind', kind);
      el.style.setProperty('--w', 200);
      el.innerHTML = headHtml(kind) + (kind === 'note' ? '<p>New note</p>' : kind === 'reference' ? '<h3 class="nd-ref-title">Choose from the Library</h3><p class="meta">Reference</p>' : '<h3>Choose from the ledger</h3><p class="meta">Claim</p>');
      el.setAttribute('aria-label', HEADS[kind][1]);
    }
    el.setAttribute('data-id', id);
    el.setAttribute('tabindex', '0');
    el.style.setProperty('--x', 0);
    el.style.setProperty('--y', 0);
    world.appendChild(el);
    var n = register(el);
    var b = measure(n, worldScale());
    setPos(n, Math.round(wx - b.w / 2), Math.round(wy - b.h / 2));
    observe(el);
    select('node', id);
    schedule();
    return n;
  }

  function startEdit(n) {
    var target = n.group ? n.el.querySelector('.nd-group-title') : n.el.querySelector('h3, p:not(.meta)');
    if (!target) return;
    target.setAttribute('contenteditable', 'true');
    target.focus();
    var range = document.createRange();
    range.selectNodeContents(target);
    var sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    function done() {
      target.removeAttribute('contenteditable');
      target.removeEventListener('blur', done);
      target.removeEventListener('keydown', key);
      schedule();
    }
    function key(ev) {
      if (ev.key === 'Enter' || ev.key === 'Escape') { ev.preventDefault(); n.el.focus(); }
      ev.stopPropagation();
    }
    target.addEventListener('blur', done);
    target.addEventListener('keydown', key);
  }

  function editLabel(e) {
    ensureLabel(e);
    e.label.hidden = false;
    e.label.setAttribute('contenteditable', 'true');
    schedule();
    e.label.focus();
    var range = document.createRange();
    range.selectNodeContents(e.label);
    var sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    function done() {
      e.label.removeAttribute('contenteditable');
      e.label.removeEventListener('blur', done);
      e.label.removeEventListener('keydown', key);
      if (!e.label.textContent.trim()) { e.label.remove(); e.label = null; }
      schedule();
    }
    function key(ev) {
      if (ev.key === 'Enter' || ev.key === 'Escape') { ev.preventDefault(); cv.focus(); }
      ev.stopPropagation();
    }
    e.label.addEventListener('blur', done);
    e.label.addEventListener('keydown', key);
  }

  function removeNode(n) {
    edges.slice().forEach(function (e) { if (e.from === n.id || e.to === n.id) removeEdge(e); });
    n.el.remove();
    delete nodes[n.id];
    if (selected && selected.type === 'node' && selected.id === n.id) selected = null;
    schedule();
  }

  function setKind(n, kind) {
    var head = n.el.querySelector('.nd-head');
    var h = HEADS[kind];
    if (!head) return;
    head.innerHTML = '<svg class="i" aria-hidden="true"><use href="#' + h[0] + '"/></svg>' + h[1];
    n.el.classList.toggle('is-sourced', h[2]);
    n.kind = kind;
    n.el.setAttribute('data-kind', kind);
  }

  function groupAround(n) {
    var b = measure(n, worldScale());
    var g = createNode('group', 0, 0);
    g.el.style.setProperty('--w', Math.round(b.w + 32));
    g.el.style.setProperty('--h', Math.round(b.h + 60));
    setPos(g, Math.round(b.x - 16), Math.round(b.y - 44));
    select('node', n.id);
    schedule();
  }

  function accept(n) {
    n.el.classList.remove('is-proposed');
    n.kind = 'note';
    n.el.setAttribute('data-kind', 'note');
    var head = n.el.querySelector('.nd-head');
    head.innerHTML = '<svg class="i" aria-hidden="true"><use href="#i-file-text"/></svg>Note<span class="nd-tag nd-agent-tag"><svg class="i" aria-hidden="true"><use href="#i-sparkle"/></svg>agent</span>';
    var actions = n.el.querySelector('.nd-actions');
    if (actions) actions.remove();
    edges.forEach(function (e) { if (e.from === n.id) { e.agent = false; paintEdge(e); } });
    schedule();
  }

  function copyNode(n) {
    clipboard = n.el.cloneNode(true);
    clipboard.classList.remove('is-selected');
    clipboard.removeAttribute('aria-current');
  }

  function pasteAt(wx, wy) {
    if (!clipboard) return;
    var el = clipboard.cloneNode(true);
    el.setAttribute('data-id', 'n-' + (++seq));
    el.classList.remove('is-proposed');
    el.querySelectorAll('.nd-actions').forEach(function (a) { a.remove(); });
    world.appendChild(el);
    var n = register(el);
    var b = measure(n, worldScale());
    setPos(n, Math.round(wx - b.w / 2), Math.round(wy - b.h / 2));
    observe(el);
    select('node', n.id);
    schedule();
  }

  var resizer = 'ResizeObserver' in window ? new ResizeObserver(function () { schedule(); }) : null;
  function observe(el) { if (resizer) resizer.observe(el); }

  /* ---------- Pointer: drag nodes, pan the background, place new nodes ---------- */

  var drag = null;
  var pan = null;

  function members(g) {
    var gb = measure(g, worldScale());
    return Object.keys(nodes).map(function (id) { return nodes[id]; }).filter(function (n) {
      if (n === g || n.group) return false;
      var b = measure(n, worldScale());
      var cx = b.x + b.w / 2;
      var cy = b.y + b.h / 2;
      return cx > gb.x && cx < gb.x + gb.w && cy > gb.y && cy < gb.y + gb.h;
    });
  }

  cv.addEventListener('pointerdown', function (ev) {
    if (ev.button !== 0 || menu) return;
    var inEdge = ev.target.closest('.edge-hit, .edge-label');
    if (inEdge) {
      if (!inEdge.hasAttribute('contenteditable')) select('edge', inEdge.getAttribute('data-edge'));
      return;
    }
    if (ev.target.closest('.cv-zoom, .cv-minimap')) return;
    var n = nodeFrom(ev.target);
    if (n) {
      if (tool === 'connect') { connect(n); ev.preventDefault(); return; }
      select('node', n.id);
      if (ev.target.closest('a, button, input, textarea, [contenteditable="true"]')) return;
      drag = { n: n, sx: ev.clientX, sy: ev.clientY, ox: n.x, oy: n.y, moved: false, kids: n.group ? members(n).map(function (m) { return { n: m, ox: m.x, oy: m.y }; }) : [] };
      cv.setPointerCapture(ev.pointerId);
      return;
    }
    pan = { sx: ev.clientX, sy: ev.clientY, ox: view.x, oy: view.y, moved: false };
    cv.setPointerCapture(ev.pointerId);
  });

  cv.addEventListener('pointermove', function (ev) {
    if (drag) {
      var dx = (ev.clientX - drag.sx) / view.k;
      var dy = (ev.clientY - drag.sy) / view.k;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 3 / view.k) return;
      drag.moved = true;
      setPos(drag.n, Math.round(drag.ox + dx), Math.round(drag.oy + dy));
      drag.kids.forEach(function (m) { setPos(m.n, Math.round(m.ox + dx), Math.round(m.oy + dy)); });
      schedule();
    } else if (pan) {
      var px = ev.clientX - pan.sx;
      var py = ev.clientY - pan.sy;
      if (!pan.moved && Math.abs(px) + Math.abs(py) < 3) return;
      if (!pan.moved) { pan.moved = true; cv.classList.add('is-panning'); }
      view.x = pan.ox + px;
      view.y = pan.oy + py;
      touched = true;
      applyView();
    }
  });

  function endPointer(ev) {
    if (drag) { drag = null; }
    if (pan) {
      var wasClick = !pan.moved;
      pan = null;
      cv.classList.remove('is-panning');
      if (wasClick && ev.type === 'pointerup') {
        if (tool === 'note' || tool === 'reference' || tool === 'claim' || tool === 'group') {
          var p = toWorld(ev.clientX, ev.clientY);
          var n = createNode(tool, p.x, p.y);
          setTool('select');
          if (!n.group) startEdit(n);
        } else {
          select(null);
          if (tool === 'connect') connectFrom = clearConnect();
        }
      }
    }
  }
  cv.addEventListener('pointerup', endPointer);
  cv.addEventListener('pointercancel', endPointer);

  cv.addEventListener('wheel', function (ev) {
    ev.preventDefault();
    if (menu) closeMenu(false);
    var dy = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaY;
    zoomAt(Math.exp(-dy * (ev.ctrlKey ? 0.01 : 0.0015)), ev.clientX, ev.clientY);
  }, { passive: false });

  /* ---------- Tools ---------- */

  function clearConnect() {
    if (connectFrom) connectFrom.el.classList.remove('is-connect-from');
    return null;
  }

  function setTool(name) {
    tool = name;
    cv.setAttribute('data-tool', name);
    connectFrom = clearConnect();
    toolbar.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-tool') === name ? 'true' : 'false'); });
  }

  function connect(n) {
    if (!connectFrom) {
      connectFrom = n;
      n.el.classList.add('is-connect-from');
      return;
    }
    if (connectFrom !== n) {
      var from = connectFrom.id;
      var dup = edges.some(function (e) { return e.from === from && e.to === n.id; });
      if (!dup) addEdge({ from: from, to: n.id });
      schedule();
    }
    setTool('select');
  }

  toolbar.addEventListener('click', function (ev) {
    var b = ev.target.closest('button');
    if (b) setTool(b.getAttribute('data-tool'));
  });

  /* ---------- Buttons inside the canvas ---------- */

  cv.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-act]');
    if (!b) return;
    var act = b.getAttribute('data-act');
    var rect = cv.getBoundingClientRect();
    var cx = rect.left + rect.width / 2;
    var cy = rect.top + rect.height / 2;
    if (act === 'zoom-in') zoomAt(1.25, cx, cy, true);
    else if (act === 'zoom-out') zoomAt(0.8, cx, cy, true);
    else if (act === 'fit') { touched = false; fit(true); }
    else if (act === 'minimap') {
      var collapsed = minimap.classList.toggle('is-collapsed');
      b.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      b.setAttribute('aria-label', collapsed ? 'Show minimap' : 'Hide minimap');
      b.title = collapsed ? 'Show minimap' : 'Hide minimap';
      schedule();
    } else if (act === 'accept') accept(nodeFrom(b));
    else if (act === 'reject') removeNode(nodeFrom(b));
  });

  minimap.addEventListener('pointerdown', function (ev) {
    if (ev.target.closest('button') || minimap.classList.contains('is-collapsed')) return;
    minimap.setPointerCapture(ev.pointerId);
    minimapGo(ev);
    function move(e2) { minimapGo(e2); }
    function up() { minimap.removeEventListener('pointermove', move); minimap.removeEventListener('pointerup', up); }
    minimap.addEventListener('pointermove', move);
    minimap.addEventListener('pointerup', up);
  });

  /* ---------- Keyboard ---------- */

  cv.addEventListener('keydown', function (ev) {
    if (menu || ev.target.closest('[contenteditable="true"], input, textarea') || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    var n = nodeFrom(ev.target);
    var rect = cv.getBoundingClientRect();
    var cx = rect.left + rect.width / 2;
    var cy = rect.top + rect.height / 2;
    var step = ev.shiftKey ? 40 : 10;
    var key = ev.key;
    if (n && ev.target === n.el) {
      if (key === 'Enter' || key === 'F2') { if (n.kind === 'note' || n.kind === 'question' || n.group) { ev.preventDefault(); startEdit(n); } return; }
      if (key === 'Delete' || key === 'Backspace') { ev.preventDefault(); removeNode(n); cv.focus(); return; }
      var dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0;
      var dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0;
      if (dx || dy) { ev.preventDefault(); setPos(n, n.x + dx, n.y + dy); schedule(); return; }
    }
    if (key === '+' || key === '=') { zoomAt(1.25, cx, cy, true); }
    else if (key === '-') { zoomAt(0.8, cx, cy, true); }
    else if (key === '0') { touched = false; fit(true); }
    else if (key === 'v') setTool('select');
    else if (key === 'n') setTool('note');
    else if (key === 'c') setTool('connect');
    else if (key === 'Escape') { setTool('select'); select(null); }
    else if (key === 'Delete' && selected && selected.type === 'edge') { removeEdge(edgeById(selected.id)); schedule(); }
  });

  /* ---------- Context menus (identity.md, "Context menus") ---------- */

  var OPEN = {
    note: ['Open note', 'i-file-text'],
    question: ['Open note', 'i-file-text'],
    proposal: ['Open note', 'i-file-text'],
    reference: ['Open in Library', 'i-external', 'library.html'],
    claim: ['Open claim', 'i-target', 'ledger.html'],
    figure: ['Open figure', 'i-image'],
    anchored: ['Open in reader', 'i-external', 'reader.html'],
    group: null
  };

  function nodeItems(n) {
    var open = OPEN[n.kind];
    var items = [];
    if (open) items.push({ label: open[0], icon: open[1], hint: '↵', href: open[2] });
    if (n.kind === 'note' || n.kind === 'question' || n.group) items.push({ label: n.group ? 'Rename' : 'Edit', icon: 'i-pencil', hint: 'F2', run: function () { startEdit(n); } });
    items.push('-');
    if (!n.group) items.push({ label: 'Copy', icon: 'i-copy', hint: '⌘C', run: function () { copyNode(n); } });
    if (n.kind === 'note') {
      items.push({ label: 'Change kind', icon: 'i-layers', sub: [
        { label: 'Note', icon: 'i-file-text', run: function () { setKind(n, 'note'); } },
        { label: 'Reference', icon: 'i-library', run: function () { setKind(n, 'reference'); } },
        { label: 'Claim', icon: 'i-target', run: function () { setKind(n, 'claim'); } }
      ] });
    }
    if (!n.group) {
      items.push({ label: 'Group', icon: 'i-frame', hint: '⌘G', run: function () { groupAround(n); } });
      items.push({ label: 'Bring forward', icon: 'i-arrow-up', hint: ']', run: function () { n.el.style.zIndex = Math.min(++zTop, 900); } });
      items.push('-');
      items.push({ label: 'Ask the agent', icon: 'i-sparkle', agent: true, sub: [
        { label: 'Suggest connections', icon: 'i-sparkle', agent: true },
        { label: 'Find related notes', icon: 'i-sparkle', agent: true }
      ] });
      items.push('-');
    } else {
      items.push('-');
    }
    items.push({ label: 'Remove from map', icon: 'i-trash', hint: 'Del', run: function () { removeNode(n); } });
    return items;
  }

  function edgeItems(e) {
    return [
      { label: 'Label…', icon: 'i-pencil', run: function () { window.setTimeout(function () { editLabel(e); }, 0); } },
      { label: 'Reverse', icon: 'i-arrow-left-right', run: function () { var t = e.from; e.from = e.to; e.to = t; e.path.setAttribute('data-from', e.from); e.path.setAttribute('data-to', e.to); schedule(); } },
      '-',
      { label: 'Ask the agent', icon: 'i-sparkle', agent: true, sub: [
        { label: 'Explain this link', icon: 'i-sparkle', agent: true },
        { label: 'Suggest connections', icon: 'i-sparkle', agent: true }
      ] },
      '-',
      { label: 'Delete link', icon: 'i-trash', hint: 'Del', run: function () { removeEdge(e); schedule(); } }
    ];
  }

  function canvasItems(p) {
    return [
      { label: 'Add note here', icon: 'i-type', hint: 'N', run: function () { var n = createNode('note', p.x, p.y); startEdit(n); } },
      { label: 'Add reference…', icon: 'i-library', run: function () { createNode('reference', p.x, p.y); } },
      { label: 'Add claim…', icon: 'i-target', run: function () { createNode('claim', p.x, p.y); } },
      '-',
      { label: 'Paste', icon: 'i-clipboard', hint: '⌘V', disabled: !clipboard, title: clipboard ? '' : 'Copy a node first', run: function () { pasteAt(p.x, p.y); } },
      { label: 'Fit view', icon: 'i-maximize', hint: '0', run: function () { touched = false; fit(true); } },
      '-',
      { label: 'Ask the agent', icon: 'i-sparkle', agent: true, sub: [
        { label: 'Suggest connections', icon: 'i-sparkle', agent: true },
        { label: 'Propose a node from the library', icon: 'i-sparkle', agent: true }
      ] }
    ];
  }

  function buildMenu(items, root) {
    var m = document.createElement('div');
    m.className = root ? 'menu cv-menu' : 'menu';
    m.setAttribute('role', 'menu');
    if (!root) m.hidden = true;
    items.forEach(function (it) {
      if (it === '-') {
        var sep = document.createElement('hr');
        sep.className = 'menu-sep';
        m.appendChild(sep);
        return;
      }
      var b = document.createElement(it.href ? 'a' : 'button');
      b.className = 'menu-item';
      if (!it.href) b.type = 'button';
      else b.href = it.href;
      b.setAttribute('role', 'menuitem');
      b.tabIndex = -1;
      b.appendChild(icon(it.icon, it.agent ? 'ico-agent' : ''));
      b.appendChild(document.createTextNode(it.label));
      if (it.title) b.title = it.title;
      if (it.disabled) b.setAttribute('aria-disabled', 'true');
      if (it.hint) {
        var hint = document.createElement('span');
        hint.className = 'hint';
        hint.textContent = it.hint;
        b.appendChild(hint);
      }
      if (it.sub) {
        b.setAttribute('aria-haspopup', 'menu');
        b.setAttribute('aria-expanded', 'false');
        b.appendChild(icon('i-chevron-right', 'sub-caret'));
        var sub = buildMenu(it.sub, false);
        b.appendChild(sub);
        b.addEventListener('mouseenter', function () { openSub(b); });
      } else {
        b.addEventListener('mouseenter', function () { closeSiblingSubs(b); b.focus(); });
        b.addEventListener('click', function (ev) {
          if (it.disabled) { ev.preventDefault(); return; }
          if (!it.href) ev.preventDefault();
          closeMenu(true);
          if (it.run) it.run();
        });
      }
      if (it.sub) b.addEventListener('click', function (ev) { ev.preventDefault(); openSub(b); });
      m.appendChild(b);
    });
    return m;
  }

  function closeSiblingSubs(item) {
    item.parentNode.querySelectorAll(':scope > .menu-item[aria-haspopup]').forEach(function (other) {
      if (other !== item) { other.setAttribute('aria-expanded', 'false'); other.querySelector(':scope > .menu').hidden = true; }
    });
  }

  function openSub(item) {
    closeSiblingSubs(item);
    var sub = item.querySelector(':scope > .menu');
    sub.hidden = false;
    item.setAttribute('aria-expanded', 'true');
    sub.style.left = '';
    sub.style.right = '';
    var r = sub.getBoundingClientRect();
    if (r.right > window.innerWidth - 8) { sub.style.left = 'auto'; sub.style.right = 'calc(100% + 2px)'; }
    var first = sub.querySelector('.menu-item');
    if (first) first.focus();
  }

  function items(m) { return Array.prototype.slice.call(m.querySelectorAll(':scope > .menu-item')); }

  function menuKey(ev) {
    var current = ev.target.closest('.menu');
    var list = items(current);
    var i = list.indexOf(ev.target.closest('.menu-item'));
    var key = ev.key;
    if (key === 'ArrowDown') { ev.preventDefault(); list[(i + 1) % list.length].focus(); }
    else if (key === 'ArrowUp') { ev.preventDefault(); list[(i - 1 + list.length) % list.length].focus(); }
    else if (key === 'Home') { ev.preventDefault(); list[0].focus(); }
    else if (key === 'End') { ev.preventDefault(); list[list.length - 1].focus(); }
    else if (key === 'ArrowRight' && list[i] && list[i].hasAttribute('aria-haspopup')) { ev.preventDefault(); openSub(list[i]); }
    else if (key === 'ArrowLeft' && current !== menu) {
      ev.preventDefault();
      var parent = current.parentNode;
      current.hidden = true;
      parent.setAttribute('aria-expanded', 'false');
      parent.focus();
    }
    else if (key === 'Escape') { ev.preventDefault(); closeMenu(true); }
    else if (key === 'Tab') { closeMenu(false); }
  }

  function openMenu(list, x, y, returnTo) {
    closeMenu(false);
    menu = buildMenu(list, true);
    menuReturn = returnTo;
    document.body.appendChild(menu);
    var r = menu.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(x, window.innerWidth - r.width - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(y, window.innerHeight - r.height - 8)) + 'px';
    menu.addEventListener('keydown', menuKey);
    var first = items(menu)[0];
    if (first) first.focus();
  }

  function closeMenu(restore) {
    if (!menu) return;
    menu.remove();
    menu = null;
    if (restore && menuReturn) menuReturn.focus();
    menuReturn = null;
  }

  cv.addEventListener('contextmenu', function (ev) {
    ev.preventDefault();
    var n = nodeFrom(ev.target);
    var edgeEl = ev.target.closest('.edge-hit, .edge-label');
    var x = ev.clientX;
    var y = ev.clientY;
    if (n) {
      select('node', n.id);
      openMenu(nodeItems(n), x, y, n.el);
    } else if (edgeEl) {
      var e = edgeById(edgeEl.getAttribute('data-edge'));
      select('edge', e.id);
      openMenu(edgeItems(e), x, y, cv);
    } else if (!ev.target.closest('.cv-zoom, .cv-minimap')) {
      var p = toWorld(x, y);
      openMenu(canvasItems(p), x, y, cv);
    }
  });

  document.addEventListener('pointerdown', function (ev) { if (menu && !menu.contains(ev.target)) closeMenu(false); }, true);
  window.addEventListener('blur', function () { closeMenu(false); });
  window.addEventListener('resize', function () { closeMenu(false); });

  /* ---------- Start ---------- */

  Array.prototype.forEach.call(world.querySelectorAll('[data-id]'), function (el) { register(el); observe(el); });
  JSON.parse(document.getElementById('cv-edges-data').textContent).forEach(addEdge);
  select('node', 'q');
  fit(false);

  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (!touched) fit(false); else schedule(); });
  if ('ResizeObserver' in window) {
    new ResizeObserver(function () { if (!touched) fit(false); else schedule(); }).observe(cv);
  }
})();

/*
 * Gentle Science mockups — notifications on every shell page (ADR-0013 decision 16).
 * Loaded with defer after mockup.css and notifications.css. Injects:
 *   - the bell with the needs-you badge into the title bar, before the theme selector, and the notification center it opens;
 *   - the running-tasks indicator into the right group of the status bar, and the Tasks drawer it opens as an overlay in .main.
 * The markup and classes are the ones in notifications.html; the data below mirrors its items.
 * Idempotent: does nothing when the page already has a bell. No colours here; everything comes from notifications.css.
 */
(function () {
  'use strict';

  if (document.querySelector('.bell, #bell-button')) return;

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var all = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var SYMBOLS = {
    'i-alert': '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17.2v.1"/>',
    'i-bell': '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    'i-box': '<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
    'i-check-all': '<path d="M2.5 12.5l4.5 4.5 8-9M12 15.5l1.5 1.5 8-9"/>',
    'i-check-circle': '<circle cx="12" cy="12" r="9"/><path d="M8 12.3l2.8 2.8L16 9.5"/>',
    'i-chevron-down': '<path d="M6 9l6 6 6-6"/>',
    'i-download': '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M4 17v1a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1"/>',
    'i-hammer': '<path d="M5 20l8-8M11.5 5.5l5-2 4 4-2 5-3-1-1.5 1.5-4.5-4.5L10.5 7z"/>',
    'i-key': '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3M14 9l2 2"/>',
    'i-loader': '<circle cx="12" cy="12" r="9" style="opacity:.3"/><path d="M12 3a9 9 0 0 1 9 9"/>',
    'i-settings': '<path d="M12.2 2h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.2a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.7.7l-.2.4a2 2 0 0 0 .7 2.7l.2.1a2 2 0 0 1 1 1.7v.5a2 2 0 0 1-1 1.7l-.2.1a2 2 0 0 0-.7 2.7l.2.4a2 2 0 0 0 2.7.7l.2-.1a2 2 0 0 1 2 0l.4.2a2 2 0 0 1 1 1.7v.2a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.4-.2a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.7-.7l.2-.4a2 2 0 0 0-.7-2.7l-.2-.1a2 2 0 0 1-1-1.7v-.5a2 2 0 0 1 1-1.7l.2-.1a2 2 0 0 0 .7-2.7l-.2-.4a2 2 0 0 0-2.7-.7l-.2.1a2 2 0 0 1-2 0l-.4-.2a2 2 0 0 1-1-1.7V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
    'i-sparkle': '<path d="M11 3l1.9 5.6L18.5 10.5l-5.6 1.9L11 18l-1.9-5.6L3.5 10.5l5.6-1.9z"/><path d="M19 15.5v4M17 17.5h4"/>'
  };

  var CLAIM_CHIP = '<button class="claim-chip" type="button" aria-label="Claim C-004. Locator: supported. Semantic support: supported. Execution: inconclusive. Method: not run." title="C-004 · locator supported · semantic supported · execution inconclusive · method not run">C-004 <span class="dots" aria-hidden="true"><span class="dot s-supported"></span><span class="dot s-supported"></span><span class="dot s-inconclusive"></span><span class="dot s-notrun"></span></span></button>';

  // One data array, mirroring the items in notifications.html. href turns the action into a link to the relevant mockup page.
  var GROUPS = [
    { id: 'need', label: 'Needs you', count: 3, note: 'stays until handled', live: 'polite', items: [
      { origin: 'agent', icon: 'i-sparkle', title: 'Confirm import of 3 candidates into Library ‘thesis’', time: '4 min', meta: 'Agent · waiting for you', primary: { label: 'Review', href: 'library.html' }, later: true },
      { origin: 'agent', icon: 'i-sparkle', title: 'Agent proposes 2 manuscript edits in results.tex', time: '14 min', meta: 'Agent · 2 proposals', primary: { label: 'Open review', href: 'manuscript.html' }, later: true },
      { origin: 'app', icon: 'i-key', title: 'Enter a key for Scopus to continue the search', time: '31 min', meta: 'App · search paused', primary: { label: 'Open settings', href: 'settings-sources.html' }, later: true }
    ] },
    { id: 'run', label: 'Running', count: 2, live: 'off', items: [
      { origin: 'agent', icon: 'i-sparkle', title: 'Literature search', time: '0:41', meta: 'Agent · running in the background', progress: { agent: true, label: 'Literature search, length unknown' }, cancel: 'literature search' },
      { origin: 'app', icon: 'i-box', title: 'Installing environment fatigue-fe · 62%', meta: 'App · 1:12', progress: { pct: 62, label: 'Installing environment fatigue-fe' }, cancel: 'installing environment fatigue-fe' }
    ] },
    { id: 'earlier', label: 'Earlier today', live: 'polite', items: [
      { origin: 'app', icon: 'i-alert', failed: true, unread: true, title: 'Environment install failed', time: 'just now', meta: 'App · fatigue-gpu · network blocked by sandbox', trail: { label: 'Open log', href: 'environments.html' } },
      { origin: 'app', icon: 'i-hammer', unread: true, title: 'Build succeeded', time: '1 min', meta: 'App · main.pdf · 2.1 s', trail: { label: 'Open PDF', href: 'manuscript.html' } },
      { origin: 'agent', icon: 'i-sparkle', read: true, title: 'Delegated sweep finished', time: '9:58', meta: 'Agent · 14 open comments summarised', trail: { label: 'Open report', href: 'manuscript.html' } },
      { origin: 'app', icon: 'i-download', read: true, title: 'Acquisition finished', time: '9:41', meta: 'App · 11 of 14 PDFs downloaded · 3 not available', trail: { label: 'Open list', href: 'library.html' } },
      { origin: 'app', icon: 'i-alert', failed: true, read: true, title: 'Run failed', time: '9:12', meta: 'App · fit_sn_curve · exit 1', trail: { label: 'Open log', href: 'files.html' } },
      { origin: 'agent', icon: 'i-sparkle', read: true, title: 'Independent review finished', time: '8:47', metaHtml: 'Agent · ' + CLAIM_CHIP + ' · 2 reviewers', trail: { label: 'Open claim', href: 'ledger.html' } }
    ] }
  ];

  function esc(text) {
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function icon(id) { return '<svg class="i" aria-hidden="true"><use href="#' + id + '"/></svg>'; }

  function action(spec, cls) {
    var label = esc(spec.label);
    return spec.href
      ? '<a class="btn btn-sm ' + cls + '" href="' + spec.href + '">' + label + '</a>'
      : '<button class="btn btn-sm ' + cls + '" type="button">' + label + '</button>';
  }

  function progress(p) {
    if (p.pct == null) return '<span class="progress is-agent is-indet" role="progressbar" aria-label="' + esc(p.label) + '"><span></span></span>';
    return '<span class="progress" role="progressbar" aria-label="' + esc(p.label) + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + p.pct + '"><span style="width:' + p.pct + '%"></span></span>';
  }

  function itemHtml(n) {
    var cls = 'nt item-bar' + (n.origin === 'agent' ? ' is-agent-item' : '') + (n.failed ? ' is-failed-item' : '') + (n.read ? ' is-read' : '');
    var attrs = ' data-origin="' + n.origin + '"' + (n.failed ? ' data-failed' : '');
    var meta = n.metaHtml || esc(n.meta);
    var top = '<div class="nt-top"><p class="nt-title">' + esc(n.title) + '</p>' +
      (n.time ? '<span class="nt-time">' + esc(n.time) + '</span>' : '') +
      (n.unread ? '<span class="mod-dot" role="img" aria-label="Unread" title="Unread"></span>' : '') + '</div>';
    var body;
    if (n.primary) {
      body = top + '<div class="nt-foot"><p class="nt-meta">' + meta + '</p>' + action(n.primary, 'btn-primary') +
        (n.later ? '<button class="btn btn-sm btn-ghost" type="button">Later</button>' : '') + '</div>';
    } else {
      body = top + '<p class="nt-meta">' + meta + '</p>' + (n.progress ? progress(n.progress) : '');
    }
    var trail = n.cancel
      ? '<button class="btn btn-sm btn-ghost nt-trail" type="button" aria-label="Cancel ' + esc(n.cancel) + '">Cancel</button>'
      : (n.trail ? action(n.trail, 'nt-trail') : '');
    return '<li class="' + cls + '"' + attrs + '>' + icon(n.icon) + '<div>' + body + '</div>' + trail + '</li>';
  }

  function groupHtml(g) {
    return '<section class="nc-group" aria-labelledby="g-' + g.id + '">' +
      '<h3 class="nc-label" id="g-' + g.id + '">' + esc(g.label) +
      (g.count ? ' <span class="count">' + g.count + '</span>' : '') +
      (g.note ? '<span class="note">' + esc(g.note) + '</span>' : '') + '</h3>' +
      '<ul aria-live="' + g.live + '">' + g.items.map(itemHtml).join('') + '</ul></section>';
  }

  var CENTER = '<div class="nc-head"><h2 id="nc-title">Notifications</h2>' +
    '<a class="btn btn-ghost btn-icon btn-sm" href="settings-notifications.html" aria-label="Notification settings" title="Notification settings">' + icon('i-settings') + '</a></div>' +
    '<div class="nc-bar"><div class="seg" role="group" aria-label="Filter notifications">' +
    '<button type="button" aria-pressed="true" data-filter="all">All</button>' +
    '<button type="button" aria-pressed="false" data-filter="agent">Agent</button>' +
    '<button type="button" aria-pressed="false" data-filter="app">App</button>' +
    '<button type="button" aria-pressed="false" data-filter="failed">Failed</button></div>' +
    '<button class="btn btn-ghost btn-sm" type="button" id="mark-read">' + icon('i-check-all') + 'Mark all read</button></div>' +
    '<p class="sr-only" role="status" id="nc-live">3 need you. 2 tasks running.</p>' +
    '<div class="nc-body">' + GROUPS.map(groupHtml).join('') + '</div>';

  var BELL = '<div class="bell">' +
    '<button class="btn btn-ghost btn-icon" id="bell-button" type="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="nc" aria-label="Notifications: 3 need you" title="Notifications: 3 need you">' + icon('i-bell') + '</button>' +
    '<span class="bell-badge" aria-hidden="true">3</span></div>';

  var RING = '<svg class="ring" viewBox="0 0 16 16" aria-hidden="true"><circle class="trk" cx="8" cy="8" r="6"/><circle class="arc" cx="8" cy="8" r="6"/></svg>';

  // Tasks drawer rows: [class, title, hover title, owner, state, elapsed, progress cell, actions]
  var RUN = '<span class="st st-sm is-on"><svg class="i spin" aria-hidden="true"><use href="#i-loader"/></svg>Running</span>';
  var DONE = '<span class="st st-sm is-off"><svg class="i" aria-hidden="true"><use href="#i-check-circle"/></svg>Done</span>';
  var FAILED = '<span class="st st-sm is-error"><svg class="i" aria-hidden="true"><use href="#i-alert"/></svg>Failed</span>';
  var AGENT = '<span class="owner"><span class="adot"></span>Agent</span>';
  var APP = '<span class="owner"><span class="pdot"></span>App</span>';

  function taskRow(cls, title, full, owner, state, elapsed, prog, acts, elapsedTitle) {
    return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td><span class="cell-title" title="' + esc(full) + '">' + esc(title) + '</span></td>' +
      '<td>' + owner + '</td><td>' + state + '</td><td class="tnum"' + (elapsedTitle ? ' title="' + elapsedTitle + '"' : '') + '>' + elapsed + '</td><td' + (prog.charAt(0) === '<' ? '' : ' class="muted"') + '>' + prog + '</td>' +
      '<td><div class="acts">' + acts + '</div></td></tr>';
  }

  var ghost = function (label, aria) { return '<button class="btn btn-ghost btn-sm" type="button"' + (aria ? ' aria-label="' + aria + '"' : '') + '>' + label + '</button>'; };

  var DRAWER = '<div class="pane-head"><h2 id="tasks-title">Tasks</h2>' +
    '<span class="meta tnum">2 running · 1 needs you · 2 failed · 3 done today</span><span class="grow"></span>' +
    ghost('Clear finished') +
    '<button class="btn btn-ghost btn-icon btn-sm" id="tasks-close" type="button" aria-label="Hide tasks" title="Hide tasks">' + icon('i-chevron-down') + '</button></div>' +
    '<div class="pane-body"><table class="table tasks" aria-label="Running and recent tasks">' +
    '<colgroup><col style="width:214px"><col style="width:80px"><col style="width:100px"><col style="width:64px"><col style="width:116px"><col></colgroup>' +
    '<thead><tr><th scope="col">Task</th><th scope="col">Owner</th><th scope="col">State</th><th scope="col">Elapsed</th><th scope="col">Progress</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>' +
    taskRow('is-agent-item', 'Literature search', 'Literature search', AGENT, RUN, '0:41',
      '<div class="prog"><span class="progress is-agent is-indet" role="progressbar" aria-label="Literature search, length unknown"><span></span></span><span class="num"></span></div>',
      ghost('Cancel', 'Cancel literature search')) +
    taskRow('', 'Install environment fatigue-fe', 'Install environment fatigue-fe', APP, RUN, '1:12',
      '<div class="prog"><span class="progress" role="progressbar" aria-label="Install environment fatigue-fe" aria-valuemin="0" aria-valuemax="100" aria-valuenow="62"><span style="width:62%"></span></span><span class="num tnum">62%</span></div>',
      ghost('Cancel', 'Cancel installing environment fatigue-fe')) +
    taskRow('is-agent-item', 'Confirm import of 3 candidates', 'Confirm import of 3 candidates into Library ‘thesis’', AGENT,
      '<span class="st st-sm is-on">' + icon('i-bell') + 'Needs you</span>', '4:08', 'Waiting',
      '<a class="btn btn-sm btn-primary" href="library.html">Review</a>', 'Waiting for you') +
    taskRow('is-failed-item', 'Install environment fatigue-gpu', 'Install environment fatigue-gpu · network blocked by sandbox', APP, FAILED, '0:38', 'Network blocked',
      '<button class="btn btn-sm" type="button">Retry</button><a class="btn btn-ghost btn-sm" href="environments.html">View log</a>') +
    taskRow('is-failed-item', 'Run fit_sn_curve', 'Run fit_sn_curve · exit 1', APP, FAILED, '0:09', 'Exit 1',
      '<button class="btn btn-sm" type="button">Retry</button><a class="btn btn-ghost btn-sm" href="files.html">Open log</a>') +
    taskRow('', 'Build main.pdf', 'Build main.pdf', APP, DONE, '2.1 s', '—', '<a class="btn btn-ghost btn-sm" href="manuscript.html">Open PDF</a>') +
    taskRow('is-agent-item', 'Delegated sweep', 'Delegated sweep · 14 open comments summarised', AGENT, DONE, '6:20', '14 comments', '<a class="btn btn-ghost btn-sm" href="manuscript.html">Open report</a>') +
    taskRow('', 'Acquisition batch', 'Acquisition · 11 of 14 PDFs downloaded', APP, DONE, '3:05', '11 of 14', '<a class="btn btn-ghost btn-sm" href="library.html">Open list</a>') +
    '</tbody></table></div>';

  function make(tag, cls, html, attrs) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    el.innerHTML = html;
    Object.keys(attrs || {}).forEach(function (k) { el.setAttribute(k, attrs[k]); });
    return el;
  }

  function init() {
    if (document.querySelector('.bell, #bell-button')) return;

    // Icons the page's own sprite lacks go into a second hidden sprite, so every <use> resolves.
    var missing = Object.keys(SYMBOLS).filter(function (id) { return !document.getElementById(id); });
    if (missing.length) {
      var sprite = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      sprite.setAttribute('width', '0');
      sprite.setAttribute('height', '0');
      sprite.setAttribute('style', 'position:absolute');
      sprite.setAttribute('aria-hidden', 'true');
      sprite.setAttribute('focusable', 'false');
      sprite.innerHTML = '<defs>' + missing.map(function (id) { return '<symbol id="' + id + '" viewBox="0 0 24 24">' + SYMBOLS[id] + '</symbol>'; }).join('') + '</defs>';
      document.body.insertBefore(sprite, document.body.firstChild);
    }

    var end = $('.titlebar-end');
    var themeSelect = end && $('.theme-select', end);
    var bellHost = make('div', '', BELL).firstChild;
    var nc = make('section', 'nc', CENTER, { id: 'nc', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'nc-title' });
    nc.hidden = true;
    var bell;
    if (end) {
      end.insertBefore(bellHost, themeSelect || end.firstChild);
      bell = $('#bell-button');
      document.body.appendChild(nc);
    }

    if (bell) {
      var setNc = function (open) { nc.hidden = !open; bell.setAttribute('aria-expanded', open ? 'true' : 'false'); };
      bell.addEventListener('click', function () { setNc(nc.hidden); });
      document.addEventListener('click', function (e) {
        if (!nc.hidden && !nc.contains(e.target) && !bell.contains(e.target)) setNc(false);
      });

      $('#mark-read', nc).addEventListener('click', function () {
        all('#g-earlier + ul .nt', nc).forEach(function (n) {
          n.classList.add('is-read');
          var d = $('.mod-dot', n); if (d) d.parentNode.removeChild(d);
        });
      });

      var filters = all('[data-filter]', nc);
      filters.forEach(function (f) {
        f.addEventListener('click', function () {
          filters.forEach(function (o) { o.setAttribute('aria-pressed', o === f ? 'true' : 'false'); });
          var kind = f.getAttribute('data-filter');
          all('.nt', nc).forEach(function (n) {
            n.hidden = !(kind === 'all' || (kind === 'failed' ? n.hasAttribute('data-failed') : n.getAttribute('data-origin') === kind));
          });
          all('.nc-group', nc).forEach(function (g) {
            g.hidden = !all('.nt', g).some(function (n) { return !n.hidden; });
          });
        });
      });
    }

    // Running-tasks indicator, unless the page already has one
    var group = $('.statusbar > div:last-child');
    var main = $('.main');
    var drawer = null, tasksButton = null;
    if (group && !$('.ring, #tasks-button')) {
      var label = RING + '2 running';
      if (main) {
        tasksButton = make('button', 'sb-item', label, { id: 'tasks-button', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'tasks', title: 'Tasks: 2 running. Show the list' });
        drawer = make('section', 'drawer is-overlay', DRAWER, { id: 'tasks', 'aria-labelledby': 'tasks-title' });
        drawer.hidden = true;
        main.appendChild(drawer);
      } else {
        tasksButton = make('a', 'sb-item', label, { href: 'notifications.html', title: 'Tasks: 2 running. Show the list' });
      }
      var sep = make('span', 'sb-sep', '', { 'aria-hidden': 'true' });
      group.insertBefore(tasksButton, group.firstChild);
      if (group.children.length > 1) group.insertBefore(sep, tasksButton.nextSibling);
    }

    if (drawer) {
      var setTasks = function (open) { drawer.hidden = !open; tasksButton.setAttribute('aria-expanded', open ? 'true' : 'false'); };
      tasksButton.addEventListener('click', function () { setTasks(drawer.hidden); });
      $('#tasks-close', drawer).addEventListener('click', function () { setTasks(false); tasksButton.focus(); });
    }

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (bell && !nc.hidden) { nc.hidden = true; bell.setAttribute('aria-expanded', 'false'); bell.focus(); }
      else if (drawer && !drawer.hidden) { drawer.hidden = true; tasksButton.setAttribute('aria-expanded', 'false'); tasksButton.focus(); }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

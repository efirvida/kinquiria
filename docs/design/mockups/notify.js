/*
 * Kinquiria mockups: "For you", the one list of what waits and what runs (ADR-0013 decision 16, ADR-0075).
 * Loaded with defer after mockup.css and notifications.css. Injects the bell with its number and the list into the title bar,
 * and "2 running" into the status bar, which opens the same list. There is no separate list of tasks.
 * A row leads to the place; it answers here only when the question is small. A queue is one row with its number.
 * `<body data-foryou="open">` shows the list open (notifications.html). With nothing in it the list says
 * "Nothing waits for you and nothing is running." and the bell has no number.
 */
(function () {
  'use strict';

  if (document.querySelector('.bell, #bell-button')) return;

  var $ = function (s, r) { return (r || document).querySelector(s); };

  var SYMBOLS = {
    'i-alert': '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17.2v.1"/>',
    'i-bell': '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    'i-bookmark': '<path d="M7 3.5h10a1 1 0 0 1 1 1V21l-6-4-6 4V4.5a1 1 0 0 1 1-1z"/>',
    'i-box': '<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
    'i-download': '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M4 17v1a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1"/>',
    'i-library': '<path d="M4.5 4v16M9.5 4v16M14 5.5l5 14.5"/>',
    'i-tag': '<path d="M3.5 4.5a1 1 0 0 1 1-1h6.6a1 1 0 0 1 .7.3l8.4 8.4a1 1 0 0 1 0 1.4l-6.6 6.6a1 1 0 0 1-1.4 0L3.8 11.8a1 1 0 0 1-.3-.7z"/><circle cx="8" cy="8" r="1.3"/>',
    'i-settings': '<path d="M12.2 2h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.2a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.7.7l-.2.4a2 2 0 0 0 .7 2.7l.2.1a2 2 0 0 1 1 1.7v.5a2 2 0 0 1-1 1.7l-.2.1a2 2 0 0 0-.7 2.7l.2.4a2 2 0 0 0 2.7.7l.2-.1a2 2 0 0 1 2 0l.4.2a2 2 0 0 1 1 1.7v.2a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.4-.2a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.7-.7l.2-.4a2 2 0 0 0-.7-2.7l-.2-.1a2 2 0 0 1-1-1.7v-.5a2 2 0 0 1 1-1.7l.2-.1a2 2 0 0 0 .7-2.7l-.2-.4a2 2 0 0 0-2.7-.7l-.2.1a2 2 0 0 1-2 0l-.4-.2a2 2 0 0 1-1-1.7V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
    'i-list-checks': '<path d="M10.5 6H21M10.5 12H21M10.5 18H21M3 6l1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/>',
    'i-sparkle': '<path d="M11 3l1.9 5.6L18.5 10.5l-5.6 1.9L11 18l-1.9-5.6L3.5 10.5l5.6-1.9z"/><path d="M19 15.5v4M17 17.5h4"/>'
  };

  // href turns the action into a link to the page it leads to.
  var GROUPS = [
    { id: 'ask', label: 'The agent is waiting', count: 1, live: 'polite', items: [
      { origin: 'agent', icon: 'i-sparkle', title: 'May the agent connect to data.mendeley.com?', time: '4 min', meta: 'Fatigue limit, GFRP laminate', answers: ['Allow', 'Deny'], href: 'agent.html#permission' }
    ] },
    { id: 'decide', label: 'For you to decide', count: 8, live: 'polite', items: [
      { origin: 'agent', icon: 'i-sparkle', title: '2 suggestions in results.tex', time: '14 min', href: 'files-manuscript.html#review' },
      { origin: 'app', icon: 'i-library', title: '14 documents to review', time: '1 h', href: 'imports-inbox.html' },
      { origin: 'agent', icon: 'i-tag', title: '16 keywords to review', time: 'yesterday', href: 'keyword-review.html' },
      { origin: 'app', icon: 'i-bookmark', title: '3 new works, 2 changed', time: '2 h', meta: 'fatigue models, variable amplitude', href: 'discover-search.html#new' },
      { origin: 'app', icon: 'i-alert', title: 'A reference may be retracted', time: '3 d', meta: 'Haverkamp 2018: 2 claims rest on it', href: 'library.html#retraction' },
      { origin: 'app', icon: 'i-alert', title: '4 claims to look at again', time: '1 d', meta: '1 rests on a retracted source, 1 has a newer result, 1 rests on data that changed, 1 rests on a proof that changed', href: 'ledger.html' },
      { origin: 'agent', icon: 'i-sparkle', title: '3 open problems proposed', time: '', href: 'problems.html#proposed' },
      { origin: 'agent', icon: 'i-sparkle', title: '1 open problem may be another one', time: '', href: 'problems.html#same' },
      { origin: 'agent', icon: 'i-sparkle', title: '2 works proposed for open problems', time: '', href: 'problems.html' },
      { origin: 'app', icon: 'i-list-checks', title: '14 works to screen', time: '', meta: 'Cohesive zones in fatigue of bonded joints', href: 'reviews.html' }
    ] },
    { id: 'run', label: 'Working', count: 2, live: 'off', items: [
      { origin: 'agent', icon: 'i-sparkle', title: 'Literature search', time: '0:41', progress: { agent: true, label: 'Literature search, length unknown' }, cancel: 'literature search' },
      { origin: 'app', icon: 'i-box', title: 'Installing environment fatigue-fe', time: '62%', progress: { pct: 62, label: 'Installing environment fatigue-fe' }, cancel: 'installing environment fatigue-fe' }
    ] },
    { id: 'earlier', label: 'Earlier', live: 'polite', items: [
      { origin: 'app', icon: 'i-alert', failed: true, title: 'Environment fatigue-gpu was not installed', time: 'just now', meta: 'The sandbox blocked the network', href: 'environments.html' },
      { origin: 'app', icon: 'i-alert', failed: true, title: 'Looking for new works was not complete', time: '10 min', meta: 'humidity ageing: some sources did not answer. It is tried again the next day.', href: 'discover-search.html#new' },
      { origin: 'app', icon: 'i-download', title: 'Kinquiria 0.5.0 is out', time: '9:02', meta: 'You have 0.4.0', href: 'settings-about.html#update' },
      { origin: 'app', icon: 'i-download', read: true, title: '11 of 14 PDFs downloaded', time: '9:41', meta: '3 are not available', href: 'library.html#complete-done' },
      { origin: 'agent', icon: 'i-sparkle', read: true, title: 'Independent review of C-011 finished', time: '8:47', meta: '6 checks to record', href: 'reviewer-panel.html' }
    ] }
  ];

  function esc(text) {
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function icon(id) { return '<svg class="i" aria-hidden="true"><use href="#' + id + '"/></svg>'; }

  function progress(p) {
    if (p.pct == null) return '<span class="progress is-agent is-indet" role="progressbar" aria-label="' + esc(p.label) + '"><span></span></span>';
    return '<span class="progress" role="progressbar" aria-label="' + esc(p.label) + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + p.pct + '"><span style="width:' + p.pct + '%"></span></span>';
  }

  function itemHtml(n) {
    var cls = 'nt item-bar' + (n.origin === 'agent' ? ' is-agent-item' : '') + (n.failed ? ' is-failed-item' : '') + (n.read ? ' is-read' : '');
    var title = n.href ? '<a class="nt-title" href="' + n.href + '">' + esc(n.title) + '</a>' : '<p class="nt-title">' + esc(n.title) + '</p>';
    var body = '<div class="nt-top">' + title + '<span class="nt-time">' + esc(n.time) + '</span></div>' +
      (n.meta ? '<p class="nt-meta">' + esc(n.meta) + '</p>' : '') + (n.progress ? progress(n.progress) : '') +
      (n.answers ? '<div class="nt-foot">' + n.answers.map(function (a) { return '<button class="btn btn-sm" type="button">' + a + '</button>'; }).join('') + '</div>' : '');
    var trail = n.cancel ? '<button class="btn btn-sm btn-ghost nt-trail" type="button" aria-label="Cancel ' + esc(n.cancel) + '">Cancel</button>' : '';
    return '<li class="' + cls + '">' + icon(n.icon) + '<div>' + body + '</div>' + trail + '</li>';
  }

  function groupHtml(g) {
    return '<section class="nc-group" aria-labelledby="g-' + g.id + '">' +
      '<h3 class="nc-label" id="g-' + g.id + '">' + esc(g.label) +
      (g.count ? ' <span class="count">' + g.count + '</span>' : '') +
      '</h3>' +
      '<ul aria-live="' + g.live + '">' + g.items.map(itemHtml).join('') + '</ul></section>';
  }

  var CENTER = '<div class="nc-head"><h2 id="nc-title">For you</h2>' +
    '<a class="btn btn-ghost btn-icon btn-sm" href="settings-notifications.html" aria-label="Notification settings" title="Notification settings">' + icon('i-settings') + '</a></div>' +
    '<p class="sr-only" role="status" id="nc-live">9 things wait for you. 2 are running.</p>' +
    '<div class="nc-body" tabindex="0" role="group" aria-label="What waits, what runs and what happened">' + GROUPS.map(groupHtml).join('') + '</div>';

  var BELL = '<div class="bell">' +
    '<button class="btn btn-ghost btn-icon" id="bell-button" type="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="nc" aria-label="For you: 9 waiting" title="For you: 9 waiting">' + icon('i-bell') + '</button>' +
    '<span class="bell-badge" aria-hidden="true">9</span></div>';

  var RING = '<svg class="ring" viewBox="0 0 16 16" aria-hidden="true"><circle class="trk" cx="8" cy="8" r="6"/><circle class="arc" cx="8" cy="8" r="6"/></svg>';

  function make(tag, cls, html, attrs) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    el.innerHTML = html;
    Object.keys(attrs || {}).forEach(function (k) { el.setAttribute(k, attrs[k]); });
    return el;
  }

  function init() {
    // Help is in every title bar, with a project open or without one (help.js).
    var bar = $('.titlebar-end');
    if (bar && !$('#help-button')) {
      bar.insertBefore(make('button', 'btn btn-ghost btn-icon', '<svg class="i" aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8M12 17v.1"/></svg>', { id: 'help-button', type: 'button', 'aria-label': 'Help', title: 'Help (F1)' }), $('.theme-select', bar) || bar.firstChild);
      document.body.appendChild(Object.assign(document.createElement('script'), { src: 'help.js' }));
    }
    if (document.querySelector('.bell, #bell-button')) return;
    // With no project open there is no list; an empty project has nothing waiting and nothing running.
    if (!document.querySelector('.activitybar') || document.body.getAttribute('data-foryou') === 'none') return;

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
      end.insertBefore(bellHost, $('#help-button') || themeSelect || end.firstChild);
      bell = $('#bell-button');
      document.body.appendChild(nc);
    }

    if (!bell) return;
    var opener = bell;
    var setNc = function (open, from) {
      nc.hidden = !open;
      if (from) opener = from;
      [bell, running].forEach(function (b) { if (b) b.setAttribute('aria-expanded', open ? 'true' : 'false'); });
    };

    var group = $('.statusbar > div:last-child');
    var running = null;
    if (group && !$('.ring')) {
      running = make('button', 'sb-item', RING + '2 running', { id: 'running-button', type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'nc', title: '2 running. Show the list' });
      group.insertBefore(running, group.firstChild);
      if (group.children.length > 1) group.insertBefore(make('span', 'sb-sep', '', { 'aria-hidden': 'true' }), running.nextSibling);
      running.addEventListener('click', function () { setNc(nc.hidden, running); });
    }
    bell.addEventListener('click', function () { setNc(nc.hidden, bell); });
    document.addEventListener('click', function (e) {
      if (!nc.hidden && !nc.contains(e.target) && !bell.contains(e.target) && !(running && running.contains(e.target))) setNc(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !nc.hidden) { setNc(false); opener.focus(); }
    });
    if (document.body.getAttribute('data-foryou') === 'open') setNc(true);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

/*
 * Kinquiria mockups — theme selector (System / Light / Dark).
 * Loaded in <head>, without defer, so the stored theme is applied before first paint.
 * "system" removes data-theme, so the prefers-color-scheme rules in tokens.css apply.
 * Mockup convenience: ?theme=system|light|dark applies a theme for this load only.
 * The menu itself is written once, here: a page keeps an empty <div class="theme-select"></div> in
 * its titlebar and this script fills it in before wiring it.
 */
(function () {
  'use strict';

  var KEY = 'gs-theme';
  var MODES = ['system', 'light', 'dark'];
  var LABELS = { system: 'System', light: 'Light', dark: 'Dark' };
  var ICONS = { system: '#i-monitor', light: '#i-sun', dark: '#i-moon' };
  var root = document.documentElement;

  function template() {
    return '\n' +
      '        <button class="btn btn-ghost btn-icon" id="theme-button" type="button" aria-haspopup="menu" aria-expanded="false" aria-controls="theme-menu" aria-label="Theme: System" title="Theme: System"><svg class="i" aria-hidden="true"><use href="#i-monitor"/></svg></button>\n' +
      '        <div class="menu" id="theme-menu" role="menu" aria-label="Theme" hidden>\n' +
      MODES.map(function (value, index) {
        return '          <button class="menu-item" type="button" role="menuitemradio" aria-checked="' + (index === 0) + '" data-theme-value="' + value + '" tabindex="' + (index === 0 ? 0 : -1) + '"><svg class="i" aria-hidden="true"><use href="' + ICONS[value] + '"/></svg>' + LABELS[value] + '<svg class="i check" aria-hidden="true"><use href="#i-check"/></svg></button>\n';
      }).join('') +
      '        </div>\n      ';
  }

  function valid(value) { return MODES.indexOf(value) !== -1; }

  function read() {
    var query = /[?&]theme=(system|light|dark)\b/.exec(location.search);
    if (query) return query[1];
    try {
      var stored = localStorage.getItem(KEY);
      if (valid(stored)) return stored;
    } catch (e) { /* storage blocked: fall back to system */ }
    return 'system';
  }

  function apply(mode) {
    if (mode === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', mode);
  }

  function write(mode) {
    try { localStorage.setItem(KEY, mode); } catch (e) { /* ignore */ }
  }

  var mode = read();
  apply(mode);

  document.addEventListener('DOMContentLoaded', function () {
    var host = document.querySelector('.theme-select');
    if (host && !host.firstElementChild) host.innerHTML = template();
    var button = document.getElementById('theme-button');
    var menu = document.getElementById('theme-menu');
    if (!button || !menu) return;
    var items = Array.prototype.slice.call(menu.querySelectorAll('[role="menuitemradio"]'));

    function sync() {
      button.setAttribute('aria-label', 'Theme: ' + LABELS[mode]);
      button.title = 'Theme: ' + LABELS[mode];
      button.querySelector('use').setAttribute('href', ICONS[mode]);
      items.forEach(function (item) {
        var on = item.getAttribute('data-theme-value') === mode;
        item.setAttribute('aria-checked', on ? 'true' : 'false');
        item.tabIndex = on ? 0 : -1;
      });
    }

    function isOpen() { return !menu.hidden; }

    function open(focusIndex) {
      menu.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      var target = typeof focusIndex === 'number' ? focusIndex : MODES.indexOf(mode);
      items[target].focus();
    }

    function close(returnFocus) {
      menu.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      if (returnFocus) button.focus();
    }

    function choose(item) {
      mode = item.getAttribute('data-theme-value');
      apply(mode);
      write(mode);
      sync();
      close(true);
    }

    button.addEventListener('click', function () { if (isOpen()) close(false); else open(); });
    button.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowDown') { event.preventDefault(); open(0); }
      else if (event.key === 'ArrowUp') { event.preventDefault(); open(items.length - 1); }
    });

    items.forEach(function (item, index) {
      item.addEventListener('click', function () { choose(item); });
      item.addEventListener('keydown', function (event) {
        var next = null;
        if (event.key === 'ArrowDown') next = (index + 1) % items.length;
        else if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = items.length - 1;
        else if (event.key === 'Escape') { event.preventDefault(); close(true); return; }
        else if (event.key === 'Tab') { close(false); return; }
        if (next !== null) { event.preventDefault(); items[next].focus(); }
      });
    });

    document.addEventListener('click', function (event) {
      if (isOpen() && !menu.contains(event.target) && !button.contains(event.target)) close(false);
    });

    sync();
  });
})();

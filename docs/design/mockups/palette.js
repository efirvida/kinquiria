/*
 * Kinquiria mockups: search and commands (ADR-0013, ADR-0075). One box for going to a place, finding something of the
 * project, and doing something; it replaces menus nobody can remember. Opens from the title bar and with Ctrl+K or ⌘K.
 * The address of any page with #search shows it open. Typing ">" keeps only the commands.
 */
(function () {
  'use strict';
  var trigger = document.querySelector('.palette-trigger');
  if (!trigger) return;
  var DATA = [
    ['Recent', [['Okonkwo 2019', 'Reference', 'reader.html'], ['fatigue-sn-fit.ipynb', 'Notebook', 'notebook.html'], ['main.tex', 'File', 'files-manuscript.html']]],
    ['In this project', [['A stiffness-degradation model for glass-fibre adhesive joints', 'Reference', 'reader.html'], ['Spectrum loading hypotheses', 'Note', 'notes.html#note=spectrum'], ['C-004 Mean life to failure of the adhesive joints', 'Claim', 'ledger.html'], ['fatigue', 'Keyword', 'keywords.html'], ['Fatigue limit, GFRP laminate', 'Session', 'agent.html']]],
    ['Commands', [['Add a reference…', 'Library', 'library.html'], ['Search literature…', 'Library', 'discover-search.html'], ['New session', 'Agent', 'agent.html'], ['New script', 'Analysis', 'analysis.html', 'Ctrl+Alt+N'], ['Build PDF', 'Files', 'files-manuscript.html#menu-build', 'Ctrl+Alt+B'], ['Change the language…', 'Settings', 'settings-appearance.html#language'], ['Show or hide the side panel', 'View', '', 'Ctrl+B']]]
  ];
  var esc = function (s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;'); };
  var scrim = document.createElement('div');
  scrim.className = 'scrim palette-scrim';
  scrim.hidden = true;
  scrim.innerHTML = '<div class="palette" role="dialog" aria-modal="true" aria-label="Search and commands">' +
    '<input class="palette-input" type="text" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-autocomplete="list" aria-label="Search and commands" placeholder="Search the project, or type &gt; for commands" autocomplete="off" spellcheck="false">' +
    '<div class="palette-list" id="palette-list" role="listbox" aria-label="Results"></div>' +
    '<p class="palette-empty" role="status" hidden></p></div>';
  document.body.appendChild(scrim);
  var input = scrim.querySelector('input'), list = scrim.querySelector('.palette-list'), empty = scrim.querySelector('.palette-empty');
  var at = 0;

  function draw() {
    var raw = input.value.trim().toLowerCase(), only = raw.charAt(0) === '>', q = only ? raw.slice(1).trim() : raw, n = 0;
    list.innerHTML = DATA.map(function (g, gi) {
      if (only ? gi !== 2 : (raw === '' ? gi === 1 : gi === 0)) return '';
      var rows = g[1].filter(function (r) { return !q || r[0].toLowerCase().indexOf(q) !== -1; });
      if (!rows.length) return '';
      return '<div role="group" aria-labelledby="pg-' + gi + '"><div class="palette-group" id="pg-' + gi + '">' + g[0] + '</div>' + rows.map(function (r) {
        return '<div class="palette-row" role="option" aria-selected="false" id="po-' + (n++) + '" data-href="' + r[2] + '"><span class="palette-name">' + esc(r[0]) + '</span><span class="palette-kind">' + r[1] + '</span>' + (r[3] ? '<kbd>' + r[3] + '</kbd>' : '') + '</div>';
      }).join('') + '</div>';
    }).join('');
    empty.hidden = n > 0;
    list.hidden = n === 0;
    empty.textContent = n ? '' : 'Nothing in this project matches “' + input.value + '”.';
    mark(0);
  }
  function mark(i) {
    var rows = list.querySelectorAll('.palette-row');
    if (!rows.length) { input.removeAttribute('aria-activedescendant'); return; }
    at = (i + rows.length) % rows.length;
    rows.forEach(function (r, k) { r.setAttribute('aria-selected', String(k === at)); });
    input.setAttribute('aria-activedescendant', rows[at].id);
    rows[at].scrollIntoView({ block: 'nearest' });
  }
  function run(row) { if (row && row.dataset.href) location.href = row.dataset.href; else close(); }
  function open() { scrim.hidden = false; input.value = ''; draw(); input.focus(); }
  function close() { scrim.hidden = true; trigger.focus(); }
  trigger.addEventListener('click', open);
  input.addEventListener('input', draw);
  list.addEventListener('click', function (e) { run(e.target.closest('.palette-row')); });
  scrim.addEventListener('mousedown', function (e) { if (e.target === scrim) { e.preventDefault(); close(); } });
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); if (scrim.hidden) open(); else close(); return; }
    if (scrim.hidden) return;
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); mark(at + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); mark(at - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); run(list.querySelectorAll('.palette-row')[at]); }
    else if (e.key === 'Tab') e.preventDefault();
  }, true);
  if (location.hash === '#search') open();
})();

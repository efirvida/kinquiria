/*
 * Kinquiria mockups: help (ADR-0109). F1 opens it in every screen, and so does the button of the title bar: the guide of the
 * place, on the web site, and every command of the place with its keys; after them, the ones that work everywhere. The
 * address of any page with #f1 shows it open (and notebook.html#keys, from the notebook's own menu and Ctrl+Shift+H).
 * ?network=none shows it with no network. Loaded by notify.js.
 */
(function () {
  'use strict';
  var KEYS = {
    agent: [
      ['Agent', [['Send', 'Enter'], ['New line', 'Shift+Enter'], ['Name something of the project', '@']]],
    ],
    files: [
      ['Files', [['New file…', 'Ctrl+N'], ['Open to the side', 'Ctrl+Enter'], ['Rename…', 'F2'], ['Delete…', 'Del'], ['Select more files', 'Shift+↑  Shift+↓'], ['Copy, cut, paste', 'Ctrl+C  Ctrl+X  Ctrl+V'], ['Put back what was moved', 'Ctrl+Z'], ['Copy path', 'Ctrl+Alt+C'], ['Search in files…', 'Ctrl+Shift+F'], ['Save', 'Ctrl+S'], ['Close the file', 'Ctrl+W'], ['Open again the file closed', 'Ctrl+Shift+T'], ['The file read before', 'Ctrl+Tab'], ['The file beside', 'Ctrl+PgUp  Ctrl+PgDn'], ['Show it on both sides', 'Ctrl+\\'], ['Fit the picture, real size', 'Ctrl 0  Ctrl 1']]],
      ['Text and code', [['Find and replace', 'Ctrl+F'], ['Go to line…', 'Ctrl+G'], ['Go to a place by its name', 'Ctrl+Shift+O'], ['Change every one like this', 'Ctrl+F2'], ['Wrap long lines', 'Alt+Z'], ['Undo, redo', 'Ctrl+Z  Ctrl+Shift+Z'], ['Paste without format', 'Ctrl+Shift+V'], ['Tab leaves the text', 'Ctrl+M']]],
      ['Manuscript', [['Build now', 'Ctrl+Alt+B'], ['Show or hide the PDF', 'Ctrl+Alt+V'], ['Show in the PDF', 'Ctrl+Alt+J'], ['Cite a reference', 'Ctrl+Alt+C'], ['Comment…', 'Ctrl+Alt+M'], ['Keep a private note', 'Ctrl+Alt+N'], ['Comment out with %', 'Ctrl+/'], ['Bold, italic', 'Ctrl+B  Ctrl+I'], ['Reply to the comment', 'R'], ['Go to where it is defined', 'F12'], ['Look at it here', 'Alt+F12'], ['Find where it is used', 'Shift+F12'], ['Rename the label…', 'F2']]],
    ],
    library: [
      ['Library', [['Reference above, below', '↑  ↓'], ['Select more references', 'Shift+↑  Shift+↓'], ['Select them all', 'Ctrl+A'], ['Open the reference', 'Enter'], ['Edit its details', 'E'], ['Copy its citation', 'Ctrl+C'], ['Take it out of the library…', 'Del']]],
    ],
    reader: [
      ['Reader', [['Find in the document', 'Ctrl+F'], ['Page before, after', 'PgUp  PgDn'], ['Zoom in, out', 'Ctrl +  Ctrl −'], ['Fit page', 'Ctrl 0'], ['Move the page with the hand', 'H']]],
    ],
    discover: [
      ['Results', [['Result above, below', '↑  ↓'], ['Relevant, unclear, not relevant', 'R  U  N']]],
    ],
    maps: [
      ['Notes', [['New note…', 'N'], ['Open the note', 'Enter'], ['Rename…', 'F2'], ['Delete…', 'Del'], ['Save', 'Ctrl+S']]],
      ['Maps', [['Select, write, connect', 'V  N  C'], ['Open or edit the card', 'Enter'], ['Move the card', '↑  ↓  ←  →'], ['Take the card out', 'Del'], ['Copy, paste a card', 'Ctrl+C  Ctrl+V'], ['Group', 'Ctrl+G'], ['Bring forward', ']'], ['Zoom in, out', '+  -'], ['Fit view', '0']]],
    ],
    notebook: [
      ['Run', [['Run the cell', 'Ctrl+Enter'], ['Run it and go on', 'Shift+Enter'], ['Run it and add one below', 'Alt+Enter'], ['Interrupt', 'I  I'], ['Restart', '0  0']]],
      ['Move and select', [['Cell above, below', '↑ ↓  or  K J'], ['Select more cells', 'Shift+↑  Shift+↓'], ['Select to the top, the end', 'Shift+Home  Shift+End'], ['Select all cells', 'Ctrl+A'], ['Write in the cell', 'Enter'], ['Leave the cell', 'Esc  or  Ctrl+M']]],
      ['Add and change', [['Code above, below', 'A  B'], ['Heading above, below', 'Shift+A  Shift+B'], ['Make it code, text, plain', 'Y  M  R'], ['Make it a heading', '1 … 6'], ['Split at the cursor', 'Ctrl+Shift+-'], ['Merge the selected cells', 'Shift+M'], ['Merge with the one above', 'Ctrl+Backspace'], ['Merge with the one below', 'Ctrl+Shift+M']]],
      ['Edit cells', [['Cut, copy', 'X  C'], ['Paste below, above', 'V  Shift+V'], ['Delete', 'D  D'], ['Undo, redo', 'Z  Shift+Z'], ['Move up, down', 'Ctrl+Shift+↑  ↓']]],
      ['Show and hide', [['Output of the cell', 'O'], ['Scroll a long output', 'Shift+O'], ['Line numbers', 'Shift+L'], ['Text beside its source', 'Shift+R'], ['Fold, unfold a heading', '←  →'], ['Fold, unfold all headings', 'Ctrl+Shift+←  →']]],
      ['While writing', [['Complete, or indent', 'Tab'], ['Help on a function, or less indent', 'Shift+Tab'], ['Save the notebook', 'Ctrl+S']]],
      ['Scripts', [['New script', 'Ctrl+Alt+N'], ['Run the file', 'F5'], ['Run this block', 'Ctrl+Enter'], ['Run block and go on', 'Shift+Enter'], ['Run selection or line', 'F9']]],
    ],
    everywhere: [
      ['Everywhere', [['Search everything', 'Ctrl+K'], ['Commands', 'Ctrl+Shift+P'], ['Help', 'F1'], ['Settings', 'Ctrl+,'], ['Back, forward', 'Alt+←  Alt+→'], ['Show or hide the side panel', 'Ctrl+B'], ['Show or hide the dock', 'Ctrl+J'], ['Everything larger, smaller', 'Ctrl +  Ctrl −'], ['Normal size', 'Ctrl 0']]],
    ],
  };
  // The place: its keys, the page of its guide and what the guide teaches.
  var PLACES = {
    agent: ['agent', 'agent', 'How to work with the agent'],
    files: ['files', 'write-a-paper', 'How to write a paper'],
    library: ['library', 'library', 'How to organise your references'],
    reader: ['reader', 'read-and-annotate', 'How to read and annotate'],
    discover: ['discover', 'find-literature', 'How to find literature'],
    notes: ['maps', 'maps-and-notes', 'How to use notes and maps'],
    analysis: ['notebook', 'analyse-data', 'How to analyse data'],
    claims: ['', 'claims', 'How to keep claims and their evidence'],
    other: ['', 'first-hour', 'Your first hour']
  };
  var file = location.pathname.split('/').pop(), nav = document.querySelector('.activitybar');
  var current = nav ? nav.getAttribute('data-current') : '';
  var place = PLACES[/^reader/.test(file) ? 'reader' : /^discover/.test(file) ? 'discover' : file === 'start.html' ? 'other' : current] || PLACES.other;
  var notebook = document.body.getAttribute('data-kind') === 'notebook';
  var online = !/network=none/.test(location.search);
  var esc = function (s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;'); };
  // The page may not have this drawing among its own.
  if (!document.getElementById('i-external')) document.body.insertAdjacentHTML('beforeend', '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><symbol id="i-external" viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></symbol></svg>');
  var out = '<svg class="i i-sm" aria-hidden="true"><use href="#i-external"/></svg>';
  var guide = function (page, name) { return '<button class="btn btn-sm" type="button"' + (online ? ' title="Opens in your browser" data-page="https://kinquiria.vercel.app' + page + '"' : ' title="There is no network" aria-disabled="true"') + '>' + name + out + '</button>'; };
  // What the menus of the place offer, besides what has its keys above: the application reads it from the menus themselves.
  var HERE = {
    claims: ['New claim', 'New open problem', 'Study plan', 'Sort by number', 'Save this view…'],
    analysis: ['New script', 'New notebook', 'Manage environments…', 'Other computers…'],
    library: ['Add a reference…', 'Import references (.bib, .ris)…', 'Import from Zotero…', 'Import a folder of PDFs…', 'Systematic review…', 'Manage libraries…'],
    files: ['New file…', 'New folder…', 'New script', 'New notebook', 'New figure of several panels…', 'Fold all folders']
  };
  var here = (HERE[current] || []).map(function (name) { return [name, '']; });
  var groups = (KEYS[place[0]] || []).concat(here.length ? [['What you can do here', here]] : [], KEYS.everywhere);
  var scrim = document.createElement('div'), from = null;
  scrim.className = 'scrim';
  scrim.hidden = true;
  scrim.innerHTML = '<div class="dialog modal help-dialog" role="dialog" aria-modal="true" aria-labelledby="help-title">' +
    '<button class="btn btn-ghost btn-icon btn-sm dialog-close" type="button" aria-label="Close" title="Close"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' +
    '<h2 class="dialog-title" id="help-title">Help</h2>' +
    '<div class="help-guides">' + guide('/help/' + place[1], place[2]) + guide('/tutorials', 'Tutorials') + guide('/help', 'All the help') + '</div>' +
    (online ? '' : '<p class="dialog-note">The guides are on the web, and there is no network.</p>') +
    (notebook ? '<p class="dialog-note">The keys of JupyterLab. Those of one letter work when you are not writing in a cell: press Esc first.</p>' : '') +
    '<div class="field dialog-field"><svg class="i" aria-hidden="true" viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg><label class="sr-only" for="keys-q">Find a command</label><input class="input" id="keys-q" type="search" placeholder="Find a command"></div>' +
    '<p class="dialog-note"><kbd>Ctrl+Shift+P</kbd> does any of them by its name, from any place.</p>' +
    '<div class="help-keys" tabindex="0" role="region" aria-label="Commands and keys"><div class="help-cols">' + groups.map(function (g) {
      return '<section><h3 class="section-label">' + g[0] + '</h3><dl>' + g[1].map(function (r) {
        return '<div><dt>' + r[0] + '</dt>' + (r[1] ? '<dd>' + r[1].split('  ').map(function (k) { return k === 'or' ? k : '<kbd>' + esc(k) + '</kbd>'; }).join(' ') + '</dd>' : '') + '</div>';
      }).join('') + '</dl></section>';
    }).join('') + '</div><p class="meta" hidden>No command matches.</p></div></div>';
  document.body.appendChild(scrim);
  var input = scrim.querySelector('input'), all = function (sel, root) { return Array.prototype.slice.call(root.querySelectorAll(sel)); };
  function open() { from = document.activeElement; scrim.hidden = false; input.focus(); }
  function close() { scrim.hidden = true; if (from && from.focus) from.focus(); }
  input.addEventListener('input', function () {
    var q = input.value.trim().toLowerCase(), sections = all('.help-cols section', scrim);
    sections.forEach(function (s) { var rows = all('dl > div', s); rows.forEach(function (r) { r.hidden = r.textContent.toLowerCase().indexOf(q) === -1; }); s.hidden = rows.every(function (r) { return r.hidden; }); });
    scrim.querySelector('.meta').hidden = sections.some(function (s) { return !s.hidden; });
  });
  scrim.querySelector('.dialog-close').addEventListener('click', close);
  all('[data-page]', scrim).forEach(function (b) { b.addEventListener('click', function () { window.open(b.dataset.page, '_blank', 'noopener'); }); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'F1') { e.preventDefault(); open(); return; }
    if (scrim.hidden || e.key !== 'Tab') return;
    var stops = all('button, input, [tabindex="0"]', scrim), first = stops[0], last = stops[stops.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }, true);
  window.Help = { open: open };
  var button = document.getElementById('help-button');
  if (button) button.addEventListener('click', open);
  if (location.hash === '#f1' || (notebook && location.hash === '#keys')) open();
})();

/* Files: ONE source for what every page of Files shares (files.html, files-text.html, files-media.html,
   files-manuscript.html, submission-check.html). Loaded in <head> after theme.js, shared-ui.js and menu.js.

     Files.chrome()                 the icons. Called at the start of <body>.
     Files.side(aside)              the side panel: files in folded folders, "+", "…", search in files, the outline.
                                    data-open: path of the open file. data-outline: the open text has an outline.
     Files.dock(aside)              Agent, Details and Review. The page gives the panels; the Agent panel is written here.
     Files.menu(rows, label)        one menu for "…", for a button and for a right-click. At most 8 rows, one level of submenu.
     Files.popup(button, rows, label)      opens it under a button.   Files.context(target, rows, label)   on a right-click.
     Files.ask({...})               the application's question: one corner Close, and the answers.
     Files.leave(place, href)       before going to another place, with "Remember my choice" (ADR-0060 4b).
     Files.say(text)                what an action of the mockup would have done, in the status bar.
     Files.field({...})             the one field a name is typed in: `at` a row of the tree, or over it for what is no file (set by Files.side).
     Files.compare(main, {...})     another text beside the open one: what differs, in place of the viewer.
     Files.used([[icon, words]])  in the details of a file: what names it, or rests on it.
     Files.original(name, on)      in the details of a data file: it is kept as it came.
     Files.split(main, {...})       a second file beside the open one.
     Files.states({ name: fn })     states of a page by #address; the first one is the default. */
(() => {
  const ICONS = {
    maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
    'hand': '<path d="M18 11V6a2 2 0 0 0-4 0M14 10V4a2 2 0 0 0-4 0v2M10 10.5V6a2 2 0 0 0-4 0v8M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-6-2.3l-3.6-3.6a2 2 0 0 1 2.8-2.8L7 15"/>',
    'text-cursor': '<path d="M17 22h-1a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4h1"/><path d="M7 22h1a4 4 0 0 0 4-4v-1"/><path d="M7 2h1a4 4 0 0 1 4 4v1"/>',
    'highlighter': '<path d="M14.5 5.5l4 4-7.5 7.5H7v-4z"/><path d="M12.5 7.5l4 4M4 20.5h9"/>',
    'sticky-note': '<path d="M5 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v9l-5 6H7a2 2 0 0 1-2-2z"/><path d="M14 20v-4a2 2 0 0 1 2-2h3M9 8.5h6M9 12h3"/>',
    layers: '<path d="M12 3.5l9 4.5-9 4.5L3 8z"/><path d="M3 12.5l9 4.5 9-4.5M3 16.5l9 4.5 9-4.5"/>',
    'panel-right': '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M15 4.5v15"/>',
    'text-quote': '<path d="M17 6H3M21 12H8M21 18H8M3 12v6"/>',
    'hash': '<path d="M5 9h14M5 15h14M10 4l-2 16M16 4l-2 16"/>',
    'monitor': '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M8.5 20h7M12 16.5V20"/>',
    'sun': '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    'moon': '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
    'alert': '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17.2v.1"/>',
    'arrow-down': '<path d="M12 5v14M6 13l6 6 6-6"/>',
    'arrow-up': '<path d="M12 19V5M6 11l6-6 6 6"/>',
    'arrow-left': '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    'arrow-right': '<path d="M5 12h14M13 6l6 6-6 6"/>',
    'bar-chart': '<path d="M6 20v-5M12 20V6M18 20v-9"/>',
    'book-open': '<path d="M12 6.5C10.5 5 8 4.5 3 4.5v14c5 0 7.5.5 9 2 1.5-1.5 4-2 9-2v-14c-5 0-7.5.5-9 2z"/><path d="M12 6.5v14"/>',
    'box': '<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
    'check': '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    'check-circle': '<circle cx="12" cy="12" r="9"/><path d="M8 12.3l2.8 2.8L16 9.5"/>',
    'check-square': '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 12.3l2.5 2.5 4.5-5"/>',
    'chevron-down': '<path d="M6 9l6 6 6-6"/>',
    'chevron-left': '<path d="M15 6l-6 6 6 6"/>',
    'chevron-right': '<path d="M9 6l6 6-6 6"/>',
    'circle-dashed': '<circle cx="12" cy="12" r="9" stroke-dasharray="3.2 3.4"/>',
    'clock': '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    'columns': '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9.3 4.5v15M14.7 4.5v15"/>',
    'comment': '<path d="M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4z"/>',
    'copy': '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3"/>',
    'corner-down': '<path d="M5 5v6a3 3 0 0 0 3 3h11M15 10l4 4-4 4"/>',
    'cpu': '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9 2.5v3.5M15 2.5v3.5M9 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5"/>',
    'cursor': '<path d="M5.5 3.5l13 7.2-5.6 1.7 3.4 6.1-2.4 1.4-3.4-6.1-4 4z"/>',
    'diff': '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M12 8v6M9 11h6M9 16.5h6"/>',
    'download': '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
    'external': '<path d="M14 4h6v6M20 4l-8.5 8.5M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
    'eye-off': '<path d="M3 3l18 18M10.6 6.2A9.5 9.5 0 0 1 12 6c5 0 8.5 4 9.5 6a12 12 0 0 1-2.6 3.3M6.6 7.6C4.6 9 3.2 10.9 2.5 12c1 2 4.5 6 9.5 6 1.5 0 2.8-.4 4-.9M10 10a2.5 2.5 0 0 0 3.4 3.4"/>',
    'file': '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
    'file-code': '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M10 12.5l-2 2 2 2M14 12.5l2 2-2 2"/>',
    'file-down': '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 11.5v5.5M9.5 14.8l2.5 2.5 2.5-2.5"/>',
    'file-plus': '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 11v6M9 14h6"/>',
    'file-text': '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6M9 9h2"/>',
    'filter': '<path d="M3.5 5h17l-6.5 7.8V19l-4 2v-8.2z"/>',
    'flag': '<path d="M6 21V4M6 4.5h11l-2 4 2 4H6"/>',
    'folder': '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    'folder-open': '<path d="M3 18V6a1.5 1.5 0 0 1 1.5-1.5H9l2 2.5h6.5A1.5 1.5 0 0 1 19 8.5V10"/><path d="M3.2 18.6l2.1-7.4a1.6 1.6 0 0 1 1.5-1.2H21a.8.8 0 0 1 .8 1l-2 7.2a1.6 1.6 0 0 1-1.5 1.2H4.2"/>',
    'folder-plus': '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 11v5M9.5 13.5h5"/>',
    'hammer': '<path d="M5 20l8-8M11.5 5.5l5-2 4 4-2 5-3-1-1.5 1.5-4.5-4.5L10.5 7z"/>',
    'help': '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8M12 17v.1"/>',
    'history': '<path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5M4 4.5v4h4M12 8v4.5l3 1.8"/>',
    'image': '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M20.5 16l-4.5-4.5L7 19.5"/>',
    'info': '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.2M12 7.8v.1"/>',
    'library': '<path d="M4.5 4v16M9.5 4v16M14 5.5l5 14.5"/>',
    'link': '<path d="M10 14a4 4 0 0 0 5.5.5l3-3a4 4 0 0 0-5.7-5.6l-1 1M14 10a4 4 0 0 0-5.5-.5l-3 3a4 4 0 0 0 5.7 5.6l1-1"/>',
    'link-off': '<path d="M10 14a4 4 0 0 0 5.5.5l3-3a4 4 0 0 0-5.7-5.6l-1 1M14 10a4 4 0 0 0-5.5-.5l-3 3a4 4 0 0 0 5.7 5.6l1-1M4 4l16 16"/>',
    'list-checks': '<path d="M10.5 6H21M10.5 12H21M10.5 18H21M3 6l1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/>',
    'list-tree': '<path d="M4 5h4M4 5v10a2 2 0 0 0 2 2h2M4 10h4M11 5h9M11 10h9M11 17h9"/>',
    'lock': '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    'minus-circle': '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',
    'more': '<circle cx="5.5" cy="12" r="1.2" style="fill:currentColor;stroke:none"/><circle cx="12" cy="12" r="1.2" style="fill:currentColor;stroke:none"/><circle cx="18.5" cy="12" r="1.2" style="fill:currentColor;stroke:none"/>',
    'network': '<circle cx="12" cy="5" r="2"/><circle cx="5" cy="19" r="2"/><circle cx="19" cy="19" r="2"/><path d="M12 7v4.5M12 11.5l-6 5.5M12 11.5l6 5.5"/>',
    'note': '<path d="M5 4.5h14a1 1 0 0 1 1 1V14l-6 6H5a1 1 0 0 1-1-1V5.5a1 1 0 0 1 1-1z"/><path d="M14 20v-5a1 1 0 0 1 1-1h5M8 9h8M8 12.5h4"/>',
    'notebook': '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3v18M12.5 8h3.5M12.5 12h3.5"/>',
    'paperclip': '<path d="M20 11.5l-7.8 7.8a5 5 0 0 1-7-7l8.2-8.2a3.3 3.3 0 0 1 4.7 4.7l-8.3 8.2a1.7 1.7 0 0 1-2.4-2.4l7.6-7.6"/>',
    'pencil': '<path d="M4 20l4-1L19.5 7.5a2.1 2.1 0 0 0-3-3L5 16z"/><path d="M14.5 6.5l3 3"/>',
    'pin': '<path d="M9 4.5h6M10 4.5v5L7 13h10l-3-3.5v-5M12 13v6.5"/>',
    'play': '<path d="M7.5 5l11 7-11 7z"/>',
    'plus': '<path d="M12 5v14M5 12h14"/>',
    'quote': '<path d="M6.5 7.5h4v5a4 4 0 0 1-4 4M14.5 7.5h4v5a4 4 0 0 1-4 4"/>',
    'refresh': '<path d="M20 11a8 8 0 0 0-14-4L4 9M4 5v4h4M4 13a8 8 0 0 0 14 4l2-2M20 19v-4h-4"/>',
    'scatter': '<circle cx="6" cy="7" r="2"/><circle cx="17.5" cy="6" r="1.5"/><circle cx="14" cy="16" r="3"/><circle cx="5.5" cy="18" r="1.3"/><path d="M7.8 7.6l4.4 6.4M15.6 7.3l-1 5.6M6.7 17.5l4.3-.9"/>',
    'search': '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    'sort': '<path d="M8 5v14M4.5 15.5L8 19l3.5-3.5M16 19V5M12.5 8.5L16 5l3.5 3.5"/>',
    'sparkle': '<path d="M11 3l1.9 5.6L18.5 10.5l-5.6 1.9L11 18l-1.9-5.6L3.5 10.5l5.6-1.9z"/><path d="M19 15.5v4M17 17.5h4"/>',
    'split': '<path d="M12 21v-8M12 13L6.5 7M12 13l5.5-6M6.5 7H10M6.5 7v3.5M17.5 7H14M17.5 7v3.5"/>',
    'square': '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/>',
    'table': '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 10h17M3.5 14.5h17M9.5 10v9.5"/>',
    'line': '<path d="M5 19L19 5"/><circle cx="5" cy="19" r="1.6"/><circle cx="19" cy="5" r="1.6"/>',
    'curve': '<path d="M4 18C8 18 8 6 13 6s4 5 7 5"/>',
    'ruler': '<path d="M3.500 15.500l12-12 5 5-12 12z"/><path d="M7 12l2 2M10 9l2 2M13 6l2 2"/>',
    'target': '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8"/>',
    'terminal': '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M7 10l3 2.5L7 15M12.5 15H17"/>',
    'trash': '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4L17.5 7M10 11v6M14 11v6"/>',
    'type': '<path d="M5 7.5V5h14v2.5M12 5v14M9 19h6"/>',
    'undo': '<path d="M4 9h10a6 6 0 0 1 0 12H8M4 9l4-4M4 9l4 4"/>',
    'upload': '<path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
    'user': '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
    'users': '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19.5c.4-3.2 2.8-5 6-5s5.6 1.8 6 5M16 5.6a3.2 3.2 0 0 1 0 5.8M18 14.8c1.7.6 2.8 2.1 3 4.7"/>',
    'x': '<path d="M6 6l12 12M18 6L6 18"/>',
    'x-circle': '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>',
    'code': '<path d="M8 8l-4.5 4L8 16M16 8l4.5 4L16 16M13.5 5l-3 14"/>',
    'bold': '<path d="M7 5h6a3.500 3.500 0 0 1 0 7H7zM7 12h7a3.500 3.500 0 0 1 0 7H7z"/>',
    'italic': '<path d="M10 5h8M6 19h8M14 5l-4 14"/>',
    'list': '<path d="M9 6h12M9 12h12M9 18h12"/><circle cx="4" cy="6" r=".8"/><circle cx="4" cy="12" r=".8"/><circle cx="4" cy="18" r=".8"/>',
    'list-numbers': '<path d="M10 6h11M10 12h11M10 18h11M3.500 4.500L5 4v5M3.500 9h3M3.500 15.200c.6-1 2.800-.9 2.800.5 0 1.200-2.800 2-2.800 3.300h3"/>',
    'sigma': '<path d="M18 5H6.500l5.500 7-5.500 7H18"/>',
    'git-branch': '<path d="M6 3.5v12"/><circle cx="18" cy="6.5" r="2.5"/><circle cx="6" cy="18" r="2.5"/><path d="M18 9a8.5 8.5 0 0 1-8.5 8.5"/>',
    'layers': '<path d="M12 3.5l9 4.5-9 4.5L3 8z"/><path d="M3 12.5l9 4.5 9-4.5M3 16.5l9 4.5 9-4.5"/>',
    'map': '<path d="M9 4.5L3.5 6.5v13L9 17.5l6 2 5.5-2v-13L15 6.5zM9 4.5v13M15 6.5v13"/>'
  };
  const icon = (id, cls = '') => `<svg class="i ${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
  const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];

  function chrome() {
    document.body.insertAdjacentHTML('afterbegin', '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">'
      + '<symbol id="mark" viewBox="0 0 24 24" data-brand="kinquiria-k"><image href="assets/kinquiria-icon-light.png" width="24" height="24" style="display:var(--mark-light)"/><image href="assets/kinquiria-icon-dark.png" width="24" height="24" style="display:var(--mark-dark)"/></symbol>'
      + Object.keys(ICONS).map((id) => `<symbol id="i-${id}" viewBox="0 0 24 24">${ICONS[id]}</symbol>`).join('') + '</svg>');
  }

  /* ---------- Status line ---------- */
  let sayTimer;
  function say(text) {
    let msg = $('#sb-msg');
    if (!msg) { msg = el('<span class="sb-msg" id="sb-msg" role="status" hidden></span>'); $('.statusbar > div').append(msg); }
    msg.textContent = text; msg.hidden = false;
    clearTimeout(sayTimer); sayTimer = setTimeout(() => { msg.hidden = true; }, 4000);
  }

  /* ---------- Menus ----------
     A row: { label, icon, key, run, href, sub: [rows], checked, radio, agent, danger, hint }. '-' is a separator. */
  let session = null, opener = null;
  function build(rows, label) {
    const menu = el(`<div class="menu fx-menu" role="menu" aria-label="${esc(label)}"></div>`);
    rows.filter(Boolean).forEach((row) => {
      if (row === '-') { menu.append(el('<div class="menu-sep" role="separator"></div>')); return; }
      const role = row.radio ? 'menuitemradio' : row.checked !== undefined ? 'menuitemcheckbox' : 'menuitem';
      const state = row.checked !== undefined ? ` aria-checked="${row.checked}"` : '';
      const mark = row.checked === undefined ? '' : `<span class="fx-tick">${row.checked ? icon('check') : ''}</span>`;
      const item = el(`<button class="menu-item" type="button" role="${role}"${state}${row.sub ? ' aria-haspopup="menu" aria-expanded="false"' : ''}>`
        + `${mark}${row.icon ? icon(row.icon, row.agent ? 'ico-agent' : '') : ''}<span class="grow">${row.html || esc(row.label)}</span>`
        + `${row.hint ? `<span class="hint">${esc(row.hint)}</span>` : ''}${row.key ? `<span class="hint">${esc(row.key)}</span>` : ''}${row.sub ? icon('chevron-right', 'i-sm fx-sub') : ''}</button>`);
      if (row.danger) item.classList.add('is-danger');
      if (row.sub) {
        const host = el('<div class="fx-host" role="none"></div>');
        const sub = build(row.sub, row.label); sub.hidden = true; sub.classList.add('is-sub');
        host.append(item, sub); menu.append(host);
        const open = (on) => { $$(':scope > .fx-host > .menu', menu).forEach((m) => { m.hidden = true; m.previousElementSibling.setAttribute('aria-expanded', 'false'); });
          if (on) { sub.hidden = false; sub.classList.remove('is-left', 'is-high'); item.setAttribute('aria-expanded', 'true');
            const r = sub.getBoundingClientRect(); if (r.right > innerWidth - 6) sub.classList.add('is-left'); if (r.bottom > innerHeight - 6) sub.classList.add('is-high'); } };
        item.openSub = open;
        item.addEventListener('mouseenter', () => open(true));
        item.addEventListener('click', () => { open(true); $('.menu-item', sub).focus(); });
      } else {
        item.addEventListener('mouseenter', () => $$(':scope > .fx-host > .menu', menu).forEach((m) => { m.hidden = true; m.previousElementSibling.setAttribute('aria-expanded', 'false'); }));
        if (row.reason) { item.setAttribute('aria-disabled', 'true'); item.title = row.reason; }
        item.addEventListener('click', () => { if (row.reason) return; closeMenu(true); if (row.run) row.run(); else if (row.href) location.href = row.href; else say(row.say || row.label.replace(/…$/, '')); });
        menu.append(item);
      }
    });
    return menu;
  }
  function closeMenu(refocus) { if (session) session.close(refocus); }
  function show(menu, back, x, y, anchor) {
    if (!session) session = Menu.session({ onClose: () => { if (opener) opener.setAttribute('aria-expanded', 'false'); opener = null; } });
    session.open(menu, back, { keys: { on: 'menu', handler: (event) => {
      const list = event.target.closest('.menu'), depth = list && list.classList.contains('is-sub') ? 1 : 0;
      const rows = $$(':scope > .menu-item, :scope > .fx-host > .menu-item', list || menu);
      Menu.key(event, { rows, active: document.activeElement, depth, hasSub: (r) => !!r.openSub, openSub: (r) => { r.openSub(true); $('.menu-item', r.nextElementSibling).focus(); },
        closeSub: () => { list.hidden = true; list.previousElementSibling.setAttribute('aria-expanded', 'false'); list.previousElementSibling.focus(); }, closeAll: closeMenu, activate: (r) => r.click(), escape: 'sub' });
    } } });
    Menu.place(menu, x, y, { anchor });
    const first = $('.menu-item', menu); if (first) first.focus({ preventScroll: true });
  }
  function popup(button, rows, label) {
    button.setAttribute('aria-haspopup', 'menu'); button.setAttribute('aria-expanded', 'false');
    const open = () => {
      if (opener === button) { closeMenu(true); return; }
      const r = button.getBoundingClientRect(), menu = build(typeof rows === 'function' ? rows() : rows, label || button.getAttribute('aria-label') || button.textContent.trim());
      const up = r.top > innerHeight / 2;
      show(menu, button, r.left, r.bottom + 4);
      if (r.left + menu.offsetWidth > innerWidth - 6) menu.style.left = `${r.right - menu.offsetWidth}px`;
      if (up) menu.style.top = `${r.top - menu.offsetHeight - 4}px`;
      opener = button; button.setAttribute('aria-expanded', 'true');
    };
    button.addEventListener('pointerdown', (event) => { if (opener === button) { event.stopPropagation(); } });
    button.addEventListener('click', open);
    return open;
  }
  function contextAt(target, rows, label, x, y) {
    const r = target.getBoundingClientRect();
    show(build(rows, label), document.activeElement === document.body ? null : document.activeElement, x || r.left + 24, y || r.bottom - 4);
  }
  /* rows(event) returns { rows, label } or null. The Menu key and Shift+F10 open the same menu as the right button. */
  function context(root, rows) {
    const at = (event, target, x, y) => { const m = rows(target); if (!m) return; event.preventDefault(); contextAt(target, m.rows, m.label, x, y); };
    root.addEventListener('contextmenu', (event) => at(event, event.target, event.clientX, event.clientY));
    root.addEventListener('keydown', (event) => { if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) at(event, event.target); });
  }

  /* ---------- Questions ---------- */
  function ask({ title, note, body = '', error, actions, wide }) {
    $$('.fx-ask').forEach((d) => d.remove());
    const scrim = el(`<div class="scrim fx-ask" hidden><div class="dialog modal is-modal close-ask${wide ? (wide === 'look' ? ' is-look' : ' is-wide') : ''}" role="${wide ? 'dialog' : 'alertdialog'}" aria-modal="true" aria-labelledby="fx-ask-title"${note ? ' aria-describedby="fx-ask-note"' : ''}>`
      + `<button class="btn btn-ghost btn-icon btn-sm dialog-close" type="button" aria-label="Close" title="Close">${icon('x')}</button>`
      + `<h2 class="dialog-title" id="fx-ask-title">${title}</h2>${note ? `<p class="dialog-note" id="fx-ask-note">${note}</p>` : ''}${body}`
      + `${error ? `<div class="notice is-error" role="alert">${icon('alert')}<div><h3 class="conflict-title">${error[0]}</h3><p>${error[1]}</p></div></div>` : ''}`
      + '<div class="dialog-actions"></div></div></div>');
    document.body.append(scrim);
    const modal = SharedUI.modal({ root: scrim, layers: [scrim], onClose: () => scrim.remove() });
    const bar = $('.dialog-actions', scrim); let first = null;
    actions.forEach((a) => {
      const b = el(`<button class="btn ${a.kind || ''}" type="button">${a.icon ? icon(a.icon) : ''}${esc(a.label)}</button>`);
      if (a.apart) b.classList.add('ask-discard');
      b.addEventListener('click', () => { const root = scrim; const run = a.run; modal.close(); if (run) run(root); });
      bar.append(b); if (a.focus) first = b;
    });
    $('.dialog-close', scrim).addEventListener('click', modal.close);
    modal.open(first || $('.dialog-actions .btn', scrim));
    return scrim;
  }
  function leave(place, href) {
    ask({ title: `Open in ${place}?`, note: 'You leave Files. It stays as it is, with its tabs and your place in the text.',
      body: '<label class="fx-remember"><input type="checkbox"> Remember my choice</label><p class="field-help">You can undo this in Settings, Permissions.</p>',
      actions: [{ label: 'Cancel' }, { label: `Open in ${place}`, kind: 'btn-primary', focus: true, run: () => { location.href = href; } }] });
  }

  /* ---------- Side panel ---------- */
  const TREE = [
    ['data', [['coupons.csv', 'table', 'files.html', 'mod'], ['spectrum-blocks.csv', 'table', 'files.html', 'new'], ['batch-notes.txt', 'file-text', 'files-text.html'], ['raw-log.txt', 'file-text', 'files-text.html#too-large'], ['bench-run-01.mp4', 'play', 'files-media.html#video'], ['specimen.vtu', 'box', 'files-media.html#mesh']]],
    ['docs', [['protocol.md', 'file-text', 'files-text.html#markdown'], ['iso-9664.pdf', 'book-open', 'files-media.html#pdf'], ['fatigue-models.canvas', 'network', 'files-media.html#map']]],
    ['figures', [['setup.png', 'image', 'files-media.html#image'], ['sn-curve.svg', 'image', 'files-media.html#image', 'new'], ['fractograph-b2-07.png', 'image', 'files-media.html#image']]],
    ['notebooks', [['fatigue-sn-fit.ipynb', 'notebook', 'files-media.html#notebook', 'mod'], ['coupon-cleaning.ipynb', 'notebook', 'files-media.html#notebook']]],
    ['sections', [['abstract.tex', 'file-code', 'files-manuscript.html'], ['methods.tex', 'file-code', 'files-manuscript.html'], ['results.tex', 'file-code', 'files-manuscript.html', 'mod']]],
    ['', [['main.tex', 'file-code', 'files-manuscript.html']]],
  ];
  const EXTRA = [['refs.bib', 'library', 'files-text.html', '', 'made from the library'], ['kq-generated', 'folder', '', '', 'made by the build']];
  const MARK = { mod: '<span class="trail"><span class="vc vc-mod" role="img" aria-label="changed" title="Changed since the last snapshot"></span></span>', new: '<span class="trail"><span class="vc vc-new" role="img" aria-label="new" title="New, not yet in a snapshot"></span></span>' };
  let extra = false, onlyChanged = false;

  const fileRow = ([name, ico, href, mark, why], folder, open) => {
    const path = (folder ? folder + '/' : '') + name;
    return `<li class="tree-row" role="treeitem" aria-level="${folder ? 2 : 1}" aria-selected="${path === open}" tabindex="-1" data-path="${path}" data-href="${href}" style="--lvl:${folder ? 1 : 0}"${why ? ` title="${why === 'made from the library' ? 'Made from the library. Change the library, not this file.' : 'Made by the build. Your changes here would be lost.'}"` : ''}><span class="twisty-gap"></span>${ico === 'folder' ? FileIcons.folder(name) : FileIcons.file(name, icon(ico))}<span class="label">${name}</span>${why ? `<span class="trail"><span class="tag">${why}</span></span>` : MARK[mark] || ''}</li>`;
  };
  function side(aside) {
    let open = aside.dataset.open || '';
    aside.innerHTML = `<div class="panel-head"><h2 class="panel-title">Files</h2>
        <button class="btn btn-ghost btn-icon btn-sm" type="button" id="fx-new" aria-label="New" title="New">${icon('plus')}</button>
        <button class="btn btn-ghost btn-icon btn-sm" type="button" id="fx-side-find" aria-label="Search in files" title="Search in files (Ctrl+Shift+F)">${icon('search')}</button>
        <button class="btn btn-ghost btn-icon btn-sm" type="button" id="fx-side-more" aria-label="More for files" title="More">${icon('more')}</button></div>
      <div class="fx-search" id="fx-search" hidden></div>
      <div class="panel-body"><div class="fx-name" id="fx-name" hidden></div><ul class="tree" role="tree" aria-label="Project files" aria-multiselectable="true" id="fx-tree"></ul></div>
      ${aside.dataset.outline ? '<section class="fx-outline" aria-labelledby="fx-outline-h"><div class="section-label"><span id="fx-outline-h">Outline</span><span class="count" title="Words in the whole manuscript">4,812 words</span></div><ul class="tree" id="fx-outline" aria-labelledby="fx-outline-h">'
        + [['1&ensp;Introduction', '611'], ['2&ensp;Methods', '1,420'], ['3&ensp;Results', '1,268']].map(([t, n], i) => `<li><button class="tree-row" type="button"${i === 0 ? ' aria-current="true"' : ''} title="${n} words"><span class="label">${t}</span></button></li>`).join('') + '</ul></section><section class="fx-outline" aria-labelledby="fx-floats-h" id="fx-floats"></section>' : ''}`;
    /* The figures and tables of the manuscript in their order, and the kept ones it does not have. `said`: what happened to the one of the text; `more`: other kept ones; `since`: what happened to the one that is not in it. */
    Files.floats = (said = '', more = [], since = '') => {
      const place = $('#fx-floats', aside); if (!place) return;
      const mark = (words) => `<svg class="i is-inconclusive" role="img" aria-label="${words}"><use href="#i-alert"/></svg>`;
      const row = (ico, text, words, title) => `<li><button class="tree-row" type="button" title="${words || title}">${icon(ico)}<span class="label">${text}</span>${words ? mark(words) : ''}</button></li>`;
      const left = [...more, ['table', 'Basquin fit by batch', since], ['image', 'Residuals against fitted life', 'It changed since it was kept. Keep it again in the notebook.']];
      place.innerHTML = '<div class="section-label"><span id="fx-floats-h">Figures and tables</span></div><ul class="tree" aria-label="Figures and tables">'
        + row('image', 'Figure 1&ensp;Cycles to failure by batch.', said, 'Cycles to failure by batch.') + row('table', 'Table 1&ensp;Fit', '', 'Fit') + '</ul>'
        + `<div class="section-label"><span id="fx-floats-left">Kept and not in the text</span><span class="count">${left.length}</span></div><ul class="tree" aria-labelledby="fx-floats-left">`
        + left.map(([ico, text, words]) => row(ico, text, words, 'Put it in the text…')).join('') + '</ul>';
    };
    Files.floats();
    const tree = $('#fx-tree', aside), name = $('#fx-name', aside);
    const unfolded = new Set([open.includes('/') ? open.split('/')[0] : '']);

    function draw() {
      tree.innerHTML = TREE.map(([folder, files]) => {
        const rows = files.filter((f) => !onlyChanged || f[3]);
        if (onlyChanged && !rows.length) return '';
        if (!folder) return rows.map((f) => fileRow(f, '', open)).join('');
        const on = unfolded.has(folder) || onlyChanged, dirty = files.some((f) => f[3]);
        return `<li class="tree-row" role="treeitem" aria-level="1" aria-expanded="${on}" aria-selected="false" tabindex="-1" data-folder="${folder}" data-path="${folder}/" style="--lvl:0">${icon(on ? 'chevron-down' : 'chevron-right', 'twisty')}${FileIcons.folder(folder, on)}<span class="label">${folder}</span>${!on && dirty ? MARK.mod.replace('aria-label="changed" title="Changed since the last snapshot"', 'aria-label="has changed files" title="Has changed files"') : ''}</li>` + (on ? rows.map((f) => fileRow(f, folder, open)).join('') : '');
      }).join('') + (extra ? EXTRA.map((f) => fileRow(f, '', open)).join('') : '');
      const cur = $('[aria-selected="true"]', tree) || $('[role=treeitem]', tree); if (cur) cur.tabIndex = 0;
    }
    draw();
    /* Another file is open in the same page: its folder unfolds, the others fold. A file the sample tree lacks is added. */
    Files.reveal = (path, ico, folderOf) => { open = path; const [folder, name] = path.split('/'); if (folderOf && !TREE.some(([f]) => f === folder)) TREE.splice(-2, 0, [folder, folderOf]); const at = TREE.find(([f]) => f === folder); if (at && !at[1].some(([n]) => n === name)) at[1].push([name, ico, '']); unfolded.clear(); unfolded.add(folder); draw(); };
    const rowOf = (path) => $$('[role=treeitem]', tree).find((r) => r.dataset.path === path);
    const fold = (folder, on) => { if (on) unfolded.add(folder); else unfolded.delete(folder); draw(); const r = rowOf(folder + '/'); r.tabIndex = 0; r.focus(); };
    const act = (row) => { if (row.dataset.folder) fold(row.dataset.folder, row.getAttribute('aria-expanded') !== 'true'); else if (row.dataset.href) location.href = row.dataset.href; else say(`${row.dataset.path} opens here`); };
    tree.addEventListener('click', (event) => { const row = event.target.closest('[role=treeitem]'); if (row) act(row); });
    tree.addEventListener('keydown', (event) => {
      const rows = $$('[role=treeitem]', tree), i = rows.indexOf(event.target), row = rows[i]; if (!row) return;
      const go = (n) => { if (rows[n]) { rows.forEach((r) => { r.tabIndex = -1; }); rows[n].tabIndex = 0; rows[n].focus(); } };
      const k = event.key;
      if (k === 'ArrowDown') go(i + 1); else if (k === 'ArrowUp') go(i - 1); else if (k === 'Home') go(0); else if (k === 'End') go(rows.length - 1);
      else if (k === 'Enter' || k === ' ') act(row);
      else if (k === 'ArrowRight' && row.getAttribute('aria-expanded') === 'false') fold(row.dataset.folder, true);
      else if (k === 'ArrowLeft') { if (row.getAttribute('aria-expanded') === 'true') fold(row.dataset.folder, false); else { let n = i; while (n > 0 && rows[n].getAttribute('aria-level') !== '1') n -= 1; go(n); } }
      else if (k === 'F2') rename(row.dataset.path); else if (k === 'Delete') remove(row.dataset.path); else return;
      event.preventDefault();
    });

    /* The name of a file is typed where the file is or will be: in its folder, after the folders that it has. */
    const rowField = ({ label, value, where, help, at }) => {
      if (where) unfolded.add(where);
      draw();
      const rows = $$('[role=treeitem]', tree), old = at.path && rowOf(at.path), level = where ? 1 : 0;
      const li = document.createElement('li');
      li.className = 'tree-row fx-name'; li.setAttribute('role', 'treeitem'); li.setAttribute('aria-level', level + 1); li.setAttribute('aria-label', label); li.style.setProperty('--lvl', level);
      li.innerHTML = `<span class="twisty-gap"></span>${at.folder ? FileIcons.folder(value) : FileIcons.file(value || 'x', icon('file'))}<input class="input" id="fx-name-in" type="text" value="${esc(value)}" aria-label="${label}" spellcheck="false" autocomplete="off" aria-describedby="fx-name-help"><p class="sr-only" id="fx-name-help">${help}</p>`;
      if (old) old.replaceWith(li);
      else if (where) rowOf(where + '/').after(li);
      else { const first = at.folder ? rows[0] : rows.find((r) => r.getAttribute('aria-level') === '1' && !r.dataset.folder); if (first) first.before(li); else tree.append(li); }
      return li;
    };
    function field({ label, value, where, help, bad, why, done, at }) {
      const row = at && rowField({ label, value, where, help, at }), quiet = row ? 'sr-only' : 'field-help';
      name.hidden = Boolean(row);
      if (!row) name.innerHTML = `<label class="field-label" for="fx-name-in">${label}</label><input class="input" id="fx-name-in" type="text" value="${esc(value)}" spellcheck="false" autocomplete="off" aria-describedby="fx-name-help"><p class="field-help" id="fx-name-help">${help}</p>`;
      const input = $('input', row || name), msg = $('#fx-name-help');
      const fail = (text) => { input.setAttribute('aria-invalid', 'true'); msg.className = 'field-error'; msg.setAttribute('role', 'alert'); msg.innerHTML = `${icon('alert', 'i-sm')}<span>${text}</span>`; };
      const taken = (v) => TREE.some(([f, files]) => (f === where) && files.some((x) => x[0] === v)) && v !== value;
      input.focus(); input.setSelectionRange(0, value.lastIndexOf('.') > 0 ? value.lastIndexOf('.') : value.length);
      input.addEventListener('input', () => { input.removeAttribute('aria-invalid'); msg.className = quiet; msg.removeAttribute('role'); msg.textContent = help; });
      input.addEventListener('keydown', (event) => {
        event.stopPropagation();
        if (event.key === 'Escape') { name.hidden = true; if (row) draw(); tree.querySelector('[tabindex="0"]').focus(); }
        if (event.key !== 'Enter') return;
        const v = input.value.trim();
        if (!v) fail('Write a name.'); else if (taken(v)) fail(`“${esc(v)}” already exists in ${where ? where + '/' : 'the project'}.`);
        else { name.hidden = true; if (row) draw(); done(v); }
      });
      if (bad) { input.value = bad; fail(why || `“${esc(bad)}” already exists in ${where ? where + '/' : 'the project'}.`); }
    }
    const here = () => { const r = $('[tabindex="0"]', tree), p = r ? r.dataset.path : ''; return p.includes('/') ? p.split('/')[0] : ''; };
    const create = (kind, value, bad) => { const where = here(); field({ label: `${{ folder: 'New folder', manuscript: 'New manuscript' }[kind] || 'New file'} in ${where ? where + '/' : 'the project'}`, value: value || '', where, at: { folder: kind === 'folder' }, bad, help: 'Enter to create, Esc to cancel', done: (v) => say(`${where ? where + '/' : ''}${v} was made`) }); };
    const figure = () => field({ label: 'New figure in figures/', value: 'figure.kqfigure', where: 'figures', at: {}, help: 'Enter to create, Esc to cancel', done: () => { location.href = 'figure-panels.html#empty'; } });
    const rename = (path, bad) => { const p = path.replace(/\/$/, ''), at = p.lastIndexOf('/'); field({ label: `Rename ${p.slice(at + 1)}`, value: p.slice(at + 1), where: at > 0 ? p.slice(0, at) : '', at: { path, folder: path.endsWith('/') }, bad, help: 'Enter to rename, Esc to cancel', done: (v) => say(`Renamed to ${v}`) }); };
    const remove = (path, opt = {}) => {
      const folder = path.endsWith('/'), n = path.replace(/\/$/, '').split('/').pop();
      const kept = /\.(tex|md|bib)$/.test(n) ? '<p class="meta">The versions of its text stay in the project. A new file with this name and in this place has them.</p>' : '';
      ask({ title: `Delete ${n}${folder ? '/' : ''}?`, body: kept, note: folder ? opt.noTrash ? `<b>${n}/</b> is deleted from the project with all that is in it. This cannot be undone.` : `<b>${n}/</b> goes to the trash of this computer with all that is in it.${opt.unsaved ? ' The changes that are not saved are lost.' : ''}` : opt.noTrash ? `<b>${n}</b> is deleted from the project, and so are its changes that are not saved. This cannot be undone.` : opt.unsaved ? `<b>${n}</b> goes to the trash of this computer. Its changes that are not saved are lost.` : `<b>${n}</b> goes to the trash of this computer.`,
        error: opt.refused ? ['The folder could not be deleted', 'It has data/coupons.csv, which is kept as it came, so nothing was deleted.'] : opt.noTrash ? [`The ${folder ? 'folder' : 'file'} could not be deleted`, 'The trash of this computer did not take it, so nothing was deleted.'] : null,
        actions: [{ label: 'Cancel', focus: true }, { label: opt.noTrash ? 'Delete for good' : 'Delete', kind: 'btn-danger', icon: 'trash', run: () => { say(`${n} was deleted`); } }] });
    };
    /* Several at once, as in VS Code (ADR-0109): Ctrl and Shift select, and what is asked of one of them is asked of all. */
    let picked = [];
    const pickRows = (paths) => { picked = paths; $$('[role=treeitem]', tree).forEach((r) => r.setAttribute('aria-selected', String(paths.length > 1 ? paths.includes(r.dataset.path) : r.dataset.path === open))); };
    tree.addEventListener('click', (event) => {
      const row = event.target.closest('[role=treeitem]'); if (!row || !(event.ctrlKey || event.shiftKey)) { pickRows([]); return; }
      event.stopPropagation(); const all = $$('[role=treeitem]', tree).map((r) => r.dataset.path), was = picked.length ? picked : [open], path = row.dataset.path;
      if (event.shiftKey) { const a = all.indexOf(was[0]), b = all.indexOf(path); pickRows(all.slice(Math.min(a, b), Math.max(a, b) + 1)); } else pickRows(was.includes(path) ? was.filter((p) => p !== path) : [...was, path]);
    }, true);
    const removeSeveral = (paths) => ask({ title: `Delete ${paths.length} items?`, note: `<b>${paths.map((p) => p.split('/').pop()).join(', ').replace(/, ([^,]*)$/, ', and $1')}</b> go to the trash of this computer.${paths.some((p) => p.endsWith('/')) ? ' The folders go with all that is in them.' : ''}${paths.includes('data/batch-notes.txt') ? ' The changes that are not saved are lost.' : ''}`,
      actions: [{ label: 'Cancel', focus: true }, { label: 'Delete', kind: 'btn-danger', icon: 'trash', run: () => say(`${paths.length} items were deleted`) }] });
    /* A kept result: deleted only when nothing names it. What names it is a list, and there is nothing to delete with. */
    const removeKept = (name, { used } = {}) => ask(used
      ? { title: `${name} is in use`, note: 'It cannot be deleted while something in the project rests on it. Take it out of these first:',
        body: `<ul class="fx-checks">${[['list-checks', 'Claim C-004'], ['note', 'Note: Fit of the coupons'], ['file-text', 'manuscript/main.tex']].map(([i, t]) => `<li>${icon(i)}${t}</li>`).join('')}</ul>`,
        actions: [{ label: 'Close', focus: true }] }
      : { title: `Delete ${name}?`, note: `Nothing in the project uses <b>${name}</b>. It goes to the trash of this computer with the record of what made it.`,
        actions: [{ label: 'Cancel', focus: true }, { label: 'Delete', kind: 'btn-danger', icon: 'trash', run: () => say(`${name} was deleted`) }] });
    window.Files.removeKept = removeKept;
    /* 8 rows at most: what applies to this kind of file, then the common ones. */
    const take = [{ label: 'Cut', key: 'Ctrl+X' }, { label: 'Copy', key: 'Ctrl+C' }];
    const rowsFor = (path) => {
      if (picked.length > 1 && picked.includes(path)) return [...take, '-', { label: 'Delete…', key: 'Del', danger: true, run: () => removeSeveral(picked) }];
      const folder = path.endsWith('/'), ext = path.split('.').pop();
      if (folder) return [{ label: 'New file…', run: () => create('file') }, { label: 'New folder…', run: () => create('folder') }, '-', { label: 'Rename…', key: 'F2', run: () => rename(path) }, { label: 'Copy or move', sub: [...take, { label: 'Paste here', key: 'Ctrl+V' }, '-', { label: 'Copy path', key: 'Ctrl+Alt+C' }] }, { label: 'Show in the file manager' }, '-', { label: 'Delete…', key: 'Del', danger: true, run: () => remove(path) }];
      return [{ label: 'Open to the side', key: 'Ctrl+Enter' }, openIn(ext), openAs(ext), '-',
        { label: 'Rename…', key: 'F2', run: () => rename(path) }, { label: 'Duplicate' }, { label: 'Copy or move', sub: [...take, '-', { label: 'Copy path', key: 'Ctrl+Alt+C' }, { label: 'Show in the file manager' }] }, askAgent(ext === 'csv' ? ['Summarise', 'Check the data'] : ext === 'tex' ? ['Summarise', 'Check against its sources'] : ['Summarise', 'Explain']), '-',
        { label: 'Delete…', key: 'Del', danger: true, run: () => remove(path) }];
    };
    context(tree, (target) => { const row = target.closest('[role=treeitem]'); return row && { rows: rowsFor(row.dataset.path), label: `${row.dataset.path}` }; });

    popup($('#fx-new'), () => [{ label: 'New file…', icon: 'file-plus', run: () => create('file') }, { label: 'New folder…', icon: 'folder-plus', run: () => create('folder') }, '-', { label: 'New manuscript', icon: 'file-text', sub: ['Article…', 'Report…', 'Thesis…'].map((label) => ({ label, run: () => create('manuscript', 'main.tex') })) }, { label: 'New script', icon: 'file-code', run: () => leave('Analysis', 'analysis.html') }, { label: 'New notebook', icon: 'notebook', run: () => leave('Analysis', 'notebook.html') }, { label: 'New figure of several panels…', icon: 'columns', run: figure }, { label: 'Copy files into the project…', icon: 'upload' }], 'New');
    $('#fx-side-find').addEventListener('click', () => search());
    popup($('#fx-side-more'), () => [{ label: 'Search in files…', icon: 'search', key: 'Ctrl+Shift+F', run: () => search() }, '-', { label: 'Only changed files', hint: '5', checked: onlyChanged, run: () => { onlyChanged = !onlyChanged; draw(); } }, { label: 'Hidden and generated files', checked: extra, run: () => { extra = !extra; draw(); } }, '-', { label: 'Fold all folders', run: () => { unfolded.clear(); draw(); } }, { label: 'Read the folder again', icon: 'refresh' }, { label: 'Check before submitting…', icon: 'list-checks', href: 'submission-check.html' }], 'More for files');

    /* Search in every text file of the project; its answers take the place of the tree. */
    const box = $('#fx-search', aside);
    const asked = { replace: false, only: false };
    function search(value = 'interface') {
      box.hidden = false; $('.panel-body', aside).hidden = true; const o = $('.fx-outline', aside); if (o) o.hidden = true;
      box.innerHTML = `<div class="fx-search-row"><input class="input" type="search" aria-label="Search in files" value="${esc(value)}" placeholder="Search in files"><button class="btn btn-ghost btn-icon btn-sm" type="button" aria-label="Search options" title="Options">${icon('filter')}</button><button class="btn btn-ghost btn-icon btn-sm" type="button" id="fx-search-x" aria-label="Back to the files" title="Back to the files (Esc)">${icon('x')}</button></div>
        ${asked.replace ? '<div class="fx-search-row"><input class="input" type="text" aria-label="Replace with" placeholder="Replace with" value="interphase"><button class="btn btn-sm" type="button" id="fx-replace">Replace</button></div>' : ''}
        ${asked.only ? '<div class="fx-search-row"><input class="input" type="text" aria-label="Only in these files" placeholder="*.tex, data/" value="*.tex, data/"></div>' : ''}
        <p class="meta" role="status">${asked.replace ? '4 of 4 matches chosen, in 3 files' : '7 matches in 3 files'}</p>
        ${[['main.tex', [['17', 'Failure initiated at the adhesive <mark>interface</mark> in 41 of…']]], ['sections/results.tex', [['8', 'the crack followed the <mark>interface</mark> in batch B2'], ['23', 'cohesive, not <mark>interface</mark>, failure']]], ['data/coupons.csv', [['2', 'BJ-B2-07,B2,61.5,0.1,0,<mark>interface</mark>']]]].map(([f, hits]) => `<h3 class="fx-hit-file">${asked.replace ? `<input type="checkbox" checked aria-label="Replace in ${f}">` : ''}${FileIcons.file(f)}${f}</h3><ul>${hits.map(([n, t]) => `<li>${asked.replace ? `<input type="checkbox" checked aria-label="Replace in line ${n} of ${f}">` : ''}<button class="fx-hit" type="button"><span class="ln">${n}</span><span class="trunc">${asked.replace ? t.replace(/^.{2,}(.{8}<mark>)/, '…$1').replace(/<mark>(.*?)<\/mark>/g, '<del class="tc by-1">$1</del><ins class="tc by-1">interphase</ins>') : t}</span></button></li>`).join('')}</ul>`).join('')}`;
      const back = () => { box.hidden = true; $('.panel-body', aside).hidden = false; if (o) o.hidden = false; $('#fx-side-more').focus(); };
      $('#fx-search-x').addEventListener('click', back);
      box.onkeydown = (event) => { if (event.key === 'Escape') back(); };
      popup($('[aria-label="Search options"]', box), [{ label: 'Match case', checked: false }, { label: 'Whole words', checked: false }, { label: 'Regular expression', checked: false }, '-', { label: 'Replace in files…', checked: asked.replace, run: () => { asked.replace = !asked.replace; search(); } }, { label: 'Only some files…', checked: asked.only, run: () => { asked.only = !asked.only; search(); } }], 'Search options');
      const go = $('#fx-replace', box); if (go) go.addEventListener('click', () => { const s = $('[role="status"]', box); s.innerHTML = '4 replaced in 3 files <button class="btn btn-sm btn-ghost" type="button">Undo</button>'; $$('.fx-hit-file, ul', box).forEach((n) => { n.hidden = true; }); });
      $('input', box).focus();
    }
    document.addEventListener('keydown', (event) => { if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'f') { event.preventDefault(); search(); } });
    $$('#fx-outline .tree-row', aside).forEach((b) => b.addEventListener('click', () => { $$('#fx-outline .tree-row', aside).forEach((o) => o.toggleAttribute('aria-current', false)); b.setAttribute('aria-current', 'true'); say(`The text and the PDF go to ${b.textContent.trim()}`); }));
    /* The same field for a name that a viewer asks for (the label of a manuscript); `why` is the refusal of `bad` in words. */
    window.Files.field = field;
    /* By address, on every page of Files. */
    SHARED['new-file'] = () => create('file', 'notes-b2.txt'); SHARED['new-folder'] = () => create('folder', 'photos'); SHARED['new-manuscript'] = () => create('manuscript', 'main.tex'); SHARED['new-figure'] = figure; SHARED['new-error'] = () => create('file', '', open.split('/').pop());
    SHARED.rename = () => rename(open); SHARED['rename-refused'] = () => rename('data/coupons.csv', 'spectrum-blocks.csv');
    const three = ['data/coupons.csv', 'data/spectrum-blocks.csv', 'data/batch-notes.txt'];
    SHARED.several = () => { pickRows(three); rowOf(three[2]).focus(); }; SHARED['several-menu'] = () => { SHARED.several(); contextAt(rowOf(three[2]), rowsFor(three[2]), three[2]); };
    SHARED['several-delete'] = () => { SHARED.several(); removeSeveral(three); };
    SHARED['several-drag'] = () => { SHARED.several(); rowOf('figures/').classList.add('is-drop'); };
    SHARED['tree-menu'] = () => { const r = rowOf(open); contextAt(r, rowsFor(open), open); };
    SHARED.delete = () => remove(open); SHARED['delete-unsaved'] = () => remove(open, { unsaved: true }); SHARED['delete-no-trash'] = () => remove(open, { noTrash: true }); SHARED['delete-folder'] = () => remove('notebooks/'); SHARED['delete-refused'] = () => remove('data/', { refused: true, unsaved: true });
    SHARED['search-files'] = () => { Object.assign(asked, { replace: false, only: false }); search(); }; SHARED['replace-files'] = () => { Object.assign(asked, { replace: true, only: true }); search(); }; SHARED.leave = () => leave('Analysis', 'notebook.html');
  }
  const SHARED = {};

  /* The places and the ways a file can open; the same rows in the tree, in a tab and in "…". */
  function openIn(ext) {
    const go = (label, place, href) => ({ label, run: () => leave(place, href) });
    const system = { label: 'The application of your system' };
    const sub = { csv: [go('A notebook', 'Analysis', 'notebook.html'), go('A new script', 'Analysis', 'analysis.html'), system], ipynb: [go('Analysis', 'Analysis', 'notebook.html'), { label: 'JupyterLab' }, system], py: [go('Analysis', 'Analysis', 'analysis.html'), system], canvas: [go('Notes', 'Notes', 'map.html'), system], pdf: [system] }[ext] || [system];
    return { label: 'Open in', sub };
  }
  function openAs(ext) {
    const kinds = { csv: ['Table', 'Text'], tex: ['Manuscript', 'Text'], md: ['Text', 'Manuscript'], ipynb: ['Notebook', 'Text'], canvas: ['Map', 'Text'], svg: ['Image', 'Text'] }[ext] || ['Text', 'Facts about the file'];
    return { label: 'Open as', sub: [...kinds.map((k, i) => ({ label: k, radio: true, checked: i === 0 })), '-', { label: `Always open .${ext} files as…`, run: () => always(ext, kinds) }] };
  }
  function always(ext, kinds) {
    ask({ title: `Always open .${ext} files as`, note: 'For every file of this kind in this project.', wide: true,
      body: `<div class="choices">${kinds.map((k, i) => `<label class="choice"><input type="radio" name="fx-as"${i === 0 ? ' checked' : ''}><span><b>${k}</b>${i === 0 ? '<span class="meta">as now</span>' : ''}</span></label>`).join('')}</div>`,
      actions: [{ label: 'Cancel' }, { label: 'Save', kind: 'btn-primary', focus: true }] });
  }
  const askAgent = (list) => ({ label: 'Ask the agent', icon: 'sparkle', agent: true, sub: [...list, 'Something else…'].map((l) => ({ label: l, run: () => { if (window.FilesDock) window.FilesDock('agent'); say(`The agent works on it: ${l}`); } })) });

  /* ---------- Tabs of open files ---------- */
  function tabs(list) {
    FileIcons.tabs(list);
    const close = (tab) => {
      const name = tab.dataset.name;
      if (!tab.querySelector('.mod-dot')) { tab.remove(); return; }
      ask({ title: `Save changes to ${name}?`, note: `<b>${name}</b> has changes that are not saved. If you close it without saving, they are lost.`,
        actions: [{ label: 'Don’t save', apart: true, run: () => tab.remove() }, { label: 'Cancel', focus: true }, { label: 'Save', kind: 'btn-primary', run: () => tab.remove() }] });
    };
    $$('.tab', list).forEach((tab) => { tab.addEventListener('click', (event) => { if (event.target.closest('.tab-close')) { event.stopPropagation(); close(tab); } else if (tab.dataset.href) location.href = tab.dataset.href; }); });
    SharedUI.rovingTabs(list);
    context(list, (target) => { const tab = target.closest('.tab'); if (!tab) return null; const ext = tab.dataset.name.split('.').pop();
      return { label: tab.dataset.name, rows: [{ label: 'Close', key: 'Ctrl+W', run: () => close(tab) }, { label: 'Close the others' }, { label: 'Close to the right' }, '-', { label: 'Split', sub: [{ label: 'To the right', key: 'Ctrl+\\' }, { label: 'Down' }] }, openIn(ext), openAs(ext), '-', { label: 'Show in the tree' }, { label: 'Copy path', key: 'Ctrl+Alt+C' }] }; });
    SHARED['tab-menu'] = () => { const tab = $('.tab[aria-selected="true"]', list); const r = tab.getBoundingClientRect(); tab.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 40, clientY: r.bottom - 6 })); };
    SHARED['same-name'] = () => { const tab = $('.tab[aria-selected="true"]', list), other = tab.cloneNode(true); other.setAttribute('aria-selected', 'false'); other.tabIndex = -1; $('.tab-close', other)?.remove(); tab.after(other); $('.trunc, .tab-name', other).insertAdjacentHTML('afterend', ' <span class="tab-from">charts</span>'); };
    SHARED.close = () => { const t = $('.tab .mod-dot', list); close(t ? t.closest('.tab') : $('.tab', list)); };
    SHARED['close-many'] = () => ask({ title: '2 files have changes that are not saved', note: 'Closing now loses the changes in these files.',
      body: `<ul class="dialog-list" aria-label="Files with unsaved changes"><li>${FileIcons.file('batch-notes.txt')}<span>data/batch-notes.txt</span></li><li>${FileIcons.file('coupons.csv')}<span>data/coupons.csv</span></li></ul>`,
      actions: [{ label: 'Don’t save', apart: true }, { label: 'Cancel', focus: true }, { label: 'Save all', kind: 'btn-primary' }] });
    SHARED['save-failed'] = () => ask({ title: 'batch-notes.txt was not saved', note: 'The tab stays open and your changes are still in it. Nothing was lost.', error: ['The file could not be written', 'The disk is full. Free some space, then save again.'],
      actions: [{ label: 'Don’t save', apart: true }, { label: 'Cancel', focus: true }, { label: 'Save', kind: 'btn-primary' }] });
  }

  /* ---------- Dock ---------- */
  function dock(aside, first) {
    const body = $('[data-panel="agent"]', aside);
    if (body) body.innerHTML = `<div class="dock-scroll">${body.innerHTML}</div><div class="composer"><p class="fx-about"><span class="chip">${icon('target')}<span class="trunc">${esc(body.dataset.about)}</span></span></p><div class="composer-box"><label class="sr-only" for="prompt">Message the agent</label>
      <textarea class="textarea" id="prompt" rows="2" placeholder="Ask about this. Type @ to mention a file, a claim or a reference."></textarea><div class="composer-bar">
      <label class="sr-only" for="model">Model</label><select class="select" id="model"><option>Sonnet 5.5</option><option>Opus 5.5</option><option>Fable 5.1</option><option>Haiku 5.5</option></select>
      <label class="sr-only" for="thinking">Thinking level</label><select class="select" id="thinking"><option>Thinking: off</option><option>Thinking: low</option><option selected>Thinking: medium</option><option>Thinking: high</option></select>
      <button class="btn btn-sm btn-primary btn-icon send" type="button" aria-label="Send message" title="Send (Enter)">${icon('arrow-up')}</button></div></div></div>`;
    const all = $$('[role=tab]', aside), bar = $('[role=tablist]', aside);
    const select = (name) => all.forEach((t) => { const on = t.dataset.tab === name; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; $(`[data-panel="${t.dataset.tab}"]`, aside).hidden = !on; });
    all.forEach((t) => t.addEventListener('click', () => select(t.dataset.tab)));
    SharedUI.rovingTabs(bar);
    window.FilesDock = select; select(first);
    all.forEach((t) => { if (!SHARED[t.dataset.tab]) SHARED[t.dataset.tab] = () => select(t.dataset.tab); });
  }

  /* Compare: the open text and another one, in place of the viewer until the person goes back. One block for each place that
     differs, with three lines around it; what the other text has goes into the open one with its button. */
  /* The data as it came: in the details of a file that nobody writes here. On, it is read-only, here and on disk. */
  const WRITTEN = /\.(tex|bib|md|ipynb|canvas|kqfigure|kqchart|py|r|jl|m|sh)$/i;
  const AS_CAME = 'For original data. It cannot be changed here, and a script cannot write on it. You work on a copy.';
  const used = (places = []) => `<details class="ref-fold"><summary>${icon('chevron-right', 'i-sm twisty')}<span class="label">Used in</span>${places.length ? `<span class="meta">${places.length} place${places.length > 1 ? 's' : ''}</span>` : ''}</summary>${places.length ? `<ul class="fx-checks">${places.map(([i, words]) => `<li>${icon(i)}<button class="cite" type="button">${words}</button></li>`).join('')}</ul>` : '<p class="meta">Nothing in the project names it.</p>'}</details>`;
  const original = (name) => (WRITTEN.test(name) ? '' : `<label class="choice fx-original"><input type="checkbox"><span><b>Keep as it came</b><span class="meta">${AS_CAME}</span></span></label>`);
  /* Not while the file has changes that are not saved. */
  const originalWaits = (on) => { const box = $('.fx-original'); if (!box) return; $('input', box).disabled = on; $('.meta', box).textContent = on ? 'Save your changes first, or undo them.' : AS_CAME; };

  function compare(main, { other, places, whole }) {
    const old = $('.fx-compare', main); if (old) old.remove();
    const row = ([sign, line, html]) => `<span class="ctx${sign === ' ' ? '' : ' is-changed'}"><span class="ln">${line}</span><span class="gutter" aria-hidden="true">${sign === '-' ? '\u2212' : sign === '+' ? '+' : ''}</span>${html}</span>`;
    const view = el(`<section class="fx-compare" aria-label="Compared with ${esc(other)}">
      <div class="fx-compare-head"><p>Compared with <b>${esc(other)}</b> <span class="meta">${places.length} ${places.length === 1 ? 'difference' : 'differences'}</span></p>${whole ? '<button class="btn btn-sm" type="button">Use all of it</button>' : ''}<button class="btn btn-sm" type="button" data-back>Back to the file</button></div>
      <p class="meta"><span class="gutter" aria-hidden="true">\u2212</span> the other text <span class="gutter" aria-hidden="true">+</span> the text you have open</p>
      ${places.map((p) => `<div class="fx-place"><div class="fx-place-head"><h3>Line ${p.line}</h3><button class="btn btn-sm btn-ghost" type="button" aria-label="Use the other text at line ${p.line}">Use the other text</button></div><div class="diff" role="group" aria-label="Line ${p.line}">${p.rows.map(row).join('')}</div></div>`).join('')}
    </section>`);
    const button = $('[data-compare]', main); if (button) button.hidden = true;
    main.classList.add('is-comparing'); main.append(view);
    $('[data-back]', view).addEventListener('click', () => { view.remove(); main.classList.remove('is-comparing'); if (button) button.hidden = false; });
  }

  /* Two files side by side: the open one stays in its group, the other opens in a second group with tabs of its own. The side
     panel, the dock and the status bar are about the group the person is in; a group without files goes away. */
  function split(main, { name, path, tools, body, down }) {
    unsplit(main);
    const kept = [...main.children].filter((c) => c.id !== 'page-title');
    const box = el(`<div class="fx-groups is-split${down ? ' is-down' : ''}"><div class="fx-group" role="region" aria-label="${down ? 'Files above' : 'Files on the left'}"></div><div class="fx-divider" role="separator" tabindex="0" aria-orientation="${down ? 'horizontal' : 'vertical'}" aria-valuemin="20" aria-valuemax="80" aria-valuenow="50" aria-label="Room for each side. Arrows resize."></div><div class="fx-group is-current" role="region" aria-label="${down ? 'Files below' : 'Files on the right'}"><div class="tabbar fx-head"><div class="fx-tabs" role="tablist" aria-label="Open files"><button class="tab" role="tab" aria-selected="true" type="button" data-name="${name}" title="${path}">${FileIcons.file(name)}<span class="trunc">${name}</span> <span class="tab-close" role="img" aria-label="Close ${name}">${icon('x', 'i-sm')}</span></button></div><div class="tabbar-end">${tools}<button class="btn btn-sm btn-ghost btn-icon" type="button" aria-label="More for this file" title="More">${icon('more')}</button></div></div>${body}</div></div>`);
    box.firstElementChild.append(...kept); main.append(box); $('#page-title').textContent = path;
    popup($('.fx-group:last-child [aria-label="More for this file"]', box), [{ label: 'Copy path', key: 'Ctrl+Alt+C' }], 'More for this file');
    $$('.fx-group', box).forEach((g) => g.addEventListener('pointerdown', () => $$('.fx-group', box).forEach((o) => o.classList.toggle('is-current', o === g))));
    $('.fx-group:last-child .tab-close', box).addEventListener('click', () => unsplit(main));
  }
  function unsplit(main) {
    const box = $('.fx-groups', main);
    if (box) { main.append(...box.firstElementChild.children); box.remove(); }
  }

  function states(own, before) {
    const run = () => {
      unsplit($('.main')); $$('.fx-compare').forEach((v) => v.remove()); $$('.is-comparing').forEach((m) => m.classList.remove('is-comparing'));
      const key = location.hash.slice(1), fn = own[key] || SHARED[key];
      if (before) before(key);
      document.documentElement.dataset.state = fn ? key : Object.keys(own)[0] || '';
      if (fn) fn(); else if (Object.values(own)[0]) Object.values(own)[0]();
    };
    addEventListener('hashchange', run);
    if (document.readyState === 'complete') run(); else addEventListener('load', run);
  }

  window.Files = { split, icon, el, esc, chrome, side, tabs, dock, compare, used, original, originalWaits, popup, context, contextAt, ask, leave, say, states, openIn, openAs, askAgent, closeMenu };
})();
